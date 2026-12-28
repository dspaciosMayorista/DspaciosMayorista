// R380-1 — rollback 381 vs protections acquired AFTER the migration (signed cuenta de cobro, accepted #63 offer, issued invoice), on REAL PostgreSQL (Docker), synthetic data only.
// Base: template of the real chain 1->378 + 356 + 379 + seed_381_sintetico + migration 381 (default options). Scenarios (each on its own disposable copy of that post-apply base):
//   S1  apply -> later edits -> sign a cuenta de cobro / accept #63 / issue an invoice -> rollback: protected cells stay uppercase and are REPORTED, every other cell is restored exactly, edited cells are
//       refused, unrelated fields and frozen tables are unchanged, and the LIVE names still equal the names frozen in the new acceptance (not only "the frozen table checksum did not change").
//   S0  negative controls: with the guards stripped the same state IS broken (live != frozen) or the rollback aborts (defence in depth) -> the test detects the defect.
//   S2  ordinary exact rollback (nothing acquired) restores every cell; a second run is a no-op.
//   C1  signing IN FLIGHT when the rollback starts -> the rollback waits, sees it, protects it.   C2  signing PRE-READ before the rollback, blocked at INSERT while it runs, written after it -> REJECTED by guard 380
//       (CUENTA_COBRO_DESFASADA, nothing persisted); the retry succeeds and is consistent.   C2b the same with the read and the write as separate requests (the real app flow).   C3  #63 in flight.   C4  invoice in flight.
//   C5  invoice issued during the rollback.   F1/F2/F3  the same pre-read / wait / post-write scenarios during the FORWARD application of 381.   G  the 380 guard itself: refusals, no false rejection, negative control without it.
// Usage: node rollback381_proteccion_docker.mjs <repo app path> <container> <template> <out dir (outside Git)>
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const [repo, CT, PLANTILLA, OUT] = process.argv.slice(2);
if (!repo || !CT || !PLANTILLA || !OUT) throw new Error("usage: rollback381_proteccion_docker.mjs <repo app path> <container> <template> <out dir>");
if (path.resolve(OUT).replace(/\\/g, "/").includes("/.worktrees/")) throw new Error("Evidence must live outside Git.");
fs.mkdirSync(OUT, { recursive: true });
const mig = path.join(repo, "supabase", "migrations"), scr = path.join(repo, "supabase", "scripts");
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const F = (n) => fs.readdirSync(mig).find((f) => f.startsWith(`20260601000${n}_`));
const SUF = Math.random().toString(16).slice(2, 7), BASE = "r381b_" + SUF;
const PSQL = ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin"];
const args = (db, extra = []) => [...PSQL, "-d", db, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", ...extra];
const psql = (db, input, extra = []) => execFileSync("docker", args(db, extra), { input, encoding: "utf8", maxBuffer: 1 << 28 });
const psqlTry = (db, input) => { try { return { ok: true, out: psql(db, input) }; } catch (e) { return { ok: false, out: String(e.stderr || e.message) }; } };
const ultimaLinea = (t) => t.trim().split("\n").filter(Boolean).pop();
const q = (db, sql) => JSON.parse(psql(db, "select coalesce(json_agg(t), '[]'::json) from (" + sql.trim().replace(/;\s*$/, "") + "\n) t").trim());
const qm = (db, sqlMulti) => JSON.parse(ultimaLinea(psql(db, sqlMulti)));   // several statements; the LAST one returns one JSON value
const run = (db, input) => new Promise((resolve) => {   // concurrent session
  const t0 = Date.now(); let out = "", err = ""; const p = spawn("docker", args(db));
  p.stdout.on("data", (d) => out += d); p.stderr.on("data", (d) => err += d);
  p.on("close", (code) => resolve({ code, out, err, t0, t1: Date.now() })); p.stdin.end(input);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, fallos = 0; const registro = [];
const reg = (ok, texto, dato) => { total++; if (!ok) fallos++; registro.push({ ok, texto, dato }); console.log(`${ok ? "OK   " : "FALLO"} ${texto}${!ok && dato !== undefined ? "  -> " + JSON.stringify(dato).slice(0, 500) : ""}`); };

const ROLLBACK = leer(path.join(scr, "rollback_381_nombres_mayusculas_historico.sql"));
const VERIFY = leer(path.join(scr, "verify_firmas_vs_nombres_381_nombres_mayusculas_historico.sql"));
const SIN_GUARDA_CELDA = ROLLBACK.replace("        if prot then", "        if false then");
const SIN_AMBAS = SIN_GUARDA_CELDA.replace("  if prota is distinct from protb then", "  if false then");
const CON_PAUSA = (s) => ROLLBACK.replace("  -- Huella de los nombres de TODAS las filas hoy protegidas", `  perform pg_sleep(${s});\n  -- Huella de los nombres de TODAS las filas hoy protegidas`);
reg(SIN_GUARDA_CELDA !== ROLLBACK && SIN_AMBAS !== SIN_GUARDA_CELDA && CON_PAUSA(1) !== ROLLBACK, "test variants of the rollback were built (guards and the injection point were located in the script text)");

// ── Base: chain + 356 + 379 + seed + 381 (default: signed rows excluded) ─────────────────────────────────────────────────────────────────────
psql("postgres", `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${PLANTILLA}' and pid <> pg_backend_pid()`);
psql("postgres", `create database ${BASE} template ${PLANTILLA}`);
psql(BASE, leer(path.join(mig, F(356))), ["-1"]); psql(BASE, leer(path.join(mig, F(379))), ["-1"]); psql(BASE, leer(path.join(mig, F(380))), ["-1"]);
psql(BASE, leer(path.join(scr, "seed_381_sintetico.sql")));
const MIG381 = leer(path.join(mig, F(381)));
const PRE = "r381p_" + SUF; psql("postgres", `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${BASE}' and pid <> pg_backend_pid()`); psql("postgres", `create database ${PRE} template ${BASE}`);   // PRE = before 381 (forward scenarios)
const ap = psqlTry(BASE, MIG381);
reg(ap.ok, "migration 381 applied on the base (default options: signed rows excluded)", ap.out.slice(0, 300));
const nResp = q(BASE, "select count(*)::int n from p381_priv.respaldo")[0].n;
reg(nResp > 80, `backup holds ${nResp} cells`);
const IDS = q(BASE, `select (select id from public.aliados_b2b where numero_contrato = 'DTM-9002') as ab, (select aliado_id from public.aliados_b2b where numero_contrato = 'DTM-9002') as al,
                            (select aceptada_por::text from public.cuenta_cobro_aceptaciones limit 1) as usr, (select tenant from public.ventas where numero_contrato = 'DTM-9002') as tenant,
                            (select id from public.cuentas_por_pagar where numero_contrato = 'DTM-9001' order by id limit 1) as cxp, (select id from public.facturacion where numero_contrato = 'DTM-9002') as fac,
                            (select id from public.crm_contactos order by id limit 1) as crm`)[0];
reg(Object.values(IDS).every((v) => v), "fixtures located (ally commission row, user, payable, invoice row, CRM contact)", IDS);
reg(q(BASE, `select count(*)::int n from p381_priv.respaldo r where r.rollback_estado is not null or r.restaurado_en is not null`)[0].n === 0, "fresh backup: nothing restored or refused yet");
psql("postgres", `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${BASE}' and pid <> pg_backend_pid()`);

// ── Acquisitions AFTER 381 ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
let nDb = 0;
const nuevaBD = () => { const db = `r381s_${SUF}_${++nDb}`; psql("postgres", `create database ${db} template ${BASE}`); return db; };
const ADQ = {
  firmar: (sleepS = 0) => `begin;
select public.registrar_firma_aliado(${IDS.al}, 'firmas/r381-1.png', repeat('e', 64), 'image/png', 100, '${IDS.usr}'::uuid);
with v as (select v.cliente, ab.aliado as ab_aliado, al.nombre as al_nombre, coalesce(nullif(ag.nombre_comercial, ''), nullif(ag.razon_social, ''), 'D''SPACIOS TRAVEL') as razon_social
             from public.ventas v join public.aliados_b2b ab on ab.id = ${IDS.ab} join public.aliados al on al.id = ${IDS.al} join public.agencias ag on ag.tenant = v.tenant where v.numero_contrato = 'DTM-9002' limit 1),
     s as (select jsonb_build_object('v', '1', 'clave', 'ab:${IDS.ab}', 'numeroContrato', 'DTM-9002', 'concepto', 'Comisión por venta — Contrato DTM-9002 — Cliente ' || cliente,
                  'aliado', jsonb_build_object('id', ${IDS.al}, 'nombre', ab_aliado, 'titularCuenta', al_nombre), 'compania', jsonb_build_object('nombre', razon_social)) as snap from v)
select public.aceptar_cuenta_cobro('ab:${IDS.ab}', ${IDS.al}, snap, md5(snap::text) || md5(reverse(snap::text)), '${IDS.usr}'::uuid) from s;
${sleepS ? `select pg_sleep(${sleepS});` : ""}
commit;
select 'FIRMADA';`,
  aceptar63: (sleepS = 0) => `begin; set local session_replication_role = replica; set local app.p63_h = 'on';
update public.cuentas_por_pagar set aceptacion_63_id = 380001, obligacion_63 = 'receptivo', valor_cop_63 = valor_total where id = ${IDS.cxp};
${sleepS ? `select pg_sleep(${sleepS});` : ""}
commit;
select 'ACEPTADA63';`,
  facturar: (sleepS = 0) => `begin; update public.facturacion set numero_factura = 'FE-R381-0001', estado_dian = 'aceptada' where id = ${IDS.fac};
${sleepS ? `select pg_sleep(${sleepS});` : ""}
commit;
select 'FACTURADA';`,
  editar: `update public.crm_contactos set nombre = 'Nombre Editado Después Ñ' where id = ${IDS.crm}; update public.ventas set titular_nombre = 'Titular Editado Después' where numero_contrato = 'DTM-9001';`,
};
const TODAS = () => ADQ.firmar() + ADQ.aceptar63() + ADQ.facturar();

// ── Independent readers ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const celdas = (db) => q(db, `select id, tabla, columna, ruta, pk, valor_original, valor_nuevo, rollback_estado, rollback_detalle, restaurado_en is not null as restaurado from p381_priv.respaldo order by id`);
const vivos = (db) => Object.fromEntries(qm(db, `create temp table _viv(id bigint, vivo text);
do $f$ declare r record; v text; begin
  for r in select * from p381_priv.respaldo loop
    if r.ruta is null then execute format('select t.%I::text from public.%I t where %s', r.columna, r.tabla, p381_priv.pk_cond(r.tabla, 't', '$1')) into v using r.pk;
    elsif array_position(r.ruta, '*') is null then execute format('select (t.%I #>> $2) from public.%I t where %s', r.columna, r.tabla, p381_priv.pk_cond(r.tabla, 't', '$1')) into v using r.pk, r.ruta;
    else v := '#wildcard#'; end if;
    insert into _viv values (r.id, v);
  end loop; end $f$;
select json_agg(json_build_array(id, vivo)) from _viv`));
const digestNoNombres = (db) => qm(db, `create temp table _d(tabla text, h text);
do $f$ declare r record; h text; begin
  for r in select tabla, array_agg(distinct columna) as cols from p381_priv.respaldo group by tabla loop
    execute format('select md5(coalesce(string_agg(x, ''|'' order by x), '''')) from (select ((to_jsonb(t) - %L::text[]) - ''updated_at'' - ''rev'')::text x from public.%I t) s', r.cols, r.tabla) into h;
    insert into _d values (r.tabla, h);
  end loop; end $f$;
select json_object_agg(tabla, h) from _d`);
const CONGELADAS = ["contrato_condiciones", "cotizacion_opciones", "cotizacion_versiones", "cuenta_cobro_aceptaciones", "p63_oferta", "p63_aceptacion", "comision_plan", "armado_paquetes", "contrato_obligaciones_previstas", "abonos_anulados", "asiento_lineas", "contabilidad_movimientos", "cotizacion_comparativa_solicitudes", "aliado_firmas"];
const digestCongeladas = (db) => qm(db, `create temp table _c(tabla text, h text);
do $f$ declare t text; h text; begin
  foreach t in array ${"'{" + CONGELADAS.join(",") + "}'"}::text[] loop
    if to_regclass('public.' || t) is not null then execute format('select md5(coalesce(string_agg(to_jsonb(x)::text, ''|'' order by to_jsonb(x)::text), '''')) from public.%I x', t) into h; insert into _c values (t, h); end if;
  end loop; end $f$;
select json_object_agg(tabla, h) from _c`);
// Expected protected cells, computed HERE (independent of the rollback's own predicate): rows tied to the new signature, #63 acceptance and invoice
const protegidasEsperadas = (db, { firma = true, p63 = true, fact = true } = {}) => q(db, `select r.id from p381_priv.respaldo r where
  ${[
    firma && `(r.tabla = 'ventas' and r.columna in ('cliente', 'agencia_nombre', 'freelance_nombre') and r.pk ->> 'numero_contrato' = 'DTM-9002')`,
    firma && `(r.tabla = 'aliados_b2b' and r.columna = 'aliado' and exists (select 1 from public.aliados_b2b x where to_jsonb(x) @> r.pk and x.numero_contrato = 'DTM-9002'))`,
    firma && `(r.tabla = 'aliados' and r.columna = 'nombre' and (r.pk ->> 'id')::bigint = ${IDS.al})`,
    firma && `(r.tabla = 'agencias' and r.columna in ('razon_social', 'nombre_comercial') and exists (select 1 from public.agencias x where to_jsonb(x) @> r.pk and x.tenant = '${IDS.tenant}'))`,
    p63 && `(r.tabla = 'cuentas_por_pagar' and r.columna = 'proveedor' and (r.pk ->> 'id')::bigint = ${IDS.cxp})`,
    fact && `(r.tabla = 'facturacion' and r.columna = 'cliente' and (r.pk ->> 'id')::bigint = ${IDS.fac})`,
  ].filter(Boolean).join(" or ") || "false"} order by r.id`).map((x) => x.id);
const coherenciaFirma = (db) => q(db, `select (select snapshot from public.cuenta_cobro_aceptaciones where clave = 'ab:${IDS.ab}' order by version desc limit 1) as snap,
  (select cliente from public.ventas where numero_contrato = 'DTM-9002') as cliente, (select aliado from public.aliados_b2b where id = ${IDS.ab}) as aliado,
  (select nombre from public.aliados where id = ${IDS.al}) as titular, (select coalesce(nullif(nombre_comercial, ''), nullif(razon_social, ''), 'D''SPACIOS TRAVEL') from public.agencias where tenant = '${IDS.tenant}' limit 1) as compania`)[0];
const firmaCoincide = (c) => !!c.snap && c.snap.concepto.endsWith("Cliente " + c.cliente) && c.snap.aliado.nombre === c.aliado && c.snap.aliado.titularCuenta === c.titular && c.snap.compania.nombre === c.compania;
const verificar = (db) => { const out = psql(db, VERIFY).trim().split("\n").filter(Boolean).map((l) => l.split("|")); const resumen = out.find((r) => r[0] === "9999"); return { filas: out.filter((r) => r[0] === "1"), resumen }; };

async function escenarioProtegido(db, texto, { rollback = ROLLBACK } = {}) {
  psql(db, ADQ.editar); psql(db, TODAS());
  const antes = { dig: digestNoNombres(db), cong: digestCongeladas(db), coh: firmaCoincide(coherenciaFirma(db)) };
  const r = await run(db, rollback);
  return { r, antes, despues: r.code === 0 ? { dig: digestNoNombres(db), cong: digestCongeladas(db), coh: firmaCoincide(coherenciaFirma(db)) } : null };
}

// ── S1 ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
{
  const db = nuevaBD();
  const { r, antes, despues } = await escenarioProtegido(db, "S1");
  reg(r.code === 0, "S1 rollback ran to completion after sign + #63 acceptance + invoice + later edits", r.err.slice(0, 400));
  fs.writeFileSync(path.join(OUT, "S1_rollback_output.txt"), r.out + "\n--- stderr ---\n" + r.err);
  const E = new Set(protegidasEsperadas(db)); const cs = celdas(db); const viv = vivos(db);
  const ids = new Set(cs.map((c) => c.id));
  reg(antes.coh, "S1 precondition: the NEW acceptance names equal the live (uppercase) names before the rollback");
  reg(E.size >= 6, `S1 independent expectation: ${E.size} backup cells are tied to the new signature / #63 acceptance / invoice`, [...E]);
  const protOk = cs.filter((c) => E.has(c.id)).every((c) => c.rollback_estado === "rechazado_protegido" && !c.restaurado && viv[c.id] === c.valor_nuevo);
  reg(protOk, "S1 every protected cell: reported rechazado_protegido, NOT restored, live value still the uppercase one the signature/offer/invoice uses");
  const porMotivo = Object.fromEntries(["cuenta_cobro_firmada", "oferta_63_aceptada", "factura_emitida"].map((m) => [m, cs.filter((c) => (c.rollback_detalle ?? "").includes(m)).length]));
  reg(Object.values(porMotivo).every((v) => v >= 1), "S1 blocked restorations are reported by reason", porMotivo);
  reg(["cuenta_cobro_firmada", "oferta_63_aceptada", "factura_emitida"].every((m) => r.out.includes(m)), "S1 the rollback output lists the blocked cells (explicit report with reasons and example keys)");
  const editadas = cs.filter((c) => c.rollback_estado === "rechazado_editado_despues");
  reg(editadas.length === 2 && editadas.every((c) => viv[c.id] !== c.valor_original && viv[c.id] !== c.valor_nuevo), "S1 later edits remain protected: exactly the 2 edited cells refused and keep the edited value", editadas.map((c) => [c.tabla, c.columna]));
  const resto = cs.filter((c) => !E.has(c.id) && c.rollback_estado !== "rechazado_editado_despues" && viv[c.id] !== "#wildcard#");
  const malos = resto.filter((c) => c.rollback_estado !== "restaurado" || viv[c.id] !== c.valor_original);
  reg(malos.length === 0, `S1 ordinary exact rollback still works: ${resto.length} other cells restored to their exact original value`, malos.slice(0, 5).map((c) => [c.tabla, c.columna, c.rollback_estado]));
  reg(cs.every((c) => c.rollback_estado !== "rechazado_error"), "S1 no cell ended in rechazado_error (the #63 trigger was never needed as the safety net)");
  reg(JSON.stringify(antes.dig) === JSON.stringify(despues.dig), "S1 unrelated (non-name) columns unchanged by the rollback (independent digest over every table with backup cells)");
  reg(JSON.stringify(antes.cong) === JSON.stringify(despues.cong), "S1 frozen/signed tables unchanged by the rollback (content digest)");
  reg(despues.coh, "S1 LIVE names still equal the names frozen in the new acceptance (not inferred from the frozen-table checksum)");
  const v = verificar(db);
  reg(v.filas.filter((f) => f[1] === `ab:${IDS.ab}`).every((f) => f[4] === "OK"), "S1 verify script: the new account is OK", v.filas.filter((f) => f[1] === `ab:${IDS.ab}`));
  const fac = q(db, `select numero_factura, cliente = upper(cliente) as mayus from public.facturacion where id = ${IDS.fac}`)[0];
  reg(fac.numero_factura === "FE-R381-0001" && fac.mayus, "S1 the issued invoice kept its number and its uppercase client");
  const r2 = await run(db, ROLLBACK); const cs2 = celdas(db);
  reg(r2.code === 0 && JSON.stringify(cs2.map((c) => [c.id, c.rollback_estado, c.restaurado])) === JSON.stringify(cs.map((c) => [c.id, c.rollback_estado, c.restaurado])), "S1 second rollback run is a no-op for the blocked and refused cells (same states)");
  psql("postgres", `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()`);
  // S0 negative controls on a copy with the same acquisitions
  const db0 = nuevaBD();
  const n1 = await escenarioProtegido(db0, "S0a", { rollback: SIN_AMBAS });
  reg(n1.r.code === 0 && n1.antes.coh && !n1.despues.coh, "S0a NEGATIVE CONTROL (both guards stripped): the live name no longer equals the frozen one -> the test detects the invalidation", { code: n1.r.code, antes: n1.antes.coh, despues: n1.despues?.coh });
  reg(JSON.stringify(n1.antes.cong) === JSON.stringify(n1.despues.cong), "S0a note: the frozen-table checksum did NOT change even though the record was invalidated (a checksum alone proves nothing about live names)");
  const vv = verificar(db0);
  reg(vv.filas.some((f) => f[1] === `ab:${IDS.ab}` && f[4].startsWith("DISTINTO")), "S0a the verify script flags the invalidated account", vv.filas.filter((f) => f[1] === `ab:${IDS.ab}`));
  const db1 = nuevaBD();
  const n2 = await escenarioProtegido(db1, "S0b", { rollback: SIN_GUARDA_CELDA });
  reg(n2.r.code !== 0 && /ROLLBACK_381_PROTEGIDAS/.test(n2.r.err), "S0b defence in depth: with only the per-cell guard stripped the live-name digest of protected rows aborts the whole rollback");
  reg(celdas(db1).every((c) => !c.restaurado), "S0b the aborted rollback changed nothing (no cell restored)");
}

// ── S2: ordinary exact rollback, nothing acquired ──────────────────────────────────────────────────────────────────────────────────────────
{
  const db = nuevaBD(); const dig0 = digestNoNombres(db);
  const r = await run(db, ROLLBACK); const cs = celdas(db); const viv = vivos(db);
  reg(r.code === 0 && cs.every((c) => c.rollback_estado === "restaurado") && cs.filter((c) => viv[c.id] !== "#wildcard#").every((c) => viv[c.id] === c.valor_original), `S2 nothing acquired: all ${cs.length} cells restored exactly`, r.err.slice(0, 200));
  reg(JSON.stringify(dig0) === JSON.stringify(digestNoNombres(db)), "S2 non-name columns unchanged");
  const r2 = await run(db, ROLLBACK);
  reg(r2.code === 0 && celdas(db).every((c) => c.rollback_estado === "restaurado"), "S2 second run is a no-op");
}

// ── Concurrency ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
{ // C1 signing in flight when the rollback starts
  const db = nuevaBD(); psql(db, ADQ.editar); const cong0 = digestCongeladas(db);
  const A = run(db, ADQ.firmar(6)); await sleep(2000); const B = run(db, ROLLBACK); const [a, b] = await Promise.all([A, B]);
  const E = protegidasEsperadas(db, { p63: false, fact: false }); const cs = celdas(db); const viv = vivos(db);
  reg(a.out.includes("FIRMADA") && b.code === 0 && b.t1 >= a.t1 - 50 && b.t1 - b.t0 >= 3500, `C1 signing in flight: the rollback waited for the signer (${((b.t1 - b.t0) / 1000).toFixed(1)} s) and finished after it committed`, { a: a.err.slice(0, 200), b: b.err.slice(0, 300) });
  reg(E.length >= 4 && cs.filter((c) => E.includes(c.id)).every((c) => c.rollback_estado === "rechazado_protegido" && viv[c.id] === c.valor_nuevo), `C1 the ${E.length} cells tied to the signature committed meanwhile are protected and still uppercase`);
  reg(firmaCoincide(coherenciaFirma(db)), "C1 live names equal the names frozen in the new acceptance");
  reg(cs.filter((c) => !E.includes(c.id) && c.rollback_estado === "restaurado").length > 50, "C1 the rest of the rollback still restored the other cells");
}
{ // C3 #63 acceptance in flight
  const db = nuevaBD();
  const A = run(db, ADQ.aceptar63(6)); await sleep(2000); const B = run(db, ROLLBACK); const [a, b] = await Promise.all([A, B]);
  const cs = celdas(db); const c = cs.find((x) => x.tabla === "cuentas_por_pagar" && (x.pk.id === IDS.cxp));
  reg(a.out.includes("ACEPTADA63") && b.code === 0 && b.t1 - b.t0 >= 3500 && c && c.rollback_estado === "rechazado_protegido" && /oferta_63_aceptada/.test(c.rollback_detalle), `C3 #63 acceptance in flight: the rollback waited (${((b.t1 - b.t0) / 1000).toFixed(1)} s), saw it and reported the payable as protected (not rechazado_error)`, { a: a.err.slice(0, 200), b: b.err.slice(0, 300), estado: c?.rollback_estado });
  reg(q(db, `select proveedor = upper(proveedor) as m from public.cuentas_por_pagar where id = ${IDS.cxp}`)[0].m, "C3 the accepted payable keeps its uppercase supplier");
}
{ // C4 invoice in flight
  const db = nuevaBD();
  const A = run(db, ADQ.facturar(6)); await sleep(2000); const B = run(db, ROLLBACK); const [a, b] = await Promise.all([A, B]);
  const c = celdas(db).find((x) => x.tabla === "facturacion" && x.pk.id === IDS.fac);
  reg(a.out.includes("FACTURADA") && b.code === 0 && b.t1 - b.t0 >= 3500 && c && c.rollback_estado === "rechazado_protegido", `C4 invoice in flight: the rollback waited (${((b.t1 - b.t0) / 1000).toFixed(1)} s) and protected the client of the issued invoice`, { a: a.err.slice(0, 200), b: b.err.slice(0, 300), estado: c?.rollback_estado });
  reg(q(db, `select numero_factura = 'FE-R381-0001' and cliente = upper(cliente) as m from public.facturacion where id = ${IDS.fac}`)[0].m, "C4 invoice number set and client still uppercase");
}
{ // C5 invoice issued during the rollback
  const db = nuevaBD(); const orig = q(db, `select valor_original from p381_priv.respaldo where tabla = 'facturacion' and columna = 'cliente' and (pk ->> 'id')::bigint = ${IDS.fac}`)[0].valor_original;
  const B = run(db, CON_PAUSA(9)); await sleep(3000); const A = run(db, ADQ.facturar(0)); const [b, a] = await Promise.all([B, A]);
  const f = q(db, `select numero_factura, cliente from public.facturacion where id = ${IDS.fac}`)[0];
  reg(b.code === 0 && a.out.includes("FACTURADA") && a.t1 >= b.t1 - 50 && f.numero_factura === "FE-R381-0001" && f.cliente === orig, `C5 invoice issued during the rollback waited for it (${((a.t1 - b.t1) / 1000).toFixed(1)} s) and was issued on the already restored name: consistent, nothing invalidated`, { f, a: a.err.slice(0, 200), b: b.err.slice(0, 200) });
}

// ── 380 guard helpers: the app reads the names (snapshot) in one request and writes in another; here both shapes are reproduced ──────────────────
const snapVivo = (db) => q(db, `with v as (select v.cliente, ab.aliado as ab_aliado, al.nombre as al_nombre, coalesce(nullif(ag.nombre_comercial, ''), nullif(ag.razon_social, ''), 'D''SPACIOS TRAVEL') as comp
             from public.ventas v join public.aliados_b2b ab on ab.id = ${IDS.ab} join public.aliados al on al.id = ${IDS.al} join public.agencias ag on ag.tenant = v.tenant where v.numero_contrato = 'DTM-9002' limit 1)
  select jsonb_build_object('v', '1', 'clave', 'ab:${IDS.ab}', 'numeroContrato', 'DTM-9002', 'concepto', 'Comisión por venta — Contrato DTM-9002 — Cliente ' || cliente,
         'aliado', jsonb_build_object('id', ${IDS.al}, 'nombre', ab_aliado, 'titularCuenta', al_nombre), 'compania', jsonb_build_object('nombre', comp)) as snap from v`)[0].snap;
const firmarSnap = (snap, clave = `ab:${IDS.ab}`) => { const j = JSON.stringify(snap); return `begin;
select public.registrar_firma_aliado(${IDS.al}, 'firmas/r381-1.png', repeat('e', 64), 'image/png', 100, '${IDS.usr}'::uuid);
select public.aceptar_cuenta_cobro('${clave}', ${IDS.al}, $j$${j}$j$::jsonb, '${crypto.createHash("sha256").update(j).digest("hex")}', '${IDS.usr}'::uuid);
commit;
select 'FIRMADA';`; };
const nAcept = (db, clave = `ab:${IDS.ab}`) => q(db, `select count(*)::int n from public.cuenta_cobro_aceptaciones where clave = '${clave}'`)[0].n;
const nFirmasNuevas = (db) => q(db, `select count(*)::int n from public.aliado_firmas where sha256 = repeat('e', 64)`)[0].n;
const rechazada = (res) => res.code !== 0 && /CUENTA_COBRO_DESFASADA/.test(res.err) && /Recarga la cuenta de cobro/.test(res.err);
const MIG381_PAUSA = (s) => MIG381.replace("  -- Huellas ANTES", `  perform pg_sleep(${s});\n  -- Huellas ANTES`);
const nuevaPre = () => { const db = `r381s_${SUF}_${++nDb}`; psql("postgres", `create database ${db} template ${PRE}`); return db; };

{ // C2 — PRE-READ signature, blocked at INSERT while the rollback runs, written after it: the guard rejects it; nothing inconsistent is persisted
  const db = nuevaBD(); psql(db, ADQ.editar);
  const B = run(db, CON_PAUSA(9)); await sleep(3000); const A = run(db, ADQ.firmar(0)); const [b, a] = await Promise.all([B, A]);
  reg(b.code === 0 && a.t1 >= b.t1 - 50 && rechazada(a), `C2 signature pre-read before the rollback and written after it is REJECTED at the insert (CUENTA_COBRO_DESFASADA + reload hint); it had waited for the rollback (${((a.t1 - b.t1) / 1000).toFixed(1)} s after it)`, { a: a.err.slice(0, 300), b: b.err.slice(0, 200) });
  reg(nAcept(db) === 0 && nFirmasNuevas(db) === 0, "C2 NOTHING inconsistent persisted: no acceptance and no signature image row (the whole signer transaction rolled back)");
  const cs = celdas(db); const viv = vivos(db);
  reg(cs.filter((c) => c.rollback_estado === "restaurado").length > 50 && cs.filter((c) => c.tabla === "ventas" && c.columna === "cliente" && c.pk.numero_contrato === "DTM-9002").every((c) => viv[c.id] === c.valor_original), "C2 the rollback itself completed normally (names restored)");
  const a2 = await run(db, ADQ.firmar(0));
  reg(a2.out.includes("FIRMADA") && nAcept(db) === 1 && firmaCoincide(coherenciaFirma(db)), "C2 the retry (re-reading the live names) is accepted and is CONSISTENT with the live names");
  const v = verificar(db); reg(v.filas.filter((f) => f[1] === `ab:${IDS.ab}`).every((f) => f[4] === "OK"), "C2 verify script: the retried account is OK", v.filas.filter((f) => f[1] === `ab:${IDS.ab}`));
}
{ // C2b — the real app flow: read in one request, rollback completes, write in another request
  const db = nuevaBD(); psql(db, ADQ.editar); const stale = snapVivo(db);
  const rb = await run(db, ROLLBACK);
  const a = await run(db, firmarSnap(stale));
  reg(rb.code === 0 && rechazada(a) && nAcept(db) === 0, "C2b separate read and write: the stale snapshot (uppercase) written after the rollback restored the names is rejected; nothing persisted", { a: a.err.slice(0, 300) });
  const fresh = snapVivo(db); const a2 = await run(db, firmarSnap(fresh));
  reg(a2.out.includes("FIRMADA") && firmaCoincide(coherenciaFirma(db)), "C2b a snapshot re-read after the rollback is accepted and consistent");
}
{ // F1 — forward application: pre-read (mixed) signature blocked at INSERT while 381 runs, written after it
  const db = nuevaPre();
  const B = run(db, MIG381_PAUSA(9)); await sleep(3000); const A = run(db, ADQ.firmar(0)); const [b, a] = await Promise.all([B, A]);
  reg(b.code === 0 && a.t1 >= b.t1 - 50 && rechazada(a) && nAcept(db) === 0 && nFirmasNuevas(db) === 0, `F1 forward 381: the signature pre-read with the OLD names and written after the migration converted them is REJECTED; nothing persisted (waited ${((a.t1 - b.t1) / 1000).toFixed(1)} s)`, { a: a.err.slice(0, 300), b: b.err.slice(0, 300) });
  const a2 = await run(db, ADQ.firmar(0));
  reg(a2.out.includes("FIRMADA") && firmaCoincide(coherenciaFirma(db)), "F1 the retry reads the converted names and is accepted, consistent with the live names");
  const E = q(db, `select count(*)::int n from p381_priv.respaldo r where r.tabla = 'ventas' and r.columna = 'cliente' and r.pk ->> 'numero_contrato' = 'DTM-9002'`)[0].n;
  reg(E === 1, "F1 the migration converted that contract's client (the signature did not exist when it ran)");
}
{ // F2 — forward application, read and write as separate requests
  const db = nuevaPre(); const stale = snapVivo(db);
  const ap2 = await run(db, MIG381); const a = await run(db, firmarSnap(stale));
  reg(ap2.code === 0 && rechazada(a) && nAcept(db) === 0, "F2 forward 381, separate read and write: the snapshot with the old names written after the migration is rejected; nothing persisted", { a: a.err.slice(0, 300) });
  const a2 = await run(db, firmarSnap(snapVivo(db)));
  reg(a2.out.includes("FIRMADA") && firmaCoincide(coherenciaFirma(db)), "F2 a fresh snapshot is accepted and consistent");
}
{ // F3 — forward application while a VALID signature is in flight: 381 waits, sees it and skips (protects) the tied rows
  const db = nuevaPre();
  const A = run(db, ADQ.firmar(6)); await sleep(2000); const B = run(db, MIG381); const [a, b] = await Promise.all([A, B]);
  const om = q(db, `select count(*)::int n from p381_priv.omitido where motivo = 'cuenta_cobro_firmada' and tabla = 'ventas' and pk ->> 'numero_contrato' = 'DTM-9002'`)[0].n;
  reg(a.out.includes("FIRMADA") && b.code === 0 && b.t1 - b.t0 >= 3500 && om >= 1 && nAcept(db) === 1 && firmaCoincide(coherenciaFirma(db)), `F3 signature in flight when 381 starts: 381 waited (${((b.t1 - b.t0) / 1000).toFixed(1)} s), saw it, skipped the tied rows (omitido) and live names equal the frozen ones`, { a: a.err.slice(0, 200), b: b.err.slice(0, 300), om });
}
{ // G — the guard itself
  const dbPre = nuevaPre(); psql(dbPre, "drop trigger trg_cuenta_cobro_nombres_vigentes on public.cuenta_cobro_aceptaciones");
  const sin380 = await run(dbPre, MIG381);
  reg(sin380.code !== 0 && /M381_REQUIERE_380/.test(sin380.err) && q(dbPre, "select to_regclass('p381_priv.respaldo') is null as n")[0].n, "G1 381 refuses to run without the 380 guard (nothing applied)");
  const dbB = nuevaBD(); psql(dbB, "drop trigger trg_cuenta_cobro_nombres_vigentes on public.cuenta_cobro_aceptaciones");
  const rbSin = await run(dbB, ROLLBACK);
  reg(rbSin.code !== 0 && /ROLLBACK_381_REQUIERE_380/.test(rbSin.err) && celdas(dbB).every((c) => !c.restaurado), "G2 the rollback refuses to run without the 380 guard (nothing restored)");
  // G3 negative control: same pre-read/wait/post-write as C2 WITHOUT the guard -> the inconsistent acceptance IS persisted (this is what 380 closes)
  const dbN = nuevaBD(); psql(dbN, ADQ.editar); psql(dbN, "drop trigger trg_cuenta_cobro_nombres_vigentes on public.cuenta_cobro_aceptaciones");
  const SIN_REQ380 = (t) => t.replace("  if not exists (select 1 from pg_trigger where tgrelid = to_regclass('public.cuenta_cobro_aceptaciones') and tgname = 'trg_cuenta_cobro_nombres_vigentes'", "  if false and not exists (select 1 from pg_trigger where tgrelid = to_regclass('public.cuenta_cobro_aceptaciones') and tgname = 'trg_cuenta_cobro_nombres_vigentes'");
  const B = run(dbN, SIN_REQ380(CON_PAUSA(9))); await sleep(3000); const A = run(dbN, ADQ.firmar(0)); const [b, a] = await Promise.all([B, A]);
  const vN = verificar(dbN);
  reg(b.code === 0 && a.out.includes("FIRMADA") && nAcept(dbN) === 1 && !firmaCoincide(coherenciaFirma(dbN)) && vN.filas.some((f) => f[1] === `ab:${IDS.ab}` && f[4].startsWith("DISTINTO")), "G3 NEGATIVE CONTROL without the guard: the same scenario persists an acceptance whose frozen names differ from the live ones (the defect 380 closes)", { b: b.err.slice(0, 200), a: a.err.slice(0, 200) });
  // G4 no false rejection: unrelated alias, absent contract, absent ally, 'cu:' key of another contract life
  const dbOk = nuevaBD();
  const snap0 = snapVivo(dbOk);
  const casos = [
    ["profile-like ally name unrelated to any live candidate", { ...snap0, aliado: { ...snap0.aliado, nombre: "Nombre Del Perfil Sin Relación" } }, `ab:${IDS.ab}`],
    ["contract that does not exist in ventas", { ...snap0, clave: "ab:777001", numeroContrato: "DTM-NO-EXISTE", concepto: "Comisión por venta — Contrato DTM-NO-EXISTE — Cliente Quien Sea", aliado: { ...snap0.aliado, nombre: "Quien Sea", titularCuenta: null }, compania: { nombre: "Otra Compañía" } }, "ab:777001"],
    ["'cu:' account of another life of the contract number", { ...snap0, clave: "cu:00000000-0000-0000-0000-000000000001", concepto: "Comisión por venta — Contrato DTM-9002 — Cliente De Otra Vida", compania: { nombre: "Compañía De Otra Vida" } }, "cu:00000000-0000-0000-0000-000000000001"],
  ];
  for (const [txt, snap, clave] of casos) { const x = await run(dbOk, firmarSnap(snap, clave)); reg(x.out.includes("FIRMADA") && nAcept(dbOk, clave) === 1, `G4 no false rejection: ${txt}`, x.err.slice(0, 250)); }
  const upd = psqlTry(dbOk, "update public.cuenta_cobro_aceptaciones set snapshot_hash = repeat('f', 64) where clave = 'ab:" + IDS.ab + "'");
  reg(!upd.ok && /no se modifica ni se borra/.test(upd.out), "G5 the acceptance table stays immutable (318 untouched)");
  const trg = q(dbOk, `select tgname from pg_trigger where tgrelid = 'public.cuenta_cobro_aceptaciones'::regclass and not tgisinternal order by 1`).map((x) => x.tgname);
  reg(trg.includes("trg_cuenta_cobro_aceptaciones_inmutable") && trg.includes("trg_cuenta_cobro_nombres_vigentes") && trg.includes("trg_auditoria"), "G6 triggers on the acceptance table: 318's immutability and audit are intact next to the 380 guard", trg);
}

// ── Clean up and result ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
for (let i = 1; i <= nDb; i++) psql("postgres", `drop database if exists r381s_${SUF}_${i} with (force)`);
psql("postgres", `drop database if exists ${BASE} with (force)`); psql("postgres", `drop database if exists ${PRE} with (force)`);
fs.writeFileSync(path.join(OUT, "99_resultado_rollback381_proteccion.json"), JSON.stringify({ total, fallos, registro }, null, 1));
console.log(`\n${total - fallos}/${total} controles OK`);
process.exit(fallos ? 1 : 0);
