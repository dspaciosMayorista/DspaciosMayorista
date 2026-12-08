import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
// Import RELATIVO (no `@/lib/calc/paquetes`) a propósito: `@/` es un alias
// que solo resuelve Next.js/TypeScript en build — bajo `node --test` plano
// (sin loader de paths) revienta con `ERR_MODULE_NOT_FOUND` en cuanto un
// import de VALOR (no `import type`, que se elimina con
// `--experimental-strip-types`) lo usa. `lib/calc/paquetes.ts` no tiene
// dependencias propias, así que el relativo es 100% equivalente en tiempo
// de build — pero deja este archivo testeable con ejecución real, mismo
// patrón que ya usan otros módulos puros de este directorio.
import { compraVigente, hoyISO } from "../calc/paquetes.ts";
// Import RELATIVO por la misma razón que los de arriba. `finVigenciaInstante`
// convierte un `compra_fin` (fecha YYYY-MM-DD) en el INSTANTE exacto (ms
// epoch) en que esa vigencia deja de cubrir "hoy" — la ventana publicada
// (ronda "vencimiento efectivo") usa esto para acotar cuánto puede
// reutilizarse en caché un precio ANTES de que el servidor sepa, con
// certeza, que ya no es vigente (nunca después del TTL plano por defecto).
import { finVigenciaInstante, menorInstante } from "../fechaNegocio.ts";
// Import RELATIVO por la misma razón que el de arriba: `@/` no resuelve bajo
// `node --test` plano. `paginacion.ts`/`procedenciaTarifario.ts` solo tienen
// imports de TIPO (se borran con `--experimental-strip-types`), así que el
// relativo es equivalente en build y deja este archivo testeable con
// ejecución real.
import { leerEnLotesPorBytes, LIMITE_BYTES_LOTE_IN } from "./paginacion.ts";
import type { ProcedenciaTemporadaJSON } from "./procedenciaTarifario.ts";
// #127: cierres generales del hotel (`hotel_blackouts`): una vitrina nunca debe mostrar una oferta cuya estadía cae en un cierre, aunque la fila siga publicada.
import { cargarCierresHoteles, estadiaCerrada, ventanaTocadaPorCierre, type CierreHotel } from "./cierresHotel.ts";
// Quinta ronda ("conserva el vencimiento por acomodación en las filas
// agrupadas"): el mapeo acomodación→columna, el set de "acomodaciones de
// habitación" y el recálculo de desde_adulto/desde_general viven en
// resumenCliente.ts (sin imports de React/Next) para que el SERVIDOR (acá) y
// el CLIENTE (TarifarioPublic.tsx) usen exactamente la misma definición —
// nunca dos copias que puedan desalinearse.
import { CAMPO_POR_ACOM, ACOM_ROOM, recalcularDesdeResumen, type AcomClave } from "./resumenCliente.ts";

// ── Verificación de vigencia por IDENTIDAD (#1) ─────────────────────────────
//
// Hotfix anterior (SUPERADO): esta verificación RE-LIQUIDABA la tarifa (leía
// `hotel_temporadas`+`tarifa_hotel` y volvía a correr `liquidarHotelNoches`/
// `MasBarato`) y aceptaba la fila si ALGÚN cómputo daba un valor, con o sin
// vigencia de la misma identidad. Dos huecos reales: (1) una vigencia
// ALTERNATIVA (de otra temporada, con el MISMO o DISTINTO importe) podía
// "rescatar" un precio cuya fuente original ya venció — el precio publicado
// dejaba de depender de QUIÉN lo generó; (2) por acomodación la "alternativa"
// solo se evaluaba si coincidía la COLUMNA, nunca se exigía que fuera
// exactamente la MISMA vigencia que ya se usó en la generación.
//
// Ahora la verificación es por IDENTIDAD: `generarTarifario()` persiste, por
// cada fila/acomodación, el conjunto de `hotel_temporadas.id` (identificador
// ESTABLE, sobrevive un renombre) que aportaron esa noche o esa estadía —
// `tarifario_resultado.procedencia_temporadas` (lib/tarifario/
// procedenciaTarifario.ts, ya existía para trazabilidad Base/Promoción desde
// la migración 180; ahora también lleva `temporada_id`). Verificar un precio
// publicado ya NO vuelve a liquidar nada: solo comprueba que CADA id de esa
// lista todavía (a) exista en `hotel_temporadas`, (b) pertenezca al MISMO
// hotel, y (c) su vigencia de compra siga cubriendo HOY (`compraVigente`,
// lib/calc/paquetes.ts) — sin volver a mirar `tarifa_hotel` en absoluto. Una
// vigencia alternativa, exista o no, es irrelevante: si la fuente ORIGINAL ya
// no es válida, la fila se oculta — nunca se "rescata" con otra identidad, ni
// aunque calcule el mismo importe.
//
// Publicaciones SIN `procedencia_temporadas` (filas generadas antes de esta
// ronda, o con algún elemento sin `temporada_id`) no tienen procedencia
// verificable de forma inequívoca: se ocultan y, en `computarReserva`, la
// cotización/reserva se rechaza — hasta que el paquete se regenere.

/** Fila mínima de `hotel_temporadas` para verificar identidad — solo lo que
 * `compraVigente` necesita, más `hotel_id` para la comprobación de
 * pertenencia. Nunca lee `tarifa_hotel`: la identidad no depende del valor. */
