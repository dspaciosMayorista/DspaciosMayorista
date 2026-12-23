"use strict";
// R23-1 follow-up (seguimiento, dic-2026) — Barrera de red del lado Node para la suite E2E461
// (apiAuxiliar461.ts, los specs con `fetch` directo, las pruebas de integración `*.integracion461.ts`,
// incluida su limpieza `finally`). Se carga con `--require` (propagado vía NODE_OPTIONS por
// `globalSetupE2E461.ts` para Playwright, o por `pruebas/support/bootstrapIntegracion461.mjs` para
// `npm run test:integracion:461` — ver ese archivo, que instala esta misma barrera ANTES de que corra
// cualquier prueba de integración standalone): restringe `fetch` a la lista exacta de orígenes
// aprobados `E2E461_ORIGENES_PERMITIDOS`, y trata CUALQUIER redirección como un intento de escape —
// nunca la sigue, incluso hacia otro origen de la misma lista.
//
// Por qué: `destinoE2E461.mjs` solo pone `redirect:"manual"` en SU PROPIA llamada de verificación de
// identidad (destinoE2E461.mjs) — las llamadas POSTERIORES no tenían ninguna protección equivalente.
// Esta barrera cierra esa ventana para TODA llamada de `fetch` en el proceso, no solo la de identidad.
//
// R23-1 defectos pendientes (seguimiento) — los mensajes de error NUNCA vuelcan la URL completa
// (userinfo, pathname, query string pueden traer datos del negocio como correos o filtros) ni la lista
// de permitidos cruda recibida por variable de entorno (se reporta su TAMAÑO, no su contenido, para no
// repetir en el error cualquier dato que esa variable pudiera traer). Solo se reporta: transporte y
// origen SANEADO (protocolo + host + puerto — nunca pathname/search/hash) de la URL que se intentó, vía
// `origenSaneado()`, que nunca serializa la URL completa.
function origenSaneado(url) {
  try {
    const u = new URL(url, "http://localhost");
    return `${u.protocol}//${u.hostname}${u.port ? ":" + u.port : ""}`;
  } catch {
    return "(url-invalida)";
  }
}

const permitidosCrudo = process.env.E2E461_ORIGENES_PERMITIDOS ?? "";
const permitidos = permitidosCrudo.split(",").map((s) => s.trim()).filter(Boolean);

function bloquear(codigo, mensaje) {
  const e = new Error(`[GUARDIA-RED-E2E461] ${mensaje}`);
  e.code = codigo;
  return Promise.reject(e);
}

const fetchOriginal = globalThis.fetch;
Object.defineProperty(globalThis, "fetch", {
  configurable: true,
  writable: true,
  value: async function (input, init) {
    const urlCruda = typeof input === "string" ? input : input instanceof URL ? input.toString() : input?.url;
    const origenIntentado = origenSaneado(urlCruda);
    if (permitidos.length === 0) {
      // Fail closed: si esta barrera cargó sin que globalSetup/bootstrap haya fijado la lista todavía
      // (orden incorrecto, o no corrió), no hay ningún destino aprobado — se bloquea TODO.
      return bloquear("EGUARDIA_RED_E2E461_BLOQUEADA", `lista de orígenes permitidos vacía — destino=${origenIntentado}`);
    }
    if (!permitidos.includes(origenSaneado(urlCruda))) {
      return bloquear("EGUARDIA_RED_E2E461_BLOQUEADA", `fetch fuera de la lista de permitidos (${permitidos.length} origen(es) aprobado(s)) — destino=${origenIntentado}`);
    }
    // Redirección = SIEMPRE tratada como intento de escape, incluso hacia otro origen de la misma
    // lista: ninguno de los destinos aprobados de esta suite redirige legítimamente.
    //
    // R23-1 defectos pendientes (seguimiento) — `fetchOriginal` puede RECHAZAR (ECONNREFUSED, DNS,
    // TLS, abort, o undici repitiendo la URL/cabeceras completas dentro de su propio `.message`/`.cause`
    // — reproducido por Codex con cero conexiones de red reales). Sin este `try/catch`, ese rechazo
    // original se propagaba TAL CUAL — mensaje, URL, cabeceras y `cause` incluidos. Ahora se captura y
    // se relanza siempre saneado: código estable, transporte y origen saneado, nunca el original.
    let r;
    try {
      r = await fetchOriginal(input, { ...init, redirect: "manual" });
    } catch {
      const e = new Error(`[GUARDIA-RED-E2E461] fetch falló contra un origen aprobado — destino=${origenIntentado}`);
      e.code = "EGUARDIA_RED_E2E461_FETCH_FALLIDO";
      throw e;
    }
    if (r.type === "opaqueredirect" || (r.status >= 300 && r.status < 400)) {
      const e = new Error(`[GUARDIA-RED-E2E461] redirección rechazada (nunca se sigue, incluso dentro de la lista de permitidos) — destino=${origenIntentado}`);
      e.code = "EGUARDIA_RED_E2E461_REDIRECCION_BLOQUEADA";
      throw e;
    }
    return r;
  },
});

module.exports = { permitidos };
