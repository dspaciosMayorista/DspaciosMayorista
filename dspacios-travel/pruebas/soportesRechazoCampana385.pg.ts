// 385 · Aviso en la CAMPANA del portal B2B cuando el equipo rechaza un soporte de pago — ACCIONES REALES (rechazarSoporte → soporte_rechazar; sondearAvisos/marcarAvisosLeidos) contra PostgreSQL + PostgREST locales y desechables.
// Solo se simulan la sesión (auth.getUser) y Storage (en memoria); el correo, cuando se prueba, sale a una captura HTTP local. Datos sintéticos.
// Lánzala con: PG_REACT=1 sh supabase/scripts/test_pg_local.sh p463m_pg <plantilla con la 385> PG385 pruebas/soportesRechazoCampana385.pg.ts
import { test, describe, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHmac, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import nodeModule from "node:module";
import { createClient as crearClienteSupabase } from "@supabase/supabase-js";

const CT = process.env.PG385_CONTENEDOR ?? "pgrevc";
const DB = process.env.PG385_BASE ?? "";
const PGRST = process.env.PG385_POSTGREST ?? "";
const SECRETO = process.env.PG385_JWT_SECRET ?? "";
if (!DB || DB === "postgres" || DB.startsWith("rev_consolidada") && !DB.startsWith("tpg_") || !PGRST || !SECRETO) throw new Error("Faltan PG385_BASE (desechable tpg_*), PG385_POSTGREST y PG385_JWT_SECRET: usa supabase/scripts/test_pg_local.sh.");

type ResolveHook = (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
const MODULOS_MINIMOS: Record<string, string> = { "server-only": "export {}", "next/cache": "export function revalidatePath() {} export function revalidateTag() {}" };
registerHooks({ resolve(specifier, context, nextResolve) { const src = MODULOS_MINIMOS[specifier]; if (src != null) return { url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true }; return nextResolve(specifier, context); } });

const b64u = (s: string) => Buffer.from(s).toString("base64url");
function jwt(payload: Record<string, unknown>): string {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64u(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 7200 }));
  return `${h}.${p}.${createHmac("sha256", SECRETO).update(`${h}.${p}`).digest("base64url")}`;
}

// ── Usuarios ──────────────────────────────────────────────────────────────
const U = {
  A: "00000000-0000-0000-0000-000000385a01",       // agencia Alfa, mayorista, ficha 8101 → dueña de los contratos DTM-93xx
  B: "00000000-0000-0000-0000-000000385a02",       // freelance Beta, mayorista, ficha 8102
  C: "00000000-0000-0000-0000-000000385a03",       // freelance Gamma, MINORISTA, ficha 8103 → dueño de MIN-9390
  A2: "00000000-0000-0000-0000-000000385a04",      // OTRA cuenta de la agencia Alfa (misma ficha 8101): también dueña por id
  HOMON: "00000000-0000-0000-0000-000000385a05",   // freelance de OTRA ficha (8104) con el MISMO NOMBRE que A: no es dueña (no se adivina por nombre)
  GER: "00000000-0000-0000-0000-000000385a06",     // gerencia mayorista
  GERMIN: "00000000-0000-0000-0000-000000385a07",  // gerencia minorista
  VENTA: "00000000-0000-0000-0000-000000385a08",   // venta mayorista, asesor de los contratos
  SUP: "00000000-0000-0000-0000-000000385a09",     // superadmin
  ADM: "00000000-0000-0000-0000-000000385a0a",     // administración mayorista
  OPE: "00000000-0000-0000-0000-000000385a0b",     // operaciones mayorista
  CV: "00000000-0000-0000-0000-000000385a0c",      // control_vuelo mayorista
} as const;
const PERFIL: Record<string, { rol: string; tenant: string; activo: boolean; email: string; nombre: string; aliado: number | null }> = {
  [U.A]: { rol: "agencia", tenant: "mayorista", activo: true, email: "alfa345@x.test", nombre: "Agencia Alfa 345", aliado: 8101 },
  [U.B]: { rol: "freelance", tenant: "mayorista", activo: true, email: "beta345@x.test", nombre: "Freelance Beta 345", aliado: 8102 },
  [U.C]: { rol: "freelance", tenant: "minorista", activo: true, email: "gamma345@x.test", nombre: "Freelance Gamma 345", aliado: 8103 },
  [U.A2]: { rol: "agencia", tenant: "mayorista", activo: true, email: "alfa2-345@x.test", nombre: "Segunda cuenta Alfa 345", aliado: 8101 },
  [U.HOMON]: { rol: "freelance", tenant: "mayorista", activo: true, email: "homonimo345@x.test", nombre: "Agencia Alfa 345", aliado: 8104 },
  [U.GER]: { rol: "gerencia", tenant: "mayorista", activo: true, email: "ger345@x.test", nombre: "Gerente 345", aliado: null },
  [U.GERMIN]: { rol: "gerencia", tenant: "minorista", activo: true, email: "germin345@x.test", nombre: "Gerente Min 345", aliado: null },
  [U.VENTA]: { rol: "venta", tenant: "mayorista", activo: true, email: "venta345@x.test", nombre: "Asesor 345", aliado: null },
  [U.SUP]: { rol: "superadmin", tenant: "mayorista", activo: true, email: "sup345@x.test", nombre: "Super 345", aliado: null },
  [U.ADM]: { rol: "administracion", tenant: "mayorista", activo: true, email: "adm345@x.test", nombre: "Admin 345", aliado: null },
  [U.OPE]: { rol: "operaciones", tenant: "mayorista", activo: true, email: "ope345@x.test", nombre: "Operaciones 345", aliado: null },
  [U.CV]: { rol: "control_vuelo", tenant: "mayorista", activo: true, email: "cv345@x.test", nombre: "Control vuelo 345", aliado: null },
};
const TOKEN_SERVICIO = jwt({ role: "service_role" });
let uidSesion: string = U.A;

