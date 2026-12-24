// PR #462 · ronda R2 — EJECUCIÓN REAL de las Server Actions de cotización manual y comparativa manual con Supabase simulado.
// Qué se demuestra (y por qué fallaba): el titular PERSONA de una cotización nueva debe quedar en MAYÚSCULAS en los tres lugares que la base
// copia o el documento lee — la fila (`cliente`), el `payload.cliente` y el snapshot del documento (`detalle.venta.cliente`) — y las
// identidades de agencia/freelance (asesor, agenciaNombre, freelanceNombre) TAMBIÉN van en mayúsculas desde la política universal de nombres. Acentos, Ñ, apóstrofes y guiones se conservan.
import { test, describe, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import nodeModule from "node:module";

type ResolveHook = (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/cache") return { url: `data:text/javascript,${encodeURIComponent("export function revalidatePath() {} export function revalidateTag() {}")}`, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

type Fila = Record<string, unknown>;
const E = {
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  perfil: { rol: "administracion", activo: true, tenant: "mayorista", nombre: "Admin" } as Fila | null,
  aliado: { id: 501, nombre: "Viajes d'Ávila S.A.S." } as Fila | null,
  cot: null as Fila | null,
};
const respuesta = (fn: string) => ({ data: fn === "actualizar_titular_cotizacion" ? { resultado: "actualizado" } : fn === "registrar_personas_cotizacion" ? { cotizacion_id: 501, nuevos: 1, reintentos: 0, omitidos: 0 } : 501, error: null });

function cliente() {
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u-1", email: "asesor@dspacios.test" } }, error: null }) },
    rpc: async (fn: string, args: Record<string, unknown>) => { E.rpc.push({ fn, args }); return respuesta(fn); },
    from: (tabla: string) => {
      const b: Record<string, unknown> = {};
      const fila = () => (tabla === "usuarios" ? E.perfil : tabla === "aliados" ? E.aliado : tabla === "cotizaciones" ? E.cot : null);
      Object.assign(b, {
        select: () => b, eq: () => b, in: () => b, order: () => b,
        maybeSingle: async () => ({ data: fila(), error: null }),
        single: async () => ({ data: fila(), error: null }),
        then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve({ data: fila(), error: null }).then(ok, ko),
      });
      return b;
    },
  };
}
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => cliente() } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => cliente() } });
mock.module("@/lib/cotizacion/acceso", {
  namedExports: {
    contextoCotizacion: async () => ({ ok: true, superadmin: false, tenant: "mayorista", interno: true }),
    autorizaTenant: () => true,
  },
});
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "clave-de-prueba";

const M = await import("../app/(dashboard)/dashboard/cotizaciones/manual-actions.ts");
import type { CotizacionManualInput } from "../lib/cotizacion/liquidacionManual.ts";
import type { EntradaComparativaManual } from "../lib/cotizacion/comparativa.ts";

const NOMBRES = "Ana-María", APELLIDOS = "Muñoz D'Ávila";
const EN_MAYUSCULAS = "ANA-MARÍA MUÑOZ D'ÁVILA";
const SERV = [
  { tipo: "aereo", plataforma: "Despegar", nombre: "Aéreo", proveedor: "Avianca", costoNeto: 800000, modo: "mk", pctMarkup: 20, ta: 0 },
  { tipo: "hotel", plataforma: "Booking", nombre: "Hotel A", proveedor: "HA", costoNeto: 400000, modo: "mk", pctMarkup: 20, ta: 0 },
] as CotizacionManualInput["servicios"];
const entrada = (sobre: Partial<CotizacionManualInput> = {}): CotizacionManualInput => ({
  cliente: { nombres: NOMBRES, apellidos: APELLIDOS, tipoDoc: "CC", numeroDoc: "1", telefono: "3", email: "ana.maria@Example.test", nacimiento: "1990-01-01" },
  destino: "Cartagena", fechaIda: "2099-11-10", fechaRegreso: "2099-11-14", pax: 2, ninos: 0, tarifaNino: 0,
  recobro: 0, recobroAliado: 0, moneda: "COP", tipoAsesor: "interno", asesorInterno: "Asesor", agenciaNombre: "",
  freelanceNombre: "", plazo: "", vigenciaHasta: "", observaciones: "", incluye: "", noIncluye: "", servicios: SERV, ...sobre,
});

