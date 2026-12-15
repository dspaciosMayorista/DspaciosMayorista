// ─────────────────────────────────────────────────────────────────────────
// Tareas #13/#14 — EJECUCIÓN REAL de punta a punta: descubrimiento (Vista
// Booking) → carrito (cotización) → `convertirCotizacionCarrito` para un
// hotel Bernalo (`hoteles.modelo_tarifario = "unidad"`) con salida Bloqueo
// y con salida Empaquetado, contra una BD en memoria mutable (inserts/
// updates reales).
//
// Mismo patrón que `pruebas/checkoutVinculoServicios.test.ts`: `mock.module`
// en las FRONTERAS (Supabase, next/cache, autorización/numeración/TRM/
// contabilidad) — el motor de precios Bernalo (`computarReservaBernalo`,
// `orquestarCotizacionAlojamientoBernalo`, `calcularPvpAlojamientoBernalo`,
// `cargosMenoresUnidad`, `costoVueloBernalo`) y TODO `convertirCotizacionCarrito`/
// `cargarHotelesBernaloDescubiertos` corren TAL CUAL, con datos sintéticos.
//
// RPC `crear_pasajeros_contrato_multi_con_sillas`/`registrar_financiero_
// contrato`/`revertir_contrato_incompleto` se simulan en memoria siguiendo
// la semántica real de `supabase/migrations/20260601000201_
// pasajero_antes_contrato_vuelos.sql` (núcleo `_ajustar_sillas_bloqueo_
// nucleo`: una silla "libre" es `disponible`/`cambio_entrante` sin
// `numero_contrato`/`contrato_manual`; `holdersMin` ya viene consolidado por
// `reservasSillasDeGrupo`/`consolidarReservasSillasPorBloqueo`, así que el
// mock no necesita reclasificar infantes por su cuenta).
import { test, describe, mock, before } from "node:test";
import assert from "node:assert/strict";
import { crearBdMutable, type Fila } from "./support/fakeBdMutable.ts";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://dummy.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "dummy-anon";

// ── Identidad/sesión fija: superadmin interno, agencia mayorista ──────────
const UID = "u-bernalo-e2e";

type BD = ReturnType<typeof crearBdMutable>;
let bd: BD;

function rpcFinanciero(): Record<string, (args: Record<string, unknown>) => unknown> {
  const err = (message: string) => ({ __error: { code: "P0001", message } });
  return {
    fecha_referencia_servidor: () => new Date().toISOString().slice(0, 10),

    // Modela `_ajustar_sillas_bloqueo_nucleo` + `crear_pasajeros_contrato_multi`
    // + `_copiar_datos_sillas_contrato` (migración 201): rechaza TODO (no
    // escribe ni un pasajero) si cualquier bloqueo no tiene cupo suficiente;
    // si todos alcanzan, asigna las sillas LIBRES (orden numero_silla) e
    // inserta un `contrato_pasajeros` por cada entrada de `p_pasajeros`.
    crear_pasajeros_contrato_multi_con_sillas: (args) => {
      const numero = String(args.p_numero_contrato);
      const reservas = (args.p_reservas_sillas as { bloqueoId: number; holdersMin: number; posiciones: number[] }[] | undefined) ?? [];
      const sillas = bd.filas("sillas");
      const libre = (s: Fila) =>
        (s.estado === "disponible" || s.estado === "cambio_entrante") && s.numero_contrato == null && s.contrato_manual == null;
      // Validación TOTAL antes de escribir nada (all-or-nothing, igual que la transacción real).
      for (const r of reservas) {
        const disponibles = sillas.filter((s) => s.bloqueo_id === r.bloqueoId && libre(s)).length;
        if (disponibles < r.holdersMin) {
          return err(`No hay suficientes sillas disponibles en el bloqueo ${r.bloqueoId} (${disponibles} disponibles, ${r.holdersMin} requeridas).`);
        }
      }
      for (const r of reservas) {
        const libres = sillas
          .filter((s) => s.bloqueo_id === r.bloqueoId && libre(s))
          .sort((a, b) => Number(a.numero_silla) - Number(b.numero_silla))
          .slice(0, r.holdersMin);
        for (const s of libres) { s.estado = "en_plazo"; s.numero_contrato = numero; }
      }
      const pasajeros = (args.p_pasajeros as Record<string, unknown>[] | undefined) ?? [];
      const filas = pasajeros.map((p, i) => {
        const fila = {
          id: bd.nuevoId("contrato_pasajeros"), numero_contrato: numero,
          nombre: p.nombre ?? null, tipo_id: p.tipoId ?? "CC", identificacion: p.identificacion ?? null,
          fecha_nacimiento: p.fechaNacimiento ?? null, orden: i + 1,
        };
        bd.filas("contrato_pasajeros").push(fila);
        return { id: fila.id, nombre: fila.nombre, tipo_id: fila.tipo_id, identificacion: fila.identificacion, fecha_nacimiento: fila.fecha_nacimiento, es_infante: false, responsable_id: null, orden: fila.orden };
      });
      return filas;
    },

    // Mismo mecanismo que `pruebas/support/fechaNegocioArnes.ts::porDefecto.registrar_financiero_contrato`.
    registrar_financiero_contrato: (args) => {
      const numero = String(args.p_numero_contrato);
      const v = bd.filas("ventas").find((f) => f.numero_contrato === numero && f.tenant === args.p_tenant);
      if (!v) throw new Error(`registrar_financiero_contrato: el contrato ${numero} no existe en la agencia ${String(args.p_tenant)}`);
      Object.assign(v, args.p_costos as Fila, { financiero_estado: "completo" });
      const cxp = (args.p_cxp as Fila[] | undefined) ?? [];
      const creadas = cxp.map((c) => {
        const id = bd.nuevoId("cuentas_por_pagar");
        bd.filas("cuentas_por_pagar").push({ id, numero_contrato: numero, tenant: args.p_tenant, moneda: "COP", ...c });
        return { id, tipo_proveedor: c.tipo_proveedor, proveedor: c.proveedor, servicio: c.servicio, servicio_id: c.servicio_id ?? null, valor_total: c.valor_total };
      });
      bd.tablas.set("contrato_financiero_pendiente", bd.filas("contrato_financiero_pendiente").filter((p) => p.numero_contrato !== numero));
      return { creadas, eliminadas: [] };
    },

    // Mismo mecanismo que `fechaNegocioArnes.ts::porDefecto.revertir_contrato_incompleto`.
    revertir_contrato_incompleto: (args) => {
      const numero = String(args.p_numero_contrato);
      const v = bd.filas("ventas").find((f) => f.numero_contrato === numero);
      if (!v) return { estado: "no_existe" };
      if (v.financiero_estado === "completo") return { estado: "ya_completo" };
      for (const t of [
        "ventas", "contrato_items", "contrato_hoteles", "contrato_vuelos", "contrato_pasajeros", "contrato_servicios",
        "aliados_b2b", "cuentas_por_pagar", "contrato_financiero_pendiente", "contrato_alojamiento_bernalo", "contrato_resumen_precios",
      ]) {
        bd.tablas.set(t, bd.filas(t).filter((f) => f.numero_contrato !== numero));
      }
      return { estado: "revertido" };
    },
  };
}

