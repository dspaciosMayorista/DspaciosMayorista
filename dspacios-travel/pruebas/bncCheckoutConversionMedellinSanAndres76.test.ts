// Reproducción end-to-end (acciones REALES, no computarReserva mockeado) del caso paquete 76,
// checkout B2B asistido — bloqueo Medellín (MDE) → San Andrés (ADZ), 14→17 de enero de 2027,
// 1 habitación doble con 2 adultos. Encadena `crearSolicitudReserva` (checkout/actions.ts,
// COTIZAR) → `convertirCotizacionCarrito` (reservar/actions.ts, CONVERTIR), con el motor real
// `computarReserva` corriendo contra un fixture de BD en memoria (mismo patrón que
// pruebas/impuestoBncTiqueteBloqueoEmpaquetado.test.ts), para probar:
//   1. BNC = 2 × tarifa_para_empaquetar se guarda en `ventas.impuesto` (llega al contrato).
//   2. Una variación de `tarifa_para_empaquetar` ENTRE cotizar y convertir bloquea la conversión
//      (candado pre-existente `compararLineasConCongeladas`, lib/cotizacion/asistidaB2B.ts —
//      este fix es lo que hace que reaccione a un cambio en modo "tiquete": antes de él,
//      `impuestoTotal` siempre salía de `impuesto_fijo`, así que un cambio de
//      `tarifa_para_empaquetar` nunca se habría detectado).
//   3. Una tarifa/config del paquete NO VERIFICABLE (error de lectura) nunca se convierte en
//      BNC $0 en silencio para una venta B2B — se rechaza antes de cotizar.
// Módulos de orquestación (numeración, asientos contables, CxP, condiciones congeladas, acceso de
// cotización) se mockean igual que pruebas/bncTresSillasInfanteResponsable.test.ts — no son parte
// de este fix y su propio DB footprint no es el objeto de esta prueba. `computo`/`cotizar` NO se
// mockean: el motor real (incluida la BNC) corre contra el fixture de abajo.
import { test, describe, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import nodeModule from "node:module";
import { crearBd, tablasBase, JOINS_ARMADO, PAQUETE_ID, D, type Fila, type Tablas, type BdFalsa } from "./destinosAereos67Soporte.ts";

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

// ── Fixture: paquete/bloqueo/hotel (mismos valores que pruebas/bncComisionMedellinSanAndres76.test.ts,
// probados aisladamente ahí a nivel de computarReserva) ────────────────────────────────────────────
const HOTEL = 217;
const CAT = "Estándar";
const REGIMEN = "PAE";
const BLOQUEO_ID = 401; // fuente(401, D.CARTAGENA) en bloqueosFixture(); la ruta real se sobrescribe abajo.
const TARIFA_PARA_EMPAQUETAR = 650_000; // BNC por pax con silla
const TARIFA_PROVEEDOR = 500_000; // Costo neto al proveedor — NUNCA debe aparecer en la BNC
const PCT_COMISION_ALIADO = 0.11; // 11 %
const PVP_POR_ADULTO = 1_680_000; // tarifa publicada, por persona (acomodación doble)
const PVP_TOTAL = 2 * PVP_POR_ADULTO; // 3.360.000 (2 adultos)
const BNC_ESPERADA = 2 * TARIFA_PARA_EMPAQUETAR; // 1.300.000

const USUARIO_ALIADO = { id: "11111111-1111-1111-1111-111111111111", email: "agencia@dspacios.test" };
const USUARIO_INTERNO = { id: "22222222-2222-2222-2222-222222222222", email: "asesor@dspacios.test" };
const ALIADO_ID = 9001;

function hotel(o: Fila = {}): Fila {
  return {
    id: HOTEL, modelo_tarifario: "persona", nombre: "Hotel San Andrés Demo", moneda: "COP",
    edad_infante_min: 0, edad_infante_max: 2, edad_nino_min: 3, edad_nino_max: 12, pax_min: 1, pax_max: 4,
    nino_nota: null, pet_costo_neto: 0, pet_costo_desc: null, pet_nota: null, adults_only: false, pet_friendly: false,
    ...o,
  };
}
function filaPublicada(o: Fila = {}): Fila {
  return {
    paquete_id: PAQUETE_ID, hotel_id: HOTEL, categoria: CAT, regimen: REGIMEN, bloqueo_id: BLOQUEO_ID, empaquetado_id: null, salida_id: null,
    acomodacion: "doble", precio_pvp: PVP_POR_ADULTO, precio_pvp_menor2: null, hotel_nombre: "Hotel San Andrés Demo", destino_nombre: "SAN ANDRÉS",
    fecha_ida: null, fecha_regreso: null, moneda: "COP",
    ...o,
  };
}

// `tarifaParaEmpaquetarActual` es `let`, mutable ENTRE cotizar y convertir (prueba #2: la
// variación posterior) — las tablas se reconstruyen en cada llamada, así que el fixture debe
// leerla en el momento, no congelarla al armar `tablasExtra()`.
let tarifaParaEmpaquetarActual = TARIFA_PARA_EMPAQUETAR;
let impuestoTipoActual: "tiquete" | "fijo" = "tiquete";
let armadoPaquetesLecturaError = false;

function tablasExtra(): Tablas {
  const base = tablasBase({ check: false, paquete: { destino_id: D.CARTAGENA, impuesto_tipo: impuestoTipoActual, impuesto_fijo: 0 } });
  return {
    ...base,
    bloqueos_vuelo: base.bloqueos_vuelo.map((f) =>
      f.id === BLOQUEO_ID
        ? { ...f, ruta: "MDE-ADZ", fecha_ida: "2027-01-14", fecha_regreso: "2027-01-17", tarifa_proveedor: TARIFA_PROVEEDOR, tarifa_para_empaquetar: tarifaParaEmpaquetarActual }
        : f),
    hoteles: [hotel()],
    tarifario_resultado_publicable: [filaPublicada()],
    hotel_acomodaciones: [{ hotel_id: HOTEL, acomodacion: "doble", pax_tarifa: 2, pax_max: 4, adt_min: 1, adt_max: 2, chd_min: 0, chd_max: 2, inf_min: 0, inf_max: 2 }],
    armado_servicios: [], servicios_adicionales: [], servicio_temporadas: [], servicio_tarifa_pax: [],
    hotel_blackouts: [], hotel_reglas_descuento: [],
    // Plumbing de checkout/reservar/actions.ts (más allá de computarReserva):
    cotizaciones: [{ id: 0, codigo: "_seed_", share_token: "_seed_", estado: "_seed_", tenant: "mayorista", tipo: "_seed_", payload: {}, detalle: {}, precio_venta: 0, moneda: "COP" }],
    usuarios: [
      { id: USUARIO_ALIADO.id, nombre: "Agencia Demo", email: USUARIO_ALIADO.email, rol: "agencia", activo: true, agencia_id: null, aliado_id: ALIADO_ID, pct_comision: PCT_COMISION_ALIADO, tenant: "mayorista" },
      { id: USUARIO_INTERNO.id, nombre: "Asesor Interno", email: USUARIO_INTERNO.email, rol: "administracion", activo: true, agencia_id: null, aliado_id: null, pct_comision: null, tenant: "mayorista" },
    ],
    aliados: [{ id: ALIADO_ID, nombre: "Agencia Demo", tipo: "agencia", pct_comision: PCT_COMISION_ALIADO, activo: true, nit: "900123456", tipo_documento: "NIT", telefono: "3000000000", email: USUARIO_ALIADO.email, direccion: "Calle 1" }],
    parametros_tributarios: [], b2b_solicitudes: [], hotel_fotos: [], tarifario_resumen: [{ paquete_id: PAQUETE_ID, paquete_nombre: "Medellín - San Andrés 4D/3N" }],
    config_solicitudes: [], crm_contactos: [],
    cupos_por_bloqueo: [{ id: BLOQUEO_ID, cupos_disponibles: 10 }],
    contrato_hoteles: [], contrato_items: [], contrato_pasajeros: [], contrato_servicios: [], contrato_vuelos: [],
    contrato_resumen_precios: [], contrato_alojamiento_bernalo: [], cuentas_por_pagar: [], proveedores: [], servicios_adicionales_full: [],
    ventas: [],
  };
}

// ── Cliente simulado: BD genérica (crearBd) + usuario autenticado conmutable + defaults de
// `cotizaciones` (estado/numero_contrato) que en Postgres pone un DEFAULT de columna. ───────────
let usuarioActual: { id: string; email: string } | null = null;
let bdActual: BdFalsa | null = null;

function clienteApp() {
  const real = (bdActual as BdFalsa).cliente as unknown as {
    from: (t: string) => Record<string, unknown>;
    rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  };
  return {
    from(tabla: string) {
      const b = real.from(tabla) as Record<string, (...a: unknown[]) => unknown>;
      if (tabla === "armado_paquetes" && armadoPaquetesLecturaError) {
        const wrap: Record<string, unknown> = { ...b };
        let vistoImpuesto = false;
        wrap.select = (c: unknown) => { vistoImpuesto = typeof c === "string" && c.includes("impuesto_tipo"); b.select(c); return wrap; };
        wrap.eq = (...a: unknown[]) => { b.eq(...a); return wrap; };
        wrap.maybeSingle = async () => (vistoImpuesto ? { data: null, error: { message: "boom: fallo técnico simulado" } } : (b.maybeSingle as () => Promise<unknown>)());
        return wrap;
      }
      if (tabla !== "cotizaciones") return b;
      const wrap: Record<string, unknown> = { ...b };
      wrap.insert = (filas: Fila | Fila[]) => {
        const arr = Array.isArray(filas) ? filas : [filas];
        const conDefaults = arr.map((f) => ({ estado: "abierta", numero_contrato: null, ...f }));
        return b.insert(conDefaults);
      };
      return wrap;
    },
    rpc: (fn: string, args: Record<string, unknown>) => real.rpc(fn, args),
    auth: { getUser: async () => ({ data: { user: usuarioActual }, error: null }) },
  };
}

mock.module("@/lib/reservar/financieroContrato", {
  namedExports: {
    registrarFinancieroContrato: async () => ({ ok: true }),
    revertirContratoIncompleto: async () => ({ ok: true }),
  },
});
mock.module("@/lib/contabilidad/asientos", { namedExports: { postearAsientoCxP: async () => ({ ok: true }), eliminarAsientoCxP: async () => ({ ok: true }) } });
mock.module("@/lib/contrato/contexto", { namedExports: { contextoCrearContrato: async () => { throw new Error("no se usa"); } } });
mock.module("@/lib/reservar/asegurarCuentasPorPagar", { namedExports: { asegurarCuentasPorPagar: async () => ({ ok: true }) } });
mock.module("@/lib/contrato/numeracion", { namedExports: { siguienteNumeroContrato: async () => ({ ok: true, numero: "DTM-7600" }) } });
mock.module("@/lib/cotizacion/acceso", { namedExports: { contextoCotizacion: async () => ({ ok: true, superadmin: true, tenant: "mayorista" }), autorizaTenant: () => true } });
mock.module("@/lib/contrato/congelarCondicionesContrato", {
  namedExports: {
    componenteHotelReal: async () => null, componentePaqueteReal: async () => null,
    trmReferenciaAproximada: async () => null, congelarCondicionesContratoBestEffort: async () => {},
  },
});
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => clienteApp() } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => clienteApp() } });
mock.module("next/headers", { namedExports: { headers: async () => new Map([["host", "localhost"]]) } });

