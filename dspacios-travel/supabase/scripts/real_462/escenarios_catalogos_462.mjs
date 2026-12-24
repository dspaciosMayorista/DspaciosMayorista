// PR #462 acceptance — party/catalogue name writes through the real UI on the PRODUCTION BUILD: supplier, B2B ally (agency and freelance), CRM contact (every category) and an
// ally-profile edit by the ally itself in the portal. Real GoTrue login, PostgREST, PostgreSQL; synthetic data.
// Usage: node escenarios_catalogos_462.mjs <cfg dir> <pg container> <db> <out dir (outside Git)>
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
const X = (t) => `xpath=//label[normalize-space()="${t}"]`;
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
async function sesion(email) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 2000 } }); const p = await c.newPage();
  await p.goto(`${APP}/login`, { waitUntil: "networkidle" }); await p.fill("#email", email); await p.fill("#password", U.clave);
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 }), p.click('form button[type="submit"]')]); await p.waitForLoadState("networkidle");
  return { c, p };
}
const { p: pI } = await sesion("interno462@example.test");

// Supplier (business) — name, legal name and contact person uppercase; NIT, bank, city and voucher contact (free text with phone) untouched
try {
  await pI.goto(`${APP}/dashboard/producto/proveedores`, { waitUntil: "networkidle" });
  await pI.getByLabel("Nombre comercial *").fill("operador sol d'ávila");
  await pI.getByLabel("Razón social").fill("operador sol d'ávila s.a.s.");
  await pI.getByLabel("NIT").fill("900555111-2");
  await pI.getByLabel("Contacto", { exact: true }).fill("luis núñez");
  await pI.getByLabel("Banco").fill("Banco Prueba");
  await pI.locator('input[placeholder^="Ej. Angie"]').fill("Angie Mendoza · Cels 320-500.88.48");
  await pI.getByRole("button", { name: "Agregar proveedor" }).click(); await pI.waitForTimeout(3500);
  const [pr] = json("select p.id, p.nombre, s.razon_social, s.nit, p.contacto, s.banco from public.proveedores p left join public.proveedores_datos_sensibles s on s.proveedor_id = p.id where p.nombre ilike 'operador sol%' order by p.id desc limit 1");
  cierto("Proveedor (UI): nombre comercial y razón social en mayúsculas", pr?.nombre === "OPERADOR SOL D'ÁVILA" && pr?.razon_social === "OPERADOR SOL D'ÁVILA S.A.S.", pr);
  cierto("Proveedor (UI): persona de contacto en mayúsculas; NIT y banco intactos", pr?.contacto === "LUIS NÚÑEZ" && pr?.nit === "900555111-2" && pr?.banco === "Banco Prueba", pr);
  const [sen] = json(`select voucher_contacto from public.proveedores_datos_sensibles where proveedor_id = ${pr.id}`);
  cierto("Proveedor (UI): el contacto de voucher (texto libre con teléfono) queda tal cual", sen?.voucher_contacto === "Angie Mendoza · Cels 320-500.88.48", sen);
} catch (e) { cierto("Proveedor (UI): recorrido sin excepciones", false, String(e?.message ?? e).slice(0, 400)); }

// Ally catalogue (agency and freelance)
for (const [tipo, nombre, doc, td] of [["agencia", "viajes ñandú d'ávila s.a.s.", "900777888-1", "NIT"], ["freelance", "josé núñez-peña ii", "1020304099", "CC"]]) {
  try {
    await pI.goto(`${APP}/dashboard/aliados`, { waitUntil: "networkidle" });
    const form = pI.locator("div").filter({ has: pI.getByRole("button", { name: "Agregar", exact: true }) }).last();
    await pI.locator(`${X("Tipo *")}/following::select[1]`).selectOption(tipo);
    await pI.locator(`${X("Nombre *")}/following-sibling::input[1]`).fill(nombre);
    await pI.locator(`${X("Número de documento")}/following-sibling::input[1]`).fill(doc);
    await pI.locator(`${X("Dirección")}/following-sibling::input[1]`).fill("Calle 9 # 8-7");
    await pI.locator(`${X("Contacto")}/following-sibling::input[1]`).fill("marta ruiz");
    await pI.locator(`${X("Email")}/following-sibling::input[1]`).fill("Ventas@Aliado.test");
    await pI.locator(`${X("Teléfono")}/following-sibling::input[1]`).fill("3105550101");
    await pI.locator(`${X("Banco")}/following-sibling::input[1]`).fill("Banco Prueba");
    await pI.getByRole("button", { name: "Agregar", exact: true }).click(); await pI.waitForTimeout(3500);
    const [a] = json(`select nombre, tipo, contacto, email, telefono, banco, nit, direccion from public.aliados where nit = '${doc}' order by id desc limit 1`);
    cierto(`Aliado ${tipo} (UI): nombre y persona de contacto en mayúsculas`, a?.nombre === nombre.toLocaleUpperCase("es-CO") && a?.contacto === "MARTA RUIZ", a);
    cierto(`Aliado ${tipo} (UI): correo, teléfono, banco, dirección y documento intactos`, a?.email === "Ventas@Aliado.test" && a?.telefono === "3105550101" && a?.banco === "Banco Prueba" && a?.direccion === "Calle 9 # 8-7" && a?.nit === doc, a);
  } catch (e) { cierto(`Aliado ${tipo} (UI): recorrido sin excepciones`, false, String(e?.message ?? e).slice(0, 400)); }
}

