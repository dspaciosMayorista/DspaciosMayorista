// R23-1 follow-up (seguimiento, dic-2026) — Pruebas de comportamiento para los contraejemplos
// ESPECÍFICOS señalados por el seguimiento de Codex (R23-1-seguimiento-barreras.md):
//   1) un escritor directo sintético NO puede pasar bajo una ejecución ordinaria sin restricción real.
//   2) un cliente TRANSITIVO (un módulo importado, no el archivo de prueba mismo) tampoco puede evadir
//      la barrera — el parche es sobre `fetch`/sockets globales del proceso, no sobre el archivo.
//   3) la lista de permitidos del navegador/E2E461 rechaza orígenes fuera de la lista.
//   4) el transporte de red del lado Node de la suite E2E461 (`guardiaRedE2E461.cjs`) rechaza orígenes
//      fuera de lista Y cualquier redirección, incluso hacia otro origen YA aprobado.
// Los casos 1/2/4 corren cada uno en un PROCESO HIJO AISLADO con su propio entorno controlado (nunca
// contra un proyecto alojado real; los fixtures son sintéticos y locales) — así se prueba la barrera
// REAL ejecutándola, no solo inspeccionando el código fuente.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { decidirRutaPermitida } from "../pruebas-e2e461/fixturesE2E461.ts";
import { verificarBackendNextCoincide } from "../pruebas-e2e461/verificarBackendNext.ts";
import { exigirUrlLocalDesechable } from "./support/exigirPostgrestLocalDesechable.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const GUARDIA_UNIT = join(RAIZ, "pruebas/support/guardiaRedPruebasUnitarias.cjs").replace(/\\/g, "/");
const GUARDIA_E2E461 = join(RAIZ, "pruebas-e2e461/guardiaRedE2E461.cjs").replace(/\\/g, "/");
const FIXTURE_ESCRITOR = pathToFileURL(join(RAIZ, "pruebas/__fixturesTransportGuardia/escritorDirecto.mjs")).href;

function correrEnProcesoHijo(codigo: string, envExtra: Record<string, string> = {}): { ok: boolean; salida: string } {
  try {
    const salida = execFileSync(process.execPath, ["-e", codigo], {
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "", ...envExtra },
      timeout: 15_000,
    });
    return { ok: true, salida };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    return { ok: false, salida: `${err.stdout ?? ""}\n${err.stderr ?? ""}` };
  }
}

test("contraejemplo Codex #1 — escritor DIRECTO sintético (await fetch(url,{method:POST})) en el propio archivo: bloqueado bajo la barrera real", () => {
  const codigo = `
    require("${GUARDIA_UNIT}");
    fetch("http://127.0.0.1:54321/rest/v1/cotizaciones", { method: "POST", body: "{}" })
      .then(() => { console.log("NO_BLOQUEADO"); process.exit(1); })
      .catch((e) => { console.log("BLOQUEADO:" + e.code); process.exit(e.code === "EGUARDIA_RED_UNIT_BLOQUEADA" ? 0 : 2); });
  `.replace(/^\s+/gm, "");
  const r = correrEnProcesoHijo(codigo);
  assert.ok(r.ok, `el proceso hijo debía salir 0 (bloqueado) — salida: ${r.salida}`);
  assert.match(r.salida, /BLOQUEADO:EGUARDIA_RED_UNIT_BLOQUEADA/);
});

