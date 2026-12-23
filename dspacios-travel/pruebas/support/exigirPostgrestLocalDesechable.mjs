// R23-1 / R23-1 follow-up (auditoría de seguridad de pruebas, dic-2026) — Validación de IDENTIDAD DE
// DESTINO para la familia `pruebas/*.pg.ts`/`*.pg.mjs` (acciones reales → PostgREST propio → Postgres
// desechable, lanzadas por `supabase/scripts/test_pg_local.sh` y sus variantes `test_<N>_*.sh`). Esos
// lanzadores crean SIEMPRE una base, rol, red y contenedor PostgREST EFÍMEROS con puerto ALEATORIO
// (`docker port ... | sed ...`) y un SECRETO JWT ALEATORIO por corrida (`local-<N>-$(hex 24)`), y pasan
// todo por variables de entorno con prefijo (`PG<N>_POSTGREST`, `PG<N>_JWT_SECRET`, etc.) — nunca
// `.env.local` ni credenciales de la app real.
//
// R23-1 follow-up (seguimiento, Codex): la ronda anterior solo exigía loopback + rechazar el puerto fijo
// 54321. Un contraejemplo probado mostró que eso acepta `http://127.0.0.1:80` (otro servicio local
// cualquiera), `http://localhost:54322` (otra base cualquiera) e incluso `ftp://127.0.0.1:58213` — ni
// protocolo HTTP(S) ni identidad del recurso desechable se comprobaban, solo "es loopback y no es el
// otro puerto fijo conocido".
//
// Esta versión corrige ambos puntos:
//   1) Exige protocolo http: o https: explícitamente (rechaza ftp/ws/cualquier otro).
//   2) Exige identidad REAL del recurso desechable, no solo su ubicación de red: el SECRETO JWT que
//      cada lanzador genera es ALEATORIO por corrida y SOLO él lo conoce — se firma un JWT real con ese
//      secreto y se confirma que ESTE PostgREST lo acepta (200), Y ADEMÁS que un JWT firmado con un
//      secreto distinto es RECHAZADO (401/PGRST301) por el mismo servidor. Que las dos cosas sean
//      ciertas a la vez es la prueba de identidad: un "otro servicio local" cualquiera no comparte ese
//      secreto aleatorio, así que nunca aceptaría el JWT correcto; y un PostgREST mal configurado que
//      aceptara cualquier firma (o ninguna) tampoco pasaría la segunda comprobación. La verificación de
//      identidad en sí es de SOLO LECTURA contra el endpoint raíz (`GET /`, sin filas, sin efectos) — no
//      se confunde con una llamada que escriba datos.
//   3) Mantiene el rechazo explícito del puerto fijo 54321 (el de la suite E2E461) como defensa adicional
//      en profundidad, sin depender de él como única protección.
//
// Falla CERRADO en cualquier paso: URL ausente/malformada, protocolo no-HTTP(S), host no-loopback,
// puerto 54321, secreto ausente cuando se pide identidad, o fallo de la verificación de identidad —
// todo ANTES de que el archivo llamante pueda construir un cliente, hacer un fetch de escritura o abrir
// un subproceso psql.
import { createHmac, randomBytes } from "node:crypto";

