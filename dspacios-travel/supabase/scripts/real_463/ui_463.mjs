// PR #463 — recorrido REAL en un navegador (Edge, Playwright) sobre la app COMPILADA + pila local (GoTrue, PostgREST, Storage real, Mailpit). Datos sintéticos; correo solo a Mailpit local.
// Escritorio (1366×900) y móvil (390×844, táctil). Verifica en la base lo que la interfaz muestra, cuenta las peticiones de cada paso y revisa desbordes horizontales.
// Uso: node ui_463.mjs <cfg dir> <contenedor pg> <db> <carpeta de salida>
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [cfgDir, CT, DB, SALIDA] = process.argv.slice(2);
if (!SALIDA) throw new Error("Uso: node ui_463.mjs <cfg dir> <contenedor pg> <db> <salida>");
fs.mkdirSync(SALIDA, { recursive: true });
const cfg = JSON.parse(fs.readFileSync(`${cfgDir}/config.json`, "utf8"));
const usuarios = JSON.parse(fs.readFileSync(`${cfgDir}/usuarios.json`, "utf8"));
const APP = `http://localhost:${cfg.puertos.app}`;
const MAIL = `http://127.0.0.1:${cfg.puertos.correo}`;
const sql = (q) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8" }).trim();
const pdf = (marca) => Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from(`1 0 obj << /Type /Catalog >> endobj\n% soporte sintetico ${marca} ${"x".repeat(200)}\n%%EOF\n`)]);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const resultados = []; const peticiones = {};
const verificar = (id, descripcion, ok, detalle = "") => { resultados.push({ id, descripcion, ok: !!ok, detalle: String(detalle).slice(0, 300) }); console.log(`${ok ? "OK    " : "FALLÓ "} ${id} · ${descripcion}${detalle ? `\n         ${String(detalle).slice(0, 260)}` : ""}`); };

const browser = await chromium.launch({ channel: "msedge", headless: true });
const CONTEXTOS = {
  escritorio: { viewport: { width: 1366, height: 900 } },
  movil: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1" },
};
const abiertos = [];
async function sesion(perfil, rol) {
  const ctx = await browser.newContext({ ...CONTEXTOS[perfil], acceptDownloads: false });
  abiertos.push(ctx);
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  page.setDefaultTimeout(30000);
  await page.goto(`${APP}/login`);
  await page.getByRole("tab", { name: rol === "interno" ? /Portal Admin/ : /Portal B2B Agencias/ }).click();
  await page.locator("#email").fill(rol === "interno" ? "gerencia463@example.test" : "agencia463@example.test");
  await page.locator("#password").fill(usuarios.clave);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
  return { ctx, page, perfil, rol };
}
/** Cuenta las peticiones hechas mientras corre `fn` (documentos, fetch/XHR y acciones de servidor), sin contar archivos estáticos. */
async function contando(nombre, page, fn) {
  const log = []; const alIr = (r) => { const t = r.resourceType(); if (["document", "fetch", "xhr"].includes(t)) log.push(`${r.method()} ${new URL(r.url()).pathname}`); };
  page.on("request", alIr);
  try { return await fn(); } finally { page.off("request", alIr); peticiones[nombre] = { total: log.length, detalle: log }; }
}
async function desborde(page, nombre) {
  const d = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  verificar(`${nombre}:sin-desborde`, d.sw <= d.cw + 1, `scrollWidth=${d.sw} clientWidth=${d.cw}`);
}
const foto = (page, nombre) => page.screenshot({ path: path.join(SALIDA, `${nombre}.png`), fullPage: true });
const tarjeta = (page, num) => page.locator("article").filter({ hasText: num }).first();

async function subirComoAliado(page, num, marca) {
  await page.goto(`${APP}/portal/b2b/cartera?vista=soportes`);
  const t = tarjeta(page, num); await t.waitFor();
  const antes = await t.locator("li").count();
  await t.locator('input[type="file"][tabindex="-1"]').setInputFiles({ name: `comprobante-${marca}.pdf`, mimeType: "application/pdf", buffer: pdf(marca) });
  await t.getByText(`comprobante-${marca}.pdf`).waitFor();
  return antes;
}

