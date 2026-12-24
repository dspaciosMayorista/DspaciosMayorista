// #461 (corrección Codex, dic-2026 — ronda 4) — Verificación local REAL contra Chrome del sistema y el entorno desechable
// `dspacios461disposable` (migrado hasta la 376, con las cuentas sintéticas preservadas agencia.e2e461 / freelance.e2e461 / staff.e2e461).
// Build final de producción (`npm run build && npm run start -p 3100`), BUILD_ID en el manifiesto de evidencia aparte.
// Credenciales en `.env.e2e461` (gitignorado) vía `credenciales461.ts` — nunca quemadas en este archivo revisable.
import { test, expect, restringirContexto } from "./fixturesE2E461";
import type { Page, Locator } from "@playwright/test";
import { CRED } from "./credenciales461";
import { cotizacionPorToken, usuarioPorEmail, solicitudesDeContrato, interesesAnonimos, leerDesglose } from "./apiAuxiliar461";

const PROGRAMA_SALIDA = 3; // E2E461 Programa Prueba — salida + pvp_proveedor, publicado, aliado dueño = agencia (id 7)
const PROGRAMA_FEE = 6; // E2E461 Programa Codex Repro — salida + pvp_proveedor + asistencia_medica_dia + pct_fee_tarjeta, para la paridad financiera

async function login(page: Page, cred: { email: string; password: string }) {
  await page.goto("/login", { waitUntil: "load" });
  await page.waitForTimeout(500); // hidratación
  await page.fill("#email", cred.email);
  await page.fill("#password", cred.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20_000 });
  await page.waitForTimeout(400);
}

/** Radio nativo controlado por React: espera la hidratación y reintenta hasta que quede REALMENTE marcado (no solo el valor del DOM antes de que React lo revierta). */
async function marcarRadio(radio: Locator) {
  await expect(radio).toBeVisible();
  for (let i = 0; i < 5; i++) {
    await radio.check({ force: true });
    await radio.page().waitForTimeout(250);
    if (await radio.isChecked()) return;
  }
  throw new Error("el radio no quedó marcado tras varios intentos (¿hidratación lenta?)");
}

async function irYEsperarHidratacion(page: Page, url: string) {
  await page.goto(url, { waitUntil: "load" });
  await page.waitForTimeout(800);
}

test.describe("item 1/2 (ronda 1) preservados — botón, deduplicación", () => {
  test("ally viewing the public program page sees ONE primary action (Cotizar), not a duplicate Reservar, and the CTA is legible", async ({ page }) => {
    test.setTimeout(60_000);
    await login(page, CRED.agencia);
    await irYEsperarHidratacion(page, `/tarifario/programa/${PROGRAMA_SALIDA}`);
    await expect(page.locator('[data-testid="enlace-cotizar-programa"]')).toBeVisible();
    await expect(page.getByRole("link", { name: /Reservar este programa/i })).toHaveCount(0);
    const cta = page.locator('[data-testid="enlace-cotizar-programa"]');
    const styles = await cta.evaluate((el) => {
      const s = getComputedStyle(el as HTMLElement);
      return { color: s.color, backgroundColor: s.backgroundColor };
    });
    expect(styles.color).not.toBe(styles.backgroundColor);
    await expect(page.getByRole("link", { name: /Ver tu comisión B2B/i })).toBeVisible();
  });
});