test("contraejemplo Codex #1, SIN la barrera — confirma que el bloqueo de la prueba anterior es la barrera, no una coincidencia (la llamada real se completa contra un servidor SINTÉTICO local, nunca el stack Supabase)", () => {
  // R23-1 defectos pendientes (seguimiento): esta prueba de CONTROL contactaba 127.0.0.1:54321 (el
  // stack desechable real) — hacía que "ordinary discovery" (test:unit) dependiera de que ese stack
  // estuviera arriba. El servidor sintético que levanta este mismo proceso hijo (nunca Supabase, nunca
  // una base de datos) basta igual para demostrar que SIN la barrera la llamada se completa de verdad
  // (confirmando que el bloqueo de la prueba anterior es la barrera, no un destino inalcanzable). El
  // transporte es totalmente sintético y controlado: solo responde 200 sin tocar ninguna base.
  const codigo = `
    const http = require("node:http");
    const srv = http.createServer((_req, res) => { res.writeHead(200, { "content-type": "text/plain" }); res.end("ok-sintetico"); });
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      fetch("http://127.0.0.1:" + port + "/sintetico")
        .then((r) => { console.log("CONTACTO_REAL:" + r.status); process.exit(0); }, (e) => { console.log("ERROR:" + (e.code ?? e.message)); process.exit(1); })
        .finally(() => srv.close());
    });
  `.replace(/^\s+/gm, "");
  const r = correrEnProcesoHijo(codigo);
  assert.ok(r.ok, `sin la barrera, la llamada al servidor sintético local debía completarse (prueba de que SÍ es una conexión real posible) — salida: ${r.salida}`);
  assert.match(r.salida, /CONTACTO_REAL:200/, "sin la barrera, fetch alcanza de verdad el servidor sintético — así se confirma que la barrera es lo que bloquea, no que el destino fuera inalcanzable");
});

test("contraejemplo Codex #2 — cliente TRANSITIVO (módulo importado, NO el archivo de prueba) tampoco evade la barrera", () => {
  const codigo = `
    require("${GUARDIA_UNIT}");
    import("${FIXTURE_ESCRITOR}").then(({ escribirDirecto }) =>
      escribirDirecto("http://127.0.0.1:54321/rest/v1/cotizaciones")
        .then(() => { console.log("NO_BLOQUEADO"); process.exit(1); })
        .catch((e) => { console.log("BLOQUEADO:" + e.code); process.exit(e.code === "EGUARDIA_RED_UNIT_BLOQUEADA" ? 0 : 2); })
    );
  `.replace(/^\s+/gm, "");
  const r = correrEnProcesoHijo(codigo);
  assert.ok(r.ok, `el cliente transitivo también debía bloquearse — salida: ${r.salida}`);
  assert.match(r.salida, /BLOQUEADO:EGUARDIA_RED_UNIT_BLOQUEADA/);
});

test("guardiaRedE2E461.cjs — rechaza un origen fuera de la lista de permitidos", () => {
  const codigo = `
    require("${GUARDIA_E2E461}");
    fetch("https://owner-test-project.supabase.co/x")
      .then(() => { console.log("NO_BLOQUEADO"); process.exit(1); })
      .catch((e) => { console.log("BLOQUEADO:" + e.code); process.exit(e.code === "EGUARDIA_RED_E2E461_BLOQUEADA" ? 0 : 2); });
  `.replace(/^\s+/gm, "");
  const r = correrEnProcesoHijo(codigo, { E2E461_ORIGENES_PERMITIDOS: "http://localhost:3100,http://127.0.0.1:54321" });
  assert.ok(r.ok, `salida: ${r.salida}`);
  assert.match(r.salida, /BLOQUEADO:EGUARDIA_RED_E2E461_BLOQUEADA/);
});

