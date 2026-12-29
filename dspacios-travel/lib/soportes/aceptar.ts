// Soportes de pago (354): el PERSONAL INTERNO acepta un soporte del aliado al registrar un abono. Módulo PURO (sin red, sin Supabase, sin next/*).
// La decisión real la toma la base (`registrar_abono_con_soporte`, misma transacción que el abono): aquí solo se decide qué soportes se OFRECEN en el
// formulario y cómo se explica un rechazo de la base. Ofrecer un soporte nunca equivale a aceptarlo: lo que no se ofrece aquí igual lo rechaza la base.

/** Lo mínimo de un soporte para decidir si se puede ofrecer como evidencia de un abono. */
export type SoporteCandidato = {
  id: number; nombre_original: string; subido_en: string;
  vigente: boolean; motivo_retiro: string | null; abono_id?: number | null; archivado_en?: string | null;
};
/** Lo que el formulario necesita para mostrar la opción (nada más viaja al navegador). */
export type SoporteAceptable = { id: number; nombre_original: string; subido_en: string };

/** Soportes que se pueden aceptar: VIGENTES (no rechazados/reemplazados/retirados), aún SIN abono y no archivados. Una ficha de contrato ya trae solo los de su número. */
export function soportesAceptables(soportes: readonly SoporteCandidato[]): SoporteAceptable[] {
  return soportes
    .filter((s) => s.vigente && s.motivo_retiro == null && s.abono_id == null && s.archivado_en == null)
    .map((s) => ({ id: s.id, nombre_original: s.nombre_original, subido_en: s.subido_en }));
}

/** Valor del `<select>` → id del soporte, o `undefined` («sin soporte»). Nunca inventa un id: lo no entero positivo se descarta. */
export function soporteIdDeSeleccion(valor: string | number | null | undefined): number | undefined {
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

const MENSAJES: [string, string][] = [
  ["SOPORTE_ABONO_CONTRATO", "Ese soporte es de otro contrato: no se puede usar como evidencia de este abono. No se registró nada."],
  ["SOPORTE_YA_ACEPTADO", "Ese soporte ya quedó vinculado a otro abono. Elige otro o registra el abono sin soporte. No se registró nada."],
  ["SOPORTE_NO_VIGENTE", "Ese soporte ya no está vigente (fue rechazado, reemplazado o retirado). Actualiza la página. No se registró nada."],
  ["SOPORTE_ARCHIVADO", "Ese soporte pertenece a un contrato que ya no existe. No se registró nada."],
  ["SOPORTE_INEXISTENTE", "Ese soporte no existe. Actualiza la página. No se registró nada."],
  // Reintento de la MISMA operación con OTRO soporte: la base ya vinculó el primero a ese abono y el índice único (uq_soportes_abono) impide un segundo.
  ["uq_soportes_abono", "Ese abono ya tiene otro soporte vinculado: no se puede vincular un segundo. No se registró nada."],
];

/** Traduce el error de `registrar_abono_con_soporte` (códigos SOPORTE_*). `null` = no es un error de soporte (se deja el mensaje original). */
export function mensajeAceptarSoporte(mensaje: string | null | undefined): string | null {
  const m = String(mensaje ?? "");
  for (const [codigo, texto] of MENSAJES) if (m.includes(codigo)) return texto;
  return null;
}
