// PR #463 (alcance «soportes de pago») — pruebas NATIVAS (PostgreSQL desechable) de la secuencia SOLO-soportes 339 → 345 → 354, de su preflight/postcheck integral y de sus límites de recuperación.
// Uso: node alcance_soportes_463.mjs <contenedor> <main_pre339> <p339> <listo354> <final_a> <testlike_pre354> <final_b> <dir_migraciones> <dir_scripts> <salida.json>
//   main_pre339   = esquema SOLO de main (001→382), sin ninguna migración de soportes de este PR.
//   p339/listo354 = main + 339 / main + 339 + 345 (plantillas de verificación de etapas).   final_a = main + 339 + 345 + 354 (secuencia documentada).
//   testlike_pre354 = esquema mezclado «tipo TEST» (objetos heredados 327–349, 383, 384) SIN 354.   final_b = testlike + SOLO la 354 (nada se reaplica ni se quita).
// Todo sobre copias efímeras: ninguna plantilla ni base real se toca.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [CT, MAIN, P339, LISTO, FINAL_A, TESTLIKE, FINAL_B, DIR_MIG, DIR_SCR, SALIDA] = process.argv.slice(2);
if (!SALIDA) throw new Error("Uso: node alcance_soportes_463.mjs <ct> <main> <p339> <listo354> <final_a> <testlike> <final_b> <dir_mig> <dir_scripts> <salida.json>");
const ARGS = (db) => ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", db, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"];
const correr = (db, sql, unaTransaccion = false) => { const a = ARGS(db); if (unaTransaccion) a.push("-1"); const r = spawnSync("docker", a, { input: sql, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }); return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: r.stderr ?? "" }; };
const q = (db, sql) => { const r = correr(db, sql); if (!r.ok) throw new Error(`SQL falló en ${db}: ${r.err.split("\n").find((l) => /ERROR/.test(l)) ?? r.err}`); return r.out; };
const leer = (d, f) => readFileSync(join(d, f), "utf8");
const MIG = { 339: leer(DIR_MIG, "20260601000339_soportes_pago_cupo_adicional.sql"), 345: leer(DIR_MIG, "20260601000345_soportes_pago_rechazo.sql"), 354: leer(DIR_MIG, "20260601000354_soportes_eliminar_aceptar.sql") };
const PRE = leer(DIR_SCR, "preflight_463_soporte_alcance.sql"), POST = leer(DIR_SCR, "postcheck_463_soporte_alcance.sql");
const RB = { 339: leer(DIR_SCR, "rollback_339_soportes_cupo_adicional.sql"), 345: leer(DIR_SCR, "rollback_345_soportes_pago_rechazo.sql"), 354: leer(DIR_SCR, "rollback_354_soportes_eliminar_aceptar.sql") };
const PC = { 339: leer(DIR_SCR, "postcheck_339_soportes_cupo_adicional.sql"), 345: leer(DIR_SCR, "postcheck_345_soportes_pago_rechazo.sql"), 354: leer(DIR_SCR, "postcheck_354_soportes_eliminar_aceptar.sql") };

const resultados = []; let fallos = 0;
const registrar = (id, desc, ok, det = "") => { if (!ok) fallos++; resultados.push({ id, descripcion: desc, ok, detalle: String(det).slice(0, 500) }); console.log(`${ok ? "OK    " : "FALLÓ "} ${id} · ${desc}${ok ? "" : `\n         ${String(det).slice(0, 500)}`}`); };
const creadas = []; let n = 0;
const copia = (plantilla) => { const db = `a463_${process.pid}_${++n}`; q("postgres", `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${plantilla}' and pid <> pg_backend_pid()`); q("postgres", `create database ${db} template ${plantilla}`); creadas.push(db); return db; };
const veredicto = (db, sql) => { const r = correr(db, sql); if (!r.ok) return { v: `ERROR: ${r.err.split("\n").find((l) => /ERROR/.test(l))}`, filas: [] }; const f = r.out.split("\n").map((l) => l.split("|")); const v = f.filter((x) => x[1] === "VEREDICTO"); return { v: v.length === 1 ? v[0][4] : `VEREDICTOS=${v.length}`, filas: f }; };
const pre = (db) => veredicto(db, PRE).v, post = (db) => veredicto(db, POST).v;
const aplicar = (db, m) => { const r = correr(db, MIG[m], true); return r; };
const huella = (db) => q(db, `select md5(string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace s on s.oid = p.pronamespace and s.nspname = 'public' where p.proname ~ '(soporte|^f281|^f354)' or p.proname = 'registrar_abono_con_soporte'`);
const huellaResto = (db) => q(db, `select md5(string_agg(x, ',' order by x)) from (select 'f:' || p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) as x from pg_proc p join pg_namespace s on s.oid = p.pronamespace and s.nspname = 'public' where not (p.proname ~ '(soporte|^f281|^f354)' or p.proname = 'registrar_abono_con_soporte') union all select 't:' || c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace and s.nspname = 'public' where c.relkind = 'r' and c.relname not in ('soporte_rechazo_aviso')) t`);
const cuenta = (db, t) => Number(q(db, `select count(*) from ${t}`));

