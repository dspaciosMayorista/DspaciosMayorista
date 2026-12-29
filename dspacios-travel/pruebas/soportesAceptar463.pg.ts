// PR #463 · Soportes de pago: ACEPTAR al registrar un abono + ELIMINAR un rechazado — ACCIONES REALES contra PostgreSQL + PostgREST locales y desechables (cadena de migraciones hasta la 343 + 345).
// Solo se simulan la sesión (auth.getUser) y Storage (en memoria); el correo sale por el transporte REAL de captura local hacia un servidor HTTP de esta máquina (el mismo contrato que Mailpit).
// Lánzala con: PG_REACT=1 sh supabase/scripts/test_pg_local.sh pgrevc rev_consolidada_base PG463 pruebas/soportesAceptar463.pg.ts
import { test, describe, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHmac, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import nodeModule from "node:module";
import { createClient as crearClienteSupabase } from "@supabase/supabase-js";
import { cabecerasIdentidad, type IdentidadContrato } from "../lib/contrato/identidad.ts";

const CT = process.env.PG463_CONTENEDOR ?? "pgrevc";
const DB = process.env.PG463_BASE ?? "";
const PGRST = process.env.PG463_POSTGREST ?? "";
const SECRETO = process.env.PG463_JWT_SECRET ?? "";
if (!DB || DB === "postgres" || DB.startsWith("rev_consolidada") && !DB.startsWith("tpg_") || !PGRST || !SECRETO) throw new Error("Faltan PG463_BASE (desechable tpg_*), PG463_POSTGREST y PG463_JWT_SECRET: usa supabase/scripts/test_pg_local.sh.");

type ResolveHook = (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
const MODULOS_MINIMOS: Record<string, string> = { "server-only": "export {}", "next/cache": "export function revalidatePath(p) { (globalThis.__rv463 ??= []).push(String(p)); } export function revalidateTag() {}" };
registerHooks({ resolve(specifier, context, nextResolve) { const src = MODULOS_MINIMOS[specifier]; if (src != null) return { url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true }; return nextResolve(specifier, context); } });

const b64u = (s: string) => Buffer.from(s).toString("base64url");
function jwt(payload: Record<string, unknown>): string {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64u(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 7200 }));
  return `${h}.${p}.${createHmac("sha256", SECRETO).update(`${h}.${p}`).digest("base64url")}`;
}

