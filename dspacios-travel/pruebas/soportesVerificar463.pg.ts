// PR463 · R463-UI1 — VERIFICACIÓN AUTORITATIVA por id del resultado de «Eliminar soporte» tras una respuesta perdida: ACCIÓN REAL (verificarSoporteRechazado) → PostgREST → PostgreSQL.
// Requiere la 385 (la prueba de propiedad de un id ya borrado es el aviso de campana de esa cuenta). Solo se simulan la sesión y Storage (en memoria).
// Lánzala con: PG_REACT=1 sh supabase/scripts/test_pg_local.sh <contenedor> <plantilla con 385> PG345 pruebas/soportesVerificar463.pg.ts
// (base del encabezado: soportesRechazo345.pg.ts)
// Solo se simulan la sesión (auth.getUser) y Storage (en memoria); el correo sale por el transporte REAL de captura local hacia un servidor HTTP de esta máquina (el mismo contrato que Mailpit).
// Lánzala con: PG_REACT=1 sh supabase/scripts/test_pg_local.sh pgrevc rev_consolidada_base PG345 pruebas/soportesRechazo345.pg.ts supabase/migrations/20260601000345_soportes_pago_rechazo.sql
import { test, describe, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHmac, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import nodeModule from "node:module";
import { createClient as crearClienteSupabase } from "@supabase/supabase-js";

const CT = process.env.PG345_CONTENEDOR ?? "pgrevc";
const DB = process.env.PG345_BASE ?? "";
const PGRST = process.env.PG345_POSTGREST ?? "";
const SECRETO = process.env.PG345_JWT_SECRET ?? "";
if (!DB || DB === "postgres" || DB.startsWith("rev_consolidada") && !DB.startsWith("tpg_") || !PGRST || !SECRETO) throw new Error("Faltan PG345_BASE (desechable tpg_*), PG345_POSTGREST y PG345_JWT_SECRET: usa supabase/scripts/test_pg_local.sh.");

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
  A: "00000000-0000-0000-0000-000000345a01",       // agencia Alfa, mayorista, ficha 8101 → dueña de los contratos DTM-93xx
  B: "00000000-0000-0000-0000-000000345a02",       // freelance Beta, mayorista, ficha 8102
  C: "00000000-0000-0000-0000-000000345a03",       // freelance Gamma, MINORISTA, ficha 8103 → dueño de MIN-9390
  A2: "00000000-0000-0000-0000-000000345a04",      // OTRA cuenta de la agencia Alfa (misma ficha 8101): también dueña por id
  HOMON: "00000000-0000-0000-0000-000000345a05",   // freelance de OTRA ficha (8104) con el MISMO NOMBRE que A: no es dueña (no se adivina por nombre)
  GER: "00000000-0000-0000-0000-000000345a06",     // gerencia mayorista
  GERMIN: "00000000-0000-0000-0000-000000345a07",  // gerencia minorista
  VENTA: "00000000-0000-0000-0000-000000345a08",   // venta mayorista, asesor de los contratos
  SUP: "00000000-0000-0000-0000-000000345a09",     // superadmin
  ADM: "00000000-0000-0000-0000-000000345a0a",     // administración mayorista
  OPE: "00000000-0000-0000-0000-000000345a0b",     // operaciones mayorista
  CV: "00000000-0000-0000-0000-000000345a0c",      // control_vuelo mayorista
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

let fallaLectura = false;   // simula que la LECTURA de verificación falla (base/red caída)
const fetchLocal: typeof fetch = async (input, init) => {
  const url = String(input);
  if (fallaLectura && url.includes("/rest/v1/")) return json(500, { message: "lectura caída (prueba)" });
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

const verificar = (uid: string, id: number, numero?: string) => { uidSesion = uid; return acc.verificarSoporteRechazado(id, numero ? idnC(numero) : idnS(id)); };
const eliminar = (id: number) => { uidSesion = U.A; return acc.eliminarSoporteRechazado(id, idnS(id)); };
const existe = (id: number) => sql(`select count(*) from public.contrato_soportes_pago where id = ${id}`) === "1";
const sigueRechazoPendiente = (id: number) => sql(`select count(*) from public.contrato_soportes_pago s where s.id = ${id} and s.motivo_retiro = 'rechazo' and not s.vigente and not exists (select 1 from public.contrato_soportes_pago c where c.corrige_id = s.id)`) === "1";
async function rechazado(num: string, nombre: string) {
  assert.equal(msg(await subir(U.A, num, pdf(300), nombre)), "ok");
  const id = filas(num).find((f) => f.vigente)!.id;
  assert.equal((await rechazar(U.GER, id, "No corresponde a este contrato.")).ok, true);
  return id;
}

describe("463 · verificarSoporteRechazado: estado real por id (solo lectura)", () => {
  test("rechazo sin corregir → «pendiente» para el dueño (A y la otra cuenta A2 de la ficha); un aliado ajeno, el homónimo de otra ficha y otra agencia NO obtienen nada del soporte; sin sesión = desconocido", async () => {
    const id = await rechazado(NUM.CORREO, "pendiente.pdf");
    assert.deepEqual(await verificar(U.A, id), { ok: true, estado: "pendiente" });
    assert.deepEqual(await verificar(U.A2, id), { ok: true, estado: "pendiente" });
    assert.deepEqual(await verificar(U.B, id), { ok: true, estado: "no-disponible" });
    assert.deepEqual(await verificar(U.HOMON, id), { ok: true, estado: "no-disponible" });
    assert.deepEqual(await verificar(U.C, id), { ok: true, estado: "no-disponible" }, "otra agencia (minorista)");
    assert.equal((await verificar("", id)).ok, false);
  });

  test("CORRECCIÓN concurrente: el rechazo corregido sale de la lista de pendientes SIN borrarse → «corregido» (nunca «eliminado»); la fila sigue", async () => {
    const id = await rechazado(NUM.TOPE, "se-corrige.pdf");
    assert.equal(msg(await corregir(U.A, id, pdf(400, 400), "corregido.pdf")), "ok");
    assert.deepEqual(await verificar(U.A, id), { ok: true, estado: "corregido" });
    assert.equal(existe(id), true);
    assert.equal(sigueRechazoPendiente(id), false, "ya no figura como rechazo pendiente");
  });

  test("tras la eliminación REAL: fila ausente + prueba de propiedad (aviso de campana por soporte_id) → «eliminado» para sus dueños; ajeno, homónimo e id inexistente dan EXACTAMENTE la misma respuesta (no revela existencia)", async () => {
    const id = await rechazado(NUM.ROLES, "se-elimina.pdf");
    assert.ok(Number(sql(`select count(*) from public.avisos where tipo = 'soporte_pago_rechazado' and soporte_id = ${id}`)) >= 1, "la 385 dejó el aviso de campana");
    const r = await eliminar(id); assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(existe(id), false);
    assert.deepEqual(await verificar(U.A, id), { ok: true, estado: "eliminado" });
    assert.deepEqual(await verificar(U.A2, id), { ok: true, estado: "eliminado" });
    const ajeno = await verificar(U.B, id), homonimo = await verificar(U.HOMON, id), inexistente = await verificar(U.A, 987_654_321);
    assert.deepEqual(ajeno, { ok: true, estado: "no-disponible" });
    assert.deepEqual(homonimo, ajeno); assert.deepEqual(inexistente, ajeno);
  });

  test("la lectura FALLA (base/red caída): resultado DESCONOCIDO ({ok:false}), nunca «eliminado» ni «pendiente»; al volver, responde el estado real", async () => {
    const id = await rechazado(NUM.CERO, "lectura-falla.pdf");
    fallaLectura = true;
    try {
      const r = await verificar(U.A, id);
      assert.equal(r.ok, false); assert.ok(!("estado" in r));
    } finally { fallaLectura = false; }
    assert.deepEqual(await verificar(U.A, id), { ok: true, estado: "pendiente" });
  });

  test("es de SOLO LECTURA: verificar (también repetido y como ajeno) no cambia soportes, avisos, campana, archivos, abonos ni asientos", async () => {
    const id = await rechazado(NUM.LLENO, "solo-lectura.pdf");
    const foto = () => JSON.stringify([sql(`select md5(string_agg(to_jsonb(s)::text, '|' order by s.id)) from public.contrato_soportes_pago s`), sql(`select count(*) || ':' || count(leido_en) from public.avisos`), sql(`select count(*) from public.soporte_rechazo_aviso`), almacen.size, huella(NUM.LLENO)]);
    const antes = foto();
    for (const uid of [U.A, U.A, U.B]) await verificar(uid, id);
    assert.equal(foto(), antes);
  });
});