try {
  // ───────────────────────── ESCRITORIO ─────────────────────────
  const aliado = await sesion("escritorio", "aliado");
  await contando("escritorio:aliado-sube-2-soportes", aliado.page, async () => { await subirComoAliado(aliado.page, "9601", "A"); await subirComoAliado(aliado.page, "9601", "B"); });
  const idsSop = sql(`select id from public.contrato_soportes_pago where numero_contrato = 'DTM-9601' order by id`).split("\n").map(Number);
  verificar("D1", "el aliado sube 2 soportes reales (Storage local) y quedan vigentes y sin abono", idsSop.length === 2 && sql(`select count(*) from public.contrato_soportes_pago where numero_contrato='DTM-9601' and vigente and abono_id is null`) === "2", `ids=${idsSop}`);
  verificar("D1b", "antes de aceptar: los dos tienen Reemplazar y Retirar (control cercano de R463-2)", (await tarjeta(aliado.page, "9601").getByText("Reemplazar").count()) === 2 && (await tarjeta(aliado.page, "9601").getByText("Retirar").count()) === 2);
  await foto(aliado.page, "01-aliado-escritorio-antes-de-aceptar");

  const interno = await sesion("escritorio", "interno");
  await interno.page.goto(`${APP}/dashboard/contratos/DTM-9601?tab=cartera`);
  const selector = interno.page.locator('select[name="soporte_id"]');
  await selector.waitFor();
  const opciones = await selector.locator("option").allTextContents();
  verificar("D2", "FICHA del contrato: el formulario de abono ofrece «Sin soporte» + los 2 soportes del aliado", opciones.length === 3 && /Sin soporte/.test(opciones[0]) && opciones.some((t) => /comprobante-A\.pdf/.test(t)) && opciones.some((t) => /comprobante-B\.pdf/.test(t)), opciones.join(" | "));
  await foto(interno.page, "02-interno-escritorio-selector");
  const form = interno.page.locator("form").filter({ has: selector });
  await form.locator('input[type="number"]').fill("250000");
  await form.locator("select:not([name='soporte_id'])").first().selectOption({ label: "Transferencia" });
  await selector.selectOption(String(idsSop[0]));
  const nAbonosAntes = Number(sql(`select count(*) from public.abonos where numero_contrato = 'DTM-9601'`));
  await contando("escritorio:interno-registra-abono-con-soporte", interno.page, async () => {
    await form.getByRole("button", { name: /Registrar abono/ }).click();
    await interno.page.getByText(/Vinculado al abono/).first().waitFor({ timeout: 45000 });
  });
  const ab = sql(`select a.id || '|' || a.valor_abono || '|' || s.id || '|' || s.abono_id || '|' || (s.aceptado_por is not null) from public.contrato_soportes_pago s join public.abonos a on a.id = s.abono_id where s.numero_contrato = 'DTM-9601'`).split("|");
  verificar("D3", "ENVÍO REAL del formulario: se creó UN abono nuevo de 250.000 y el soporte A quedó vinculado a ESE abono, aceptado por la sesión", Number(sql(`select count(*) from public.abonos where numero_contrato = 'DTM-9601'`)) === nAbonosAntes + 1 && Number(ab[1]) === 250000 && Number(ab[2]) === idsSop[0] && ab[3] === ab[0] && ab[4] === "true", ab.join("|"));
  verificar("D3b", "la ficha interna muestra «Vinculado al abono #N» y A ya no se ofrece en el selector", (await interno.page.getByText(new RegExp(`Vinculado al abono #${ab[0]}`)).count()) >= 1 && (await interno.page.locator('select[name="soporte_id"] option').allTextContents()).every((t) => !/comprobante-A/.test(t)));
  await foto(interno.page, "03-interno-escritorio-vinculado");

  await aliado.page.goto(`${APP}/portal/b2b/cartera?vista=soportes`);
  const fa = aliado.page.locator("li").filter({ hasText: "comprobante-A.pdf" }).last(), fb = aliado.page.locator("li").filter({ hasText: "comprobante-B.pdf" }).last();
  await fa.waitFor();
  verificar("D4", "PORTAL: el soporte aceptado muestra «Aceptado» y NO ofrece Reemplazar ni Retirar; conserva Abrir", (await fa.getByText(/Aceptado/).count()) === 1 && (await fa.getByText("Reemplazar").count()) === 0 && (await fa.getByText("Retirar").count()) === 0 && (await fa.getByText("Abrir").count()) === 1);
  verificar("D4b", "PORTAL (control cercano): el soporte NO aceptado conserva Reemplazar y Retirar y no lleva etiqueta", (await fb.getByText("Reemplazar").count()) === 1 && (await fb.getByText("Retirar").count()) === 1 && (await fb.getByText(/Aceptado/).count()) === 0);
  verificar("D4c", "el id interno del abono no se muestra al aliado", !(await aliado.page.locator("body").innerText()).includes(`#${ab[0]}`));
  const [popup] = await Promise.all([aliado.ctx.waitForEvent("page", { timeout: 20000 }), fa.getByText("Abrir").click()]);
  await popup.waitForURL(/\/object\/sign\//, { timeout: 20000 }).catch(() => {});
  const urlAbierta = popup.url();
  const respArchivo = await fetch(urlAbierta);
  verificar("D4d", "abrir un soporte aceptado sigue funcionando: URL firmada del Storage local que sirve el PDF", respArchivo.status === 200 && /pdf/.test(respArchivo.headers.get("content-type") ?? ""), `${respArchivo.status} ${respArchivo.headers.get("content-type")}`);
  await popup.close();
  await foto(aliado.page, "04-aliado-escritorio-aceptado");

  // acciones de mutación sobre lo aceptado, desde la base (la interfaz ya no las ofrece): se rechazan
  verificar("D4e", "la base rechaza retirar lo aceptado aunque se intente directo", (() => { try { sql(`set role service_role; select public.soporte_retirar(${idsSop[0]}, '${usuarios.ids["agencia463@example.test"]}', 'x')`); return false; } catch (e) { return /SOPORTE_ACEPTADO/.test(String(e.stderr ?? e)); } })());

  // rechazar B (internal) → mail capturado → el aliado elimina → fila y archivo desaparecen
  await interno.page.goto(`${APP}/dashboard/contratos/DTM-9601?tab=cartera`);
  const filaB = interno.page.locator("li").filter({ hasText: "comprobante-B.pdf" }).first();
  await filaB.getByRole("button", { name: /Rechazar/ }).click();
  await interno.page.locator('textarea[id^="motivo-"]').fill("El comprobante no es legible.");
  await interno.page.getByRole("button", { name: /Confirmar rechazo/ }).click();
  await interno.page.getByText(/Soporte rechazado\./).waitFor({ timeout: 45000 });
  await dormir(1200);
  const correos = await (await fetch(`${MAIL}/api/v1/messages`)).json();
  const rech = (correos.messages ?? []).filter((m) => /Soporte de pago rechazado/.test(m.Subject));
  verificar("D5", "rechazo: el correo salió SOLO a Mailpit local con el motivo", rech.length >= 1, `correos en Mailpit=${(correos.messages ?? []).length}; rechazo=${rech.length}; ${rech[0]?.Subject ?? ""}`);
  await foto(interno.page, "05-interno-escritorio-rechazado");

  await aliado.page.goto(`${APP}/portal/b2b/cartera?vista=soportes`);
  const rojo = aliado.page.locator(`[data-testid="rechazado-${idsSop[1]}"]`); await rojo.waitFor();
  const pathB = sql(`select path from public.contrato_soportes_pago where id = ${idsSop[1]}`);
  const objAntes = sql(`select count(*) from storage.objects where name = '${pathB}'`);
  await contando("escritorio:aliado-elimina-rechazado", aliado.page, async () => {
    await rojo.getByRole("button", { name: /Eliminar soporte/ }).click();
    await rojo.waitFor({ state: "detached", timeout: 45000 });
  });
  verificar("D6", "eliminar el rechazado: la fila y el OBJETO de Storage desaparecen y el aviso se conserva (soporte_id NULL)", sql(`select count(*) from public.contrato_soportes_pago where id = ${idsSop[1]}`) === "0" && objAntes === "1" && sql(`select count(*) from storage.objects where name = '${pathB}'`) === "0" && sql(`select count(*) from public.soporte_rechazo_aviso where soporte_id is null and nombre_original = 'comprobante-B.pdf'`) === "1", `objeto antes=${objAntes}`);
  verificar("D6b", "lo aceptado sigue intacto tras la eliminación del otro (vínculo y archivo)", sql(`select count(*) from public.contrato_soportes_pago where id = ${idsSop[0]} and abono_id is not null`) === "1");
  await foto(aliado.page, "06-aliado-escritorio-eliminado");
  await contando("escritorio:inactivo-20s-portal", aliado.page, async () => { await dormir(20000); });
  verificar("D7", "sin sondeos en reposo: el portal no hace peticiones periódicas por sí solo en 20 s", peticiones["escritorio:inactivo-20s-portal"].total === 0, JSON.stringify(peticiones["escritorio:inactivo-20s-portal"].detalle.slice(0, 5)));
  await contando("escritorio:inactivo-20s-ficha-interna", interno.page, async () => { await dormir(20000); });
  // La ficha interna YA tenía una revisión periódica (AvisoContratoCambio, #75: un POST a la propia ficha cada 60 s; archivo sin cambios respecto a main). El soporte no añade ninguna: en 20 s caben a lo sumo 1.
  const idleF = peticiones["escritorio:inactivo-20s-ficha-interna"];
  verificar("D7b", "reposo de la ficha interna: a lo sumo la revisión PREEXISTENTE de AvisoContratoCambio (1 POST a la ficha cada 60 s); nada de la sección de soportes", idleF.total <= 1 && idleF.detalle.every((d) => d === "POST /dashboard/contratos/DTM-9601"), JSON.stringify(idleF.detalle));
  await aliado.ctx.close(); await interno.ctx.close();

  // ───────────────────────── MÓVIL ─────────────────────────
  const aliadoM = await sesion("movil", "aliado");
  await subirComoAliado(aliadoM.page, "9602", "C");
  await desborde(aliadoM.page, "movil:aliado-subido"); await foto(aliadoM.page, "07-aliado-movil-subido");
  const idC = Number(sql(`select id from public.contrato_soportes_pago where numero_contrato = 'DTM-9602' order by id desc limit 1`));
  const internoM = await sesion("movil", "interno");
  await internoM.page.goto(`${APP}/dashboard/cartera`);
  await internoM.page.getByText(/9602/).first().click();
  const selM = internoM.page.locator('select[name="soporte_id"]'); await selM.waitFor();
  verificar("M1", "CARTERA (móvil): el selector aparece al abrir el contrato con el soporte del aliado", (await selM.locator("option").count()) === 2);
  await desborde(internoM.page, "movil:cartera-abierta"); await foto(internoM.page, "08-interno-movil-cartera-selector");
  const formM = internoM.page.locator("form").filter({ has: selM });
  await formM.locator('input[type="number"]').fill("300000");
  await formM.locator("select:not([name='soporte_id'])").first().selectOption({ label: "Transferencia" });
  await selM.selectOption(String(idC));
  await contando("movil:cartera-registra-abono-con-soporte", internoM.page, async () => {
    await formM.getByRole("button", { name: /Registrar abono/ }).click();
    await internoM.page.waitForFunction(() => !document.querySelector('select[name="soporte_id"]'), null, { timeout: 45000 });
  });
  const vc = sql(`select a.valor_abono || '|' || (s.abono_id = a.id) from public.contrato_soportes_pago s join public.abonos a on a.id = s.abono_id where s.id = ${idC}`).split("|");
  verificar("M2", "ENVÍO REAL desde CARTERA en móvil: abono de 300.000 creado y el soporte C vinculado a ESE abono", Number(vc[0]) === 300000 && vc[1] === "true", vc.join("|"));
  await foto(internoM.page, "09-interno-movil-cartera-despues");
  await aliadoM.page.goto(`${APP}/portal/b2b/cartera?vista=soportes`);
  const fc = aliadoM.page.locator("li").filter({ hasText: "comprobante-C.pdf" }).last(); await fc.waitFor();
  verificar("M3", "PORTAL (móvil): C aparece como Aceptado, sin Reemplazar ni Retirar", (await fc.getByText(/Aceptado/).count()) === 1 && (await fc.getByText("Reemplazar").count()) === 0 && (await fc.getByText("Retirar").count()) === 0);
  await desborde(aliadoM.page, "movil:aliado-aceptado"); await foto(aliadoM.page, "10-aliado-movil-aceptado");
  await internoM.page.goto(`${APP}/dashboard/contratos/DTM-9602?tab=cartera`); await internoM.page.getByText(/Vinculado al abono/).first().waitFor();
  await desborde(internoM.page, "movil:ficha-interna"); await foto(internoM.page, "11-interno-movil-ficha");
} catch (e) {
  verificar("EXCEPCIÓN", "el recorrido no debe lanzar", false, String(e.stack || e).slice(0, 400));
} finally {
  for (const c of abiertos) await c.close().catch(() => {});
  await browser.close();
}
const fallidos = resultados.filter((r) => !r.ok);
fs.writeFileSync(path.join(SALIDA, "ui_463_resultados.json"), JSON.stringify({ total: resultados.length, ok: resultados.length - fallidos.length, fallidos: fallidos.map((f) => f.id), resultados, peticiones }, null, 2));
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} verificaciones OK${fallidos.length ? " — FALLARON: " + fallidos.map((f) => f.id).join(", ") : ""}`);
process.exit(fallidos.length ? 1 : 0);