// ── Fronteras mockeadas (patrón de pruebas/checkoutVinculoServicios.test.ts) ──
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => bd.sb } });
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => bd.sb } });
mock.module("next/cache", { namedExports: { revalidatePath: () => {}, revalidateTag: () => {} } });
mock.module("@/lib/cotizacion/acceso", {
  namedExports: { contextoCotizacion: async () => ({ ok: true, superadmin: true, tenant: "mayorista" }), autorizaTenant: () => true },
});
mock.module("@/lib/contrato/numeracion", {
  namedExports: {
    siguienteNumeroContrato: (() => {
      let n = 900;
      return async () => ({ ok: true, numero: `DTM-${String(++n).padStart(4, "0")}` });
    })(),
  },
});
mock.module("@/lib/contrato/contexto", { namedExports: { contextoCrearContrato: async () => { throw new Error("no se usa en esta prueba"); } } });
mock.module("@/lib/contrato/congelarCondicionesContrato", {
  namedExports: {
    componenteHotelReal: async () => null, componentePaqueteReal: async () => null,
    trmReferenciaAproximada: async () => null, congelarCondicionesContratoBestEffort: async () => {},
  },
});
mock.module("@/lib/contabilidad/asientos", {
  namedExports: { postearAsientoCxP: async () => ({ ok: true }), eliminarAsientoCxP: async () => ({}) },
});
// Frontera adicional SOLO para la cadena real de la Parte A
// (`crearSolicitudReserva`, app/tarifario/checkout/actions.ts): usa
// `headers()` para componer la URL pública de la cotización
// (`urlCotizacionPorToken`) — mismo stub que `pruebas/checkoutVinculoServicios.test.ts`.
mock.module("next/headers", { namedExports: { headers: async () => new Map([["host", "localhost"]]) } });

const { convertirCotizacionCarrito } = await import("../app/(dashboard)/dashboard/reservar/actions.ts");
const { crearSolicitudReserva } = await import("../app/tarifario/checkout/actions.ts");
const { cargarHotelesBernaloDescubiertos } = await import("../lib/tarifario/datosBernalo.ts");

// ── Fixture compartido ──────────────────────────────────────────────────
const DEST_ID = 9001;
const HOTEL_ID = 9101;
const PAQ_BLOQUEO = 9201; // paquete tipo "bloqueo" (hotel + vuelo negociado)
const PAQ_EMPAQ = 9202;   // paquete tipo "bloqueo" también (empaquetado se configura igual, vía armado_empaquetados)
const BLOQUEO_ID = 9301;
const BLOQUEO_SIN_CUPOS_ID = 9302;
const EMPAQ_VIGENTE_ID = 9401;
const EMPAQ_VENCIDO_ID = 9402;
const EMPAQ_CON_FEE_ID = 9403;

const IDA = "2031-01-10";
const REGRESO = "2031-01-11"; // 1 noche

const HOTEL_EMBED = {
  moneda: "COP", modelo_tarifario: "unidad", nombre: "Hotel Bernalo E2E", adults_only: false,
  edad_infante_max: 2, edad_nino_max: 10,
  proveedores: { nombre: "Proveedor Hotel Bernalo", aplica_retencion: false, pct_retencion: 0 },
};

// Tarifa "persona", comisión 20%, adulto 100.000/noche, infante gratis por noche.
const TARIFA_PAYLOAD = {
  id: "tar-1", unidadCobro: "persona",
  valores: { adulto: 100_000, nino: 50_000, infante: 0, periodicidadInfante: "por_noche" },
  capacidad: { minPax: 1, maxPax: 6, paxIncluidos: 0 },
  suplementos: [],
  reglaMenores: { reglas: [
    { categoria: "infante", edadMinAnios: 0, edadMaxAnios: 2 },
    { categoria: "nino", edadMinAnios: 3, edadMaxAnios: 10 },
    { categoria: "adulto", edadMinAnios: 11, edadMaxAnios: 17 },
  ] },
  comisionPct: 20,
  temporada: "Base", categoria: "Estandar", alimentacion: "PAM",
  versionTarifario: "v1",
};

function hotelTemporadas(hotelId: number) {
  return { hotel_id: hotelId, nombre: "Base", fecha_inicio: "2000-01-01", fecha_fin: "2099-12-31", prioridad: 1,
    compra_inicio: null, compra_fin: null, tipo: "tarifa", descuento_valor: null, rangos: null, blackouts: null,
    min_noches: null, regimen_restringido: null };
}
function tarifaUnidad(id: number, hotelId: number) {
  return { id, hotel_id: hotelId, tarifa_id: "tar-1", version_tarifario: "v1", temporada: "Base", categoria: "Estandar",
    alimentacion: "PAM", estado: "publicada", fuente_documento: null, fuente_pagina: null, comision_pct: 20,
    payload: TARIFA_PAYLOAD };
}
function armadoPaquete(id: number, overrides: Fila = {}) {
  return { id, nombre: `Paquete ${id}`, tipo: "bloqueo", destino_id: DEST_ID, activo: true, pct_mk: 0.2,
    moneda: "COP", moneda_publicacion: "COP", fecha_viaje_inicio: "2030-01-01", fecha_viaje_fin: "2035-12-31",
    destinos: { nombre: "CARTAGENA E2E" }, ...overrides };
}
function armadoHoteles(paqueteId: number) {
  return { paquete_id: paqueteId, hotel_id: HOTEL_ID, categorias: ["Estandar"], regimenes: ["PAM"], hoteles: HOTEL_EMBED };
}

