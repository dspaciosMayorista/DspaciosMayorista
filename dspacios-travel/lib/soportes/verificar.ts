// Soportes de pago (463): resultado AUTORITATIVO, por id, de «Eliminar soporte» cuando la respuesta de la acción se perdió. Módulo PURO (sin red ni Supabase).
// Ni el refresco de la página ni la ausencia del id en la lista de rechazos pendientes prueban un borrado: otra acción pudo CORREGIR ese soporte (sale de la lista sin borrarse).
// Solo la fila misma lo dice: los soportes jamás se borran salvo el cierre autorizado de «Eliminar soporte» (trigger f281_soportes_no_borrar, 281/354) → fila ausente = eliminado,
// PERO solo se afirma para quien pruebe que ese id era suyo (aviso de la campana de ESA cuenta con ese soporte_id, que sobrevive al borrado): así un id inexistente y uno ajeno dan la
// misma respuesta y la verificación no revela si un id existe (mismo criterio que el error de «Eliminar» para un soporte ajeno o inexistente).
export type FilaVerificacion = { vigente: boolean; motivo_retiro: string | null; abono_id: number | null; archivado_en: string | null };
export type EstadoVerificado =
  | "eliminado"      // la fila ya no existe: se borró (archivo y fila)
  | "pendiente"      // sigue siendo un rechazo sin corregir y sin aceptar: NO se eliminó y se puede eliminar o corregir
  | "corregido"      // ya tiene su corrección: NO se eliminó, salió de «rechazos pendientes» por otra vía
  | "no-disponible"; // existe pero ya no es un rechazo pendiente de este aliado (aceptado, archivado, ajeno…): NO se confirma ningún borrado

export type ResultadoVerificacion = { ok: true; estado: EstadoVerificado } | { ok: false; error: string };

/** `fila` null SOLO si la lectura fue correcta y no devolvió fila (los errores de lectura se resuelven antes, como `ok: false`). `eraSuyo`: prueba de que el id era de esta cuenta (solo cuenta si no hay fila). */
export function clasificarVerificacion(fila: FilaVerificacion | null, tieneCorreccion: boolean, esPropio: boolean, eraSuyo = false): EstadoVerificado {
  if (fila === null) return eraSuyo ? "eliminado" : "no-disponible";
  if (!esPropio || fila.archivado_en) return "no-disponible";
  if (tieneCorreccion) return "corregido";
  if (fila.motivo_retiro === "rechazo" && !fila.vigente && fila.abono_id === null) return "pendiente";
  return "no-disponible";
}
