// PR #409 — Vista previa de SOLO LECTURA de un programa por hotel y vigencia.
//
// Módulo PURO (sin Supabase ni UI). Recibe el catálogo (guardado o borrador) y una selección, y devuelve el cálculo con
// sus pasos usando EXACTAMENTE el motor de la reserva (`liquidarSeleccion`) y la fórmula compartida
// (`pvpProgramaDesglose`): la vista previa y el contrato no pueden diferir porque son la misma cuenta.
// Calcular no crea cotización, contrato, CxP ni publicación: aquí no hay escritura posible.
//
// Los netos del proveedor (y los pasos que parten de ellos) solo salen con `verNetos`; sin él, la salida lleva únicamente PVP.
import { pvpProgramaDesglose, type DesglosePvp } from "../calc/programaPrecio.ts";
import {
  desgloseNocheUnidad,
  fechaLegible,
  itinerarioConNochesExtra,
  validarOcupacionHotel,
  type BaseHotelFila,
  type ClaveTarifa,
  type DiaConFecha,
  type DiaItinerario,
  type HotelEstancia,
  type ModalidadServicios,
  type NocheTarifaFila,
  type UnidadCobro,
} from "./estanciaHotel88.ts";
import { desgloseConciliado, type DesgloseConciliado } from "./desgloseConciliado461.ts";
import { lineaAsistenciaDiaria } from "./serviciosAdicionales461.ts";
import {
  baseComisionableProveedor,
  coberturaDiariaAsistencia,
  diasAsistencia,
  liquidarSeleccion,
  montoNoComisionablePrograma,
  opcionesPvp,
  resolverBaseHotel,
  salidaPrecioDesdeBase,
  tarifasNocheConPvp,
  type ProgramaPrecioCabecera,
  type SeleccionEstancia,
} from "./precioReserva57.ts";

export type EntradaVistaPrevia = {
  programa: ProgramaPrecioCabecera;
  /** Noches de la estancia incluida (días − 1). */
  nochesIncluidas: number;
  hotel: HotelEstancia;
  base: readonly BaseHotelFila[];
  noches: readonly NocheTarifaFila[];
  seleccion: SeleccionEstancia;
  itinerario?: readonly DiaItinerario[];
  /** Quien puede ver netos del proveedor (personal autorizado). Sin esto la salida no lleva ningún neto. */
  verNetos: boolean;
  /** #461: si la asistencia por día NO se suma porque la configuración guardada ya la cubre (incluida en el precio base, o una asistencia obligatoria). */
  asistenciaCubiertaPor?: "incluida_en_base" | "otra_asistencia" | null;
};

export type LineaPrevia = {
  acomodacion: string;
  /** Habitaciones (base) o unidades cobradas (noche). */
  cantidad: number;
  unidad: UnidadCobro | "persona_base";
  pvpUnit: number;
  incluidoEnHabitacion?: boolean;
  /** Pasos de la fórmula (solo con `verNetos`). */
  desglose?: DesglosePvp;
};

export type NochePrevia = {
  fecha: string;
  vigenciaDesde: string;
  vigenciaHasta: string;
  unidad: UnidadCobro;
  lineas: LineaPrevia[];
  /** PVP de la noche, ya redondeado por separado (se suma después). */
  pvp: number;
};

export type VistaPrevia =
  | {
      ok: true;
      moneda: string;
      vigenciaBase: { desde: string; hasta: string; modalidad: ModalidadServicios };
      parametros: { mk: number; fee: number; asistenciaDia: number; redondeo: string };
      base: { lineas: LineaPrevia[]; ninos: LineaPrevia | null; pax: number; total: number };
      noches: NochePrevia[];
      totalNoches: number;
      total: number;
      /** `venta` y `cubiertaPor` solo con «Precio de venta del proveedor»: la asistencia por día es una línea aparte (costo, venta con MK y fee); `total` es su costo. */
      asistencia: { total: number; dias: number | null; pax: number; venta?: number; cubiertaPor?: "incluida_en_base" | "otra_asistencia" | null };
      /** #461: solo con «Precio de venta del proveedor» y `verNetos`: precio del proveedor, fee, asistencia y total conciliados. */
      desglose?: DesgloseConciliado;
      itinerario: { dias: DiaConFecha[]; recogida: string | null } | null;
      /** Solo con `verNetos`. */
      netos?: { costoNeto: number; costoNetoNoches: number; costoAsistencia: number };
      /** #461 (365): solo con «Precio de venta del proveedor» (y `verNetos`): lo que el motor de la reserva deduce del precio ingresado. `baseComisionable` null = sin base verificable. */
      proveedor?: { precioVenta: number; baseComisionable: number | null; noComisionable: number | null; comisionProveedor: number | null; aPagar: number; pctComision: number | null };
    }
  | { ok: false; causa: string };

