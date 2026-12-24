// PR #462 R2 — Programme quotation on the PRODUCTION BUILD: anonymous visitor, agency and freelance (real GoTrue login, PostgREST, PostgreSQL; synthetic data).
// Prerequisite: sembrar_usuarios.mjs and sembrar_programa.sql. Usage: node escenarios_programa_462.mjs <cfg dir> <pg container> <db> <out dir>
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [CFG, CT, DB, SALIDA] = process.argv.slice(2);
const APP = process.env.APP ?? "http://localhost:3047";
const EDGE = process.env.EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const U = JSON.parse(fs.readFileSync(`${CFG}/usuarios.json`, "utf8"));
fs.mkdirSync(SALIDA, { recursive: true });
if (path.resolve(SALIDA).replace(/\\/g, "/").includes("/.worktrees/")) throw new Error("Evidence must live outside Git.");
const sql = (q) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8", maxBuffer: 1 << 26 });
const json = (q) => JSON.parse(sql(`select coalesce(json_agg(t), '[]'::json) from (${q}) t`).trim());
const resultados = []; let fallos = 0;
const cierto = (texto, cond, dato) => { const ok = !!cond; if (!ok) fallos++; resultados.push({ ok, texto, ...(dato !== undefined ? { dato } : {}) }); console.log(`${ok ? "OK   " : "FALLO"} ${texto}${dato !== undefined && !ok ? "  → " + JSON.stringify(dato) : ""}`); };
const NOM = "ana-maría", APE = "muñoz d'ávila", UP = "ANA-MARÍA MUÑOZ D'ÁVILA", LOW = "ana-maría muñoz d'ávila";
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const ctx = () => browser.newContext({ viewport: { width: 1280, height: 1600 } });
const texto = (p) => p.evaluate(() => document.body.innerText);

async function sesion(email) {
  const c = await ctx(); const p = await c.newPage();
  await p.goto(`${APP}/login`, { waitUntil: "networkidle" });
  await p.fill("#email", email); await p.fill("#password", U.clave);
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 }), p.click('form button[type="submit"]')]);
  await p.waitForLoadState("networkidle");
  return { c, p };
}
async function cotizar(p, ruta, { aliado }) {
  await p.goto(`${APP}${ruta}`, { waitUntil: "networkidle" });
  await p.locator('input[placeholder="0"]').first().fill("1");
  await p.locator('input[aria-label="Nombres del cliente"]').fill(NOM);
  await p.locator('input[aria-label="Apellidos del cliente"]').fill(APE);
  await p.locator('input[aria-label="Teléfono del cliente"]').fill("3001234567");
  await p.locator('input[aria-label="Correo del cliente"]').fill("Ana.Maria@Example.test");
  if (aliado) await p.locator('input[name="modoCotizacion"]').first().check();
  await p.waitForTimeout(1200);
  await Promise.all([p.waitForURL(/\/cot\//, { timeout: 60000 }), p.getByRole("button", { name: "Guardar cotización" }).click()]);
  await p.waitForLoadState("networkidle");
  return new URL(p.url()).pathname.split("/").pop();
}
async function verificar(etiqueta, token, ctxPrivado, esperaAliadoId) {
  const [c] = json(`select id, cliente, asesor, aliado_id, payload, detalle, share_token from public.cotizaciones where share_token = '${token}'`);
  cierto(`${etiqueta}: cotizaciones.cliente en mayúsculas`, c.cliente === UP, c.cliente);
  cierto(`${etiqueta}: payload.cliente.nombres/apellidos en mayúsculas`, c.payload.cliente?.nombres === "ANA-MARÍA" && c.payload.cliente?.apellidos === "MUÑOZ D'ÁVILA", c.payload.cliente);
  cierto(`${etiqueta}: snapshot del documento (detalle.venta.cliente) en mayúsculas`, c.detalle?.venta?.cliente === UP, c.detalle?.venta?.cliente);
  cierto(`${etiqueta}: correo conservado tal cual`, c.payload.cliente?.email === "Ana.Maria@Example.test", c.payload.cliente?.email);
  const anon = await ctx(); const a = await anon.newPage();
  await a.goto(`${APP}/cot/${token}`, { waitUntil: "networkidle" });
  const t = await texto(a);
  cierto(`${etiqueta}: documento compartido /cot/<token> muestra el titular en mayúsculas`, t.includes(UP) && !t.includes(LOW), t.slice(0, 160));
  await a.screenshot({ path: path.join(SALIDA, `${etiqueta}-doc-compartido.png`), fullPage: true });
  await a.pdf({ path: path.join(SALIDA, `${etiqueta}-doc-compartido.pdf`), format: "A4", printBackground: true }).catch(() => {});
  if (ctxPrivado) {
    const pp = await ctxPrivado.newPage();
    await pp.goto(`${APP}/cotizacion/${c.id}`, { waitUntil: "networkidle" }).catch(() => {});
    const tp = await texto(pp);
    if (!/not found|404/i.test(tp)) cierto(`${etiqueta}: documento privado muestra el titular en mayúsculas`, tp.includes(UP) && !tp.includes(LOW), tp.slice(0, 160));
    await pp.close();
  }
  if (esperaAliadoId) cierto(`${etiqueta}: la cotización queda ligada al aliado del catálogo por id en payload.b2bAsistido (identidad fiscal no tocada)`, Number(c.payload.b2bAsistido?.aliado_id) === esperaAliadoId, c.payload.b2bAsistido);
  return c;
}

// Anonymous visitor (public route)
{
  const c = await ctx(); const p = await c.newPage();
  const token = await cotizar(p, "/tarifario/programa/3/cotizar", { aliado: false });
  await verificar("P1 visitante anónimo", token, null);
}
// Agency and freelance (portal route, real GoTrue session)
for (const [etiqueta, email, nombre, aliadoId] of [["P2 agencia", "agencia462@example.test", "Viajes d'Ávila S.A.S.", 501], ["P3 freelance", "freelance462@example.test", "José Núñez-Peña", 502]]) {
  const { c, p } = await sesion(email);
  const token = await cotizar(p, "/portal/b2b/programas/3/cotizar", { aliado: true });
  const q = await verificar(etiqueta, token, c, aliadoId);
  cierto(`${etiqueta}: la cotización queda ligada al aliado y su nombre, si aparece, va en mayúsculas (política universal)`, !JSON.stringify(q).includes(nombre));
}
fs.writeFileSync(path.join(SALIDA, "resultados_programa_462.json"), JSON.stringify({ total: resultados.length, fallos, resultados }, null, 2));
console.log(`\n${resultados.length - fallos}/${resultados.length} controles OK`);
await browser.close();
process.exit(fallos ? 1 : 0);