function habitacion2Adt1Inf() {
  return [{ id: "h1", acom: "doble", adultos: 2, edadesMenores: [1] }];
}
const fechaNacInfante = "2030-06-01"; // ~7 meses en IDA: infante (<2 años)

function pasajeros3(prefijo = "P") {
  return [
    { nombres: `${prefijo}1`, apellidos: "Pérez", tipoDoc: "CC", numeroDoc: `${prefijo}1-doc`, fechaNacimiento: "1990-01-01", nacionalidad: "CO", esInfante: false },
    { nombres: `${prefijo}2`, apellidos: "Pérez", tipoDoc: "CC", numeroDoc: `${prefijo}2-doc`, fechaNacimiento: "1992-01-01", nacionalidad: "CO", esInfante: false },
    { nombres: `${prefijo}Bebe`, apellidos: "Pérez", tipoDoc: "RC", numeroDoc: `${prefijo}3-doc`, fechaNacimiento: fechaNacInfante, nacionalidad: "CO", esInfante: true, responsableIndex: 0 },
  ];
}

function itemBernaloBloqueo(bloqueoId: number, precio: number) {
  return {
    modeloTarifario: "unidad" as const, paqueteId: PAQ_BLOQUEO, hotelId: HOTEL_ID, hotelNombre: "Hotel Bernalo E2E",
    destino: "CARTAGENA E2E", categoria: "Estandar", alimentacion: "PAM",
    salida: { tipo: "bloqueo" as const, id: bloqueoId, fechaIda: IDA, fechaRegreso: REGRESO },
    habitaciones: habitacion2Adt1Inf(), pax: 3, precio, ref: "item-0",
  };
}
function itemBernaloEmpaquetado(empaqId: number, precio: number) {
  return {
    modeloTarifario: "unidad" as const, paqueteId: PAQ_EMPAQ, hotelId: HOTEL_ID, hotelNombre: "Hotel Bernalo E2E",
    destino: "CARTAGENA E2E", categoria: "Estandar", alimentacion: "PAM",
    salida: { tipo: "empaquetado" as const, id: empaqId, fechaIda: IDA, fechaRegreso: REGRESO },
    habitaciones: habitacion2Adt1Inf(), pax: 3, precio, ref: "item-0",
  };
}

function cotizacionCarrito(id: number, item: Fila, monedaCobro = "COP") {
  return {
    id, tipo: "carrito", estado: "abierta", tenant: "mayorista", moneda: "COP", vigencia_hasta: null, fecha_salida: IDA, numero_contrato: null,
    detalle: {}, payload: { items: [item], tours: [], cliente: { nombres: "Cliente", apellidos: "E2E", numeroDoc: "999", telefono: "3000000000", email: "e2e@test.com" } },
    __monedaCobro: monedaCobro,
  };
}

function convertir(id: number, pasajeros: Fila[]) {
  return convertirCotizacionCarrito(id as never, {
    agrupar: "todo", pasajeros: pasajeros as never, asesorInterno: "Asesor E2E",
    asignaciones: [[1, 2, 3]], asignacionesTours: [], monedaCobro: "COP", trmCobro: null,
  } as never);
}

// PVP esperado a mano (ver comentarios de la ronda de investigación): hotel
// 2 adt (100.000 c/u) + 1 infante gratis = bruto 200.000/noche × 1 noche =
// 200.000 bruto; comisión 20% → neto 160.000; aporteHotel = 160.000/(1-0.2)
// = 200.000. Vuelo: tarifa 50.000/silla × 2 pax con silla (el infante NO
// consume) = costo 100.000; aplicaMk ⇒ aporteVuelo = marcar(50.000,0.2)×2 =
// 125.000. PVP = redondearVenta(200.000+125.000) = 325.000 (ya múltiplo de mil).
const COSTO_HOTEL = 160_000;
const PVP_ESPERADO = 325_000;
const TARIFA_SILLA = 50_000;
const FEE_INFANTE_EMPAQ = 15_000;

