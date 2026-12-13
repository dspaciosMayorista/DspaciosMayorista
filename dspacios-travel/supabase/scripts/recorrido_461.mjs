// RECORRIDO REAL · PR #461 · comisión B2B de Programas, con el CÓDIGO REAL de las Server Actions (lo lanza recorrido_461.sh, que crea la base y PostgREST
// desechables y carga la semilla sintética). Solo se sustituyen `next/headers` (cookie de sesión), `next/cache` y `server-only`.
// Por caso: vista previa de términos → reservar con lo confirmado → RELEER de la base (venta, comisión, CxP, avisos) y comparar con las cuentas a mano.
import { createHmac } from "node:crypto";
import { execSync } from "node:child_process";
import nodeModule from "node:module";
import http from "node:http";

const REST = process.env.R461_REST, SECRETO = process.env.R461_SECRETO, PS = process.env.R461_PS;
const b64 = (s) => Buffer.from(s).toString("base64url");
const jwt = (p) => { const h = b64(JSON.stringify({ alg: "HS256", typ: "JWT" })); const c = b64(JSON.stringify({ ...p, exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `${h}.${c}.${createHmac("sha256", SECRETO).update(`${h}.${c}`).digest("base64url")}`; };
const SUB = "46100000-0000-4000-8000-000000000001"; // operaciones mayorista (semilla 461)
const token = jwt({ role: "authenticated", sub: SUB, session_id: "46100000-0000-4000-8000-0000000000a1", aud: "authenticated" });
Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt({ role: "anon" }), SUPABASE_SERVICE_ROLE_KEY: jwt({ role: "service_role" }) });
delete process.env.CRON_SECRET; delete process.env.MANTENIMIENTO_CLAVE;

// Proxy: quita /__/rest/v1, responde el GoTrue mínimo y CUENTA peticiones/bytes (evidencia de recursos).
const destino = new URL(REST);
const medida = { peticiones: 0, bytes: 0, porRuta: {} };
const proxy = http.createServer((req, res) => {
  if (req.url.startsWith("/__/auth/v1/user")) { medida.peticiones++; res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ id: SUB, aud: "authenticated", role: "authenticated", email: "operaciones.461@t461.test", app_metadata: {}, user_metadata: {} })); return; }
  const ruta = req.url.replace(/^\/__\/rest\/v1/, "").replace(/^\/__/, "") || "/";
  medida.peticiones++;
  const clave = `${req.method} ${ruta.split("?")[0]}`; medida.porRuta[clave] = (medida.porRuta[clave] ?? 0) + 1;
  const p = http.request({ host: destino.hostname, port: destino.port, path: ruta, method: req.method, headers: { ...req.headers, host: destino.host } }, (r) => {
    res.writeHead(r.statusCode, r.headers); r.on("data", (d) => { medida.bytes += d.length; }); r.pipe(res);
  });
  p.on("error", (e) => { res.writeHead(502); res.end(String(e)); });
  req.pipe(p);
});
await new Promise((ok) => proxy.listen(0, "127.0.0.1", ok));
process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${proxy.address().port}/__`;

const sesion = JSON.stringify({ access_token: token, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "x", user: { id: SUB, aud: "authenticated", role: "authenticated" } });
globalThis.__r461 = { cookie: { name: "sb-127-auth-token", value: "base64-" + Buffer.from(sesion).toString("base64url") } };
const datos = (src) => `data:text/javascript,${encodeURIComponent(src)}`;
nodeModule.registerHooks({ resolve(s, c, n) {
  if (s === "server-only") return { url: datos("export {}"), shortCircuit: true };
  if (s === "next/headers") return { url: datos("export async function cookies(){ const c = globalThis.__r461.cookie; return { getAll: () => [c], get: (n) => (n === c.name ? c : undefined), set(){} }; } export async function headers(){ return new Map(); }"), shortCircuit: true };
  if (s === "next/cache") return { url: datos("export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){}"), shortCircuit: true };
  if (s.startsWith(".") && !/\.[cm]?[jt]sx?$/.test(s)) { for (const ext of [".ts", ".tsx", "/index.ts"]) { try { return n(s + ext, c); } catch { /* siguiente */ } } }
  return n(s, c);
} });

const sql = (q) => execSync(`${PS} -c "${q.replace(/"/g, '\\"')}"`, { encoding: "utf8" }).trim();
let fallos = 0, comprobaciones = 0;
const ok = (c, m) => { comprobaciones++; console.log(`${c ? "OK   " : "FALLO"} ${m}`); if (!c) fallos++; };
const fmt = (n, mon) => (mon === "USD" ? `USD ${Number(n).toFixed(2)}` : `$ ${Number(n).toLocaleString("es-CO")}`);

