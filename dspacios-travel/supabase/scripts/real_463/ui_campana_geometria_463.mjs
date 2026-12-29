// PR #463 · panel de la campana — GEOMETRÍA en la app COMPILADA (Edge, Playwright, pila local real). Datos sintéticos; solo loopback.
// Para CADA ancho (390, 640, 768, 820, 912, 1024, 1440) y para el portal B2B y el panel interno (comparten CampanaAvisos): abre el panel y comprueba que
// sus bordes izquierdo/derecho/superior/inferior están DENTRO de la ventana, que cada control es alcanzable (visible tras desplazar el panel y no tapado),
// que el texto sigue legible, y repite al CAMBIAR el tamaño con el panel abierto. Guarda capturas para inspeccionarlas (la ausencia de desborde de la página no basta).
// Uso: node ui_campana_geometria_463.mjs <cfg dir> <pg container> <db> <carpeta de salida> <etiqueta: antes|despues>
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [cfgDir, CT, DB, SALIDA, ETQ] = process.argv.slice(2);
if (!ETQ) throw new Error("Uso: node ui_campana_geometria_463.mjs <cfg dir> <ct> <db> <salida> <etiqueta>");
fs.mkdirSync(SALIDA, { recursive: true });
const cfg = JSON.parse(fs.readFileSync(`${cfgDir}/config.json`, "utf8")); const usuarios = JSON.parse(fs.readFileSync(`${cfgDir}/usuarios.json`, "utf8"));
const APP = `http://localhost:${cfg.puertos.app}`;
const sql = (q) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8" }).trim();
const EMAIL = { A: "agencia463@example.test", INT: "gerencia463@example.test" };
const ANCHOS = [390, 640, 768, 820, 912, 1024, 1440]; const ALTO = 800;
const resultados = [];
const verificar = (id, d, ok, det = "") => { resultados.push({ id, descripcion: d, ok: !!ok, detalle: String(det).slice(0, 400) }); console.log(`${ok ? "OK    " : "FALLÓ "} ${id} · ${d}${ok ? "" : `\n   ${String(det).slice(0, 400)}`}`); };

// Avisos sintéticos para que haya lista larga (desplazamiento) en ambos paneles.
sql(`delete from public.avisos where usuario_id in ('${usuarios.ids[EMAIL.A]}', '${usuarios.ids[EMAIL.INT]}') and numero_contrato like 'DTM-96%' and soporte_id is null;
     insert into public.avisos (usuario_id, tipo, numero_contrato, creado_en)
       select '${usuarios.ids[EMAIL.A]}', 'soporte_pago_rechazado', 'DTM-96' || lpad(g::text, 2, '0'), now() - (g || ' minutes')::interval from generate_series(11, 22) g;
     insert into public.avisos (usuario_id, tipo, numero_contrato, creado_en)
       select '${usuarios.ids[EMAIL.INT]}', 'soporte_pago_nuevo', 'DTM-96' || lpad(g::text, 2, '0'), now() - (g || ' minutes')::interval from generate_series(11, 22) g;`);

const browser = await chromium.launch({ channel: "msedge", headless: true });
async function sesion(quien) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: ALTO } }); const page = await ctx.newPage(); page.setDefaultTimeout(30000);
  await page.goto(`${APP}/login`);
  await page.getByRole("tab", { name: quien === "INT" ? /Portal Admin/ : /Portal B2B Agencias/ }).click();
  await page.locator("#email").fill(EMAIL[quien]); await page.locator("#password").fill(usuarios.clave);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
  return { ctx, page };
}
const campana = (page) => page.locator('button[aria-label^="Avisos"]:visible').first();
const REGION = 'div[role="region"][aria-label="Avisos"]';
const panelDe = (page) => page.locator(`${REGION}:visible`);   // el panel que la persona VE
const regionesEnDom = (page) => page.locator(REGION).count();   // incluye uno abierto pero oculto por CSS (panel fantasma)

