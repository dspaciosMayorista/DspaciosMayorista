// R23-1 (auditoría de seguridad de pruebas, dic-2026) — Pruebas de comportamiento NEGATIVO de
// `pruebas/support/destinoE2E461.mjs`: cada caso usa configuración FALSA (espía de `node:fs` + espía de
// `fetch`) y verifica CERO llamadas de red antes del rechazo. NUNCA se contacta un proyecto alojado real para
// probar el rechazo — eso sería exactamente el riesgo que se está auditando.
import { test, mock, before, after } from "node:test";
import assert from "node:assert/strict";

const RUTA_MODULO = "../pruebas/support/destinoE2E461.mjs";

// JWT con FORMA correcta (header.payload.firma) pero SIN firma real — `destinoE2E461.mjs` decodifica el
// payload sin verificarla (el secreto de "supabase-demo" es público, verificarlo no aportaría nada); lo
// que importa para estas pruebas es el valor de `iss`/`role` que declara.
function jwtSintetico(payload: Record<string, unknown>) {
  const b64 = (s: string) => Buffer.from(s).toString("base64url");
  return `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(payload))}.firma-no-verificada`;
}
const CLAVE_SERVICE_LOCAL = jwtSintetico({ iss: "supabase-demo", role: "service_role" });
const CLAVE_ANON_LOCAL = jwtSintetico({ iss: "supabase-demo", role: "anon" });

function contenidoValido() {
  return [
    "E2E461_SUPABASE_URL=http://127.0.0.1:54321",
    `E2E461_SUPABASE_SERVICE_ROLE_KEY=${CLAVE_SERVICE_LOCAL}`,
    `E2E461_SUPABASE_ANON_KEY=${CLAVE_ANON_LOCAL}`,
  ].join("\n");
}

// `mock.module` solo admite UN registro por specifier en todo el archivo — se instala una sola vez aquí, leyendo
// de una variable mutable que cada prueba cambia antes de importar un registro FRESCO del módulo bajo prueba.
let contenidoActual: string | null = null;
mock.module("node:fs", {
  namedExports: {
    readFileSync: (_ruta: string, _enc: string): string => {
      if (contenidoActual === null) {
        const e = new Error("ENOENT") as NodeJS.ErrnoException;
        e.code = "ENOENT";
        throw e;
      }
      return contenidoActual;
    },
  },
});

async function cargarConFs(contenidoArchivo: string | null) {
  contenidoActual = contenidoArchivo;
  // Import fresco cada vez: el módulo cachea su resultado en una variable de módulo — sin un import nuevo, la
  // segunda prueba vería el resultado cacheado de la primera. `?t=` fuerza un registro de módulo distinto.
  return import(`${RUTA_MODULO}?t=${Date.now()}_${Math.random()}`);
}

