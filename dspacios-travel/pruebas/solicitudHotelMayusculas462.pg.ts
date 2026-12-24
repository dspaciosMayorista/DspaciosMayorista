// PR #462 R2 — real hotel-request flow (see the second half of this file). Derived from the 270 harness: real actions -> real PostgREST -> disposable PostgreSQL.
import { exigirUrlLocalDesechable } from "./support/exigirPostgrestLocalDesechable.mjs";
import { test, describe, mock, before } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import nodeModule from "node:module";
import { createClient as crearClienteSupabase } from "@supabase/supabase-js";

const CT = process.env.PG462_CONTENEDOR ?? "";
const DB = process.env.PG462_BASE ?? "";
const PGRST = process.env.PG462_POSTGREST ?? "";
const SECRETO = process.env.PG462_JWT_SECRET ?? "";
if (!CT || !DB || DB === "postgres" || !PGRST || !SECRETO) throw new Error("Faltan PG462_*: usa supabase/scripts/test_pg_local.sh ... PG462.");
await exigirUrlLocalDesechable(PGRST, { prefijoVar: "PGRST", secreto: SECRETO });

type ResolveHook = (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
const MODULOS_MINIMOS: Record<string, string> = { "server-only": "export {}", "next/cache": "export function revalidatePath() {} export function revalidateTag() {}" };
registerHooks({ resolve(specifier, context, nextResolve) {
  const src = MODULOS_MINIMOS[specifier]; if (src != null) return { url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true };
  try { return nextResolve(specifier, context); } catch (e) {
    if (specifier.startsWith(".") && !/.[a-z]+$/.test(specifier)) { for (const suf of [".ts", "/index.ts"]) { try { return nextResolve(specifier + suf, context); } catch { /* sigue */ } } }
    throw e;
  }
} });

const b64u = (s: string) => Buffer.from(s).toString("base64url");
function jwt(payload: Record<string, unknown>): string {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" })), p = b64u(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 7200 }));
  return `${h}.${p}.${createHmac("sha256", SECRETO).update(`${h}.${p}`).digest("base64url")}`;
}
const UID_SUPER = "00000000-0000-0000-0000-000000462001";
let uidSesion: string | null = UID_SUPER; // null = visitante anónimo (tarifario público)
const sidDe = (uid: string) => uid.replace(/^00000000/, "5e550000");
const TOKEN_SERVICIO = jwt({ role: "service_role" });
process.env.NEXT_PUBLIC_SUPABASE_URL = PGRST;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-local";
process.env.SUPABASE_SERVICE_ROLE_KEY = TOKEN_SERVICIO;
process.env.CRON_SECRET = "cron-local-270";
const fetchLocal: typeof fetch = (input, init) => fetch(String(input).replace("/rest/v1/", "/"), init);
function clienteLocal(token: string, usuario?: { id: string; email: string } | null) {
  const sb = crearClienteSupabase(PGRST, token, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fetchLocal } });
  (sb.auth as unknown as { getUser: () => Promise<unknown> }).getUser = async () => ({ data: { user: usuario ?? null }, error: null });
  return sb;
}
const clienteSesion = () => (uidSesion == null
  ? clienteLocal(jwt({ role: "anon" }), null)
  : clienteLocal(jwt({ role: "authenticated", sub: uidSesion, session_id: sidDe(uidSesion) }), { id: uidSesion, email: `${uidSesion}@x.test` }));

function sql(q: string): string {
  return execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
}

mock.module("@/lib/reservar/computoReservaBernalo", { namedExports: { computarReservaBernalo: async () => { throw new Error("no se usa"); } } });
mock.module("@/lib/contrato/contexto", { namedExports: { contextoCrearContrato: async () => { throw new Error("no se usa"); } } });
mock.module("@/lib/cotizacion/acceso", { namedExports: { contextoCotizacion: async () => ({ ok: true, superadmin: true, interno: true, tenant: "mayorista" }), autorizaTenant: () => true } });
mock.module("@/lib/contrato/congelarCondicionesContrato", {
  namedExports: { componenteHotelReal: async () => null, componentePaqueteReal: async () => null, trmReferenciaAproximada: async () => null, congelarCondicionesContratoBestEffort: async () => {} },
});
const { interpretarRespuestaNumeroContrato } = await import("../lib/contrato/numeracionPuro.ts");
mock.module("@/lib/contrato/numeracion", {
  namedExports: { siguienteNumeroContrato: async (tenant: string) => { const { data, error } = await clienteLocal(TOKEN_SERVICIO).rpc("siguiente_numero_contrato_para_tenant", { p_tenant: tenant }); return interpretarRespuestaNumeroContrato(data, error as never); } },
});
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => clienteSesion() } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => clienteLocal(TOKEN_SERVICIO) } });
const COOKIES = { get: () => undefined, getAll: () => [] as unknown[] };
mock.module("next/headers", { namedExports: { headers: async () => new Map([["host", "localhost"]]), cookies: async () => COOKIES } });

const { crearSolicitudHotel } = await import("../app/tarifario/solicitudHotelActions.ts");


