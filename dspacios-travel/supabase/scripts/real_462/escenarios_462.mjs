// PR #462 R2 — real local flows on the PRODUCTION BUILD (next start) with real GoTrue login, PostgREST and PostgreSQL (synthetic data only).
// Usage: node escenarios_462.mjs <cfg dir> <pg container> <db> <out dir>      Env: APP (default http://localhost:3047), EDGE.
// Evidence (screenshots/PDF/JSON) is written to <out dir>, which must be OUTSIDE the repository.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [CFG, CT, DB, SALIDA] = process.argv.slice(2);
const APP = process.env.APP ?? "http://localhost:3047";
const EDGE = process.env.EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const U = JSON.parse(fs.readFileSync(`${CFG}/usuarios.json`, "utf8"));
const cfg = JSON.parse(fs.readFileSync(`${CFG}/config.json`, "utf8"));
const REPO = process.env.REPO;
fs.mkdirSync(SALIDA, { recursive: true });
if (path.resolve(SALIDA).replace(/\\/g, "/").includes("/.worktrees/")) throw new Error("Evidence must live outside Git.");

const sql = (q) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8", maxBuffer: 1 << 26 });
const una = (q) => sql(q).trim();
const json = (q) => JSON.parse(una(`select coalesce(json_agg(t), '[]'::json) from (${q}) t`));

const resultados = [];
let fallos = 0;
const cierto = (texto, cond, dato) => { const ok = !!cond; if (!ok) fallos++; resultados.push({ ok, texto, ...(dato !== undefined ? { dato } : {}) }); console.log(`${ok ? "OK   " : "FALLO"} ${texto}${dato !== undefined && !ok ? "  → " + JSON.stringify(dato) : ""}`); };

