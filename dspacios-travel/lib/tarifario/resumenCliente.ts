// Helpers PUROS sobre `FilaResumen` compartidos por los componentes cliente
// del tarifario (VistaBooking.tsx) — extraídos a un módulo sin imports de
// React/Next para poder testearlos con ejecución real (`node --test`), mismo
// patrón ya usado en este directorio para lib/acomodaciones.ts,
// lib/reservar/edadesMenores.ts, lib/reservar/distribucionHabitaciones.ts.
import type { FilaResumen, AcomClave } from "./resumen.ts";
export type { AcomClave };

/**
 * "Desde" de un hotel a partir de sus filas de RESUMEN: cada fila ya trae
 * `desde_adulto` (el mínimo de sencilla/doble/triple/multiple de ESE combo
 * hotel+categoría+régimen, calculado en SQL — ver migración 162). Tomar el
 * mínimo de esos mínimos por combo es matemáticamente el mismo mínimo que
 * tomarlo directo sobre todas las filas de habitación individuales
 * (equivalencia probada en pruebas/tarifarioResumen.test.ts). Nunca incluye
 * nino/nino2/infante — si no, la tarifa de infante, casi siempre la más baja
 * de todas, terminaba mostrándose como el precio "desde".
 */
export function minRoomPvpResumen(filas: FilaResumen[]): number | null {
  const precios = filas
    .map((f) => f.desde_adulto)
    .filter((v): v is number => v != null && v > 0);
  return precios.length ? Math.min(...precios) : null;
}

// Mapea una clave de acomodación del filtro (sencilla/doble/triple/multiple/
// nino/nino2 — mismas claves que `COLS`/`ACOM_OPCIONES` en TarifarioPublic)
// a su columna agregada en `FilaResumen`.
export const CAMPO_ACOM_RESUMEN: Partial<Record<string, keyof FilaResumen>> = {
  sencilla: "precio_sencilla", doble: "precio_doble", triple: "precio_triple", multiple: "precio_multiple",
  nino: "precio_nino", nino2: "precio_nino2",
};

/**
 * ¿Esta fila de resumen ofrece la acomodación `acom`? Habitaciones: solo
 * cuenta un precio > 0 (0 no es "gratis", es "no configurada"). Niño/niño2:
 * cualquier valor NO nulo cuenta, incluido 0 (gratis, sí se publica) — mismo
 * criterio que ya usa `TablaHorizontal` (TarifarioPublic.tsx) sobre el
 * detalle completo (`esRoom = k !== "nino" && k !== "nino2" && ...`).
 */
export function tieneAcomodacionResumen(f: FilaResumen, acom: string): boolean {
  const campo = CAMPO_ACOM_RESUMEN[acom];
  if (!campo) return false;
  const v = f[campo] as number | null;
  if (acom === "nino" || acom === "nino2") return v != null;
  return v != null && v > 0;
}

// ── Quinta ronda — vencimiento POR ACOMODACIÓN en filas agrupadas ──────────
//
// "Conserva el vencimiento por acomodación en las filas agrupadas. Al vencer
// Doble, retira solo ese precio... y recalcula el Desde con las acomodaciones
// aún vigentes": a diferencia de `CAMPO_ACOM_RESUMEN` de arriba (solo las
// claves del FILTRO de acomodación de la UI, sin infante — ese filtro nunca
// ofreció "Infante" como opción separable de niño), este mapeo cubre las 7
// columnas REALES que pivotea `tarifario_resumen` (migración 162/302,
// incluida infante) — es la fuente única que comparten el SERVIDOR
// (`depurarPreciosResumen`, lib/tarifario/vigencia.ts: qué columna anular y
// cómo recalcular el "desde" cuando una vigencia vence) y el CLIENTE
// (TarifarioPublic.tsx: el mismo recálculo, pero al vencer un `vigentePorAcom`
// mientras el visitante tiene la pestaña abierta, sin esperar una consulta
// nueva). Ambos deben coincidir exactamente o un precio podría mostrarse
// vigente en un lado y vencido en el otro.
export const CAMPO_POR_ACOM: Record<AcomClave, keyof FilaResumen> = {
  sencilla: "precio_sencilla", doble: "precio_doble", triple: "precio_triple", multiple: "precio_multiple",
  nino: "precio_nino", nino2: "precio_nino2", infante: "precio_infante",
};

/** Acomodaciones "de habitación" — mismo criterio que `desde_adulto` de la migración 162 (nunca niño/niño2/infante). */
export const ACOM_ROOM: ReadonlySet<AcomClave> = new Set<AcomClave>(["sencilla", "doble", "triple", "multiple"]);