export type TempRowIdentidad = { id: number; hotel_id: number; compra_inicio: string | null; compra_fin: string | null };

type FilaConVigencia = {
  modulo: string; hotel_id?: number | null; categoria?: string | null; regimen?: string | null; acomodacion?: string | null;
  fecha_ida?: string | null; fecha_regreso?: string | null; noches?: number | null; desde_entrada?: string | null; desde_entrada_doble?: string | null;
  /** Procedencia EXACTA de este precio (acomodación/fila) — ver la nota de
   * cabecera. `undefined`/`null`/vacío, o cualquier elemento sin
   * `temporada_id`, es procedencia NO verificable: la fila se oculta. */
  procedencia_temporadas?: ProcedenciaTemporadaJSON[] | null;
  /**
   * Cuarta ronda — "retira de inmediato esa oferta... al vencer un precio":
   * `filtrarTarifarioVencidas`/`depurarPreciosResumen` escriben acá, en CADA
   * fila sobreviviente, el instante (ms epoch) más próximo en que SU PROPIA
   * identidad (nunca la de otra fila) deja de ser vigente —
   * `finVigenciaInstante(compra_fin)` del `hotel_temporadas` (o la unión de
   * varios, en una fila de resumen con varias acomodaciones) que la sostiene.
   * `null`/`undefined` = sin tope conocido por esta vía. El valor de entrada
   * (si la fila YA lo traía, ej. un módulo con tope adicional como las
   * salidas dinámicas en lib/tarifario/filtrosPostCarga.ts) nunca se pierde
   * — se COMBINA con `menorInstante`, nunca se sobrescribe a ciegas.
   */
  vigente_hasta?: number | null;
};

// Predicado de "fila de hotel verificable" — la MISMA condición que arma
// `hotelFilas` abajo. Extraída para poder reusarla como filtro de exclusión
// en el camino de fallo cerrado (ver `error` más abajo) sin recorrer el
// array dos veces con criterios que puedan divergir.
export function esFilaHotelVerificable<T extends FilaConVigencia>(f: T): boolean {
  // `dinamico` liquida el hotel con fecha fija igual que `bloqueo` (ver
  // `generarTarifario`/§3 de tarifario-y-paquetes.md: "dinamico → una por cada
  // salidas_dinamicas activa", `masBarato=false`) — hasta ahora quedaba AFUERA
  // de esta verificación: la salida (vuelo) podía estar vigente mientras la
  // tarifa neta del hotel ya había vencido, y la fila seguía publicada.
  return (f.modulo === "bloqueo" || f.modulo === "porcion_terrestre" || f.modulo === "dinamico") && f.hotel_id != null && !!f.fecha_ida;
}

// #127: filas de hotel con estadía (o ventana) concreta a las que aplica un cierre general: las mismas de arriba MÁS el módulo dinámico (salidas), que la vigencia de compra no verifica.
export function esFilaSujetaACierre<T extends FilaConVigencia>(f: T): boolean {
  return (f.modulo === "bloqueo" || f.modulo === "dinamico" || f.modulo === "porcion_terrestre") && f.hotel_id != null && !!f.fecha_ida;
}

/** ¿La fila (una acomodación de una estadía fija, o la ventana «desde» de porción) cae en un cierre general? Sin acomodación = cerrada solo si ninguna habitación es vendible. */
export function filaCerradaPorCierre<T extends FilaConVigencia>(f: T, cierres: readonly CierreHotel[] | undefined): boolean {
  if (!cierres?.length || !f.fecha_ida) return false;
  if (f.modulo === "porcion_terrestre") {
    // El «desde» es un PRECIO de una estadía concreta: con testigo (`desde_entrada`: hotel con grupos, o el que publica la generación consciente del cierre) la fila vive de ESA estadía.
    // Sin testigo (publicada antes del cierre) NO se puede probar que ese precio siga existiendo aunque quede alguna fecha libre: si un cierre aplicable toca la ventana, se oculta
    // hasta una regeneración verificada (G1 de la auditoría).
    const entrada = f.desde_entrada ?? f.desde_entrada_doble ?? null;
    const n = f.noches ?? 1;
    return entrada ? estadiaCerrada(cierres, f.categoria ?? null, f.acomodacion ?? null, entrada, n)
      : ventanaTocadaPorCierre(cierres, f.categoria ?? null, f.acomodacion ?? null, f.fecha_ida, f.fecha_regreso ?? f.fecha_ida, n);
  }
  if (!f.noches) return false;
  return estadiaCerrada(cierres, f.categoria ?? null, f.acomodacion ?? null, f.fecha_ida, f.noches);
}