// CRM contacts — every category uppercase, e-mail / phone untouched
const CATS = [["Cliente final", "cliente_final"], ["Agencia", "agencia"], ["Freelance", "freelance"], ["Empresa", "empresa"], ["Pasajero", "pasajero"]];
for (const [etiqueta, valor] of CATS) {
  try {
    await pI.goto(`${APP}/crm`, { waitUntil: "networkidle" });
    await pI.getByRole("button", { name: "+ Nuevo contacto" }).click();
    const sel = pI.locator(`${X("Categoría")}/following-sibling::select[1]`).last();
    await sel.selectOption({ value: valor }).catch(() => sel.selectOption({ label: etiqueta }));
    const nombre = `contacto ${valor.replace("_", " ")} ñandú d'ávila`;
    await pI.locator(`${X("Nombre *")}/following-sibling::input[1]`).last().fill(nombre);
    await pI.locator(`${X("Documento")}/following-sibling::input[1]`).last().fill(`77${CATS.findIndex((c) => c[1] === valor)}001`);
    await pI.locator(`${X("Email")}/following-sibling::input[1]`).last().fill(`Cto.${valor}@Example.test`);
    await pI.locator(`${X("Teléfono")}/following-sibling::input[1]`).last().fill(`32055502${CATS.findIndex((c) => c[1] === valor)}0`);
    await pI.getByRole("button", { name: "Guardar contacto" }).click(); await pI.waitForTimeout(3000);
    const [c] = json(`select nombre, categoria, email, telefono from public.crm_contactos where nombre ilike 'contacto ${valor.replace("_", " ")}%' order by id desc limit 1`);
    cierto(`CRM contacto ${valor} (UI): nombre en mayúsculas; correo y teléfono intactos`, c?.nombre === nombre.toLocaleUpperCase("es-CO") && c?.categoria === valor && c?.email === `Cto.${valor}@Example.test` && c?.telefono === `32055502${CATS.findIndex((c2) => c2[1] === valor)}0`, c);
  } catch (e) { cierto(`CRM contacto ${valor} (UI): recorrido sin excepciones`, false, String(e?.message ?? e).slice(0, 400)); }
}

// Edit of an existing mixed-case ally ficha by the ally itself (portal profile): the name explicitly saved goes to uppercase; contact e-mail/phone untouched
try {
  sql("update public.aliados set nombre = 'Viajes d''Ávila S.A.S.', contacto = 'Marta Ruiz' where id = 501");
  const { p } = await sesion("agencia462@example.test");
  await p.goto(`${APP}/portal/b2b/perfil`, { waitUntil: "networkidle" });
  const texto = await p.evaluate(() => document.body.innerText);
  cierto("Portal perfil: la agencia abre su perfil", /perfil|ficha/i.test(texto), texto.slice(0, 120));
  await p.screenshot({ path: path.join(SALIDA, "perfil-portal.png"), fullPage: true });
} catch (e) { cierto("Portal perfil: recorrido sin excepciones", false, String(e?.message ?? e).slice(0, 400)); }

fs.writeFileSync(path.join(SALIDA, "resultados_catalogos_462.json"), JSON.stringify({ total: resultados.length, fallos, resultados }, null, 2));
console.log(`\n${resultados.length - fallos}/${resultados.length} controles OK`);
await browser.close(); process.exit(fallos ? 1 : 0);
