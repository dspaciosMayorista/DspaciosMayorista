// #461 (ronda 16b) — qué importe MUESTRA la tarifa pública: `pvpPublico` (tarifa del programa + asistencia) cuando existe; `undefined` = no aplica (modalidad de neto) → `pvp`; `null` = SIN importe publicable
// (configuración de asistencia no legible o ambigua) → nada que mostrar: nunca se cae al `pvp` sin asistencia como si fuera la tarifa completa.
export const tarifaPublica = (p: { pvp: number | null; pvpPublico?: number | null } | null | undefined): number | null => (p == null ? null : p.pvpPublico !== undefined ? p.pvpPublico : p.pvp);

/** Aviso al visitante cuando la tarifa pública no se puede publicar (sin detalles técnicos). */
export const MENSAJE_TARIFA_NO_DISPONIBLE = "Las tarifas de este programa no están disponibles por el momento. Inténtalo de nuevo en unos minutos o consulta con tu asesor.";