/** Mide el panel abierto y comprueba bordes + alcanzabilidad de cada control. Devuelve el resumen. */
async function medir(page, id, captura) {
  const panel = panelDe(page); await panel.waitFor({ state: "visible" });
  await page.waitForTimeout(150);
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const p = [...document.querySelectorAll('div[role="region"][aria-label="Avisos"]')].find((e) => e.getClientRects().length > 0);
    const bell = [...document.querySelectorAll('button[aria-label^="Avisos"]')].find((b) => b.getClientRects().length > 0);
    const cr = p.getBoundingClientRect(), br = bell.getBoundingClientRect();
    const fs = parseFloat(getComputedStyle(p.querySelector("ul a") ?? p).fontSize);
    const controles = [...p.querySelectorAll("a, button")];
    const sinAlcance = [];
    for (const c of controles) {
      c.scrollIntoView({ block: "nearest", inline: "nearest" });
      const b = c.getBoundingClientRect(); const x = b.left + b.width / 2, y = b.top + b.height / 2;
      const dentro = b.left >= 0 && b.right <= vw + 0.5 && b.top >= 0 && b.bottom <= vh + 0.5 && b.width > 0 && b.height > 0;
      const el = document.elementFromPoint(x, y); const libre = !!el && (c === el || c.contains(el) || el.contains(c) && p.contains(el));
      if (!dentro || !libre) sinAlcance.push(`${(c.textContent ?? "").trim().slice(0, 40)} [dentro=${dentro} libre=${libre} ${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}]`);
    }
    p.scrollTop = 0; p.querySelectorAll("ul").forEach((u) => { u.scrollTop = 0; });
    return {
      vw, vh, panel: { l: cr.left, r: cr.right, t: cr.top, b: cr.bottom, w: cr.width, h: cr.height }, bell: { l: br.left, r: br.right, t: br.top, b: br.bottom },
      desbordeInterno: p.scrollWidth > p.clientWidth + 1, fuente: fs, nControles: controles.length, sinAlcance,
      desbordePagina: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });
  const dentro = r.panel.l >= -0.5 && r.panel.r <= r.vw + 0.5 && r.panel.t >= -0.5 && r.panel.b <= r.vh + 0.5;
  verificar(`${id}:bordes`, `panel dentro de la ventana (L=${r.panel.l.toFixed(0)} R=${r.panel.r.toFixed(0)} de ${r.vw}; T=${r.panel.t.toFixed(0)} B=${r.panel.b.toFixed(0)} de ${r.vh}; campana x=${r.bell.l.toFixed(0)}–${r.bell.r.toFixed(0)})`, dentro, JSON.stringify(r.panel));
  verificar(`${id}:controles`, `los ${r.nControles} controles son alcanzables (visibles y no tapados)`, r.sinAlcance.length === 0, r.sinAlcance.join(" | "));
  verificar(`${id}:legible`, `texto legible (≥ 11 px, panel ≥ 256 px, sin desplazamiento horizontal interno)`, r.fuente >= 11 && r.panel.w >= 256 && !r.desbordeInterno, `fuente=${r.fuente} ancho=${r.panel.w} desbordeInterno=${r.desbordeInterno}`);
  verificar(`${id}:pagina`, "la página no gana desplazamiento horizontal", !r.desbordePagina, "");
  if (captura) await page.screenshot({ path: path.join(SALIDA, `${ETQ}-${captura}.png`) });
  return r;
}
/** Cambia el tamaño con el panel abierto. Si al cruzar el punto de corte cambia la instancia visible de la campana (dashboard: encabezado móvil ↔ barra superior), el panel de la
 *  instancia que se oculta NO debe quedar abierto e invisible en el DOM; la persona vuelve a abrirlo desde la campana visible y se mide igual. */
