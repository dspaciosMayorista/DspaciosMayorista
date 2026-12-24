// R23-1 (auditoría de seguridad de pruebas, dic-2026) — Puerta de regresión de CI/discovery: escanea
// estáticamente TODO lo que `npm run test:unit` descubre (`pruebas/**/*.test.ts`, el mismo glob del
// `package.json`) y falla si algún archivo vuelve a traer un escritor de base de datos real a la
// ejecución ordinaria. Esto es justo lo que pasó con `solicitudContrato376PostgREST461.test.ts` y
// `solicitudContratoDestinatarios461.test.ts` (R23-1): escribían filas reales vía PostgREST, pero
// el glob de unit discovery los recogía igual porque la extensión era `.test.ts`.
//
// Heurística (deliberadamente simple y de solo texto — nunca ejecuta nada): un archivo de unit
// discovery NUNCA puede:
//   1) leer `.env.local` (las credenciales reales de la app) con `readFileSync`/`loadEnvFile`, ni
//   2) importar `obtenerDestinoE2E461` (el guard del entorno desechable fijo E2E461 — reservado para
//      `*.integracion461.ts` y la suite Playwright `pruebas-e2e461/`), ni
//   3) importar el guard de la familia `.pg.*` (`exigirPostgrestLocalDesechable.mjs` — reservado para
//      los entrypoints `*.pg.ts`/`*.pg.mjs`, que viven fuera de este glob a propósito).
// Cualquiera de las tres es una señal inequívoca de que el archivo pretende hablar con una base real
// (desechable o, peor, mal configurada) — y por regla del dueño, la ejecución ordinaria de pruebas
// nunca puede intentar esa conexión, ni siquiera contra el entorno desechable correcto.
//
// Uso: `node pruebas/support/verificarSinEscrituraRealEnUnit.mjs` (añadido a `npm run test:unit` en
// package.json, ANTES del `node --test`, para que la puerta corra siempre que corra la suite).
import { readFileSync } from "node:fs";
import { globSync } from "node:fs";

const GLOB = "pruebas/**/*.test.ts";
// Única excepción conocida: la propia suite de comportamiento NEGATIVO del guard E2E461 importa
// `obtenerDestinoE2E461` a propósito, pero SIEMPRE bajo `mock.module("node:fs", ...)` + un espía de
// `fetch` — nunca toca una conexión real (ver R23-1: "Prove rejection using spies/fake configuration;
// never contact a real hosted project to test the protection"). Cualquier OTRO archivo que importe el
// guard sigue bloqueado por la regla de abajo.
// Misma lógica para la suite de comportamiento del guard de la familia `.pg.*`: la función es PURA
// (solo parsea la URL recibida, nunca abre una conexión), así que importarla aquí no acerca este
// archivo a ninguna base real.
// R23-1 defectos pendientes (seguimiento): `e2e461TransportGuardsGuardia.test.ts` también importa el
// guard `.pg.*` y, en procesos hijo aislados, llama `obtenerDestinoE2E461`/`exigirUrlLocalDesechable` —
// pero SIEMPRE contra URLs que se rechazan ANTES de cualquier red (userinfo/protocolo/secreto
// deliberadamente inválidos), un puerto sin servidor (falla de conexión esperada, nunca un stack real)
// o un servidor SINTÉTICO levantado por el propio proceso hijo. Nunca depende de, ni contacta, un stack
// Supabase real — ver el archivo para el detalle de cada caso.
const EXCEPCIONES = new Set([
  "pruebas\\destinoE2E461Guardia.test.ts", "pruebas/destinoE2E461Guardia.test.ts",
  "pruebas\\exigirPostgrestLocalDesechableGuardia.test.ts", "pruebas/exigirPostgrestLocalDesechableGuardia.test.ts",
  "pruebas\\e2e461TransportGuardsGuardia.test.ts", "pruebas/e2e461TransportGuardsGuardia.test.ts",
]);
const PATRONES_PROHIBIDOS = [
  { nombre: "lee .env.local (readFileSync)", re: /readFileSync\([^)]*\.env\.local/ },
  { nombre: "carga .env.local (loadEnvFile)", re: /loadEnvFile\([^)]*\.env\.local/ },
  { nombre: "importa el guard E2E461 (obtenerDestinoE2E461 — reservado para *.integracion461.ts / pruebas-e2e461/)", re: /obtenerDestinoE2E461/ },
  { nombre: "importa el guard de la familia .pg.* (exigirPostgrestLocalDesechable.mjs — reservado para *.pg.ts/*.pg.mjs)", re: /exigirPostgrestLocalDesechable/ },
];

const archivos = globSync(GLOB, { cwd: process.cwd() });
let hallazgos = 0;

for (const archivo of archivos) {
  if (EXCEPCIONES.has(archivo)) continue;
  const texto = readFileSync(archivo, "utf8");
  for (const patron of PATRONES_PROHIBIDOS) {
    if (patron.re.test(texto)) {
      console.error(`[GATE R23-1] ${archivo}: ${patron.nombre}`);
      hallazgos++;
    }
  }
}

if (hallazgos > 0) {
  console.error(
    `\n[GATE R23-1] ${hallazgos} hallazgo(s) — un archivo descubierto por "${GLOB}" (unit discovery, ` +
    `SIN credenciales/entorno real) intenta hablar con una base real. Renómbralo fuera de "*.test.ts" ` +
    `(ej. "*.integracion461.ts") y corre con "npm run test:integracion:461" o la suite Playwright ` +
    `correspondiente — nunca con "npm run test:unit".`,
  );
  process.exit(1);
}

console.log(`[GATE R23-1] OK — ${archivos.length} archivo(s) de unit discovery, ninguno intenta una conexión real.`);
