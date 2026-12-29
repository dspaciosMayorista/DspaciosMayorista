// PR #463 · 385 (aviso de campana por soporte rechazado) — pruebas NATIVAS (PostgreSQL desechable) de la migración, su preflight/postcheck y su rollback sobre las rutas de actualización.
// Uso: node campana_385_nativa.mjs <contenedor> <main> <listo354> <final_a> <final_b> <dir_migraciones> <dir_scripts> <salida.json>
//   final_a = main + 339 + 345 + 354 (secuencia documentada) · final_b = esquema mezclado tipo TEST + 354 (CHECK de 7 tipos, con la 383).
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [CT, MAIN, LISTO, FINAL_A, FINAL_B, DIR_MIG, DIR_SCR, SALIDA] = process.argv.slice(2);
if (!SALIDA) throw new Error("Uso: node campana_385_nativa.mjs <ct> <main> <listo354> <final_a> <final_b> <dir_mig> <dir_scripts> <salida.json>");
const correr = (db, sql, una = false) => { const a = ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", db, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"]; if (una) a.push("-1"); const r = spawnSync("docker", a, { input: sql, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }); return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: r.stderr ?? "" }; };
const q = (db, sql) => { const r = correr(db, sql); if (!r.ok) throw new Error(`SQL falló en ${db}: ${r.err.split("\n").find((l) => /ERROR/.test(l)) ?? r.err}`); return r.out; };
const L = (d, f) => readFileSync(join(d, f), "utf8");
const M385 = L(DIR_MIG, "20260601000385_soporte_rechazado_campana_aliado.sql"), PRE = L(DIR_SCR, "preflight_385_soporte_rechazado_campana.sql"), POST = L(DIR_SCR, "postcheck_385_soporte_rechazado_campana.sql"), RB = L(DIR_SCR, "rollback_385_soporte_rechazado_campana.sql");
const res = []; let fallos = 0;
const reg = (id, desc, ok, det = "") => { if (!ok) fallos++; res.push({ id, descripcion: desc, ok, detalle: String(det).slice(0, 400) }); console.log(`${ok ? "OK    " : "FALLÓ "} ${id} · ${desc}${ok ? "" : `\n         ${String(det).slice(0, 400)}`}`); };
const creadas = []; let n = 0;
const copia = (t) => { const db = `c385_${process.pid}_${++n}`; q("postgres", `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${t}' and pid <> pg_backend_pid()`); q("postgres", `create database ${db} template ${t}`); creadas.push(db); return db; };
const ver = (db, sql) => { const r = correr(db, sql); if (!r.ok) return `ERROR: ${r.err.split("\n").find((l) => /ERROR/.test(l))}`; const v = r.out.split("\n").map((l) => l.split("|")).filter((x) => x[1] === "VEREDICTO"); return v.length === 1 ? v[0][4] : `VEREDICTOS=${v.length}`; };
const pre = (d) => ver(d, PRE), post = (d) => ver(d, POST);
const aplicar = (d) => correr(d, M385, true);
const tipos = (d) => q(d, "select array_to_string(array(select m[1] from regexp_matches(substring(pg_get_constraintdef(oid) from 'ARRAY\\[(.*)\\]'), '''([^'']+)''', 'g') m order by 1), ',') from pg_constraint where conrelid = 'public.avisos'::regclass and conname = 'avisos_tipo_check'").split(",").filter(Boolean);
const huella = (d) => q(d, "select md5(string_agg(p.oid::regprocedure::text || md5(replace(p.prosrc, chr(13), '')), ',' order by p.oid::regprocedure::text)) from pg_proc p where p.proname in ('f385_destinatarios_campana', 'f385_aviso_campana_rechazo')");

