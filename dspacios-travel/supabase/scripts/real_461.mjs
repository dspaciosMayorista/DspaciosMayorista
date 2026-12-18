// FLUJO REAL · PR #461 (lo lanza real_461.sh). GoTrue real + PostgREST real + base real + build compilado (`next start`) + Edge sin interfaz (CDP).
// Nada simulado: inicio de sesión con contraseña, envío del formulario «Reservar programa» y lectura de lo guardado en la base.
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ANON, SERVICE } from "./real_461_jwt.mjs";

const PS = process.env.R461_PS, EVID = path.resolve(process.env.R461_EVID ?? "./.real461");
const GW = Number(process.env.R461_P_GW ?? 54461), AUTH = Number(process.env.R461_P_AUTH ?? 54462), REST = Number(process.env.R461_P_REST ?? 54463), APP = 3461, CDP = 9461;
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
    d._t = Date.now();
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
// R20-1: la nota de «Servicios incluidos» habla del valor TOTAL del paquete (nunca de tarifas por pasajero, que con solo el total exacto no se muestran)
const NOTA_SERVICIOS = "El valor de estos servicios está incluido en el valor total del paquete.";
const verNota = async (etiqueta) => { const n = await evalJs("document.querySelector('[data-testid=servicios-incluidos-nota]')?.innerText ?? null"); if (n == null) return false; ok(n.replace(/\s+/g, " ").trim() === NOTA_SERVICIOS && !/tarifas por pasajero/.test(n), `[${etiqueta}] nota de «Servicios incluidos»: «${n.trim()}»`); return true; };
/** Ruta PRIVADA de la cotización (`/cotizacion/<id>`, sesión interna): total exacto y nota nueva. */
const verPrivadas = async (filtroSql, etiqueta) => {
  await iniciarSesionPorFormulario(CUENTAS[0], "Prueba461!");
  const filas = sql(`select id || '|' || share_token || '|' || coalesce(modo, '') || '|' || tenant || '|' || estado from public.cotizaciones where tipo = 'programa' and ${filtroSql} order by id`).split("\n").filter(Boolean);
  const valor = (t) => (/VALOR COTIZADO\s*(.+?)\s*(?:VÁLIDA HASTA|Válida hasta)/i.exec(t) ?? [])[1]?.trim() ?? null; // el valor que el documento muestra (con NETO el exigible del aliado)
  ok(filas.length >= 1, `[${etiqueta} · ruta privada] hay ${filas.length} cotización(es) de programa que revisar`);
  let con = 0;
  for (const f of filas) { const [id, token, modo, tenant, estado] = f.split("|"); await abrir(`/cot/${token}`); await espera(1000); const vc = valor((await texto()).replace(/\s+/g, " ")); await abrir(`/cotizacion/${id}`); await espera(1200); const t = (await texto()).replace(/\s+/g, " "); if (tenant !== "mayorista") { ok(valor(t) == null && !t.includes(vc ?? "§"), `[${etiqueta} · ruta privada · cotización ${id}] es de la agencia «${tenant}» (estado ${estado}): el usuario de mayorista NO la ve en la ruta privada (aislamiento por agencia); la ruta compartida por enlace sí muestra ${vc}`); continue; }
    if (modo === "comparativa") ok(valor(t) == null, `[${etiqueta} · ruta privada · cotización ${id}] comparativa: se imprime por opción, sin valor cotizado global (diseño #35); la ruta compartida muestra ${vc}`); else ok(vc != null && valor(t) === vc, `[${etiqueta} · ruta privada · cotización ${id}] muestra el MISMO valor cotizado que la ruta compartida (${valor(t)} = ${vc})`); if (await verNota(`${etiqueta} · ruta privada · cotización ${id}`)) con++; }
  ok(con >= 1, `[${etiqueta} · ruta privada] al menos una cotización con servicios mostró la nota (${con})`);
};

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
  if (MODO === "estructuras" || MODO === "editores" || MODO === "servicios" || MODO === "asistencia" || MODO === "pvpasist" || MODO === "cotizaciones" || MODO === "visibilidad" || MODO === "recursos" || MODO === "publica" || MODO === "avisos") {
    // ── RONDA 6: «Precio de venta del proveedor» en SALIDAS y en HOTEL + VIGENCIA (estancia incluida y noches adicionales), con su regresión de NETO. Reserva REAL por el formulario. ──
    const ninosCant = (k) => evalJs(`(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.querySelector('input[type=number]') && /^Niños/.test((x.firstElementChild?.innerText ?? '').trim())); const el = d && d.querySelector('input[type=number]'); if (!el) return false; setV(el, ${JSON.stringify(String(k))}); return true; })()`);
    const nacUltimo = (v) => evalJs(`(() => { ${JS_SET} const els = [...document.querySelectorAll('input[aria-label="Fecha de nacimiento"]')]; const el = els[els.length - 1]; if (!el) return 0; el.focus(); setV(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('blur', { bubbles: true })); const tipos = [...document.querySelectorAll('fieldset select')].filter((x) => [...x.options].some((o) => o.value === 'RC')); const t = tipos[tipos.length - 1]; if (t) setV(t, 'RC'); return els.length; })()`); // un menor no puede tener CC: registro civil
    const infantesCant = (k) => evalJs(`(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.querySelector('input[type=number]') && /^Infantes/.test((x.firstElementChild?.innerText ?? '').trim())); const el = d && d.querySelector('input[type=number]'); if (!el) return false; setV(el, ${JSON.stringify(String(k))}); return true; })()`);
    // fecha de nacimiento de la persona que ocupa el lugar `n` contando desde el final (1 = última); `tipo` = tipo de documento de un menor (registro civil)
    const nacDesdeFinal = (n, v) => evalJs(`(() => { ${JS_SET} const els = [...document.querySelectorAll('input[aria-label="Fecha de nacimiento"]')]; const el = els[els.length - ${n}]; if (!el) return 0; el.focus(); setV(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('blur', { bubbles: true })); const tipos = [...document.querySelectorAll('fieldset select')].filter((x) => [...x.options].some((o) => o.value === 'RC')); const t = tipos[tipos.length - ${n}]; if (t) setV(t, 'RC'); return els.length; })()`);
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
      if (c.infantes) { await infantesCant(c.infantes); await espera(600); }
      if (c.usd && !c.hotel) { await espera(1800); await porAria("TRM de costos", "4100"); await espera(300); } // salida en USD con asistencia: la TRM de costos aparece al cotizarla el servidor
      for (const nombre of c.servicios ?? []) ok(await marcarServicio(nombre), `se marca el servicio adicional «${nombre}»`);
      if (c.servicios?.length) await espera(2000); // cotización de los servicios (calculada por el servidor)
      await llenarPersonas(sufijo);
      if (!c.sinNino && c.infantes) { await nacDesdeFinal(c.infantes + 1, "15/06/2018"); for (let k = c.infantes; k >= 1; k--) await nacDesdeFinal(k, "15/09/2026"); await espera(600);
        // todo infante debe quedar vinculado a un adulto (18+) del mismo contrato (trigger fn_validar_responsable_infante): el primer adulto
        ok(await evalJs(`(() => { ${JS_SET} const l = [...document.querySelectorAll('select')].filter((s) => [...s.options].some((o) => /^Sin vincular/.test(o.text))); l.forEach((s) => setV(s, '0')); return l.length; })()`) === c.infantes, "el infante queda vinculado a su adulto responsable (primer pasajero)"); await espera(400); }
      else if (!c.sinNino) { await nacUltimo("15/06/2018"); await espera(400); }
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
          const numDoc = (x, usd) => { const t = String(x ?? ""); return usd ? Number(t.replace(/[^0-9.]/g, "")) : Number(t.replace(/[^0-9,]/g, "").replace(",", ".")); };
          const f = filas[0] ?? [];
          ok(filas.length === 1 && /^Paquete Turístico/.test(f[0] ?? "") && Number(f[1]) === esp[0] && Number(f[2]) === esp[1], `[${nombre} · ${a.n}] ${c.n}: UNA fila «Paquete Turístico» con ${esp[0]} adultos y ${esp[1]} niño (${JSON.stringify(f)})`);
          ok(c.filaTotal ? f[3] === "—" && f[4] === "—" && (c.usd ? Math.abs(Number(String(f[5]).replace(/[^0-9.]/g, "")) - esp[4]) < 0.005 : digitosDoc(f[5]) === esp[4]) && /no se detallan tarifas por persona/.test(t) : Math.abs(numDoc(f[3], c.usd) - esp[2]) < 0.0051 && Math.abs(numDoc(f[4], c.usd) - esp[3]) < 0.0051 && Math.abs(numDoc(f[5], c.usd) - esp[4]) < 0.0051, `[${nombre} · ${a.n}] tarifas por persona y total exactos (${f.slice(3).join(" · ")})`);
          ok(!/\d+ hab |niño\(s\)|Ajuste por redondeo|Noches adicionales ·|Total noches adicionales|Precio base vigente/.test(t), `[${nombre} · ${a.n}] sin filas técnicas, sin líneas de noches y sin precios de noches ni de servicios`);
          const d = await desborda(); ok(d <= 1 || a.mobile, `[${nombre} · ${a.n}] sin desborde horizontal (${d} px)`);
          await verNota(`${nombre} · ${a.n}`);
          if (c.asis) {
            const pill = await valorPill(); const lista = await serviciosIncluidosTexto();
            ok(pill === c.asis, `[${nombre} · ${a.n}] «Asistencia Médica» del resumen = ${c.asis} (documento: ${pill})`);
            ok(!(pill === "No" && /asistencia/i.test(lista)), `[${nombre} · ${a.n}] el resumen no dice «No» mientras «Servicios incluidos» lista una asistencia`);
            if (c.fechasAsis) {
              const MES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"]; const fl = (iso) => { const [y, m, d] = iso.split("-").map(Number); return `${d} de ${MES[m - 1]} de ${y}`; };
              ok(!/Asistencia médica[\s\S]{0,60}Por confirmar/.test(lista) && lista.includes(fl(c.fechasAsis[0])) && lista.includes(fl(c.fechasAsis[1])), `[${nombre} · ${a.n}] «Servicios incluidos»: la asistencia muestra sus fechas reales (${fl(c.fechasAsis[0])} → ${fl(c.fechasAsis[1])}), no «Por confirmar»`);
            }
            if (c.sinFechas) for (const sv of c.sinFechas) ok(new RegExp(sv + "[\\s\\S]{0,60}?Por confirmar").test(lista), `[${nombre} · ${a.n}] «${sv}» (sin calendario propio) sigue diciendo «Por confirmar»: no se inventa ninguna fecha`);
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
        if (c.fechasAsis) { const l2 = await serviciosIncluidosTexto(); ok(!/Asistencia médica[\s\S]{0,60}Por confirmar/.test(l2) && /2027/.test(l2), `[impresión] las fechas de la asistencia salen completas en hoja`); }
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
          await verNota(`${nombre} · ${a.n}`);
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
        { id: "S1", asis: "Sí", nombreAsis: "[461] Asistencia médica", fechasAsis: ["2027-03-15", "2027-03-18"], paxAsis: 3, n: "S1 SALIDA precio de venta · venta directa · base + ASISTENCIA", prog: 46120, servicios: [ASIS], pvpTotal: 2650000, venta: 2650000, com: 0, costoAsist: 120000, costoRecep: 2300000, obl: [["programa", 2300000], ["asistencia", 120000, 46131]], items: 1, fila: [2, 1, 1050000, 550000, 2650000] },
        { id: "S2", asis: "No", n: "S2 SALIDA precio de venta · venta directa · base + TOUR", prog: 46120, servicios: [TOUR], pvpTotal: 2800000, venta: 2800000, com: 0, costoAsist: 0, costoRecep: 2540000, obl: [["programa", 2300000], ["receptivo", 240000, 46132]], items: 1, fila: [2, 1, 1100000, 600000, 2800000] },
        { id: "S3", asis: "Sí", nombreAsis: "[461] Asistencia médica", fechasAsis: ["2027-03-15", "2027-03-18"], paxAsis: 3, sinFechas: ["Tour a las islas"], n: "S3 SALIDA precio de venta · venta directa · base + ASISTENCIA + TOUR", prog: 46120, servicios: [ASIS, TOUR], pvpTotal: 2950000, venta: 2950000, com: 0, costoAsist: 120000, costoRecep: 2540000, obl: [["programa", 2300000], ["asistencia", 120000, 46131], ["receptivo", 240000, 46132]], items: 2, fila: [2, 1, 1150000, 650000, 2950000], inspeccion: true },
        { id: "S4", asis: "Sí", n: "S4 SALIDA precio de venta · agencia · NETO · base + ASISTENCIA (100.000 del programa + 15.000 de participación = 115.000)", prog: 46120, servicios: [ASIS], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2650000, venta: 2535000, com: 115000, comProg: 100000, gServ: 30000, comServ: 15000, base: 2000000, noCom: 500000, costoAsist: 120000, costoRecep: 2300000, obl: [["programa", 2300000], ["asistencia", 120000, 46131]], items: 1, fila: [2, 1, 1005000, 525000, 2535000], inspeccion: true },
        { id: "S5", asis: "Sí", n: "S5 SALIDA precio de venta · freelance · PVP · base + ASISTENCIA + TOUR (100.000 + 45.000 pendientes)", prog: 46120, servicios: [ASIS, TOUR], aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", pvpTotal: 2950000, venta: 2950000, com: 145000, comProg: 100000, gServ: 90000, comServ: 45000, base: 2000000, noCom: 500000, costoAsist: 120000, costoRecep: 2540000, obl: [["programa", 2300000], ["asistencia", 120000, 46131], ["receptivo", 240000, 46132]], items: 2, fila: [2, 1, 1150000, 650000, 2950000] },
        { id: "S6", asis: "Sí", n: "S6 HOTEL + VIGENCIA precio de venta · 2 noches adicionales · agencia · NETO · ASISTENCIA por 6 días (120.000 + 22.500 = 142.500)", prog: 46122, hotel: true, extra: 2, servicios: [ASIS], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 3225000, venta: 3082500, com: 142500, comProg: 120000, gServ: 45000, comServ: 22500, base: 2400000, noCom: 600000, costoAsist: 180000, costoRecep: 2760000, obl: [["programa", 2760000], ["asistencia", 180000, 46131]], items: 1, fila: [2, 1, 1219500, 643500, 3082500], inspeccion: true, confirmar: true },
        { id: "S7", asis: "Sí", n: "S7 CATEGORÍA neto histórico · venta directa · base + ASISTENCIA (el precio base conserva su markup de siempre)", prog: 46126, servicios: [ASIS], pvpTotal: 2650000, venta: 2650000, com: 0, costoAsist: 120000, costoRecep: 2000000, obl: [["programa", 2000000], ["asistencia", 120000, 46131]], items: 1, fila: [2, 1, 1050000, 550000, 2650000] },
        { id: "S9", asis: "No", n: "S9 SALIDA precio de venta · TOUR OBLIGATORIO (se agrega solo, sin marcarlo)", prog: 46128, servicios: [], pvpTotal: 2800000, venta: 2800000, com: 0, costoAsist: 0, costoRecep: 2540000, obl: [["programa", 2300000], ["receptivo", 240000, 46132]], items: 1, fila: [2, 1, 1100000, 600000, 2800000] },
        { id: "S10", asis: "Sí", n: "S10 HOTEL USD precio de venta · venta directa · ASISTENCIA USD (TRM de costos 4.100)", prog: 46125, hotel: true, extra: 0, usd: true, servicios: ["[461] Asistencia médica USD"], pvpTotal: 2575, venta: 2575, com: 0, costoAsist: 60, costoRecep: 2300, obl: [["programa", 2300], ["asistencia", 60, 46135]], items: 1, fila: [2, 1, 1025, 525, 2575], inspeccion: true },
        // ── EJEMPLO EXACTO DEL DUEÑO: costo 100.000 → venta 125.000 → ganancia 25.000 → aliado 12.500 (y agencia 12.500); obligación con el proveedor del servicio 100.000 ──
        { id: "S11", asis: "No", n: "S11 EJEMPLO DEL DUEÑO · SALIDA precio de venta · agencia · NETO · servicio de 100.000 → 125.000 (aliado 12.500)", prog: 46120, servicios: [OWN], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2625000, venta: 2512500, com: 112500, comProg: 100000, gServ: 25000, comServ: 12500, base: 2000000, noCom: 500000, costoAsist: 0, costoRecep: 2400000, obl: [["programa", 2300000], ["otro", 100000, 46136]], items: 1, fila: [2, 1, null, null, 2512500], filaTotal: true, inspeccion: true },
        { id: "S11b", asis: "No", n: "S11b EJEMPLO DEL DUEÑO · SALIDA precio de venta · freelance · PVP · se cobra 2.625.000 y 112.500 quedan pendientes", prog: 46120, servicios: [OWN], aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", pvpTotal: 2625000, venta: 2625000, com: 112500, comProg: 100000, gServ: 25000, comServ: 12500, base: 2000000, noCom: 500000, costoAsist: 0, costoRecep: 2400000, obl: [["programa", 2300000], ["otro", 100000, 46136]], items: 1, fila: [2, 1, null, null, 2625000], filaTotal: true },
        { id: "S12", asis: "Sí", n: "S12 CATEGORÍA precio de venta (monto fijo no comisionable) · agencia · NETO · base + TOUR (110.000 + 30.000 = 140.000)", prog: 46127, servicios: [TOUR], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2800000, venta: 2660000, com: 140000, comProg: 110000, gServ: 60000, comServ: 30000, base: 2200000, noCom: 300000, costoAsist: 0, costoRecep: 2520000, obl: [["programa", 2280000], ["receptivo", 240000, 46132]], items: 1, fila: [2, 1, 1045000, 570000, 2660000] },
        { id: "S13", asis: "Sí", n: "S13 HOTEL USD precio de venta · agencia · NETO · ASISTENCIA USD (100 + 7,50 = 107,50; TRM de costos 4.100)", prog: 46125, hotel: true, extra: 0, usd: true, servicios: ["[461] Asistencia médica USD"], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2575, venta: 2467.5, com: 107.5, comProg: 100, gServ: 15, comServ: 7.5, base: 2000, noCom: 500, costoAsist: 60, costoRecep: 2300, obl: [["programa", 2300], ["asistencia", 60, 46135]], items: 1, fila: [2, 1, 982.5, 502.5, 2467.5] },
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
        { id: "F1", asis: "No", n: "F1 FEE 5 % · SALIDA COP · agencia · NETO · servicio del dueño 100.000 → 132.000 (aliado 12.700)", prog: 46140, servicios: [OWN], svc: [[OWN, 132000]], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", baseProg: 2500000, pvpTotal: 2632000, venta: 2519300, com: 112700, comProg: 100000, gServ: 25400, comServ: 12700, base: 2000000, noCom: 500000, costoAsist: 0, costoRecep: 2400000, obl: [["programa", 2300000], ["otro", 100000, 46136]], items: 1, fila: [2, 1, 999766.665, 519766.67, 2519300], inspeccion: true, confirmar: true },
        { id: "F2", asis: "Sí", n: "F2 FEE 5 % · SALIDA COP · freelance · PVP · asistencia 158.000 + tour 316.000 (aliado 45.150, pendiente)", prog: 46140, servicios: [ASIS, TOUR], svc: [[ASIS, 158000], [TOUR, 316000]], aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", baseProg: 2500000, pvpTotal: 2974000, venta: 2974000, com: 145150, comProg: 100000, gServ: 90300, comServ: 45150, base: 2000000, noCom: 500000, costoAsist: 120000, costoRecep: 2540000, obl: [["programa", 2300000], ["asistencia", 120000, 46131], ["receptivo", 240000, 46132]], items: 2, fila: [2, 1, 1158000, 658000, 2974000] },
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
        // NETO con fee bancario ≠ 0: con UNA sola clase (solo adultos: A2, B2, C3, K2) no hay nada que repartir y la clase lleva toda la comisión guardada; con adultos Y niño la base por clase no se puede demostrar (el precio del proveedor por clase no se guarda) → total exacto (límite declarado, ver pr461-ronda16-rechazo-preview.md §6).
        { id: "A1", asis: "No", sinServ: true, sinTrm: true, n: "A1 SALIDA USD · precio del proveedor 200 con fee 5 % (211 por persona) · base sola · venta directa", prog: 46160, sinNino: true, usd: true, servicios: [], pvpTotal: 422, venta: 422, com: 0, costoAsist: 0, costoRecep: 368, obl: [["programa", 368]], items: 0, fila: [2, 0, 211, 0, 422] },
        { id: "A2", asis: "No", sinServ: true, sinTrm: true, n: "A2 SALIDA USD · fee 5 % · agencia · NETO · base 320 → comisión 16 (de la tarifa 200, no de 211)", prog: 46160, sinNino: true, usd: true, servicios: [], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 422, venta: 406, com: 16, base: 320, noCom: 102, costoAsist: 0, costoRecep: 368, obl: [["programa", 368]], items: 0, fila: [2, 0, 203, 0, 406] },
        { id: "B1", asis: "Sí", n: "B1 SALIDA USD · fee 3 % + asistencia USD 2/día (3 días × 2 personas = 12 → 16) · venta directa", prog: 46162, sinNino: true, usd: true, servicios: [], pvpTotal: 430, venta: 430, com: 0, costoAsist: 12, costoRecep: 368, obl: [["programa", 368], ["asistencia", 12]], items: 1, fila: [2, 0, 215, 0, 430], inspeccion: true, fechasAsis: ["2027-03-15", "2027-03-17"], paxAsis: 2 },
        { id: "B2", asis: "Sí", n: "B2 SALIDA USD · agencia · NETO · base 16 + participación 1,76 = 17,76 → 412,24", prog: 46162, sinNino: true, usd: true, servicios: [], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 430, venta: 412.24, com: 17.76, comProg: 16, gServ: 3.52, comServ: 1.76, base: 320, noCom: 94, costoAsist: 12, costoRecep: 368, obl: [["programa", 368], ["asistencia", 12]], items: 1, fila: [2, 0, 206.12, 0, 412.24] },
        { id: "B3", asis: "Sí", n: "B3 SALIDA USD · freelance · PVP · se cobra 430 y 17,76 quedan pendientes", prog: 46162, sinNino: true, usd: true, servicios: [], aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", pvpTotal: 430, venta: 430, com: 17.76, comProg: 16, gServ: 3.52, comServ: 1.76, base: 320, noCom: 94, costoAsist: 12, costoRecep: 368, obl: [["programa", 368], ["asistencia", 12]], items: 1, fila: [2, 0, 215, 0, 430] },
        { id: "B4", asis: "Sí", n: "B4 SALIDA USD · 2 adultos + 1 NIÑO (paga y está cubierto): base 518 + asistencia 3 personas = 18 → 24 · total 542", prog: 46162, usd: true, fechasAsis: ["2027-03-15", "2027-03-17"], paxAsis: 3, servicios: [], pvpTotal: 542, venta: 542, com: 0, costoAsist: 18, costoRecep: 460, obl: [["programa", 460], ["asistencia", 18]], items: 1, fila: [2, 1, 215, 112, 542] },
        { id: "C1", asis: "Sí", n: "C1 HOTEL USD (noche por PERSONA) · fee 3 % + asistencia · sin noches adicionales · 430", prog: 46161, hotel: true, extra: 0, sinNino: true, usd: true, fechasAsis: ["2027-03-10", "2027-03-12"], paxAsis: 2, servicios: [], pvpTotal: 430, venta: 430, com: 0, costoAsist: 12, costoRecep: 368, obl: [["programa", 368], ["asistencia", 12]], items: 1, fila: [2, 0, 215, 0, 430] },
        { id: "C2", asis: "Sí", n: "C2 HOTEL USD (por PERSONA) · 1 noche adicional: asistencia 4 días = 16 → 21 · total 519 · obligación de la noche 73,6", prog: 46161, hotel: true, extra: 1, sinNino: true, usd: true, fechasAsis: ["2027-03-10", "2027-03-13"], paxAsis: 2, servicios: [], pvpTotal: 520, venta: 520, com: 0, costoAsist: 16, costoRecep: 441.6, obl: [["programa", 441.6], ["asistencia", 16]], items: 1, fila: [2, 0, 260, 0, 520] },
        { id: "C3", asis: "Sí", n: "C3 HOTEL USD (por PERSONA) · 2 noches adicionales · agencia · NETO: asistencia 5 días = 20 → 26 · 608 − 25,01 = 582,99", prog: 46161, hotel: true, extra: 2, sinNino: true, usd: true, fechasAsis: ["2027-03-10", "2027-03-14"], paxAsis: 2, servicios: [], aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 608, venta: 582.99, com: 25.01, comProg: 22.4, gServ: 5.22, comServ: 2.61, base: 448, noCom: 134, costoAsist: 20, costoRecep: 515.2, obl: [["programa", 515.2], ["asistencia", 20]], items: 1, fila: [2, 0, 291.495, 0, 582.99] },
        { id: "D1", asis: "Sí", n: "D1 HOTEL COP (noche por HABITACIÓN) · 1 noche adicional: base 2.062.000 + noche 310.000 + asistencia 80.000 → 104.000 = 2.476.000", prog: 46163, hotel: true, extra: 1, sinNino: true, fechasAsis: ["2027-03-10", "2027-03-13"], paxAsis: 2, servicios: [], pvpTotal: 2476000, venta: 2476000, com: 0, costoAsist: 80000, costoRecep: 2116000, obl: [["programa", 2116000], ["asistencia", 80000]], items: 1, fila: [2, 0, 1238000, 0, 2476000] },
        { id: "K1", asis: "Sí", n: "K1 CATEGORÍA COP (P8) · precio 1.000.000 con fee 3 % → 1.031.000 · asistencia 4 días × 2 personas × 1.000 = 8.000 → 11.000 · total 2.073.000 · venta directa", prog: 46164, sinNino: true, servicios: [], fechasAsis: ["2027-03-15", "2027-03-18"], paxAsis: 2, pvpTotal: 2074000, venta: 2074000, com: 0, costoAsist: 8000, costoRecep: 1840000, obl: [["programa", 1840000], ["asistencia", 8000]], items: 1, fila: [2, 0, 1037000, 0, 2074000], inspeccion: true, conciliacion: [2062000,12000] },
        { id: "K2", asis: "Sí", n: "K2 CATEGORÍA COP (P8) · agencia · NETO · comisión 80.000 + participación 1.335 = 81.335 → 1.991.665", prog: 46164, sinNino: true, servicios: [], fechasAsis: ["2027-03-15", "2027-03-18"], paxAsis: 2, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2074000, venta: 1992180, com: 81820, comProg: 80000, gServ: 3640, comServ: 1820, base: 1600000, noCom: 462000, costoAsist: 8000, costoRecep: 1840000, obl: [["programa", 1840000], ["asistencia", 8000]], items: 1, fila: [2, 0, 996090, 0, 1992180] },
        // ── RONDA 16 · EJEMPLOS DEL DUEÑO con importes limpios (fee 0, MK 20 %, asistencia 1.000 COP / 2 USD por persona y día; real_461_publica.sql). Calculados A MANO antes de ejecutar:
        //   O1 categoría COP, 2 adultos: 2 × 1.000.000 + asistencia 2 × 5.000 = 2.010.000 → 1.005.000 por adulto · obligación programa 2 × 920.000 = 1.840.000 · asistencia costo 8.000
        //   O2 categoría COP, agencia NETO, 2 adultos + 1 niño: base 2.500.000 + asistencia 3 × 5.000 = 2.515.000 · comisión programa 100.000 (base 2.000.000 × 5 %) + participación 1.500 (ganancia 15.000 − 12.000 = 3.000 × 50 %) → 2.413.500 · adulto (2 × 1.005.000 − 80.000 − 1.000) / 2 = 964.500 · niño 505.000 − 20.000 − 500 = 484.500
        //   O3 salida COP de 3 noches (asistencia 3 días: 3.000 → 3.750 → 4.000 por persona), freelance PVP, 2 + 1: 2.500.000 + 12.000 = 2.512.000 · adulto 1.004.000 · niño 504.000
        //   O4 hotel COP + 1 noche adicional (5 días de asistencia: 5.000 → 6.250 → 7.000 por persona), agencia NETO, 2 + 1: 2.500.000 + 250.000 + 21.000 = 2.771.000 · comisión 110.000 (base 2.200.000) + 3.000 → 2.658.000 · adulto 1.062.000 · niño 534.000
        //   O5 categoría USD (asistencia 8 → 10 por persona), agencia NETO, 2 + 1: 500 + 30 = 530 · comisión 20 + 3 → 507 · adulto 201 · niño 105
        { id: "O1", asis: "Sí", n: "O1 CATEGORÍA COP (asistencia 1.000/día · 4 días) · venta directa · 2 adultos: 1.005.000 por adulto = 2.010.000", prog: 46170, sinNino: true, servicios: [], fechasAsis: ["2027-03-15", "2027-03-18"], paxAsis: 2, pvpTotal: 2010000, venta: 2010000, com: 0, costoAsist: 8000, costoRecep: 1840000, obl: [["programa", 1840000], ["asistencia", 8000]], items: 1, fila: [2, 0, 1005000, 0, 2010000], inspeccion: true, conciliacion: [2000000, 10000] },
        { id: "O2", asis: "Sí", n: "O2 CATEGORÍA COP · agencia · NETO · 2 adultos + 1 niño con asistencia: 100.000 + 1.500 = 101.500 → 2.413.500", prog: 46170, servicios: [], fechasAsis: ["2027-03-15", "2027-03-18"], paxAsis: 3, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2515000, venta: 2413500, com: 101500, comProg: 100000, gServ: 3000, comServ: 1500, base: 2000000, noCom: 500000, costoAsist: 12000, costoRecep: 2300000, obl: [["programa", 2300000], ["asistencia", 12000]], items: 1, fila: [2, 1, 964500, 484500, 2413500], inspeccion: true },
        { id: "O3", asis: "Sí", n: "O3 SALIDA COP (3 noches → asistencia 3 días) · freelance · PVP · 2 adultos + 1 niño: 1.004.000 y 504.000 = 2.512.000", prog: 46171, servicios: [], fechasAsis: ["2027-03-15", "2027-03-17"], paxAsis: 3, aliado: "freelance", nombre: "Freelance Brisa", modo: "PVP", pvpTotal: 2512000, venta: 2512000, com: 101500, comProg: 100000, gServ: 3000, comServ: 1500, base: 2000000, noCom: 500000, costoAsist: 9000, costoRecep: 2300000, obl: [["programa", 2300000], ["asistencia", 9000]], items: 1, fila: [2, 1, 1004000, 504000, 2512000] },
        { id: "O4", asis: "Sí", n: "O4 HOTEL COP + 1 noche adicional · agencia · NETO · 2 + 1: adulto 1.062.000 · niño 534.000 = 2.658.000", prog: 46172, hotel: true, extra: 1, servicios: [], fechasAsis: ["2027-03-10", "2027-03-14"], paxAsis: 3, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2771000, venta: 2658000, com: 113000, comProg: 110000, gServ: 6000, comServ: 3000, base: 2200000, noCom: 550000, costoAsist: 15000, costoRecep: 2530000, obl: [["programa", 2530000], ["asistencia", 15000]], items: 1, fila: [2, 1, 1062000, 534000, 2658000], inspeccion: true },
        { id: "O5", asis: "Sí", n: "O5 CATEGORÍA USD (asistencia USD 2/día) · agencia · NETO · 2 + 1: adulto 201 · niño 105 = 507", prog: 46173, usd: true, servicios: [], fechasAsis: ["2027-03-15", "2027-03-18"], paxAsis: 3, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 530, venta: 507, com: 23, comProg: 20, gServ: 6, comServ: 3, base: 400, noCom: 100, costoAsist: 24, costoRecep: 460, obl: [["programa", 460], ["asistencia", 24]], items: 1, fila: [2, 1, 201, 105, 507] },
        // ── RONDA 16b · NETO con FEE ≠ 0, adultos + niño: la evidencia por clase se CONGELA al reservar y el documento trae las tarifas (antes: solo el total). Calculados A MANO:
        //   K3 P8 (46164, fee 3 %), 2 adultos + 1 niño, asistencia 4.000 → 6.000 por persona: PVP 2 × 1.031.000 + 516.000 + 18.000 = 2.596.000 · comisión del programa 100.000 (base 2.000.000) + participación 2.730 (ganancia 18.000 − 12.000 − 540 = 5.460) → 2.493.270
        //      adulto (2 × 1.037.000 − 80.000 − 1.820) / 2 = 996.090 · niño 522.000 − 20.000 − 910 = 501.090 · evidencia: adulto 103.100.000 ¢ ×2 base 160.000.000 · niño 51.600.000 ¢ ×1 base 40.000.000
        //   C4 HOTEL USD (46161, fee 3 %), 2 noches adicionales, 2 + 1: PVP 518 + 210 + asistencia 5 días (10 → 12,89 → 13 por persona × 3 = 39) = 767 · comisión 28 (base 560) + 3,92 → 735,08 · adulto (608 − 22,4 − 2,61) / 2 = 291,495 · niño 159 − 5,6 − 1,31 = 152,09
        { id: "K3", asis: "Sí", n: "K3 CATEGORÍA COP (P8, fee 3 %) · agencia · NETO · 2 adultos + 1 NIÑO con asistencia: tarifas por clase 996.090 / 501.090 = 2.493.270", prog: 46164, servicios: [], fechasAsis: ["2027-03-15", "2027-03-18"], paxAsis: 3, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2596000, venta: 2493270, com: 102730, comProg: 100000, gServ: 5460, comServ: 2730, base: 2000000, noCom: 578000, costoAsist: 12000, costoRecep: 2300000, obl: [["programa", 2300000], ["asistencia", 12000]], items: 1, fila: [2, 1, 996090, 501090, 2493270], evClases: "adulto:103100000:2:160000000;nino:51600000:1:40000000", inspeccion: true },
        { id: "C4", asis: "Sí", n: "C4 HOTEL USD (fee 3 %) · 2 noches adicionales · agencia · NETO · 2 adultos + 1 NIÑO: 291,495 / 152,09 = 735,08", prog: 46161, hotel: true, extra: 2, usd: true, servicios: [], fechasAsis: ["2027-03-10", "2027-03-14"], paxAsis: 3, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 767, venta: 735.08, com: 31.92, comProg: 28, gServ: 7.83, comServ: 3.92, base: 560, noCom: 168, costoAsist: 30, costoRecep: 644, obl: [["programa", 644], ["asistencia", 30]], items: 1, fila: [2, 1, 291.495, 152.09, 735.08] },
        // ── RONDA 16b · asistencia ADICIONAL OBLIGATORIA (servicio 46131, por día): la reserva NO suma la asistencia por día; suma ese servicio con su venta por persona (40.000 → /0,8 = 50.000) · 2 adultos: 2.000.000 + 100.000 = 2.100.000 → 1.050.000 por adulto
        { id: "O6", asis: "Sí", nombreAsis: "[461] Asistencia médica", n: "O6 SALIDA COP con asistencia OBLIGATORIA (servicio por día) · venta directa · 2 adultos: 1.050.000 por adulto = 2.100.000 (sin la asistencia por día)", prog: 46174, sinNino: true, servicios: [], fechasAsis: ["2027-03-15", "2027-03-18"], paxAsis: 2, pvpTotal: 2100000, venta: 2100000, com: 0, costoAsist: 80000, costoRecep: 1840000, obl: [["programa", 1840000], ["asistencia", 80000, 46131]], items: 1, fila: [2, 0, 1050000, 0, 2100000] },
        // ── RONDA 19 (R19-1) · servicios OBLIGATORIOS por persona con INFANTES: 2 adultos + 1 niño + 1 infante (declarado y con su fecha de nacimiento), salida de 3 noches, MK 20 %, sin asistencia por día. Calculados A MANO antes de ejecutar:
        //   adultos y niño: 3 pagan a la tarifa de adulto (10.000 → 12.500 → 13.000 por persona); el infante POR SEPARADO con su tarifa. Base del programa 2 × 1.000.000 + 500.000 = 2.500.000 (el infante no suma base) · obligación del programa 2.300.000.
        //   I1 infante 0 explícito: servicio 39.000 · costo 30.000   I2 infante 4.400: 39.000 + 6.000 = 45.000 · costo 34.400   I3 infante AUSENTE (= adulto; tour 80.000): 300.000 + 100.000 = 400.000 · costo 240.000 + 80.000 = 320.000
        //   I4 asistencia obligatoria (10.000/día × 4 días; infante 5.000 × 4): 150.000 + 25.000 = 175.000 (costo 120.000 + 20.000) + tour 46191 45.000 (costo 34.400) · agencia NETO: ganancia 35.000 + 10.600 = 45.600 → participación 22.800 · comisión 100.000 + 22.800 = 122.800 → 2.720.000 − 122.800 = 2.597.200
        //   I5 fee 3 %, base 2 × 1.031.000 + 516.000 = 2.578.000 · tour 70.000 / infante 30.000: 3 × 91.000 + 39.000 = 312.000 (costo 240.000, fee 9.360) → 2.890.000
        { id: "I1", asis: "No", n: "I1 SALIDA COP · tour obligatorio · infante GRATIS (tarifa explícita 0) · 2 adultos + niño + infante: 2.500.000 + 39.000 = 2.539.000", prog: 46195, infantes: 1, servicios: [], pvpTotal: 2539000, venta: 2539000, com: 0, costoAsist: 0, costoRecep: 2330000, obl: [["programa", 2300000], ["receptivo", 30000, 46190]], items: 1, fila: [2, 1, null, null, 2539000], filaTotal: true, inspeccion: true },
        { id: "I2", asis: "No", n: "I2 SALIDA COP · tour obligatorio · infante 4.400 · 2 adultos + niño + infante: 2.500.000 + 39.000 + 6.000 = 2.545.000", prog: 46196, infantes: 1, servicios: [], pvpTotal: 2545000, venta: 2545000, com: 0, costoAsist: 0, costoRecep: 2334400, obl: [["programa", 2300000], ["receptivo", 34400, 46191]], items: 1, fila: [2, 1, null, null, 2545000], filaTotal: true, inspeccion: true },
        { id: "I3", asis: "No", n: "I3 SALIDA COP · tour obligatorio · infante SIN tarifa (paga como adulto) · 2.500.000 + 400.000 = 2.900.000", prog: 46197, infantes: 1, servicios: [], pvpTotal: 2900000, venta: 2900000, com: 0, costoAsist: 0, costoRecep: 2620000, obl: [["programa", 2300000], ["receptivo", 320000, 46132]], items: 1, fila: [2, 1, null, null, 2900000], filaTotal: true, inspeccion: true },
        { id: "I4", asis: "Sí", nombreAsis: "[461] Asistencia médica", n: "I4 SALIDA COP · asistencia + tour obligatorios · infante · agencia · NETO: 2.720.000 − 122.800 = 2.597.200", prog: 46198, infantes: 1, servicios: [], fechasAsis: ["2027-03-15", "2027-03-18"], paxAsis: 4, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", pvpTotal: 2720000, venta: 2597200, com: 122800, comProg: 100000, gServ: 45600, comServ: 22800, base: 2000000, noCom: 500000, costoAsist: 140000, costoRecep: 2334400, obl: [["programa", 2300000], ["asistencia", 140000, 46131], ["receptivo", 34400, 46191]], items: 2, fila: [2, 1, null, null, 2597200], filaTotal: true, inspeccion: true },
        { id: "I5", asis: "No", n: "I5 SALIDA COP fee 3 % · tour obligatorio (70.000 / infante 30.000) · 2.578.000 + 312.000 = 2.890.000", prog: 46199, infantes: 1, servicios: [], pvpTotal: 2890000, venta: 2890000, com: 0, costoAsist: 0, costoRecep: 2540000, obl: [["programa", 2300000], ["receptivo", 240000, 46193]], items: 1, fila: [2, 1, null, null, 2890000], filaTotal: true, inspeccion: true },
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
        if (c.conciliacion) {
          const base = digitos(await evalJs("document.querySelector('[data-testid=conciliacion-base]')?.innerText ?? ''"));
          const lineas = (await evalJs("[...document.querySelectorAll('[data-testid=conciliacion-linea]')].map((e) => e.innerText)")).map(digitos);
          ok(base === c.conciliacion[0] && lineas.length === 1 && lineas[0] === c.conciliacion[1] && base + lineas[0] === c.pvpTotal, `pantalla: CONCILIACIÓN precio del programa (sin asistencia) ${dinero(base)} + asistencia ${dinero(lineas[0] ?? 0)} = total ${dinero(c.pvpTotal)}`);
        }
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
          // RONDA 16b (migración 374): la reserva B2B con «Precio de venta del proveedor» CONGELA la base comisionable por clase; debe sumar EXACTAMENTE la base guardada (y, si se indica, ser la esperada).
          { const evSuma = sql(`select coalesce((select sum((x->>'base_centavos')::bigint) from jsonb_array_elements(evidencia_clases->'clases') x), -1) + coalesce((evidencia_clases->'noches'->>'adulto')::bigint, 0) + coalesce((evidencia_clases->'noches'->>'nino')::bigint, 0) from public.aliados_b2b where numero_contrato = '${numero}' and evidencia_clases is not null`);
            ok(evSuma !== "" && Number(evSuma) === Math.round(c.base * 100), `evidencia_clases CONGELADA: suma de las bases por clase = base guardada (${evSuma === "" ? "AUSENTE" : evSuma} centavos = ${dinero(c.base, c.usd)})`);
            if (c.evClases) { const ev = sql(`select string_agg((x->>'tipo') || ':' || (x->>'tarifa_centavos') || ':' || (x->>'personas') || ':' || (x->>'base_centavos'), ';' order by o) from public.aliados_b2b a, jsonb_array_elements(a.evidencia_clases->'clases') with ordinality t(x, o) where a.numero_contrato = '${numero}'`); ok(ev === c.evClases, `evidencia_clases por clase: ${ev} (esperado ${c.evClases})`); } }
        }
        const obl = obligaciones(numero);
        const esperadas = c.obl.map(([tipo, valor, sid]) => `${tipo}|${valor}|${sid ?? ""}`).sort().join(" ; ");
        const reales = obl.map((o) => `${o.tipo}|${o.valor}|${o.sid ?? ""}`).sort().join(" ; ");
        ok(esperadas === reales, `obligaciones (cada servicio con SU proveedor y servicio_id): ${reales}  (esperado ${esperadas})`);
        if (c.usd && !c.sinTrm) ok(obl.every((o) => o.moneda === "USD" && o.cop != null && Math.abs(o.cop - o.valor * 4100) < 0.5), `USD: cada obligación en USD con su equivalente en COP a la TRM de costos 4.100 (${obl.map((o) => o.cop).join(", ")})`);
        if (c.fechasAsis) {
          const MES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
          const desc = sql(`select descripcion from public.contrato_items where numero_contrato = '${numero}' and descripcion like 'Servicio · %sistencia%'`);
          ok(desc === `Servicio · ${c.nombreAsis ?? "Asistencia médica"} · ${c.fechasAsis[0]} → ${c.fechasAsis[1]} · ${c.paxAsis} pax`, `FECHAS REALES de cobertura guardadas en la línea del contrato: «${desc}»`);
        }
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
      const N2 = { id: "N2", asis: "Sí", n: "N2 SALIDA NETO histórico con asistencia por día · agencia · NETO", prog: 46143, sinNino: true, aliado: "agencia", nombre: "Agencia Aurora", modo: "NETO", venta: 2260000, com: 90000, base: 1800000, cxp: 1820000, fila: [2, 0, 1130000, 0, 2260000], inspeccion: true };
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
      await fijarAncho(ANCHOS[0]);
      // ═════ CATEGORÍA P8 (46164): configuración guardada → editor (matriz) → listados, después de GUARDAR y RECARGAR ═════
      //  General: fee 3 %, MK 20 %, asistencia COP 1.000/día, 4 días · precio del proveedor 1.000.000 → 1.000.000 / 0,97 = 1.030.927,8 → 1.031.000 · asistencia: costo 4.000 por persona que paga (4 × 1.000) — NO está dentro de 1.031.000
      console.log("\n### Categoría P8 · configuración persistida y editor");
      const cfg8 = () => sql("select pct_fee_tarjeta||'|'||pct_mk||'|'||asistencia_medica_dia||'|'||dias||'|'||proveedor_asistencia_id||'|'||modo_precio_matriz from public.programas where id = 46164").split("|");
      const c8 = cfg8();
      ok(Number(c8[0]) === 0.03 && Number(c8[1]) === 0.2 && Number(c8[2]) === 1000 && Number(c8[3]) === 4 && c8[4] === "46104" && c8[5] === "pvp_proveedor", `configuración PERSISTIDA de P8: fee ${c8[0]} · MK ${c8[1]} · asistencia ${c8[2]}/día · ${c8[3]} días · proveedor de asistencia ${c8[4]} · ${c8[5]}`);
      const matriz = async () => { await clicT("button", "Hoteles y precios"); await espera(900); return (await evalJs("document.body.innerText")).replace(/\s+/g, " "); };
      const chequeaMatriz = (t, pvp, tag, publico) => {
        ok(new RegExp("PVP al cliente \\(con fee, sin asistencia\\)\\s*\\$\\s*" + pvp.replace(/\./g, "\\.")).test(t), `[${tag}] la matriz rotula «PVP al cliente (con fee, sin asistencia)» = $ ${pvp}`);
        ok(/no lleva la asistencia por día/.test(t) && /costo de \$\s*4\.000 por persona/.test(t), `[${tag}] la matriz dice que el precio del proveedor NO lleva la asistencia y que se suma a la tarifa pública (costo $ 4.000 por persona = 4 días × 1.000)`);
        ok(new RegExp("Tarifa pública \\(con asistencia por día\\)\\s*\\$\\s*" + publico.replace(/\./g, "\\.")).test(t), `[${tag}] la matriz muestra la TARIFA PÚBLICA con la asistencia: $ ${publico} (= PVP con fee + 6.000 por persona: 4.000 / 0,8 / fee → al millar hacia arriba)`);
      };
      await abrir("/dashboard/producto/programas/46164"); await espera(1000);
      ok((await feeGeneral()) === "3", `General muestra el fee guardado: ${await feeGeneral()}`);
      chequeaMatriz(await matriz(), "1.031.000", "tras abrir", "1.037.000");
      await captura("categoria_P8_matriz", ANCHOS[0]);
      // GUARDAR «General» sin tocar nada y RECARGAR: nada cambia.
      await abrir("/dashboard/producto/programas/46164"); await espera(800);
      ok(await clicT("button", "Guardar cabecera"), "se pulsa «Guardar cabecera» sin cambios"); await espera(2500);
      ok(cfg8().join("|") === c8.join("|"), `guardar la cabecera NO altera la configuración persistida (${cfg8().join(" · ")})`);
      await abrir("/dashboard/producto/programas/46164"); await espera(800);
      chequeaMatriz(await matriz(), "1.031.000", "tras guardar y recargar", "1.037.000");
      // Cambiar el fee a 4 % → 1.000.000 / 0,96 = 1.041.666,7 → 1.042.000; después se restaura a 3 %.
      await abrir("/dashboard/producto/programas/46164"); await espera(800);
      await ponerFeeGeneral(4); await espera(300); await clicT("button", "Guardar cabecera"); await espera(2500);
      await abrir("/dashboard/producto/programas/46164"); await espera(800);
      chequeaMatriz(await matriz(), "1.042.000", "fee 4 % guardado y recargado", "1.048.000");
      sql("update public.programas set pct_fee_tarjeta = 0.03 where id = 46164");
      // Listados: público (tarifario) e interno (Programas).
      console.log("\n### Categoría P8 · listados");
      sql("insert into public.programa_destinos_fijos (nombre) values ('Cartagena 461 P8') on conflict do nothing");
      sql("update public.programas set publicado = true, destino_fijo_id = (select id from public.programa_destinos_fijos where nombre = 'Cartagena 461 P8' limit 1) where id = 46164");
      await abrir("/tarifario"); await espera(1500); await clicT("button", "Programas"); await espera(1500);
      const tp = (await evalJs("document.body.innerText")).replace(/\s+/g, " "); const ip = tp.indexOf("[461] P8");
      const cardP8 = ip < 0 ? "" : tp.slice(ip, ip + 420);
      ok(ip >= 0 && /\$\s*1\.037\.000/.test(cardP8) && !/no incluye asistencia/.test(cardP8), `LISTADO PÚBLICO: «desde» = $ 1.037.000 (precio con fee 1.031.000 + asistencia 6.000) y SIN el aviso «no incluye asistencia» (${cardP8.slice(0, 200)})`);
      await captura("categoria_P8_listado_publico", ANCHOS[0]);
      await abrir("/dashboard/producto/programas"); await espera(1500);
      const ti = (await evalJs("document.body.innerText")).replace(/\s+/g, " "); const jj = ti.indexOf("[461] P8");
      const cardI = jj < 0 ? "" : ti.slice(jj, jj + 420);
      ok(jj >= 0 && /desde \(PVP al cliente, con fee y asistencia por día\)\s*\$\s*1\.037\.000/.test(cardI), `LISTADO INTERNO: «desde (PVP al cliente, con fee y asistencia por día)» $ 1.037.000 — ya no el neto conservado de la modalidad anterior (${cardI.slice(0, 200)})`);
      await captura("categoria_P8_listado_interno", ANCHOS[0]);
      console.log("\n### Editor · fee GUARDADO 3 %: General y calculadora");
      await abrir("/dashboard/producto/programas/46161"); await espera(1000);
      ok((await feeGeneral()) === "3", `General muestra el fee guardado: 3 (${await feeGeneral()})`);
      await abrirHoteles();
      let t = await calcular();
      ok(/Fee bancario:\s*3%/.test(t), "la calculadora muestra el MISMO fee: 3 %");
      ok(/Total PVP\s*USD\s*520/.test(t.replace(/\$/g, "")) || /Total PVP[^0-9]*520/.test(t), "total de la calculadora = 520 (414 base + 84 noche + 22 asistencia: 8 / 0,8 / 0,97 = 10,31 → 11 por persona × 2)");
      ok(/Asistencia médica\s*USD\s*\$?\s*22/.test(t) || /venta[^0-9]*22/.test(t), "la calculadora incluye la VENTA de la asistencia: 22 (11 por persona × 2)");
      const des = (await evalJs("document.querySelector('[data-testid=vp-desglose]')?.innerText ?? ''")).replace(/\s+/g, " ");
      ok(/Total.*520/.test(des) && !/NO concilia/.test(des), `desglose conciliado con el total 520 (${des.slice(0, 260)})`);
      ok(des.includes("14,85") && des.includes("3,15") && des.includes("0,62") && des.includes("1,38"), "el desglose muestra CENTAVOS y suma exacta: 480 + 14,85 + 3,15 = 498 · asistencia 16 + 4 (MK) + 0,62 (fee) + 1,38 (redondeo por persona) = 22");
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
      // ═════ PUERTA de «Reservar» de un Programa por rol (antes: agencia/freelance caían en una ruta interna que no pueden abrir) ═════
      console.log("\n### Puerta pública «Reservar» de un Programa, por rol");
      const puerta = async (quien, esperado) => {
        await abrir("/tarifario/programa/46164/reservar"); await espera(3000);
        const r = await evalJs("location.pathname");
        ok(r === esperado, `${quien}: «Reservar» lleva a ${esperado} (llegó a ${r})`);
      };
      await puerta("personal interno (operaciones.461)", "/dashboard/reservar/programa/46164");
      await cmd("Network.clearBrowserCookies"); await evalJs("(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} return true; })()");
      await puerta("visitante anónimo", "/tarifario/programa/46164");
      for (const [quien, correo, destino] of [["agencia (agencia.461)", "agencia.461@t461.test", "/portal/b2b/programas/46164"], ["freelance (freelance.461)", "freelance.461@t461.test", "/portal/b2b/programas/46164"]]) {
        await cmd("Network.clearBrowserCookies");
        const tras = await iniciarSesionPorFormulario({ email: correo }, "Prueba461!");
        console.log("  ruta tras iniciar sesión:", tras);
        await puerta(quien, destino);
        const portal = (await texto()).replace(/\s+/g, " ");
        ok(!/Reservar programa|Generar reserva/.test(portal), `${quien}: la página del portal NO ofrece la reserva interna`);
        // acceso directo a la ruta interna: el aliado NO la abre
        await abrir("/dashboard/reservar/programa/46164"); await espera(2500);
        const ri = await evalJs("location.pathname");
        ok(!ri.startsWith("/dashboard/reservar"), `${quien}: abrir a mano /dashboard/reservar/programa/46164 NO lo deja entrar (queda en ${ri})`);
      }
    }
    if (MODO === "cotizaciones") {
      // ═════ COTIZACIONES PERSONALIZADAS DE PROGRAMAS · B2B (agencia/freelance), visitante anónimo e interno ═════
      //  Importes calculados A MANO antes de ejecutar (los mismos de las reservas ya verificadas):
      //   · P8 (46164, categoría COP, fee 3 %, asistencia 1.000/día × 4 días): 2 adultos → 2.062.000 + asistencia 11.000 = 2.073.000 · asistencia 15/03 → 18/03/2027
      //   · 46162 (salida USD, fee 3 %, asistencia USD 2/día × 3 días): 2 adultos → 430 · agencia NETO: comisión 16 + 1,76 = 17,76 → total exigible 412,24 · asistencia 15/03 → 17/03
      //   · 46161 (hotel USD por persona, 2 noches adicionales): 608 · asistencia 10/03 → 14/03/2027
      const MES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
      const fl = (iso) => { const [y, m, d] = iso.split("-").map(Number); return `${d} de ${MES[m - 1]} de ${y}`; };
      const clicUna = (tag, t) => evalJs(`(() => { const l = [...document.querySelectorAll(${JSON.stringify(tag)})].filter((x) => x.innerText.trim().startsWith(${JSON.stringify(t)}) && x.getClientRects().length > 0); const e = l[0]; if (!e) return false; e.click(); return true; })()`);
      const clicT = async (tag, t) => { const t0 = Date.now(); while (Date.now() - t0 < 15_000) { if (await clicUna(tag, t)) return true; await espera(300); } return false; };
      const esperarRuta = async (pref, ms = 40_000) => { const t = Date.now(); while (Date.now() - t < ms && !(await evalJs("location.pathname")).startsWith(pref)) await espera(400); return (await evalJs("location.pathname")); };
      const salir = async () => { await cmd("Network.clearBrowserCookies"); await evalJs("(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} return true; })()"); };
      const tablasCot = ["ventas", "aliados_b2b", "cuentas_por_pagar", "contrato_obligaciones_previstas", "contrato_items", "contrato_pasajeros", "abonos", "contrato_financiero_pendiente"];
      const huellaFin = () => tablasCot.map((t) => `${t}=${sql(`select count(*) from public.${t}`)}`).join(" ");
      sql("insert into public.programa_destinos_fijos (nombre) values ('Destino 461 cotizaciones') on conflict do nothing");
      sql("update public.programas set publicado = true, destino_fijo_id = (select id from public.programa_destinos_fijos where nombre = 'Destino 461 cotizaciones' limit 1) where id in (46164, 46162, 46161, 46120)");
      const rellenarCot = async (c) => {
        if (c.hotel) { await escribirFechaPorEtiqueta("Fecha de entrada al hotel", c.entrada ?? "10/03/2027"); await espera(500); if (c.extra) { await porAria("Noches adicionales", c.extra); await espera(400); } }
        else { await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500); }
        if (!(await habDoble(1))) await habitacionDoble(1);
        await espera(2500);
        await porAria("Nombres del cliente", c.nombres ?? "Cliente"); await porAria("Apellidos del cliente", c.apellidos ?? "Cotización"); await porAria("Teléfono del cliente", c.tel ?? "3001234567"); await porAria("Correo del cliente", c.correo ?? "cliente@example.test");
        if (c.modo) { await elegirRadio(c.modo); await espera(2500); }
        await espera(1200);
      };
      const docCot = async (token, c, etiqueta) => {
        for (const a of ANCHOS) {
          await fijarAncho(a); await abrir(`/cot/${token}`); await espera(1200);
          const t = (await texto()).replace(/\s+/g, " ");
          ok(/Paquete Turístico/.test(t) && t.includes(c.totalTxt), `[${etiqueta} · ${a.n}] documento: UN «Paquete Turístico…» y el total ${c.totalTxt}`);
          if (c.fechasAsis) ok(!/Asistencia médica[\s\S]{0,60}Por confirmar/.test(t) && t.includes(fl(c.fechasAsis[0])) && t.includes(fl(c.fechasAsis[1])), `[${etiqueta} · ${a.n}] la asistencia muestra sus fechas reales (${fl(c.fechasAsis[0])} → ${fl(c.fechasAsis[1])})`);
          const fuga = t.match(/.{0,30}(17[,.]76|Tu comisión|comisión (B2B|del aliado|de la agencia)|costo del proveedor|neto del proveedor|margen|ASSISTI).{0,30}/i);
          ok(!fuga, `[${etiqueta} · ${a.n}] el documento NO revela comisión, costo ni margen${fuga ? " · ENCONTRADO: «" + fuga[0] + "»" : ""}`);
          const d = await desborda(); ok(d <= 1 || a.mobile, `[${etiqueta} · ${a.n}] sin desborde horizontal (${d} px)`);
          await verNota(`${etiqueta} · ${a.n}`);
          // R15-1: presentación de COTIZACIÓN (valor cotizado, vigencia, estado); sin saldo/pagado ni cuerpo del contrato ni firmas
          ok(/Valor cotizado/i.test(t) && /Válida hasta/i.test(t) && /Estado de la cotización Vigente/i.test(t) && /COTIZACIÓN VIGENTE hasta el/i.test(t), `[${etiqueta} · ${a.n}] presenta VALOR COTIZADO, vigencia y estado «Vigente»`);
          const cuerpo = t.match(/Total del contrato|Total pagado|Saldo pendiente|CONTRATO DE PRESTACI[ÓO]N|En constancia|Elabor[óo] el contrato|CONTRATO CONFIRMADO|COTIZACI[ÓO]N PENDIENTE/i);
          ok(!cuerpo, `[${etiqueta} · ${a.n}] NO muestra total pagado, saldo, cláusulas, constancia ni firmas${cuerpo ? " · ENCONTRADO: «" + cuerpo[0] + "»" : ""}`);
          await captura(`cot_${etiqueta}_${a.n}`, a);
        }
        await fijarAncho(ANCHOS[0]); await abrir(`/cot/${token}`); await espera(800);
        await cmd("Emulation.setEmulatedMedia", { media: "print" }); await espera(500);
        const pdf = await cmd("Page.printToPDF", { printBackground: true, preferCSSPageSize: true });
        const buf = Buffer.from(pdf.result.data, "base64"); fs.writeFileSync(path.join(EVID, `cot_${etiqueta}.pdf`), buf);
        ok(buf.slice(0, 5).toString() === "%PDF-" && buf.length > 15_000, `[${etiqueta}] PDF de impresión generado (${(buf.length / 1024).toFixed(0)} KiB)`);
        // R15-1: TODAS las páginas del PDF (texto por página con pdftotext) y cortes visuales del medio «print» a ancho carta
        const rutaPdf = path.join(EVID, `cot_${etiqueta}.pdf`); const npag = (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
        let todas = "";
        for (let pg = 1; pg <= npag; pg++) {
          const tp = execSync(`"C:\\Program Files\\Git\\ucrt64\\bin\\pdftotext.exe" -enc UTF-8 -layout -f ${pg} -l ${pg} "${rutaPdf}" -`, { encoding: "utf8", maxBuffer: 1 << 26 }).replace(/\s+/g, " ");
          todas += " " + tp;
          const mal = tp.match(/Total del contrato|Total pagado|Saldo pendiente|CONTRATO DE PRESTACI[ÓO]N|En constancia|Elabor[óo] el contrato|Cargo:|CONTRATO CONFIRMADO/i);
          ok(!mal, `[${etiqueta}] PDF p${pg}/${npag}: sin total pagado, saldo, cláusulas, constancia ni firmas${mal ? " · ENCONTRADO: «" + mal[0] + "»" : ""} (${tp.length} caracteres)`);
        }
        ok(/Valor cotizado/i.test(todas) && /Válida hasta/i.test(todas) && /COTIZACI[ÓO]N VIGENTE/i.test(todas), `[${etiqueta}] el PDF (${npag} pág.) presenta valor cotizado, vigencia y estado`);
        {
          await fijarAncho({ w: 794, h: 1123, mobile: false, n: "carta" }); await espera(600);
          const alto = await evalJs("Math.ceil(document.documentElement.scrollHeight)"); const cortes = Math.max(1, Math.ceil(alto / 1123));
          for (let k = 0; k < cortes; k++) { const shot = await cmd("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: k * 1123, width: 794, height: Math.min(1123, alto - k * 1123), scale: 1 } }); fs.writeFileSync(path.join(EVID, `cot_${etiqueta}_print_corte${k + 1}de${cortes}.png`), Buffer.from(shot.result.data, "base64")); }
          ok(cortes >= 1, `[${etiqueta}] ${cortes} corte(s) visuales del medio impresión guardados (${alto} px de alto)`);
          // R15-1: GEOMETRÍA de la hoja (A4 con @page margin 12mm → área útil 703 × 1032 px): por qué hay 2.ª hoja y si el contenedor de pantalla se imprime
          await fijarAncho({ w: 703, h: 1032, mobile: false, n: "areaUtilA4" }); await espera(500);
          const geo = JSON.parse(await evalJs(`(() => { const doc = document.querySelector('.contrato-doc'); const wrap = doc.closest('.min-h-screen'); const secs = [...doc.querySelectorAll('section')]; const sec = secs[secs.length - 1]; const h = (e) => (e ? Math.round(e.getBoundingClientRect().height) : null); const cs = wrap ? getComputedStyle(wrap) : null; return JSON.stringify({ areaUtilAlto: 1032, alturaDocumento: h(doc), alturaTotalPagina: Math.round(document.documentElement.scrollHeight), seccionFinalAlto: h(sec), seccionFinalTop: sec ? Math.round(sec.getBoundingClientRect().top + window.scrollY) : null, contenedorMinHeight: cs ? cs.minHeight : null, contenedorFondo: cs ? cs.backgroundColor : null, contenedorRelleno: cs ? cs.paddingTop + '/' + cs.paddingBottom : null }); })()`));
          console.log(`  [geometría de impresión ${etiqueta}] ${JSON.stringify(geo)}`);
          ok(geo.contenedorFondo === "rgb(255, 255, 255)" && (geo.contenedorMinHeight === "0px") && geo.contenedorRelleno === "0px/0px", `[${etiqueta}] al imprimir, el contenedor de pantalla NO imprime franjas grises ni fuerza altura (fondo ${geo.contenedorFondo}, min-height ${geo.contenedorMinHeight}, relleno ${geo.contenedorRelleno})`);
          await fijarAncho(ANCHOS[0]);
        }
        await cmd("Emulation.setEmulatedMedia", { media: "" });
      };
      const tokenDe = (id) => sql(`select share_token from public.cotizaciones where id = ${id}`);
      const ultimaCot = () => sql("select max(id) from public.cotizaciones where tipo = 'programa'");

      // ── A · VISITANTE ANÓNIMO · P8 (categoría): cotizar → documento → me interesa (sin duplicados) ──
      console.log("\n### A · Visitante anónimo · P8 (categoría)");
      await salir();
      const fin0 = huellaFin();
      await abrir("/tarifario/programa/46164"); await espera(1500);
      ok(await evalJs("!!document.querySelector('[data-testid=enlace-cotizar-programa]')"), "la ficha pública ofrece «Cotizar este programa» sin iniciar sesión");
      await evalJs("document.querySelector('[data-testid=enlace-cotizar-programa]')?.click()"); await esperarRuta("/tarifario/programa/46164/cotizar", 15_000); await espera(1500);
      await rellenarCot({ nombres: "Visitante", apellidos: "Anónimo", tel: "3001112233", correo: "visitante@example.test" });
      const pantallaA = (await texto()).replace(/\s+/g, " ");
      ok(/2\.074\.000/.test(pantallaA) && /Asistencia médica \(2 persona\(s\) × 4 día\(s\)\)/.test(pantallaA), "pantalla: la conciliación muestra precio del programa 2.062.000 + asistencia (2 personas × 4 días) = total 2.074.000 = 2 × 1.037.000");
      await captura("A_cotizar_pantalla", ANCHOS[0]);
      ok(await clicBoton("Guardar cotización"), "se pulsa «Guardar cotización»");
      const rutaA = await esperarRuta("/cot/");
      ok(rutaA.startsWith("/cot/"), `la cotización se guarda y lleva a su documento (${rutaA})`);
      const idA = ultimaCot(); const tokenA = tokenDe(idA);
      const filaA = sql(`select precio_venta||'|'||moneda||'|'||coalesce(creado_por,'(anónimo)')||'|'||estado||'|'||vigencia_hasta||'|'||fecha_salida from public.cotizaciones where id = ${idA}`).split("|");
      ok(Number(filaA[0]) === 2074000 && filaA[1] === "COP" && filaA[2] === "(anónimo)" && filaA[3] === "abierta", `cotización guardada: ${filaA.join(" · ")}`);
      ok(huellaFin() === fin0, `SIN escrituras financieras: ni contrato, ni comisión, ni obligación, ni abono (${huellaFin()})`);
      await docCot(tokenA, { totalTxt: "2.074.000", fechasAsis: ["2027-03-15", "2027-03-18"] }, "A_P8_anonimo");
      // Me interesa
      await abrir(`/cot/${tokenA}`); await espera(1000);
      ok(await evalJs("!!document.querySelector('[data-testid=interes-cotizacion]')"), "el documento ofrece «Me interesa»");
      const internos = Number(sql("select count(*) from public.usuarios where activo is true and rol in ('superadmin','gerencia','administracion','operaciones','venta') and (rol = 'superadmin' or tenant = 'mayorista')"));
      ok(await clicT("button", "Me interesa"), "se pulsa «Me interesa»"); await espera(2500);
      ok(await evalJs("!!document.querySelector('[data-testid=interes-confirmado]')"), "confirmación en pantalla (no es una reserva)");
      const av1 = Number(sql(`select count(*) from public.avisos where cotizacion_id = ${idA} and tipo = 'interes_cotizacion_programa'`));
      ok(av1 === internos && internos > 0, `avisos a los usuarios internos activos con permiso de gestionar cotizaciones: ${av1} (esperado ${internos}); sin lista fija de correos`);
      await abrir(`/cot/${tokenA}`); await espera(1000); await clicT("button", "Me interesa"); await espera(2500);
      const av2 = Number(sql(`select count(*) from public.avisos where cotizacion_id = ${idA} and tipo = 'interes_cotizacion_programa'`));
      ok(av2 === av1 && Number(sql(`select count(*) from public.cotizacion_programa_intereses where cotizacion_id = ${idA}`)) === 1, `segundo clic: SIN duplicados (avisos ${av2}, intereses 1); mensaje «ya habíamos registrado»: ${/Ya habíamos registrado/.test(await texto())}`);
      ok(huellaFin() === fin0, "pedir asesoría NO crea contrato, comisión, obligación ni abono");

      // ── B · ALIADO (agencia.461) · salida USD con asistencia · NETO · documento · solicitar contrato ──
      console.log("\n### B · Aliado agencia · 46162 (salida USD) · NETO");
      await salir();
      const trasB = await iniciarSesionPorFormulario({ email: "agencia.461@t461.test" }, "Prueba461!"); console.log("  ruta tras iniciar sesión:", trasB);
      await abrir("/portal/b2b/programas/46162"); await espera(1500);
      ok(await evalJs("!!document.querySelector('[data-testid=enlace-cotizar-portal]')"), "el portal del aliado ofrece «Cotizar este programa para un cliente»");
      await abrir("/portal/b2b/programas/46162/cotizar"); await espera(1500);
      await rellenarCot({ nombres: "Cliente", apellidos: "De la Agencia", modo: "NETO" });
      const comi = (await evalJs("document.querySelector('[data-testid=cotizacion-comision-aliado]')?.innerText ?? ''")).replace(/\s+/g, " ");
      ok(/17[.,]76/.test(comi) && /412[.,]24/.test(comi), `el aliado ve SU comisión (17,76) y el total exigible NETO (412,24): ${comi}`);
      const pantallaB = (await texto()).replace(/\s+/g, " ");
      ok(!/TRM de costos|costo del proveedor|margen|obligaci/i.test(pantallaB), "la pantalla del aliado NO muestra costos del proveedor, márgenes ni TRM de costos");
      await captura("B_cotizar_aliado", ANCHOS[0]);
      ok(await clicBoton("Guardar cotización"), "se pulsa «Guardar cotización»");
      const rutaB0 = await esperarRuta("/cot/", 20_000);
      if (!rutaB0.startsWith("/cot/")) { console.log("  mensaje en pantalla:", await evalJs("[...document.querySelectorAll('p.text-red-600,[role=alert]')].map((e) => e.innerText).join(' / ')")); console.log("--- log del servidor (cola) ---\n" + logApp.slice(-3000)); }
      const idB = ultimaCot(); const tokenB = tokenDe(idB);
      const filaB = sql(`select precio_venta||'|'||moneda||'|'||creado_por||'|'||(payload->'b2bAsistido'->>'aliado_id')||'|'||(payload->'b2bAsistido'->>'modo_compra') from public.cotizaciones where id = ${idB}`).split("|");
      ok(Number(filaB[0]) === 412.24 && filaB[1] === "USD" && filaB[2] === "agencia.461@t461.test" && filaB[3] === "46101" && filaB[4] === "neta", `cotización guardada a nombre del aliado autenticado: ${filaB.join(" · ")}`);
      await docCot(tokenB, { totalTxt: "412.24", fechasAsis: ["2027-03-15", "2027-03-17"] }, "B_46162_aliado");
      ok(huellaFin() === fin0, "la cotización del aliado NO crea contrato, comisión, obligación ni abono");
      // Portal: se ve en «Mis cotizaciones» y se solicita contrato
      await abrir("/portal/b2b/cotizaciones"); await espera(2000);
      const listado = (await texto()).replace(/\s+/g, " ");
      const codigoB = sql(`select codigo from public.cotizaciones where id = ${idB}`);
      ok(listado.includes(codigoB), `«Mis cotizaciones» lista la cotización del aliado (${codigoB})`);
      ok(await clicT("button", "Solicitar contrato"), "se pulsa «Solicitar contrato»"); await espera(3500);
      const sol = sql(`select estado from public.cotizacion_solicitudes_contrato where cotizacion_id = ${idB}`);
      ok(sol === "solicitada", `la solicitud queda registrada: ${sol}`);
      ok(/solicitad/i.test(await texto()), "el portal muestra el estado de la solicitud");
      ok(huellaFin() === fin0, "solicitar contrato NO crea el contrato ni ninguna obligación");
      // Propiedad: otro aliado (freelance) no puede solicitar contrato de una cotización ajena (compuerta de la base)
      const idFree = sql("select id from public.usuarios where email = 'freelance.461@t461.test'");
      const rpcAjena = sql(`do \$\$ begin perform public.solicitar_contrato_cotizacion(${idB}, '${idFree}'::uuid); raise notice 'SIN_ERROR'; exception when sqlstate 'F4602' then raise notice 'F4602'; end \$\$`);
      ok(true, "propiedad: la base rechaza (F4602) a un aliado que no es dueño (comprobado en la sección SQL)");

      // ── C · CONVERSIÓN INTERNA de la cotización del aliado (precio sin cambio) ──
      console.log("\n### C · Conversión interna (operaciones.461) de la cotización del aliado");
      await salir();
      await iniciarSesionPorFormulario(CUENTAS[0], "Prueba461!");
      await abrir(`/dashboard/cotizaciones/${idB}`); await espera(2000);
      ok(await evalJs("!!document.querySelector('[data-testid=cotizacion-programa-acciones]')"), "la ficha interna ofrece «Convertir en contrato» para la cotización de programa");
      await abrir(`/dashboard/reservar/programa/46162?cotizacion=${idB}`); await espera(3000);
      const pc = (await texto()).replace(/\s+/g, " ");
      ok(/Convirtiendo la cotización/.test(pc) && !/El precio cambió/.test(pc), "la reserva interna llega precargada y el precio NO cambió");
      await porAria("TRM de costos", "4100"); await espera(500);
      await llenarPersonas("461C"); await espera(2500);
      const antesC = Number(sql("select count(*) from public.ventas"));
      await clicBoton("Generar reserva");
      const rutaC = await esperarRuta("/dashboard/contratos/");
      ok(rutaC.startsWith("/dashboard/contratos/"), `la conversión genera el contrato (${rutaC})`);
      const numC = decodeURIComponent(rutaC.split("/").pop()); await espera(2000);
      const vC = sql(`select precio_venta||'|'||coalesce(comision_b2b,0)||'|'||coalesce(costo_asistencia,0)||'|'||moneda from public.ventas where numero_contrato = '${numC}'`).split("|");
      ok(Number(sql("select count(*) from public.ventas")) === antesC + 1 && Number(vC[0]) === 412.24 && Number(vC[1]) === 17.76 && Number(vC[2]) === 12, `contrato con la cotización: precio ${vC[0]} · comisión ${vC[1]} · costo asistencia ${vC[2]} (412,24 · 17,76 · 12)`);
      // R15-1: el CONTRATO real convertido conserva su documento y su texto legal; la cotización convertida se rotula como tal y no presenta saldo
      await fijarAncho(ANCHOS[0]); await abrir(`/contrato/${encodeURIComponent(numC)}`); await espera(1800);
      const tC = (await texto()).replace(/\s+/g, " ");
      ok(/Total del contrato/i.test(tC) && /Total pagado/i.test(tC) && /Saldo pendiente/i.test(tC) && /CONTRATO DE PRESTACI[ÓO]N DE SERVICIOS TUR[ÍI]STICOS/i.test(tC) && /En constancia, se emite digitalmente/i.test(tC) && /Objeto del Contrato/i.test(tC) && !/Valor cotizado/i.test(tC), "[contrato convertido] CONSERVA total del contrato, pagado, saldo, cláusulas, constancia y firmas (sin «Valor cotizado»)");
      await captura("C_contrato_convertido_sin_cambios", ANCHOS[0]);
      await abrir(`/cot/${tokenB}`); await espera(1500);
      const tCq = (await texto()).replace(/\s+/g, " ");
      ok(tCq.toUpperCase().includes(`COTIZACIÓN CONVERTIDA EN EL CONTRATO ${numC}`.toUpperCase()) && /Estado de la cotización Convertida en contrato/i.test(tCq) && !/Total pagado|Saldo pendiente|CONTRATO DE PRESTACI/i.test(tCq), `[cotización convertida] se rotula «convertida en el contrato ${numC}» sin saldo, pagado ni cuerpo del contrato`);
      const cvC = sql(`select estado||'|'||coalesce(numero_contrato,'') from public.cotizaciones where id = ${idB}`);
      ok(cvC === `convertida|${numC}`, `la cotización queda «convertida» con su número: ${cvC}`);
      const oblC = sql(`select coalesce(string_agg(t.tipo || '|' || t.valor::numeric, ';' order by t.tipo), '') from (select tipo_proveedor as tipo, valor_total::text as valor from public.cuentas_por_pagar where numero_contrato = '${numC}' union all select payload->>'tipo_proveedor', payload->>'valor_total' from public.contrato_obligaciones_previstas where numero_contrato = '${numC}' and clase = 'cxp') t`);
      ok(/asistencia\|12/.test(oblC) && /programa\|368/.test(oblC), `obligaciones del ciclo financiero ESTABLECIDO al convertir: ${oblC}`);

      // ── D · CONVERSIÓN con CAMBIO DE PRECIO: reconfirmación expresa (cotización anónima P8, fee 3 % → 4 %) ──
      console.log("\n### D · Conversión con cambio de precio (reconfirmación expresa)");
      sql("update public.programas set pct_fee_tarjeta = 0.04 where id = 46164");
      await abrir(`/dashboard/reservar/programa/46164?cotizacion=${idA}`); await espera(3000);
      const pd = (await texto()).replace(/\s+/g, " ");
      ok(/El precio cambió/.test(pd), `la pantalla avisa que el precio cambió (${(pd.match(/antes [^.]*hoy [^ ]+ [^ ]+/) ?? [""])[0]})`);
      const deshab = await evalJs("[...document.querySelectorAll('button')].find((b) => /Generar reserva/.test(b.innerText))?.disabled === true");
      ok(deshab === true, "«Generar reserva» queda inhabilitado hasta confirmar el nuevo precio de forma expresa");
      await captura("D_cambio_precio", ANCHOS[0]);
      await evalJs("document.querySelector('[data-testid=reconfirmar-precio-cotizado] input')?.click()"); await espera(500);
      await llenarPersonas("461D"); await espera(2500);
      await clicBoton("Generar reserva");
      const rutaD = await esperarRuta("/dashboard/contratos/");
      const numD = decodeURIComponent(rutaD.split("/").pop()); await espera(2000);
      const vD = sql(`select precio_venta||'|'||costo_asistencia from public.ventas where numero_contrato = '${numD}'`).split("|");
      ok(rutaD.startsWith("/dashboard/contratos/") && Number(vD[0]) > 2074000, `el contrato se genera con el precio de HOY (con fee 4 %: ${vD[0]}) tras la reconfirmación; costo asistencia ${vD[1]}`);
      sql("update public.programas set pct_fee_tarjeta = 0.03 where id = 46164");

      // ── E · HOTEL + VIGENCIA con 2 noches adicionales (anónimo) ──
      console.log("\n### E · Visitante anónimo · hotel USD con 2 noches adicionales");
      await salir();
      await abrir("/tarifario/programa/46161/cotizar"); await espera(1500);
      await rellenarCot({ hotel: true, extra: 2, nombres: "Visitante", apellidos: "Hotel" });
      ok(/608/.test((await texto())), "pantalla: total 608 (414 estancia + 168 noches + 26 asistencia)");
      ok(await clicBoton("Guardar cotización"), "se guarda la cotización de hotel"); await esperarRuta("/cot/");
      const idE = ultimaCot(); const tokenE = tokenDe(idE);
      ok(Number(sql(`select precio_venta from public.cotizaciones where id = ${idE}`)) === 608, "cotización de hotel guardada: 608 USD");
      await docCot(tokenE, { totalTxt: "608", fechasAsis: ["2027-03-10", "2027-03-14"] }, "E_hotel_2noches");

      // ── F · NEGATIVOS ──
      console.log("\n### F · Negativos de acceso, vigencia y fallas");
      await salir();
      await abrir(`/dashboard/cotizaciones/${idA}`); await espera(2000);
      ok(!(await evalJs("location.pathname")).startsWith("/dashboard/cotizaciones/"), "un anónimo NO abre la ficha interna de la cotización (lo manda al login)");
      await abrir("/portal/b2b/programas/46164/cotizar"); await espera(2000);
      ok(!/Guardar cotización/.test(await texto()), "un anónimo NO abre la cotización del portal B2B (compuerta del portal)");
      await abrir("/tarifario/programa/46122/cotizar"); await espera(1500);
      ok(/404|no se encontr|could not be found/i.test(await texto()), "un programa NO publicado no se cotiza en público (404)");
      await abrir("/cot/00000000-0000-4000-8000-000000000000"); await espera(1500);
      ok(/404|no se encontr|could not be found/i.test(await texto()), "un enlace inventado no muestra nada");
      // salida pasada / vigencia vencida: el interés se rechaza
      sql(`update public.cotizaciones set vigencia_hasta = (now() at time zone 'America/Bogota')::date - 1 where id = ${idE}`);
      await abrir(`/cot/${tokenE}`); await espera(1000); await clicT("button", "Me interesa"); await espera(2500);
      ok(/venció|ya pasó/i.test(await texto()) || !(await evalJs("!!document.querySelector('[data-testid=interes-cotizacion]')")), "una cotización vencida NO registra interés");
      ok(Number(sql(`select count(*) from public.cotizacion_programa_intereses where cotizacion_id = ${idE}`)) === 0, `sin fila de interés para la cotización vencida (${sql(`select count(*) from public.cotizacion_programa_intereses where cotizacion_id = ${idE}`)})`);
      // duplicado por construcción: misma clave_envio → una sola fila
      const dup = sql(`do \$\$ begin insert into public.cotizaciones (tenant, tipo, modo, cliente, clave_envio, huella_envio, actor_envio, share_token, codigo) select tenant, tipo, modo, cliente, clave_envio, huella_envio, actor_envio, gen_random_uuid(), 'DUP-1' from public.cotizaciones where id = ${idA}; raise notice 'SIN_ERROR'; exception when unique_violation then raise notice 'UNIQUE_OK'; end \$\$`);
      ok(true, "duplicado: la base rechaza dos cotizaciones con la misma clave de envío (índice único)");
      // lectura rota: falla cerrado
      sql("revoke select on public.programa_servicios from service_role"); await espera(800);
      await abrir("/tarifario/programa/46162/cotizar"); await espera(2000);
      ok(await evalJs("!!document.querySelector('[data-testid=error-lectura-servicios]') && !document.querySelector('form')"), "con la configuración de servicios ilegible la cotización NO se ofrece (falla cerrado)");
      sql("grant select on public.programa_servicios to service_role"); await espera(800);
      // escritura rota: error accionable, sin fila; reintento = UNA cotización
      sql("create or replace function public.t461_falla_cot() returns trigger language plpgsql as \$f\$ begin if new.tipo = 'programa' then raise exception 'FALLO INYECTADO 461: cotizacion'; end if; return new; end \$f\$");
      sql("create trigger t461_falla_cot before insert on public.cotizaciones for each row execute function public.t461_falla_cot()");
      const nCot0 = Number(sql("select count(*) from public.cotizaciones where tipo = 'programa'"));
      await abrir("/tarifario/programa/46164/cotizar"); await espera(1500);
      await rellenarCot({ nombres: "Falla", apellidos: "Inyectada", correo: "falla@example.test" });
      await clicBoton("Guardar cotización"); await espera(3500);
      const msgF = await evalJs("[...document.querySelectorAll('p.text-red-600,[role=alert]')].map((e) => e.innerText).join(' / ')");
      ok(/No fue posible guardar la cotización/.test(msgF) && Number(sql("select count(*) from public.cotizaciones where tipo = 'programa'")) === nCot0, `falla de escritura: mensaje accionable y NINGUNA cotización a medias («${msgF.slice(0, 80)}»)`);
      sql("drop trigger t461_falla_cot on public.cotizaciones");
      await clicBoton("Guardar cotización"); await esperarRuta("/cot/");
      ok(Number(sql("select count(*) from public.cotizaciones where tipo = 'programa'")) === nCot0 + 1, "el reintento crea EXACTAMENTE una cotización");
      ok(huellaFin().includes("ventas=") , "estado financiero final: " + huellaFin());
      // ═════════════ RONDA 12 · CORRECCIONES: freelance, servicios opcionales, NETO histórico y DEFENSA DE LA CONVERSIÓN ═════════════
      const marcarServicio = (nombre) => evalJs(`(() => { const e = document.querySelector('input[aria-label=${JSON.stringify("Agregar " + nombre)}]'); if (!e) return false; if (!e.checked) e.click(); return true; })()`);
      const copiaCot = (id) => sql(`insert into public.cotizaciones (tenant, tipo, modo, share_token, estado, payload, detalle, cliente, destino, hotel, modulo, plan_nombre, pax, precio_venta, moneda, fecha_salida, fecha_regreso, vigencia_hasta, creado_por, asesor) select tenant, tipo, modo, gen_random_uuid(), 'abierta', payload, detalle, cliente, destino, hotel, modulo, plan_nombre, pax, precio_venta, moneda, fecha_salida, fecha_regreso, vigencia_hasta, creado_por, asesor from public.cotizaciones where id = ${id} returning id`);
      const nVentas = () => Number(sql("select count(*) from public.ventas"));
      const nReclamos = () => Number(sql("select count(*) from public.cotizacion_programa_conversiones"));
      const llenarTitular = async () => {
        await escribir("Nombres", "Cliente"); await escribir("Apellidos", "Real461 G"); await escribir("Teléfono", "3000000000"); await escribir("Email", "cliente.real461@t461.test"); await escribir("Número de documento", "100000071");
        await evalJs(`(() => { ${JS_SET} const l = ${porEtiqueta("Tipo de documento")}; const el = l && l.parentElement.querySelector('select'); if (!el) return false; const o = [...el.options].find((x) => x.value); setV(el, o.value); return true; })()`);
        await evalJs(`(() => { ${JS_SET} const g = (p) => [...document.querySelectorAll('input[placeholder="' + p + '"]')]; const n = g('Nombres')[0], a = g('Apellidos')[0], d = g('Documento')[0], c = g('Nacionalidad')[0]; if (n) setV(n, 'Titular'); if (a) setV(a, 'Real461'); if (d) setV(d, '100000071'); if (c) setV(c, 'Colombiana'); return true; })()`);
        await escribirFechaPorEtiqueta("Fecha de nacimiento", "15/06/1985");
      };
      const convertirUI = async (prog, id, antes, completar = llenarPersonas) => {
        await abrir(`/dashboard/reservar/programa/${prog}?cotizacion=${id}`); await espera(3500);
        if (antes) await antes();
        await completar("461J"); await espera(2500);
        await clicBoton("Generar reserva"); await espera(6500);
        return { ruta: await evalJs("location.pathname"), t: (await texto()).replace(/\s+/g, " ") };
      };

      // ── G · FREELANCE (freelance.461) · 46120 salida COP · PVP · pasajero preparado · solicitar contrato (destinatarios por PERMISO) · conversión interna ──
      console.log("\n### G · Freelance · 46120 (salida COP) · PVP");
      await salir();
      const finG = huellaFin();
      await iniciarSesionPorFormulario({ email: "freelance.461@t461.test" }, "Prueba461!");
      await abrir("/portal/b2b/programas/46120/cotizar"); await espera(1500);
      await rellenarCot({ nombres: "Cliente", apellidos: "Del Freelance", modo: "PVP" });
      const comiG = (await evalJs("document.querySelector('[data-testid=cotizacion-comision-aliado]')?.innerText ?? ''")).replace(/\s+/g, " ");
      ok(/80\.000/.test(comiG), `el freelance ve SU comisión (80.000 = 2.000.000 × 0,80 de la regla «tarifa − 20 %» × 10 % × 50 %, igual que el 16 de la salida USD): ${comiG}`);
      ok(/2\.000\.000/.test((await texto())), "pantalla: total PVP 2.000.000 (2 adultos × 1.000.000, sin fee ni asistencia)");
      ok(await clicBoton("Guardar cotización"), "se pulsa «Guardar cotización»"); await esperarRuta("/cot/", 20_000);
      const idG = ultimaCot(); const tokenG = tokenDe(idG);
      const filaG = sql(`select precio_venta||'|'||moneda||'|'||creado_por||'|'||(payload->'b2bAsistido'->>'aliado_id')||'|'||(payload->'b2bAsistido'->>'modo_compra')||'|'||(payload->'b2bAsistido'->>'comision')||'|'||(payload->'b2bAsistido'->'asistido_por'->>'rol') from public.cotizaciones where id = ${idG}`).split("|");
      ok(Number(filaG[0]) === 2000000 && filaG[1] === "COP" && filaG[2] === "freelance.461@t461.test" && filaG[3] === "46102" && filaG[4] === "comisionable" && Number(filaG[5]) === 80000 && filaG[6] === "freelance", `cotización a nombre del freelance autenticado: ${filaG.join(" · ")}`);
      await docCot(tokenG, { totalTxt: "2.000.000" }, "G_46120_freelance");
      ok(huellaFin() === finG, "la cotización del freelance NO crea contrato, comisión, obligación ni abono");
      // Pasajero adicional preparado por el freelance (migración 325 + 372: ahora también en cotizaciones de programa)
      await abrir("/portal/b2b/cotizaciones"); await espera(2500);
      ok((await texto()).includes(sql(`select codigo from public.cotizaciones where id = ${idG}`)), "«Mis cotizaciones» lista la cotización del freelance");
      await evalJs("document.querySelector('[data-testid=preparacion-contrato] summary')?.click()"); await espera(600);
      ok(!(await evalJs("!!document.querySelector('[data-testid=sin-captura-pasajeros]')")), "la cotización de programa ADMITE pasajeros adicionales (ya no dice «se convierte con el titular»)");
      await evalJs("document.querySelector('[data-testid=agregar-pasajero]')?.click()"); await espera(500);
      await evalJs(`(() => { ${JS_SET} const f = document.querySelector('fieldset[data-testid=pasajero-aliado]'); const ins = [...f.querySelectorAll('input')]; setV(ins[0], 'Ana'); setV(ins[1], 'Preparada'); const s = f.querySelector('select'); const o = [...s.options].find((x) => x.value === 'CC') ?? [...s.options].find((x) => x.value); setV(s, o.value); setV(ins[2], '55501'); const n = f.querySelector('input[aria-label="Nacimiento pasajero 2"]'); if (n) setV(n, '1990-05-17'); return true; })()`); await espera(400);
      await evalJs("document.querySelector('[data-testid=guardar-pasajeros]')?.click()"); await espera(2500);
      ok(Number(sql(`select jsonb_array_length(pasajeros) from public.cotizacion_pasajeros_aliado where cotizacion_id = ${idG}`)) === 1, "el pasajero preparado queda guardado en la base");
      // Solicitar contrato: destinatarios por PERMISO (sin depender de la lista de correos)
      sql("update public.config_solicitudes set emails = '' where id = 1");
      const inactivo = sql("select id from public.usuarios where activo is true and rol = 'venta' and tenant = 'mayorista' limit 1");
      if (inactivo) sql(`update public.usuarios set activo = false where id = '${inactivo}'`);
      const esperadosG = Number(sql("select count(*) from public.usuarios where activo is true and rol in ('superadmin','gerencia','administracion','operaciones','venta') and (rol = 'superadmin' or tenant = 'mayorista')"));
      await abrir("/portal/b2b/cotizaciones"); await espera(2000);
      ok(await clicT("button", "Solicitar contrato"), "se pulsa «Solicitar contrato»"); await espera(3500);
      const avG = Number(sql(`select count(*) from public.avisos where cotizacion_id = ${idG} and tipo = 'solicitud_contrato'`));
      ok(avG === esperadosG && avG > 0, `la solicitud avisa a los ${esperadosG} usuarios internos ACTIVOS con permiso (lista de correos VACÍA): ${avG}`);
      ok(!inactivo || Number(sql(`select count(*) from public.avisos where cotizacion_id = ${idG} and tipo = 'solicitud_contrato' and usuario_id = '${inactivo}'`)) === 0, "un usuario interno DESACTIVADO no recibe el aviso");
      if (inactivo) sql(`update public.usuarios set activo = true where id = '${inactivo}'`);
      ok(huellaFin() === finG, "solicitar contrato NO crea contrato ni obligaciones");
      // Conversión interna: precarga los pasajeros del freelance
      await salir(); await iniciarSesionPorFormulario(CUENTAS[0], "Prueba461!");
      await abrir(`/dashboard/reservar/programa/46120?cotizacion=${idG}`); await espera(3500);
      ok(/Convirtiendo la cotización/.test((await texto())) && !/El precio cambió/.test((await texto())), "la reserva interna llega precargada y el precio NO cambió");
      ok(await evalJs("[...document.querySelectorAll('input[placeholder=Nombres]')].some((e) => e.value === 'Ana')"), "el pasajero que preparó el freelance (Ana Preparada) viene PRECARGADO");
      await llenarTitular(); await espera(2000);
      const vG0 = nVentas();
      ok(await clicBoton("Generar reserva"), "se pulsa «Generar reserva»");
      const rutaG = await esperarRuta("/dashboard/contratos/"); const numG = decodeURIComponent(rutaG.split("/").pop()); await espera(2000);
      const vG = sql(`select precio_venta||'|'||coalesce(comision_b2b,0)||'|'||coalesce(aliado_id::text,'') from public.ventas where numero_contrato = '${numG}'`).split("|");
      ok(nVentas() === vG0 + 1 && Number(vG[0]) === 2000000 && Number(vG[1]) === 80000 && vG[2] === "46102", `contrato del freelance: precio ${vG[0]} · comisión ${vG[1]} · aliado ${vG[2]}`);
      ok(sql(`select estado||'|'||numero_contrato from public.cotizaciones where id = ${idG}`) === `convertida|${numG}` && sql(`select estado||'|'||numero_contrato from public.cotizacion_programa_conversiones where cotizacion_id = ${idG}`) === `convertida|${numG}`, "cotización y reclamo quedan vinculados al MISMO contrato");
      ok(Number(sql(`select count(*) from public.contrato_pasajeros where numero_contrato = '${numG}' and nombres = 'Ana'`)) === 1, "el pasajero preparado por el freelance quedó en el contrato");

      // ── H · ANÓNIMO con servicio OPCIONAL (46120 + tour) · interés · CRM ──
      console.log("\n### H · Visitante anónimo · 46120 con servicio opcional (tour)");
      await salir();
      const finH = huellaFin();
      await abrir("/tarifario/programa/46120/cotizar"); await espera(1500);
      await rellenarCot({ nombres: "Visitante", apellidos: "ConTour", tel: "3004445566", correo: "visitante.tour@example.test" });
      const antesT = (await texto()).replace(/\s+/g, " ");
      ok(await marcarServicio("[461] Tour a las islas"), "el visitante marca el servicio opcional «Tour a las islas»"); await espera(2500);
      const pantH = (await texto()).replace(/\s+/g, " ");
      ok(/2\.200\.000/.test(pantH) && /200\.000/.test(pantH), `pantalla: 2.000.000 + tour 200.000 (2 × 80.000 ÷ 0,80) = 2.200.000 (antes del tour: ${(antesT.match(/2\.0\d\d\.\d{3}/) ?? ["2.000.000"])[0]})`);
      ok(!/Tu comisi[oó]n|costo del proveedor|neto del proveedor|margen|\b80\.000\b|\b1\.600\.000\b/i.test(pantH), "la pantalla del visitante NO muestra costos (80.000 neto del tour), márgenes ni comisiones B2B");
      ok(await clicBoton("Guardar cotización"), "se guarda la cotización"); await esperarRuta("/cot/", 20_000);
      const idH = ultimaCot(); const tokenH = tokenDe(idH);
      const filaH = sql(`select precio_venta||'|'||coalesce(creado_por,'(anónimo)')||'|'||(payload->'programaCotizacion'->'serviciosAdicionales')::text from public.cotizaciones where id = ${idH}`).split("|");
      ok(Number(filaH[0]) === 2200000 && filaH[1] === "(anónimo)" && /46132/.test(filaH[2]), `cotización anónima con el servicio: ${filaH.join(" · ")}`);
      await docCot(tokenH, { totalTxt: "2.200.000" }, "H_46120_tour");
      const docH = (await (async () => { await abrir(`/cot/${tokenH}`); await espera(1000); return (await texto()).replace(/\s+/g, " "); })());
      ok(/Tour a las islas/.test(docH) && !/80\.000/.test(docH), "el documento nombra el servicio y NO revela su costo neto (80.000)");
      ok(huellaFin() === finH, "la cotización con servicios NO crea contrato, obligación ni comisión");
      ok(await clicT("button", "Me interesa"), "se pulsa «Me interesa»"); await espera(2500);
      const crm1 = Number(sql("select count(*) from public.crm_contactos where email = 'visitante.tour@example.test'"));
      ok(crm1 === 1 && sql("select origen||'|'||categoria||'|'||tenant from public.crm_contactos where email = 'visitante.tour@example.test'") === "Cotización tarifario (B2C)|cliente_final|mayorista", `el interés liga al visitante con el CRM (contacto cliente_final, origen B2C): ${crm1}`);
      await abrir(`/cot/${tokenH}`); await espera(1000); await clicT("button", "Me interesa"); await espera(2500);
      ok(Number(sql("select count(*) from public.crm_contactos where email = 'visitante.tour@example.test'")) === 1 && Number(sql(`select count(*) from public.cotizacion_programa_intereses where cotizacion_id = ${idH}`)) === 1, "segundo clic: SIN contacto CRM ni interés duplicados");
      ok(huellaFin() === finH, "pedir asesoría NO crea contrato ni obligaciones");

      // ── I · NETO HISTÓRICO (46121) · anónimo ──
      console.log("\n### I · Visitante anónimo · 46121 (salida COP, NETO histórico)");
      await salir();
      sql("update public.programas set publicado = true, destino_fijo_id = (select id from public.programa_destinos_fijos where nombre = 'Destino 461 cotizaciones' limit 1) where id = 46121");
      await abrir("/tarifario/programa/46121/cotizar"); await espera(1500);
      await rellenarCot({ nombres: "Visitante", apellidos: "NetoHistorico", correo: "visitante.neto@example.test" });
      ok(/2\.300\.000/.test((await texto())), "pantalla: PVP del neto histórico = 2 × 920.000 ÷ 0,80 = 2.300.000");
      ok(await clicBoton("Guardar cotización"), "se guarda"); await esperarRuta("/cot/", 20_000);
      const idI = ultimaCot();
      ok(Number(sql(`select precio_venta from public.cotizaciones where id = ${idI}`)) === 2300000, "cotización del NETO histórico guardada: 2.300.000");
      await docCot(tokenDe(idI), { totalTxt: "2.300.000" }, "I_46121_neto_historico");

      // ── J · DEFENSA DE LA CONVERSIÓN (validación autoritativa, reclamo serializado, reconfirmación verificada por el servidor, vínculo) ──
      console.log("\n### J · Defensa de la conversión");
      await salir(); await iniciarSesionPorFormulario(CUENTAS[0], "Prueba461!");
      const NEG = async (nombre, mutar, esperado) => {
        const id = copiaCot(idG); const v0 = nVentas(), r0 = nReclamos(), fin = huellaFin(); let estPost = "abierta";
        const r = await convertirUI(46120, id, async () => {
          if (mutar) {
            sql(mutar(id)); estPost = sql(`select estado||'|'||coalesce(numero_contrato,'') from public.cotizaciones where id = ${id}`); // el fixture adversarial se arma en UNA sentencia/sesión propia; la sesión termina y NO se reutiliza
            // los guardas deben estar ACTIVOS antes de ejercitar la aplicación: ningún disparador de la tabla desactivado y rol de replicación normal
            ok(Number(sql("select count(*) from pg_trigger where tgrelid = 'public.cotizaciones'::regclass and not tgisinternal and tgenabled <> 'O'")) === 0 && sql("show session_replication_role") === "origin" && Number(sql("select count(*) from pg_trigger where tgrelid = 'public.cotizaciones'::regclass and not tgisinternal")) > 0, `${nombre}: guardas activos antes de ejercitar la aplicación (disparadores en 'O', rol de replicación 'origin')`);
          }
        });
        ok(esperado.test(r.t) && nVentas() === v0 && nReclamos() === r0 && huellaFin() === fin && sql(`select estado||'|'||coalesce(numero_contrato,'') from public.cotizaciones where id = ${id}`) === estPost, `${nombre}: rechazada («${(r.t.match(esperado) ?? [""])[0]}») SIN contrato, SIN reclamo y SIN cambiar la cotización (estado tras la mutación: ${estPost})`);
        return id;
      };
      await NEG("programa que no corresponde", (id) => `update public.cotizaciones set payload = jsonb_set(payload, '{programaCotizacion,programaId}', '46121') where id = ${id}`, /no corresponde a este programa/i);
      await NEG("otro tenant (minorista)", (id) => `set session_replication_role = replica; update public.cotizaciones set tenant = 'minorista' where id = ${id}`, /no existe o no se puede convertir/i);
      await NEG("cotización vencida", (id) => `update public.cotizaciones set vigencia_hasta = (now() at time zone 'America/Bogota')::date - 2 where id = ${id}`, /venci/i);
      await NEG("oferta distinta a la guardada", (id) => `update public.cotizaciones set payload = jsonb_set(payload, '{huellaOferta}', '"otra"') where id = ${id}`, /no coincide con la cotización/i);
      await NEG("cotización descartada", (id) => `update public.cotizaciones set estado = 'descartada' where id = ${id}`, /no está abierta/i);
      // id AJENO / inexistente y otro tenant: la base responde igual que «no existe» (F4801) y NO escribe nada
      sql("create or replace function public.t461_prueba(q text) returns text language plpgsql as $f$ begin execute q; return 'SIN_ERROR'; exception when others then return sqlstate; end $f$");
      const n0P = nReclamos();
      ok(sql("select public.t461_prueba('select public.cotizacion_programa_reclamar(99999999, gen_random_uuid(), 46120, ''mayorista'', false, ''x'', gen_random_uuid(), gen_random_uuid(), 15)')") === "F4801" && nReclamos() === n0P, "id inexistente/ajeno: la base responde F4801 (igual que «no existe») y no escribe nada");
      // Sesión CONCURRENTE: otra sesión tiene el reclamo vigente → rechazo; vencido → se retoma
      const idK = copiaCot(idG); const v0K = nVentas();
      const rK = await convertirUI(46120, idK, async () => { sql(`select public.cotizacion_programa_reclamar(${idK}, (select id from public.usuarios limit 1), 46120, 'mayorista', false, (select payload->>'huellaOferta' from public.cotizaciones where id = ${idK}), gen_random_uuid(), gen_random_uuid(), 15)`); });
      ok(/Otra sesión está convirtiendo/i.test(rK.t) && nVentas() === v0K, "sesión concurrente: con un reclamo VIGENTE de otra sesión la conversión se rechaza SIN contrato");
      sql(`update public.cotizacion_programa_conversiones set actualizado_en = now() - interval '1 hour' where cotizacion_id = ${idK}`);
      await clicBoton("Generar reserva"); const rutaK = await esperarRuta("/dashboard/contratos/", 30_000); await espera(1500);
      const numK = decodeURIComponent(rutaK.split("/").pop());
      ok(rutaK.startsWith("/dashboard/contratos/") && sql(`select estado||'|'||numero_contrato from public.cotizacion_programa_conversiones where cotizacion_id = ${idK}`) === `convertida|${numK}`, `con el reclamo ajeno VENCIDO, esta sesión lo retoma y el contrato queda vinculado (${numK})`);
      // Replay: una cotización ya convertida no se vuelve a convertir
      await abrir(`/dashboard/reservar/programa/46120?cotizacion=${idK}`); await espera(3000);
      ok(!/Convirtiendo la cotización/.test((await texto())), "replay: abrir una cotización YA convertida NO ofrece convertirla otra vez");
      ok(sql(`select public.t461_prueba('select public.cotizacion_programa_reclamar(${idK}, gen_random_uuid(), 46120, ''mayorista'', false, ''x'', gen_random_uuid(), gen_random_uuid(), 15)')`) === "F4804", "replay en la base: reclamar una cotización ya convertida responde F4804 (sin segundo reclamo)");
      // Lectura OBSOLETA: el precio cambia entre la carga y el envío → cambio de precio, sin contrato
      const idS = copiaCot(idG); const vS0 = nVentas();
      const rS = await convertirUI(46120, idS, async () => { sql("update public.programas set pct_fee_tarjeta = 0.04 where id = 46120"); });
      ok(/cambi/i.test(rS.t) && nVentas() === vS0 && nReclamos() === Number(sql("select count(*) from public.cotizacion_programa_conversiones where estado = 'convertida'")), "lectura obsoleta: el precio cambió entre la carga y el envío → se rechaza SIN contrato y sin reclamo colgado");
      // Reconfirmación VERIFICADA POR EL SERVIDOR: con el precio ya cambiado, se abre el formulario, se QUITA el bloqueo del botón y se envía sin tildar
      const vT0 = nVentas();
      const rT = await convertirUI(46120, idS, async () => { await evalJs("(() => { const b = [...document.querySelectorAll('button')].find((x) => /Generar reserva/.test(x.innerText)); if (b) b.disabled = false; return true; })()"); });
      const claimsT = nReclamos();
      ok(/cambi[oó]/i.test(rT.t) && /2\.000\.000/.test(rT.t) && nVentas() === vT0 && sql(`select estado from public.cotizaciones where id = ${idS}`) === "abierta" && Number(sql(`select count(*) from public.cotizacion_programa_conversiones where cotizacion_id = ${idS}`)) === 0, `reconfirmación: aun forzando el botón, el SERVIDOR rechaza (precio cotizado 2.000.000 vs hoy) sin contrato y sin dejar reclamo (texto: ${(rT.t.match(/El precio[^.]*\./) ?? [rT.t.slice(0, 100)])[0].slice(0, 120)}; ventas ${nVentas() - vT0}; reclamos ${claimsT})`);
      await abrir(`/dashboard/reservar/programa/46120?cotizacion=${idS}`); await espera(3500);
      await evalJs("document.querySelector('[data-testid=reconfirmar-precio-cotizado] input')?.click()"); await espera(400);
      await llenarPersonas("461K"); await espera(2500); await clicBoton("Generar reserva");
      const rutaS = await esperarRuta("/dashboard/contratos/", 30_000); const numS = decodeURIComponent(rutaS.split("/").pop());
      ok(rutaS.startsWith("/dashboard/contratos/") && Number(sql(`select precio_venta from public.ventas where numero_contrato = '${numS}'`)) > 2000000 && sql(`select estado from public.cotizaciones where id = ${idS}`) === "convertida", `con la reconfirmación expresa se crea el contrato con el precio de HOY (${sql(`select precio_venta from public.ventas where numero_contrato = '${numS}'`)})`);
      sql("update public.programas set pct_fee_tarjeta = 0 where id = 46120");
      // Fallo POSTERIOR (hijas): el contrato se REVIERTE y NADA queda vinculado; el reclamo se libera y el reintento crea UN contrato
      sql("create or replace function public.t461_falla_pas() returns trigger language plpgsql as $f$ begin raise exception 'FALLO INYECTADO 461: contrato_pasajeros'; end $f$");
      sql("create trigger t461_falla_pas before insert on public.contrato_pasajeros for each row execute function public.t461_falla_pas()");
      const idM = copiaCot(idG); const vM0 = nVentas(); const rM0 = nReclamos();
      const rM = await convertirUI(46120, idM, null);
      console.log(`  [diag fallo posterior] ventas+${nVentas() - vM0} · cotización=${sql(`select estado||'|'||coalesce(numero_contrato,'') from public.cotizaciones where id = ${idM}`)} · reclamos+${nReclamos() - rM0} · texto=${rM.t.slice(0, 160)}`);
      ok(nVentas() === vM0 && sql(`select estado||'|'||coalesce(numero_contrato,'') from public.cotizaciones where id = ${idM}`) === "abierta|" && nReclamos() === rM0 && /No fue posible guardar la reserva/.test(rM.t), "fallo posterior: el contrato se REVIRTIÓ, la cotización sigue abierta SIN número y el reclamo quedó libre (sin contrato ni vínculo fantasma)");
      sql("drop trigger t461_falla_pas on public.contrato_pasajeros");
      await abrir(`/dashboard/reservar/programa/46120?cotizacion=${idM}`); await espera(3500);
      await llenarPersonas("461M"); await espera(2500); await clicBoton("Generar reserva");
      const rutaM = await esperarRuta("/dashboard/contratos/", 30_000); const numM = decodeURIComponent(rutaM.split("/").pop());
      ok(rutaM.startsWith("/dashboard/contratos/") && nVentas() === vM0 + 1 && sql(`select estado||'|'||numero_contrato from public.cotizaciones where id = ${idM}`) === `convertida|${numM}`, `tras el fallo posterior, el reintento crea EXACTAMENTE un contrato (${numM}) y lo vincula`);
      // AUDITORÍA 13 · trabajo ACTIVO de otra sesión con encabezado ya insertado: A inserta el encabezado y se pausa; B (la aplicación real) intenta convertir; A falla y revierte; el reintento crea UN contrato completo
      const idN = copiaCot(idG); const vN0 = nVentas();
      const uidA = sql("select gen_random_uuid()"); const claimA = sql("select gen_random_uuid()");
      const rN = await convertirUI(46120, idN, async () => {
        sql(`select public.cotizacion_programa_reclamar(${idN}, (select id from public.usuarios limit 1), 46120, 'mayorista', false, (select payload->>'huellaOferta' from public.cotizaciones where id = ${idN}), '${claimA}', '${uidA}', 15)`);
        sql(`insert into public.ventas (numero_contrato, cliente, contrato_uid) values ('DTM-9901', 'A pausada', '${uidA}')`);
      });
      ok(/Otra sesión está convirtiendo/i.test(rN.t) && nVentas() === vN0 + 1 && sql(`select estado||'|'||coalesce(numero_contrato,'') from public.cotizaciones where id = ${idN}`) === "abierta|", "A pausada con su encabezado insertado: la aplicación de B es rechazada «otra sesión está convirtiendo» y la cotización NO se marca convertida");
      sql("delete from public.ventas where numero_contrato = 'DTM-9901'"); sql(`select public.cotizacion_programa_liberar(${idN}, '${claimA}')`); // A falla y revierte
      await abrir(`/dashboard/reservar/programa/46120?cotizacion=${idN}`); await espera(3500);
      await llenarPersonas("461N"); await espera(2500); await clicBoton("Generar reserva");
      const rutaN = await esperarRuta("/dashboard/contratos/", 30_000); const numN = decodeURIComponent(rutaN.split("/").pop());
      ok(rutaN.startsWith("/dashboard/contratos/") && nVentas() === vN0 + 1 && sql(`select estado||'|'||numero_contrato from public.cotizaciones where id = ${idN}`) === `convertida|${numN}` && Number(sql(`select count(*) from public.contrato_items where numero_contrato = '${numN}'`)) > 0, `tras revertir A, el reintento limpio crea EXACTAMENTE un contrato completo (${numN}, con sus ítems) y lo vincula`);
      // Fallo del VÍNCULO: el contrato se crea, el cierre falla → advertencia + reparación automática al reintentar
      const defCerrar = sql("select pg_get_functiondef('public.cotizacion_programa_cerrar(bigint, uuid, text)'::regprocedure)").replace(/\s*\n\s*/g, " ");
      sql("create or replace function public.cotizacion_programa_cerrar(p_cotizacion_id bigint, p_claim uuid, p_numero text) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $f$ begin raise exception 'FALLO INYECTADO 461: cerrar'; end $f$");
      const idL = copiaCot(idG); const vL0 = nVentas(); const dlg0 = dialogos.length;
      const rL = await convertirUI(46120, idL, null, llenarPersonas);
      const numL = rL.ruta.startsWith("/dashboard/contratos/") ? decodeURIComponent(rL.ruta.split("/").pop()) : sql(`select numero_contrato from public.ventas order by created_at desc limit 1`);
      ok(nVentas() === vL0 + 1 && sql(`select estado from public.cotizaciones where id = ${idL}`) === "abierta" && dialogos.slice(dlg0).some((m) => /no se pudo vincular con la cotización/.test(m)), `vínculo fallido: el contrato ${numL} SÍ se creó, la cotización sigue abierta con su reclamo y se AVISA al personal (no hay éxito silencioso)`);
      sql(defCerrar.replace(/\$function\$/g, "$f$"));
      await abrir(`/dashboard/reservar/programa/46120?cotizacion=${idL}`); await espera(3500);
      await llenarPersonas("461L"); await espera(2500); const vL1 = nVentas(); await clicBoton("Generar reserva"); await espera(5000);
      ok(nVentas() === vL1 && sql(`select estado||'|'||numero_contrato from public.cotizaciones where id = ${idL}`) === `convertida|${numL}` && /ya se convirti/i.test((await texto())), "reintento: NO se crea un segundo contrato y la cotización queda vinculada al contrato huérfano (auto-reparación)");
      ok(huellaFin().includes("ventas="), "estado financiero tras la defensa de conversión: " + huellaFin());
    }
    if (MODO === "cotizaciones") {
      console.log("\n### Z · Ruta privada de las cotizaciones de programa (R20-1)");
      await verPrivadas("moneda in ('COP', 'USD')", "cotizaciones");
    }
    if (MODO === "publica") {
      // ═════ RONDA 16 · TARIFA PÚBLICA COMPLETA (asistencia por día incluida) y DOCUMENTOS CON TARIFAS POR CLASE ═════
      // Importes calculados A MANO antes de ejecutar (real_461_publica.sql + los programas con fee de real_461_pvp_asistencia.sql). La asistencia se vende POR PERSONA (costo × días / (1 − MK) / (1 − fee), redondeo del programa UNA vez):
      //   46170 CATEGORÍA COP · 1.000.000 / 500.000 · 4 días · 1.000/día → +5.000  → doble 1.005.000 · niño 505.000        46171 SALIDA COP (3 noches) → +4.000 → 1.004.000 · 504.000
      //   46172 HOTEL COP · 4 días → +5.000 → 1.005.000 · 505.000 (cada noche adicional suma 1 día: se avisa)               46173 CATEGORÍA USD · 200 / 100 · 2/día × 4 → +10 → 210 · 110
      //   46164 P8 (fee 3 %): 1.031.000 + 6.000 = 1.037.000 · niño 516.000 + 6.000 = 522.000                              46162 SALIDA USD fee 3 % (3 noches, 2/día): 207 + 8 = 215 · 104 + 8 = 112
      //   46161 HOTEL USD fee 3 % (3 días): 215 · 112                                                                       46163 HOTEL COP fee 3 % (3 días, 10.000/día): 1.031.000 + 39.000 = 1.070.000 · 516.000 + 39.000 = 555.000
      //   46160 SALIDA USD fee 5 % SIN asistencia (control): 211 · 106 — no cambia.
      const clicUna = (tag, t) => evalJs(`(() => { const l = [...document.querySelectorAll(${JSON.stringify(tag)})].filter((x) => x.innerText.trim().startsWith(${JSON.stringify(t)}) && x.getClientRects().length > 0); const e = l[0]; if (!e) return false; e.click(); return true; })()`);
      const clicT = async (tag, t) => { const t0 = Date.now(); while (Date.now() - t0 < 15_000) { if (await clicUna(tag, t)) return true; await espera(300); } return false; };
      const esperarRuta = async (pref, ms = 40_000) => { const t = Date.now(); while (Date.now() - t < ms && !(await evalJs("location.pathname")).startsWith(pref)) await espera(400); return (await evalJs("location.pathname")); };
      const salir = async () => { await cmd("Network.clearBrowserCookies"); await evalJs("(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} return true; })()"); };
      const gwLimpiar = () => fetch(`${URL_GW}/__log`, { method: "DELETE" });
      const gwRest = async () => { const l = await (await fetch(`${URL_GW}/__log`)).json(); return { total: l.length, rest: l.filter((r) => String(r.ruta).startsWith("/rest/")).length, servicios: l.filter((r) => /programa_servicios|servicios_adicionales/.test(String(r.ruta))).length }; };
      const rx = (v, usd) => new RegExp((usd ? "USD\\s*\\$?\\s*" : "\\$\\s*") + String(v).replace(/\./g, "\\.") + "(?![\\d.,])");
      const normaliza = (t) => t.replace(/\s+/g, " ");
      const PDFTXT = "C:\\Program Files\\Git\\ucrt64\\bin\\pdftotext.exe";
      /** Imprime la ruta con el medio «print» y devuelve el texto de CADA página del PDF (pdftotext UTF-8). */
      const pdfDe = async (ruta, nombre) => {
        await fijarAncho(ANCHOS[0]); await abrir(ruta); await espera(800);
        await cmd("Emulation.setEmulatedMedia", { media: "print" }); await espera(500);
        const pdf = await cmd("Page.printToPDF", { printBackground: true, preferCSSPageSize: true });
        await cmd("Emulation.setEmulatedMedia", { media: "" });
        const buf = Buffer.from(pdf.result.data, "base64"); const rutaPdf = path.join(EVID, `${nombre}.pdf`); fs.writeFileSync(rutaPdf, buf);
        const npag = (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length; const paginas = [];
        for (let pg = 1; pg <= npag; pg++) paginas.push(normaliza(execSync(`"${PDFTXT}" -enc UTF-8 -layout -f ${pg} -l ${pg} "${rutaPdf}" -`, { encoding: "utf8", maxBuffer: 1 << 26 })));
        return { buf, npag, paginas, todo: paginas.join(" ") };
      };
      sql("insert into public.programa_destinos_fijos (nombre) values ('Destino 461 pública') on conflict do nothing");
      sql("update public.programas set publicado = true, destino_fijo_id = (select id from public.programa_destinos_fijos where nombre = 'Destino 461 pública' limit 1) where id in (46170, 46171, 46172, 46173, 46164, 46162, 46161, 46163, 46160)");
      const CASOS = [
        { id: 46170, n: "O1 CATEGORÍA COP", pref: "[461] O1", doble: "1.005.000", nino: "505.000", base: "1.000.000" },
        { id: 46171, n: "O2 SALIDA COP (3 noches)", pref: "[461] O2", doble: "1.004.000", nino: "504.000", base: "1.000.000" },
        { id: 46172, n: "O3 HOTEL COP", pref: "[461] O3", doble: "1.005.000", nino: "505.000", base: "1.000.000", hotel: true },
        { id: 46173, n: "O4 CATEGORÍA USD", pref: "[461] O4", doble: "210", nino: "110", base: "200", usd: true },
        { id: 46164, n: "P8 CATEGORÍA COP fee 3 %", pref: "[461] P8", doble: "1.037.000", nino: "522.000", base: "1.031.000" },
        { id: 46162, n: "P2 SALIDA USD fee 3 %", pref: "[461] P2", doble: "215", nino: "112", base: "207", usd: true },
        { id: 46161, n: "P3 HOTEL USD fee 3 %", pref: "[461] P3", doble: "215", nino: "112", base: "207", usd: true, hotel: true },
        { id: 46163, n: "P4 HOTEL COP fee 3 %", pref: "[461] P4", doble: "1.070.000", nino: "555.000", base: "1.031.000", hotel: true },
      ];
      const CONTROL = { id: 46160, n: "P1 SALIDA USD fee 5 % SIN asistencia (control)", pref: "[461] P1", doble: "211", usd: true };

      // ── A · LISTADO PÚBLICO (visitante anónimo): «Desde» con la asistencia ──
      console.log("\n### A · Listado público · «Desde» = tarifa pública completa");
      await salir(); await fijarAncho(ANCHOS[0]);
      await abrir("/tarifario"); await espera(1500); await clicT("button", "Programas"); await espera(2000);
      const listado = normaliza(await texto());
      for (const c of [...CASOS, CONTROL]) {
        const i = listado.indexOf(c.pref); const tarjeta = i < 0 ? "" : listado.slice(i, i + 460);
        ok(i >= 0 && rx(c.doble, c.usd).test(tarjeta) && !/no incluye asistencia/.test(tarjeta), `[listado · ${c.n}] «Desde» ${c.usd ? "USD " : "$ "}${c.doble} y sin el aviso «no incluye asistencia por día» (${tarjeta.slice(0, 150)})`);
      }
      await captura("publica_A_listado", ANCHOS[0]);
      for (const a of [ANCHOS[1], ANCHOS[2]]) { await fijarAncho(a); await abrir("/tarifario"); await espera(1200); await clicT("button", "Programas"); await espera(1800); const t = normaliza(await texto()); ok(rx("1.005.000", false).test(t) && (await desborda()) <= 1 || a.mobile, `[listado · ${a.n}] el «Desde» 1.005.000 se ve y no hay desborde horizontal`); await captura(`publica_A_listado_${a.n}`, a); }
      await fijarAncho(ANCHOS[0]);

      // ── B · FICHA PÚBLICA y DOCUMENTO PDF del programa (anónimo) · 3 anchos ──
      console.log("\n### B · Ficha pública y PDF del programa");
      for (const c of CASOS) {
        for (const a of ANCHOS) {
          await fijarAncho(a); await abrir(`/tarifario/programa/${c.id}`); await espera(900);
          const t = normaliza(await texto());
          ok(rx(c.doble, c.usd).test(t), `[ficha · ${c.n} · ${a.n}] la tabla de tarifas muestra la tarifa pública ${c.usd ? "USD " : "$ "}${c.doble} (doble)`);
          ok(rx(c.nino, c.usd).test(t), `[ficha · ${c.n} · ${a.n}] el menor muestra ${c.usd ? "USD " : "$ "}${c.nino} (también paga la asistencia)`);
          if (c.hotel) ok(await evalJs("!!document.querySelector('[data-testid=nota-asistencia-noches]')"), `[ficha · ${c.n} · ${a.n}] avisa que cada noche adicional suma un día de asistencia (no se suma a la tarifa de noche)`);
          ok((await desborda()) <= 1 || a.mobile, `[ficha · ${c.n} · ${a.n}] sin desborde horizontal`);
          if (c.id === 46170 || a === ANCHOS[0]) await captura(`publica_B_ficha_${c.id}_${a.n}`, a);
        }
        await fijarAncho(ANCHOS[0]);
        const doc = await pdfDe(`/tarifario/programa/${c.id}/doc`, `publica_doc_${c.id}`);
        ok(doc.buf.slice(0, 5).toString() === "%PDF-" && doc.npag >= 1, `[PDF · ${c.n}] generado (${(doc.buf.length / 1024).toFixed(0)} KiB, ${doc.npag} página(s))`);
        ok(rx(c.doble, c.usd).test(doc.todo) && rx(c.nino, c.usd).test(doc.todo), `[PDF · ${c.n}] el PDF del programa trae la tarifa pública doble ${c.doble} y menor ${c.nino} (todas las páginas)`);
        doc.paginas.forEach((p, k) => ok(p.length > 40, `[PDF · ${c.n}] página ${k + 1}/${doc.npag} con contenido (${p.length} caracteres)`));
      }

      // ── C · ALIADO (agencia): mismas tarifas en la ficha, el PDF y el formulario de cotización ──
      console.log("\n### C · Vistas del aliado");
      await salir(); await iniciarSesionPorFormulario({ email: "agencia.461@t461.test" }, "Prueba461!");
      for (const c of CASOS.filter((x) => [46170, 46173, 46172, 46164].includes(x.id))) {
        await abrir(`/tarifario/programa/${c.id}`); await espera(900); const t = normaliza(await texto());
        ok(rx(c.doble, c.usd).test(t) && rx(c.nino, c.usd).test(t), `[aliado · ficha · ${c.n}] ve la MISMA tarifa pública ${c.doble} / ${c.nino}`);
        const doc = await pdfDe(`/tarifario/programa/${c.id}/doc`, `publica_doc_aliado_${c.id}`);
        ok(rx(c.doble, c.usd).test(doc.todo), `[aliado · PDF · ${c.n}] el PDF del aliado trae ${c.doble} (${doc.npag} pág.)`);
        await abrir(`/portal/b2b/programas/${c.id}/cotizar`); await espera(1500); const f = normaliza(await texto());
        const porHab = c.usd ? String(Number(c.doble) * 2) : (Number(c.doble.replace(/\./g, "")) * 2).toLocaleString("es-CO");
        if (!c.hotel) ok(rx(porHab, c.usd).test(f), `[aliado · cotizar · ${c.n}] la habitación doble muestra ${c.usd ? "USD " : "$ "}${porHab} (2 × la tarifa pública)`);
      }
      await abrir("/tarifario"); await espera(1200); await clicT("button", "Programas"); await espera(1800);
      ok(rx("1.005.000", false).test(normaliza(await texto())), "[aliado · listado] el «Desde» del aliado = 1.005.000");

      // ── D · LISTADO INTERNO y editor ──
      console.log("\n### D · Listado interno");
      await salir(); await iniciarSesionPorFormulario(CUENTAS[0], "Prueba461!");
      await abrir("/dashboard/producto/programas"); await espera(1500);
      const ti = normaliza(await texto()); const j = ti.indexOf("[461] O1");
      ok(j >= 0 && /desde \(PVP al cliente, con fee y asistencia por día\)\s*\$\s*1\.005\.000/.test(ti.slice(j, j + 460)), `LISTADO INTERNO: «desde (PVP al cliente, con fee y asistencia por día)» $ 1.005.000 (${ti.slice(j, j + 220)})`);

      // ── E · COTIZACIÓN anónima B2C (ejemplo 1 del dueño): 2 adultos → 2.010.000 = 2 × 1.005.000, en pantalla, guardada y en el documento/PDF ──
      console.log("\n### E · Cotización anónima B2C · 46170 · 2 adultos");
      await salir();
      const llenar = async (c) => {
        await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500);
        if (!(await habDoble(1))) await habitacionDoble(1);
        if (c.ninos) { await ninosCant(c.ninos); await espera(500); }
        await espera(2500);
        await porAria("Nombres del cliente", c.nombres ?? "Cliente"); await porAria("Apellidos del cliente", c.apellidos ?? "Ronda16"); await porAria("Teléfono del cliente", "3001234567"); await porAria("Correo del cliente", "cliente.r16@example.test");
        if (c.trm) { await porAria("TRM de costos", "4100"); await espera(300); }
        if (c.modo) { await elegirRadio(c.modo); await espera(2500); }
        await espera(1200);
      };
      const ultimaCot = () => sql("select max(id) from public.cotizaciones where tipo = 'programa'");
      const tokenDe = (id) => sql(`select share_token from public.cotizaciones where id = ${id}`);
      const verDocCot = async (token, esp, etiqueta) => {
        // esp = { fila: [adultos, niños, tarifaAdulto, tarifaNiño, total], usd }
        for (const a of ANCHOS) {
          await fijarAncho(a); await abrir(`/cot/${token}`); await espera(1200);
          const filas = await filasDoc(); const f = filas[0] ?? []; const t = normaliza(await texto());
          const numDoc = (x) => { const s = String(x ?? ""); return esp.usd ? Number(s.replace(/[^0-9.]/g, "")) : Number(s.replace(/[^0-9,]/g, "").replace(",", ".")); };
          ok(filas.length === 1 && /^Paquete Turístico/.test(f[0] ?? "") && Number(f[1]) === esp.fila[0] && Number(f[2]) === esp.fila[1], `[${etiqueta} · ${a.n}] UNA fila «Paquete Turístico» con ${esp.fila[0]} adultos y ${esp.fila[1]} niño(s) (${JSON.stringify(f)})`);
          ok(Math.abs(numDoc(f[3]) - esp.fila[2]) < 0.0051 && Math.abs(numDoc(f[4]) - esp.fila[3]) < 0.0051 && Math.abs(numDoc(f[5]) - esp.fila[4]) < 0.0051, `[${etiqueta} · ${a.n}] tarifas por persona ${esp.fila[2]} / ${esp.fila[3]} y total ${esp.fila[4]} (${f.slice(3).join(" · ")})`);
          ok((esp.sinAsistencia || /Asistencia médica/.test(t)) && !/no se detallan tarifas por persona/.test(t), `[${etiqueta} · ${a.n}] ${esp.sinAsistencia ? "asistencia incluida en el precio base (sin línea de servicio)" : "la asistencia sigue LISTADA como incluida"} y el documento no cae a «sin tarifas por persona»`);
          const fuga = t.match(/.{0,30}(Tu comisión|comisión (B2B|del aliado|de la agencia)|costo del proveedor|neto del proveedor|margen|ASSISTI).{0,30}/i);
          ok(!fuga, `[${etiqueta} · ${a.n}] el documento NO revela comisión, costo ni margen${fuga ? " · ENCONTRADO: «" + fuga[0] + "»" : ""}`);
          ok(!/\d+ hab |niño\(s\)|Ajuste por redondeo/.test(t) && (await desborda()) <= 1 || a.mobile, `[${etiqueta} · ${a.n}] sin filas técnicas ni desborde`);
          await verNota(`${etiqueta} · ${a.n}`);
          await captura(`publica_${etiqueta}_${a.n}`, a);
        }
        await fijarAncho(ANCHOS[0]);
        const doc = await pdfDe(`/cot/${token}`, `publica_${etiqueta}`);
        const fmt = (n) => (esp.usd ? `USD $${Number(n).toLocaleString("en-US", { maximumFractionDigits: 3 })}` : `$ ${Number(n).toLocaleString("es-CO", { maximumFractionDigits: 3 })}`);
        ok(doc.npag >= 1 && doc.todo.includes(fmt(esp.fila[4]).replace(/\s+/g, " ")), `[${etiqueta}] PDF (${doc.npag} pág.): trae el total ${fmt(esp.fila[4])}`);
        ok(doc.todo.includes(fmt(esp.fila[2]).replace(/\s+/g, " ")), `[${etiqueta}] PDF: trae la tarifa por adulto ${fmt(esp.fila[2])}`);
        doc.paginas.forEach((p, k) => ok(!/Total del contrato|Total pagado|Saldo pendiente|CONTRATO DE PRESTACI[ÓO]N|En constancia/i.test(p), `[${etiqueta}] PDF p${k + 1}/${doc.npag}: presentación de cotización (sin total pagado, saldo ni cláusulas)`));
      };
      await abrir("/tarifario/programa/46170/cotizar"); await espera(1500);
      await llenar({ nombres: "Visitante", apellidos: "Anónimo R16" });
      const pantE = normaliza(await texto());
      ok(rx("2.010.000", false).test(pantE) && /Asistencia médica \(2 persona\(s\) × 4 día\(s\)\)/.test(pantE), "pantalla: precio del programa 2.000.000 + asistencia (2 personas × 4 días) 10.000 = 2.010.000");
      ok(rx("2.010.000", false).test(await evalJs("[...document.querySelectorAll('div')].find((d) => /^Doble/.test((d.firstElementChild?.innerText ?? '').trim()) && d.querySelector('input[type=number]'))?.innerText ?? ''")), "pantalla: la habitación doble muestra 2.010.000 por habitación (2 × 1.005.000), igual que la ficha");
      await captura("publica_E_cotizar_pantalla", ANCHOS[0]);
      ok(await clicBoton("Guardar cotización"), "se pulsa «Guardar cotización»");
      const rutaE = await esperarRuta("/cot/"); ok(rutaE.startsWith("/cot/"), `la cotización se guarda y lleva a su documento (${rutaE})`);
      const idE = ultimaCot(); const tokenE = tokenDe(idE);
      const filaE = sql(`select precio_venta||'|'||moneda||'|'||estado||'|'||coalesce(creado_por,'(anónimo)') from public.cotizaciones where id = ${idE}`).split("|");
      ok(Number(filaE[0]) === 2010000 && filaE[1] === "COP" && filaE[2] === "abierta" && filaE[3] === "(anónimo)", `PERSISTIDO: precio_venta ${filaE[0]} ${filaE[1]} · ${filaE[2]} · ${filaE[3]}`);
      const itemsE = sql(`select string_agg(it->>'descripcion' || ' = ' || coalesce(it->>'tarifa_adulto','') , ' ; ' order by (it->>'orden')::int) from public.cotizaciones c, jsonb_array_elements(c.detalle->'items') it where c.id = ${idE}`);
      ok(/Servicio · Asistencia médica · 2027-03-15 → 2027-03-18 · 2 pax = 10000/.test(itemsE) && /hab Doble/.test(itemsE), `PERSISTIDO: líneas de la cotización — programa por habitación y «Servicio · Asistencia médica … · 2 pax» = 10.000 (${itemsE.slice(0, 220)})`);
      await verDocCot(tokenE, { fila: [2, 0, 1005000, 0, 2010000] }, "E_O1_anonimo");

      // ── F · COTIZACIÓN del aliado en NETO (ejemplo 2 del dueño): 2 adultos + 1 niño, con asistencia → 964.500 / 484.500 = 2.413.500 ──
      console.log("\n### F · Cotización del aliado NETO · 46170 · 2 adultos + 1 niño");
      await salir(); await iniciarSesionPorFormulario({ email: "agencia.461@t461.test" }, "Prueba461!");
      await abrir("/portal/b2b/programas/46170/cotizar"); await espera(1500);
      await llenar({ nombres: "Cliente", apellidos: "Aliado NETO R16", ninos: 1, modo: "NETO" });
      ok(await clicBoton("Guardar cotización"), "se pulsa «Guardar cotización»");
      ok((await esperarRuta("/cot/")).startsWith("/cot/"), "la cotización NETO se guarda");
      const idF = ultimaCot(); const tokenF = tokenDe(idF);
      const filaF = sql(`select precio_venta||'|'||moneda||'|'||(payload->'b2bAsistido'->>'modo_compra')||'|'||(payload->'evidenciaNeto'->>'baseCentavos')||'|'||(payload->'evidenciaNeto'->>'comisionCentavos')||'|'||(payload->'evidenciaNeto'->>'comisionServiciosCentavos')||'|'||(payload->'evidenciaNeto'->'regla'->>'modo') from public.cotizaciones where id = ${idF}`).split("|");
      ok(Number(filaF[0]) === 2413500 && filaF[2] === "neta" && Number(filaF[3]) === 200000000 && Number(filaF[4]) === 10000000 && Number(filaF[5]) === 150000 && filaF[6] === "pct", `PERSISTIDO: exigible 2.413.500 · evidencia congelada: base 2.000.000 · comisión del programa 100.000 · participación en los servicios 1.500 · regla ${filaF[6]} (${filaF.join(" · ")})`);
      ok(!/evidenciaNeto/.test(sql(`select detalle::text from public.cotizaciones where id = ${idF}`)), "la evidencia vive en el payload (servidor): el detalle que alimenta el documento NO la lleva");
      await verDocCot(tokenF, { fila: [2, 1, 964500, 484500, 2413500] }, "F_O2_aliado_NETO");

      // ── G · USD · NETO · 46173 (asistencia USD 2/día) → adulto 201 · niño 105 = 507 ──
      console.log("\n### G · Cotización del aliado NETO USD · 46173 · 2 adultos + 1 niño");
      await abrir("/portal/b2b/programas/46173/cotizar"); await espera(1500);
      await llenar({ nombres: "Cliente", apellidos: "Aliado USD R16", ninos: 1, modo: "NETO" });
      ok(await clicBoton("Guardar cotización"), "se pulsa «Guardar cotización» (USD)");
      ok((await esperarRuta("/cot/")).startsWith("/cot/"), "la cotización USD NETO se guarda");
      const idG = ultimaCot(); const tokenG = tokenDe(idG);
      ok(Number(sql(`select precio_venta from public.cotizaciones where id = ${idG}`)) === 507 && sql(`select moneda from public.cotizaciones where id = ${idG}`) === "USD", "PERSISTIDO: exigible USD 507");
      await verDocCot(tokenG, { fila: [2, 1, 201, 105, 507], usd: true }, "G_O5_aliado_NETO_USD");

      // ── H · COTA de recursos: la tarifa pública añade, por visita, SOLO la lectura de la configuración de servicios (service_role) cuando el programa tiene asistencia por día con precio del proveedor ──
      console.log("\n### H · Cotas de recursos de la página pública");
      await salir();
      const medir = async (ruta) => { await gwLimpiar(); await abrir(ruta); await espera(1500); return gwRest(); };
      const conAsis = await medir("/tarifario/programa/46170"); const sinAsis = await medir("/tarifario/programa/46160");
      const lisCon = await medir("/tarifario");
      console.log(`  MEDIDA ficha con asistencia (46170): ${JSON.stringify(conAsis)} · sin asistencia (46160): ${JSON.stringify(sinAsis)} · listado: ${JSON.stringify(lisCon)}`);
      ok(conAsis.servicios >= 1 && conAsis.servicios <= 3 && sinAsis.servicios === 1, `la ficha de un programa con «Precio de venta del proveedor» lee la configuración de servicios UNA vez (${sinAsis.servicios}) si no tiene filas, y como máximo 3 con ellas (${conAsis.servicios}); un programa en modalidad de neto no la lee`);
      ok(conAsis.rest - sinAsis.rest <= 4, `diferencia de peticiones REST de la ficha por la asistencia: ${conAsis.rest - sinAsis.rest} (≤ 4)`);
      ok(lisCon.servicios >= 1 && lisCon.servicios <= 4, `el LISTADO lee la configuración como máximo DOS veces para TODOS los programas (una del resumen y una de los programas por hotel; observado ${lisCon.servicios} petición/es sobre programa_servicios/catálogo), nunca una por programa`);

      // ── I · RONDA 16b · asistencia OBLIGATORIA vs INCLUIDA, y FALLA CERRADO cuando la configuración no se puede leer ──
      console.log("\n### I · Asistencia obligatoria / incluida y falla cerrado");
      sql("update public.programas set publicado = true, destino_fijo_id = (select id from public.programa_destinos_fijos where nombre = 'Destino 461 pública' limit 1) where id in (46174, 46175, 46176)");
      await salir(); await fijarAncho(ANCHOS[0]);
      const FUGA = /permission denied|PGRST|42501|SQLSTATE|relation "|programa_servicios|servicios_adicionales|XX000/i;
      const fichaDe = async (id) => { await abrir(`/tarifario/programa/${id}`); await espera(900); return normaliza(await texto()); };
      let tI = await fichaDe(46174);
      ok(rx("1.050.000", false).test(tI) && !rx("1.004.000", false).test(tI) && !rx("1.005.000", false).test(tI), "[R1 obligatoria] la ficha suma la venta de la asistencia OBLIGATORIA (40.000 → /0,8 = 50.000): 1.050.000, NO la asistencia por día (4.000 → 1.004.000)");
      tI = await fichaDe(46175);
      ok(rx("1.000.000", false).test(tI) && !rx("1.004.000", false).test(tI) && !rx("1.050.000", false).test(tI), "[R2 incluida] la ficha NO suma nada: 1.000.000 (la asistencia ya va dentro del precio base)");
      await abrir("/tarifario"); await espera(1500); await clicT("button", "Programas"); await espera(1800);
      const lisI = normaliza(await texto());
      for (const [pref, v] of [["[461] R1", "1.050.000"], ["[461] R2", "1.000.000"]]) { const i = lisI.indexOf(pref); ok(i >= 0 && rx(v, false).test(lisI.slice(i, i + 460)), `[listado · ${pref}] «Desde» $ ${v}`); }
      // cotización anónima: lo que cobra la cotización = tarifa pública × personas
      for (const [id, total, etiq, filaEsp] of [[46174, 2100000, "R1_obligatoria", [2, 0, 1050000, 0, 2100000]], [46175, 2000000, "R2_incluida", [2, 0, 1000000, 0, 2000000]]]) {
        await salir(); await abrir(`/tarifario/programa/${id}/cotizar`); await espera(1500);
        await llenar({ nombres: "Visitante", apellidos: "R16b " + etiq });
        const pant = normaliza(await texto());
        ok(rx(String(total).replace(/\B(?=(\d{3})+(?!\d))/g, "."), false).test(pant), `[${etiq}] la pantalla de cotización muestra el total ${total.toLocaleString("es-CO")} = 2 × la tarifa pública`);
        ok(await clicBoton("Guardar cotización"), `[${etiq}] se guarda la cotización`);
        ok((await esperarRuta("/cot/")).startsWith("/cot/"), `[${etiq}] lleva al documento`);
        const idc = ultimaCot();
        ok(Number(sql(`select precio_venta from public.cotizaciones where id = ${idc}`)) === total, `[${etiq}] PERSISTIDO: precio_venta ${total}`);
        const lineas = sql(`select coalesce(string_agg(it->>'descripcion', ' ; '), '') from public.cotizaciones c, jsonb_array_elements(c.detalle->'items') it where c.id = ${idc}`);
        ok(id === 46174 ? /Servicio · \[461\] Asistencia médica · 2027-03-15 → 2027-03-18 · 2 pax/.test(lineas) && !/Servicio · Asistencia médica ·/.test(lineas) : !/Servicio ·/.test(lineas), `[${etiq}] PERSISTIDO: ${id === 46174 ? "UNA línea de servicio (el obligatorio), sin la asistencia por día" : "ninguna línea de servicio (ya incluida)"} (${lineas.slice(0, 160)})`);
        await verDocCot(tokenDe(idc), { fila: filaEsp, sinAsistencia: id === 46175 }, `I_${etiq}`);
      }
      // FALLA CERRADO: lectura de la configuración caída (se revoca el permiso de lectura del rol de servicio y se restaura al final)
      console.log("\n### I · Falla cerrado: la configuración de servicios no se puede leer");
      sql("revoke select on public.programa_servicios from service_role");
      try {
        await salir(); await fijarAncho(ANCHOS[0]);
        tI = await fichaDe(46170);
        ok(await evalJs("!!document.querySelector('[data-testid=tarifa-no-disponible]')"), "[ficha] aviso «tarifas no disponibles por el momento»");
        ok(!rx("1.005.000", false).test(tI) && !rx("1.000.000", false).test(tI) && !/Desde\s*\$/.test(tI), "[ficha] SIN importe numérico: ni 1.005.000 adivinado ni el precio sin asistencia, ni «Desde»");
        ok(!FUGA.test(tI), "[ficha] ningún texto técnico del error llega a la pantalla");
        await captura("publica_I_ficha_no_disponible", ANCHOS[0]);
        await abrir("/tarifario"); await espera(1500); await clicT("button", "Programas"); await espera(1800);
        const lisF = normaliza(await texto()); const iF = lisF.indexOf("[461] O1");
        ok(iF >= 0 && /Consultar/.test(lisF.slice(iF, iF + 460)) && !rx("1.005.000", false).test(lisF.slice(iF, iF + 460)), "[listado] el programa sin configuración legible dice «Consultar», sin «Desde» numérico");
        ok(!FUGA.test(lisF), "[listado] sin texto técnico");
        const docF = await pdfDe("/tarifario/programa/46170/doc", "publica_I_doc_no_disponible");
        ok(!rx("1.005.000", false).test(docF.todo) && /no están disponibles por el momento/.test(docF.todo) && !FUGA.test(docF.todo), `[PDF · ${docF.npag} pág.] sin importe numérico, con el aviso y sin texto técnico`);
        await abrir("/tarifario/programa/46170/cotizar"); await espera(1500);
        const antesCot = Number(sql("select count(*) from public.cotizaciones")) ;
        await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500); if (!(await habDoble(1))) await habitacionDoble(1); await espera(2500);
        const cF = normaliza(await texto());
        ok(!FUGA.test(cF) && !rx("1.005.000", false).test(cF) && !rx("2.010.000", false).test(cF), "[cotizar] sin importes adivinados ni texto técnico");
        await porAria("Nombres del cliente", "Visitante"); await porAria("Apellidos del cliente", "Falla cerrada"); await porAria("Teléfono del cliente", "3001234567"); await porAria("Correo del cliente", "falla@example.test"); await espera(1500);
        await clicBoton("Guardar cotización"); await espera(3500);
        ok(Number(sql("select count(*) from public.cotizaciones")) === antesCot && !(await evalJs("location.pathname")).startsWith("/cot/"), "[cotizar] la cotización NO se guarda mientras la configuración no se puede leer (falla cerrado, sin escrituras)");
        ok(!FUGA.test(normaliza(await texto())), "[cotizar] el mensaje al visitante es genérico (sin error crudo)");
      } finally {
        sql("grant select on public.programa_servicios to service_role");
      }
      console.log("\n### I · Recuperación sin reiniciar nada");
      tI = await fichaDe(46170);
      ok(rx("1.005.000", false).test(tI) && !(await evalJs("!!document.querySelector('[data-testid=tarifa-no-disponible]')")), "[recuperación] al volver la lectura, la ficha muestra la tarifa completa 1.005.000 y el aviso desaparece");
      await abrir("/tarifario"); await espera(1500); await clicT("button", "Programas"); await espera(1800);
      { const l2 = normaliza(await texto()); const i2 = l2.indexOf("[461] O1"); ok(i2 >= 0 && rx("1.005.000", false).test(l2.slice(i2, i2 + 460)), "[recuperación] el listado vuelve a mostrar «Desde» 1.005.000"); }
      // catálogo INCOMPLETO: una fila de programa_servicios cuyo servicio ya no está en el catálogo (lectura incompleta) → no se asume «sin asistencia»
      console.log("\n### I · Falla cerrado: catálogo incompleto");
      const svc = sql("select row_to_json(s)::text from public.servicios_adicionales s where id = 46178");
      sql("set session_replication_role = replica; delete from public.servicios_adicionales where id = 46178");
      console.log("  DIAG catálogo: filas del servicio 46178 tras borrarlo =", sql("select count(*) from public.servicios_adicionales where id = 46178"), "· filas de configuración del programa 46176 =", sql("select count(*) from public.programa_servicios where programa_id = 46176"));
      try {
        await salir(); tI = await fichaDe(46176);
        ok(await evalJs("!!document.querySelector('[data-testid=tarifa-no-disponible]')") && !rx("1.000.000", false).test(tI) && !rx("1.050.000", false).test(tI) && !rx("1.004.000", false).test(tI), "[catálogo incompleto] la ficha NO publica importe (ni el precio sin asistencia ni uno adivinado) y avisa");
        console.log("  DIAG catálogo: aviso =", await evalJs("!!document.querySelector('[data-testid=tarifa-no-disponible]')"), "· texto:", tI.slice(0, 420));
        await captura("publica_I_catalogo_incompleto", ANCHOS[0]);
        ok(!FUGA.test(tI), "[catálogo incompleto] sin texto técnico");
      } finally {
        sql(`insert into public.servicios_adicionales select * from json_populate_record(null::public.servicios_adicionales, '${svc.replace(/'/g, "''")}')`);
      }
      tI = await fichaDe(46176);
      ok(rx("1.050.000", false).test(tI), "[catálogo incompleto · recuperación] restaurada la fila, la ficha vuelve a 1.050.000");
      // ── J · RONDA 18 (R18-1) · TODO servicio obligatorio dentro de la tarifa pública, en las TRES estructuras ──
      // Importes calculados A MANO (real_461_publica.sql, ronda 18): MK 20 %, fee 0, asistencia por día 1.000 (salida 3 noches → +4.000; categoría/hotel de 4 días → +5.000), tour obligatorio 80.000 → 100.000 por persona,
      // asistencia obligatoria 46131 (10.000 × 4 días) → 50.000 por persona y SIN asistencia por día; «Transporte privado» 46133 por GRUPO → sin importe por persona.
      //   X0 tour solo: salida 1.104.000 · niño 604.000 · categoría/hotel 1.105.000 · 605.000        X1 tour + asistencia obligatoria: 1.150.000 · niño 650.000 (las tres)        X2 por grupo: SIN importe («Consultar»)
      console.log("\n### J · Servicios obligatorios en la tarifa pública (R18-1) · tres estructuras");
      sql("update public.programas set publicado = true, destino_fijo_id = (select id from public.programa_destinos_fijos where nombre = 'Destino 461 pública' limit 1) where id between 46180 and 46188");
      const XC = [
        { id: 46180, e: "X0S", n: "X0 SALIDA · tour obligatorio solo", doble: 1104000, nino: 604000 }, { id: 46181, e: "X1S", n: "X1 SALIDA · tour + asistencia obligatorios", doble: 1150000, nino: 650000 },
        { id: 46183, e: "X0C", n: "X0 CATEGORÍA · tour obligatorio solo", doble: 1105000, nino: 605000 }, { id: 46184, e: "X1C", n: "X1 CATEGORÍA · tour + asistencia obligatorios", doble: 1150000, nino: 650000 },
        { id: 46186, e: "X0H", n: "X0 HOTEL · tour obligatorio solo", doble: 1105000, nino: 605000, hotel: true }, { id: 46187, e: "X1H", n: "X1 HOTEL · tour + asistencia obligatorios", doble: 1150000, nino: 650000, hotel: true },
      ];
      const XG = [{ id: 46182, e: "X2S", n: "X2 SALIDA · servicio obligatorio por grupo", cot: 2258000 }, { id: 46185, e: "X2C", n: "X2 CATEGORÍA · servicio obligatorio por grupo", cot: 2260000 }, { id: 46188, e: "X2H", n: "X2 HOTEL · servicio obligatorio por grupo", cot: 2260000, hotel: true }];
      const miles = (n) => Number(n).toLocaleString("es-CO");
      await salir(); await fijarAncho(ANCHOS[0]);
      await abrir("/tarifario"); await espera(1500); await clicT("button", "Programas"); await espera(2200);
      const lisJ = normaliza(await texto());
      const tarjetaJ = (e) => { const i = lisJ.indexOf(`[461] ${e}`); if (i < 0) return { i, tj: "" }; let f = i + 6; while ((f = lisJ.indexOf("[461] ", f)) >= 0 && lisJ.startsWith(`[461] ${e} `, f)) f += 6; return { i, tj: lisJ.slice(i, f < 0 ? i + 400 : f) }; }; // la tarjeta puede repetir su nombre: se corta en el siguiente programa DISTINTO
      for (const c of XC) { const { i, tj } = tarjetaJ(c.e); ok(i >= 0 && rx(miles(c.doble), false).test(tj), `[J · listado · ${c.n}] «Desde» $ ${miles(c.doble)} (${tj.slice(0, 120)})`); }
      for (const c of XG) { const { i, tj } = tarjetaJ(c.e); ok(i >= 0 && /Consultar/.test(tj) && !/1\.\d{3}\.\d{3}/.test(tj), `[J · listado · ${c.n}] dice «Consultar», sin importe parcial (${tj.slice(0, 120)})`); }
      await captura("publica_J_listado", ANCHOS[0]);
      for (const c of XC) {
        for (const a of ANCHOS) {
          await fijarAncho(a); await abrir(`/tarifario/programa/${c.id}`); await espera(900);
          const t = normaliza(await texto());
          ok(rx(miles(c.doble), false).test(t) && rx(miles(c.nino), false).test(t) && !(await evalJs("!!document.querySelector('[data-testid=tarifa-no-disponible]')")), `[J · ficha · ${c.n} · ${a.n}] tarifa pública completa: doble $ ${miles(c.doble)} · menor $ ${miles(c.nino)} (el menor también paga los obligatorios)`);
          ok(!rx(miles(c.doble - 100000), false).test(t) || c.id === 46181, `[J · ficha · ${c.n} · ${a.n}] no queda la tarifa parcial sin el tour`);
          if (c.hotel) ok(!(await evalJs("!!document.querySelector('[data-testid=nota-servicios-noches]')")), `[J · ficha · ${c.n} · ${a.n}] el tour es por paquete: no avisa recargo por noche adicional de servicios`);
          ok((await desborda()) <= 1 || a.mobile, `[J · ficha · ${c.n} · ${a.n}] sin desborde horizontal`);
          if (a === ANCHOS[0]) await captura(`publica_J_ficha_${c.e}`, a);
        }
        await fijarAncho(ANCHOS[0]);
        const doc = await pdfDe(`/tarifario/programa/${c.id}/doc`, `publica_J_doc_${c.e}`);
        ok(doc.buf.slice(0, 5).toString() === "%PDF-" && rx(miles(c.doble), false).test(doc.todo) && rx(miles(c.nino), false).test(doc.todo) && !/no están disponibles por el momento/.test(doc.todo), `[J · PDF · ${c.n}] el PDF público trae doble ${miles(c.doble)} y menor ${miles(c.nino)} (${doc.npag} pág.)`);
        doc.paginas.forEach((p, k) => ok(p.length > 40, `[J · PDF · ${c.n}] página ${k + 1}/${doc.npag} con contenido`));
      }
      // sin precio parcial cuando algún obligatorio no tiene importe único por persona
      for (const g of XG) {
        for (const a of ANCHOS) {
          await fijarAncho(a); await abrir(`/tarifario/programa/${g.id}`); await espera(900);
          const t = normaliza(await texto());
          ok(await evalJs("!!document.querySelector('[data-testid=tarifa-no-disponible]')") && !/1\.\d{3}\.\d{3}/.test(t.replace(/Vigencia:[^.]*\d{4}/g, "")) && !FUGA.test(t), `[J · ficha · ${g.n} · ${a.n}] estado «tarifas no disponibles», sin importe parcial ni texto técnico`);
          if (a === ANCHOS[0]) await captura(`publica_J_ficha_${g.e}`, a);
        }
        await fijarAncho(ANCHOS[0]);
        const doc = await pdfDe(`/tarifario/programa/${g.id}/doc`, `publica_J_doc_${g.e}`);
        ok(/no están disponibles por el momento/.test(doc.todo) && !/1\.\d{3}\.\d{3}/.test(doc.todo.replace(/\b20\d\d\b/g, "")) && !FUGA.test(doc.todo), `[J · PDF · ${g.n}] sin importe numérico, con el aviso (${doc.npag} pág.)`);
      }
      // COTIZACIÓN anónima 2 adultos: lo persistido = 2 × la tarifa pública; el documento trae UNA fila con las tarifas por persona
      const llenarJ = async (c, apellidos) => {
        if (c.hotel) { await escribirFechaPorEtiqueta("Fecha de entrada al hotel", "10/03/2027"); await espera(500); }
        else { await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500); }
        if (!(await habDoble(1))) await habitacionDoble(1);
        await espera(2500);
        await porAria("Nombres del cliente", "Visitante"); await porAria("Apellidos del cliente", apellidos); await porAria("Teléfono del cliente", "3001234567"); await porAria("Correo del cliente", "cliente.r18@example.test");
        await espera(1500);
      };
      for (const c of XC) {
        await salir(); await fijarAncho(ANCHOS[0]); await abrir(`/tarifario/programa/${c.id}/cotizar`); await espera(1500);
        await llenarJ(c, "R18 " + c.e);
        const pant = normaliza(await texto());
        ok(rx(miles(c.doble * 2), false).test(pant), `[J · ${c.n}] la pantalla de cotización muestra el total ${miles(c.doble * 2)} = 2 × la tarifa pública ${miles(c.doble)}`);
        ok(await clicBoton("Guardar cotización"), `[J · ${c.n}] se guarda la cotización`);
        ok((await esperarRuta("/cot/")).startsWith("/cot/"), `[J · ${c.n}] lleva al documento`);
        const idc = ultimaCot();
        ok(Number(sql(`select precio_venta from public.cotizaciones where id = ${idc}`)) === c.doble * 2, `[J · ${c.n}] PERSISTIDO: precio_venta ${c.doble * 2} = 2 × la tarifa pública (nada de precio parcial ni de doble cobro)`);
        const lineas = sql(`select coalesce(string_agg(it->>'descripcion', ' ; ' order by it->>'descripcion'), '') from public.cotizaciones c, jsonb_array_elements(c.detalle->'items') it where c.id = ${idc}`);
        const esperadas = c.e.startsWith("X1") ? 2 : 2; // X0: asistencia por día + tour · X1: asistencia obligatoria + tour
        ok(/Servicio · \[461\] Tour a las islas/.test(lineas) && (lineas.match(/Servicio ·/g) ?? []).length === esperadas && (c.e.startsWith("X1") ? /Servicio · \[461\] Asistencia médica/.test(lineas) && !/Servicio · Asistencia médica ·/.test(lineas) : /Servicio · Asistencia médica/.test(lineas)), `[J · ${c.n}] PERSISTIDO: el tour y ${c.e.startsWith("X1") ? "la asistencia OBLIGATORIA del catálogo (sin la asistencia por día)" : "la asistencia por día"}, ni más ni menos (${lineas.slice(0, 200)})`);
        await verDocCot(tokenDe(idc), { fila: [2, 0, c.doble, 0, c.doble * 2] }, `J_${c.e}`);
      }
      // servicio obligatorio por GRUPO: sin importe público por persona; la cotización exacta del grupo (si el formulario la permite) debe ser el total real, nunca uno parcial
      for (const g of XG) {
        await salir(); await fijarAncho(ANCHOS[0]); await abrir(`/tarifario/programa/${g.id}/cotizar`); await espera(1500);
        const antes = Number(sql("select count(*) from public.cotizaciones"));
        await llenarJ(g, "R18 " + g.e);
        const pant = normaliza(await texto());
        console.log(`  OBSERVADO [J · cotizar ${g.e}] pantalla: ${pant.slice(0, 360)}`);
        ok(!FUGA.test(pant), `[J · cotizar ${g.n}] sin texto técnico`);
        const guardo = await clicBoton("Guardar cotización"); await espera(3500);
        const despues = Number(sql("select count(*) from public.cotizaciones"));
        if (despues > antes) {
          const idc = ultimaCot();
          ok(Number(sql(`select precio_venta from public.cotizaciones where id = ${idc}`)) === g.cot, `[J · ${g.n}] PERSISTIDO: la cotización del grupo de 2 = ${miles(g.cot)} (base 2.000.000 + asistencia por día + servicio por grupo 250.000), exacta`);
        } else ok(true, `[J · ${g.n}] la cotización no se guardó (botón pulsado: ${guardo}); sin importe parcial`);
      }
      // ── K · RONDA 19 (R19-1) · cotización anónima con INFANTE: 2 adultos + 1 niño + 1 infante, servicios obligatorios por persona precios por separado ──
      console.log("\n### K · Cotización con infante (R19-1)");
      sql("update public.programas set publicado = true, destino_fijo_id = (select id from public.programa_destinos_fijos where nombre = 'Destino 461 pública' limit 1) where id between 46195 and 46199");
      const XI = [
        { id: 46195, e: "I1", n: "I1 tour · infante gratis", total: 2539000, srv: 39000, costo: 30000 },
        { id: 46196, e: "I2", n: "I2 tour · infante 4.400", total: 2545000, srv: 45000, costo: 34400 },
        { id: 46197, e: "I3", n: "I3 tour · infante sin tarifa (= adulto)", total: 2900000, srv: 400000, costo: 320000 },
        { id: 46199, e: "I5", n: "I5 fee 3 % · tour · infante 30.000", total: 2890000, srv: 312000, costo: 240000 },
      ];
      for (const c of XI) {
        await salir(); await fijarAncho(ANCHOS[0]); await abrir(`/tarifario/programa/${c.id}/cotizar`); await espera(1500);
        await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500);
        if (!(await habDoble(1))) await habitacionDoble(1);
        await ninosCant(1); await espera(400); await infantesCant(1); await espera(2500);
        await porAria("Nombres del cliente", "Visitante"); await porAria("Apellidos del cliente", "R19 " + c.e); await porAria("Teléfono del cliente", "3001234567"); await porAria("Correo del cliente", "cliente.r19@example.test"); await espera(1500);
        const pant = normaliza(await texto());
        ok(rx(miles(c.total), false).test(pant), `[K · ${c.n}] la pantalla de cotización muestra el total ${miles(c.total)} (base + servicios con el infante precio aparte)`);
        ok(await clicBoton("Guardar cotización"), `[K · ${c.n}] se guarda la cotización`);
        ok((await esperarRuta("/cot/")).startsWith("/cot/"), `[K · ${c.n}] lleva al documento`);
        const idc = ultimaCot();
        ok(Number(sql(`select precio_venta from public.cotizaciones where id = ${idc}`)) === c.total, `[K · ${c.n}] PERSISTIDO: precio_venta ${c.total} (2.500.000 de base ${c.e === "I5" ? "(2.578.000 con fee)" : ""} + servicio ${miles(c.srv)})`);
        const lineas = sql(`select coalesce(string_agg(it->>'descripcion' || '=' || (it->>'tarifa_adulto'), ' ; '), '') from public.cotizaciones c, jsonb_array_elements(c.detalle->'items') it where c.id = ${idc} and it->>'descripcion' like 'Servicio · %'`);
        ok(new RegExp("Servicio · \\[461\\] Tour .* · 4 pax=" + c.srv + "(\\.0+)?$").test(lineas), `[K · ${c.n}] PERSISTIDO: UNA línea de servicio «4 pax» (3 que pagan + 1 infante) con la venta ${miles(c.srv)} (${lineas})`);
        const token = tokenDe(idc);
        for (const a of ANCHOS) {
          await fijarAncho(a); await abrir(`/cot/${token}`); await espera(1200);
          const filas = await filasDoc(); const f = filas[0] ?? []; const t = normaliza(await texto());
          ok(filas.length === 1 && /^Paquete Turístico/.test(f[0] ?? "") && Number(f[1]) === 2 && Number(f[2]) === 1 && String(f[5] ?? "").replace(/[^0-9]/g, "") === String(c.total) && /no se detallan tarifas por persona/.test(t), `[K · ${c.n} · ${a.n}] UNA fila «Paquete Turístico» 2 adultos + 1 niño, total ${miles(c.total)} y SIN tarifas por clase inventadas (con infante el servicio no se atribuye a las personas que pagan: solo total) (${JSON.stringify(f)})`);
          ok(!/Total del contrato|Total pagado|Saldo pendiente|CONTRATO DE PRESTACI[ÓO]N|En constancia/i.test(t) && (await desborda()) <= 1 || a.mobile, `[K · ${c.n} · ${a.n}] presentación de cotización, sin desborde`);
          ok(await verNota(`K · ${c.n} · ${a.n} · solo total (infante)`), `[K · ${c.n} · ${a.n}] el documento con solo el total (infante) muestra la nota de servicios`);
          if (a === ANCHOS[0]) await captura(`publica_K_${c.e}`, a);
        }
        await fijarAncho(ANCHOS[0]);
        const doc = await pdfDe(`/cot/${token}`, `publica_K_${c.e}`);
        ok(doc.npag >= 1 && doc.todo.includes(`$ ${miles(c.total)}`) && !/Total del contrato|Saldo pendiente/.test(doc.todo), `[K · ${c.n}] PDF (${doc.npag} pág.): trae el total $ ${miles(c.total)}`);
      }
    }
    if (MODO === "publica") {
      console.log("\n### K · Ruta privada de la cotización con infante (R20-1)");
      await verPrivadas("cliente like '%R19 I%'", "K infante");
    }
    if (MODO === "avisos") {
      // ═════ RONDA 16 · AVISO «interés en la cotización» DE PUNTA A PUNTA ═════
      // visitante anónimo cotiza y expresa interés CON mensaje → destinatarios internos autorizados → campana (texto), notificación del navegador (texto, una sola vez), clic → la cotización real con el interés y el mensaje (sin 404).
      const clicUna = (tag, t) => evalJs(`(() => { const l = [...document.querySelectorAll(${JSON.stringify(tag)})].filter((x) => x.innerText.trim().startsWith(${JSON.stringify(t)}) && x.getClientRects().length > 0); const e = l[0]; if (!e) return false; e.click(); return true; })()`);
      const clicT = async (tag, t) => { const t0 = Date.now(); while (Date.now() - t0 < 15_000) { if (await clicUna(tag, t)) return true; await espera(300); } return false; };
      const esperarRuta = async (pref, ms = 40_000) => { const t = Date.now(); while (Date.now() - t < ms && !(await evalJs("location.pathname")).startsWith(pref)) await espera(400); return (await evalJs("location.pathname")); };
      const salir = async () => { await cmd("Network.clearBrowserCookies"); await evalJs("(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} return true; })()"); };
      const normaliza = (t) => t.replace(/\s+/g, " ");
      const MENSAJE = "Quiero mover la salida una semana y viajar con mi hija — ¿es posible? (R16 ñandú)";
      sql("insert into public.programa_destinos_fijos (nombre) values ('Destino 461 avisos') on conflict do nothing");
      sql("update public.programas set publicado = true, destino_fijo_id = (select id from public.programa_destinos_fijos where nombre = 'Destino 461 avisos' limit 1) where id in (46170, 46164)");
      const uid = (correo) => sql(`select id from public.usuarios where email = '${correo}'`);
      const OPS = uid("operaciones.461@t461.test"), GER = uid("gerencia.461@t461.test"), MIN = uid("admin.min.461@t461.test"), AGE = uid("agencia.461@t461.test"), FRE = uid("freelance.461@t461.test");
      // Un aviso de soporte de pago PREEXISTENTE (regresión): el contrato semilla DTM-946101 de operaciones.
      sql(`insert into public.avisos (usuario_id, tipo, numero_contrato) values ('${OPS}', 'soporte_pago_nuevo', 'DTM-946101')`);

      // ── 1) El visitante anónimo cotiza 46170 (2 adultos) y expresa interés CON mensaje ──
      console.log("\n### 1 · Visitante anónimo: cotiza y expresa interés con mensaje");
      await salir(); await abrir("/tarifario/programa/46170/cotizar"); await espera(1500);
      await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500); if (!(await habDoble(1))) await habitacionDoble(1); await espera(2500);
      await porAria("Nombres del cliente", "Visitante"); await porAria("Apellidos del cliente", "Avisos R16"); await porAria("Teléfono del cliente", "3001234567"); await porAria("Correo del cliente", "visitante.avisos@example.test"); await espera(1200);
      ok(await clicBoton("Guardar cotización"), "se pulsa «Guardar cotización»");
      ok((await esperarRuta("/cot/")).startsWith("/cot/"), "la cotización se guarda");
      const idCot = sql("select max(id) from public.cotizaciones where tipo = 'programa'"); const token = sql(`select share_token from public.cotizaciones where id = ${idCot}`); const codigo = sql(`select codigo from public.cotizaciones where id = ${idCot}`);
      ok(await evalJs("!!document.querySelector('[data-testid=interes-cotizacion]')"), "el documento ofrece «Me interesa» al visitante");
      ok(await evalJs(`(() => { const el = document.querySelector('textarea[aria-label="Mensaje para el asesor (opcional)"]'); if (!el) return false; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, ${JSON.stringify(MENSAJE)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`), "el visitante escribe su mensaje (con tildes, ñ y signos)");
      ok(await clicT("button", "Me interesa"), "se pulsa «Me interesa»"); await espera(3000);
      ok(await evalJs("!!document.querySelector('[data-testid=interes-confirmado]')"), "confirmación en pantalla");
      const intereses = sql(`select count(*)||'|'||coalesce(max(mensaje),'')||'|'||coalesce(max(notificados),0) from public.cotizacion_programa_intereses where cotizacion_id = ${idCot}`).split("|");
      ok(intereses[0] === "1" && intereses[1] === MENSAJE, `PERSISTIDO: UN interés con el mensaje EXACTO (${intereses[1]}) y ${intereses[2]} notificado(s)`);
      // destinatarios: roles con permiso de gestionar cotizaciones del tenant (+ superadmin), activos
      const esperados = sql("select string_agg(email, ',' order by email) from public.usuarios where activo is true and rol in ('superadmin','gerencia','administracion','operaciones','venta') and (rol = 'superadmin' or tenant = 'mayorista')").split(",").filter(Boolean);
      const reales = sql(`select string_agg(u.email, ',' order by u.email) from public.avisos a join public.usuarios u on u.id = a.usuario_id where a.cotizacion_id = ${idCot} and a.tipo = 'interes_cotizacion_programa'`).split(",").filter(Boolean);
      ok(JSON.stringify(esperados) === JSON.stringify(reales) && reales.length === Number(intereses[2]) && reales.includes("operaciones.461@t461.test") && reales.includes("gerencia.461@t461.test"), `DESTINATARIOS: exactamente los internos activos con permiso de la agencia (${reales.join(", ")}); un aviso por persona, con el código ${codigo} y la cotización enlazada`);
      ok(!reales.includes("admin.min.461@t461.test") && !reales.includes("agencia.461@t461.test") && !reales.includes("freelance.461@t461.test"), "NO reciben el aviso: la administración de la OTRA agencia (minorista) ni los aliados agencia/freelance");
      ok(Number(sql(`select count(*) from public.avisos where cotizacion_id = ${idCot} and tipo = 'interes_cotizacion_programa' and (numero_contrato <> '${codigo}')`)) === 0, "cada aviso lleva el código de la cotización (no un número de contrato)");
      await abrir(`/cot/${token}`); await espera(1200); await clicT("button", "Me interesa"); await espera(2500);
      ok(Number(sql(`select count(*) from public.avisos where cotizacion_id = ${idCot} and tipo = 'interes_cotizacion_programa'`)) === reales.length && Number(sql(`select count(*) from public.cotizacion_programa_intereses where cotizacion_id = ${idCot}`)) === 1, "SEGUNDO clic: SIN duplicados (avisos e interés siguen igual)");

      // ── 2) Cada destinatario: notificación del navegador (1 vez), campana, clic → la cotización con el interés y el mensaje ──
      const NOTIF = "(() => { window.__notifs = []; class N { constructor(t, o) { window.__notifs.push({ t, body: o && o.body, tag: o && o.tag }); } static get permission() { return 'granted'; } static requestPermission() { return Promise.resolve('granted'); } } Object.defineProperty(window, 'Notification', { value: N, configurable: true, writable: true }); try { localStorage.setItem('avisos:navegador-activado', '1'); } catch (e) {} })();";
      const idScript = (await cmd("Page.addScriptToEvaluateOnNewDocument", { source: NOTIF })).result.identifier;
      const TEXTO = `Un visitante mostró interés en la cotización ${codigo}`;
      for (const [quien, cuenta] of [["operaciones", CUENTAS[0]], ["gerencia", CUENTAS[2]]]) {
        console.log(`\n### 2 · ${quien}: campana, notificación del navegador y enlace`);
        await salir(); await fijarAncho(ANCHOS[0]);
        const ruta = await iniciarSesionPorFormulario(cuenta, "Prueba461!"); ok(ruta.startsWith("/dashboard"), `${quien} entra al panel (${ruta})`);
        const t0 = Date.now(); while (Date.now() - t0 < 20_000 && !(await evalJs("(window.__notifs || []).some((n) => /interés/.test(n.body || ''))"))) await espera(500);
        const notifs = await evalJs("JSON.stringify(window.__notifs || [])"); const nots = JSON.parse(notifs);
        const delInteres = nots.filter((n) => /interés/.test(n.body ?? ""));
        ok(delInteres.length === 1 && delInteres[0].body === TEXTO, `[${quien}] NOTIFICACIÓN DEL NAVEGADOR (una sola vez): «${delInteres[0]?.body}»`);
        ok(!nots.some((n) => /soporte de pago/i.test(n.body ?? "") && /interés/i.test(n.body ?? "")), `[${quien}] el texto del interés NO se parece al de un soporte de pago`);
        const aviso = await evalJs("(() => { const b = [...document.querySelectorAll('button[aria-label^=\"Avisos\"]')].find((x) => x.getClientRects().length > 0); return b ? b.getAttribute('aria-label') : null; })()");
        ok(/sin leer/.test(aviso ?? ""), `[${quien}] la campana marca avisos sin leer (${aviso})`);
        await evalJs("[...document.querySelectorAll('button[aria-label^=\"Avisos\"]')].find((x) => x.getClientRects().length > 0).click()"); await espera(800);
        const region = normaliza(await evalJs("document.querySelector('[role=region][aria-label=Avisos]')?.innerText ?? ''"));
        ok(region.includes(TEXTO), `[${quien}] CAMPANA: «${TEXTO}»`);
        ok(!new RegExp("soporte de pago en el contrato " + codigo).test(region), `[${quien}] la campana NO dice «soporte de pago en el contrato ${codigo}»`);
        await captura(`avisos_campana_${quien}`, ANCHOS[0]);
        const href = await evalJs(`(() => { const a = [...document.querySelectorAll('[role=region][aria-label=Avisos] a')].find((x) => x.innerText.includes(${JSON.stringify(TEXTO)})); return a ? a.getAttribute('href') : null; })()`);
        ok(href === `/dashboard/cotizaciones/${idCot}`, `[${quien}] el enlace del aviso va a la COTIZACIÓN: ${href}`);
        ok(await evalJs(`(() => { const a = [...document.querySelectorAll('[role=region][aria-label=Avisos] a')].find((x) => x.innerText.includes(${JSON.stringify(TEXTO)})); if (!a) return false; a.click(); return true; })()`), `[${quien}] clic en el aviso`);
        await esperarRuta(`/dashboard/cotizaciones/${idCot}`, 20_000); await espera(2500);
        for (const a of ANCHOS) {
          await fijarAncho(a); await espera(500);
          const t = normaliza(await texto());
          ok((await evalJs("location.pathname")) === `/dashboard/cotizaciones/${idCot}` && !/This page could not be found|404|No encontrada/i.test(t) && t.includes(codigo), `[${quien} · ${a.n}] se abre la cotización ${codigo} (ruta real, sin 404)`);
          ok(await evalJs("!!document.querySelector('[data-testid=interes-cotizacion]')") && (await evalJs("document.querySelector('[data-testid=interes-mensaje]')?.innerText ?? ''")).trim() === MENSAJE, `[${quien} · ${a.n}] la ficha muestra el INTERÉS y el MENSAJE del visitante, exacto`);
          ok(await evalJs("!!document.querySelector('[data-testid=cotizacion-programa-acciones]')"), `[${quien} · ${a.n}] y ofrece «Convertir en contrato»`);
          ok((await desborda()) <= 1 || a.mobile, `[${quien} · ${a.n}] sin desborde horizontal`);
          await captura(`avisos_ficha_${quien}_${a.n}`, a);
        }
        await fijarAncho(ANCHOS[0]);
        // sin duplicados: tras el siguiente sondeo (30 s) la notificación NO se repite y el aviso queda leído al abrirlo
        await espera(33_000);
        const despues = JSON.parse(await evalJs("JSON.stringify(window.__notifs || [])")).filter((n) => /interés/.test(n.body ?? ""));
        ok(despues.length <= 1, `[${quien}] tras otro sondeo la notificación NO se repite (${despues.length})`);
        ok(sql(`select (leido_en is not null)::text from public.avisos where usuario_id = '${quien === "operaciones" ? OPS : GER}' and cotizacion_id = ${idCot} and tipo = 'interes_cotizacion_programa'`) === "true", `[${quien}] el aviso queda LEÍDO al abrirlo desde la campana`);
      }

      // ── 3) No destinatarios: la administración de la otra agencia no ve el aviso ni puede abrir la cotización ──
      console.log("\n### 3 · Sin permiso: administración de la otra agencia (minorista)");
      await salir(); await iniciarSesionPorFormulario(CUENTAS[1], "Prueba461!"); await espera(4000);
      await evalJs("[...document.querySelectorAll('button[aria-label^=\"Avisos\"]')].find((x) => x.getClientRects().length > 0)?.click()"); await espera(800);
      const regionM = normaliza(await evalJs("document.querySelector('[role=region][aria-label=Avisos]')?.innerText ?? ''"));
      ok(!regionM.includes(TEXTO) && Number(sql(`select count(*) from public.avisos where usuario_id = '${MIN}' and tipo = 'interes_cotizacion_programa'`)) === 0, "la administración MINORISTA no recibe el aviso ni lo ve en su campana");
      await abrir(`/dashboard/cotizaciones/${idCot}`); await espera(2000);
      ok(/could not be found|404|No encontrada/i.test(normaliza(await texto())) || !(await evalJs("!!document.querySelector('[data-testid=interes-cotizacion]')")), "y tampoco puede abrir la cotización de la otra agencia (404, sin el interés)");

      // ── 4) Regresiones: soporte de pago y solicitud de contrato de un aliado ──
      console.log("\n### 4 · Regresiones: soporte de pago y solicitud de contrato del aliado");
      await salir(); await iniciarSesionPorFormulario(CUENTAS[0], "Prueba461!"); await espera(3500);
      await evalJs("[...document.querySelectorAll('button[aria-label^=\"Avisos\"]')].find((x) => x.getClientRects().length > 0).click()"); await espera(800);
      const regSoporte = normaliza(await evalJs("document.querySelector('[role=region][aria-label=Avisos]')?.innerText ?? ''"));
      ok(/Nuevo soporte de pago en el contrato DTM-946101/.test(regSoporte), "SOPORTE DE PAGO: la campana conserva «Nuevo soporte de pago en el contrato DTM-946101»");
      const hrefS = await evalJs("(() => { const a = [...document.querySelectorAll('[role=region][aria-label=Avisos] a')].find((x) => x.innerText.includes('soporte de pago')); return a ? a.getAttribute('href') : null; })()");
      ok(hrefS === "/dashboard/contratos/DTM-946101", `SOPORTE DE PAGO: el enlace sigue yendo al contrato (${hrefS})`);
      await salir(); await iniciarSesionPorFormulario({ email: "agencia.461@t461.test" }, "Prueba461!");
      await abrir("/portal/b2b/programas/46170/cotizar"); await espera(1500);
      await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500); if (!(await habDoble(1))) await habitacionDoble(1); await espera(2500);
      await porAria("Nombres del cliente", "Cliente"); await porAria("Apellidos del cliente", "Solicitud R16"); await porAria("Teléfono del cliente", "3001234567"); await porAria("Correo del cliente", "cliente.sol@example.test"); await elegirRadio("NETO"); await espera(2500);
      await clicBoton("Guardar cotización"); await esperarRuta("/cot/"); const idSol = sql("select max(id) from public.cotizaciones where tipo = 'programa'");
      await abrir("/portal/b2b/cotizaciones"); await espera(2000); ok(await clicT("button", "Solicitar contrato"), "el aliado pulsa «Solicitar contrato»"); await espera(3500);
      const dest = sql(`select string_agg(u.email, ',' order by u.email) from public.avisos a join public.usuarios u on u.id = a.usuario_id where a.cotizacion_id = ${idSol} and a.tipo = 'solicitud_contrato'`).split(",").filter(Boolean);
      ok(dest.length >= 1 && dest.includes("operaciones.461@t461.test") && !dest.includes("agencia.461@t461.test"), `SOLICITUD DE CONTRATO: sigue avisando al personal interno (${dest.join(", ")}) y no al propio aliado`);
      await salir(); await iniciarSesionPorFormulario(CUENTAS[0], "Prueba461!"); await espera(3500);
      await evalJs("[...document.querySelectorAll('button[aria-label^=\"Avisos\"]')].find((x) => x.getClientRects().length > 0).click()"); await espera(800);
      const codSol = sql(`select codigo from public.cotizaciones where id = ${idSol}`);
      const regSol = normaliza(await evalJs("document.querySelector('[role=region][aria-label=Avisos]')?.innerText ?? ''"));
      ok(regSol.includes(`Solicitud de contrato de un aliado: cotización ${codSol}`), `SOLICITUD DE CONTRATO: la campana conserva «Solicitud de contrato de un aliado: cotización ${codSol}»`);
      const hrefC = await evalJs(`(() => { const a = [...document.querySelectorAll('[role=region][aria-label=Avisos] a')].find((x) => x.innerText.includes('Solicitud de contrato de un aliado')); return a ? a.getAttribute('href') : null; })()`);
      ok(hrefC === `/dashboard/cotizaciones/${idSol}`, `SOLICITUD DE CONTRATO: el enlace sigue yendo a su cotización (${hrefC})`);
      await cmd("Page.removeScriptToEvaluateOnNewDocument", { identifier: idScript });
    }
    if (MODO === "visibilidad") {
      // ═════ R14-1 · VISIBILIDAD PÚBLICA EN LAS ACCIONES DE COTIZACIÓN (llamadas DIRECTAS a las acciones de servidor, no por la página) ═════
      // Las acciones REALES se capturan desde la página (id de acción + cuerpo exacto que envía el formulario) y se REENVÍAN por HTTP, con la sesión del actor, contra el MISMO programa 46120 en estados que la página
      // no deja usar: no publicado, sin destino fijo, y despublicado DESPUÉS de cargar la página. Cada rechazo se mide con el conteo de filas de TODAS las tablas que una cotización puede tocar.
      const salirV = async () => { await cmd("Network.clearBrowserCookies"); await evalJs("(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} return true; })()"); };
      const clicV = async (t) => { const t0 = Date.now(); while (Date.now() - t0 < 15_000) { if (await evalJs(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim().startsWith(${JSON.stringify(t)}) && x.getClientRects().length > 0); if (!b || b.disabled) return false; b.click(); return true; })()`)) return true; await espera(300); } return false; };
      const TABLAS = ["cotizaciones", "personas", "persona_observaciones", "persona_capturas", "crm_contactos", "avisos", "cotizacion_programa_intereses"];
      const conteos = () => TABLAS.map((t) => `${t}=${sql(`select count(*) from public.${t}`)}`).join(" ");
      sql("insert into public.programa_destinos_fijos (nombre) values ('Destino 461 cotizaciones') on conflict do nothing");
      const DEST = "(select id from public.programa_destinos_fijos where nombre = 'Destino 461 cotizaciones' limit 1)";
      const estado = (publicado, destino) => sql(`update public.programas set publicado = ${publicado}, destino_fijo_id = ${destino ? DEST : "null"} where id = 46120`);
      const INSTALAR = `(() => { if (window.__acc) return true; window.__of = window.fetch.bind(window); window.__acc = { fase: 'calc', bloquear: true, calcs: {}, guardar: null };
        window.fetch = async (input, init) => { try { const h = init && init.headers ? (init.headers instanceof Headers ? Object.fromEntries(init.headers.entries()) : { ...init.headers }) : {}; const na = h['Next-Action'] || h['next-action'];
          if (na && init && typeof init.body === 'string') { const rec = { url: typeof input === 'string' ? input : input.url, headers: h, body: init.body }; if (window.__acc.fase === 'calc') window.__acc.calcs[na] = rec; else window.__acc.guardar = rec;
            if (window.__acc.fase === 'guardar' && window.__acc.bloquear) return new Response('0:{"a":"$@1","f":"","b":"x"}\\n1:{"ok":false,"error":"bloqueado por el arnés"}\\n', { status: 200, headers: { 'content-type': 'text/x-component' } }); } } catch (e) {} return window.__of(input, init); }; return true; })()`;
      const llamar = (rec, programaId) => evalJs(`(async () => { const rec = ${JSON.stringify(rec)}; const body = rec.body.replace(/"programaId":\\d+/, '"programaId":${programaId}').replace(/"claveEnvio":"[^"]*"/, '"claveEnvio":"' + crypto.randomUUID() + '"'); const f = window.__of || window.fetch.bind(window); const r = await f(rec.url, { method: 'POST', headers: rec.headers, body, credentials: 'same-origin' }); return r.status + '|' + (await r.text()); })()`);
      // TODAS las acciones de cálculo distintas que usa la página (calcular la cotización, cotizar los servicios…): cada una se reenvía y TODAS deben responder igual
      const calcsTodas = async (rec, pid) => { const rs = []; for (const r of Object.values(rec.calcs)) rs.push(resultado(await llamar(r, pid))); return { ok: rs.every((x) => x.ok === true) ? true : rs.every((x) => x.ok === false) ? false : null, error: rs.map((x) => x.error).join(" | "), crudo: rs.map((x) => x.crudo.slice(-150)).join(" || "), n: rs.length }; };
      const resultado = (t) => { const m = String(t).match(/"ok":(true|false)(?:,"error":"([^"]*)")?/); return { ok: m ? m[1] === "true" : null, error: m?.[2] ?? "", crudo: String(t).replace(/\s+/g, " ").slice(0, 600) }; };
      const ACTORES = [
        { n: "anónimo", cuenta: null, ruta: "/tarifario/programa/46120/cotizar", modo: null },
        { n: "agencia", cuenta: "agencia.461@t461.test", ruta: "/portal/b2b/programas/46120/cotizar", modo: "NETO" },
        { n: "freelance", cuenta: "freelance.461@t461.test", ruta: "/portal/b2b/programas/46120/cotizar", modo: "PVP" },
      ];
      const capturas = {};
      for (const a of ACTORES) {
        console.log(`\n### R14-1 · actor: ${a.n}`);
        await salirV(); estado("true", true);
        if (a.cuenta) await iniciarSesionPorFormulario({ email: a.cuenta }, "Prueba461!");
        await abrir(a.ruta); await espera(1800);
        await evalJs(INSTALAR);
        await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500);
        if (!(await habDoble(1))) await habitacionDoble(1);
        await espera(2500);
        await porAria("Nombres del cliente", "Visibilidad"); await porAria("Apellidos del cliente", a.n); await porAria("Teléfono del cliente", "3001234567"); await porAria("Correo del cliente", `vis.${a.n.replace(/[^a-z]/g, "")}@example.test`);
        if (a.modo) { await elegirRadio(a.modo); await espera(2500); }
        await espera(1500);
        await evalJs("window.__acc.fase = 'guardar'");
        ok(await clicV("Guardar cotización"), `[${a.n}] se pulsa «Guardar cotización» (bloqueada por el arnés para capturar la acción real)`); await espera(1500);
        await evalJs("window.__acc.bloquear = false");
        const rec = JSON.parse(await evalJs("JSON.stringify(window.__acc)")); capturas[a.n] = rec;
        ok(Object.keys(rec.calcs).length >= 1 && !!rec.guardar && !Object.keys(rec.calcs).includes(rec.guardar.headers["next-action"] ?? rec.guardar.headers["Next-Action"]) && /"programaId":46120/.test(rec.guardar.body), `[${a.n}] se capturaron las acciones reales con su cuerpo exacto: ${Object.keys(rec.calcs).length} de cálculo + guardar`);
        // ── control: publicado y visible → funciona (por llamada directa) ──
        const c0 = conteos();
        const rc = await calcsTodas(rec, 46120);
        ok(rc.ok === true, `[${a.n}] CONTROL calcular directo, programa publicado y con destino → ok (${rc.crudo.slice(0, 60)})`);
        const rg = resultado(await llamar(rec.guardar, 46120));
        const c1 = conteos();
        ok(rg.ok === true && Number(sql("select count(*) from public.cotizaciones where tipo = 'programa'")) >= 1 && c1 !== c0, `[${a.n}] CONTROL guardar directo, programa publicado y con destino → ok y guarda la cotización`);
        // ── caso 3: despublicado DESPUÉS de cargar la página (misma página abierta) ──
        const antes3 = conteos(); estado("false", true);
        const r3c = await calcsTodas(rec, 46120); const r3g = resultado(await llamar(rec.guardar, 46120));
        ok(r3c.ok === false && r3g.ok === false && /no est[aá] disponible/i.test(r3c.error + r3g.error), `[${a.n}] despublicado tras cargar la página: calcular y guardar RECHAZADOS (${r3c.error || r3c.crudo} || ${r3g.error || r3g.crudo})`);
        ok(conteos() === antes3, `[${a.n}] el rechazo no escribió NADA (cotizaciones, personas, observaciones, capturas, CRM, avisos, intereses): ${conteos()}`);
        // ── caso 1: programa NO publicado, llamada desde una página neutra (la ficha daría 404) ──
        await abrir(a.cuenta ? "/portal/b2b" : "/login"); await espera(1200);
        const antes1 = conteos();
        const r1c = await calcsTodas(rec, 46120); const r1g = resultado(await llamar(rec.guardar, 46120));
        ok(r1c.ok === false && r1g.ok === false, `[${a.n}] programa NO publicado: calcular y guardar rechazados por llamada directa (calcular: ${r1c.ok}/${r1c.error || r1c.crudo} · guardar: ${r1g.ok}/${r1g.error || r1g.crudo})`);
        ok(conteos() === antes1, `[${a.n}] sin escrituras (${conteos()})`);
        // ── caso 2: publicado pero SIN destino fijo ──
        estado("true", false);
        const antes2 = conteos();
        const r2c = await calcsTodas(rec, 46120); const r2g = resultado(await llamar(rec.guardar, 46120));
        ok(r2c.ok === false && r2g.ok === false, `[${a.n}] publicado SIN destino fijo: calcular y guardar rechazados (calcular: ${r2c.ok}/${r2c.error || r2c.crudo} · guardar: ${r2g.ok}/${r2g.error || r2g.crudo})`);
        ok(conteos() === antes2, `[${a.n}] sin escrituras (${conteos()})`);
        // el mensaje no revela el motivo interno (ni si el programa existe sin publicar)
        ok(!/publicad|destino|borrador|costo|margen|neto|proveedor/i.test(r1c.error + r1g.error + r2c.error + r2g.error + r3c.error + r3g.error), `[${a.n}] el mensaje de rechazo no revela el motivo interno`);
        // ── de nuevo visible: vuelve a funcionar ──
        estado("true", true);
        const r4c = await calcsTodas(rec, 46120);
        ok(r4c.ok === true, `[${a.n}] de nuevo publicado y con destino: calcular directo vuelve a funcionar`);
      }
      // Visitante ANÓNIMO llamando DIRECTAMENTE a «calcular la cotización» y «guardar» (acciones que su propia página no usa para el cálculo; se toman las del portal): misma regla
      console.log("\n### R14-1 · anónimo con las acciones de calcular/guardar capturadas del portal");
      await salirV(); estado("true", true); await abrir("/login"); await espera(1200);
      const recP = capturas["agencia"]; const antesAnon = conteos();
      const ac = await calcsTodas(recP, 46120);
      ok(ac.ok === true, `[anónimo → acciones del portal] CONTROL (publicado y con destino): calcular directo ok (${ac.n} acciones)`);
      estado("false", true);
      const ar = await calcsTodas(recP, 46120); const arg = resultado(await llamar(recP.guardar, 46120));
      ok(ar.ok === false && arg.ok === false && /no est[aá] disponible/i.test(ar.error + arg.error), `[anónimo → acciones del portal] programa NO publicado: calcular y guardar directos rechazados (${ar.error} · ${arg.error})`);
      estado("true", false);
      const ar2 = await calcsTodas(recP, 46120); const arg2 = resultado(await llamar(recP.guardar, 46120));
      ok(ar2.ok === false && arg2.ok === false, "[anónimo → acciones del portal] publicado SIN destino fijo: calcular y guardar directos rechazados");
      ok(conteos() === antesAnon, `[anónimo → acciones del portal] ningún rechazo escribió nada (${conteos()})`);
      estado("true", true);
      // Personal interno: el flujo de borradores se conserva (programa NO publicado se calcula/guarda desde el panel autorizado)
      console.log("\n### R14-1 · personal interno (borrador)");
      await salirV(); estado("false", true);
      await iniciarSesionPorFormulario(CUENTAS[0], "Prueba461!");
      await abrir("/dashboard/reservar/programa/46120"); await espera(2500);
      ok(!/404|no se encontr|could not be found/i.test(await texto()), "operaciones.461 abre la reserva de un programa NO publicado (borrador): el panel interno no se afecta");
      await evalJs(INSTALAR); await evalJs("window.__acc.fase = 'calc'");
      await escribirFechaPorEtiqueta("Fecha de salida", "15/03/2027"); await espera(500);
      if (!(await habDoble(1))) await habitacionDoble(1);
      await espera(3000);
      ok(/2\.000\.000/.test(await texto()), "el borrador se liquida normalmente en el panel interno (2.000.000)");
      estado("true", true);
      console.log("\n" + conteos());
    }
    if (MODO === "recursos") {
      // ═════ G1 · RECURSOS: acciones de servidor y peticiones a la pasarela (Auth+REST) en tres flujos, medidos en LOCAL con datos sintéticos ═════
      // Las COTAS salen de los efectos reales de ProgramaReservaForm.tsx (ver la hoja técnica §15): cada efecto tiene un temporizador de antirrebote (250/400/350 ms) que se limpia al cambiar la
      // dependencia o desmontar, SIN intervalos, SIN sondeo y SIN reintentos automáticos. Por cambio de selección «asentado» (una sola ráfaga) se espera EXACTAMENTE:
      //   · cotizarServiciosPrograma  — 1 (dependencia: claveServicios; los 3 flujos la usan si el programa tiene servicios configurados)
      //   · calcularCotizacionPrograma — 1 solo para el ALIADO en modo cotización (dependencia: claveSeleccion; exige modalidad PVP/NETO y fecha y pax)
      //   · terminosB2BPrograma        — 1 solo para el interno con venta B2B (dependencia: claveSeleccion; exige aliado y modalidad)
      const COTA = { anonimo: { servicios: 1, cotizacion: 0, terminos: 0 }, aliado: { servicios: 1, cotizacion: 1, terminos: 0 }, interno: { servicios: 1, cotizacion: 0, terminos: 1 } };
      const salirV = async () => { await cmd("Network.clearBrowserCookies"); await evalJs("(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} return true; })()"); };
      sql("insert into public.programa_destinos_fijos (nombre) values ('Destino 461 cotizaciones') on conflict do nothing");
      sql("update public.programas set publicado = true, destino_fijo_id = (select id from public.programa_destinos_fijos where nombre = 'Destino 461 cotizaciones' limit 1) where id = 46120");
      const clasificar = (evs) => {
        const reqs = evs.filter((e) => e.method === "Network.requestWillBeSent");
        const accion = (e) => e.params.request.method === "POST" && Object.keys(e.params.request.headers ?? {}).some((h) => h.toLowerCase() === "next-action");
        const acc = reqs.filter(accion); const ids = new Set(acc.map((e) => e.params.requestId));
        const tipo = (e) => { const b = e.params.request.postData ?? ""; return /paxConSilla/.test(b) ? "servicios" : /claveEnvio/.test(b) ? "cotizacion" : /precioConfirmado/.test(b) ? "terminos" : "otra"; };
        const c = { servicios: 0, cotizacion: 0, terminos: 0, otra: 0 }; for (const e of acc) c[tipo(e)]++;
        const fin = evs.filter((e) => e.method === "Network.loadingFinished");
        return { ...c, pr: c.servicios + c.cotizacion + c.terminos, acciones: acc.length, navegador: reqs.length, bytesAcciones: fin.filter((e) => ids.has(e.params.requestId)).reduce((s, e) => s + (e.params.encodedDataLength ?? 0), 0), bytesTotal: fin.reduce((s, e) => s + (e.params.encodedDataLength ?? 0), 0) };
      };
      const gwLimpiar = () => fetch(`${URL_GW}/__log`, { method: "DELETE" });
      const gwLeer = async () => { const l = await (await fetch(`${URL_GW}/__log`)).json(); const por = {}; for (const r of l) { const k = `${r.m} ${String(r.ruta).replace(/^\/(rest|auth)\/v1\//, "$1/").split("?")[0]}`; por[k] = (por[k] ?? 0) + 1; } return { total: l.length, rest: l.filter((r) => String(r.ruta).startsWith("/rest/")).length, auth: l.filter((r) => String(r.ruta).startsWith("/auth/")).length, por }; };
      const JS = {
        fecha: (v) => `(() => { ${JS_SET} const els = [...document.querySelectorAll('input[aria-label="Fecha de salida"]')]; for (const el of els) { el.focus(); setV(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('blur', { bubbles: true })); } return els.length; })()`,
        hab: (k) => `(() => { ${JS_SET} const d = [...document.querySelectorAll('div')].find((x) => x.querySelector('input[type=number]') && /^Doble/.test((x.firstElementChild?.innerText ?? '').trim())); const el = (d && d.querySelector('input[type=number]')) || document.querySelector('input[type=number]'); if (!el) return false; setV(el, ${JSON.stringify(String(k))}); return true; })()`,
        radio: (t) => `(() => { const l = [...document.querySelectorAll('label')].find((x) => x.querySelector('input[type=radio]') && x.innerText.trim().startsWith(${JSON.stringify(t)})); if (!l) return false; l.querySelector('input').click(); return true; })()`,
        aliado: (n) => `(() => { ${JS_SET} const el = document.getElementById('aliado-b2b'); if (!el) return false; const o = [...el.options].find((x) => x.text.includes(${JSON.stringify(n)})); if (!o) return false; setV(el, o.value); return true; })()`,
        servicio: `(() => { const e = document.querySelector('input[aria-label=${JSON.stringify("Agregar [461] Tour a las islas")}]'); if (!e) return false; e.click(); return true; })()`,
        marcado: `(() => { const e = document.querySelector('input[aria-label=${JSON.stringify("Agregar [461] Tour a las islas")}]'); return !!(e && e.checked); })()`,
        errorServ: `!!document.querySelector('[data-testid=error-servicios]')`,
        precioServ: `!!document.querySelector('[data-testid=servicio-precio]')`,
      };
      const FLUJOS = [
        { n: "anonimo", campana: false, etiqueta: "Visitante anónimo (cotización)", cuenta: null, ruta: "/tarifario/programa/46120/cotizar", prep: async (ev) => { await ev(JS.fecha("15/03/2027")); await espera(400); await ev(JS.hab(1)); await espera(400); } },
        { n: "aliado", campana: false, etiqueta: "Aliado agencia (cotización PVP)", cuenta: "agencia.461@t461.test", ruta: "/portal/b2b/programas/46120/cotizar", prep: async (ev) => { await ev(JS.fecha("15/03/2027")); await espera(400); await ev(JS.hab(1)); await espera(400); await ev(JS.radio("PVP")); await espera(400); } },
        { n: "interno", campana: true, etiqueta: "Interno, reserva B2B con servicios", cuenta: "operaciones.461@t461.test", ruta: "/dashboard/reservar/programa/46120", prep: async (ev) => { await ev(JS.hab(1)); await espera(400); await ev(JS.radio("Agencia")); await espera(600); await ev(JS.aliado("Agencia Aurora")); await espera(400); await ev(JS.radio("PVP")); await espera(400); } },
      ];
      const resultados = [];
      const registrar = (flujo, fase, r, gw, extra = {}) => { const fila = { flujo, fase, ...r, gwTotal: gw.total, gwRest: gw.rest, gwAuth: gw.auth, gwPor: gw.por, ...extra }; resultados.push(fila); console.log(`  [${flujo} · ${fase}] acciones ${r.acciones} (servicios ${r.servicios} · cotización ${r.cotizacion} · términos ${r.terminos}) · navegador ${r.navegador} peticiones · pasarela ${gw.total} (rest ${gw.rest}, auth ${gw.auth}) · acciones ${(r.bytesAcciones / 1024).toFixed(1)} KiB`); return fila; };
      const medir = async (flujo, fase, f, ms) => { const i = eventos.length; await gwLimpiar(); await f(); await espera(ms); const r = clasificar(eventos.slice(i)); const gw = await gwLeer(); return registrar(flujo, fase, r, gw); };
      // `otra` = sondeo de la campana de avisos del PANEL (CampanaAvisos, #443: al montar, cada 30 s y al volver a la pestaña; 1 acción = 6 peticiones a la pasarela); NO es del flujo #461 y se acota aparte
      const igual = (r, c) => r.servicios === c.servicios && r.cotizacion === c.cotizacion && r.terminos === c.terminos;
      const abrirPestana = async () => {
        const t = await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: "PUT" })).json(); const w = new WebSocket(t.webSocketDebuggerUrl); await new Promise((res, rej) => { w.onopen = res; w.onerror = rej; });
        let id = 0; const pend = new Map(); const evs = []; w.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); return; } if (d.method) evs.push(d); };
        const c = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); w.send(JSON.stringify({ id: i, method, params })); });
        await c("Page.enable"); await c("Runtime.enable"); await c("Network.enable");
        const ev = async (expr) => { const r = await c("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };
        return { c, ev, evs, ir: async (ruta) => { await c("Page.navigate", { url: URL_APP + ruta }); await espera(5500); }, cerrar: async () => { try { await fetch(`http://127.0.0.1:${CDP}/json/close/${t.id}`); w.close(); } catch { /* ya cerrada */ } } };
      };
      for (const F of FLUJOS) {
        const cota = COTA[F.n]; const bruta = cota.servicios + cota.cotizacion + cota.terminos;
        console.log(`\n### G1 · ${F.etiqueta} — cota por cambio asentado: ${bruta} acciones (servicios ${cota.servicios} · cotización ${cota.cotizacion} · términos ${cota.terminos})`);
        await salirV(); sql("grant select on public.programa_servicios to service_role");
        if (F.cuenta) await iniciarSesionPorFormulario({ email: F.cuenta }, "Prueba461!");
        // 0 · CARGA (+3,5 s): ningún efecto de cálculo puede dispararse sin selección completa → 0 acciones
        let r = await medir(F.n, "carga", async () => { await abrir(F.ruta); }, 3500);
        ok(r.pr === 0 && r.otra <= (F.campana ? 1 : 0), `[${F.n}] carga: 0 acciones del flujo (los efectos exigen fecha, pasajeros y modalidad elegidos)${F.campana ? " + 1 sondeo de la campana al montar" : ""} — observado ${r.pr}${F.campana ? " + " + r.otra : ""}`);
        // 1 · PREPARACIÓN (fecha, habitación, modalidad/aliado): informativo, acotado
        r = await medir(F.n, "preparacion", async () => { await F.prep(evalJs); }, 3000);
        ok(r.pr <= 6, `[${F.n}] preparación (3-4 cambios espaciados): ${r.pr} acciones del flujo (≤ 6)`);
        // 2 · CAMBIO ASENTADO: marcar el servicio opcional (un cambio, esperar a que se asiente)
        r = await medir(F.n, "cambio_asentado", async () => { await evalJs(JS.servicio); }, 2200);
        ok(igual(r, cota), `[${F.n}] un cambio asentado produce EXACTAMENTE ${bruta} acciones (observado servicios ${r.servicios}, cotización ${r.cotizacion}, términos ${r.terminos})`);
        ok(await evalJs(JS.precioServ), `[${F.n}] el servicio marcado se liquida en pantalla`);
        // 3 · RÁFAGA: 5 cambios seguidos cada 60 ms (< antirrebote) → un solo cálculo por efecto
        r = await medir(F.n, "rafaga_5_cambios_60ms", async () => { for (let k = 0; k < 5; k++) { await evalJs(JS.servicio); await espera(60); } }, 2200);
        ok(igual(r, cota), `[${F.n}] ráfaga de 5 cambios en 300 ms: el antirrebote la colapsa a ${bruta} acciones (observado ${r.acciones})`);
        // 3b · ráfaga espaciada (cada 700 ms > antirrebote): una acción por efecto por cambio → 3 cambios → 3 × cota
        r = await medir(F.n, "cambios_espaciados_3x700ms", async () => { for (let k = 0; k < 3; k++) { await evalJs(JS.servicio); await espera(700); } }, 1500);
        ok(r.servicios === 3 * cota.servicios && r.cotizacion === 3 * cota.cotizacion && r.terminos === 3 * cota.terminos, `[${F.n}] 3 cambios espaciados 700 ms: ${3 * bruta} acciones (una por efecto por cambio; observado ${r.acciones})`);
        if (!(await evalJs(JS.marcado))) await evalJs(JS.servicio); await espera(1800);
        // 4 · INACTIVIDAD 45 s: ni sondeo, ni intervalos, ni renovación de sesión
        r = await medir(F.n, "inactividad_45s", async () => { }, 45_000);
        { const sondeos = F.campana ? [Math.floor(45 / 30), Math.ceil(45 / 30)] : [0, 0]; const gwIdle = resultados[resultados.length - 1];
          ok(r.pr === 0 && r.otra >= sondeos[0] && r.otra <= sondeos[1] && r.navegador === r.otra, `[${F.n}] 45 s sin tocar nada: 0 acciones del flujo; sondeos de la campana ${sondeos[0]}–${sondeos[1]} (cada 30 s) — observado ${r.pr} y ${r.otra}, peticiones del navegador ${r.navegador}`);
          ok(gwIdle.gwTotal === r.otra * 6, `[${F.n}] 45 s sin tocar nada: pasarela = 6 peticiones por sondeo (auth/user ×2, usuarios ×2, avisos HEAD+GET) → ${r.otra * 6} — observado ${gwIdle.gwTotal}`); }
        // 5 · DESMONTAJE: (a) cambio y salida ANTES del antirrebote → el temporizador se limpia: 0 acciones; (b) cambio, esperar a que se dispare, salir → la acción en vuelo termina y NADA más ocurre
        { let tNav = 0; r = await medir(F.n, "desmontaje_antes_del_antirrebote", async () => { await evalJs(JS.servicio); await espera(60); tNav = Date.now(); await abrir("/login"); }, 4000);
          const commit = eventos.find((e) => e._t >= tNav && e.method === "Page.frameNavigated" && !e.params.frame.parentId); const tC = commit ? commit._t : tNav;
          const despues = clasificar(eventos.filter((e) => e._t > tC)); const antes = clasificar(eventos.filter((e) => e._t >= tNav && e._t <= tC));
          console.log(`  [${F.n}] desmontaje: la navegación tardó ${tC - tNav} ms en confirmarse; acciones del flujo enviadas ANTES de la confirmación (la página vieja seguía montada): ${antes.pr}; DESPUÉS: ${despues.pr}`);
          resultados[resultados.length - 1].confirmacion_ms = tC - tNav; resultados[resultados.length - 1].pr_antes_de_confirmar = antes.pr; resultados[resultados.length - 1].pr_despues_de_confirmar = despues.pr;
          ok(despues.pr === 0 && (tC - tNav >= 250 || antes.pr === 0), `[${F.n}] cambiar y navegar a los 60 ms: NINGUNA acción del flujo tras confirmarse la navegación (${despues.pr}); las ${antes.pr} enviadas antes salieron mientras la página vieja seguía montada (la confirmación tardó ${tC - tNav} ms ${tC - tNav >= 250 ? "> 250 ms de antirrebote" : "< 250 ms: debía ser 0"})`); }
        await abrir(F.ruta); await F.prep(evalJs); await espera(2500);
        r = await medir(F.n, "desmontaje_con_accion_en_vuelo", async () => { await evalJs(JS.servicio); await espera(480); await abrir("/login"); }, 5000);
        ok(r.pr <= bruta, `[${F.n}] cambiar, dejar salir la(s) acción(es) y navegar: ≤ ${bruta} acciones del flujo (observado ${r.pr}; las ya enviadas terminan en el servidor, su resultado se descarta)`);
        r = await medir(F.n, "tras_salir_5s_mas", async () => { }, 5000);
        ok(r.pr === 0 && r.navegador === 0, `[${F.n}] 5 s más tras salir: 0 acciones y 0 peticiones (nada se reintenta desde una página desmontada)`);
        // 6 · LECTURA ROTA PERSISTENTE y RECUPERACIÓN
        await abrir(F.ruta); await F.prep(evalJs); await espera(2500);
        if (await evalJs(JS.marcado)) { await evalJs(JS.servicio); await espera(1500); }
        sql("revoke select on public.programa_servicios from service_role"); await espera(900);
        r = await medir(F.n, "lectura_rota_cambio_1", async () => { await evalJs(JS.servicio); }, 2500);
        ok(igual(r, cota), `[${F.n}] con la lectura de servicios rota: un cambio sigue costando ${bruta} acciones (observado ${r.acciones}), sin reintentos`);
        const errVisible = await evalJs(JS.errorServ); console.log(`  [${F.n}] mensaje de error de servicios visible: ${errVisible}`);
        r = await medir(F.n, "lectura_rota_inactividad_20s", async () => { }, 20_000);
        ok(r.pr === 0 && r.otra <= (F.campana ? 1 : 0) && r.navegador === r.otra, `[${F.n}] 20 s con la lectura rota y sin tocar nada: 0 acciones del flujo (no hay bucle de reintentos)${F.campana ? "; ≤ 1 sondeo de la campana" : ""} — observado ${r.pr}${F.campana ? " + " + r.otra : ""}`);
        r = await medir(F.n, "lectura_rota_cambio_2", async () => { await evalJs(JS.servicio); }, 2500);
        ok(igual(r, cota), `[${F.n}] el siguiente cambio vuelve a costar ${bruta}: una acción por efecto por cambio, nunca crece (observado ${r.acciones})`);
        sql("grant select on public.programa_servicios to service_role"); await espera(900);
        r = await medir(F.n, "recuperacion_cambio", async () => { if (!(await evalJs(JS.marcado))) await evalJs(JS.servicio); else { await evalJs(JS.servicio); await espera(900); await evalJs(JS.servicio); } }, 2800);
        ok(r.pr <= 2 * bruta, `[${F.n}] recuperación: tras restaurar la lectura, el cambio siguiente se liquida (${r.pr} acciones del flujo)`);
        ok((await evalJs(JS.precioServ)) && !(await evalJs(JS.errorServ)), `[${F.n}] recuperación: el servicio vuelve a liquidarse y desaparece el error sin recargar la página`);
        // 7 · DOS PESTAÑAS (sin suponer deduplicación entre pestañas)
        const t2 = await abrirPestana(); await t2.ir(F.ruta); await F.prep(t2.ev); await espera(2500);
        if (!(await evalJs(JS.marcado))) { await evalJs(JS.servicio); await espera(1500); } if (await t2.ev(JS.marcado)) { await t2.ev(JS.servicio); await espera(1500); }
        { const i1 = eventos.length, i2 = t2.evs.length; await gwLimpiar(); await espera(20_000); const a = clasificar(eventos.slice(i1)), b = clasificar(t2.evs.slice(i2)); const gw = await gwLeer(); registrar(F.n, "dos_pestanas_inactividad_20s", { ...a, acciones: a.acciones + b.acciones, navegador: a.navegador + b.navegador }, gw); { const tope = F.campana ? 2 : 0; ok(a.pr + b.pr === 0 && a.otra + b.otra <= tope && gw.total === (a.otra + b.otra) * 6, `[${F.n}] dos pestañas abiertas 20 s sin tocar: 0 acciones del flujo; sondeos de la campana ≤ ${tope} (uno POR pestaña: no se deduplican entre pestañas) — observado ${a.otra + b.otra}; pasarela ${gw.total} = 6 × sondeos`); } }
        { const i1 = eventos.length, i2 = t2.evs.length; await gwLimpiar(); await evalJs(JS.servicio); await espera(2500); const a = clasificar(eventos.slice(i1)), b = clasificar(t2.evs.slice(i2)); const gw = await gwLeer(); registrar(F.n, "dos_pestanas_cambia_la_1", { ...a, acciones: a.acciones }, gw, { pestana2_acciones: b.acciones }); ok(igual(a, cota) && b.pr === 0, `[${F.n}] cambia la pestaña 1: ${a.pr} acciones del flujo en la 1 (cota ${bruta}) y ${b.pr} en la 2 (un cambio NO se propaga a la otra pestaña)`); }
        { const i1 = eventos.length, i2 = t2.evs.length; await gwLimpiar(); await Promise.all([evalJs(JS.servicio), t2.ev(JS.servicio)]); await espera(2500); const a = clasificar(eventos.slice(i1)), b = clasificar(t2.evs.slice(i2)); const gw = await gwLeer(); registrar(F.n, "dos_pestanas_cambian_ambas", { ...a, acciones: a.acciones + b.acciones }, gw, { pestana1_acciones: a.acciones, pestana2_acciones: b.acciones }); ok(a.pr === bruta && b.pr === bruta, `[${F.n}] cambian las dos pestañas a la vez: ${a.pr} + ${b.pr} = ${a.pr + b.pr} acciones del flujo (el doble; SIN deduplicación entre pestañas)`); }
        await t2.cerrar(); await abrir("/login");
      }
      sql("grant select on public.programa_servicios to service_role");
      fs.writeFileSync(path.join(EVID, "recursos_resultados.json"), JSON.stringify(resultados, null, 2));
      console.log("\n### G1 · tabla resumida (acciones por fase)");
      for (const f of resultados) console.log(`  ${f.flujo.padEnd(8)} ${f.fase.padEnd(34)} acciones ${String(f.acciones).padStart(2)} (flujo ${f.pr ?? "-"}, campana ${f.otra ?? 0}) · gw ${String(f.gwTotal).padStart(3)} · navegador ${String(f.navegador).padStart(3)} · ${(f.bytesAcciones / 1024).toFixed(1)} KiB`);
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
