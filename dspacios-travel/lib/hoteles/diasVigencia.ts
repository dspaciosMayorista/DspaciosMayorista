// Días de la semana de una vigencia normal de tarifa (migración 353): «Todos los días»
// (default) o «Días específicos» de lunes (1) a domingo (7). A diferencia de `dias_promo`
// (lib/hoteles/promocionesVigencia.ts) — que describe el día de ENTRADA o la noche BONIFICABLE
// de una promoción puntual — esta elección se aplica a CADA NOCHE que cubre la vigencia (ver
// `coberturaTemporada` en lib/calc/paquetes.ts). Reutiliza el mismo tipo `EleccionDias` y el
// mismo componente de selección (`EleccionDiasControl`, PromocionReglas.tsx) que ya usa el
// formulario para los días de la promoción.
import type { EleccionDias } from "./promocionesVigencia.ts";

/** Valida la elección de días de una vigencia. `null`/`undefined`/`"todos"` = todos los días
 * (sin restricción); elegir los 7 días equivale a «todos los días» (se guarda como null). */
export function validarDiasSemana(e: EleccionDias): { ok: true; dias: number[] | null } | { ok: false; error: string } {
  if (e == null || e === "todos") return { ok: true, dias: null };
  if (!Array.isArray(e)) return { ok: false, error: "Elige los días de la vigencia: «Todos los días» o «Días específicos»." };
  const ds = [...new Set(e)].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort((a, b) => a - b);
  if (!ds.length || ds.length !== new Set(e).size) {
    return { ok: false, error: "Con «Días específicos» marca al menos un día válido de la semana." };
  }
  return { ok: true, dias: ds.length === 7 ? null : ds };
}

/** La elección para el formulario a partir de lo guardado: array (no vacío) o «todos» (default, incluye NULL). */
export function eleccionDesdeGuardado(dias: readonly number[] | null | undefined): EleccionDias {
  return dias && dias.length ? [...dias] : "todos";
}