// R23-1 defectos pendientes (seguimiento) — los mensajes de error NUNCA deben volcar la URL completa
// (podría traer userinfo/query en una configuración incorrecta) ni el secreto recibido. Solo se reporta
// el origen SANEADO (protocolo + host + puerto).
function origenSaneado(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.hostname}${u.port ? ":" + u.port : ""}`;
  } catch {
    return "(url-invalida)";
  }
}
// El `.message` de un error de `fetch` (undici) puede repetir la URL completa recibida, incluidos
// userinfo/query — comprobado con un marcador sintético. Nunca se interpola verbatim; solo su `code`.
function codigoSeguro(e) {
  return e?.code ?? e?.name ?? "error de red desconocido";
}

function base64url(valor) {
  return Buffer.from(valor).toString("base64url");
}

function firmarJwt(payload, secreto) {
  const encabezado = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const cuerpo = base64url(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 300 }));
  const firma = createHmac("sha256", secreto).update(`${encabezado}.${cuerpo}`).digest("base64url");
  return `${encabezado}.${cuerpo}.${firma}`;
}

/**
 * Verifica que `url` sea el PostgREST desechable correcto para ESTE lanzador, usando el `secreto` JWT
 * aleatorio por corrida como evidencia de identidad real del recurso (no solo su ubicación de red).
 * Lectura pura (GET sin filas) — nunca escribe nada. Lanza con detalle si cualquier paso falla.
 */
async function verificarIdentidadPorSecreto(url, secreto, prefijoVar) {
  const tokenCorrecto = firmarJwt({ role: "authenticated", sub: "00000000-0000-0000-0000-000000000000" }, secreto);
  const tokenIncorrecto = firmarJwt({ role: "authenticated", sub: "00000000-0000-0000-0000-000000000000" }, randomBytes(24).toString("hex"));

  let rCorrecto, rIncorrecto;
  try {
    rCorrecto = await fetch(`${url}/`, { headers: { Authorization: `Bearer ${tokenCorrecto}` }, redirect: "manual" });
    rIncorrecto = await fetch(`${url}/`, { headers: { Authorization: `Bearer ${tokenIncorrecto}` }, redirect: "manual" });
  } catch (e) {
    throw new Error(`exigirUrlLocalDesechable: no se pudo verificar la identidad de ${prefijoVar} (destino=${origenSaneado(url)}) (${codigoSeguro(e)}) — abortado (fallo cerrado).`);
  }
  if (rCorrecto.type === "opaqueredirect" || (rCorrecto.status >= 300 && rCorrecto.status < 400)) {
    throw new Error(`exigirUrlLocalDesechable: la verificación de identidad de ${prefijoVar} (destino=${origenSaneado(url)}) recibió una REDIRECCIÓN — rechazada. Abortado (fallo cerrado).`);
  }
  if (!rCorrecto.ok) {
    throw new Error(`exigirUrlLocalDesechable: ${prefijoVar} (destino=${origenSaneado(url)}) rechazó el secreto JWT ALEATORIO de esta misma corrida (HTTP ${rCorrecto.status}) — este PostgREST NO es el que lanzó el provisionador efímero de esta prueba. Abortado (fallo cerrado).`);
  }
  if (rIncorrecto.status !== 401) {
    throw new Error(`exigirUrlLocalDesechable: ${prefijoVar} (destino=${origenSaneado(url)}) NO rechazó un JWT firmado con un secreto DISTINTO (HTTP ${rIncorrecto.status}, se esperaba 401) — este servidor no está validando la firma, así que aceptar el secreto correcto no prueba identidad. Abortado (fallo cerrado).`);
  }
}

/**
 * @param {string} url - PG<N>_POSTGREST recibido del lanzador.
 * @param {{prefijoVar?: string, secreto?: string}} opciones - `secreto` es PG<N>_JWT_SECRET; cuando se
 *   pasa, se exige verificación de identidad real (recomendado siempre que el lanzador lo provea).
 */
export async function exigirUrlLocalDesechable(url, { prefijoVar = "PGRST", secreto } = {}) {
  if (!url || typeof url !== "string") {
    throw new Error(`exigirUrlLocalDesechable: ${prefijoVar} está vacío o no es una URL — abortado (fallo cerrado). Usa el lanzador correspondiente (supabase/scripts/test_pg_local.sh o su variante).`);
  }
  let analizada;
  try {
    analizada = new URL(url);
  } catch {
    throw new Error(`exigirUrlLocalDesechable: ${prefijoVar} (destino=${origenSaneado(url)}) no es una URL válida — abortado (fallo cerrado).`);
  }
  if (analizada.protocol !== "http:" && analizada.protocol !== "https:") {
    throw new Error(`exigirUrlLocalDesechable: ${prefijoVar} (destino=${origenSaneado(url)}) usa el protocolo "${analizada.protocol}" — solo se aceptan destinos http: o https:. Abortado (fallo cerrado); nunca se intentó ninguna conexión.`);
  }
  const host = analizada.hostname.toLowerCase();
  const esLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  if (!esLoopback) {
    throw new Error(`exigirUrlLocalDesechable: ${prefijoVar} (destino=${origenSaneado(url)}) NO es loopback (host="${host}") — un destino alojado (owner TEST, producción u otro proyecto) nunca resuelve en loopback. Abortado (fallo cerrado); nunca se intentó ninguna conexión.`);
  }
  if (analizada.port === "54321") {
    throw new Error(`exigirUrlLocalDesechable: ${prefijoVar} (destino=${origenSaneado(url)}) usa el puerto FIJO 54321 (el del stack desechable de la suite E2E461) — esta familia de pruebas SIEMPRE recibe un puerto ALEATORIO de su propio lanzador efímero; un 54321 aquí sugiere una variable heredada de otro sistema de pruebas, no el propio. Abortado (fallo cerrado).`);
  }
  // R23-1 follow-up: loopback + protocolo ya NO bastan como evidencia de identidad — "otro servicio
  // local" en un puerto cualquiera pasaría igual esas dos comprobaciones. `secreto` (el JWT aleatorio
  // por corrida del lanzador) es OBLIGATORIO: sin él no hay forma de distinguir el PostgREST propio de
  // esta corrida de cualquier otro servicio HTTP en loopback.
  if (!secreto) {
    throw new Error(`exigirUrlLocalDesechable: falta el secreto JWT de identidad (PG<N>_JWT_SECRET) para ${prefijoVar} — loopback y protocolo por sí solos no prueban que este sea el PostgREST desechable de ESTA corrida. Abortado (fallo cerrado); nunca se intentó ninguna conexión.`);
  }
  await verificarIdentidadPorSecreto(url, secreto, prefijoVar);
  return analizada;
}