try {
  console.log("== Etapas: preflight/postcheck integrales sobre cada esquema ==");
  const ETAPAS = [[MAIN, "etapa 0 (solo main)", /^LISTA PARA APLICAR — etapa 0 .*339 → 345 → 354/, false], [P339, "etapa 1 (+339)", /^LISTA PARA APLICAR — etapa 1 .*345 → 354.*NO repetir la 339/, false], [LISTO, "etapa 2 (+339+345)", /^LISTA PARA APLICAR — etapa 2 .*SOLO la 354.*NO repetir 339 ni 345/, false],
    [FINAL_A, "etapa 3 (+354) secuencia documentada", /^SIN CAMBIOS — la cadena de soportes/, true], [TESTLIKE, "esquema mezclado tipo TEST sin 354", /^LISTA PARA APLICAR — etapa 2 .*SOLO la 354/, false], [FINAL_B, "esquema mezclado tipo TEST + SOLO la 354", /^SIN CAMBIOS — la cadena de soportes/, true]];
  let k = 0;
  for (const [t, nombre, re, final] of ETAPAS) { const db = copia(t); const v = pre(db), p = post(db); registrar(`ET-${++k}`, `${nombre}: preflight «${v.slice(0, 60)}…»; postcheck ${final ? "CORRECTA" : "REVISAR (no es la etapa final)"}`, re.test(v) && (final ? /^CORRECTA/.test(p) : /^REVISAR/.test(p)), `${v} || ${p}`); }

  console.log("== Secuencia documentada desde main sin tocar: cada paso cambia el veredicto como se anuncia ==");
  let db = copia(MAIN);
  const pasos = [[339, /etapa 1/], [345, /etapa 2/], [354, /^SIN CAMBIOS/]];
  for (const [m, re] of pasos) { const r = aplicar(db, m); const v = pre(db); registrar(`SEC-${m}`, `aplicar ${m} (una transacción) → preflight pasa a «${v.slice(0, 55)}…»`, r.ok && re.test(v), `${r.err.split("\n").find((l) => /ERROR/.test(l)) ?? ""} | ${v}`); const pc = correr(db, PC[m]); registrar(`SEC-${m}-postcheck`, `postcheck_${m} individual tras aplicarla`, pc.ok && /^(CORRECTA|OK)/.test(veredicto(db, PC[m]).v) , veredicto(db, PC[m]).v); }
  registrar("SEC-final", "tras la secuencia: postcheck integral CORRECTA", /^CORRECTA/.test(post(db)), post(db));
  const hA = huella(db);

  console.log("== El esquema mezclado tipo TEST + SOLO la 354 queda IDÉNTICO en soportes y no pierde nada heredado ==");
  const dbB = copia(TESTLIKE); const antes = huellaResto(dbB), antesTablas = cuenta(dbB, "pg_catalog.pg_tables where schemaname = 'public'"); aplicar(dbB, 354);
  registrar("MIX-1", "las funciones de soporte tras 339→345→354 sobre main son IDÉNTICAS (md5 por función) a las de TEST-like + solo la 354", huella(dbB) === hA, `${huella(dbB)} vs ${hA}`);
  registrar("MIX-2", "la 354 NO toca nada heredado: mismas funciones (md5) y tablas fuera del conjunto de soportes antes y después (conjuntos, solicitudes, guardas, historial TRM…)", huellaResto(dbB) === antes, `${antes} vs ${huellaResto(dbB)}`);
  registrar("MIX-3", "TEST-like: las guardias de identidad de 384 siguen habilitadas tras la 354", Number(q(dbB, "select count(*) from pg_trigger where tgname = 'trg_contrato_guarda' and tgenabled <> 'O'")) === 0 && Number(q(dbB, "select count(*) from pg_trigger where tgname = 'trg_contrato_guarda'")) > 40, q(dbB, "select count(*) from pg_trigger where tgname = 'trg_contrato_guarda'"));

  console.log("== Lo que NO se debe repetir ==");
  for (const [base, m, etiqueta] of [[LISTO, 339, "339 sobre la etapa 2"], [FINAL_A, 339, "339 sobre la etapa 3"], [FINAL_A, 345, "345 sobre la etapa 3"]]) {
    const d = copia(base), h0 = huella(d), r = aplicar(d, m);
    registrar(`REP-${etiqueta.replace(/\W+/g, "")}`, `reaplicar la ${etiqueta} ABORTA sola («no es la de la migración…») y no cambia nada`, !r.ok && /No se reemplaza una versión distinta|no es la de la migración|NO es la de la migración/.test(r.err) && huella(d) === h0 && /^(SIN CAMBIOS|LISTA PARA APLICAR)/.test(pre(d)), r.err.split("\n").find((l) => /ERROR/.test(l)));
  }
  { const d = copia(FINAL_A), h0 = huella(d), r = aplicar(d, 354); registrar("REP-354", "reaplicar la 354 sobre la etapa 3 es idempotente: no falla, no cambia ninguna función y el postcheck sigue CORRECTA", r.ok && huella(d) === h0 && /^CORRECTA/.test(post(d)), r.err.split("\n").find((l) => /ERROR/.test(l)) ?? ""); }

  console.log("== Mutaciones: el preflight/postcheck integral reaccionan a lo que no reconocen ==");
  const cuerpo = (d, f) => q(d, `select pg_get_functiondef(to_regprocedure('public.${f}'))`);
  const mut = (id, desc, base, sql, verifica, usarPost = false) => { const d = copia(base); const r = correr(d, sql); const v = usarPost ? post(d) : pre(d); registrar(id, desc, r.ok && verifica(v), `${r.err.split("\n").find((l) => /ERROR/.test(l)) ?? ""} ${v}`); };
  mut("MU-1", "etapa 2 con soporte_rechazar alterada (definición desconocida): NO APLICAR y la nombra", LISTO, `create or replace function public.soporte_rechazar(p_id bigint, p_actor uuid, p_motivo text) returns jsonb language sql as $$ select '{}'::jsonb $$;`, (v) => /^NO APLICAR — definiciones incompatibles/.test(v) && v.includes("soporte_rechazar"));
  mut("MU-2", "mezcla de etapas (la 354 aplicada pero f281_soportes_update de la 345): NO APLICAR", FINAL_A, `create or replace function public.f281_soportes_update() returns trigger language plpgsql as $$ begin return new; end $$;`, (v) => /^NO APLICAR — definiciones incompatibles/.test(v) && v.includes("f281_soportes_update"));
  mut("MU-3", "falta registrar_abono_moneda (313) en main: NO APLICAR por dependencia", LISTO, `drop function public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text);`, (v) => /^NO APLICAR — falta una dependencia de main/.test(v) && v.includes("313"));
  mut("MU-4", "sin el bucket privado soportes-pago: NO APLICAR por dependencia", LISTO, `delete from storage.objects where bucket_id = 'soportes-pago'; delete from storage.buckets where id = 'soportes-pago';`, (v) => /^NO APLICAR — falta una dependencia de main/.test(v) && v.includes("bucket"));
  mut("MU-5", "una función base de la 281 modificada (soporte_registrar): NO APLICAR sin reemplazar", MAIN, `do $m$ begin execute regexp_replace(pg_get_functiondef(to_regprocedure('public.soporte_registrar(text,uuid,text,text,text,bigint,text)')), 'begin', 'begin /* alterada a propósito */', 'i'); end $m$;`, (v) => /^NO APLICAR — una función base de soportes/.test(v) && v.includes("soporte_registrar"));
  mut("MU-6", "etapa 1 con la 345 aplicada a medias (existe soporte_rechazo_aviso pero el cuerpo de insert es el de la 339): NO APLICAR (mezcla)", P339, `create table public.soporte_rechazo_aviso (soporte_id bigint primary key);`, (v) => /^NO APLICAR — definiciones incompatibles/.test(v));
  mut("MU-7", "postcheck: anon puede ejecutar soporte_rechazar → REVISAR y lo nombra", FINAL_A, `grant execute on function public.soporte_rechazar(bigint,uuid,text) to anon;`, (v) => /^REVISAR/.test(v) && v.includes("soporte_rechazar"), true);
  mut("MU-8", "postcheck: RLS desactivada en soporte_rechazo_aviso → REVISAR", FINAL_A, `alter table public.soporte_rechazo_aviso disable row level security;`, (v) => /^REVISAR/.test(v) && v.includes("RLS"), true);
  mut("MU-9", "postcheck: trigger de actualización deshabilitado → REVISAR", FINAL_A, `alter table public.contrato_soportes_pago disable trigger trg_f281_soportes_update;`, (v) => /^REVISAR/.test(v) && v.includes("trg_f281_soportes_update"), true);
  mut("MU-10", "postcheck: índice único de corrección eliminado → REVISAR", FINAL_A, `drop index public.uq_soportes_corrige;`, (v) => /^REVISAR/.test(v) && v.includes("uq_soportes_corrige"), true);
  mut("MU-11", "postcheck: soporte aceptado apuntando a un abono de OTRO contrato → REVISAR (dato incoherente)", FINAL_A, `
    insert into public.ventas (numero_contrato, cliente, tenant, estado, precio_venta, moneda) values ('DTM-9701', 'C', 'mayorista', 'pendiente', 100, 'COP'), ('DTM-9702', 'C', 'mayorista', 'pendiente', 100, 'COP');
    insert into public.abonos (numero_contrato, cliente, fecha_abono, valor_abono, forma_pago, tenant) values ('DTM-9702', 'C', current_date, 50, 'efectivo', 'mayorista');
    set session_replication_role = replica;   -- solo para sembrar el dato incoherente
    insert into public.contrato_soportes_pago (numero_contrato, tenant, path, nombre_original, mime, size_bytes, sha256, subido_por, aceptado_en, aceptado_por, abono_id) select 'DTM-9701', 'mayorista', 'DTM-9701/x.pdf', 'x.pdf', 'application/pdf', 10, repeat('a', 64), gen_random_uuid(), now(), gen_random_uuid(), (select id from public.abonos where numero_contrato = 'DTM-9702' limit 1);`,
    (v) => /^REVISAR/.test(v) && v.includes("OTRO contrato"), true);
  mut("MU-12", "preflight en el esquema tipo TEST: los objetos heredados aparecen como INFO y NO bloquean", TESTLIKE, `select 1;`, (v) => /^LISTA PARA APLICAR — etapa 2/.test(v));
  console.log("== R463-N1: la dependencia financiera EXACTA (313) en ambos scripts, en cada etapa ==");
  const SIG = "public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)";
  const MUT313 = [
    ["falta", `drop function ${SIG};`],
    ["falta+señuelo", `drop function ${SIG}; create function public.registrar_abono_moneda(p_numero text) returns void language sql as $$ select 1 $$; grant execute on function public.registrar_abono_moneda(text) to service_role;`],
    ["sin-ejecución", `revoke execute on function ${SIG} from service_role;`],
    ["anon-puede", `grant execute on function ${SIG} to anon;`],
  ];
  const ETAPAS313 = [[MAIN, "etapa 0", false], [P339, "etapa 1", false], [LISTO, "etapa 2", false], [TESTLIKE, "tipo TEST etapa 2", false], [FINAL_A, "etapa 3", true], [FINAL_B, "tipo TEST etapa 3", true]];
  for (const [base, nombre, final] of ETAPAS313) for (const [m, sql] of MUT313) {
    const d = copia(base); const r = correr(d, sql); const v = pre(d), p = post(d);
    const bloqueaPre = /^NO APLICAR — falta una dependencia de main/.test(v) && v.includes("registrar_abono_moneda");
    const noPositivo = !/^(LISTA PARA APLICAR|SIN CAMBIOS)/.test(v);
    const postOk = final ? (/^REVISAR/.test(p) && p.includes("registrar_abono_moneda")) : /^REVISAR/.test(p);
    registrar(`N1-${nombre.replace(/\W+/g, "")}-${m}`, `${nombre} · dependencia 313 ${m}: preflight NO APLICAR (no positivo) y postcheck ${final ? "REVISAR nombrando la función" : "REVISAR"}`, r.ok && bloqueaPre && noPositivo && postOk, `${r.err.split("\n").find((l) => /ERROR/.test(l)) ?? ""} ${v.slice(0, 160)} || ${p.slice(0, 160)}`);
  }
  for (const [base, nombre, final, esperado] of [[MAIN, "etapa 0", false, /^LISTA PARA APLICAR — etapa 0/], [P339, "etapa 1", false, /^LISTA PARA APLICAR — etapa 1/], [LISTO, "etapa 2", false, /^LISTA PARA APLICAR — etapa 2/], [TESTLIKE, "tipo TEST etapa 2", false, /^LISTA PARA APLICAR — etapa 2/], [FINAL_A, "etapa 3", true, /^SIN CAMBIOS/], [FINAL_B, "tipo TEST etapa 3", true, /^SIN CAMBIOS/]]) {
    const d = copia(base); const v = pre(d), p = post(d), fila = veredicto(d, PRE).filas.find((x) => /313: registrar_abono_moneda/.test(x[1] ?? ""));
    registrar(`N1-intacta-${nombre.replace(/\W+/g, "")}`, `${nombre} · dependencia 313 intacta: el veredicto sigue siendo el esperado y el control la muestra OK`, esperado.test(v) && fila?.[4] === "OK" && (final ? /^CORRECTA/.test(p) : /^REVISAR/.test(p)), `${v.slice(0, 100)} | ${fila?.join("|")}`);
  }
  { // restaurar: el conjunto de grants de la 313 no se modificó por ninguna de las pruebas (las bases son copias; se verifica sobre una plantilla intacta)
    const d = copia(FINAL_A);
    registrar("N1-grants-intactos", "los scripts son de solo lectura: tras correr preflight y postcheck los privilegios de la 313 no cambian", (() => { const g0 = q(d, `select has_function_privilege('service_role', '${SIG}'::regprocedure, 'EXECUTE')::text || has_function_privilege('anon', '${SIG}'::regprocedure, 'EXECUTE') || has_function_privilege('authenticated', '${SIG}'::regprocedure, 'EXECUTE')`); pre(d); post(d); return q(d, `select has_function_privilege('service_role', '${SIG}'::regprocedure, 'EXECUTE')::text || has_function_privilege('anon', '${SIG}'::regprocedure, 'EXECUTE') || has_function_privilege('authenticated', '${SIG}'::regprocedure, 'EXECUTE')`) === g0 && g0 === "truefalsefalse"; })(), "");
  }
  { const d = copia(TESTLIKE); const f = veredicto(d, PRE).filas.find((x) => /objetos heredados/.test(x[1] ?? "")); registrar("MU-12b", "el preflight lista (sin exigirlos) los objetos heredados presentes en el esquema tipo TEST", !!f && /solicitudes_proveedor/.test(f[2]) && f[4] === "INFO", f?.join("|")); }

  console.log("== Recuperación y límites de reversa (sobre bases sintéticas vacías) ==");
  { const d = copia(FINAL_B); const r354 = correr(d, RB[354], true); const v1 = pre(d);
    registrar("RB-354", "rollback_354 devuelve la base a la etapa 2 (339 y 345 intactas) y el preflight integral lo reconoce", r354.ok && /etapa 2/.test(v1), `${r354.err.split("\n").find((l) => /ERROR/.test(l)) ?? ""} ${v1}`);
    const re = aplicar(d, 354); registrar("RB-354-reaplicar", "tras el rollback, la 354 se vuelve a aplicar sin tocar 339/345 y el resultado es idéntico", re.ok && huella(d) === hA && /^CORRECTA/.test(post(d)), re.err.split("\n").find((l) => /ERROR/.test(l)) ?? ""); }
  { const d = copia(FINAL_A); correr(d, RB[354], true); const r345 = correr(d, RB[345], true); const v = pre(d);
    registrar("RB-345", "rollback_345 (sin soportes rechazados) lleva a la etapa 1", r345.ok && /etapa 1/.test(v), `${r345.err.split("\n").find((l) => /ERROR/.test(l)) ?? ""} ${v}`);
    const r339 = correr(d, RB[339], true); const v0 = pre(d); registrar("RB-339", "rollback_339 lleva a la etapa 0 (solo main) y el preflight vuelve a proponer 339 → 345 → 354", r339.ok && /etapa 0/.test(v0), `${r339.err.split("\n").find((l) => /ERROR/.test(l)) ?? ""} ${v0}`); }
} finally {
  for (const d of creadas) { try { q("postgres", `drop database if exists ${d} with (force)`); } catch { /* ya no está */ } }
}
writeFileSync(SALIDA, JSON.stringify({ total: resultados.length, fallos, resultados }, null, 2));
console.log(`${resultados.length - fallos}/${resultados.length} OK`);
process.exit(fallos ? 1 : 0);