function semilla(): Record<string, Fila[]> {
  return {
    usuarios: [{ id: UID, rol: "superadmin", activo: true, tenant: "mayorista", nombre: "Admin E2E" }],
    destinos: [{ id: DEST_ID, nombre: "CARTAGENA E2E" }],
    armado_paquetes: [armadoPaquete(PAQ_BLOQUEO), armadoPaquete(PAQ_EMPAQ)],
    armado_hoteles: [armadoHoteles(PAQ_BLOQUEO), armadoHoteles(PAQ_EMPAQ)],
    hotel_temporadas: [hotelTemporadas(HOTEL_ID)],
    hotel_tarifas_unidad: [tarifaUnidad(1, HOTEL_ID)],
    armado_vuelos: [
      { paquete_id: PAQ_BLOQUEO, bloqueo_id: BLOQUEO_ID, aplica_mk: true, ta: 0,
        bloqueos_vuelo: { id: BLOQUEO_ID, fecha_ida: IDA, fecha_regreso: REGRESO, tarifa_para_empaquetar: TARIFA_SILLA } },
      { paquete_id: PAQ_BLOQUEO, bloqueo_id: BLOQUEO_SIN_CUPOS_ID, aplica_mk: true, ta: 0,
        bloqueos_vuelo: { id: BLOQUEO_SIN_CUPOS_ID, fecha_ida: IDA, fecha_regreso: REGRESO, tarifa_para_empaquetar: TARIFA_SILLA } },
    ],
    bloqueos_vuelo: [
      { id: BLOQUEO_ID, destino_id: DEST_ID, record: "E2E001", ruta: "BOG - CTG - BOG", aerolinea: "Avianca",
        fecha_ida: IDA, fecha_regreso: REGRESO, tarifa_para_empaquetar: TARIFA_SILLA, fee_infante: 0,
        vuelo_ida: "AV100", vuelo_regreso: "AV101", hora_salida_ida: null, hora_llegada_ida: null,
        hora_salida_reg: null, hora_llegada_reg: null, proveedores: { nombre: "Avianca Proveedor", aplica_retencion: false, pct_retencion: 0 } },
      { id: BLOQUEO_SIN_CUPOS_ID, destino_id: DEST_ID, record: "E2E002", ruta: "BOG - CTG - BOG", aerolinea: "Avianca",
        fecha_ida: IDA, fecha_regreso: REGRESO, tarifa_para_empaquetar: TARIFA_SILLA, fee_infante: 0,
        vuelo_ida: "AV200", vuelo_regreso: "AV201", hora_salida_ida: null, hora_llegada_ida: null,
        hora_salida_reg: null, hora_llegada_reg: null, proveedores: { nombre: "Avianca Proveedor", aplica_retencion: false, pct_retencion: 0 } },
    ],
    // `cupos_por_bloqueo` (vista real): id + cupos_disponibles — el único
    // par que leen computarReservaBernalo/cargarHotelesBernaloDescubiertos.
    cupos_por_bloqueo: [
      { id: BLOQUEO_ID, cupos_disponibles: 2 },
      { id: BLOQUEO_SIN_CUPOS_ID, cupos_disponibles: 0 },
    ],
    // 2 sillas libres en BLOQUEO_ID (para escenario 1); 1 sola libre en
    // BLOQUEO_SIN_CUPOS_ID (para escenario 2, se consume aparte).
    sillas: [
      { id: 1, bloqueo_id: BLOQUEO_ID, numero_silla: 1, estado: "disponible", numero_contrato: null, contrato_manual: null },
      { id: 2, bloqueo_id: BLOQUEO_ID, numero_silla: 2, estado: "disponible", numero_contrato: null, contrato_manual: null },
      { id: 3, bloqueo_id: BLOQUEO_SIN_CUPOS_ID, numero_silla: 1, estado: "disponible", numero_contrato: null, contrato_manual: null },
    ],
    armado_empaquetados: [
      { paquete_id: PAQ_EMPAQ, empaquetado_id: EMPAQ_VIGENTE_ID, aplica_mk: true, ta: 0,
        empaquetados: { id: EMPAQ_VIGENTE_ID, fecha_ida: IDA, fecha_regreso: REGRESO, tarifa_proveedor: TARIFA_SILLA, fee_infante: 0,
          activo: true, compra_inicio: null, compra_fin: null } },
      // Vencido (fuera de su vigencia de compra) — mismo paquete, para que la
      // exclusión de la escena 5 pruebe de verdad el filtro de vigencia
      // (`empaquetadoVigente`) y no solo la ausencia de configuración.
      { paquete_id: PAQ_EMPAQ, empaquetado_id: EMPAQ_VENCIDO_ID, aplica_mk: true, ta: 0,
        empaquetados: { id: EMPAQ_VENCIDO_ID, fecha_ida: IDA, fecha_regreso: REGRESO, tarifa_proveedor: TARIFA_SILLA, fee_infante: 0,
          activo: true, compra_inicio: "2020-01-01", compra_fin: "2020-12-31" } },
      { paquete_id: PAQ_EMPAQ, empaquetado_id: EMPAQ_CON_FEE_ID, aplica_mk: true, ta: 0,
        empaquetados: { id: EMPAQ_CON_FEE_ID, fecha_ida: IDA, fecha_regreso: REGRESO, tarifa_proveedor: TARIFA_SILLA, fee_infante: FEE_INFANTE_EMPAQ,
          activo: true, compra_inicio: null, compra_fin: null } },
    ],
    empaquetados: [
      { id: EMPAQ_VIGENTE_ID, activo: true, record: null, compra_inicio: null, compra_fin: null, fecha_ida: IDA, fecha_regreso: REGRESO,
        ruta: "BOG - CTG - BOG", aerolinea: "JetSMART", destino_id: DEST_ID, moneda: "COP", tarifa_proveedor: TARIFA_SILLA,
        tarifa_para_empaquetar: TARIFA_SILLA, fee_infante: 0, vuelo_ida: null, vuelo_regreso: null, hora_salida_ida: null,
        hora_llegada_ida: null, hora_salida_reg: null, hora_llegada_reg: null, proveedores: { nombre: "JetSMART Proveedor", aplica_retencion: false, pct_retencion: 0 } },
      { id: EMPAQ_VENCIDO_ID, activo: true, record: null, compra_inicio: "2020-01-01", compra_fin: "2020-12-31", fecha_ida: IDA, fecha_regreso: REGRESO,
        ruta: "BOG - CTG - BOG", aerolinea: "JetSMART", destino_id: DEST_ID, moneda: "COP", tarifa_proveedor: TARIFA_SILLA,
        tarifa_para_empaquetar: TARIFA_SILLA, fee_infante: 0, vuelo_ida: null, vuelo_regreso: null, hora_salida_ida: null,
        hora_llegada_ida: null, hora_salida_reg: null, hora_llegada_reg: null, proveedores: null },
      { id: EMPAQ_CON_FEE_ID, activo: true, record: null, compra_inicio: null, compra_fin: null, fecha_ida: IDA, fecha_regreso: REGRESO,
        ruta: "BOG - CTG - BOG", aerolinea: "JetSMART", destino_id: DEST_ID, moneda: "COP", tarifa_proveedor: TARIFA_SILLA,
        tarifa_para_empaquetar: TARIFA_SILLA, fee_infante: FEE_INFANTE_EMPAQ, vuelo_ida: null, vuelo_regreso: null, hora_salida_ida: null,
        hora_llegada_ida: null, hora_salida_reg: null, hora_llegada_reg: null, proveedores: { nombre: "JetSMART Proveedor", aplica_retencion: false, pct_retencion: 0 } },
    ],
  };
}

let seqCot = 1;
function montar() {
  // `defaults`: replica el `default 'abierta'` real de `cotizaciones.estado`
  // (migración 054) — la Parte A inserta por la cadena REAL
  // (`crearSolicitudReserva`), que nunca estampa `estado` al crear (confía
  // en ese default de Postgres); sin esto la fila quedaría con
  // `estado: undefined` y `convertirCotizacionCarrito` la trataría distinto
  // de una cotización recién creada de verdad.
  bd = crearBdMutable(semilla(), rpcFinanciero(), { cotizaciones: { estado: "abierta" } });
  seqCot = 1;
}
function nuevaCotizacion(item: Fila) {
  const id = seqCot++;
  bd.filas("cotizaciones").push({ ...cotizacionCarrito(id, item), id });
  return id;
}