test.describe("item 2 (ronda 2/3) — vista previa reutiliza el flujo real y preserva la selección", () => {
  test("preview button is legible (computed colors differ) and leads into the real quotation with the SAME selection", async ({ page }) => {
    test.setTimeout(60_000);
    await login(page, CRED.agencia);
    await irYEsperarHidratacion(page, `/portal/b2b/programas/${PROGRAMA_SALIDA}`);
    await marcarRadio(page.locator('input[type="radio"][name="modoCotizacion"]').first());
    const habDoble = page.locator('div.w-44:has-text("Doble")').locator("input");
    await habDoble.fill("2");
    await habDoble.blur();
    await page.waitForTimeout(900); // debounce del cálculo en vivo (400ms + margen)
    const continuar = page.locator('[data-testid="continuar-cotizar-con-seleccion"]');
    await expect(continuar).toBeVisible();
    const estilos = await continuar.evaluate((el) => {
      const s = getComputedStyle(el as HTMLElement);
      return { color: s.color, backgroundColor: s.backgroundColor };
    });
    expect(estilos.color.replace(/\s/g, "")).not.toBe(estilos.backgroundColor.replace(/\s/g, ""));
    const href = await continuar.getAttribute("href");
    expect(href).toMatch(/hab_doble=2/);
    await continuar.click();
    await page.waitForURL(/\/portal\/b2b\/programas\/\d+\/cotizar/);
    await page.waitForTimeout(800);
    const habDoble2 = page.locator('div.w-44:has-text("Doble")').locator("input");
    await expect(habDoble2).toHaveValue("2");
  });
});

test.describe("item 1 (ronda 2) — el aliado NUNCA ve base/ganancia internas en su propia vista previa", () => {
  test("ally preview never renders 'Base comisionable' nor a raw total 'ganancia' figure", async ({ page }) => {
    test.setTimeout(60_000);
    await login(page, CRED.agencia);
    await irYEsperarHidratacion(page, `/portal/b2b/programas/${PROGRAMA_SALIDA}`);
    await marcarRadio(page.locator('input[type="radio"][name="modoCotizacion"]').first());
    const habDoble = page.locator('div.w-44:has-text("Doble")').locator("input");
    await habDoble.fill("2");
    await habDoble.blur();
    await page.waitForTimeout(900); // debounce del cálculo en vivo (400ms + margen) — sin pax>0 el desglose de comisión nunca aparece
    await expect(page.locator('[data-testid="cotizacion-comision-aliado"]')).toBeVisible({ timeout: 10_000 });
    const texto = await page.locator("body").innerText();
    expect(texto).not.toMatch(/Base comisionable/i);
    expect(texto).toMatch(/Tus términos B2B/i);
  });
});