const PCT = (x: number) => Math.round((Number(x) || 0) * 10000) / 100;

export function calcularVistaPrevia(e: EntradaVistaPrevia): VistaPrevia {
  const { programa, hotel, seleccion: sel } = e;
  const nNinos = Math.max(0, Math.trunc(Number(sel.ninos) || 0));
  const nInfantes = Math.max(0, Math.trunc(Number(sel.infantes) || 0));
  const ocupacion = validarOcupacionHotel(hotel, sel.habitaciones, nNinos, nInfantes);
  if (ocupacion) return { ok: false, causa: ocupacion };

  const baseHotel = e.base.filter((b) => b.hotelId === hotel.id);
  const vig = resolverBaseHotel(baseHotel, sel.modalidad, sel.fechaEntrada, hotel.nombre);
  if (!vig.ok) return { ok: false, causa: vig.error };
  if (vig.fila.bajoSolicitud) return { ok: false, causa: "Este precio es «a solicitud»: consúltalo con el proveedor." };

  const liq = liquidarSeleccion({
    programa,
    fuente: { modo: "salida", salida: salidaPrecioDesdeBase(vig.fila) },
    habitaciones: sel.habitaciones,
    ninos: nNinos,
    infantes: nInfantes,
    estancia: {
      hotel,
      tarifasNoche: tarifasNocheConPvp(programa, e.noches.filter((n) => n.hotelId === hotel.id), hotel.proveedorId),
      fechaEntrada: sel.fechaEntrada,
      nochesIncluidas: e.nochesIncluidas,
      nochesAdicionales: sel.nochesAdicionales,
    },
  });
  if (!liq.ok) return { ok: false, causa: liq.error };

  const optBase = opcionesPvp(programa, diasAsistencia(programa, null));
  const esPvpProveedor = programa.modo_precio_matriz === "pvp_proveedor";
  // Con «Precio de venta del proveedor» el precio NO se arma con markup/fee/asistencia: no hay fórmula de PVP que mostrar.
  const conPasos = (neto: number | null | undefined, hacer: (n: number) => DesglosePvp) => (e.verNetos && !esPvpProveedor && neto != null ? hacer(neto) : undefined);

  const lineasBase: LineaPrevia[] = liq.lineas.map((l) => ({
    acomodacion: l.acomodacion,
    cantidad: l.habitaciones,
    unidad: "persona_base",
    pvpUnit: l.pvpUnit,
    desglose: conPasos(l.netoUnit, (n) => pvpProgramaDesglose(n, optBase)),
  }));
  const ninos: LineaPrevia | null = liq.nino
    ? { acomodacion: "nino", cantidad: liq.nino.cantidad, unidad: "persona_base", pvpUnit: liq.nino.pvpUnit, desglose: conPasos(liq.nino.netoUnit, (n) => pvpProgramaDesglose(n, optBase)) }
    : null;

  const optNoche = opcionesPvp(programa, 1);
  const noches: NochePrevia[] = (liq.estancia?.noches ?? []).map((n) => ({
    fecha: n.fecha,
    vigenciaDesde: n.vigenciaDesde,
    vigenciaHasta: n.vigenciaHasta,
    unidad: n.unidad,
    pvp: n.pvpCentavos / 100,
    lineas: n.lineas.map((l) => ({
      acomodacion: l.acomodacion,
      cantidad: l.cantidad,
      unidad: l.unidad,
      pvpUnit: l.pvpUnit,
      ...(l.incluidoEnHabitacion ? { incluidoEnHabitacion: true } : {}),
      desglose: conPasos(l.netoUnit, (neto) => desgloseNocheUnidad(neto, n.unidad, l.acomodacion as ClaveTarifa, optNoche)),
    })),
  }));

  // #461 — asistencia por día con «Precio de venta del proveedor»: línea de servicio aparte (misma función que la reserva), salvo que ya esté cubierta.
  let lineaDiaria: ReturnType<typeof lineaAsistenciaDiaria> & { ok: true } | null = null;
  const valorDia = Number(programa.asistencia_medica_dia) || 0;
  if (esPvpProveedor && valorDia > 0 && !e.asistenciaCubiertaPor) {
    const cob = coberturaDiariaAsistencia(liq);
    // Regla del dueño (dic-2026): la asistencia diaria también cubre y cobra al infante — esta vista previa (antes de comprar) debe reflejar lo mismo que calculará la reserva real.
    const d = lineaAsistenciaDiaria({ programa, pax: cob.pax, dias: cob.dias, infantes: nInfantes, proveedorId: programa.proveedor_asistencia_id ?? null });
    if (!d.ok) return { ok: false, causa: d.error };
    lineaDiaria = d;
  }
  const ventaAsistencia = lineaDiaria?.linea?.pvp ?? 0;
  const cobDiaria = coberturaDiariaAsistencia(liq);

  const itinerario = e.itinerario?.length
    ? (() => {
        const dias = itinerarioConNochesExtra(e.itinerario, sel.nochesAdicionales, sel.fechaEntrada, hotel.nombre, programa.dias);
        return dias ? { dias, recogida: [...dias].reverse().find((d) => d.tipo_tramo !== "traslado_posterior")?.fecha ?? null } : null;
      })()
    : null;

  return {
    ok: true,
    moneda: programa.moneda,
    vigenciaBase: { desde: vig.fila.desde, hasta: vig.fila.hasta, modalidad: vig.fila.modalidad },
    parametros: {
      mk: PCT(programa.pct_mk),
      fee: PCT(programa.pct_fee_tarjeta),
      asistenciaDia: Number(programa.asistencia_medica_dia) || 0,
      redondeo: String(programa.moneda).toUpperCase() === "USD" ? "hacia arriba al dólar entero" : "hacia arriba al millar",
    },
    base: { lineas: lineasBase, ninos, pax: liq.totalPax, total: liq.precioBase },
    noches,
    totalNoches: liq.estancia?.precioNoches ?? 0,
    total: Math.round((liq.precioVenta + ventaAsistencia) * 100) / 100,
    asistencia: esPvpProveedor && valorDia > 0
      ? { total: lineaDiaria?.linea?.costo ?? 0, dias: cobDiaria.dias, pax: cobDiaria.pax, venta: ventaAsistencia, cubiertaPor: e.asistenciaCubiertaPor ?? null }
      : { total: liq.costoAsistencia, dias: liq.diasAsistencia, pax: liq.totalPax - nInfantes },
    ...(e.verNetos && esPvpProveedor && liq.tarifaProveedorBase != null && liq.estancia?.tarifaProveedorNoches !== null
      ? { desglose: desgloseConciliado({
          moneda: programa.moneda, pctMk: Number(programa.pct_mk) || 0, pctFee: Number(programa.pct_fee_tarjeta) || 0,
          tarifaProveedor: liq.tarifaProveedorBase + (liq.estancia?.tarifaProveedorNoches ?? 0), precioBase: liq.precioVenta,
          asistencia: lineaDiaria?.linea ? { costo: lineaDiaria.linea.costo, pvp: lineaDiaria.linea.pvp } : null,
        }) }
      : {}),
    itinerario,
    ...(e.verNetos ? { netos: { costoNeto: liq.costoNeto, costoNetoNoches: liq.estancia?.costoNetoNoches ?? 0, costoAsistencia: liq.costoAsistencia } } : {}),
    ...(e.verNetos && esPvpProveedor
      ? (() => {
          const base = baseComisionableProveedor(liq);
          const pct = programa.regla_comisionable_pct_comision != null ? Number(programa.regla_comisionable_pct_comision) : null;
          return { proveedor: { precioVenta: liq.precioVenta, baseComisionable: base, noComisionable: montoNoComisionablePrograma(liq), comisionProveedor: base == null || pct == null ? null : Math.round(base * pct) / 100, aPagar: liq.costoNeto, pctComision: pct } };
        })()
      : {}),
  };
}

/** Texto corto de una vigencia, para etiquetas. */
export const etiquetaVigencia = (v: { desde: string; hasta: string }) => `${fechaLegible(v.desde)}–${fechaLegible(v.hasta)}`;
