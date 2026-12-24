// PR #462 acceptance — Programme quotation -> contract CONVERSION on the PRODUCTION BUILD (anonymous visitor, agency PVP, agency NETO, freelance PVP), real GoTrue login,
// PostgREST and PostgreSQL, synthetic data. Verifies the persisted quotation, the contract (ventas), structured passenger names (contrato_pasajeros), the ally identity link and
// the rendered contract/quotation documents. Usage: node escenarios_conversion_programa_462.mjs <cfg dir> <pg container> <db> <out dir (outside Git)>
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
const cierto = (texto, cond, dato) => { const ok = !!cond; if (!ok) fallos++; resultados.push({ ok, texto, ...(dato !== undefined ? { dato } : {}) }); console.log(`${ok ? "OK   " : "FALLO"} ${texto}${dato !== undefined && !ok ? "  → " + JSON.stringify(dato).slice(0, 500) : ""}`); };
const NOM = "ana-maría", APE = "muñoz d'ávila", UP = "ANA-MARÍA MUÑOZ D'ÁVILA", LOW = "ana-maría muñoz d'ávila";
const P2N = "luis-ñandú", P2A = "o'brien núñez", P2UP = "LUIS-ÑANDÚ O'BRIEN NÚÑEZ";
const TEL = "3001234567", MAIL = "Ana.Maria@Example.test", DOC = "1005001462";
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const ctx = () => browser.newContext({ viewport: { width: 1280, height: 2400 } });
const texto = (p) => p.evaluate(() => document.body.innerText);
async function sesion(email) {
  const c = await ctx(); const p = await c.newPage();
  if (email) { await p.goto(`${APP}/login`, { waitUntil: "networkidle" }); await p.fill("#email", email); await p.fill("#password", U.clave);
    await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 }), p.click('form button[type="submit"]')]); await p.waitForLoadState("networkidle"); }
  return { c, p };
}
async function cotizar(p, ruta, { aliado, neta }) {
  await p.goto(`${APP}${ruta}`, { waitUntil: "networkidle" });
  await p.locator('input[placeholder="0"]').first().fill("1");
  await p.locator('input[aria-label="Nombres del cliente"]').fill(NOM); await p.locator('input[aria-label="Apellidos del cliente"]').fill(APE);
  await p.locator('input[aria-label="Teléfono del cliente"]').fill(TEL); await p.locator('input[aria-label="Correo del cliente"]').fill(MAIL);
  if (aliado) await p.locator('input[name="modoCotizacion"]').nth(neta ? 1 : 0).check();
  await p.waitForTimeout(1500);
  await Promise.all([p.waitForURL(/\/cot\//, { timeout: 60000 }), p.getByRole("button", { name: "Guardar cotización" }).click()]);
  await p.waitForLoadState("networkidle");
  const token = new URL(p.url()).pathname.split("/").pop();
  return json(`select id, share_token, cliente, payload, detalle from public.cotizaciones where share_token = '${token}'`)[0];
}
async function convertir(p, cot) {
  await p.goto(`${APP}/dashboard/reservar/programa/3?cotizacion=${cot.id}`, { waitUntil: "networkidle" });
  await p.waitForTimeout(2500);
  const cli = p.locator("fieldset").filter({ has: p.locator("legend", { hasText: /^Cliente$/ }) }).first();
  await cli.locator("input").first().fill(DOC);
  await cli.locator("select").first().selectOption("CC");
  await cli.locator('xpath=.//label[normalize-space()="Nombres"]/following-sibling::input[1]').fill(NOM);
  await cli.locator('xpath=.//label[normalize-space()="Apellidos"]/following-sibling::input[1]').fill(APE);
  await cli.locator('xpath=.//label[normalize-space()="Teléfono"]/following-sibling::input[1]').fill(TEL);
  await cli.locator('xpath=.//label[normalize-space()="Email"]/following-sibling::input[1]').fill(MAIL);
  const filas = p.locator("div.rounded-lg.bg-gray-50").filter({ has: p.locator('input[placeholder="Nombres"]') });
  await filas.nth(0).getByRole("button", { name: /Copiar del cliente/ }).click();
  await filas.nth(0).locator('input[aria-label="Fecha de nacimiento"]').fill("01011990"); await p.keyboard.press("Tab");
  await filas.nth(1).locator('input[placeholder="Nombres"]').fill(P2N); await filas.nth(1).locator('input[placeholder="Apellidos"]').fill(P2A);
  await filas.nth(1).locator("select").first().selectOption("CC"); await filas.nth(1).locator('input[placeholder="Documento"]').fill("1005001463");
  await filas.nth(1).locator('input[aria-label="Fecha de nacimiento"]').fill("05051988"); await p.keyboard.press("Tab");
  await filas.nth(1).locator('input[placeholder="Nacionalidad"]').fill("Colombiana");
  await p.waitForTimeout(800);
  await p.getByRole("button", { name: "Generar reserva" }).click();
  await p.waitForFunction(() => /\/dashboard\/contratos\/[A-Z]+-\d+/.test(location.pathname), null, { timeout: 90000 }).catch(async () => { throw new Error("no se generó el contrato: " + (await p.evaluate(() => [...document.querySelectorAll("p.text-red-600, p.bg-red-50, [role=alert]")].map((x) => x.textContent).join(" | ")))); });
  return decodeURIComponent(new URL(p.url()).pathname.split("/").pop());
}
const casos = [
  { k: "PC1 visitante anónimo", ruta: "/tarifario/programa/3/cotizar", login: null, aliado: false, neta: false },
  { k: "PC2 agencia PVP", ruta: "/portal/b2b/programas/3/cotizar", login: "agencia462@example.test", aliado: true, neta: false, fiscal: "VIAJES D'ÁVILA S.A.S." },
  { k: "PC3 agencia NETO", ruta: "/portal/b2b/programas/3/cotizar", login: "agencia462@example.test", aliado: true, neta: true, fiscal: "VIAJES D'ÁVILA S.A.S." },
  { k: "PC4 freelance PVP", ruta: "/portal/b2b/programas/3/cotizar", login: "freelance462@example.test", aliado: true, neta: false, fiscal: "JOSÉ NÚÑEZ-PEÑA" },
];
const { c: cInterno, p: pInterno } = await sesion("interno462@example.test");
for (const caso of casos) {
  try {
    const { c, p } = await sesion(caso.login);
    const cot = await cotizar(p, caso.ruta, caso); await c.close();
    cierto(`${caso.k}: cotización guardada (fila, payload y documento) con el titular en mayúsculas`, cot.cliente === UP && cot.payload.cliente?.nombres === "ANA-MARÍA" && cot.payload.cliente?.apellidos === "MUÑOZ D'ÁVILA" && cot.detalle?.venta?.cliente === UP && cot.payload.cliente?.email === MAIL, { c: cot.cliente, p: cot.payload.cliente });
    const n = await convertir(pInterno, cot);
    cierto(`${caso.k}: conversión a contrato`, !!n, n);
    const [v] = json(`select numero_contrato, cliente, titular_nombre, cliente_telefono, cliente_email, titular_telefono, titular_email, agencia_nombre, freelance_nombre, asesor, asesor_firma_nombre, aliado_id, modo_compra from public.ventas where numero_contrato = '${n}'`);
    const pas = json(`select nombre, nombres, apellidos, identificacion from public.contrato_pasajeros where numero_contrato = '${n}' order by id`);
    if (caso.neta) cierto(`${caso.k}: NETO — ventas.cliente es la identidad fiscal del aliado en mayúsculas y el titular persona va en mayúsculas`, v.cliente === caso.fiscal && v.titular_nombre === UP, v);
    else cierto(`${caso.k}: ventas.cliente = titular persona en mayúsculas`, v.cliente === UP, v);
    if (caso.aliado) cierto(`${caso.k}: nombre del aliado en la venta en mayúsculas y vínculo por id intacto`, [v.agencia_nombre, v.freelance_nombre].includes(caso.fiscal) && Number(v.aliado_id) > 0, { a: v.agencia_nombre, f: v.freelance_nombre, id: v.aliado_id });
    cierto(`${caso.k}: asesor/firma de la venta en mayúsculas`, [v.asesor, v.asesor_firma_nombre].filter(Boolean).every((x) => x === x.toLocaleUpperCase("es-CO")), [v.asesor, v.asesor_firma_nombre]);
    const tels = [v.cliente_telefono, v.titular_telefono].filter(Boolean), mails = [v.cliente_email, v.titular_email].filter(Boolean);
    cierto(`${caso.k}: teléfono y correo de la persona intactos (en NETO también el contacto fiscal del aliado, aparte)`, tels.includes(TEL) && mails.includes(MAIL), v);
    cierto(`${caso.k}: contrato_pasajeros (nombre, nombres, apellidos) en mayúsculas; documentos intactos`, pas.length === 2 && pas[0].nombre === UP && pas[0].nombres === "ANA-MARÍA" && pas[0].apellidos === "MUÑOZ D'ÁVILA" && pas[1].nombre === P2UP && pas[1].nombres === "LUIS-ÑANDÚ" && pas[1].apellidos === "O'BRIEN NÚÑEZ" && pas[0].identificacion === DOC && pas[1].identificacion === "1005001463", pas);
    const cotDespues = json(`select cliente, estado, numero_contrato from public.cotizaciones where id = ${cot.id}`)[0];
    cierto(`${caso.k}: la cotización queda convertida y conserva su fila`, cotDespues.estado === "convertida" && cotDespues.numero_contrato === n && cotDespues.cliente === UP, cotDespues);
    const pc = await cInterno.newPage(); await pc.goto(`${APP}/dashboard/contratos/${encodeURIComponent(n)}`, { waitUntil: "networkidle" });
    const t = await texto(pc); const vals = await pc.evaluate(() => [...document.querySelectorAll("input")].map((i) => i.value));
    cierto(`${caso.k}: la ficha del contrato muestra titular y pasajeros en mayúsculas`, t.includes("MUÑOZ D'ÁVILA") && !t.includes("Muñoz") && vals.includes(UP) && vals.includes(P2UP) && !vals.some((x) => /(luis-ñandú|ana-maría)/.test(x)), vals.filter(Boolean).slice(0, 10));
    await pc.screenshot({ path: path.join(SALIDA, `${caso.k.split(" ")[0]}-contrato.png`), fullPage: true }); await pc.close();
    const an = await ctx(); const pa = await an.newPage(); await pa.goto(`${APP}/cot/${cot.share_token}`, { waitUntil: "networkidle" }); const ta = await texto(pa);
    cierto(`${caso.k}: documento compartido de la cotización convertida sigue mostrando el titular en mayúsculas`, ta.includes(UP) && !ta.includes(LOW), ta.slice(0, 160)); await an.close();
  } catch (e) { cierto(`${caso.k}: el recorrido termina sin excepciones`, false, String(e?.message ?? e).slice(0, 600)); }
}
fs.writeFileSync(path.join(SALIDA, "resultados_conversion_programa_462.json"), JSON.stringify({ total: resultados.length, fallos, resultados }, null, 2));
console.log(`\n${resultados.length - fallos}/${resultados.length} controles OK`);
await browser.close(); process.exit(fallos ? 1 : 0);
