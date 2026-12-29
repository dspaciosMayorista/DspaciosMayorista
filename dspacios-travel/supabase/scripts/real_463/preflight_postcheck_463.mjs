// R463-3 — prueba del preflight/postcheck 354 contra PostgreSQL REAL (copias desechables de dos plantillas):
//   · plantilla ANTES de la 354 (cadena 001→353)  → contenedor PRE   · plantilla DESPUÉS (cadena completa 001→382, 354 incluida) → contenedor POST
// Para cada caso: copia la plantilla, introduce la falla (o ninguna), corre el script y compara el veredicto. Los casos «OLD» corren los scripts ANTERIORES a la corrección (rama del PR, 4e1b4b5ad)
// para REPRODUCIR el defecto original (veredicto positivo con prerrequisitos faltantes/modificados) antes de demostrar la corrección. Todo es solo-lectura sobre copias; las plantillas no se tocan.
// Uso:  node preflight_postcheck_463.mjs <ruta_old_preflight> <ruta_old_postcheck> <salida.json> [CONTENEDOR_PRE] [CONTENEDOR_POST]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const [oldPre, oldPost, salida, PRE = "p463b_pg", POST = "p463_pg"] = process.argv.slice(2);
if (!oldPre || !oldPost || !salida) throw new Error("Uso: node preflight_postcheck_463.mjs <old_preflight.sql> <old_postcheck.sql> <salida.json> [pre] [post]");
const AQUI = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(AQUI, "..");
const NUEVO_PRE = readFileSync(join(SCRIPTS, "preflight_354_soportes_eliminar_aceptar.sql"), "utf8");
const NUEVO_POST = readFileSync(join(SCRIPTS, "postcheck_354_soportes_eliminar_aceptar.sql"), "utf8");
const VIEJO_PRE = readFileSync(oldPre, "utf8");
const VIEJO_POST = readFileSync(oldPost, "utf8");

function psql(ct, db, sql) {
  return execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", ct, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", db, "-X", "-q", "-A", "-t", "-F", "\t", "-v", "ON_ERROR_STOP=1"],
    { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).trim();
}
const filas = (txt) => txt.split("\n").filter(Boolean).map((l) => l.split("\t"));
let n = 0;
function conCopia(ct, plantilla, preparar, fn) {
  const db = `c463_${process.pid}_${++n}`;
  psql(ct, "postgres", `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${plantilla}' and pid <> pg_backend_pid()`);
  psql(ct, "postgres", `create database ${db} template ${plantilla}`);
  try { if (preparar) psql(ct, db, preparar); return fn(db); } finally { psql(ct, "postgres", `drop database if exists ${db} with (force)`); }
}
// El veredicto es la última fila (VEREDICTO) del script nuevo; el viejo imprime el suyo en la última fila también.
function correr(ct, db, sql) {
  const f = filas(psql(ct, db, sql));
  const ver = f.find((r) => r.includes("VEREDICTO")) ?? f[f.length - 1];
  return { veredicto: ver[ver.length - 1], filas: f };
}
const resultados = [];
function caso(id, descripcion, { ct, plantilla, preparar, script, espera }) {
  let r; let error = null;
  try { r = conCopia(ct, plantilla, preparar, (db) => correr(ct, db, script)); } catch (e) { error = String(e.stderr || e.message).slice(0, 400); }
  const ok = !error && espera(r.veredicto, r.filas);
  resultados.push({ id, descripcion, ok, veredicto: r?.veredicto ?? null, error });
  console.log(`${ok ? "OK    " : "FALLÓ "} ${id} · ${descripcion}\n         → ${r?.veredicto ?? error}`);
}
const empieza = (t) => (v) => v.startsWith(t);
const bloquean = (nBloq, ...nombres) => (v) => v.startsWith(`NO APLICAR — ${nBloq} control(es) bloquean:`) && nombres.every((x) => v.includes(x));
const revisar = (nFallan, ...nombres) => (v) => v.startsWith(`REVISAR — ${nFallan} de `) && nombres.every((x) => v.includes(x));

// ── ANTES de la 354 ───────────────────────────────────────────────────────
const BORRAR_CERRAR = "drop function public.soporte_rechazo_aviso_cerrar(bigint, text, integer, text);";
const MUTAR_RETIRAR = `do $$ declare d text; begin select pg_get_functiondef(to_regprocedure('public.soporte_retirar(bigint,uuid,text)')) into d;
  execute replace(d, 'begin', 'begin /* modificada a mano */'); end $$;`;
