// Prueba de concurrencia GENUINA del RPC `crear_pasajeros_contrato_multi_con_sillas`
// (migración 201, `supabase/migrations/20260601000201_pasajero_antes_contrato_vuelos.sql`)
// — el mismo RPC que usa `convertirCotizacionCarrito` para reservar sillas de un
// bloqueo, incluidos los ítems Bernalo (#13/#14: la sesión previa confirmó que el
// candado de sillas/cupos no tiene nada específico de Bernalo — es el MISMO
// mecanismo `_ajustar_sillas_bloqueo_nucleo` para cualquier item tipo "bloqueo").
//
// DOS sesiones PostgreSQL REALES y SEPARADAS (dos conexiones TCP distintas a un
// servidor Postgres real vía `embedded-postgres` — un binario NATIVO, NO Docker,
// NO WASM) compitiendo por el ÚLTIMO cupo (cupos_total=1) del mismo bloqueo, cada
// una intentando reservarlo para un contrato distinto. Ver README.md de esta
// carpeta (heredado de la prueba de la migración 359) para la receta de
// instalación — ninguno de los paquetes usados aquí (`embedded-postgres`, `pg`)
// es dependencia del repo.
//
// A diferencia de la prueba de la 359 (candado de UNA fila, `web_paginas`), aquí
// el candado real está en `_ajustar_sillas_bloqueo_nucleo`: `select ... from
// public.sillas where bloqueo_id = $1 for update` sobre TODO el pool de sillas
// del bloqueo. La sesión A lo toma EXPLÍCITO y lo retiene con `pg_sleep(2)` DENTRO
// de su propia transacción antes de llamar al RPC real (su propio `for update`
// sobre las MISMAS filas, en la MISMA transacción, es un no-op inmediato); la
// sesión B llama al RPC real ~400ms después, mientras A sigue "dormida" con el
// candado tomado — B queda genuinamente bloqueada esperando ese candado.
//
// Además de medir cuánto tardó B en resolver, esta prueba muestrea
// `pg_stat_activity` (desde una TERCERA conexión, de solo lectura) mientras A
// duerme para capturar, con el propio Postgres como testigo, que el backend de B
// de verdad quedó con `wait_event_type = 'Lock'` — no solo que tardó.
//
// Esta corrida TAMBIÉN replica la cadena COMPLETA de migraciones del repo (todas
// las que haya en `supabase/migrations/`, no solo hasta la 201) antes de montar
// el fixture — a diferencia de `concurrencia_359.mjs` (que se detiene en un
// número fijo), este script existe específicamente para verificar que la cadena
// completa aplica limpio sobre Postgres NATIVO real (no solo sobre PGlite/WASM,
// que es lo que ya prueba `pglite_cadena`).
//
// Uso: node concurrencia_201_bernalo_multi.mjs <repo dspacios-travel>
//      env: CONTINUE=1 sigue después de un fallo real de migración (diagnóstico);
//           HASTA=<n> detiene la cadena en esa migración (diagnóstico).
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = process.argv[2];
if (!repo) { console.error("Uso: node concurrencia_201_bernalo_multi.mjs <repo dspacios-travel>"); process.exit(2); }
const migDir = path.join(repo, "supabase", "migrations");
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "data-real-bernalo");
const PORT = 28433; // distinto del 28432 de concurrencia_359.mjs, por si ambos corrieran cerca en el tiempo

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
  // El locale regional de Windows (ej. "Spanish_Colombia") elige por defecto la
  // codificación WIN1252, que no puede representar los caracteres de los
  // comentarios UTF-8 de las migraciones reales del repo.
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});

console.log("inicializando postgres embebido real (binario nativo, no Docker, no WASM)...");
await pgServer.initialise();
await pgServer.start();
console.log(`postgres real arriba en el puerto ${PORT}`);

const setup = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", password: "postgres", database: "postgres" });
await setup.connect();
console.log((await setup.query("select version()")).rows[0].version);

// Mismo "entorno" mínimo de Supabase que ya usa `supabase/scripts/pglite_cadena/`
// (roles anon/authenticated/service_role/…, esquemas auth/storage) — se importa
// DIRECTO del módulo real del repo (nunca se copia a mano) para que esta prueba
// nunca diverja en silencio de lo que usa la batería PGlite.
const { ENTORNO } = await import(pathToFileURL(path.join(repo, "supabase", "scripts", "pglite_cadena", "entorno.mjs")).href);
await setup.query(ENTORNO);
console.log("entorno (roles/auth/storage) creado");