// ── Storage en memoria ────────────────────────────────────────────────────
type Objeto = { bytes: Buffer; mime: string };
const almacen = new Map<string, Objeto>();
let subidas: { clave: string; sha: string }[] = [];
const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
async function storageFalso(url: string, init?: RequestInit): Promise<Response> {
  const ruta = decodeURIComponent(url.split("/storage/v1/")[1].split("?")[0]);
  const metodo = (init?.method ?? "GET").toUpperCase();
  if (ruta.startsWith("object/sign/") && metodo === "POST") return json(200, { signedURL: `/${ruta}?token=falso` });
  if (ruta.startsWith("object/") && metodo === "POST") {
    const clave = ruta.slice("object/".length);
    if (almacen.has(clave)) return json(409, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
    const bytes = Buffer.from(init?.body as Uint8Array);
    almacen.set(clave, { bytes, mime: new Headers(init?.headers).get("content-type") ?? "" });
    subidas.push({ clave, sha: createHash("sha256").update(bytes).digest("hex") });
    return json(200, { Id: clave, Key: clave });
  }
  if (ruta.startsWith("object/") && metodo === "DELETE") {
    const bucket = ruta.slice("object/".length);
    const { prefixes } = JSON.parse(String(init?.body)) as { prefixes: string[] };
    const quitados: { name: string }[] = [];
    for (const p of prefixes) { if (almacen.delete(`${bucket}/${p}`)) quitados.push({ name: p }); }
    return json(200, quitados);
  }
  return json(404, { message: "ruta de storage no simulada: " + ruta });
}

process.env.NEXT_PUBLIC_SUPABASE_URL = PGRST;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-local";
process.env.SUPABASE_SERVICE_ROLE_KEY = TOKEN_SERVICIO;
process.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3090";

const fetchLocal: typeof fetch = async (input, init) => {
  const url = String(input);
  if (url.includes("/storage/v1/")) return storageFalso(url, init);
  return fetch(url.replace("/rest/v1/", "/"), init);
};
function clienteLocal(token: string, usuario?: { id: string; email: string } | null) {
  const sb = crearClienteSupabase(PGRST, token, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fetchLocal } });
  if (usuario !== undefined) (sb.auth as unknown as { getUser: () => Promise<unknown> }).getUser = async () => ({ data: { user: usuario }, error: null });
  return sb;
}
const clienteSesion = () => uidSesion
  ? clienteLocal(jwt({ role: "authenticated", sub: uidSesion }), { id: uidSesion, email: PERFIL[uidSesion].email })
  : clienteLocal(jwt({ role: "anon" }), null);

function sql(q: string): string {
  return execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"],
    { input: q, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).trim();
}

mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => clienteSesion() } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => clienteLocal(TOKEN_SERVICIO) } });

