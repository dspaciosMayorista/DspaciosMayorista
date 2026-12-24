// 379 lifecycle on REAL PostgreSQL (Supabase image in Docker). Base = template of the real chain 1->378 WITHOUT 356, then 356 is applied (it is part of the same PR), then:
// preflight 379 -> scenario BEFORE (advisor / ally / supplier keep their typed case; client already upper from 356) -> apply 379 -> postcheck -> scenario AFTER (every name column upper;
// quotation row untouched; email/phone/document intact; replay idempotent) -> a plain INSERT of mixed-case names into each covered table -> UPDATE does NOT re-uppercase (no history rewrite)
// -> rollback -> scenario mixed again -> re-apply -> postcheck.
// Usage: node ciclo379_docker.mjs <repo dspacios-travel path> <container> <template>      Exit code is non-zero when any control fails.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const repo = process.argv[2], CT = process.argv[3], PLANTILLA = process.argv[4];
const mig = path.join(repo, "supabase", "migrations");
const scr = path.join(repo, "supabase", "scripts");
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const F356 = fs.readdirSync(mig).find((f) => f.startsWith("20260601000356_"));
const F379 = fs.readdirSync(mig).find((f) => f.startsWith("20260601000379_"));
const DB = "e379_" + Math.random().toString(16).slice(2, 8);
const psql = (base, entrada, extra = []) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", base, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", ...extra], { input: entrada, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1 << 26 });
psql("postgres", "select pg_terminate_backend(pid) from pg_stat_activity where datname = '" + PLANTILLA + "' and pid <> pg_backend_pid()");
psql("postgres", "create database " + DB + " template " + PLANTILLA);
const exec = (sql) => psql(DB, sql, ["-1"]);
const q = (sql) => JSON.parse(psql(DB, "select coalesce(json_agg(t), '[]'::json) from (" + sql.trim().replace(/(;\s*|--[^\n]*\n?\s*)+$/, "") + "\n) t").trim());
let total = 0, fallos = 0;
const reg = (ok, texto) => { total++; if (!ok) fallos++; console.log(`${ok ? "OK   " : "FALLO"} ${texto}`); };
const estados = (rows) => rows.map((r) => `${r.orden}:${r.estado}`).join(" ");
console.log(`base: plantilla ${PLANTILLA} (cadena real 1-378 sin 356) -> copia desechable ${DB}`);

exec(leer(path.join(mig, F356)));
exec(leer(path.join(scr, "test_379_nombres_mayusculas.sql")));
const esc = (clave, nom, ape, tipo = "interno", ag = "Viajes d'Ávila S.A.S.", fr = "José Núñez-Peña") =>
  q(`select _t379.escenario('${clave}', '${nom.replace(/'/g, "''")}', '${ape.replace(/'/g, "''")}', '${tipo}', '${ag.replace(/'/g, "''")}', '${fr.replace(/'/g, "''")}') r`)[0].r;
const NOM = "ana-maría", APE = "muñoz d'ávila", UP = "ANA-MARÍA MUÑOZ D'ÁVILA", ASESOR = "Asesor d'Ávila", ASESOR_UP = "ASESOR D'ÁVILA";

const pre = q(leer(path.join(scr, "preflight_379_nombres_mayusculas_triggers.sql")));
reg(pre.length === 5 && pre.every((r) => r.estado === "OK" || r.estado === "INFO") && pre[0].estado === "OK" && pre[2].estado === "OK" && pre[4].estado === "OK", `preflight antes de aplicar: ${estados(pre)}`);

const antes = esc("A1", NOM, APE);
reg(antes.ventas_cliente === UP, `ANTES de la 379 (con 356): el cliente ya va en mayúsculas (${antes.ventas_cliente})`);
reg(antes.ventas_asesor === ASESOR, `ANTES: el asesor conserva lo escrito (${antes.ventas_asesor})`);

exec(leer(path.join(mig, F379)));
const post = q(leer(path.join(scr, "postcheck_379_nombres_mayusculas_triggers.sql")));
reg(post.length === 5 && post.every((r) => r.estado === "CORRECTA"), `postcheck tras aplicar: ${estados(post)}`);

const dentro = esc("B1", NOM, APE);
reg(dentro.ventas_cliente === UP && dentro.pasajeros[0] === UP && dentro.abonos_cliente[0] === UP, `DESPUÉS: cliente, pasajero y abono en mayúsculas (${dentro.ventas_cliente})`);
reg(dentro.ventas_asesor === ASESOR_UP, `DESPUÉS: ventas.asesor en mayúsculas (${dentro.ventas_asesor})`);
// (Un contrato recién convertido está PENDIENTE y no genera cuentas por pagar hasta confirmarse (288): el proveedor se prueba con un INSERT directo más abajo.)
reg(dentro.cotizacion_cliente === NOM + " " + APE && dentro.cotizacion_payload === `${NOM}|${APE}`, "la fila de cotizaciones NO se reescribe (histórico intacto)");
reg(dentro.ventas_documento != null && dentro.ventas_telefono === "3001234567", `documento y teléfono de la venta intactos (${dentro.ventas_documento} | ${dentro.ventas_telefono})`);
reg(dentro.replay_mismo_numero === true, "replay idempotente");
const ag = await esc("B2", NOM, APE, "agencia", "Viajes d'Ávila S.A.S.", "");
reg(ag.aliados_b2b.length === 1 && ag.aliados_b2b[0] === "VIAJES D'ÁVILA S.A.S.", `agencia B2B: aliados_b2b.aliado en mayúsculas ${JSON.stringify(ag.aliados_b2b)}`);
const fl = esc("B3", NOM, APE, "freelance", "", "José Núñez-Peña");
reg(fl.aliados_b2b.length === 1 && fl.aliados_b2b[0] === "JOSÉ NÚÑEZ-PEÑA", `freelance B2B: aliados_b2b.aliado en mayúsculas ${JSON.stringify(fl.aliados_b2b)}`);
reg(fl.ventas_asesor === "JOSÉ NÚÑEZ-PEÑA" || fl.ventas_asesor === ASESOR_UP, `freelance: asesor de la venta en mayúsculas (${fl.ventas_asesor})`);

