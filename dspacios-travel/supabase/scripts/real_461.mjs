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
let nid = 0; const pend = new Map(); const eventos = []; const red = { reqs: 0, bytes: 0, errores: 0 }; const urlsRed = new Map(); const fallidasDetalle = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); return; }
  if (d.method) {
    eventos.push(d);
    if (d.method === "Network.requestWillBeSent") { red.reqs++; urlsRed.set(d.params.requestId, `${d.params.request.method} ${d.params.request.url.slice(0, 110)}`); }
    if (d.method === "Network.loadingFinished") red.bytes += d.params.encodedDataLength ?? 0;
    if (d.method === "Network.loadingFailed") { red.errores++; fallidasDetalle.push(`${urlsRed.get(d.params.requestId) ?? d.params.requestId} → ${d.params.errorText}${d.params.canceled ? " (cancelada por el navegador)" : ""}`); }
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

  if (MODO === "portal") {
    // ── CUENTAS DE REVISIÓN DEL PORTAL (agencia y freelance) · script cuentas_portal_revision_461.sql: no destructivo e idempotente. Inicio de sesión REAL (GoTrue) y alcance observado del portal. ──
    const ACCS = [{ email: "agencia.461@t461.test", id: "46100000-0000-4000-8000-000000000011", aliado: 46101, rol: "agencia" }, { email: "freelance.461@t461.test", id: "46100000-0000-4000-8000-000000000012", aliado: 46102, rol: "freelance" }];
    const correr = () => execSync(`${PS} -f - 2>&1`, { input: fs.readFileSync(path.join(process.cwd(), "supabase/scripts/cuentas_portal_revision_461.sql")), encoding: "utf8" });
    const hash = (email) => sql(`select md5(coalesce(encrypted_password,'') || '|' || coalesce(updated_at::text,'')) from auth.users where email = '${email}'`);
    console.log("\n### Script de cuentas del portal: primera corrida (crea) y segunda (idempotente)");
    const hashOps = hash("operaciones.461@t461.test");
    const out1 = correr();
    ok(/CREADA\s+agencia\.461@t461\.test/.test(out1) && /CREADA\s+freelance\.461@t461\.test/.test(out1), "1.ª corrida: crea las dos cuentas (agencia y freelance)");
    ok(hash("operaciones.461@t461.test") === hashOps, "las cuentas existentes de la semilla (operaciones.461) NO se tocaron (contraseña y fecha intactas)");
    const h1 = ACCS.map((a) => hash(a.email));
    const nUsuarios = sql("select count(*) from public.usuarios"); const nAuth = sql("select count(*) from auth.users");
    const out2 = correr();
    ok(/EXISTE\s+agencia\.461@t461\.test/.test(out2) && /EXISTE\s+freelance\.461@t461\.test/.test(out2) && /0 cuenta\(s\) creada\(s\), 2 existente\(s\)/.test(out2), "2.ª corrida: informa EXISTE para ambas y no crea nada");
    ok(ACCS.every((a, i) => hash(a.email) === h1[i]) && sql("select count(*) from public.usuarios") === nUsuarios && sql("select count(*) from auth.users") === nAuth, "2.ª corrida: ni la contraseña ni ninguna fila cambió");
    // Una cuenta ya existente con OTRA contraseña y OTRO rol NO se pisa: se simula con una cuenta propia del revisor.
    sql("update auth.users set encrypted_password = extensions.crypt('ClaveDelRevisor1!', extensions.gen_salt('bf')) where email = 'freelance.461@t461.test'");
    const hRev = hash("freelance.461@t461.test"); correr();
    ok(hash("freelance.461@t461.test") === hRev, "una cuenta existente con la contraseña del revisor NO se reinicia");
    sql("update auth.users set encrypted_password = extensions.crypt('Prueba461!', extensions.gen_salt('bf')) where email = 'freelance.461@t461.test'");
    for (const a of ACCS) {
      const u = sql(`select rol::text || '|' || tenant || '|' || activo::text || '|' || coalesce(aliado_id::text, '') from public.usuarios where id = '${a.id}'`).split("|");
      ok(u[0] === a.rol && u[1] === "mayorista" && u[2] === "true" && Number(u[3]) === a.aliado, `${a.email}: rol ${u[0]}, tenant ${u[1]}, activa, enlazada al aliado ${u[3]} (${sql(`select nombre from public.aliados where id = ${a.aliado}`)})`);
      const r = await fetch(`${URL_GW}/auth/v1/token?grant_type=password`, cuerpo(a, "Prueba461!"));
      ok(r.status === 200 && !!(await r.json()).access_token, `${a.email}: inicio de sesión REAL contra GoTrue = 200`);
      const mal = await fetch(`${URL_GW}/auth/v1/token?grant_type=password`, cuerpo(a, "Equivocada1!"));
      ok(mal.status === 400, `${a.email}: una contraseña equivocada se rechaza (${mal.status})`);
    }
    console.log("\n### Alcance OBSERVADO del portal (nada se da por soportado sin verlo)");
    const rutas = [
      ["/portal/b2b", "inicio del portal"], ["/portal/b2b/programas/46120", "programa por SALIDA"], ["/portal/b2b/programas/46126", "programa por CATEGORÍA"], ["/portal/b2b/programas/46122", "programa HOTEL + VIGENCIA"],
      ["/portal/b2b/cotizaciones", "cotizaciones"], ["/portal/b2b/ventas", "ventas"], ["/portal/b2b/cartera", "cartera"], ["/portal/b2b/documentos", "documentos"], ["/dashboard/reservar/programa/46120", "reservar programa (formulario INTERNO)"], ["/dashboard/producto/programas", "montaje de programas (INTERNO)"],
    ];
    const resumen = [];
    for (const a of ACCS) {
      for (const ancho of [ANCHOS[0], ANCHOS[2]]) {
        await fijarAncho(ancho);
        const ruta0 = await iniciarSesionPorFormulario(a, "Prueba461!");
        if (ancho === ANCHOS[0]) ok(ruta0.startsWith("/portal"), `${a.email} entra por la pantalla /login y aterriza en el portal (${ruta0})`);
        for (const [r, etiqueta] of rutas) {
          if (ancho !== ANCHOS[0] && !/^\/portal\/b2b(\/programas\/46120)?$/.test(r)) continue;
          await abrir(r); await espera(1500);
          const fin = await evalJs("location.pathname"); const t = (await texto()).replace(/\s+/g, " ").slice(0, 160);
          const d = await desborda();
          resumen.push(`${a.rol} · ${ancho.n} · ${etiqueta} (${r}) → ${fin} · ${t}`);
          if (/^\/portal/.test(r)) ok(fin === r && d <= 1 || ancho.mobile, `[${a.rol} · ${ancho.n}] ${etiqueta}: abre sin desborde (${fin}, ${d} px)`);
          else ok(!fin.startsWith("/dashboard/producto"), `[${a.rol} · ${ancho.n}] ${etiqueta}: un aliado NO entra al montaje interno (→ ${fin})`);
          if (ancho === ANCHOS[0]) await captura(`portal_${a.rol}_${r.replace(/[^a-z0-9]+/gi, "_")}`, ancho);
        }
      }
    }
    fs.writeFileSync(path.join(EVID, "alcance_portal_observado.txt"), resumen.join("\n") + "\n");
    console.log(resumen.join("\n"));
  }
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
  if (MODO === "documento") {
    // ── DOCUMENTO DEL CLIENTE de una reserva de PROGRAMA: reserva real (formulario) → contrato guardado → documento (/contrato/[numero] y /c/[token]) ──
    // Regla del dueño: UN ítem «Paquete Turístico …» con adultos, niños y sus tarifas en la misma fila; sin filas técnicas por habitación/categoría ni ítem aparte para el niño; sin «Ajuste por redondeo».
    const hab = (rotulo, k) => evalJs(`(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.querySelector('input[type=number]') && new RegExp('^' + ${JSON.stringify(rotulo)}).test((x.firstElementChild?.innerText ?? '').trim())); const el = d && d.querySelector('input[type=number]'); if (!el) return false; setV(el, ${JSON.stringify(String(k))}); return true; })()`);
    const nacUltimo = (v) => evalJs(`(() => { ${JS_SET} const els = [...document.querySelectorAll('input[aria-label="Fecha de nacimiento"]')]; const el = els[els.length - 1]; if (!el) return 0; el.focus(); setV(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('blur', { bubbles: true })); const tipos = [...document.querySelectorAll('fieldset select')].filter((x) => [...x.options].some((o) => o.value === 'RC')); const t = tipos[tipos.length - 1]; if (t) setV(t, 'RC'); return els.length; })()`);
    const num = (t, usd) => (usd ? Number(String(t).replace(/[^0-9.]/g, "")) : Number(String(t).replace(/[^0-9]/g, "")));
    const filasDoc = () => evalJs(`[...document.querySelectorAll('[data-testid="fila-paquete-turistico"]')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.replace(/\\s+/g, ' ').trim()))`);
    const visible = (sel) => evalJs(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0; })()`);
    const textoDoc = () => evalJs("(document.querySelector('[data-testid=paquete-programa]')?.closest('section,div.max-w-4xl,main') ?? document.body).innerText");
    async function reservar(c) {
      await abrir("/dashboard/reservar/programa/" + c.prog);
      await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500);
      for (const [rotulo, k] of Object.entries(c.habs)) await hab(rotulo, k);
      if (c.ninos > 0) await ninosCantDoc(c.ninos);
      await espera(500);
      await llenarPersonas(String(c.prog) + String(c.clave));
      if (c.ninos > 0) await nacUltimo("15/06/2018");
      await espera(400);
      await elegirRadio(c.aliado === "agencia" ? "Agencia" : "Freelance"); await espera(800); await elegirAliado(c.nombre); await espera(400);
      await elegirRadio(c.modo); await espera(3500);
      await clicBoton("Generar reserva");
      const t1 = Date.now();
      while (Date.now() - t1 < 40_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400);
      const url = await evalJs("location.pathname");
      return url.startsWith("/dashboard/contratos/") ? decodeURIComponent(url.split("/").pop()) : null;
    }
    const ninosCantDoc = (k) => evalJs(`(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.querySelector('input[type=number]') && /^Niños/.test((x.firstElementChild?.innerText ?? '').trim())); const el = d && d.querySelector('input[type=number]'); if (!el) return false; setV(el, ${JSON.stringify(String(k))}); return true; })()`);

    const CASOS_D = [
      { id: "D1", n: "OWNER · NETO COP (freelance): 1 doble + 1 niño", prog: 46110, habs: { Doble: 1 }, ninos: 1, aliado: "freelance", nombre: "Freelance Brisa", modo: "NETO", usd: false, venta: 2400000, filas: [[2, 1, 960000, 480000, 2400000]], completo: true },
      { id: "D2", n: "PVP COP (agencia): 1 doble + 1 niño", prog: 46110, habs: { Doble: 1 }, ninos: 1, aliado: "agencia", nombre: "Agencia Aurora", modo: "PVP", usd: false, venta: 2500000, filas: [[2, 1, 1000000, 500000, 2500000]] },
      { id: "D3", n: "NETO USD (agencia): 1 doble + 1 niño", prog: 46111, habs: { Doble: 1 }, ninos: 1, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", usd: true, venta: 2400, filas: [[2, 1, 960, 480, 2400]] },
      { id: "D4", n: "PVP COP: solo adultos (1 doble, sin niños)", prog: 46110, habs: { Doble: 1 }, ninos: 0, aliado: "agencia", nombre: "Agencia Aurora", modo: "PVP", usd: false, venta: 2000000, filas: [[2, 0, 1000000, 0, 2000000]] },
      { id: "D5", n: "PVP COP: 2 habitaciones dobles (4 adultos) + 1 niño", prog: 46110, habs: { Doble: 2 }, ninos: 1, aliado: "agencia", nombre: "Agencia Aurora", modo: "PVP", usd: false, venta: 4500000, filas: [[4, 1, 1000000, 500000, 4500000]] },
      { id: "D6", n: "PVP COP: doble + sencilla (tarifas distintas) + 1 niño", prog: 46114, habs: { Doble: 1, Sencilla: 1 }, ninos: 1, aliado: "agencia", nombre: "Agencia Aurora", modo: "PVP", usd: false, venta: 3800000, filas: [[3, 1, null, 500000, 3800000]], desgloseA: [[2, 1000000], [1, 1300000]] },
      { id: "D7", n: "NETO COP: doble + sencilla (tarifas distintas) + 1 niño", prog: 46114, habs: { Doble: 1, Sencilla: 1 }, ninos: 1, aliado: "freelance", nombre: "Freelance Brisa", modo: "NETO", usd: false, venta: 3648000, filas: [[3, 1, null, 480000, 3648000]], desgloseA: [[2, 960000], [1, 1248000]] },
      { id: "D8", n: "NETO COP con MONTO FIJO no comisionable (100.000 por persona): comisión por BASE, no proporcional al PVP", prog: 46127, habs: { Doble: 1 }, ninos: 1, aliado: "freelance", nombre: "Freelance Brisa", modo: "NETO", usd: false, venta: 2390000, filas: [[2, 1, 955000, 480000, 2390000]], comision: 110000 },
    ];
    const creadosD = [];
    for (const [idx, c] of CASOS_D.entries()) {
      c.clave = idx + 1;
      console.log(`\n### ${c.id} · ${c.n}`);
      await fijarAncho(ANCHOS[0]);
      const numero = await reservar(c);
      if (!numero) { ok(false, `${c.id}: la reserva no llegó al contrato`); continue; }
      await espera(1500);
      // — lo guardado NO se reescribe: sigue con sus líneas técnicas y el total exacto —
      const v = sql(`select precio_venta||'|'||tipo_paquete||'|'||coalesce(share_token::text,'') from public.ventas where numero_contrato = '${numero}'`).split("|");
      ok(Number(v[0]) === c.venta && v[1] === "programa", `guardado: precio_venta ${dinero(c.venta, c.usd)}, tipo_paquete=programa`);
      const items = sql(`select string_agg(descripcion, ' // ' order by orden) from public.contrato_items where numero_contrato = '${numero}'`);
      ok(/ hab /.test(items) && (c.ninos === 0 || /niño\(s\)/.test(items)), `guardado: contrato_items conserva sus líneas técnicas (${items.slice(0, 120)})`);
      c.token = v[2];
      creadosD.push({ ...c, numero });
      // — documento del cliente (/contrato/[numero]) en escritorio —
      await abrir(`/contrato/${encodeURIComponent(numero)}`); await espera(1500);
      const filas = await filasDoc();
      ok(filas.length === c.filas.length, `${c.id}: documento con ${c.filas.length} fila(s) «Paquete Turístico» (${filas.length})`);
      c.filas.forEach((esp, i) => {
        const f = filas[i] ?? [];
        const tarifaAdultoOk = c.desgloseA ? c.desgloseA.every(([n, t]) => new RegExp(n + "\\s*×\\D*" + t.toLocaleString("es-CO").replace(/\./g, "\\.")).test(f[3] ?? "")) : num(f[3], c.usd) === esp[2];
        ok(/^Paquete Turístico/.test(f[0] ?? "") && Number(f[1]) === esp[0] && Number(f[2]) === esp[1] && tarifaAdultoOk && num(f[4], c.usd) === esp[3] && num(f[5], c.usd) === esp[4],
          `${c.id} fila ${i + 1}: «${f[0]}» · adultos ${f[1]} · niños ${f[2]} · tarifa adulto ${f[3]} · tarifa niño ${f[4]} · total ${f[5]}  (esperado ${esp.join(" / ")})`);
      });
      const todo = await evalJs("document.body.innerText");
      ok(!/\d+ hab /.test(todo) && !/niño\(s\)/.test(todo) && !/Ajuste por redondeo/.test(todo) && !/\[461\] Estándar\s*\(/.test(todo), `${c.id}: sin filas técnicas, sin ítem de niño aparte y sin «Ajuste por redondeo»`);
      ok(/Servicio \/ Plan\s*\n?\s*\[461\] Estándar/i.test(todo) || /Servicio \/ Plan[\s\S]{0,40}\[461\] Estándar/i.test(todo), `${c.id}: la categoría guardada sigue en «Servicio / Plan»`);
      const totalDoc = (todo.match(/Total del contrato\s*\n?\s*([^\n]+)/i) ?? [])[1]; // innerText aplica el «uppercase» de la etiqueta
      ok(num(totalDoc, c.usd) === c.venta, `${c.id}: «Total del contrato» = ${dinero(c.venta, c.usd)} exacto (${totalDoc})`);
      const d = await desborda(); ok(d <= 1, `${c.id}: sin desborde horizontal en escritorio (${d} px)`);
    }

    // ── Inspección completa del caso del dueño (D1): 3 anchos, enlace público, impresión y PDF ──
    const d1 = creadosD.find((x) => x.id === "D1");
    if (d1) {
      console.log("\n### D1 · inspección completa del documento (3 anchos, /c/[token], impresión y PDF)");
      for (const ruta of [`/contrato/${encodeURIComponent(d1.numero)}`, `/c/${d1.token}`]) {
        for (const a of ANCHOS) {
          await fijarAncho(a); await abrir(ruta); await espera(1500);
          const etiqueta = ruta.startsWith("/c/") ? "enlace" : "contrato";
          const tablaVisible = await visible('[data-testid="paquete-programa"] table');
          const tarjetaVisible = await visible('[data-testid="paquete-movil"]');
          ok(a.mobile ? (!tablaVisible && tarjetaVisible) : (tablaVisible && !tarjetaVisible), `[${etiqueta} · ${a.n}] ${a.mobile ? "tarjeta móvil visible y tabla oculta" : "tabla visible y tarjeta oculta"}`);
          const t = await textoDoc();
          ok(/Paquete Turístico/.test(t) && /Adultos/.test(t) && /Niños/.test(t), `[${etiqueta} · ${a.n}] «Paquete Turístico», adultos y niños en el mismo ítem`);
          if (a.mobile) {
            const m = await evalJs("document.querySelector('[data-testid=paquete-movil]').innerText.replace(/\\s+/g, ' ')");
            ok(/Adultos \(2\).*960\.000/.test(m) && /Niños \(1\).*480\.000/.test(m) && /Valor total.*2\.400\.000/.test(m), `[${etiqueta} · movil] tarjeta: ${m.slice(0, 150)}`);
          } else {
            const f = await filasDoc(); ok(f.length === 1 && Number(f[0][1]) === 2 && Number(f[0][2]) === 1 && num(f[0][3], false) === 960000 && num(f[0][4], false) === 480000 && num(f[0][5], false) === 2400000, `[${etiqueta} · ${a.n}] fila: ${(f[0] ?? []).join(" | ")}`);
          }
          const dd = await desborda(); ok(dd <= 1, `[${etiqueta} · ${a.n}] sin desborde horizontal (${dd} px)`);
          await captura(`documento_${etiqueta}_${a.n}`, a);
        }
      }
      // Impresión / PDF: medios de impresión emulados (la tabla de siempre, no la tarjeta) y PDF real generado por el navegador.
      await fijarAncho(ANCHOS[0]); await abrir(`/contrato/${encodeURIComponent(d1.numero)}`); await espera(1500);
      await cmd("Emulation.setEmulatedMedia", { media: "print" }); await espera(500);
      ok((await visible('[data-testid="paquete-programa"] table')) && !(await visible('[data-testid="paquete-movil"]')), "[impresión] medio «print»: tabla visible, tarjeta móvil oculta");
      const pdf = await cmd("Page.printToPDF", { printBackground: true, preferCSSPageSize: true });
      const buf = Buffer.from(pdf.result.data, "base64");
      fs.writeFileSync(path.join(EVID, `documento_${d1.numero}.pdf`), buf);
      const paginas = (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
      ok(buf.slice(0, 5).toString() === "%PDF-" && buf.length > 20_000 && paginas >= 1, `[PDF] generado por el navegador: ${(buf.length / 1024).toFixed(0)} KiB, ${paginas} página(s)`);
      await cmd("Emulation.setEmulatedMedia", { media: "" });
    }
  }
  if (MODO === "estructuras" || MODO === "editores" || MODO === "servicios" || MODO === "asistencia" || MODO === "pvpasist") {
    // ── RONDA 6: «Precio de venta del proveedor» en SALIDAS y en HOTEL + VIGENCIA (estancia incluida y noches adicionales), con su regresión de NETO. Reserva REAL por el formulario. ──
    const ninosCant = (k) => evalJs(`(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.querySelector('input[type=number]') && /^Niños/.test((x.firstElementChild?.innerText ?? '').trim())); const el = d && d.querySelector('input[type=number]'); if (!el) return false; setV(el, ${JSON.stringify(String(k))}); return true; })()`);
    const nacUltimo = (v) => evalJs(`(() => { ${JS_SET} const els = [...document.querySelectorAll('input[aria-label="Fecha de nacimiento"]')]; const el = els[els.length - 1]; if (!el) return 0; el.focus(); setV(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('blur', { bubbles: true })); const tipos = [...document.querySelectorAll('fieldset select')].filter((x) => [...x.options].some((o) => o.value === 'RC')); const t = tipos[tipos.length - 1]; if (t) setV(t, 'RC'); return els.length; })()`); // un menor no puede tener CC: registro civil
    const habRot = (rotulo, k) => evalJs(`(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.querySelector('input[type=number]') && new RegExp('^' + ${JSON.stringify(rotulo)}).test((x.firstElementChild?.innerText ?? '').trim())); const el = d && d.querySelector('input[type=number]'); if (!el) return false; setV(el, ${JSON.stringify(String(k))}); return true; })()`);
    const marcarServicio = (nombre) => evalJs(`(() => { const el = document.querySelector('input[aria-label=${JSON.stringify("Agregar " + nombre)}]'); if (!el) return false; if (!el.checked) el.click(); return true; })()`);
    const habDoble = (k) => evalJs(`(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.querySelector('input[type=number]') && /^Doble/.test((x.firstElementChild?.innerText ?? '').trim())); const el = d && d.querySelector('input[type=number]'); if (!el) return false; setV(el, ${JSON.stringify(String(k))}); return true; })()`);
    const porAria = (aria, valor) => evalJs(`(() => { ${JS_SET} const el = document.querySelector('input[aria-label=${JSON.stringify(aria)}]'); if (!el) return false; setV(el, ${JSON.stringify(String(valor))}); return true; })()`);
    const digitos = (s) => Number(String(s ?? "").replace(/[^0-9]/g, ""));
    const lineaDe = (t, etiqueta) => { const i = t.indexOf(etiqueta); return i < 0 ? null : (t.slice(i + etiqueta.length).split("\n").map((x) => x.trim()).filter(Boolean)[0] ?? null); };
    async function preparar(c, sufijo) {
      await abrir("/dashboard/reservar/programa/" + c.prog);
      if (c.hotel) {
        await escribirFechaPorEtiqueta("Fecha de entrada al hotel", c.entrada ?? "10/03/2027"); await espera(500);
        if (c.extra) { await porAria("Noches adicionales", c.extra); await espera(400); }
        if (c.usd) { await porAria("TRM de costos", "4100"); await espera(300); }
      } else {
        await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500);
      }
      if (c.habs) { for (const [rot, k] of Object.entries(c.habs)) await habRot(rot, k); } else if (!(await habDoble(1))) await habitacionDoble(1);
      if (!c.sinNino) { await ninosCant(1); await espera(500); }
      if (c.usd && !c.hotel) { await espera(1800); await porAria("TRM de costos", "4100"); await espera(300); } // salida en USD con asistencia: la TRM de costos aparece al cotizarla el servidor
      for (const nombre of c.servicios ?? []) ok(await marcarServicio(nombre), `se marca el servicio adicional «${nombre}»`);
      if (c.servicios?.length) await espera(2000); // cotización de los servicios (calculada por el servidor)
      await llenarPersonas(sufijo);
      if (!c.sinNino) { await nacUltimo("15/06/2018"); await espera(400); }
      if (c.aliado) { await elegirRadio(c.aliado === "agencia" ? "Agencia" : "Freelance"); await espera(800); await elegirAliado(c.nombre); await espera(400); await elegirRadio(c.modo); }
      await espera(3500);
    }
    // fila = [adultos, niños, tarifa adulto, tarifa niño, total] que debe mostrar el DOCUMENTO del cliente (tarifas por persona demostradas con lo guardado).
    const CASOS_E = [
      { n: "E1 SALIDA precio de venta · agencia · NETO", prog: 46120, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", venta: 2400000, com: 100000, base: 2000000, cxp: 2300000, noCom: 500000, fila: [2, 1, 960000, 480000, 2400000] },
      { n: "E1 SALIDA precio de venta · freelance · PVP", prog: 46120, aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", venta: 2500000, com: 100000, base: 2000000, cxp: 2300000, noCom: 500000, fila: [2, 1, 1000000, 500000, 2500000] },
      { n: "E3 HOTEL precio de venta · sin noches adicionales · freelance · PVP", prog: 46122, hotel: true, aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", venta: 2500000, com: 100000, base: 2000000, cxp: 2300000, noCom: 500000, extra: 0, precioNoches: 0, fila: [2, 1, 1000000, 500000, 2500000] },
      { n: "E3 HOTEL precio de venta · 2 noches adicionales por PERSONA · agencia · NETO", prog: 46122, hotel: true, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", venta: 2880000, com: 120000, base: 2400000, cxp: 2760000, noCom: 600000, extra: 2, precioNoches: 500000, fila: [2, 1, 1152000, 576000, 2880000], inspeccion: true },
      { n: "E3 HOTEL precio de venta · 2 noches en OTRA vigencia (entrada 31/03; noches 03 y 04/04 a tarifa de abril) · agencia · PVP", prog: 46122, hotel: true, aliado: "agencia", nombre: "Agencia Aurora", modo: "PVP", venta: 3100000, com: 124000, base: 2480000, cxp: 2852000, noCom: 620000, extra: 2, precioNoches: 600000, entrada: "31/03/2027", fila: [2, 1, 1240000, 620000, 3100000] },
      { n: "E4 HOTEL precio de venta · 2 noches adicionales por HABITACIÓN · agencia · NETO", prog: 46123, hotel: true, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", venta: 2976000, com: 124000, base: 2480000, cxp: 2852000, noCom: 620000, extra: 2, precioNoches: 600000, fila: [2, 1, 1248000, 480000, 2976000] },
      { n: "E7 HOTEL precio de venta · doble + sencilla (tarifas de adulto DISTINTAS) + niño + 2 noches · agencia · PVP", prog: 46122, hotel: true, habs: { Doble: 1, Sencilla: 1 }, pax: 4, aliado: "agencia", nombre: "Agencia Aurora", modo: "PVP", venta: 4560000, com: 182400, base: 3648000, cxp: 4195200, noCom: 912000, extra: 2, precioNoches: 760000, fila: [3, 1, null, null, 4560000], filaTotal: true },
      { n: "E7 HOTEL precio de venta · doble + sencilla + niño + 2 noches · agencia · NETO", prog: 46122, hotel: true, habs: { Doble: 1, Sencilla: 1 }, pax: 4, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", venta: 4377600, com: 182400, base: 3648000, cxp: 4195200, noCom: 912000, extra: 2, precioNoches: 760000, fila: [3, 1, null, null, 4377600], filaTotal: true, inspeccion: true },
      { n: "E6 HOTEL USD precio de venta · 2 noches adicionales · agencia · NETO", prog: 46125, hotel: true, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", venta: 2880, com: 120, base: 2400, cxp: 2760, noCom: 600, extra: 2, precioNoches: 500, usd: true, fila: [2, 1, 1152, 576, 2880] },
    ];
    // Documento del CLIENTE de un contrato recién creado: UNA fila «Paquete Turístico», sin filas técnicas, sin noches ni servicios con precio propio, total exacto.
    const filasDoc = () => evalJs(`[...document.querySelectorAll('[data-testid="fila-paquete-turistico"]')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.replace(/\\s+/g, ' ').trim()))`);
    const visibleSel = (sel) => evalJs(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0; })()`);
    // ── Asistencia médica del resumen y «Condiciones de pago» (revisión de documento, cierre ronda 9) ──
    const valorPill = () => evalJs("(() => { const l = [...document.querySelectorAll('span')].find((e) => e.textContent.trim() === 'Asistencia Médica'); return l?.nextElementSibling?.textContent.trim() ?? null; })()");
    const serviciosIncluidosTexto = () => evalJs("(() => { const h = [...document.querySelectorAll('h3,h2,p,div')].find((e) => e.children.length === 0 && e.textContent.trim() === 'Servicios incluidos'); return h ? (h.parentElement?.innerText ?? '') : ''; })()");
    const CONDICIONES_JS = `(() => {
      const h = [...document.querySelectorAll('h2')].find((e) => e.textContent.trim() === 'Condiciones de pago'); if (!h) return null;
      const box = h.closest('section').querySelector('.overflow-x-auto'); if (!box) return { sinContenedor: true };
      const br = box.getBoundingClientRect();
      const celdas = [...box.querySelectorAll('th,td')].map((c) => { const r = c.getBoundingClientRect(); return { t: c.textContent.trim().replace(/\\s+/g, ' ').slice(0, 40), l: Math.round(r.left), r: Math.round(r.right) }; });
      return { cw: box.clientWidth, sw: box.scrollWidth, sl: Math.round(box.scrollLeft), boxL: Math.round(br.left), boxR: Math.round(br.right), vw: window.innerWidth, n: celdas.length, cortadas: celdas.filter((c) => c.r > br.right + 1 || c.l < br.left - 1).map((c) => c.t), tabla: Math.round(box.querySelector('table').getBoundingClientRect().width) };
    })()`;
    // Mide si el usuario PUEDE leer todas las columnas: sin desplazarse y, si hace falta desplazarse, con un gesto táctil REAL (Input.synthesizeScrollGesture).
    const medirCondiciones = async (gestoTactil) => {
      const antes = await evalJs(CONDICIONES_JS); if (!antes) return null;
      let despues = null; let metodos = null;
      if (gestoTactil && !antes.sinContenedor && antes.sw > antes.cw + 1) {
        const BOX = "(() => { const h = [...document.querySelectorAll('h2')].find((e) => e.textContent.trim() === 'Condiciones de pago'); return h.closest('section').querySelector('.overflow-x-auto'); })()";
        const pos = await evalJs(`(() => { const box = ${BOX}; box.scrollIntoView({ block: 'center' }); const r = box.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
        const sl = () => evalJs(`Math.round(${BOX}.scrollLeft)`);
        const reset = () => evalJs(`(() => { ${BOX}.scrollLeft = 0; return true; })()`);
        metodos = {};
        // 1) deslizar con el dedo (secuencia táctil real)  2) rueda horizontal del ratón  3) gesto sintetizado del motor  4) programático (solo prueba que el contenedor ES desplazable)  5) teclado: ¿el contenedor es enfocable?
        await cmd("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
        await cmd("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: pos.x + 120, y: pos.y }] });
        for (let i = 1; i <= 8; i++) await cmd("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: pos.x + 120 - i * 30, y: pos.y }] });
        await cmd("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await espera(600); metodos.dedo = await sl(); await reset();
        await cmd("Input.dispatchMouseEvent", { type: "mouseWheel", x: pos.x, y: pos.y, deltaX: 300, deltaY: 0 }); await espera(600); metodos.ruedaHorizontal = await sl(); await reset();
        await cmd("Input.synthesizeScrollGesture", { x: pos.x, y: pos.y, xDistance: -300, yDistance: 0, gestureSourceType: "touch", speed: 1200 }); await espera(700); metodos.gestoSintetizado = await sl(); await reset();
        metodos.programatico = await evalJs(`(() => { const b = ${BOX}; b.scrollLeft = 9999; return Math.round(b.scrollLeft); })()`); await reset();
        metodos.enfocableConTeclado = await evalJs(`(() => { const b = ${BOX}; return b.tabIndex >= 0 || b.hasAttribute('tabindex'); })()`);
        despues = await evalJs(CONDICIONES_JS);
      }
      return { antes, despues, metodos };
    };
    async function verDocumento(c, numero, completo) {
      const token = sql(`select share_token from public.ventas where numero_contrato = '${numero}'`);
      for (const [ruta, nombre] of [[`/contrato/${encodeURIComponent(numero)}`, "contrato"], [`/c/${token}`, "enlace"]]) {
        for (const a of completo ? ANCHOS : [ANCHOS[0]]) {
          await fijarAncho(a); await abrir(ruta);
          const filas = await filasDoc(); const t = await texto();
          const esp = c.fila.map((x) => (x == null ? null : Number(x)));
          const dig = (x) => Number(String(x).replace(/[^0-9.]/g, ""));
          const f = filas[0] ?? [];
          ok(filas.length === 1 && /^Paquete Turístico/.test(f[0] ?? "") && Number(f[1]) === esp[0] && Number(f[2]) === esp[1], `[${nombre} · ${a.n}] ${c.n}: UNA fila «Paquete Turístico» con ${esp[0]} adultos y ${esp[1]} niño (${JSON.stringify(f)})`);
          ok(c.filaTotal ? f[3] === "—" && f[4] === "—" && (c.usd ? Math.abs(Number(String(f[5]).replace(/[^0-9.]/g, "")) - esp[4]) < 0.005 : digitosDoc(f[5]) === esp[4]) && /no se detallan tarifas por persona/.test(t) : c.usd ? dig(String(f[3]).replace(/,/g, "")) === esp[2] && dig(String(f[4]).replace(/,/g, "")) === esp[3] : digitosDoc(f[3]) === esp[2] && digitosDoc(f[4]) === esp[3] && digitosDoc(f[5]) === esp[4], `[${nombre} · ${a.n}] tarifas por persona y total exactos (${f.slice(3).join(" · ")})`);
          ok(!/\d+ hab |niño\(s\)|Ajuste por redondeo|Noches adicionales ·|Total noches adicionales|Precio base vigente/.test(t), `[${nombre} · ${a.n}] sin filas técnicas, sin líneas de noches y sin precios de noches ni de servicios`);
          const d = await desborda(); ok(d <= 1 || a.mobile, `[${nombre} · ${a.n}] sin desborde horizontal (${d} px)`);
          if (c.asis) {
            const pill = await valorPill(); const lista = await serviciosIncluidosTexto();
            ok(pill === c.asis, `[${nombre} · ${a.n}] «Asistencia Médica» del resumen = ${c.asis} (documento: ${pill})`);
            ok(!(pill === "No" && /asistencia/i.test(lista)), `[${nombre} · ${a.n}] el resumen no dice «No» mientras «Servicios incluidos» lista una asistencia`);
          }
          const cond = await medirCondiciones(a.mobile);
          if (cond) {
            const m = cond.antes; console.log(`  MEDIDA [${nombre} · ${a.n}] condiciones de pago: contenedor ${m.cw}px · contenido ${m.sw}px · tabla ${m.tabla}px · columnas recortadas sin desplazar: ${JSON.stringify(m.cortadas)}${cond.despues ? ` · DESPLAZAMIENTO medido (scrollLeft máx. ${cond.antes.sw - cond.antes.cw}px) → ${JSON.stringify(cond.metodos)}` : ""}`);
            ok(!m.sinContenedor && m.cortadas.length === 0 && m.sw <= m.cw + 1, `[${nombre} · ${a.n}] «Condiciones de pago»: TODAS las columnas visibles sin desplazarse (${m.n} celdas, contenedor ${m.cw}px, contenido ${m.sw}px)`);
          }
          if (completo) await captura(`doc_${c.prog}_${nombre}_${a.n}`, a);
        }
      }
      if (completo) {
        await fijarAncho(ANCHOS[0]); await abrir(`/contrato/${encodeURIComponent(numero)}`); await espera(1000);
        await cmd("Emulation.setEmulatedMedia", { media: "print" }); await espera(500);
        ok((await visibleSel('[data-testid="paquete-programa"] table')) && !(await visibleSel('[data-testid="paquete-movil"]')), "[impresión] medio «print»: tabla visible, tarjeta móvil oculta");
        const pdf = await cmd("Page.printToPDF", { printBackground: true, preferCSSPageSize: true });
        const buf = Buffer.from(pdf.result.data, "base64"); fs.writeFileSync(path.join(EVID, `documento_${numero}.pdf`), buf);
        ok(buf.slice(0, 5).toString() === "%PDF-" && buf.length > 20_000, `[PDF] generado por el navegador: ${(buf.length / 1024).toFixed(0)} KiB`);
        // Impresión COMPLETA: con el ancho útil de una hoja carta/A4 (≈ 700 px) el resumen y la tabla de condiciones salen enteros.
        await fijarAncho({ w: 700, h: 1000, mobile: false }); await espera(500);
        if (c.asis) { const pill = await valorPill(); ok(pill === c.asis, `[impresión] «Asistencia Médica» = ${c.asis} (${pill})`); }
        const cp = await medirCondiciones(false);
        if (cp) ok(!cp.antes.sinContenedor && cp.antes.cortadas.length === 0 && cp.antes.sw <= cp.antes.cw + 1, `[impresión] «Condiciones de pago» completas en hoja (contenedor ${cp.antes.cw}px, contenido ${cp.antes.sw}px, ${cp.antes.n} celdas, recortadas ${JSON.stringify(cp.antes.cortadas)})`);
        await cmd("Emulation.setEmulatedMedia", { media: "" }); await fijarAncho(ANCHOS[0]);
      }
    }
    const digitosDoc = (x) => Number(String(x ?? "").replace(/[^0-9]/g, ""));
    if (MODO === "estructuras") {
    // ── a) Pantalla del caso del dueño (salida y hotel) a los tres anchos, sin enviar ──
    for (const a of ANCHOS) {
      await fijarAncho(a);
      for (const c of [CASOS_E[0], CASOS_E.find((x) => /2 noches adicionales por PERSONA/.test(x.n))]) {
        await preparar(c, "20");
        const t = await texto();
        const pvpTxt = await evalJs("document.querySelector('[data-testid=b2b-pvp]')?.innerText ?? ''");
        ok(digitos(pvpTxt) === c.venta + c.com, `[${a.n}] ${c.n}: PVP = ${dinero(c.venta + c.com, c.usd)} (${pvpTxt})`);
        ok(digitos(lineaDe(t, "Monto no comisionable (todos los pasajeros)")) === c.noCom, `[${a.n}] ${c.n}: monto no comisionable = ${dinero(c.noCom, c.usd)} (${lineaDe(t, "Monto no comisionable (todos los pasajeros)")})`);
        ok(digitos(lineaDe(t, "Base comisionable")) === c.base, `[${a.n}] ${c.n}: base comisionable = ${dinero(c.base, c.usd)} (${lineaDe(t, "Base comisionable")})`);
        ok(digitos(lineaDe(t, "Total exigible (NETO)")) === c.venta, `[${a.n}] ${c.n}: total NETO = ${dinero(c.venta, c.usd)} (${lineaDe(t, "Total exigible (NETO)")})`);
        const d = await desborda(); ok(d <= 1, `[${a.n}] ${c.n}: sin desborde horizontal (${d} px)`);
        await captura(`${a.n}_estructuras_${c.prog}_pantalla`, a);
      }
    }
    // ── b) Envíos reales: lo PERSISTIDO debe coincidir con la pantalla ──
    await fijarAncho(ANCHOS[0]);
    const numerosE = [];
    const TABLAS = ["ventas", "aliados_b2b", "cuentas_por_pagar", "contrato_items", "contrato_pasajeros", "contrato_programa_estancia", "contrato_programa_estancia_costo"];
    const huella = () => TABLAS.map((t) => `${t}=${sql(`select count(*) from public.${t}`)}`).join(" ");
    for (const c of CASOS_E) {
      console.log(`\n### Envío real · ${c.n}`);
      const ventasAntes = Number(sql("select count(*) from public.ventas")); const t0 = performance.now(); const m0 = { ...red };
      await preparar(c, String(c.prog) + String(CASOS_E.indexOf(c)));
      const antes = await texto();
      ok(digitos(lineaDe(antes, "Base comisionable")) === c.base && digitos(lineaDe(antes, "Monto no comisionable (todos los pasajeros)")) === c.noCom, `pantalla antes de enviar: no comisionable ${dinero(c.noCom, c.usd)} y base ${dinero(c.base, c.usd)}`);
      await clicBoton("Generar reserva");
      const t1 = Date.now();
      while (Date.now() - t1 < 45_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400);
      const url = await evalJs("location.pathname"); const numero = decodeURIComponent(url.split("/").pop());
      if (!url.startsWith("/dashboard/contratos/")) {
        ok(false, `el envío no llegó al contrato; mensaje: ${(await evalJs("[...document.querySelectorAll('p.text-red-600,p.text-amber-700,[role=alert]')].map((e) => e.innerText).join(' / ')")) || "(sin mensaje)"}`);
        console.log("--- log del servidor (cola) ---\n" + logApp.slice(-2500)); await captura(`estructuras_${c.prog}_fallo`, ANCHOS[0]); continue;
      }
      await espera(2000);
      ok(Number(sql("select count(*) from public.ventas")) === ventasAntes + 1, `se creó UN contrato (${numero})`);
      const v = sql(`select precio_venta||'|'||coalesce(comision_b2b,0)||'|'||pax||'|'||moneda||'|'||tipo_paquete from public.ventas where numero_contrato = '${numero}'`).split("|");
      ok(Number(v[0]) === c.venta && Number(v[1]) === c.com && Number(v[2]) === (c.pax ?? 3) && v[3] === (c.usd ? "USD" : "COP") && v[4] === "programa", `ventas: precio ${dinero(c.venta, c.usd)} · comisión B2B ${dinero(c.com, c.usd)} · 3 pax · ${v[3]} (${v.join(" · ")})`);
      const a = sql(`select base_comision||'|'||comision_valor||'|'||precio_venta from public.aliados_b2b where numero_contrato = '${numero}'`).split("|");
      ok(Number(a[0]) === c.base && Number(a[1]) === c.com, `aliados_b2b: base ${dinero(c.base, c.usd)} (incluye el niño y las noches) · comisión ${dinero(c.com, c.usd)} (${a.join(" · ")})`);
      const cxp = Number(sql(`select (select coalesce(sum(valor_total),0) from public.cuentas_por_pagar where numero_contrato = '${numero}') + (select coalesce(sum((payload->>'valor_total')::numeric),0) from public.contrato_obligaciones_previstas where numero_contrato = '${numero}' and clase = 'cxp')`));
      ok(Math.abs(cxp - c.cxp) < 0.005, `obligación con el proveedor ${dinero(cxp, c.usd)} (esperado ${dinero(c.cxp, c.usd)} = precio ${dinero(c.venta + (c.modo === "NETO" ? c.com : 0), c.usd)} − comisión del proveedor)`);
      ok(Number(sql(`select count(*) from public.contrato_pasajeros where numero_contrato = '${numero}'`)) === (c.pax ?? 3), `${c.pax ?? 3} pasajeros guardados`);
      if (c.hotel) {
        const e = sql(`select noches_adicionales||'|'||precio_noches||'|'||precio_base from public.contrato_programa_estancia where numero_contrato = '${numero}'`).split("|");
        ok(Number(e[0]) === c.extra && Number(e[1]) === c.precioNoches, `foto de la estancia: ${e[0]} noche(s) adicional(es) por ${dinero(c.precioNoches, c.usd)}, base ${dinero(Number(e[2]), c.usd)}`);
        const k = sql(`select coalesce(neto_noches,0)||'|'||coalesce(asistencia_noches,0) from public.contrato_programa_estancia_costo where numero_contrato = '${numero}'`).split("|");
        ok(Number(k[1]) === 0, `sin costo de asistencia aparte en «Precio de venta del proveedor» (${k[1]})`);
      }
      console.log(`  recursos: ${red.reqs - m0.reqs} peticiones, ${((red.bytes - m0.bytes) / 1024).toFixed(0)} KiB, ${Math.round(performance.now() - t0)} ms`);
      await captura(`estructuras_${c.prog}_${CASOS_E.indexOf(c)}_contrato`, ANCHOS[0]);
      await verDocumento(c, numero, !!c.inspeccion);
      numerosE.push(numero);
    }
    // ── b2) DATOS INVÁLIDOS en un contrato ya guardado: el documento muestra un aviso accionable; NUNCA filas técnicas, noches ni servicios con precio propio ──
    {
      const numero = numerosE[numerosE.length - 1]; // el último contrato creado (E6 USD con noches)
      console.log(`\n### Datos inválidos · ${numero} (pasajeros en cero con importes)`);
      sql(`update public.contrato_items set adultos = 0, ninos = 0 where numero_contrato = '${numero}' and modo_precio is distinct from 'total'`);
      const token = sql(`select share_token from public.ventas where numero_contrato = '${numero}'`);
      for (const [ruta, nombre] of [[`/contrato/${encodeURIComponent(numero)}`, "contrato"], [`/c/${token}`, "enlace"]]) {
        for (const a of ANCHOS) {
          await fijarAncho(a); await abrir(ruta);
          const t = await texto();
          ok(await evalJs("!!document.querySelector('[data-testid=paquete-error]') && document.querySelectorAll('[data-testid=fila-paquete-turistico]').length === 0"), `[${nombre} · ${a.n}] aviso accionable en lugar del ítem (sin fila de paquete)`);
          ok(/No se pudo presentar el detalle del paquete/.test(t) && /Revise el contrato/.test(t), `[${nombre} · ${a.n}] el aviso dice qué hacer`);
          ok(!/\d+ hab |niño\(s\)|Noches adicionales ·|Total noches adicionales|Precio base vigente|Servicio ·/.test(t), `[${nombre} · ${a.n}] sin filas técnicas, sin líneas de noches ni servicios con precio`);
          ok(/Total del contrato/i.test(t), `[${nombre} · ${a.n}] el total del contrato sigue visible`);
          const d = await desborda(); ok(d <= 1 || a.mobile, `[${nombre} · ${a.n}] sin desborde horizontal (${d} px)`);
          await captura(`doc_invalido_${nombre}_${a.n}`, a);
        }
      }
      await fijarAncho(ANCHOS[0]); await abrir(`/contrato/${encodeURIComponent(numero)}`); await cmd("Emulation.setEmulatedMedia", { media: "print" }); await espera(500);
      const pdfI = await cmd("Page.printToPDF", { printBackground: true, preferCSSPageSize: true });
      const bufI = Buffer.from(pdfI.result.data, "base64"); fs.writeFileSync(path.join(EVID, `documento_invalido_${numero}.pdf`), bufI);
      ok(bufI.slice(0, 5).toString() === "%PDF-" && bufI.length > 10_000, `[PDF] del documento con datos inválidos: ${(bufI.length / 1024).toFixed(0)} KiB`);
      await cmd("Emulation.setEmulatedMedia", { media: "" }); await fijarAncho(ANCHOS[0]);
    }
    // ── c) Regresión NETO del hotel (como siempre): reserva interna sin aliado; el precio sale con markup y la obligación es el neto exacto ──
    {
      console.log("\n### Envío real · E5 HOTEL neto (como siempre) · venta directa, 2 noches adicionales");
      const antes = Number(sql("select count(*) from public.ventas"));
      await preparar({ prog: 46124, hotel: true, extra: 2 }, "465");
      const textoAntes = await texto();
      await clicBoton("Generar reserva");
      const t1 = Date.now();
      while (Date.now() - t1 < 45_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400);
      const url = await evalJs("location.pathname"); const numero = decodeURIComponent(url.split("/").pop());
      ok(url.startsWith("/dashboard/contratos/") && Number(sql("select count(*) from public.ventas")) === antes + 1, `se creó UN contrato (${numero})`);
      const venta = Number(sql(`select precio_venta from public.ventas where numero_contrato = '${numero}'`));
      ok(venta > 2000000 && textoAntes.replace(/\s/g, "").includes(venta.toLocaleString("es-CO")), `precio con markup sobre el neto (${dinero(venta)}), igual al de la pantalla`);
      const cxp = Number(sql(`select (select coalesce(sum(valor_total),0) from public.cuentas_por_pagar where numero_contrato = '${numero}') + (select coalesce(sum((payload->>'valor_total')::numeric),0) from public.contrato_obligaciones_previstas where numero_contrato = '${numero}' and clase = 'cxp')`));
      ok(Math.abs(cxp - 2000000) < 0.005, `obligación = neto exacto 2.000.000 (base 1.500.000 + noches 500.000): ${dinero(cxp)}`);
      ok(Number(sql(`select count(*) from public.aliados_b2b where numero_contrato = '${numero}'`)) === 0, "venta directa: sin comisión B2B");
    }
    // ── d) Bordes de vigencia: entrada fuera de toda vigencia base, y noches que salen de la vigencia de noches → bloqueo claro y sin contrato ──
    for (const [titulo, entrada, extra, esperado] of [["entrada 01/05/2027 (fuera de toda vigencia base)", "01/05/2027", 0, /vigencia|precio base|no hay/i], ["entrada 29/04/2027 + 1 noche adicional (02/05 sin tarifa de noche)", "29/04/2027", 1, /No hay tarifa de noche adicional/]]) {
      console.log(`\n### Borde · ${titulo}`);
      const antes = Number(sql("select count(*) from public.ventas")), sec = sql("select last_value::text || '/' || is_called::text from public.contrato_seq_mayorista");
      await preparar({ prog: 46122, hotel: true, entrada, extra }, "466");
      const t = await texto();
      ok(esperado.test(t), "la pantalla avisa el bloqueo (" + (t.match(/No hay[^\n]*/i)?.[0] ?? "sin texto").slice(0, 120) + ")");
      await clicBoton("Generar reserva"); await espera(4000);
      ok(Number(sql("select count(*) from public.ventas")) === antes, "no se creó ningún contrato");
      ok(sql("select last_value::text || '/' || is_called::text from public.contrato_seq_mayorista") === sec, `la numeración no se consumió (${sec})`);
    }
    // ── e) Regresión NETO de la salida con tarifa comisionable histórica: venta directa ──
    {
      console.log("\n### Envío real · E2 SALIDA neto histórico (tarifa comisionable) · venta directa");
      const antes = Number(sql("select count(*) from public.ventas"));
      await preparar({ prog: 46121 }, "467");
      await clicBoton("Generar reserva");
      const t1 = Date.now();
      while (Date.now() - t1 < 45_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400);
      const url = await evalJs("location.pathname"); const numero = decodeURIComponent(url.split("/").pop());
      ok(url.startsWith("/dashboard/contratos/") && Number(sql("select count(*) from public.ventas")) === antes + 1, `se creó UN contrato (${numero})`);
      ok(Number(sql(`select precio_venta from public.ventas where numero_contrato = '${numero}'`)) === 2800000, "precio = 2 × 1.150.000 (neto 920.000 con markup 20 %) + niño 500.000 = 2.800.000, como siempre");
      const cxp = Number(sql(`select (select coalesce(sum(valor_total),0) from public.cuentas_por_pagar where numero_contrato = '${numero}') + (select coalesce(sum((payload->>'valor_total')::numeric),0) from public.contrato_obligaciones_previstas where numero_contrato = '${numero}' and clase = 'cxp')`));
      ok(Math.abs(cxp - 2240000) < 0.005, `obligación = neto exacto 2 × 920.000 + 400.000 = 2.240.000: ${dinero(cxp)}`);
    }
    }
    if (MODO === "servicios" || MODO === "pvpasist") {
      // ── SERVICIOS ADICIONALES (asistencia de otro proveedor y otros servicios) en las TRES estructuras. Los importes esperados se calcularon A MANO antes de ejecutar
      //    (docs/tecnico/comision-programa-461-servicios-adicionales.md); el arnés solo los compara con lo PERSISTIDO. 1 doble + 1 niño, 3 pax, 3 noches (4 días), margen 20 %:
      //    asistencia 3 × 4 días × 10.000 = 120.000 → venta 150.000 · tour 3 × 80.000 = 240.000 → 300.000 · base del programa 2.500.000 (precio de venta del proveedor, NO se toca).
      const ASIS = "[461] Asistencia médica", TOUR = "[461] Tour a las islas";
      const obligaciones = (numero) => sql(`select coalesce(string_agg(t.tipo || '|' || t.valor::numeric || '|' || t.moneda || '|' || coalesce(t.sid, '') || '|' || coalesce(t.cop::numeric::text, ''), ';' order by t.tipo, t.valor::numeric), '') from (select tipo_proveedor as tipo, valor_total::text as valor, moneda, servicio_id::text as sid, valor_cop_costo::text as cop from public.cuentas_por_pagar where numero_contrato = '${numero}' union all select payload->>'tipo_proveedor', payload->>'valor_total', coalesce(payload->>'moneda', 'COP'), payload->>'servicio_id', payload->>'valor_cop_costo' from public.contrato_obligaciones_previstas where numero_contrato = '${numero}') t`).split(";").filter(Boolean).map((r) => { const [tipo, valor, moneda, sid, cop] = r.split("|"); return { tipo, valor: Number(valor), moneda, sid: sid ? Number(sid) : null, cop: cop ? Number(cop) : null }; });
      const OWN = "[461] Servicio ejemplo del dueño";
      // Reglas CONFIRMADAS por el dueño: la venta del servicio usa el MK del PROGRAMA (20 %, fee 0; todo porcentaje es margen) y el aliado gana el 50 % de la GANANCIA del servicio ADEMÁS de la comisión base.
      //   asistencia (3 pax × 4 días × 10.000 = 120.000) → 150.000, ganancia 30.000 → aliado 15.000 · tour (240.000) → 300.000, ganancia 60.000 → 30.000 · ejemplo del dueño (100.000) → 125.000, ganancia 25.000 → 12.500.
      //   com = comisión TOTAL (programa + servicios); comProg = base × % × participación (base comisionable del proveedor); gServ = ganancia de los servicios (otra base); comServ = 50 % de gServ.
      const CASOS_S = [
        { id: "S1", asis: "Sí", n: "S1 SALIDA precio de venta · venta directa · base + ASISTENCIA", prog: 46120, servicios: [ASIS], pvpTotal: 2650000, venta: 2650000, com: 0, costoAsist: 120000, costoRecep: 2300000, obl: [["programa", 2300000], ["asistencia", 120000, 46131]], items: 1, fila: [2, 1, null, null, 2650000], filaTotal: true },
        { id: "S2", asis: "No", n: "S2 SALIDA precio de venta · venta directa · base + TOUR", prog: 46120, servicios: [TOUR], pvpTotal: 2800000, venta: 2800000, com: 0, costoAsist: 0, costoRecep: 2540000, obl: [["programa", 2300000], ["receptivo", 240000, 46132]], items: 1, fila: [2, 1, null, null, 2800000], filaTotal: true },
        { id: "S3", asis: "Sí", n: "S3 SALIDA precio de venta · venta directa · base + ASISTENCIA + TOUR", prog: 46120, servicios: [ASIS, TOUR], pvpTotal: 2950000, venta: 2950000, com: 0, costoAsist: 120000, costoRecep: 2540000, obl: [["programa", 2300000], ["asistencia", 120000, 46131], ["receptivo", 240000, 46132]], items: 2, fila: [2, 1, null, null, 2950000], filaTotal: true, inspeccion: true },
        { id: "S4", asis: "Sí", n: "S4 SALIDA precio de venta · agencia · NETO · base + ASISTENCIA (100.000 del programa + 15.000 de participación = 115.000)", prog: 46120, servicios: [ASIS], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2650000, venta: 2535000, com: 115000, comProg: 100000, gServ: 30000, comServ: 15000, base: 2000000, noCom: 500000, costoAsist: 120000, costoRecep: 2300000, obl: [["programa", 2300000], ["asistencia", 120000, 46131]], items: 1, fila: [2, 1, null, null, 2535000], filaTotal: true, inspeccion: true },
        { id: "S5", asis: "Sí", n: "S5 SALIDA precio de venta · freelance · PVP · base + ASISTENCIA + TOUR (100.000 + 45.000 pendientes)", prog: 46120, servicios: [ASIS, TOUR], aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", pvpTotal: 2950000, venta: 2950000, com: 145000, comProg: 100000, gServ: 90000, comServ: 45000, base: 2000000, noCom: 500000, costoAsist: 120000, costoRecep: 2540000, obl: [["programa", 2300000], ["asistencia", 120000, 46131], ["receptivo", 240000, 46132]], items: 2, fila: [2, 1, null, null, 2950000], filaTotal: true },
        { id: "S6", asis: "Sí", n: "S6 HOTEL + VIGENCIA precio de venta · 2 noches adicionales · agencia · NETO · ASISTENCIA por 6 días (120.000 + 22.500 = 142.500)", prog: 46122, hotel: true, extra: 2, servicios: [ASIS], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 3225000, venta: 3082500, com: 142500, comProg: 120000, gServ: 45000, comServ: 22500, base: 2400000, noCom: 600000, costoAsist: 180000, costoRecep: 2760000, obl: [["programa", 2760000], ["asistencia", 180000, 46131]], items: 1, fila: [2, 1, null, null, 3082500], filaTotal: true, inspeccion: true, confirmar: true },
        { id: "S7", asis: "Sí", n: "S7 CATEGORÍA neto histórico · venta directa · base + ASISTENCIA (el precio base conserva su markup de siempre)", prog: 46126, servicios: [ASIS], pvpTotal: 2650000, venta: 2650000, com: 0, costoAsist: 120000, costoRecep: 2000000, obl: [["programa", 2000000], ["asistencia", 120000, 46131]], items: 1, fila: [2, 1, null, null, 2650000], filaTotal: true },
        { id: "S9", asis: "No", n: "S9 SALIDA precio de venta · TOUR OBLIGATORIO (se agrega solo, sin marcarlo)", prog: 46128, servicios: [], pvpTotal: 2800000, venta: 2800000, com: 0, costoAsist: 0, costoRecep: 2540000, obl: [["programa", 2300000], ["receptivo", 240000, 46132]], items: 1, fila: [2, 1, null, null, 2800000], filaTotal: true },
        { id: "S10", asis: "Sí", n: "S10 HOTEL USD precio de venta · venta directa · ASISTENCIA USD (TRM de costos 4.100)", prog: 46125, hotel: true, extra: 0, usd: true, servicios: ["[461] Asistencia médica USD"], pvpTotal: 2575, venta: 2575, com: 0, costoAsist: 60, costoRecep: 2300, obl: [["programa", 2300], ["asistencia", 60, 46135]], items: 1, fila: [2, 1, null, null, 2575], filaTotal: true, inspeccion: true },
        // ── EJEMPLO EXACTO DEL DUEÑO: costo 100.000 → venta 125.000 → ganancia 25.000 → aliado 12.500 (y agencia 12.500); obligación con el proveedor del servicio 100.000 ──
        { id: "S11", asis: "No", n: "S11 EJEMPLO DEL DUEÑO · SALIDA precio de venta · agencia · NETO · servicio de 100.000 → 125.000 (aliado 12.500)", prog: 46120, servicios: [OWN], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2625000, venta: 2512500, com: 112500, comProg: 100000, gServ: 25000, comServ: 12500, base: 2000000, noCom: 500000, costoAsist: 0, costoRecep: 2400000, obl: [["programa", 2300000], ["otro", 100000, 46136]], items: 1, fila: [2, 1, null, null, 2512500], filaTotal: true, inspeccion: true },
        { id: "S11b", asis: "No", n: "S11b EJEMPLO DEL DUEÑO · SALIDA precio de venta · freelance · PVP · se cobra 2.625.000 y 112.500 quedan pendientes", prog: 46120, servicios: [OWN], aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", pvpTotal: 2625000, venta: 2625000, com: 112500, comProg: 100000, gServ: 25000, comServ: 12500, base: 2000000, noCom: 500000, costoAsist: 0, costoRecep: 2400000, obl: [["programa", 2300000], ["otro", 100000, 46136]], items: 1, fila: [2, 1, null, null, 2625000], filaTotal: true },
        { id: "S12", asis: "Sí", n: "S12 CATEGORÍA precio de venta (monto fijo no comisionable) · agencia · NETO · base + TOUR (110.000 + 30.000 = 140.000)", prog: 46127, servicios: [TOUR], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2800000, venta: 2660000, com: 140000, comProg: 110000, gServ: 60000, comServ: 30000, base: 2200000, noCom: 300000, costoAsist: 0, costoRecep: 2520000, obl: [["programa", 2280000], ["receptivo", 240000, 46132]], items: 1, fila: [2, 1, null, null, 2660000], filaTotal: true },
        { id: "S13", asis: "Sí", n: "S13 HOTEL USD precio de venta · agencia · NETO · ASISTENCIA USD (100 + 7,50 = 107,50; TRM de costos 4.100)", prog: 46125, hotel: true, extra: 0, usd: true, servicios: ["[461] Asistencia médica USD"], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2575, venta: 2467.5, com: 107.5, comProg: 100, gServ: 15, comServ: 7.5, base: 2000, noCom: 500, costoAsist: 60, costoRecep: 2300, obl: [["programa", 2300], ["asistencia", 60, 46135]], items: 1, fila: [2, 1, null, null, 2467.5], filaTotal: true },
      ];
      const numerosS = {};
      const TABLAS_S = ["ventas", "aliados_b2b", "cuentas_por_pagar", "contrato_obligaciones_previstas", "contrato_items", "contrato_pasajeros"];
      const huella = () => TABLAS_S.map((t) => `${t}=${sql(`select count(*) from public.${t}`)}`).join(" ");
      // ── FEE BANCARIO NO CERO (política confirmada: ganancia del servicio = venta REDONDEADA − costo − fee; el excedente del redondeo ES ganancia; aliado 50 %). Programas 46140 (COP salida) y 46141 (USD hotel), MK 20 %, fee 5 %.
      //    Importes calculados A MANO antes de ejecutar (no salen del código bajo prueba):
      //    COP  servicio 100.000 → /0,8 = 125.000 → /0,95 = 131.578,95 → 132.000 · fee 5 % = 6.600 · ganancia 132.000 − 100.000 − 6.600 = 25.400 · aliado 12.700
      //         asistencia 120.000 → 150.000 → 157.894,74 → 158.000 · fee 7.900 · ganancia 30.100  | tour 240.000 → 300.000 → 315.789,47 → 316.000 · fee 15.800 · ganancia 60.200 → ganancia total 90.300 · aliado 45.150
      //    USD  asistencia 60 → 75 → 78,95 → 79 · fee 3,95 · ganancia 79 − 60 − 3,95 = 15,05 · aliado 7,525 → 7,53 (mitad hacia arriba, igual que PostgreSQL)
      //         servicio 17,65 → 22,0625 → 23,22 → 24 · fee 1,20 · ganancia 24 − 17,65 − 1,20 = 5,15 | ganancia total 20,20 · aliado 10,10 (el redondeo se hace UNA vez sobre el total)
      //    El precio base del proveedor (2.500.000 / USD 2.500) y su comisión (100.000 / USD 100, base 2.000.000 / USD 2.000) NO cambian por el fee.
      const CASOS_FEE = [
        { id: "F1", asis: "No", n: "F1 FEE 5 % · SALIDA COP · agencia · NETO · servicio del dueño 100.000 → 132.000 (aliado 12.700)", prog: 46140, servicios: [OWN], svc: [[OWN, 132000]], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", baseProg: 2500000, pvpTotal: 2632000, venta: 2519300, com: 112700, comProg: 100000, gServ: 25400, comServ: 12700, base: 2000000, noCom: 500000, costoAsist: 0, costoRecep: 2400000, obl: [["programa", 2300000], ["otro", 100000, 46136]], items: 1, fila: [2, 1, null, null, 2519300], filaTotal: true, inspeccion: true, confirmar: true },
        { id: "F2", asis: "Sí", n: "F2 FEE 5 % · SALIDA COP · freelance · PVP · asistencia 158.000 + tour 316.000 (aliado 45.150, pendiente)", prog: 46140, servicios: [ASIS, TOUR], svc: [[ASIS, 158000], [TOUR, 316000]], aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", baseProg: 2500000, pvpTotal: 2974000, venta: 2974000, com: 145150, comProg: 100000, gServ: 90300, comServ: 45150, base: 2000000, noCom: 500000, costoAsist: 120000, costoRecep: 2540000, obl: [["programa", 2300000], ["asistencia", 120000, 46131], ["receptivo", 240000, 46132]], items: 2, fila: [2, 1, null, null, 2974000], filaTotal: true },
        { id: "F3", asis: "Sí", n: "F3 FEE 5 % · HOTEL USD · agencia · NETO · asistencia USD 79 (fee 3,95; ganancia 15,05; aliado 7,525 → 7,53)", prog: 46141, hotel: true, extra: 0, usd: true, servicios: ["[461] Asistencia médica USD"], svc: [["[461] Asistencia médica USD", 79]], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", baseProg: 2500, pvpTotal: 2579, venta: 2471.47, com: 107.53, comProg: 100, gServ: 15.05, comServ: 7.53, base: 2000, noCom: 500, costoAsist: 60, costoRecep: 2300, obl: [["programa", 2300], ["asistencia", 60, 46135]], items: 1, fila: [2, 1, null, null, 2471.47], filaTotal: true, inspeccion: true, confirmar: true },
        { id: "F4", asis: "Sí", n: "F4 FEE 5 % · HOTEL USD · freelance · PVP · asistencia 79 + servicio con centavos 24 (ganancia 20,20; aliado 10,10, pendiente)", prog: 46141, hotel: true, extra: 0, usd: true, servicios: ["[461] Asistencia médica USD", "[461] Servicio USD centavos"], svc: [["[461] Asistencia médica USD", 79], ["[461] Servicio USD centavos", 24]], aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", baseProg: 2500, pvpTotal: 2603, venta: 2603, com: 110.1, comProg: 100, gServ: 20.2, comServ: 10.1, base: 2000, noCom: 500, costoAsist: 60, costoRecep: 2317.65, obl: [["programa", 2300], ["asistencia", 60, 46135], ["otro", 17.65, 46137]], items: 2, fila: [2, 1, null, null, 2603], filaTotal: true },
      ];
      // ═════ MODO «pvpasist» — FEE sobre el precio del PROVEEDOR + ASISTENCIA POR DÍA (General) con «Precio de venta del proveedor» (programas 46160–46163, real_461_pvp_asistencia.sql) ═════
      // Importes calculados A MANO antes de ejecutar (nada sale del código bajo prueba). MK 20 %; regla «tarifa − 20 %», comisión del proveedor 10 %, participación B2B 50 %.
      //  A · SALIDA USD, precio del proveedor 200, fee 5 %, sin asistencia: por persona 200 / 0,95 = 210,526 → 211 · 2 adultos 422 · obligación 2 × (200 − 20 − 16) = 2 × 184 = 368 (de 200, NO de 211) · base comisionable 2 × 160 = 320 ·
  //     comisión B2B 320 × 10 % × 50 % = 16 · NETO 422 − 16 = 406
  //  B · SALIDA USD, fee 3 %, asistencia USD 2/día × 3 días (noches de la salida) × 2 personas = 12 → 12 / 0,8 = 15 → / 0,97 = 15,46 → 16 (fee 0,48; ganancia 16 − 12 − 0,48 = 3,52; aliado 1,76) · base 2 × (200 / 0,97 = 206,19 → 207) = 414 · total 430 ·
  //     obligaciones: programa 368 + ASSISTI 12 · comisión 16 + 1,76 = 17,76 · NETO 430 − 17,76 = 412,24 · con 1 niño (100 → 100 / 0,97 = 103,09 → 104): base 518 + asistencia 3 × 3 × 2 = 18 → 22,5 → 23,2 → 24 = 542; programa 368 + 92 = 460
  //  C · HOTEL USD, base doble 200 / niño 100, noche por PERSONA 40 (40 / 0,97 = 41,24 → 42), días = 3 + noches adicionales: asistencia 12 / 16 / 20 → ventas 16 / 21 / 26 · total 430 / 519 (414 + 84 + 21) / 608 (414 + 168 + 26) ·
  //     obligaciones: UNA con el proveedor del programa 368 + 73,6 × k (estancia + noches) + ASSISTI 12 / 16 / 20 · k = 2 NETO: base comisionable 2 × 160 + 2 × 32 × 2 = 448 → 22,4 + 2,61 (ganancia 26 − 20 − 0,78 = 5,22) = 25,01 → 582,99
  //  D · HOTEL COP, noche por HABITACIÓN 300.000 (/ 0,97 = 309.278 → 310.000), base 1.000.000 → 1.031.000 por persona: 1 noche adicional → 2 × 1.031.000 + 310.000 + asistencia (10.000 × 4 días × 2 personas = 80.000 → 100.000 → 103.093 → 104.000) = 2.476.000 ·
  //     obligaciones: programa (estancia 2 × 920.000 = 1.840.000 + noche 276.000, UNA obligación con el proveedor del programa) 2.116.000 + ASSISTI 80.000 (la asistencia NO depende de que el hotel cobre por habitación)
  //  E · SALIDA USD con la asistencia YA INCLUIDA en el precio base (configuración guardada): no se suma la de por día → 414, sin costo ni obligación de asistencia, cobertura «Sí»
      const CASOS_PA = [
        { id: "A1", asis: "No", sinServ: true, sinTrm: true, n: "A1 SALIDA USD · precio del proveedor 200 con fee 5 % (211 por persona) · base sola · venta directa", prog: 46160, sinNino: true, usd: true, servicios: [], pvpTotal: 422, venta: 422, com: 0, costoAsist: 0, costoRecep: 368, obl: [["programa", 368]], items: 0, fila: [2, 0, 211, 0, 422] },
        { id: "A2", asis: "No", sinServ: true, sinTrm: true, n: "A2 SALIDA USD · fee 5 % · agencia · NETO · base 320 → comisión 16 (de la tarifa 200, no de 211)", prog: 46160, sinNino: true, usd: true, servicios: [], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 422, venta: 406, com: 16, base: 320, noCom: 102, costoAsist: 0, costoRecep: 368, obl: [["programa", 368]], items: 0, fila: [2, 0, null, null, 406], filaTotal: true },
        { id: "B1", asis: "Sí", n: "B1 SALIDA USD · fee 3 % + asistencia USD 2/día (3 días × 2 personas = 12 → 16) · venta directa", prog: 46162, sinNino: true, usd: true, servicios: [], pvpTotal: 430, venta: 430, com: 0, costoAsist: 12, costoRecep: 368, obl: [["programa", 368], ["asistencia", 12]], items: 1, fila: [2, 0, null, null, 430], filaTotal: true, inspeccion: true },
        { id: "B2", asis: "Sí", n: "B2 SALIDA USD · agencia · NETO · base 16 + participación 1,76 = 17,76 → 412,24", prog: 46162, sinNino: true, usd: true, servicios: [], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 430, venta: 412.24, com: 17.76, comProg: 16, gServ: 3.52, comServ: 1.76, base: 320, noCom: 94, costoAsist: 12, costoRecep: 368, obl: [["programa", 368], ["asistencia", 12]], items: 1, fila: [2, 0, null, null, 412.24], filaTotal: true },
        { id: "B3", asis: "Sí", n: "B3 SALIDA USD · freelance · PVP · se cobra 430 y 17,76 quedan pendientes", prog: 46162, sinNino: true, usd: true, servicios: [], aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", pvpTotal: 430, venta: 430, com: 17.76, comProg: 16, gServ: 3.52, comServ: 1.76, base: 320, noCom: 94, costoAsist: 12, costoRecep: 368, obl: [["programa", 368], ["asistencia", 12]], items: 1, fila: [2, 0, null, null, 430], filaTotal: true },
        { id: "B4", asis: "Sí", n: "B4 SALIDA USD · 2 adultos + 1 NIÑO (paga y está cubierto): base 518 + asistencia 3 personas = 18 → 24 · total 542", prog: 46162, usd: true, servicios: [], pvpTotal: 542, venta: 542, com: 0, costoAsist: 18, costoRecep: 460, obl: [["programa", 460], ["asistencia", 18]], items: 1, fila: [2, 1, null, null, 542], filaTotal: true },
        { id: "C1", asis: "Sí", n: "C1 HOTEL USD (noche por PERSONA) · fee 3 % + asistencia · sin noches adicionales · 430", prog: 46161, hotel: true, extra: 0, sinNino: true, usd: true, servicios: [], pvpTotal: 430, venta: 430, com: 0, costoAsist: 12, costoRecep: 368, obl: [["programa", 368], ["asistencia", 12]], items: 1, fila: [2, 0, null, null, 430], filaTotal: true },
        { id: "C2", asis: "Sí", n: "C2 HOTEL USD (por PERSONA) · 1 noche adicional: asistencia 4 días = 16 → 21 · total 519 · obligación de la noche 73,6", prog: 46161, hotel: true, extra: 1, sinNino: true, usd: true, servicios: [], pvpTotal: 519, venta: 519, com: 0, costoAsist: 16, costoRecep: 441.6, obl: [["programa", 441.6], ["asistencia", 16]], items: 1, fila: [2, 0, null, null, 519], filaTotal: true },
        { id: "C3", asis: "Sí", n: "C3 HOTEL USD (por PERSONA) · 2 noches adicionales · agencia · NETO: asistencia 5 días = 20 → 26 · 608 − 25,01 = 582,99", prog: 46161, hotel: true, extra: 2, sinNino: true, usd: true, servicios: [], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 608, venta: 582.99, com: 25.01, comProg: 22.4, gServ: 5.22, comServ: 2.61, base: 448, noCom: 134, costoAsist: 20, costoRecep: 515.2, obl: [["programa", 515.2], ["asistencia", 20]], items: 1, fila: [2, 0, null, null, 582.99], filaTotal: true },
        { id: "D1", asis: "Sí", n: "D1 HOTEL COP (noche por HABITACIÓN) · 1 noche adicional: base 2.062.000 + noche 310.000 + asistencia 80.000 → 104.000 = 2.476.000", prog: 46163, hotel: true, extra: 1, sinNino: true, servicios: [], pvpTotal: 2476000, venta: 2476000, com: 0, costoAsist: 80000, costoRecep: 2116000, obl: [["programa", 2116000], ["asistencia", 80000]], items: 1, fila: [2, 0, null, null, 2476000], filaTotal: true },
        { id: "E1", asis: "Sí", sinServ: true, sinTrm: true, n: "E1 SALIDA USD · asistencia YA INCLUIDA en el precio base (configuración guardada): la de por día NO se suma → 414", pre: "insert into public.programa_servicios (programa_id, servicio_id, origen, modo, orden) values (46162, 46135, 'incluido_en_precio_base', 'persona', 9)", post: "delete from public.programa_servicios where programa_id = 46162 and servicio_id = 46135", prog: 46162, sinNino: true, usd: true, servicios: [], pvpTotal: 414, venta: 414, com: 0, costoAsist: 0, costoRecep: 368, obl: [["programa", 368]], items: 0, fila: [2, 0, 207, 0, 414], noAsistenciaDiaria: true },
      ];
      const soloFee = !!process.env.R461_FEE;
      const soloFallo = !!process.env.R461_FALLO_CXP_SERVICIO || soloFee; // con la falla inyectada SOLO se prueba el rollback; con el fee SOLO los casos F (las demás reservas ya tienen su evidencia)
      const LISTA = MODO === "pvpasist" ? CASOS_PA : (soloFee ? CASOS_FEE : (soloFallo ? [] : CASOS_S));
      for (const c of LISTA) {
        console.log(`\n### Envío real · ${c.n}`);
        if (c.pre) sql(c.pre);
        const ventasAntes = Number(sql("select count(*) from public.ventas")); const t0 = performance.now();
        await preparar(c, String(c.prog) + String(LISTA.indexOf(c) + 20) + "9");
        const antes = await texto();
        ok(c.usd ? new RegExp("USD\\s*\\$?\\s*" + String(c.pvpTotal).replace(/\B(?=(\d{3})+(?!\d))/g, ",")).test(antes.replace(/\s+/g, " ")) : antes.replace(/\s+/g, " ").includes(dinero(c.pvpTotal, c.usd)), `pantalla: el total incluye los servicios (${dinero(c.pvpTotal, c.usd)})`);
        for (const nombre of c.servicios) ok((await evalJs("[...document.querySelectorAll('[data-testid=servicio-precio]')].map((e) => e.innerText).join(' | ')")).length > 0, `pantalla: «${nombre}» muestra su precio`);
        if (c.svc) {
          const precios = (await evalJs("[...document.querySelectorAll('[data-testid=servicio-precio]')].map((e) => e.innerText)")).map((t) => digitos(t));
          for (const [nombre, pvp] of c.svc) ok(precios.includes(pvp), `VISTA PREVIA: «${nombre}» se vende en ${dinero(pvp, c.usd)} (precio redondeado con MK del programa y fee 5 %; en pantalla: ${precios.join(" · ")})`);
        }
        if (c.noAsistenciaDiaria) ok(/no se suma: la reserva ya tiene asistencia/.test(antes.replace(/\s+/g, " ")), "pantalla: avisa que la asistencia por día NO se suma (ya está incluida en el precio base)");
        if (c.aliado) {
          ok(digitos(lineaDe(antes, "Base comisionable")) === c.base, `pantalla: base comisionable SOLO del programa base = ${dinero(c.base)} (${lineaDe(antes, "Base comisionable")})`);
          ok(digitos(lineaDe(antes, "Monto no comisionable (todos los pasajeros)")) === c.noCom, `pantalla: monto no comisionable SOLO del programa base = ${dinero(c.noCom, c.usd)}`);
          const fil = (tid) => evalJs(`document.querySelector('[data-testid=${tid}]')?.innerText ?? ''`);
          const num = (t) => (c.usd ? Number(String(t).replace(/[^0-9.]/g, "")) : digitos(t));
          if (!c.sinServ) ok(Math.abs(num(await fil("b2b-participacion-servicios")) - c.comServ) < 0.005 && Math.abs(num(await fil("b2b-ganancia-servicios")) - c.gServ) < 0.005 && Math.abs(num(await fil("b2b-comision-programa")) - c.comProg) < 0.005, `pantalla: comisión del programa ${dinero(c.comProg, c.usd)} (base ${dinero(c.base, c.usd)}) + participación ${dinero(c.comServ, c.usd)} sobre la ganancia de los servicios ${dinero(c.gServ, c.usd)} (otra base)`);
          ok(Math.abs(num(await fil("b2b-comision")) - c.com) < 0.005, `pantalla: comisión TOTAL ${dinero(c.com, c.usd)}`);
          ok(Math.abs(num(await fil("b2b-total-exigible")) - (c.modo === "PVP" ? c.pvpTotal : c.venta)) < 0.005, `pantalla: total exigible ${dinero(c.modo === "PVP" ? c.pvpTotal : c.venta, c.usd)}`);
        }
        await clicBoton("Generar reserva");
        const t1 = Date.now();
        while (Date.now() - t1 < 45_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400);
        const url = await evalJs("location.pathname"); const numero = decodeURIComponent(url.split("/").pop());
        if (!url.startsWith("/dashboard/contratos/")) {
          ok(false, `el envío no llegó al contrato; mensaje: ${(await evalJs("[...document.querySelectorAll('p.text-red-600,p.text-amber-700,[role=alert]')].map((e) => e.innerText).join(' / ')")) || "(sin mensaje)"}`);
          console.log("--- log del servidor (cola) ---\n" + logApp.slice(-2000)); continue;
        }
        await espera(2000);
        numerosS[c.id] = numero;
        ok(Number(sql("select count(*) from public.ventas")) === ventasAntes + 1, `se creó UN contrato (${numero})`);
        const v = sql(`select precio_venta||'|'||coalesce(comision_b2b,0)||'|'||coalesce(costo_asistencia,0)||'|'||coalesce(costo_receptivo,0)||'|'||pax||'|'||moneda from public.ventas where numero_contrato = '${numero}'`).split("|");
        ok(Number(v[0]) === c.venta && Number(v[1]) === c.com, `ventas: precio ${dinero(c.venta, c.usd)} · comisión B2B ${dinero(c.com, c.usd)} (${v.join(" · ")})`);
        ok(Math.abs(Number(v[2]) - c.costoAsist) < 0.005 && Math.abs(Number(v[3]) - c.costoRecep) < 0.005, `costos del contrato: asistencia ${dinero(c.costoAsist, c.usd)} (su propia columna) · receptivo/programa ${dinero(c.costoRecep, c.usd)} (${v[2]} · ${v[3]})`);
        if (c.aliado) {
          const a = sql(`select base_comision||'|'||comision_valor||'|'||coalesce(comision_programa,-1)||'|'||coalesce(base_servicios,-1)||'|'||coalesce(pct_participacion_servicios,-1)||'|'||coalesce(comision_servicios,-1)||'|'||estado from public.aliados_b2b where numero_contrato = '${numero}'`).split("|");
          ok(Number(a[0]) === c.base && Number(a[1]) === c.com, `aliados_b2b: base comisionable del PROGRAMA ${dinero(c.base, c.usd)} (sin servicios) · comisión total ${dinero(c.com, c.usd)} (${a.join(" · ")})`);
          if (!c.sinServ) ok(Number(a[2]) === c.comProg && Number(a[3]) === c.gServ && Number(a[4]) === 0.5 && Number(a[5]) === c.comServ && Math.abs(Number(a[2]) + Number(a[5]) - Number(a[1])) < 0.005, `aliados_b2b: componentes con SUS DOS bases — programa ${dinero(c.comProg, c.usd)} (base ${dinero(c.base, c.usd)}) + servicios ${dinero(c.comServ, c.usd)} (50 % de la ganancia ${dinero(c.gServ, c.usd)}) = total`);
          ok(c.modo === "PVP" ? a[6] === "pendiente" : a[6] === "pagada", `estado de la comisión: ${a[6]} (${c.modo === "PVP" ? "PVP: queda pendiente" : "NETO: ya descontada del precio"})`);
        }
        const obl = obligaciones(numero);
        const esperadas = c.obl.map(([tipo, valor, sid]) => `${tipo}|${valor}|${sid ?? ""}`).sort().join(" ; ");
        const reales = obl.map((o) => `${o.tipo}|${o.valor}|${o.sid ?? ""}`).sort().join(" ; ");
        ok(esperadas === reales, `obligaciones (cada servicio con SU proveedor y servicio_id): ${reales}  (esperado ${esperadas})`);
        if (c.usd && !c.sinTrm) ok(obl.every((o) => o.moneda === "USD" && o.cop != null && Math.abs(o.cop - o.valor * 4100) < 0.5), `USD: cada obligación en USD con su equivalente en COP a la TRM de costos 4.100 (${obl.map((o) => o.cop).join(", ")})`);
        const it = sql(`select count(*)||'|'||coalesce(sum(tarifa_adulto),0) from public.contrato_items where numero_contrato = '${numero}' and descripcion like 'Servicio · %'`).split("|");
        ok(Number(it[0]) === c.items, `ítems «Servicio · …»: ${it[0]} (venta de los servicios ${it[1]})`);
        const unidos = sql(`select coalesce(sum(case when modo_precio = 'total' then valor_total when descripcion like 'Servicio · %' then tarifa_adulto else adultos * tarifa_adulto + ninos * tarifa_nino end), 0) from public.contrato_items where numero_contrato = '${numero}'`);
        ok(Number(unidos) === c.pvpTotal, `la suma de los ítems = PVP total ${dinero(c.pvpTotal, c.usd)} (${unidos})`);
        console.log(`  recursos: ${Math.round(performance.now() - t0)} ms`);
        await captura(`servicios_${c.id}_contrato`, ANCHOS[0]);
        await verDocumento(c, numero, !!c.inspeccion);
        if (c.post) sql(c.post);
        // Los servicios se DESCRIBEN como incluidos, sin precio propio.
        if (c.baseProg != null) {
          const baseItems = Number(sql(`select coalesce(sum(case when modo_precio = 'total' then valor_total else adultos * tarifa_adulto + ninos * tarifa_nino end), 0) from public.contrato_items where numero_contrato = '${numero}' and descripcion not like 'Servicio · %'`));
          ok(Math.abs(baseItems - c.baseProg) < 0.005, `PRECIO BASE del proveedor SIN CAMBIO por el fee: ${dinero(baseItems, c.usd)} (esperado ${dinero(c.baseProg, c.usd)}); la venta de los servicios entra aparte`);
          const srvVenta = Number(sql(`select coalesce(sum(tarifa_adulto), 0) from public.contrato_items where numero_contrato = '${numero}' and descripcion like 'Servicio · %'`));
          ok(Math.abs(srvVenta - (c.pvpTotal - c.baseProg)) < 0.005, `ítems de servicios guardados = ${dinero(c.pvpTotal - c.baseProg, c.usd)} (${srvVenta})`);
        }
        await abrir(`/contrato/${encodeURIComponent(numero)}`); await espera(1500);
        const dt = await texto();
        ok(c.servicios.every((nombre) => dt.includes(nombre.replace("[461] ", ""))), "documento del cliente: los servicios adicionales se describen como incluidos");
        ok(!/Servicios adicionales\s*Servicio\s*Pax\s*Valor/i.test(dt), "documento del cliente: sin tabla de servicios con precio");
        if (c.inspeccion) {
          await cmd("Emulation.setEmulatedMedia", { media: "print" }); await espera(500);
          const pdf = await cmd("Page.printToPDF", { printBackground: true, preferCSSPageSize: true });
          const buf = Buffer.from(pdf.result.data, "base64"); fs.writeFileSync(path.join(EVID, `documento_servicios_${c.id}_${numero}.pdf`), buf);
          ok(buf.slice(0, 5).toString() === "%PDF-" && buf.length > 10_000, `[PDF] ${c.id}: ${(buf.length / 1024).toFixed(0)} KiB`);
          await cmd("Emulation.setEmulatedMedia", { media: "" }); await fijarAncho(ANCHOS[0]);
        }
      }
      // CONFIRMACIÓN: las obligaciones PREVISTAS del contrato pendiente S6 se materializan al confirmar (con su servicio_id) y el total pagable no cambia.
      for (const cc of LISTA.filter((x) => x.confirmar && numerosS[x.id])) {
        const NUM = numerosS[cc.id];
        console.log(`\n### Confirmación del contrato ${cc.id} (obligaciones previstas → reales)`);
        const antesObl = obligaciones(NUM);
        await abrir(`/dashboard/contratos/${encodeURIComponent(NUM)}`); await espera(1500);
        ok(await clicBoton("Confirmar venta"), "se pulsa «Confirmar venta»"); await espera(4000);
        const est = sql(`select estado from public.ventas where numero_contrato = '${NUM}'`);
        const enCxp = sql(`select count(*) from public.cuentas_por_pagar where numero_contrato = '${NUM}'`);
        const despObl = sql(`select coalesce(string_agg(tipo_proveedor || '|' || valor_total::numeric || '|' || coalesce(servicio_id::text, ''), ';'), '') from public.cuentas_por_pagar where numero_contrato = '${NUM}'`).split(";").filter(Boolean).map((r) => { const [tipo, valor, sid] = r.split("|"); return { tipo, valor: Number(valor), sid: sid ? Number(sid) : null }; }); // tras confirmar, las previstas quedan como historial: se cuentan SOLO las obligaciones reales
        ok(est === "confirmado" && Number(enCxp) === antesObl.length, `estado ${est}: ${enCxp} obligaciones reales (antes: ${antesObl.length} previstas)`);
        const clave = (l) => l.map((o) => `${o.tipo}|${o.valor}|${o.sid ?? ""}`).sort().join(" ; ");
        ok(clave(despObl) === clave(antesObl), `las obligaciones confirmadas son EXACTAMENTE las previstas (programa y servicio, sin duplicar): antes [${clave(antesObl)}] · después [${clave(despObl)}]`);
        if (cc.aliado) {
          const dv = sql(`select precio_venta||'|'||coalesce(comision_b2b, 0) from public.ventas where numero_contrato = '${NUM}'`).split("|");
          const dc = sql(`select base_comision||'|'||comision_programa||'|'||comision_servicios||'|'||comision_valor from public.aliados_b2b where numero_contrato = '${NUM}'`).split("|").map(Number);
          ok(Number(dv[0]) === cc.venta && Number(dv[1]) === cc.com, `tras confirmar: precio ${dinero(cc.venta, cc.usd)} y comisión total ${dinero(cc.com, cc.usd)} SIN CAMBIO (${dv.join(" · ")})`);
          ok(dc[0] === cc.base && Math.abs(dc[1] - cc.comProg) < 0.005 && Math.abs(dc[2] - cc.comServ) < 0.005 && Math.abs(dc[3] - cc.com) < 0.005, `tras confirmar: componentes de la comisión SIN CAMBIO — programa ${dinero(cc.comProg, cc.usd)} (base ${dinero(cc.base, cc.usd)}) + servicios ${dinero(cc.comServ, cc.usd)} = ${dinero(cc.com, cc.usd)} (${dc.join(" · ")})`);
        }
      }
      // RECHAZOS desde la pantalla real: moneda distinta y doble cobro de asistencia. No crean contrato, obligación ni asiento.
      async function rechazo(c, mensajeRe, etiqueta) {
        const ventasAntes = Number(sql("select count(*) from public.ventas")); const hAntes = huella();
        await preparar(c, "8" + String(c.prog));
        await espera(1500);
        const t = await texto();
        ok(mensajeRe.test(t.replace(/\s+/g, " ")), `${etiqueta}: la pantalla lo explica (${(t.match(mensajeRe) ?? [""])[0].slice(0, 90)})`);
        await clicBoton("Generar reserva"); await espera(2500);
        ok((await evalJs("location.pathname")).startsWith("/dashboard/reservar") && Number(sql("select count(*) from public.ventas")) === ventasAntes && huella() === hAntes, `${etiqueta}: no se creó contrato, obligación ni ítem`);
      }
      if (!soloFallo) await rechazo({ prog: 46127, servicios: [ASIS] }, /ya está incluida en el precio base/, "asistencia ya incluida en el precio base (doble cobro)");
      if (!soloFallo) await rechazo({ prog: 46125, hotel: true, extra: 0, usd: true, servicios: [ASIS] }, /no hay una regla de conversión definida/, "servicio en COP en un programa en USD");
      // Programa con la asistencia incluida: otro servicio SÍ se puede agregar y la asistencia no se cobra.
      if (!soloFallo) {
        console.log("\n### S8 · asistencia ya incluida en el precio base + TOUR (la asistencia NO se cobra)");
        const antes = Number(sql("select count(*) from public.ventas"));
        await preparar({ prog: 46127, servicios: [TOUR] }, "468");
        const t = await texto();
        ok(/ya incluido en el precio base/.test(t), "la pantalla informa «ya incluido en el precio base (no se cobra aparte)»");
        await clicBoton("Generar reserva");
        const t1 = Date.now();
        while (Date.now() - t1 < 45_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400);
        const numero = decodeURIComponent((await evalJs("location.pathname")).split("/").pop());
        ok(Number(sql("select count(*) from public.ventas")) === antes + 1, `se creó UN contrato (${numero})`);
        const v = sql(`select precio_venta||'|'||coalesce(costo_asistencia,0) from public.ventas where numero_contrato = '${numero}'`).split("|");
        ok(Number(v[0]) === 2800000 && Number(v[1]) === 0, `S8: 2.500.000 + tour 300.000 = 2.800.000 y SIN costo de asistencia (${v.join(" · ")})`);
        ok(!obligaciones(numero).some((o) => o.tipo === "asistencia"), "S8: ninguna obligación de asistencia");
      }
      // ═════ RONDA 8b · LECTURAS QUE FALLAN: sin configuración/catálogo legibles NO se reserva (ni número, ni contrato, ni registros financieros); un servicio OBLIGATORIO jamás se omite en silencio ═════
      if (!soloFallo) {
        const clicUna = (tag, t, nth = 0) => evalJs(`(() => { const l = [...document.querySelectorAll(${JSON.stringify(tag)})].filter((x) => x.innerText.trim().startsWith(${JSON.stringify(t)}) && x.getClientRects().length > 0); const e = l[${nth}]; if (!e) return false; e.click(); return true; })()`);
        const clicT = async (tag, t, nth = 0) => { const t0 = Date.now(); while (Date.now() - t0 < 12_000) { if (await clicUna(tag, t, nth)) return true; await espera(300); } return false; };
        const secuencia = () => sql("select last_value::text || '/' || is_called::text from public.contrato_seq_mayorista");
        const inyecciones = [
          { n: "la configuración (programa_servicios) no se puede LEER (permiso)", log: ["programa_servicios", "42501"], rol: "service_role", tabla: "programa_servicios", poner: "revoke select on public.programa_servicios from service_role", quitar: "grant select on public.programa_servicios to service_role" },
          { n: "la tabla programa_servicios NO EXISTE para PostgREST (PGRST205: lo que antes se tomaba por «sin servicios»)", log: ["programa_servicios", "PGRST205"], poner: "alter table public.programa_servicios rename to programa_servicios_x; notify pgrst, 'reload schema'", quitar: "alter table public.programa_servicios_x rename to programa_servicios; notify pgrst, 'reload schema'", espera: 4000 },
          { n: "el catálogo de servicios (servicios_adicionales) no se puede leer", log: ["servicios_adicionales_proveedores", "42501"], tabla: "servicios_adicionales", poner: "revoke select on public.servicios_adicionales from service_role", quitar: "grant select on public.servicios_adicionales to service_role" },
          { n: "las tarifas por grupo (servicio_tarifa_pax) no se pueden leer", log: ["servicio_tarifa_pax", "42501"], tabla: "servicio_tarifa_pax", poner: "revoke select on public.servicio_tarifa_pax from service_role", quitar: "grant select on public.servicio_tarifa_pax to service_role" },
          { n: "las vigencias del servicio (servicio_temporadas) no se pueden leer", log: ["servicio_temporadas", "42501"], tabla: "servicio_temporadas", poner: "revoke select on public.servicio_temporadas from service_role", quitar: "grant select on public.servicio_temporadas to service_role" },
        ];
        // Programa 46128: servicio OBLIGATORIO (tour). La pantalla se carga SANA; la falla se inyecta DESPUÉS y se pulsa «Generar reserva» (la acción lee la configuración al reservar).
        await preparar({ prog: 46128, servicios: [] }, "4680");
        for (const inj of inyecciones) {
          console.log(`\n### Falla de lectura · ${inj.n}`);
          const ventasAntes = Number(sql("select count(*) from public.ventas")), sec = secuencia(), h0 = huella();
          sql(inj.poner); await espera(inj.espera ?? 1500);
          await clicBoton("Generar reserva"); await espera(4500);
          const url = await evalJs("location.pathname");
          const msg = await evalJs("[...document.querySelectorAll('p.text-red-600,p.text-amber-700,[role=alert]')].map((e) => e.innerText).join(' / ')");
          ok(!url.startsWith("/dashboard/contratos/"), `la acción NO llega a un contrato; mensaje: ${msg.slice(0, 140)}`);
          ok(/No se pudo|no se pudo|Por seguridad/.test(msg), "el mensaje explica que no se reserva sin leer los servicios");
          if (inj.log) ok(new RegExp(`etapa=lectura_servicios detalle=error_lectura_servicios_adicionales_${inj.log[0]} codigo=${inj.log[1]}`).test(logApp), `LOG TÉCNICO: etapa «${inj.log[0]}» y código ${inj.log[1]} (solo SQLSTATE; sin credenciales ni datos de clientes)`);
          sql(inj.quitar); await espera(inj.espera ?? 1000);
          ok(Number(sql("select count(*) from public.ventas")) === ventasAntes, "ninguna venta nueva");
          ok(secuencia() === sec, `la numeración NO se consumió (secuencia ${sec})`);
          ok(huella() === h0, `ningún registro financiero, ítem, pasajero ni comisión escrito (${huella()})`);
        }
        // CONTROL: restaurado todo, el MISMO formulario reserva y el servicio OBLIGATORIO sí se cobra (no se omitió).
        console.log("\n### Control · todo restaurado: la misma pantalla reserva y el servicio obligatorio se cobra");
        const antes = Number(sql("select count(*) from public.ventas"));
        await abrir("/dashboard/reservar/programa/46128");
        await preparar({ prog: 46128, servicios: [] }, "4681");
        await clicBoton("Generar reserva");
        const t1 = Date.now();
        while (Date.now() - t1 < 45_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400);
        const numeroC = decodeURIComponent((await evalJs("location.pathname")).split("/").pop());
        ok(Number(sql("select count(*) from public.ventas")) === antes + 1, `se creó UN contrato (${numeroC})`);
        ok(Number(sql(`select precio_venta from public.ventas where numero_contrato = '${numeroC}'`)) === 2800000 && obligaciones(numeroC).some((o) => o.tipo === "receptivo" && o.valor === 240000 && o.sid === 46132), "el tour OBLIGATORIO se cobró (2.800.000) y tiene su obligación (240.000, servicio 46132)");

        // LAS PÁGINAS TAMBIÉN FALLAN CERRADO: con la lectura rota la reserva no ofrece el formulario y el editor no permite guardar encima.
        console.log("\n### Páginas con la lectura rota (el usuario autenticado no puede leer programa_servicios)");
        sql("revoke select on public.programa_servicios from authenticated");
        await abrir("/dashboard/reservar/programa/46128"); await espera(1500);
        ok(await evalJs("!!document.querySelector('[data-testid=error-lectura-servicios]') && !document.querySelector('form')"), "la página de reserva muestra el aviso y NO ofrece el formulario");
        await abrir("/dashboard/producto/programas/46120"); ok(await clicT("button", "Servicios adicionales"), "pestaña «Servicios adicionales»"); await espera(800);
        ok(await evalJs("!!document.querySelector('[data-testid=servicios-adicionales][role=alert]') && ![...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Guardar')"), "el editor muestra el aviso y NO permite guardar (no se escribe una lista vacía encima)");
        sql("grant select on public.programa_servicios to authenticated"); await espera(500);

        // GUARDADO ATÓMICO DESDE EL EDITOR (sin margen por servicio): cambio de origen, recarga, margen provisional CONSERVADO, y FALLA INYECTADA entre la escritura y el borrado (la configuración queda idéntica).
        console.log("\n### Editor: guardado atómico sin margen por servicio, margen provisional conservado y falla inyectada entre la escritura y el borrado");
        const hashCfg = () => sql("select md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.id), '')) from public.programa_servicios t");
        await abrir("/dashboard/producto/programas/46120"); await clicT("button", "Servicios adicionales"); await espera(800);
        ok(await evalJs("!!document.querySelector('[data-testid=margen-provisional-anterior]') && !document.querySelector('input[aria-label=\"Margen de venta (%)\"]')"), "el editor NO tiene campo de margen por servicio y avisa que el margen provisional anterior se conserva pero no se usa");
        const origen = (i, v) => evalJs(`(() => { const el = document.querySelectorAll('select[aria-label="Origen de la inclusión"]')[${i}]; if (!el) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
        const idAntes = sql("select id from public.programa_servicios where programa_id = 46120 and servicio_id = 46131");
        ok(await origen(0, "obligatorio"), "se cambia el origen de la asistencia a «Obligatorio»"); await espera(300);
        ok(await clicT("button", "Guardar"), "se pulsa «Guardar»"); await espera(3500);
        ok(sql("select origen from public.programa_servicios where programa_id = 46120 and servicio_id = 46131") === "obligatorio" && sql("select id from public.programa_servicios where programa_id = 46120 and servicio_id = 46131") === idAntes, "tras guardar: origen «obligatorio» y la fila CONSERVA su id");
        ok(Number(sql("select pct_mk from public.programa_servicios where programa_id = 46120 and servicio_id = 46131")) === 0.2 && Number(sql("select pct_mk from public.programa_servicios where programa_id = 46120 and servicio_id = 46133")) === 0.25, "el margen provisional anterior (0,20 y 0,25) quedó INTACTO: sin pérdida de datos");
        await abrir("/dashboard/producto/programas/46120"); await clicT("button", "Servicios adicionales"); await espera(800);
        ok((await evalJs("document.querySelectorAll('select[aria-label=\"Origen de la inclusión\"]')[0]?.value")) === "obligatorio", "tras recargar la pestaña muestra «obligatorio»");
        const h0 = hashCfg();
        sql("create or replace function public.t461_falla_borrado_srv() returns trigger language plpgsql as $f$ begin raise exception 'FALLO INYECTADO 461: borrado de servicios' using errcode = 'P0001'; end $f$; create trigger t461_falla_borrado_srv before delete on public.programa_servicios for each row execute function public.t461_falla_borrado_srv()");
        ok(await origen(0, "opcional"), "se vuelve a «Opcional» (se escribirá) …");
        ok(await evalJs("(() => { const b = [...document.querySelectorAll('[data-testid=fila-servicio-programa] button[aria-label=Quitar]')].pop(); if (!b) return false; b.click(); return true; })()"), "… y se QUITA el último servicio (se borrará)"); await espera(300);
        ok(await clicT("button", "Guardar"), "se pulsa «Guardar»"); await espera(3500);
        const errUi = await evalJs("[...document.querySelectorAll('span.text-red-600,p.text-red-600,[role=alert]')].map((e) => e.innerText).join(' / ')");
        ok(/FALLO INYECTADO/.test(errUi) || /No se pudo guardar/.test(errUi), `la pantalla informa el error: ${errUi.slice(0, 120)}`);
        ok(hashCfg() === h0, `la configuración anterior (TODAS las filas, incluidos los márgenes provisionales) quedó IDÉNTICA byte a byte (hash ${h0})`);
        sql("drop trigger t461_falla_borrado_srv on public.programa_servicios");
      }
      // FALLO INYECTADO en la obligación del servicio: la reserva falla y NO queda contrato, ítems, obligaciones ni asientos.
      if (process.env.R461_FALLO_CXP_SERVICIO) {
        console.log("\n### Falla inyectada al registrar la obligación del servicio de asistencia");
        const ventasAntes = Number(sql("select count(*) from public.ventas")); const hAntes = huella();
        await preparar({ prog: 46120, servicios: [ASIS] }, "4670");
        await clicBoton("Generar reserva"); await espera(6000);
        const url = await evalJs("location.pathname");
        const msg = await evalJs("[...document.querySelectorAll('p.text-red-600,p.text-amber-700,[role=alert]')].map((e) => e.innerText).join(' / ')");
        ok(!url.startsWith("/dashboard/contratos/"), `el envío NO llega a un contrato; mensaje: ${msg}`);
        ok(Number(sql("select count(*) from public.ventas")) === ventasAntes, "ninguna venta nueva (el contrato se revirtió)");
        ok(huella() === hAntes, `sin ítems, obligaciones, pasajeros ni comisión huérfanos (${huella()})`);
      }
    }
    if (MODO === "asistencia") {
      // ── ASISTENCIA POR DÍA DENTRO DEL PRECIO (programa histórico de NETO) y FALLA INYECTADA en la actualización de ventas.asistencia_medica ──
      // Programa 46143 (real_461_asistencia.sql): 2 adultos en 1 doble, 3 noches, MK 20 %, asistencia 10.000/día. Importes calculados A MANO antes de ejecutar:
      //   PVP por persona (910.000 + 10.000 × 3) / 0,8 = 1.175.000 → 2.350.000 · costo de asistencia que el precio cubre 2 × 30.000 = 60.000 (sin obligación aparte fuera del modo hotel)
      //   obligación con el proveedor 2 × 910.000 = 1.820.000 · comisión agencia: base 2 × 900.000 = 1.800.000 × 10 % × 0,5 = 90.000 · NETO 2.350.000 − 90.000 = 2.260.000
      const FALLO = !!process.env.R461_FALLO_ASISTENCIA, SIN363 = !!process.env.R461_SIN_363;
      const N1 = { id: "N1", asis: "Sí", n: "N1 SALIDA NETO histórico con asistencia por día · venta directa", prog: 46143, sinNino: true, venta: 2350000, com: 0, cxp: 1820000, fila: [2, 0, 1175000, 0, 2350000], inspeccion: true };
      const N2 = { id: "N2", asis: "Sí", n: "N2 SALIDA NETO histórico con asistencia por día · agencia · NETO", prog: 46143, sinNino: true, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", venta: 2260000, com: 90000, base: 1800000, cxp: 1820000, fila: [2, 0, null, null, 2260000], filaTotal: true, inspeccion: true };
      const TABLAS = ["ventas", "aliados_b2b", "cuentas_por_pagar", "contrato_obligaciones_previstas", "contrato_items", "contrato_pasajeros", "contrato_condiciones", "contrato_financiero_pendiente", "contrato_resumen_precios"];
      const huellaT = () => TABLAS.map((t) => `${t}=${sql(`select count(*) from public.${t}`)}`).join(" ");
      const esperarFicha = async () => { const t = Date.now(); while (Date.now() - t < 45_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400); return (await evalJs("location.pathname")).startsWith("/dashboard/contratos/"); };
      const mensaje = () => evalJs("[...document.querySelectorAll('p.text-red-600,[role=alert]')].map((e) => e.innerText).join(' / ')");
      async function verificar(c, numero) {
        const v = sql(`select precio_venta||'|'||coalesce(comision_b2b,0)||'|'||coalesce(costo_receptivo,0)||'|'||coalesce(costo_asistencia,0)||'|'||coalesce(asistencia_medica::text,'null')||'|'||moneda||'|'||pax||'|'||estado from public.ventas where numero_contrato = '${numero}'`).split("|");
        ok(Number(v[0]) === c.venta && Number(v[1]) === c.com, `ventas: precio ${dinero(c.venta)} · comisión ${dinero(c.com)} (${v.join(" · ")})`);
        ok(Number(v[2]) === c.cxp && Number(v[3]) === 0, `costos: receptivo/programa ${dinero(c.cxp)} y SIN costo de asistencia aparte (la asistencia por día va dentro del precio y del neto fuera del modo hotel): ${v[2]} · ${v[3]}`);
        ok(v[4] === "true", `COBERTURA GUARDADA: ventas.asistencia_medica = true (${v[4]})`);
        ok(v[5] === "COP" && Number(v[6]) === 2, `COP, 2 pasajeros (${v[5]} · ${v[6]})`);
        const ob = sql(`select coalesce(string_agg(t.tipo || '|' || t.valor::numeric, ';' order by t.tipo), '') from (select tipo_proveedor as tipo, valor_total::text as valor from public.cuentas_por_pagar where numero_contrato = '${numero}' union all select payload->>'tipo_proveedor', payload->>'valor_total' from public.contrato_obligaciones_previstas where numero_contrato = '${numero}' and clase = 'cxp') t`);
        ok(ob === `programa|${c.cxp}`, `obligaciones: UNA con el proveedor del programa por ${dinero(c.cxp)} y ninguna de asistencia (${ob})`);
        const hijas = sql(`select (select count(*) from public.contrato_items where numero_contrato = '${numero}')||'|'||(select count(*) from public.contrato_pasajeros where numero_contrato = '${numero}')`).split("|").map(Number);
        ok(hijas[0] >= 1 && hijas[1] === 2, `hijas completas: ${hijas[0]} ítem(s) y ${hijas[1]} pasajeros`);
        if (c.aliado) {
          const a = sql(`select base_comision||'|'||comision_valor||'|'||estado||'|'||count(*) over () from public.aliados_b2b where numero_contrato = '${numero}'`).split("|");
          ok(Number(a[0]) === c.base && Number(a[1]) === c.com && a[2] === "pagada" && Number(a[3]) === 1, `comisión B2B: UNA fila, base ${dinero(c.base)} · comisión ${dinero(c.com)} · NETO ya descontada (${a.join(" · ")})`);
        } else ok(Number(sql(`select count(*) from public.aliados_b2b where numero_contrato = '${numero}'`)) === 0, "venta directa: sin comisión B2B");
      }
      if (!FALLO) {
        for (const c of [N1, N2]) {
          console.log(`\n### Envío real · ${c.n}`);
          const antes = Number(sql("select count(*) from public.ventas"));
          await preparar(c, "46143" + c.id);
          await clicBoton("Generar reserva");
          const llego = await esperarFicha();
          if (!llego) { ok(false, `el envío no llegó a la ficha; mensaje: ${(await mensaje()) || "(sin mensaje)"}`); console.log(logApp.slice(-2500)); continue; }
          const numero = decodeURIComponent((await evalJs("location.pathname")).split("/").pop()); await espera(2000);
          ok(Number(sql("select count(*) from public.ventas")) === antes + 1, `se creó UN contrato (${numero})`);
          await verificar(c, numero);
          await verDocumento(c, numero, true);
        }
      } else {
        // FALLA INYECTADA solo en la actualización de ventas.asistencia_medica (reserva B2B: la venta ya existe cuando se intenta marcar la cobertura).
        const c = N2;
        console.log(`\n### Falla inyectada en ventas.asistencia_medica · ${c.n}${SIN363 ? " · SIN la migración 363 (la reversión también falla)" : ""}`);
        const ventasAntes = Number(sql("select count(*) from public.ventas")); const tablasAntes = huellaT();
        await preparar(c, "46143F");
        await clicBoton("Generar reserva");
        const llego = await esperarFicha();
        ok(!llego, "la reserva NO llega a la ficha: falló");
        const msg = await mensaje();
        ok(/No fue posible guardar la reserva/.test(msg), `el mensaje es accionable: «${msg.slice(0, 170)}»`);
        ok(/error_asistencia_medica_venta/.test(logApp), "el servidor registró el fallo técnico con su etapa «error_asistencia_medica_venta»");
        if (SIN363) {
          // La reversión también falla: contrato «a medias» con aviso nombrado y reenvío bloqueado.
          const alerta = await evalJs("document.querySelector('[data-testid=contrato-incompleto]')?.innerText ?? ''");
          const botonOff = await evalJs("[...document.querySelectorAll('button')].find((b) => /Generar reserva/.test(b.innerText))?.disabled === true");
          ok(/quedó creado a medias/.test(msg) && /DTM-\d+/.test(msg), "el mensaje nombra el contrato que quedó a medias");
          ok(/no se puede reenviar/.test(alerta) && /segundo contrato/.test(alerta), `aviso en pantalla: «${alerta.slice(0, 140)}»`);
          ok(botonOff === true, "el botón «Generar reserva» queda inhabilitado");
          const numMedias = (msg.match(/DTM-\d+/) ?? [""])[0];
          const medias = sql(`select numero_contrato||'|'||estado||'|'||coalesce(asistencia_medica::text,'null') from public.ventas where numero_contrato = '${numMedias}'`).split("|");
          ok(Number(sql("select count(*) from public.ventas")) === ventasAntes + 1 && medias[0] === numMedias && medias[1] === "pendiente" && medias[2] !== "true", `queda UN contrato pendiente (el nombrado en el aviso, ${numMedias}) sin cobertura marcada, para revisar (${medias.join(" · ")})`);
          const ventasBloqueo = Number(sql("select count(*) from public.ventas"));
          await evalJs("document.querySelector('form').requestSubmit()"); await espera(2500);
          ok(Number(sql("select count(*) from public.ventas")) === ventasBloqueo, `un segundo envío (requestSubmit) NO crea otro contrato (ventas = ${ventasBloqueo})`);
          for (const a of ANCHOS) { await fijarAncho(a); await captura(`bloqueo_asistencia_${a.n}`, a); }
          await fijarAncho(ANCHOS[0]);
        } else {
          ok(!/quedó creado a medias/.test(msg), "la reversión automática SÍ pudo deshacer el contrato (no queda «creado a medias»)");
          const tablasDespues = huellaT();
          ok(tablasDespues === tablasAntes, `NADA quedó: ni contrato, ni comisión, ni pasajeros, ni ítems, ni obligaciones (antes = después: ${tablasDespues})`);
          await captura("falla_asistencia_error", ANCHOS[0]);
          // REINTENTO: se quita la falla y se reenvía el MISMO formulario → exactamente UNA reserva completa.
          sql("drop trigger t461_falla_asistencia on public.ventas");
          await clicBoton("Generar reserva");
          const creado = await esperarFicha();
          ok(creado, "el reintento llega a la ficha del contrato");
          if (creado) {
            const numero = decodeURIComponent((await evalJs("location.pathname")).split("/").pop()); await espera(2000);
            ok(Number(sql("select count(*) from public.ventas")) === ventasAntes + 1 && Number(sql("select count(*) from public.aliados_b2b where numero_contrato = '" + numero + "'")) === 1, `el reintento crea EXACTAMENTE un contrato (${numero}) y UNA comisión (ventas ${ventasAntes} → ${ventasAntes + 1})`);
            await verificar(c, numero);
            await verDocumento(c, numero, true);
          }
        }
      }
    }
    if (MODO === "pvpasist") {
      // ═════ EDITOR · el fee de «General» y la calculadora de precio usan los MISMOS valores guardados (antes de guardar, tras guardar sin recargar y tras recargar), con asistencia y desglose conciliado ═════
      //  Programa 46161 (HOTEL USD, fee guardado 3 %, MK 20 %, asistencia USD 2/día): 1 doble + 1 noche adicional → 414 + 84 + 21 = 519 (desglose: precio del proveedor 480 + fee 14,85 + redondeo 3,15 · asistencia 16 + 4 (MK) + 0,62 (fee) + 0,38 (redondeo) = 21).
      //  Con fee 5 %: 2 × (200 / 0,95 = 210,53 → 211) = 422 · noche 2 × (40 / 0,95 = 42,11 → 43) = 86 · asistencia 16 / 0,8 = 20 → / 0,95 = 21,05 → 22 · total 530.
      const clicUna = (tag, t, nth = 0) => evalJs(`(() => { const l = [...document.querySelectorAll(${JSON.stringify(tag)})].filter((x) => x.innerText.trim().startsWith(${JSON.stringify(t)}) && x.getClientRects().length > 0); const e = l[${nth}]; if (!e) return false; e.click(); return true; })()`);
      const clicT = async (tag, t, nth = 0) => { const t0 = Date.now(); while (Date.now() - t0 < 12_000) { if (await clicUna(tag, t, nth)) return true; await espera(300); } return false; };
      const setPorId = (id, v) => evalJs(`(() => { ${JS_SET} const el = document.getElementById(${JSON.stringify(id)}); if (!el) return false; setV(el, ${JSON.stringify(String(v))}); return true; })()`);
      const esperarCond = async (js, ms = 25_000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await evalJs(js)) return true; await espera(300); } return false; };
      const feeGeneral = () => evalJs("(() => { const l = [...document.querySelectorAll('label')].find((x) => x.textContent.trim() === 'Fee bancario %'); return l?.parentElement?.querySelector('input')?.value ?? null; })()");
      const ponerFeeGeneral = (v) => evalJs(`(() => { ${JS_SET} const l = [...document.querySelectorAll('label')].find((x) => x.textContent.trim() === 'Fee bancario %'); const el = l?.parentElement?.querySelector('input'); if (!el) return false; setV(el, ${JSON.stringify(String(v))}); return true; })()`);
      const calcular = async () => {
        await clicT("button", "Calculadora de precio"); await espera(400);
        await escribirFechaPorEtiqueta("Fecha de entrada", "10/03/2027"); await setPorId("vp-doble-46161", 1); await setPorId("vp-noches-46161", 1);
        await clicT("button", "Calcular vista previa"); await esperarCond("!!document.querySelector('[data-testid=vp-desglose]')");
        return (await evalJs("document.body.innerText")).replace(/\s+/g, " ");
      };
      const abrirHoteles = async () => { await abrir("/dashboard/producto/programas/46161"); await clicT("button", "Hoteles y vigencias"); await espera(800); };
      for (const a of ANCHOS) { await fijarAncho(a); }
      await fijarAncho(ANCHOS[0]);
      console.log("\n### Editor · fee GUARDADO 3 %: General y calculadora");
      await abrir("/dashboard/producto/programas/46161"); await espera(1000);
      ok((await feeGeneral()) === "3", `General muestra el fee guardado: 3 (${await feeGeneral()})`);
      await abrirHoteles();
      let t = await calcular();
      ok(/Fee bancario:\s*3%/.test(t), "la calculadora muestra el MISMO fee: 3 %");
      ok(/Total PVP\s*USD\s*519/.test(t.replace(/\$/g, "")) || /Total PVP[^0-9]*519/.test(t), "total de la calculadora = 519 (414 base + 84 noche + 21 asistencia)");
      ok(/Asistencia médica\s*USD\s*\$?\s*21/.test(t) || /venta[^0-9]*21/.test(t), "la calculadora incluye la VENTA de la asistencia: 21");
      const des = (await evalJs("document.querySelector('[data-testid=vp-desglose]')?.innerText ?? ''")).replace(/\s+/g, " ");
      ok(/Total.*519/.test(des) && !/NO concilia/.test(des), `desglose conciliado con el total 519 (${des.slice(0, 260)})`);
      ok(des.includes("14,85") && des.includes("3,15") && des.includes("0,62") && des.includes("0,38"), "el desglose muestra CENTAVOS y suma exacta: 480 + 14,85 + 3,15 = 498 · asistencia 16 + 4 (MK) + 0,62 (fee) + 0,38 (redondeo) = 21");
      await captura("editor_pvp_fee3_calculadora", ANCHOS[0]);
      console.log("\n### Editor · cambiar el fee a 5 % en General, GUARDAR y calcular SIN recargar, y después recargando");
      await abrir("/dashboard/producto/programas/46161"); await espera(1000);
      ok(await ponerFeeGeneral(5), "se escribe 5 en «Fee bancario %»"); await espera(300);
      ok(await clicT("button", "Guardar cabecera"), "se pulsa «Guardar cabecera»"); await espera(2500);
      ok(Math.abs(Number(sql("select pct_fee_tarjeta from public.programas where id = 46161")) - 0.05) < 1e-9, `guardado en la base: pct_fee_tarjeta = ${sql("select pct_fee_tarjeta from public.programas where id = 46161")}`);
      await clicT("button", "Hoteles y vigencias"); await espera(800);
      t = await calcular();
      ok(/Fee bancario:\s*5%/.test(t), "SIN recargar, la calculadora ya usa el fee guardado: 5 %");
      ok(/Total PVP[^0-9]*530/.test(t), "total con fee 5 % = 530 (422 + 86 + 22)");
      await abrirHoteles();
      t = await calcular();
      ok(/Fee bancario:\s*5%/.test(t) && /Total PVP[^0-9]*530/.test(t), "tras RECARGAR: mismo fee 5 % y mismo total 530");
      await abrir("/dashboard/producto/programas/46161"); await espera(1000);
      ok((await feeGeneral()) === "5", `tras recargar, General muestra 5 (${await feeGeneral()})`);
      await captura("editor_pvp_fee5_tras_guardar", ANCHOS[0]);
      // La RESERVA usa el mismo valor guardado: 2 adultos, 1 noche adicional → 530.
      console.log("\n### Reserva con el fee 5 % guardado: debe cobrar 530");
      await preparar({ prog: 46161, hotel: true, extra: 1, sinNino: true, usd: true, servicios: [] }, "461615");
      const pant = (await texto()).replace(/\s+/g, " ");
      ok(/USD\s*\$?\s*530/.test(pant), "la pantalla de reserva muestra el total 530 con el fee guardado");
      sql("update public.programas set pct_fee_tarjeta = 0.03 where id = 46161");
    }
    if (MODO === "editores") {
      // ── RONDA 6 · EDITORES EN EL NAVEGADOR: programa NUEVO y EXISTENTE en las TRES estructuras (categoría, salida, hotel + vigencia): elegir «Precio de venta del proveedor»,
      //    cargar precios, guardar, REABRIR (recarga completa), vista previa, y luego una RESERVA REAL del programa guardado con lo persistido verificado.
      // Los clics esperan (hasta 12 s) a que el control exista: la pantalla puede seguir cargando tras el evento «load».
      const clicUna = (tag, t, nth = 0) => evalJs(`(() => { const l = [...document.querySelectorAll(${JSON.stringify(tag)})].filter((x) => x.innerText.trim().startsWith(${JSON.stringify(t)}) && x.getClientRects().length > 0); const e = l[${nth}]; if (!e) return false; e.click(); return true; })()`);
      const clicT = async (tag, t, nth = 0) => { const t0 = Date.now(); while (Date.now() - t0 < 12_000) { if (await clicUna(tag, t, nth)) return true; await espera(300); } return false; };
      const clicAriaUna = (aria) => evalJs(`(() => { const e = document.querySelector('[aria-label=${JSON.stringify(aria)}]'); if (!e || e.getClientRects().length === 0) return false; e.click(); return true; })()`);
      const clicAria = async (aria) => { const t0 = Date.now(); while (Date.now() - t0 < 12_000) { if (await clicAriaUna(aria)) return true; await espera(300); } return false; };
      // Diálogo VISIBLE (un diálogo cerrado puede seguir en el DOM): el de arriba.
      const JS_DLG = "[...document.querySelectorAll('[role=dialog]')].filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden')";
      const clicDlg = (t) => evalJs(`(() => { const d = ${JS_DLG}.pop(); const b = d && [...d.querySelectorAll('button')].find((x) => x.innerText.trim() === ${JSON.stringify(t)}); if (!b) return false; b.click(); return true; })()`);
      const textoDlg = () => evalJs(`${JS_DLG}.map((e) => e.innerText).join(' ')`);
      const selAria = (aria, txt) => evalJs(`(() => { ${JS_SET} const el = document.querySelector('select[aria-label=${JSON.stringify(aria)}]'); if (!el) return false; const o = [...el.options].find((x) => x.text.includes(${JSON.stringify(txt)})); if (!o) return false; setV(el, o.value); return true; })()`);
      const selEtiqueta = (etiqueta, valor, exacta = false) => evalJs(`(() => { ${JS_SET} const l = [...document.querySelectorAll('label')].find((x) => ${exacta ? `x.innerText.trim() === ${JSON.stringify(etiqueta)}` : `x.innerText.trim().startsWith(${JSON.stringify(etiqueta)})`}); const el = l && l.parentElement.querySelector('select'); if (!el) return false; const o = [...el.options].find((x) => x.value === ${JSON.stringify(valor)}) ?? [...el.options].find((x) => x.text.includes(${JSON.stringify(valor)})); if (!o) return false; setV(el, o.value); return true; })()`);
      const inpEtiqueta = (etiqueta, valor) => evalJs(`(() => { ${JS_SET} const l = [...document.querySelectorAll('label')].find((x) => x.innerText.trim().startsWith(${JSON.stringify(etiqueta)})); const el = l && l.parentElement.querySelector('input'); if (!el) return false; setV(el, ${JSON.stringify(String(valor))}); return true; })()`);
      // Campos del editor de categorías/salidas que no traen aria-label: el control que sigue a un rótulo corto.
      const selSig = (rotulo, valor) => evalJs(`(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.children.length === 0 && x.innerText.trim() === ${JSON.stringify(rotulo)}); const el = d && d.parentElement.querySelector('select'); if (!el) return false; const o = [...el.options].find((x) => x.value === ${JSON.stringify(valor)}) ?? [...el.options].find((x) => x.text.includes(${JSON.stringify(valor)})); if (!o) return false; setV(el, o.value); return true; })()`);
      const inpSig = (rotulo, valor) => evalJs(`(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.children.length === 0 && x.innerText.trim().startsWith(${JSON.stringify(rotulo)})); const el = d && d.parentElement.querySelector('input'); if (!el) return false; setV(el, ${JSON.stringify(String(valor))}); return true; })()`);
      const setEn = (aria, idx, v) => evalJs(`(() => { ${JS_SET} const c = document.querySelector('[aria-label=${JSON.stringify(aria)}]'); const els = c ? [...c.querySelectorAll('input[inputmode=decimal]')] : []; const el = els[${idx}]; if (!el) return false; setV(el, ${JSON.stringify(String(v))}); return true; })()`);
      const valEn = (aria, idx) => evalJs(`(() => { const c = document.querySelector('[aria-label=${JSON.stringify(aria)}]'); const els = c ? [...c.querySelectorAll('input[inputmode=decimal]')] : []; return els[${idx}]?.value ?? null; })()`);
      const setPorId = (id, v) => evalJs(`(() => { ${JS_SET} const el = document.getElementById(${JSON.stringify(id)}); if (!el) return false; setV(el, ${JSON.stringify(String(v))}); return true; })()`);
      const esperarCond = async (js, ms = 25_000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await evalJs(js)) return true; await espera(300); } return false; };
      const sinDialogo = () => esperarCond("![...document.querySelectorAll('[role=dialog]')].some((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden')");
      const num = (x) => Number(String(x ?? "").replace(/[^0-9.\-]/g, ""));
      const vals = (q) => sql(q).split("|").map((x) => (x === "" ? null : x));
      const NOM = "Hotel Sintético 461";
      // Entradas numéricas de la grilla de la matriz de categoría (por el rótulo de cada acomodación dentro de la tarjeta).
      const precioCat = (rotulo, v) => evalJs(`(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.children.length >= 2 && x.children[0].innerText.trim() === ${JSON.stringify(rotulo)} && x.querySelector('input[type=number]')); const el = d && d.querySelector('input[type=number]'); if (!el) return false; setV(el, ${JSON.stringify(String(v))}); return true; })()`);
      const inputPorLabelAria = (aria, v) => evalJs(`(() => { ${JS_SET} const el = document.querySelector('input[aria-label=${JSON.stringify(aria)}]'); if (!el) return false; setV(el, ${JSON.stringify(String(v))}); return true; })()`);
      const B1 = `Vigencia base 1 de ${NOM}`, N1 = `Vigencia de noche adicional 1 de ${NOM}`;
      const esperarContrato = async () => {
        const t1 = Date.now(); while (Date.now() - t1 < 45_000 && !(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) await espera(400);
        if (!(await evalJs("location.pathname")).startsWith("/dashboard/contratos/")) console.log("  (la reserva no llegó al contrato) mensaje: " + ((await evalJs("[...document.querySelectorAll('p.text-red-600,p.text-amber-700,[role=alert]')].map((e) => e.innerText).join(' / ')")) || "(sin mensaje)") + "\n  pantalla: " + (await texto()).replace(/\s+/g, " ").slice(0, 600));
        return decodeURIComponent((await evalJs("location.pathname")).split("/").pop());
      };
      const persistido = (numero) => vals(`select precio_venta||'|'||coalesce(comision_b2b,0)||'|'||(select base_comision from public.aliados_b2b where numero_contrato = '${numero}') from public.ventas where numero_contrato = '${numero}'`);

      console.log("\n### Inicio de sesión (operaciones) para el editor");
      ok((await iniciarSesionPorFormulario(CUENTAS[0], "Prueba461!")).startsWith("/dashboard"), "operaciones.461 entra por la pantalla");

      // ═════════ HOTEL + VIGENCIA · programa EXISTENTE (46124, neto de siempre) ═════════
      console.log("\n### H-EXISTENTE · programa 46124 por hotel y vigencia: neto → precio de venta del proveedor");
      await abrir("/dashboard/producto/programas/46124");
      ok(await clicT("button", "Hoteles y vigencias"), "pestaña «Hoteles y vigencias»"); await espera(800);
      ok(!(await evalJs("!!document.querySelector('[data-testid=regla-pvp-hotel]')")), "en neto (de siempre) no hay regla de precio de venta");
      ok(await selAria("Precio que da el proveedor", "Precio de venta"), "se elige «Precio de venta del proveedor»"); await espera(400);
      ok(await evalJs("!!document.querySelector('[data-testid=regla-pvp-hotel]')"), "aparece la regla comisionable");
      await inputPorLabelAria("Valor de la regla", 20); await inputPorLabelAria("% comisión del proveedor", 10); await espera(300);
      await clicAria(`Editar ${NOM}`); await espera(900);
      ok((await textoDlg()).includes("precio de venta del proveedor"), "el diálogo habla de precio de venta del proveedor (no de neto)");
      ok((await valEn(B1, 1)) === "", "los precios de venta nacen vacíos (los netos guardados no se reinterpretan)");
      await setEn(B1, 1, 1000000); await setEn(B1, 4, 500000); await setEn(N1, 1, 120000); await setEn(N1, 4, 60000); await espera(500);
      const tB = await evalJs(`document.querySelector('[aria-label=${JSON.stringify(B1)}]')?.innerText ?? ''`);
      ok(/PVP \$\s*1\.000\.000 · A pagar \$\s*920\.000/.test(tB), `desglose en vivo del precio base: PVP = lo ingresado, a pagar 920.000 (${tB.replace(/\s+/g, " ").slice(-90)})`);
      await captura("editor_hotel_existente_dialogo", ANCHOS[0]);
      await clicDlg("Guardar"); ok(await sinDialogo(), "guardar cierra el diálogo");
      const m1 = vals("select modo_precio_matriz||'|'||regla_comisionable||'|'||regla_comisionable_modo||'|'||regla_comisionable_valor||'|'||regla_comisionable_pct_comision from public.programas where id = 46124");
      ok(m1[0] === "pvp_proveedor" && m1[1] === "false" && m1[2] === "pct" && num(m1[3]) === 20 && num(m1[4]) === 10, `programa guardado: modalidad pvp_proveedor, regla pct 20, comisión 10 % (${m1.join(" · ")})`);
      const h1 = vals("select coalesce(pvp_proveedor_doble::text,'')||'|'||coalesce(pvp_proveedor_nino::text,'')||'|'||coalesce(neto_doble::text,'') from public.programa_hotel_precios where hotel_id = 46124");
      ok(num(h1[0]) === 1000000 && num(h1[1]) === 500000 && num(h1[2]) === 600000, `estancia: precio de venta guardado Y el NETO de siempre CONSERVADO (${h1.join(" · ")})`);
      const n1 = vals("select coalesce(pvp_proveedor_doble::text,'')||'|'||coalesce(pvp_proveedor_nino::text,'')||'|'||coalesce(neto_doble::text,'') from public.programa_hotel_noches where hotel_id = 46124");
      ok(num(n1[0]) === 120000 && num(n1[1]) === 60000 && num(n1[2]) === 100000, `noche adicional: precio de venta guardado Y el neto CONSERVADO (${n1.join(" · ")})`);
      // Vista previa (calculadora de solo lectura) con lo guardado.
      await clicT("button", "Calculadora de precio"); await espera(500);
      await escribirFechaPorEtiqueta("Fecha de entrada", "10/03/2027"); await setPorId("vp-doble-46124", 1); await setPorId("vp-ninos-46124", 1); await setPorId("vp-noches-46124", 2);
      await clicT("button", "Calcular vista previa"); await esperarCond("!!document.querySelector('[data-testid=vp-proveedor]')");
      const vp = (await evalJs("document.querySelector('[data-testid=vp-proveedor]')?.innerText ?? ''")).replace(/\s+/g, " ");
      ok(/no comisionable: \$\s*620\.000/i.test(vp) && /Base comisionable: \$\s*2\.480\.000/i.test(vp) && /Comisión del proveedor \(10%\): \$\s*248\.000/.test(vp) && /A pagar al proveedor: \$\s*2\.852\.000/.test(vp), `vista previa de la estancia con 2 noches: ${vp}`);
      await captura("editor_hotel_existente_vista_previa", ANCHOS[0]);
      // REABRIR (recarga completa).
      await abrir("/dashboard/producto/programas/46124"); await clicT("button", "Hoteles y vigencias"); await espera(800);
      ok((await evalJs("document.querySelector('select[aria-label=\"Precio que da el proveedor\"]')?.value")) === "pvp_proveedor", "al reabrir la modalidad sigue en «Precio de venta del proveedor»");
      ok((await evalJs("document.querySelector('input[aria-label=\"% comisión del proveedor\"]')?.value")) === "10" && (await evalJs("document.querySelector('input[aria-label=\"Valor de la regla\"]')?.value")) === "20", "la regla guardada vuelve a su sitio (20 / 10 %)");
      await clicAria(`Editar ${NOM}`); await espera(900);
      ok((await valEn(B1, 1)) === "1000000" && (await valEn(B1, 4)) === "500000" && (await valEn(N1, 1)) === "120000" && (await valEn(N1, 4)) === "60000", "reabierto: se leen los precios de venta guardados (estancia y noche)");
      await clicDlg("Cancelar"); await sinDialogo();
      // ═══ CICLO NETO → precio de venta → NETO → precio de venta: AMBOS juegos (estancia y noche) se conservan tras recargar ═══
      const ambosOk = (r, modo, nd, nn, pd, pn, nnd, nnn, npd, npn) => r[0] === modo && [nd, nn, pd, pn, nnd, nnn, npd, npn].every((v, i) => num(r[i + 1]) === v);
      const ambos46124 = () => vals(`select p.modo_precio_matriz||'|'||coalesce(h.neto_doble::text,'')||'|'||coalesce(h.neto_nino::text,'')||'|'||coalesce(h.pvp_proveedor_doble::text,'')||'|'||coalesce(h.pvp_proveedor_nino::text,'')||'|'||coalesce(n.neto_doble::text,'')||'|'||coalesce(n.neto_nino::text,'')||'|'||coalesce(n.pvp_proveedor_doble::text,'')||'|'||coalesce(n.pvp_proveedor_nino::text,'') from public.programas p join public.programa_hoteles ph on ph.programa_id = p.id join public.programa_hotel_precios h on h.hotel_id = ph.id join public.programa_hotel_noches n on n.hotel_id = ph.id where p.id = 46124 and h.desde = date '2027-03-01' and n.desde = date '2027-03-01'`);
      ok(ambosOk(ambos46124(), "pvp_proveedor", 600000, 300000, 1000000, 500000, 100000, 50000, 120000, 60000), `NETO → precio de venta: estancia y noche conservan AMBOS juegos (${ambos46124().join(" · ")})`);
      ok(await selAria("Precio que da el proveedor", "Neto del proveedor"), "se vuelve a «Neto del proveedor»"); await espera(400);
      await clicAria(`Editar ${NOM}`); await espera(900);
      ok((await valEn(B1, 1)) === "600000" && (await valEn(B1, 4)) === "300000" && (await valEn(N1, 1)) === "100000" && (await valEn(N1, 4)) === "50000", "tras RECARGAR, los NETOS originales siguen ahí (guardar en precio de venta no los borró)");
      const tNeto = (await evalJs(`document.querySelector('[aria-label=${JSON.stringify(B1)}]')?.innerText ?? ''`)).replace(/\s+/g, " ");
      ok(/PVP \$\s*750\.000/.test(tNeto), `en neto el PVP sale con el markup del programa (750.000 = 600.000 / 0,8), como siempre (${tNeto.slice(-80)})`);
      await clicDlg("Guardar"); ok(await sinDialogo(), "guardar en neto cierra el diálogo");
      ok(ambosOk(ambos46124(), "neto", 600000, 300000, 1000000, 500000, 100000, 50000, 120000, 60000), `precio de venta → NETO: los precios de venta siguen guardados (${ambos46124().join(" · ")})`);
      await captura("editor_hotel_existente_vuelta_a_neto", ANCHOS[0]);
      await abrir("/dashboard/producto/programas/46124"); await clicT("button", "Hoteles y vigencias"); await espera(800);
      ok((await evalJs("document.querySelector('select[aria-label=\"Precio que da el proveedor\"]')?.value")) === "neto", "tras recargar la modalidad guardada es «Neto»");
      ok(await selAria("Precio que da el proveedor", "Precio de venta"), "se vuelve a «Precio de venta del proveedor»"); await espera(400);
      await clicAria(`Editar ${NOM}`); await espera(900);
      ok((await valEn(B1, 1)) === "1000000" && (await valEn(B1, 4)) === "500000" && (await valEn(N1, 1)) === "120000" && (await valEn(N1, 4)) === "60000", "NETO → precio de venta (otra vez): los precios de venta de la estancia y de la noche siguen ahí");
      await clicDlg("Guardar"); ok(await sinDialogo(), "guardar de nuevo en precio de venta");
      ok(ambosOk(ambos46124(), "pvp_proveedor", 600000, 300000, 1000000, 500000, 100000, 50000, 120000, 60000), `ciclo completo: ambos juegos íntegros (${ambos46124().join(" · ")})`);

      // ═══ REVERSO: programa 46122 que NACIÓ en precio de venta → NETO → precio de venta ═══
      console.log("\n### H-REVERSO · programa 46122 (precio de venta primero): venta → NETO → venta");
      await abrir("/dashboard/producto/programas/46122"); ok(await clicT("button", "Hoteles y vigencias"), "pestaña «Hoteles y vigencias»"); await espera(800);
      ok((await evalJs("document.querySelector('select[aria-label=\"Precio que da el proveedor\"]')?.value")) === "pvp_proveedor", "el programa 46122 está en precio de venta");
      ok(await selAria("Precio que da el proveedor", "Neto del proveedor"), "se cambia a «Neto del proveedor»"); await espera(400);
      await clicAria(`Editar ${NOM}`); await espera(900);
      ok((await valEn(B1, 1)) === "" && (await valEn(N1, 1)) === "", "en neto los campos de neto parten vacíos (nunca se reinterpretan los precios de venta como netos)");
      await setEn(B1, 1, 600000); await setEn(B1, 4, 300000); await setEn(N1, 1, 90000); await setEn(N1, 4, 45000);
      const B2 = `Vigencia base 2 de ${NOM}`, N2 = `Vigencia de noche adicional 2 de ${NOM}`;
      // sin netos en la 2.ª vigencia (abril) NO se puede guardar en NETO: falla cerrado y el diálogo sigue abierto (comportamiento esperado, se comprueba)
      await clicDlg("Guardar"); await espera(1500);
      ok(!(await sinDialogo()), "guardar en NETO con la vigencia de abril SIN netos NO se permite (el diálogo sigue abierto)");
      await setEn(B2, 1, 700000); await setEn(B2, 4, 350000); await setEn(N2, 1, 95000); await setEn(N2, 4, 47500); await espera(400);
      await clicDlg("Guardar"); ok(await sinDialogo(), "guardar en neto cierra el diálogo (con netos en las dos vigencias)");
      const rev = () => vals(`select p.modo_precio_matriz||'|'||coalesce(h.neto_doble::text,'')||'|'||coalesce(h.neto_nino::text,'')||'|'||coalesce(h.pvp_proveedor_doble::text,'')||'|'||coalesce(h.pvp_proveedor_nino::text,'')||'|'||coalesce(n.neto_doble::text,'')||'|'||coalesce(n.neto_nino::text,'')||'|'||coalesce(n.pvp_proveedor_doble::text,'')||'|'||coalesce(n.pvp_proveedor_nino::text,'') from public.programas p join public.programa_hoteles ph on ph.programa_id = p.id join public.programa_hotel_precios h on h.hotel_id = ph.id join public.programa_hotel_noches n on n.hotel_id = ph.id where p.id = 46122 and h.desde = date '2027-03-01' and n.desde = date '2027-03-01'`);
      ok(ambosOk(rev(), "neto", 600000, 300000, 1000000, 500000, 90000, 45000, 100000, 50000), `precio de venta → NETO: los precios de venta de la estancia y de la noche se conservan (${rev().join(" · ")})`);
      await abrir("/dashboard/producto/programas/46122"); await clicT("button", "Hoteles y vigencias"); await espera(800);
      ok(await selAria("Precio que da el proveedor", "Precio de venta"), "se vuelve a «Precio de venta del proveedor»"); await espera(400);
      await clicAria(`Editar ${NOM}`); await espera(900);
      ok((await valEn(B1, 1)) === "1000000" && (await valEn(N1, 1)) === "100000" && (await valEn(N1, 4)) === "50000", "NETO → precio de venta: los precios de venta originales siguen ahí tras recargar");
      await clicDlg("Guardar"); ok(await sinDialogo(), "guardar de nuevo en precio de venta");
      ok(ambosOk(rev(), "pvp_proveedor", 600000, 300000, 1000000, 500000, 90000, 45000, 100000, 50000), `reverso completo: ambos juegos íntegros (${rev().join(" · ")})`);
      {
        const antes = Number(sql("select count(*) from public.ventas"));
        await preparar({ prog: 46122, hotel: true, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", extra: 2 }, "468");
        await clicBoton("Generar reserva");
        const numero = await esperarContrato();
        ok(Number(sql("select count(*) from public.ventas")) === antes + 1, `reserva sobre 46122 después de los ciclos: se creó UN contrato (${numero})`);
        const v = persistido(numero);
        ok(num(v[0]) === 2880000 && num(v[1]) === 120000 && num(v[2]) === 2400000, `los cálculos no cambiaron tras los ciclos: NETO 2.880.000 · comisión 120.000 · base 2.400.000 (${v.join(" · ")})`);
      }


      // ═════════ SALIDA · programa EXISTENTE (46121, neto histórico con tarifa comisionable) ═════════
      console.log("\n### S-EXISTENTE · programa 46121 por salida: neto histórico → precio de venta del proveedor");
      await abrir("/dashboard/producto/programas/46121");
      ok(await clicT("button", "Salidas y precios"), "pestaña «Salidas y precios»"); await espera(800);
      ok(await selAria("Precio que da el proveedor", "Precio de venta"), "se elige «Precio de venta del proveedor»"); await espera(400);
      ok(await evalJs("!!document.querySelector('[data-testid=regla-pvp-salidas]')"), "aparece la regla");
      await inputPorLabelAria("Valor de la regla", 20); await inputPorLabelAria("% comisión del proveedor", 10);
      await inputPorLabelAria("Precio de venta Doble", 1000000); await inputPorLabelAria("Precio de venta Niño", 500000); await espera(500);
      const tS = await evalJs("[...document.querySelectorAll('[data-testid=desglose-pvp-salida]')].map((e) => e.innerText.replace(/\\s+/g, ' ')).join(' | ')");
      ok(/No comisionable \$\s*200\.000 · Base \$\s*800\.000 · Com\. proveedor \$\s*80\.000 · A pagar \$\s*920\.000/.test(tS), `desglose en vivo de la Doble: ${tS.slice(0, 140)}`);
      await clicT("button", "Guardar"); await espera(6000);
      const s1 = vals("select p.modo_precio_matriz||'|'||p.regla_comisionable||'|'||coalesce(s.pvp_proveedor_doble::text,'')||'|'||coalesce(s.pvp_proveedor_nino::text,'')||'|'||coalesce(s.neto_doble::text,'')||'|'||coalesce(s.tarifa_doble::text,'')||'|'||coalesce(s.neto_nino::text,'')||'|'||coalesce(s.impuesto_doble::text,'') from public.programas p join public.programa_salidas s on s.programa_id = p.id where p.id = 46121");
      ok(s1[0] === "pvp_proveedor" && s1[1] === "false" && num(s1[2]) === 1000000 && num(s1[3]) === 500000 && num(s1[4]) === 920000 && num(s1[5]) === 1000000 && num(s1[6]) === 400000, `salida: precio de venta guardado Y el neto, la tarifa del proveedor y el neto del niño CONSERVADOS; la casilla histórica queda apagada (${s1.join(" · ")})`);
      await abrir("/dashboard/producto/programas/46121"); await clicT("button", "Salidas y precios"); await espera(800);
      ok((await evalJs("document.querySelector('select[aria-label=\"Precio que da el proveedor\"]')?.value")) === "pvp_proveedor", "al reabrir: modalidad precio de venta");
      ok((await evalJs("document.querySelector('input[aria-label=\"Precio de venta Doble\"]')?.value")) === "1000000" && (await evalJs("document.querySelector('input[aria-label=\"Precio de venta Niño\"]')?.value")) === "500000", "al reabrir: precios de venta guardados");
      await captura("editor_salida_existente_reabierto", ANCHOS[0]);
      // CICLO: precio de venta → NETO → precio de venta con la salida ya guardada; ambos juegos se conservan.
      const salidaAmbos = () => vals("select p.modo_precio_matriz||'|'||coalesce(s.neto_doble::text,'')||'|'||coalesce(s.tarifa_doble::text,'')||'|'||coalesce(s.neto_nino::text,'')||'|'||coalesce(s.pvp_proveedor_doble::text,'')||'|'||coalesce(s.pvp_proveedor_nino::text,'') from public.programas p join public.programa_salidas s on s.programa_id = p.id where p.id = 46121");
      ok(await selAria("Precio que da el proveedor", "Neto del proveedor"), "se vuelve a «Neto del proveedor»"); await espera(500);
      const netoVisible = await evalJs("(() => { const d = [...document.querySelectorAll('div.w-32')].find((x) => (x.firstElementChild?.innerText ?? '').trim() === 'Doble'); return d ? [...d.querySelectorAll('input')].map((i) => i.value).join(',') : null; })()");
      ok(String(netoVisible).split(",").includes("920000"), `en neto reaparece el NETO guardado de la salida en la celda Doble (${netoVisible})`);
      await clicT("button", "Guardar"); await espera(6000);
      const sa = salidaAmbos();
      ok(sa[0] === "neto" && num(sa[1]) === 920000 && num(sa[2]) === 1000000 && num(sa[3]) === 400000 && num(sa[4]) === 1000000 && num(sa[5]) === 500000, `precio de venta → NETO: los precios de venta siguen guardados (${sa.join(" · ")})`);
      await abrir("/dashboard/producto/programas/46121"); await clicT("button", "Salidas y precios"); await espera(800);
      ok(await selAria("Precio que da el proveedor", "Precio de venta"), "se vuelve a «Precio de venta del proveedor»"); await espera(500);
      ok((await evalJs("document.querySelector('input[aria-label=\"Precio de venta Doble\"]')?.value")) === "1000000" && (await evalJs("document.querySelector('input[aria-label=\"Precio de venta Niño\"]')?.value")) === "500000", "NETO → precio de venta: los precios de venta originales siguen ahí tras recargar");
      await clicT("button", "Guardar"); await espera(6000);
      const sb2 = salidaAmbos();
      ok(sb2[0] === "pvp_proveedor" && num(sb2[1]) === 920000 && num(sb2[2]) === 1000000 && num(sb2[3]) === 400000 && num(sb2[4]) === 1000000 && num(sb2[5]) === 500000, `ciclo completo de la salida: ambos juegos íntegros (${sb2.join(" · ")})`);
      {
        console.log("\n### Reserva real sobre 46121 recién editado (precio de venta · freelance · PVP)");
        const antes = Number(sql("select count(*) from public.ventas"));
        await preparar({ prog: 46121, aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP" }, "471");
        await clicBoton("Generar reserva");
        const numero = await esperarContrato();
        ok(Number(sql("select count(*) from public.ventas")) === antes + 1, `se creó UN contrato (${numero})`);
        const v = persistido(numero);
        ok(num(v[0]) === 2500000 && num(v[1]) === 100000 && num(v[2]) === 2000000, `persistido: PVP 2.500.000 · comisión B2B 100.000 · base 2.000.000 (${v.join(" · ")})`);
      }

      // ═════════ CATEGORÍA · programa EXISTENTE (46126, neto de siempre) ═════════
      console.log("\n### C-EXISTENTE · programa 46126 por categoría: neto → precio de venta del proveedor");
      await abrir("/dashboard/producto/programas/46126");
      ok(await clicT("button", "Hoteles y precios"), "pestaña «Hoteles y precios»"); await espera(800);
      ok(await selSig("Modalidad de matriz", "Precio de venta"), "se elige «Precio de venta del proveedor»"); await espera(400);
      ok(await selSig("Base comisionable", "pct"), "base comisionable: tarifa − %"); await espera(200);
      await inpSig("% a restar", 20); await inpSig("% de comisión sobre esa base", 10);
      ok(await precioCat("Doble", 1000000), "precio de venta Doble"); ok(await precioCat("Niño", 500000), "precio de venta Niño"); await espera(400);
      await clicT("button", "Guardar"); await espera(6000);
      const c1 = vals("select p.modo_precio_matriz||'|'||coalesce(p.regla_comisionable_pct_comision::text,'')||'|'||coalesce((select pr.pvp_proveedor::text from public.programa_precios pr join public.programa_categorias c on c.id = pr.categoria_id where c.programa_id = 46126 and pr.acomodacion = 'doble'),'')||'|'||coalesce((select pr.neto::text from public.programa_precios pr join public.programa_categorias c on c.id = pr.categoria_id where c.programa_id = 46126 and pr.acomodacion = 'doble'),'') from public.programas p where p.id = 46126");
      ok(c1[0] === "pvp_proveedor" && num(c1[1]) === 10 && num(c1[2]) === 1000000 && num(c1[3]) === 800000, `categoría: precio de venta guardado Y el NETO de la categoría CONSERVADO (${c1.join(" · ")})`);
      await abrir("/dashboard/producto/programas/46126"); await clicT("button", "Hoteles y precios"); await espera(800);
      ok((await evalJs("[...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'pvp_proveedor'))?.value")) === "pvp_proveedor", "al reabrir: modalidad precio de venta");
      await captura("editor_categoria_existente_reabierto", ANCHOS[0]);
      // CICLO: precio de venta → NETO → precio de venta con la categoría ya guardada.
      const catAmbos = () => vals("select p.modo_precio_matriz||'|'||coalesce((select pr.neto::text from public.programa_precios pr join public.programa_categorias c on c.id = pr.categoria_id where c.programa_id = 46126 and pr.acomodacion = 'doble'),'')||'|'||coalesce((select pr.pvp_proveedor::text from public.programa_precios pr join public.programa_categorias c on c.id = pr.categoria_id where c.programa_id = 46126 and pr.acomodacion = 'doble'),'')||'|'||coalesce((select pr.neto::text from public.programa_precios pr join public.programa_categorias c on c.id = pr.categoria_id where c.programa_id = 46126 and pr.acomodacion = 'nino'),'')||'|'||coalesce((select pr.pvp_proveedor::text from public.programa_precios pr join public.programa_categorias c on c.id = pr.categoria_id where c.programa_id = 46126 and pr.acomodacion = 'nino'),'') from public.programas p where p.id = 46126");
      ok(await selSig("Modalidad de matriz", "Neto del proveedor"), "se vuelve a «Neto del proveedor»"); await espera(500);
      const catNeto = await evalJs("(() => { const d = [...document.querySelectorAll('div')].find((x) => x.children.length >= 2 && x.children[0].innerText.trim() === 'Doble' && x.querySelector('input[type=number]')); return d?.querySelector('input[type=number]')?.value ?? null; })()");
      ok(catNeto === "800000", `en neto reaparece el NETO guardado de la categoría (${catNeto})`);
      await clicT("button", "Guardar"); await espera(6000);
      const ca = catAmbos();
      ok(ca[0] === "neto" && num(ca[1]) === 800000 && num(ca[2]) === 1000000 && num(ca[3]) === 400000 && num(ca[4]) === 500000, `precio de venta → NETO: los precios de venta siguen guardados (${ca.join(" · ")})`);
      await abrir("/dashboard/producto/programas/46126"); await clicT("button", "Hoteles y precios"); await espera(800);
      ok(await selSig("Modalidad de matriz", "Precio de venta"), "se vuelve a «Precio de venta del proveedor»"); await espera(500);
      const catPvp = await evalJs("(() => { const d = [...document.querySelectorAll('div')].find((x) => x.children.length >= 2 && x.children[0].innerText.trim() === 'Doble' && x.querySelector('input[type=number]')); return d?.querySelector('input[type=number]')?.value ?? null; })()");
      ok(catPvp === "1000000", `NETO → precio de venta: el precio de venta de la categoría sigue ahí tras recargar (${catPvp})`);
      await clicT("button", "Guardar"); await espera(6000);
      const cb = catAmbos();
      ok(cb[0] === "pvp_proveedor" && num(cb[1]) === 800000 && num(cb[2]) === 1000000 && num(cb[3]) === 400000 && num(cb[4]) === 500000, `ciclo completo de la categoría: ambos juegos íntegros (${cb.join(" · ")})`);
      {
        console.log("\n### Reserva real sobre 46126 recién editado (precio de venta · agencia · NETO)");
        const antes = Number(sql("select count(*) from public.ventas"));
        await preparar({ prog: 46126, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO" }, "472");
        await clicBoton("Generar reserva");
        const numero = await esperarContrato();
        ok(Number(sql("select count(*) from public.ventas")) === antes + 1, `se creó UN contrato (${numero})`);
        const v = persistido(numero);
        ok(num(v[0]) === 2400000 && num(v[1]) === 100000 && num(v[2]) === 2000000, `persistido: NETO 2.400.000 · comisión 100.000 · base 2.000.000 (${v.join(" · ")})`);
      }

      // ═════════ Programas NUEVOS (creación por la pantalla) en las tres estructuras ═════════
      async function crearPrograma(nombre, estructura) {
        await abrir("/dashboard/producto/programas/nuevo");
        await inpEtiqueta("Nombre del programa", nombre); await inpEtiqueta("Días", 4); await inpEtiqueta("Noches", 3);
        ok(await selEtiqueta("Moneda", "COP", true), "moneda COP");
        ok(await selEtiqueta("Estructura de precio", estructura, true), `estructura de precio: ${estructura}`);
        await selEtiqueta("Proveedor", "461", true);
        await inpEtiqueta("Markup proveedor %", 20); await inpEtiqueta("Participación B2B %", 50);
        await escribirFechaPorEtiqueta("Vigencia desde", "01/01/2027"); await escribirFechaPorEtiqueta("Vigencia hasta", "31/12/2027"); await espera(400);
        await clicT("button", "Crear y continuar");
        await esperarCond("/\\/dashboard\\/producto\\/programas\\/\\d+$/.test(location.pathname)", 30_000);
        const id = Number((await evalJs("location.pathname")).split("/").pop());
        ok(Number.isInteger(id) && id > 0, `programa «${nombre}» creado por la pantalla (id ${id})`);
        ok(sql(`select modo_precio from public.programas where id = ${id}`) === estructura, `el programa se creó con la estructura «${estructura}»`);
        // Itinerario 1..4 (lo exige la reserva; no es parte de este cambio): se carga como precondición.
        sql(`insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion) select ${id}, d, 'Día ' || d, 'dia', true, false, false, 'Itinerario sintético 461.' from generate_series(1, 4) d`);
        return id;
      }

      console.log("\n### H-NUEVO · programa por hotel y vigencia creado por la pantalla");
      const idH = await crearPrograma("[461] Nuevo HOTEL por la pantalla", "hotel");
      await abrir(`/dashboard/producto/programas/${idH}`); ok(await clicT("button", "Hoteles y vigencias"), "pestaña «Hoteles y vigencias»"); await espera(800);
      ok(await selAria("Precio que da el proveedor", "Precio de venta"), "se elige precio de venta del proveedor"); await espera(300);
      await inputPorLabelAria("Valor de la regla", 20); await inputPorLabelAria("% comisión del proveedor", 10);
      ok(await clicT("button", "Agregar hotel"), "Agregar hotel"); await espera(700);
      await setPorId("hotel-nombre", NOM); await setPorId("hotel-maxpax", 4); await setPorId("hotel-maxmen", 2);
      ok(await clicT("button", "Agregar vigencia de precio base"), "vigencia base"); await espera(400);
      await escribirFechaPorEtiqueta("Entrada desde", "01/03/2027"); await escribirFechaPorEtiqueta("Entrada hasta", "31/03/2027");
      await evalJs(`(() => { ${JS_SET} const c = document.querySelector('[aria-label=${JSON.stringify(B1)}]'); const s = c && c.querySelector('select'); if (!s) return false; setV(s, 'privado'); return true; })()`);
      await setEn(B1, 1, 1000000); await setEn(B1, 4, 500000);
      ok(await clicT("button", "Agregar tarifa de noche adicional"), "noche adicional"); await espera(400);
      await evalJs(`(() => { ${JS_SET} const c = document.querySelector('[aria-label=${JSON.stringify(N1)}]'); const ss = c ? [...c.querySelectorAll('select')] : []; if (ss.length < 2) return false; setV(ss[0], [...ss[0].options].find((o) => o.value)?.value ?? ''); setV(ss[1], 'persona'); return true; })()`);
      await setEn(N1, 1, 100000); await setEn(N1, 4, 50000); await espera(400);
      await clicDlg("Guardar"); ok(await sinDialogo(), "guardar cierra el diálogo");
      const hn = vals(`select p.modo_precio_matriz||'|'||p.regla_comisionable_pct_comision||'|'||(select pvp_proveedor_doble from public.programa_hotel_precios x join public.programa_hoteles h on h.id = x.hotel_id where h.programa_id = ${idH})||'|'||(select pvp_proveedor_doble from public.programa_hotel_noches x join public.programa_hoteles h on h.id = x.hotel_id where h.programa_id = ${idH}) from public.programas p where p.id = ${idH}`);
      ok(hn[0] === "pvp_proveedor" && num(hn[1]) === 10 && num(hn[2]) === 1000000 && num(hn[3]) === 100000, `programa NUEVO guardado: modalidad, % 10, base 1.000.000, noche 100.000 (${hn.join(" · ")})`);
      await abrir(`/dashboard/producto/programas/${idH}`); await clicT("button", "Hoteles y vigencias"); await espera(800);
      await clicAria(`Editar ${NOM}`); await espera(900);
      ok((await valEn(B1, 1)) === "1000000" && (await valEn(N1, 1)) === "100000", "reabierto: se leen los precios de venta guardados");
      await clicDlg("Cancelar"); await sinDialogo();
      {
        console.log(`\n### Reserva real sobre el programa NUEVO ${idH} (hotel · 2 noches · agencia · NETO)`);
        const antes = Number(sql("select count(*) from public.ventas"));
        await preparar({ prog: idH, hotel: true, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", extra: 2 }, "473");
        await clicBoton("Generar reserva");
        const numero = await esperarContrato();
        ok(Number(sql("select count(*) from public.ventas")) === antes + 1, `se creó UN contrato (${numero})`);
        const v = vals(`select precio_venta||'|'||coalesce(comision_b2b,0)||'|'||(select base_comision from public.aliados_b2b where numero_contrato = '${numero}')||'|'||(select noches_adicionales||':'||precio_noches from public.contrato_programa_estancia where numero_contrato = '${numero}') from public.ventas where numero_contrato = '${numero}'`);
        ok(num(v[0]) === 2880000 && num(v[1]) === 120000 && num(v[2]) === 2400000 && v[3].startsWith("2:") && num(v[3].split(":")[1]) === 500000, `persistido: NETO 2.880.000 · comisión 120.000 · base 2.400.000 · 2 noches por 500.000 (${v.join(" · ")})`);
      }

      console.log("\n### S-NUEVO · programa por salida creado por la pantalla");
      const idS = await crearPrograma("[461] Nuevo SALIDA por la pantalla", "salida");
      await abrir(`/dashboard/producto/programas/${idS}`); ok(await clicT("button", "Salidas y precios"), "pestaña «Salidas y precios»"); await espera(800);
      ok(await selAria("Precio que da el proveedor", "Precio de venta"), "se elige precio de venta del proveedor"); await espera(300);
      await inputPorLabelAria("Valor de la regla", 20); await inputPorLabelAria("% comisión del proveedor", 10);
      ok(await clicT("button", "+ Agregar salida"), "+ Agregar salida"); await espera(400);
      await evalJs(`(() => { ${JS_SET} const e = document.querySelector('input[placeholder^="Etiqueta"]'); if (!e) return false; setV(e, 'Salida marzo nueva'); const n = document.querySelector('input[placeholder="Noches"]'); setV(n, '3'); return true; })()`);
      await escribirFechaPorEtiqueta("Fecha desde", "15/03/2027"); await escribirFechaPorEtiqueta("Fecha hasta", "31/03/2027");
      await inputPorLabelAria("Precio de venta Doble", 1000000); await inputPorLabelAria("Precio de venta Niño", 500000); await espera(400);
      await clicT("button", "Guardar"); await espera(6000);
      const sn = vals(`select p.modo_precio_matriz||'|'||p.regla_comisionable_pct_comision||'|'||s.pvp_proveedor_doble||'|'||s.pvp_proveedor_nino||'|'||s.noches from public.programas p join public.programa_salidas s on s.programa_id = p.id where p.id = ${idS}`);
      ok(sn[0] === "pvp_proveedor" && num(sn[1]) === 10 && num(sn[2]) === 1000000 && num(sn[3]) === 500000 && num(sn[4]) === 3, `programa NUEVO guardado (${sn.join(" · ")})`);
      await abrir(`/dashboard/producto/programas/${idS}`); await clicT("button", "Salidas y precios"); await espera(800);
      ok((await evalJs("document.querySelector('input[aria-label=\"Precio de venta Doble\"]')?.value")) === "1000000", "reabierto: precio de venta guardado");
      {
        console.log(`\n### Reserva real sobre el programa NUEVO ${idS} (salida · agencia · NETO)`);
        const antes = Number(sql("select count(*) from public.ventas"));
        await preparar({ prog: idS, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO" }, "474");
        await clicBoton("Generar reserva");
        const numero = await esperarContrato();
        ok(Number(sql("select count(*) from public.ventas")) === antes + 1, `se creó UN contrato (${numero})`);
        const v = persistido(numero);
        ok(num(v[0]) === 2400000 && num(v[1]) === 100000 && num(v[2]) === 2000000, `persistido: NETO 2.400.000 · comisión 100.000 · base 2.000.000 (${v.join(" · ")})`);
      }

      console.log("\n### C-NUEVO · programa por categoría creado por la pantalla");
      const idC = await crearPrograma("[461] Nuevo CATEGORIA por la pantalla", "categoria");
      sql(`insert into public.programa_ciudades (programa_id, orden, nombre, noches) values (${idC}, 0, 'Cartagena', 3)`); // la Ruta es un paso previo, ajeno a este cambio
      await abrir(`/dashboard/producto/programas/${idC}`); ok(await clicT("button", "Hoteles y precios"), "pestaña «Hoteles y precios»"); await espera(800);
      ok(await selSig("Modalidad de matriz", "Precio de venta"), "se elige precio de venta del proveedor"); await espera(300);
      await selSig("Base comisionable", "pct"); await inpSig("% a restar", 20); await inpSig("% de comisión sobre esa base", 10);
      ok(await clicT("button", "+ Agregar categoría"), "+ Agregar categoría"); await espera(400);
      await evalJs(`(() => { ${JS_SET} const n = document.querySelector('input[placeholder^="Categoría 1"]'); if (n) setV(n, 'Estándar nueva'); const h = document.querySelector('input[placeholder="Hotel"]'); if (h) setV(h, 'Hotel Cat Nuevo'); return !!n && !!h; })()`);
      await precioCat("Doble", 1000000); await precioCat("Niño", 500000); await espera(400);
      await clicT("button", "Guardar"); await espera(6000);
      const cn = vals(`select p.modo_precio_matriz||'|'||p.regla_comisionable_pct_comision||'|'||(select pr.pvp_proveedor from public.programa_precios pr join public.programa_categorias c on c.id = pr.categoria_id where c.programa_id = ${idC} and pr.acomodacion = 'doble') from public.programas p where p.id = ${idC}`);
      ok(cn[0] === "pvp_proveedor" && num(cn[1]) === 10 && num(cn[2]) === 1000000, `programa NUEVO guardado (${cn.join(" · ")})`);
      await abrir(`/dashboard/producto/programas/${idC}`); await clicT("button", "Hoteles y precios"); await espera(800);
      ok((await evalJs("[...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'pvp_proveedor'))?.value")) === "pvp_proveedor", "reabierto: modalidad precio de venta");
      {
        console.log(`\n### Reserva real sobre el programa NUEVO ${idC} (categoría · agencia · NETO)`);
        const antes = Number(sql("select count(*) from public.ventas"));
        await preparar({ prog: idC, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO" }, "475");
        await clicBoton("Generar reserva");
        const numero = await esperarContrato();
        ok(Number(sql("select count(*) from public.ventas")) === antes + 1, `se creó UN contrato (${numero})`);
        const v = persistido(numero);
        ok(num(v[0]) === 2400000 && num(v[1]) === 100000 && num(v[2]) === 2000000, `persistido: NETO 2.400.000 · comisión 100.000 · base 2.000.000 (${v.join(" · ")})`);
      }
    }
  }
} catch (e) {
  console.log("ERROR:", e.stack ?? e); fallos++;
  console.log("--- log de la app (cola) ---\n" + logApp.slice(-1500));
} finally {
  const log = await registroGw().catch(() => []);
  const porRuta = {}; for (const x of log) { const k = `${x.m} ${x.ruta.split("?")[0]}`; porRuta[k] = (porRuta[k] ?? 0) + 1; }
  for (const f of fallidasDetalle) console.log(`  petición fallida: ${f}`);
  console.log(`RED DEL NAVEGADOR: ${red.reqs} peticiones, ${(red.bytes / 1024).toFixed(0)} KiB, ${red.errores} fallidas; pasarela (Auth+REST): ${log.length} peticiones`);
  console.log("pasarela por ruta (top): " + Object.entries(porRuta).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}×${v}`).join(" · "));
  try { ws.close(); } catch { /* cerrado */ }
  for (const p of hijos) { try { p.kill(); } catch { /* ya terminó */ } }
  console.log(`=== ${n} comprobaciones, ${fallos} fallo(s)`);
  process.exit(fallos ? 1 : 0);
}
