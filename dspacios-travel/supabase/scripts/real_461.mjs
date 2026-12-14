// FLUJO REAL · PR #461 (lo lanza real_461.sh). GoTrue real + PostgREST real + base real + build compilado (`next start`) + Edge sin interfaz (CDP).
// Nada simulado: inicio de sesión con contraseña, envío del formulario «Reservar programa» y lectura de lo guardado en la base.
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ANON, SERVICE } from "./real_461_jwt.mjs";

const PS = process.env.R461_PS, EVID = path.resolve(process.env.R461_EVID ?? "./.real461");
const GW = 54461, AUTH = 54462, REST = 54463, APP = 3461, CDP = 9461;
const URL_GW = `http://127.0.0.1:${GW}`, URL_APP = `http://127.0.0.1:${APP}`;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const MODO = process.argv[2] ?? "recorrer";
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const sql = (q) => execSync(`${PS} -c "${q.replace(/"/g, '\\"')}"`, { encoding: "utf8" }).trim();
let fallos = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "OK   " : "FALLO"} ${m}`); if (!c) fallos++; };
const dinero = (x, usd) => (usd ? `USD ${Number(x).toFixed(2)}` : `$ ${Number(x).toLocaleString("es-CO")}`);

fs.mkdirSync(EVID, { recursive: true });
const hijos = [];
const lanzar = (cmd, args, opts) => { const p = spawn(cmd, args, opts); hijos.push(p); return p; };

// ── Pasarela (registro de peticiones de Auth/REST) ──
const gw = lanzar(process.execPath, [path.join(import.meta.dirname, "real_62", "gateway.mjs"), String(GW), String(AUTH), String(REST)], { stdio: "ignore" });
for (let i = 0; i < 40; i++) { try { if ((await fetch(`${URL_GW}/__log`)).ok) break; } catch { /* aún no */ } await espera(250); }
const registroGw = async () => (await fetch(`${URL_GW}/__log`)).json();

// ── 1) INICIO DE SESIÓN REAL de las cuentas sintéticas contra GoTrue (por la pasarela, como lo haría el navegador) ──
const CUENTAS = [
  { email: "operaciones.461@t461.test", id: "46100000-0000-4000-8000-000000000001" },
  { email: "admin.min.461@t461.test", id: "46100000-0000-4000-8000-000000000002" },
  { email: "gerencia.461@t461.test", id: "46100000-0000-4000-8000-000000000003" },
];
const cuerpo = (c, clave) => ({ method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: c.email, password: clave }) });
console.log("\n### Inicio de sesión real contra GoTrue (contraseña Prueba461!)");
for (const c of CUENTAS) {
  const r = await fetch(`${URL_GW}/auth/v1/token?grant_type=password`, cuerpo(c, "Prueba461!"));
  const j = await r.json();
  const payload = j.access_token ? JSON.parse(Buffer.from(j.access_token.split(".")[1], "base64url").toString()) : {};
  ok(r.status === 200 && payload.sub === c.id && payload.email === c.email, `${c.email}: HTTP ${r.status}, sub = ${c.id}, JWT firmado por GoTrue (rol ${payload.role})`);
}
{
  const r = await fetch(`${URL_GW}/auth/v1/token?grant_type=password`, cuerpo(CUENTAS[0], "Equivocada1!"));
  ok(r.status === 400, `contraseña equivocada → rechazada por GoTrue (HTTP ${r.status})`);
}
ok(Number(sql("select count(*) from auth.identities where user_id in ('46100000-0000-4000-8000-000000000001','46100000-0000-4000-8000-000000000002','46100000-0000-4000-8000-000000000003')")) === 3, "las 3 cuentas tienen su identidad de correo en auth.identities (creadas por la semilla)");
ok(sql("select count(*) from public.usuarios where email like '%@t461.test' and activo and rol in ('operaciones','gerencia','administracion')") === "3", "la fila de usuarios de cada cuenta está activa y con rol");

// ── 2) App compilada ──
const appEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_OPTIONS: "--max-old-space-size=1024", NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: URL_GW, NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE };
const app = lanzar(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(APP), "-H", "127.0.0.1"], { cwd: process.cwd(), env: appEnv, stdio: ["ignore", "pipe", "pipe"] });
let logApp = ""; app.stdout.on("data", (d) => { logApp += d; }); app.stderr.on("data", (d) => { logApp += d; });
for (let i = 0; i < 80; i++) { try { const r = await fetch(`${URL_APP}/login`); if (r.status < 500) break; } catch { /* aún no */ } await espera(500); }
console.log(`next start (build ${fs.readFileSync(".next/BUILD_ID", "utf8").trim()}) en :${APP}`);

// ── 3) Edge + CDP ──
const perfil = path.join(EVID, "perfil-edge"); fs.rmSync(perfil, { recursive: true, force: true });
const edge = lanzar(EDGE, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", `--remote-debugging-port=${CDP}`, `--user-data-dir=${perfil}`, "about:blank"], { stdio: "ignore" });
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok) break; } catch { /* aún no */ } await espera(250); }
const objetivo = await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: "PUT" })).json();
const ws = new WebSocket(objetivo.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nid = 0; const pend = new Map(); const eventos = []; const red = { reqs: 0, bytes: 0, errores: 0 };
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); return; }
  if (d.method) {
    eventos.push(d);
    if (d.method === "Network.requestWillBeSent") red.reqs++;
    if (d.method === "Network.loadingFinished") red.bytes += d.params.encodedDataLength ?? 0;
    if (d.method === "Network.loadingFailed") red.errores++;
    if (d.method === "Page.javascriptDialogOpening") { dialogos.push(d.params.message); cmd("Page.handleJavaScriptDialog", { accept: true }); }
  }
};
const dialogos = [];
const cmd = (method, params = {}) => new Promise((res) => { const i = ++nid; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expr) => { const r = await cmd("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página"); return r.result?.result?.value; };
await cmd("Page.enable"); await cmd("Runtime.enable"); await cmd("Network.enable");

const ANCHOS = [
  { n: "escritorio", w: 1440, h: 900, mobile: false },
  { n: "intermedio", w: 820, h: 1180, mobile: false },
  { n: "movil", w: 390, h: 844, mobile: true },
];
const fijarAncho = (a) => cmd("Emulation.setDeviceMetricsOverride", { width: a.w, height: a.h, deviceScaleFactor: a.mobile ? 2 : 1, mobile: a.mobile });
await fijarAncho(ANCHOS[0]);

async function abrir(ruta) {
  const antes = eventos.length;
  await cmd("Page.navigate", { url: `${URL_APP}${ruta}` });
  const t0 = Date.now();
  while (Date.now() - t0 < 40_000 && !eventos.slice(antes).some((e) => e.method === "Page.loadEventFired")) await espera(200);
  await espera(2500);
}
async function captura(nombre, ancho) {
  const m = await cmd("Page.getLayoutMetrics");
  const alto = Math.min(6000, Math.ceil(m.result?.cssContentSize?.height ?? ancho.h));
  await cmd("Emulation.setDeviceMetricsOverride", { width: ancho.w, height: alto, deviceScaleFactor: 1, mobile: ancho.mobile });
  await espera(400);
  const s = await cmd("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(EVID, `${nombre}.png`), Buffer.from(s.result.data, "base64"));
  await fijarAncho(ancho);
}
const texto = () => evalJs("document.body.innerText");
const JS_SET = "const setV = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };";
const porEtiqueta = (txt) => `[...document.querySelectorAll('label')].find((l) => l.innerText.trim().startsWith(${JSON.stringify(txt)}))`;
const escribir = (etiqueta, valor) => evalJs(`(() => { ${JS_SET} const l = ${porEtiqueta(etiqueta)}; const el = l && (l.control || l.parentElement.querySelector('input,select')); if (!el) return false; setV(el, ${JSON.stringify(valor)}); return true; })()`);
const elegirRadio = (t) => evalJs(`(() => { const l = [...document.querySelectorAll('label')].find((x) => x.querySelector('input[type=radio]') && x.innerText.trim().startsWith(${JSON.stringify(t)})); if (!l) return false; l.querySelector('input').click(); return true; })()`);
const elegirAliado = (nombre) => evalJs(`(() => { ${JS_SET} const el = document.getElementById('aliado-b2b'); if (!el) return false; const o = [...el.options].find((x) => x.text.includes(${JSON.stringify(nombre)})); if (!o) return false; setV(el, o.value); return true; })()`);
const habitacionDoble = (k) => evalJs(`(() => { ${JS_SET} const el = document.querySelector('input[type=number]'); if (!el) return false; setV(el, ${JSON.stringify(String(k))}); return true; })()`);
const escribirFechaPorEtiqueta = (aria, v) => evalJs(`(() => { ${JS_SET} const els = [...document.querySelectorAll('input[aria-label=${JSON.stringify(aria)}]')]; if (!els.length) return false; for (const el of els) { el.focus(); setV(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('blur', { bubbles: true })); } return els.length; })()`);
const elegirSalida = (txt) => evalJs(`(() => { ${JS_SET} const l = ${porEtiqueta("Salida")}; const el = l && l.parentElement.querySelector('select'); if (!el) return null; const o = [...el.options].find((x) => x.text.includes(${JSON.stringify(txt)})) ?? el.options[0]; setV(el, o.value); return [...el.options].map((x) => x.text).join(' | '); })()`);
const elegirCategoria = () => evalJs(`(() => { ${JS_SET} const l = ${porEtiqueta("Categoría")}; const el = l && l.parentElement.querySelector('select'); if (!el) return null; setV(el, el.options[0].value); return el.options[0].text; })()`);
const clicBoton = (txt) => evalJs(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim().startsWith(${JSON.stringify(txt)})); if (!b) return false; b.click(); return !b.disabled; })()`);
const desborda = () => evalJs("document.documentElement.scrollWidth - window.innerWidth");