const { crearSolicitudReserva } = await import("../app/tarifario/checkout/actions.ts");
const { convertirCotizacionCarrito } = await import("../app/(dashboard)/dashboard/reservar/actions.ts");

const ADULTO1 = { nombres: "Juan", apellidos: "Pérez", tipoDoc: "CC", numeroDoc: "111", fechaNacimiento: "1990-01-01", nacionalidad: "Colombiana", esInfante: false };
const ADULTO2 = { nombres: "Ana", apellidos: "Pérez", tipoDoc: "CC", numeroDoc: "222", fechaNacimiento: "1992-01-01", nacionalidad: "Colombiana", esInfante: false };

let siguienteIdPasajero = 1;
const RPC_OPTS = {
  joins: JOINS_ARMADO,
  rpc: {
    fecha_referencia_servidor: () => ({ data: "2026-12-01", error: null }),
    crear_pasajeros_contrato_multi_con_sillas: (args: Record<string, unknown>) => ({
      data: (args.p_pasajeros as unknown[] ?? []).map(() => ({ id: siguienteIdPasajero++, orden: siguienteIdPasajero })),
      error: null,
    }),
    registrar_comision_b2b_reserva: () => ({ data: 1, error: null }),
  },
};

function itemBloqueo(): Record<string, unknown> {
  return {
    modulo: "bloqueo", paqueteId: PAQUETE_ID, hotelId: HOTEL, bloqueoId: BLOQUEO_ID,
    hotelNombre: "Hotel San Andrés Demo", destino: "SAN ANDRÉS", categoria: CAT, regimen: REGIMEN,
    fechaIda: null, fechaRegreso: null, noches: null,
    habitaciones: { doble: 1 }, ninos: 0, ninos2: 0, infantes: 0, pax: 2, precio: PVP_TOTAL,
    edadesMenores: [], cantidadMenores: 0,
  };
}

