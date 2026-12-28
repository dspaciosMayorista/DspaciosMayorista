// Migration 382 (REVOKE TRUNCATE on public.cuenta_cobro_aceptaciones from anon/authenticated) on REAL PostgreSQL (Supabase image in Docker), disposable databases and SYNTHETIC data only.
//   S1  reproduce the observed state (anon + authenticated hold effective TRUNCATE; every other privilege denied), prove the destructive effect, apply 382, prove both become false and that the unauthorized
//       TRUNCATE is now a PERMISSION denial (SQLSTATE 42501), distinct from unrelated errors (immutability P0001, check 23514, name guard 40001). Contents, other privileges, RLS, triggers, role
//       memberships, default privileges, every other table's ACL, function ACLs and the service_role privileges are byte-identical before/after except the two TRUNCATE entries.
//   S2  re-apply is a no-op.   S3  database ALREADY corrected by the owner's manual REVOKE: preflight says so, 382 changes nothing.   S0  clean database (318 only revoked everything): same.
//   S4/S5/S6  TRUNCATE that a REVOKE cannot remove (PUBLIC, inherited through a role, granted by another grantor): preflight BLOQUEA, 382 aborts with M382_TRUNCATE_PERSISTE naming the route, nothing changes
//       (no role membership is altered).   S7  table absent: refuses (M382_REQUIERE_318).   S8  independent of 380/381 (applied on the preceding schema).
//   P   preflight/postcheck: ONE read-only statement each (run inside BEGIN READ ONLY), every row carries control/observed/expected/verdict, already-correct environment reported as such.
//   Also: postcheck_380 control 23 FAILS while TRUNCATE is effective (the TEST observation) and passes after 382.
// Usage: node truncate382_docker.mjs <repo app path> <container> <template (chain 1->378)> <out dir (outside Git)>      Exit code is non-zero when any control fails.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [repo, CT, PLANTILLA, OUT] = process.argv.slice(2);
if (!repo || !CT || !PLANTILLA || !OUT) throw new Error("usage: truncate382_docker.mjs <repo app path> <container> <template> <out dir>");
if (path.resolve(OUT).replace(/\\/g, "/").includes("/.worktrees/")) throw new Error("Evidence must live outside Git.");
fs.mkdirSync(OUT, { recursive: true });
const mig = path.join(repo, "supabase", "migrations"), scr = path.join(repo, "supabase", "scripts");
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const F = (n) => fs.readdirSync(mig).find((f) => f.startsWith(`20260601000${n}_`));
const SUF = Math.random().toString(16).slice(2, 7);
const PSQL = ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin"];
const args = (db, extra = []) => [...PSQL, "-d", db, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", ...extra];
const psql = (db, input, extra = []) => execFileSync("docker", args(db, extra), { input, encoding: "utf8", maxBuffer: 1 << 28 });
const intentar = (db, input, extra = []) => { try { return { ok: true, out: psql(db, input, extra), err: "" }; } catch (e) { return { ok: false, out: String(e.stdout || ""), err: String(e.stderr || e.message) }; } };
const q = (db, sql) => JSON.parse(psql(db, "select coalesce(json_agg(t), '[]'::json) from (" + sql.trim().replace(/;\s*$/, "") + "\n) t").trim());
const codigo = (err) => (/ERROR:\s+([0-9A-Z]{5}):/.exec(err) || [])[1];
const flags = (txt) => (/^begin;/m.test(txt) ? [] : ["-1"]);
let total = 0, fallos = 0; const registro = [];
const reg = (ok, texto, dato) => { total++; if (!ok) fallos++; registro.push({ ok, texto, dato }); console.log(`${ok ? "OK   " : "FALLO"} ${texto}${!ok && dato !== undefined ? "  -> " + JSON.stringify(dato).slice(0, 600) : ""}`); };
const dbs = [], roles = [];
const cortar = (db) => psql("postgres", `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()`);
let nDb = 0;
const copiar = (de, nombre) => { cortar(de); const db = `t382_${SUF}_${++nDb}`; psql("postgres", `create database ${db} template ${de}`); dbs.push(db); return db; };

const ACC = "public.cuenta_cobro_aceptaciones";
// T382_MUTANTE=<solo_anon|todo_truncate|sin_revoke> builds a deliberately WRONG migration to prove this harness detects it (negative control; never published)
const MUT = process.env.T382_MUTANTE;
const M382 = (() => { const t = leer(path.join(mig, F(382))); if (!MUT) return t; const r = "revoke truncate on table public.cuenta_cobro_aceptaciones from anon, authenticated;";
  if (!t.includes(r)) throw new Error("mutation point not found");
  return t.replace(r, MUT === "solo_anon" ? "revoke truncate on table public.cuenta_cobro_aceptaciones from anon;" : MUT === "todo_truncate" ? "revoke all on table public.cuenta_cobro_aceptaciones from anon, authenticated, service_role;" : "select 1;"); })();
const PRE = "preflight_382_cuenta_cobro_aceptaciones_sin_truncate.sql", POST = "postcheck_382_cuenta_cobro_aceptaciones_sin_truncate.sql", POST380 = "postcheck_380_cuenta_cobro_nombres_vigentes.sql";
const correr = (db, nombre) => {   // each script is ONE statement; BEGIN READ ONLY makes any write an error
  const sql = leer(path.join(scr, nombre)).replace(/;\s*$/, "");
  const out = psql(db, `begin read only;\nselect coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (\n${sql}\n) t;\ncommit;`);
  return JSON.parse(out.trim().split("\n").filter((l) => l.startsWith("[")).pop());
};
const ctl = (filas, orden) => filas.find((f) => f.orden === orden);
const resumen = (filas) => filas.find((f) => f.orden === 9999);
const completo = (filas) => filas.every((f) => ["control", "observado", "esperado", "veredicto"].every((k) => typeof f[k] === "string" && f[k].length > 0));
const efectivo = (db) => q(db, `select r.rolname, has_table_privilege(r.rolname, '${ACC}', 'TRUNCATE') as tr from pg_roles r where r.rolname in ('anon','authenticated') order by 1`).map((x) => `${x.rolname}=${x.tr}`).join(",");
const aclTabla = (db) => q(db, `select a.grantee::regrole::text as g, a.privilege_type as p, a.grantor::regrole::text as o from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where c.oid = '${ACC}'::regclass order by 1, 2, 3`).map((x) => `${x.g}:${x.p}:${x.o}`);
const snap = (db) => q(db, `select
  (select coalesce(jsonb_agg(jsonb_build_object('r', c.oid::regclass::text, 'acl', c.relacl::text) order by c.oid::regclass::text), '[]'::jsonb) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','p381_priv','auth','storage') and c.relkind in ('r','p','v','m','S','f')) as rel_acl,
  (select coalesce(string_agg(a.attrelid::regclass::text || '.' || a.attname || '=' || a.attacl::text, ';' order by a.attrelid::regclass::text, a.attname), '') from pg_attribute a where a.attacl is not null and a.attrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)) as col_acl,
  (select coalesce(string_agg(d::text, ';' order by d::text), '') from pg_default_acl d) as def_acl,
  (select coalesce(string_agg(m.roleid::regrole::text || '>' || m.member::regrole::text || ':' || m.admin_option::text, ';' order by m.roleid::regrole::text, m.member::regrole::text), '') from pg_auth_members m) as members,
  (select md5(string_agg(p.oid::regprocedure::text || coalesce(p.proacl::text, ''), ';' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace = 'public'::regnamespace) as fn_acl,
  (select string_agg(tgname || '=' || tgenabled::text, ',' order by tgname) from pg_trigger where tgrelid = '${ACC}'::regclass and not tgisinternal) as trg,
  (select relrowsecurity::text || '/' || relforcerowsecurity::text from pg_class where oid = '${ACC}'::regclass) as rls,
  (select string_agg(r.rolname || ':' || r.rolinherit::text, ',' order by r.rolname) from pg_roles r where r.rolname in ('anon','authenticated','service_role')) as roleattrs,
  (select count(*) from ${ACC}) as n,
  (select md5(coalesce(string_agg(t::text, '|' order by id), '')) from ${ACC} t) as sum,
  (select string_agg(p, ',' order by p) from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p where has_table_privilege('service_role', '${ACC}', p)) as service_privs,
  (select string_agg(r.rolname || ':' || p, ',' order by r.rolname, p) from pg_roles r, unnest(array['SELECT','INSERT','UPDATE','DELETE']) p where r.rolname in ('anon','authenticated') and has_table_privilege(r.rolname, '${ACC}', p)) as otros_priv`)[0];
const diffSnap = (a, b) => {   // names of the snapshot facets that differ (the per-relation ACL list is compared relation by relation)
  const dif = [];
  for (const k of Object.keys(a)) if (k !== "rel_acl" && JSON.stringify(a[k]) !== JSON.stringify(b[k])) dif.push(k);
  const mapa = (s) => Object.fromEntries(s.rel_acl.map((x) => [x.r, x.acl]));
  const A = mapa(a), B = mapa(b);
  for (const r of new Set([...Object.keys(A), ...Object.keys(B)])) if (A[r] !== B[r]) dif.push(`rel_acl:${r}`);
  return dif;
};

// ── Base: chain 1->378 + 356 + 379 + 380 (guard) + synthetic seed (acceptance rows, contracts, allies) ──────────────────────────────────────────
cortar(PLANTILLA);
const BASE = `t382b_${SUF}`; psql("postgres", `create database ${BASE} template ${PLANTILLA}`); dbs.push(BASE);
for (const n of [356, 379, 380]) { const t = leer(path.join(mig, F(n))); psql(BASE, t, flags(t)); }
psql(BASE, leer(path.join(scr, "seed_381_sintetico.sql")));
const IDS = q(BASE, `select (select id from public.aliados_b2b where numero_contrato = 'DTM-9002') as ab, (select aliado_id from public.aliados_b2b where numero_contrato = 'DTM-9002') as al,
                            (select aceptada_por::text from public.cuenta_cobro_aceptaciones limit 1) as usr, (select count(*)::int from public.cuenta_cobro_aceptaciones) as n`)[0];
reg(IDS.ab && IDS.al && IDS.usr && IDS.n >= 1, "B0 base: chain + 356 + 379 + 380 guard + synthetic seed (synthetic acceptance rows and ally/contract fixtures exist)", IDS);
reg(efectivo(BASE) === "anon=false,authenticated=false", "B1 on the clean chain the 318 `revoke all` already leaves TRUNCATE denied (the observed TEST/production privilege did not come from this repository's 318)", efectivo(BASE));
const baseInh = q(BASE, "select rolname, rolinherit from pg_roles where rolname in ('anon','authenticated')");

// Reproduction of the observed state: TRUNCATE granted to anon and authenticated, nothing else.
const reproducir = (db) => psql(db, `grant truncate on ${ACC} to anon, authenticated`);
const firmar = (pre = "", _prefijo = false) => `begin;
select public.registrar_firma_aliado(${IDS.al}, 'firmas/t382-1.png', repeat('e', 64), 'image/png', 100, '${IDS.usr}'::uuid);
with v as (select '${pre}' || v.cliente as cliente, ab.aliado as ab_aliado, al.nombre as al_nombre, coalesce(nullif(ag.nombre_comercial, ''), nullif(ag.razon_social, ''), 'D''SPACIOS TRAVEL') as razon_social
             from public.ventas v join public.aliados_b2b ab on ab.id = ${IDS.ab} join public.aliados al on al.id = ${IDS.al} join public.agencias ag on ag.tenant = v.tenant where v.numero_contrato = 'DTM-9002' limit 1),
     s as (select jsonb_build_object('v', '1', 'clave', 'ab:${IDS.ab}', 'numeroContrato', 'DTM-9002', 'concepto', 'Comisión por venta — Contrato DTM-9002 — Cliente ' || cliente,
                  'aliado', jsonb_build_object('id', ${IDS.al}, 'nombre', ab_aliado, 'titularCuenta', al_nombre), 'compania', jsonb_build_object('nombre', razon_social)) as snap from v)
select public.aceptar_cuenta_cobro('ab:${IDS.ab}', ${IDS.al}, snap, md5(snap::text) || md5(reverse(snap::text)), '${IDS.usr}'::uuid) from s;
commit;
select 'FIRMADA';`;

// ── P0: the scripts are single read-only statements ──────────────────────────────────────────────────────────────────────────────────────────
for (const nombre of [PRE, POST]) {
  const t = leer(path.join(scr, nombre)).replace(/--.*$/gm, "").trim();
  const sinCadenas = t.replace(/\$q\$[\s\S]*?\$q\$/g, "''").replace(/'(?:[^']|'')*'/g, "''");
  reg(!/;/.test(sinCadenas.replace(/;\s*$/, "")) && /^with\b/i.test(t) && !/\b(insert\s+into|update\s+\w|delete\s+from|truncate\s+\w|alter\s|drop\s|create\s|grant\s|revoke\s)/i.test(sinCadenas), `P0 ${nombre}: ONE statement, starts with WITH, no write/DDL verb outside strings`, null);
}

