// Migration delivery proof for PR #462 on REAL PostgreSQL (Supabase image in Docker), disposable databases only, no data of anyone:
//   A) SORTED TAIL: the migrations after the template schema (1->378) are applied in plain `ls | sort` order (356, 379, 380 guard, 381 historical conversion, 382 TRUNCATE revoke) with ON_ERROR_STOP — ascending execution must succeed
//      (before the renumbering the historical conversion sorted BEFORE the guard it requires and failed).
//   B) OWNER SEQUENCE: preflight_380 -> 380 -> postcheck_380 -> preflight_381 -> 381 -> postcheck_381, every verdict read from the real single-statement scripts; 381 on a database without 380 refuses.
//   C) STANDALONE GUARD preflight/postcheck: each is ONE read-only statement (run inside BEGIN READ ONLY) returning control, observed, expected, verdict; negative controls prove collisions, trigger
//      configuration, permissions/search_path and 318-immutability mutations are detected, and that the scripts write nothing.
// Usage: node secuencia380_381_docker.mjs <repo app path> <container> <template> <out dir (outside Git)>       Exit code is non-zero when any control fails.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const repo = process.argv[2], CT = process.argv[3], PLANTILLA = process.argv[4], OUT = process.argv[5];
if (!repo || !CT || !PLANTILLA || !OUT) throw new Error("usage: secuencia380_381_docker.mjs <repo app path> <container> <template> <out dir>");
if (path.resolve(OUT).replace(/\\/g, "/").includes("/.worktrees/")) throw new Error("Evidence must live outside Git.");
fs.mkdirSync(OUT, { recursive: true });
const mig = path.join(repo, "supabase", "migrations"), scr = path.join(repo, "supabase", "scripts");
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const SUF = Math.random().toString(16).slice(2, 7);
const PSQL = ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin"];
const psql = (db, input, extra = []) => execFileSync("docker", [...PSQL, "-d", db, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", ...extra], { input, encoding: "utf8", maxBuffer: 1 << 28 });
const intentar = (db, input, extra = []) => { try { return { ok: true, out: psql(db, input, extra) }; } catch (e) { return { ok: false, out: String(e.stderr || e.message) }; } };
let total = 0, fallos = 0; const registro = [];
const reg = (ok, texto, dato) => { total++; if (!ok) fallos++; registro.push({ ok, texto, dato }); console.log(`${ok ? "OK   " : "FALLO"} ${texto}${!ok && dato !== undefined ? "  -> " + JSON.stringify(dato).slice(0, 500) : ""}`); };
const dbs = [];
const crear = (nombre, plantilla = PLANTILLA) => { psql("postgres", `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${plantilla}' and pid <> pg_backend_pid()`); psql("postgres", `create database ${nombre} template ${plantilla}`); dbs.push(nombre); return nombre; };
const flags = (txt) => (/^begin;/m.test(txt) ? [] : ["-1"]);   // the migrations that carry their own BEGIN/COMMIT are not wrapped again
const aplicar = (db, archivo) => { const t = leer(path.join(mig, archivo)); return psql(db, t, flags(t)); };
const archivos = fs.readdirSync(mig).filter((f) => f.endsWith(".sql")).sort();
const F = (n) => archivos.find((f) => f.startsWith(`20260601000${n}_`));

// Each standalone script is ONE statement: wrapped in BEGIN READ ONLY (any write would error) and returned as JSON rows.
const correr = (db, nombre) => {
  const sql = leer(path.join(scr, nombre)).replace(/;\s*$/, "");
  const out = psql(db, `begin read only;\nselect coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (\n${sql}\n) t;\ncommit;`);
  return JSON.parse(out.trim().split("\n").filter((l) => l.startsWith("[")).pop());
};
const ctl = (filas, orden) => filas.find((f) => f.orden === orden);
const resumen = (filas) => filas.find((f) => f.orden === 9999);
const PRE380 = "preflight_380_cuenta_cobro_nombres_vigentes.sql", POST380 = "postcheck_380_cuenta_cobro_nombres_vigentes.sql";
const PRE381 = "preflight_381_nombres_mayusculas_historico.sql", POST381 = "postcheck_381_nombres_mayusculas_historico.sql";
const guardado = (db) => JSON.parse(psql(db, "select count(*) from pg_trigger where tgname = 'trg_cuenta_cobro_nombres_vigentes'").trim()) === 1;
const contarFilas = (db) => psql(db, "select (select count(*) from public.cuenta_cobro_aceptaciones) || '/' || (select count(*) from public.aliados) || '/' || (select count(*) from public.ventas)").trim();

try {
  // ── A) Sorted tail ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const base = crear("s380a_" + SUF);
  const antes = psql(base, "select (select count(*) from pg_trigger where tgname = 'zz_nombres_mayusculas') || '/' || (select count(*) from pg_trigger where tgname = 'trg_cuenta_cobro_nombres_vigentes') || '/' || (to_regnamespace('p381_priv') is not null)").trim();
  reg(antes === "0/0/false", "A0 the template is the preceding schema (no 356/379 triggers, no guard, no historical conversion)", antes);
  const tail = archivos.filter((f) => +f.slice(11, 14) >= 379 || f.startsWith("20260601000356_"));
  reg(JSON.stringify(tail.map((f) => f.slice(0, 14))) === JSON.stringify(["20260601000356", "20260601000379", "20260601000380", "20260601000381", "20260601000382"]),
    "A1 the sorted tail beyond the template is exactly 356, 379, 380 (guard), 381 (historical conversion), 382 (TRUNCATE revoke)", tail);
  reg(/cuenta_cobro_nombres_vigentes/.test(F(380)) && /nombres_mayusculas_historico/.test(F(381)), "A2 380 is the guard and 381 the historical conversion (the dependency now points backwards)", [F(380), F(381)]);
  reg(archivos.filter((f) => /^2026060100038[01]_/.test(f)).length === 2 && new Set(archivos.map((f) => f.slice(0, 14))).size === archivos.length, "A3 numbers 380 and 381 are each used by exactly one file and no number is duplicated in the folder");
  const log = [];
  let ascendente = true;
  for (const f of tail) { const t = leer(path.join(mig, f)); const r = intentar(base, t, flags(t)); log.push(`${f}: ${r.ok ? "OK" : "FALLO " + r.out.slice(0, 300)}`); if (!r.ok) { ascendente = false; break; } }
  fs.writeFileSync(path.join(OUT, "A_cola_ordenada.log"), log.join("\n") + "\n");
  reg(ascendente, "A4 ascending (`sort`) execution of the tail applies without error", log);
  const pcA = correr(base, POST380);
  reg(resumen(pcA).veredicto === "GUARDA CORRECTO", "A5 postcheck_380 after the sorted tail: GUARDA CORRECTO", pcA.filter((f) => f.veredicto === "FALLA"));
  const p381A = correr(base, POST381);
  reg(resumen(p381A).veredicto !== "FALLA" && ctl(p381A, 0).veredicto === "OK", "A6 postcheck_381 after the sorted tail has no FALLA and its guard control is OK", p381A.filter((f) => f.veredicto === "FALLA"));
  reg(psql(base, "select count(*) from p381_priv.respaldo").trim() !== "", "A7 the historical conversion ran on top of the guard (private backup schema exists)");
  const pc382A = correr(base, "postcheck_382_cuenta_cobro_aceptaciones_sin_truncate.sql");
  reg(resumen(pc382A).veredicto === "PERMISOS CORRECTOS", "A8 postcheck_382 after the sorted tail (382 last): PERMISOS CORRECTOS", pc382A.filter((f) => f.veredicto === "FALLA"));
  reg(resumen(correr(base, "preflight_382_cuenta_cobro_aceptaciones_sin_truncate.sql")).veredicto === "YA CORRECTO · NADA QUE APLICAR", "A9 preflight_382 after the sorted tail reports ALREADY CORRECT");

  // ── B) Owner sequence ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const b = crear("s380b_" + SUF);
  aplicar(b, F(356)); aplicar(b, F(379));
  const t381 = leer(path.join(mig, F(381))); const sinGuarda381 = intentar(b, t381, flags(t381));
  reg(!sinGuarda381.ok && /M381_REQUIERE_380/.test(sinGuarda381.out) && psql(b, "select to_regclass('p381_priv.respaldo') is null").trim() === "t", "B0 381 on a database WITHOUT 380 refuses (M381_REQUIERE_380) and applies nothing", sinGuarda381.out.slice(0, 200));
  const pf381sin = correr(b, PRE381);
  reg(ctl(pf381sin, 0).veredicto === "BLOQUEA" && resumen(pf381sin).veredicto === "NO APTO", "B1 preflight_381 without the guard: control 0 BLOQUEA, NO APTO", ctl(pf381sin, 0));
  const f0 = contarFilas(b);
  const pf380 = correr(b, PRE380);
  fs.writeFileSync(path.join(OUT, "B_preflight_380.json"), JSON.stringify(pf380, null, 1));
  reg(resumen(pf380).veredicto === "APTO PARA APLICAR" && !pf380.some((f) => f.veredicto === "BLOQUEA"), "B2 preflight_380 on the preceding schema: APTO PARA APLICAR, no BLOQUEA", pf380.filter((f) => f.veredicto !== "OK"));
  reg(contarFilas(b) === f0 && !guardado(b), "B3 preflight_380 wrote nothing and did not install the guard");
  const pc380sin = correr(b, POST380);
  reg(resumen(pc380sin).veredicto === "HAY FALLAS" && ctl(pc380sin, 2).veredicto === "FALLA", "B4 postcheck_380 BEFORE the migration reports FALLA (it does not pass vacuously)", ctl(pc380sin, 2));
  aplicar(b, F(380));
  const pc380 = correr(b, POST380);
  fs.writeFileSync(path.join(OUT, "B_postcheck_380.json"), JSON.stringify(pc380, null, 1));
  reg(resumen(pc380).veredicto === "GUARDA CORRECTO" && pc380.every((f) => f.veredicto !== "FALLA"), "B5 postcheck_380 after 380: GUARDA CORRECTO", pc380.filter((f) => f.veredicto === "FALLA"));
  reg(["observado", "esperado", "control", "veredicto"].every((k) => pc380.concat(pf380).every((f) => typeof f[k] === "string" && f[k].length > 0)), "B6 every row of both guard scripts carries control, observed value, expected value and verdict");
  const pf380de = correr(b, PRE380);
  reg(ctl(pf380de, 10).veredicto === "INFO" && ctl(pf380de, 11).veredicto === "INFO" && resumen(pf380de).veredicto === "APTO PARA APLICAR", "B7 preflight_380 AFTER the guard exists recognises it (INFO, re-application is idempotent), not a collision", [ctl(pf380de, 10), ctl(pf380de, 11)]);
  const pf381 = correr(b, PRE381);
  reg(ctl(pf381, 0).veredicto === "OK" && resumen(pf381).veredicto === "APTO PARA APLICAR", "B8 preflight_381 after 380: control 0 OK, APTO PARA APLICAR", pf381.filter((f) => f.veredicto === "BLOQUEA"));
  aplicar(b, F(381));
  const pc381 = correr(b, POST381);
  reg(resumen(pc381).veredicto !== "FALLA" && ctl(pc381, 0).veredicto === "OK", "B9 postcheck_381 after 381: no FALLA, guard control OK", pc381.filter((f) => f.veredicto === "FALLA"));
  const pc380tras = correr(b, POST380);
  reg(resumen(pc380tras).veredicto === "GUARDA CORRECTO" && ctl(pc380tras, 31).veredicto === "OK", "B10 postcheck_380 still correct after 381, and recognises the historical conversion is present (control 31 OK)", ctl(pc380tras, 31));
  // collision: p381_priv without the guard (simulated: the guard removed from a converted database)
  const b2 = crear("s380c_" + SUF, "s380b_" + SUF);
  psql(b2, "drop trigger trg_cuenta_cobro_nombres_vigentes on public.cuenta_cobro_aceptaciones");
  const pfOrden = correr(b2, PRE380);
  reg(ctl(pfOrden, 13).veredicto === "BLOQUEA" && resumen(pfOrden).veredicto === "NO APTO", "B11 historical conversion present but guard absent: preflight_380 BLOQUEA (order error)", ctl(pfOrden, 13));
  const pcOrden = correr(b2, POST380);
  reg(ctl(pcOrden, 31).veredicto === "FALLA", "B12 same state in postcheck_380: control 31 FALLA", ctl(pcOrden, 31));

  // ── C) Negative controls on a database with the guard installed ──────────────────────────────────────────────────────────────────────────────────
  const c = crear("s380d_" + SUF);
  aplicar(c, F(356)); aplicar(c, F(379)); aplicar(c, F(380));
  const igual = (db) => correr(db, POST380);
  const mutar = (nombre, sqlMut, sqlRev, ordenes, quien = POST380) => {
    psql(c, sqlMut);
    const filas = correr(c, quien);
    const ok = ordenes.every((o) => ctl(filas, o).veredicto === "FALLA") && resumen(filas).veredicto === "HAY FALLAS";
    reg(ok, `C ${nombre}: postcheck_380 FALLA at control ${ordenes.join("+")}`, ordenes.map((o) => ctl(filas, o)));
    psql(c, sqlRev);
    reg(resumen(igual(c)).veredicto === "GUARDA CORRECTO", `C ${nombre}: after reverting the mutation the postcheck is GUARDA CORRECTO again`);
  };
  const ACC = "public.cuenta_cobro_aceptaciones";
  mutar("trigger disabled", `alter table ${ACC} disable trigger trg_cuenta_cobro_nombres_vigentes`, `alter table ${ACC} enable trigger trg_cuenta_cobro_nombres_vigentes`, [2]);
  mutar("trigger replica-only", `alter table ${ACC} enable replica trigger trg_cuenta_cobro_nombres_vigentes`, `alter table ${ACC} enable trigger trg_cuenta_cobro_nombres_vigentes`, [2]);
  mutar("trigger also fires on UPDATE", `drop trigger trg_cuenta_cobro_nombres_vigentes on ${ACC}; create trigger trg_cuenta_cobro_nombres_vigentes before insert or update on ${ACC} for each row execute function public.tg_cuenta_cobro_nombres_vigentes()`,
    `drop trigger trg_cuenta_cobro_nombres_vigentes on ${ACC}; create trigger trg_cuenta_cobro_nombres_vigentes before insert on ${ACC} for each row execute function public.tg_cuenta_cobro_nombres_vigentes()`, [3]);
  mutar("trigger with a WHEN condition", `drop trigger trg_cuenta_cobro_nombres_vigentes on ${ACC}; create trigger trg_cuenta_cobro_nombres_vigentes before insert on ${ACC} for each row when (new.version > 1) execute function public.tg_cuenta_cobro_nombres_vigentes()`,
    `drop trigger trg_cuenta_cobro_nombres_vigentes on ${ACC}; create trigger trg_cuenta_cobro_nombres_vigentes before insert on ${ACC} for each row execute function public.tg_cuenta_cobro_nombres_vigentes()`, [4]);
  mutar("search_path removed", "alter function public.tg_cuenta_cobro_nombres_vigentes() reset search_path", "alter function public.tg_cuenta_cobro_nombres_vigentes() set search_path = public, pg_temp", [10]);
  mutar("EXECUTE granted to anon", "grant execute on function public.tg_cuenta_cobro_nombres_vigentes() to anon", "revoke all on function public.tg_cuenta_cobro_nombres_vigentes() from anon", [11]);
  mutar("EXECUTE granted to PUBLIC", "grant execute on function public.tg_cuenta_cobro_nombres_vigentes() to public", "revoke all on function public.tg_cuenta_cobro_nombres_vigentes() from public", [11]);
  mutar("not SECURITY DEFINER", "alter function public.tg_cuenta_cobro_nombres_vigentes() security invoker", "alter function public.tg_cuenta_cobro_nombres_vigentes() security definer", [1]);
  mutar("318 immutability trigger dropped", `drop trigger trg_cuenta_cobro_aceptaciones_inmutable on ${ACC}`, `create trigger trg_cuenta_cobro_aceptaciones_inmutable before update or delete on ${ACC} for each row execute function public.tg_cuenta_cobro_aceptaciones_inmutable()`, [20, 22]);
  mutar("318 immutability trigger disabled", `alter table ${ACC} disable trigger trg_cuenta_cobro_aceptaciones_inmutable`, `alter table ${ACC} enable trigger trg_cuenta_cobro_aceptaciones_inmutable`, [20, 22]);
  mutar("extra trigger on the table", `create function public.tg_x380() returns trigger language plpgsql as $$ begin return new; end $$; create trigger trg_x380 before insert on ${ACC} for each row execute function public.tg_x380()`, `drop trigger trg_x380 on ${ACC}; drop function public.tg_x380()`, [22]);
  mutar("direct INSERT granted to authenticated", `grant insert on ${ACC} to authenticated`, `revoke all on ${ACC} from authenticated`, [23]);
  mutar("RLS disabled", `alter table ${ACC} disable row level security`, `alter table ${ACC} enable row level security`, [24]);
  mutar("aceptar_cuenta_cobro opened to authenticated", "grant execute on function public.aceptar_cuenta_cobro(text,bigint,jsonb,text,uuid) to authenticated", "revoke execute on function public.aceptar_cuenta_cobro(text,bigint,jsonb,text,uuid) from authenticated", [25]);
  mutar("guard body replaced by a no-op with the same name", "create or replace function public.tg_cuenta_cobro_nombres_vigentes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$ begin return new; end $$",
    leer(path.join(mig, F(380))).match(/create or replace function public\.tg_cuenta_cobro_nombres_vigentes[\s\S]*?end \$\$;/)[0], [1]);
  mutar("a column the guard reads is gone", "alter table public.agencias rename column nombre_comercial to nombre_comercial_x", "alter table public.agencias rename column nombre_comercial_x to nombre_comercial", [30]);

  // collisions before installing, on a database WITHOUT the guard
  const d = crear("s380e_" + SUF);
  aplicar(d, F(356)); aplicar(d, F(379));
  const casos = [
    ["a foreign function with the guard's name", "create function public.tg_cuenta_cobro_nombres_vigentes() returns trigger language plpgsql as $$ begin return new; end $$", "drop function public.tg_cuenta_cobro_nombres_vigentes()", 10],
    ["the guard's trigger name used on another table", "create function public.tg_otro380() returns trigger language plpgsql as $$ begin return new; end $$; create trigger trg_cuenta_cobro_nombres_vigentes before insert on public.aliados for each row execute function public.tg_otro380()", "drop trigger trg_cuenta_cobro_nombres_vigentes on public.aliados; drop function public.tg_otro380()", 11],
    ["318 immutability trigger missing", `drop trigger trg_cuenta_cobro_aceptaciones_inmutable on ${ACC}`, `create trigger trg_cuenta_cobro_aceptaciones_inmutable before update or delete on ${ACC} for each row execute function public.tg_cuenta_cobro_aceptaciones_inmutable()`, 4],
    ["a column the guard reads is missing", "alter table public.ventas rename column freelance_nombre to freelance_nombre_x", "alter table public.ventas rename column freelance_nombre_x to freelance_nombre", 2],
  ];
  const limpio = correr(d, PRE380);
  reg(resumen(limpio).veredicto === "APTO PARA APLICAR", "C0 baseline: preflight_380 APTO on the clean preceding schema", limpio.filter((f) => f.veredicto !== "OK"));
  for (const [nombre, mut, rev, orden] of casos) {
    psql(d, mut);
    const f = correr(d, PRE380);
    reg(ctl(f, orden).veredicto === "BLOQUEA" && resumen(f).veredicto === "NO APTO", `C preflight collision/prerequisite: ${nombre} -> control ${orden} BLOQUEA, NO APTO`, ctl(f, orden));
    psql(d, rev);
  }
  psql(d, `create function public.tg_x380() returns trigger language plpgsql as $$ begin return new; end $$; create trigger trg_x380 before insert on ${ACC} for each row execute function public.tg_x380()`);
  const otros = correr(d, PRE380);
  reg(ctl(otros, 12).veredicto === "REVISAR" && /trg_x380/.test(ctl(otros, 12).observado), "C preflight lists other BEFORE INSERT triggers on the table as REVISAR", ctl(otros, 12));
  psql(d, `drop trigger trg_x380 on ${ACC}; drop function public.tg_x380()`);
  reg(resumen(correr(d, PRE380)).veredicto === "APTO PARA APLICAR", "C preflight is APTO again after the collisions are removed");
  // privilege baseline captured by the preflight
  psql(d, `grant insert on ${ACC} to anon`);
  reg(ctl(correr(d, PRE380), 30).veredicto === "REVISAR", "C preflight baseline control 30 flags a direct write privilege on the table (REVISAR)");
  psql(d, `revoke all on ${ACC} from anon`);
} finally {
  for (const db of dbs.reverse()) { try { psql("postgres", `drop database if exists ${db} with (force)`); } catch { /* best effort */ } }
}
fs.writeFileSync(path.join(OUT, "99_resultado_secuencia380_381.json"), JSON.stringify({ total, fallos, registro }, null, 1));
console.log(`\nRESULTADO: ${total - fallos}/${total} controles OK${fallos ? ` · ${fallos} FALLOS` : ""}`);
process.exit(fallos ? 1 : 0);