// ── Usuarios ──────────────────────────────────────────────────────────────
const U = {
  A: "00000000-0000-0000-0000-000000463a01",       // agencia Alfa, mayorista, ficha 8101 → dueña de los contratos DTM-93xx
  B: "00000000-0000-0000-0000-000000463a02",       // freelance Beta, mayorista, ficha 8102
  C: "00000000-0000-0000-0000-000000463a03",       // freelance Gamma, MINORISTA, ficha 8103 → dueño de MIN-9390
  A2: "00000000-0000-0000-0000-000000463a04",      // OTRA cuenta de la agencia Alfa (misma ficha 8101): también dueña por id
  HOMON: "00000000-0000-0000-0000-000000463a05",   // freelance de OTRA ficha (8104) con el MISMO NOMBRE que A: no es dueña (no se adivina por nombre)
  GER: "00000000-0000-0000-0000-000000463a06",     // gerencia mayorista
  GERMIN: "00000000-0000-0000-0000-000000463a07",  // gerencia minorista
  VENTA: "00000000-0000-0000-0000-000000463a08",   // venta mayorista, asesor de los contratos
  SUP: "00000000-0000-0000-0000-000000463a09",     // superadmin
  ADM: "00000000-0000-0000-0000-000000463a0a",     // administración mayorista
  OPE: "00000000-0000-0000-0000-000000463a0b",     // operaciones mayorista
  CV: "00000000-0000-0000-0000-000000463a0c",      // control_vuelo mayorista
  ADMMIN: "00000000-0000-0000-0000-000000463a0d",  // administración MINORISTA (rol NO global: no opera en la otra agencia)
} as const;
const PERFIL: Record<string, { rol: string; tenant: string; activo: boolean; email: string; nombre: string; aliado: number | null }> = {
  [U.A]: { rol: "agencia", tenant: "mayorista", activo: true, email: "alfa463@x.test", nombre: "Agencia Alfa 463", aliado: 8101 },
  [U.B]: { rol: "freelance", tenant: "mayorista", activo: true, email: "beta463@x.test", nombre: "Freelance Beta 463", aliado: 8102 },
  [U.C]: { rol: "freelance", tenant: "minorista", activo: true, email: "gamma463@x.test", nombre: "Freelance Gamma 463", aliado: 8103 },
  [U.A2]: { rol: "agencia", tenant: "mayorista", activo: true, email: "alfa2-463@x.test", nombre: "Segunda cuenta Alfa 463", aliado: 8101 },
  [U.HOMON]: { rol: "freelance", tenant: "mayorista", activo: true, email: "homonimo463@x.test", nombre: "Agencia Alfa 463", aliado: 8104 },
  [U.GER]: { rol: "gerencia", tenant: "mayorista", activo: true, email: "ger463@x.test", nombre: "Gerente 463", aliado: null },
  [U.GERMIN]: { rol: "gerencia", tenant: "minorista", activo: true, email: "germin463@x.test", nombre: "Gerente Min 463", aliado: null },
  [U.VENTA]: { rol: "venta", tenant: "mayorista", activo: true, email: "venta463@x.test", nombre: "Asesor 463", aliado: null },
  [U.SUP]: { rol: "superadmin", tenant: "mayorista", activo: true, email: "sup463@x.test", nombre: "Super 463", aliado: null },
  [U.ADM]: { rol: "administracion", tenant: "mayorista", activo: true, email: "adm463@x.test", nombre: "Admin 463", aliado: null },
  [U.OPE]: { rol: "operaciones", tenant: "mayorista", activo: true, email: "ope463@x.test", nombre: "Operaciones 463", aliado: null },
  [U.CV]: { rol: "control_vuelo", tenant: "mayorista", activo: true, email: "cv463@x.test", nombre: "Control vuelo 463", aliado: null },
  [U.ADMMIN]: { rol: "administracion", tenant: "minorista", activo: true, email: "admmin463@x.test", nombre: "Admin Min 463", aliado: null },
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

// Inyección de fallos CONTROLADA por cada prueba: Storage que falla al borrar, y «respuesta perdida» de una RPC (la petición LLEGA y se confirma en la base, pero quien llamó nunca ve la respuesta).
const fallos: { storageBorrar: number; perdida: Record<string, number> } = { storageBorrar: 0, perdida: {} };
const fetchLocal: typeof fetch = async (input, init) => {
  const url = String(input);
  if (url.includes("/storage/v1/")) {
    if (fallos.storageBorrar > 0 && (init?.method ?? "GET").toUpperCase() === "DELETE") { fallos.storageBorrar--; return json(500, { statusCode: "500", error: "Internal", message: "storage caído (inyectado)" }); }
    return storageFalso(url, init);
  }
  const respuesta = await fetch(url.replace("/rest/v1/", "/"), init);   // la petición SÍ llega a PostgreSQL y se confirma
  const rpc = /\/rpc\/([a-z0-9_]+)/.exec(url)?.[1];
  if (rpc && (fallos.perdida[rpc] ?? 0) > 0) { fallos.perdida[rpc]--; throw new TypeError("fetch failed (respuesta perdida, inyectada)"); }
  return respuesta;
};
function clienteLocal(token: string, usuario?: { id: string; email: string } | null, headers: Record<string, string> = {}) {
  const sb = crearClienteSupabase(PGRST, token, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fetchLocal, headers } });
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
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: (identidad?: IdentidadContrato) => clienteLocal(TOKEN_SERVICIO, undefined, cabecerasIdentidad(identidad)) } });   // como el real: la identidad viaja en cabeceras hasta la guarda de la base (#75)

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

const abonosAcc = await import("../app/(dashboard)/dashboard/contratos/actions.ts");
const { soportesAceptables } = await import("../lib/soportes/aceptar.ts");

// ── Contratos de la prueba ──────────────────────────────────────────────────
//   D1 (COP) y D2 (COP): del aliado Alfa — D2 es el contrato «ajeno» para probar un soporte de otro contrato.
//   D3 (USD): cobrado en dólares.  D4: minorista (otra agencia).  D5: contrato que se elimina y cuyo número se reutiliza (identidad).
//   D6/D7/D8: eliminación y recuperación (Storage, respuesta perdida).  D9: ya cubierto (pago adicional con confirmación).  D10: pareja COP/USD sin soporte (comparación).
const N = { D1: "DTM-9401", D2: "DTM-9402", D3: "DTM-9403", D4: "MIN-9490", D5: "DTM-9405", D6: "DTM-9406", D7: "DTM-9407", D8: "DTM-9408", D9: "DTM-9409", D10: "DTM-9410", D11: "DTM-9411" };
const fila = (num: string, cliente: string, tenant: string, aliado: number, moneda = "COP", precio = 1_000_000, estado = "confirmado") =>
  `('${num}', '${cliente}', '${tenant}', 'CARTAGENA', current_date + 30, '${estado}', ${precio}, '${moneda}', ${aliado}, 'Agencia Alfa 463', null, 'agencia', 'Asesor 463')`;