type Cab = { cliente: string; cliente_documento: string | null; asesor: string | null; payload: { cliente: Record<string, string>; agenciaNombre?: string; freelanceNombre?: string }; detalle: { venta: { cliente: string; asesor: string | null } } };
const cabecera = (fn = "crear_cotizacion_manual"): Cab => (E.rpc.find((r) => r.fn === fn)!.args.p_cabecera as Cab);

beforeEach(() => { E.rpc.length = 0; E.perfil = { rol: "administracion", activo: true, tenant: "mayorista", nombre: "Admin" }; E.aliado = { id: 501, nombre: "Viajes d'Ávila S.A.S." }; });

describe("R462-R2 · crearCotizacionManual guarda el titular persona en mayúsculas (fila, payload y documento)", () => {
  const verificar = (c: Cab) => {
    assert.equal(c.cliente, EN_MAYUSCULAS, "fila cotizaciones.cliente");
    assert.equal(c.detalle.venta.cliente, EN_MAYUSCULAS, "snapshot del documento");
    assert.equal(c.payload.cliente.nombres, "ANA-MARÍA");
    assert.equal(c.payload.cliente.apellidos, "MUÑOZ D'ÁVILA");
    assert.equal(c.payload.cliente.email, "ana.maria@Example.test", "el correo no se normaliza");
    assert.equal(c.payload.cliente.numeroDoc, "1", "el documento no se normaliza");
    assert.equal(c.cliente_documento, "1");
  };
  test("cliente directo (interno)", async () => {
    const r = await M.crearCotizacionManual(entrada());
    assert.equal(r.ok, true);
    assert.deepEqual(E.rpc.map((x) => x.fn), ["crear_cotizacion_manual", "registrar_personas_cotizacion"]);
    verificar(cabecera());
    assert.equal(cabecera().asesor, "ASESOR");
  });
  test("agencia: cliente y agencia en mayúsculas (política universal); documento y correo intactos", async () => {
    const r = await M.crearCotizacionManual(entrada({ tipoAsesor: "agencia", agenciaNombre: "Viajes d'Ávila S.A.S.", aliadoId: 501, bnc: 100000 }));
    assert.equal(r.ok, true, r.ok ? "" : r.error);
    const c = cabecera("crear_cotizacion_manual_con_acuerdo");
    verificar(c);
    assert.equal(c.asesor, "VIAJES D'ÁVILA S.A.S.");
    assert.equal(c.detalle.venta.asesor, "VIAJES D'ÁVILA S.A.S.");
    assert.equal(c.payload.agenciaNombre, "VIAJES D'ÁVILA S.A.S.");
  });
  test("freelance: la persona y el freelance en mayúsculas", async () => {
    const r = await M.crearCotizacionManual(entrada({ tipoAsesor: "freelance", freelanceNombre: "José Núñez-Peña", aliadoId: 502, bnc: 100000 }));
    assert.equal(r.ok, true, r.ok ? "" : r.error);
    const c = cabecera("crear_cotizacion_manual_con_acuerdo");
    verificar(c);
    assert.equal(c.asesor, "JOSÉ NÚÑEZ-PEÑA");
    assert.equal(c.payload.freelanceNombre, "JOSÉ NÚÑEZ-PEÑA");
  });
  test("el titular que se registra en el registro de personas sale del mismo payload (mayúsculas)", async () => {
    await M.crearCotizacionManual(entrada());
    const reg = E.rpc.find((r) => r.fn === "registrar_personas_cotizacion")!;
    const obs = (reg.args.p_participantes as { observaciones: { campo: string; valor: string }[] }[])[0].observaciones;
    assert.deepEqual(obs.filter((o) => o.campo === "nombres" || o.campo === "apellidos"), [{ campo: "nombres", valor: "ANA-MARÍA" }, { campo: "apellidos", valor: "MUÑOZ D'ÁVILA" }]);
  });
});

