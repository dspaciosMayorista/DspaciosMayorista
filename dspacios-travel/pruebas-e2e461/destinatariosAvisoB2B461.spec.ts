// #461 (corrección Codex, dic-2026 — ronda 7) — Prueba E2E REAL (Chrome, build de producción, entorno desechable):
// un destinatario elegible real (venta1, rol venta del mismo tenant) ve el aviso `solicitud_contrato` a través de
// su propio `sondearAvisos` (la campana del dashboard, /lib/avisos/actions.ts), y un usuario de OTRO tenant
// (venta.minorista) NO lo ve — demuestra el aislamiento de tenant de punta a punta, no solo a nivel de RPC/REST.
import { test, expect, restringirContexto } from "./fixturesE2E461";
import type { Page } from "@playwright/test";
import { CRED } from "./credenciales461";
// R23-1 (auditoría de seguridad de pruebas): este archivo usaba el cliente `request` de Playwright
// directamente contra una URL fija y `process.env.SUPABASE_SERVICE_ROLE_KEY` — un transporte que
// bypaseaba por completo la protección de apiAuxiliar461.ts. Ahora toma URL/clave EXCLUSIVAMENTE de
// `obtenerDestinoE2E461()` (lista de permitidos exacta + verificación de identidad en vivo).
import { obtenerDestinoE2E461 } from "../pruebas/support/destinoE2E461.mjs";
import { SIN_REDIRECCION, exigirSinRedireccion } from "./exigirSinRedireccion";

async function login(page: Page, cred: { email: string; password: string }) {
  await page.goto("/login", { waitUntil: "load" });
  await page.waitForTimeout(500);
  await page.fill("#email", cred.email);
  await page.fill("#password", cred.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20_000 });
}

test("el destinatario real (venta, mismo tenant) ve el aviso de solicitud_contrato en su propia campana; un venta de OTRO tenant no lo ve", async ({ page, browser, request }) => {
  test.setTimeout(60_000);
  const { url: base, serviceKey: srk } = await obtenerDestinoE2E461();
  const headers = { apikey: srk, Authorization: `Bearer ${srk}`, "Content-Type": "application/json" };

  // 1) Identidad real del aliado dueño (agencia.e2e461) y una cotización de prueba propia (no toca las de programas 3/6).
  const rAgencia = exigirSinRedireccion(
    await request.get(`${base}/rest/v1/usuarios?email=eq.agencia.e2e461@dspacios.test&select=id,aliado_id`, { headers, ...SIN_REDIRECCION }),
    "GET usuarios (agencia)",
  );
  const [agencia] = await rAgencia.json();

  const rCot = exigirSinRedireccion(
    await request.post(`${base}/rest/v1/cotizaciones`, {
      headers: { ...headers, Prefer: "return=representation" },
      data: {
        tipo: "programa", tenant: "mayorista", estado: "abierta", vigencia_hasta: "2099-01-01", fecha_salida: "2099-01-01",
        precio_venta: 1_000_000, moneda: "COP", pax: 2, creado_por: "agencia.e2e461@dspacios.test",
        payload: { b2bAsistido: { aliado_id: agencia.aliado_id, origen: "aliado_directo", modo_compra: "comisionable", comision: 80_000, total_exigible: 1_000_000 } },
      },
      ...SIN_REDIRECCION,
    }),
    "POST cotizaciones",
  );
  const [cot] = await rCot.json();

  try {
    // 2) Solicitar contrato (2 argumentos, la llamada legacy) — crea el aviso para venta1/venta2/superadmin.
    const rSolic = exigirSinRedireccion(
      await request.post(`${base}/rest/v1/rpc/solicitar_contrato_cotizacion`, { headers, data: { p_cotizacion_id: cot.id, p_actor: agencia.id }, ...SIN_REDIRECCION }),
      "POST rpc/solicitar_contrato_cotizacion",
    );
    const solic = await rSolic.json();
    expect(solic.estado).toBe("solicitada");
    expect(solic.notificados).toBe(3);

    // 3) venta1 (destinatario real) abre su propio dashboard y ve el aviso en SU campana.
    await login(page, CRED.venta1);
    await page.goto("/dashboard", { waitUntil: "load" });
    await page.waitForTimeout(1500); // sondeo inicial de la campana al montar
    const campana = page.getByRole("button", { name: /Avisos,/i });
    await expect(campana).toBeVisible({ timeout: 10_000 });
    await campana.click();
    const panel = page.getByRole("region", { name: "Avisos" });
    await expect(panel).toBeVisible();
    await expect(panel.getByText(new RegExp(`Solicitud de contrato de un aliado: cotización.*${cot.codigo}`))).toBeVisible({ timeout: 10_000 });

    // 4) Un venta de OTRO tenant (minorista) NUNCA debe ver este aviso — aislamiento de tenant de punta a punta.
    // Credencial desde el loader de entorno (credenciales461.ts) — nunca una contraseña literal aquí.
    const ctxOtroTenant = await browser.newContext();
    await restringirContexto(ctxOtroTenant);
    const otraPage = await ctxOtroTenant.newPage();
    await login(otraPage, CRED.ventaMinorista);
    await otraPage.goto("/dashboard", { waitUntil: "load" });
    await otraPage.waitForTimeout(1500);
    // La campana y el panel DEBEN existir para este usuario real (un venta activo) — sin rama opcional: si no
    // aparecen, la prueba falla en vez de "pasar" sin haber comprobado nada.
    const campanaOtro = otraPage.getByRole("button", { name: /Avisos,/i });
    await expect(campanaOtro, "la campana de avisos debe existir para venta.minorista — sin ella la prueba no comprueba nada").toBeVisible({ timeout: 10_000 });
    await campanaOtro.click();
    const panelOtro = otraPage.getByRole("region", { name: "Avisos" });
    await expect(panelOtro, "el panel de avisos debe abrirse para venta.minorista").toBeVisible({ timeout: 10_000 });
    await expect(panelOtro.getByText(new RegExp(cot.codigo)), "el aviso de la cotización de OTRO tenant nunca debe aparecer en este panel").toHaveCount(0);
    await ctxOtroTenant.close();
  } finally {
    exigirSinRedireccion(await request.delete(`${base}/rest/v1/cotizaciones?id=eq.${cot.id}`, { headers, ...SIN_REDIRECCION }), "DELETE cotizaciones (limpieza)");
  }
});