// ─────────────────────────────────────────────────────────────────────────
// PARTE A (ronda nueva): cadena REAL completa, sin el atajo de construir la
// fila de `cotizaciones` a mano. Traza real:
//   `crearSolicitudReserva` (app/tarifario/checkout/actions.ts, el punto de
//   entrada del carrito público) → dentro, `crearCotizacionCarrito` re-
//   liquida el ítem Bernalo con `computarReservaBernalo` (el MISMO motor que
//   ya corre en la Parte existente) y hace el `insert` REAL en `cotizaciones`
//   (payload.items con la forma `SolicitudItemBernaloComputado` — EXACTAMENTE
//   la misma forma que la Parte existente arma a mano) → devuelve
//   `{ok:true, cotizacion:{id, codigo, url}, ...}` → ese `id` se pasa tal
//   cual a `convertirCotizacionCarrito` (la MISMA función de siempre, sin
//   atajo) → contrato.
//
// Fidelidad/downgrades explícitos de esta cadena (reportados también en el
// informe final, no solo acá):
//   - El checkout real resuelve `getContextoB2B()` vía `sb.auth.getUser()`
//     (fakeBdMutable.sb.auth.getUser() devuelve un id fijo "u-prueba" que no
//     tiene fila en `usuarios`) ⇒ `esB2B=false`, exactamente el camino
//     público/anónimo (B2C) que de verdad ejerce este endpoint para el
//     tarifario público — no es un downgrade, es el camino real más común.
//   - `altaPersonasCotizacion` (alta en el registro de personas) llama dos
//     RPC (`sellar_creador_cotizacion`/`registrar_personas_cotizacion`) que
//     este `fakeBdMutable` NO simula — la función real los envuelve en
//     try/catch y nunca bloquea la cotización (`crearCotizacionCarrito` solo
//     hace `console.error` si falla), así que el efecto es best-effort y
//     queda sin simular a propósito: no es parte de lo que #13/#14 audita
//     (sillas/cupos/CxP/PVP), y simularlo no cambiaría ningún aserto de esta
//     prueba.
//   - `crm_contactos`/`config_solicitudes`/`cotizacion_composicion` también
//     corren best-effort (try/catch o tabla vacía) contra tablas que el
//     fixture no siembra — se auto-crean vacías en `fakeBdMutable`, el mismo
//     comportamiento que un `select` sin filas o un `insert` que de verdad
//     ocurre (no se está "saltando" un paso real: si corriera, insertaría en
//     una tabla sin ningún otro acoplamiento con el aserto de esta prueba).
// ─────────────────────────────────────────────────────────────────────────

function clienteCheckoutRaw() {
  return { nombres: "Cliente", apellidos: "CadenaReal", numeroDoc: "900000111", telefono: "3001112233", email: "cadena.real@e2e.test" };
}
// Misma composición física que `habitacion2Adt1Inf()` (2 adultos + 1
// infante), pero en la forma CRUDA que de verdad manda el navegador
// (`HabitacionOcupacionEntrada`, lib/reservar/ocupacionPorHabitacion.ts):
// trae `cantidadMenores` ADEMÁS de `edadesMenores` (regla 7: el servidor
// exige que coincidan exactamente) — la Parte existente ya validaba esto
// pre-validado (`HabitacionOcupacionValidada`, sin `cantidadMenores`); acá
// se valida de verdad con `validarHabitacionesOcupacion`.
function rawHabitacion2Adt1Inf() {
  return [{ id: "h1", acom: "doble", adultos: 2, cantidadMenores: 1, edadesMenores: [1] }];
}
// Ítem CRUDO del carrito tal como lo manda el navegador
// (`SolicitudItemBernalo`, app/tarifario/checkout/actions.ts) — incluye
// `precio`/`moneda` DECLARADOS (lo que el carrito mostraba al usuario):
// `crearCotizacionCarrito` los compara EXACTO contra lo que
// `computarReservaBernalo` recalcula server-side y rechaza la solicitud si
// no coinciden (regla B.10/B.11) — por eso van en `PVP_ESPERADO`/"COP", los
// mismos valores ya verificados a mano en la Parte existente.
function itemCrudoBernaloBloqueo(bloqueoId: number, itemId = "cart-item-bloqueo") {
  return {
    modeloTarifario: "unidad", itemId, paqueteId: PAQ_BLOQUEO, hotelId: HOTEL_ID, hotelNombre: "Hotel Bernalo E2E",
    destino: "CARTAGENA E2E", categoria: "Estandar", alimentacion: "PAM",
    salida: { tipo: "bloqueo", id: bloqueoId },
    habitaciones: rawHabitacion2Adt1Inf(),
    precio: PVP_ESPERADO, moneda: "COP",
  };
}
function itemCrudoBernaloEmpaquetado(empaqId: number, itemId = "cart-item-empaq") {
  return {
    modeloTarifario: "unidad", itemId, paqueteId: PAQ_EMPAQ, hotelId: HOTEL_ID, hotelNombre: "Hotel Bernalo E2E",
    destino: "CARTAGENA E2E", categoria: "Estandar", alimentacion: "PAM",
    salida: { tipo: "empaquetado", id: empaqId },
    habitaciones: rawHabitacion2Adt1Inf(),
    precio: PVP_ESPERADO, moneda: "COP",
  };
}
async function enviarSolicitudCarrito(item: Fila) {
  return crearSolicitudReserva({ items: [item], tours: [], cliente: clienteCheckoutRaw() }) as Promise<
    | { ok: true; cotizacion: { id: number; codigo: string; url: string } }
    | { ok: false; error: string }
  >;
}