// ── S0: clean database ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
{
  const db = copiar(BASE);
  const pre = correr(db, PRE);
  reg(completo(pre), "S0 preflight rows carry control/observed/expected/verdict", pre.filter((f) => !f.control));
  reg(resumen(pre).veredicto === "YA CORRECTO · NADA QUE APLICAR" && ctl(pre, 10).veredicto === "OK" && ctl(pre, 11).veredicto === "OK", "S0 clean database: preflight reports ALREADY CORRECT (nothing to apply)", resumen(pre));
  const s0 = snap(db);
  const r = intentar(db, M382, flags(M382));
  const s1 = snap(db);
  reg(r.ok && diffSnap(s0, s1).length === 0, "S0 applying 382 on an already-correct database succeeds and changes nothing (ACLs, memberships, defaults, functions, triggers, RLS, data identical)", { err: r.err.slice(0, 300), dif: diffSnap(s0, s1) });
  const post = correr(db, POST);
  reg(completo(post) && resumen(post).veredicto === "PERMISOS CORRECTOS" && post.every((f) => f.veredicto !== "FALLA"), "S0 postcheck: PERMISOS CORRECTOS", post.filter((f) => f.veredicto === "FALLA"));
}

// ── S1: the observed state, then the fix ─────────────────────────────────────────────────────────────────────────────────────────────────────
{
  const db = copiar(BASE);
  reproducir(db);
  reg(efectivo(db) === "anon=true,authenticated=true", "S1 reproduced: anon and authenticated have EFFECTIVE TRUNCATE", efectivo(db));
  const otros = q(db, `select count(*)::int n from (select r.rolname, p from pg_roles r, unnest(array['SELECT','INSERT','UPDATE','DELETE']) p where r.rolname in ('anon','authenticated') and has_table_privilege(r.rolname, '${ACC}', p)) x`)[0].n;
  const pub = q(db, `select count(*)::int n from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where c.oid = '${ACC}'::regclass and a.grantee = 0`)[0].n;
  reg(otros === 0 && pub === 0, "S1 reproduced exactly as observed: SELECT/INSERT/UPDATE/DELETE denied for both, PUBLIC holds nothing", { otros, pub });
  const nAntes = q(db, `select count(*)::int n from ${ACC}`)[0].n;
  // Destructive effect (synthetic data, inside a transaction that is rolled back): TRUNCATE skips the row-level immutability trigger and RLS.
  for (const rol of ["anon", "authenticated"]) {
    const x = intentar(db, `begin; set local role ${rol}; truncate ${ACC}; reset role; select 'RESTANTES=' || count(*) from ${ACC}; rollback;`);
    reg(x.ok && /RESTANTES=0/.test(x.out) && q(db, `select count(*)::int n from ${ACC}`)[0].n === nAntes, `S1 BEFORE the fix, ${rol} empties the immutable table with TRUNCATE (row triggers/RLS do not apply) — undone by the rollback; rows still ${nAntes}`, x.err.slice(0, 200));
  }
  const pre = correr(db, PRE);
  reg(completo(pre) && ctl(pre, 10).veredicto === "CORREGIR" && ctl(pre, 11).veredicto === "CORREGIR" && ctl(pre, 12).veredicto === "OK" && ctl(pre, 13).veredicto === "OK" && resumen(pre).veredicto === "APTO PARA APLICAR",
    "S1 preflight: controls 10/11 CORREGIR, no unremovable route, APTO PARA APLICAR", pre.filter((f) => f.veredicto !== "OK"));
  const postAntes = correr(db, POST);
  reg(ctl(postAntes, 10).veredicto === "FALLA" && ctl(postAntes, 11).veredicto === "FALLA" && resumen(postAntes).veredicto === "HAY FALLAS", "S1 postcheck BEFORE the fix fails (it does not pass vacuously)", [ctl(postAntes, 10), ctl(postAntes, 11)]);
  const p380 = correr(db, POST380);
  reg(ctl(p380, 23).veredicto === "FALLA", "S1 postcheck_380 control 23 FAILS while TRUNCATE is effective (this is what the owner saw in TEST)", ctl(p380, 23));
  const s0 = snap(db), acl0 = aclTabla(db);
  fs.writeFileSync(path.join(OUT, "S1_preflight_before.json"), JSON.stringify(pre, null, 1));
  fs.writeFileSync(path.join(OUT, "S1_postcheck_before.json"), JSON.stringify(postAntes, null, 1));
  const r = intentar(db, M382, flags(M382));
  reg(r.ok, "S1 migration 382 applies", r.err.slice(0, 400));
  const s1 = snap(db), acl1 = aclTabla(db);
  reg(efectivo(db) === "anon=false,authenticated=false", "S1 AFTER: both effective TRUNCATE privileges are false", efectivo(db));
  const quitadas = acl0.filter((x) => !acl1.includes(x)), nuevas = acl1.filter((x) => !acl0.includes(x));
  reg(nuevas.length === 0 && quitadas.length === 2 && quitadas.every((x) => /^(anon|authenticated):TRUNCATE:/.test(x)), "S1 the ONLY ACL change on the table is the removal of anon:TRUNCATE and authenticated:TRUNCATE", { quitadas, nuevas });
  const dif = diffSnap(s0, s1);
  reg(dif.length === 1 && /^rel_acl:(public\.)?cuenta_cobro_aceptaciones$/.test(dif[0]), "S1 nothing else changed: other tables' ACLs, column ACLs, default privileges, role memberships and attributes, function ACLs, triggers, RLS, row contents and service_role privileges are identical", dif);
  reg(s1.n === s0.n && s1.sum === s0.sum && s1.otros_priv === s0.otros_priv && s1.service_privs === s0.service_privs, "S1 table contents (count + checksum), anon/authenticated other privileges and service_role privileges unchanged", { n: [s0.n, s1.n], service: s1.service_privs });
  const post = correr(db, POST);
  fs.writeFileSync(path.join(OUT, "S1_postcheck_after.json"), JSON.stringify(post, null, 1));
  reg(completo(post) && resumen(post).veredicto === "PERMISOS CORRECTOS" && post.every((f) => f.veredicto !== "FALLA"), "S1 postcheck AFTER: PERMISOS CORRECTOS", post.filter((f) => f.veredicto === "FALLA"));
  const preDespues = correr(db, PRE);
  reg(resumen(preDespues).veredicto === "YA CORRECTO · NADA QUE APLICAR", "S1 preflight AFTER reports the environment as ALREADY CORRECT", resumen(preDespues));
  reg(ctl(correr(db, POST380), 23).veredicto === "OK", "S1 postcheck_380 control 23 passes once 382 is applied");
  // Unauthorized operation, distinguishing permission denial from unrelated constraint errors.
  for (const rol of ["anon", "authenticated"]) {
    const x = intentar(db, `begin; set local role ${rol}; truncate ${ACC}; rollback;`);
    reg(!x.ok && codigo(x.err) === "42501" && /permission denied for table cuenta_cobro_aceptaciones/.test(x.err), `S1 AFTER, ${rol} TRUNCATE -> SQLSTATE 42501 permission denied (not a constraint/trigger error)`, x.err.slice(0, 300));
    for (const [verbo, sql] of [["SELECT", `select count(*) from ${ACC}`], ["INSERT", `insert into ${ACC} (clave) values ('x')`], ["UPDATE", `update ${ACC} set clave = clave`], ["DELETE", `delete from ${ACC}`]]) {
      const y = intentar(db, `begin; set local role ${rol}; ${sql}; rollback;`);
      reg(!y.ok && codigo(y.err) === "42501", `S1 ${rol} ${verbo} still denied by permission (42501), as before`, y.err.slice(0, 200));
    }
  }
  reg(q(db, `select count(*)::int n from ${ACC}`)[0].n === nAntes, "S1 the synthetic rows are all still there after the denied attempts");
  // Unrelated errors keep their own codes: the acceptance immutability and the 380 name guard still act.
  const upd = intentar(db, `update ${ACC} set snapshot_hash = repeat('f', 64)`);
  reg(!upd.ok && codigo(upd.err) === "P0001" && /no se modifica ni se borra/.test(upd.err), "S1 UPDATE as the owner is rejected by the 318 immutability trigger (P0001), unchanged", upd.err.slice(0, 250));
  const del = intentar(db, `delete from ${ACC}`);
  reg(!del.ok && codigo(del.err) === "P0001" && /no se modifica ni se borra/.test(del.err), "S1 DELETE is rejected by the immutability trigger (P0001), unchanged", del.err.slice(0, 250));
  const chk = intentar(db, `insert into ${ACC} (clave, aliado_id, version, snapshot, snapshot_hash, firma_id, firma_sha256, aceptada_por) values ('zz:1', ${IDS.al}, 1, '{}'::jsonb, 'no-es-hex', 1, 'x', '${IDS.usr}'::uuid)`);
  reg(!chk.ok && codigo(chk.err) === "23514", "S1 a malformed hash is a CHECK violation (23514), a different class of error from the permission denial", chk.err.slice(0, 250));
  const mal = intentar(db, firmar("ZZ ", true));
  reg(!mal.ok && codigo(mal.err) === "40001" && /CUENTA_COBRO_DESFASADA/.test(mal.err), "S1 the 380 name guard still rejects an acceptance that freezes a stale name (40001 CUENTA_COBRO_DESFASADA)", mal.err.slice(0, 250));
  const nAc = q(db, `select count(*)::int n from ${ACC} where clave = 'ab:${IDS.ab}'`)[0].n;
  const bien = intentar(db, firmar(""));
  reg(bien.ok && /FIRMADA/.test(bien.out) && q(db, `select count(*)::int n from ${ACC} where clave = 'ab:${IDS.ab}'`)[0].n === nAc + 1, "S1 a legitimate acceptance (live names) is still recorded: 382 does not interfere with the guard or with aceptar_cuenta_cobro", bien.err.slice(0, 300));
  const rl = q(db, `select (select count(*)::int from ${ACC}) as n`)[0].n;
  // S2: re-apply
  const s2a = snap(db);
  const r2 = intentar(db, M382, flags(M382));
  const s2b = snap(db);
  reg(r2.ok && diffSnap(s2a, s2b).length === 0 && s2b.n === rl, "S2 re-applying 382 is a safe no-op (nothing changes)", { err: r2.err.slice(0, 300), dif: diffSnap(s2a, s2b) });
  reg(resumen(correr(db, POST)).veredicto === "PERMISOS CORRECTOS", "S2 postcheck after the second application: PERMISOS CORRECTOS");
}

