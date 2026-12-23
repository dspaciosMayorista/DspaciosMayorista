// R23-1 follow-up (seguimiento, dic-2026) — Base común de `test`/`expect` para TODA la suite E2E461:
// restringe el tráfico DEL NAVEGADOR (navegación de página, XHR/fetch en la página, formularios) a la
// lista exacta de orígenes aprobados — la app bajo prueba y el PostgREST desechable ya validado por
// `globalSetupE2E461.ts`. Esto cubre el transporte que ni el parche de `fetch` de Node
// (`guardiaRedE2E461.cjs`) ni `destinoE2E461.mjs` alcanzan: el navegador real es OTRO proceso, no
// comparte el runtime de Node de las pruebas.
//
// Toda redirección (incluso hacia otro origen YA aprobado) se evalúa igual que una petición nueva — el
// propio mecanismo de `route()` de Playwright dispara un evento por cada salto de una cadena de
// redirección, así que una redirección hacia un origen fuera de la lista se bloquea en el salto mismo,
// nunca se "sigue" implícitamente.
//
// Los specs que ya usan `browser.newContext()` manualmente (no el fixture `context`) deben llamar
// `restringirContexto()` explícitamente sobre ese contexto adicional.
import { test as base, expect, type BrowserContext } from "@playwright/test";
import { obtenerDestinoE2E461 } from "../pruebas/support/destinoE2E461.mjs";

const APP_ORIGEN = "http://localhost:3100";

export async function origenesPermitidos(): Promise<string[]> {
  const destino = await obtenerDestinoE2E461();
  return [APP_ORIGEN, new URL(destino.url).origin];
}

/** Decisión PURA (sin tocar Playwright) — extraída aparte para poder probarla con URLs sintéticas sin
 * abrir ningún navegador real. `permitidos` es la lista exacta de orígenes aprobados. */
export function decidirRutaPermitida(url: string, permitidos: string[]): "continue" | "abort" {
  let origen: string;
  try {
    origen = new URL(url).origin;
  } catch {
    return "abort";
  }
  return permitidos.includes(origen) ? "continue" : "abort";
}

/** Aplica la restricción de orígenes a CUALQUIER `BrowserContext` (el de un fixture, o uno creado a
 * mano con `browser.newContext()`). Idempotente de llamar más de una vez no está soportado — llamar UNA
 * vez por contexto, justo después de crearlo. */
export async function restringirContexto(context: BrowserContext): Promise<void> {
  const permitidos = await origenesPermitidos();
  await context.route("**/*", (route) => {
    const decision = decidirRutaPermitida(route.request().url(), permitidos);
    if (decision === "continue") {
      route.continue();
    } else {
      route.abort("blockedbyclient");
    }
  });
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await restringirContexto(context);
    await use(context);
  },
});

export { expect };
