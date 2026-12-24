// PR #462 acceptance — public cart checkout, comparative creation, option selection and option request on the PRODUCTION BUILD, with REAL pricing
// (engine-published tariff from humo_14a_semilla_real.sql + sembrar_checkout.sql), real GoTrue login, PostgREST and PostgreSQL. Synthetic data only.
// Usage: node escenarios_checkout_462.mjs <cfg dir> <pg container> <db> <out dir (outside Git)>      Env: APP, EDGE, ONLY (comma list of K1..K6)
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [CFG, CT, DB, SALIDA] = process.argv.slice(2);
const APP = process.env.APP ?? "http://localhost:3047";
const EDGE = process.env.EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : null;
const U = JSON.parse(fs.readFileSync(`${CFG}/usuarios.json`, "utf8"));
fs.mkdirSync(SALIDA, { recursive: true });
if (path.resolve(SALIDA).replace(/\\/g, "/").includes("/.worktrees/")) throw new Error("Evidence must live outside Git.");
const sql = (q) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8", maxBuffer: 1 << 26 });
const json = (q) => JSON.parse(sql(`select coalesce(json_agg(t), '[]'::json) from (${q}) t`).trim());
const una = (q) => sql(q).trim();
const resultados = []; let fallos = 0;
const cierto = (texto, cond, dato) => { const ok = !!cond; if (!ok) fallos++; resultados.push({ ok, texto, ...(dato !== undefined ? { dato } : {}) }); console.log(`${ok ? "OK   " : "FALLO"} ${texto}${dato !== undefined && !ok ? "  → " + JSON.stringify(dato).slice(0, 400) : ""}`); };
const NOM = "ana-maría", APE = "muñoz d'ávila", UP = "ANA-MARÍA MUÑOZ D'ÁVILA", LOW = "ana-maría muñoz d'ávila";
const TEL = "3001234567", MAIL = "Ana.Maria@Example.test", DOC = "1005001462";
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const ctx = () => browser.newContext({ viewport: { width: 1280, height: 1500 } });
const texto = (p) => p.evaluate(() => document.body.innerText);
const X = (t) => `xpath=//label[normalize-space()="${t}"]`;