// ── Cadena REAL y COMPLETA de migraciones (todas las que haya en el repo) ──────
const hasta = process.env.HASTA ? Number(process.env.HASTA) : Infinity;
const archivos = fs.readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort();
let aplicadas = 0;
const fallosMigracion = [];
for (const f of archivos) {
  const n = Number(f.match(/^2026060100(\d{4})_/)?.[1] ?? NaN);
  if (!Number.isNaN(n) && n > hasta) break;
  try {
    await setup.query(leer(path.join(migDir, f)));
    aplicadas++;
  } catch (e) {
    fallosMigracion.push({ f, msg: String(e.message).split("\n")[0] });
    try { await setup.query("rollback"); } catch { /* no había transacción abierta */ }
    console.log(`STOP ${f}: ${fallosMigracion.at(-1).msg}`);
    if (!process.env.CONTINUE) break;
  }
}
reg(
  fallosMigracion.length === 0,
  `cadena REAL completa aplicada sobre Postgres NATIVO: ${aplicadas} de ${archivos.length} migraciones` +
    (fallosMigracion.length ? ` — ${fallosMigracion.length} fallo(s): ${fallosMigracion.map((x) => x.f).join(", ")}` : ""),
);
// A partir de aquí, TODO el resto de la prueba queda envuelto en este `if`
// (en vez de usar `process.exit()` a mitad de archivo): un `process.exit()`
// corta de raíz el apagado asíncrono que `embedded-postgres` todavía necesita
// hacer tras `pgServer.stop()` (confirmado en una corrida real de este mismo
// script: dejó un `postgres.exe` huérfano reteniendo la memoria compartida
// del cluster, y la SIGUIENTE corrida falló en `initdb` con "pre-existing
// shared memory block is still in use" — hubo que matarlo a mano con
// `taskkill`). Dejando que Node drene el event loop solo (`process.exitCode`,
// nunca `process.exit()`), el apagado async de `stop()` sí llega a terminar
// al proceso hijo de verdad.
if (fallosMigracion.length && !process.env.CONTINUE) {
  console.log("\nLa cadena de migraciones falló de verdad sobre Postgres nativo — no se continúa con el fixture (sería sobre un esquema incompleto).");
  await setup.end();
  await pgServer.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(`\nRESULTADO: ${total - fallos}/${total} OK, ${fallos} FALLO`);
  process.exitCode = 1;
} else {
await realizarFixtureYCarrera();
}

