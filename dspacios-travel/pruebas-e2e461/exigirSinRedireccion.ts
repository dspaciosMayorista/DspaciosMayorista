// R23-1 follow-up (seguimiento, dic-2026) — Playwright `APIRequestContext` (el fixture `request`) sigue
// redirecciones por defecto y NO pasa por `globalThis.fetch` (implementa su propio transporte interno),
// así que ni `destinoE2E461.mjs` (redirect:"manual" solo en SU propia llamada de identidad) ni
// `guardiaRedE2E461.cjs` (parcha `fetch`, que esta API no usa) lo cubren. Cada llamada de este transporte
// debe pasar `maxRedirects: 0` explícitamente Y pasar por `exigirSinRedireccion()` antes de confiar en la
// respuesta — una redirección (3xx) se rechaza siempre, incluso hacia un destino dentro del allowlist.
import type { APIResponse } from "@playwright/test";

export const SIN_REDIRECCION = { maxRedirects: 0 } as const;

export function exigirSinRedireccion(r: APIResponse, contexto: string): APIResponse {
  if (r.status() >= 300 && r.status() < 400) {
    throw new Error(`[GUARDIA-REDIRECCION-E2E461] ${contexto}: respuesta HTTP ${r.status()} (redirección) — rechazada, nunca se sigue.`);
  }
  return r;
}
