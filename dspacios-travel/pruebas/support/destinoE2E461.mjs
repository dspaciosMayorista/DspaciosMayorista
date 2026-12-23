// R23-1 (auditoría de seguridad de pruebas, dic-2026) — Única fuente de verdad del destino Supabase para TODA
// la suite E2E461 (Playwright + las dos pruebas de integración `*.integracion461.ts`). NUNCA lee `.env.local`
// (el config de la app real, que en otro contexto puede apuntar legítimamente a owner TEST/staging/producción) —
// solo `.env.e2e461`, un archivo DEDICADO y gitignorado (ver .gitignore: `.env*`) que ESTE repo nunca usa para
// correr la app real.
//
// Validación en TRES capas, las tres obligatorias:
//   1) Lista de permitidos EXACTA — la URL debe ser literalmente `http://127.0.0.1:54321` (el stack desechable
//      fijo `dspacios461disposable` de esta suite). Cualquier otro valor (incluido OTRO loopback/puerto) se
//      rechaza: un loopback cualquiera no basta, podría ser el stack de desarrollo real del dueño.
//   2) Identidad de la CLAVE misma (R23-1 follow-up — Codex señaló que un fixture conocido por sí solo NO es
//      evidencia suficiente: esa fila podría copiarse/sembrarse en cualquier otro proyecto). Se decodifica
//      (sin verificar firma — el secreto es el estándar público de `supabase start`, no un secreto propio) el
//      payload de `service_role` y se exige `iss === "supabase-demo"` y `role === "service_role"` — la firma
//      que usa TODA instalación local del CLI de Supabase por defecto, que un proyecto alojado real NUNCA
//      tiene (un proyecto alojado emite sus claves con el `iss` de su propio ref de proyecto). Esto por sí
//      solo ya rechaza cualquier clave de un proyecto alojado, incluso si alguien la copiara junto con una URL
//      que pasara la capa 1 por error de configuración.
//   3) Identidad en VIVO — una lectura de solo lectura confirma ADEMÁS que el fixture marcador
//      (`agencia.e2e461@dspacios.test`, rol `agencia`, activo) existe en el destino configurado — distingue
//      ESTE stack local de OTRO stack local también levantado con el CLI (que pasaría la capa 2 igual, al
//      compartir el mismo secreto público conocido).
//
// Falla CERRADO en cualquier paso: config ausente/malformada, URL fuera de la lista, clave que no decodifica
// al emisor local esperado, redirección fuera del destino validado, o identidad no confirmada — todo ANTES de
// que el llamante pueda construir un cliente, hacer una petición de escritura, abrir una sesión de navegador o
// ejecutar limpieza.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", ".."); // .../dspacios-travel
const URL_PERMITIDA = "http://127.0.0.1:54321";
const EMAIL_MARCADOR = "agencia.e2e461@dspacios.test";
const EMISOR_LOCAL_ESPERADO = "supabase-demo";