// ── Captura de correo LOCAL (el mismo contrato HTTP que Mailpit: POST /api/v1/send en una dirección de esta máquina) ──
type Correo = { To: { Email: string }[]; Subject: string; HTML: string; Text: string; From: { Email: string } };
const correos: Correo[] = [];
let capturaEstado = 200;
const servidorCorreo = http.createServer((req, res) => {
  let cuerpo = "";
  req.on("data", (d) => { cuerpo += d; });
  req.on("end", () => {
    if (capturaEstado !== 200) { res.statusCode = capturaEstado; res.end("{}"); return; }
    correos.push(JSON.parse(cuerpo) as Correo);
    res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ ID: `m${correos.length}` }));
  });
});
await new Promise<void>((ok) => servidorCorreo.listen(0, "127.0.0.1", ok));
const PUERTO_CORREO = (servidorCorreo.address() as { port: number }).port;
const activarCorreo = () => { process.env.SOLICITUD_PROVEEDOR_EMAIL = "captura"; process.env.SOLICITUD_PROVEEDOR_CAPTURA_URL = `http://127.0.0.1:${PUERTO_CORREO}`; };
const apagarCorreo = () => { delete process.env.SOLICITUD_PROVEEDOR_EMAIL; };
activarCorreo();
after(() => { servidorCorreo.close(); });

const acc = await import("../app/portal/b2b/cartera/soportes-actions.ts");
const interno = await import("../app/(dashboard)/dashboard/contratos/[numero]/soportes-actions.ts");
const servidor = await import("../lib/soportes/servidor.ts");

// ── Utilidades ────────────────────────────────────────────────────────────
const pdf = (relleno = 200, marca = Math.random()) => Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from(String(marca).repeat(Math.max(1, Math.ceil(relleno / 5))))]);
function formulario(bytes: Buffer, nombre: string, extra: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("archivo", new File([bytes as BlobPart], nombre, { type: "application/pdf" }));
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return fd;
}
const idnC = (numero: string) => { const u = sql(`select contrato_uid from public.ventas where numero_contrato = '${numero}'`).trim(); return u ? { [numero]: u } : {}; };
const idnS = (id: number) => { const n = sql(`select numero_contrato from public.contrato_soportes_pago where id = ${id}`).trim(); return n ? idnC(n) : {}; };
const subir = (uid: string, numero: string, bytes = pdf(), nombre = "comprobante.pdf") => { uidSesion = uid; return acc.subirSoporte(formulario(bytes, nombre, { numero }), idnC(numero)); };
const corregir = (uid: string, id: number, bytes = pdf(), nombre = "corregido.pdf") => { uidSesion = uid; return acc.corregirSoporte(formulario(bytes, nombre, { id: String(id) }), idnS(id)); };
const rechazar = (uid: string, id: number, motivo: string) => { uidSesion = uid; return interno.rechazarSoporte(id, motivo, idnS(id)); };
const filas = (num: string) => sql(`select id || '|' || vigente || '|' || coalesce(motivo_retiro,'') || '|' || coalesce(corrige_id::text,'') || '|' || coalesce(nota_retiro,'') from public.contrato_soportes_pago where numero_contrato = '${num}' order by id`)
  .split("\n").filter(Boolean).map((l) => { const [id, vigente, motivo, corrige, nota] = l.split("|"); return { id: Number(id), vigente: vigente === "true", motivo, corrige: corrige ? Number(corrige) : null, nota }; });
const vigentes = (num: string) => filas(num).filter((f) => f.vigente);
const objetosDe = (num: string) => [...almacen.keys()].filter((k) => k.startsWith(`soportes-pago/${num}/`));
const msg = (r: { ok: boolean; error?: string }) => (r.ok ? "ok" : String(r.error));
// 354: el reintento opera por el id DURADERO del aviso (sigue sirviendo si el soporte ya se eliminó), no por el id del soporte.
const idAviso = (soporteId: number) => Number(sql(`select id from public.soporte_rechazo_aviso where soporte_id = ${soporteId}`));
const aviso = (id: number) => sql(`select estado || '|' || intentos || '|' || coalesce(destinatarios::text,'') from public.soporte_rechazo_aviso where soporte_id = ${id}`);
const RE_LIMITE = /máximo de soportes vigentes/;

