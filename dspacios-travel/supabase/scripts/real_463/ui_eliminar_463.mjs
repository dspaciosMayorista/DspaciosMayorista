// PR #463 · ELIMINAR un soporte rechazado — recorrido REAL en la app COMPILADA (Edge, Playwright) con la pila local (GoTrue, PostgREST, Storage real). Datos sintéticos; solo loopback.
// Reportó el dueño: la interfaz dijo «Soporte eliminado» pero siguió una tarjeta de rechazo accionable y hizo falta un segundo clic. Este script SEPARA las dos causas posibles
// (pantalla desactualizada vs DOS soportes rechazados distintos con el mismo nombre) siguiendo los ids exactos en el DOM, la base y Storage a la vez, y cubre:
//   A) un rechazo, un clic · B) dos soportes con nombre idéntico · C) fallo (Storage caído) y reintento · D/D2) respuesta perdida (el servidor borra, el navegador no la recibe) con verificación OK / fallida
//   E) acción que nunca llega + verificación fallida · F) corrección concurrente · G) lectura de verificación caída en el servidor (R463-UI1).
// Uso: node ui_eliminar_463.mjs <cfg dir> <pg container> <db> <carpeta de salida> <etiqueta: antes|despues>
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [cfgDir, CT, DB, SALIDA, ETQ] = process.argv.slice(2);
if (!ETQ) throw new Error("Uso: node ui_eliminar_463.mjs <cfg dir> <ct> <db> <salida> <etiqueta>");
fs.mkdirSync(SALIDA, { recursive: true });
const cfg = JSON.parse(fs.readFileSync(`${cfgDir}/config.json`, "utf8")); const usuarios = JSON.parse(fs.readFileSync(`${cfgDir}/usuarios.json`, "utf8"));
const APP = `http://localhost:${cfg.puertos.app}`, GW = `http://127.0.0.1:${cfg.puertos.gateway}`;
const sql = (q) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8" }).trim();
const pdf = (m) => Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from(`1 0 obj << /Type /Catalog >> endobj\n% soporte sintetico ${m} ${"x".repeat(200)}\n%%EOF\n`)]);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const resultados = [];
const verificar = (id, d, ok, det = "") => { resultados.push({ id, descripcion: d, ok: !!ok, detalle: String(det).slice(0, 500) }); console.log(`${ok ? "OK    " : "FALLÓ "} ${id} · ${d}${ok ? "" : `\n   ${String(det).slice(0, 500)}`}`); };
const EMAIL = { A: "agencia463@example.test", INT: "gerencia463@example.test" };
const errores = [];

const browser = await chromium.launch({ channel: "msedge", headless: true });
async function sesion(quien) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage(); page.setDefaultTimeout(30000); page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => errores.push(`${quien}: ${e.message}`));
  await page.goto(`${APP}/login`);
  await page.getByRole("tab", { name: quien === "INT" ? /Portal Admin/ : /Portal B2B Agencias/ }).click();
  await page.locator("#email").fill(EMAIL[quien]); await page.locator("#password").fill(usuarios.clave);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
  return { ctx, page };
}
const URL_SOP = `${APP}/portal/b2b/cartera?vista=soportes`;
const tarjeta = (page, num) => page.locator(`#contrato-${num}`);
const idsDom = (page, num) => page.locator(`#contrato-${num} [data-testid^="rechazado-"]`).evaluateAll((els) => els.map((e) => ({ id: Number(e.getAttribute("data-testid").replace("rechazado-", "")), nombre: e.querySelector("p.truncate")?.getAttribute("title") ?? "" })));
const filasDb = (num) => sql(`select id || '|' || vigente || '|' || coalesce(motivo_retiro, '') || '|' || (eliminacion_iniciada_en is not null) || '|' || path from public.contrato_soportes_pago where numero_contrato = '${num}' and archivado_en is null order by id`).split("\n").filter(Boolean).map((l) => { const [id, vigente, motivo, reservado, p] = l.split("|"); return { id: Number(id), vigente: vigente === "true", motivo, reservado: reservado === "true", path: p }; });
const enStorage = (p) => Number(sql(`select count(*) from storage.objects where bucket_id = 'soportes-pago' and name = '${p}'`)) > 0;
const avisosRechazo = (num) => Number(sql(`select count(*) from public.soporte_rechazo_aviso where numero_contrato_al_rechazar = '${num}'`));
const campanaAvisos = (num) => Number(sql(`select count(*) from public.avisos where tipo = 'soporte_pago_rechazado' and numero_contrato = '${num}' and archivado_en is null`));
const foto = (page, n) => page.screenshot({ path: path.join(SALIDA, `${ETQ}-${n}.png`), fullPage: false });

