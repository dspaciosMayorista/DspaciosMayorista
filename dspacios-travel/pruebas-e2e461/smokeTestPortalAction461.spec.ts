// #461 (corrección Codex, dic-2026 — ronda 6, endurecimiento) — Smoke-test de UI del portal action corregido
// (solicitarContratoCotizacion en app/portal/b2b/cotizaciones/actions.ts, revertido a su llamada ORIGINAL de 2
// argumentos tras la migración 377). Este archivo NO es parte de la suite permanente — es un cierre puntual del
// pendiente dejado en MANIFIESTO-461-ronda5.md ("smoke-test del portal action") ahora que el build existe.
//
// Endurecido (ronda 6): exige que exista una cotización/botón elegible (falla si no hay ninguno — nunca una
// rama "si no hay, aviso y listo"), y tras el clic exige el `role="status"` explícito de ÉXITO que escribe
// `components/portal/BotonSolicitarContrato.tsx` (ver `lib/portal/solicitudContrato.ts: textoResultado`):
// "Solicitud de contrato registrada...", "Actualizamos tu solicitud..." (reemplazada) o, igual de válido,
// "Ya habías solicitado este contrato..." (ya_solicitada — la cotización de prueba puede ya tener una solicitud
// abierta de una corrida anterior). La AUSENCIA de un texto de error genérico NO basta — se exige la presencia
// POSITIVA de uno de estos tres textos exactos, con la clase verde de éxito (nunca la roja de error).
import { test, expect } from "@playwright/test";
import { CRED } from "./credenciales461";

const TEXTO_EXITO = /Solicitud de contrato registrada\.|Actualizamos tu solicitud con los cambios de la cotización\.|Ya habías solicitado este contrato y la cotización no ha cambiado desde entonces\./;

test("el botón real 'Solicitar contrato' en /portal/b2b/cotizaciones produce la respuesta EXPLÍCITA de éxito (role=status), incluyendo el desenlace válido 'ya solicitada'", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/login", { waitUntil: "load" });
  await page.waitForTimeout(500);
  await page.fill("#email", CRED.agencia.email);
  await page.fill("#password", CRED.agencia.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20_000 });

  const resp = await page.goto("/portal/b2b/cotizaciones", { waitUntil: "load" });
  expect(resp?.status(), "la página debe cargar sin error de servidor").toBeLessThan(400);
  await page.waitForTimeout(800);

  const boton = page.locator('[data-testid="solicitar-contrato"]').first();
  await expect(boton, "debe existir al menos UNA cotización elegible con el botón 'Solicitar contrato' en la cuenta de prueba — sin esto el smoke-test no prueba nada").toBeVisible({ timeout: 10_000 });

  await boton.click();
  await expect(boton, "el botón no debe quedar atascado en 'Solicitando…'").not.toContainText(/Solicitando…/i, { timeout: 10_000 });

  const estado = page.locator('[role="status"]').first();
  await expect(estado, "debe aparecer la respuesta explícita del servidor (role=status) tras pedir el contrato").toBeVisible({ timeout: 10_000 });
  const texto = await estado.innerText();
  expect(texto, `se esperaba uno de los 3 textos de ÉXITO exactos (incluida la variante 'ya solicitada'); llegó: "${texto}"`).toMatch(TEXTO_EXITO);

  // La clase de color es la señal estructural de éxito/error en este componente — nunca solo el texto.
  const esVerde = await estado.evaluate((el) => el.className.includes("text-[#3f7d63]"));
  expect(esVerde, "la respuesta debe llevar la clase de ÉXITO (verde), no la de error (roja), aunque el texto coincidiera por casualidad").toBe(true);
});