export type ResultadoVigencia<T> = {
  filas: T[];
  /**
   * `null` si no hubo error. Si `hotel_temporadas`/cierres fallaron
   * técnicamente, el error CRUDO del primero que falló (para que el caller
   * pueda sanearlo con `registrarErrorTecnico()` — esta función nunca
   * imprime nada, no tiene `flujo`/`flujoId`). `filas` YA viene fail-closed
   * en ese caso (ver abajo).
   */
  error: unknown;
  /**
   * Instante (ms epoch) más próximo en el que CUALQUIER `hotel_temporadas`
   * que sostiene una fila SOBREVIVIENTE deja de estar vigente
   * (`finVigenciaInstante(compra_fin)`, ver lib/fechaNegocio.ts) — `null` si
   * ninguna de las vigencias usadas tiene `compra_fin` (sin tope conocido
   * por esta vía). Solo cuenta la vigencia de filas que SÍ sobrevivieron:
   * una identidad que ya se descartó no puede "vencer de nuevo" más
   * adelante, así que acotar por su `compra_fin` no aportaría nada.
   * El caller lo usa EXCLUSIVAMENTE para decidir cuánto tiempo puede
   * reutilizarse esta respuesta sin volver a verificar — nunca para decidir
   * qué filas mostrar (eso ya lo decidió `identidadVigente` arriba).
   */
  vigenteHasta: number | null;
};

/** ¿Esta lista de procedencia es verificable de forma inequívoca? No vacía Y cada
 * elemento trae su `temporada_id` (identidad estable) — si falta en CUALQUIER
 * elemento, no se puede confirmar qué vigencia generó esa parte del precio. */
function procedenciaResoluble(lista: readonly ProcedenciaTemporadaJSON[] | null | undefined): lista is readonly ProcedenciaTemporadaJSON[] {
  return !!lista?.length && lista.every((e) => e.temporada_id != null);
}

/**
 * ¿Siguen vigentes HOY, por identidad, TODAS las vigencias que generaron este
 * precio? Verifica cada `temporada_id` de `procedencia_temporadas` contra el
 * mapa de `hotel_temporadas` ya leído (por id) — existe, pertenece al mismo
 * hotel y su vigencia de compra cubre hoy. Nunca re-liquida: una vigencia
 * alternativa (misma o distinta de importe) es irrelevante si la ORIGINAL ya
 * no es válida.
 */
function identidadVigente(
  hotelId: number, procedencia: readonly ProcedenciaTemporadaJSON[] | null | undefined,
  porId: Map<number, TempRowIdentidad>, hoy: string
): boolean {
  if (!procedenciaResoluble(procedencia)) return false;
  return procedencia.every((e) => {
    const t = porId.get(e.temporada_id as number);
    return !!t && t.hotel_id === hotelId && compraVigente(t, hoy);
  });
}

/** Ids de `hotel_temporadas` referenciados por una procedencia resoluble (vacío si no lo es). */
function idsDeProcedencia(procedencia: readonly ProcedenciaTemporadaJSON[] | null | undefined): number[] {
  return procedenciaResoluble(procedencia) ? procedencia.map((e) => e.temporada_id as number) : [];
}

/**
 * Lee, por id EXACTO (nunca por hotel completo — la identidad ya acota
 * exactamente qué vigencias hacen falta), las `hotel_temporadas` necesarias
 * para verificar identidad, más los cierres generales de los hoteles
 * involucrados. Compartido por `filtrarTarifarioVencidas` (una fila = una
 * acomodación, con su propia `procedencia_temporadas`) y
 * `depurarPreciosResumen` (una fila = hasta 7 acomodaciones agrupadas, cada
 * una con la procedencia de su fila real de origen, leída aparte).
 *
 * `temporadaIds` acotado por BYTES codificados (`leerEnLotesPorBytes`, ver
 * paginacion.ts): un universo grande de combos puede acumular miles de ids
 * para `.in()` — sin acotar por el peso real de la URL (no por una cantidad
 * fija), la petición puede superar el límite de longitud de URL del
 * servidor. `cargarCierresHoteles` aplica la misma protección sobre `cIds`.
 */
async function leerInsumosVigencia(admin: SupabaseClient<Database>, temporadaIds: number[], cIds: number[]) {
  const [resTemps, resCierres] = await Promise.all([
    leerEnLotesPorBytes<TempRowIdentidad>(temporadaIds, LIMITE_BYTES_LOTE_IN, (lote, from, hasta) =>
      admin
        .from("hotel_temporadas")
        .select("id, hotel_id, compra_inicio, compra_fin")
        .in("id", lote)
        .order("id")
        .range(from, hasta)
    ),
    cargarCierresHoteles(admin, cIds, hoyISO()),
  ]);
  const errorLectura = resTemps.error ?? resCierres.error;
  return { resTemps, resCierres, errorLectura };
}

