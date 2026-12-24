import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { ProgramaResumen } from "@/app/tarifario/TarifarioPublic";
import {
  calcularPvpAcomodacionSalida,
  resolverValorReglaAcomodacion,
  type ModoBaseComisionable,
  type ModalidadMk,
} from "./calc/programaPrecio.ts";
// #461 (migración 360) — modalidad de matriz "Precio de venta del proveedor":
// reutiliza la MISMA `precioUnitarioCategoria` que decide el precio al
// reservar (lib/programas/precioReserva57.ts, módulo puro de la "regla
// única" de #57), para que la ficha pública/el resumen nunca puedan mostrar
// un PVP distinto al que de verdad cobra `reservarProgramaInterno`.
import { precioUnitarioCategoria, precioUnitarioSalida, pvpPublicoConAsistencia, diasAsistencia, type ProgramaPrecioCabecera, type SalidaPrecio } from "./programas/precioReserva57.ts";
// #461 (ronda 16b): la asistencia es parte de la tarifa PÚBLICA y la decide la CONFIGURACIÓN guardada de servicios (incluida / obligatoria / por día). La lectura (service_role) se hace con import dinámico para no cargar
// el cliente administrador en los módulos puros. FALLA CERRADO: sin configuración legible el programa queda «no disponible» (sin importe), nunca con un número adivinado.
import { ventaAsistenciaPublicaPersona, type ConfigAsistenciaPublica } from "./programas/asistenciaPublica461.ts";
type CfgAsistencia = { porPrograma: Map<number, ConfigAsistenciaPublica>; hayNoDisponibles: boolean };
async function configAsistencia(prog: { id: number; modo_precio_matriz?: string | null }[]): Promise<CfgAsistencia> {
  const ids = prog.filter((p) => p.modo_precio_matriz === "pvp_proveedor").map((p) => p.id);
  if (!ids.length) return { porPrograma: new Map(), hayNoDisponibles: false };
  const { cargarConfigAsistenciaPublica } = await import("./programas/asistenciaCubierta461.ts");
  return cargarConfigAsistenciaPublica(ids);
}
/** Importe por persona que la tarifa pública suma por asistencia en una oferta (ventana); `null` = sin importe publicable. En la modalidad de neto no suma nada. */
function extraPublico(cfg: CfgAsistencia, p: { id: number; moneda: string; pct_mk: number; pct_fee_tarjeta?: number | null; asistencia_medica_dia?: number | null; modo_precio_matriz?: string | null }, ventana: { desde: string | null; hasta: string | null; dias: number | null; noches: number | null }): number | null {
  if (p.modo_precio_matriz !== "pvp_proveedor") return 0;
  return ventaAsistenciaPublicaPersona(cfg.porPrograma.get(p.id) ?? { tipo: "no_disponible" }, p, ventana);
}
// `pvpPrograma`/`PvpOpciones` viven en lib/calc/programaPrecio.ts (revisión de
// PR #277, defecto 5: ese módulo no tiene imports con alias `@/`, así que
// node:test lo puede importar directo y ejecutar el MOTOR REAL en vez de una
// copia textual mantenida a mano en el archivo de pruebas). Re-exportados acá
// para no romper ningún call-site existente (todos siguen importando de
// "@/lib/programas" como siempre).
export { pvpPrograma, type PvpOpciones } from "./calc/programaPrecio.ts";
import { pvpPrograma, type PvpOpciones } from "./calc/programaPrecio.ts";

type SB = SupabaseClient<Database>;
type ProgramaRow = Database["public"]["Tables"]["programas"]["Row"];

/** Largo máximo del alojamiento previsto (coincide con el CHECK de la migración 212). */
export const ALOJAMIENTO_PREVISTO_MAX = 200;

/** Texto libre opcional: recorta, colapsa vacío a null y respeta el máximo. */
export function limpiarAlojamientoPrevisto(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, ALOJAMIENTO_PREVISTO_MAX) : null;
}

/** Solo markup: neto / (1 - mk). Se mantiene para compatibilidad. */
export function pvpDesdeNeto(neto: number, pctMk: number): number {
  const mk = Number(pctMk) || 0;
  return mk > 0 && mk < 1 ? Math.round(neto / (1 - mk)) : Math.round(neto);
}

