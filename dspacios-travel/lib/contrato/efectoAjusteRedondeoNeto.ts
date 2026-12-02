// (ronda dic-2026, 3ª vuelta, instrucción del dueño) — el efecto NETO del ajuste de redondeo (#120) se calcula
// con la MISMA liquidación B2B del flujo (`planComisionReserva`, la función que ya recalcula
// `registrar_comision_b2b_reserva`), nunca una razón NETO/PVP aproximada: se liquida el PVP de la habitación
// SIN el ajuste y CON él (misma BNC, mismo % de comisión, misma modalidad neta/comisionable) y el efecto es la
// DIFERENCIA entre ambos exigibles. Como `planComisionReserva` redondea la comisión de forma independiente en
// cada liquidación (`Math.round`), el efecto puede ser asimétrico entre un ajuste positivo y uno negativo del
// mismo tamaño (ej. BNC 101, comisión 20 %: +USD 2 de ajuste traslada +USD 2 al exigible, pero −USD 2 traslada
// solo −USD 1 — cada lado redondea su propia comisión). Esa asimetría es correcta: es la MISMA regla de
// redondeo que ya usa el resto del flujo, no un defecto de este cálculo.
//
// (ronda dic-2026, 4ª vuelta): "la misma liquidación" también cubre el recobro (#14-A) cuando la venta lo
// tiene congelado — nunca solo `planComisionReserva`. Se reutiliza `acuerdoComision` (#97, la MISMA fórmula
// de `acuerdosPorContrato`/`liquidarPlanB2B`). Con participación del aliado > 0 el recobro sale de la base (el
// aliado no paga comisión sobre él) y, al ser un monto fijo, su efecto neto en la venta es CONSTANTE frente al
// PVP — se cancela al restar `exigible(pvpConAjuste) − exigible(pvpSinAjuste)`, así que el ajuste no cambia
// por tener recobro. Sin participación (0, el recobro queda íntegro para la empresa) el recobro SÍ entra a la
// base comisionable y por tanto SÍ puede mover el redondeo de la comisión — se liquida con la misma fórmula,
// nunca se ignora.
//
// (ronda dic-2026, 5ª vuelta, instrucción del dueño) — corrección: el `pvp` que llega aquí (suma de
// `adultos × tarifa_adulto` de las filas guardadas) YA INCLUYE el recobro cuando la venta lo tiene (#14-A: va
// DENTRO de la tarifa de adulto, nunca aparte — ver lib/cotizacion/recobroCarrito.ts). `acuerdoComision`
// espera su `total` como PVP + recobro ya sumados — por eso aquí `total = pvp` directamente, NUNCA
// `pvp + recobroTotal` (eso lo contaba dos veces: una porque ya viene dentro de `pvp`, otra porque se volvía a
// sumar). Es la MISMA liquidación del carrito, contando el recobro una sola vez.
import { planComisionReserva, type ModoCompra, type ReglaOrdinaria } from "@/lib/reservar/comisionReserva";
import { acuerdoComision } from "@/lib/cotizacion/acuerdoComision";

export type RecobroTerminosNeto = {
  /** Recobro TOTAL congelado de la venta (`ventas.recobro_total` o el del carrito completo). */
  total: number;
  /** Importe final YA RESUELTO en servidor que le corresponde al aliado (`ventas.recobro_aliado` / `RecobroPlan.participacion`) — nunca un %. 0 = el recobro queda íntegro para la empresa. */
  participacion: number;
};

export type TerminosLiquidacionNeto = {
  /** BNC (`ventas.impuesto`): se resta del PVP antes de aplicar el % de comisión — nunca es comisionable. */
  impuesto: number;
  /** % de comisión del aliado (decimal, ej. 0.20 = 20 %). */
  pct: number;
  /** Modalidad de la venta: "neta" descuenta la comisión del exigible; "comisionable" no descuenta nada (el
   * exigible es el PVP tal cual) — igual que en el resto del flujo. null = no se puede liquidar (ventas
   * internas/sin B2B): el llamador debe caer a la razón NETO/PVP aproximada en ese caso. */
  modoCompra: ModoCompra | null;
  /** #14-A: recobro congelado de la venta (ausente o total ≤ 0 = sin recobro, la liquidación de siempre). */
  recobro?: RecobroTerminosNeto | null;
  /** Moneda de la venta: decide el redondeo de la comisión ORDINARIA (USD al centavo, el resto al peso — ver
   * `redondearComisionOrdinaria`). Ausente = COP (comportamiento histórico, sin cambio). */
  moneda?: string | null;
  /** "historica" solo para RELEER una venta ya sellada antes de esta ronda. Ausente = "actual". */
  regla?: ReglaOrdinaria;
};

/** La MISMA liquidación que produjo el exigible real de la venta, aplicada a un PVP hipotético (con o sin el
 * ajuste) — nunca una fórmula aparte para el ajuste. */
function liquidarExigibleCongelado(pvp: number, terminos: TerminosLiquidacionNeto): { ok: true; exigible: number } | { ok: false; error: string } {
  const recobroTotal = Math.max(terminos.recobro?.total ?? 0, 0);
  if (!(recobroTotal > 0)) {
    const r = planComisionReserva({ modoCompra: terminos.modoCompra, precioVenta: pvp, impuesto: terminos.impuesto, pct: terminos.pct, moneda: terminos.moneda, regla: terminos.regla });
    if (!r.ok) return r;
    return { ok: true, exigible: r.plan.precioFinal };
  }
  if (terminos.modoCompra == null) return { ok: true, exigible: pvp };
  // Misma fórmula que `acuerdosPorContrato`/`liquidarPlanB2B` (#14-A): el recobro sale de la base SOLO si el
  // aliado recibe algo de él (participación > 0); en NETO el exigible es `pvp` (que ya trae el recobro dentro)
  // menos lo que se lleva el aliado (comisión ordinaria + participación); en comisionable, el comprador paga
  // `pvp` tal cual — el recobro cuenta UNA sola vez en los dos casos.
  const a = acuerdoComision({ total: pvp, bnc: terminos.impuesto, recobroTotal, participacion: terminos.recobro?.participacion ?? 0, pct: terminos.pct, moneda: terminos.moneda, regla: terminos.regla });
  const exigible = terminos.modoCompra === "neta" ? Math.max(pvp - a.totalAliado, 0) : pvp;
  return { ok: true, exigible };
}

/**
 * Efecto NETO del ajuste: `liquidar(pvpSinAjuste + ajusteCrudo) − liquidar(pvpSinAjuste)`, ambos con la MISMA
 * liquidación B2B real (incluido el recobro, si la venta lo tiene). `exigibleSinAjuste` también se devuelve —
 * es el objetivo "limpio" (sin el ajuste) que debe recibir `valoresNetosDocumento` para que la tarifa por
 * adulto nunca lo incluya.
 */
export function efectoAjusteRedondeoNeto(
  pvpSinAjuste: number,
  ajusteCrudo: number,
  terminos: TerminosLiquidacionNeto,
): { ok: true; efecto: number; exigibleSinAjuste: number } | { ok: false; error: string } {
  const rSin = liquidarExigibleCongelado(pvpSinAjuste, terminos);
  if (!rSin.ok) return rSin;
  const rCon = liquidarExigibleCongelado(pvpSinAjuste + ajusteCrudo, terminos);
  if (!rCon.ok) return rCon;
  return { ok: true, efecto: rCon.exigible - rSin.exigible, exigibleSinAjuste: rSin.exigible };
}

export type { ModoCompra };