function huella(num: string): Record<string, string> {
  const q = (s: string) => sql(s).trim();
  return {
    venta: q(`select md5(to_jsonb(v)::text) from public.ventas v where numero_contrato = '${num}'`),
    abonos: q(`select coalesce(md5(string_agg(to_jsonb(a)::text, '|' order by a.id)), 'sin') || ':' || count(*) from public.abonos a where numero_contrato = '${num}'`),
    cxp: q(`select coalesce(md5(string_agg(to_jsonb(c)::text, '|' order by c.id)), 'sin') from public.cuentas_por_pagar c where numero_contrato = '${num}'`),
    previstas: q(`select count(*) from public.contrato_obligaciones_previstas where numero_contrato = '${num}'`),
    comisiones: q(`select count(*) from public.aliados_b2b where numero_contrato = '${num}'`),
    asientos: q(`select count(*) from public.asientos_contables`),
    lineas: q(`select count(*) from public.asiento_lineas`),
  };
}

const NUM = { MAIN: "DTM-9301", CERO: "DTM-9302", LLENO: "DTM-9303", CARRERA: "DTM-9304", CORREO: "DTM-9305", SINDEST: "DTM-9306", ROLES: "DTM-9307", MIN: "MIN-9390", TOPE: "DTM-9308" };
const vtaSql = (num: string, cliente: string, tenant: string, aliado: number, estado = "confirmado") => `('${num}', '${cliente}', '${tenant}', 'CARTAGENA', current_date + 30, '${estado}', 1000000, 'COP', ${aliado}, 'Agencia Alfa 345', null, 'agencia', 'Asesor 345')`;

before(() => {
  sql(`
    insert into auth.users (id, email) values ${Object.entries(PERFIL).map(([id, p]) => `('${id}', '${p.email}')`).join(", ")} on conflict do nothing;
    insert into public.aliados (id, nombre, tipo, nit, activo) values
      (8101, 'Agencia Alfa 345', 'agencia', '900345001', true), (8102, 'Freelance Beta 345', 'freelance', '1034500002', true),
      (8103, 'Freelance Gamma 345', 'freelance', '1034500003', true), (8104, 'Freelance Delta 345', 'freelance', '1034500004', true) on conflict (id) do nothing;
    insert into public.usuarios (id, email, nombre, rol, activo, tenant, aliado_id) values
      ${Object.entries(PERFIL).map(([id, p]) => `('${id}', '${p.email}', '${p.nombre}', '${p.rol}', ${p.activo}, '${p.tenant}', ${p.aliado ?? "null"})`).join(", ")}
      on conflict (id) do update set nombre = excluded.nombre, email = excluded.email, rol = excluded.rol, activo = excluded.activo, tenant = excluded.tenant, aliado_id = excluded.aliado_id;
    insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, agencia_nombre, freelance_nombre, tipo_asesor, asesor) values
      ${vtaSql(NUM.MAIN, "Cliente Reservado 9301", "mayorista", 8101)},
      ${vtaSql(NUM.CERO, "Cliente 9302", "mayorista", 8101, "pendiente")},
      ${vtaSql(NUM.LLENO, "Cliente 9303", "mayorista", 8101)},
      ${vtaSql(NUM.CARRERA, "Cliente 9304", "mayorista", 8101)},
      ${vtaSql(NUM.CORREO, "Cliente 9305", "mayorista", 8101)},
      ${vtaSql(NUM.ROLES, "Cliente 9307", "mayorista", 8101)},
      ${vtaSql(NUM.TOPE, "Cliente 9308", "mayorista", 8101)},
      ('${NUM.SINDEST}', 'Cliente 9306', 'mayorista', 'CARTAGENA', current_date + 30, 'confirmado', 1000000, 'COP', 8102, null, 'Freelance Beta 345', 'freelance', 'Asesor 345'),
      ('${NUM.MIN}', 'Cliente Min 9390', 'minorista', 'CARTAGENA', current_date + 30, 'confirmado', 1000000, 'COP', 8103, null, 'Freelance Gamma 345', 'freelance', 'Asesor Min 345');
    insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) values
      ('${NUM.MAIN}', 100000, 'Transferencia', 'mayorista'), ('${NUM.LLENO}', 100000, 'Transferencia', 'mayorista'), ('${NUM.CARRERA}', 100000, 'Transferencia', 'mayorista'),
      ('${NUM.CORREO}', 100000, 'Transferencia', 'mayorista'), ('${NUM.ROLES}', 100000, 'Transferencia', 'mayorista'), ('${NUM.TOPE}', 100000, 'Transferencia', 'mayorista'),
      ('${NUM.SINDEST}', 100000, 'Transferencia', 'mayorista'), ('${NUM.MIN}', 100000, 'Transferencia', 'minorista');
  `);
});

