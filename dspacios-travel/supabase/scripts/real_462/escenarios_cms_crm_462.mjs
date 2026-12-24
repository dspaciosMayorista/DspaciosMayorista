// PR #462 — last two universal-name write boundaries through the real UI on the PRODUCTION BUILD: CMS testimonial author (create, explicit edit, activate toggle on a historical row)
// and the CRM e-mail sender display name. Real GoTrue login, PostgREST, PostgreSQL; synthetic data.
// Usage: node escenarios_cms_crm_462.mjs <cfg dir> <pg container> <db> <out dir (outside Git)>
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
const campo = (t) => `xpath=//label[normalize-space()="${t}"]/following::*[self::input or self::textarea][1]`;
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 2000 } }); const p = await ctx.newPage();
await p.goto(`${APP}/login`, { waitUntil: "networkidle" }); await p.fill("#email", "interno462@example.test"); await p.fill("#password", U.clave);
await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 }), p.click('form button[type="submit"]')]); await p.waitForLoadState("networkidle");

// CMS testimonials
const COM = "Excelente servicio; Hotel Sol en Cartagena. Contacto: maria@example.test 3001234567";
try {
  sql("delete from public.web_testimonios where comentario like 'R462 %' or nombre ilike '%ñúñez%'");
  sql("insert into public.web_testimonios (nombre, ubicacion, rating, comentario, orden, activo) values ('Pedro Gómez histórico', 'Cali', 5, 'R462 histórico', 99, false)");
  await p.goto(`${APP}/cms`, { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Testimonios" }).click(); await p.waitForTimeout(800);
  await p.locator(campo("Nombre *")).fill("maría-josé ñúñez d'ávila");
  await p.locator(campo("Ubicación")).fill("Medellín, Antioquia");
  await p.locator(campo("Comentario *")).fill("R462 " + COM);
  await p.getByRole("button", { name: "Agregar testimonio" }).click(); await p.waitForTimeout(3000);
  const [a] = json("select nombre, ubicacion, comentario, rating from public.web_testimonios where comentario like 'R462 Excelente%' order by id desc limit 1");
  cierto("CMS testimonio (UI, crear): autor en mayúsculas con tildes/ñ/apóstrofo", a?.nombre === "MARÍA-JOSÉ ÑÚÑEZ D'ÁVILA", a);
  cierto("CMS testimonio (UI, crear): ciudad y comentario (con correo y teléfono) quedan como se escribieron", a?.ubicacion === "Medellín, Antioquia" && a?.comentario === "R462 " + COM, a);
  // Explicit edit of the new row
  await p.getByRole("button", { name: "Editar" }).first().click(); await p.waitForTimeout(500);
  await p.locator(campo("Nombre *")).fill("maría josé ñúñez peña");
  await p.getByRole("button", { name: "Guardar cambios" }).click(); await p.waitForTimeout(3000);
  const [b] = json("select nombre, comentario from public.web_testimonios where comentario like 'R462 Excelente%' order by id desc limit 1");
  cierto("CMS testimonio (UI, edición explícita): autor en mayúsculas; comentario intacto", b?.nombre === "MARÍA JOSÉ ÑÚÑEZ PEÑA" && b?.comentario === "R462 " + COM, b);
  // Toggle of a historical row must not rewrite its name
  const fila = p.locator("div,li,tr").filter({ hasText: "Pedro Gómez histórico" }).last();
  await fila.getByRole("button").filter({ hasText: /activ/i }).first().click().catch(() => null); await p.waitForTimeout(2500);
  const [h] = json("select nombre, activo from public.web_testimonios where comentario = 'R462 histórico'");
  cierto("CMS testimonio (UI): activar/desactivar un testimonio histórico NO reescribe su nombre (queda como se guardó)", h?.nombre === "Pedro Gómez histórico", h);
  await p.screenshot({ path: path.join(SALIDA, "cms-testimonios.png"), fullPage: true });
} catch (e) { cierto("CMS testimonio (UI): recorrido sin excepciones", false, String(e?.message ?? e).slice(0, 500)); }

// CRM e-mail sender
const FIRMA = '<p style="color:#1D7C9A">Saludos,<br/>María — <a href="https://Ejemplo.test/Contacto">sitio</a> 3001234567</p>';
try {
  await p.goto(`${APP}/crm/email`, { waitUntil: "networkidle" });
  await p.locator(campo("Correo remitente (verificado en el proveedor)")).fill("Ventas@DspaciosTravel.com");
  await p.locator(campo("Nombre remitente")).fill("d'spacios travel · equipo ñandú");
  await p.locator(campo("Responder a (reply-to)")).fill("Reply.To@Example.test");
  await p.locator(campo("API Key del proveedor")).fill("re_AbC123_xYz");
  await p.locator(campo("Firma / pie de los correos (HTML)")).fill(FIRMA);
  await p.getByRole("button", { name: "Guardar configuración" }).click(); await p.waitForTimeout(3000);
  const [c] = json("select remitente_nombre, remitente_email, responder_a, api_key, firma_html from public.crm_email_config where id = 1");
  cierto("CRM remitente (UI): nombre visible en mayúsculas con tildes/ñ/apóstrofo", c?.remitente_nombre === "D'SPACIOS TRAVEL · EQUIPO ÑANDÚ", c);
  cierto("CRM remitente (UI): correo remitente, reply-to, API key y firma HTML exactamente como se escribieron", c?.remitente_email === "Ventas@DspaciosTravel.com" && c?.responder_a === "Reply.To@Example.test" && c?.api_key === "re_AbC123_xYz" && c?.firma_html === FIRMA, c);
  await p.screenshot({ path: path.join(SALIDA, "crm-email-config.png"), fullPage: true });
} catch (e) { cierto("CRM remitente (UI): recorrido sin excepciones", false, String(e?.message ?? e).slice(0, 500)); }

fs.writeFileSync(path.join(SALIDA, "resultados_cms_crm_462.json"), JSON.stringify({ total: resultados.length, fallos, resultados }, null, 2));
console.log(`\n${resultados.length - fallos}/${resultados.length} controles OK`);
await browser.close(); process.exit(fallos ? 1 : 0);