before(() => {
  sql(`
    insert into auth.users (id, email) values ${Object.entries(PERFIL).map(([id, p]) => `('${id}', '${p.email}')`).join(", ")} on conflict do nothing;
    insert into public.aliados (id, nombre, tipo, nit, activo) values
      (8101, 'Agencia Alfa 463', 'agencia', '900463001', true), (8102, 'Freelance Beta 463', 'freelance', '1046300002', true),
      (8103, 'Freelance Gamma 463', 'freelance', '1046300003', true), (8104, 'Freelance Delta 463', 'freelance', '1046300004', true) on conflict (id) do nothing;
    insert into public.usuarios (id, email, nombre, rol, activo, tenant, aliado_id) values
      ${Object.entries(PERFIL).map(([id, p]) => `('${id}', '${p.email}', '${p.nombre}', '${p.rol}', ${p.activo}, '${p.tenant}', ${p.aliado ?? "null"})`).join(", ")}
      on conflict (id) do update set nombre = excluded.nombre, email = excluded.email, rol = excluded.rol, activo = excluded.activo, tenant = excluded.tenant, aliado_id = excluded.aliado_id;
    insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, agencia_nombre, freelance_nombre, tipo_asesor, asesor) values
      ${fila(N.D1, "Cliente 9401", "mayorista", 8101)}, ${fila(N.D2, "Cliente 9402", "mayorista", 8101)}, ${fila(N.D3, "Cliente 9403", "mayorista", 8101, "USD", 1000)},
      ${fila(N.D4, "Cliente 9490", "minorista", 8103)}, ${fila(N.D5, "Cliente 9405", "mayorista", 8101)}, ${fila(N.D6, "Cliente 9406", "mayorista", 8101)},
      ${fila(N.D7, "Cliente 9407", "mayorista", 8101)}, ${fila(N.D8, "Cliente 9408", "mayorista", 8101)}, ${fila(N.D9, "Cliente 9409", "mayorista", 8101, "COP", 300_000)},
      ${fila(N.D10, "Cliente 9410", "mayorista", 8101, "USD", 1000)}, ${fila(N.D11, "Cliente 9411", "mayorista", 8101)};
    -- un abono previo por contrato COP (cupo: soportes vigentes <= abonos + 1); D9 queda CUBIERTO (300.000 de 300.000).
    insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) values
      ('${N.D1}', 100000, 'Transferencia', 'mayorista'), ('${N.D2}', 100000, 'Transferencia', 'mayorista'), ('${N.D4}', 100000, 'Transferencia', 'minorista'),
      ('${N.D5}', 100000, 'Transferencia', 'mayorista'), ('${N.D6}', 100000, 'Transferencia', 'mayorista'), ('${N.D7}', 100000, 'Transferencia', 'mayorista'),
      ('${N.D8}', 100000, 'Transferencia', 'mayorista'), ('${N.D9}', 300000, 'Transferencia', 'mayorista'), ('${N.D11}', 100000, 'Transferencia', 'mayorista');
  `);
});

// ── Utilidades de ESTA prueba ───────────────────────────────────────────────
const nuevaOperacion = () => crypto.randomUUID();
/** Registra un abono con la acción REAL (la misma que invocan los dos formularios), con la identidad que la pantalla abrió. */
const registrar = (uid: string, num: string, valor: number, soporteId?: number, op: string = nuevaOperacion(), o: { trm?: number; moneda?: "COP" | "USD"; confirmar?: boolean } = {}) => {
  uidSesion = uid;
  return abonosAcc.registrarAbono(num, valor, "Transferencia", "ref-463", o.trm, undefined, o.confirmar, op, idnC(num), o.moneda, soporteId);
};
const abonosDe = (num: string) => sql(`select id || '|' || valor_abono || '|' || coalesce(monto_cop::text,'') || '|' || coalesce(trm::text,'') || '|' || coalesce(moneda_pago,'') || '|' || coalesce(forma_pago,'') from public.abonos where numero_contrato = '${num}' order by id`)
  .split("\n").filter(Boolean).map((l) => { const [id, valor, montoCop, trm, monedaPago, forma] = l.split("|"); return { id: Number(id), valor: Number(valor), montoCop: montoCop ? Number(montoCop) : null, trm: trm ? Number(trm) : null, monedaPago, forma }; });
const vinculo = (soporteId: number) => sql(`select coalesce(abono_id::text,'') || '|' || coalesce(aceptado_por::text,'') || '|' || (aceptado_en is not null) || '|' || vigente from public.contrato_soportes_pago where id = ${soporteId}`).split("|");
const idsSoportes = (num: string) => filas(num).map((f) => f.id);
const aliadoSube = async (num: string, nombre: string, marca: number) => { assert.equal(msg(await subir(U.A, num, pdf(300 + marca, marca), nombre)), "ok", `subir ${nombre}`); return filas(num).filter((f) => f.vigente).at(-1)!.id; };
/** Sube el cupo de soportes (vigentes <= abonos + 1) del contrato con abonos previos sembrados directamente (no pasan por la acción: son el «historial» del contrato). */
const conCupo = (num: string, abonos: number) => { for (let i = 0; i < abonos; i++) sql(`insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) values ('${num}', 1000, 'Transferencia', '${num.startsWith("MIN") ? "minorista" : "mayorista"}')`); };
const asientos = () => sql(`select count(*) from public.asientos_contables`);