const reservar = await import("../../app/(dashboard)/dashboard/reservar/actions.ts");
const { createClient } = await import("../../lib/supabase/server.ts");
const { getProgramaDetalle } = await import("../../lib/programas.ts");
const { totalDesdePrecios } = await import("../../lib/programas/precioReserva57.ts");

/** Importe que muestra la ficha (y por tanto el formulario) para la selección: el que el usuario confirma. */
async function importeFicha(programaId, sel) {
  const det = await getProgramaDetalle(await createClient(), programaId);
  const precios = sel.salidaId != null ? det.salidas.find((s) => s.id === sel.salidaId).precios : det.categorias.find((c) => c.id === sel.categoriaId).precios;
  const adultos = precios.filter((p) => p.acomodacion !== "nino" && p.pvp != null).map((p) => ({ acomodacion: p.acomodacion, pvp: p.pvp }));
  return totalDesdePrecios({ adultos, precioNino: null, habitaciones: sel.habs, ninos: 0 });
}

const PAX = [
  { nombres: "Ana", apellidos: "Prueba", tipoDoc: "CC", numeroDoc: "4611001", fechaNacimiento: "1985-03-02", nacionalidad: "Colombia", esInfante: false },
  { nombres: "Luis", apellidos: "Prueba", tipoDoc: "CC", numeroDoc: "4611002", fechaNacimiento: "1986-04-03", nacionalidad: "Colombia", esInfante: false },
];
const AL = { agencia: { id: 46101, nombre: "[461] Agencia Aurora" }, freelance: { id: 46102, nombre: "[461] Freelance Brisa" } };
const base = (prog, over = {}) => ({
  programaId: prog.id, categoriaId: prog.categoriaId ?? 0, salidaId: prog.salidaId, fechaIda: "2027-03-15", paxPorAcom: { doble: 1 }, ninos: 0,
  cliente: { nombres: "[461] Cliente", apellidos: `Caso ${prog.id}`, tipoDoc: "CC", numeroDoc: "4619" + prog.id, telefono: "3000000000", email: "cliente@t461.test" },
  tipoAsesor: "interno", asesorInterno: "[461] Operaciones Mayorista", agenciaNombre: "", agenciaAsesor: "", freelanceNombre: "", plazo: "2027-02-15", pasajeros: PAX, precioConfirmado: 0,
  ...over,
});
// Programas de la semilla (id; salida/categoría de la semilla)
const P = {
  1: { id: 46101, salidaId: Number(sql("select id from public.programa_salidas where programa_id = 46101")) },
  2: { id: 46102, salidaId: Number(sql("select id from public.programa_salidas where programa_id = 46102")) },
  3: { id: 46103, salidaId: Number(sql("select id from public.programa_salidas where programa_id = 46103")) },
  4: { id: 46104, salidaId: Number(sql("select id from public.programa_salidas where programa_id = 46104")) },
  5: { id: 46105, salidaId: Number(sql("select id from public.programa_salidas where programa_id = 46105")) },
  6: { id: 46106, categoriaId: 46106 }, 7: { id: 46107, categoriaId: 46107 }, 8: { id: 46108, categoriaId: 46108 }, 9: { id: 46109, categoriaId: 46109 },
};
const snapshotPreexistentes = () => sql("select md5(coalesce((select string_agg(to_jsonb(v)::text, '|' order by numero_contrato) from public.ventas v where numero_contrato in ('DTM-946101','DTM-946102')), '') || coalesce((select string_agg(to_jsonb(a)::text, '|' order by numero_contrato) from public.aliados_b2b a where numero_contrato in ('DTM-946101','DTM-946102')), ''))");
const antes = snapshotPreexistentes();
const f205antes = sql("select md5(prosrc) from pg_proc where oid = 'public.registrar_comision_b2b_reserva(text,bigint)'::regprocedure");

