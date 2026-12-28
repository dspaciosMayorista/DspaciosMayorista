// PR #462 acceptance — dynamic package quotation saved and rendered on the PRODUCTION BUILD (public visitor, agency in the portal, internal advisor + conversion to contract).
// Real GoTrue login, PostgREST, PostgreSQL; synthetic data. Usage: node escenarios_din_462.mjs <cfg dir> <pg container> <db> <out dir (outside Git)>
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
const una = (q) => sql(q).trim();
const json = (q) => JSON.parse(una(`select coalesce(json_agg(t), '[]'::json) from (${q}) t`));
const resultados = []; let fallos = 0;
const cierto = (texto, cond, dato) => { const ok = !!cond; if (!ok) fallos++; resultados.push({ ok, texto, ...(dato !== undefined ? { dato } : {}) }); console.log(`${ok ? "OK   " : "FALLO"} ${texto}${dato !== undefined && !ok ? "  → " + JSON.stringify(dato).slice(0, 400) : ""}`); };
const NOM = "ana-maría", APE = "muñoz d'ávila", UP = "ANA-MARÍA MUÑOZ D'ÁVILA", LOW = "ana-maría muñoz d'ávila", TEL = "3001234567", MAIL = "Ana.Maria@Example.test", DOC = "1005001462";
const X = (t) => `xpath=//label[normalize-space()="${t}"]`;
const texto = (p) => p.evaluate(() => document.body.innerText);
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const ctx = () => browser.newContext({ viewport: { width: 1280, height: 1500 } });
async function sesion(email) {
  const c = await ctx(); const p = await c.newPage();
  if (email) { await p.goto(`${APP}/login`, { waitUntil: "networkidle" }); await p.fill("#email", email); await p.fill("#password", U.clave);
    await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 }), p.click('form button[type="submit"]')]); await p.waitForLoadState("networkidle"); }
  return { c, p };
}

// Seed: a dynamic package with hotel + a tour (real tables), published and purchasable. Idempotent by name.
sql(`insert into public.paquete_din (nombre, destino_id, esquema, pct_mk, usa_servicios, noches, compra_inicio, compra_fin, viaje_inicio, viaje_fin, activo, publicado)
     select 'Dinámico 462', 9101, 'neta_markup', 0.2, true, 3, '2020-01-01', '2035-12-31', '2030-05-01', '2030-05-31', true, true where not exists (select 1 from public.paquete_din where nombre = 'Dinámico 462')`);
const PAQ = Number(una("select id from public.paquete_din where nombre = 'Dinámico 462'"));
sql(`insert into public.paquete_din_servicios (paquete_id, nombre, neto, orden, proveedor, proveedor_id) select ${PAQ}, 'Tour 462', 100000, 0, 'Receptivo 14A', 9102 where not exists (select 1 from public.paquete_din_servicios where paquete_id = ${PAQ})`);
const SVC = una(`select string_agg(id::text, ',') from public.paquete_din_servicios where paquete_id = ${PAQ}`);
const RUTA = `/tarifario/checkout/dinamico?p=${PAQ}&ida=2030-05-10&reg=2030-05-13&hs=0&hd=1&ht=0&hm=0&s=${SVC}`;
const cotMax = () => Number(una("select coalesce(max(id), 0) from public.cotizaciones"));