async function subir(page, num, nombre, marca) {
  await page.goto(URL_SOP); const t = tarjeta(page, num); await t.waitFor();
  await t.locator('input[type="file"][tabindex="-1"]').setInputFiles({ name: nombre, mimeType: "application/pdf", buffer: pdf(marca) });
  await t.getByText("Soporte subido.").waitFor({ timeout: 45000 });
}
async function rechazar(page, num, nombre, motivo) {
  await page.goto(`${APP}/dashboard/contratos/${num}?tab=cartera`);
  const fila = page.locator("li").filter({ hasText: nombre }).first();
  await fila.getByRole("button", { name: /Rechazar/ }).click();
  await page.locator('textarea[id^="motivo-"]').fill(motivo);
  await page.getByRole("button", { name: /Confirmar rechazo/ }).click();
  await page.getByText(/Soporte rechazado\./).waitFor({ timeout: 45000 });
}
// Devuelve los ms hasta que la tarjeta de ESE id deja el DOM; -1 si no ocurre o si la página entera se cayó (la tarjeta «desaparece» porque ya no hay página: no cuenta).
async function esperarCaido(page, num, id, ms = 6000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if ((await tarjeta(page, num).count()) === 0) return -1; if (!(await idsDom(page, num)).some((x) => x.id === id)) return Date.now() - t0; await dormir(250); } return -1; }
async function habilitado(page, id, ms = 6000) { const b = page.locator(`[data-testid="rechazado-${id}"]`).getByRole("button", { name: /Eliminar soporte/ }); const t0 = Date.now(); while (Date.now() - t0 < ms) { if ((await b.count()) > 0 && (await b.isEnabled())) return true; await dormir(250); } return false; }
const mensajes = (page, num) => tarjeta(page, num).locator('[role="status"], [role="alert"]').allInnerTexts();
async function storageListo() { for (let i = 0; i < 40; i++) { try { const r = await fetch(`${GW}/storage/v1/bucket`, { headers: { apikey: cfg.serviceKey, authorization: `Bearer ${cfg.serviceKey}` } }); if (r.ok) return true; } catch { /* aún no */ } await dormir(1500); } return false; }