/** Forma mínima sobre la que opera `recalcularDesdeResumen` — satisfecha tanto por `FilaResumen` (cliente) como por el tipo interno con precios de `vigencia.ts` (servidor). */
type ConPreciosPorAcom = {
  precio_sencilla?: number | null; precio_doble?: number | null; precio_triple?: number | null; precio_multiple?: number | null;
  precio_nino?: number | null; precio_nino2?: number | null; precio_infante?: number | null;
  desde_adulto?: number | null; desde_general?: number | null;
};

/**
 * `desde_adulto`/`desde_general` recalculados a partir de los precios que
 * SOBREVIVEN en `f` en este instante — mismo criterio que la migración 162
 * (sencilla/doble/triple/multiple > 0 para `desde_adulto`; cualquier precio
 * de las 7 acomodaciones > 0 para `desde_general`). Usada tanto por
 * `depurarPreciosResumen` (servidor, tras anular un precio no verificable)
 * como por `TarifarioPublic.tsx` (cliente, tras anular un precio cuyo
 * `vigentePorAcom` acaba de vencer con la pestaña abierta) — una sola
 * definición para que las dos recomputaciones coincidan siempre.
 */
export function recalcularDesdeResumen<T extends ConPreciosPorAcom>(f: T): T {
  const roomVals: number[] = [];
  const todosVals: number[] = [];
  for (const [acom, campo] of Object.entries(CAMPO_POR_ACOM) as [AcomClave, keyof ConPreciosPorAcom][]) {
    const v = f[campo] as number | null | undefined;
    if (v == null || v <= 0) continue;
    todosVals.push(v);
    if (ACOM_ROOM.has(acom)) roomVals.push(v);
  }
  return { ...f, desde_adulto: roomVals.length ? Math.min(...roomVals) : null, desde_general: todosVals.length ? Math.min(...todosVals) : null };
}

/**
 * Todos los instantes (ms epoch) que pueden hacer que `f` necesite podarse —
 * usado SOLO para programar el temporizador del cliente (TarifarioPublic.tsx,
 * `useModuloVigente`): el próximo vencimiento a vigilar es el MENOR de TODOS
 * estos, de TODAS las filas. Con `vigentePorAcom`, cada acomodación cuenta
 * por separado (un vencimiento parcial, ej. solo Doble, debe programarse
 * igual que uno de fila entera). Sin `vigentePorAcom` (filas que nunca
 * pasaron por `depurarPreciosResumen` — ver su nota), el único dato
 * disponible sigue siendo el agregado de la fila (`vigente_hasta`).
 */
export function instantesDeFila(f: FilaResumen): number[] {
  if (f.vigentePorAcom) return Object.values(f.vigentePorAcom).filter((v): v is number => v != null);
  return f.vigente_hasta != null ? [f.vigente_hasta] : [];
}

/**
 * Anula, DENTRO de `f`, cada acomodación cuyo `vigentePorAcom` propio ya
 * venció (`<= ahora`) y recalcula `desde_adulto`/`desde_general` con las que
 * sobreviven (`recalcularDesdeResumen`). Si `f` NUNCA tuvo `vigentePorAcom`
 * (nunca pasó por la verificación de identidad de hotel — ver su nota en
 * `depurarPreciosResumen`, lib/tarifario/vigencia.ts), cae al criterio de
 * TODA la fila (`vigente_hasta`) — no hay con qué podar por columna.
 * Devuelve `null` cuando la fila queda sin NINGÚN precio que mostrar (todas
 * sus acomodaciones vencieron) — nunca una fila "vacía" a medio podar.
 */
export function podarFilaPorAcom(f: FilaResumen, ahora: number): FilaResumen | null {
  if (!f.vigentePorAcom) return f.vigente_hasta == null || f.vigente_hasta > ahora ? f : null;
  let out = f;
  let cambio = false;
  for (const [acom, campo] of Object.entries(CAMPO_POR_ACOM) as [AcomClave, keyof FilaResumen][]) {
    const limite = f.vigentePorAcom[acom];
    if (limite == null || limite > ahora) continue; // sigue vigente o sin tope conocido por esta vía
    if (out[campo] == null) continue; // ya estaba vacía — nada que retirar
    cambio = true;
    out = { ...out, [campo]: null };
    // Mismo criterio que el servidor: la doble desaparece, su testigo deja de significar nada.
    if (acom === "doble") out = { ...out, desde_entrada_doble: null };
  }
  if (!cambio) return f;
  out = recalcularDesdeResumen(out);
  return out.desde_general == null ? null : out;
}