describe("R463-1 · aceptar un soporte al registrar el abono (acción REAL → PostgREST → PostgreSQL)", () => {
  let s1 = 0, s2 = 0, abono1 = 0;
  test("camino feliz COP: abono + vínculo en UNA operación; se lee de vuelta el abono_id, quién y cuándo; el aliado lo ve como aceptado", async () => {
    s1 = await aliadoSube(N.D1, "transferencia-A.pdf", 1); s2 = await aliadoSube(N.D1, "transferencia-B.pdf", 2);
    // lo que ofrece el formulario: ambos
    uidSesion = U.GER;
    const crudos = sql(`select id from public.contrato_soportes_pago where numero_contrato = '${N.D1}' and vigente and abono_id is null and archivado_en is null order by id`).split("\n").map(Number);
    assert.deepEqual(crudos, [s1, s2]);
    const r = await registrar(U.GER, N.D1, 250_000, s1);
    assert.equal(r.ok, true, JSON.stringify(r));
    const ab = abonosDe(N.D1);
    assert.equal(ab.length, 2, "el abono previo + el nuevo");
    abono1 = ab.at(-1)!.id;
    assert.equal(ab.at(-1)!.valor, 250_000);
    const [abonoId, aceptadoPor, aceptadoEn, vigente] = vinculo(s1);
    assert.deepEqual([Number(abonoId), aceptadoPor, aceptadoEn, vigente], [abono1, U.GER, "true", "true"], "el soporte quedó vinculado AL abono recién creado, por quien lo registró");
    assert.equal(vinculo(s2)[0], "", "el otro soporte no se toca");
    // R463-2 de punta a punta: el cargador REAL del portal ya trae abono_id
    uidSesion = U.A;
    const ctx = { userId: U.A } as never;
    void ctx;
    const portal = await servidor.soportesVigentes([N.D1]);
    assert.equal(portal.completa, true);
    assert.deepEqual(portal.filas.map((f) => [f.id, f.abono_id]).sort(), [[s1, abono1], [s2, null]], "el loader del aliado lleva el estado de aceptación (R463-2)");
  });

  test("un soporte aceptado deja de ofrecerse; la acción del aliado NO puede reemplazarlo ni retirarlo ni el equipo rechazarlo", async () => {
    assert.deepEqual(soportesAceptables(sql(`select to_jsonb(s) from public.contrato_soportes_pago s where numero_contrato = '${N.D1}' order by id`).split("\n").map((j) => JSON.parse(j))).map((x) => x.id), [s2]);
    uidSesion = U.A;
    const rep = await acc.reemplazarSoporte(formulario(pdf(555), "otro.pdf", { id: String(s1) }), idnS(s1));
    assert.equal(rep.ok, false); assert.match(rep.ok ? "" : rep.error, /aceptado/i);
    const ret = await acc.retirarSoporte(s1, undefined, idnS(s1));
    assert.equal(ret.ok, false); assert.match(ret.ok ? "" : ret.error, /aceptado/i);
    const rec = await rechazar(U.GER, s1, "no debería poder");
    assert.equal(rec.ok, false);
    assert.equal(vinculo(s1)[3], "true"); assert.equal(Number(vinculo(s1)[0]), abono1);
  });

  test("ya vinculado: un segundo abono NO puede reutilizar ese soporte; no se crea el abono ni asiento alguno (atomicidad)", async () => {
    const antes = huella(N.D1); const a0 = asientos();
    const r = await registrar(U.GER, N.D1, 50_000, s1);
    assert.equal(r.ok, false); assert.match(r.ok ? "" : String(r.error), /ya quedó vinculado a otro abono/);
    assert.equal(abonosDe(N.D1).length, 2, "NO se creó el abono");
    assert.deepEqual(huella(N.D1), antes, "venta, abonos, CxP, previstas, comisiones y asientos intactos");
    assert.equal(asientos(), a0);
    assert.equal(Number(vinculo(s1)[0]), abono1, "el vínculo original sigue siendo el mismo");
  });

  test("soporte AJENO (de otro contrato, aunque del mismo aliado): se rechaza completo, sin abono", async () => {
    const ajeno = await aliadoSube(N.D2, "del-otro-contrato.pdf", 3);
    const antes = huella(N.D1);
    const r = await registrar(U.GER, N.D1, 60_000, ajeno);
    assert.equal(r.ok, false); assert.match(r.ok ? "" : String(r.error), /otro contrato/);
    assert.deepEqual(huella(N.D1), antes);
    assert.equal(vinculo(ajeno)[0], "", "el soporte ajeno quedó sin vincular");
    assert.equal(abonosDe(N.D2).length, 1, "y el contrato dueño del soporte no ganó ningún abono");
  });

  test("soporte RECHAZADO: no se puede aceptar (el rechazo prevalece); sin abono", async () => {
    const rech = await aliadoSube(N.D2, "para-rechazar.pdf", 4);
    assert.equal((await rechazar(U.GER, rech, "no corresponde")).ok, true);
    const antes = huella(N.D2);
    const r = await registrar(U.GER, N.D2, 40_000, rech);
    assert.equal(r.ok, false); assert.match(r.ok ? "" : String(r.error), /ya no está vigente/);
    assert.deepEqual(huella(N.D2), antes);
    assert.equal(vinculo(rech)[0], "");
  });

  test("soportes REEMPLAZADO y RETIRADO (no vigentes): tampoco se aceptan", async () => {
    const a = await aliadoSube(N.D11, "a-reemplazar.pdf", 5);
    uidSesion = U.A;
    assert.equal(msg(await acc.reemplazarSoporte(formulario(pdf(777), "nuevo.pdf", { id: String(a) }), idnS(a))), "ok");
    const antes = huella(N.D11);
    const r = await registrar(U.GER, N.D11, 30_000, a);
    assert.equal(r.ok, false); assert.match(r.ok ? "" : String(r.error), /ya no está vigente/);
    assert.deepEqual(huella(N.D11), antes);
  });

  test("identificador inválido (0, negativo, decimal): la acción NO llama a la RPC de soporte y registra el abono como siempre", async () => {
    for (const malo of [0, -4, 2.5, Number.NaN]) {
      const antes = abonosDe(N.D11).length;
      const r = await registrar(U.GER, N.D11, 10_000, malo as number);
      assert.equal(r.ok, true, `soporteId=${malo}: ${JSON.stringify(r)}`);
      assert.equal(abonosDe(N.D11).length, antes + 1);
    }
  });
});

