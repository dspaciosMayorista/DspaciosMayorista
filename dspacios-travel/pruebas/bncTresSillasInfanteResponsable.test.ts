// Regresión: 2 adultos + 1 niño de 5 años (CON silla) + 1 infante de 1 año (SIN silla) — verificada en el
// flujo INDIVIDUAL (reservarDesdeTarifarioInterno, vía crearCotizacion/convertirCotizacion) y en el flujo de
// CARRITO (crearCotizacionCarrito/convertirCotizacionCarrito). La BNC (impuestoTotal) y el piso de sillas
// (`paxConSilla`/`p_holders_min`) deben contar SOLO 3 (nunca 4): la decisión real de qué nombre ocupa qué
// silla física vive en el RPC de Postgres (`crear_pasajeros_contrato_con_sillas`/`_multi_`, migraciones
// 167/201) — aquí se verifica el CONTRATO que la aplicación le entrega a ese RPC: los 4 pasajeros (2 adultos +
// el niño + el infante) viajan con su nombre real, `p_holders_min` = 3, y el infante lleva `responsableOrden`
// apuntando a SU adulto responsable — nunca se manda como un adulto más ni se pierde el vínculo.
// Mismo patrón de simulación que pruebas/cobroCarritoConversion.test.ts (clientes en memoria, motor de
// reserva simulado) — sin Docker/PGlite.
import { test, describe, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import nodeModule from "node:module";

type ResolveHook = (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
const MODULOS_MINIMOS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath() {} export function revalidateTag() {}",
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    const src = MODULOS_MINIMOS[specifier];
    if (src != null) return { url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true };
    if (specifier === "next/headers") return nextResolve("next/headers.js", context);
    return nextResolve(specifier, context);
  },
});

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://dummy.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "dummy-anon";
process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy-service";

// ── Base en memoria + cliente simulado (mismo patrón que cobroCarritoConversion.test.ts) ──────────────────
type Fila = Record<string, unknown>;
const db: Record<string, Fila[]> = {};
let usuario: { id: string; email: string } | null = null;
const llamadasRpc: { fn: string; args: Record<string, unknown> }[] = [];
let siguienteIdContrato = 1;