export async function filtrarTarifarioVencidas<T extends FilaConVigencia>(
  admin: SupabaseClient<Database>, filas: T[]
): Promise<ResultadoVigencia<T>> {
  const hotelFilas = filas.filter(esFilaHotelVerificable);
  const filasCierre = filas.filter(esFilaSujetaACierre);
  const cIds = [...new Set(filasCierre.map((f) => f.hotel_id as number))];
  if (!hotelFilas.length && !cIds.length) return { filas, error: null, vigenteHasta: null };
  const temporadaIds = [...new Set(hotelFilas.flatMap((f) => idsDeProcedencia(f.procedencia_temporadas)))];

  const { resTemps, resCierres, errorLectura } = await leerInsumosVigencia(admin, temporadaIds, cIds);
  if (errorLectura) {
    // Fallo cerrado EXPLÍCITO: no se puede verificar vigencia → se ocultan
    // las filas de hotel verificables (mismo criterio que ya usaba el
    // camino "sin vigencia real", ahora sin depender de que `?? []` lo
    // produzca por accidente).
    return { filas: filas.filter((f) => !esFilaHotelVerificable(f) && !esFilaSujetaACierre(f)), error: errorLectura, vigenteHasta: null };
  }
  const porId = new Map((resTemps.data ?? []).map((t) => [t.id, t] as const));
  const hoy = hoyISO();

  let vigenteHasta: number | null = null;
  const filtradas: T[] = [];
  for (const f of filas) {
    if (f.hotel_id == null || !f.fecha_ida) { filtradas.push(f); continue; }
    if (esFilaSujetaACierre(f) && filaCerradaPorCierre(f, resCierres.porHotel.get(f.hotel_id))) continue;
    if (!esFilaHotelVerificable(f)) { filtradas.push(f); continue; }
    const ok = identidadVigente(f.hotel_id, f.procedencia_temporadas, porId, hoy);
    if (!ok) continue;
    // "Vencimiento efectivo" — ronda 4 ("retira de inmediato esa oferta"):
    // el tope de ESTA fila sobreviviente es el MENOR `compra_fin` entre las
    // vigencias que la generaron, combinado (nunca sobrescrito) con el que
    // la fila ya traía de otra fuente (ver la nota de `FilaConVigencia`).
    // Se acumula TAMBIÉN en el agregado del módulo entero (`vigenteHasta`),
    // que sigue siendo el MENOR de todas las filas — el caller lo usa para
    // saber cuándo, a más tardar, hace falta una consulta nueva de verdad.
    let vigenteHastaFila: number | null = f.vigente_hasta ?? null;
    for (const id of idsDeProcedencia(f.procedencia_temporadas)) {
      vigenteHastaFila = menorInstante(vigenteHastaFila, finVigenciaInstante(porId.get(id)?.compra_fin ?? null));
    }
    vigenteHasta = menorInstante(vigenteHasta, vigenteHastaFila);
    filtradas.push({ ...f, vigente_hasta: vigenteHastaFila });
  }
  return { filas: filtradas, error: null, vigenteHasta };
}

// ── Resumen (Tier 1, `tarifario_resumen`) — depuración por COLUMNA ─────────
//
// `tarifario_resumen` agrupa por hotel/categoría/régimen/fecha y PIVOTEA hasta
// 7 acomodaciones en columnas separadas (`precio_sencilla`..`precio_infante`,
// migración 162) — una fila de resumen no es "una acomodación", es un combo
// que puede tener varias, y no trae la `procedencia_temporadas` de ninguna
// (la vista pivotea precios, no jsonb por acomodación). Para verificar
// identidad por columna, esta función lee aparte — acotado a los mismos
// hoteles del lote, nunca el catálogo completo — las filas reales de
// `tarifario_resultado_publicable` (una por acomodación) y su
// `procedencia_temporadas`, y las empareja con cada columna poblada por la
// MISMA clave de combo que ya usa la vista para agrupar.
//
// Un precio cuya identidad no verifica se ANULA (no se dropea la fila
// completa): el "desde" se recalcula SOLO con lo que sobrevive — mismo
// criterio que la vista de la migración 162 (sencilla/doble/triple/multiple
// > 0 para `desde_adulto`; cualquier precio > 0 para `desde_general`). Un
// combo sin ningún precio sobreviviente se omite (el hotel deja de aparecer
// en esta pestaña si esa era su única oferta).
export type FilaResumenConPrecios = FilaConVigencia & {
  paquete_id?: number | null; bloqueo_id?: number | null; empaquetado_id?: number | null; salida_id?: number | null;
  precio_sencilla?: number | null; precio_doble?: number | null; precio_triple?: number | null; precio_multiple?: number | null;
  precio_nino?: number | null; precio_nino2?: number | null; precio_infante?: number | null;
  desde_adulto?: number | null; desde_general?: number | null;
  /** #1 (identidad de vigencia): se reescribe junto con cada precio que
   * sobrevive la verificación — ver `leerProcedenciaPorCombo`/`depurarPreciosResumen`.
   * Una republicación puede cambiar la MONEDA además del importe (ej. COP → USD);
   * mostrar el importe nuevo con la moneda vieja sería tan incorrecto como mostrar
   * el importe viejo. */
  moneda?: string | null;
  /** Quinta ronda — ver la nota de `FilaResumen.vigentePorAcom` (lib/tarifario/resumen.ts): instante propio de CADA acomodación, nunca el de otra columna del mismo combo. */
  vigentePorAcom?: Partial<Record<AcomClave, number | null>>;
};

/** Clave de combo — exactamente los campos por los que agrupa `tarifario_resumen` (migración 162/302), más la acomodación. */
function claveCombo(f: { modulo: string; paquete_id?: number | null; bloqueo_id?: number | null; empaquetado_id?: number | null; salida_id?: number | null; hotel_id?: number | null; categoria?: string | null; regimen?: string | null; fecha_ida?: string | null; fecha_regreso?: string | null; noches?: number | null }, acom: string): string {
  return [f.modulo, f.paquete_id, f.bloqueo_id, f.empaquetado_id, f.salida_id, f.hotel_id, f.categoria, f.regimen, f.fecha_ida, f.fecha_regreso, f.noches, acom].map((v) => v ?? "").join("|||");
}

