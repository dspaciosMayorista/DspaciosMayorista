"use strict";
// R23-1 follow-up (seguimiento, dic-2026) — Barrera REAL de red por defecto-denegado para las
// ejecuciones ORDINARIAS de pruebas unitarias/de componente (`test:unit`, `test:calendar`,
// `test:react*`). El hallazgo bloqueante del seguimiento fue que `verificarSinEscrituraRealEnUnit.mjs`
// es solo un escaneo de texto — NUNCA ejecuta nada, así que un `await fetch(...)` sintético pasaba
// igual. Ese escaneo se conserva como protección SUPLEMENTARIA (feedback rápido, sin ejecutar nada),
// pero esta barrera es la que de verdad impide una conexión real: se carga con `--require` ANTES de
// que exista ningún archivo de prueba, parchea las primitivas de red reales del proceso para que
// bloqueen TODO destino (no hay lista de permitidos — las pruebas ordinarias no tienen NINGÚN destino
// real aprobado) y vuelve a lanzar una excepción inmediata si algo lo intenta.
//
// Capas cubiertas:
//   1) `net.Socket.prototype.connect` — con esto basta para http/https/undici/el driver `pg`/casi
//      cualquier cliente, porque todos construyen sobre un socket TCP tarde o temprano.
//   2) `tls.TLSSocket.prototype.connect` — por si una implementación no termina llamando a
//      `super.connect()` de `net.Socket` (defensa en profundidad, no se asume que (1) sea suficiente).
//   3) `globalThis.fetch` — en capas sobre (1)/(2): si alguna build de `undici` resolviera fetch sin
//      pasar de forma observable por esos dos puntos, esta capa lo detiene igual.
//
// Qué NO bloquea a propósito: mocks controlados (`node:test` `mock.module`/`mock.fn`, clientes falsos
// en memoria) nunca llaman a estas primitivas reales — por eso siguen funcionando sin cambios. Un test
// que sustituye `globalThis.fetch` por su propio espía (ej. `destinoE2E461Guardia.test.ts`) sigue
// pudiendo hacerlo: solo reemplaza la propiedad, nunca invoca la real.
//
// Procesos hijo/worker: esta bandera se re-propaga a `NODE_OPTIONS` para que CUALQUIER proceso Node
// hijo que esta corrida llegue a lanzar (worker_threads, o un `child_process.spawn('node', ...)`)
// cargue la misma barrera por heredar la variable de entorno — Node aplica `NODE_OPTIONS` a los
// procesos Node que arranca después. Esto NO cubre un subproceso que NO sea Node (ej. un binario
// `curl`/`psql` lanzado directo): un parche a nivel de JS no puede instrumentar un binario ajeno sin
// cambiar la red global del sistema, que está fuera de alcance aquí a propósito (el dueño pidió
// explícitamente no tocar la red global ni detener stacks ajenos). Verificado por inspección de código
// (ver R23-1-seguimiento-barreras.md): ninguna prueba ordinaria de este repo lanza un subproceso que
// no sea Node y que además intente una conexión de red; el único `child_process` real en
// `pruebas/**/*.test.ts` es `execFileSync("git", ["status", ...])` (inspección local de archivos, sin
// red). Esto se documenta como límite conocido, no como cobertura total — ver el reporte de esta ronda.
const net = require("node:net");
const tls = require("node:tls");

const BANDERA = `--require=${__filename}`;
if (!(process.env.NODE_OPTIONS ?? "").includes(BANDERA)) {
  process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} ${BANDERA}`.trim();
}

// R23-1 defectos pendientes (seguimiento) — el mensaje de error NUNCA debe volcar las opciones de
// socket (podrían traer, según el llamante, un campo arbitrario) ni una URL completa (userinfo, query,
// cabeceras, cuerpo o credenciales). Solo se reporta: transporte, host/puerto SANEADOS (ningún otro
// campo del objeto original) y un código de error estable. `extraerHostPuertoSocket`/`extraerOrigenUrl`
// leen ÚNICAMENTE las propiedades permitidas (`host`/`port`/`path`, o `protocol`/`hostname`/`port` de
// un `URL` ya parseado) — nunca serializan el objeto/URL completo con `JSON.stringify`/`toString`.
function extraerHostPuertoSocket(args) {
  const a0 = args[0];
  if (a0 && typeof a0 === "object") {
    if (typeof a0.path === "string") return "(socket IPC)";
    const host = typeof a0.host === "string" ? a0.host : "(host desconocido)";
    const puerto = typeof a0.port === "number" || typeof a0.port === "string" ? a0.port : "";
    return puerto ? `${host}:${puerto}` : host;
  }
  if (typeof a0 === "number" || (typeof a0 === "string" && /^\d+$/.test(a0))) {
    const host = typeof args[1] === "string" ? args[1] : "(host desconocido)";
    return `${host}:${a0}`;
  }
  if (typeof a0 === "string") return "(socket IPC)";
  return "(destino desconocido)";
}

function extraerOrigenUrl(entrada) {
  const texto = typeof entrada === "string" ? entrada : entrada?.url;
  if (typeof texto !== "string") return "(destino desconocido)";
  try {
    // Solo protocolo + hostname + puerto — `URL` separa el userinfo en `.username`/`.password` (nunca
    // tocados aquí) y esta construcción deliberadamente omite pathname/search/hash.
    const u = new URL(texto);
    return `${u.protocol}//${u.hostname}${u.port ? ":" + u.port : ""}`;
  } catch {
    return "(url-invalida)";
  }
}

function bloquear(transporte, destinoSaneado) {
  const e = new Error(
    `[GUARDIA-RED-UNIT] conexión de red REAL bloqueada durante una ejecución ordinaria de pruebas ` +
    `(transporte=${transporte} destino=${destinoSaneado}). Las pruebas unitarias/de componente ordinarias ` +
    `exigen CERO conexiones reales — usa un mock (node:test mock.module/mock.fn, o un cliente falso en ` +
    `memoria) en vez de tocar la red real.`,
  );
  e.code = "EGUARDIA_RED_UNIT_BLOQUEADA";
  throw e;
}

net.Socket.prototype.connect = function (...args) {
  bloquear("net.Socket", extraerHostPuertoSocket(args));
};

tls.TLSSocket.prototype.connect = function (...args) {
  bloquear("tls.TLSSocket", extraerHostPuertoSocket(args));
};

// `fetch` real es async (devuelve una Promise) — un `throw` SÍNCRONO aquí escaparía de un
// `.then(ok, error)` o de un `await` dentro de un `try` que solo espera un rechazo, y terminaría
// como una excepción no capturada a nivel de proceso en vez de un fallo normal de la prueba. Se
// devuelve una Promise rechazada para igualar el contrato real de `fetch` y que `await`/`.catch`
// capturen el bloqueo como lo harían con cualquier error de red real.
Object.defineProperty(globalThis, "fetch", {
  configurable: true,
  writable: true,
  value: function (...args) {
    try {
      bloquear("fetch", extraerOrigenUrl(args[0]));
    } catch (e) {
      return Promise.reject(e);
    }
  },
});

module.exports = { ACTIVA: true };