/**
 * Resumen de programas para el tarifario (con precio "desde" en PVP).
 *
 * ⚠️ Modalidad de MK (revisión PR #277, defecto 2). ANTES este resumen leía
 * el `neto` mínimo persistido y llamaba `pvpPrograma(neto, opt)` una sola vez
 * al final — sin mirar la regla comisionable ni la modalidad, así que un
 * programa en la modalidad nueva podía mostrar en la tarjeta "Desde" un
 * precio DISTINTO al que `getProgramaDetalle` mostraba en su ficha, para la
 * MISMA salida/acomodación (la tarjeta usaba el neto histórico tal cual sin
 * recalcular con `calcularNetoProgramaConModalidad`).
 *
 * Ahora, para cada candidato (fila de `programa_precios` en modo categoría, o
 * salida×acomodación en modo salida), se calcula su PVP en el momento — con
 * el camino de SIEMPRE (`pvpPrograma(neto, opt)`, sin 3er argumento) salvo
 * cuando la regla está activa, la modalidad es la nueva Y esa acomodación
 * puntual tiene una tarifa de proveedor cargada, en cuyo caso usa la MISMA
 * `calcularNetoProgramaConModalidad()` que `getProgramaDetalle`/el editor —
 * y el mínimo se toma sobre los PVP resultantes, nunca sobre los netos
 * crudos (`montoSinMarkup` varía por tarifa, así que comparar netos entre
 * candidatos de distinta modalidad/tarifa ya no garantiza el mismo orden que
 * comparar sus PVP finales).
 *
 * Para las filas que NO califican (modo categoría siempre; modo salida sin
 * tarifa de proveedor, con la regla apagada, o en modalidad histórica) el
 * camino es EXACTAMENTE el de antes — mismo `opt` (con `dias` de CABECERA,
 * nunca el de la salida puntual, tal como calculaba siempre este resumen) y
 * la MISMA llamada a `pvpPrograma`; como esa función es monótona no-
 * decreciente en `neto` para un `opt` fijo, calcular su PVP por candidato y
 * tomar el mínimo da el MISMO número, byte a byte, que el código viejo
 * (mínimo neto → un solo `pvpPrograma` al final).
 */
export type ResultadoProgramasResumen = {
  programas: ProgramaResumen[];
  /**
   * `null` = sin error. Si la consulta CRÍTICA de `programas` falla
   * técnicamente, `programas` viene `[]` (igual que "sin programas activos")
   * pero `error` trae el error crudo para que el caller distinga los dos
   * casos y loguee resultado=error en vez de "ok" — revisión posterior,
   * defecto "RESULTADOS OK FALSOS" (getProgramasResumen nombrada
   * explícitamente). Si `programas` sí resuelve pero alguna de las
   * consultas de ENRIQUECIMIENTO (categorías, ciudades, precios, salidas)
   * falla, `programas` viene con esa parte degradada best-effort (ciudades
   * vacías y/o sin "Desde" calculado — nunca un precio INVENTADO) y `error`
   * trae el primer error encontrado, en el mismo orden en que se consultan.
   */
  error: unknown;
};