// ── casos ────────────────────────────────────────────────────────────────
// esperado.room = PVP de la habitación doble (2 pax); base = base comisionable del proveedor (2 pax); com = comisión B2B; cxp = obligación con el proveedor.
const CASOS = [
  { n: "P1 COP · agencia · PVP (comisionable)",      p: 1, aliado: "agencia",   modo: "comisionable", moneda: "COP", room: 2276000, base: 1800000, com: 90000,  cxp: 1820000, pagar: 2276000 },
  { n: "P1 COP · agencia · NETO",                     p: 1, aliado: "agencia",   modo: "neta",         moneda: "COP", room: 2276000, base: 1800000, com: 90000,  cxp: 1820000, pagar: 2186000 },
  { n: "P1 COP · freelance · PVP (comisionable)",     p: 1, aliado: "freelance", modo: "comisionable", moneda: "COP", room: 2276000, base: 1800000, com: 90000,  cxp: 1820000, pagar: 2276000 },
  { n: "P1 COP · freelance · NETO",                   p: 1, aliado: "freelance", modo: "neta",         moneda: "COP", room: 2276000, base: 1800000, com: 90000,  cxp: 1820000, pagar: 2186000 },
  { n: "P2 USD · agencia · PVP",                      p: 2, aliado: "agencia",   modo: "comisionable", moneda: "USD", room: 1138,    base: 900,     com: 45,     cxp: 910,     pagar: 1138 },
  { n: "P2 USD · freelance · NETO",                   p: 2, aliado: "freelance", modo: "neta",         moneda: "USD", room: 1138,    base: 900,     com: 45,     cxp: 910,     pagar: 1093 },
  { n: "P3 COP · 0 % explícito · agencia · PVP",      p: 3, aliado: "agencia",   modo: "comisionable", moneda: "COP", room: 2500000, base: 2000000, com: 0,      cxp: 2000000, pagar: 2500000, sinAviso: true },
  { n: "P8 COP · matriz PVP del proveedor · agencia · PVP", p: 8, aliado: "agencia", modo: "comisionable", moneda: "COP", room: 2000000, base: 2000000, com: 100000, cxp: 1800000, pagar: 2000000 },
  { n: "P8 COP · matriz PVP del proveedor · freelance · NETO", p: 8, aliado: "freelance", modo: "neta", moneda: "COP", room: 2000000, base: 2000000, com: 100000, cxp: 1800000, pagar: 1900000 },
  { n: "P9 USD · matriz PVP del proveedor · agencia · NETO", p: 9, aliado: "agencia", modo: "neta", moneda: "USD", room: 1000, base: 1000, com: 50, cxp: 900, pagar: 950 },
  { n: "P6 COP · matriz de neto SIN % (excepción: $0 + aviso interno) · freelance · PVP", p: 6, aliado: "freelance", modo: "comisionable", moneda: "COP", room: 2000000, base: 0, com: 0, cxp: 1600000, pagar: 2000000, excepcionMatriz: true },
];
const BLOQUEOS = [
  { n: "P4 sin configurar (regla inactiva, % vacío) → exige configurar", p: 4, aliado: "agencia", re: /Configura la comisión del proveedor/ },
  { n: "P5 10 % pero SIN tarifa de proveedor en la doble → sin evidencia de base", p: 5, aliado: "agencia", re: /base comisionable verificable del proveedor/ },
  { n: "P7 matriz de neto con 10 % configurado → sin evidencia de base", p: 7, aliado: "freelance", re: /base comisionable verificable del proveedor/ },
];