try {
  console.log("== Etapas: el preflight/postcheck 385 reconocen cada esquema ==");
  for (const [t, nom, rePre, rePost] of [[MAIN, "main sin soportes", /^NO APLICAR — .*354/, /^REVISAR/], [LISTO, "etapa 2 (sin 354)", /^NO APLICAR — .*354/, /^REVISAR/], [FINAL_A, "etapa 3 secuencia documentada", /^LISTA PARA APLICAR/, /^REVISAR/], [FINAL_B, "esquema tipo TEST + 354", /^LISTA PARA APLICAR/, /^REVISAR/]]) {
    const d = copia(t); const a = pre(d), b = post(d); reg(`E-${nom.split(" ")[0]}${nom.length}`, `${nom}: preflight «${a.slice(0, 40)}…»`, rePre.test(a) && rePost.test(b), `${a} || ${b}`);
  }
  console.log("== Aplicar 385: unión de tipos que no encoge, idempotencia, filas intactas ==");
  for (const [t, nom] of [[FINAL_A, "secuencia documentada"], [FINAL_B, "esquema tipo TEST (CHECK de 7 tipos)"]]) {
    const d = copia(t); const antes = tipos(d);
    // una fila de cada tipo que se pueda sembrar sin columnas extra: deben sobrevivir intactas
    const sembrables = antes.filter((x) => x !== "compra_por_vencer" && x !== "cotizacion_publica");
    q(d, `set session_replication_role = replica; insert into public.avisos (usuario_id, tipo, numero_contrato) values ${sembrables.map((x) => `(gen_random_uuid(), '${x}', 'DTM-SIEMBRA')`).join(", ")};`);
    const filasAntes = q(d, "select md5(string_agg(id || tipo || numero_contrato, ',' order by id)) from public.avisos");
    const r = aplicar(d); const despues = tipos(d);
    reg(`A-${nom.split(" ")[0]}-union`, `${nom}: la 385 aplica, el CHECK = anterior ∪ {soporte_pago_rechazado} (${antes.length}→${despues.length}) y las filas siguen idénticas`, r.ok && JSON.stringify(despues) === JSON.stringify([...new Set([...antes, "soporte_pago_rechazado"])].sort()) && q(d, "select md5(string_agg(id || tipo || numero_contrato, ',' order by id)) from public.avisos") === filasAntes, `${r.err.split("\n").find((l) => /ERROR/.test(l)) ?? ""} ${antes} → ${despues}`);
    const insertables = despues.filter((x) => x !== "compra_por_vencer").every((x) => correr(d, `begin; set session_replication_role = replica; insert into public.avisos (usuario_id, tipo, numero_contrato) values (gen_random_uuid(), '${x}', 'DTM-SONDA'); rollback;`).ok);
    reg(`A-${nom.split(" ")[0]}-tipos`, `${nom}: todos los tipos que admitía siguen insertables`, insertables, "");
    const h = huella(d), r2 = aplicar(d);
    reg(`A-${nom.split(" ")[0]}-idem`, `${nom}: aplicarla dos veces no cambia nada; preflight SIN CAMBIOS y postcheck CORRECTA`, r2.ok && huella(d) === h && /^SIN CAMBIOS/.test(pre(d)) && /^CORRECTA/.test(post(d)), `${pre(d)} | ${post(d)}`);
  }
  console.log("== Mutaciones: preflight/postcheck reaccionan ==");
  const mut = (id, desc, sql, f) => { const d = copia(FINAL_A); aplicar(d); const r = correr(d, sql); const a = pre(d), b = post(d); reg(id, desc, r.ok && f(a, b), `${r.err.split("\n").find((l) => /ERROR/.test(l)) ?? ""} ${a.slice(0, 120)} || ${b.slice(0, 160)}`); };
  mut("M-trigger", "disparador deshabilitado → postcheck REVISAR y preflight ya no dice SIN CAMBIOS", "alter table public.soporte_rechazo_aviso disable trigger trg_f385_aviso_campana_rechazo;", (a, b) => /^REVISAR/.test(b) && /disparador/.test(b) && !/^SIN CAMBIOS/.test(a));
  mut("M-cuerpo", "función de destinatarios alterada → preflight NO APLICAR y postcheck REVISAR", "do $m$ begin execute regexp_replace(pg_get_functiondef(to_regprocedure('public.f385_destinatarios_campana(bigint)')), 'order by 1', 'order by 1 desc'); end $m$;", (a, b) => /^NO APLICAR/.test(a) && /^REVISAR/.test(b));
  mut("M-anon", "anon puede ejecutar los destinatarios → postcheck REVISAR (permisos)", "grant execute on function public.f385_destinatarios_campana(bigint) to anon;", (a, b) => /^REVISAR/.test(b) && /permisos/.test(b));
  mut("M-indice", "índice anti-duplicados eliminado → postcheck REVISAR", "drop index public.uq_avisos_soporte_rechazado;", (a, b) => /^REVISAR/.test(b) && /uq_avisos_soporte_rechazado/.test(b));
  mut("M-check", "CHECK recortado (sin solicitud_contrato) → postcheck REVISAR: se perdió un tipo de main", "alter table public.avisos drop constraint avisos_tipo_check; alter table public.avisos add constraint avisos_tipo_check check (tipo = any (array['soporte_pago_nuevo','soporte_pago_reemplazado','programa_comision_sin_configurar','interes_cotizacion_programa','soporte_pago_rechazado']));", (a, b) => /^REVISAR/.test(b) && /conserva los 5 tipos/.test(b));
  mut("M-destinatario", "aviso de campana dirigido a personal interno → postcheck REVISAR (solo cuentas de aliado)", "set session_replication_role = replica; insert into public.avisos (usuario_id, tipo, numero_contrato, soporte_id) values (gen_random_uuid(), 'soporte_pago_rechazado', 'DTM-1', 1);", (a, b) => /^REVISAR/.test(b) && /NO es una cuenta de aliado/.test(b));
  console.log("== Rollback ==");
  { const d = copia(FINAL_B); aplicar(d); q(d, "set session_replication_role = replica; insert into public.avisos (usuario_id, tipo, numero_contrato, soporte_id) select u.id, 'soporte_pago_rechazado', 'DTM-9', 5 from (select id from public.usuarios limit 0) u;");
    const t0 = tipos(d), r = correr(d, RB), a = pre(d);
    reg("R-1", "rollback retira disparador, funciones e índice; el CHECK queda como unión (no pierde tipos) y el preflight vuelve a proponer la 385", r.ok && JSON.stringify(tipos(d)) === JSON.stringify(t0) && /^LISTA PARA APLICAR/.test(a) && q(d, "select count(*) from pg_trigger where tgname = 'trg_f385_aviso_campana_rechazo'") === "0", `${r.err.split("\n").find((l) => /ERROR|NOTICE/.test(l)) ?? ""} ${a}`);
    const re = aplicar(d); reg("R-2", "reaplicar tras el rollback deja la base idéntica y correcta", re.ok && /^CORRECTA/.test(post(d)), post(d)); }
} finally { for (const d of creadas) { try { q("postgres", `drop database if exists ${d} with (force)`); } catch { /* ya no está */ } } }
writeFileSync(SALIDA, JSON.stringify({ total: res.length, fallos, res }, null, 2));
console.log(`${res.length - fallos}/${res.length} OK`);
process.exit(fallos ? 1 : 0);
