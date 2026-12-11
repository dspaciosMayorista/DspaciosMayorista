// Contrato del asistente del Portal B2B — primer corte (#56-portal-b2b, diseño, SIN implementar
// en una página real todavía: ver docs/futuro/portal-b2b-asistente.md). Tipos y funciones PURAS
// (sin I/O), mismo criterio que `lib/salesbot/conversacion/contrato.ts`: sin LLM, flujo
// determinista sobre fuentes ya autorizadas.
//
// INVARIANTE DE SEGURIDAD (no negociable, ver AGENTS-002/003 del documento de diseño): el texto
// del chat (`entrada`) puede indicar una intención y, como mucho, un número/código que el
// aliado escribió — NUNCA una identidad ni un permiso. La identidad (`IdentidadPortal`) viene
// SIEMPRE de `resolverContextoPortal()` (ya existente, servidor), nunca del texto ni del
// navegador. Por eso `IdentidadPortal` es un parámetro aparte en cada función de este módulo,
// jamás algo que se derive de `entrada`.

/** Igual forma que `Extract<ContextoPortal, {estado:"ok"}>` de `lib/portal/b2bPortalServidor.ts` — no se reimporta para no atar este módulo de diseño al tipo real todavía. */
export type IdentidadPortal = {
  userId: string;
  email: string | null;
  tenant: "mayorista" | "minorista";
  aliadoId: number | null;
};

export type Intencion = "faq" | "cotizaciones" | "soportes" | "asesor" | "desconocida";

export type EntradaAsistente = { texto: string };

export type FaqAprobada = { id: number; pregunta: string; respuesta: string; palabrasClave: string[] };

export type CotizacionResumen = { id: number; codigo: string; estado: "abierta" | "convertida" | "descartada" | "vencida"; destino: string | null; vigenciaHasta: string | null; numeroContrato: string | null };

export type SoporteResumen = { id: number; numeroContrato: string; vigente: boolean; subidoEn: string };

export type EstadoConversacionAsistente = "bot" | "con_asesor" | "cerrada";

/** Un mensaje que el bot escribe de vuelta. `fuente` = de dónde salió (para auditoría; nunca decide acceso). */
export type MensajeBot = {
  texto: string;
  intencion: Intencion;
  /** 'faq:<id>' | 'cotizacion:<id>' | 'soporte:<id>' | null (nada que señalar: no se afirma nada sin fuente). */
  fuente: string | null;
};

export function sanearTexto(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, 500);
  return t || null;
}