async function verFila(et, id, { asesor } = {}) {
  const [c] = json(`select id, cliente, cliente_documento, asesor, share_token, payload, detalle from public.cotizaciones where id = ${id}`);
  cierto(`${et}: cotizaciones.cliente en mayúsculas`, c.cliente === UP, c.cliente);
  cierto(`${et}: payload.cliente en mayúsculas; teléfono y correo intactos`, c.payload.cliente?.nombres === "ANA-MARÍA" && c.payload.cliente?.apellidos === "MUÑOZ D'ÁVILA" && c.payload.cliente?.telefono === TEL && c.payload.cliente?.email === MAIL, c.payload.cliente);
  cierto(`${et}: snapshot del documento en mayúsculas`, c.detalle?.venta?.cliente === UP, c.detalle?.venta?.cliente);
  if (asesor) cierto(`${et}: el aliado queda en mayúsculas (asesor y payload)`, c.asesor === asesor && [c.payload.agenciaNombre, c.payload.freelanceNombre].includes(asesor), { asesor: c.asesor, a: c.payload.agenciaNombre, f: c.payload.freelanceNombre });
  return c;
}
async function docs(et, c, ctxPrivado, nombre) {
  const a = await ctx(); const p = await a.newPage();
  await p.goto(`${APP}/cot/${c.share_token}`, { waitUntil: "networkidle" }); const t = await texto(p);
  cierto(`${et}: documento compartido /cot/<token> sin sesión muestra el titular en mayúsculas`, t.includes(UP) && !t.includes(LOW), t.slice(0, 200));
  await p.screenshot({ path: path.join(SALIDA, `${nombre}-doc-compartido.png`), fullPage: true }); await p.pdf({ path: path.join(SALIDA, `${nombre}-doc-compartido.pdf`), format: "A4", printBackground: true }).catch(() => {}); await a.close();
  if (ctxPrivado) { const q = await ctxPrivado.newPage(); await q.goto(`${APP}/cotizacion/${c.id}`, { waitUntil: "networkidle" }); const tp = await texto(q);
    cierto(`${et}: documento privado /cotizacion/${c.id} en mayúsculas`, tp.includes(UP) && !tp.includes(LOW), tp.slice(0, 200)); await q.screenshot({ path: path.join(SALIDA, `${nombre}-doc-privado.png`), fullPage: true }); await q.close(); }
}
const generar = async (p) => { const antes = cotMax(); await p.getByRole("button", { name: "Generar cotización" }).click(); await p.waitForFunction(() => /Tu cotización quedó lista|\/dashboard\/cotizaciones\/\d+|\/portal\//.test(document.body.innerText + location.pathname), null, { timeout: 90000 }); await p.waitForTimeout(1500); const id = cotMax(); if (id <= antes) throw new Error("no se creó la cotización: " + (await texto(p)).slice(0, 300)); return id; };

// D1 — public visitor
{ const { c, p } = await sesion(null); await p.goto(`${APP}${RUTA}`, { waitUntil: "networkidle" });
  await p.locator(`${X("Nombres *")}/following-sibling::input[1]`).fill(NOM); await p.locator(`${X("Apellidos")}/following-sibling::input[1]`).fill(APE);
  await p.locator(`${X("Teléfono / WhatsApp")}/following-sibling::input[1]`).fill(TEL); await p.locator(`${X("Correo")}/following-sibling::input[1]`).fill(MAIL);
  const id = await generar(p); const f = await verFila("D1 visitante", id); await docs("D1 visitante", f, null, "D1"); await c.close(); }
// D2 — agency (portal)
{ const { c, p } = await sesion("agencia462@example.test"); await p.goto(`${APP}${RUTA}`, { waitUntil: "networkidle" });
  await p.locator(`${X("Nombres *")}/following-sibling::input[1]`).fill(NOM); await p.locator(`${X("Apellidos")}/following-sibling::input[1]`).fill(APE);
  await p.locator(`${X("Documento *")}/following-sibling::input[1]`).fill(DOC);
  await p.locator(`${X("Teléfono / WhatsApp")}/following-sibling::input[1]`).fill(TEL); await p.locator(`${X("Correo")}/following-sibling::input[1]`).fill(MAIL);
  const id = await generar(p); const f = await verFila("D2 agencia", id, { asesor: "VIAJES D'ÁVILA S.A.S." }); await docs("D2 agencia", f, null, "D2"); await c.close(); }
// D3 — internal advisor, then conversion to a contract (titular becomes passenger)
{ const { c, p } = await sesion("interno462@example.test"); await p.goto(`${APP}${RUTA}`, { waitUntil: "networkidle" });
  await p.locator("#din-numero-doc").fill(DOC); await p.locator("#din-tipo-doc").selectOption("CC");
  await p.locator(`${X("Nombres *")}/following-sibling::input[1]`).fill(NOM); await p.locator(`${X("Apellidos *")}/following-sibling::input[1]`).fill(APE);
  await p.locator(`${X("Teléfono / WhatsApp *")}/following-sibling::input[1]`).fill(TEL); await p.locator(`${X("Correo")}/following-sibling::input[1]`).fill(MAIL);
  const id = await generar(p); const f = await verFila("D3 interno", id); await docs("D3 interno", f, c, "D3");
  await p.goto(`${APP}/dashboard/cotizaciones/${id}`, { waitUntil: "networkidle" });
  // The titular needs a birth date to become a contract (the din form does not ask for it): complete it with the titular editor, re-typing the name in lower case on purpose.
  const sec = p.locator("section").filter({ has: p.getByRole("button", { name: "Editar", exact: true }) }).filter({ hasText: /titular/i }).first();
  await sec.getByRole("button", { name: "Editar", exact: true }).click();
  const ed = p.locator("section").filter({ has: p.getByRole("button", { name: "Guardar titular" }) }).first();
  await ed.locator(`xpath=.//label[normalize-space()="Nombres"]/following-sibling::input[1]`).fill(NOM); await ed.locator(`xpath=.//label[normalize-space()="Apellidos"]/following-sibling::input[1]`).fill(APE);
  await ed.locator('input[aria-label="Fecha de nacimiento"]').fill("01011990"); await p.keyboard.press("Tab");
  await ed.getByRole("button", { name: "Guardar titular" }).click(); await p.waitForTimeout(3500);
  const fT = await verFila("D3 interno (tras editar el titular)", id);
  cierto("D3 interno: la fecha de nacimiento del titular quedó guardada", !!fT.payload.cliente?.nacimiento, fT.payload.cliente);
  const precio = Number(una(`select precio_venta from public.cotizaciones where id = ${id}`));
  await p.locator('input[placeholder="0"][type="number"]').first().fill(String(Math.round(precio * 0.5)));
  await p.locator('input[placeholder^="Ej. Efectivo"]').fill("Transferencia"); await p.locator('input[placeholder^="N° de consignación"]').fill("REF-DIN-" + id);
  await p.getByRole("button", { name: "Registrar pago previo" }).click(); await p.waitForTimeout(3000); await p.reload({ waitUntil: "networkidle" });
  await p.getByRole("button", { name: /Generar contrato/ }).first().click(); await p.waitForURL(/\/dashboard\/contratos\//, { timeout: 60000 }).catch(() => {});
  const n = una(`select numero_contrato from public.cotizaciones where id = ${id}`);
  cierto("D3 interno: la cotización dinámica se convirtió en contrato", !!n, n);
  if (n) {
    const [v] = json(`select cliente, titular_nombre, cliente_telefono, cliente_email, tipo_cliente from public.ventas where numero_contrato = '${n}'`);
    const pas = json(`select nombre, nombres, apellidos, identificacion from public.contrato_pasajeros where numero_contrato = '${n}'`);
    cierto("D3 interno: ventas.cliente en mayúsculas", v.cliente === UP, v);
    cierto("D3 interno: pasajero titular (nombre concatenado, único campo que escribe la conversión SQL de la cotización dinámica) en mayúsculas; documento intacto", pas.length >= 1 && pas[0].nombre === UP && pas[0].nombres == null && pas[0].apellidos == null && pas[0].identificacion === DOC, pas);
    const pc = await c.newPage(); await pc.goto(`${APP}/dashboard/contratos/${encodeURIComponent(n)}`, { waitUntil: "networkidle" }); const t = await texto(pc);
    cierto("D3 interno: la ficha del contrato muestra el titular en mayúsculas", t.includes("MUÑOZ D'ÁVILA") && !t.includes("Muñoz"), t.slice(0, 120)); await pc.screenshot({ path: path.join(SALIDA, "D3-contrato.png"), fullPage: true });
  }
  await c.close(); }

fs.writeFileSync(path.join(SALIDA, "resultados_din_462.json"), JSON.stringify({ total: resultados.length, fallos, resultados }, null, 2));
console.log(`\n${resultados.length - fallos}/${resultados.length} controles OK`);
await browser.close(); process.exit(fallos ? 1 : 0);