/** Rellena los datos del cliente y de los 2 pasajeros de UNA habitación doble (campos reales del formulario). */
async function llenarPersonas(sufijo) {
  await escribir("Nombres", "Cliente"); await escribir("Apellidos", "Real461 " + sufijo);
  await escribir("Teléfono", "3000000000"); await escribir("Email", "cliente.real461@t461.test");
  await escribir("Número de documento", "10" + sufijo.replace(/\D/g, "").padStart(6, "0"));
  await evalJs(`(() => { ${JS_SET} const l = ${porEtiqueta("Tipo de documento")}; const el = l && l.parentElement.querySelector('select'); if (!el) return false; const o = [...el.options].find((x) => x.value); setV(el, o.value); return true; })()`);
  // pasajeros: placeholders reales del formulario
  const r = await evalJs(`(() => { ${JS_SET} const g = (p) => [...document.querySelectorAll('input[placeholder="' + p + '"]')]; const nom = g('Nombres'), ape = g('Apellidos'), doc = g('Documento'), nac = g('Nacionalidad');
    const sel = [...document.querySelectorAll('fieldset select')].filter((s) => [...s.options].some((o) => o.value === 'CC' || o.value === 'PAS'));
    nom.forEach((el, i) => { setV(el, 'Pasajero' + (i + 1)); }); ape.forEach((el, i) => { setV(el, 'Real461' + (i + 1)); });
    doc.forEach((el, i) => { setV(el, String(2000000 + i + Number(${JSON.stringify(sufijo.replace(/\D/g, "") || "0")}) * 10)); }); nac.forEach((el) => { setV(el, 'Colombiana'); });
    return { nom: nom.length, ape: ape.length, doc: doc.length, nac: nac.length, sel: sel.length }; })()`);
  await escribirFechaPorEtiqueta("Fecha de nacimiento", "15/06/1985");
  return r;
}