// ── S3: owner's manual fix already applied (TEST) ────────────────────────────────────────────────────────────────────────────────────────────
{
  const db = copiar(BASE);
  reproducir(db);
  psql(db, `REVOKE TRUNCATE ON TABLE ${ACC} FROM anon, authenticated;`);
  const s0 = snap(db);
  const pre = correr(db, PRE);
  reg(resumen(pre).veredicto === "YA CORRECTO · NADA QUE APLICAR" && ctl(pre, 10).veredicto === "OK" && ctl(pre, 11).veredicto === "OK", "S3 TEST-like state (manual REVOKE done): preflight reports ALREADY CORRECT", resumen(pre));
  const post0 = correr(db, POST);
  reg(resumen(post0).veredicto === "PERMISOS CORRECTOS", "S3 postcheck confirms the manual correction (PERMISOS CORRECTOS)");
  const r = intentar(db, M382, flags(M382));
  const s1 = snap(db);
  reg(r.ok && diffSnap(s0, s1).length === 0, "S3 running 382 on the manually corrected database succeeds and changes nothing", { err: r.err.slice(0, 300), dif: diffSnap(s0, s1) });
}

// ── S4/S5/S6: privilege routes a REVOKE from anon/authenticated cannot remove ────────────────────────────────────────────────────────────────
const noRemovible = (nombre, preparar, viaPre, viaErr) => {
  const db = copiar(BASE);
  preparar(db);
  const s0 = snap(db), acl0 = aclTabla(db);
  const pre = correr(db, PRE);
  reg(completo(pre) && ctl(pre, 12).veredicto === "BLOQUEA" && resumen(pre).veredicto === "NO APTO", `${nombre} preflight: control 12 BLOQUEA, NO APTO (explains the route)`, ctl(pre, 12));
  reg(viaPre.test(ctl(pre, 12).observado), `${nombre} preflight names the route`, ctl(pre, 12).observado);
  const r = intentar(db, M382, flags(M382));
  reg(!r.ok && /M382_TRUNCATE_PERSISTE/.test(r.err) && viaErr.test(r.err), `${nombre} migration 382 ABORTS with M382_TRUNCATE_PERSISTE and names the route`, r.err.slice(0, 500));
  const s1 = snap(db), acl1 = aclTabla(db);
  reg(JSON.stringify(acl0) === JSON.stringify(acl1) && diffSnap(s0, s1).length === 0, `${nombre} the abort left EVERYTHING as it was (ACL of the table, memberships, all other facets)`, { dif: diffSnap(s0, s1) });
  const post = correr(db, POST);
  reg(ctl(post, 10).veredicto === "FALLA" || ctl(post, 11).veredicto === "FALLA" || ctl(post, 12).veredicto === "FALLA", `${nombre} postcheck reports the privilege that remains`, resumen(post));
  return db;
};
{
  const inh = Object.fromEntries(baseInh.map((x) => [x.rolname, x.rolinherit]));
  // S4 PUBLIC (plus a direct grant to anon: the abort must not leave its direct revoke half-done)
  noRemovible("S4 PUBLIC", (db) => psql(db, `grant truncate on ${ACC} to public; grant truncate on ${ACC} to anon`), /PUBLIC/, /vía PUBLIC=t/);
  // S5 inherited through another role (anon/authenticated are NOINHERIT in Supabase; enable it for the scenario only and restore it afterwards)
  psql("postgres", "create role r382_grp nologin"); roles.push("r382_grp");
  for (const rol of ["anon", "authenticated"]) if (inh[rol] === false) psql("postgres", `alter role ${rol} inherit`);
  try {
    const db5 = noRemovible("S5 inherited", (db) => psql(db, `grant truncate on ${ACC} to r382_grp; grant r382_grp to anon, authenticated;`), /membresía de r382_grp/, /membresía de rol=r382_grp/);
    reg(q(db5, "select count(*)::int n from pg_auth_members m where m.roleid = 'r382_grp'::regrole")[0].n === 2, "S5 role memberships were NOT altered by the migration (anon and authenticated are still members of the group)");
    reg(q(db5, "select (select relacl::text from pg_class where oid = '" + ACC + "'::regclass) as a")[0].a.includes("r382_grp=D"), "S5 the group's own TRUNCATE grant is untouched");
  } finally {
    for (const rol of ["anon", "authenticated"]) if (inh[rol] === false) psql("postgres", `alter role ${rol} noinherit`);
  }
  // S6 granted by another grantor
  psql("postgres", "create role r382_otro nologin"); roles.push("r382_otro");
  noRemovible("S6 other grantor", (db) => psql(db, `grant truncate on ${ACC} to r382_otro with grant option; set role r382_otro; grant truncate on ${ACC} to anon, authenticated; reset role;`), /otro otorgante/, /otro otorgante=t/);
  reg(q("postgres", "select string_agg(rolname || ':' || rolinherit::text, ',' order by rolname) s from pg_roles where rolname in ('anon','authenticated')")[0].s === baseInh.map((x) => `${x.rolname}:${x.rolinherit}`).sort().join(","), "S5/S6 anon/authenticated role attributes restored exactly as found");
}