async function cambiarTamano(page, w, id, captura) {
  await page.setViewportSize({ width: w, height: ALTO }); await page.waitForTimeout(400);
  if ((await panelDe(page).count()) === 0) {
    const n = await regionesEnDom(page);
    verificar(`${id}:sin-panel-fantasma`, "al cruzar el punto de corte no queda un panel abierto e invisible en el DOM", n === 0, `regiones ocultas en el DOM=${n}`);
    await campana(page).click();
  }
  return medir(page, id, captura);
}

try {
  const sesiones = { portal: await sesion("A"), interno: await sesion("INT") };
  const URLS = { portal: `${APP}/portal/b2b/cartera?vista=soportes`, interno: `${APP}/dashboard/cartera` };
  for (const [donde, s] of Object.entries(sesiones)) {
    const page = s.page;
    for (const w of ANCHOS) {
      await page.setViewportSize({ width: w, height: ALTO });
      await page.goto(URLS[donde]); await campana(page).waitFor();
      await campana(page).click();
      await medir(page, `${donde}:${w}`, `${donde}-${w}`);
      await page.keyboard.press("Escape");
      verificar(`${donde}:${w}:cierra`, "Escape cierra el panel", (await panelDe(page).count()) === 0, "");
    }
    // Cambiar el tamaño CON el panel abierto (de ancho a angosto y de vuelta, y de angosto a ancho).
    await page.setViewportSize({ width: 1440, height: ALTO }); await page.goto(URLS[donde]); await campana(page).waitFor(); await campana(page).click(); await medir(page, `${donde}:resize:1440-inicio`, null);
    for (const w of [1024, 912, 820, 768, 640, 390, 640, 820, 1440]) await cambiarTamano(page, w, `${donde}:resize:→${w}`, w === 390 || w === 768 ? `${donde}-resize-${w}` : null);
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 390, height: ALTO }); await page.goto(URLS[donde]); await campana(page).waitFor(); await campana(page).click(); await medir(page, `${donde}:resize:390-inicio`, null);
    for (const w of [640, 912, 1440]) await cambiarTamano(page, w, `${donde}:resize:390→${w}`, null);
    await page.keyboard.press("Escape");
    // Ventana baja (alto 480): el panel largo debe desplazarse sin salirse por abajo.
    await page.setViewportSize({ width: 768, height: 480 }); await page.goto(URLS[donde]); await campana(page).waitFor(); await campana(page).click(); await medir(page, `${donde}:alto480`, `${donde}-768x480`);
    await page.keyboard.press("Escape");
    // Conducta existente: clic fuera cierra; el botón de marcar leído sigue funcionando (solo en el interno, para no alterar datos del portal).
    await page.setViewportSize({ width: 1024, height: ALTO }); await page.goto(URLS[donde]); await campana(page).waitFor(); await campana(page).click();
    await page.mouse.click(5, 700); verificar(`${donde}:clic-fuera`, "clic fuera cierra el panel", (await panelDe(page).count()) === 0, "");
    await campana(page).click(); await page.getByRole("button", { name: /Marcar todo como leído/ }).click(); await page.waitForTimeout(1500);
    verificar(`${donde}:marcar-leido`, "«Marcar todo como leído» sigue funcionando", /sin pendientes/.test((await campana(page).getAttribute("aria-label")) ?? ""), (await campana(page).getAttribute("aria-label")) ?? "");
    // Dejar de nuevo los avisos como NO leídos para la siguiente fase.
    sql(`update public.avisos set leido_en = null where usuario_id = '${usuarios.ids[donde === "portal" ? EMAIL.A : EMAIL.INT]}' and numero_contrato like 'DTM-96%' and soporte_id is null`);
  }
} finally { await browser.close(); }
const fallos = resultados.filter((r) => !r.ok);
fs.writeFileSync(path.join(SALIDA, `${ETQ}-resultados.json`), JSON.stringify({ etiqueta: ETQ, total: resultados.length, fallos: fallos.length, resultados }, null, 2));
console.log(`\n${resultados.length - fallos.length}/${resultados.length} comprobaciones OK · ${fallos.length} fallos (${ETQ})`);
process.exit(fallos.length ? 1 : 0);
