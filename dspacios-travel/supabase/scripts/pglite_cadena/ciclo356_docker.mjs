// 356 lifecycle on REAL PostgreSQL (Supabase image in Docker): same controls as ciclo356.mjs (PGlite), over a template built from the real chain 1->378 WITHOUT 356.
// A disposable database is created from the template and dropped at the end.
// Usage: node ciclo356_docker.mjs <repo dspacios-travel path> <container> <template>      Exit code is non-zero when any control fails.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const repo = process.argv[2], CT = process.argv[3], PLANTILLA = process.argv[4];
const mig = path.join(repo, "supabase", "migrations");
const scr = path.join(repo, "supabase", "scripts");
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const F356 = fs.readdirSync(mig).find((f) => f.startsWith("20260601000356_"));
const MD5_288 = "edc9975010746e53e4af6a75ad9763dc";
const DB = "e356_" + Math.random().toString(16).slice(2, 8);
const psql = (base, entrada, extra = []) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", base, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", ...extra], { input: entrada, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1 << 26 });
psql("postgres", "select pg_terminate_backend(pid) from pg_stat_activity where datname = '" + PLANTILLA + "' and pid <> pg_backend_pid()");
psql("postgres", "create database " + DB + " template " + PLANTILLA);
const db = { exec: async (sql) => { psql(DB, sql, ["-1"]); } };
let total = 0, fallos = 0;
const reg = (ok, texto) => { total++; if (!ok) fallos++; console.log(`${ok ? "OK   " : "FALLO"} ${texto}`); };
const q = async (sql) => JSON.parse(psql(DB, "select coalesce(json_agg(t), '[]'::json) from (" + sql.trim().replace(/(;\s*|--[^\n]*\n?\s*)+$/, "") + "\n) t").trim());
const md5Base = async () => (await q("select md5(replace(prosrc, chr(13), '')) m from pg_proc where oid = to_regprocedure('p75_priv.convertir_cotizacion_base(bigint, uuid)')"))[0]?.m;
const grants = async () => JSON.stringify((await q("select r, has_function_privilege(r, 'p75_priv.convertir_cotizacion_base(bigint, uuid)', 'EXECUTE') p from unnest(array['anon','authenticated','service_role']) r order by r")));
const estados = (rows) => rows.map((r) => `${r.orden}:${r.estado}`).join(" ");

console.log(`base: plantilla ${PLANTILLA} (cadena real 1-378 SIN la 356) -> copia desechable ${DB}`);
reg(await md5Base() === MD5_288, "la base real trae EXACTAMENTE la función de la 288 (md5 esperado por el guard)");
const grantsAntes = await grants();

const pre = await q(leer(path.join(scr, "preflight_356_mayusculas_titular_conversion.sql")));
reg(pre.every((r) => r.estado === "OK" || r.estado === "INFO") && pre.length === 4, `preflight antes de aplicar: ${estados(pre)}`);

await db.exec(leer(path.join(scr, "test_356_mayusculas_conversion.sql")));
const esc = async (clave, nom, ape, tipo = "interno", ag = "Viajes d'Ávila S.A.S.", fr = "José Núñez-Peña") =>
  (await q(`select _t356.escenario('${clave}', '${nom.replace(/'/g, "''")}', '${ape.replace(/'/g, "''")}', '${tipo}', '${ag.replace(/'/g, "''")}', '${fr.replace(/'/g, "''")}') r`))[0].r;
const NOM = "ana-maría", APE = "muñoz d'ávila", COMPLETO = "ana-maría muñoz d'ávila", UP = "ANA-MARÍA MUÑOZ D'ÁVILA";

const antes = await esc("A1", NOM, APE);
reg(antes.ventas_cliente === COMPLETO && antes.pasajeros[0] === COMPLETO && antes.abonos_cliente[0] === COMPLETO, `ANTES de la 356 el contrato queda tal cual se cotizó: ${JSON.stringify([antes.ventas_cliente, antes.pasajeros, antes.abonos_cliente])}`);

// Guard: si la función no es la de la 288, la 356 aborta sin cambiar nada.
await db.exec(`create or replace function p75_priv.convertir_cotizacion_base(p_cotizacion_id bigint, p_usuario_id uuid) returns text language plpgsql as $$ begin return 'ALTERADA'; end $$`);
const alterada = await md5Base();
let abortó = false; try { await db.exec(leer(path.join(mig, F356))); } catch (e) { abortó = /no es la versión exacta de la migración 288/.test(String(e.message)); }
reg(abortó && await md5Base() === alterada, "guard: con la función alterada la 356 ABORTA y no la pisa");
// Restaura la 288 REAL (el rollback trae su cuerpo exacto) para continuar con el ciclo.
await db.exec(leer(path.join(scr, "rollback_356_mayusculas_titular_conversion.sql")));
reg(await md5Base() === MD5_288, "la 288 queda restaurada tras el experimento del guard");