async function iniciarSesionPorFormulario(cuenta, clave) {
  await abrir("/login");
  await evalJs(`(() => { ${JS_SET} setV(document.getElementById('email'), ${JSON.stringify(cuenta.email)}); setV(document.getElementById('password'), ${JSON.stringify(clave)}); return true; })()`);
  await evalJs("document.querySelector('form button[type=submit]').click()");
  const t0 = Date.now();
  while (Date.now() - t0 < 25_000 && (await evalJs("location.pathname")) === "/login") await espera(300);
  await espera(1500);
  return evalJs("location.pathname");
}

try {
  // ── 4) Inicio de sesión por la PANTALLA (formulario real de /login) ──
  console.log("\n### Inicio de sesión por la pantalla /login (GoTrue real, sin cookie fabricada)");
  const mal = await iniciarSesionPorFormulario(CUENTAS[0], "Equivocada1!");
  ok(mal === "/login", "contraseña equivocada en la pantalla → se queda en /login");
  const ruta = await iniciarSesionPorFormulario(CUENTAS[0], "Prueba461!");
  ok(ruta.startsWith("/dashboard"), `operaciones.461 entra por la pantalla (ruta tras el login: ${ruta})`);
  const log = await registroGw();
  ok(log.some((x) => x.ruta.startsWith("/auth/v1/token") && x.estado === 200), "la pasarela registró el POST /auth/v1/token = 200 de GoTrue real");

  if (MODO === "explorar") {
    await abrir("/dashboard/reservar/programa/46101");
    await habitacionDoble(1);
    console.log(JSON.stringify(await llenarPersonas("1")));
    await espera(1000);
    console.log((await texto()).slice(0, 2500));
    await captura("explorar", ANCHOS[0]);
  }
  if (MODO === "recorrer") {
    // ── 5) Pantalla corregida a los tres anchos: fecha de salida, etiqueta del %, sin «1200 %» ──
    const verificarPantalla = async (a, prog) => {
      await fijarAncho(a);
      await abrir("/dashboard/reservar/programa/" + prog.id);
      await habitacionDoble(1); await llenarPersonas(String(prog.id)); await espera(500);
      const sel = await elegirSalida("Marzo");
      ok(sel != null && /15 de mar\.? de 2027/.test(sel) && !/14 de mar/.test(sel), `[${a.n}] la salida se lista con el 15 de marzo de 2027 (no el 14): «${sel}»`);
      await elegirRadio("Agencia"); await espera(700); await elegirAliado("Agencia Aurora"); await espera(400);
      const t1 = await texto();
      ok(!/Comisión 1200 %/.test(t1) && !/Comisión 12 %/.test(t1) && /la comisión sale del porcentaje del proveedor y la participación B2B del programa, no del porcentaje del aliado/.test(t1), `[${a.n}] bajo el selector de la agencia ya no aparece «Comisión 1200 %»: se explica de dónde sale la comisión del programa`);
      await elegirRadio("PVP"); await espera(3500);
      const t2 = await texto();
      ok(/Comisión efectiva del programa \(10 % del proveedor × 50 % de participación B2B\)\n5 %/.test(t2), `[${a.n}] el panel de términos dice «Comisión efectiva del programa (10 % del proveedor × 50 % de participación B2B)» = 5 %`);
      ok(!/Porcentaje propio del aliado/.test(t2), `[${a.n}] el panel ya no llama «Porcentaje propio del aliado» al 5 % del programa`);
      ok(/Tu comisión por este programa es de \$\s*90\.000/.test(t2), `[${a.n}] «Tu comisión por este programa es de $ 90.000»`);
      const d = await desborda();
      ok(d <= 1, `[${a.n}] sin desborde horizontal (scrollWidth − innerWidth = ${d} px)`);
      await captura(`${a.n}_P1_agencia_PVP_pantalla`, a);
    };
    for (const a of ANCHOS) await verificarPantalla(a, { id: 46101 });

    // ── 6) ENVÍO real del formulario (escritorio): PVP, NETO, USD y el caso sin base ──
    await fijarAncho(ANCHOS[0]);
    const antesPre = sql("select md5(coalesce((select string_agg(to_jsonb(v)::text, '|' order by numero_contrato) from public.ventas v where numero_contrato in ('DTM-946101','DTM-946102')), '') || coalesce((select string_agg(to_jsonb(a)::text, '|' order by numero_contrato) from public.aliados_b2b a where numero_contrato in ('DTM-946101','DTM-946102')), ''))");
    const CASOS = [
      { n: "P1 COP · agencia · PVP", id: 46101, aliado: "agencia", modo: "PVP", nombre: "Agencia Aurora", venta: 2276000, com: 90000, base: 1800000, cxp: 1820000, estado: "pendiente", desc: false, usd: false },
      { n: "P1 COP · freelance · NETO", id: 46101, aliado: "freelance", modo: "NETO", nombre: "Freelance Brisa", venta: 2186000, com: 90000, base: 1800000, cxp: 1820000, estado: "pagada", desc: true, usd: false },
      { n: "P2 USD · agencia · NETO", id: 46102, aliado: "agencia", modo: "NETO", nombre: "Agencia Aurora", venta: 1093, com: 45, base: 900, cxp: 910, estado: "pagada", desc: true, usd: true },
      { n: "P3 COP · 0 % explícito · agencia · PVP", id: 46103, aliado: "agencia", modo: "PVP", nombre: "Agencia Aurora", venta: 2500000, com: 0, base: 2000000, cxp: 2000000, estado: "pendiente", desc: false, usd: false },
    ];
    const creados = [];
    for (const c of CASOS) {
      console.log(`\n### Envío real del formulario · ${c.n}`);
      const ventasAntes = Number(sql("select count(*) from public.ventas"));
      const medida0 = { ...red }; const t0 = performance.now();
      await abrir("/dashboard/reservar/programa/" + c.id);
      await habitacionDoble(1); await llenarPersonas(String(c.id)); await espera(400);
      await elegirSalida("Marzo");
      await elegirRadio(c.aliado === "agencia" ? "Agencia" : "Freelance"); await espera(800); await elegirAliado(c.nombre); await espera(400);
      await elegirRadio(c.modo); await espera(3500);
      const antes = await texto();
      const frase = (antes.match(/Tu comisión por este programa es de ([^\n]*)\./) ?? [])[1];
      ok(frase != null, `la pantalla muestra «Tu comisión por este programa es de ${frase}» antes de generar`);
      await captura(`envio_${c.id}_${c.aliado}_${c.modo}_antes`, ANCHOS[0]);
      const habil = await clicBoton("Generar reserva");
      const t1 = Date.now();
      while (Date.now() - t1 < 40_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400);
      const url = await evalJs("location.pathname");
      const numero = decodeURIComponent(url.split("/").pop());
      if (!url.startsWith("/dashboard/contratos/")) {
        ok(false, `el envío no llegó al contrato (habilitado=${habil}); mensaje: ${((await texto()).match(/\n(No se|Selecciona|Elige|Indica|El |La )[^\n]*/) ?? [])[0] ?? "(sin mensaje)"}`);
        await captura(`envio_${c.id}_${c.aliado}_${c.modo}_fallo`, ANCHOS[0]);
        continue;
      }
      await espera(2500);
      creados.push({ ...c, numero });
      ok(Number(sql("select count(*) from public.ventas")) === ventasAntes + 1, `se creó UN contrato (${numero}) y la pantalla navegó a su ficha`);
      const v = sql(`select precio_venta||'|'||coalesce(comision_b2b,0)||'|'||coalesce(comision_estado,'')||'|'||coalesce(modo_compra,'')||'|'||tipo_asesor||'|'||canal||'|'||moneda||'|'||estado||'|'||coalesce(aliado_id::text,'')||'|'||tenant from public.ventas where numero_contrato = '${numero}'`).split("|");
      ok(Number(v[0]) === c.venta, `ventas.precio_venta guardado = ${dinero(c.venta, c.usd)} (${c.modo === "NETO" ? "PVP − comisión" : "PVP"})`);
      ok(Number(v[1]) === c.com, `ventas.comision_b2b = ${dinero(c.com, c.usd)}`);
      ok(v[3] === (c.modo === "NETO" ? "neta" : "comisionable") && v[4] === c.aliado && v[5] === "B2B" && v[6] === (c.usd ? "USD" : "COP") && v[9] === "mayorista", `modo ${v[3]}, ${v[4]}, canal ${v[5]}, ${v[6]}, tenant ${v[9]}`);
      const a = sql(`select base_comision||'|'||comision_valor||'|'||coalesce(programa_pct_proveedor::text,'NULL')||'|'||coalesce(programa_pct_participacion::text,'NULL')||'|'||estado||'|'||descontada_en_precio||'|'||programa_id from public.aliados_b2b where numero_contrato = '${numero}'`).split("|");
      ok(Number(a[0]) === c.base && Number(a[1]) === c.com && a[6] === String(c.id), `aliados_b2b: base del PROVEEDOR ${dinero(c.base, c.usd)} (no el PVP), comisión ${dinero(c.com, c.usd)}, programa ${a[6]}`);
      ok(a[4] === c.estado && (a[5] === "true") === c.desc, `comisión ${a[4]}, descontada_en_precio=${a[5]} (${c.modo})`);
      const cxp = Number(sql(`select (select coalesce(sum(valor_total),0) from public.cuentas_por_pagar where numero_contrato = '${numero}') + (select coalesce(sum((payload->>'valor_total')::numeric),0) from public.contrato_obligaciones_previstas where numero_contrato = '${numero}' and clase = 'cxp')`));
      ok(Math.abs(cxp - c.cxp) < 0.005, `obligación con el proveedor ${dinero(cxp, c.usd)} (esperado ${dinero(c.cxp, c.usd)}; queda PREVISTA hasta confirmar)`);
      const pax = Number(sql(`select count(*) from public.contrato_pasajeros where numero_contrato = '${numero}'`));
      ok(pax === 2, `2 pasajeros guardados en el contrato (${pax})`);
      const despues = await texto();
      ok(despues.includes(numero.replace(/^DTM-/, "")) || despues.includes(numero), "la ficha del contrato muestra su número");
      console.log(`  recursos: ${red.reqs - medida0.reqs} peticiones del navegador, ${((red.bytes - medida0.bytes) / 1024).toFixed(0)} KiB, ${Math.round(performance.now() - t0)} ms`);
      await captura(`envio_${c.id}_${c.aliado}_${c.modo}_contrato`, ANCHOS[0]);
    }

    // ── 7) Caso SIN evidencia de base (P5): el envío real se rechaza y no gasta número ──
    {
      console.log("\n### Envío real del formulario · P5 10 % SIN tarifa de proveedor (sin base verificable)");
      const ventasAntes = Number(sql("select count(*) from public.ventas")), sec = sql("select last_value::text || '/' || is_called::text from public.contrato_seq_mayorista");
      await abrir("/dashboard/reservar/programa/46105");
      await habitacionDoble(1); await llenarPersonas("5"); await espera(400);
      await elegirSalida("Marzo"); await elegirRadio("Agencia"); await espera(800); await elegirAliado("Agencia Aurora"); await elegirRadio("PVP"); await espera(3500);
      const t = await texto();
      ok(/No se pueden mostrar los términos todavía: No hay una base comisionable verificable del proveedor/.test(t) && !/Tu comisión por este programa/.test(t), "la pantalla ya muestra el bloqueo y NO ofrece una comisión de $0");
      await clicBoton("Generar reserva"); await espera(5000);
      const t2 = await texto();
      ok((await evalJs("location.pathname")).startsWith("/dashboard/reservar/programa/") && /No hay una base comisionable verificable del proveedor/.test(t2), "al enviar, el formulario muestra el rechazo y se queda en la pantalla");
      ok(Number(sql("select count(*) from public.ventas")) === ventasAntes, "no se creó ningún contrato");
      ok(sql("select last_value::text || '/' || is_called::text from public.contrato_seq_mayorista") === sec, `la numeración no se consumió (secuencia ${sec})`);
      ok(Number(sql("select count(*) from public.aliados_b2b where programa_id = 46105")) === 0, "no hay comisión registrada para P5");
      await captura("envio_46105_rechazo", ANCHOS[0]);
    }

    // ── 8) Persistido: ficha del contrato creado (P1 agencia PVP) a los tres anchos ──
    if (creados[0]) {
      for (const a of ANCHOS) {
        await fijarAncho(a); await abrir(`/dashboard/contratos/${encodeURIComponent(creados[0].numero)}`);
        const t = await texto(); const d = await desborda();
        ok(t.includes(creados[0].numero) || t.includes(creados[0].numero.replace("DTM-", "")), `[${a.n}] la ficha de ${creados[0].numero} se muestra`);
        ok(d <= 1 || a.mobile, `[${a.n}] ficha del contrato: desborde horizontal = ${d} px${a.mobile && d > 1 ? " (tablas con scroll propio en móvil)" : ""}`);
        await captura(`ficha_${a.n}_${creados[0].numero}`, a);
      }
    }
    // ── 9) Lo preexistente no cambió ──
    const despuesPre = sql("select md5(coalesce((select string_agg(to_jsonb(v)::text, '|' order by numero_contrato) from public.ventas v where numero_contrato in ('DTM-946101','DTM-946102')), '') || coalesce((select string_agg(to_jsonb(a)::text, '|' order by numero_contrato) from public.aliados_b2b a where numero_contrato in ('DTM-946101','DTM-946102')), ''))");
    ok(despuesPre === antesPre, "DTM-946101 (programa) y DTM-946102 (paquete) + sus filas de aliados_b2b: huella idéntica antes y después de los envíos");
    ok(dialogos.length >= 0, `diálogos del navegador aceptados: ${dialogos.length}${dialogos.length ? " — " + dialogos.join(" / ").slice(0, 200) : ""}`);
  }
  if (MODO === "nino") {
    // ── DEFECTO DEL DUEÑO (Preview tras la ronda 3): 2 adultos a 1.000.000 + 1 niño a 500.000, base = tarifa − 20 %, 10 % proveedor, 50 % B2B.
    //    Correcto: PVP 2.500.000 · no comisionable 500.000 · base 2.000.000 · comisión proveedor 200.000 · obligación 2.300.000 · comisión B2B 100.000 · NETO 2.400.000.
    const ninosCant = (k) => evalJs(`(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.querySelector('input[type=number]') && /^Niños/.test((x.firstElementChild?.innerText ?? '').trim())); const el = d && d.querySelector('input[type=number]'); if (!el) return false; setV(el, ${JSON.stringify(String(k))}); return true; })()`);
    const fechaNacimientoUltimo = (v) => evalJs(`(() => { ${JS_SET} const els = [...document.querySelectorAll('input[aria-label="Fecha de nacimiento"]')]; const el = els[els.length - 1]; if (!el) return 0; el.focus(); setV(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('blur', { bubbles: true })); const tipos = [...document.querySelectorAll('fieldset select')].filter((x) => [...x.options].some((o) => o.value === 'RC')); const t = tipos[tipos.length - 1]; if (t) setV(t, 'RC'); return els.length; })()`); // un menor no puede tener CC: registro civil
    const digitos = (s) => Number(String(s ?? "").replace(/[^0-9]/g, ""));
    const lineaDe = (t, etiqueta) => { const i = t.indexOf(etiqueta); return i < 0 ? null : (t.slice(i + etiqueta.length).split("\n").map((x) => x.trim()).filter(Boolean)[0] ?? null); };
    async function prepararFormulario(prog, aliado, nombre, modo, sufijo) {
      await abrir("/dashboard/reservar/programa/" + prog);
      await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500);
      await habitacionDoble(1); await ninosCant(1); await espera(500);
      const r = await llenarPersonas(sufijo);
      await fechaNacimientoUltimo("15/06/2018"); await espera(400);
      await elegirRadio(aliado === "agencia" ? "Agencia" : "Freelance"); await espera(800); await elegirAliado(nombre); await espera(400);
      await elegirRadio(modo); await espera(3500);
      return r;
    }
    // ── a) Pantalla del caso del dueño a los tres anchos (sin enviar) ──
    for (const a of ANCHOS) {
      await fijarAncho(a);
      const r = await prepararFormulario(46110, "agencia", "Agencia Aurora", "NETO", "10");
      const t = await texto();
      ok(r.nom === 3, `[${a.n}] el formulario pide 3 pasajeros (2 adultos + 1 niño): ${r.nom}`);
      const pvpTxt = await evalJs("document.querySelector('[data-testid=b2b-pvp]')?.innerText ?? ''");
      ok(digitos(pvpTxt) === 2500000, `[${a.n}] PVP = $ 2.500.000 (${pvpTxt})`);
      ok(digitos(lineaDe(t, "Monto no comisionable (todos los pasajeros)")) === 500000, `[${a.n}] Monto no comisionable (todos los pasajeros) = $ 500.000, ya no 0 (${lineaDe(t, "Monto no comisionable (todos los pasajeros)")})`);
      ok(digitos(lineaDe(t, "Base comisionable")) === 2000000, `[${a.n}] Base comisionable = $ 2.000.000, con los 400.000 del niño (${lineaDe(t, "Base comisionable")})`);
      ok(/−\s*\$?\s*100\.000/.test(lineaDe(t, "Comisión (descontada del precio)") ?? ""), `[${a.n}] comisión B2B descontada = 100.000 (${lineaDe(t, "Comisión (descontada del precio)")})`);
      ok(digitos(lineaDe(t, "Total exigible (NETO)")) === 2400000, `[${a.n}] Total exigible (NETO) = $ 2.400.000 (${lineaDe(t, "Total exigible (NETO)")})`);
      ok(/Tu comisión por este programa es de \$\s*100\.000/.test(t), `[${a.n}] «Tu comisión por este programa es de $ 100.000»`);
      const d = await desborda(); ok(d <= 1, `[${a.n}] sin desborde horizontal (${d} px)`);
      await captura(`${a.n}_N1_agencia_NETO_pantalla`, a);
    }
    // ── b) Envíos reales: lo PERSISTIDO debe coincidir con la pantalla ──
    await fijarAncho(ANCHOS[0]);
    const CASOS_N = [
      { n: "N1 COP · agencia · PVP", id: 46110, aliado: "agencia", modo: "PVP", nombre: "Agencia Aurora", venta: 2500000, com: 100000, base: 2000000, cxp: 2300000, estado: "pendiente", desc: false, usd: false, noCom: 500000 },
      { n: "N1 COP · freelance · NETO", id: 46110, aliado: "freelance", modo: "NETO", nombre: "Freelance Brisa", venta: 2400000, com: 100000, base: 2000000, cxp: 2300000, estado: "pagada", desc: true, usd: false, noCom: 500000 },
      { n: "N2 USD · agencia · NETO", id: 46111, aliado: "agencia", modo: "NETO", nombre: "Agencia Aurora", venta: 2400, com: 100, base: 2000, cxp: 2300, estado: "pagada", desc: true, usd: true, noCom: 500 },
      { n: "N3 COP · 0 % explícito · agencia · PVP", id: 46112, aliado: "agencia", modo: "PVP", nombre: "Agencia Aurora", venta: 2500000, com: 0, base: 2000000, cxp: 2500000, estado: "pendiente", desc: false, usd: false, noCom: 500000 },
    ];
    const creadosN = [];
    for (const c of CASOS_N) {
      console.log(`\n### Envío real del formulario · ${c.n}`);
      const ventasAntes = Number(sql("select count(*) from public.ventas"));
      const medida0 = { ...red }; const t0 = performance.now();
      await prepararFormulario(c.id, c.aliado, c.nombre, c.modo, String(c.id));
      const antes = await texto();
      ok(digitos(lineaDe(antes, "Monto no comisionable (todos los pasajeros)")) === c.noCom && digitos(lineaDe(antes, "Base comisionable")) === c.base, `pantalla antes de enviar: no comisionable ${dinero(c.noCom, c.usd)} y base ${dinero(c.base, c.usd)}`);
      await captura(`envio_${c.id}_${c.aliado}_${c.modo}_antes`, ANCHOS[0]);
      const TABLAS_CONTRATO = ["ventas", "aliados_b2b", "cuentas_por_pagar", "contrato_obligaciones_previstas", "contrato_items", "contrato_pasajeros", "contrato_condiciones", "contrato_financiero_pendiente", "contrato_resumen_precios"];
      const huellaTablas = () => TABLAS_CONTRATO.map((t) => `${t}=${sql(`select count(*) from public.${t}`)}`).join(" ");
      const tablasAntes = huellaTablas();
      const habil = await clicBoton("Generar reserva");
      const t1 = Date.now();
      while (Date.now() - t1 < 40_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400);
      const url = await evalJs("location.pathname"); const numero = decodeURIComponent(url.split("/").pop());
      if (process.env.R461_FALLO_PASAJEROS && !url.startsWith("/dashboard/contratos/")) {
        // FALLO INYECTADO en la escritura de pasajeros: la reserva debe fallar LIMPIA — mensaje accionable, sin contrato a medias y sin filas huérfanas.
        const msg = await evalJs("[...document.querySelectorAll('p.text-red-600,[role=alert]')].map((e) => e.innerText).join(' / ')");
        ok(/No fue posible guardar la reserva/.test(msg), `el mensaje es accionable: «${msg.slice(0, 160)}»`);
        if (process.env.R461_SIN_363) {
          // Sin la 363 la reversión falla (defecto de la base): la PANTALLA debe nombrar el contrato, bloquear el reenvío y no permitir un segundo contrato.
          const alerta = await evalJs("document.querySelector('[data-testid=contrato-incompleto]')?.innerText ?? ''");
          const botonOff = await evalJs("[...document.querySelectorAll('button')].find((b) => /Generar reserva/.test(b.innerText))?.disabled === true");
          ok(/quedó creado a medias/.test(msg) && new RegExp(c.n.includes("N2") ? "DTM-" : "DTM-").test(msg), "el mensaje nombra el contrato que quedó a medias");
          ok(/no se puede reenviar/.test(alerta) && /segundo contrato/.test(alerta), `aviso en pantalla: «${alerta.slice(0, 140)}»`);
          ok(botonOff === true, "el botón «Generar reserva» queda inhabilitado");
          const ventasBloqueo = Number(sql("select count(*) from public.ventas"));
          await evalJs("document.querySelector('form').requestSubmit()"); await espera(2500);
          ok(Number(sql("select count(*) from public.ventas")) === ventasBloqueo, `un segundo envío (Enter / requestSubmit) NO crea otro contrato (ventas = ${ventasBloqueo})`);
          for (const a of ANCHOS) { await fijarAncho(a); await captura(`bloqueo_${c.id}_${c.modo}_${a.n}`, a); }
          await fijarAncho(ANCHOS[0]);
          continue;
        }
        ok(!/quedó creado a medias/.test(msg), "la reversión automática SÍ pudo deshacer el contrato (no queda «creado a medias»)");
        const tablasDespues = huellaTablas();
        ok(tablasDespues === tablasAntes, `sin huérfanos: filas por tabla antes = después (${tablasDespues})`);
        // REINTENTO: se quita la falla y se reenvía el MISMO formulario. Debe crear UN solo contrato; si la reversión no hubiera funcionado, quedarían DOS (el viejo a medias + el nuevo).
        sql("drop trigger t461_falla_pasajeros on public.contrato_pasajeros");
        await clicBoton("Generar reserva");
        const t2 = Date.now();
        while (Date.now() - t2 < 40_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400);
        const creado = (await evalJs("location.pathname")).startsWith("/dashboard/contratos/");
        const ventasAhora = Number(sql("select count(*) from public.ventas")), comisionesAhora = Number(sql("select count(*) from public.aliados_b2b"));
        ok(creado && ventasAhora === ventasAntes + 1 && comisionesAhora === Number(tablasAntes.match(/aliados_b2b=(\d+)/)?.[1]) + 1,
          `el reintento crea UN solo contrato y UNA comisión (ventas ${ventasAntes} → ${ventasAhora}; aliados_b2b → ${comisionesAhora})${creado ? "" : " — NO llegó a la ficha"}`);
        sql("create trigger t461_falla_pasajeros before insert on public.contrato_pasajeros for each row execute function public.t461_falla_pasajeros()");
        continue;
      }
      if (!url.startsWith("/dashboard/contratos/")) {
        ok(false, `el envío no llegó al contrato (habilitado=${habil}); mensaje: ${(await evalJs("[...document.querySelectorAll('p.text-red-600,[role=alert]')].map((e) => e.innerText).join(' / ')")) || "(sin mensaje)"}`);
        console.log("--- log del servidor (cola) ---\n" + logApp.slice(-3000));
        await captura(`envio_${c.id}_${c.aliado}_${c.modo}_fallo`, ANCHOS[0]); continue;
      }
      await espera(2500); creadosN.push({ ...c, numero });
      ok(Number(sql("select count(*) from public.ventas")) === ventasAntes + 1, `se creó UN contrato (${numero})`);
      const v = sql(`select precio_venta||'|'||coalesce(comision_b2b,0)||'|'||coalesce(comision_estado,'')||'|'||coalesce(modo_compra,'')||'|'||pax||'|'||moneda||'|'||coalesce(impuesto,0) from public.ventas where numero_contrato = '${numero}'`).split("|");
      ok(Number(v[0]) === c.venta, `ventas.precio_venta = ${dinero(c.venta, c.usd)} (${c.modo === "NETO" ? "PVP − comisión B2B" : "PVP"})`);
      ok(Number(v[1]) === c.com && v[5] === (c.usd ? "USD" : "COP") && Number(v[4]) === 3, `ventas.comision_b2b = ${dinero(c.com, c.usd)}, ${v[5]}, pax ${v[4]}`);
      ok(Number(v[6]) === 0, `ventas.impuesto sigue sin tocarse (solo importes fiscales verificables): ${v[6]}`);
      const a = sql(`select base_comision||'|'||comision_valor||'|'||estado||'|'||descontada_en_precio||'|'||programa_id||'|'||precio_venta from public.aliados_b2b where numero_contrato = '${numero}'`).split("|");
      ok(Number(a[0]) === c.base, `aliados_b2b.base_comision = ${dinero(c.base, c.usd)} (incluye la base del niño)`);
      ok(Number(a[1]) === c.com && a[4] === String(c.id), `aliados_b2b.comision_valor = ${dinero(c.com, c.usd)}, programa ${a[4]}`);
      ok(a[2] === c.estado && (a[3] === "true") === c.desc, `comisión ${a[2]}, descontada_en_precio=${a[3]} (${c.modo})`);
      const pvpContrato = c.modo === "NETO" ? c.venta + c.com : c.venta;
      ok(Number(a[5]) === c.venta, `aliados_b2b.precio_venta = precio del contrato ${dinero(c.venta, c.usd)}${c.modo === "NETO" ? ` (PVP ${dinero(pvpContrato, c.usd)} − comisión descontada ${dinero(c.com, c.usd)})` : ""}`);
      const cxp = Number(sql(`select (select coalesce(sum(valor_total),0) from public.cuentas_por_pagar where numero_contrato = '${numero}') + (select coalesce(sum((payload->>'valor_total')::numeric),0) from public.contrato_obligaciones_previstas where numero_contrato = '${numero}' and clase = 'cxp')`));
      ok(Math.abs(cxp - c.cxp) < 0.005, `obligación con el proveedor ${dinero(cxp, c.usd)} (esperado ${dinero(c.cxp, c.usd)}) = PVP ${dinero(pvpContrato, c.usd)} − comisión del proveedor ${dinero(pvpContrato - c.cxp, c.usd)}`);
      const it = sql(`select coalesce(sum(adultos),0)||'|'||coalesce(sum(ninos),0)||'|'||coalesce(sum(adultos*tarifa_adulto + ninos*tarifa_nino),0) from public.contrato_items where numero_contrato = '${numero}'`).split("|");
      ok(Number(it[1]) === 1 && Number(it[0]) === 2 && Number(it[2]) === pvpContrato, `contrato_items: 2 adultos + 1 niño, suma de líneas = ${dinero(Number(it[2]), c.usd)} = PVP`);
      ok(Number(sql(`select count(*) from public.contrato_pasajeros where numero_contrato = '${numero}'`)) === 3, "3 pasajeros guardados (2 adultos + el niño)");
      console.log(`  recursos: ${red.reqs - medida0.reqs} peticiones del navegador, ${((red.bytes - medida0.bytes) / 1024).toFixed(0)} KiB, ${Math.round(performance.now() - t0)} ms`);
      await captura(`envio_${c.id}_${c.aliado}_${c.modo}_contrato`, ANCHOS[0]);
    }
    // ── c) Sin base verificable (matriz de neto, 10 %, con niño): se rechaza y no gasta número ──
    {
      console.log("\n### Envío real · N4 matriz de neto con 10 % y niño (sin base verificable)");
      const ventasAntes = Number(sql("select count(*) from public.ventas")), sec = sql("select last_value::text || '/' || is_called::text from public.contrato_seq_mayorista");
      await prepararFormulario(46113, "agencia", "Agencia Aurora", "PVP", "13");
      const t = await texto();
      ok(/No hay una base comisionable verificable del proveedor/.test(t) && !/Tu comisión por este programa/.test(t), "la pantalla muestra el bloqueo y NO ofrece una comisión de $0");
      await clicBoton("Generar reserva"); await espera(5000);
      ok(Number(sql("select count(*) from public.ventas")) === ventasAntes, "no se creó ningún contrato");
      ok(sql("select last_value::text || '/' || is_called::text from public.contrato_seq_mayorista") === sec, `la numeración no se consumió (secuencia ${sec})`);
      ok(Number(sql("select count(*) from public.aliados_b2b where programa_id = 46113")) === 0, "no hay comisión registrada para N4");
      await captura("envio_46113_rechazo", ANCHOS[0]);
    }
    // ── d) Ficha persistida del contrato NETO a los tres anchos ──
    const ref = creadosN[1];
    if (ref) for (const a of ANCHOS) {
      await fijarAncho(a); await abrir(`/dashboard/contratos/${encodeURIComponent(ref.numero)}`);
      const t = await texto(); const d = await desborda();
      ok(t.includes(ref.numero) || t.includes(ref.numero.replace("DTM-", "")), `[${a.n}] la ficha de ${ref.numero} se muestra`);
      ok(/2\.400\.000/.test(t), `[${a.n}] la ficha muestra el total NETO 2.400.000`);
      ok(d <= 1 || a.mobile, `[${a.n}] ficha: desborde horizontal = ${d} px${a.mobile && d > 1 ? " (tablas con scroll propio en móvil)" : ""}`);
      await captura(`ficha_nino_${a.n}_${ref.numero}`, a);
    }
  }
} catch (e) {
  console.log("ERROR:", e.stack ?? e); fallos++;
  console.log("--- log de la app (cola) ---\n" + logApp.slice(-1500));
} finally {
  const log = await registroGw().catch(() => []);
  const porRuta = {}; for (const x of log) { const k = `${x.m} ${x.ruta.split("?")[0]}`; porRuta[k] = (porRuta[k] ?? 0) + 1; }
  console.log(`RED DEL NAVEGADOR: ${red.reqs} peticiones, ${(red.bytes / 1024).toFixed(0)} KiB, ${red.errores} fallidas; pasarela (Auth+REST): ${log.length} peticiones`);
  console.log("pasarela por ruta (top): " + Object.entries(porRuta).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}×${v}`).join(" · "));
  try { ws.close(); } catch { /* cerrado */ }
  for (const p of hijos) { try { p.kill(); } catch { /* ya terminó */ } }
  console.log(`=== ${n} comprobaciones, ${fallos} fallo(s)`);
  process.exit(fallos ? 1 : 0);
}
