// Comisión B2B propia de Programas — independiente de la comisión general del
// aliado (`aliados.pct_comision`, usada por `planComisionReserva`/
// `registrar_comision_b2b_reserva` para tarifario/paquetes, que NO se toca).
//
// Fórmula (pedida por el dueño):
//   comisionB2B = baseComisionable × (pctProveedor / 100) × pctParticipacion
//
// `baseComisionable` es la base del PROVEEDOR (`baseComisionableProveedor(liq)`
// en `reservarProgramaInterno`: tarifa del proveedor menos su impuesto no
// comisionable), NUNCA el PVP con markup. Si no hay evidencia de esa base llega
// `null` (no 0): con % de proveedor y participación > 0 la reserva se bloquea
// (`calcularComisionProgramaVigente`, #461) en vez de aprobar una comisión de $0.
//
// `pctProveedor` = `programas.regla_comisionable_pct_comision` (escala 0-100,
// "lo que el proveedor paga a D'spacios" — ya existe, se reutiliza tal cual).
// `pctParticipacion` = `programas.pct_participacion_b2b` (escala 0-1, nuevo,
// default 0.5 — "cuánto de esa comisión le corresponde al aliado B2B").
//
// El redondeo final usa `redondearComisionOrdinaria` (mismo criterio que
// cualquier otra comisión ordinaria del proyecto: USD al centavo, el resto al
// peso/unidad entera) para no introducir una tercera regla de redondeo.
import { redondearComisionOrdinaria } from "@/lib/reservar/comisionReserva";

export function calcularComisionB2BPrograma(
  base: number,
  pctProveedor: number,
  pctParticipacion: number,
  moneda: string | null | undefined,
): number {
  const b = Number(base) || 0;
  const pp = Math.max(0, Number(pctProveedor) || 0) / 100;
  const part = Math.max(0, Number(pctParticipacion) || 0);
  return redondearComisionOrdinaria(b * pp * part, moneda);
}

/** Suma a la comisión del programa la participación del aliado en la ganancia de los servicios adicionales (otra base, otro cálculo): `importe` pasa a ser el TOTAL. */
export function conParticipacionServicios<T extends ComisionProgramaB2B>(c: T, servicios: { ganancia: number; participacion: number; pct: number }, moneda: string | null | undefined): T {
  const factor = String(moneda ?? "").toUpperCase() === "USD" ? 100 : 1;
  const total = Math.round((c.importe + servicios.participacion) * factor) / factor;
  return { ...c, importePrograma: c.importe, importeServicios: servicios.participacion, gananciaServicios: servicios.ganancia, pctParticipacionServicios: servicios.pct, importe: total };
}

/** Igualdad en la unidad menor de la moneda (centavos) — mismo criterio que `precioCoincide` (lib/programas/precioReserva57.ts). */
export function comisionProgramaCoincide(confirmado: unknown, calculado: number): boolean {
  const c = Number(confirmado);
  if (confirmado == null || !Number.isFinite(c) || !Number.isFinite(calculado)) return false;
  return Math.round(c * 100) === Math.round(calculado * 100);
}

export type ComisionProgramaB2B = {
  pctProveedor: number;
  pctParticipacion: number;
  /** TOTAL que se le debe al aliado: comisión del programa + participación en la ganancia de los servicios adicionales (lo que confirma, descuenta en NETO y deja pendiente en PVP). */
  importe: number;
  /** Componentes con SUS DOS bases distintas (solo cuando hay servicios): base comisionable del proveedor × % × participación, y ganancia de los servicios × participación del aliado. */
  importePrograma?: number;
  importeServicios?: number;
  gananciaServicios?: number;
  pctParticipacionServicios?: number;
  /**
   * No null cuando `pctProveedorPrograma` llegó sin configurar: distingue del
   * 0% EXPLÍCITO (el proveedor ya dio tarifa neta — comisión $0, sin aviso) de
   * la excepción de matriz (comisión $0 de respaldo, CON aviso para personal
   * interno — nunca se le muestra al aliado).
   */
  avisoInterno: string | null;
};

export const AVISO_PROVEEDOR_SIN_CONFIGURAR = "Configura la comisión del proveedor para este programa.";

/**
 * % del proveedor configurado y > 0, pero la selección no tiene base comisionable
 * verificable (falta la tarifa del proveedor de alguna habitación, la regla comisionable
 * está inactiva o es una matriz de neto). Nunca se infiere del PVP con markup ni se
 * aprueba en $0: se exige completar la tarifa o declarar 0% explícito.
 */
export const AVISO_BASE_COMISIONABLE_FALTANTE =
  "No hay una base comisionable verificable del proveedor para esta selección (falta la tarifa del proveedor de alguna habitación). La comisión no se calcula sobre el precio de venta: carga la tarifa del proveedor o configura 0% si el proveedor no paga comisión.";

/**
 * Lo que el servidor recalcularía HOY — para la vista previa (`terminosB2BPrograma`)
 * y para comparar contra lo confirmado. Mismo criterio de 3 estados que la RPC
 * `programa_crear_venta_b2b_atomica` (355): `pctProveedorPrograma` puede llegar
 * explícitamente en 0 (el proveedor ya dio tarifa neta — válido, sin aviso) o en
 * `null` (nunca se configuró). Si es `null` y el programa es de matriz
 * (`modoPrecio === "categoria"`, el único modo que no pasa por el formulario
 * donde esto se configura — migración 151), se permite con comisión $0 de
 * respaldo y el mismo aviso para personal interno; si NO es de matriz, se exige
 * configurar antes de continuar (`bloqueado: true`, importe NO es confiable).
 */