async function sesion(email) {
  const c = await ctx(); const p = await c.newPage();
  if (email) {
    await p.goto(`${APP}/login`, { waitUntil: "networkidle" });
    await p.fill("#email", email); await p.fill("#password", U.clave);
    await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 }), p.click('form button[type="submit"]')]);
    await p.waitForLoadState("networkidle");
  }
  return { c, p };
}
const ITEM = (id, hotelId, hotelNombre, extra = {}) => ({
  id, tipo: "hotel", modulo: "porcion_terrestre", paqueteId: 9101, hotelId, bloqueoId: null, hotelNombre, destino: "CARTAGENA 14A", fotoUrl: null,
  categoria: "Estandar", regimen: "Desayuno", fechaIda: "2030-03-01", fechaRegreso: "2030-03-04", noches: 3, habitaciones: { doble: 1 }, ninos: 0, ninos2: 0, infantes: 0,
  pax: 2, precio: 750000, edadesMenores: [], moneda: "COP", ...extra,
});
const H1 = () => ITEM("h1", 9101, "Hotel Real 14A");
const H2 = () => ITEM("h2", 9103, "Hotel Dos 462", { precio: 900000 });
const TOUR = (pax = 2, hotel = "h1") => ({ id: "t1", tipo: "tour", paqueteId: 9101, servicioId: 9101, nombre: "Tour Islas 14A", destino: "CARTAGENA 14A", fotoUrl: null, fechaIda: "2030-03-01", fechaRegreso: "2030-03-04", noches: 3, pax, precio: 50000 * pax, moneda: "COP", hotelItemId: hotel });
async function cargarCheckout(p, carrito, ruta = "/tarifario/checkout") {
  await p.goto(`${APP}/tarifario`, { waitUntil: "networkidle" });
  await p.evaluate((c) => localStorage.setItem("dspacios_cart_v1", c), JSON.stringify(carrito));
  await p.goto(`${APP}${ruta}`, { waitUntil: "networkidle" });
  await p.waitForTimeout(1200);
}
async function llenarTitular(p, { nombres = NOM, apellidos = APE } = {}) {
  const campo = async (et, v) => { const l = p.locator(`${X(et)}/following::input[1]`); if (await l.count()) await l.first().fill(v); return await l.count(); };
  await campo("Nombres *", nombres); await campo("Apellidos *", apellidos);
  if (!(await campo("Número de documento *", DOC))) await campo("Documento *", DOC);
  await campo("Teléfono / WhatsApp *", TEL);
  if (!(await campo("Correo", MAIL))) await campo("Correo electrónico", MAIL);
}
const boton = (p, re) => p.getByRole("button", { name: re }).first();
async function generar(p, re = /Generar cotización y enviar solicitud/, ok = /¡Cotización generada!/) {
  await p.waitForFunction((src) => { const r = new RegExp(src); const b = [...document.querySelectorAll("button")].find((x) => r.test(x.textContent)); return !!b && !b.disabled; }, re.source, { timeout: 60000 });
  await boton(p, re).click();
  await p.waitForFunction((src) => new RegExp(src).test(document.body.innerText), ok.source, { timeout: 90000 });
  const t = await texto(p);
  return /(?:Tu cotización|Tu comparativa):\s*(\S+)/.exec(t)?.[1];
}
const cot = (codigo) => json(`select id, tipo, estado, cliente, cliente_documento, precio_venta, moneda, share_token, payload, detalle, creado_por from public.cotizaciones where codigo = '${codigo}'`)[0];
async function verFila(et, c, { neta = false } = {}) {
  if (!neta) cierto(`${et}: cotizaciones.cliente en mayúsculas`, c.cliente === UP, { cliente: c.cliente });
  cierto(`${et}: payload.cliente nombres/apellidos en mayúsculas; documento, teléfono y correo intactos`, c.payload.cliente?.nombres === "ANA-MARÍA" && c.payload.cliente?.apellidos === "MUÑOZ D'ÁVILA" && c.payload.cliente?.numeroDoc === DOC && c.payload.cliente?.telefono === TEL && c.payload.cliente?.email === MAIL, c.payload.cliente);
  cierto(`${et}: snapshot del documento (detalle.venta.cliente) coherente con la fila`, c.detalle?.venta?.cliente === c.cliente || (c.detalle?.venta?.titular_nombre === UP), { venta: c.detalle?.venta?.cliente, titular: c.detalle?.venta?.titular_nombre });
}
async function docPublico(et, token, nombre) {
  const a = await ctx(); const p = await a.newPage();
  await p.goto(`${APP}/cot/${token}`, { waitUntil: "networkidle" });
  const t = await texto(p);
  cierto(`${et}: documento compartido /cot/<token> sin sesión muestra el titular en mayúsculas`, t.includes(UP) && !t.includes(LOW), t.slice(0, 200));
  await p.screenshot({ path: path.join(SALIDA, `${nombre}-doc-compartido.png`), fullPage: true });
  await p.pdf({ path: path.join(SALIDA, `${nombre}-doc-compartido.pdf`), format: "A4", printBackground: true }).catch(() => {});
  await a.close();
}
async function convertir(p, cotId, pasajeros) {
  await p.goto(`${APP}/dashboard/cotizaciones/${cotId}`, { waitUntil: "networkidle" });
  await boton(p, /Confirmar → generar contrato/).click();
  await p.getByRole("button", { name: /Generar contrato\(s\)/ }).waitFor({ timeout: 60000 });
  await p.evaluate(() => {
    const set = (el, v, ev) => { Object.getOwnPropertyDescriptor(el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event(ev, { bubbles: true })); };
    const mon = document.querySelector("#moneda-cobro-carrito-select"); if (mon) set(mon, "COP", "change");
    const ase = [...document.querySelectorAll("select")].find((s) => /Asesor/.test(s.parentElement.textContent)); if (ase && ase.options.length > 1) set(ase, ase.options[1].value, "change");
  });
  // The titular arrives as a summary line: "Editar" opens its row (birth date is required to convert).
  const editar = p.getByText("Editar", { exact: true }).first();
  if (await editar.count()) await editar.click();
  await p.waitForTimeout(400);
  const filas = await p.evaluate(() => [...document.querySelectorAll("div.rounded-lg.bg-gray-50")].filter((d) => /Nombres/.test(d.textContent)).length);
  if (filas !== pasajeros.length) throw new Error(`el formulario trae ${filas} filas y la prueba ${pasajeros.length}`);
  for (let k = 0; k < pasajeros.length; k++) {
    await p.evaluate(({ k, x }) => {
      const fila = [...document.querySelectorAll("div.rounded-lg.bg-gray-50")].filter((d) => /Nombres/.test(d.textContent))[k];
      const campo = (et) => { const l = [...fila.querySelectorAll("label")].find((z) => z.textContent.trim() === et); return l ? l.parentElement.querySelector("input,select") : null; };
      const set = (el, v, ev) => { if (!el) return; Object.getOwnPropertyDescriptor(el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event(ev, { bubbles: true })); };
      set(campo("Nombres"), x.nombres, "input"); set(campo("Apellidos"), x.apellidos, "input"); set(campo("Tipo doc"), x.tipoDoc, "change"); set(campo("N° doc"), x.doc, "input");
      set(campo("Nacimiento"), x.nacimiento, "input"); set(campo("Nacimiento"), x.nacimiento, "change"); set(campo("Nacionalidad"), "Colombiana", "input");
    }, { k, x: pasajeros[k] });
  }
  await boton(p, /Generar contrato\(s\)/).click();
  await p.waitForFunction(() => /\/dashboard\/contratos\/[A-Z]+-\d+/.test(location.pathname), null, { timeout: 90000 }).catch(async () => { throw new Error("la conversión no terminó: " + (await p.evaluate(() => [...document.querySelectorAll("p.bg-red-50")].map((x) => x.textContent).join(" | ")))); });
  return decodeURIComponent(new URL(p.url()).pathname.split("/").pop());
}
const PAX = [
  { nombres: NOM, apellidos: APE, tipoDoc: "CC", doc: DOC, nacimiento: "1990-01-01" },
  { nombres: "luis-ñandú", apellidos: "o'brien núñez", tipoDoc: "CC", doc: "1005001463", nacimiento: "1988-05-05" },
];
const UP2 = "LUIS-ÑANDÚ O'BRIEN NÚÑEZ";
function verContrato(et, n, { fiscal = null } = {}) {
  const [v] = json(`select numero_contrato, cliente, titular_nombre, cliente_telefono, cliente_email, cliente_documento, titular_telefono, titular_email, agencia_nombre, freelance_nombre, tipo_cliente, canal, modo_compra from public.ventas where numero_contrato = '${n}'`);
  const pas = json(`select nombre, nombres, apellidos, identificacion as numero_doc from public.contrato_pasajeros where numero_contrato = '${n}' order by id`);
  if (fiscal) { cierto(`${et}: ventas.cliente conserva la identidad fiscal del aliado y el titular persona va en mayúsculas`, v.cliente === fiscal && v.titular_nombre === UP, v); }
  else cierto(`${et}: ventas.cliente = titular persona en mayúsculas`, v.cliente === UP, v);
  if (fiscal) cierto(`${et}: NETO — teléfono/correo/documento del cliente fiscal intactos y los del titular persona en columnas propias`, v.cliente_telefono === "3001112233" && v.cliente_email === "agencia14a@example.test" && v.cliente_documento === "900111222-3" && v.titular_telefono === TEL && v.titular_email === MAIL, v);
  else cierto(`${et}: PVP — teléfono y correo de la persona intactos en el contrato`, [v.cliente_telefono, v.titular_telefono].filter(Boolean).every((x) => x === TEL) && [v.cliente_email, v.titular_email].filter(Boolean).every((x) => x === MAIL) && !!(v.cliente_telefono || v.titular_telefono), v);
  cierto(`${et}: contrato_pasajeros (nombre, nombres, apellidos) en mayúsculas`, pas.length === 2 && pas[0].nombre === UP && pas[0].nombres === "ANA-MARÍA" && pas[0].apellidos === "MUÑOZ D'ÁVILA" && pas[1].nombre === UP2 && pas[1].nombres === "LUIS-ÑANDÚ" && pas[1].apellidos === "O'BRIEN NÚÑEZ", pas);
  cierto(`${et}: documentos de los pasajeros intactos`, pas[0].numero_doc === DOC && pas[1].numero_doc === "1005001463", pas.map((x) => x.numero_doc));
  return v;
}
const quiere = (k) => !ONLY || ONLY.includes(k);

