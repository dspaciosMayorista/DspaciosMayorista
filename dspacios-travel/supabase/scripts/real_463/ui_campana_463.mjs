// PR #463 · 385 — RECORRIDO REAL en un navegador (Edge, Playwright) sobre la app COMPILADA + pila local (GoTrue, PostgREST, Storage real, Mailpit): rechazo interno → campana del aliado correcto →
// no leído → clic → rechazo y motivo visibles → leído. Aislamiento, correo habilitado/deshabilitado, móvil y peticiones. Datos sintéticos; el correo solo llega a Mailpit local.
// Uso: node ui_campana_463.mjs <cfg dir> <pg container> <db> <carpeta de salida> <con-correo|sin-correo>
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [cfgDir, CT, DB, SALIDA, MODO] = process.argv.slice(2);
if (!SALIDA || !["con-correo", "sin-correo"].includes(MODO ?? "")) throw new Error("Uso: node ui_campana_463.mjs <cfg dir> <ct> <db> <salida> <con-correo|sin-correo>");
fs.mkdirSync(SALIDA, { recursive: true });
const cfg = JSON.parse(fs.readFileSync(`${cfgDir}/config.json`, "utf8")); const usuarios = JSON.parse(fs.readFileSync(`${cfgDir}/usuarios.json`, "utf8"));
const APP = `http://localhost:${cfg.puertos.app}`, MAIL = `http://127.0.0.1:${cfg.puertos.correo}`;
const sql = (q) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8" }).trim();
const pdf = (m) => Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from(`1 0 obj << /Type /Catalog >> endobj\n% soporte sintetico ${m} ${"x".repeat(200)}\n%%EOF\n`)]);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const resultados = []; const peticiones = {};
const verificar = (id, d, ok, det = "") => { resultados.push({ id, descripcion: d, ok: !!ok, detalle: String(det).slice(0, 300) }); console.log(`${ok ? "OK    " : "FALLÓ "} ${id} · ${d}${ok ? "" : `\n   ${String(det).slice(0, 300)}`}`); };
const EMAIL = { A: "agencia463@example.test", B: "otra463@example.test", INT: "gerencia463@example.test" };
const idDe = (e) => usuarios.ids[e];

const browser = await chromium.launch({ channel: "msedge", headless: true });
const CTX = { escritorio: { viewport: { width: 1366, height: 900 } }, movil: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1" } };
async function sesion(perfil, quien) {
  const ctx = await browser.newContext({ ...CTX[perfil] }); const page = await ctx.newPage(); page.setDefaultTimeout(30000); page.on("dialog", (d) => d.accept());
  await page.goto(`${APP}/login`);
  await page.getByRole("tab", { name: quien === "INT" ? /Portal Admin/ : /Portal B2B Agencias/ }).click();
  await page.locator("#email").fill(EMAIL[quien]); await page.locator("#password").fill(usuarios.clave);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
  return { ctx, page };
}
const campana = (page) => page.locator('button[aria-label^="Avisos"]:visible').first();
const etiqueta = async (page) => (await campana(page).getAttribute("aria-label")) ?? "";
async function contando(nombre, page, fn) {
  const log = []; const f = (r) => { if (["document", "fetch", "xhr"].includes(r.resourceType())) log.push(`${r.method()} ${new URL(r.url()).pathname}`); };
  page.on("request", f); const t0 = Date.now();
  try { return await fn(); } finally { page.off("request", f); peticiones[nombre] = { total: log.length, ms: Date.now() - t0, detalle: log }; }
}
async function esperarEtiqueta(page, re, ms = 50000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (re.test(await etiqueta(page))) return Date.now() - t0; await dormir(1000); } return -1; }
const foto = (page, n) => page.screenshot({ path: path.join(SALIDA, `${MODO}-${n}.png`), fullPage: false });
async function desborde(page, nombre) { const d = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })); verificar(`${nombre}:sin-desborde`, d.sw <= d.cw + 1, `scrollWidth=${d.sw} clientWidth=${d.cw}`); }
async function subir(page, num, marca) {
  await page.goto(`${APP}/portal/b2b/cartera?vista=soportes`);
  const t = page.locator("article").filter({ hasText: num }).first(); await t.waitFor();
  await t.locator('input[type="file"][tabindex="-1"]').setInputFiles({ name: `comprobante-${marca}.pdf`, mimeType: "application/pdf", buffer: pdf(marca) });
  await t.getByText(`comprobante-${marca}.pdf`).waitFor();
}
async function rechazarInterno(page, num, archivo, motivo) {
  await page.goto(`${APP}/dashboard/contratos/${num}?tab=cartera`);
  const fila = page.locator("li").filter({ hasText: archivo }).first();
  await fila.getByRole("button", { name: /Rechazar/ }).click();
  await page.locator('textarea[id^="motivo-"]').fill(motivo);
  await page.getByRole("button", { name: /Confirmar rechazo/ }).click();
  await page.getByText(/Soporte rechazado\./).waitFor({ timeout: 45000 });
}
const avisosDe = (uid, num = null) => sql(`select tipo || '|' || numero_contrato || '|' || (leido_en is not null) || '|' || (archivado_en is not null) from public.avisos where usuario_id = '${uid}' and tipo = 'soporte_pago_rechazado' ${num ? `and numero_contrato = '${num}'` : ""} order by id`).split("\n").filter(Boolean);
const correosRechazo = async () => ((await (await fetch(`${MAIL}/api/v1/messages`)).json()).messages ?? []).filter((m) => /Soporte de pago rechazado/.test(m.Subject)).length;

