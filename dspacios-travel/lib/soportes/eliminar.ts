// Soportes de pago (354): el aliado elimina un soporte RECHAZADO (y no corregido) — archivo y fila. Módulo PURO con
// dependencias inyectadas (sin red, sin Supabase, sin next/*).
//
// Dos pasos, nunca uno, porque Storage no comparte transacción con Postgres (mismo motivo que el correo se reintenta
// en dos pasos, ver rechazo.ts):
//   1) `reclamar`: reserva el borrado en la BASE (soporte_eliminar_reclamar) — valida que esté rechazado, sin
//      corrección y sin abono vinculado, y a partir de ahí bloquea una corrección concurrente. Idempotente: si ya
//      estaba reservado, devuelve el mismo `path` sin volver a validar.
//   2) Solo si (1) tuvo éxito: se borra el objeto de Storage. Si falla, NO se llama a `cerrar` — queda reservado y
//      reintentable (la próxima llamada repite desde (1), que es un no-op, y reintenta Storage).
//   3) `cerrar`: DELETE real de la fila, SOLO después de que Storage confirmó. Si la fila ya no existe (un cierre
//      previo que no confirmó la respuesta), es un no-op, nunca un error.
type ErrorSb = { message: string } | null;

export type ReclamoEliminar = { id: number; numero_contrato: string; path: string };

export type DepsEliminar = {
  reclamar(id: number, actor: string): Promise<{ data: ReclamoEliminar | null; error: ErrorSb }>;
  /** Debe tratar "objeto no encontrado" como éxito (reintento tras un borrado ya confirmado del lado de Storage). */
  borrarStorage(path: string): Promise<{ error: ErrorSb }>;
  cerrar(id: number, actor: string): Promise<{ error: ErrorSb }>;
};

export type ResultadoEliminar =
  | { ok: true }
  | { ok: false; error: string; /** El estado real permite reintentar sin perder nada (ni duplicar el borrado). */ reintentable?: boolean };

/** Traduce el error de `soporte_eliminar_reclamar`/`_cerrar` (los mismos códigos SOPORTE_* de operaciones.ts). */
function mensaje(msg: string): string {
  if (msg.includes("SOPORTE_NO_RECHAZADO")) return "Ese soporte no está rechazado. Actualiza la página.";
  if (msg.includes("SOPORTE_ACEPTADO")) return "Ese soporte ya fue aceptado por el equipo y vinculado a un abono: no se puede eliminar.";
  if (msg.includes("SOPORTE_YA_CORREGIDO")) return "Ya subiste la corrección de ese rechazo: no hace falta eliminarlo.";
  if (msg.includes("SOPORTE_ARCHIVADO") || msg.includes("SOPORTE_INEXISTENTE")) return "No tienes acceso a ese soporte.";
  if (msg.includes("SOPORTE_IDENTIDAD")) return "Este contrato cambió desde que abriste la página. Recárgala antes de continuar.";
  return "No se pudo eliminar el soporte. Inténtalo de nuevo.";
}

export async function eliminarSoporteRechazado(id: number, actor: string, deps: DepsEliminar): Promise<ResultadoEliminar> {
  let r: { data: ReclamoEliminar | null; error: ErrorSb };
  try {
    r = await deps.reclamar(id, actor);
  } catch {
    return { ok: false, error: "No se pudo confirmar la eliminación. Inténtalo de nuevo.", reintentable: true };
  }
  if (r.error) return { ok: false, error: mensaje(r.error.message) };
  if (!r.data) return { ok: false, error: "No se pudo confirmar la eliminación. Inténtalo de nuevo.", reintentable: true };

  let b: { error: ErrorSb };
  try {
    b = await deps.borrarStorage(r.data.path);
  } catch {
    b = { error: { message: "fallo al borrar el archivo" } };
  }
  if (b.error) return { ok: false, error: "No se pudo eliminar el archivo. Inténtalo de nuevo.", reintentable: true };

  try {
    const c = await deps.cerrar(id, actor);
    if (c.error) return { ok: false, error: "El archivo se eliminó, pero no se pudo confirmar en el sistema. Inténtalo de nuevo.", reintentable: true };
  } catch {
    return { ok: false, error: "El archivo se eliminó, pero no se pudo confirmar en el sistema. Inténtalo de nuevo.", reintentable: true };
  }
  return { ok: true };
}