describe("R463-1 · fronteras: tenant, rol, dueño e identidad del contrato", () => {
  let sTenant = 0;
  test("TENANT: la administración MINORISTA (rol no global) no puede registrar ni ACEPTAR sobre un contrato MAYORISTA, y el soporte queda intacto", async () => {
    sTenant = await aliadoSube(N.D8, "de-d8.pdf", 6);
    const antes = huella(N.D8);
    const r = await registrar(U.ADMMIN, N.D8, 20_000, sTenant);
    assert.equal(r.ok, false); assert.match(r.ok ? "" : String(r.error), /Contrato no encontrado/, "la RLS ya le oculta el contrato de la otra agencia");
    assert.deepEqual(huella(N.D8), antes); assert.equal(vinculo(sTenant)[0], "");
  });
  test("TENANT en la BASE (defensa en profundidad): aunque se llame la RPC directamente (service_role) con un actor de OTRA agencia no global, la base lo rechaza y no vincula nada", () => {
    const antes = huella(N.D8);
    const intento = () => { try { sql(`set role service_role; select public.registrar_abono_con_soporte('${N.D8}', 'mayorista', '${U.ADMMIN}', 5000, null, 'Transferencia', 'x', current_date, false, '${nuevaOperacion()}', null, ${sTenant})`); return "ok"; } catch (e) { return String((e as { stderr?: string }).stderr ?? e); } };
    assert.match(intento(), /FIN_OTRA_AGENCIA/);
    assert.deepEqual(huella(N.D8), antes); assert.equal(vinculo(sTenant)[0], "");
  });
  test("TENANT (regla vigente, no nueva): la GERENCIA es global por diseño de la 288 (`exigir_agencia(…, ['superadmin','gerencia'])`) — aceptar un soporte no amplía ese permiso: solo ocurre si el abono mismo ya era permitido", async () => {
    const s = await aliadoSube(N.D8, "de-d8-gerencia.pdf", 60);
    // sin soporte el abono ya sería válido para la gerencia minorista; con soporte pasa exactamente lo mismo (mismo permiso), y queda auditado quién aceptó
    const r = await registrar(U.GERMIN, N.D8, 1_000, s);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(vinculo(s)[1], U.GERMIN);
  });
  test("TENANT: un soporte de la agencia MINORISTA no se puede usar en un contrato mayorista aunque lo pida la gerencia mayorista (otro número de contrato)", async () => {
    uidSesion = U.C;
    const fdMin = formulario(pdf(990, 990), "min.pdf", { numero: N.D4 });
    assert.equal(msg(await acc.subirSoporte(fdMin, idnC(N.D4))), "ok");
    const sMin = filas(N.D4).at(-1)!.id;
    const antes = huella(N.D8);
    const r = await registrar(U.GER, N.D8, 20_000, sMin);
    assert.equal(r.ok, false); assert.match(r.ok ? "" : String(r.error), /otro contrato/);
    assert.deepEqual(huella(N.D8), antes); assert.equal(vinculo(sMin)[0], "");
  });
  test("ROL: el rol «venta» (solo ve la ficha) no puede registrar abonos, y por tanto tampoco aceptar un soporte", async () => {
    const s = filas(N.D8).find((f) => f.id === sTenant)!.id;
    const antes = huella(N.D8);
    const r = await registrar(U.VENTA, N.D8, 20_000, s);
    assert.equal(r.ok, false, "el rol venta no registra abonos");
    assert.deepEqual(huella(N.D8), antes); assert.equal(vinculo(s)[0], "");
  });
  test("ROL: administración, operaciones y superadmin (roles contables de Cartera) SÍ pueden aceptar", async () => {
    for (const [uid, nombre, marca] of [[U.ADM, "adm", 7], [U.OPE, "ope", 8], [U.SUP, "sup", 9]] as const) {
      const num = N.D6; const s = await aliadoSube(num, `por-${nombre}.pdf`, marca);
      const r = await registrar(uid, num, 15_000, s);
      assert.equal(r.ok, true, `${nombre}: ${JSON.stringify(r)}`);
      assert.equal(vinculo(s)[1], uid, "queda registrado QUIÉN aceptó");
      // libera el cupo para el siguiente (anular no es parte de esta prueba): se añade un abono previo
      sql(`insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) values ('${num}', 1000, 'Transferencia', 'mayorista')`);
    }
  });
  test("IDENTIDAD / DTM REUTILIZADO: un soporte de un contrato que ya no existe queda archivado y NO se acepta en el contrato nuevo que reutiliza el número", async () => {
    const viejo = await aliadoSube(N.D5, "contrato-viejo.pdf", 10);
    // el contrato se elimina (superadmin) → su evidencia se archiva; el número se reutiliza para OTRO contrato (otro aliado, otro contrato_uid)
    const uidViejo = sql(`select contrato_uid from public.ventas where numero_contrato = '${N.D5}'`);
    sql(`set request.jwt.claim.sub = '${U.SUP}'; select public.eliminar_contrato('${N.D5}');`);
    assert.notEqual(sql(`select archivado_en::text from public.contrato_soportes_pago where id = ${viejo}`), "", "la evidencia quedó archivada");
    sql(`insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, agencia_nombre, freelance_nombre, tipo_asesor, asesor) values ${fila(N.D5, "Cliente NUEVO 9405", "mayorista", 8104)}`);
    const uidNuevo = sql(`select contrato_uid from public.ventas where numero_contrato = '${N.D5}'`);
    assert.notEqual(uidNuevo, uidViejo, "es otro contrato con el MISMO número");
    const antes = huella(N.D5);
    const r = await registrar(U.GER, N.D5, 25_000, viejo);
    assert.equal(r.ok, false); assert.match(r.ok ? "" : String(r.error), /contrato que ya no existe|ya no está vigente|no existe/i);
    assert.deepEqual(huella(N.D5), antes, "el contrato nuevo no ganó abonos ni asientos");
    assert.equal(vinculo(viejo)[0], "", "la evidencia del contrato viejo no se vinculó al nuevo");
  });
  test("IDENTIDAD de la pantalla: con la identidad de OTRO contrato (la página se abrió antes de un cambio) la acción falla y no registra ni vincula", async () => {
    const s = await aliadoSube(N.D7, "identidad.pdf", 11);
    uidSesion = U.GER;
    const antes = huella(N.D7);
    const r = await abonosAcc.registrarAbono(N.D7, 12_000, "Transferencia", "x", undefined, undefined, false, nuevaOperacion(), { [N.D7]: "00000000-0000-0000-0000-00000000dead" } as never, undefined, s);
    assert.equal(r.ok, false);
    assert.deepEqual(huella(N.D7), antes); assert.equal(vinculo(s)[0], "");
  });
});