/** Resumen de programas para el tarifario (con precio "desde" en PVP). */
export async function getProgramasResumen(sb: SB, soloPublicados = true): Promise<ResultadoProgramasResumen> {
  let q = sb
    .from("programas")
    .select(
      "id, nombre, subtitulo, dias, noches, vigencia_desde, vigencia_hasta, moneda, pct_mk, pct_fee_tarjeta, asistencia_medica_dia, publicado, destino_fijo_id, programa_destinos_fijos(id, nombre, es_provisional), desde_precio, incluye_aereo, tipo_transporte, portada_url, regla_comisionable, regla_comisionable_modalidad_mk, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision, regla_comisionable_impuesto_por_acomodacion, modo_precio_matriz"
    )
    .eq("activo", true);
  // Visibilidad pública (migración 213): publicado Y con destino fijo asignado.
  // Un programa sin destino sigue visible en el panel interno (soloPublicados=false).
  if (soloPublicados) q = q.eq("publicado", true).not("destino_fijo_id", "is", null);
  const { data: programas, error: errorProgramas } = await q.order("nombre");
  if (errorProgramas) return { programas: [], error: errorProgramas };
  if (!programas?.length) return { programas: [], error: null };

  // ⚠️ Revisión posterior — defecto "OPTIMIZACIÓN INTERNA INCOMPLETA"
  // (getProgramasResumen nombrada explícitamente): `categorias`, `ciudades`
  // y `salidas` dependen SOLO de `ids` (el id de programa), NUNCA del
  // resultado de otra — antes corrían las 4 restantes en secuencia. Ahora
  // las tres arrancan JUNTAS; `precios` sí depende de `catIds` (que sale de
  // `categorias`), así que se queda en su propio paso, después.
  const programaById = new Map(programas.map((p) => [p.id, p]));
  const ids = programas.map((p) => p.id);
  const cfgAsis = await configAsistencia(programas as { id: number; modo_precio_matriz?: string | null }[]);
  // Un programa con alguna oferta SIN importe publicable no publica «Desde» (no se anuncia un mínimo parcial).
  const sinImporte = new Set<number>();
  const [
    { data: cats, error: errorCats },
    { data: ciudadesRows, error: errorCiudades },
    { data: salidas, error: errorSalidas },
  ] = await Promise.all([
    sb.from("programa_categorias").select("id, programa_id").in("programa_id", ids),
    sb.from("programa_ciudades").select("programa_id, nombre, orden").in("programa_id", ids).order("orden"),
    sb.from("programa_salidas").select("programa_id, noches, fecha_desde, fecha_hasta, neto_sencilla, neto_doble, neto_triple, neto_multiple, neto_nino, bajo_solicitud, tarifa_sencilla, tarifa_doble, tarifa_triple, tarifa_multiple, impuesto_sencilla, impuesto_doble, impuesto_triple, impuesto_multiple, pvp_proveedor_sencilla, pvp_proveedor_doble, pvp_proveedor_triple, pvp_proveedor_multiple, pvp_proveedor_nino").in("programa_id", ids),
  ]);

  const catToProg = new Map<number, number>();
  for (const c of cats ?? []) catToProg.set(c.id, c.programa_id);
  const catIds = [...catToProg.keys()];

  const ciudadesPorProg = new Map<number, string[]>();
  for (const c of ciudadesRows ?? []) {
    const arr = ciudadesPorProg.get(c.programa_id) ?? [];
    if (c.nombre) arr.push(c.nombre);
    ciudadesPorProg.set(c.programa_id, arr);
  }

  const minPvp = new Map<number, number>();
  const setMinPvp = (pid: number, pvp: number) => {
    if (!(pvp > 0)) return;
    const prev = minPvp.get(pid);
    if (prev == null || pvp < prev) minPvp.set(pid, pvp);
  };

  let errorPrecios: unknown = null;
  // Modo "categoría": camino de siempre en modalidad 'neto' (sin tarifa
  // comisionable/modalidad); en 'pvp_proveedor' (#461, migración 360) la
  // celda ya es el PVP — ambos casos los decide `precioUnitarioCategoria`
  // (la MISMA función que usa `reservarProgramaInterno`), nunca una copia.
  if (catIds.length) {
    // Sin filtro de "no nulo" por columna: cuál de las dos tarifas (`neto` o
    // `pvp_proveedor`) importa depende de `modo_precio_matriz`, así que se
    // trae la fila completa y `precioUnitarioCategoria` decide — es la misma
    // función que usa `getProgramaDetalle`/`reservarProgramaInterno`, nunca
    // una condición duplicada acá (y evita depender de `.or()` en cualquier
    // capa que envuelva al cliente de Supabase, p. ej. en pruebas).
    const { data: precios, error: ePrecios } = await sb
      .from("programa_precios")
      .select("categoria_id, acomodacion, neto, bajo_solicitud, pvp_proveedor")
      .in("categoria_id", catIds)
      .eq("acomodacion", "doble"); // «Desde» (TASKS #92): solo la tarifa DOBLE
    errorPrecios = ePrecios;
    for (const row of precios ?? []) {
      const pid = catToProg.get(row.categoria_id);
      if (pid == null) continue;
      const p = programaById.get(pid);
      if (!p) continue;
      const u = precioUnitarioCategoria(p as ProgramaPrecioCabecera, row);
      // «Desde» PÚBLICO: la tarifa del programa + su asistencia por día (la misma venta por persona que cobra la reserva).
      if (u) {
        const v = pvpPublicoConAsistencia(u.pvp, extraPublico(cfgAsis, p as never, { desde: p.vigencia_desde ?? null, hasta: p.vigencia_hasta ?? null, dias: p.dias, noches: p.noches ?? null }));
        if (v == null) sinImporte.add(pid); else setMinPvp(pid, v);
      }
    }
  }

  // Modo "salida": por acomodación, con tarifa de proveedor si la modalidad
  // nueva la requiere (ver comentario de la función). `salidas` ya viene del
  // Promise.all de arriba (con `noches` y las `tarifa_*` del proveedor).
  const ACOM_RESUMEN: [
    "neto_sencilla" | "neto_doble" | "neto_triple" | "neto_multiple" | "neto_nino",
    ("tarifa_sencilla" | "tarifa_doble" | "tarifa_triple" | "tarifa_multiple") | null,
    ("impuesto_sencilla" | "impuesto_doble" | "impuesto_triple" | "impuesto_multiple") | null,
  ][] = [
    ["neto_doble", "tarifa_doble", "impuesto_doble"],
    ["neto_triple", "tarifa_triple", "impuesto_triple"],
    ["neto_multiple", "tarifa_multiple", "impuesto_multiple"],
    ["neto_sencilla", "tarifa_sencilla", "impuesto_sencilla"],
    ["neto_nino", null, null],
  ];
  for (const s of salidas ?? []) {
    if (s.bajo_solicitud) continue;
    const p = programaById.get(s.programa_id);
    if (!p) continue;
    // #461 (364): «Precio de venta del proveedor» — el «Desde» es la tarifa DOBLE tal cual (sin markup/fee/asistencia), decidida por la MISMA función que la reserva.
    if (p.modo_precio_matriz === "pvp_proveedor") {
      const u = precioUnitarioSalida(p as ProgramaPrecioCabecera, s as SalidaPrecio, "doble");
      if (u) {
        const v = pvpPublicoConAsistencia(u.pvp, extraPublico(cfgAsis, p as never, { desde: s.fecha_desde ?? null, hasta: s.fecha_hasta ?? null, dias: diasAsistencia(p as ProgramaPrecioCabecera, s.noches), noches: s.noches ?? p.noches ?? null }));
        if (v == null) sinImporte.add(s.programa_id); else setMinPvp(s.programa_id, v);
      }
      continue;
    }
    const reglaActiva = p.regla_comisionable === true;
    const modalidadMk: ModalidadMk = p.regla_comisionable_modalidad_mk === "base_neta_impuestos_al_final" ? "base_neta_impuestos_al_final" : "historica";
    const reglaModo = (p.regla_comisionable_modo as ModoBaseComisionable) || "pct";
    const reglaValor = Number(p.regla_comisionable_valor) || 0;
    const reglaPctComision = Number(p.regla_comisionable_pct_comision) || 0;
    const impuestoPorAcomodacion = p.regla_comisionable_impuesto_por_acomodacion === true;
    // Camino viejo: SIEMPRE `dias` de cabecera (nunca las noches de la salida
    // puntual) — así calculaba este resumen desde antes de la 161, se
    // conserva byte a byte para todo lo que no califica para la modalidad
    // nueva. El camino nuevo sí usa las noches de la salida, para que la
    // tarjeta "Desde" coincida con `getProgramaDetalle`/`pvpDeSalida`.
    const optVieja: PvpOpciones = { pctMk: p.pct_mk, asistenciaDia: p.asistencia_medica_dia, dias: p.dias, pctFee: p.pct_fee_tarjeta, moneda: p.moneda };
    const optNueva: PvpOpciones = { ...optVieja, dias: s.noches != null ? s.noches : p.dias };

    for (const [netoCol, tarifaCol, impuestoCol] of ACOM_RESUMEN) {
      // «Desde» (TASKS #92): de la salida solo cuenta la acomodación DOBLE; sencilla/triple/múltiple/niño nunca fijan el mínimo.
      if (netoCol !== "neto_doble") continue;
      const neto = s[netoCol] as number | null;
      const tarifa = tarifaCol ? (s[tarifaCol] as number | null) : null;
      const usaTarifaProveedor = tarifa != null && Number.isFinite(Number(tarifa)) && Number(tarifa) > 0;
      const reglaValorAcomodacion = usaTarifaProveedor
        ? resolverValorReglaAcomodacion({
            modo: reglaModo,
            valorGeneral: reglaValor,
            impuestoPorAcomodacion,
            impuestoAcomodacion: impuestoCol ? (s[impuestoCol] as number | null) : null,
          })
        : reglaValor;
      if (reglaValorAcomodacion == null) continue;
      // La FÓRMULA (¿histórica o modalidad nueva?) la decide ÚNICAMENTE
      // `calcularPvpAcomodacionSalida` — lo único que se resuelve acá es
      // CUÁL `opt` (con qué `dias`) pasarle, porque este resumen usa un
      // fallback de días distinto entre el camino histórico y el nuevo (ver
      // comentario de la función arriba). Se repite la MISMA condición de
      // calificación que usa la función pura internamente — no es la
      // fórmula, es solo "cuál de los dos `opt` corresponde".
      const calificaNueva =
        reglaActiva && modalidadMk === "base_neta_impuestos_al_final" && tarifa != null && Number.isFinite(Number(tarifa)) && Number(tarifa) > 0;
      const pvp = calcularPvpAcomodacionSalida({
        neto,
        tarifa,
        reglaActiva,
        reglaModo,
        reglaValor: reglaValorAcomodacion,
        reglaPctComision,
        modalidadMk,
        opt: calificaNueva ? optNueva : optVieja,
      });
      if (pvp != null) setMinPvp(s.programa_id, pvp);
    }
  }

  const resultado = programas.map((p) => {
    const pvpMin = sinImporte.has(p.id) ? undefined : minPvp.get(p.id);
    // «Desde» (TASKS #92): SOLO el PVP de una DOBLE publicable. El desde_precio manual de la cabecera se conserva como dato
    // histórico pero no se rotula «Desde» en ninguna superficie pública (no está vinculado a una DOBLE); sin DOBLE → null.
    return {
      id: p.id,
      nombre: p.nombre,
      subtitulo: p.subtitulo,
      dias: p.dias,
      noches: p.noches,
      moneda: p.moneda,
      desde_pvp: pvpMin != null ? pvpMin : null,
      tipo_transporte: (p.tipo_transporte as "ninguno" | "aereo" | "terrestre" | undefined) ?? (p.incluye_aereo ? "aereo" : "ninguno"),
      portada_url: p.portada_url ?? null,
      ciudades: ciudadesPorProg.get(p.id) ?? [],
      // Destino fijo comercial (migración 213): lo que ofrece y compara el filtro público.
      destino: (p.programa_destinos_fijos as unknown as { id: number; nombre: string; es_provisional?: boolean | null } | null) ?? null,
    };
  });

  return { programas: resultado, error: errorCats ?? errorCiudades ?? errorPrecios ?? errorSalidas ?? null };
}

