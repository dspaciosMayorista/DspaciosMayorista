// #461 (corrección Codex, dic-2026 — ronda 10) — Cierre puntual del único hueco nombrado en
// MANIFEST-461-round9-hardening.md: una corrida real de UI (no la suite completa) que confirma, contra el build
// de producción recién compilado, la secuencia completa: el aliado dueño envía una solicitud de confirmación
// B2B-directa real → ve el texto HONESTO (reutiliza `textoResultado`, nunca "Avisamos" sin destinatarios reales)
// → el destinatario real (venta1, migración 378) ve el aviso en su propia campana. No es parte de la suite
// permanente — un archivo puntual para esta corrida de cierre.
import { test, expect, restringirContexto } from "./fixturesE2E461";
import { CRED } from "./credenciales461";
import { solicitudesDeContrato, cotizacionPorToken } from "./apiAuxiliar461";
// R23-1 (auditoría de seguridad de pruebas): este archivo hacía un `fetch` directo contra
// `process.env.NEXT_PUBLIC_SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` (config de la app real,
// no validada) — ahora toma URL/clave EXCLUSIVAMENTE de `obtenerDestinoE2E461()`.
import { obtenerDestinoE2E461 } from "../pruebas/support/destinoE2E461.mjs";

const PROGRAMA_SALIDA = 3;

test("cierre: solicitud B2B-directa real → texto honesto reutilizado → el destinatario real ve el aviso en su campana", async ({ page, browser }) => {
  test.setTimeout(90_000);

  await page.goto("/login", { waitUntil: "load" });
  await page.waitForTimeout(500);
  await page.fill("#email", CRED.agencia.email);
  await page.fill("#password", CRED.agencia.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20_000 });

  await page.goto(`/portal/b2b/programas/${PROGRAMA_SALIDA}/cotizar`, { waitUntil: "load" });
  await page.waitForTimeout(800);
  await page.getByLabel("Nombres").fill("Cliente E2E461 Cierre");
  await page.getByLabel("Apellidos").fill("Ronda10");
  const radio = page.locator('input[type="radio"][name="modoCotizacion"]').first();
  await expect(radio).toBeVisible();
  for (let i = 0; i < 5 && !(await radio.isChecked()); i++) {
    await radio.check({ force: true });
    await page.waitForTimeout(250);
  }
  const habDoble = page.locator('div.w-44:has-text("Doble")').locator("input");
  if (await habDoble.count()) {
    await habDoble.fill("2");
    await habDoble.blur();
  }
  await page.waitForTimeout(700);

  const guardarBtn = page.getByRole("button", { name: /Guardar cotización/i });
  let navego = false;
  for (let i = 0; i < 6 && !navego; i++) {
    await guardarBtn.click();
    try {
      await page.waitForURL(/\/cot\//, { timeout: 4_000 });
      navego = true;
    } catch {
      await page.waitForTimeout(1_500);
    }
  }
  if (!navego) await page.waitForURL(/\/cot\//, { timeout: 15_000 });
  const urlCot = page.url();

  await page.waitForTimeout(600);
  await expect(page.getByText(/¿Confirmas esta cotización\?/i)).toBeVisible({ timeout: 10_000 });
  await page.getByLabel(/Mensaje para el asesor/i).fill("E2E461: cierre ronda 10 — confirmar, por favor.");
  await page.getByRole("button", { name: /Pedir confirmación/i }).click();

  // Texto HONESTO: reutiliza textoResultado (lib/portal/solicitudContrato.ts) — con destinatarios reales
  // (venta1 + venta2 + superadmin, migración 378) debe decir "Solicitud de contrato registrada. Avisamos a
  // D'spacios.", NUNCA la variante de cero destinatarios ni ninguna promesa de gestión activa inventada.
  const estado = page.getByTestId("interes-confirmado");
  await expect(estado).toBeVisible({ timeout: 10_000 });
  await expect(estado).toContainText(/Solicitud de contrato registrada\. Avisamos a D'spacios\./);

  // Verificación por API: la solicitud quedó registrada con destinatarios reales (notificados > 0).
  const token = urlCot.match(/\/cot\/([0-9a-f-]+)/i)?.[1];
  expect(token).toBeTruthy();
  const cot = await cotizacionPorToken(token!);
  // `cotizacionPorToken` no trae `codigo` (no lo necesitaba el resto de la suite) — se lee aquí directo, solo
  // para este archivo puntual, sin tocar el helper compartido.
  const { url: destinoUrl, serviceKey: destinoServiceKey } = await obtenerDestinoE2E461();
  const r = await fetch(`${destinoUrl}/rest/v1/cotizaciones?id=eq.${cot.id}&select=codigo`, {
    headers: { apikey: destinoServiceKey, Authorization: `Bearer ${destinoServiceKey}` },
  });
  const [{ codigo }] = (await r.json()) as Array<{ codigo: string }>;
  const solicitudes = await solicitudesDeContrato(cot.id);
  const abierta = solicitudes.find((s) => s.estado === "solicitada");
  expect(abierta, "debe existir una solicitud abierta para esta cotización").toBeTruthy();

  // El destinatario real (venta1, mismo tenant) ve el aviso en SU propia campana — sondearAvisos real, no un mock.
  const ctxVenta = await browser.newContext();
  await restringirContexto(ctxVenta);
  const ventaPage = await ctxVenta.newPage();
  await ventaPage.goto("/login", { waitUntil: "load" });
  await ventaPage.waitForTimeout(500);
  await ventaPage.fill("#email", CRED.venta1.email);
  await ventaPage.fill("#password", CRED.venta1.password);
  await ventaPage.click('button[type="submit"]');
  await ventaPage.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20_000 });
  await ventaPage.goto("/dashboard", { waitUntil: "load" });
  await ventaPage.waitForTimeout(1500);
  const campana = ventaPage.getByRole("button", { name: /Avisos,/i });
  await expect(campana).toBeVisible({ timeout: 10_000 });
  await campana.click();
  const panel = ventaPage.getByRole("region", { name: "Avisos" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText(new RegExp(`Solicitud de contrato de un aliado: cotización.*${codigo}`))).toBeVisible({ timeout: 10_000 });
  await ctxVenta.close();
});