beforeEach(() => {
  tarifaParaEmpaquetarActual = TARIFA_PARA_EMPAQUETAR;
  impuestoTipoActual = "tiquete";
  armadoPaquetesLecturaError = false;
  bdActual = crearBd(tablasExtra(), RPC_OPTS);
  usuarioActual = USUARIO_ALIADO; // checkout: el aliado (agencia) cotiza directamente ("aliado_directo")
});

type ResultadoCotizar = { ok: boolean; error?: string; cotizacion?: { id: number; codigo: string; url: string }; b2bAsistido?: { pvp: number; impuesto: number; base: number; comision: number | null; total_exigible: number } };

async function cotizar(): Promise<ResultadoCotizar> {
  return (await crearSolicitudReserva({
    items: [itemBloqueo()], tours: [], modo: "comisionable",
    cliente: { nombres: "Juan", apellidos: "Pérez", numeroDoc: "111", telefono: "3000000000", email: "a@a.com" },
  } as never)) as ResultadoCotizar;
}

// Capturas: un ASESOR INTERNO (no el aliado) elige al aliado y la modalidad — flujo `asistencia: {canal:"b2b"}`
// (`prepararAsistenciaB2B`/`resolverActorAsistencia`, exige rol interno habilitado + tenant mayorista; nunca
// `ctxB2B.esB2B`, que es para cuando el ALIADO mismo está logueado). Mismo paquete/bloqueo/hotel que arriba.
async function cotizarAsistida(modo: "comisionable" | "neta"): Promise<ResultadoCotizar> {
  return (await crearSolicitudReserva({
    items: [itemBloqueo()], tours: [], asistencia: { canal: "b2b", aliadoId: ALIADO_ID, modo },
    cliente: { nombres: "Juan", apellidos: "Pérez", numeroDoc: "111", telefono: "3000000000", email: "a@a.com" },
  } as never)) as ResultadoCotizar;
}