for (const c of CASOS) {
  console.log(`\n### ${c.n}`);
  const prog = P[c.p];
  const medidaIni = { ...medida, porRuta: { ...medida.porRuta } }; const t0 = performance.now();
  const importe = await importeFicha(prog.id, { salidaId: prog.salidaId, categoriaId: prog.categoriaId, habs: { doble: 1 } });
  ok(Math.abs(importe - c.room) < 0.005, `la ficha muestra ${fmt(importe, c.moneda)} por la habitación doble (esperado ${fmt(c.room, c.moneda)})`);
  const al = AL[c.aliado];
  const entrada = base(prog, { tipoAsesor: c.aliado, agenciaNombre: c.aliado === "agencia" ? al.nombre : "", freelanceNombre: c.aliado === "freelance" ? al.nombre : "", aliadoId: al.id, modoCompra: c.modo, precioConfirmado: importe });
  const previa = await reservar.terminosB2BPrograma({ ...entrada, pasajeros: [] });
  if (!previa.ok) { ok(false, `vista previa: ${previa.error}`); continue; }
  ok(Math.abs(previa.terminos.base - c.base) < 0.005 && Math.abs(previa.terminos.comision - c.com) < 0.005,
    `vista previa: base ${fmt(previa.terminos.base, c.moneda)}, comisión ${fmt(previa.terminos.comision, c.moneda)}, total exigible ${fmt(previa.terminos.total_exigible, c.moneda)}`);
  const confirmada = previa.comisionPrograma ? { importe: previa.comisionPrograma.importe, pctProveedor: previa.comisionPrograma.pctProveedor, pctParticipacion: previa.comisionPrograma.pctParticipacion, moneda: c.moneda } : null;
  const r = await reservar.reservarPrograma({ ...entrada, comisionProgramaConfirmada: confirmada });
  if (!r.ok) { ok(false, `reservar: ${r.error}`); continue; }
  const v = sql(`select numero_contrato||'|'||precio_venta||'|'||coalesce(comision_b2b,0)||'|'||coalesce(comision_estado,'')||'|'||coalesce(modo_compra,'')||'|'||tipo_asesor||'|'||canal||'|'||moneda||'|'||coalesce(aliado_id::text,'') from public.ventas where numero_contrato = '${r.numero}'`).split("|");
  const a = sql(`select base_comision||'|'||comision_valor||'|'||coalesce(programa_pct_proveedor::text,'NULL')||'|'||coalesce(programa_pct_participacion::text,'NULL')||'|'||estado||'|'||descontada_en_precio||'|'||programa_id from public.aliados_b2b where numero_contrato = '${r.numero}'`).split("|");
  // La reserva nace PENDIENTE: la obligación con el proveedor se guarda como PREVISTA (migración 288) hasta confirmar el contrato; se suman ambas.
  const cxp = Number(sql(`select (select coalesce(sum(valor_total),0) from public.cuentas_por_pagar where numero_contrato = '${r.numero}') + (select coalesce(sum((payload->>'valor_total')::numeric),0) from public.contrato_obligaciones_previstas where numero_contrato = '${r.numero}' and clase = 'cxp')`));
  const avisos = Number(sql(`select count(*) from public.avisos where numero_contrato = '${r.numero}' and tipo = 'programa_comision_sin_configurar'`));
  const ms = Math.round(performance.now() - t0);
  if (r.advertencias?.length) console.log("  advertencias: " + r.advertencias.join(" / "));
  console.log(`  contrato ${r.numero}: precio_venta ${fmt(v[1], c.moneda)} · comisión ${fmt(v[2], c.moneda)} (${v[3]}) · cobra al comprador ${fmt(v[1], c.moneda)} · CxP proveedor ${fmt(cxp, c.moneda)} · aliados_b2b base ${fmt(a[0], c.moneda)}, ${a[2]} % × ${a[3]}`);
  ok(Math.abs(Number(v[1]) - c.pagar) < 0.005, `lo que se cobra al comprador = ${fmt(c.pagar, c.moneda)} (${c.modo === "neta" ? "PVP − comisión" : "PVP completo"})`);
  ok(Math.abs(Number(v[2]) - c.com) < 0.005 && v[3] === (c.modo === "neta" ? "descontada" : "pendiente") && v[4] === c.modo && v[5] === c.aliado && v[6] === "B2B" && v[7] === c.moneda && v[8] === String(al.id),
    `venta releída: comisión ${fmt(c.com, c.moneda)}, estado ${c.modo === "neta" ? "descontada" : "pendiente"}, modo ${c.modo}, ${c.aliado}, B2B, ${c.moneda}, aliado ${al.id}`);
  ok(Math.abs(Number(a[0]) - c.base) < 0.005 && Math.abs(Number(a[1]) - c.com) < 0.005 && a[4] === (c.modo === "neta" ? "pagada" : "pendiente") && a[5] === String(c.modo === "neta") && a[6] === String(prog.id),
    `aliados_b2b: base ${fmt(c.base, c.moneda)} (del proveedor, NO del PVP), comisión ${fmt(c.com, c.moneda)}, ${c.modo === "neta" ? "pagada/descontada" : "pendiente"}`);
  ok(Math.abs(cxp - c.cxp) < 0.005, `CxP al proveedor releída = ${fmt(c.cxp, c.moneda)} (costo neto, sin tocar por la comisión B2B)`);
  if (c.excepcionMatriz) ok(avisos >= 1 && a[2] === "NULL", `excepción de matriz: % persistido NULL (≠ 0 %) y ${avisos} aviso(s) interno(s) para otro personal`);
  else ok(avisos === 0, "sin aviso interno de configuración");
  const dReq = medida.peticiones - medidaIni.peticiones;
  console.log(`  recursos: ${dReq} peticiones REST/GoTrue, ${ms} ms de reloj (preview + reservar + relecturas SQL)`);
}