async function realizarFixtureYCarrera() {
// ── Usuario de prueba (activo, cualquier rol sirve: `_autorizado_escribir_
//    pasajeros` con p_usuario_creacion no-nulo solo exige activo=true) ─────────
const ADMIN_UUID = "00000000-0000-0000-0000-000000000201";
await setup.query("insert into auth.users (id, email) values ($1, 'concurrencia-201-bernalo@x.test') on conflict (id) do nothing", [ADMIN_UUID]);
await setup.query(
  "insert into public.usuarios (id, email, nombre, rol, activo, tenant) values ($1, 'concurrencia-201-bernalo@x.test', 'Operaciones real', 'operaciones', true, 'mayorista') on conflict (id) do update set rol = excluded.rol, activo = true",
  [ADMIN_UUID],
);

// ── Fixture: UN bloqueo con el ÚLTIMO cupo (cupos_total=1, 1 silla disponible) ──
// y DOS ventas (contratos) distintos que van a competir por esa única silla —
// el mismo caso que #13/#14 pidió probar bajo concurrencia GENUINA ("último
// cupo"), reutilizando el RPC _multi (el que de verdad usa convertirCotizacionCarrito
// para Bloqueo/Empaquetado, incluido Bernalo).
await setup.query("delete from public.contrato_pasajeros where numero_contrato in ('DTM-9201', 'DTM-9202')");
await setup.query("delete from public.sillas where bloqueo_id in (select id from public.bloqueos_vuelo where record = 'BERNALO201')");
await setup.query("delete from public.ventas where numero_contrato in ('DTM-9201', 'DTM-9202')");
await setup.query("delete from public.bloqueos_vuelo where record = 'BERNALO201'");
await setup.query("delete from public.destinos where nombre = 'DESTINO CONCURRENCIA 201'");
await setup.query("delete from public.proveedores where nombre = 'PROVEEDOR CONCURRENCIA 201'");

await setup.query("insert into public.destinos (nombre) values ('DESTINO CONCURRENCIA 201')");
await setup.query("insert into public.proveedores (nombre) values ('PROVEEDOR CONCURRENCIA 201')");
const { rows: [{ id: destinoId }] } = await setup.query("select id from public.destinos where nombre = 'DESTINO CONCURRENCIA 201'");
const { rows: [{ id: proveedorId }] } = await setup.query("select id from public.proveedores where nombre = 'PROVEEDOR CONCURRENCIA 201'");
await setup.query(
  "insert into public.bloqueos_vuelo (record, destino_id, proveedor_id, fecha_ida, tarifa_neta, cupos_total) values ('BERNALO201', $1, $2, current_date + 40, 300000, 1)",
  [destinoId, proveedorId],
);
// `bloqueos_vuelo.id` es bigint — `pg` lo devuelve como STRING (para no perder
// precisión); `Number(...)` aquí es seguro (id de prueba, muy por debajo de
// 2^53) y necesario: `JSON.stringify({ bloqueoId: "16" })` produce un STRING
// json, no un NUMBER, y `crear_pasajeros_contrato_multi` rechaza
// explícitamente un `bloqueoId` que no sea `jsonb_typeof(...) = 'number'`.
const { rows: [{ id: bloqueoIdRaw }] } = await setup.query("select id from public.bloqueos_vuelo where record = 'BERNALO201'");
const bloqueoId = Number(bloqueoIdRaw);
await setup.query("insert into public.sillas (bloqueo_id, numero_silla, estado) values ($1, 1, 'disponible')", [bloqueoId]);
await setup.query(
  "insert into public.ventas (numero_contrato, cliente, tenant, bloqueo_ref_id) values ('DTM-9201', 'concurrencia A', 'mayorista', $1), ('DTM-9202', 'concurrencia B', 'mayorista', $1)",
  [bloqueoId],
);
reg(true, `fixture: bloqueo BERNALO201 (id=${bloqueoId}) con cupos_total=1 y 1 silla disponible; dos contratos (DTM-9201/DTM-9202) listos para competir por ella`);

// ── Dos sesiones REALES y SEPARADAS (dos conexiones TCP distintas) ──────────────
const clientA = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", password: "postgres", database: "postgres" });
const clientB = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", password: "postgres", database: "postgres" });
await clientA.connect();
await clientB.connect();

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const pasajero = (nombre, doc) => JSON.stringify([{ nombre, tipoId: "CC", identificacion: doc, fechaNacimiento: "1990-01-01" }]);
const datosPasajero = () => JSON.stringify([{}]); // p_datos_pasajeros: sin datos comunes extra por pasajero-silla (ya probado en la Parte A/existente)
const reservasSillas = () => JSON.stringify([{ bloqueoId, holdersMin: 1, posiciones: [1] }]);
const rpcSql = "select id from public.crear_pasajeros_contrato_multi_con_sillas($1, $2::jsonb, $3::jsonb, $4, '[]'::jsonb, $5::jsonb)";

// Sesión A: toma el candado EXPLÍCITO sobre el pool de sillas del bloqueo, lo
// mantiene con pg_sleep(2) DENTRO de su propia transacción, y recién ahí llama
// al RPC real (su propio `for update` sobre las MISMAS filas, en la MISMA
// transacción, es un no-op inmediato: ya las tiene). Termina con COMMIT.
await clientA.query("begin");
await clientA.query("set local role service_role");
await clientA.query("select id from public.sillas where bloqueo_id = $1 for update", [bloqueoId]);
console.log("sesión A: candado tomado sobre el pool de sillas del bloqueo, durmiendo 2s con el candado abierto...");

const inicioA = Date.now();
const tareaA = (async () => {
  await clientA.query("select pg_sleep(2)");
  let resultado;
  try {
    const r = await clientA.query(rpcSql, ["DTM-9201", pasajero("PQ A", "201001"), reservasSillas(), ADMIN_UUID, datosPasajero()]);
    resultado = { ok: true, filas: r.rows.length };
  } catch (e) {
    resultado = { ok: false, error: e.message };
  }
  await clientA.query(resultado.ok ? "commit" : "rollback");
  return { duracion: Date.now() - inicioA, resultado };
})();

// Deja que A esté genuinamente "en vuelo" (durmiendo con el candado tomado) antes de lanzar B.
await delay(400);

// Mientras A duerme y B se lanza, se muestrea `pg_stat_activity` (tercera
// conexión, de solo lectura) para capturar al propio Postgres confirmando que
// el backend de B quedó esperando un candado de FILA (no un advisory, no I/O).
let vistoEsperandoLock = false;
const poll = setInterval(async () => {
  try {
    const { rows } = await setup.query(
      "select count(*) as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query ilike '%crear_pasajeros_contrato_multi_con_sillas%'",
    );
    if (Number(rows[0].n) > 0) vistoEsperandoLock = true;
  } catch { /* la conexión de setup puede estar ocupada un instante; se reintenta en el próximo tick */ }
}, 50);

console.log("sesión B: llamando al RPC real AHORA, mientras A sigue durmiendo con el candado del pool de sillas tomado...");
const inicioB = Date.now();
let resultadoB;
try {
  const r = await clientB.query(rpcSql, ["DTM-9202", pasajero("PQ B", "201002"), reservasSillas(), ADMIN_UUID, datosPasajero()]);
  resultadoB = { ok: true, filas: r.rows.length };
} catch (e) {
  resultadoB = { ok: false, error: e.message };
}
const duracionB = Date.now() - inicioB;
clearInterval(poll);

const { duracion: duracionA, resultado: resultadoA } = await tareaA;
console.log(`sesión A: ${JSON.stringify(resultadoA)} (duración=${duracionA}ms)`);
console.log(`sesión B: ${JSON.stringify(resultadoB)} (duración=${duracionB}ms)`);

reg(
  duracionB >= 1200,
  `sesión B quedó REALMENTE bloqueada esperando el candado del pool de sillas de A (duración=${duracionB}ms, se esperaba >=1200ms — A dormía 2000ms y B empezó ~400ms después)`,
);
reg(
  vistoEsperandoLock,
  `Postgres (pg_stat_activity, vía una TERCERA conexión de solo lectura) confirmó al backend de B con wait_event_type='Lock' mientras esperaba — no solo que tardó`,
);
reg(resultadoA.ok === true, `sesión A (la que tomó el candado primero) ganó el único cupo: ${JSON.stringify(resultadoA)}`);
reg(
  resultadoB.ok === false && /No hay suficientes sillas disponibles.*0 disponibles, 1 requeridas/.test(resultadoB.error ?? ""),
  `sesión B fue rechazada LIMPIAMENTE por falta de cupo (0 disponibles tras el commit de A), con el mismo mensaje que produce _ajustar_sillas_bloqueo_nucleo: ${resultadoB.error}`,
);

// ── Verificación del resultado final (vía la TERCERA conexión, de solo lectura) ──
const { rows: sillasFinal } = await setup.query(
  "select numero_silla, estado, numero_contrato from public.sillas where bloqueo_id = $1 order by numero_silla",
  [bloqueoId],
);
reg(sillasFinal.length === 1, `sigue existiendo exactamente 1 silla en el bloqueo (ninguna se duplicó ni se perdió) — había ${sillasFinal.length}`);
reg(
  sillasFinal[0]?.numero_contrato === "DTM-9201" && sillasFinal[0]?.estado === "en_plazo",
  `la única silla quedó asignada a DTM-9201 (la ganadora), en estado en_plazo — estado real: ${JSON.stringify(sillasFinal[0])}`,
);

const { rows: pasajerosA } = await setup.query("select nombre from public.contrato_pasajeros where numero_contrato = 'DTM-9201'");
const { rows: pasajerosB } = await setup.query("select nombre from public.contrato_pasajeros where numero_contrato = 'DTM-9202'");
reg(pasajerosA.length === 1 && pasajerosA[0]?.nombre === "PQ A", `DTM-9201 (ganadora) tiene exactamente su pasajero: ${JSON.stringify(pasajerosA)}`);
reg(
  pasajerosB.length === 0,
  `DTM-9202 (perdedora) NO dejó ningún pasajero huérfano — el fallo revirtió TODO el RPC (pasajero + intento de silla), no solo la silla: ${JSON.stringify(pasajerosB)}`,
);

const { rows: [{ n: contratosAjenos }] } = await setup.query(
  "select count(*)::int as n from public.sillas where bloqueo_id = $1 and numero_contrato is not null and numero_contrato <> 'DTM-9201'",
  [bloqueoId],
);
reg(Number(contratosAjenos) === 0, `ninguna silla del bloqueo quedó asignada a ningún otro contrato que no sea la ganadora DTM-9201`);

// ── Limpieza ─────────────────────────────────────────────────────────────────
await clientA.end();
await clientB.end();
await setup.query("delete from public.contrato_pasajeros where numero_contrato in ('DTM-9201', 'DTM-9202')");
await setup.query("delete from public.sillas where bloqueo_id = $1", [bloqueoId]);
await setup.query("delete from public.ventas where numero_contrato in ('DTM-9201', 'DTM-9202')");
await setup.query("delete from public.bloqueos_vuelo where id = $1", [bloqueoId]);
await setup.end();
await pgServer.stop();
fs.rmSync(dataDir, { recursive: true, force: true });

console.log(`\nRESULTADO: ${total - fallos}/${total} OK, ${fallos} FALLO`);
process.exitCode = fallos ? 1 : 0;
}