test("guardiaRedE2E461.cjs — bloquea una redirección aunque el destino de salida esté en la lista de permitidos, y el destino de la redirección recibe CERO peticiones (dos servidores sintéticos locales, nunca un servicio alojado)", () => {
  // Dos servidores SINTÉTICOS, ambos dentro del mismo proceso hijo (nunca el stack Supabase real, nunca
  // 54321): `srvOrigen` (en la lista de permitidos) responde 302 apuntando a `srvObjetivo` (que NO está
  // en la lista). `srvObjetivo` cuenta cada petición que recibe — la prueba exige que ese contador quede
  // en CERO, no solo que la promesa de `fetch` se rechace (eso ya se probaba antes, pero no demostraba
  // que ningún byte llegó al destino de la redirección).
  const codigo = `
    const http = require("node:http");
    let peticionesAlObjetivo = 0;
    const srvObjetivo = http.createServer((_req, res) => { peticionesAlObjetivo++; res.writeHead(200).end("nunca-debe-llegar-aqui"); });
    srvObjetivo.listen(0, "127.0.0.1", () => {
      const puertoObjetivo = srvObjetivo.address().port;
      const srvOrigen = http.createServer((_req, res) => { res.writeHead(302, { Location: "http://127.0.0.1:" + puertoObjetivo + "/robo" }); res.end(); });
      srvOrigen.listen(0, "127.0.0.1", () => {
        const puertoOrigen = srvOrigen.address().port;
        // La lista de permitidos se lee UNA vez al cargar el módulo (process.env en ese instante) — por
        // eso el require() va DESPUÉS de fijar la variable, nunca antes. Deliberadamente NO incluye el
        // puerto del objetivo: solo el de origen está aprobado.
        process.env.E2E461_ORIGENES_PERMITIDOS = "http://127.0.0.1:" + puertoOrigen;
        require("${GUARDIA_E2E461}");
        fetch("http://127.0.0.1:" + puertoOrigen + "/algo")
          .then(() => { console.log("NO_BLOQUEADO"); process.exit(1); })
          .catch((e) => {
            console.log("BLOQUEADO:" + e.code + " PETICIONES_AL_OBJETIVO:" + peticionesAlObjetivo);
            process.exit(e.code === "EGUARDIA_RED_E2E461_REDIRECCION_BLOQUEADA" && peticionesAlObjetivo === 0 ? 0 : 2);
          })
          .finally(() => { srvOrigen.close(); srvObjetivo.close(); });
      });
    });
  `.replace(/^\s+/gm, "");
  const r = correrEnProcesoHijo(codigo);
  assert.ok(r.ok, `salida: ${r.salida}`);
  assert.match(r.salida, /PETICIONES_AL_OBJETIVO:0/, "el destino de la redirección NO debe recibir ninguna petición");
  assert.match(r.salida, /BLOQUEADO:EGUARDIA_RED_E2E461_REDIRECCION_BLOQUEADA/);
});

test("guardiaRedE2E461.cjs — con la lista de permitidos VACÍA (globalSetup no corrió antes), bloquea TODO (fallo cerrado)", () => {
  const codigo = `
    require("${GUARDIA_E2E461}");
    fetch("http://127.0.0.1:54321/rest/v1/")
      .then(() => { console.log("NO_BLOQUEADO"); process.exit(1); })
      .catch((e) => { console.log("BLOQUEADO:" + e.code); process.exit(e.code === "EGUARDIA_RED_E2E461_BLOQUEADA" ? 0 : 2); });
  `.replace(/^\s+/gm, "");
  const r = correrEnProcesoHijo(codigo, { E2E461_ORIGENES_PERMITIDOS: "" });
  assert.ok(r.ok, `salida: ${r.salida}`);
  assert.match(r.salida, /BLOQUEADO:EGUARDIA_RED_E2E461_BLOQUEADA/);
});

// ── Alineación servidor Next ↔ destino validado (verificarBackendNext.ts) — con espía de fetch ──
test("servidor Next CORRECTO (helper destino + backend Next coinciden) — ACEPTA", async () => {
  const espia = (async () => ({ ok: true, status: 200, type: "basic", json: async () => ({ supabaseUrl: "http://127.0.0.1:54321" }) })) as unknown as typeof fetch;
  await assert.doesNotReject(() => verificarBackendNextCoincide({ url: "http://127.0.0.1:54321" }, espia));
});

test("helper destino correcto PERO servidor Next configurado contra un backend DISTINTO — rechaza ANTES de cualquier login/envío", async () => {
  const espia = (async () => ({ ok: true, status: 200, type: "basic", json: async () => ({ supabaseUrl: "http://127.0.0.1:9999" }) })) as unknown as typeof fetch;
  await assert.rejects(() => verificarBackendNextCoincide({ url: "http://127.0.0.1:54321" }, espia), /build\/configuración DESALINEADOS/);
});