// PR #462 R2 — pending hotel request (public, anonymous): the personal client name is stored in UPPER CASE in the row, `payload.cliente`, the request text and the CRM auxiliary
// contact; document, phone and e-mail are NOT normalised. Real action → real PostgREST → real PostgreSQL (disposable copy). Launcher: supabase/scripts/test_pg_local.sh … PG462.
const D = 46201, PROV = 46201, P3 = 46203, H3 = 46204;
const NOM = "ana-maría", APE = "muñoz d'ávila", UP = "ANA-MARÍA MUÑOZ D'ÁVILA";

before(() => {
  sql(`
    insert into public.destinos (id, nombre) values (${D}, 'CARTAGENA 462') on conflict do nothing;
    insert into public.proveedores (id, nombre) values (${PROV}, 'Proveedor 462') on conflict do nothing;
    insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda) overriding system value values (${H3}, ${D}, 'Hotel Porcion 462', ${PROV}, 'COP');
    insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, impuesto_tipo, impuesto_fijo, fecha_viaje_inicio, fecha_viaje_fin, moneda, moneda_publicacion, activo) overriding system value values
      (${P3}, 'Porcion terrestre 462', 'porcion_terrestre', 3, ${D}, 0.2, 'fijo', 0, '2030-05-01', '2030-05-31', 'COP', 'COP', true);
    insert into public.armado_hoteles (paquete_id, hotel_id) values (${P3}, ${H3});
    insert into public.hotel_acomodaciones (hotel_id, acomodacion, pax_tarifa, pax_max, adt_min, adt_max, chd_min, chd_max, inf_min, inf_max) values (${H3}, 'doble', 2, 4, 2, 2, 0, 2, 0, 2);
    insert into public.categorias_habitacion (nombre) select 'Estandar 462' where not exists (select 1 from public.categorias_habitacion where nombre = 'Estandar 462');
    insert into public.hotel_categorias (hotel_id, categoria_id) select ${H3}, id from public.categorias_habitacion where nombre = 'Estandar 462';
    insert into public.hotel_regimenes (hotel_id, plan_id) select ${H3}, id from public.planes_alimentacion where codigo = 'PC';
    update public.hoteles set tarifa_bajo_solicitud = true where id = ${H3};
  `);
});

const lit = (v: unknown) => (v == null ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const filas = (q: string) => JSON.parse(sql(`select coalesce(json_agg(t), '[]'::json) from (${q}) t`).trim()) as Record<string, unknown>[];
const CLIENTE = { nombres: NOM, apellidos: APE, tipoDoc: "CC", numeroDoc: "1005001462", telefono: "3115550462", email: "Ana.Maria@Example.test" };
const ENTRADA = (extra: Record<string, unknown> = {}) => ({ paqueteId: P3, hotelId: H3, habitaciones: { doble: 1 }, categoria: "Estandar 462", regimen: "PC", fechaIda: "2030-05-10", fechaRegreso: "2030-05-13", cliente: CLIENTE, ...extra });

describe("R462-R2 · solicitud de hotel pendiente (visitante anónimo)", () => {
  test("fila, payload, texto de la solicitud y contacto CRM con el titular en mayúsculas; documento, teléfono y correo intactos", async () => {
    uidSesion = null;
    const r = await crearSolicitudHotel(ENTRADA()) as { ok: boolean; error?: string; codigo?: string; texto?: string };
    uidSesion = UID_SUPER;
    assert.equal(r.ok, true, r.error);
    const [c] = filas(`select id, cliente, cliente_documento, estado, payload, detalle from public.cotizaciones where codigo = ${lit(r.codigo)}`);
    assert.equal(c.cliente, UP, "cotizaciones.cliente");
    assert.equal(c.cliente_documento, "1005001462");
    const pc = (c.payload as { cliente: Record<string, string> }).cliente;
    assert.equal(pc.nombres, "ANA-MARÍA");
    assert.equal(pc.apellidos, "MUÑOZ D'ÁVILA");
    assert.equal(pc.numeroDoc, "1005001462");
    assert.equal(pc.telefono, "3115550462");
    assert.equal(pc.email, "Ana.Maria@Example.test", "el correo no se normaliza");
    assert.ok((r.texto ?? "").includes(`Cliente: ANA-MARÍA MUÑOZ D'ÁVILA · 3115550462`), r.texto);
    assert.ok(!(r.texto ?? "").includes(`${NOM} ${APE}`));
    const crm = filas(`select nombre, email, telefono from public.crm_contactos where documento = '1005001462' or nombre ilike '%MUÑOZ D''ÁVILA%'`);
    assert.ok(crm.length >= 1 && crm.every((x) => x.nombre === UP), JSON.stringify(crm));
    assert.equal(crm[0].email, "Ana.Maria@Example.test");
  });
  test("reintentar la misma solicitud devuelve la misma cotización (la clave de idempotencia no cambia por normalizar)", async () => {
    uidSesion = null;
    const a = await crearSolicitudHotel(ENTRADA({ fechaIda: "2030-05-14", fechaRegreso: "2030-05-17" })) as { ok: boolean; codigo?: string; repetida?: boolean };
    const b = await crearSolicitudHotel(ENTRADA({ fechaIda: "2030-05-14", fechaRegreso: "2030-05-17" })) as { ok: boolean; codigo?: string; repetida?: boolean };
    uidSesion = UID_SUPER;
    assert.equal(a.ok && b.ok, true);
    assert.equal(a.codigo, b.codigo);
    assert.equal(b.repetida, true);
  });
});