// ── S7: table absent; S8: independent of 380/381 ────────────────────────────────────────────────────────────────────────────────────────────
{
  const db = copiar(PLANTILLA);   // chain 1->378 only (no 356/379/380/381)
  const r8 = intentar(db, "grant truncate on " + ACC + " to anon, authenticated;");
  const pre8 = correr(db, PRE);
  reg(r8.ok && ctl(pre8, 10).veredicto === "CORREGIR" && resumen(pre8).veredicto === "APTO PARA APLICAR", "S8 on the preceding schema (no 380/381/379) the preflight is APTO PARA APLICAR", resumen(pre8));
  const ap = intentar(db, M382, flags(M382));
  const post8 = correr(db, POST);
  reg(ap.ok && efectivo(db) === "anon=false,authenticated=false" && resumen(post8).veredicto === "PERMISOS CORRECTOS", "S8 382 applies and verifies on a database without 380/381 (independent of them)", { err: ap.err.slice(0, 300), post: post8.filter((f) => f.veredicto === "FALLA") });
  const db7 = copiar(PLANTILLA);
  psql(db7, `drop table ${ACC} cascade`);
  const pre7 = correr(db7, PRE);
  reg(completo(pre7) && ctl(pre7, 1).veredicto === "BLOQUEA" && resumen(pre7).veredicto === "NO APTO", "S7 table absent: preflight BLOQUEA / NO APTO", ctl(pre7, 1));
  const r7 = intentar(db7, M382, flags(M382));
  reg(!r7.ok && /M382_REQUIERE_318/.test(r7.err), "S7 migration 382 refuses when the table is missing (M382_REQUIERE_318), nothing changed", r7.err.slice(0, 300));
}