function cliente() {
  const from = (tabla: string) => {
    const filtros: [string, "eq" | "in", unknown][] = [];
    let op: "select" | "insert" | "update" = "select";
    let insertadas: Fila[] = [];
    let patch: Fila = {};
    const coincide = (f: Fila) => filtros.every(([k, o, v]) => (o === "eq" ? f[k] === v : (v as unknown[]).includes(f[k])));
    const leer = (): Fila[] => {
      if (tabla === "hoteles") return [{ id: 1, proveedores: { nombre: "Proveedor Hotel", aplica_retencion: false, pct_retencion: 0 } }].filter(coincide);
      if (tabla === "usuarios") return [{ id: usuario?.id ?? "u-1", rol: "administracion", activo: true, tenant: "mayorista", nombre: "Asesor" }].filter(coincide);
      return (db[tabla] ?? []).filter(coincide);
    };
    const resolver = () => {
      if (op === "insert") return { data: insertadas, error: null };
      if (op === "update") { for (const f of db[tabla] ?? []) if (coincide(f)) Object.assign(f, patch); return { data: null, error: null }; }
      return { data: leer(), error: null };
    };
    const b: Record<string, unknown> = {};
    Object.assign(b, {
      select: () => b, order: () => b, limit: () => b,
      eq: (k: string, v: unknown) => { filtros.push([k, "eq", v]); return b; },
      in: (k: string, v: unknown[]) => { filtros.push([k, "in", v]); return b; },
      insert: (filas: Fila | Fila[]) => {
        op = "insert";
        insertadas = (Array.isArray(filas) ? filas : [filas]).map((f) =>
          tabla === "cotizaciones" ? { id: siguienteIdContrato++, codigo: "COT-1", share_token: "tok", estado: "abierta", numero_contrato: null, tenant: "mayorista", ...f } : { ...f });
        (db[tabla] ??= []).push(...insertadas);
        return b;
      },
      update: (p: Fila) => { op = "update"; patch = p; return b; },
      maybeSingle: async () => ({ data: leer()[0] ?? null, error: null }),
      single: async () => ({ data: insertadas[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resolver()).then(ok, ko),
    });
    return b;
  };
  return {
    from,
    auth: { getUser: async () => ({ data: { user: usuario }, error: null }) },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      llamadasRpc.push({ fn, args });
      if (fn === "fecha_referencia_servidor") return { data: "2030-03-01", error: null };
      if (fn === "crear_pasajeros_contrato_con_sillas") return { data: (args.p_pasajeros as unknown[] ?? []).map((_, i) => ({ id: i + 1, orden: i })), error: null };
      if (fn === "crear_pasajeros_contrato_multi_con_sillas") return { data: (args.p_pasajeros as unknown[] ?? []).map((_, i) => ({ id: i + 1, orden: i })), error: null };
      return { data: null, error: { message: `rpc no simulado: ${fn}` } };
    },
  };
}

// ── Motor de reserva simulado: 2 adultos + 1 niño de 5 (CON silla) + 1 infante de 1 (SIN silla) ─────────────
// paxConSilla = 3 (2 adultos + el niño), nunca 4; impuestoTotal (BNC) = R × 3, nunca × 4.
const R = 100_000;
mock.module("@/lib/reservar/computo", {
  namedExports: {
    computarReserva: async () => ({
      ok: true,
      data: {
        origen: { tipo: "ninguno" },
        meta: { hotel_nombre: "Hotel Demo", destino_nombre: "CARTAGENA", fecha_ida: "2030-03-01", fecha_regreso: "2030-03-04" },
        precioVenta: 2 * 500_000 + 300_000, monedaReserva: "COP",
        lineasHab: [{ acom: "doble", habitaciones: 1, pax: 2, pvp: 500_000 }], pvpPorAcom: { doble: 500_000, nino: 300_000 },
        netoPorAcom: { doble: 350_000, nino: 200_000 },
        numNinos: 1, numNinos2: 0, numInfantes: 1, totalPax: 4, paxConSilla: 3, edadesMenoresUsadas: [5, 1],
        lineasMenores: [{ clase: "nino", cantidad: 1, tarifa: 300_000, menorDeDos: false }],
        serviciosIncluidos: [], distribucionMenores: null, condicionesTarifa: null, impuestoTotal: R * 3,
        serviciosItems: [], cargoMascota: null, notaNino: null, notaMascota: null, numMenoresDeDos: 1,
        beneficioNinoGratis: null, ajusteRedondeo: null,
      },
    }),
  },
});
mock.module("@/lib/reservar/computoReservaBernalo", { namedExports: { computarReservaBernalo: async () => { throw new Error("no se usa"); } } });
mock.module("@/lib/reservar/cotizar", {
  namedExports: {
    liquidarServicioPuntual: async () => ({ ok: false, tipo: "no_disponible", mensaje: "no se usa" }),
    cotizarPorFechas: async () => { throw new Error("no se usa"); },
    buscarHoteles: async () => { throw new Error("no se usa"); },
    buscarReceptivos: async () => { throw new Error("no se usa"); },
  },
});
mock.module("@/lib/reservar/financieroContrato", {
  namedExports: {
    registrarFinancieroContrato: async () => ({ ok: true }),
    revertirContratoIncompleto: async (_deps: unknown, numero: string) => { db.ventas = (db.ventas ?? []).filter((v) => v.numero_contrato !== numero); return { ok: true }; },
  },
});
mock.module("@/lib/contabilidad/asientos", { namedExports: { postearAsientoCxP: async () => ({ ok: true }), eliminarAsientoCxP: async () => ({ ok: true }) } });
mock.module("@/lib/contrato/contexto", { namedExports: { contextoCrearContrato: async () => { throw new Error("no se usa"); } } });
mock.module("@/lib/reservar/asegurarCuentasPorPagar", { namedExports: { asegurarCuentasPorPagar: async () => ({ ok: true }) } });
mock.module("@/lib/contrato/numeracion", { namedExports: { siguienteNumeroContrato: async () => ({ ok: true, numero: `DTM-${String(900 + siguienteIdContrato++).padStart(4, "0")}` }) } });
mock.module("@/lib/cotizacion/acceso", { namedExports: { contextoCotizacion: async () => ({ ok: true, superadmin: true, tenant: "mayorista" }), autorizaTenant: () => true } });
mock.module("@/lib/contrato/congelarCondicionesContrato", {
  namedExports: {
    componenteHotelReal: async () => null, componentePaqueteReal: async () => null,
    trmReferenciaAproximada: async () => null, congelarCondicionesContratoBestEffort: async () => {},
  },
});
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => cliente() } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => cliente() } });
mock.module("next/headers", { namedExports: { headers: async () => new Map([["host", "localhost"]]) } });

const { crearCotizacion, convertirCotizacion, convertirCotizacionCarrito } = await import("../app/(dashboard)/dashboard/reservar/actions.ts");
const { crearSolicitudReserva } = await import("../app/tarifario/checkout/actions.ts");

