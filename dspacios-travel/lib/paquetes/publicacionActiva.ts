// #1 — qué filas de `tarifario_resultado` cuentan como "la publicación activa"
// para un paquete, en el editor de administración (Paquetes → Tarifario,
// `[id]/page.tsx`), que a diferencia de los lectores públicos lee la tabla
// CRUDA (nunca `tarifario_resultado_publicable`) a propósito — necesita poder
// diagnosticar un snapshot bloqueado. Aun así, el conteo/tabla/agrupaciones/
// «Doble desde» que ve el administrador deben reflejar SOLO la generación
// activa y nunca una fila ocultada manualmente — mismo criterio que ya aplica
// la vista `tarifario_resultado_publicable` (migración 302) para esos dos
// puntos, extraído aquí como función PURA para poder probarlo sin mockear
// las ~9 lecturas del Server Component completo.
//
//   1. Generación activa: con publicación por lotes apagada
//      (`armado_paquetes.tarifario_por_generacion = false`, el caso de hoy)
//      son las filas SIN generación (heredadas, anteriores a la migración
//      260); con lotes encendida, solo la generación publicada
//      (`tarifario_generacion_publicada`) — nunca una generación vieja o a
//      medio publicar.
//   2. Nunca una fila marcada en `tarifario_fila_oculta` (ocultada a mano, o
//      por un cierre general — migración 315) — ni aparece ni influye en
//      ningún cálculo derivado (conteo, agrupación, «Doble desde»).

export type ConfigGeneracionPaquete = { porGeneracion: boolean; generacionPublicada: number | null };

/** ¿Esta fila pertenece a la generación activa del paquete? */
export function esGeneracionActiva(fila: { generacion?: number | null }, cfg: ConfigGeneracionPaquete): boolean {
  return cfg.porGeneracion ? fila.generacion === cfg.generacionPublicada : fila.generacion == null;
}

/**
 * Filtra el snapshot crudo a la publicación activa: generación activa Y no
 * ocultada manualmente. `ocultas` = ids de `tarifario_resultado` presentes en
 * `tarifario_fila_oculta` para este paquete (leído aparte, con service-role —
 * la tabla no tiene grants a authenticated/anon).
 */
export function filtrarPublicacionActiva<T extends { id: number; generacion?: number | null }>(
  filas: readonly T[], cfg: ConfigGeneracionPaquete, ocultas: ReadonlySet<number>
): T[] {
  return filas.filter((f) => esGeneracionActiva(f, cfg) && !ocultas.has(f.id));
}
