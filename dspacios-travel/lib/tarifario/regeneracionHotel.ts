// #43/#60 3c — Regeneración ACOTADA de los tarifarios de un hotel (puro, sin lecturas).
// `ejecutarAcotado`: como mucho `limite` tareas a la vez, en orden, sin lanzar (cada resultado como allSettled).
// `clasificarRegeneracion`: qué se puede afirmar después — publicados, en publicación por lotes o fallidos.

/** Paquetes que se regeneran A LA VEZ tras un cambio de hotel, bloqueo o servicio. Cada generación ya está acotada (incluido el «desde»
 *  por estadía real: 4 s por generación), así que el peor caso simultáneo es este número × ese presupuesto, no N paquetes × presupuesto. */
export const CONCURRENCIA_REGENERACION = 2;

export async function ejecutarAcotado<T, R>(items: readonly T[], limite: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let siguiente = 0;
  const trabajador = async () => {
    while (siguiente < items.length) {
      const i = siguiente++;
      try { out[i] = { status: "fulfilled", value: await fn(items[i]) }; }
      catch (reason) { out[i] = { status: "rejected", reason }; }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(Math.floor(limite) || 1, items.length)) }, trabajador));
  return out;
}

export type ResultadoRegeneracionHotel = {
  /** Paquetes activos que usan el hotel (null = no se pudo consultar: no se sabe si hay que regenerar algo). */
  paquetes: number | null;
  actualizados: number;
  /** Publicación por lotes que continúa sola en la base (aún no publicada del todo). */
  enCurso: number;
  fallidos: { paqueteId: number; error: string }[];
};
type ResultadoGenerar = { ok: true; pendiente?: unknown } | { ok: false; error: string };

/** Generación/revisión que `iniciar_generacion_tarifario` observó DENTRO de su propia operación SQL, justo antes de
 *  intentar el `UPDATE` que la hubiera incrementado — adjuntas por esa misma función al `DETAIL` de la excepción cuando
 *  el intento falla (formato fijo `antes=<generacion>,<revision>`, ver migración 352). Nunca proviene de una lectura
 *  aparte hecha por `generarTarifario`: viaja en el `.details` del MISMO error que ya devolvió `iniciar_generacion_
 *  tarifario` — la invariante "ninguna lectura de fuente antes del token" (ronda 3 de auditoría de la 181) sigue intacta. */
export type AntesIniciarGeneracion = { generacion: number; revision: number };

/** #352 — Parsea el `.details` de la excepción de `iniciar_generacion_tarifario` (`"antes=<gen>,<rev>"`) devuelta por
 *  Postgres/PostgREST. Función PURA: `null` para cualquier cosa que no sea exactamente ese formato (vacío, undefined,
 *  texto distinto, números no finitos) — nunca "adivina" un valor parcial, porque un valor adivinado alimentaría
 *  directamente el candado de `marcar_fallo_inicio_automatico` y podría marcar a ciegas. */
export function parseAntesIniciarGeneracion(detail: unknown): AntesIniciarGeneracion | null {
  if (typeof detail !== "string") return null;
  const m = /^antes=(-?\d+),(-?\d+)$/.exec(detail.trim());
  if (!m) return null;
  const generacion = Number(m[1]);
  const revision = Number(m[2]);
  if (!Number.isFinite(generacion) || !Number.isFinite(revision)) return null;
  return { generacion, revision };
}

/** #352 — ¿un fallo (al INICIAR, sin token, o YA en la fase autoritativa, con el token capturado) debe marcarse como
 *  AUTOMÁTICO — es decir, subir `tarifario_fallo_automatico` y armar el aviso persistente del listado? El MISMO candado
 *  aplica en los dos tramos de `generarTarifario`, antes y después del token:
 *  - `segundoPlano` false (click MANUAL de «Generar tarifario» o su reanudación): nunca — un fallo manual no debe armar
 *    este aviso, sin importar qué tan definitivo sea.
 *  - `esTransitorio` true (SQLSTATE 57014 timeout/query_canceled, 55P03 bloqueo temporal, 40P01 deadlock — ver
 *    `esTimeoutPostgres`): nunca — ninguna de las tres es un fallo DEFINITIVO de este intento, solo contención pasajera;
 *    un `UPDATE` pudo haber comprometido en el servidor aunque la respuesta nunca llegó al caller, o el intento
 *    simplemente competía por un recurso que otra operación legítima tenía tomado. No hay reintento alrededor de ninguna
 *    de las dos llamadas (`iniciar_generacion_tarifario` ni las lecturas/escrituras posteriores): si fue transitorio, ESE
 *    intento puntual se pierde sin dejar aviso nuevo — pero el comportamiento OPERATIVO no cambia (`tarifario_estado`
 *    sigue marcándose `'fallido'` igual, el caller recibe el mismo error) y cualquier aviso previo (de un fallo
 *    DEFINITIVO anterior sin resolver) permanece intacto hasta que una regeneración publique bien. */
export function debeMarcarAutomatico(args: { segundoPlano: boolean; esTransitorio: boolean }): boolean {
  return args.segundoPlano && !args.esTransitorio;
}

/** #352 — Caso particular de `debeMarcarAutomatico` para el fallo al INICIAR (sin token todavía: ni generación ni
 *  revisión de fuente que capturar como las de un intento EXITOSO) — además de automático y no transitorio, exige
 *  haber podido observar generación/revisión DENTRO de la operación SQL que falló (ver `parseAntesIniciarGeneracion`):
 *  sin esa versión, `marcar_fallo_inicio_automatico` no tiene con qué comparar lo vigente y marcaría a ciegas (puede
 *  pisar una generación posterior, incluso una que un cambio de fuente distinto ya dejó en 'pendiente' sin relación con
 *  este intento). Cuando SÍ se llama, el candado contra pisar esa generación más reciente vive del lado del RPC — su
 *  propio `UPDATE` solo actúa si la generación Y la revisión de fuente VIGENTES siguen siendo exactamente las que
 *  `antes` capturó. */
export function debeMarcarFalloInicioAutomatico(args: {
  segundoPlano: boolean;
  esTransitorio: boolean;
  antes: AntesIniciarGeneracion | null;
}): boolean {
  return debeMarcarAutomatico(args) && args.antes != null;
}

export function clasificarRegeneracion(ids: readonly number[], resultados: readonly PromiseSettledResult<ResultadoGenerar>[]): ResultadoRegeneracionHotel {
  const r: ResultadoRegeneracionHotel = { paquetes: ids.length, actualizados: 0, enCurso: 0, fallidos: [] };
  resultados.forEach((x, i) => {
    if (x.status === "rejected") r.fallidos.push({ paqueteId: ids[i], error: "fallo técnico al regenerar" });
    else if (!x.value.ok) r.fallidos.push({ paqueteId: ids[i], error: x.value.error });
    else if (x.value.pendiente) r.enCurso++;
    else r.actualizados++;
  });
  return r;
}