// ── 385: utilidades de la campana ─────────────────────────────────────────────────────────────────────
const campana = await import("../lib/avisos/actions.ts");
const pres = await import("../lib/avisos/presentacion.ts");
const sondear = (uid: string) => { uidSesion = uid; return campana.sondearAvisos(false); };
const marcar = (uid: string, ids?: number[]) => { uidSesion = uid; return campana.marcarAvisosLeidos(ids); };
const T = "soporte_pago_rechazado";
/** Avisos de rechazo de una cuenta: [id, número, soporte, leído, archivado]. */
const deRechazo = (uid: string) => sql(`select id || '|' || numero_contrato || '|' || coalesce(soporte_id::text, '') || '|' || (leido_en is not null) || '|' || (archivado_en is not null) from public.avisos where usuario_id = '${uid}' and tipo = '${T}' order by id`)
  .split("\n").filter(Boolean).map((l) => { const [id, numero, soporte, leido, archivado] = l.split("|"); return { id: Number(id), numero, soporte: soporte ? Number(soporte) : null, leido: leido === "true", archivado: archivado === "true" }; });
const destinatariosDe = (soporteId: number) => sql(`select usuario_id from public.avisos where tipo = '${T}' and soporte_id = ${soporteId} order by usuario_id`).split("\n").filter(Boolean);
const totalDeTipo = () => Number(sql(`select count(*) from public.avisos where tipo = '${T}'`));
const EXTRA = { INACT: "00000000-0000-0000-0000-000000385a10", E: "00000000-0000-0000-0000-000000385a11" };
PERFIL[EXTRA.INACT] = { rol: "freelance", tenant: "mayorista", activo: false, email: "inactivo385@x.test", nombre: "Cuenta inactiva 385", aliado: 8101 };
PERFIL[EXTRA.E] = { rol: "freelance", tenant: "minorista", activo: true, email: "epsilon385@x.test", nombre: "Freelance Epsilon 385", aliado: 8105 };
before(() => {
  sql(`
    insert into auth.users (id, email) values ('${EXTRA.INACT}', 'inactivo385@x.test'), ('${EXTRA.E}', 'epsilon385@x.test') on conflict do nothing;
    insert into public.aliados (id, nombre, tipo, nit, activo) values (8105, 'Freelance Epsilon 385', 'freelance', '1034500005', true) on conflict (id) do nothing;
    insert into public.usuarios (id, email, nombre, rol, activo, tenant, aliado_id) values
      ('${EXTRA.INACT}', 'inactivo385@x.test', 'Cuenta inactiva 385', 'freelance', false, 'mayorista', 8101),
      ('${EXTRA.E}', 'epsilon385@x.test', 'Freelance Epsilon 385', 'freelance', true, 'minorista', 8105)
      on conflict (id) do update set nombre = excluded.nombre, email = excluded.email, rol = excluded.rol, activo = excluded.activo, tenant = excluded.tenant, aliado_id = excluded.aliado_id;`);
});

