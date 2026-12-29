// PR #463 (alcance soportes) — MEDICIÓN de trabajo por página y en reposo: peticiones del navegador + peticiones a la pasarela (Auth+REST, incluye las que hace el SERVIDOR de la app) por carga de página y durante un reposo,
// contra la app COMPILADA y la pila local real. Se corre dos veces sobre la MISMA base: con el build del PR (puerto A) y con el build de main (línea base, puerto B), para comparar sin suposiciones.
// Uso: node medicion_paginas_463.mjs <cfg dir> <puerto app> <etiqueta> <salida.json> [segundos de reposo=30]
// Solo datos sintéticos locales; no es una prueba de carga ni mide el alojamiento real: mide ESTA pila.
import { chromium } from "@playwright/test";
import fs from "node:fs";

const [cfgDir, PUERTO, ETIQUETA, SALIDA, REPOSO = "30"] = process.argv.slice(2);
if (!SALIDA) throw new Error("Uso: node medicion_paginas_463.mjs <cfg dir> <puerto> <etiqueta> <salida.json> [reposo_s]");
const cfg = JSON.parse(fs.readFileSync(`${cfgDir}/config.json`, "utf8")); const usuarios = JSON.parse(fs.readFileSync(`${cfgDir}/usuarios.json`, "utf8"));
const APP = `http://localhost:${PUERTO}`, GW = `http://127.0.0.1:${cfg.puertos.gateway}`;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const limpiarLog = () => fetch(`${GW}/__log`, { method: "DELETE" });
const leerLog = async () => (await (await fetch(`${GW}/__log`)).json());
const familia = (ruta) => ruta.replace(/\?.*$/, "").replace(/\/v1\/(rpc\/[a-z_0-9]+|[a-z_0-9]+).*/, "/v1/$1");
const resumen = (filas) => { const por = {}; for (const f of filas) { const k = `${f.m} ${familia(f.ruta)}`; por[k] = (por[k] ?? 0) + 1; } return por; };

const browser = await chromium.launch({ channel: "msedge", headless: true });
async function sesion(rol) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } }); const page = await ctx.newPage(); page.setDefaultTimeout(30000);
  await page.goto(`${APP}/login`);
  await page.getByRole("tab", { name: rol === "interno" ? /Portal Admin/ : /Portal B2B Agencias/ }).click();
  await page.locator("#email").fill(rol === "interno" ? "gerencia463@example.test" : "agencia463@example.test");
  await page.locator("#password").fill(usuarios.clave);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
  return { ctx, page };
}
const medida = {};
async function cargar(nombre, page, url) {
  const nav = []; const alIr = (r) => { if (["document", "fetch", "xhr"].includes(r.resourceType())) nav.push(r.method()); };
  page.on("request", alIr); await limpiarLog();
  let bytes = 0; const alResp = async (r) => { if (r.request().resourceType() === "document") { try { bytes = (await r.body()).length; } catch { /* sin cuerpo */ } } };
  page.on("response", alResp);
  const t0 = Date.now(); await page.goto(url, { waitUntil: "networkidle" }); const ms = Date.now() - t0; await dormir(500);
  page.off("request", alIr); page.off("response", alResp);
  const gw = await leerLog();
  medida[nombre] = { navegador: nav.length, pasarela: gw.length, pasarela_por_ruta: resumen(gw), bytes_documento: bytes, ms };
  console.log(`${nombre.padEnd(34)} navegador=${nav.length} pasarela=${gw.length} documento=${bytes} B ${ms} ms`);
}
async function reposo(nombre, page, seg) {
  const nav = []; const alIr = (r) => { if (["document", "fetch", "xhr"].includes(r.resourceType())) nav.push(`${r.method()} ${new URL(r.url()).pathname}`); };
  page.on("request", alIr); await limpiarLog(); await dormir(seg * 1000); page.off("request", alIr);
  const gw = await leerLog(); medida[nombre] = { segundos: seg, navegador: nav.length, detalle_navegador: nav, pasarela: gw.length, pasarela_por_ruta: resumen(gw) };
  console.log(`${nombre.padEnd(34)} reposo ${seg}s navegador=${nav.length} pasarela=${gw.length}`);
}
const interno = await sesion("interno"), aliado = await sesion("aliado");
for (let i = 0; i < 2; i++) {   // dos pasadas: la primera calienta caché de compilación del servidor; se reporta la segunda
  await cargar("portal:soportes", aliado.page, `${APP}/portal/b2b/cartera?vista=soportes`);
  await cargar("interno:ficha-contrato", interno.page, `${APP}/dashboard/contratos/DTM-9601?tab=cartera`);
  await cargar("interno:cartera", interno.page, `${APP}/dashboard/cartera`);
}
await cargar("portal:soportes", aliado.page, `${APP}/portal/b2b/cartera?vista=soportes`);
await reposo("reposo:portal-soportes", aliado.page, Number(REPOSO));
await cargar("interno:ficha-contrato", interno.page, `${APP}/dashboard/contratos/DTM-9601?tab=cartera`);
await reposo("reposo:ficha-interna", interno.page, Number(REPOSO));
await cargar("portal:inicio", aliado.page, `${APP}/portal/b2b`);
await reposo("reposo:portal-inicio", aliado.page, Number(REPOSO));
await browser.close();
fs.writeFileSync(SALIDA, JSON.stringify({ etiqueta: ETIQUETA, puerto: PUERTO, nota: "pila local; sin carga concurrente; no es una medición del alojamiento real", medida }, null, 2));