console.log("\n=== Casos que deben RECHAZARSE sin crear nada");
for (const b of BLOQUEOS) {
  const prog = P[b.p]; const al = AL[b.aliado];
  const v0 = Number(sql("select count(*) from public.ventas")), s0 = Number(sql("select last_value from public.contrato_seq_mayorista")), c0 = Number(sql("select count(*) from public.aliados_b2b"));
  const importe = await importeFicha(prog.id, { salidaId: prog.salidaId, categoriaId: prog.categoriaId, habs: { doble: 1 } });
  const entrada = base(prog, { tipoAsesor: b.aliado, agenciaNombre: b.aliado === "agencia" ? al.nombre : "", freelanceNombre: b.aliado === "freelance" ? al.nombre : "", aliadoId: al.id, modoCompra: "comisionable", precioConfirmado: importe });
  const previa = await reservar.terminosB2BPrograma({ ...entrada, pasajeros: [] });
  // Como el formulario real: si la vista previa mostró una comisión, el aliado la confirma tal cual.
  const conf = previa.ok && previa.comisionPrograma ? { importe: previa.comisionPrograma.importe, pctProveedor: previa.comisionPrograma.pctProveedor, pctParticipacion: previa.comisionPrograma.pctParticipacion, moneda: "COP" } : null;
  const r = await reservar.reservarPrograma({ ...entrada, comisionProgramaConfirmada: conf });
  const msg = !r.ok ? r.error : "(se creó)";
  ok(!previa.ok && b.re.test(previa.error) && !r.ok && b.re.test(r.error)
     && Number(sql("select count(*) from public.ventas")) === v0 && Number(sql("select last_value from public.contrato_seq_mayorista")) === s0 && Number(sql("select count(*) from public.aliados_b2b")) === c0,
    `${b.n}: vista previa y reserva rechazan («${msg.slice(0, 90)}…»); sin venta, sin comisión, sin número consumido`);
}