type FilaProcedenciaCombo = {
  id: number;
  modulo: string; paquete_id: number | null; bloqueo_id: number | null; empaquetado_id: number | null; salida_id: number | null;
  hotel_id: number | null; categoria: string | null; regimen: string | null; fecha_ida: string | null; fecha_regreso: string | null; noches: number | null;
  acomodacion: string | null; procedencia_temporadas: ProcedenciaTemporadaJSON[] | null;
  precio_pvp: number | null; precio_pvp_menor2: number | null; moneda: string | null; desde_entrada: string | null;
  created_at: string;
};

/**
 * `tarifario_resultado_publicable` (la vista, único punto de lectura
 * comercial) excluye a propósito `generacion`/`revision_fuente`/`lote`
 * (migración 260: "así no vuelve a heredar columnas internas") — son
 * metadatos de publicación, no datos comerciales. Para agrupar por la
 * generación REAL que escribió cada fila (ver la nota de cabecera de
 * `leerProcedenciaPorCombo`) hace falta leerla aparte, por `id` EXACTO,
 * directo de la tabla base `tarifario_resultado` — nunca por `hotel_id`
 * (ya está acotada a los ids exactos que la vista entregó: ni amplía el
 * universo de filas ni puede reintroducir una fila oculta/de otra
 * generación, la exclusión de la vista ya corrió).
 *
 * El `Map` devuelto distingue, por diseño, DOS casos que nunca deben
 * tratarse igual — el llamador decide qué hacer con cada uno:
 *   - `porId.has(id) && porId.get(id) === null`: la fila BASE existe, pero
 *     `generacion` es NULL (republicación MONOLÍTICA, sin lotes) — ahí
 *     `created_at` SÍ es la identidad de publicación correcta (ver la nota
 *     de `leerProcedenciaPorCombo`).
 *   - `!porId.has(id)`: la fila base YA NO EXISTE — se borró entre la
 *     lectura de la vista y esta (republicación MONOLÍTICA, que sí borra
 *     antes de insertar; una fila por lotes nunca se borra así, solo deja
 *     de ser la generación activa). No es "sin generación": es una
 *     identidad FANTASMA — `created_at` del snapshot viejo no prueba nada
 *     sobre la publicación real de HOY, usarlo ahí "rescataría" un precio
 *     cuya fuente ya no existe. El llamador debe tratarla como no
 *     verificable, nunca caer al respaldo de `created_at`.
 *
 * Pagina por LOTES de ids ACOTADOS POR BYTES codificados
 * (`leerEnLotesPorBytes`, ver paginacion.ts — no por filas ni por una
 * cantidad fija de ids): un universo grande de hoteles/combos puede acumular
 * miles de ids para `.in()` — PostgREST serializa ese filtro en la query
 * string (`id=in.(id1,id2,…)`), así que el límite real que puede superar el
 * servidor es de BYTES de la URL, no de CANTIDAD de ids — con ids de pocas
 * cifras un lote de 1.000 pesa poco, pero con ids reales de 7 cifras (la
 * tabla ya los produce en ese rango) el mismo lote pesa bastante más.
 * Trocear por bytes codificados deja el tamaño de cada lote correcto sin
 * importar cuántas cifras tengan los ids. Dentro de cada lote se sigue
 * paginando por filas (`ejecutarConsultaPaginada`) por si el límite de filas
 * por respuesta del proyecto es menor al lote.
 */
async function leerGeneracionesPorId(admin: SupabaseClient<Database>, ids: number[]): Promise<{ porId: Map<number, number | null>; error: unknown }> {
  const porId = new Map<number, number | null>();
  const { data, error } = await leerEnLotesPorBytes<{ id: number; generacion: number | null }>(ids, LIMITE_BYTES_LOTE_IN, (lote, from, hasta) =>
    admin.from("tarifario_resultado").select("id, generacion").in("id", lote).order("id").range(from, hasta)
  );
  if (error) return { porId, error };
  for (const r of data ?? []) porId.set(r.id, r.generacion);
  return { porId, error: null };
}

/** Importe, moneda, procedencia Y la estadía que respalda ese importe (para
 * el chequeo de cierres), todo leído de la MISMA fila real — nunca por
 * separado. Ver la nota de cabecera de `leerProcedenciaPorCombo`.
 * `importeAplicable` ya resuelve la variante correcta de infante (ver abajo)
 * — nunca el `precio_pvp` crudo sin más. `publicacion` es la identidad de
 * publicación verificable (ver abajo) — nunca se usa para calcular nada,
 * solo para agrupar. */
type ComboVerificado = {
  importeAplicable: number | null; moneda: string | null; procedencia: ProcedenciaTemporadaJSON[] | null;
  modulo: string; hotelId: number | null; categoria: string | null; fechaIda: string | null; fechaRegreso: string | null;
  noches: number | null; desdeEntrada: string | null; publicacion: string;
  /** `false` = la fila BASE (`tarifario_resultado`) que respaldaba este
   * importe ya no existe (se borró entre la lectura de la vista y la de
   * `leerGeneracionesPorId` — republicación MONOLÍTICA, que sí borra antes
   * de insertar). Es una identidad FANTASMA: el snapshot de precio/moneda/
   * procedencia que se alcanzó a leer es de una fila que ya no es real, así
   * que no puede sobrevivir — nunca cae al respaldo de `created_at`, que
   * tampoco prueba nada de la publicación de HOY. */
  resoluble: boolean;
};