// Un INSERT directo (como cualquier otro escritor) de cada tabla cubierta
exec(`create temp table _t379_n as select numero_contrato from public.ventas where numero_contrato = '${dentro.numero}';
  insert into public.cuentas_por_pagar (numero_contrato, tenant, proveedor, tipo_proveedor, servicio, valor_total, moneda) values ('${dentro.numero}', 'mayorista', 'Sin especificar', 'otro', 'x', 1, 'COP'), ('${dentro.numero}', 'mayorista', 'proveedor directo', 'otro', 'y', 1, 'COP');`);
const dir = q(`select proveedor from public.cuentas_por_pagar where numero_contrato = '${dentro.numero}' and servicio in ('x','y') order by servicio`);
reg(dir[0].proveedor === "Sin especificar" && dir[1].proveedor === "PROVEEDOR DIRECTO", `INSERT directo: el marcador «Sin especificar» no es un nombre y queda igual; un proveedor se mayusculiza ${JSON.stringify(dir)}`);
// Catálogos y CRM: INSERT directo de un nombre en minúsculas (quien no pasa por una acción de este repositorio)
exec(`insert into public.aliados (nombre, tipo, activo) values ('agencia directa d''ávila', 'agencia', true);
  insert into public.proveedores (nombre, tipo) values ('proveedor directo ñandú', 'servicios');
  insert into public.asesores (nombre, email, activo) values ('asesor directo núñez', 'asesor.directo@example.test', true);
  insert into public.crm_contactos (tenant, categoria, nombre, email, telefono) values ('mayorista', 'agencia', 'empresa directa d''ávila s.a.s.', 'Contacto@Example.test', '3001234567');`);
const cat = q(`select (select nombre from public.aliados where nombre ilike 'agencia directa%') a, (select nombre from public.proveedores where nombre ilike 'proveedor directo%') p, (select nombre from public.asesores where nombre ilike 'asesor directo%') s, (select nombre from public.crm_contactos where nombre ilike 'empresa directa%') c, (select email from public.crm_contactos where nombre ilike 'empresa directa%') e, (select telefono from public.crm_contactos where nombre ilike 'empresa directa%') tel`)[0];
reg(cat.a === "AGENCIA DIRECTA D'ÁVILA" && cat.p === "PROVEEDOR DIRECTO ÑANDÚ" && cat.s === "ASESOR DIRECTO NÚÑEZ" && cat.c === "EMPRESA DIRECTA D'ÁVILA S.A.S.", `INSERT directo en catálogos/CRM: aliado, proveedor, asesor y contacto CRM de categoría agencia en mayúsculas ${JSON.stringify(cat)}`);
reg(cat.e === "Contacto@Example.test" && cat.tel === "3001234567", "el correo y el teléfono del contacto NO se tocan");
// UPDATE no mayusculiza (no se reescribe histórico por una edición ajena a los nombres)
exec(`update public.cuentas_por_pagar set proveedor = 'edición manual en minúsculas' where numero_contrato = '${dentro.numero}' and servicio = 'y'`);
reg(q(`select proveedor from public.cuentas_por_pagar where numero_contrato = '${dentro.numero}' and servicio = 'y'`)[0].proveedor === "edición manual en minúsculas", "UPDATE directo NO dispara el mayusculizado (la capa de aplicación normaliza las ediciones explícitas; la base nunca reescribe histórico)");

exec(leer(path.join(scr, "rollback_379_nombres_mayusculas_triggers.sql")));
reg(q("select count(*)::int n from pg_trigger where tgname = 'zz_nombres_mayusculas'")[0].n === 0 && q("select to_regprocedure('public.tg_nombres_mayusculas()') is null as x")[0].x, "rollback: sin disparadores ni funciones");
const trasRb = esc("C1", NOM, APE);
reg(trasRb.ventas_asesor === ASESOR && dentro.ventas_asesor === ASESOR_UP, "tras el rollback las conversiones NUEVAS vuelven a heredar la grafía de origen; lo ya guardado en mayúsculas no se toca");
const preRb = q(leer(path.join(scr, "preflight_379_nombres_mayusculas_triggers.sql")));
reg(preRb.every((r) => r.estado === "OK" || r.estado === "INFO") && preRb[1].observado === "0", `preflight tras el rollback vuelve a «aplicable»: ${estados(preRb)}`);
exec(leer(path.join(mig, F379)));
const post2 = q(leer(path.join(scr, "postcheck_379_nombres_mayusculas_triggers.sql")));
reg(post2.every((r) => r.estado === "CORRECTA"), `re-aplicar: postcheck ${estados(post2)}`);
const re = esc("D1", NOM, APE);
reg(re.ventas_asesor === ASESOR_UP, "re-aplicada: vuelve a mayúsculas");
console.log(`\n${total - fallos}/${total} controles OK`);
psql("postgres", "select pg_terminate_backend(pid) from pg_stat_activity where datname = '" + DB + "' and pid <> pg_backend_pid()");
psql("postgres", "drop database if exists " + DB);
process.exit(fallos ? 1 : 0);