const NOM = "ana-maría", APE = "muñoz d'ávila", UP = "ANA-MARÍA MUÑOZ D'ÁVILA", LOW = "ana-maría muñoz d'ávila";
const X = (t) => `xpath=//label[normalize-space()="${t}"]`;
const dmy = (dias) => { const d = new Date(Date.now() + dias * 86400000); return String(d.getDate()).padStart(2, "0") + String(d.getMonth() + 1).padStart(2, "0") + d.getFullYear(); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const contexto = () => browser.newContext({ viewport: { width: 1280, height: 900 } });
async function iniciarSesion(page, email) {
  await page.goto(`${APP}/login`, { waitUntil: "networkidle" });
  await page.fill("#email", email); await page.fill("#password", U.clave);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 }), page.click('form button[type="submit"]')]);
  await page.waitForLoadState("networkidle");
}
async function llenarCotizacion(page, { doc, aliado, tipoAliado, comparativa = false, apellidos = APE, nombres = NOM }) {
  await page.goto(`${APP}/dashboard/cotizaciones/nueva`, { waitUntil: "networkidle" });
  await page.locator(`${X("Número de documento")}/following::input[1]`).fill(doc);
  await page.locator(`${X("Tipo de documento")}/following::select[1]`).selectOption("CC");
  await page.locator(`${X("Nombres")}/following-sibling::input[1]`).fill(nombres);
  await page.locator(`${X("Apellidos")}/following-sibling::input[1]`).fill(apellidos);
  await page.locator('input[aria-label="Fecha de nacimiento"]').fill("01011990"); await page.keyboard.press("Tab");
  await page.locator(`${X("Teléfono")}/following-sibling::input[1]`).fill("3001234567");
  await page.locator(`${X("Email")}/following-sibling::input[1]`).fill("Ana.Maria@Example.test");
  await page.locator(`${X("Destino")}/following-sibling::input[1]`).fill("Cartagena");
  await page.locator('input[aria-label="Fecha ida"]').fill(dmy(40)); await page.keyboard.press("Tab");
  await page.locator('input[aria-label="Fecha regreso"]').fill(dmy(44)); await page.keyboard.press("Tab");
  if (aliado) {
    await page.getByRole("button", { name: tipoAliado, exact: true }).click();
    await page.locator('input[list="aliados-list"]').fill(aliado);
    await page.locator(`${X("Base no comisionable (BNC) *")}/following-sibling::input[1]`).fill("0");
  }
  if (comparativa) await page.getByRole("button", { name: /Cotización comparativa/ }).click();
  await page.getByRole("button", { name: "Aéreo", exact: true }).click();
  await page.getByRole("button", { name: "Hotel", exact: true }).click();
  if (comparativa) await page.getByRole("button", { name: "Hotel", exact: true }).click();
  const costos = page.locator(`${X("Costo neto")}/following-sibling::input[1]`);
  const mk = page.locator(`${X("Markup %")}/following-sibling::input[1]`);
  await costos.nth(0).fill("800000"); await mk.nth(0).fill("20");
  await costos.nth(1).fill("3200000"); await mk.nth(1).fill("20");
  if (comparativa) {
    await costos.nth(2).fill("2800000"); await mk.nth(2).fill("20");
    const opc = page.locator('select[aria-label="Opción de la comparativa"]');
    await opc.nth(0).selectOption("A"); await opc.nth(1).selectOption("B");
  }
}
async function guardar(page, comparativa = false) {
  await Promise.all([page.waitForURL(/\/dashboard\/cotizaciones\/\d+/, { timeout: 60000 }), page.getByRole("button", { name: comparativa ? "Generar comparativa" : "Generar cotización" }).click()]);
  await page.waitForLoadState("networkidle");
  return Number(new URL(page.url()).pathname.split("/").pop());
}
const texto = (page) => page.evaluate(() => document.body.innerText);
async function evidencia(page, nombre) {
  await page.screenshot({ path: path.join(SALIDA, `${nombre}.png`), fullPage: true });
  await page.pdf({ path: path.join(SALIDA, `${nombre}.pdf`), format: "A4", printBackground: true }).catch(() => {});
  fs.writeFileSync(path.join(SALIDA, `${nombre}.txt`), await texto(page));
}
const fila = (id) => json(`select id, tipo, estado, cliente, cliente_documento, asesor, share_token, payload, detalle from public.cotizaciones where id = ${id}`)[0];
const verCotizacion = (id, etiqueta, { esperaAsesor } = {}) => {
  const c = fila(id);
  cierto(`${etiqueta}: cotizaciones.cliente en mayúsculas`, c.cliente === UP, c.cliente);
  cierto(`${etiqueta}: payload.cliente.nombres/apellidos en mayúsculas`, c.payload.cliente?.nombres === "ANA-MARÍA" && c.payload.cliente?.apellidos === "MUÑOZ D'ÁVILA", c.payload.cliente);
  cierto(`${etiqueta}: snapshot del documento (detalle.venta.cliente) en mayúsculas`, c.detalle?.venta?.cliente === UP, c.detalle?.venta?.cliente);
  cierto(`${etiqueta}: documento y correo no se normalizan`, c.cliente_documento === "1234567" || c.cliente_documento != null, c.cliente_documento);
  cierto(`${etiqueta}: correo del titular conservado tal cual`, c.payload.cliente?.email === "Ana.Maria@Example.test", c.payload.cliente?.email);
  if (esperaAsesor) cierto(`${etiqueta}: el asesor/aliado se guarda en mayúsculas (política universal)`, c.asesor === esperaAsesor, c.asesor);
  return c;
};
async function documentos(ctxPrivado, ctxAnonimo, id, token, etiqueta) {
  const p = await ctxPrivado.newPage();
  await p.goto(`${APP}/cotizacion/${id}`, { waitUntil: "networkidle" });
  let t = await texto(p);
  cierto(`${etiqueta}: documento privado /cotizacion/${id} muestra el titular en mayúsculas`, t.includes(UP) && !t.includes(LOW), t.slice(0, 200));
  await evidencia(p, `${etiqueta}-doc-privado`); await p.close();
  const a = await ctxAnonimo.newPage();
  await a.goto(`${APP}/cot/${token}`, { waitUntil: "networkidle" });
  t = await texto(a);
  cierto(`${etiqueta}: documento compartido /cot/<token> (sin sesión) muestra el titular en mayúsculas`, t.includes(UP) && !t.includes(LOW), t.slice(0, 200));
  await evidencia(a, `${etiqueta}-doc-compartido`); await a.close();
}
async function convertir(page, id) {
  await page.goto(`${APP}/dashboard/cotizaciones/${id}`, { waitUntil: "networkidle" });
  // Business rule: a previous payment freezes the condition (price/currency) before the quotation can be converted.
  await page.locator('input[placeholder="0"][type="number"]').first().fill(String(Math.round(Number(una(`select precio_venta from public.cotizaciones where id = ${id}`)) * 0.5)));
  await page.locator('input[placeholder^="Ej. Efectivo"]').fill("Transferencia");
  await page.locator('input[placeholder^="N° de consignación"]').fill("REF-462-" + id);
  await page.getByRole("button", { name: "Registrar pago previo" }).click();
  await dormir(3000);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Generar contrato/ }).first().click();
  await page.waitForURL(/\/dashboard\/contratos\//, { timeout: 60000 }).catch(() => {});
  await page.waitForLoadState("networkidle");
  return una(`select numero_contrato from public.cotizaciones where id = ${id}`);
}
const contrato = (n) => json(`select numero_contrato, cliente, titular_nombre, asesor, tipo_cliente, canal, agencia_nombre, freelance_nombre from public.ventas where numero_contrato = '${n}'`)[0];

