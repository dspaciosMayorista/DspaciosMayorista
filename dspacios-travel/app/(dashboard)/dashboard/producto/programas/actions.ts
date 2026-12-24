"use server";

import { createClient } from "@/lib/supabase/server";
import { validarNochesViaje, validarNochesAlEditar } from "@/lib/reglas/duracionViaje";
import { revalidatePath } from "next/cache";
import { parsearPrograma } from "@/lib/programasImport";
import { limpiarAlojamientoPrevisto } from "@/lib/programas";
import { salidaTieneContenido, tieneImpuestoAcomodacionNegativo, tieneTarifaNegativa } from "@/lib/programas/salidasGuardado";
import { validarHotelesParaGuardar, errorModoHotelConAereo, nochesIncluidasPrograma, esFechaIso, sumarDiasIso, MODALIDADES_SERVICIOS, CLAVES_TARIFA, type PorAcom, type ClaveTarifa, type ModalidadServicios, type BaseHotelFila, type NocheTarifaFila, type DiaItinerario, type HotelEstancia } from "@/lib/programas/estanciaHotel88";
import { calcularVistaPrevia, type VistaPrevia } from "@/lib/programas/vistaPrevia409";
import { normalizarCategoriaServicio } from "@/lib/reservar/serviciosPaquete";
import { validarBlackoutsParaGuardar, filaBlackoutVacia, blackoutQueAplica, mensajeBlackout, rangoViaje, type BlackoutPrograma } from "@/lib/programas/blackouts409";
import { estadoItinerario } from "@/lib/programas/estanciaHotel88";
import { miRol, puedeEscribir } from "@/lib/roles";
import { mensajeErrorPrograma } from "@/lib/programas/erroresDb";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database";
import { leerTemporadasServicio, vigenciasConFranjas } from "@/lib/reservar/temporadasServicio";
import { trasladosPorAlcance } from "@/lib/servicios/alcanceContexto";
import { validarConfigServicios, type ConfigServicioPrograma, type OrigenServicioPrograma, type ServicioCatalogo } from "@/lib/programas/serviciosAdicionales461";
import { cargarCatalogoHoteles88, type CatalogoHoteles88 } from "@/lib/programas/estanciaHotelDatos88";
import { resolverValorReglaAcomodacion, validarReglaComisionable, validarTarifaModalidad, esModalidadMkValida, type ModalidadMk } from "@/lib/calc/programaPrecio";
import {
  validarCondicionPago,
  validarRestriccionComercialCatalogo,
  type CondicionPagoEntrada,
  type CondicionPagoPersistible,
} from "@/lib/cotizacion/condicionPagoCatalogo";

type Result = { ok: true; id?: number } | { ok: false; error: string };
/**
 * Guardar hoteles devuelve los ids reales EN EL ORDEN ENVIADO: el formulario debe reemplazar los hoteles recién creados (sin id) para no reenviarlos como nuevos.
 * `ids: null` = SÍ se guardó, pero no se pudieron confirmar los ids (falló la lectura o no cuadra lo leído): nunca es un error de guardado, y el formulario debe
 * recargar el catálogo guardado antes de permitir otro guardado.
 */
export type ResultHoteles = { ok: true; ids: number[] | null } | { ok: false; error: string };

