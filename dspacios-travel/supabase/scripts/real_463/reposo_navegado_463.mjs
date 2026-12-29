// PR #463 · 385 — reposo de 60 s en el inicio del portal llegando POR NAVEGACIÓN (como el recorrido de la campana), para comparar el build del PR con el de main sobre la misma base.
// Uso: node reposo_navegado_463.mjs <cfg dir> <puerto> <etiqueta> <salida.json>
import { chromium } from "@playwright/test";
import fs from "node:fs";
const [cfgDir, PUERTO, ETIQUETA, SALIDA] = process.argv.slice(2);
const usuarios = JSON.parse(fs.readFileSync(`${cfgDir}/usuarios.json`, "utf8")); const APP = `http://localhost:${PUERTO}`;
const browser = await chromium.launch({ channel: "msedge", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } }); const page = await ctx.newPage(); page.setDefaultTimeout(30000);
await page.goto(`${APP}/login`); await page.getByRole("tab", { name: /Portal B2B Agencias/ }).click();
await page.locator("#email").fill("agencia463@example.test"); await page.locator("#password").fill(usuarios.clave); await page.locator('button[type="submit"]').click();
await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
await page.goto(`${APP}/portal/b2b/cartera?vista=soportes`); await page.goto(`${APP}/portal/b2b`);
const log = []; page.on("request", (r) => { if (["document", "fetch", "xhr"].includes(r.resourceType())) log.push(`${r.method()} ${new URL(r.url()).pathname}`); });
await new Promise((r) => setTimeout(r, 60000));
const c = {}; for (const x of log) c[x] = (c[x] ?? 0) + 1;
fs.writeFileSync(SALIDA, JSON.stringify({ etiqueta: ETIQUETA, total: log.length, detalle: c }, null, 2)); console.log(ETIQUETA, log.length, JSON.stringify(c)); await browser.close();
