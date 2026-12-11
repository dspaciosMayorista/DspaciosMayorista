// Comisión B2B propia de Programas — independiente de la comisión general del
// aliado (`aliados.pct_comision`, usada por `planComisionReserva`/
// `registrar_comision_b2b_reserva` para tarifario/paquetes, que NO se toca).
//
// Fórmula (pedida por el dueño):
//   comisionB2B = baseComisionable × (pctProveedor / 100) × pctParticipacion
//
// `baseComisionable` es la MISMA base que ya usa la comisión B2B general de
// programas (`baseComisionableB2B(precioVenta, impuestoVenta)`, vía
// `planComisionReserva` en `reservarProgramaInterno`) — nunca se recalcula
// aparte, para que nunca pueda divergir del PVP/NETO real cobrado.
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

/** Igualdad en la unidad menor de la moneda (centavos) — mismo criterio que `precioCoincide` (lib/programas/precioReserva57.ts). */
export function comisionProgramaCoincide(confirmado: unknown, calculado: number): boolean {
  const c = Number(confirmado);
  if (confirmado == null || !Number.isFinite(c) || !Number.isFinite(calculado)) return false;
  return Math.round(c * 100) === Math.round(calculado * 100);
}

export type ComisionProgramaB2B = {
  pctProveedor: number;
  pctParticipacion: number;
  importe: number;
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
  base: number;
  pctProveedorPrograma: number | null | undefined;
  pctParticipacionPrograma: number | null | undefined;
  moneda: string | null | undefined;
  modoPrecio: string | null | undefined;
}): ComisionProgramaB2B & { bloqueado: boolean } {
  const pctParticipacion = args.pctParticipacionPrograma == null ? 0.5 : Number(args.pctParticipacionPrograma) || 0;
  if (args.pctProveedorPrograma == null) {
    if (args.modoPrecio === "categoria") {
      return { pctProveedor: 0, pctParticipacion, importe: 0, avisoInterno: AVISO_PROVEEDOR_SIN_CONFIGURAR, bloqueado: false };
    }
    return { pctProveedor: 0, pctParticipacion, importe: 0, avisoInterno: AVISO_PROVEEDOR_SIN_CONFIGURAR, bloqueado: true };
  }
  const pctProveedor = Number(args.pctProveedorPrograma) || 0;
  return {
    pctProveedor,
    pctParticipacion,
    importe: calcularComisionB2BPrograma(args.base, pctProveedor, pctParticipacion, args.moneda),
    avisoInterno: null,
    bloqueado: false,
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