export type ProgramaDetalle = {
  programa: ProgramaRow;
  /** La configuración de asistencia no se pudo leer o resolver: las tarifas públicas NO tienen importe (`pvpPublico` null). Se muestra «no disponible», nunca un número adivinado ni el error crudo. */
  tarifaPublicaNoDisponible?: boolean;
  proveedorNombre: string | null;
  /** Destino fijo comercial (migración 213); null = sin destino (oculto del tarifario público). */
  destinoFijo: { id: number; nombre: string; es_provisional?: boolean | null } | null;
  ciudades: { id: number; nombre: string; codigo_iata: string | null; noches: number; alojamiento_previsto: string | null }[];
  dias: { dia: number; tipo_tramo: "dia" | "traslado_previo" | "traslado_posterior"; titulo: string | null; desayuno: boolean; almuerzo: boolean; cena: boolean; descripcion: string | null }[];
  categorias: {
    id: number;
    nombre: string | null;
    hoteles: { ciudad: string; hotel: string | null }[];
    precios: { acomodacion: string; neto: number | null; pvp: number | null; /** Tarifa PÚBLICA por persona: `pvp` + la asistencia por día del programa (modalidad «Precio de venta del proveedor»). Solo para mostrar. */ pvpPublico?: number | null; bajo_solicitud: boolean }[];
  }[];
  salidas: {
    id: number;
    etiqueta: string | null;
    fecha_desde: string | null;
    fecha_hasta: string | null;
    noches: number | null;
    columna: string | null;
    precios: { acomodacion: string; neto: number | null; pvp: number | null; pvpPublico?: number | null }[];
    bajo_solicitud: boolean;
  }[];
  inclusiones: { ciudad: string | null; tipo: string; texto: string }[];
  tours: { ciudad: string | null; nombre: string; precio: number | null; min_pax: number; dias_operacion: string | null; descripcion: string | null }[];
  blackouts: { fecha_inicio: string | null; fecha_fin: string | null; motivo: string | null; ciudad: string | null; alcance: string }[];
};

