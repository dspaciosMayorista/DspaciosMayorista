// R23-1 follow-up (seguimiento, dic-2026) — Pruebas de comportamiento de
// `pruebas/support/exigirPostgrestLocalDesechable.mjs`. La ronda anterior solo probaba la parte PURA
// (parseo de URL): el seguimiento de Codex demostró con un contraejemplo real que esa versión aceptaba
// `http://127.0.0.1:80`, `http://localhost:54322` y `ftp://127.0.0.1:58213` — ni protocolo ni identidad
// real del recurso se comprobaban. Esta suite cubre AMBAS capas usando ÚNICAMENTE espías de `fetch`
// (un fixture sintético LOCAL en memoria, nunca una conexión real — este archivo corre bajo `test:unit`,
// cuya barrera de red (`guardiaRedPruebasUnitarias.cjs`) exige CERO sockets reales incluso hacia
// loopback, así que ni siquiera un servidor HTTP local real cabría aquí; el espía reproduce EXACTAMENTE
// la lógica de verificación de firma HMAC que un PostgREST real aplicaría, sin abrir ningún socket):
//   - Rechazos SIN red (protocolo, host, puerto, secreto ausente) — el espía lanza si se le llama,
//     confirmando CERO llamadas antes del rechazo.
//   - La verificación de identidad en sí (acepta con el secreto correcto / rechaza con uno distinto) —
//     el espía firma/verifica HMAC-SHA256 como PostgREST, simulando 200/401 según corresponda.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { exigirUrlLocalDesechable } from "./support/exigirPostgrestLocalDesechable.mjs";

function verificarFirma(token: string, secreto: string): boolean {
  const [h, c, firma] = token.split(".");
  const esperada = createHmac("sha256", secreto).update(`${h}.${c}`).digest("base64url");
  return firma === esperada;
}

/** Espía de `fetch` que reproduce EXACTAMENTE la decisión de un PostgREST real: 401 si la firma del
 * JWT recibido no coincide con `secretoReal`, 200 si coincide. Nunca abre un socket. */
function espiaPostgrest(secretoReal: string, { siempreOk = false } = {}) {
  return async (_url: string, init?: RequestInit) => {
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
    const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
    if (siempreOk) return { ok: true, status: 200, type: "basic" } as Response;
    if (token && !verificarFirma(token, secretoReal)) {
      return { ok: false, status: 401, type: "basic" } as Response;
    }
    return { ok: true, status: 200, type: "basic" } as Response;
  };
}