describe("385 · el rechazo crea el aviso de campana SOLO para las cuentas dueñas del contrato", () => {
  let s1 = 0, s2 = 0, aviso1: number[] = [];
  test("gerencia rechaza: avisan A y A2 (misma ficha 8101) y nadie más — ni la cuenta inactiva, ni el homónimo de otra ficha, ni otra agencia, ni el personal", async () => {
    assert.equal(msg(await subir(U.A, NUM.MAIN, pdf(300), "transferencia-mal.pdf")), "ok");
    assert.equal(msg(await subir(U.A, NUM.MAIN, pdf(301), "otro-pago.pdf")), "ok");
    [s1, s2] = vigentes(NUM.MAIN).map((f) => f.id);
    assert.equal(totalDeTipo(), 0, "antes de rechazar no hay avisos de este tipo");
    const r = await rechazar(U.GER, s1, "El comprobante es de otro contrato.");
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(destinatariosDe(s1), [U.A, U.A2].sort(), "exactamente las dos cuentas dueñas por id");
    assert.equal(totalDeTipo(), 2);
    for (const ajeno of [U.B, U.C, U.HOMON, EXTRA.INACT, EXTRA.E, U.GER, U.GERMIN, U.VENTA, U.SUP, U.ADM, U.OPE, U.CV]) assert.deepEqual(deRechazo(ajeno), [], `${PERFIL[ajeno].nombre} no recibe nada`);
    aviso1 = deRechazo(U.A).map((x) => x.id);
    assert.deepEqual(deRechazo(U.A).map((x) => [x.numero, x.soporte, x.leido, x.archivado]), [[NUM.MAIN, s1, false, false]], "con el número del contrato AL RECHAZAR y el soporte rechazado");
  });

  test("la campana REAL de A (sondearAvisos): una no leída con el texto útil y el enlace a su tarjeta de «Soportes de pago»; B, el homónimo y el personal interno no la ven", async () => {
    const a = await sondear(U.A);
    assert.equal(a.noLeidos, 1);
    const n = a.recientes.find((x) => x.tipo === T)!;
    assert.ok(n, "el aviso está en la lista");
    assert.deepEqual({ leido: n.leido, numero: n.numero_contrato, href: n.href }, { leido: false, numero: NUM.MAIN, href: `/portal/b2b/cartera?vista=soportes#contrato-${NUM.MAIN}` });
    assert.deepEqual(Object.keys(n).sort(), ["creado_en", "href", "id", "leido", "numero_contrato", "tipo"], "la forma pública del aviso no cambia: nada de cliente, motivo ni archivo");
    assert.match(pres.textoAviso(n.tipo, NUM.MAIN), /Rechazaron tu soporte de pago del contrato DTM-9301/);
    assert.equal((await sondear(U.A2)).noLeidos, 1, "la otra cuenta dueña también");
    for (const ajeno of [U.B, U.HOMON, U.C, EXTRA.E]) { const x = await sondear(ajeno); assert.equal(x.noLeidos, 0, PERFIL[ajeno].nombre); assert.ok(!x.recientes.some((y) => y.tipo === T)); }
    for (const interno of [U.GER, U.SUP]) { const x = await sondear(interno); assert.ok(!x.recientes.some((y) => y.tipo === T), "el personal no recibe el aviso del aliado"); }
  });

  test("el motivo y el rechazo están donde apunta el enlace: el cargador del portal devuelve el rechazado con su motivo para la cuenta dueña", async () => {
    const lista = await servidor.soportesRechazadosPendientes([NUM.MAIN]);
    assert.deepEqual(lista.filas.map((f) => [f.id, f.motivo]), [[s1, "El comprobante es de otro contrato."]]);
  });

  test("leer: abrir marca leído SOLO para esa cuenta; otra cuenta no puede marcar el aviso ajeno; «marcar todo» solo toca lo propio", async () => {
    assert.equal((await marcar(U.B, aviso1)).ok, true);
    assert.equal(deRechazo(U.A)[0].leido, false, "B no puede marcar el aviso de A");
    assert.equal((await marcar(U.A, aviso1)).ok, true);
    assert.equal(deRechazo(U.A)[0].leido, true);
    assert.equal((await sondear(U.A)).noLeidos, 0);
    const a = await sondear(U.A); assert.equal(a.recientes.find((x) => x.tipo === T)!.leido, true, "sigue en la lista, ya leído");
    assert.equal((await sondear(U.A2)).noLeidos, 1, "A2 sigue sin leer el suyo");
    assert.equal((await marcar(U.A2)).ok, true);
    assert.equal(deRechazo(U.A2)[0].leido, true);
  });

  test("sin duplicados: rechazar de nuevo falla sin crear nada; la base impide un segundo aviso por (cuenta, soporte); el reintento del correo no toca la campana", async () => {
    const antes = totalDeTipo();
    const otra = await rechazar(U.GER, s1, "otra vez");
    assert.equal(otra.ok, false);
    assert.equal(totalDeTipo(), antes);
    assert.throws(() => sql(`insert into public.avisos (usuario_id, tipo, numero_contrato, soporte_id) values ('${U.A}', '${T}', '${NUM.MAIN}', ${s1})`), /uq_avisos_soporte_rechazado|duplicate key/);
    uidSesion = U.GER; const re = await interno.reintentarAvisoRechazo(idAviso(s1)); assert.equal(re.ok, true);
    assert.equal(totalDeTipo(), antes, "reintentar el correo no crea ni borra avisos de campana");
  });

  test("eliminar el rechazado y corregir otro NO tocan la campana (el aviso sigue, con su enlace)", async () => {
    const antes = totalDeTipo();
    uidSesion = U.A;
    const el = await acc.eliminarSoporteRechazado(s1, idnS(s1));
    assert.equal(el.ok, true, JSON.stringify(el));
    assert.equal(sql(`select count(*) from public.contrato_soportes_pago where id = ${s1}`), "0", "el soporte se eliminó");
    assert.equal(deRechazo(U.A).length, 1, "el aviso de campana permanece");
    assert.equal(totalDeTipo(), antes);
    assert.equal((await rechazar(U.GER, s2, "falta la fecha")).ok, true);
    assert.equal(msg(await corregir(U.A, s2, pdf(302), "corregido.pdf")), "ok");
    assert.equal(totalDeTipo(), antes + 2, "el segundo rechazo creó sus dos avisos; la corrección no creó ninguno");
  });
});