describe("Bernalo — carrito E2E (#13/#14): Bloqueo", () => {
  before(() => montar());

  test("1) 2 adultos + 1 infante, 2 cupos libres: convierte y consume EXACTAMENTE 2 sillas (nunca 3)", async () => {
    const id = nuevaCotizacion(itemBernaloBloqueo(BLOQUEO_ID, PVP_ESPERADO));
    const r = await convertir(id, pasajeros3());
    assert.equal(r.ok, true, JSON.stringify(r));
    const numero = (r as { ok: true; numeros: string[] }).numeros[0];

    const sillasBloqueo = bd.filas("sillas").filter((s) => s.bloqueo_id === BLOQUEO_ID);
    const ocupadas = sillasBloqueo.filter((s) => s.numero_contrato === numero);
    assert.equal(ocupadas.length, 2, "el infante NO debe consumir una tercera silla");

    const item = bd.filas("contrato_items").find((it) => it.numero_contrato === numero);
    assert.equal(item?.valor_total, PVP_ESPERADO, "PVP del hotel (línea del contrato)");

    const cxpHotel = bd.filas("cuentas_por_pagar").find((c) => c.numero_contrato === numero && c.tipo_proveedor === "hotel");
    assert.equal(cxpHotel?.valor_total, COSTO_HOTEL, "CxP de hotel = costoHotelTotal (neto tras comisión Bernalo)");

    const cxpAereo = bd.filas("cuentas_por_pagar").find((c) => c.numero_contrato === numero && c.tipo_proveedor === "aereo");
    assert.equal(cxpAereo?.valor_total, TARIFA_SILLA * 2, "CxP aérea = tarifa × pax CON silla (sin fee de infante: fee_infante=0 en este bloqueo)");

    const tramos = bd.filas("contrato_vuelos").filter((t) => t.numero_contrato === numero);
    assert.ok(tramos.length >= 1, "debe registrar al menos el tramo de ida del bloqueo");
  });

  test("2) misma composición, SOLO 1 cupo libre: se RECHAZA, sin sillas asignadas ni filas huérfanas", async () => {
    const id = nuevaCotizacion(itemBernaloBloqueo(BLOQUEO_SIN_CUPOS_ID, PVP_ESPERADO));
    const antesVentas = bd.filas("ventas").length;
    const r = await convertir(id, pasajeros3("Q"));
    assert.equal(r.ok, false, JSON.stringify(r));

    // Ninguna silla del bloqueo quedó asignada a NINGÚN contrato nuevo.
    const sillasBloqueo = bd.filas("sillas").filter((s) => s.bloqueo_id === BLOQUEO_SIN_CUPOS_ID);
    assert.ok(sillasBloqueo.every((s) => s.numero_contrato == null), "ninguna silla debe quedar asignada tras un rechazo");

    // No debe quedar ningún contrato/venta huérfano de este intento.
    assert.equal(bd.filas("ventas").length, antesVentas, "no debe quedar ninguna venta huérfana");
    assert.equal(bd.filas("contrato_items").filter((it) => !bd.filas("ventas").some((v) => v.numero_contrato === it.numero_contrato)).length, 0, "no debe haber contrato_items huérfanos");
    assert.equal(bd.filas("contrato_pasajeros").filter((p) => !bd.filas("ventas").some((v) => v.numero_contrato === p.numero_contrato)).length, 0, "no debe haber contrato_pasajeros huérfanos");
    assert.equal(bd.filas("cuentas_por_pagar").filter((c) => !bd.filas("ventas").some((v) => v.numero_contrato === c.numero_contrato)).length, 0, "no debe haber cuentas_por_pagar huérfanas");
  });

  test("3) un bloqueo con 0 cupos está AUSENTE del descubrimiento (Vista Booking)", async () => {
    const r = await cargarHotelesBernaloDescubiertos({ destinoId: DEST_ID });
    assert.equal(r.ok, true, JSON.stringify(r));
    const hotel = (r as Extract<typeof r, { ok: true }>).hoteles.find((h) => h.hotelId === HOTEL_ID && h.paqueteId === PAQ_BLOQUEO);
    assert.ok(hotel, "el hotel Bernalo debe descubrirse (tiene tarifa publicada completa)");
    const idsSalidas = hotel!.salidas.filter((s) => s.tipo === "bloqueo").map((s) => s.id);
    assert.ok(idsSalidas.includes(BLOQUEO_ID), "el bloqueo CON cupos sí debe anunciarse");
    assert.ok(!idsSalidas.includes(BLOQUEO_SIN_CUPOS_ID), "el bloqueo SIN cupos NUNCA debe anunciarse como salida elegible");
  });
});

describe("Bernalo — carrito E2E (#13/#14): Empaquetado", () => {
  before(() => montar());

  test("4) empaquetado VIGENTE: convierte sin tocar sillas", async () => {
    const id = nuevaCotizacion(itemBernaloEmpaquetado(EMPAQ_VIGENTE_ID, PVP_ESPERADO));
    const r = await convertir(id, pasajeros3("V"));
    assert.equal(r.ok, true, JSON.stringify(r));
    const numero = (r as { ok: true; numeros: string[] }).numeros[0];

    assert.equal(bd.filas("sillas").filter((s) => s.numero_contrato === numero).length, 0, "un Empaquetado NUNCA consume sillas");

    const item = bd.filas("contrato_items").find((it) => it.numero_contrato === numero);
    assert.equal(item?.valor_total, PVP_ESPERADO);

    const cxpHotel = bd.filas("cuentas_por_pagar").find((c) => c.numero_contrato === numero && c.tipo_proveedor === "hotel");
    assert.equal(cxpHotel?.valor_total, COSTO_HOTEL);

    const cxpAereo = bd.filas("cuentas_por_pagar").find((c) => c.numero_contrato === numero && c.tipo_proveedor === "aereo");
    assert.equal(cxpAereo?.valor_total, TARIFA_SILLA * 2, "sin fee de infante configurado en este empaquetado (fee_infante=0)");

    const tramos = bd.filas("contrato_vuelos").filter((t) => t.numero_contrato === numero);
    assert.ok(tramos.length >= 1, "debe registrar el tramo del empaquetado");
  });

  test("5) empaquetado VENCIDO: excluido del descubrimiento y rechazado si se intenta convertir igual", async () => {
    const desc = await cargarHotelesBernaloDescubiertos({ destinoId: DEST_ID });
    assert.equal(desc.ok, true, JSON.stringify(desc));
    const hotel = (desc as Extract<typeof desc, { ok: true }>).hoteles.find((h) => h.hotelId === HOTEL_ID && h.paqueteId === PAQ_EMPAQ);
    const idsSalidas = (hotel?.salidas ?? []).filter((s) => s.tipo === "empaquetado").map((s) => s.id);
    assert.ok(!idsSalidas.includes(EMPAQ_VENCIDO_ID), "un empaquetado vencido no debe anunciarse");

    // Intentar convertir de todas formas: `computarReservaBernalo` reutiliza
    // `empaquetadoVigente` — la salida vencida no pasa el filtro y, como el
    // paquete SÍ tiene salidas configuradas, se bloquea (nunca cotiza como
    // porción terrestre).
    const id = nuevaCotizacion(itemBernaloEmpaquetado(EMPAQ_VENCIDO_ID, PVP_ESPERADO));
    const r = await convertir(id, pasajeros3("W"));
    assert.equal(r.ok, false, JSON.stringify(r));
  });

  test("6) empaquetado con fee_infante configurado: la CxP aérea incluye fee×infantes, sin sillas", async () => {
    const id = nuevaCotizacion(itemBernaloEmpaquetado(EMPAQ_CON_FEE_ID, PVP_ESPERADO));
    const r = await convertir(id, pasajeros3("F"));
    assert.equal(r.ok, true, JSON.stringify(r));
    const numero = (r as { ok: true; numeros: string[] }).numeros[0];

    assert.equal(bd.filas("sillas").filter((s) => s.numero_contrato === numero).length, 0, "un Empaquetado NUNCA consume sillas, aun con fee de infante");

    const cxpAereo = bd.filas("cuentas_por_pagar").find((c) => c.numero_contrato === numero && c.tipo_proveedor === "aereo");
    const esperado = TARIFA_SILLA * 2 + FEE_INFANTE_EMPAQ * 1; // 2 pax con silla + 1 infante × fee
    assert.equal(cxpAereo?.valor_total, esperado, "costoVueloBernalo = costo_neto×paxConSilla + fee_infante×(paxTotal−paxConSilla)");

    const item = bd.filas("contrato_items").find((it) => it.numero_contrato === numero);
    assert.equal(item?.valor_total, PVP_ESPERADO, "el fee de infante es COSTO (CxP), no se traslada al PVP del hotel (mismo criterio que persona)");
  });
});