// ── M: static properties of the migration text ──────────────────────────────────────────────────────────────────────────────────────────────
{
  const sinComentarios = M382.replace(/^\s*--.*$/gm, "");
  const reg382 = [...sinComentarios.matchAll(/^\s*revoke\b[^;]*;/gim)].map((m) => m[0].replace(/\s+/g, " ").trim());
  reg(reg382.length === 1 && /^revoke truncate on table public\.cuenta_cobro_aceptaciones from anon, authenticated;$/i.test(reg382[0]), "M the migration contains exactly one REVOKE: TRUNCATE on that table from anon, authenticated", reg382);
  reg(!/\bcascade\b/i.test(sinComentarios) && !/\bgrant\b/i.test(sinComentarios) && !/alter default privileges|alter role|create role|alter table|create trigger|drop trigger|service_role/i.test(sinComentarios), "M no CASCADE, no GRANT, no default-privilege/role/RLS/trigger statements, never mentions service_role outside comments");
  reg(!fs.readdirSync(scr).some((f) => /^rollback_382/.test(f)), "M no ordinary rollback script exists for 382 (it would re-grant the unsafe permission)");
}

for (const db of dbs.reverse()) { try { cortar(db); psql("postgres", `drop database if exists ${db} with (force)`); } catch { /* best effort */ } }
for (const r of roles) { try { psql("postgres", `drop role if exists ${r}`); } catch { /* best effort */ } }
fs.writeFileSync(path.join(OUT, "99_resultado_truncate382.json"), JSON.stringify({ total, fallos, registro }, null, 1));
console.log(`\nRESULTADO: ${total - fallos}/${total} controles OK${fallos ? ` · ${fallos} FALLOS` : ""}`);
process.exit(fallos ? 1 : 0);