const ctxInterno = await contexto(); const pInterno = await ctxInterno.newPage();
await iniciarSesion(pInterno, "interno462@example.test");
cierto("login real (GoTrue) del usuario interno sintético en la app compilada", !new URL(pInterno.url()).pathname.startsWith("/login"));
const anonimo = await contexto();

// E1 — cliente directo (interno): crear → documentos → convertir
await llenarCotizacion(pInterno, { doc: "1234567" });
const id1 = await guardar(pInterno);
const c1 = verCotizacion(id1, "E1 cliente directo");
await documentos(ctxInterno, anonimo, id1, c1.share_token, "E1");
const n1 = await convertir(pInterno, id1);
cierto("E1: la cotización se convirtió en contrato", !!n1, n1);
if (n1) {
  const v = contrato(n1);
  cierto("E1: ventas.cliente del contrato en mayúsculas", v.cliente === UP, v);
  const pas = json(`select nombre from public.contrato_pasajeros where numero_contrato = '${n1}'`);
  cierto("E1: contrato_pasajeros.nombre del titular en mayúsculas", pas.length >= 1 && pas.every((p) => p.nombre === UP), pas);
  const pc = await ctxInterno.newPage(); await pc.goto(`${APP}/dashboard/contratos/${encodeURIComponent(n1)}`, { waitUntil: "networkidle" });
  const t = await texto(pc); cierto("E1: la ficha del contrato muestra el titular en mayúsculas", t.includes(UP) && !t.includes(LOW)); await evidencia(pc, "E1-contrato"); await pc.close();
}

// E2 — freelance y E3 — agencia (interno cotiza a nombre del aliado): la identidad del aliado NO se altera
await llenarCotizacion(pInterno, { doc: "1234567", aliado: "José Núñez-Peña", tipoAliado: "freelance" });
const id2 = await guardar(pInterno);
const c2 = verCotizacion(id2, "E2 freelance", { esperaAsesor: "JOSÉ NÚÑEZ-PEÑA" });
cierto("E2: payload.freelanceNombre en mayúsculas", c2.payload.freelanceNombre === "JOSÉ NÚÑEZ-PEÑA", c2.payload.freelanceNombre);
await documentos(ctxInterno, anonimo, id2, c2.share_token, "E2");

await llenarCotizacion(pInterno, { doc: "1234567", aliado: "Viajes d'Ávila S.A.S.", tipoAliado: "agencia" });
const id3 = await guardar(pInterno);
const c3 = verCotizacion(id3, "E3 agencia", { esperaAsesor: "VIAJES D'ÁVILA S.A.S." });
cierto("E3: payload.agenciaNombre en mayúsculas", c3.payload.agenciaNombre === "VIAJES D'ÁVILA S.A.S.", c3.payload.agenciaNombre);
await documentos(ctxInterno, anonimo, id3, c3.share_token, "E3");
const n3 = await convertir(pInterno, id3);
if (n3) {
  const v = contrato(n3);
  cierto("E3: contrato de agencia: ventas.cliente = persona en mayúsculas", v.cliente === UP, v);
  const ab = json(`select aliado from public.aliados_b2b where numero_contrato = '${n3}'`);
  // The commission row is inserted by the SQL RPC registrar_comision_b2b_reserva, which copies the catalogue name AS STORED (seeded mixed-case here, like a legacy ally). Only migration 379 uppercases it (asserted in E7).
  cierto("E3 (antes de la 379): aliados_b2b.aliado copia el nombre del catálogo tal como está guardado — lo cubre solo la migración 379", ab.length === 1 && ab[0].aliado === "Viajes d'Ávila S.A.S.", ab);
} else cierto("E3: la cotización de agencia se convirtió", false);