describe("Bernalo — CADENA REAL (#13/#14): crearSolicitudReserva → convertirCotizacionCarrito — Bloqueo", () => {
  before(() => montar());

  test("cotización → contrato: identidad de salida, PVP, desglose por habitación y CxP consistentes en TODAS las etapas", async () => {
    // Etapa 1 — COTIZACIÓN: carrito público real, sin atajos.
    const solicitud = await enviarSolicitudCarrito(itemCrudoBernaloBloqueo(BLOQUEO_ID));
    assert.equal(solicitud.ok, true, JSON.stringify(solicitud));
    const cotId = (solicitud as { ok: true; cotizacion: { id: number } }).cotizacion.id;

    // La fila de `cotizaciones` la insertó app/tarifario/checkout/actions.ts
    // de verdad (vía el admin client mockeado hacia la MISMA `bd`) — se lee
    // tal cual quedó persistida, nunca lo que la prueba cree que debería ser.
    const filaCotizacion = bd.filas("cotizaciones").find((f) => f.id === cotId);
    assert.ok(filaCotizacion, "la cotización debe quedar persistida de verdad");
    assert.equal(filaCotizacion!.estado, "abierta", "nace abierta (default real de Postgres, nunca estampado por el código)");
    assert.equal(filaCotizacion!.precio_venta, PVP_ESPERADO, "etapa COTIZACIÓN: PVP ya recalculado server-side (computarReservaBernalo), no el precio declarado del carrito");
    assert.equal(filaCotizacion!.moneda, "COP");
    const itemsPayloadCot = (filaCotizacion!.payload as { items: Fila[] }).items;
    assert.equal(itemsPayloadCot.length, 1);
    const itemCot = itemsPayloadCot[0] as { modeloTarifario: string; precio: number; pax: number; salida: { tipo: string; id: number }; habitaciones: { id: string; acom: string; adultos: number; edadesMenores: number[] }[]; ref: string };
    assert.equal(itemCot.modeloTarifario, "unidad");
    assert.equal(itemCot.salida.tipo, "bloqueo", "etapa COTIZACIÓN: identidad de la salida — tipo");
    assert.equal(itemCot.salida.id, BLOQUEO_ID, "etapa COTIZACIÓN: identidad de la salida — mismo bloqueo elegido en el carrito");
    assert.equal(itemCot.precio, PVP_ESPERADO, "etapa COTIZACIÓN: PVP del ítem (igual al total: un solo hotel)");
    assert.equal(itemCot.pax, 3, "etapa COTIZACIÓN: pax re-liquidado (2 adultos + 1 infante)");
    assert.equal(itemCot.habitaciones.length, 1, "etapa COTIZACIÓN: desglose por habitación — 1 habitación");
    assert.deepEqual(
      { acom: itemCot.habitaciones[0].acom, adultos: itemCot.habitaciones[0].adultos, edadesMenores: itemCot.habitaciones[0].edadesMenores },
      { acom: "doble", adultos: 2, edadesMenores: [1] },
      "etapa COTIZACIÓN: desglose por habitación — composición exacta",
    );

    // Etapa 2 — CONVERSIÓN: la MISMA función de siempre, alimentada con el id real.
    const conversion = await convertirCotizacionCarrito(cotId as never, {
      agrupar: "todo", pasajeros: pasajeros3("CR") as never, asesorInterno: "Asesor Cadena Real",
      asignaciones: [[1, 2, 3]], asignacionesTours: [], monedaCobro: "COP", trmCobro: null,
    } as never);
    assert.equal(conversion.ok, true, JSON.stringify(conversion));
    const numero = (conversion as { ok: true; numeros: string[] }).numeros[0];

    // Etapa 3 — CONTRATO: el id de la cotización queda enlazado (nunca "convertida" sin número).
    assert.equal(filaCotizacion!.estado, "convertida", "la MISMA fila de cotizaciones se marca convertida al numerar");
    assert.equal(filaCotizacion!.numero_contrato, numero);

    // Identidad de la salida persiste hasta el tramo de vuelo del contrato.
    const tramos = bd.filas("contrato_vuelos").filter((t) => t.numero_contrato === numero);
    assert.ok(tramos.length >= 1, "debe registrar al menos el tramo de ida del bloqueo");
    assert.equal(tramos[0]?.record, "E2E001", "etapa CONTRATO: identidad de la salida — mismo record del bloqueo elegido en la cotización");

    // PVP: el mismo número de la cotización llega SIN CAMBIOS a la línea del contrato.
    const itemContrato = bd.filas("contrato_items").find((it) => it.numero_contrato === numero);
    assert.equal(itemContrato?.valor_total, PVP_ESPERADO, "etapa CONTRATO: PVP de la línea == PVP cotizado");

    // Desglose por habitación: la MISMA composición cotizada llega intacta a `contrato_alojamiento_bernalo`.
    const habitacionesContrato = bd.filas("contrato_alojamiento_bernalo").filter((h) => h.numero_contrato === numero);
    assert.equal(habitacionesContrato.length, 1, "etapa CONTRATO: 1 fila por habitación física");
    assert.equal(habitacionesContrato[0]?.adultos, 2, "etapa CONTRATO: desglose por habitación — adultos == lo cotizado");
    assert.deepEqual(habitacionesContrato[0]?.edades_menores, [1], "etapa CONTRATO: desglose por habitación — edades de menores == lo cotizado");

    // CxP: hotel (neto Bernalo tras comisión) y aéreo (tarifa × pax con silla, sin fee de infante en este bloqueo).
    const cxpHotel = bd.filas("cuentas_por_pagar").find((c) => c.numero_contrato === numero && c.tipo_proveedor === "hotel");
    assert.equal(cxpHotel?.valor_total, COSTO_HOTEL, "etapa CONTRATO: CxP de hotel == costo neto Bernalo liquidado en la cotización");
    const cxpAereo = bd.filas("cuentas_por_pagar").find((c) => c.numero_contrato === numero && c.tipo_proveedor === "aereo");
    assert.equal(cxpAereo?.valor_total, TARIFA_SILLA * 2, "etapa CONTRATO: CxP aérea == tarifa × pax con silla (2; el infante no consume)");

    // Sillas: exactamente 2 (nunca 3) — el infante no consume silla, igual que en la Parte existente.
    const sillasBloqueo = bd.filas("sillas").filter((s) => s.bloqueo_id === BLOQUEO_ID);
    assert.equal(sillasBloqueo.filter((s) => s.numero_contrato === numero).length, 2);
  });

  test("precio DECLARADO por el carrito distinto del recalculado server-side: se rechaza ANTES de crear cualquier cotización", async () => {
    const antes = bd.filas("cotizaciones").length;
    const item = { ...itemCrudoBernaloBloqueo(BLOQUEO_ID, "cart-item-precio-viejo"), precio: PVP_ESPERADO - 1 };
    const r = await enviarSolicitudCarrito(item);
    assert.equal(r.ok, false, JSON.stringify(r));
    assert.equal(bd.filas("cotizaciones").length, antes, "ningún precio desactualizado puede crear una cotización");
  });
});