const PRE_ = { ct: PRE, plantilla: process.env.P463_PRE_TPL ?? "plantilla463pre" };
caso("A0", "ANTES · base limpia (chain 001→353): LISTA PARA APLICAR, ningún control bloquea", { ...PRE_, script: NUEVO_PRE, espera: (v, f) => v.startsWith("LISTA PARA APLICAR") && !f.some((r) => r.at(-1) === "BLOQUEA") });
caso("A1", "ANTES · falta una función de reemplazo (soporte_rechazo_aviso_cerrar): NO APLICAR", { ...PRE_, preparar: BORRAR_CERRAR, script: NUEVO_PRE, espera: bloquean(1, "cuerpo de soporte_rechazo_aviso_cerrar") });
caso("A2", "ANTES · cuerpo de soporte_retirar modificado: NO APLICAR (no coincide con el md5 verificado)", { ...PRE_, preparar: MUTAR_RETIRAR, script: NUEVO_PRE, espera: bloquean(1, "cuerpo de soporte_retirar") });
caso("A3", "ANTES · falta una función Y otra está modificada: el veredicto agrega AMBAS (2 controles)", { ...PRE_, preparar: BORRAR_CERRAR + MUTAR_RETIRAR, script: NUEVO_PRE, espera: bloquean(2, "cuerpo de soporte_rechazo_aviso_cerrar", "cuerpo de soporte_retirar") });
caso("A4", "ANTES · falta registrar_abono_moneda (313): NO APLICAR", { ...PRE_, preparar: "drop function public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text);", script: NUEVO_PRE, espera: bloquean(1, "registrar_abono_moneda") });
caso("A5", "ANTES · falta la columna corrige_id (345 no aplicada del todo): NO APLICAR", { ...PRE_, preparar: "alter table public.contrato_soportes_pago drop column corrige_id cascade;", script: NUEVO_PRE, espera: (v) => v.startsWith("NO APLICAR") && v.includes("corrige_id") });
caso("A6", "ANTES · a medias (existe abono_id pero los cuerpos siguen siendo los de la 345): NO APLICAR por coherencia", { ...PRE_, preparar: "alter table public.contrato_soportes_pago add column abono_id bigint;", script: NUEVO_PRE, espera: bloquean(1, "coherencia") });
caso("A7", "ANTES · un aviso de rechazo cuyo soporte ya no existe (la 354 no podría completarlo): NO APLICAR", {
  ...PRE_, preparar: `alter table public.soporte_rechazo_aviso disable trigger user; alter table public.soporte_rechazo_aviso drop constraint if exists soporte_rechazo_aviso_soporte_id_fkey;
    insert into public.soporte_rechazo_aviso (soporte_id) values (987654321);`, script: NUEVO_PRE, espera: (v) => v.startsWith("NO APLICAR") && v.includes("avisos de rechazo cuyo soporte ya no existe") });
// REPRODUCCIÓN del defecto original: el preflight ANTERIOR, con la misma falta, seguía diciendo «LISTA PARA APLICAR».
caso("OLD-A1", "REPRODUCCIÓN (script anterior) · falta soporte_rechazo_aviso_cerrar → el veredicto viejo dice LISTA PARA APLICAR (defecto R463-3)", { ...PRE_, preparar: BORRAR_CERRAR, script: VIEJO_PRE, espera: (v) => v.startsWith("LISTA PARA APLICAR") });
caso("OLD-A2", "REPRODUCCIÓN (script anterior) · cuerpo modificado → el viejo no lo compara y dice LISTA PARA APLICAR, además de pedir pegar hashes (defecto R463-3)", { ...PRE_, preparar: MUTAR_RETIRAR, script: VIEJO_PRE, espera: (v) => v.startsWith("LISTA PARA APLICAR") && v.includes("copia los 6 md5") });

// ── DESPUÉS de la 354 ─────────────────────────────────────────────────────
const POST_ = { ct: POST, plantilla: process.env.P463_POST_TPL ?? "plantilla463" };
const MUTAR_UPDATE = `do $$ declare d text; begin select pg_get_functiondef(to_regprocedure('public.f281_soportes_update()')) into d;
  execute replace(d, 'begin', 'begin /* debilitada: aceptado_por eliminacion_iniciada_en */'); end $$;`;