test.describe("item 1 (ronda 4) — paridad financiera vista previa vs venta asistida interna (con fee bancario + asistencia)", () => {
  test("same selection yields the IDENTICAL commission breakdown (parsed field by field) for the ally preview and for staff's assisted sale screen", async ({ page, browser }) => {
    test.setTimeout(90_000); // dos logins completos (aliado + staff) en contextos separados superan el default de 45s
    // 1) El aliado ve SU comisión en la vista previa.
    await login(page, CRED.agencia);
    await irYEsperarHidratacion(page, `/portal/b2b/programas/${PROGRAMA_FEE}`);
    await marcarRadio(page.locator('input[type="radio"][name="modoCotizacion"]').first());
    const habDobleAliado = page.locator('div.w-44:has-text("Doble")').locator("input");
    await habDobleAliado.fill("2");
    await habDobleAliado.blur();
    await page.waitForTimeout(900); // debounce del cálculo en vivo — sin pax>0 el desglose de comisión nunca aparece
    await expect(page.locator('[data-testid="cotizacion-comision-aliado"]')).toBeVisible({ timeout: 10_000 });
    // El desglose COMPLETO debe existir — si falta cualquier campo, `leerDesglose` hace fallar la prueba (nunca sustituye por texto explicativo).
    const desgloseAliado = await leerDesglose(page.locator('[data-testid="terminos-b2b-directo-previa"]'), "b2b-directo");

    // 2) El personal interno asiste la MISMA selección para la MISMA agencia.
    const ctxStaff = await browser.newContext();
    await restringirContexto(ctxStaff);
    const staffPage = await ctxStaff.newPage();
    await login(staffPage, CRED.staff);
    await irYEsperarHidratacion(staffPage, `/dashboard/reservar/programa/${PROGRAMA_FEE}`);
    await marcarRadio(staffPage.getByLabel("Agencia (B2B)", { exact: false }));
    await staffPage.waitForTimeout(400);
    const selectorAliado = staffPage.locator("#aliado-b2b");
    await expect(selectorAliado, "el selector de aliado del formulario interno debe existir para poder reproducir la MISMA selección").toBeVisible({ timeout: 10_000 });
    const opcionAliado = selectorAliado.locator("option", { hasText: "E2E461 Agencia Demo" }).first();
    const valorAliado = await opcionAliado.getAttribute("value");
    expect(valorAliado, "debe existir la opción 'E2E461 Agencia Demo' en el selector de aliado").not.toBeNull();
    await selectorAliado.selectOption(valorAliado!);
    const habDobleStaff = staffPage.locator('div.w-44:has-text("Doble")').locator("input");
    await habDobleStaff.fill("2");
    await habDobleStaff.blur();
    const grupoClienteStaff = staffPage.getByRole("group", { name: "Cliente" });
    await grupoClienteStaff.locator('div:has(> label:text-is("Nombres")) input').fill("Cliente Paridad E2E461");
    await grupoClienteStaff.locator('div:has(> label:text-is("Apellidos")) input').fill("Prueba");
    await marcarRadio(staffPage.locator('input[name="modo-compra-b2b"]').first());
    await staffPage.waitForTimeout(900);
    // El desglose INTERNO también debe existir íntegro — una comparación de paridad con un lado ausente no prueba nada.
    const desgloseInterno = await leerDesglose(staffPage.locator('[data-testid="terminos-b2b-previa"]'), "b2b");
    await ctxStaff.close();

    test.info().annotations.push({ type: "desglose-aliado-preview", description: JSON.stringify(desgloseAliado) });
    test.info().annotations.push({ type: "desglose-interno-asistido", description: JSON.stringify(desgloseInterno) });

    // Comparación EXACTA, campo por campo — un desfase en cualquiera de los 8 campos compartidos DEBE hacer fallar la prueba.
    for (const campo of Object.keys(desgloseAliado) as Array<keyof typeof desgloseAliado>) {
      expect(desgloseInterno[campo], `paridad financiera rota en "${campo}": aliado=${desgloseAliado[campo]} vs interno=${desgloseInterno[campo]}`).toBe(desgloseAliado[campo]);
    }
  });
});