async function conEspia(espia: typeof fetch, fn: () => Promise<unknown>) {
  const original = globalThis.fetch;
  globalThis.fetch = espia;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

test("protocolo no-HTTP(S) (ftp) — rechaza con CERO llamadas de red", async () => {
  const espia = (() => { throw new Error("NUNCA debía llamarse fetch"); }) as unknown as typeof fetch;
  await conEspia(espia, () =>
    assert.rejects(
      () => exigirUrlLocalDesechable("ftp://127.0.0.1:58213", { prefijoVar: "PG999_POSTGREST", secreto: "x" }),
      /protocolo "ftp:"/,
    ));
});

test("otro servicio local cualquiera (localhost:80, sin ser el provisionado) — rechaza porque falta el secreto, con CERO llamadas de red", async () => {
  const espia = (() => { throw new Error("NUNCA debía llamarse fetch"); }) as unknown as typeof fetch;
  await conEspia(espia, () =>
    assert.rejects(
      () => exigirUrlLocalDesechable("http://localhost:80", { prefijoVar: "PG999_POSTGREST" }),
      /falta el secreto JWT de identidad/,
    ));
});

test("puerto FIJO 54321 — rechaza con CERO llamadas de red, incluso con secreto presente", async () => {
  const espia = (() => { throw new Error("NUNCA debía llamarse fetch"); }) as unknown as typeof fetch;
  await conEspia(espia, () =>
    assert.rejects(
      () => exigirUrlLocalDesechable("http://127.0.0.1:54321", { prefijoVar: "PG999_POSTGREST", secreto: "cualquier-cosa" }),
      /puerto FIJO 54321/,
    ));
});

test("URL de aspecto ALOJADO (owner TEST/producción simulado) — rechaza con CERO llamadas de red, nunca se contacta de verdad", async () => {
  const espia = (() => { throw new Error("NUNCA debía llamarse fetch — esto habría sido una conexión real a un host simulado de producción"); }) as unknown as typeof fetch;
  await conEspia(espia, () =>
    assert.rejects(
      () => exigirUrlLocalDesechable("https://owner-test-project.supabase.co", { prefijoVar: "PG999_POSTGREST", secreto: "x" }),
      /NO es loopback/,
    ));
});

test("secreto AUSENTE — rechaza (loopback + protocolo correctos NO bastan sin identidad), con CERO llamadas de red", async () => {
  const espia = (() => { throw new Error("NUNCA debía llamarse fetch"); }) as unknown as typeof fetch;
  await conEspia(espia, () =>
    assert.rejects(
      () => exigirUrlLocalDesechable("http://127.0.0.1:58213", { prefijoVar: "PG999_POSTGREST" }),
      /falta el secreto JWT de identidad/,
    ));
});

const SECRETO_REAL = "secreto-de-esta-corrida-sintetica-9f3a";

test("identidad CORRECTA (secreto de esta corrida) — ACEPTA (lectura de solo identidad, UNA llamada simulada, nunca una escritura)", async () => {
  const espia = espiaPostgrest(SECRETO_REAL) as unknown as typeof fetch;
  let llamadas = 0;
  const espiaContado = ((...a: Parameters<typeof fetch>) => { llamadas++; return espia(...a); }) as typeof fetch;
  await conEspia(espiaContado, async () => {
    await assert.doesNotReject(() => exigirUrlLocalDesechable("http://127.0.0.1:58213", { prefijoVar: "PG999_POSTGREST", secreto: SECRETO_REAL }));
  });
  assert.equal(llamadas, 2, "la verificación hace exactamente 2 lecturas (secreto correcto + secreto de control distinto), nunca una escritura");
});

test("identidad INCORRECTA (secreto de OTRA corrida / otro servicio local) — RECHAZA aunque loopback/protocolo/puerto sean correctos", async () => {
  const espia = espiaPostgrest(SECRETO_REAL) as unknown as typeof fetch;
  await conEspia(espia, () =>
    assert.rejects(
      () => exigirUrlLocalDesechable("http://127.0.0.1:58213", { prefijoVar: "PG999_POSTGREST", secreto: "secreto-de-otra-corrida-distinta" }),
      /rechazó el secreto JWT ALEATORIO/,
    ));
});

test("servidor que acepta CUALQUIER firma (mal configurado / no verifica) — rechaza porque no distingue secretos", async () => {
  const espia = espiaPostgrest(SECRETO_REAL, { siempreOk: true }) as unknown as typeof fetch;
  await conEspia(espia, () =>
    assert.rejects(
      () => exigirUrlLocalDesechable("http://127.0.0.1:58213", { prefijoVar: "PG999_POSTGREST", secreto: SECRETO_REAL }),
      /NO rechazó un JWT firmado con un secreto DISTINTO/,
    ));
});

test("redirección en la verificación de identidad — rechaza, nunca sigue la redirección", async () => {
  const espia = (async () => ({ ok: false, status: 302, type: "opaqueredirect" }) as Response) as unknown as typeof fetch;
  await conEspia(espia, () =>
    assert.rejects(
      () => exigirUrlLocalDesechable("http://127.0.0.1:58213", { prefijoVar: "PG999_POSTGREST", secreto: SECRETO_REAL }),
      /REDIRECCIÓN/,
    ));
});
