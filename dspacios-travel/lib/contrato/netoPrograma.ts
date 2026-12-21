// #461 — NETO de un contrato de PROGRAMA repartido por clase de pasajero (grupo de tarifa de adulto, niño, noches adicionales) a partir de lo que de verdad quedó GUARDADO.
// Lógica PURA y solo de presentación: no recalcula ni reescribe nada guardado.
//
// En NETO el comprador B2B paga PVP − comisión B2B. La comisión es `base comisionable × % del proveedor × participación` y la base solo existe para la parte comisionable de
// cada línea (tarifa − % / tarifa − monto fijo / tarifa completa). Repartir el NETO en proporción al PVP NO refleja eso (un monto fijo no comisionable pesa distinto en cada
// tarifa; un niño o unas noches pueden tener otra base). Aquí cada clase recibe la parte de la comisión guardada que le corresponde por SU base comisionable, y solo se
// acepta ese reparto si se DEMUESTRA contra lo guardado:
//   · la base reconstruida con la regla del programa (misma `calcularNetoPrograma` que la reserva, redondeo por unidad igual que `baseComisionableProveedor`) suma EXACTAMENTE
//     `aliados_b2b.base_comision`;
//   · base × % efectivo reproduce `ventas.comision_b2b` (dentro del redondeo de una unidad de moneda).
// Si no se puede demostrar (regla cambiada después, hotel de otro proveedor, monto fijo por noche que nunca se guardó, contrato histórico) devuelve null y el documento NO
// muestra tarifas por persona NETO: solo el total exigible, que es exacto por construcción.
import { calcularNetoPrograma, type ModoBaseComisionable } from "../calc/programaPrecio.ts";
import { repartirProporcional } from "../cotizacion/tarifaPaquete.ts";

export type ReglaNeto = { modo: ModoBaseComisionable; valor: number };

/** Lo guardado al reservar (aliados_b2b, ventas y la regla del programa), en centavos / fracción. */
export type EvidenciaNetoPrograma = {
  /** `aliados_b2b.base_comision` en centavos. */
  baseCentavos: number;
  /** `ventas.comision_b2b` (la comisión descontada del PVP) en centavos. */
  comisionCentavos: number;
  /** `aliados_b2b.comision_servicios` en centavos: participación del aliado en la ganancia de los servicios (aparte de la comisión del programa). Ausente/0 = sin servicios. */
  comisionServiciosCentavos?: number;
  /** `aliados_b2b.comision_servicios_infante` en centavos (corrección Codex, dic-2026): parte de `comisionServiciosCentavos` que corresponde SOLO al infante, calculada al reservar sobre
   * SU PROPIA ganancia de servicios (nunca por proporción de venta con los que pagan, que da un número distinto cuando la tarifa de servicio del infante no es igual). Ausente/null =
   * sin evidencia separable guardada: si el infante participó en ganancia de servicios, el documento NO reparte nada inventado. 0 = el infante no participa (tarifa de infante $0 o sin
   * servicio con tarifa de infante propia): no hace falta evidencia para saber que su parte es $0. */
  comisionServiciosInfanteCentavos?: number | null;
  /** `programa_pct_proveedor/100 × programa_pct_participacion` como fracción (0,05 = 5 %). */
  pctEfectivo: number;
  /** Evidencia CONGELADA al reservar/cotizar (ronda 16b): base comisionable (centavos) de cada línea de pasajeros, identificada por su tarifa guardada. Con ella el reparto no depende de la regla de hoy ni del fee. */
  clases?: { tipo: "adulto" | "nino"; tarifaCentavos: number; personas: number; baseCentavos: number }[];
  /** Base comisionable de las noches adicionales por clase (centavos), congelada; null = sin noches o no definida. */
  nochesBase?: { adulto: number; nino: number } | null;
  /** Regla del programa. Solo es evidencia con «Precio de venta del proveedor» (la tarifa guardada de cada línea ES la tarifa del proveedor); en las modalidades históricas es null. */
  regla: ReglaNeto | null;
};

/** Base comisionable de UNA unidad (persona o habitación) en centavos, con el redondeo por unidad de la reserva. */
export function baseUnidadCentavos(tarifa: number, regla: ReglaNeto): number {
  if (!(Number(tarifa) > 0)) return 0;
  return Math.round(calcularNetoPrograma({ tarifa: Number(tarifa), modo: regla.modo, valor: regla.valor, pctComision: 0 }).baseComisionable * 100);
}

export type ClaseParaNeto = {
  clave: string;
  /** PVP exacto de la clase en centavos. */
  pvpCentavos: number;
  /** Base comisionable de la clase en centavos SI las noches no cuentan; `conNoches` la trae incluyendo la base de sus noches adicionales (null = esas noches no tienen base definida). */
  baseCentavos: number;
  baseConNochesCentavos: number | null;
};

const UNIDAD = 100; // una unidad de moneda en centavos: tolerancia de redondeo de la comisión guardada

/**
 * Parte de la comisión guardada que corresponde a cada clase, o null si no se demuestra contra lo guardado.
 * `nochesCuentan`: si las noches adicionales (con su base) forman parte de la base guardada; se prueba con y sin ellas y se acepta solo la hipótesis que cuadra EXACTO.
 */
export function comisionPorClase(clases: readonly ClaseParaNeto[], ev: EvidenciaNetoPrograma | null): Map<string, number> | null {
  if (!ev || !Number.isSafeInteger(ev.comisionCentavos) || ev.comisionCentavos < 0) return null;
  const todasCero = () => new Map(clases.map((c) => [c.clave, 0] as const));
  // Comisión guardada 0 (0 % explícito del proveedor o participación 0): el NETO es el PVP; no hay nada que repartir ni que demostrar.
  if (ev.comisionCentavos === 0) return todasCero();
  if (!(ev.regla || (ev.clases?.length ?? 0) > 0) || !Number.isSafeInteger(ev.baseCentavos) || ev.baseCentavos <= 0 || !(ev.pctEfectivo > 0)) return null;

  const sin = clases.reduce((s, c) => s + c.baseCentavos, 0);
  const conTodas = clases.every((c) => c.baseConNochesCentavos != null) ? clases.reduce((s, c) => s + (c.baseConNochesCentavos as number), 0) : null;
  let bases: number[] | null = null;
  if (sin === ev.baseCentavos) bases = clases.map((c) => c.baseCentavos);
  else if (conTodas === ev.baseCentavos) bases = clases.map((c) => c.baseConNochesCentavos as number);
  if (!bases) return null;
  if (Math.abs(Math.round(ev.baseCentavos * ev.pctEfectivo) - ev.comisionCentavos) > UNIDAD) return null;

  const partes = repartirProporcional(ev.comisionCentavos, bases);
  if (partes.reduce((s, p) => s + p, 0) !== ev.comisionCentavos) return null;
  // Una clase no puede quedar con una comisión mayor que su propio PVP.
  if (clases.some((c, i) => partes[i] > c.pvpCentavos)) return null;
  return new Map(clases.map((c, i) => [c.clave, partes[i]] as const));
}
