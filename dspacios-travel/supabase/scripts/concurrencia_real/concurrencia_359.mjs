// Prueba de concurrencia GENUINA de la migración 359 (guardar_ficha_destino): dos sesiones
// PostgreSQL REALES y SEPARADAS (dos conexiones TCP distintas a un servidor Postgres real, vía
// `embedded-postgres` — un binario nativo, NO Docker, NO WASM) llamando guardar_ficha_destino al
// mismo tiempo sobre un destino sin aviso previo. Ver README.md de esta carpeta para la receta de
// instalación (ninguno de los dos paquetes usados aquí es dependencia del repo) y el resultado de
// la corrida de referencia.
//
// Uso: node concurrencia_359.mjs <repo dspacios-travel>
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = process.argv[2];
const migDir = path.join(repo, "supabase", "migrations");
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "data-real");
const PORT = 28432;

// Mismo "entorno" mínimo de Supabase que supabase/scripts/pglite_cadena/cadena.mjs (roles
// anon/authenticated/service_role, esquemas auth/storage) — se repite aquí porque este script
// corre contra un Postgres REAL, no PGlite, y necesita el mismo set de roles/funciones.
const ENTORNO = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role supabase_admin nologin superuser; create role authenticator nologin; create role supabase_auth_admin nologin; create role dashboard_user nologin;
grant anon, authenticated, service_role to authenticator;
create schema if not exists extensions; create extension if not exists "uuid-ossp" with schema extensions;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}'::jsonb, raw_app_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now(), updated_at timestamptz, last_sign_in_at timestamptz, banned_until timestamptz);
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid, created_at timestamptz default now(), updated_at timestamptz, not_after timestamptz);
create function auth.uid() returns uuid language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $f$;
create function auth.role() returns text language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), 'anon') $f$;
create function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
create function auth.email() returns text language sql stable as $f$ select (auth.jwt() ->> 'email') $f$;
create schema storage;
create table storage.buckets (id text primary key, name text, owner uuid, created_at timestamptz default now(), updated_at timestamptz default now(), public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid, created_at timestamptz default now(), updated_at timestamptz default now(), metadata jsonb, path_tokens text[]);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $f$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $f$;
create function storage.filename(name text) returns text language sql immutable as $f$ select (string_to_array(name, '/'))[array_length(string_to_array(name, '/'), 1)] $f$;
grant usage on schema public, auth, storage, extensions to anon, authenticated, service_role;
grant all on all tables in schema storage to service_role;
grant select on all tables in schema storage to authenticated, anon;
grant select, update on auth.users to service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

let total = 0, fallos = 0;
const reg = (ok, texto) => { total++; if (!ok) fallos++; console.log(`${ok ? "OK   " : "FALLO"} ${texto}`); };

fs.rmSync(dataDir, { recursive: true, force: true });
const pgServer = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres",
  port: PORT,
  persistent: false,
  autoRehydrateSymlinks: true,
  // El locale regional de Windows (ej. "Spanish_Colombia") elige por defecto la codificación
  // WIN1252, que no puede representar los caracteres de los comentarios UTF-8 de las migraciones.
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});

console.log("inicializando postgres embebido real...");
await pgServer.initialise();
await pgServer.start();
console.log(`postgres real arriba en el puerto ${PORT}`);

const setup = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", password: "postgres", database: "postgres" });
await setup.connect();

await setup.query(ENTORNO);
console.log("entorno (roles/auth/storage) creado");

// La 359 (web_paginas/web_secciones, 079; mi_rol(), 005/140) no depende de nada más reciente —
// ajustar si la migración bajo prueba necesitara algo posterior.
const HASTA = 145;
const archivos = fs.readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort();
let aplicadas = 0;
for (const f of archivos) {
  const n = Number(f.match(/^2026060100(\d{4})_/)?.[1] ?? NaN);
  if (Number.isNaN(n) || n > HASTA) continue; // la 359 se aplica aparte, abajo
  await setup.query(leer(path.join(migDir, f)));
  aplicadas++;
}
console.log(`cadena real aplicada: ${aplicadas} migraciones (hasta la ${HASTA})`);

await setup.query(leer(path.join(migDir, "20260601000359_ficha_destino_comun.sql")));
console.log("migración 359 aplicada");

// ── Usuario de prueba (superadmin) ──────────────────────────────────────────
const ADMIN_UUID = "00000000-0000-0000-0000-000000000359";
await setup.query("insert into auth.users (id, email) values ($1, 'concurrencia-real@x.test') on conflict (id) do nothing", [ADMIN_UUID]);
await setup.query(
  "insert into public.usuarios (id, email, nombre, rol, activo, tenant) values ($1, 'concurrencia-real@x.test', 'Superadmin real', 'superadmin', true, 'mayorista') on conflict (id) do update set rol = excluded.rol, activo = true",
  [ADMIN_UUID]
);