console.log("\n=== Interno (B2C) sin cambios");
{
  const prog = P[1]; const importe = await importeFicha(prog.id, { salidaId: prog.salidaId, habs: { doble: 1 } });
  const r = await reservar.reservarPrograma(base(prog, { precioConfirmado: importe }));
  const v = r.ok ? sql(`select precio_venta||'|'||canal||'|'||coalesce(comision_b2b,0)||'|'||(select count(*) from public.aliados_b2b where numero_contrato = '${r.numero}') from public.ventas where numero_contrato = '${r.numero}'`).split("|") : [];
  ok(r.ok && Number(v[0]) === 2276000 && v[1] === "B2C" && Number(v[2]) === 0 && v[3] === "0", `venta interna B2C: precio $ 2.276.000, sin comisión B2B ni fila en aliados_b2b${r.ok ? "" : " — " + r.error}`);
}

console.log("\n=== Términos obsoletos (la participación cambió tras la vista previa)");
{
  const prog = P[1]; const al = AL.agencia; const importe = await importeFicha(prog.id, { salidaId: prog.salidaId, habs: { doble: 1 } });
  const entrada = base(prog, { tipoAsesor: "agencia", agenciaNombre: al.nombre, aliadoId: al.id, modoCompra: "comisionable", precioConfirmado: importe });
  const previa = await reservar.terminosB2BPrograma({ ...entrada, pasajeros: [] });
  const confirmada = { importe: previa.comisionPrograma.importe, pctProveedor: previa.comisionPrograma.pctProveedor, pctParticipacion: previa.comisionPrograma.pctParticipacion, moneda: "COP" };
  sql("update public.programas set pct_participacion_b2b = 0.6 where id = 46101");
  const v0 = Number(sql("select count(*) from public.ventas")), s0 = Number(sql("select last_value from public.contrato_seq_mayorista"));
  const r = await reservar.reservarPrograma({ ...entrada, comisionProgramaConfirmada: confirmada });
  ok(!r.ok && r.cambioComisionPrograma?.anterior === 90000 && r.cambioComisionPrograma?.nuevo === 108000 && Number(sql("select count(*) from public.ventas")) === v0 && Number(sql("select last_value from public.contrato_seq_mayorista")) === s0,
    `la comisión pasó de $ 90.000 a $ 108.000: la acción devuelve el cambio y NO crea ni numera nada${r.ok ? "" : " (" + (r.cambioComisionPrograma ? "cambio informado" : r.error) + ")"}`);
  sql("update public.programas set pct_participacion_b2b = 0.5 where id = 46101");
}

console.log("\n=== Contratos existentes y comisiones de paquetes: sin cambios");
ok(snapshotPreexistentes() === antes, "DTM-946101 (programa) y DTM-946102 (paquete, comisión general 12 %) + sus filas de aliados_b2b: huella idéntica antes y después de TODO el recorrido");
ok(sql("select md5(prosrc) from pg_proc where oid = 'public.registrar_comision_b2b_reserva(text,bigint)'::regprocedure") === f205antes, "registrar_comision_b2b_reserva (205, tarifario/paquetes) idéntica antes y después");
ok(Number(sql("select count(*) from public.aliados_b2b where numero_contrato = 'DTM-946102' and programa_id is null")) === 1, "la comisión de paquete DTM-946102 sigue sin columnas de programa (no se mezclaron las dos patas)");

console.log(`\nRECURSOS (todo el recorrido): ${medida.peticiones} peticiones por el proxy, ${(medida.bytes / 1024).toFixed(1)} KiB de respuesta; ruta más repetida: ${Object.entries(medida.porRuta).sort((x, y) => y[1] - x[1])[0]?.join(" × ")}`);
console.log(`=== ${comprobaciones} comprobaciones, ${fallos} fallo(s)`);
proxy.close();
process.exit(fallos ? 1 : 0);