test("servidor Next sin el diagnóstico habilitado (404) — rechaza, nunca asume que localhost implica el backend correcto", async () => {
  const espia = (async () => ({ ok: false, status: 404, type: "basic" })) as unknown as typeof fetch;
  await assert.rejects(() => verificarBackendNextCoincide({ url: "http://127.0.0.1:54321" }, espia), /no tiene el diagnóstico habilitado/);
});

test("verificación del backend Next recibe una redirección — rechaza, nunca la sigue", async () => {
  const espia = (async () => ({ ok: false, status: 302, type: "opaqueredirect" })) as unknown as typeof fetch;
  await assert.rejects(() => verificarBackendNextCoincide({ url: "http://127.0.0.1:54321" }, espia), /REDIRECCIÓN/);
});

// ── Saneamiento de errores (defectos pendientes, seguimiento) — marcadores sintéticos de secreto NUNCA
// deben aparecer en el mensaje de error, ni en stdout/stderr de un proceso hijo real. ──
const MARCA_USERINFO = "USUARIO_MARCA_7f3a";
const MARCA_CLAVE = "CLAVE_SECRETA_MARCA_9b21";
const MARCA_QUERY = "APIKEY_MARCA_e04c";
const MARCA_JWT = "SECRETO_JWT_MARCA_c882";
const URL_CON_MARCAS = `http://${MARCA_USERINFO}:${MARCA_CLAVE}@127.0.0.1:80/?apikey=${MARCA_QUERY}`;

function sinMarcas(texto: string): boolean {
  return ![MARCA_USERINFO, MARCA_CLAVE, MARCA_QUERY, MARCA_JWT].some((m) => texto.includes(m));
}

test("exigirUrlLocalDesechable — el error NUNCA contiene userinfo/query/secreto sintéticos (ni en el mensaje directo)", async () => {
  await assert.rejects(
    () => exigirUrlLocalDesechable(URL_CON_MARCAS, { prefijoVar: "PG999_POSTGREST", secreto: MARCA_JWT }),
    (e: Error) => {
      assert.ok(sinMarcas(e.message), `el mensaje de error contenía un marcador sintético: ${e.message}`);
      return true;
    },
  );
});

test("exigirUrlLocalDesechable — el error de un fetch fallido (fetch real a un servidor inexistente) tampoco repite la URL/secreto (undici a veces ecoa la URL completa en su .message — se comprobó que SIN sanear este caso SÍ fallaba)", async () => {
  // Puerto improbable y sin servidor escuchando: el intento de verificación de identidad falla con un
  // error de conexión real (ECONNREFUSED o similar) — se prueba que ESE error de bajo nivel tampoco
  // filtra la URL/secreto, no solo los rechazos sin red de arriba.
  await assert.rejects(
    () => exigirUrlLocalDesechable(`http://127.0.0.1:58999/?apikey=${MARCA_QUERY}`, { prefijoVar: "PG999_POSTGREST", secreto: MARCA_JWT }),
    (e: Error) => {
      assert.ok(sinMarcas(e.message), `el mensaje de error (tras un fallo de red real) contenía un marcador sintético: ${e.message}`);
      return true;
    },
  );
});

test("guardiaRedPruebasUnitarias.cjs / guardiaRedE2E461.cjs — ningún marcador sintético de secreto aparece en stdout/stderr del proceso hijo real", () => {
  const codigo = `
    require("${GUARDIA_UNIT}");
    fetch("http://${MARCA_USERINFO}:${MARCA_CLAVE}@127.0.0.1:80/?apikey=${MARCA_QUERY}", {
      method: "POST",
      headers: { Authorization: "Bearer ${MARCA_JWT}" },
      body: "cuerpo-con-datos-sensibles",
    })
      .then(() => { console.log("NO_BLOQUEADO"); process.exit(1); })
      .catch((e) => { console.log("BLOQUEADO:" + e.code + " MSG:" + e.message); process.exit(0); });
  `.replace(/^\s+/gm, "");
  const r = correrEnProcesoHijo(codigo);
  assert.ok(r.ok, `salida: ${r.salida}`);
  assert.match(r.salida, /BLOQUEADO:EGUARDIA_RED_UNIT_BLOQUEADA/);
  assert.ok(sinMarcas(r.salida), `stdout/stderr del proceso hijo contenía un marcador sintético: ${r.salida}`);
});