/**
 * Lee, acotado a `hIds`, las filas REALES (una por acomodación) con su
 * importe aplicable, su MONEDA, su procedencia, la estadía que las respalda
 * (`fecha_ida`/`fecha_regreso`/`noches`/`desde_entrada`) Y la identidad de la
 * publicación que las escribió — para emparejar cada columna del resumen. La
 * vista YA excluye filas ocultas (`tarifario_fila_oculta`) y de generaciones
 * inactivas (migración 260) — esta función no vuelve a decidir eso, solo lee
 * `generacion` aparte (ver `leerGeneracionesPorId`) para poder AGRUPAR.
 *
 * #1 (identidad de vigencia, defecto de republicación entre lecturas O entre
 * PÁGINAS de esta misma consulta): el resumen (`tarifario_resumen`) ya se
 * leyó ANTES de llamar a esta función; y esta consulta misma puede paginar
 * (`ejecutarConsultaPaginada`, varias peticiones HTTP separadas) — si el
 * paquete se regenera entre la lectura del resumen y esta, O ENTRE DOS
 * PÁGINAS de esta misma lectura, dos columnas de la MISMA fila de resumen
 * (ej. doble y triple) pueden terminar verificadas contra DOS publicaciones
 * distintas, incluso con la MISMA moneda en ambas (ej. COP → COP, solo
 * cambió el importe) — la moneda por sí sola no delata la mezcla.
 *
 * `publicacion` es la identidad REAL de la generación que escribió la fila:
 *   - con publicación POR LOTES (migración 260, `armado_paquetes.
 *     tarifario_por_generacion = true`): cada lote es su PROPIO `insert`
 *     (su propia transacción), así que dos lotes de la MISMA generación
 *     pueden tener `created_at` DISTINTO — usar `created_at` ahí daría un
 *     falso positivo de "mezcla" entre dos filas que en realidad sí
 *     pertenecen a la misma publicación activa. La identidad correcta es
 *     `generacion` (ver `leerGeneracionesPorId`, leída por `id` exacto de la
 *     tabla base — la vista la excluye a propósito).
 *   - sin publicación por lotes (monolítico, `generacion` queda NULL en la
 *     fila): cada republicación es un único `insert … select` dentro de una
 *     sola transacción, y `now()` es ESTABLE dentro de una transacción —
 *     TODAS las filas de esa publicación comparten el mismo `created_at`.
 *     Ahí sí es la identidad correcta (y la única disponible).
 * Dos columnas sobrevivientes con `publicacion` distinta nunca pertenecen a
 * la misma publicación — `depurarPreciosResumen` omite la fila entera en ese
 * caso, en vez de mostrar un par armado con pedazos de dos generaciones.
 *
 * Infante: el precio REALMENTE cobrable es `precio_pvp_menor2` cuando existe
 * (menor de 2 años — $0 es un valor VÁLIDO, "gratis", `??` nunca `||`) y
 * `precio_pvp` como respaldo (la variante de adulto del hotel) — exactamente
 * el mismo criterio que ya usa la vista `tarifario_resumen` para publicar su
 * columna `precio_infante` (migración 302: `coalesce(precio_pvp_menor2, precio_pvp)`).
 * Usar siempre `precio_pvp` desalinearía el importe verificado del que la
 * propia vista ya decidió mostrar.
 *
 * `hIds` acotado por BYTES codificados (`leerEnLotesPorBytes`, ver
 * paginacion.ts): el mismo riesgo de `leerGeneracionesPorId` — un universo
 * grande de hoteles para `.in("hotel_id", …)` puede superar el límite de
 * longitud de URL del servidor si no se divide por el peso real de la
 * lista, no por una cantidad fija de hoteles.
 */
async function leerProcedenciaPorCombo(admin: SupabaseClient<Database>, hIds: number[]): Promise<{ porCombo: Map<string, ComboVerificado>; error: unknown }> {
  const porCombo = new Map<string, ComboVerificado>();
  const { data, error } = await leerEnLotesPorBytes<FilaProcedenciaCombo>(hIds, LIMITE_BYTES_LOTE_IN, (lote, from, hasta) =>
    admin
      .from("tarifario_resultado_publicable")
      .select("id, modulo, paquete_id, bloqueo_id, empaquetado_id, salida_id, hotel_id, categoria, regimen, fecha_ida, fecha_regreso, noches, acomodacion, procedencia_temporadas, precio_pvp, precio_pvp_menor2, moneda, desde_entrada, created_at")
      .in("hotel_id", lote)
      .order("id")
      .range(from, hasta) as unknown as PromiseLike<{ data: FilaProcedenciaCombo[] | null; error: unknown }>
  );
  if (error) return { porCombo, error };
  const filas = (data ?? []).filter((r) => r.acomodacion);
  const { porId: generacionPorId, error: errorGeneracion } = await leerGeneracionesPorId(admin, filas.map((r) => r.id));
  if (errorGeneracion) return { porCombo, error: errorGeneracion };
  for (const r of filas) {
    const importeAplicable = r.acomodacion === "infante" ? (r.precio_pvp_menor2 ?? r.precio_pvp) : r.precio_pvp;
    // #1 (identidad de vigencia): distinguir "la fila base existe, con
    // generacion NULL" (`.has(id)` true, valor null — publicación
    // monolítica real, `created_at` SÍ es su identidad) de "la fila base ya
    // no existe" (`.has(id)` false — se borró entre lecturas, identidad
    // FANTASMA) — `??` por sí solo no distingue un `Map` sin la clave de uno
    // con la clave en `null`, así que hay que preguntar `.has()` primero.
    const resoluble = generacionPorId.has(r.id);
    const generacion = generacionPorId.get(r.id) ?? null;
    const publicacion = generacion != null ? `gen:${r.paquete_id}:${generacion}` : `created:${r.created_at}`;
    porCombo.set(claveCombo(r, r.acomodacion as string), {
      importeAplicable, moneda: r.moneda, procedencia: r.procedencia_temporadas,
      modulo: r.modulo, hotelId: r.hotel_id, categoria: r.categoria, fechaIda: r.fecha_ida, fechaRegreso: r.fecha_regreso,
      noches: r.noches, desdeEntrada: r.desde_entrada, publicacion, resoluble,
    });
  }
  return { porCombo, error: null };
}