try {
  const a = await sesion("A"), interno = await sesion("INT"); const page = a.page;

  // ───────── A) un rechazo, un clic ─────────
  await subir(page, "DTM-9601", "unico.pdf", "A1"); await rechazar(interno.page, "DTM-9601", "unico.pdf", "Motivo A: el archivo no corresponde.");
  await page.goto(URL_SOP); await tarjeta(page, "DTM-9601").waitFor();
  await page.evaluate(() => { window.__sinRecarga = 1; });
  const antesA = await idsDom(page, "DTM-9601"); const dbA = filasDb("DTM-9601"); const avA = avisosRechazo("DTM-9601"), cmA = campanaAvisos("DTM-9601");
  verificar("A0", "un solo rechazo visible, con el id de la base", antesA.length === 1 && dbA.some((f) => f.id === antesA[0].id && !f.vigente && f.motivo === "rechazo"), JSON.stringify({ antesA, dbA }));
  const idA = antesA[0].id, pathA = dbA.find((f) => f.id === idA).path;
  await foto(page, "A1-antes");
  await page.locator(`[data-testid="rechazado-${idA}"]`).getByRole("button", { name: /Eliminar soporte/ }).click();
  const tA = await esperarCaido(page, "DTM-9601", idA);
  verificar("A1", "tras UN clic la tarjeta accionable de ESE soporte desaparece sin recargar ni otro clic", tA >= 0 && (await page.evaluate(() => window.__sinRecarga === 1)), `espera=${tA} ms · dom=${JSON.stringify(await idsDom(page, "DTM-9601"))} msg=${JSON.stringify(await mensajes(page, "DTM-9601"))}`);
  verificar("A2", "base y Storage coinciden: la fila ya no existe y el objeto se borró", filasDb("DTM-9601").every((f) => f.id !== idA) && !enStorage(pathA), JSON.stringify(filasDb("DTM-9601")));
  verificar("A3", "el aviso duradero de rechazo y el historial de la campana se conservan", avisosRechazo("DTM-9601") === avA && campanaAvisos("DTM-9601") === cmA, `avisos ${avA}→${avisosRechazo("DTM-9601")} campana ${cmA}→${campanaAvisos("DTM-9601")}`);
  verificar("A4", "el mensaje de éxito es veraz y sigue visible", (await mensajes(page, "DTM-9601")).some((t) => /eliminado/i.test(t)), JSON.stringify(await mensajes(page, "DTM-9601")));
  await foto(page, "A2-despues");

  // ───────── B) dos soportes rechazados DISTINTOS con el mismo nombre ─────────
  await subir(page, "DTM-9602", "duplicado.pdf", "B1"); await rechazar(interno.page, "DTM-9602", "duplicado.pdf", "Motivo B1: falta la fecha.");
  await subir(page, "DTM-9602", "duplicado.pdf", "B2"); await rechazar(interno.page, "DTM-9602", "duplicado.pdf", "Motivo B2: monto ilegible.");
  await page.goto(URL_SOP); await tarjeta(page, "DTM-9602").waitFor(); await page.evaluate(() => { window.__sinRecarga = 1; });
  const antesB = await idsDom(page, "DTM-9602"); const dbB = filasDb("DTM-9602").filter((f) => f.motivo === "rechazo" && !f.vigente);
  verificar("B0", "hay DOS ids distintos con el MISMO nombre (no es un duplicado visual de una sola fila)", antesB.length === 2 && antesB[0].id !== antesB[1].id && antesB[0].nombre === antesB[1].nombre && dbB.length === 2 && dbB.every((f) => antesB.some((x) => x.id === f.id)), JSON.stringify({ antesB, dbB }));
  await foto(page, "B1-dos-tarjetas");
  const [x1, x2] = antesB; const pathX1 = dbB.find((f) => f.id === x1.id).path, pathX2 = dbB.find((f) => f.id === x2.id).path;
  const avB = avisosRechazo("DTM-9602"), cmB = campanaAvisos("DTM-9602");
  await page.locator(`[data-testid="rechazado-${x1.id}"]`).getByRole("button", { name: /Eliminar soporte/ }).click();
  const tB = await esperarCaido(page, "DTM-9602", x1.id);
  const quedan = await idsDom(page, "DTM-9602");
  verificar("B1", "un clic quita EXACTAMENTE la tarjeta pulsada y deja la otra (id distinto) sin tocar", tB >= 0 && quedan.length === 1 && quedan[0].id === x2.id, `espera=${tB} dom=${JSON.stringify(quedan)}`);
  verificar("B2", "base y Storage: se borró solo ese soporte; el otro sigue intacto", filasDb("DTM-9602").every((f) => f.id !== x1.id) && filasDb("DTM-9602").some((f) => f.id === x2.id) && !enStorage(pathX1) && enStorage(pathX2), JSON.stringify(filasDb("DTM-9602")));
  const msgB = (await mensajes(page, "DTM-9602")).join(" | ");
  verificar("B3", "el mensaje avisa que AÚN queda otro soporte rechazado (no se confunde con un borrado fallido)", /queda/i.test(msgB) && /duplicado\.pdf/.test(msgB), msgB);
  verificar("B4", "los avisos duraderos y el historial de la campana se conservan (2)", avisosRechazo("DTM-9602") === avB && campanaAvisos("DTM-9602") === cmB, `avisos ${avB}→${avisosRechazo("DTM-9602")} campana ${cmB}→${campanaAvisos("DTM-9602")}`);
  await foto(page, "B2-queda-una");
  await page.locator(`[data-testid="rechazado-${x2.id}"]`).getByRole("button", { name: /Eliminar soporte/ }).click();
  const tB2 = await esperarCaido(page, "DTM-9602", x2.id);
  verificar("B5", "el segundo clic (sobre el OTRO soporte) lo elimina; no queda ninguna tarjeta accionable", tB2 >= 0 && (await idsDom(page, "DTM-9602")).length === 0 && filasDb("DTM-9602").every((f) => f.id !== x2.id) && !enStorage(pathX2), JSON.stringify(await idsDom(page, "DTM-9602")));
  verificar("B6", "el contrato sigue pudiendo subir un comprobante nuevo (sin pagos tocados)", Number(sql(`select count(*) from public.abonos where numero_contrato = 'DTM-9602'`)) === 1, "");

  // ───────── C) fallo (Storage caído) y reintento ─────────
  await subir(page, "DTM-9601", "falla.pdf", "C1"); await rechazar(interno.page, "DTM-9601", "falla.pdf", "Motivo C.");
  await page.goto(URL_SOP); await tarjeta(page, "DTM-9601").waitFor(); await page.evaluate(() => { window.__sinRecarga = 1; });
  const [c0] = await idsDom(page, "DTM-9601"); const pathC = filasDb("DTM-9601").find((f) => f.id === c0.id).path;
  execFileSync("docker", ["stop", "v1real_stor"]);   // contenedor PROPIO de la pila de esta prueba
  await page.locator(`[data-testid="rechazado-${c0.id}"]`).getByRole("button", { name: /Eliminar soporte/ }).click();
  await page.waitForFunction((n) => { const t = document.querySelector(`#contrato-${n}`); return !!t && [...t.querySelectorAll('[role="alert"]')].length > 0; }, "DTM-9601", { timeout: 40000 }).catch(() => {});
  const msgC = await mensajes(page, "DTM-9601");
  verificar("C1", "con Storage caído la tarjeta SIGUE, con un error visible y SIN afirmar que se eliminó", (await idsDom(page, "DTM-9601")).some((x) => x.id === c0.id) && msgC.some((t) => /no se pudo/i.test(t)) && !msgC.some((t) => /soporte eliminado/i.test(t)), JSON.stringify(msgC));
  verificar("C2", "el botón de eliminar vuelve a estar disponible para reintentar (estado accionable y veraz)", await habilitado(page, c0.id), "");
  verificar("C3", "base: la fila sigue (reservada para el reintento) y el objeto sigue en Storage", filasDb("DTM-9601").some((f) => f.id === c0.id && f.reservado) && enStorage(pathC), JSON.stringify(filasDb("DTM-9601").filter((f) => f.id === c0.id)));
  await foto(page, "C1-fallo");
  execFileSync("docker", ["start", "v1real_stor"]); const listo = await storageListo();
  verificar("C4", "Storage vuelve a responder", listo, "");
  await page.locator(`[data-testid="rechazado-${c0.id}"]`).getByRole("button", { name: /Eliminar soporte/ }).click();
  const tC = await esperarCaido(page, "DTM-9601", c0.id, 15000);
  verificar("C5", "el reintento elimina: la tarjeta desaparece sin recargar; base y Storage coinciden", tC >= 0 && filasDb("DTM-9601").every((f) => f.id !== c0.id) && !enStorage(pathC) && (await page.evaluate(() => window.__sinRecarga === 1)), `espera=${tC}`);

  // ───────── R463-UI1: respuesta perdida / acción no ejecutada + verificación por id (autoritativa). Plan por petición de Server Action: ok = pasa · perder = el servidor la procesa y se corta la respuesta · cortar = no llega al servidor ─────────
  const planear = async (page, plan) => {
    const cola = [...plan]; const vistas = [];
    await page.route("**/portal/b2b/cartera**", async (route) => {
      const req = route.request();
      if (req.method() !== "POST" || !req.headers()["next-action"]) return route.continue();
      const paso = cola.shift() ?? "ok"; vistas.push(paso);
      if (paso === "perder") { await route.fetch(); return route.abort("failed"); }
      if (paso === "cortar") return route.abort("failed");
      return route.continue();
    });
    return vistas;
  };
  const sinPlan = (page) => page.unroute("**/portal/b2b/cartera**");
  const bloque = (page, id) => page.locator(`[data-testid="sin-confirmar-${id}"]`);
  const textoTarjeta = (page, num) => tarjeta(page, num).innerText();
  async function nuevoRechazo(nombre, marca, motivo) {
    await subir(page, "DTM-9601", nombre, marca); await rechazar(interno.page, "DTM-9601", nombre, motivo);
    await page.goto(URL_SOP); await tarjeta(page, "DTM-9601").waitFor(); await page.evaluate(() => { window.__sinRecarga = 1; });
    const fila = (await idsDom(page, "DTM-9601")).find((x) => x.nombre === nombre);
    return { id: fila.id, path: filasDb("DTM-9601").find((f) => f.id === fila.id).path };
  }
  const clicEliminar = (id) => page.locator(`[data-testid="rechazado-${id}"]`).getByRole("button", { name: /Eliminar soporte/ }).click();

  // D) respuesta perdida, el servidor SÍ borró, la verificación responde: «eliminado» confirmado por el servidor
  const d = await nuevoRechazo("perdida.pdf", "D1", "Motivo D."); const vD = await planear(page, ["perder", "ok"]);
  await clicEliminar(d.id); const tD = await esperarCaido(page, "DTM-9601", d.id, 15000);
  verificar("D0", "el servidor SÍ eliminó (base y Storage) aunque el navegador no recibió la respuesta", vD[0] === "perder" && filasDb("DTM-9601").every((f) => f.id !== d.id) && !enStorage(d.path), `plan=${vD}`);
  verificar("D1", "la verificación por id confirma el borrado: la tarjeta sale sin recargar y el mensaje lo atribuye al servidor", tD >= 0 && (await page.evaluate(() => window.__sinRecarga === 1)) && /Confirmado con el servidor: el soporte «perdida\.pdf» se eliminó/.test(await textoTarjeta(page, "DTM-9601")), `espera=${tD} msg=${JSON.stringify(await mensajes(page, "DTM-9601"))}`);
  await sinPlan(page); await foto(page, "D1-respuesta-perdida-confirmada");

  // D2) el servidor SÍ borró, la respuesta se pierde Y la verificación también falla → SIN CONFIRMAR (ni «eliminado» ni «no eliminado»)
  const d2 = await nuevoRechazo("perdida-y-sin-verificar.pdf", "D2", "Motivo D2."); const vD2 = await planear(page, ["perder", "cortar"]);
  await clicEliminar(d2.id); await dormir(2500);
  const t2 = await textoTarjeta(page, "DTM-9601");
  verificar("D2a", "el servidor sí borró, pero la interfaz NO lo sabe: la tarjeta se conserva en estado «sin confirmar»", vD2.join() === "perder,cortar" && filasDb("DTM-9601").every((f) => f.id !== d2.id) && (await bloque(page, d2.id).count()) === 1 && (await idsDom(page, "DTM-9601")).some((x) => x.id === d2.id), `plan=${vD2} ${t2.slice(0, 200)}`);
  verificar("D2b", "no afirma ni «eliminado» ni «no se eliminó», y no hay página caída", !/se eliminó\./.test(t2.replace(/puede que se haya eliminado/g, "")) && !/no se eliminó/i.test(t2) && !/Soporte eliminado/.test(t2) && /No pudimos confirmar el resultado/.test(t2), t2.slice(0, 300));
  verificar("D2c", "no se ofrece repetir el borrado (botón deshabilitado) y solo hay una verificación automática (sin bucles)", (await page.locator(`[data-testid="rechazado-${d2.id}"]`).getByRole("button", { name: /Eliminar soporte/ }).isDisabled()) && vD2.length === 2, `peticiones=${vD2.length}`);
  await bloque(page, d2.id).scrollIntoViewIfNeeded(); await foto(page, "D2-sin-confirmar");
  await bloque(page, d2.id).getByRole("button", { name: /Comprobar estado/ }).click();
  const tD2 = await esperarCaido(page, "DTM-9601", d2.id, 15000);
  verificar("D2d", "«Comprobar estado» (una consulta de la persona) resuelve: el soporte ya estaba eliminado → tarjeta fuera y confirmado por el servidor", tD2 >= 0 && /Confirmado con el servidor: el soporte «perdida-y-sin-verificar\.pdf» se eliminó/.test(await textoTarjeta(page, "DTM-9601")), `espera=${tD2}`);
  await sinPlan(page);

  // E) la acción NUNCA se ejecutó y la verificación también falla → SIN CONFIRMAR; luego «Comprobar estado» → «pendiente» (no se eliminó) y se puede borrar
  const e = await nuevoRechazo("red.pdf", "E1", "Motivo E."); const vE = await planear(page, ["cortar", "cortar", "ok", "ok"]);
  await clicEliminar(e.id); await dormir(2500);
  const tE = await textoTarjeta(page, "DTM-9601");
  verificar("E1", "acción no ejecutada + verificación fallida: estado «sin confirmar» (la base NO cambió), sin afirmar nada, tarjeta conservada", vE.slice(0, 2).join() === "cortar,cortar" && filasDb("DTM-9601").some((f) => f.id === e.id) && enStorage(e.path) && (await bloque(page, e.id).count()) === 1 && !/no se eliminó/i.test(tE) && !/Soporte eliminado/.test(tE), tE.slice(0, 300));
  await bloque(page, e.id).getByRole("button", { name: /Comprobar estado/ }).click(); await dormir(2000);
  const tE2 = await textoTarjeta(page, "DTM-9601");
  verificar("E2", "verificación OK «pendiente»: ahora SÍ se afirma, respaldado por el servidor, que no se eliminó; el botón de eliminar vuelve", /Verificado con el servidor: el soporte sigue en la lista; no se eliminó/.test(tE2) && (await habilitado(page, e.id)), tE2.slice(0, 300));
  await clicEliminar(e.id); const tE3 = await esperarCaido(page, "DTM-9601", e.id, 15000);
  verificar("E3", "el reintento elimina: tarjeta fuera, base y Storage coinciden, sin recargar", tE3 >= 0 && filasDb("DTM-9601").every((f) => f.id !== e.id) && !enStorage(e.path) && (await page.evaluate(() => window.__sinRecarga === 1)), `espera=${tE3}`);
  await sinPlan(page);

  // F) CORRECCIÓN concurrente: otra pestaña corrige el rechazo; esta (props viejas) intenta eliminar con la acción cortada y la verificación responde «corregido» (nunca «eliminado»)
  const f = await nuevoRechazo("se-corrige.pdf", "F1", "Motivo F.");
  const otra = await a.ctx.newPage(); otra.setDefaultTimeout(30000); otra.on("dialog", (x) => x.accept());
  await otra.goto(URL_SOP); await tarjeta(otra, "DTM-9601").waitFor();
  await otra.locator(`[data-testid="rechazado-${f.id}"] input[type="file"]`).setInputFiles({ name: "corregido.pdf", mimeType: "application/pdf", buffer: pdf("F2") });
  await otra.getByText(/Soporte corregido enviado/).waitFor({ timeout: 45000 }); await otra.close();
  const vF = await planear(page, ["cortar", "ok"]);
  await clicEliminar(f.id); const tF = await esperarCaido(page, "DTM-9601", f.id, 15000);
  const tF2 = await textoTarjeta(page, "DTM-9601");
  verificar("F1", "la verificación dice «corregido»: la tarjeta sale de pendientes SIN afirmar un borrado; la fila y el archivo siguen y la corrección existe", tF >= 0 && /ya tiene su corrección; no se eliminó/.test(tF2) && filasDb("DTM-9601").some((x) => x.id === f.id) && enStorage(f.path) && Number(sql(`select count(*) from public.contrato_soportes_pago where corrige_id = ${f.id}`)) === 1, `plan=${vF} ${tF2.slice(0, 250)}`);
  await sinPlan(page);

  // G) la LECTURA de verificación falla de verdad en el servidor (PostgREST detenido): sigue sin confirmar; al volver, se resuelve
  const g = await nuevoRechazo("rest-caido.pdf", "G1", "Motivo G."); const vG = await planear(page, ["cortar", "cortar"]);
  await clicEliminar(g.id); await dormir(2500);
  execFileSync("docker", ["stop", "v1real_rest"]);   // contenedor PROPIO de la pila de esta prueba
  await bloque(page, g.id).getByRole("button", { name: /Comprobar estado/ }).click(); await dormir(5000);
  const tG = await textoTarjeta(page, "DTM-9601");
  verificar("G1", "con PostgREST caído la verificación falla en el servidor: sigue «sin confirmar», sin afirmar nada, tarjeta conservada", (await bloque(page, g.id).count()) === 1 && !/no se eliminó\./i.test(tG.replace(/No la repitas/g, "")) && !/Soporte eliminado/.test(tG) && /No pudimos confirmar/.test(tG), tG.slice(0, 300));
  execFileSync("docker", ["start", "v1real_rest"]); await storageListo(); await dormir(4000);
  await bloque(page, g.id).getByRole("button", { name: /Comprobar estado/ }).click(); await dormir(3000);
  verificar("G2", "al volver PostgREST, «Comprobar estado» da el estado real («pendiente»: nunca se eliminó) y se puede borrar", /Verificado con el servidor: el soporte sigue en la lista/.test(await textoTarjeta(page, "DTM-9601")) && filasDb("DTM-9601").some((x) => x.id === g.id), (await textoTarjeta(page, "DTM-9601")).slice(0, 250));
  await sinPlan(page);

  verificar("Z1", "ningún error no controlado de página durante todo el recorrido", errores.length === 0, errores.join(" | "));
} finally {
  try { execFileSync("docker", ["start", "v1real_stor"]); } catch { /* ya arriba */ }
  await browser.close();
}
const fallos = resultados.filter((r) => !r.ok);
fs.writeFileSync(path.join(SALIDA, `${ETQ}-eliminar-resultados.json`), JSON.stringify({ etiqueta: ETQ, total: resultados.length, fallos: fallos.length, resultados }, null, 2));
console.log(`\n${resultados.length - fallos.length}/${resultados.length} comprobaciones OK · ${fallos.length} fallos (${ETQ})`);
process.exit(fallos.length ? 1 : 0);