describe("Paquete 76 · bloqueo MDE→ADZ (14-17 ene 2027) · doble 2 adultos · checkout B2B asistido (acciones reales)", () => {
  test("cotizar (crearSolicitudReserva): BNC congelada = 2×tarifa_para_empaquetar; PVP y base comisionable correctos", async () => {
    const rc = await cotizar();
    assert.equal(rc.ok, true, JSON.stringify(rc));
    if (!rc.ok) return;
    assert.ok(rc.b2bAsistido, "la cotización debe traer el plan B2B asistido (aliado_directo)");
    assert.equal(rc.b2bAsistido!.pvp, PVP_TOTAL, "PVP");
    assert.equal(rc.b2bAsistido!.impuesto, BNC_ESPERADA, "BNC = 2 × tarifa_para_empaquetar, nunca la tarifa al proveedor");
    assert.equal(rc.b2bAsistido!.base, PVP_TOTAL - BNC_ESPERADA, "base comisionable = PVP − BNC");
  });

  test("cotizar → convertir (sin cambios): la BNC llega íntegra a ventas.impuesto (persistida en el contrato)", async () => {
    const rc = await cotizar();
    assert.equal(rc.ok, true, JSON.stringify(rc));
    if (!rc.ok || !rc.cotizacion) return;

    usuarioActual = USUARIO_INTERNO; // convertir: lo hace personal interno
    const r = (await convertirCotizacionCarrito(rc.cotizacion.id, {
      agrupar: "todo", pasajeros: [ADULTO1, ADULTO2], asesorInterno: "Asesor Interno", asignaciones: [[1, 2]], asignacionesTours: [], monedaCobro: "COP",
    } as never)) as { ok: boolean; error?: string; numeros?: string[] };
    assert.equal(r.ok, true, JSON.stringify(r));

    const venta = (bdActual!.tablas.ventas ?? [])[0];
    assert.ok(venta, "debe existir una venta creada");
    assert.equal(venta!.impuesto, BNC_ESPERADA, "la BNC congelada (2 × tarifa_para_empaquetar) debe guardarse en ventas.impuesto, íntegra");
    assert.equal(venta!.precio_venta, PVP_TOTAL, "el PVP persistido es el PVP congelado");
  });

  test("variación posterior de tarifa_para_empaquetar ENTRE cotizar y convertir: bloquea la conversión (nunca cobra la BNC vieja ni la nueva en silencio)", async () => {
    const rc = await cotizar();
    assert.equal(rc.ok, true, JSON.stringify(rc));
    if (!rc.ok || !rc.cotizacion) return;

    // El bloqueo sube su tarifa_para_empaquetar DESPUÉS de cotizar (ej. el proveedor renegoció el tiquete).
    tarifaParaEmpaquetarActual = TARIFA_PARA_EMPAQUETAR + 50_000;
    const filaBloqueo = (bdActual!.tablas.bloqueos_vuelo ?? []).find((b) => b.id === BLOQUEO_ID);
    if (filaBloqueo) filaBloqueo.tarifa_para_empaquetar = tarifaParaEmpaquetarActual;

    usuarioActual = USUARIO_INTERNO;
    const r = (await convertirCotizacionCarrito(rc.cotizacion.id, {
      agrupar: "todo", pasajeros: [ADULTO1, ADULTO2], asesorInterno: "Asesor Interno", asignaciones: [[1, 2]], asignacionesTours: [], monedaCobro: "COP",
    } as never)) as { ok: boolean; error?: string };
    assert.equal(r.ok, false, "la conversión debe rechazarse: la BNC congelada ya no coincide con la recalculada en vivo");
    assert.match(r.error ?? "", /cambiaron|cambió/i);

    const ventas = bdActual!.tablas.ventas ?? [];
    assert.equal(ventas.length, 0, "no debe quedar ningún contrato creado a medias con una BNC desactualizada");
  });

  test("B2B + lectura de armado_paquetes NO verificable al cotizar: se rechaza, nunca cae a BNC $0 en silencio", async () => {
    armadoPaquetesLecturaError = true;
    const rc = await cotizar();
    assert.equal(rc.ok, false, "no debe cotizarse con una BNC no verificable para una venta B2B");
    assert.match(rc.error ?? "", /No se pudo verificar la configuración del impuesto \(BNC\)/);
  });

  test("control preservado — impuesto_tipo = fijo: ignora tarifa_para_empaquetar por completo, incluso end-to-end", async () => {
    impuestoTipoActual = "fijo";
    bdActual = crearBd({ ...tablasExtra(), armado_paquetes: tablasExtra().armado_paquetes.map((p) => ({ ...p, impuesto_tipo: "fijo", impuesto_fijo: 120_000 })) }, RPC_OPTS);
    const rc = await cotizar();
    assert.equal(rc.ok, true, JSON.stringify(rc));
    if (rc.ok) assert.equal(rc.b2bAsistido!.impuesto, 2 * 120_000, "modo fijo: BNC = impuesto_fijo × pax, sin importar tarifa_para_empaquetar");
  });
});