const oNull = (s?: string | null) => (s && String(s).trim() !== "" ? String(s).trim() : null);
const num = (v: unknown) => {
  // OJO: Number("") === 0 en JS. Un campo vacío NO es 0 → debe ser null, o se
  // guardaría una tarifa de 0 (que luego inventa precios fantasma con asistencia/fee).
  if (v == null || (typeof v === "string" && v.trim() === "")) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function rev(id: number | string) {
  revalidatePath(`/dashboard/producto/programas/${id}`);
  revalidatePath("/dashboard/producto/programas");
  revalidatePath("/tarifario");
  revalidatePath("/dashboard/tarifario");
}

// ── Cabecera ────────────────────────────────────────────────────────────────
export type CabeceraInput = {
  nombre: string;
  proveedorId: number | null;
  subtitulo: string;
  dias: number | null;
  noches: number | null;
  moneda: string;
  salidas: string;
  vigenciaDesde: string;
  vigenciaHasta: string;
  minPax: number | null;
  maxPax: number | null;
  pctMk: number;
  pctFeeTarjeta: number;
  /**
   * % (0-1) de la comisión que el PROVEEDOR paga a D'spacios que le corresponde
   * al aliado B2B (migración 355). Default 50% — se muestra/edita como 0-100 en
   * el formulario, igual criterio que `pctMk`/`pctFeeTarjeta`.
   */
  pctParticipacionB2b: number;
  ninoEdadMax: number | null;
  ninoValorServicios: number | null;
  edadNinoMin: number | null;
  edadNinoMax: number | null;
  edadInfanteMax: number | null;
  textoCondiciones: string;
  textoCancelacion: string;
  textoPagos: string;
  notas: string;            // observaciones internas (NO salen en el PDF público)
  highlights: string;       // atractivos del programa, uno por línea
  desdePrecio: number | null;
  tipoTransporte: "ninguno" | "aereo" | "terrestre";
  portadaUrl: string;
  asistenciaMedicaDia: number | null;
  modoPrecio: string;
  videoUrl: string;
  // Condición de pago (migración 164). `condicionPagoTipo` es 'normal'|'pago_total'|
  // 'anticipo_saldo'; `restriccionComercial` solo admite 'normal'|
  // 'promocional_no_reembolsable_no_endosable' (el CHECK real de `programas` NO
  // admite 'no_reembolsable_no_endosable', a diferencia de cotizacion/contrato).
  condicionPagoTipo?: unknown;
  condicionPagoPctInicial?: unknown; // 1–99, no fracción
  condicionPagoDiasSaldo?: unknown;
  restriccionComercial?: unknown;
  /**
   * Destino fijo del programa (migración 213). `undefined` = el cliente no lo envió
   * (formulario viejo): NO se toca la columna al guardar. `null` = sin destino.
   */
  destinoFijoId?: number | null;
  /**
   * Proveedor de la asistencia médica (#88, migración 245). `undefined` = el cliente no lo envió: NO se toca la columna. `null` = sin proveedor.
   * Un programa por hotel y vigencia con asistencia diaria > 0 exige uno para poder reservarse.
   */
  proveedorAsistenciaId?: number | null;
};

function validarCondicionYRestriccionPrograma(
  input: CabeceraInput,
): { ok: true; condicion: CondicionPagoPersistible; restriccion: string } | { ok: false; error: string } {
  const d = input.destinoFijoId;
  if (d !== undefined && d !== null && !(Number.isInteger(d) && d > 0)) return { ok: false, error: "Destino inválido." };
  const pa = input.proveedorAsistenciaId;
  if (pa !== undefined && pa !== null && !(Number.isInteger(pa) && pa > 0)) return { ok: false, error: "Proveedor de la asistencia inválido." };
  // #88: el modo por hotel y vigencia es solo terrestre; la base también lo impide (programas_modo_hotel_terrestre_chk).
  if (input.modoPrecio === "hotel") {
    const aereo = errorModoHotelConAereo({ tipo_transporte: input.tipoTransporte, incluye_aereo: input.tipoTransporte === "aereo" });
    if (aereo) return { ok: false, error: aereo };
  }
  const cp = validarCondicionPago(
    {
      tipo: input.condicionPagoTipo ?? "normal",
      pctInicial: input.condicionPagoPctInicial,
      diasSaldo: input.condicionPagoDiasSaldo,
    } satisfies CondicionPagoEntrada,
    "producto",
  );
  if (!cp.ok) return { ok: false, error: cp.error };
  const rc = validarRestriccionComercialCatalogo(input.restriccionComercial ?? "normal");
  if (!rc.ok) return { ok: false, error: rc.error };
  return { ok: true, condicion: cp.value, restriccion: rc.value };
}

// "uno por línea" (o separado por '|') → array limpio para text[].
function parseHighlights(s: string): string[] {
  return (s || "")
    .split(/\r?\n|\|/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function cabeceraRow(input: CabeceraInput, condicion: CondicionPagoPersistible, restriccion: string) {
  return {
    nombre: input.nombre.trim(),
    proveedor_id: input.proveedorId,
    subtitulo: oNull(input.subtitulo),
    dias: input.dias,
    noches: input.noches,
    moneda: (input.moneda || "USD").toUpperCase(),
    salidas: oNull(input.salidas),
    vigencia_desde: oNull(input.vigenciaDesde),
    vigencia_hasta: oNull(input.vigenciaHasta),
    min_pax: input.minPax,
    max_pax: input.maxPax,
    pct_mk: input.pctMk || 0,
    pct_fee_tarjeta: input.pctFeeTarjeta || 0,
    pct_participacion_b2b: input.pctParticipacionB2b ?? 0.5,
    nino_edad_max: input.ninoEdadMax,
    nino_valor_servicios: input.ninoValorServicios,
    edad_nino_min: input.edadNinoMin ?? 2,
    edad_nino_max: input.edadNinoMax ?? 11,
    edad_infante_max: input.edadInfanteMax ?? 1,
    texto_condiciones: oNull(input.textoCondiciones),
    texto_cancelacion: oNull(input.textoCancelacion),
    texto_pagos: oNull(input.textoPagos),
    notas: oNull(input.notas),
    highlights: parseHighlights(input.highlights),
    desde_precio: input.desdePrecio,
    tipo_transporte: input.tipoTransporte || "ninguno",
    incluye_aereo: input.tipoTransporte === "aereo", // compat, ya no es la fuente de verdad
    portada_url: oNull(input.portadaUrl),
    asistencia_medica_dia: input.asistenciaMedicaDia ?? 0,
    modo_precio: input.modoPrecio === "salida" || input.modoPrecio === "hotel" ? input.modoPrecio : "categoria",
    video_url: oNull(input.videoUrl),
    condicion_pago_tipo: condicion.condicion_pago_tipo,
    condicion_pago_pct_inicial: condicion.condicion_pago_pct_inicial,
    condicion_pago_dias_saldo: condicion.condicion_pago_dias_saldo,
    restriccion_comercial: restriccion,
    // Solo se escribe si el cliente lo manda: un guardado de cabecera nunca borra el destino por omisión.
    ...(input.destinoFijoId === undefined ? {} : { destino_fijo_id: input.destinoFijoId }),
    ...(input.proveedorAsistenciaId === undefined ? {} : { proveedor_asistencia_id: input.proveedorAsistenciaId }),
  };
}

export async function crearPrograma(input: CabeceraInput): Promise<Result> {
  if (!input.nombre.trim()) return { ok: false, error: "El nombre es obligatorio." };
  const v = validarCondicionYRestriccionPrograma(input);
  if (!v.ok) return v;
  if (input.noches != null) { const vN = validarNochesViaje(Number(input.noches)); if (!vN.ok) return vN; } // entrega L
  const sb = await createClient();
  const { data, error } = await sb
    .from("programas")
    .insert(cabeceraRow(input, v.condicion, v.restriccion))
    .select("id")
    .single();
  if (error) return { ok: false, error: mensajeErrorPrograma(error, "crearPrograma") };
  revalidatePath("/dashboard/producto/programas");
  return { ok: true, id: data.id };
}

export async function guardarCabecera(id: number, input: CabeceraInput): Promise<Result> {
  if (!input.nombre.trim()) return { ok: false, error: "El nombre es obligatorio." };
  const v = validarCondicionYRestriccionPrograma(input);
  if (!v.ok) return v;
  const sb = await createClient();
  // Entrega L: si cambian las noches, respetan la estadía máxima (un programa antiguo que ya tenía más se conserva hasta que el dueño decida).
  { const { data: prev } = await sb.from("programas").select("noches").eq("id", id).maybeSingle();
    const vN = validarNochesAlEditar(input.noches == null ? null : Number(input.noches), prev?.noches ?? null);
    if (!vN.ok) return vN; }
  // Cambiar el total de días de un publicado no puede dejarlo con días sobrantes o faltantes.
  const incompleto = await errorItinerarioPublicado(sb, id, { total: input.dias });
  if (incompleto) return { ok: false, error: incompleto };
  const { error } = await sb
    .from("programas")
    .update({ ...cabeceraRow(input, v.condicion, v.restriccion), updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { ok: false, error: mensajeErrorPrograma(error, "guardarCabecera") };
  rev(id);
  return { ok: true, id };
}

// Guarda la URL pública de una pieza/imagen subida del programa (o la quita con null).
export async function guardarImagenPrograma(
  id: number,
  campo: "portada_url" | "flyer_url" | "historia_url",
  url: string | null
): Promise<Result> {
  const sb = await createClient();
  const patch =
    campo === "portada_url" ? { portada_url: url }
    : campo === "flyer_url" ? { flyer_url: url }
    : { historia_url: url };
  const { error } = await sb.from("programas").update(patch).eq("id", id);
  if (error) return { ok: false, error: mensajeErrorPrograma(error, "guardarImagenPrograma") };
  rev(id);
  revalidatePath("/tarifario");
  return { ok: true, id };
}

/**
 * Itinerario de un programa contra sus días 1..N (PR #409). Lee la cabecera y los días con la sesión de quien llama. Un fallo de lectura NO se
 * interpreta como «completo»: se devuelve como error.
 */
async function itinerarioDelPrograma(sb: Awaited<ReturnType<typeof createClient>>, programaId: number): Promise<{ ok: true; mensaje: string | null } | { ok: false; error: string }> {
  const { data: prog, error: ep } = await sb.from("programas").select("dias").eq("id", programaId).maybeSingle();
  if (ep) return { ok: false, error: "No se pudo leer el programa para validar su itinerario. Inténtalo de nuevo." };
  if (!prog) return { ok: false, error: "Programa no encontrado." };
  const { data: dias, error: ed } = await sb.from("programa_dias").select("dia, tipo_tramo").eq("programa_id", programaId);
  if (ed) return { ok: false, error: "No se pudo leer el itinerario del programa. Inténtalo de nuevo." };
  return { ok: true, mensaje: estadoItinerario(dias ?? [], prog.dias ?? null).mensaje };
}

/**
 * Un programa PUBLICADO no puede quedar con el itinerario incompleto tras una edición (PR #409). `cambio` describe el resultado que se
 * pretende: el total de días nuevo y/o los días nuevos; lo que no se indica se lee de la base. Programa despublicado = borrador: null.
 * Un fallo de lectura se devuelve como error (nunca se interpreta como «completo»). La base repite la regla (migración 247).
 */
async function errorItinerarioPublicado(
  sb: Awaited<ReturnType<typeof createClient>>,
  programaId: number,
  cambio: { total?: number | null; dias?: { dia: number; tipo_tramo?: "dia" | "traslado_previo" | "traslado_posterior" }[] }
): Promise<string | null> {
  const { data: prog, error } = await sb.from("programas").select("publicado, dias").eq("id", programaId).maybeSingle();
  if (error) return "No se pudo leer el programa para validar su itinerario. Inténtalo de nuevo.";
  // Programa inexistente: no hay itinerario que proteger aquí (la RPC y la base lo rechazan al escribir).
  if (!prog || !prog.publicado) return null;
  // Reenviar el MISMO total sin tocar los días no cambia el estado del itinerario (igual que el trigger de la base): no se bloquea por datos heredados.
  if (!cambio.dias && cambio.total !== undefined && cambio.total === (prog.dias ?? null)) return null;
  let dias = cambio.dias;
  if (!dias) {
    const { data, error: ed } = await sb.from("programa_dias").select("dia, tipo_tramo").eq("programa_id", programaId);
    if (ed) return "No se pudo leer el itinerario del programa. Inténtalo de nuevo.";
    // Cambiar el total de días recoloca el traslado posterior en total + 1 (trigger de la base, misma transacción): se valida ya recolocado.
    const nuevoTotal = cambio.total;
    dias = (data ?? []).map((d) => (d.tipo_tramo === "traslado_posterior" && nuevoTotal != null ? { ...d, dia: nuevoTotal + 1 } : d));
  }
  const m = estadoItinerario(dias, cambio.total !== undefined ? cambio.total : prog.dias ?? null).mensaje;
  return m ? `Este programa está publicado y no puede quedar con el itinerario incompleto: ${m} Despublícalo primero si quieres guardar un borrador incompleto.` : null;
}

export async function setPublicado(id: number, publicado: boolean): Promise<Result> {
  const sb = await createClient();
  // PR #409: publicar exige el itinerario completo (días 1..N, sin faltantes ni repetidos). Despublicar siempre se puede.
  if (publicado) {
    const it = await itinerarioDelPrograma(sb, id);
    if (!it.ok) return it;
    if (it.mensaje) return { ok: false, error: it.mensaje };
  }
  const { error } = await sb.from("programas").update({ publicado }).eq("id", id);
  if (error) return { ok: false, error: mensajeErrorPrograma(error, "setPublicado") };
  rev(id);
  return { ok: true, id };
}

export async function eliminarPrograma(id: number): Promise<Result> {
  const sb = await createClient();
  const { error } = await sb.from("programas").delete().eq("id", id);
  if (error) return { ok: false, error: mensajeErrorPrograma(error, "eliminarPrograma") };
  revalidatePath("/dashboard/producto/programas");
  return { ok: true };
}

// ── Ciudades (ruta) ───────────────────────────────────────────────────────────
export async function guardarCiudades(
  programaId: number,
  ciudades: { nombre: string; codigoIata: string; noches: number | null; alojamientoPrevisto?: string | null }[]
): Promise<Result> {
  const sb = await createClient();
  // Reemplazo ATÓMICO en la base (migración 212): borrar + insertar en una sola
  // transacción, serializada por programa. Si el cliente no manda el campo
  // (pestaña/bundle viejo) la RPC conserva el alojamiento ya guardado de la
  // ciudad con ese nombre; si lo manda (aunque vacío) manda lo enviado.
  const { error } = await sb.rpc("reemplazar_ruta_programa", {
    p_programa_id: programaId,
    p_ciudades: ciudades
      .filter((c) => c.nombre.trim())
      .map((c) => ({
        nombre: c.nombre.trim(),
        codigo_iata: oNull(c.codigoIata),
        noches: num(c.noches) ?? 0,
        ...(c.alojamientoPrevisto === undefined ? {} : { alojamiento_previsto: limpiarAlojamientoPrevisto(c.alojamientoPrevisto) }),
      })),
  });
  if (error) return { ok: false, error: mensajeErrorPrograma(error, "guardarCiudades") };
  rev(programaId);
  return { ok: true };
}

// ── Itinerario (días) ──────────────────────────────────────────────────────────
export async function guardarDias(
  programaId: number,
  dias: { dia: number; tipo_tramo?: "dia" | "traslado_previo" | "traslado_posterior"; titulo: string; desayuno: boolean; almuerzo: boolean; cena: boolean; descripcion: string }[]
): Promise<Result> {
  if (!Array.isArray(dias) || dias.some((d) => d == null || typeof d !== "object" || Array.isArray(d))) {
    return { ok: false, error: "Los días enviados no son válidos (se esperaba una lista de filas). No se cambió nada." };
  }
  // Una fila sin número de día pero con contenido NO se descarta en silencio: se rechaza (solo una fila totalmente en blanco se ignora).
  const enBlanco = (d: (typeof dias)[number]) => (d.tipo_tramo ?? "dia") === "dia" && num(d.dia) == null && !String(d.titulo ?? "").trim() && !String(d.descripcion ?? "").trim() && !d.desayuno && !d.almuerzo && !d.cena;
  const filas: { dia: number; tipo_tramo: "dia" | "traslado_previo" | "traslado_posterior"; titulo: string | null; desayuno: boolean; almuerzo: boolean; cena: boolean; descripcion: string | null }[] = [];
  for (const d of dias) {
    if (enBlanco(d)) continue;
    const tipo = d.tipo_tramo ?? "dia";
    if (!["dia", "traslado_previo", "traslado_posterior"].includes(tipo)) return { ok: false, error: "Tipo de tramo inválido. No se cambió nada." };
    const n = num(d.dia);
    if (n == null || !Number.isInteger(n) || (tipo === "dia" ? n < 1 : tipo === "traslado_previo" ? n !== 0 : n < 1)) return { ok: false, error: "Número o posición del tramo inválidos. No se cambió nada." };
    filas.push({ dia: n, tipo_tramo: tipo, titulo: oNull(d.titulo), desayuno: !!d.desayuno, almuerzo: !!d.almuerzo, cena: !!d.cena, descripcion: oNull(d.descripcion) });
  }
  const sb = await createClient();
  // Un publicado no puede quedar incompleto: se rechaza ANTES de tocar nada, con mensaje claro (la RPC y la base lo repiten).
  const incompleto = await errorItinerarioPublicado(sb, programaId, { dias: filas });
  if (incompleto) return { ok: false, error: incompleto };
  // Reemplazo ATÓMICO en la base (migración 247): valida todo antes de borrar, así que un fallo NO deja el itinerario a medias.
  const { error } = await sb.rpc("guardar_programa_dias", { p_programa_id: programaId, p_dias: filas as never });
  if (error) return { ok: false, error: mensajeErrorPrograma(error, "guardarDias") };
  rev(programaId);
  return { ok: true };
}

// ── Matriz: categorías + hoteles por ciudad + precios ──────────────────────────
export type CategoriaInput = {
  nombre: string;
  hoteles: { ciudad: string; hotel: string }[];
  // #461 (migración 360): `pvpProveedor` solo se usa/persiste si `modoMatriz`
  // es 'pvp_proveedor'; `neto` solo si es 'neto'. Ambos viajan siempre para
  // que cambiar de modalidad y volver no pierda lo cargado en la otra.
  precios: { acomodacion: string; neto: number | null; pvpProveedor: number | null; bajoSolicitud: boolean }[];
};

// Regla comisionable reutilizada por la matriz en modalidad 'pvp_proveedor'
// (#461): mismas columnas de `programas` que ya configura "Salidas y
// precios" (migración 151) — un programa solo usa un `modo_precio` a la vez,
// así que no hay conflicto entre las dos pantallas. A diferencia de
// `ReglaComisionableInput` (SalidasEditor), esta no lleva `activa`/
// `modalidadMk`/`impuestoPorAcomodacion`: la matriz no tiene el concepto de
// MK-sobre-tarifa (161, exclusivo de modo_precio='salida') ni impuesto por
// acomodación — y el % de comisión sin configurar es simplemente la
// "excepción de matriz" ya resuelta por la migración 355, no un estado
// "apagado" que haya que distinguir con un booleano aparte.
export type ReglaComisionableMatrizInput = {
  modo: "pct" | "impuesto" | "ninguno";
  valor: number | null;
  pctComision: number | null;
};

export async function guardarMatriz(
  programaId: number,
  categorias: CategoriaInput[],
  modoMatriz: "neto" | "pvp_proveedor",
  regla: ReglaComisionableMatrizInput
): Promise<Result> {
  if (modoMatriz !== "neto" && modoMatriz !== "pvp_proveedor") {
    return { ok: false, error: "Modalidad de matriz inválida." };
  }
  // Frontera `unknown`: `regla.modo` llega de una Server Action invocable
  // desde el navegador — no depender solo del tipo declarado.
  const modoRaw: unknown = regla?.modo;
  if (modoRaw !== "pct" && modoRaw !== "impuesto" && modoRaw !== "ninguno") {
    return { ok: false, error: "La base comisionable de la matriz no es válida." };
  }
  const sb = await createClient();

  // Regla comisionable (solo tiene efecto real en modalidad 'pvp_proveedor',
  // pero se guarda siempre que llegue — así un cambio de modalidad no pierde
  // en silencio lo ya configurado). A diferencia de `validarReglaComisionable`
  // (pensada para `activa: true` con % de comisión SIEMPRE obligatorio), la
  // matriz SÍ acepta `pctComision: null` como estado válido — es la
  // "excepción de matriz" que la migración 355 ya reconoce (se monta como
  // neto completo, con aviso interno, nunca se bloquea por esto).
  const valorNum = num(regla.valor);
  const pctComisionNum = num(regla.pctComision);
  if (modoRaw === "pct" && (valorNum == null || valorNum < 0 || valorNum > 100)) {
    return { ok: false, error: "El % a restar debe ser un número entre 0 y 100." };
  }
  if (modoRaw === "impuesto" && (valorNum == null || valorNum < 0)) {
    return { ok: false, error: "El impuesto debe ser un número mayor o igual a 0." };
  }
  if (pctComisionNum != null && (pctComisionNum < 0 || pctComisionNum > 100)) {
    return { ok: false, error: "El % de comisión debe ser un número entre 0 y 100." };
  }
  // #461 (migración 360, tarea 19): modalidad + regla + TODAS las categorías/
  // hoteles/precios se guardan con UNA sola llamada RPC (`programa_guardar_
  // matriz_atomica`), no con la secuencia de update/delete/N-inserts que
  // había antes (cada llamada su propia transacción: una fila que fallara a
  // mitad de camino dejaba la matriz a medias, porque el `delete` ya había
  // borrado la anterior). La función hace las 4 cosas dentro de la misma
  // transacción del RPC: cualquier fallo revierte TODO, la matriz anterior
  // queda intacta.
  const payloadCategorias = categorias.map((cat) => ({
    nombre: oNull(cat.nombre),
    hoteles: cat.hoteles.filter((h) => h.ciudad.trim()).map((h) => ({ ciudad: h.ciudad.trim(), hotel: oNull(h.hotel) })),
    precios: cat.precios.map((p) => ({
      acomodacion: p.acomodacion,
      neto: num(p.neto),
      pvpProveedor: num(p.pvpProveedor),
      bajoSolicitud: !!p.bajoSolicitud,
    })),
  }));
  const { error: eMatriz } = await sb.rpc("programa_guardar_matriz_atomica", {
    p_programa_id: programaId,
    p_modo_matriz: modoMatriz,
    p_regla_modo: regla.modo,
    p_regla_valor: valorNum,
    p_regla_pct_comision: pctComisionNum,
    p_categorias: payloadCategorias,
  });
  if (eMatriz) return { ok: false, error: mensajeErrorPrograma(eMatriz, "guardarMatriz") };
  rev(programaId);
  return { ok: true };
}

// ── Salidas (modo de precio por fecha) ─────────────────────────────────────────
export type SalidaInput = {
  etiqueta: string;
  fechaDesde: string;
  fechaHasta: string;
  noches: number | null;
  columna: string;
  netoSencilla: number | null;
  netoDoble: number | null;
  netoTriple: number | null;
  netoMultiple: number | null;
  netoNino: number | null;
  bajoSolicitud: boolean;
  // Tarifa ORIGINAL del proveedor por acomodación (§ "tarifa comisionable",
  // migración 151) — dato de origen del neto de arriba, se guarda aparte y
  // nunca se reconstruye desde el neto. Niño no tiene tarifa de proveedor.
  tarifaSencilla: number | null;
  tarifaDoble: number | null;
  tarifaTriple: number | null;
  tarifaMultiple: number | null;
  impuestoSencilla: number | null;
  impuestoDoble: number | null;
  impuestoTriple: number | null;
  impuestoMultiple: number | null;
  // #461 (migración 364): precio de venta del proveedor por acomodación (y niño); solo con `modoPrecioProveedor = 'pvp_proveedor'`.
  pvpProveedorSencilla: number | null;
  pvpProveedorDoble: number | null;
  pvpProveedorTriple: number | null;
  pvpProveedorMultiple: number | null;
  pvpProveedorNino: number | null;
};

// Configuración de la regla "el proveedor da tarifa comisionable" — vive a
// nivel de PROGRAMA (una sola regla para todas sus salidas), se guarda junto
// con las salidas porque comparten el mismo botón "Guardar" en la UI.
export type ReglaComisionableInput = {
  activa: boolean;
  modo: "pct" | "impuesto" | "ninguno";
  valor: number | null;
  pctComision: number | null;
  // Migración 161 — qué fórmula aplica el markup del programa sobre el
  // resultado de la calculadora (ver lib/calc/programaPrecio.ts). Vive a
  // nivel de programa, igual que modo/valor/pctComision de arriba.
  modalidadMk: ModalidadMk;
  impuestoPorAcomodacion: boolean;
  /** #461 (364): 'neto' (por defecto, histórica) | 'pvp_proveedor' (excluyente con la casilla «tarifa comisionable»). Ausente = 'neto'. */
  modoPrecioProveedor?: "neto" | "pvp_proveedor";
};

// Guarda la regla comisionable del programa y reemplaza sus salidas en una
// sola transacción de Postgres (`guardar_programa_salidas`, migración 151):
// un DELETE + INSERT hecho con dos llamadas sueltas de supabase-js no es
// atómico — si el INSERT falla después de un DELETE exitoso, el programa
// queda sin salidas aunque esta acción reporte el error. La función de BD
// revierte las dos operaciones juntas si cualquier fila falla.
export async function guardarSalidas(
  programaId: number,
  salidas: SalidaInput[],
  regla: ReglaComisionableInput
): Promise<Result> {
  // Frontera `unknown`: `regla` llega de una Server Action invocable desde el
  // navegador con cualquier body — `modalidadMk` puede traer CUALQUIER cosa
  // (undefined, un string arbitrario, un número, etc.). Se rechaza ANTES de
  // pasarla a `validarReglaComisionable` (que asume el tipo ya angosto) — un
  // valor manipulado nunca debe llegar a la RPC con la esperanza de que el
  // CHECK de BD lo atrape solo; el mensaje de error acá es legible, el de BD no.
  const modalidadMkRaw: unknown = (regla as { modalidadMk?: unknown })?.modalidadMk;
  if (!esModalidadMkValida(modalidadMkRaw)) {
    return { ok: false, error: "La modalidad de MK no es válida." };
  }
  const impuestoPorAcomodacionRaw: unknown = (regla as { impuestoPorAcomodacion?: unknown })?.impuestoPorAcomodacion;
  if (typeof impuestoPorAcomodacionRaw !== "boolean") {
    return { ok: false, error: "La modalidad del impuesto no es valida." };
  }
  if (impuestoPorAcomodacionRaw && regla.modo !== "impuesto") {
    return { ok: false, error: "El impuesto por acomodacion solo aplica a Tarifa - impuesto." };
  }
  const modoPrecioProveedorRaw: unknown = (regla as { modoPrecioProveedor?: unknown })?.modoPrecioProveedor ?? "neto";
  if (modoPrecioProveedorRaw !== "neto" && modoPrecioProveedorRaw !== "pvp_proveedor") {
    return { ok: false, error: "La modalidad de precio del proveedor no es válida." };
  }
  const esPvpProveedor = modoPrecioProveedorRaw === "pvp_proveedor";
  if (esPvpProveedor) {
    // «Precio de venta del proveedor»: regla del PROGRAMA (tarifa completa / − % / − monto fijo); el % de comisión es obligatorio (0 explícito si no paga).
    if (impuestoPorAcomodacionRaw) return { ok: false, error: "El impuesto distinto por acomodación no aplica al precio de venta del proveedor." };
    const v = num(regla.valor), p = num(regla.pctComision);
    if (p == null || p < 0 || p > 100) return { ok: false, error: "Indica el % de comisión del proveedor (0 si no paga comisión), entre 0 y 100." };
    if (regla.modo === "pct" && (v == null || v < 0 || v > 100)) return { ok: false, error: "El % a restar debe estar entre 0 y 100." };
    if (regla.modo === "impuesto" && (v == null || v < 0)) return { ok: false, error: "El monto no comisionable debe ser mayor o igual a 0." };
  }
  // Repite la validación del navegador: no depender solo de él. `num()` ya
  // convierte "" / no-numérico a null, igual que `parseNumOrNull` del lado
  // cliente — los dos deben llegar exactamente a los mismos null/número.
  const valorNum = num(regla.valor);
  const pctComisionNum = num(regla.pctComision);
  const validacion = validarReglaComisionable({
    activa: esPvpProveedor ? false : !!regla.activa,
    modo: regla.modo,
    valor: valorNum,
    pctComision: pctComisionNum,
    modalidadMk: modalidadMkRaw,
  });
  if (!validacion.ok) return { ok: false, error: validacion.error };

  const sb = await createClient();
  // Entrega L: una salida nueva o con noches cambiadas respeta la estadía máxima; una que ya existía igual se conserva.
  { const { data: prev } = await sb.from("programa_salidas").select("fecha_desde, noches").eq("programa_id", programaId);
    const previas = new Map((prev ?? []).map((p) => [String(p.fecha_desde ?? ""), p.noches as number | null]));
    for (const s of salidas.filter(salidaTieneContenido)) {
      const vN = validarNochesAlEditar(num(s.noches), previas.get(String(oNull(s.fechaDesde) ?? "")));
      if (!vN.ok) return { ok: false, error: `Salida ${s.etiqueta || s.fechaDesde || ""}: ${vN.error}` };
    } }
  const filas = salidas
    .filter(salidaTieneContenido)
    .map((s, i) => ({
      orden: i,
      etiqueta: oNull(s.etiqueta),
      fecha_desde: oNull(s.fechaDesde),
      fecha_hasta: oNull(s.fechaHasta),
      noches: num(s.noches),
      columna: oNull(s.columna),
      neto_sencilla: num(s.netoSencilla),
      neto_doble: num(s.netoDoble),
      neto_triple: num(s.netoTriple),
      neto_multiple: num(s.netoMultiple),
      neto_nino: num(s.netoNino),
      bajo_solicitud: !!s.bajoSolicitud,
      tarifa_sencilla: num(s.tarifaSencilla),
      tarifa_doble: num(s.tarifaDoble),
      tarifa_triple: num(s.tarifaTriple),
      tarifa_multiple: num(s.tarifaMultiple),
      impuesto_sencilla: num(s.impuestoSencilla),
      impuesto_doble: num(s.impuestoDoble),
      impuesto_triple: num(s.impuestoTriple),
      impuesto_multiple: num(s.impuestoMultiple),
      pvp_proveedor_sencilla: num(s.pvpProveedorSencilla),
      pvp_proveedor_doble: num(s.pvpProveedorDoble),
      pvp_proveedor_triple: num(s.pvpProveedorTriple),
      pvp_proveedor_multiple: num(s.pvpProveedorMultiple),
      pvp_proveedor_nino: num(s.pvpProveedorNino),
    }));

  // Última barrera del lado app antes del CHECK de BD
  // (`programa_salidas_tarifas_no_negativas_check`) — mensaje legible en vez
  // de propagar el texto crudo de la violación del constraint.
  if (tieneTarifaNegativa(filas)) {
    return { ok: false, error: "Las tarifas del proveedor no pueden ser negativas." };
  }
  if (tieneImpuestoAcomodacionNegativo(filas)) {
    return { ok: false, error: "Los impuestos por acomodacion no pueden ser negativos." };
  }

  // (Revisión PR #277, defecto 3) Con la regla ACTIVA, cada tarifa cargada se
  // valida individualmente contra la modalidad de MK: `validarTarifaModalidad`
  // es un no-op (ok:true) salvo con la modalidad NUEVA, así que los datos/
  // programas en modalidad histórica JAMÁS quedan bloqueados por esta regla —
  // solo aplica a `'base_neta_impuestos_al_final'`, donde una base neta
  // negativa es una configuración inválida (ver el comentario del archivo
  // fuente) que debe rechazarse ANTES del RPC, no convertirse en un PVP
  // fabricado en 0. Con la regla apagada no se valida nada (mismo criterio
  // que `validarReglaComisionable`: inactiva no impone restricciones).
  if (regla.activa && !esPvpProveedor) {
    const reglaNum = { modo: regla.modo, valor: valorNum ?? 0, pctComision: pctComisionNum ?? 0 };
    for (const f of filas) {
      const pares = [
        [f.tarifa_sencilla, f.impuesto_sencilla, "sencilla"],
        [f.tarifa_doble, f.impuesto_doble, "doble"],
        [f.tarifa_triple, f.impuesto_triple, "triple"],
        [f.tarifa_multiple, f.impuesto_multiple, "multiple"],
      ] as const;
      for (const [tarifa, impuestoAcomodacion, nombre] of pares) {
        if (tarifa == null) continue;
        // Igual criterio que el editor (`tarifa > 0` guarda ambos chequeos) y
        // que el RPC (`v_tarifa > 0`): una tarifa <= 0 no es una acomodación
        // ofrecida por el proveedor, así que no exige su impuesto ni se
        // resuelve un valor para ella — antes de este fix, esta segunda
        // rama sí lo exigía incondicionalmente y podía rechazar un guardado
        // válido (tarifa 0 sin impuesto) que el editor y el RPC aceptaban.
        if (tarifa > 0) {
          if (impuestoPorAcomodacionRaw && impuestoAcomodacion == null) {
            return { ok: false, error: `Falta el impuesto de la acomodacion ${nombre}.` };
          }
          const valor = resolverValorReglaAcomodacion({
            modo: regla.modo,
            valorGeneral: reglaNum.valor,
            impuestoPorAcomodacion: impuestoPorAcomodacionRaw,
            impuestoAcomodacion,
          });
          if (valor == null) return { ok: false, error: `El impuesto de la acomodacion ${nombre} no es valido.` };
          const v = validarTarifaModalidad(tarifa, { ...reglaNum, valor }, modalidadMkRaw);
          if (!v.ok) return { ok: false, error: v.error };
        }
      }
    }
  }

  const { error } = await sb.rpc("guardar_programa_salidas", {
    p_programa_id: programaId,
    p_regla: {
      activa: esPvpProveedor ? false : !!regla.activa,
      modo: regla.modo,
      valor: valorNum,
      pctComision: pctComisionNum,
      modalidadMk: modalidadMkRaw,
      impuestoPorAcomodacion: impuestoPorAcomodacionRaw,
      modoPrecioProveedor: modoPrecioProveedorRaw,
    },
    p_salidas: filas,
  });
  if (error) return { ok: false, error: mensajeErrorPrograma(error, "guardarSalidas") };
  rev(programaId);
  return { ok: true };
}

// ── Hoteles, vigencias y noches adicionales (#88, migración 244) ───────────────
export type HotelVigenciaInput = {
  id?: number | null;
  nombre: string;
  zona: string;
  tipoHabitacion: string;
  maxPaxHabitacion: string;
  maxMenoresHabitacion: string;
  proveedorId: number | null;
  /** `neto` y `pvp` (#461, 365/366): los DOS juegos de tarifas viajan siempre y se guardan independientes; la modalidad elegida decide cuál se usa y cuál se valida. */
  base: { desde: string; hasta: string; modalidad: string; bajoSolicitud: boolean; neto: Record<ClaveTarifa, string>; pvp?: Record<ClaveTarifa, string> }[];
  noches: { desde: string; hasta: string; unidad: string; neto: Record<ClaveTarifa, string>; pvp?: Record<ClaveTarifa, string> }[];
};

/** #461 (365): modalidad de precio del proveedor del programa por hotel y vigencia + su regla comisionable (la misma de categoría y salidas). */
export type OpcionesPrecioHoteles = {
  modoPrecioProveedor: "neto" | "pvp_proveedor";
  modo?: "pct" | "impuesto" | "ninguno";
  valor?: number | null;
  pctComision?: number | null;
};

const netosDe = (n: Record<ClaveTarifa, string>): PorAcom => {
  const o = { sencilla: null, doble: null, triple: null, multiple: null, nino: null } as PorAcom;
  for (const k of CLAVES_TARIFA) o[k] = num(n?.[k]);
  return o;
};
const entero = (v: unknown): number | null => {
  const n = num(v);
  return n == null ? null : Number.isInteger(n) ? n : Number.NaN;
};

type FilaHotel = {
  id: number | null; nombre: string; zona: string | null; tipoHabitacion: string | null;
  maxPaxHabitacion: number | null; maxMenoresHabitacion: number | null; proveedorId: number | null;
  base: { desde: string; hasta: string; modalidad: string; bajoSolicitud: boolean; neto: PorAcom; pvp: PorAcom }[];
  noches: { desde: string; hasta: string; unidad: string; neto: PorAcom; pvp: PorAcom }[];
};

/** Valida la regla comisionable de «Precio de venta del proveedor» (mismas reglas que las salidas y la RPC 365). Mensaje o null. */
function errorReglaPvpHoteles(o: OpcionesPrecioHoteles | undefined): string | null {
  if (!o || o.modoPrecioProveedor === "neto") return null;
  if (o.modoPrecioProveedor !== "pvp_proveedor") return "La modalidad de precio del proveedor no es válida.";
  if (o.modo !== "pct" && o.modo !== "impuesto" && o.modo !== "ninguno") return "Elige la base comisionable.";
  const pct = o.pctComision;
  if (pct == null || !Number.isFinite(pct) || pct < 0 || pct > 100) return "Indica el % de comisión del proveedor (0 si no paga comisión): debe estar entre 0 y 100.";
  if (o.modo === "pct" && !(o.valor != null && Number.isFinite(o.valor) && o.valor >= 0 && o.valor <= 100)) return "El % a restar debe estar entre 0 y 100.";
  if (o.modo === "impuesto" && !(o.valor != null && Number.isFinite(o.valor) && o.valor >= 0)) return "El monto no comisionable debe ser un número mayor o igual a 0.";
  return null;
}

/**
 * Normaliza y VALIDA el catálogo de hoteles recibido del navegador (guardado y vista previa comparten esta entrada, así que
 * el borrador que se previsualiza pasa por las mismas reglas que el que se guarda: capacidad, noches ligadas a las
 * vigencias base, solapes, valores). Mensaje legible o las filas listas.
 */
function prepararHoteles(hoteles: HotelVigenciaInput[], pvp = false): { ok: true; filas: FilaHotel[] } | { ok: false; error: string } {
  if (!Array.isArray(hoteles)) return { ok: false, error: "La lista de hoteles no es válida." };
  const filas: FilaHotel[] = hoteles.map((h) => ({
    id: Number.isInteger(h.id) ? (h.id as number) : null,
    nombre: String(h.nombre ?? ""),
    zona: oNull(h.zona),
    tipoHabitacion: oNull(h.tipoHabitacion),
    maxPaxHabitacion: entero(h.maxPaxHabitacion),
    maxMenoresHabitacion: entero(h.maxMenoresHabitacion),
    proveedorId: Number.isInteger(h.proveedorId) && (h.proveedorId as number) > 0 ? (h.proveedorId as number) : null,
    base: (h.base ?? []).map((b) => ({ desde: String(b.desde ?? ""), hasta: String(b.hasta ?? ""), modalidad: String(b.modalidad ?? ""), bajoSolicitud: !!b.bajoSolicitud, neto: netosDe(b.neto), pvp: netosDe(b.pvp ?? ({} as Record<ClaveTarifa, string>)) })),
    // Por habitación el menor va incluido: su campo no se guarda (un valor pegado por error no se cobra ni se exige).
    // (Aplica a los DOS juegos de tarifas.)
    noches: (h.noches ?? []).map((t) => {
      const neto = netosDe(t.neto);
      const pvpSet = netosDe(t.pvp ?? ({} as Record<ClaveTarifa, string>));
      if (String(t.unidad ?? "") === "habitacion") { neto.nino = null; pvpSet.nino = null; }
      return { desde: String(t.desde ?? ""), hasta: String(t.hasta ?? ""), unidad: String(t.unidad ?? ""), neto, pvp: pvpSet };
    }),
  }));
  if (filas.some((f) => Number.isNaN(f.maxPaxHabitacion) || Number.isNaN(f.maxMenoresHabitacion))) {
    return { ok: false, error: "La ocupación permitida debe ser un número entero." };
  }
  // Las reglas (capacidad, noches ligadas, solapes, valores) se validan sobre el juego de tarifas de la MODALIDAD ELEGIDA; el otro juego solo debe ser numérico y no negativo (se conserva tal cual).
  const vista = filas.map((f) => ({ ...f, base: f.base.map((b) => ({ ...b, neto: pvp ? b.pvp : b.neto })), noches: f.noches.map((t) => ({ ...t, neto: pvp ? t.pvp : t.neto })) }));
  const error = validarHotelesParaGuardar(vista);
  if (error) return { ok: false, error };
  for (const f of filas) {
    for (const fila of [...f.base, ...f.noches]) {
      for (const k of CLAVES_TARIFA) {
        const otro = pvp ? fila.neto[k] : fila.pvp[k];
        if (otro != null && !(Number.isFinite(otro) && otro >= 0)) return { ok: false, error: `${f.nombre.trim() || "Hotel"}: las tarifas de la otra modalidad no pueden ser negativas ni inválidas.` };
      }
    }
  }
  return { ok: true, filas };
}

/**
 * Reemplaza el catálogo de hoteles de un programa por hotel y vigencia. Valida
 * antes (unidad de cobro obligatoria, fechas, valores, vigencias que no se solapan)
 * y delega en la RPC atómica `guardar_programa_hoteles` (conserva los ids de los
 * hoteles que ya existen). La RLS de siempre decide quién puede escribir.
 */
export async function guardarHoteles(programaId: number, hoteles: HotelVigenciaInput[], opciones?: OpcionesPrecioHoteles): Promise<ResultHoteles> {
  const esPvp = opciones?.modoPrecioProveedor === "pvp_proveedor";
  const errRegla = errorReglaPvpHoteles(opciones);
  if (errRegla) return { ok: false, error: errRegla };
  const prep = prepararHoteles(hoteles, esPvp);
  if (!prep.ok) return prep;
  const filas = prep.filas;

  const sb = await createClient();
  // #461 (365): la modalidad guardada decide el camino. Con 'neto' y un programa que ya era 'neto' se llama la RPC de siempre (sin tocar nada más);
  // en 'pvp_proveedor' —o al VOLVER a 'neto'— la envoltura atómica guarda modalidad + regla + hoteles en una sola transacción.
  let usarEnvoltura = esPvp;
  if (!esPvp && opciones) {
    const { data: actual, error: eModo } = await sb.from("programas").select("modo_precio_matriz").eq("id", programaId).maybeSingle();
    if (eModo) return { ok: false, error: mensajeErrorPrograma(eModo, "guardarHoteles.modo") };
    usarEnvoltura = actual?.modo_precio_matriz === "pvp_proveedor";
  }
  const payload = filas.map((f) => ({
      id: f.id,
      nombre: f.nombre.trim(),
      zona: f.zona,
      tipo_habitacion: f.tipoHabitacion,
      max_pax_habitacion: f.maxPaxHabitacion,
      max_menores_habitacion: f.maxMenoresHabitacion,
      proveedor_id: f.proveedorId,
      base: f.base.map((b) => ({
        desde: b.desde, hasta: b.hasta, modalidad_servicios: b.modalidad, bajo_solicitud: b.bajoSolicitud,
        // Los dos juegos viajan SIEMPRE (la RPC 366 los conserva independientes).
        neto_sencilla: b.neto.sencilla, neto_doble: b.neto.doble, neto_triple: b.neto.triple, neto_multiple: b.neto.multiple, neto_nino: b.neto.nino,
        pvp_proveedor_sencilla: b.pvp.sencilla, pvp_proveedor_doble: b.pvp.doble, pvp_proveedor_triple: b.pvp.triple, pvp_proveedor_multiple: b.pvp.multiple, pvp_proveedor_nino: b.pvp.nino,
      })),
      noches: f.noches.map((t) => ({
        desde: t.desde, hasta: t.hasta, unidad_cobro: t.unidad,
        neto_sencilla: t.neto.sencilla, neto_doble: t.neto.doble, neto_triple: t.neto.triple, neto_multiple: t.neto.multiple, neto_nino: t.neto.nino,
        pvp_proveedor_sencilla: t.pvp.sencilla, pvp_proveedor_doble: t.pvp.doble, pvp_proveedor_triple: t.pvp.triple, pvp_proveedor_multiple: t.pvp.multiple, pvp_proveedor_nino: t.pvp.nino,
      })),
    })) as never;
  const { error: e } = usarEnvoltura
    ? await sb.rpc("programa_guardar_hoteles_precio_proveedor", {
        p_programa_id: programaId,
        p_hoteles: payload,
        p_regla: { modoPrecioProveedor: esPvp ? "pvp_proveedor" : "neto", modo: opciones?.modo ?? "pct", valor: opciones?.valor ?? null, pctComision: opciones?.pctComision ?? null },
      } as never)
    : await sb.rpc("guardar_programa_hoteles", { p_programa_id: programaId, p_hoteles: payload });
  if (e) return { ok: false, error: mensajeErrorPrograma(e, "guardarHoteles") };
  // La RPC ya escribió (`orden` = posición en la lista). Los ids se leen en ese orden y se VERIFICAN (cantidad y nombre de cada posición). Si la lectura falla o no
  // cuadra, NO es un error de guardado —repetir la escritura sería lo incorrecto—: se devuelve `ids: null` y el formulario recarga el catálogo guardado.
  const { data: guardados, error: eIds } = await sb.from("programa_hoteles").select("id, nombre").eq("programa_id", programaId).order("orden");
  if (eIds) mensajeErrorPrograma(eIds, "guardarHoteles.ids");
  rev(programaId);
  const coincide = !eIds && !!guardados && guardados.length === filas.length
    && guardados.every((g, i) => String(g.nombre ?? "").trim().toLowerCase() === filas[i].nombre.trim().toLowerCase());
  if (!eIds && !coincide) console.error(`[programas] accion=guardarHoteles.ids codigo=desajuste esperados=${filas.length} leidos=${guardados?.length ?? 0}`);
  return { ok: true, ids: coincide ? guardados!.map((g) => Number(g.id)) : null };
}

// ── Vista previa de solo lectura (PR #409) ───────────────────────────────────
export type SeleccionVistaPrevia = {
  /** Posición del hotel dentro de la lista enviada (puede ser un hotel aún sin guardar). */
  hotelIndex: number;
  modalidad: string;
  fechaEntrada: string;
  nochesAdicionales: number;
  habitaciones: Record<string, number>;
  ninos: number;
  infantes: number;
};

/**
 * Calcula la liquidación de una selección sobre el catálogo que le envían (guardado o borrador sin publicar) con el MISMO motor que la
 * reserva. SOLO LECTURA: lee la cabecera del programa (y su itinerario si no llega el borrador) y no escribe nada — no crea
 * cotización, contrato, CxP ni publicación, y no revalida páginas. Muestra netos únicamente a quien edita el producto.
 */
export async function calcularVistaPreviaPrograma(
  programaId: number,
  hoteles: HotelVigenciaInput[],
  seleccion: SeleccionVistaPrevia,
  diasBorrador?: DiaItinerario[],
  opciones?: OpcionesPrecioHoteles,
): Promise<VistaPrevia> {
  const rol = await miRol();
  if (!puedeEscribir("producto", rol)) return { ok: false, causa: "No tienes permiso para ver la vista previa con costos del programa." };

  const esPvp = opciones?.modoPrecioProveedor === "pvp_proveedor";
  const errRegla = errorReglaPvpHoteles(opciones);
  if (errRegla) return { ok: false, causa: errRegla };
  const prep = prepararHoteles(hoteles, esPvp);
  if (!prep.ok) return { ok: false, causa: prep.error };
  const fila = prep.filas[seleccion.hotelIndex];
  if (!fila) return { ok: false, causa: "Elige un hotel de la lista." };
  if (!(MODALIDADES_SERVICIOS as readonly string[]).includes(seleccion.modalidad)) return { ok: false, causa: "Elige la modalidad de servicios (privados o regulares)." };
  if (!esFechaIso(seleccion.fechaEntrada)) return { ok: false, causa: "Elige una fecha de entrada válida." };

  const sb = await createClient();
  const { data: prog } = await sb
    .from("programas")
    .select("moneda, pct_mk, pct_fee_tarjeta, asistencia_medica_dia, dias, noches, regla_comisionable, regla_comisionable_modalidad_mk, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision, regla_comisionable_impuesto_por_acomodacion, proveedor_id, proveedor_asistencia_id")
    .eq("id", programaId)
    .maybeSingle();
  if (!prog) return { ok: false, causa: "Programa no encontrado." };
  // #461: con «Precio de venta del proveedor» la asistencia por día es una línea de servicio; la configuración GUARDADA decide si ya está cubierta (incluida en el precio base o una asistencia obligatoria).
  // Si esa configuración no se puede leer NO se calcula (nunca se asume «sin servicios»).
  let asistenciaCubiertaPor: "incluida_en_base" | "otra_asistencia" | null = null;
  if (esPvp && (Number(prog.asistencia_medica_dia) || 0) > 0) {
    const { data: cfgSrv, error: eCfg } = await sb.from("programa_servicios").select("servicio_id, origen").eq("programa_id", programaId);
    if (eCfg) return { ok: false, causa: "No se pudo leer la configuración de servicios adicionales del programa. Por seguridad no se calcula sin ella: inténtalo de nuevo; si el problema continúa, avisa a soporte." };
    const idsSrv = (cfgSrv ?? []).map((c) => c.servicio_id);
    const { data: catSrv, error: eCat } = idsSrv.length ? await sb.from("servicios_adicionales").select("id, categoria").in("id", idsSrv) : { data: [] as { id: number; categoria: string | null }[], error: null };
    if (eCat || (catSrv ?? []).length !== new Set(idsSrv).size) return { ok: false, causa: "No se pudo leer el catálogo de los servicios adicionales del programa. Por seguridad no se calcula sin él: inténtalo de nuevo; si el problema continúa, avisa a soporte." };
    const esAsistencia = (id: number) => normalizarCategoriaServicio((catSrv ?? []).find((s) => s.id === id)?.categoria) === "asistencia";
    if ((cfgSrv ?? []).some((c) => c.origen === "incluido_en_precio_base" && esAsistencia(c.servicio_id))) asistenciaCubiertaPor = "incluida_en_base";
    else if ((cfgSrv ?? []).some((c) => c.origen === "obligatorio" && esAsistencia(c.servicio_id))) asistenciaCubiertaPor = "otra_asistencia";
  }
  const incluidas = nochesIncluidasPrograma(prog);
  if (!incluidas.ok) return { ok: false, causa: incluidas.error };

  let dias = diasBorrador;
  if (!dias) {
    const { data, error: edias } = await sb.from("programa_dias").select("dia, tipo_tramo, titulo, desayuno, almuerzo, cena, descripcion").eq("programa_id", programaId).order("dia");
    if (edias) return { ok: false, causa: "No se pudo leer el itinerario del programa. Inténtalo de nuevo." };
    dias = (data ?? []).map((d) => ({ dia: d.dia, tipo_tramo: d.tipo_tramo, titulo: d.titulo, desayuno: !!d.desayuno, almuerzo: !!d.almuerzo, cena: !!d.cena, descripcion: d.descripcion }));
  }
  // PR #409: sin el itinerario 1..N completo no se calcula (se muestran los días que faltan).
  const itinerario = estadoItinerario(dias, prog.dias ?? null);
  if (!itinerario.completo) return { ok: false, causa: itinerario.mensaje ?? "El itinerario del programa está incompleto." };
  // PR #409: la misma regla de blackouts que la reserva (entrada y viaje, con las noches adicionales). Un fallo de lectura NO deja calcular.
  const { data: bos, error: ebos } = await sb.from("programa_blackouts").select("fecha_inicio, fecha_fin, motivo, alcance").eq("programa_id", programaId);
  if (ebos) return { ok: false, causa: "No se pudieron leer los blackouts del programa. Inténtalo de nuevo." };
  const rangoEntrada = rangoViaje(seleccion.fechaEntrada, 0);
  const disponibles = (bos ?? []) as BlackoutPrograma[];
  const bloqueoEntrada = blackoutQueAplica(disponibles, rangoEntrada, "entrada");
  if (bloqueoEntrada) return { ok: false, causa: mensajeBlackout(bloqueoEntrada, rangoEntrada) };
  const rangoBase = rangoViaje(seleccion.fechaEntrada, incluidas.noches + Math.max(0, Math.trunc(Number(seleccion.nochesAdicionales) || 0)));
  const rangoViajeReal = {
    desde: dias.some((d) => d.tipo_tramo === "traslado_previo") ? sumarDiasIso(rangoBase.desde, -1) : rangoBase.desde,
    hasta: dias.some((d) => d.tipo_tramo === "traslado_posterior") ? sumarDiasIso(rangoBase.hasta, 1) : rangoBase.hasta,
  };
  const bloqueoViaje = blackoutQueAplica(disponibles, rangoViajeReal, "viaje");
  if (bloqueoViaje) return { ok: false, causa: mensajeBlackout(bloqueoViaje, rangoViajeReal) };

  // Ids sintéticos: el borrador puede traer hoteles que aún no existen en la base.
  const hid = seleccion.hotelIndex + 1;
  const hotel: HotelEstancia = {
    id: hid, nombre: fila.nombre.trim(), zona: fila.zona, tipoHabitacion: fila.tipoHabitacion,
    maxPaxHabitacion: fila.maxPaxHabitacion, maxMenoresHabitacion: fila.maxMenoresHabitacion, proveedorId: fila.proveedorId,
  };
  // Los dos juegos de tarifas llegan al motor; la modalidad del borrador (`programaVp`) decide cuál se usa.
  const base: BaseHotelFila[] = fila.base.map((b, i) => ({ id: i + 1, hotelId: hid, desde: b.desde, hasta: b.hasta, modalidad: b.modalidad as ModalidadServicios, bajoSolicitud: b.bajoSolicitud, neto: b.neto, pvp: b.pvp }));
  const noches: NocheTarifaFila[] = fila.noches.map((n, i) => ({ id: i + 1, hotelId: hid, desde: n.desde, hasta: n.hasta, unidad: n.unidad as NocheTarifaFila["unidad"], neto: n.neto, pvp: n.pvp }));
  const habitaciones: Record<string, number> = {};
  for (const [k, v] of Object.entries(seleccion.habitaciones ?? {})) if (Number(v) > 0) habitaciones[k] = Math.trunc(Number(v));

  // La modalidad y la regla del BORRADOR mandan sobre las guardadas (la vista previa no guarda nada).
  const programaVp = esPvp
    ? { ...prog, modo_precio_matriz: "pvp_proveedor", regla_comisionable_modo: opciones!.modo, regla_comisionable_valor: opciones!.valor ?? 0, regla_comisionable_pct_comision: opciones!.pctComision }
    : { ...prog, modo_precio_matriz: "neto" };
  return calcularVistaPrevia({
    programa: programaVp,
    nochesIncluidas: incluidas.noches,
    hotel,
    base,
    noches,
    seleccion: {
      modalidad: seleccion.modalidad as ModalidadServicios,
      fechaEntrada: seleccion.fechaEntrada,
      nochesAdicionales: Math.trunc(Number(seleccion.nochesAdicionales) || 0),
      habitaciones,
      ninos: Math.trunc(Number(seleccion.ninos) || 0),
      infantes: Math.trunc(Number(seleccion.infantes) || 0),
    },
    itinerario: dias,
    verNetos: true,
    asistenciaCubiertaPor,
  });
}

// ── Inclusiones (incluye / no incluye) ─────────────────────────────────────────
export async function guardarInclusiones(
  programaId: number,
  inclusiones: { ciudad: string; tipo: string; texto: string }[]
): Promise<Result> {
  const sb = await createClient();
  await sb.from("programa_inclusiones").delete().eq("programa_id", programaId);
  const filas = inclusiones
    .filter((x) => x.texto.trim())
    .map((x, i) => ({
      programa_id: programaId,
      ciudad: oNull(x.ciudad),
      tipo: x.tipo === "no_incluye" ? "no_incluye" : "incluye",
      texto: x.texto.trim(),
      orden: i,
    }));
  if (filas.length) {
    const { error } = await sb.from("programa_inclusiones").insert(filas);
    if (error) return { ok: false, error: mensajeErrorPrograma(error, "guardarInclusiones") };
  }
  rev(programaId);
  return { ok: true };
}

// ── Tours opcionales ───────────────────────────────────────────────────────────
export async function guardarTours(
  programaId: number,
  tours: { ciudad: string; nombre: string; precio: number | null; minPax: number | null; diasOperacion: string; descripcion: string }[]
): Promise<Result> {
  const sb = await createClient();
  await sb.from("programa_tours").delete().eq("programa_id", programaId);
  const filas = tours
    .filter((t) => t.nombre.trim())
    .map((t, i) => ({
      programa_id: programaId,
      ciudad: oNull(t.ciudad),
      nombre: t.nombre.trim(),
      precio: num(t.precio),
      min_pax: num(t.minPax) ?? 2,
      dias_operacion: oNull(t.diasOperacion),
      descripcion: oNull(t.descripcion),
      orden: i,
    }));
  if (filas.length) {
    const { error } = await sb.from("programa_tours").insert(filas);
    if (error) return { ok: false, error: mensajeErrorPrograma(error, "guardarTours") };
  }
  rev(programaId);
  return { ok: true };
}

// ── Servicios adicionales del programa (#461, migración 367) ─────────────────────────────────────────────
export async function guardarServiciosPrograma(
  programaId: number,
  filas: { servicioId: number; origen: string; modo: string }[],
): Promise<Result> {
  const sb = await createClient();
  const { data: prog, error: pe } = await sb.from("programas").select("id, moneda, modo_precio_matriz, asistencia_medica_dia").eq("id", programaId).maybeSingle();
  if (pe || !prog) return { ok: false, error: "Programa no encontrado." };
  const configs: ConfigServicioPrograma[] = filas.map((f) => ({
    servicioId: Number(f.servicioId),
    origen: f.origen as OrigenServicioPrograma,
    modo: f.modo === "grupo" ? "grupo" : "persona",
  }));
  const ids = configs.map((c) => c.servicioId);
  const catalogo = new Map<number, ServicioCatalogo>();
  if (ids.length) {
    const { data: srv, error: se } = await sb.from("servicios_adicionales").select("id, nombre, categoria, moneda, liquidacion, proveedor_id").in("id", ids);
    if (se) return { ok: false, error: mensajeErrorPrograma(se, "guardarServiciosPrograma") };
    const admin = createAdminClient(); // identidad:n/a — lectura de clasificación del catálogo (traslados por alcance / franjas): no escribe nada
    const tras = await trasladosPorAlcance(admin, ids);
    if (!tras.ok) return { ok: false, error: "No se pudo validar el tipo de los servicios elegidos." };
    const temps = await leerTemporadasServicio(admin, ids);
    if (temps.error) return { ok: false, error: "No se pudo leer las vigencias de los servicios elegidos." };
    const conFranjas = new Set([...vigenciasConFranjas(temps.data)].map((k) => Number(k.split("|")[0])));
    for (const x of srv ?? []) catalogo.set(Number(x.id), { id: Number(x.id), nombre: x.nombre, categoria: x.categoria, moneda: x.moneda, liquidacion: x.liquidacion as string | null, proveedorId: x.proveedor_id ?? null, soloCarrito: tras.ids.includes(Number(x.id)) || conFranjas.has(Number(x.id)) });
  }
  const error = validarConfigServicios({ programa: prog, filas: configs, catalogo });
  if (error) return { ok: false, error };
  // UNA operación atómica (migración 368): la función autoriza por rol, SERIALIZA por programa, escribe y borra en la misma transacción y valida la configuración RESULTANTE; si algo
  // falla, TODO se deshace (la configuración anterior queda idéntica). Ya no hay upsert y borrado en peticiones separadas.
  const { error: ge } = await sb.rpc("programa_guardar_servicios", {
    p_programa_id: programaId,
    // Sin margen por servicio (reglas confirmadas: el precio usa el MK del programa). El margen provisional anterior (`pct_mk`) queda guardado y en desuso: el guardado no lo toca.
    p_filas: configs.map((c) => ({ servicio_id: c.servicioId, origen: c.origen, modo: c.modo })) as unknown as Json,
  });
  if (ge) return { ok: false, error: mensajeErrorPrograma(ge, "guardarServiciosPrograma") };
  rev(programaId);
  return { ok: true };
}


// ── Blackouts ──────────────────────────────────────────────────────────────────
export async function guardarBlackouts(
  programaId: number,
  blackouts: { fechaInicio: string; fechaFin: string; motivo: string; ciudad: string; alcance?: string }[]
): Promise<Result> {
  // PR #409: ambos extremos obligatorios y reales, inicio <= fin y alcance conocido. Sin alcance (formulario viejo) = «entrada».
  // Una entrada que no es una lista de objetos NO se interpreta como «sin blackouts» (eso borraría los existentes): se rechaza.
  if (!Array.isArray(blackouts) || blackouts.some((b) => b == null || typeof b !== "object" || Array.isArray(b))) {
    return { ok: false, error: "Los blackouts enviados no son válidos (se esperaba una lista de filas con sus fechas). No se cambió nada." };
  }
  const filas = blackouts.map((b) => ({
    fechaInicio: String(b?.fechaInicio ?? ""), fechaFin: String(b?.fechaFin ?? ""), motivo: String(b?.motivo ?? ""), ciudad: String(b?.ciudad ?? ""), alcance: String(b?.alcance || "entrada"),
  }));
  const error = validarBlackoutsParaGuardar(filas);
  if (error) return { ok: false, error };
  const sb = await createClient();
  // Reemplazo ATÓMICO en la base (migración 247): valida todo antes de borrar, así que un fallo NO borra los blackouts anteriores.
  const { error: e } = await sb.rpc("guardar_programa_blackouts", {
    p_programa_id: programaId,
    p_blackouts: filas
      .filter((f) => !filaBlackoutVacia(f))
      .map((f) => ({ fecha_inicio: f.fechaInicio, fecha_fin: f.fechaFin, motivo: f.motivo, ciudad: f.ciudad, alcance: f.alcance })) as never,
  });
  if (e) return { ok: false, error: mensajeErrorPrograma(e, "guardarBlackouts") };
  rev(programaId);
  return { ok: true };
}

// ── Importar desde el texto del proveedor ──────────────────────────────────────
// Parsea el texto crudo (Word/PDF pegado) y, según las casillas marcadas,
// reemplaza el itinerario, la ruta y/o las inclusiones del programa. También
// puede actualizar días/noches de la cabecera. Es destructivo por sección:
// solo toca lo que el usuario eligió importar.
export type ImportarOpciones = {
  itinerario: boolean;
  ruta: boolean;
  inclusiones: boolean;
  diasNoches: boolean;
};

export async function importarDesdeTexto(
  programaId: number,
  texto: string,
  opciones: ImportarOpciones
): Promise<Result> {
  if (!texto.trim()) return { ok: false, error: "Pega primero el texto del proveedor." };
  const parsed = parsearPrograma(texto);
  const sb = await createClient();

  // Un publicado no puede quedar con el itinerario incompleto: se valida el RESULTADO (total + días) antes de escribir nada.
  const nuevoTotal = opciones.diasNoches && parsed.dias != null ? parsed.dias : undefined;
  const importaDias = opciones.itinerario && parsed.itinerario.length > 0;
  if (nuevoTotal !== undefined || importaDias) {
    const incompleto = await errorItinerarioPublicado(sb, programaId, {
      ...(nuevoTotal !== undefined ? { total: nuevoTotal } : {}),
      ...(importaDias ? { dias: parsed.itinerario } : {}),
    });
    if (incompleto) return { ok: false, error: incompleto };
  }

  if (opciones.diasNoches && (parsed.dias != null || parsed.noches != null)) {
    const { error } = await sb
      .from("programas")
      .update({
        // Con itinerario importado, el total se cambia junto con los días en la RPC atómica (más abajo).
        ...(parsed.dias != null && !importaDias ? { dias: parsed.dias } : {}),
        ...(parsed.noches != null ? { noches: parsed.noches } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", programaId);
    if (error) return { ok: false, error: mensajeErrorPrograma(error, "importarDesdeTexto") };
  }

  if (opciones.ruta && parsed.ciudades.length) {
    // El alojamiento previsto no viene en el texto del proveedor: se omite la
    // clave y la RPC atómica (migración 212) conserva el de cada ciudad por
    // nombre y orden de aparición, en la misma transacción que reemplaza la ruta.
    const { error } = await sb.rpc("reemplazar_ruta_programa", {
      p_programa_id: programaId,
      p_ciudades: parsed.ciudades.map((nombre) => ({ nombre: nombre.trim(), codigo_iata: null, noches: 0 })),
    });
    if (error) return { ok: false, error: mensajeErrorPrograma(error, "importarDesdeTexto") };
  }

  if (importaDias) {
    const filas = parsed.itinerario.map((d) => ({
      dia: d.dia,
      titulo: oNull(d.titulo),
      desayuno: d.desayuno,
      almuerzo: d.almuerzo,
      cena: d.cena,
      descripcion: oNull(d.descripcion),
    }));
    const { error } = await sb.rpc("guardar_programa_dias", {
      p_programa_id: programaId,
      p_dias: filas as never,
      ...(opciones.diasNoches && parsed.dias != null ? { p_total_dias: parsed.dias } : {}),
    });
    if (error) return { ok: false, error: mensajeErrorPrograma(error, "importarDesdeTexto") };
  }

  if (opciones.inclusiones && (parsed.incluye.length || parsed.noIncluye.length)) {
    await sb.from("programa_inclusiones").delete().eq("programa_id", programaId);
    const filas = [
      ...parsed.incluye.map((texto, i) => ({ tipo: "incluye", texto, orden: i })),
      ...parsed.noIncluye.map((texto, i) => ({ tipo: "no_incluye", texto, orden: parsed.incluye.length + i })),
    ].map((x) => ({ programa_id: programaId, ciudad: null, ...x }));
    if (filas.length) {
      const { error } = await sb.from("programa_inclusiones").insert(filas);
      if (error) return { ok: false, error: mensajeErrorPrograma(error, "importarDesdeTexto") };
    }
  }

  rev(programaId);
  return { ok: true };
}

export type ResultCatalogoHoteles = { ok: true; catalogo: CatalogoHoteles88 } | { ok: false; error: string };

/** Catálogo de hoteles YA guardado de un programa (mismas filas y orden que carga la página): el editor lo usa para reinicializarse tras un guardado cuyos ids no se pudieron confirmar. */
export async function leerCatalogoHoteles(programaId: number): Promise<ResultCatalogoHoteles> {
  const rol = await miRol();
  if (!puedeEscribir("producto", rol)) return { ok: false, error: "No tienes permiso para ver el catálogo de hoteles del programa." };
  const sb = await createClient();
  const r = await cargarCatalogoHoteles88(sb, programaId);
  if (!r.ok) return { ok: false, error: mensajeErrorPrograma(r.error as { code?: string; message?: string }, "leerCatalogoHoteles") };
  return { ok: true, catalogo: r.catalogo };
}