test("guardiaRedE2E461.cjs — un fetch RECHAZADO (fetchOriginal lanza, CERO conexiones de red) contra un origen APROBADO nunca filtra el mensaje/URL/cabeceras/cuerpo/cause originales (reproducido por Codex)", () => {
  // `fetchOriginal` se reemplaza por un espía que LANZA de inmediato (nunca abre un socket real) con un
  // mensaje y una `cause` que repiten userinfo/clave/cabecera/cuerpo — exactamente el patrón de undici
  // al fallar una conexión real, reproducido aquí sin tocar la red. El destino solicitado SÍ está en la
  // lista de permitidos (para probar el camino de "origen aprobado que falla", no el de rechazo por
  // lista) — lo que se prueba es que el FALLO se sanea, no que se rechace por estar fuera de lista.
  const codigo = `
    const MU = "${MARCA_USERINFO}", MC = "${MARCA_CLAVE}", MH = "${MARCA_JWT}", MB = "${MARCA_QUERY}";
    globalThis.fetch = async (url, init) => {
      const e = new Error("request to http://" + MU + ":" + MC + "@127.0.0.1:1/x failed, headers=" + JSON.stringify(init && init.headers) + " body=" + MB);
      e.cause = new Error("ECONNREFUSED internal detail: " + MH);
      throw e;
    };
    process.env.E2E461_ORIGENES_PERMITIDOS = "http://127.0.0.1:54321";
    require("${GUARDIA_E2E461}");
    fetch("http://127.0.0.1:54321/rest/v1/usuarios", { headers: { Authorization: "Bearer " + MH } })
      .then(() => { console.log("NO_BLOQUEADO"); process.exit(1); })
      .catch((e) => {
        console.log("CODE:" + e.code + " MSG:" + e.message + " STACK:" + e.stack + " CAUSE:" + (e.cause && e.cause.message));
        process.exit(e.code === "EGUARDIA_RED_E2E461_FETCH_FALLIDO" ? 0 : 2);
      });
  `.replace(/^\s+/gm, "");
  const r = correrEnProcesoHijo(codigo);
  assert.ok(r.ok, `salida: ${r.salida}`);
  assert.match(r.salida, /CODE:EGUARDIA_RED_E2E461_FETCH_FALLIDO/);
  assert.ok(sinMarcas(r.salida), `stdout/stderr del proceso hijo contenía un marcador sintético (fuga de .message/.cause de fetchOriginal): ${r.salida}`);
});

// ── Lista de permitidos del lado NAVEGADOR (fixturesE2E461.ts) — función pura, sin red ──
test("decidirRutaPermitida (navegador E2E461) — acepta la app bajo prueba y el PostgREST aprobado, rechaza cualquier otro origen", () => {
  const permitidos = ["http://localhost:3100", "http://127.0.0.1:54321"];
  assert.equal(decidirRutaPermitida("http://localhost:3100/dashboard", permitidos), "continue");
  assert.equal(decidirRutaPermitida("http://127.0.0.1:54321/rest/v1/usuarios", permitidos), "continue");
  assert.equal(decidirRutaPermitida("https://owner-test-project.supabase.co/x", permitidos), "abort");
  assert.equal(decidirRutaPermitida("http://127.0.0.1:9999/otro-local", permitidos), "abort", "otro puerto local cualquiera NO basta");
  assert.equal(decidirRutaPermitida("no-es-una-url", permitidos), "abort");
});
