// Normaliza nombres de CLIENTE y PASAJERO a mayúsculas al guardar (pedido del dueño).
// Preserva tildes/Ñ/guiones/apóstrofes (toLocaleUpperCase los maneja de forma nativa).
// Alcance deliberado: SOLO nombres de cliente/pasajero — nunca asesor, firma, agencia
// ni freelance (son identidades distintas, fuera de este pedido). No usar para
// comparación/deduplicación (ver lib/portal/perfilEdicion.ts::normalizarNombre y
// lib/finanzas/comisionB2B.ts::normalizarNombreAliado, que resuelven otro problema).
export function aMayusculasNombre(texto: string | null | undefined): string {
  return (texto ?? "").trim().toLocaleUpperCase("es-CO");
}