describe("R463-1 · COP/USD: el soporte no cambia cómo se registra el dinero", () => {
  test("USD en dólares nativos: el abono con soporte es IDÉNTICO (valor, pesos, TRM, moneda) al mismo abono sin soporte, y el soporte queda vinculado", async () => {
    const sU = await aliadoSube(N.D3, "usd.pdf", 12);   // sin abonos previos: cupo = 1 adicional
    const r1 = await registrar(U.GER, N.D3, 1_230_000, sU, nuevaOperacion(), { trm: 4100, moneda: "USD" });
    assert.equal(r1.ok, true, JSON.stringify(r1));
    const r2 = await registrar(U.GER, N.D10, 1_230_000, undefined, nuevaOperacion(), { trm: 4100, moneda: "USD" });
    assert.equal(r2.ok, true, JSON.stringify(r2));
    const quitaId = (a: { id: number }[]) => a.map(({ id: _id, ...r }) => r);
    assert.deepEqual(quitaId(abonosDe(N.D3)), quitaId(abonosDe(N.D10)), "mismo valor en USD, mismos pesos, misma TRM y misma moneda de pago con y sin soporte");
    assert.deepEqual([abonosDe(N.D3)[0].valor, abonosDe(N.D3)[0].montoCop, abonosDe(N.D3)[0].trm, abonosDe(N.D3)[0].monedaPago], [300, 1_230_000, 4100, "USD"]);
    assert.equal(Number(vinculo(sU)[0]), abonosDe(N.D3)[0].id);
  });
  test("USD sin TRM: falla ANTES de la RPC y el soporte no se toca", async () => {
    const sU = await aliadoSube(N.D10, "usd-sin-trm.pdf", 13);
    const antes = huella(N.D10);
    const r = await registrar(U.GER, N.D10, 500_000, sU, nuevaOperacion(), { moneda: "USD" });
    assert.equal(r.ok, false);
    assert.deepEqual(huella(N.D10), antes); assert.equal(vinculo(sU)[0], "");
  });
});