// 2 adultos + 1 niño (5 años, CON silla) + 1 infante (1 año, SIN silla; responsableIndex 0 = Adulto1).
const ADULTO1 = { nombres: "Ana", apellidos: "Ruiz", tipoDoc: "CC", numeroDoc: "1010", fechaNacimiento: "1990-01-01", nacionalidad: "Colombiana", esInfante: false };
const ADULTO2 = { nombres: "Luis", apellidos: "Gómez", tipoDoc: "CC", numeroDoc: "2020", fechaNacimiento: "1988-05-05", nacionalidad: "Colombiana", esInfante: false };
const NINO = { nombres: "Mateo", apellidos: "Ruiz", tipoDoc: "RC", numeroDoc: "3030", fechaNacimiento: "2025-01-01", nacionalidad: "Colombiana", esInfante: false };
const INFANTE = { nombres: "Bebé", apellidos: "Ruiz", tipoDoc: "RC", numeroDoc: "4040", fechaNacimiento: "2029-01-01", nacionalidad: "Colombiana", esInfante: true, responsableIndex: 0 };
const PASAJEROS = [ADULTO1, ADULTO2, NINO, INFANTE];

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  llamadasRpc.length = 0;
  usuario = { id: "u-1", email: "asesor@dspacios.test" };
});

// Los 4 pasajeros (2 adultos + el niño + el infante) viajan con su nombre real en el payload que la
// aplicación le entrega al RPC — el infante también se registra (para el manifiesto), pero vinculado a SU
// responsable (`responsableOrden`), nunca como un adulto más ni suelto. Quién de estos 4 TERMINA ocupando
// una silla física lo decide el propio RPC (migraciones 167/201, probado en Postgres, fuera de este arnés).
function verificarPasajeros(args: Record<string, unknown>, contexto: string) {
  const pax = args.p_pasajeros as { nombre: string; responsableOrden?: number }[];
  assert.equal(pax.length, 4, `${contexto}: los 4 pasajeros viajan en el payload (el infante también, para su registro)`);
  assert.deepEqual(pax.map((p) => p.nombre), ["ANA RUIZ", "LUIS GÓMEZ", "MATEO RUIZ", "BEBÉ RUIZ"], `${contexto}: los nombres reales (en mayúsculas desde 356), en el orden real — ninguno se pierde ni se reordena`);
  const infante = pax[3];
  assert.equal(infante.responsableOrden, 1, `${contexto}: el infante queda vinculado a SU responsable (Adulto1, posición 1) — nunca suelto ni como adulto más`);
  assert.equal(pax[0].responsableOrden, undefined, `${contexto}: los adultos y el niño no llevan responsableOrden`);
  assert.equal(pax[2].responsableOrden, undefined);
}
// BNC (impuestoTotal): debe reflejar 3 pax con silla (2 adultos + el niño), nunca 4 — el infante nunca genera BNC.
function verificarBNC(numero: string, contexto: string) {
  const venta = (db.ventas ?? []).find((v) => v.numero_contrato === numero);
  assert.ok(venta, `${contexto}: la venta debe existir`);
  assert.equal(venta!.impuesto, R * 3, `${contexto}: la BNC cuenta 3 (2 adultos + el niño), nunca 4`);
}