describe("385 · el aviso no depende del correo", () => {
  test("correo APAGADO (sin configuración): el rechazo se guarda, el correo queda «no_configurado» y la campana igualmente avisa", async () => {
    assert.equal(msg(await subir(U.A, NUM.CORREO, pdf(400), "sin-correo.pdf")), "ok");
    const id = vigentes(NUM.CORREO)[0].id;
    apagarCorreo(); correos.length = 0;
    const r = await rechazar(U.GER, id, "correo apagado");
    activarCorreo();
    assert.equal(r.ok && r.aviso.estado, "no_configurado");
    assert.equal(correos.length, 0);
    assert.deepEqual(destinatariosDe(id), [U.A, U.A2].sort());
    assert.equal((await sondear(U.A)).recientes.some((x) => x.tipo === T && x.numero_contrato === NUM.CORREO && !x.leido), true);
  });

  test("correo que FALLA (captura 500): el aviso de campana existe igual; al reintentar el correo no se duplica", async () => {
    assert.equal(msg(await subir(U.A, NUM.TOPE, pdf(410), "falla-correo.pdf")), "ok");
    const id = vigentes(NUM.TOPE)[0].id;
    correos.length = 0; capturaEstado = 500;
    let r;
    try { r = await rechazar(U.GER, id, "correo caído"); } finally { capturaEstado = 200; }
    assert.equal(r.ok && r.aviso.estado, "fallido");
    assert.deepEqual(destinatariosDe(id), [U.A, U.A2].sort());
    const antes = totalDeTipo();
    uidSesion = U.GER; assert.equal((await interno.reintentarAvisoRechazo(idAviso(id))).ok, true);
    assert.equal(totalDeTipo(), antes);
  });

  test("una cuenta dueña SIN correo registrado también recibe la campana (el correo la omite, la campana no)", async () => {
    sql(`update public.usuarios set email = '' where id = '${U.A2}'`);
    try {
      assert.equal(msg(await subir(U.A, NUM.ROLES, pdf(420), "sin-correo-a2.pdf")), "ok");
      const id = vigentes(NUM.ROLES)[0].id;
      correos.length = 0;
      assert.equal((await rechazar(U.GER, id, "revisar")).ok, true);
      assert.deepEqual(correos.map((c) => c.To[0].Email), ["alfa345@x.test"], "el correo solo llegó a la cuenta con dirección");
      assert.deepEqual(destinatariosDe(id), [U.A, U.A2].sort(), "la campana llegó a las dos");
    } finally { sql(`update public.usuarios set email = '${PERFIL[U.A2].email}' where id = '${U.A2}'`); }
  });
});