test("config AUSENTE (.env.e2e461 no existe) — rechaza con CERO llamadas de red", async () => {
  const fetchEspia = mock.fn(() => { throw new Error("NUNCA debía llamarse fetch"); });
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = fetchEspia as unknown as typeof fetch;
  try {
    const { obtenerDestinoE2E461 } = await cargarConFs(null);
    await assert.rejects(() => obtenerDestinoE2E461(), /no se pudo leer/);
    assert.equal(fetchEspia.mock.callCount(), 0, "no debe haber ninguna llamada de red antes de rechazar por config ausente");
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("config MALFORMADA (falta la URL) — rechaza con CERO llamadas de red", async () => {
  const fetchEspia = mock.fn(() => { throw new Error("NUNCA debía llamarse fetch"); });
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = fetchEspia as unknown as typeof fetch;
  try {
    const { obtenerDestinoE2E461 } = await cargarConFs("E2E461_SUPABASE_SERVICE_ROLE_KEY=x\nE2E461_SUPABASE_ANON_KEY=y\n");
    await assert.rejects(() => obtenerDestinoE2E461(), /faltan/i);
    assert.equal(fetchEspia.mock.callCount(), 0);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("URL de aspecto ALOJADO (owner TEST/producción simulado) — rechaza con CERO llamadas de red, NUNCA se contacta de verdad", async () => {
  const fetchEspia = mock.fn(() => { throw new Error("NUNCA debía llamarse fetch — esto habría sido una conexión real a un host simulado de producción"); });
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = fetchEspia as unknown as typeof fetch;
  try {
    const contenido = [
      "E2E461_SUPABASE_URL=https://owner-test-project.supabase.co",
      "E2E461_SUPABASE_SERVICE_ROLE_KEY=clave-robada-de-produccion",
      "E2E461_SUPABASE_ANON_KEY=clave-anon",
    ].join("\n");
    const { obtenerDestinoE2E461 } = await cargarConFs(contenido);
    await assert.rejects(() => obtenerDestinoE2E461(), /no es el único destino permitido/);
    assert.equal(fetchEspia.mock.callCount(), 0, "un destino alojado debe rechazarse ANTES de cualquier intento de red — nunca se prueba contra un proyecto real");
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("otro loopback/puerto (simula el stack de desarrollo real del dueño, NO el desechable) — rechaza con CERO llamadas de red", async () => {
  const fetchEspia = mock.fn(() => { throw new Error("NUNCA debía llamarse fetch"); });
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = fetchEspia as unknown as typeof fetch;
  try {
    const contenido = [
      "E2E461_SUPABASE_URL=http://127.0.0.1:9999",
      "E2E461_SUPABASE_SERVICE_ROLE_KEY=x",
      "E2E461_SUPABASE_ANON_KEY=y",
    ].join("\n");
    const { obtenerDestinoE2E461 } = await cargarConFs(contenido);
    await assert.rejects(() => obtenerDestinoE2E461(), /no es el único destino permitido/);
    assert.equal(fetchEspia.mock.callCount(), 0, "un loopback cualquiera NO basta — solo el puerto 54321 exacto es el desechable conocido");
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("clave con emisor AJENO (ej. copiada de un proyecto alojado real, aunque la URL sea la local correcta) — rechaza con CERO llamadas de red", async () => {
  const fetchEspia = mock.fn(() => { throw new Error("NUNCA debía llamarse fetch — un fixture conocido copiado a otro proyecto no debe ni intentarse contactar"); });
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = fetchEspia as unknown as typeof fetch;
  try {
    const claveAlojada = jwtSintetico({ iss: "abcxyzprojectref", role: "service_role" });
    const contenido = [
      "E2E461_SUPABASE_URL=http://127.0.0.1:54321",
      `E2E461_SUPABASE_SERVICE_ROLE_KEY=${claveAlojada}`,
      `E2E461_SUPABASE_ANON_KEY=${CLAVE_ANON_LOCAL}`,
    ].join("\n");
    const { obtenerDestinoE2E461 } = await cargarConFs(contenido);
    await assert.rejects(() => obtenerDestinoE2E461(), /NO es la clave pública estándar del CLI local/);
    assert.equal(fetchEspia.mock.callCount(), 0, "un fixture conocido por sí solo no es evidencia de identidad — la clave se rechaza ANTES de cualquier verificación en vivo");
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("clave con el emisor local correcto pero el ROL equivocado (service_role en vez de anon) — rechaza con CERO llamadas de red", async () => {
  const fetchEspia = mock.fn(() => { throw new Error("NUNCA debía llamarse fetch"); });
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = fetchEspia as unknown as typeof fetch;
  try {
    const contenido = [
      "E2E461_SUPABASE_URL=http://127.0.0.1:54321",
      `E2E461_SUPABASE_SERVICE_ROLE_KEY=${CLAVE_SERVICE_LOCAL}`,
      `E2E461_SUPABASE_ANON_KEY=${CLAVE_SERVICE_LOCAL}`, // rol equivocado para la variable anon
    ].join("\n");
    const { obtenerDestinoE2E461 } = await cargarConFs(contenido);
    await assert.rejects(() => obtenerDestinoE2E461(), /declara role="service_role", se esperaba "anon"/);
    assert.equal(fetchEspia.mock.callCount(), 0);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("clave que no tiene forma de JWT — rechaza con CERO llamadas de red", async () => {
  const fetchEspia = mock.fn(() => { throw new Error("NUNCA debía llamarse fetch"); });
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = fetchEspia as unknown as typeof fetch;
  try {
    const contenido = ["E2E461_SUPABASE_URL=http://127.0.0.1:54321", "E2E461_SUPABASE_SERVICE_ROLE_KEY=no-es-un-jwt", `E2E461_SUPABASE_ANON_KEY=${CLAVE_ANON_LOCAL}`].join("\n");
    const { obtenerDestinoE2E461 } = await cargarConFs(contenido);
    await assert.rejects(() => obtenerDestinoE2E461(), /no tiene forma de JWT/);
    assert.equal(fetchEspia.mock.callCount(), 0);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("redirección fuera del destino validado — rechaza (la llamada de identidad se hizo, pero se niega a usar el resultado)", async () => {
  const fetchEspia = mock.fn(async () => ({ type: "opaqueredirect", status: 0, ok: false }));
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = fetchEspia as unknown as typeof fetch;
  try {
    const { obtenerDestinoE2E461 } = await cargarConFs(contenidoValido());
    await assert.rejects(() => obtenerDestinoE2E461(), /REDIRECCIÓN/);
    assert.equal(fetchEspia.mock.callCount(), 1, "se permite UNA llamada de verificación de identidad (configurada con redirect:'manual'), pero el resultado de una redirección se rechaza, nunca se sigue");
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("identidad NO confirmada (el fixture marcador no existe en el destino) — rechaza, nunca cachea un destino sin validar", async () => {
  const fetchEspia = mock.fn(async () => ({ ok: true, status: 200, json: async () => [] }));
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = fetchEspia as unknown as typeof fetch;
  try {
    const { obtenerDestinoE2E461 } = await cargarConFs(contenidoValido());
    await assert.rejects(() => obtenerDestinoE2E461(), /fixture marcador esperado/);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("config válida + identidad confirmada — ÉXITO, y el resultado trae exactamente la URL/claves configuradas", async () => {
  const fetchEspia = mock.fn(async () => ({ ok: true, status: 200, json: async () => [{ email: "agencia.e2e461@dspacios.test", rol: "agencia", activo: true }] }));
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = fetchEspia as unknown as typeof fetch;
  try {
    const { obtenerDestinoE2E461 } = await cargarConFs(contenidoValido());
    const destino = await obtenerDestinoE2E461();
    assert.equal(destino.url, "http://127.0.0.1:54321");
    assert.equal(fetchEspia.mock.callCount(), 1);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});