describe("Paquete 76 · capturas — un ASESOR INTERNO elige al aliado (asistida), en PVP y NETO (acciones reales)", () => {
  test("PVP con comisión: BNC, comisión y total exigible congelados al cotizar coinciden con los recalculados al convertir", async () => {
    usuarioActual = USUARIO_INTERNO; // el asesor interno captura; elige al aliado y la modalidad
    const rc = await cotizarAsistida("comisionable");
    assert.equal(rc.ok, true, JSON.stringify(rc));
    if (!rc.ok || !rc.cotizacion) return;
    assert.ok(rc.b2bAsistido, "debe traer el plan B2B asistido");
    assert.equal(rc.b2bAsistido!.pvp, PVP_TOTAL);
    assert.equal(rc.b2bAsistido!.impuesto, BNC_ESPERADA);
    const baseEsperada = PVP_TOTAL - BNC_ESPERADA;
    const comisionEsperada = Math.round(baseEsperada * PCT_COMISION_ALIADO);
    assert.equal(rc.b2bAsistido!.comision, comisionEsperada);
    assert.equal(rc.b2bAsistido!.total_exigible, PVP_TOTAL, "PVP con comisión: el total exigible es el PVP completo, la comisión no se descuenta");

    const r = (await convertirCotizacionCarrito(rc.cotizacion.id, {
      agrupar: "todo", pasajeros: [ADULTO1, ADULTO2], asesorInterno: "Asesor Interno", asignaciones: [[1, 2]], asignacionesTours: [], monedaCobro: "COP",
    } as never)) as { ok: boolean; error?: string };
    assert.equal(r.ok, true, JSON.stringify(r));

    const venta = (bdActual!.tablas.ventas ?? [])[0];
    assert.ok(venta, "debe existir la venta del contrato");
    assert.equal(venta!.aliado_id, ALIADO_ID, "el aliado elegido por el asesor queda en ventas.aliado_id");
    assert.equal(venta!.impuesto, BNC_ESPERADA, "BNC persistida íntegra");
    assert.equal(venta!.comision_b2b, comisionEsperada, "comisión persistida = (PVP − BNC) × 11 %");
    assert.equal(venta!.precio_venta, PVP_TOTAL, "total exigible persistido = PVP completo (modo comisionable)");
    assert.equal(venta!.modo_compra, "comisionable");
  });

  test("NETO: el total exigible persistido es PVP − comisión; BNC y comisión coinciden con lo congelado al cotizar", async () => {
    usuarioActual = USUARIO_INTERNO;
    const rc = await cotizarAsistida("neta");
    assert.equal(rc.ok, true, JSON.stringify(rc));
    if (!rc.ok || !rc.cotizacion) return;
    const baseEsperada = PVP_TOTAL - BNC_ESPERADA;
    const comisionEsperada = Math.round(baseEsperada * PCT_COMISION_ALIADO);
    assert.equal(rc.b2bAsistido!.impuesto, BNC_ESPERADA);
    assert.equal(rc.b2bAsistido!.comision, comisionEsperada);
    assert.equal(rc.b2bAsistido!.total_exigible, PVP_TOTAL - comisionEsperada, "NETO: total exigible congelado = PVP − comisión");

    const r = (await convertirCotizacionCarrito(rc.cotizacion.id, {
      agrupar: "todo", pasajeros: [ADULTO1, ADULTO2], asesorInterno: "Asesor Interno", asignaciones: [[1, 2]], asignacionesTours: [], monedaCobro: "COP",
    } as never)) as { ok: boolean; error?: string };
    assert.equal(r.ok, true, JSON.stringify(r));

    const venta = (bdActual!.tablas.ventas ?? [])[0];
    assert.ok(venta, "debe existir la venta del contrato");
    assert.equal(venta!.aliado_id, ALIADO_ID);
    assert.equal(venta!.impuesto, BNC_ESPERADA);
    assert.equal(venta!.comision_b2b, comisionEsperada);
    assert.equal(venta!.precio_venta, PVP_TOTAL - comisionEsperada, "total exigible persistido = NETO (PVP − comisión)");
    assert.equal(venta!.modo_compra, "neta");
    assert.equal(venta!.comision_estado, "descontada");
  });

  test("tarifa_para_empaquetar NEGATIVA (asistida, modo tiquete): se rechaza ANTES de guardar la cotización B2B — ninguna fila nueva en cotizaciones", async () => {
    usuarioActual = USUARIO_INTERNO;
    const filaBloqueo = (bdActual!.tablas.bloqueos_vuelo ?? []).find((b) => b.id === BLOQUEO_ID);
    if (filaBloqueo) filaBloqueo.tarifa_para_empaquetar = -650_000;
    const antes = (bdActual!.tablas.cotizaciones ?? []).length;

    const rc = await cotizarAsistida("comisionable");
    assert.equal(rc.ok, false, "una tarifa aérea negativa nunca debe cotizarse para B2B en modo tiquete");
    assert.match(rc.error ?? "", /la tarifa para empaquetar del vuelo no está configurada/);

    const despues = (bdActual!.tablas.cotizaciones ?? []).length;
    assert.equal(despues, antes, "el rechazo ocurre ANTES de insertar: ninguna fila nueva en cotizaciones");
  });

  test("tarifa_para_empaquetar VACÍA (cadena vacía, asistida, modo tiquete): se rechaza ANTES de guardar la cotización B2B — ninguna fila nueva en cotizaciones", async () => {
    usuarioActual = USUARIO_INTERNO;
    const filaBloqueo = (bdActual!.tablas.bloqueos_vuelo ?? []).find((b) => b.id === BLOQUEO_ID);
    if (filaBloqueo) filaBloqueo.tarifa_para_empaquetar = "";
    const antes = (bdActual!.tablas.cotizaciones ?? []).length;

    const rc = await cotizarAsistida("neta");
    assert.equal(rc.ok, false, "una tarifa aérea vacía nunca debe confundirse con un $0 real para B2B en modo tiquete");
    assert.match(rc.error ?? "", /la tarifa para empaquetar del vuelo no está configurada/);

    const despues = (bdActual!.tablas.cotizaciones ?? []).length;
    assert.equal(despues, antes, "el rechazo ocurre ANTES de insertar: ninguna fila nueva en cotizaciones");
  });

  test("variación de tarifa_para_empaquetar ENTRE cotizar y convertir (asistida): la conversión se detiene ANTES de crear el contrato", async () => {
    usuarioActual = USUARIO_INTERNO;
    const rc = await cotizarAsistida("comisionable");
    assert.equal(rc.ok, true, JSON.stringify(rc));
    if (!rc.ok || !rc.cotizacion) return;

    // El proveedor renegocia el tiquete DESPUÉS de que el asesor cotizó para el aliado.
    const filaBloqueo = (bdActual!.tablas.bloqueos_vuelo ?? []).find((b) => b.id === BLOQUEO_ID);
    if (filaBloqueo) filaBloqueo.tarifa_para_empaquetar = TARIFA_PARA_EMPAQUETAR + 50_000;

    const r = (await convertirCotizacionCarrito(rc.cotizacion.id, {
      agrupar: "todo", pasajeros: [ADULTO1, ADULTO2], asesorInterno: "Asesor Interno", asignaciones: [[1, 2]], asignacionesTours: [], monedaCobro: "COP",
    } as never)) as { ok: boolean; error?: string };
    assert.equal(r.ok, false, "debe detenerse ANTES de crear el contrato: la BNC congelada ya no coincide con la recalculada en vivo");
    assert.match(r.error ?? "", /cambiaron|cambió/i);

    const ventas = bdActual!.tablas.ventas ?? [];
    assert.equal(ventas.length, 0, "ningún contrato se crea a medias con la BNC desactualizada");
  });
});