describe("R462-R2 · crearComparativaManual (madre e hijas)", () => {
  const entradaComp = (sobre: Partial<EntradaComparativaManual> = {}): EntradaComparativaManual => ({
    ...entrada(), servicios: [
      ...SERV.slice(0, 1),
      { tipo: "hotel", plataforma: "Booking", nombre: "Hotel A", proveedor: "HA", costoNeto: 400000, modo: "mk", pctMarkup: 20, ta: 0, opcionRef: "A" },
      { tipo: "hotel", plataforma: "Booking", nombre: "Hotel B", proveedor: "HB", costoNeto: 560000, modo: "mk", pctMarkup: 20, ta: 0, opcionRef: "B" },
    ], ...sobre,
  } as EntradaComparativaManual);
  type Op = { plantilla_hija: { cliente: string; payload: { cliente: Record<string, string> } } };
  const verificarTodo = () => {
    const c = cabecera("crear_cotizacion_comparativa");
    assert.equal(c.cliente, EN_MAYUSCULAS);
    assert.equal(c.detalle.venta.cliente, EN_MAYUSCULAS);
    assert.equal(c.payload.cliente.nombres, "ANA-MARÍA");
    assert.equal(c.payload.cliente.apellidos, "MUÑOZ D'ÁVILA");
    const ops = E.rpc.find((r) => r.fn === "crear_cotizacion_comparativa")!.args.p_opciones as Op[];
    assert.ok(ops.length >= 2);
    for (const o of ops) {
      assert.equal(o.plantilla_hija.cliente, EN_MAYUSCULAS, "la hija nace con el mismo titular");
      assert.equal(o.plantilla_hija.payload.cliente.nombres, "ANA-MARÍA");
      assert.equal(o.plantilla_hija.payload.cliente.apellidos, "MUÑOZ D'ÁVILA");
    }
    return c;
  };
  test("interno", async () => {
    const r = await M.crearComparativaManual(entradaComp());
    assert.equal(r.ok, true, r.ok ? "" : r.error);
    verificarTodo();
  });
  test("agencia: el nombre del aliado sale del catálogo y se guarda en mayúsculas", async () => {
    const r = await M.crearComparativaManual(entradaComp({ tipoAsesor: "agencia", aliadoId: 501, agenciaNombre: "texto libre ignorado" }));
    assert.equal(r.ok, true, r.ok ? "" : r.error);
    const c = verificarTodo();
    assert.equal(c.asesor, "VIAJES D'ÁVILA S.A.S.");
    assert.equal(c.payload.agenciaNombre, "VIAJES D'ÁVILA S.A.S.");
  });
  test("freelance", async () => {
    E.aliado = { id: 502, nombre: "José Núñez-Peña" };
    const r = await M.crearComparativaManual(entradaComp({ tipoAsesor: "freelance", aliadoId: 502 }));
    assert.equal(r.ok, true, r.ok ? "" : r.error);
    const c = verificarTodo();
    assert.equal(c.asesor, "JOSÉ NÚÑEZ-PEÑA");
  });
});

describe("R462-R2 · actualizarTitularCotizacionManual", () => {
  test("el titular editado viaja a la base en mayúsculas; documento, correo y teléfono intactos", async () => {
    E.cot = { id: 77, tipo: "manual", estado: "abierta", tenant: "mayorista" };
    E.perfil = { rol: "administracion", activo: true, tenant: "mayorista", nombre: "Admin" };
    const CLAVE = "11111111-1111-4111-8111-111111111111";
    const r = await M.actualizarTitularCotizacionManual(77,
      { nombres: " ana-maría ", apellidos: "muñoz d'ávila", tipoDoc: "CC", numeroDoc: "9", nacimiento: "1990-01-01", telefono: "3001234567", email: "Ana@Example.test" },
      { versionEsperada: 1, clave: CLAVE });
    assert.deepEqual(r, { ok: true });
    const t = E.rpc.find((x) => x.fn === "actualizar_titular_cotizacion")!.args.p_titular as Record<string, string | null>;
    assert.deepEqual(t, { nombres: "ANA-MARÍA", apellidos: "MUÑOZ D'ÁVILA", tipo_doc: "CC", numero_doc: "9", fecha_nacimiento: "1990-01-01", telefono: "3001234567", email: "Ana@Example.test" });
  });
  test("un apellido vacío sigue siendo null (no se inventa una cadena)", async () => {
    E.cot = { id: 77, tipo: "manual", estado: "abierta", tenant: "mayorista" };
    await M.actualizarTitularCotizacionManual(77, { nombres: "Ñandú", apellidos: " ", tipoDoc: "", numeroDoc: "", nacimiento: "", telefono: "", email: "" }, { versionEsperada: 1, clave: "11111111-1111-4111-8111-111111111111" });
    const t = E.rpc.find((x) => x.fn === "actualizar_titular_cotizacion")!.args.p_titular as Record<string, string | null>;
    assert.equal(t.nombres, "ÑANDÚ");
    assert.equal(t.apellidos, null);
  });
});