describe("Bernalo — CADENA REAL (#13/#14): crearSolicitudReserva → convertirCotizacionCarrito — Empaquetado", () => {
  before(() => montar());

  test("cotización → contrato: identidad de salida, PVP, desglose por habitación y CxP consistentes en TODAS las etapas (sin sillas)", async () => {
    const solicitud = await enviarSolicitudCarrito(itemCrudoBernaloEmpaquetado(EMPAQ_CON_FEE_ID));
    assert.equal(solicitud.ok, true, JSON.stringify(solicitud));
    const cotId = (solicitud as { ok: true; cotizacion: { id: number } }).cotizacion.id;

    const filaCotizacion = bd.filas("cotizaciones").find((f) => f.id === cotId);
    assert.ok(filaCotizacion);
    const itemCot = ((filaCotizacion!.payload as { items: Fila[] }).items[0]) as { salida: { tipo: string; id: number }; precio: number; pax: number; habitaciones: { adultos: number; edadesMenores: number[] }[] };
    assert.equal(itemCot.salida.tipo, "empaquetado", "etapa COTIZACIÓN: identidad de la salida — tipo");
    assert.equal(itemCot.salida.id, EMPAQ_CON_FEE_ID, "etapa COTIZACIÓN: identidad de la salida — mismo empaquetado elegido en el carrito");
    assert.equal(itemCot.precio, PVP_ESPERADO, "etapa COTIZACIÓN: PVP recalculado server-side");
    assert.equal(itemCot.habitaciones.length, 1);
    assert.deepEqual({ adultos: itemCot.habitaciones[0].adultos, edadesMenores: itemCot.habitaciones[0].edadesMenores }, { adultos: 2, edadesMenores: [1] });

    const conversion = await convertirCotizacionCarrito(cotId as never, {
      agrupar: "todo", pasajeros: pasajeros3("CE") as never, asesorInterno: "Asesor Cadena Real",
      asignaciones: [[1, 2, 3]], asignacionesTours: [], monedaCobro: "COP", trmCobro: null,
    } as never);
    assert.equal(conversion.ok, true, JSON.stringify(conversion));
    const numero = (conversion as { ok: true; numeros: string[] }).numeros[0];

    // Un Empaquetado nunca consume sillas, en ninguna etapa.
    assert.equal(bd.filas("sillas").filter((s) => s.numero_contrato === numero).length, 0);

    const itemContrato = bd.filas("contrato_items").find((it) => it.numero_contrato === numero);
    assert.equal(itemContrato?.valor_total, PVP_ESPERADO, "etapa CONTRATO: PVP de la línea == PVP cotizado");

    const habitacionesContrato = bd.filas("contrato_alojamiento_bernalo").filter((h) => h.numero_contrato === numero);
    assert.equal(habitacionesContrato.length, 1);
    assert.equal(habitacionesContrato[0]?.adultos, 2);
    assert.deepEqual(habitacionesContrato[0]?.edades_menores, [1]);

    const cxpHotel = bd.filas("cuentas_por_pagar").find((c) => c.numero_contrato === numero && c.tipo_proveedor === "hotel");
    assert.equal(cxpHotel?.valor_total, COSTO_HOTEL);
    // Este empaquetado SÍ tiene fee_infante configurado (EMPAQ_CON_FEE_ID): la CxP aérea debe cargarlo, igual que en la Parte existente (escena 6).
    const cxpAereo = bd.filas("cuentas_por_pagar").find((c) => c.numero_contrato === numero && c.tipo_proveedor === "aereo");
    assert.equal(cxpAereo?.valor_total, TARIFA_SILLA * 2 + FEE_INFANTE_EMPAQ * 1, "etapa CONTRATO: CxP aérea == tarifa × pax con silla + fee_infante × infantes");
  });
});