describe("385 · aislamiento por identidad estable: agencia, ficha y número reutilizado", () => {
  test("agencia minorista: solo la cuenta dueña (C) recibe el aviso; ni la mayorista ni la de otra ficha", async () => {
    assert.equal(msg(await subir(U.C, NUM.MIN, pdf(500), "min.pdf")), "ok");
    const id = vigentes(NUM.MIN)[0].id;
    assert.equal((await rechazar(U.GERMIN, id, "revisar min")).ok, true);
    assert.deepEqual(destinatariosDe(id), [U.C]);
    for (const x of [U.A, U.A2, U.B, EXTRA.E]) assert.deepEqual(deRechazo(x).filter((y) => y.soporte === id), []);
  });

  test("un aviso de rechazo SIN identidad estable (contrato_uid nulo, p. ej. histórico de la 354) no avisa a nadie por nombre ni por número — igual que el correo", async () => {
    assert.equal(msg(await subir(U.B, NUM.SINDEST, pdf(510), "sin-uid.pdf")), "ok");
    const id = vigentes(NUM.SINDEST)[0].id;
    const antes = totalDeTipo();
    sql(`insert into public.soporte_rechazo_aviso (soporte_id, tenant, numero_contrato_al_rechazar, contrato_uid, aliado_id, b2b_usuario_id, nombre_original, motivo, subido_por)
          values (${id}, 'mayorista', '${NUM.SINDEST}', null, 8102, '${U.B}', 'sin-uid.pdf', 'histórico sin identidad', '${U.B}')`);
    assert.deepEqual(destinatariosDe(id), [], "sin contrato_uid no hay destinatarios");
    assert.equal(totalDeTipo(), antes);
  });

  const N = "MIN-00-9385";
  test("número REUTILIZADO: el aviso del contrato viejo se archiva y no aparece ni para su dueña ni para el aliado del contrato nuevo; un rechazo nuevo avisa solo al dueño nuevo", async () => {
    sql(`
      insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, freelance_nombre, tipo_asesor, asesor)
        values ('${N}', 'Cliente Viejo', 'minorista', 'SAN ANDRES', current_date + 20, 'activo', 500000, 'COP', 8103, 'Freelance Gamma 345', 'freelance', 'Asesor Viejo');
      insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) values ('${N}', 100, 'Transferencia', 'minorista');`);
    assert.equal(msg(await subir(U.C, N, pdf(520), "viejo.pdf")), "ok");
    const idViejo = vigentes(N)[0].id;
    assert.equal((await rechazar(U.GERMIN, idViejo, "contrato viejo")).ok, true);
    assert.equal(deRechazo(U.C).filter((x) => x.numero === N).length, 1);
    assert.equal((await sondear(U.C)).recientes.some((x) => x.tipo === T && x.numero_contrato === N), true, "antes de eliminar, la dueña lo ve");
    sql(`begin; select set_config('request.jwt.claims', '{"sub":"${U.SUP}","role":"authenticated"}', true); set local role authenticated; select public.eliminar_contrato('${N}', true); commit;`);
    sql(`
      insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, freelance_nombre, tipo_asesor, asesor)
        values ('${N}', 'Cliente Nuevo', 'minorista', 'CARTAGENA', current_date + 30, 'activo', 700000, 'COP', 8105, 'Freelance Epsilon 385', 'freelance', 'Asesor Nuevo');
      insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) values ('${N}', 100, 'Transferencia', 'minorista');`);
    assert.deepEqual(deRechazo(U.C).filter((x) => x.numero === N).map((x) => x.archivado), [true], "el aviso viejo quedó archivado con su contrato");
    for (const uid of [U.C, EXTRA.E]) {
      const x = await sondear(uid);
      assert.ok(!x.recientes.some((y) => y.tipo === T && y.numero_contrato === N), `${PERFIL[uid].nombre}: el rechazo histórico no se asocia al número reutilizado`);
    }
    assert.equal((await sondear(EXTRA.E)).noLeidos, 0);
    assert.equal(deRechazo(U.C).filter((x) => x.numero === N && !x.archivado).length, 0, "ningún aviso vivo de ese número para la dueña vieja");
    // el contrato nuevo, de OTRO aliado, tiene su propio rechazo: avisa solo a su dueño
    assert.equal(msg(await subir(EXTRA.E, N, pdf(521), "nuevo.pdf")), "ok");
    const idNuevo = vigentes(N)[0].id;
    assert.equal((await rechazar(U.GERMIN, idNuevo, "contrato nuevo")).ok, true);
    assert.deepEqual(destinatariosDe(idNuevo), [EXTRA.E]);
    assert.equal((await sondear(EXTRA.E)).noLeidos, 1);
    assert.equal(deRechazo(U.C).filter((x) => x.soporte === idNuevo).length, 0, "la dueña del contrato viejo no recibe el rechazo del nuevo");
  });
});