// ── Fixture: destino ACTIVO con hero/plan/texto, SIN ningún aviso previo ────
const PAGE_ID = 9001;
await setup.query("delete from public.web_secciones where pagina_id = $1", [PAGE_ID]);
await setup.query("delete from public.web_paginas where id = $1", [PAGE_ID]);
await setup.query(
  "insert into public.web_paginas (id, slug, titulo, tipo, orden, ficha_destino_activa) values ($1, 'concurrencia-real', 'Concurrencia real', 'destino', 0, true)",
  [PAGE_ID]
);
await setup.query(
  `insert into public.web_secciones (pagina_id, tipo, orden, datos) values
     ($1, 'hero', 0, jsonb_build_object('titulo','Concurrencia real','subtitulo','','imagen','https://cdn/base.webp','cta_texto','Cotizar','cta_url','/tarifario')),
     ($1, 'plan', 1, jsonb_build_object('incluye_titulo','EL PLAN INCLUYE:','incluye', jsonb_build_array('Base.'), 'no_incluye_titulo','EL PLAN NO INCLUYE:','no_incluye', jsonb_build_array('Base.'))),
     ($1, 'texto', 2, jsonb_build_object('titulo','Actividades base','cuerpo','Cuerpo base.'))`,
  [PAGE_ID]
);
reg(true, "fixture: destino activo con hero/plan/texto, sin aviso previo, creado");

// ── Dos sesiones REALES y SEPARADAS (dos conexiones TCP distintas) ──────────
const clientA = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", password: "postgres", database: "postgres" });
const clientB = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", password: "postgres", database: "postgres" });
await clientA.connect();
await clientB.connect();

async function fijarClaims(client) {
  await client.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: ADMIN_UUID, role: "authenticated" })]);
  await client.query("select set_config('request.jwt.claim.sub', $1, false)", [ADMIN_UUID]);
}
await fijarClaims(clientA);
await fijarClaims(clientB);

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// Sesión A: toma el candado explícitamente, lo mantiene con pg_sleep(2) DENTRO de su propia
// transacción, y recién ahí llama a la función real (su propio FOR UPDATE sobre la misma fila,
// en la MISMA transacción, es un no-op inmediato: ya la tiene). Termina con COMMIT.
await clientA.query("begin");
await clientA.query("select id from public.web_paginas where id = $1 for update", [PAGE_ID]);
console.log("sesión A: candado tomado, durmiendo 2s con el candado abierto...");

const inicioA = Date.now();
const tareaA = (async () => {
  await clientA.query("select pg_sleep(2)");
  await clientA.query(
    "select public.guardar_ficha_destino($1,$2,$3,$4,$5,$6,$7,$8)",
    [PAGE_ID, "Subtítulo A", "https://cdn/sesion-A.webp", ["Incluye A."], ["No incluye A."], "Título A", "Cuerpo A", "Aviso de A (sesión real)"]
  );
  await clientA.query("commit");
  return Date.now() - inicioA;
})();

// Deja que A esté genuinamente "en vuelo" (durmiendo con el candado tomado) antes de lanzar B.
await delay(400);

console.log("sesión B: intentando guardar AHORA, mientras A sigue durmiendo con el candado...");
const inicioB = Date.now();
const tareaB = clientB
  .query(
    "select public.guardar_ficha_destino($1,$2,$3,$4,$5,$6,$7,$8)",
    [PAGE_ID, "Subtítulo B", "https://cdn/sesion-B.webp", ["Incluye B."], ["No incluye B."], "Título B", "Cuerpo B", "Aviso de B (sesión real)"]
  )
  .then(() => Date.now() - inicioB);

const [duracionA, duracionB] = await Promise.all([tareaA, tareaB]);
console.log(`sesión A terminó en ${duracionA}ms; sesión B terminó en ${duracionB}ms`);

reg(duracionB >= 1200, `sesión B quedó REALMENTE bloqueada esperando el candado de A (duración=${duracionB}ms, se esperaba >=1200ms — A dormía 2000ms y B empezó ~400ms después)`);

// ── Verificación del resultado final (vía una TERCERA conexión, de solo lectura) ──────────────
const { rows: filas } = await setup.query("select tipo, datos from public.web_secciones where pagina_id = $1 order by tipo", [PAGE_ID]);
const porTipo = Object.fromEntries(filas.map((f) => [f.tipo, f.datos]));
const conteosPorTipo = {};
for (const f of filas) conteosPorTipo[f.tipo] = (conteosPorTipo[f.tipo] ?? 0) + 1;

reg(filas.length === 4, `exactamente 4 filas en total (una por bloque: hero/plan/texto/aviso) — hubo ${filas.length}`);
reg(
  Object.values(conteosPorTipo).every((n) => n === 1),
  `cada tipo aparece UNA sola vez (nunca duplicado) — conteos: ${JSON.stringify(conteosPorTipo)}`
);

const heroImagen = porTipo.hero?.imagen;
const textoTitulo = porTipo.texto?.titulo;
const avisoTexto = porTipo.aviso?.texto;
const esIntegramenteDeB = heroImagen === "https://cdn/sesion-B.webp" && textoTitulo === "Título B" && avisoTexto === "Aviso de B (sesión real)";
const esIntegramenteDeA = heroImagen === "https://cdn/sesion-A.webp" && textoTitulo === "Título A" && avisoTexto === "Aviso de A (sesión real)";
reg(
  esIntegramenteDeA || esIntegramenteDeB,
  `el resultado final es ÍNTEGRAMENTE de UNA sola sesión (nunca una mezcla de A y B) — hero=${heroImagen} texto=${textoTitulo} aviso=${avisoTexto}`
);
reg(esIntegramenteDeB, `además, es el de B (quien confirmó al final, tras esperar a A) — confirma el orden real observado`);

await clientA.end();
await clientB.end();
await setup.end();
await pgServer.stop();
fs.rmSync(dataDir, { recursive: true, force: true });

console.log(`\nRESULTADO: ${total - fallos}/${total} OK, ${fallos} FALLO`);
process.exit(fallos ? 1 : 0);