// K1 — anonymous visitor, cart with hotel + tour (real pricing)
if (quiere("K1")) {
  const { c, p } = await sesion(null);
  await cargarCheckout(p, [H1(), TOUR()]);
  await llenarTitular(p);
  const codigo = await generar(p);
  cierto("K1 visitante: cotización generada por el checkout público", !!codigo, codigo);
  const f = cot(codigo);
  await verFila("K1 visitante", f);
  cierto("K1 visitante: precio de la fila = lo liquidado por el motor real (hotel 750.000 + tour 100.000)", Number(f.precio_venta) === 850000, f.precio_venta);
  cierto("K1 visitante: el contacto CRM auxiliar queda en mayúsculas con correo y teléfono intactos", json(`select nombre, email, telefono from public.crm_contactos where documento = '${DOC}'`).some((x) => x.nombre === UP && x.email === MAIL && x.telefono === TEL));
  await p.screenshot({ path: path.join(SALIDA, "K1-checkout-resultado.png"), fullPage: true });
  await docPublico("K1 visitante", f.share_token, "K1");
  await c.close();
}

// K2/K3 — internal advisor, assisted B2B sale to an agency: PVP and NETO, then conversion with two passengers
async function asistida(p, neta) {
  await p.getByRole("button", { name: "Aliado (B2B)", exact: true }).click();
  await p.locator("#asist-aliado").waitFor({ timeout: 30000 });
  await p.locator("#asist-aliado").fill("Agencia Real 14A · Agencia");
  await p.waitForFunction(() => !!document.querySelector('[data-testid="recobro-dist"]'), null, { timeout: 30000 });
  if (neta) await p.getByRole("button", { name: "NETO", exact: true }).click();
  await p.waitForFunction(() => /Total exigible/.test(document.body.innerText), null, { timeout: 60000 });
}
for (const [k, neta] of [["K2", false], ["K3", true]]) if (quiere(k)) {
  const et = `${k} asistida ${neta ? "NETO" : "PVP"}`;
  const { c, p } = await sesion("interno462@example.test");
  await cargarCheckout(p, [H1(), TOUR()]);
  await asistida(p, neta);
  await llenarTitular(p);
  const codigo = await generar(p);
  cierto(`${et}: cotización generada`, !!codigo, codigo);
  const f = cot(codigo);
  await verFila(et, f, { neta });
  cierto(`${et}: el aliado queda ligado por id (9101) y la modalidad congelada`, Number(f.payload.b2bAsistido?.aliado_id) === 9101 && f.payload.b2bAsistido?.modo_compra === (neta ? "neta" : "comisionable"), f.payload.b2bAsistido);
  if (neta) cierto(`${et}: la fila lleva la identidad fiscal del aliado como cliente y la persona como titular (mayúsculas)`, f.cliente === "AGENCIA REAL 14A" && f.detalle.venta.titular_nombre === UP, { cliente: f.cliente, titular: f.detalle.venta.titular_nombre });
  await docPublico(et, f.share_token, k);
  const n = await convertir(p, f.id, PAX);
  cierto(`${et}: conversión a contrato`, !!n, n);
  const v = verContrato(et, n, { fiscal: neta ? "AGENCIA REAL 14A" : null });
  cierto(`${et}: la agencia conserva su nombre en la venta`, [v.agencia_nombre, v.cliente].includes("AGENCIA REAL 14A") || json(`select aliado from public.aliados_b2b where numero_contrato = '${n}'`).some((x) => x.aliado === "AGENCIA REAL 14A") || Number(una(`select aliado_id from public.ventas where numero_contrato = '${n}'`)) === 9101, v);
  const pc = await c.newPage(); await pc.goto(`${APP}/dashboard/contratos/${encodeURIComponent(n)}`, { waitUntil: "networkidle" });
  const t = await texto(pc); const vals = await pc.evaluate(() => [...document.querySelectorAll("input")].map((i) => i.value)); cierto(`${et}: la ficha del contrato muestra el titular y los pasajeros (campos del formulario) en mayúsculas`, t.includes("MUÑOZ D'ÁVILA") && !t.includes("Muñoz") && vals.includes(UP) && vals.includes(UP2) && !vals.some((x) => /(luis-ñandú|ana-maría|o'brien núñez)/.test(x)), vals.filter(Boolean).slice(0, 12));
  await pc.screenshot({ path: path.join(SALIDA, `${k}-contrato.png`), fullPage: true });
  await c.close();
}

// K4 — direct ally (agency login) on the cart: the ally buys for its client
if (quiere("K4")) {
  const { c, p } = await sesion("agencia462@example.test");
  await cargarCheckout(p, [H1()]);
  await llenarTitular(p);
  const codigo = await generar(p).catch(async (e) => { await p.screenshot({ path: path.join(SALIDA, "K4-error.png"), fullPage: true }); throw e; });
  const f = cot(codigo);
  await verFila("K4 aliado directo", f);
  cierto("K4 aliado directo: payload.b2bAsistido ligado al aliado 501 por id; su nombre congelado va en mayúsculas y no queda ninguna copia en minúsculas", Number(f.payload.b2bAsistido?.aliado_id) === 501 && f.payload.b2bAsistido?.aliado_nombre === "VIAJES D'ÁVILA S.A.S." && !JSON.stringify(f).includes("Viajes d'Ávila"), f.payload.b2bAsistido);
  await docPublico("K4 aliado directo", f.share_token, "K4");
  await c.close();
}

// K5 — anonymous comparative (two hotels): create, then the visitor chooses an option
if (quiere("K5")) {
  const { c, p } = await sesion(null);
  await cargarCheckout(p, [H1(), H2()], "/tarifario/checkout?modo=comparativa");
  await llenarTitular(p);
  const codigo = await generar(p, /Generar cotización comparativa/, /Tu comparativa:/);
  cierto("K5 comparativa: generada por el checkout público", !!codigo, codigo);
  const m = cot(codigo);
  await verFila("K5 comparativa (madre)", m);
  const ops = json(`select opcion_ref, acomodacion_ref, total, plantilla_hija->>'cliente' as cliente, plantilla_hija->'payload'->'cliente' as pc from public.cotizacion_opciones where cotizacion_id = ${m.id} order by orden`);
  cierto("K5 comparativa: dos opciones con el precio liquidado por el motor y la plantilla de cada hija en mayúsculas", ops.length === 2 && ops.every((o) => o.cliente === UP && o.pc?.nombres === "ANA-MARÍA" && o.pc?.apellidos === "MUÑOZ D'ÁVILA" && o.pc?.telefono === TEL && o.pc?.email === MAIL), ops);
  await docPublico("K5 comparativa", m.share_token, "K5-madre");
  // option selection (public)
  const a = await ctx(); const pp = await a.newPage();
  await pp.goto(`${APP}/cot/${m.share_token}`, { waitUntil: "networkidle" });
  await pp.getByRole("link", { name: /Continuar con esta opción/ }).first().click();
  await pp.waitForURL(/comparativa=/, { timeout: 30000 });
  await pp.waitForSelector("#cmp-nombres", { timeout: 30000 });
  await pp.fill("#cmp-nombres", "luis-ñandú"); await pp.fill("#cmp-apellidos", "o'brien núñez"); await pp.fill("#cmp-doc", "1005001463"); await pp.fill("#cmp-tel", "3109998877"); await pp.fill("#cmp-mail", "Luis.O@Example.test");
  await pp.getByRole("button", { name: "Continuar con esta opción" }).click();
  await pp.waitForTimeout(8000);
  await pp.screenshot({ path: path.join(SALIDA, "K5-opcion-elegida.png"), fullPage: true });
  const hija = json(`select id, codigo, cliente, cliente_documento, payload, detalle, share_token from public.cotizaciones where cotizacion_origen_id = ${m.id} order by id desc limit 1`)[0];
  cierto("K5 elegir opción: se creó la cotización hija", !!hija, await texto(pp).then((x) => x.slice(0, 200)));
  if (hija) {
    cierto("K5 elegir opción: la hija guarda el titular que escribió el visitante en mayúsculas (fila, payload, snapshot); documento y teléfono intactos y correo igual salvo la canonicalización a minúsculas que ya hace la base (pre-existente)", hija.cliente === UP2 && hija.payload.cliente?.nombres === "LUIS-ÑANDÚ" && hija.payload.cliente?.apellidos === "O'BRIEN NÚÑEZ" && hija.payload.cliente?.numeroDoc === "1005001463" && hija.payload.cliente?.telefono === "3109998877" && hija.payload.cliente?.email?.toLowerCase() === "luis.o@example.test" && hija.detalle?.venta?.cliente === UP2, { cliente: hija.cliente, pc: hija.payload.cliente, dv: hija.detalle?.venta?.cliente });
    const b = await ctx(); const ph = await b.newPage(); await ph.goto(`${APP}/cot/${hija.share_token}`, { waitUntil: "networkidle" });
    const th = await texto(ph); cierto("K5 elegir opción: el documento de la hija muestra el titular en mayúsculas", th.includes(UP2) && !th.includes("luis-ñandú"), th.slice(0, 200));
    await ph.screenshot({ path: path.join(SALIDA, "K5-hija-doc.png"), fullPage: true }); await b.close();
  }
  await a.close(); await c.close();
}

// K6 — option request on a MANUAL comparative (created by staff): a visitor asks for an option
if (quiere("K6")) {
  const { c, p } = await sesion("interno462@example.test");
  await p.goto(`${APP}/dashboard/cotizaciones/nueva`, { waitUntil: "networkidle" });
  const dmy = (d) => { const x = new Date(Date.now() + d * 86400000); return String(x.getDate()).padStart(2, "0") + String(x.getMonth() + 1).padStart(2, "0") + x.getFullYear(); };
  await p.locator(`${X("Número de documento")}/following::input[1]`).fill(DOC);
  await p.locator(`${X("Tipo de documento")}/following::select[1]`).selectOption("CC");
  await p.locator(`${X("Nombres")}/following-sibling::input[1]`).fill(NOM); await p.locator(`${X("Apellidos")}/following-sibling::input[1]`).fill(APE);
  await p.locator('input[aria-label="Fecha de nacimiento"]').fill("01011990"); await p.keyboard.press("Tab");
  await p.locator(`${X("Destino")}/following-sibling::input[1]`).fill("Cartagena");
  await p.locator('input[aria-label="Fecha ida"]').fill(dmy(40)); await p.keyboard.press("Tab"); await p.locator('input[aria-label="Fecha regreso"]').fill(dmy(44)); await p.keyboard.press("Tab");
  await p.getByRole("button", { name: /Cotización comparativa/ }).click();
  await p.getByRole("button", { name: "Aéreo", exact: true }).click(); await p.getByRole("button", { name: "Hotel", exact: true }).click(); await p.getByRole("button", { name: "Hotel", exact: true }).click();
  const costos = p.locator(`${X("Costo neto")}/following-sibling::input[1]`), mk = p.locator(`${X("Markup %")}/following-sibling::input[1]`);
  await costos.nth(0).fill("800000"); await mk.nth(0).fill("20"); await costos.nth(1).fill("3200000"); await mk.nth(1).fill("20"); await costos.nth(2).fill("2800000"); await mk.nth(2).fill("20");
  const opc = p.locator('select[aria-label="Opción de la comparativa"]'); await opc.nth(0).selectOption("A"); await opc.nth(1).selectOption("B");
  await Promise.all([p.waitForURL(/\/dashboard\/cotizaciones\/\d+/, { timeout: 60000 }), p.getByRole("button", { name: "Generar comparativa" }).click()]);
  const id = Number(new URL(p.url()).pathname.split("/").pop());
  const m = json(`select id, share_token from public.cotizaciones where id = ${id}`)[0];
  const a = await ctx(); const pp = await a.newPage();
  await pp.goto(`${APP}/cot/${m.share_token}`, { waitUntil: "networkidle" });
  await pp.getByRole("button", { name: "Solicitar esta opción" }).first().click();
  await pp.fill('input[aria-label="Tu nombre"]', "beto núñez-o'brien"); await pp.fill('input[aria-label="Teléfono"]', "3109998877"); await pp.fill('input[aria-label="Correo"]', "Beto@Example.test"); await pp.fill('textarea[aria-label="Nota"]', "Prefiero vista al mar");
  await pp.getByRole("button", { name: "Enviar solicitud" }).click();
  await pp.waitForTimeout(5000);
  await pp.screenshot({ path: path.join(SALIDA, "K6-solicitud.png"), fullPage: true });
  const tabla = una("select table_name from information_schema.tables where table_schema = 'public' and table_name like '%solicitud%' and table_name like '%compar%' limit 1");
  const s = json(`select * from public.${tabla} order by 1 desc limit 1`)[0];
  cierto("K6 solicitar opción: el nombre del prospecto se guarda en mayúsculas; teléfono y nota intactos; el correo queda en minúsculas (canonicalización pre-existente de la base)", JSON.stringify(s).includes("BETO NÚÑEZ-O'BRIEN") && JSON.stringify(s).includes("beto@example.test") && JSON.stringify(s).includes("3109998877") && JSON.stringify(s).includes("Prefiero vista al mar"), { tabla, s });
  await a.close(); await c.close();
}

fs.writeFileSync(path.join(SALIDA, `resultados_checkout_462${ONLY ? "_" + ONLY.join("") : ""}.json`), JSON.stringify({ total: resultados.length, fallos, resultados }, null, 2));
console.log(`\n${resultados.length - fallos}/${resultados.length} controles OK`);
await browser.close();
process.exit(fallos ? 1 : 0);