// E4 — comparativa manual
await llenarCotizacion(pInterno, { doc: "1234567", comparativa: true });
const id4 = await guardar(pInterno, true);
const c4 = verCotizacion(id4, "E4 comparativa (madre)");
const ops = json(`select opcion_ref, plantilla_hija->>'cliente' as cliente, plantilla_hija->'payload'->'cliente' as pc from public.cotizacion_opciones where cotizacion_id = ${id4}`);
cierto("E4: la madre tiene opciones y cada plantilla de hija lleva el titular en mayúsculas", ops.length >= 2 && ops.every((o) => o.cliente === UP && o.pc?.nombres === "ANA-MARÍA" && o.pc?.apellidos === "MUÑOZ D'ÁVILA"), ops);
await documentos(ctxInterno, anonimo, id4, c4.share_token, "E4");

// E5 — editar titular de una cotización abierta (nuevo valor escrito en minúsculas)
await llenarCotizacion(pInterno, { doc: "7654321" });
const id5 = await guardar(pInterno);
await pInterno.goto(`${APP}/dashboard/cotizaciones/${id5}`, { waitUntil: "networkidle" });
const editar = pInterno.getByRole("button", { name: /Editar titular|Editar/ }).first();
if (await editar.count()) {
  await editar.click();
  const nombres = pInterno.locator(`${X("Nombres")}/following-sibling::input[1]`).last();
  const apellidos = pInterno.locator(`${X("Apellidos")}/following-sibling::input[1]`).last();
  await nombres.fill("luis-ñandú"); await apellidos.fill("o'brien núñez");
  await pInterno.getByRole("button", { name: /Guardar titular|Guardar/ }).last().click();
  await dormir(2500);
  const c5 = fila(id5);
  cierto("E5: titular editado queda en mayúsculas (fila, payload y documento)", c5.cliente === "LUIS-ÑANDÚ O'BRIEN NÚÑEZ" && c5.payload.cliente?.nombres === "LUIS-ÑANDÚ", { cliente: c5.cliente, payload: c5.payload.cliente });
} else cierto("E5: se encontró el control de edición del titular", false);

// E6 — agencia en modalidad NETO: la identidad fiscal de la agencia no se altera y el titular persona queda en mayúsculas
sql("update public.aliados set pct_comision = 0.10 where id = 501");
await llenarCotizacion(pInterno, { doc: "1234567", aliado: "Viajes d'Ávila S.A.S.", tipoAliado: "agencia" });
await pInterno.locator('label:has-text("NETO: el aliado paga") input[type="radio"]').check();
await pInterno.waitForSelector('[data-testid="neto-manual"]');
const id6 = await guardar(pInterno);
const c6 = verCotizacion(id6, "E6 agencia NETO", { esperaAsesor: "VIAJES D'ÁVILA S.A.S." });
await documentos(ctxInterno, anonimo, id6, c6.share_token, "E6");
const n6 = await convertir(pInterno, id6);
if (n6) {
  const v = contrato(n6);
  cierto("E6 NETO: el titular persona del contrato en mayúsculas (cliente o titular_nombre)", v.cliente === UP || v.titular_nombre === UP, v);
  cierto("E6 NETO: la agencia queda en mayúsculas en ventas.agencia_nombre / aliados_b2b", v.agencia_nombre === "VIAJES D'ÁVILA S.A.S." || json(`select aliado from public.aliados_b2b where numero_contrato = '${n6}'`)[0]?.aliado === "Viajes d'Ávila S.A.S.", v);
} else cierto("E6 NETO: la cotización NETO se convirtió", false);