describe("R463-1 · idempotencia de la operación y respuesta perdida", () => {
  test("la MISMA operación con el MISMO soporte repetida: un solo abono, un solo vínculo (reintento seguro)", async () => {
    const s = await aliadoSube(N.D8, "idem.pdf", 14);
    const op = nuevaOperacion(); const antes = abonosDe(N.D8).length;
    assert.equal((await registrar(U.GER, N.D8, 11_000, s, op)).ok, true);
    const dos = await registrar(U.GER, N.D8, 11_000, s, op);
    assert.equal(dos.ok, true, JSON.stringify(dos));
    assert.equal(abonosDe(N.D8).length, antes + 1, "no se duplicó el abono");
    assert.equal(sql(`select count(*) from public.contrato_soportes_pago where abono_id = ${abonosDe(N.D8).at(-1)!.id}`), "1");
  });
  test("RESPUESTA PERDIDA de registrar_abono_con_soporte (la base ya confirmó): el reintento con la misma operación y el mismo soporte NO duplica y deja un único vínculo", async () => {
    const s = await aliadoSube(N.D11, "perdida.pdf", 15);
    const op = nuevaOperacion(); const antes = abonosDe(N.D11).length;
    fallos.perdida["registrar_abono_con_soporte"] = 1;
    const primero = await registrar(U.GER, N.D11, 17_000, s, op);
    assert.equal(primero.ok, false, "quien llamó no vio la respuesta");
    assert.equal(abonosDe(N.D11).length, antes + 1, "pero la base SÍ registró el abono");
    assert.equal(Number(vinculo(s)[0]), abonosDe(N.D11).at(-1)!.id, "…y SÍ vinculó el soporte (misma transacción)");
    const reintento = await registrar(U.GER, N.D11, 17_000, s, op);
    assert.equal(reintento.ok, true, JSON.stringify(reintento));
    assert.equal(abonosDe(N.D11).length, antes + 1, "el reintento no duplicó");
    assert.equal(sql(`select count(*) from public.contrato_soportes_pago where abono_id = ${abonosDe(N.D11).at(-1)!.id}`), "1");
  });
  test("la MISMA operación con OTRO soporte: la base no vincula un segundo soporte al mismo abono (mensaje claro, un solo vínculo)", async () => {
    conCupo(N.D7, 2);
    const a = await aliadoSube(N.D7, "primero.pdf", 16); const b = await aliadoSube(N.D7, "segundo.pdf", 17);
    const op = nuevaOperacion();
    assert.equal((await registrar(U.GER, N.D7, 13_000, a, op)).ok, true);
    const r = await registrar(U.GER, N.D7, 13_000, b, op);
    assert.equal(r.ok, false); assert.match(r.ok ? "" : String(r.error), /ya tiene otro soporte vinculado/);
    assert.equal(vinculo(b)[0], "", "el segundo no se vinculó");
    assert.equal(sql(`select count(*) from public.contrato_soportes_pago where abono_id = ${abonosDe(N.D7).at(-1)!.id}`), "1");
  });
  test("pago adicional con confirmación: la 1ª llamada NO escribe nada ni vincula; la confirmada (misma operación) registra y vincula", async () => {
    const s = await aliadoSube(N.D9, "adicional.pdf", 18);
    const op = nuevaOperacion(); const antes = huella(N.D9);
    const sin = await registrar(U.GER, N.D9, 50_000, s, op);
    assert.equal(sin.ok, false); assert.ok(sin.confirmacion, "pide confirmar el pago adicional");
    assert.deepEqual(huella(N.D9), antes, "nada se escribió"); assert.equal(vinculo(s)[0], "", "y el soporte sigue libre");
    const con = await registrar(U.GER, N.D9, 50_000, s, op, { confirmar: true });
    assert.equal(con.ok, true, JSON.stringify(con));
    assert.equal(Number(vinculo(s)[0]), abonosDe(N.D9).at(-1)!.id);
  });
});