describe("BNC/sillas — 2 adultos + 1 niño con silla + 1 infante sin silla", () => {
  test("R462-R2: crearCotizacion guarda titular y pasajeros en mayúsculas en la fila, el payload y el snapshot del documento (lo que se convierte después es lo mismo)", async () => {
    const entrada = {
      paqueteId: 7, bloqueoId: null, empaquetadoId: null, salidaId: null, modulo: "servicios" as const, hotelId: 1,
      categoria: "Estandar", regimen: "PAM", habitaciones: {}, ninos: 1, ninos2: 0, infantes: 1, mascotas: 0, paxServicios: 4,
      cliente: { nombres: "ana-maría", apellidos: "muñoz d'ávila", tipoDoc: "CC", numeroDoc: "1010", telefono: "300", email: "Ana@Example.test" },
      tipoAsesor: "interno" as const, asesorInterno: "Asesor", agenciaNombre: "", agenciaAsesor: "", freelanceNombre: "",
      aliadoId: null, modoCompra: null, plazo: "2030-01-01", pasajeros: PASAJEROS, servicios: [],
    };
    const rc = await crearCotizacion(entrada as never);
    assert.equal(rc.ok, true, JSON.stringify(rc));
    const f = db.cotizaciones[0] as { cliente: string; payload: { cliente: Record<string, string>; pasajeros: { nombres: string; apellidos: string }[] }; detalle: { venta: { cliente: string }; pasajeros: { nombre: string }[] } };
    assert.equal(f.cliente, "ANA-MARÍA MUÑOZ D'ÁVILA");
    assert.equal(f.detalle.venta.cliente, "ANA-MARÍA MUÑOZ D'ÁVILA");
    assert.equal(f.payload.cliente.nombres, "ANA-MARÍA");
    assert.equal(f.payload.cliente.apellidos, "MUÑOZ D'ÁVILA");
    assert.equal(f.payload.cliente.email, "Ana@Example.test");
    assert.deepEqual(f.payload.pasajeros.map((p) => `${p.nombres} ${p.apellidos}`), ["ANA RUIZ", "LUIS GÓMEZ", "MATEO RUIZ", "BEBÉ RUIZ"]);
    assert.deepEqual(f.detalle.pasajeros.map((p) => p.nombre), ["ANA RUIZ", "LUIS GÓMEZ", "MATEO RUIZ", "BEBÉ RUIZ"]);
  });

  test("INDIVIDUAL (crearCotizacion → convertirCotizacion → reservarDesdeTarifarioInterno): 3 sillas, 4 nombres reales, infante vinculado a su responsable", async () => {
    const entrada = {
      paqueteId: 7, bloqueoId: null, empaquetadoId: null, salidaId: null, modulo: "servicios" as const, hotelId: 1,
      categoria: "Estandar", regimen: "PAM", habitaciones: {}, ninos: 1, ninos2: 0, infantes: 1, mascotas: 0, paxServicios: 4,
      cliente: { nombres: "Ana", apellidos: "Ruiz", tipoDoc: "CC", numeroDoc: "1010", telefono: "300", email: "" },
      tipoAsesor: "interno" as const, asesorInterno: "Asesor", agenciaNombre: "", agenciaAsesor: "", freelanceNombre: "",
      aliadoId: null, modoCompra: null, plazo: "2030-01-01", pasajeros: PASAJEROS, servicios: [],
    };
    const rc = await crearCotizacion(entrada as never);
    assert.equal(rc.ok, true, JSON.stringify(rc));
    if (!rc.ok) return;
    const r = await convertirCotizacion(rc.id, PASAJEROS as never) as { ok: boolean; numero?: string };
    assert.equal(r.ok, true, JSON.stringify(r));
    const llamada = llamadasRpc.find((c) => c.fn === "crear_pasajeros_contrato_con_sillas");
    assert.ok(llamada, "debe llamar a crear_pasajeros_contrato_con_sillas");
    assert.equal(llamada!.args.p_holders_min, 3, "individual: p_holders_min debe ser 3 (2 adultos + el niño), nunca 4");
    verificarPasajeros(llamada!.args, "individual");
    verificarBNC(r.numero!, "individual");
  });

  test("CARRITO (crearSolicitudReserva → convertirCotizacionCarrito): 4 nombres reales, infante vinculado a su responsable (la BNC de 3 ya la prueba el motor real en tarifaInfante226.test.ts)", async () => {
    const item = {
      modulo: "porcion_terrestre", paqueteId: 7, hotelId: 1, bloqueoId: null, hotelNombre: "Hotel Demo", destino: "CARTAGENA",
      categoria: "Estandar", regimen: "PAM", fechaIda: "2030-03-01", fechaRegreso: "2030-03-04", noches: 3,
      habitaciones: { doble: 1 }, ninos: 1, ninos2: 0, infantes: 1, pax: 4, precio: 2 * 500_000 + 300_000,
      edadesMenores: [5, 1], cantidadMenores: 2,
    };
    usuario = null; // checkout público (B2C)
    const rc = await crearSolicitudReserva({ items: [item], tours: [], cliente: { nombres: "Ana", apellidos: "Ruiz", numeroDoc: "1010", telefono: "300", email: "a@a.com" } } as never) as { ok: boolean; error?: string };
    assert.equal(rc.ok, true, JSON.stringify(rc));

    usuario = { id: "u-1", email: "asesor@dspacios.test" };
    const r = await convertirCotizacionCarrito(db.cotizaciones[0].id as number, {
      agrupar: "todo", pasajeros: PASAJEROS, asesorInterno: "Asesor", asignaciones: [[1, 2, 3, 4]], asignacionesTours: [], monedaCobro: "COP",
    } as never) as { ok: boolean; error?: string; numeros?: string[] };
    assert.equal(r.ok, true, JSON.stringify(r));
    const llamada = llamadasRpc.find((c) => c.fn === "crear_pasajeros_contrato_multi_con_sillas");
    assert.ok(llamada, "debe llamar a crear_pasajeros_contrato_multi_con_sillas");
    verificarPasajeros(llamada!.args, "carrito");
    // La BNC (impuestoTotal, R × 3) sale del MISMO `computarReserva()` que usa el flujo individual — ya
    // verificada con el motor REAL en pruebas/tarifaInfante226.test.ts ("BNC: 2 adultos + 1 niño..."); en
    // una conversión de carrito no B2B-asistida, `ventas.impuesto` ni siquiera se escribe (solo alimenta la
    // base de comisión B2B), así que no hay un campo propio de este arnés que vuelva a confirmarlo aquí.
  });
});