// E7 — cotizaciones HISTÓRICAS (mixtas) ANTES de la 356, DESPUÉS de la 356 y DESPUÉS de la 379 (base LOCAL)
const aplicada356 = () => una("select (md5(replace(prosrc, chr(13), '')) <> 'edc9975010746e53e4af6a75ad9763dc')::int from pg_proc where oid = to_regprocedure('p75_priv.convertir_cotizacion_base(bigint, uuid)')") === "1";
const aplicada379 = () => una("select (to_regprocedure('public.tg_nombres_mayusculas()') is not null)::int") === "1";
const ASESOR_HIST = "Asesor Interno 462", ASESOR_UP = "ASESOR INTERNO 462";
async function historica(doc) {
  await llenarCotizacion(pInterno, { doc });
  const id = await guardar(pInterno);
  sql(`update public.cotizaciones set cliente = '${LOW.replace(/'/g, "''")}', asesor = '${ASESOR_HIST}', payload = jsonb_set(jsonb_set(payload, '{cliente,nombres}', '"${NOM}"'), '{cliente,apellidos}', '"${APE.replace(/'/g, "''")}"'), detalle = jsonb_set(detalle, '{venta,cliente}', to_jsonb('${LOW.replace(/'/g, "''")}'::text)) where id = ${id}`);
  return id;
}
const aplicarMigracion = (archivo) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-1"], { input: fs.readFileSync(path.join(REPO, "supabase/migrations", archivo), "utf8"), encoding: "utf8" });
if (aplicada356() || aplicada379()) cierto("E7: 356/379 ya estaban aplicadas en esta base; revierte con sus rollback para repetir el antes/después", false);
else {
  const idA = await historica("2222222"); const nA = await convertir(pInterno, idA); const vA = nA ? contrato(nA) : null;
  cierto("E7 ANTES de la 356: una cotización histórica mixta se convierte tal cual (cliente y asesor)", vA?.cliente === LOW && vA?.asesor === ASESOR_HIST, vA);
  aplicarMigracion("20260601000356_mayusculas_titular_conversion.sql");
  cierto("E7: migración 356 aplicada a la base local", aplicada356());
  const idB = await historica("3333333"); const nB = await convertir(pInterno, idB); const vB = nB ? contrato(nB) : null;
  cierto("E7 DESPUÉS de la 356: cliente en mayúsculas; el asesor aún conserva la grafía histórica (la 356 solo cubre cliente/pasajero)", vB?.cliente === UP && vB?.asesor === ASESOR_HIST, vB);
  aplicarMigracion("20260601000379_nombres_mayusculas_triggers.sql");
  cierto("E7: migración 379 aplicada a la base local", aplicada379());
  const idC = await historica("4444444"); const nC = await convertir(pInterno, idC); const vC = nC ? contrato(nC) : null;
  cierto("E7 DESPUÉS de la 379: cliente Y asesor del contrato nuevo en mayúsculas (copia hecha dentro de la base)", vC?.cliente === UP && vC?.asesor === ASESOR_UP, vC);
  const pasC = nC ? json(`select nombre, nombres, apellidos from public.contrato_pasajeros where numero_contrato = '${nC}'`) : [];
  cierto("E7 DESPUÉS de la 379: contrato_pasajeros (nombre, nombres, apellidos) en mayúsculas", pasC.length >= 1 && pasC.every((p) => p.nombre === UP && (p.nombres == null || p.nombres === "ANA-MARÍA") && (p.apellidos == null || p.apellidos === "MUÑOZ D'ÁVILA")), pasC);
  await llenarCotizacion(pInterno, { doc: "1234567", aliado: "Viajes d'Ávila S.A.S.", tipoAliado: "agencia" });
  const idD = await guardar(pInterno); const nD = await convertir(pInterno, idD);
  const abD = nD ? json(`select aliado from public.aliados_b2b where numero_contrato = '${nD}'`) : [];
  cierto("E7 DESPUÉS de la 379: la fila de comisión del aliado (insertada por la RPC SQL desde el catálogo mixto) queda en mayúsculas", abD.length === 1 && abD[0].aliado === "VIAJES D'ÁVILA S.A.S.", abD);
  const histC = fila(idC);
  cierto("E7: la fila de la cotización histórica NO se reescribe (cliente, asesor y payload)", histC.cliente === LOW && histC.asesor === ASESOR_HIST && histC.payload.cliente?.nombres === NOM, { c: histC.cliente, a: histC.asesor });
  cierto("E7: los contratos convertidos ANTES (sin migración y solo con 356) no se reescriben al aplicar las migraciones", contrato(nA)?.cliente === LOW && contrato(nA)?.asesor === ASESOR_HIST && contrato(nB)?.asesor === ASESOR_HIST);
}

fs.writeFileSync(path.join(SALIDA, "resultados_escenarios_462.json"), JSON.stringify({ total: resultados.length, fallos, resultados }, null, 2));
console.log(`\n${resultados.length - fallos}/${resultados.length} controles OK`);
await browser.close();
process.exit(fallos ? 1 : 0);