// R23-1 defectos pendientes (seguimiento) — nunca volcar la URL cruda configurada (podría traer
// userinfo/query por un error de configuración) ni el `.message` de un error de bajo nivel de `fetch`
// (undici a veces repite la URL completa, incluida query/userinfo, dentro de su propio mensaje — se
// comprobó con un marcador sintético). Solo se reporta origen SANEADO y, de un error de red, su `code`
// (ej. "ECONNREFUSED"), nunca su `.message` verbatim.
function origenSaneado(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.hostname}${u.port ? ":" + u.port : ""}`;
  } catch {
    return "(url-invalida)";
  }
}
function codigoSeguro(e) {
  return e?.code ?? e?.name ?? "error de red desconocido";
}

/** Decodifica (SIN verificar firma) el payload de un JWT y exige que sea el emisor público estándar del CLI
 * local de Supabase, con el rol declarado. No verificar la firma es deliberado: el secreto de `supabase-demo`
 * es público y documentado (no es un secreto propio de este proyecto), así que verificarlo no aportaría nada
 * — lo que SÍ distingue a un destino alojado es que su `iss` NUNCA es "supabase-demo". */
function exigirClaveLocalDemo(jwt, { rolEsperado, nombreVar }) {
  const partes = String(jwt ?? "").split(".");
  if (partes.length !== 3) {
    throw new Error(`destinoE2E461: ${nombreVar} no tiene forma de JWT — abortado (fallo cerrado); nunca se intentó ninguna conexión.`);
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8"));
  } catch {
    throw new Error(`destinoE2E461: ${nombreVar} no se pudo decodificar — abortado (fallo cerrado); nunca se intentó ninguna conexión.`);
  }
  if (payload.iss !== EMISOR_LOCAL_ESPERADO) {
    throw new Error(`destinoE2E461: ${nombreVar} tiene iss="${payload.iss}" — NO es la clave pública estándar del CLI local de Supabase ("${EMISOR_LOCAL_ESPERADO}"). Una clave de un proyecto ALOJADO (owner TEST, producción u otro) nunca tiene este emisor. Abortado (fallo cerrado); nunca se intentó ninguna conexión.`);
  }
  if (payload.role !== rolEsperado) {
    throw new Error(`destinoE2E461: ${nombreVar} declara role="${payload.role}", se esperaba "${rolEsperado}" — abortado (fallo cerrado); nunca se intentó ninguna conexión.`);
  }
}

function leerDescriptorDedicado() {
  const ruta = join(RAIZ, ".env.e2e461");
  let texto;
  try {
    texto = readFileSync(ruta, "utf8");
  } catch {
    throw new Error(`destinoE2E461: no se pudo leer ${ruta} — el descriptor DEDICADO de pruebas E2E461 no existe. Abortado (fallo cerrado); nunca se intentó ninguna conexión. (Nunca se usa .env.local para esto.)`);
  }
  const vars = {};
  for (const linea of texto.split(/\r?\n/)) {
    const m = linea.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) vars[m[1]] = m[2];
  }
  return vars;
}

let cache = null;

/** Devuelve `{ url, serviceKey, anonKey }` SOLO tras validar config + identidad en vivo. Cachea el resultado
 * dentro del mismo proceso (una sola verificación por corrida) — nunca cachea a través de procesos/corridas. */
export async function obtenerDestinoE2E461() {
  if (cache) return cache;
  const vars = leerDescriptorDedicado();
  const url = vars.E2E461_SUPABASE_URL;
  const serviceKey = vars.E2E461_SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = vars.E2E461_SUPABASE_ANON_KEY;
  if (!url || !serviceKey || !anonKey) {
    throw new Error("destinoE2E461: faltan E2E461_SUPABASE_URL / E2E461_SUPABASE_SERVICE_ROLE_KEY / E2E461_SUPABASE_ANON_KEY en .env.e2e461 — abortado (fallo cerrado); nunca se intentó ninguna conexión.");
  }
  if (url !== URL_PERMITIDA) {
    throw new Error(`destinoE2E461: E2E461_SUPABASE_URL (destino=${origenSaneado(url)}) no es el único destino permitido (${URL_PERMITIDA}) — abortado (fallo cerrado); nunca se intentó ninguna conexión.`);
  }
  exigirClaveLocalDemo(serviceKey, { rolEsperado: "service_role", nombreVar: "E2E461_SUPABASE_SERVICE_ROLE_KEY" });
  exigirClaveLocalDemo(anonKey, { rolEsperado: "anon", nombreVar: "E2E461_SUPABASE_ANON_KEY" });

  let r;
  try {
    r = await fetch(`${url}/rest/v1/usuarios?email=eq.${encodeURIComponent(EMAIL_MARCADOR)}&select=email,rol,activo`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      redirect: "manual", // nunca seguir una redirección fuera del destino ya validado
    });
  } catch (e) {
    throw new Error(`destinoE2E461: no se pudo contactar ${origenSaneado(url)} para verificar su identidad (${codigoSeguro(e)}) — abortado (fallo cerrado).`);
  }
  if (r.type === "opaqueredirect" || (r.status >= 300 && r.status < 400)) {
    throw new Error(`destinoE2E461: la verificación de identidad recibió una REDIRECCIÓN fuera del destino validado — rechazada. Abortado (fallo cerrado).`);
  }
  if (!r.ok) {
    throw new Error(`destinoE2E461: no se pudo verificar la identidad del entorno desechable (HTTP ${r.status}) — abortado (fallo cerrado).`);
  }
  const filas = await r.json();
  if (!Array.isArray(filas) || filas.length !== 1 || filas[0].rol !== "agencia" || filas[0].activo !== true) {
    throw new Error("destinoE2E461: el destino configurado NO contiene el fixture marcador esperado del entorno desechable E2E461 (agencia.e2e461@dspacios.test, rol agencia, activo) — podría ser un proyecto distinto (owner TEST, producción u otro local). Abortado (fallo cerrado).");
  }

  cache = { url, serviceKey, anonKey };
  return cache;
}