caso("B0", "DESPUÉS · base con la 354 aplicada: preflight dice YA APLICADA (no re-aplicar)", { ...POST_, script: NUEVO_PRE, espera: empieza("YA APLICADA") });
caso("B1", "DESPUÉS · base limpia: postcheck CORRECTA, todos los controles pasan", { ...POST_, script: NUEVO_POST, espera: (v, f) => v.startsWith("CORRECTA — los ") && f.filter((r) => r.at(-1) === "FALLÓ").length === 0 });
caso("B2", "DESPUÉS · f281_soportes_update cambiada: REVISAR (cuerpo distinto al que deja la 354)", { ...POST_, preparar: MUTAR_UPDATE, script: NUEVO_POST, espera: revisar(1, "cuerpo de f281_soportes_update") });
caso("B3", "DESPUÉS · registrar_abono_con_soporte ejecutable por anon: REVISAR", { ...POST_, preparar: "grant execute on function public.registrar_abono_con_soporte(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text,bigint) to anon;", script: NUEVO_POST, espera: revisar(1, "registrar_abono_con_soporte") });
caso("B4", "DESPUÉS · disparador trg_f281_soportes_update deshabilitado: REVISAR", { ...POST_, preparar: "alter table public.contrato_soportes_pago disable trigger trg_f281_soportes_update;", script: NUEVO_POST, espera: revisar(1, "trg_f281_soportes_update") });
caso("B5", "DESPUÉS · restricción soportes_aceptado_coherente eliminada: REVISAR", { ...POST_, preparar: "alter table public.contrato_soportes_pago drop constraint soportes_aceptado_coherente;", script: NUEVO_POST, espera: revisar(1, "soportes_aceptado_coherente") });
caso("B6", "DESPUÉS · service_role con UPDATE en todas las columnas (control de columnas roto): REVISAR", { ...POST_, preparar: "grant update (path, sha256, vigente) on public.contrato_soportes_pago to service_role;", script: NUEVO_POST, espera: revisar(1, "UPDATE solo en abono_id") });
caso("B7", "DESPUÉS · RLS desactivada en contrato_soportes_pago: REVISAR", { ...POST_, preparar: "alter table public.contrato_soportes_pago disable row level security;", script: NUEVO_POST, espera: revisar(1, "RLS activa en contrato_soportes_pago") });
caso("B8", "DESPUÉS · TRES fallas simultáneas: el veredicto cuenta y nombra las tres", {
  ...POST_, preparar: MUTAR_UPDATE + "alter table public.contrato_soportes_pago disable trigger trg_f281_soportes_delete; drop index public.uq_soportes_abono;",
  script: NUEVO_POST, espera: revisar(3, "cuerpo de f281_soportes_update", "trg_f281_soportes_delete", "uq_soportes_abono") });
caso("B9", "DESPUÉS · una función volvió a su cuerpo anterior a la 354 (rollback parcial): REVISAR", {
  ...POST_, preparar: `do $$ declare d text; begin select pg_get_functiondef(to_regprocedure('public.soporte_rechazar(bigint,uuid,text)')) into d;
    execute replace(d, 'begin', 'begin /* otro cuerpo */'); end $$;`, script: NUEVO_POST, espera: revisar(1, "cuerpo de soporte_rechazar") });
// REPRODUCCIÓN del defecto original del postcheck: el anterior solo miraba un subconjunto y daba CORRECTA con un control roto.
caso("OLD-B1", "REPRODUCCIÓN (script anterior) · f281_soportes_update debilitada + trigger de DELETE deshabilitado → el postcheck viejo sigue diciendo CORRECTA (defecto R463-3)", {
  ...POST_, preparar: MUTAR_UPDATE + "alter table public.contrato_soportes_pago disable trigger trg_f281_soportes_delete;", script: VIEJO_POST, espera: (v) => v === "CORRECTA" });

const fallidos = resultados.filter((r) => !r.ok);
writeFileSync(salida, JSON.stringify({ casos: resultados.length, ok: resultados.length - fallidos.length, fallidos: fallidos.map((f) => f.id), resultados }, null, 2));
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} casos OK${fallidos.length ? " — FALLARON: " + fallidos.map((f) => f.id).join(", ") : ""}`);
process.exit(fallidos.length ? 1 : 0);