await db.exec(leer(path.join(mig, F356)));
const post = await q(leer(path.join(scr, "postcheck_356_mayusculas_titular_conversion.sql")));
reg(post.every((r) => r.estado === "CORRECTA" || r.estado === "INFO") && post.length === 5, `postcheck tras aplicar: ${estados(post)}`);
reg(await grants() === grantsAntes, `grants intactos (${grantsAntes})`);

const dentro = await esc("B1", NOM, APE);
reg(dentro.ventas_cliente === UP && dentro.pasajeros.length === 1 && dentro.pasajeros[0] === UP && dentro.abonos_cliente.length === 1 && dentro.abonos_cliente[0] === UP, `DESPUÉS: ventas.cliente / contrato_pasajeros.nombre / abonos.cliente en mayúsculas con tildes, Ñ, guion y apóstrofe: ${JSON.stringify([dentro.ventas_cliente, dentro.pasajeros, dentro.abonos_cliente])}`);
reg(dentro.cotizacion_cliente === COMPLETO && dentro.cotizacion_payload === `${NOM}|${APE}`, "la fila de cotizaciones NO se reescribe (histórico intacto)");
reg(dentro.replay_mismo_numero === true, "replay idempotente: la segunda conversión devuelve el mismo contrato");
reg(dentro.ventas_asesor === "Asesor d'Ávila", "el asesor (firma/comisión) NO es cliente ni pasajero: conserva su forma original");
const b2b = await esc("B2", NOM, APE, "agencia", "Viajes d'Ávila S.A.S.", "");
reg(b2b.ventas_cliente === UP, `cotización de agencia: el cliente final sí va en mayúsculas (${b2b.ventas_cliente})`);
reg(b2b.aliados_b2b.length === 1 && b2b.aliados_b2b[0] === "Viajes d'Ávila S.A.S.", `cotización de agencia: la identidad de la agencia se conserva ${JSON.stringify(b2b.aliados_b2b)}`);
const fl = await esc("B3", NOM, APE, "freelance", "", "José Núñez-Peña");
reg(fl.aliados_b2b.length === 1 && fl.aliados_b2b[0] === "José Núñez-Peña", `cotización de freelance: el freelance se conserva ${JSON.stringify(fl.aliados_b2b)}`);
const solo = await esc("B4", "ñandú", "");
reg(solo.ventas_cliente === "ÑANDÚ" && solo.pasajeros[0] === "ÑANDÚ", "solo nombre (sin apellidos): sin espacios sobrantes");
const antiguo = await q("select cliente from public.cotizaciones where id = (select min(id) from public.cotizaciones)");
reg(antiguo[0].cliente === COMPLETO, "la cotización histórica creada antes de la 356 sigue en su forma original");

await db.exec(leer(path.join(scr, "rollback_356_mayusculas_titular_conversion.sql")));
reg(await md5Base() === MD5_288, "rollback: la función vuelve EXACTAMENTE a la de la 288 (md5)");
reg(await grants() === grantsAntes, "rollback: grants intactos");
const preRb = await q(leer(path.join(scr, "preflight_356_mayusculas_titular_conversion.sql")));
reg(preRb.every((r) => r.estado === "OK" || r.estado === "INFO"), `preflight tras el rollback vuelve a «aplicable»: ${estados(preRb)}`);
const trasRb = await esc("C1", NOM, APE);
reg(trasRb.ventas_cliente === COMPLETO && dentro.ventas_cliente === UP, "tras el rollback las conversiones NUEVAS vuelven a la forma original; lo ya convertido queda en mayúsculas (no se reescribe)");

await db.exec(leer(path.join(mig, F356)));
const post2 = await q(leer(path.join(scr, "postcheck_356_mayusculas_titular_conversion.sql")));
reg(post2.every((r) => r.estado === "CORRECTA" || r.estado === "INFO"), `re-aplicar tras el rollback: postcheck ${estados(post2)}`);
const re = await esc("D1", NOM, APE);
reg(re.ventas_cliente === UP, "re-aplicada: vuelve a mayúsculas");
console.log(`\n${total - fallos}/${total} controles OK`);
psql("postgres", "select pg_terminate_backend(pid) from pg_stat_activity where datname = '" + DB + "' and pid <> pg_backend_pid()");
psql("postgres", "drop database if exists " + DB);
process.exit(fallos ? 1 : 0);
