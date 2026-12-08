// ─────────────────────────────────────────────────────────────────────────
// Fecha de NEGOCIO: la regla única de "qué día es hoy" para fechas
// calendario (columnas `date`, campos YYYY-MM-DD) en toda la app.
//
// El día de negocio es el día civil en America/Bogota, sin importar la zona
// del servidor (Vercel corre en UTC) ni la del navegador. Bogotá es UTC−5
// todo el año (sin horario de verano), así que desde las 7 p. m. la fecha UTC
// ya es la del día siguiente: `new Date().toISOString().slice(0, 10)` registra
// un abono de las 19:30 del 30-sep como del 1-oct. Por eso un "hoy" calendario
// NUNCA se calcula con toISOString().
//
// Qué NO es fecha de negocio: los timestamps (`created_at`, `updated_at`,
// columnas `timestamptz`) siguen siendo instantes UTC con `toISOString()`
// completo — no se truncan ni se convierten.
//
// Módulo puro y sin dependencias: lo usan Server Actions, componentes de
// cliente y los motores de cálculo (lib/calc/paquetes.ts, lib/reservar/
// origen.ts, lib/cotizacion/vigencia.ts delegan aquí).
// ─────────────────────────────────────────────────────────────────────────

export const ZONA_NEGOCIO = "America/Bogota";

const FORMATO_DIA = new Intl.DateTimeFormat("en-US", {
  timeZone: ZONA_NEGOCIO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Día de negocio (YYYY-MM-DD en America/Bogota) del instante dado — por defecto, ahora. */
export function fechaNegocio(instante: Date = new Date()): string {
  const partes = FORMATO_DIA.formatToParts(instante);
  const valor = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === tipo)?.value ?? "";
  return `${valor("year")}-${valor("month")}-${valor("day")}`;
}

/**
 * La fecha que el usuario eligió, tal cual; si no eligió ninguna (vacía o
 * ausente), el día de negocio. Nunca reinterpreta ni corre una fecha elegida.
 */
export function fechaElegidaONegocio(elegida: string | null | undefined, instante: Date = new Date()): string {
  const f = (elegida ?? "").trim();
  return f || fechaNegocio(instante);
}

/**
 * Instante UTC (ms epoch) en el que una fecha límite (YYYY-MM-DD) DEJA de
 * cubrir el día de negocio — el primer instante en que `fechaNegocio()` ya
 * es POSTERIOR a `limite` (medianoche de Bogotá del día siguiente a
 * `limite`). Pensada para acotar cuánto tiempo puede reutilizarse en caché
 * un precio/vigencia cuyo chequeo de fondo es `hoy <= limite` (ej.
 * `compraVigente`/`compra_fin` en lib/calc/paquetes.ts, lib/tarifario/
 * vigencia.ts, lib/reservar/salidaDinamicaVigente.ts): el caché nunca debe
 * seguir sirviendo esa respuesta más allá de este instante, aunque su TTL
 * normal todavía no haya vencido.
 *
 * Bogotá es UTC−5 FIJO, sin horario de verano (ver `ZONA_NEGOCIO` arriba) —
 * un día civil ahí son siempre exactamente 24h, así que sumar 86 400 000 ms
 * a la medianoche de `limite` da exactamente la medianoche del día
 * siguiente, sin necesidad de `Intl`/zonas para el cálculo en sí (solo para
 * construir el string ISO con el offset correcto).
 *
 * `null`/vacío/fecha inválida = sin tope (esa fuente no acota la reutilización).
 */
export function finVigenciaInstante(limite: string | null | undefined): number | null {
  if (!limite) return null;
  const medianocheLimite = Date.parse(`${limite}T00:00:00-05:00`);
  if (Number.isNaN(medianocheLimite)) return null;
  return medianocheLimite + 86_400_000;
}

/** El menor de dos instantes posibles (`null` = sin tope) — `null` solo si AMBOS lo son. Atajo usado al combinar varios topes de vigencia. */
export function menorInstante(a: number | null, b: number | null): number | null {
  if (a == null) return b;
  if (b == null) return a;
  return Math.min(a, b);
}