/** Detalle completo de un programa (para la vitrina pública y para reservar). */
export async function getProgramaDetalle(sb: SB, id: number): Promise<ProgramaDetalle | null> {
  const { data: programa } = await sb
    .from("programas")
    .select("*, proveedores!programas_proveedor_id_fkey(nombre), programa_destinos_fijos(id, nombre, es_provisional)")
    .eq("id", id)
    .maybeSingle();
  if (!programa) return null;
  const proveedorNombre = (programa.proveedores as unknown as { nombre: string } | null)?.nombre ?? null;
  const prow = programa as ProgramaRow;
  const cfgDet = await configAsistencia([{ id, modo_precio_matriz: prow.modo_precio_matriz }]);
  let tarifaPublicaNoDisponible = false;
  const extraDe = (ventana: { desde: string | null; hasta: string | null; dias: number | null; noches: number | null }) => { const x = extraPublico(cfgDet, prow as never, ventana); if (x == null) tarifaPublicaNoDisponible = true; return x; };
  const pvpOpt: PvpOpciones = {
    pctMk: prow.pct_mk,
    asistenciaDia: prow.asistencia_medica_dia,
    dias: prow.dias,
    pctFee: prow.pct_fee_tarjeta,
    moneda: prow.moneda,
  };

  const [{ data: ciudades }, { data: dias }, { data: categorias }, { data: hoteles }, { data: precios }, { data: salidasRaw }, { data: inclusiones }, { data: tours }, { data: blackouts }] =
    await Promise.all([
      sb.from("programa_ciudades").select("id, nombre, codigo_iata, noches, alojamiento_previsto").eq("programa_id", id).order("orden"),
      sb.from("programa_dias").select("dia, tipo_tramo, titulo, desayuno, almuerzo, cena, descripcion").eq("programa_id", id).order("dia"),
      sb.from("programa_categorias").select("id, nombre, orden").eq("programa_id", id).order("orden"),
      sb.from("programa_categoria_hoteles").select("categoria_id, ciudad, hotel, orden").order("orden"),
      sb.from("programa_precios").select("categoria_id, acomodacion, neto, bajo_solicitud, pvp_proveedor"),
      sb.from("programa_salidas").select("id, etiqueta, fecha_desde, fecha_hasta, noches, columna, neto_sencilla, neto_doble, neto_triple, neto_multiple, neto_nino, bajo_solicitud, tarifa_sencilla, tarifa_doble, tarifa_triple, tarifa_multiple, impuesto_sencilla, impuesto_doble, impuesto_triple, impuesto_multiple, pvp_proveedor_sencilla, pvp_proveedor_doble, pvp_proveedor_triple, pvp_proveedor_multiple, pvp_proveedor_nino").eq("programa_id", id).order("orden"),
      sb.from("programa_inclusiones").select("ciudad, tipo, texto").eq("programa_id", id).order("orden"),
      sb.from("programa_tours").select("ciudad, nombre, precio, min_pax, dias_operacion, descripcion").eq("programa_id", id).order("orden"),
      sb.from("programa_blackouts").select("fecha_inicio, fecha_fin, motivo, ciudad, alcance").eq("programa_id", id).order("fecha_inicio"),
    ]);

  const catIds = new Set((categorias ?? []).map((c) => c.id));
  const cats = (categorias ?? []).map((c) => ({
    id: c.id,
    nombre: c.nombre,
    hoteles: (hoteles ?? [])
      .filter((h) => h.categoria_id === c.id)
      .map((h) => ({ ciudad: h.ciudad, hotel: h.hotel })),
    precios: (precios ?? [])
      .filter((p) => p.categoria_id === c.id)
      // Descarta tarifas en 0/negativas (no son acomodaciones reales): así no
      // generan columnas fantasma con solo el costo de asistencia/fee. Las "a
      // solicitud" sí se conservan (sin precio). Cuál de las dos tarifas
      // cuenta (`neto` o `pvp_proveedor`, #461 migración 360) depende de
      // `modo_precio_matriz` — se filtra por "trae alguna" y se deja decidir
      // a `precioUnitarioCategoria`, nunca duplicando esa condición acá.
      .filter((p) => p.bajo_solicitud || (p.neto != null && p.neto > 0) || (p.pvp_proveedor != null && p.pvp_proveedor > 0))
      .map((p) => {
        const u = precioUnitarioCategoria(prow, p);
        return {
          acomodacion: p.acomodacion,
          neto: p.neto,
          pvp: u ? u.pvp : null,
          pvpPublico: u ? pvpPublicoConAsistencia(u.pvp, extraDe({ desde: prow.vigencia_desde ?? null, hasta: prow.vigencia_hasta ?? null, dias: prow.dias, noches: prow.noches ?? null })) : null,
          bajo_solicitud: p.bajo_solicitud,
        };
      }),
  }));
  void catIds;

  // Salidas (modo de precio por fecha). El PVP usa las noches de la salida
  // (variables) para el componente de asistencia médica; si no hay, cae a la
  // cabecera. Niño = nino (sin tarifa de proveedor — migración 151, se ajusta
  // directo, nunca pasa por la calculadora de modalidad).
  //
  // ⚠️ Modalidad de MK (migración 161): con `regla_comisionable` activa Y
  // modalidad 'base_neta_impuestos_al_final' Y una TARIFA de proveedor
  // cargada para esa acomodación puntual (no toda salida/acomodación la
  // tiene — "una acomodación sin tarifa del proveedor no se toca", mismo
  // criterio de la 151), se RECALCULA en caliente con
  // `calcularNetoProgramaConModalidad()` (la MISMA función pura que usa el
  // editor en vivo y la validación) en vez de leer `neto_x` tal cual — así el
  // %MK vigente del programa siempre se aplica correctamente, sin depender de
  // que `neto_x` (persistido, semántica histórica) se haya recalculado. Sin
  // tarifa cargada, o con la regla apagada, o en modalidad histórica: el
  // camino es EXACTAMENTE el de siempre (`pvpPrograma(neto, optSalida)`, sin
  // el 3er argumento) — cero cambio de comportamiento.
  const reglaActiva = prow.regla_comisionable === true;
  const modalidadMk: ModalidadMk = prow.regla_comisionable_modalidad_mk === "base_neta_impuestos_al_final" ? "base_neta_impuestos_al_final" : "historica";
  const reglaModo = (prow.regla_comisionable_modo as ModoBaseComisionable) || "pct";
  const reglaValor = Number(prow.regla_comisionable_valor) || 0;
  const reglaPctComision = Number(prow.regla_comisionable_pct_comision) || 0;
  const impuestoPorAcomodacion = prow.regla_comisionable_impuesto_por_acomodacion === true;

  const ACOM_SALIDA: [
    string,
    "neto_sencilla" | "neto_doble" | "neto_triple" | "neto_multiple" | "neto_nino",
    ("tarifa_sencilla" | "tarifa_doble" | "tarifa_triple" | "tarifa_multiple") | null,
    ("impuesto_sencilla" | "impuesto_doble" | "impuesto_triple" | "impuesto_multiple") | null,
  ][] = [
    ["sencilla", "neto_sencilla", "tarifa_sencilla", "impuesto_sencilla"],
    ["doble", "neto_doble", "tarifa_doble", "impuesto_doble"],
    ["triple", "neto_triple", "tarifa_triple", "impuesto_triple"],
    ["multiple", "neto_multiple", "tarifa_multiple", "impuesto_multiple"],
    ["nino", "neto_nino", null, null],
  ];
  const pvpDeSalida = (
    s: NonNullable<typeof salidasRaw>[number],
    neto: number,
    optSalida: PvpOpciones,
    tarifaCol: ("tarifa_sencilla" | "tarifa_doble" | "tarifa_triple" | "tarifa_multiple") | null,
    impuestoCol: ("impuesto_sencilla" | "impuesto_doble" | "impuesto_triple" | "impuesto_multiple") | null
  ): number | null => {
    // `neto` ya viene validado > 0 por el único call-site (más abajo), así
    // que `calcularPvpAcomodacionSalida` nunca devuelve null acá — el `?? 0`
    // es defensivo, no un camino real.
    const tarifa = tarifaCol ? (s[tarifaCol] as number | null) : null;
    const usaTarifaProveedor = tarifa != null && Number.isFinite(Number(tarifa)) && Number(tarifa) > 0;
    const reglaValorAcomodacion = usaTarifaProveedor
      ? resolverValorReglaAcomodacion({
          modo: reglaModo,
          valorGeneral: reglaValor,
          impuestoPorAcomodacion,
          impuestoAcomodacion: impuestoCol ? (s[impuestoCol] as number | null) : null,
        })
      : reglaValor;
    if (reglaValorAcomodacion == null) return null;
    return calcularPvpAcomodacionSalida({
      neto,
      tarifa,
      reglaActiva,
      reglaModo,
      reglaValor: reglaValorAcomodacion,
      reglaPctComision,
      modalidadMk,
      opt: optSalida,
    });
  };
  const salidas = (salidasRaw ?? []).map((s) => {
    const optSalida: PvpOpciones = { ...pvpOpt, dias: s.noches != null ? s.noches : prow.dias };
    return {
      id: s.id,
      etiqueta: s.etiqueta,
      fecha_desde: s.fecha_desde,
      fecha_hasta: s.fecha_hasta,
      noches: s.noches,
      columna: s.columna,
      bajo_solicitud: s.bajo_solicitud,
      // #461 (364): con «Precio de venta del proveedor» el PVP es la celda ingresada (niño incluido) y `neto` el neto a pagar al proveedor; lo decide `precioUnitarioSalida` (la misma función que la reserva).
      precios: prow.modo_precio_matriz === "pvp_proveedor"
        ? ACOM_SALIDA.flatMap(([acom]) => {
            const u = s.bajo_solicitud ? null : precioUnitarioSalida(prow as ProgramaPrecioCabecera, s as SalidaPrecio, acom);
            return u ? [{ acomodacion: acom, neto: u.neto, pvp: u.pvp, pvpPublico: pvpPublicoConAsistencia(u.pvp, extraDe({ desde: s.fecha_desde ?? null, hasta: s.fecha_hasta ?? null, dias: diasAsistencia(prow as ProgramaPrecioCabecera, s.noches), noches: s.noches ?? prow.noches ?? null })) }] : [];
          })
        : ACOM_SALIDA.map(([acom, col, tarifaCol, impuestoCol]) => {
        const neto = s[col] as number | null;
        return {
          acomodacion: acom,
          neto,
          pvp: neto != null && neto > 0 && !s.bajo_solicitud ? pvpDeSalida(s, neto, optSalida, tarifaCol, impuestoCol) : null,
        };
      }).filter((p) => p.neto != null && p.neto > 0),
    };
  });

  return {
    programa: programa as ProgramaRow,
    ...(tarifaPublicaNoDisponible ? { tarifaPublicaNoDisponible: true } : {}),
    proveedorNombre,
    destinoFijo: (programa.programa_destinos_fijos as unknown as { id: number; nombre: string; es_provisional?: boolean | null } | null) ?? null,
    ciudades: ciudades ?? [],
    dias: dias ?? [],
    categorias: cats,
    salidas,
    inclusiones: inclusiones ?? [],
    // El tour se monta en NETO; se publica con el mismo markup/fee del programa
    // (sin asistencia médica, que es propia del paquete base, no del tour suelto).
    tours: (tours ?? []).map((t) => ({
      ...t,
      precio: t.precio != null && t.precio > 0 ? pvpPrograma(t.precio, { ...pvpOpt, asistenciaDia: 0, dias: 0 }) : t.precio,
    })),
    blackouts: blackouts ?? [],
  };
}