try {
  const a = await sesion("escritorio", "A"), b = await sesion("escritorio", "B"), interno = await sesion("escritorio", "INT");
  const correosAntes = await correosRechazo();
  if (MODO === "con-correo") {
    // ───────────── escritorio: recorrido completo ─────────────
    await subir(a.page, "9611", "A1"); await subir(b.page, "9612", "B1");
    await a.page.goto(`${APP}/portal/b2b`); await b.page.goto(`${APP}/portal/b2b`);
    verificar("C0", "antes del rechazo la campana de cada aliado está sin pendientes", /sin pendientes/.test(await etiqueta(a.page)) && /sin pendientes/.test(await etiqueta(b.page)), `${await etiqueta(a.page)} | ${await etiqueta(b.page)}`);
    let esperaMs = -1;
    await contando("escritorio:aliado-A-desde-el-rechazo-hasta-ver-la-campana", a.page, async () => {
      await rechazarInterno(interno.page, "DTM-9611", "comprobante-A1.pdf", "El comprobante no corresponde a este contrato.");
      esperaMs = await esperarEtiqueta(a.page, /1 sin leer/);   // SIN recargar: lo recoge el sondeo de siempre (30 s)
    });
    verificar("C1", "la campana del aliado dueño muestra 1 no leída SIN recargar (sondeo existente de 30 s)", esperaMs >= 0, `espera=${esperaMs} ms · ${await etiqueta(a.page)}`);
    verificar("C1b", "la campana de OTRO aliado (otra ficha) sigue sin pendientes y no ve el rechazo", /sin pendientes/.test(await etiqueta(b.page)) || (await esperarEtiqueta(b.page, /sin pendientes/, 1000)) >= 0, await etiqueta(b.page));
    verificar("C1d", "base: UN aviso, sin leer, solo para la cuenta dueña (por id); ninguno para la otra ficha", JSON.stringify(avisosDe(idDe(EMAIL.A), "DTM-9611")) === JSON.stringify(["soporte_pago_rechazado|DTM-9611|false|false"]) && avisosDe(idDe(EMAIL.B)).length === 0 && avisosDe(idDe(EMAIL.INT)).length === 0, JSON.stringify(avisosDe(idDe(EMAIL.A))));
    await campana(a.page).click();
    const panel = a.page.locator('div[role="region"][aria-label="Avisos"]');
    const item = panel.getByRole("link", { name: /Rechazaron tu soporte de pago del contrato DTM-9611/ });
    await item.waitFor();
    verificar("C2", "el aviso se muestra con texto útil y en negrita (no leído)", /font-semibold/.test((await item.getAttribute("class")) ?? ""), await item.innerText());
    await foto(a.page, "01-aliado-campana-no-leida");
    await item.click();
    await a.page.waitForURL(/\/portal\/b2b\/cartera\?vista=soportes#contrato-DTM-9611$/, { timeout: 20000 });
    const tarjeta = a.page.locator("#contrato-DTM-9611");
    await tarjeta.waitFor();
    const txt = await tarjeta.innerText();
    verificar("C3", "al hacer clic llega a la tarjeta de SU contrato con el rechazo y su motivo visibles", /comprobante-A1\.pdf/.test(txt) && /El comprobante no corresponde a este contrato\./.test(txt), txt.slice(0, 200));
    const visible = await tarjeta.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight; });
    verificar("C3b", "la tarjeta queda a la vista (el enlace apunta a ella)", visible, "");
    const leidoTrasClic = await esperarEtiqueta(a.page, /sin pendientes/, 20000);
    verificar("C4", "tras abrirlo la campana queda sin pendientes y la base lo marca leído (solo para esa cuenta)", leidoTrasClic >= 0 && JSON.stringify(avisosDe(idDe(EMAIL.A), "DTM-9611")) === JSON.stringify(["soporte_pago_rechazado|DTM-9611|true|false"]), `${await etiqueta(a.page)} ${JSON.stringify(avisosDe(idDe(EMAIL.A)))}`);
    await foto(a.page, "02-aliado-rechazo-visible");
    await campana(a.page).click(); verificar("C5", "sigue en la lista, ya leído (no en negrita)", !/font-semibold/.test((await a.page.locator('div[role="region"][aria-label="Avisos"]').getByRole("link", { name: /Rechazaron tu soporte de pago del contrato DTM-9611/ }).getAttribute("class")) ?? ""), "");
    await a.page.keyboard.press("Escape");
    await b.page.reload(); await campana(b.page).click();
    verificar("C6", "el otro aliado abre su campana: «Sin avisos por ahora.» (nada de la ficha ajena)", await b.page.locator('div[role="region"][aria-label="Avisos"]').getByText("Sin avisos por ahora.").isVisible(), "");
    verificar("C7", "el correo SÍ salió (a Mailpit local) y es independiente de la campana", (await correosRechazo()) > correosAntes, `correos de rechazo=${await correosRechazo()}`);
    // reposo medido: sin bucles nuevos
    await a.page.goto(`${APP}/portal/b2b`);
    await contando("escritorio:reposo-60s-aliado", a.page, async () => { await dormir(60000); });
  } else {
    // ───────────── correo DESHABILITADO + móvil ─────────────
    await subir(a.page, "9613", "A3");
    const m = await sesion("movil", "A");
    await m.page.goto(`${APP}/portal/b2b`);
    verificar("S0", "móvil: antes del rechazo la campana está sin pendientes", /sin pendientes/.test(await etiqueta(m.page)), await etiqueta(m.page));
    await rechazarInterno(interno.page, "DTM-9613", "comprobante-A3.pdf", "Falta la fecha del pago.");
    await dormir(1500);
    verificar("S1", "con el correo DESHABILITADO el rechazo se guardó, el aviso de correo quedó pendiente (sin intentos) y no salió ningún mensaje", sql(`select estado || '|' || intentos from public.soporte_rechazo_aviso where numero_contrato_al_rechazar = 'DTM-9613'`) === "pendiente|0" && (await correosRechazo()) === correosAntes, `${sql(`select estado || '|' || intentos from public.soporte_rechazo_aviso where numero_contrato_al_rechazar = 'DTM-9613'`)} correos ${correosAntes}→${await correosRechazo()}`);
    verificar("S2", "…y la campana igualmente avisó: 1 aviso sin leer SOLO para la cuenta dueña", JSON.stringify(avisosDe(idDe(EMAIL.A))).includes("soporte_pago_rechazado|DTM-9613|false|false") && avisosDe(idDe(EMAIL.B)).length === 0, JSON.stringify(avisosDe(idDe(EMAIL.A))));
    const espera = await esperarEtiqueta(m.page, /1 sin leer/);
    verificar("S3", "móvil: la campana pasa a 1 sin leer (sondeo existente)", espera >= 0, `${await etiqueta(m.page)} (${espera} ms)`);
    await campana(m.page).click();
    const panel = m.page.locator('div[role="region"][aria-label="Avisos"]');
    await panel.waitFor();
    const caja = await panel.boundingBox();
    verificar("S4", "móvil: el panel de avisos cabe en la pantalla (390 px) y se lee el aviso", !!caja && caja.x >= 0 && caja.x + caja.width <= 390 + 1 && await panel.getByRole("link", { name: /Rechazaron tu soporte de pago del contrato DTM-9613/ }).isVisible(), JSON.stringify(caja));
    await desborde(m.page, "movil:campana-abierta"); await foto(m.page, "03-movil-campana-abierta");
    await panel.getByRole("link", { name: /Rechazaron tu soporte de pago del contrato DTM-9613/ }).click();
    await m.page.waitForURL(/#contrato-DTM-9613$/, { timeout: 20000 });
    const tarj = m.page.locator("#contrato-DTM-9613"); await tarj.waitFor();
    verificar("S5", "móvil: al abrirlo aparece el rechazo y su motivo", /Falta la fecha del pago\./.test(await tarj.innerText()), (await tarj.innerText()).slice(0, 160));
    await desborde(m.page, "movil:rechazo-visible"); await foto(m.page, "04-movil-rechazo-visible");
    verificar("S6", "móvil: queda leído", (await esperarEtiqueta(m.page, /sin pendientes/, 20000)) >= 0, await etiqueta(m.page));
    // reintento posterior del correo (habilitado) no duplica la campana: aquí el correo sigue apagado → solo se comprueba que nada se duplica con un segundo rechazo imposible
    const antes = avisosDe(idDe(EMAIL.A)).length;
    verificar("S7", "no hay avisos duplicados por el mismo soporte", Number(sql(`select count(*) from (select usuario_id, soporte_id from public.avisos where tipo = 'soporte_pago_rechazado' group by 1, 2 having count(*) > 1) d`)) === 0 && antes >= 1, `avisos de A=${antes}`);
  }
} finally { await browser.close(); }
const fallidos = resultados.filter((r) => !r.ok);
fs.writeFileSync(path.join(SALIDA, `ui_campana_463_${MODO}.json`), JSON.stringify({ modo: MODO, total: resultados.length, ok: resultados.length - fallidos.length, fallidos: fallidos.map((f) => f.id), resultados, peticiones }, null, 2));
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} verificaciones OK`);
process.exit(fallidos.length ? 1 : 0);