test.describe("item 2 (ronda 4) — solicitud B2B-directa: mensaje persistido y notificación distinta de interés anónimo", () => {
  test("ally saves a quotation, requests confirmation with a message, and the request is verified by IDENTITY (REST + UI), never by searching a list and skipping on absence", async ({ page, browser }) => {
    test.setTimeout(90_000); // guarda + reintento de clic mientras recalcula servicios + 2 contextos extra (anónimo + staff) superan el default de 45s
    await login(page, CRED.agencia);
    await irYEsperarHidratacion(page, `/portal/b2b/programas/${PROGRAMA_SALIDA}/cotizar`);
    await page.getByLabel("Nombres").fill("Cliente E2E461");
    await page.getByLabel("Apellidos").fill("Prueba");
    await marcarRadio(page.locator('input[type="radio"][name="modoCotizacion"]').first());
    const habDobleGuardar = page.locator('div.w-44:has-text("Doble")').locator("input");
    if (await habDobleGuardar.count()) {
      await habDobleGuardar.fill("2");
      await habDobleGuardar.blur();
    }
    await page.waitForTimeout(700); // sin pax>0 la validación de guardado nunca navega a /cot/
    // La re-cotización de servicios adicionales es asíncrona (esperandoServicios); un clic mientras está en curso
    // solo deja el error "Espera: se están calculando..." sin navegar — se reintenta hasta que el guardado navega de verdad.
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

    // El MISMO aliado dueño, en la página pública compartida, ve "¿Confirmas esta cotización?" (no "¿Te interesa?").
    await page.waitForTimeout(600);
    await expect(page.getByText(/¿Confirmas esta cotización\?/i)).toBeVisible({ timeout: 10_000 });
    await page.getByLabel(/Mensaje para el asesor/i).fill("E2E461: confirmar antes del viernes, por favor.");
    await page.getByRole("button", { name: /Pedir confirmación/i }).click();
    await expect(page.getByTestId("interes-confirmado")).toContainText(/confirme y convierta/i, { timeout: 10_000 });

    // Un visitante ANÓNIMO en el MISMO enlace ve el copy de interés genérico, no el de confirmación B2B.
    const ctxAnon = await browser.newContext();
    await restringirContexto(ctxAnon);
    const anonPage = await ctxAnon.newPage();
    await anonPage.goto(urlCot, { waitUntil: "load" });
    await anonPage.waitForTimeout(600);
    await expect(anonPage.getByText(/¿Te interesa esta cotización\?/i)).toBeVisible({ timeout: 10_000 });
    await expect(anonPage.getByText(/¿Confirmas esta cotización\?/i)).toHaveCount(0);
    await ctxAnon.close();

    // Resuelve la IDENTIDAD exacta de la cotización recién creada por su share_token (el token de `urlCot`), nunca
    // por búsqueda en una lista — si la cotización no existe en la base, esto FALLA inmediatamente (no hay rama de omisión).
    const token = urlCot.match(/\/cot\/([0-9a-f-]+)/i)?.[1];
    expect(token, `la URL guardada "${urlCot}" debe traer un share_token /cot/<uuid>`).toBeTruthy();
    const cot = await cotizacionPorToken(token!);
    const agenciaUsr = await usuarioPorEmail(CRED.agencia.email);

    // Verificación por API (autoritativa, independiente de la UI): la solicitud B2B-directa existe, tiene el mensaje
    // exacto, el solicitante es REALMENTE el aliado dueño (no otro), y está clasificada/abierta — y NO hay, en
    // paralelo, ningún interés anónimo para la MISMA cotización (demostraría que el flujo cayó al camino equivocado).
    const solicitudes = await solicitudesDeContrato(cot.id);
    const abiertas = solicitudes.filter((s) => s.estado === "solicitada");
    expect(abiertas.length, `se esperaba exactamente 1 solicitud B2B-directa ABIERTA para la cotización ${cot.id}, había ${abiertas.length}`).toBe(1);
    expect(abiertas[0].mensaje).toBe("E2E461: confirmar antes del viernes, por favor.");
    expect(abiertas[0].solicitante_id, "el solicitante registrado debe ser el aliado dueño de la cotización, no otro usuario").toBe(agenciaUsr.id);
    // `cotizaciones.aliado_id` (columna) queda NULL en este flujo — el aliado dueño real vive en `payload.b2bAsistido.aliado_id`
    // (confirmado contra la BD real), que es el mismo `usuarios.aliado_id` del solicitante. La solicitud debe heredarlo.
    expect(abiertas[0].aliado_id, "la solicitud debe quedar clasificada bajo el aliado dueño (nunca anónima/sin aliado)").toBe(agenciaUsr.aliado_id);

    const intereses = await interesesAnonimos(cot.id);
    expect(intereses.length, `NO debe existir ningún interés anónimo en paralelo para la cotización ${cot.id} (se encontraron ${intereses.length}) — confundiría la solicitud B2B-directa identificada con un visitante anónimo`).toBe(0);

    // El personal interno abre la cotización por su IDENTIDAD exacta (id numérico ya resuelto), nunca buscándola en una lista.
    const ctxStaff = await browser.newContext();
    await restringirContexto(ctxStaff);
    const staffPage = await ctxStaff.newPage();
    await login(staffPage, CRED.staff);
    await irYEsperarHidratacion(staffPage, `/dashboard/cotizaciones/${cot.id}`);
    await expect(staffPage.locator('[data-testid="solicitud-b2b-directa"]'), `la cotización ${cot.id} DEBE mostrar la solicitud B2B-directa en su ficha interna`).toBeVisible({ timeout: 10_000 });
    await expect(staffPage.locator('[data-testid="solicitud-b2b-directa-mensaje"]')).toContainText(/confirmar antes del viernes/i);
    await expect(staffPage.locator('[data-testid="interes-cotizacion"]'), "la ficha interna no debe mostrar el bloque de 'interés anónimo' para una solicitud B2B-directa identificada").toHaveCount(0);
    await ctxStaff.close();
  });
});