export function calcularComisionProgramaVigente(args: {
  /** `null` = SIN evidencia de base (distinto de una base 0 calculada): con % del proveedor > 0 bloquea; con 0% explícito no importa. */
  base: number | null;
  pctProveedorPrograma: number | null | undefined;
  pctParticipacionPrograma: number | null | undefined;
  moneda: string | null | undefined;
  modoPrecio: string | null | undefined;
}): ComisionProgramaB2B & { bloqueado: boolean; motivoBloqueo: "sin_porcentaje" | "sin_base" | null } {
  const pctParticipacion = args.pctParticipacionPrograma == null ? 0.5 : Number(args.pctParticipacionPrograma) || 0;
  if (args.pctProveedorPrograma == null) {
    if (args.modoPrecio === "categoria") {
      return { pctProveedor: 0, pctParticipacion, importe: 0, avisoInterno: AVISO_PROVEEDOR_SIN_CONFIGURAR, bloqueado: false, motivoBloqueo: null };
    }
    return { pctProveedor: 0, pctParticipacion, importe: 0, avisoInterno: AVISO_PROVEEDOR_SIN_CONFIGURAR, bloqueado: true, motivoBloqueo: "sin_porcentaje" };
  }
  const pctProveedor = Number(args.pctProveedorPrograma) || 0;
  if (args.base == null && pctProveedor > 0 && pctParticipacion > 0) {
    return { pctProveedor, pctParticipacion, importe: 0, avisoInterno: AVISO_BASE_COMISIONABLE_FALTANTE, bloqueado: true, motivoBloqueo: "sin_base" };
  }
  return {
    pctProveedor,
    pctParticipacion,
    importe: calcularComisionB2BPrograma(args.base ?? 0, pctProveedor, pctParticipacion, args.moneda),
    avisoInterno: null,
    bloqueado: false,
    motivoBloqueo: null,
  };
}

/**
 * Lo que el aliado confirmó haber visto (snapshot enviado por el formulario).
 * `moneda` es parte de los términos confirmados, no solo un dato de contexto:
 * si el programa cambia de moneda entre la vista previa y el envío, un
 * importe que coincide numéricamente (ej. "COP 50" → "USD 50") NO es el mismo
 * término — sin este campo, esa comparación no se puede hacer nunca, ni aquí
 * ni en la RPC (que recibe este valor como `p_moneda_confirmada`).
 */
export type ComisionProgramaConfirmada = { importe: number; pctProveedor: number; pctParticipacion: number; moneda: string };

/**
 * `monedaAnterior` es la moneda en la que el aliado confirmó `anterior` — puede diferir de
 * `moneda` (la vigente, la de `nuevo`): un cambio de moneda del programa (ej. COP → USD) con
 * un importe que coincide numéricamente ("COP 50" → "USD 50") es un término DISTINTO, así que
 * cada importe se muestra siempre con SU PROPIA moneda, nunca asumiendo que son la misma.
 */
export type CambioComisionPrograma = { anterior: number | null; monedaAnterior: string | null; nuevo: number; moneda: string };

/** Comparación de moneda insensible a mayúsculas — mismo criterio que el resto del proyecto (`moneda.toUpperCase() === "USD"`). */
function monedaCoincide(a: string | null | undefined, b: string | null | undefined): boolean {
  return String(a ?? "").toUpperCase() === String(b ?? "").toUpperCase();
}

/**
 * Comparación PURA (sin bloqueo de fila): usada por la vista previa y por el
 * caller para decidir el mensaje. La validación AUTORITATIVA, con el `lock`
 * de `programas` y la reserva del número en la MISMA transacción, vive en la
 * RPC `programa_crear_venta_b2b_atomica` (migración 355) — esta función nunca
 * sustituye esa comprobación, solo evita una llamada a la RPC cuando ya se
 * sabe que no va a coincidir (p. ej. sin snapshot confirmado, o con la moneda
 * cambiada aunque el importe coincida numéricamente).
 */
export function evaluarComisionProgramaConfirmada(
  confirmado: ComisionProgramaConfirmada | null | undefined,
  vigente: ComisionProgramaB2B,
  moneda: string,
): { ok: true } | { ok: false; error: string; cambioComisionPrograma: CambioComisionPrograma } {
  if (confirmado && monedaCoincide(confirmado.moneda, moneda) && comisionProgramaCoincide(confirmado.importe, vigente.importe)) return { ok: true };
  // `anterior` se muestra siempre que hubo una confirmación previa válida, SIN exigir que la
  // moneda coincida con la vigente — exigirlo aquí ocultaría "anterior" justo en el caso que
  // más importa mostrar (la moneda cambió), haciendo que el banner diga "sin confirmación
  // previa" en vez de "cambió de COP 50 a USD 50".
  const anteriorValido = confirmado && Number.isFinite(Number(confirmado.importe)) && confirmado.importe >= 0;
  const anterior = anteriorValido ? Number(confirmado!.importe) : null;
  const monedaAnterior = anteriorValido ? confirmado!.moneda : null;
  return {
    ok: false,
    error: anterior == null
      ? "Confirma la comisión B2B del programa antes de generar la reserva."
      : "La comisión B2B del programa cambió. Revisa el nuevo importe y acéptalo para continuar; no se creó ningún contrato ni se consumió un número.",
    cambioComisionPrograma: { anterior, monedaAnterior, nuevo: vigente.importe, moneda },
  };
}