describe("R463 · eliminar un soporte RECHAZADO: fallos de Storage / de la base y respuestas perdidas se RECUPERAN", () => {
  async function rechazado(num: string, nombre: string, marca: number) {
    const id = await aliadoSube(num, nombre, marca);
    assert.equal((await rechazar(U.GER, id, "no corresponde a este contrato")).ok, true);
    return id;
  }
  const existe = (id: number) => sql(`select count(*) from public.contrato_soportes_pago where id = ${id}`) === "1";
  const eliminar = (id: number) => { uidSesion = U.A; return acc.eliminarSoporteRechazado(id, idnS(id)); };
  const reservaDe = (id: number) => sql(`select (eliminacion_iniciada_en is not null) from public.contrato_soportes_pago where id = ${id}`);

  test("Storage cae al borrar el archivo: error reintentable, la fila y el archivo SIGUEN, la eliminación queda RESERVADA (la corrección se bloquea); el reintento termina y el aviso se conserva", async () => {
    const id = await rechazado(N.D6, "caida-storage.pdf", 20);
    const path = sql(`select path from public.contrato_soportes_pago where id = ${id}`);
    fallos.storageBorrar = 1;
    const r1 = await eliminar(id);
    assert.equal(r1.ok, false); assert.match(r1.ok ? "" : r1.error, /Inténtalo de nuevo/);
    assert.equal(existe(id), true, "la fila NO se borró"); assert.ok(almacen.has(`soportes-pago/${path}`), "el archivo NO se borró");
    assert.equal(reservaDe(id), "t", "reservada en la base");
    const corr = await corregir(U.A, id, pdf(901, 901));
    assert.equal(corr.ok, false, "mientras está reservada no se puede corregir");
    const r2 = await eliminar(id);
    assert.equal(r2.ok, true, JSON.stringify(r2));
    assert.equal(existe(id), false); assert.ok(!almacen.has(`soportes-pago/${path}`), "el archivo ya no está");
    assert.equal(sql(`select count(*) from public.soporte_rechazo_aviso where soporte_id is null and numero_contrato_al_rechazar = '${N.D6}' and nombre_original = 'caida-storage.pdf'`), "1", "el aviso se conserva con soporte_id NULL");
  });

  test("RESPUESTA PERDIDA de soporte_eliminar_reclamar (la base ya reservó): el reintento reanuda sin error y completa", async () => {
    conCupo(N.D7, 2);
    const id = await rechazado(N.D7, "reclamar-perdida.pdf", 21);
    fallos.perdida["soporte_eliminar_reclamar"] = 1;
    const r1 = await eliminar(id);
    assert.equal(r1.ok, false);
    assert.equal(reservaDe(id), "t", "la reserva SÍ quedó confirmada en la base");
    const r2 = await eliminar(id);
    assert.equal(r2.ok, true, JSON.stringify(r2));
    assert.equal(existe(id), false);
  });

  test("RESPUESTA PERDIDA de soporte_eliminar_cerrar (la fila YA se borró y el archivo también): el reintento no deja a la persona con un error engañoso y la vista se refresca", async () => {
    const id = await rechazado(N.D8, "cerrar-perdida.pdf", 22);
    const path = sql(`select path from public.contrato_soportes_pago where id = ${id}`);
    fallos.perdida["soporte_eliminar_cerrar"] = 1;
    const r1 = await eliminar(id);
    assert.equal(r1.ok, false); assert.match(r1.ok ? "" : r1.error, /se eliminó, pero no se pudo confirmar/);
    assert.equal(existe(id), false, "la base SÍ borró la fila"); assert.ok(!almacen.has(`soportes-pago/${path}`), "y Storage borró el archivo");
    const r2 = await eliminar(id);
    // La fila ya no existe: no hay a quién preguntarle la propiedad, así que el reintento NO puede ser un éxito, pero tampoco un «no tienes acceso» engañoso: dice que quedó completa y refresca la vista.
    assert.equal(r2.ok, false);
    assert.match(r2.ok ? "" : r2.error, /ya no está disponible\. Si acabas de eliminarlo, la eliminación ya quedó completa/);
    assert.ok(((globalThis as unknown as { __rv463?: string[] }).__rv463 ?? []).includes("/portal/b2b/cartera"), "la vista se refresca para mostrar el estado real");
    // …y el mismo texto para un soporte AJENO o inexistente: no revela si existe
    const ajeno = await eliminar(987_654_321);
    assert.equal(ajeno.ok, false); assert.equal(ajeno.ok ? "" : ajeno.error, r2.ok ? "" : r2.error);
    assert.equal(sql(`select count(*) from public.soporte_rechazo_aviso where soporte_id is null and nombre_original = 'cerrar-perdida.pdf'`), "1", "el aviso al aliado se conserva aunque el soporte ya no exista");
  });

  test("lo ACEPTADO no se puede eliminar (ni siquiera con el estado de rechazo forzado en la interfaz) y un soporte vigente tampoco", async () => {
    const vig = await aliadoSube(N.D6, "vigente-no-elimina.pdf", 23);
    const r = await eliminar(vig);
    assert.equal(r.ok, false); assert.equal(existe(vig), true);
    const acept = filas(N.D1).find((f) => f.id && vinculo(f.id)[0] !== "")!.id;
    const r2 = await eliminar(acept);
    assert.equal(r2.ok, false); assert.equal(existe(acept), true);
  });
});