export async function depurarPreciosResumen<T extends FilaResumenConPrecios>(
  admin: SupabaseClient<Database>, filas: T[]
): Promise<ResultadoVigencia<T>> {
  const hotelFilas = filas.filter(esFilaHotelVerificable);
  const hIds = [...new Set(hotelFilas.map((f) => f.hotel_id as number))];
  const filasCierre = filas.filter(esFilaSujetaACierre);
  const cIds = [...new Set(filasCierre.map((f) => f.hotel_id as number))];
  if (!hIds.length && !cIds.length) return { filas, error: null, vigenteHasta: null };

  const resCombo = await leerProcedenciaPorCombo(admin, hIds);
  if (resCombo.error) {
    return { filas: filas.filter((f) => !esFilaHotelVerificable(f) && !esFilaSujetaACierre(f)), error: resCombo.error, vigenteHasta: null };
  }
  const temporadaIds = [...new Set([...resCombo.porCombo.values()].flatMap((c) => idsDeProcedencia(c.procedencia)))];
  const { resTemps, resCierres, errorLectura } = await leerInsumosVigencia(admin, temporadaIds, cIds);
  if (errorLectura) {
    return { filas: filas.filter((f) => !esFilaHotelVerificable(f) && !esFilaSujetaACierre(f)), error: errorLectura, vigenteHasta: null };
  }
  const porId = new Map((resTemps.data ?? []).map((t) => [t.id, t] as const));
  const hoy = hoyISO();
  // "Vencimiento efectivo" acumulado — ver la nota de `ResultadoVigencia`.
  // Solo se actualiza con la procedencia de columnas que SOBREVIVEN
  // (`identidadOk && !cerrado`, dentro del loop de abajo), nunca con la de
  // una columna descartada.
  let vigenteHasta: number | null = null;

  const depuradas: T[] = [];
  for (const f of filas) {
    if (f.hotel_id == null || !f.fecha_ida) { depuradas.push(f); continue; }
    if (!esFilaHotelVerificable(f)) { depuradas.push(f); continue; }
    let out: T = { ...f };
    let sobrevivioAlguno = false;
    // "Vencimiento efectivo" de ESTA fila — ronda 4 ("retira de inmediato
    // esa oferta o acomodación"): el MENOR `compra_fin` entre las
    // vigencias que sostienen CUALQUIERA de sus acomodaciones
    // sobrevivientes — nunca el de una descartada. Arranca con el que la
    // fila YA traía (ej. tope de salida dinámica, ver filtrosPostCarga.ts),
    // combinado (nunca sobrescrito).
    let vigenteHastaFila: number | null = f.vigente_hasta ?? null;
    // Quinta ronda ("conserva el vencimiento por acomodación en las filas
    // agrupadas"): el mismo criterio de `vigenteHastaFila` (combinar, nunca
    // sobrescribir), pero UNA entrada POR COLUMNA — nunca comparte instante
    // con otra acomodación del mismo combo, aunque las dos venzan el mismo
    // día por coincidencia. El tope EXTERNO que la fila ya traía (ej. el de
    // una salida dinámica o un empaquetado, ver filtrosPostCarga.ts) aplica
    // a TODAS las acomodaciones por igual — si la salida/empaquetado vence,
    // la oferta entera deja de ser reservable sin importar cuál acomodación
    // se mire — así que se usa como PISO de cada columna, nunca solo del
    // agregado de la fila.
    const topeExterno: number | null = f.vigente_hasta ?? null;
    const vigentePorAcomFila: Partial<Record<AcomClave, number | null>> = { ...(f.vigentePorAcom ?? {}) };
    // #1 (identidad de vigencia): una fila de resumen debe representar UNA
    // sola GENERACIÓN activa. `publicacion` (`created_at`, ver la nota de
    // cabecera de `leerProcedenciaPorCombo`) es la identidad verificable en
    // el servidor: todas las filas de una misma publicación la comparten
    // exactamente. Dos acomodaciones sobrevivientes con `publicacion`
    // distinta vienen de DOS publicaciones distintas — aunque compartan la
    // MISMA moneda (ej. COP → COP, solo cambió el importe) — y esta fila
    // nunca debe mostrarse armada con pedazos de ambas; se detecta después
    // del loop y, si hay mezcla, la fila entera se omite hasta recargar.
    const monedasVistas = new Set<string>();
    const publicacionesVistas = new Set<string>();
    for (const [acom, campo] of Object.entries(CAMPO_POR_ACOM) as [AcomClave, keyof FilaResumenConPrecios][]) {
      const valor = out[campo] as number | null | undefined;
      if (valor == null) continue;
      const combo = resCombo.porCombo.get(claveCombo(f, acom));
      // #1 (identidad de vigencia): una fila BASE fantasma (se borró entre la
      // lectura de la vista y la de generaciones — ver `leerProcedenciaPorCombo`)
      // nunca es verificable, por más que su procedencia leída a tiempo
      // pareciera vigente — ese snapshot ya no corresponde a ninguna fila real.
      const identidadOk = (combo?.resoluble ?? true) && identidadVigente(f.hotel_id, combo?.procedencia, porId, hoy);
      // #1 (identidad de vigencia, en porción terrestre): el cierre general
      // se comprueba sobre la ESTADÍA QUE RESPALDA el precio que se va a
      // mostrar — `desde_entrada`/`fecha_ida`/`fecha_regreso`/`noches` de
      // ESTA MISMA fila real (nunca el `desde_entrada_doble` del resumen,
      // leído antes en una consulta separada: una republicación puede
      // cambiar cuál noche quedó como la más barata sin cambiar la clave de
      // combo, y el cierre debe seguir a esa noche, no a la vieja).
      const filaCierre = combo ? {
        modulo: combo.modulo, hotel_id: combo.hotelId, categoria: combo.categoria, acomodacion: acom,
        fecha_ida: combo.fechaIda, fecha_regreso: combo.fechaRegreso, noches: combo.noches, desde_entrada: combo.desdeEntrada,
      } : null;
      const cerrado = !!filaCierre && esFilaSujetaACierre(filaCierre) && filaCerradaPorCierre(filaCierre, resCierres.porHotel.get(f.hotel_id));
      // #1 (identidad de vigencia): el importe (ya resuelto para infante,
      // ver `leerProcedenciaPorCombo`) Y la moneda que se publican son los de
      // ESTA MISMA fila (leída junto con su procedencia), NUNCA los que trajo
      // el resumen (leído antes, en una consulta separada) — una
      // republicación entre ambas lecturas nunca valida un importe/moneda
      // viejos con una identidad nueva.
      if (identidadOk && !cerrado) {
        sobrevivioAlguno = true;
        out = { ...out, [campo]: combo!.importeAplicable };
        if (combo!.moneda != null) monedasVistas.add(combo!.moneda);
        publicacionesVistas.add(combo!.publicacion);
        // "Vencimiento efectivo" de ESTE precio sobreviviente — mismo
        // criterio que `filtrarTarifarioVencidas` (menor `compra_fin` entre
        // las vigencias que lo generaron), acumulado TANTO en el de esta
        // FILA (`vigenteHastaFila`) como en el AGREGADO de todo el módulo
        // (`vigenteHasta`, el MENOR de todas las filas).
        let instantePropio: number | null = menorInstante(topeExterno, vigentePorAcomFila[acom] ?? null);
        for (const id of idsDeProcedencia(combo!.procedencia)) {
          const instante = finVigenciaInstante(porId.get(id)?.compra_fin ?? null);
          instantePropio = menorInstante(instantePropio, instante);
          vigenteHastaFila = menorInstante(vigenteHastaFila, instante);
          vigenteHasta = menorInstante(vigenteHasta, instante);
        }
        vigentePorAcomFila[acom] = instantePropio;
        // #1 (identidad de vigencia, porción terrestre): `desde_entrada_doble`
        // es el testigo que acompaña EL PRECIO de doble en la tarjeta ("desde
        // $X, entrada el …") — si el precio cambió (republicación), el
        // testigo debe ser el de ESTA MISMA fila, nunca el viejo del resumen
        // (mostrar un precio nuevo con una entrada vieja es la misma mezcla
        // que mostrar un precio viejo con una procedencia nueva). Si la fila
        // fresca no trae su propio testigo, se limpia igual — nunca se
        // conserva el viejo por defecto.
        if (acom === "doble") out = { ...out, desde_entrada_doble: combo!.desdeEntrada };
      } else {
        out = { ...out, [campo]: null };
        // La doble desapareció (fuente vencida, cerrada o no verificable): su testigo deja de significar nada, se limpia con ella.
        if (acom === "doble") out = { ...out, desde_entrada_doble: null };
        // Sin precio, su tope deja de significar nada — nunca se conserva un `vigentePorAcom` de una acomodación que ya se anuló.
        delete vigentePorAcomFila[acom];
      }
    }
    if (!sobrevivioAlguno) continue;
    // Mezcla de publicaciones (identidad verificable, nunca inferida del importe/moneda): se omite la fila ENTERA hasta recargar.
    if (publicacionesVistas.size > 1) continue;
    if (monedasVistas.size > 1) continue; // defensivo: no debería divergir de publicacionesVistas, pero nunca se muestra una fila con monedas mezcladas.
    if (monedasVistas.size === 1) out = { ...out, moneda: [...monedasVistas][0] };
    out = { ...out, vigente_hasta: vigenteHastaFila, vigentePorAcom: vigentePorAcomFila };
    depuradas.push(recalcularDesdeResumen(out));
  }
  return { filas: depuradas, error: null, vigenteHasta };
}
