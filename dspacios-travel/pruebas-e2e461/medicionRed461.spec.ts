// #461 (corrección Codex, dic-2026 — ronda 3, item 4) — Medición acotada de peticiones de red: prueba que la vista previa
// B2B-directa NO hace polling (peticiones repetidas sin interacción) y que un cambio de selección dispara un número
// acotado de llamadas (no una tormenta de requests por cada tecla).
import { test, expect } from "./fixturesE2E461";
import type { Page } from "@playwright/test";
import { CRED } from "./credenciales461";

const PROGRAMA_SALIDA = 3;

async function login(page: Page, cred: { email: string; password: string }) {
  await page.goto("/login", { waitUntil: "load" });
  await page.waitForTimeout(500);
  await page.fill("#email", cred.email);
  await page.fill("#password", cred.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20_000 });
  await page.waitForTimeout(400);
}

test("idle preview makes no background polling; a single selection change triggers a bounded number of requests", async ({ page }) => {
  test.setTimeout(60_000);
  await login(page, CRED.agencia);
  await page.goto(`/portal/b2b/programas/${PROGRAMA_SALIDA}`, { waitUntil: "load" });
  await page.waitForTimeout(3_000); // deja asentar la carga inicial (hidratación, estáticos, fuentes) antes de medir reposo

  // Solo cuentan peticiones "de negocio" (acciones del servidor / datos), nunca estáticos (_next/static, imágenes, fuentes) —
  // esos sí pueden llegar tarde sin ser polling.
  const esPeticionDeNegocio = (url: string) => !/_next\/static|\.(png|jpg|jpeg|svg|ico|woff2?|css)(\?|$)/i.test(url);

  let enIdle = 0;
  const contarIdle = (req: { url: () => string }) => { if (esPeticionDeNegocio(req.url())) enIdle++; };
  page.on("request", contarIdle);
  await page.waitForTimeout(4_000); // ventana de reposo: sin interacción del usuario
  page.off("request", contarIdle);

  let trasSeleccion = 0;
  const contarSeleccion = (req: { url: () => string }) => { if (esPeticionDeNegocio(req.url())) trasSeleccion++; };
  page.on("request", contarSeleccion);
  const habDoble = page.locator('div.w-44:has-text("Doble")').locator("input");
  await habDoble.fill("2");
  await habDoble.blur();
  await page.waitForTimeout(1_500); // debounce + respuesta del servidor
  page.off("request", contarSeleccion);

  test.info().annotations.push({ type: "peticiones-en-reposo-4s", description: String(enIdle) });
  test.info().annotations.push({ type: "peticiones-tras-1-cambio-de-seleccion", description: String(trasSeleccion) });

  expect(enIdle).toBeLessThanOrEqual(1); // sin polling: a lo sumo una petición residual de la carga inicial aun en vuelo
  expect(trasSeleccion).toBeGreaterThan(0); // sí debe recalcular...
  expect(trasSeleccion).toBeLessThanOrEqual(6); // ...pero acotado (un solo cambio no debe disparar una tormenta de requests)
});
