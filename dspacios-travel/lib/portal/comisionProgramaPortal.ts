// Comisión B2B de un programa, para la vista previa del portal (#355,
// corrección #57-programas-b2b): la base comisionable mostrada acá debe ser
// EXACTA a la que usará la reserva real para la MISMA salida/acomodación/
// ocupación — nunca un número de referencia aparte ("el mínimo de todas las
// salidas", o un solo pax de una sola acomodación).
//
// Corrección de esta ronda (pedida por el dueño): el aliado también elige
// CUÁNTAS habitaciones por acomodación, y la vista muestra el TOTAL de la
// selección — no un importe "por unidad" aislado. Para eso se reutiliza
// `liquidarSeleccion`/`baseComisionableProveedor` de `precioReserva57.ts`,
// la MISMA función y el MISMO agregado (suma en centavos por pax) que ya usa
// `reservarProgramaInterno` para la reserva real (ver actions.ts, línea
// `baseComisionableProveedor(liq)`) — así el total que ve el aliado y el que
// de verdad se registra en `aliados_b2b` no pueden divergir por una
// agregación o un redondeo distintos.
//
// #461 (migración 360, tarea 19): modo categoría ("matriz") también entra
// aquí cuando `modo_precio_matriz = 'pvp_proveedor'` — ahí SÍ existe tarifa
// de proveedor por categoría × acomodación (a diferencia de la modalidad
// 'neto', que sigue sin concepto de base comisionable, igual que siempre).
// El aliado elige CATEGORÍA en vez de salida, y habitaciones por
// acomodación igual que en modo salida; la liquidación pasa por la MISMA
// `liquidarSeleccion`/`baseComisionableProveedor`, solo que con
// `fuente: { modo: "categoria", precios }` en vez de `{ modo: "salida", … }`.
import type { SupabaseClient } from "@supabase/supabase-js";
import { calcularComisionProgramaVigente, type ComisionProgramaB2B } from "@/lib/programas/comisionB2BPrograma";
import {
  ACOMODACIONES_SALIDA,
  baseComisionableProveedor,
  liquidarSeleccion,
  precioUnitarioCategoria,
  precioUnitarioSalida,
  type NetoCategoria,
  type ProgramaPrecioCabecera,
  type SalidaPrecio,
} from "@/lib/programas/precioReserva57";
import { paxDeAcomodacion } from "@/lib/acomodaciones";

export type SalidaComisionPortal = { id: number; etiqueta: string | null; noches: number | null };
export type AcomodacionComisionPortal = { acomodacion: string; label: string; pax: number };

export type ComisionProgramaPortal = {
  nombre: string;
  moneda: string;
  /** "salida" (programa_salidas) o "categoria" (matriz en modalidad 'pvp_proveedor'). */
  modo: "salida" | "categoria";
  /** Solo las salidas NO "a solicitud" — no hay tarifa fija que mostrar en esas. Vacío en modo categoría. */
  salidas: SalidaComisionPortal[];
  salidaId: number | null;
  /** Categorías de la matriz (id + nombre), SOLO en modo categoría. */
  categorias: { id: number; nombre: string | null }[];
  categoriaId: number | null;
  /** Acomodaciones con precio real en la salida/categoría elegida (nunca "nino": sin tarifa de proveedor, en los dos modos — el niño se liquida por cantidad, no por habitación). */
  acomodaciones: AcomodacionComisionPortal[];
  /** Habitaciones por acomodación que se usaron para liquidar (eco de la selección, para precargar el formulario). */
  habitaciones: Record<string, number>;
  /** Pax total de la selección (adultos de las habitaciones elegidas). */
  totalPax: number;
  /** Motivo por el que NO se pudo liquidar la selección actual (p. ej. "0 habitaciones", acomodación sin precio) — nunca se inventa un total en este caso. */
  errorSeleccion: string | null;
  /** `null` = regla comisionable inactiva, o la selección tiene al menos una habitación sin tarifa de proveedor cargada — nunca un total "parcial" o adivinado. */
  comision: ComisionProgramaB2B | null;
  /**
   * Desglose "por persona" — SOLO cuando la selección usa una única
   * acomodación (mezclar Doble+Triple daría un "por persona" ambiguo, así
   * que en ese caso se omite y solo se muestra el total). Etiquétalo siempre
   * como "por persona" en la UI: la base es per-cápita, no por habitación.
   */
  comisionPorPersona: ComisionProgramaB2B | null;
} | null;

const LABEL_ACOM: Record<string, string> = {
  sencilla: "Sencilla (1 pax)",
  doble: "Doble (2 pax)",
  triple: "Triple (3 pax)",
  multiple: "Múltiple (4 pax)",
  cuadruple: "Cuádruple (4 pax)",
};

type FilaSalida = SalidaPrecio & { id: number; etiqueta: string | null };

const SIN_COMISION: Omit<Extract<ComisionProgramaPortal, object>, "nombre" | "moneda" | "modo"> = {
  salidas: [],
  salidaId: null,
  categorias: [],
  categoriaId: null,
  acomodaciones: [],
  habitaciones: {},
  totalPax: 0,
  errorSeleccion: null,
  comision: null,
  comisionPorPersona: null,
};

export async function cargarComisionProgramaPortal(
  sb: SupabaseClient,
  programaId: number,
  seleccion?: { salidaId?: number | null; categoriaId?: number | null; habitaciones?: Record<string, number> | null },
): Promise<ComisionProgramaPortal> {
  // Select como literal de UNA sola pieza (nunca concatenado con `+`): el
  // tipado de Supabase-js infiere las columnas a partir del TIPO literal del
  // string — una concatenación ensancha a `string` y la fila completa cae a
  // `GenericStringError` (todas las propiedades "no existen"), aunque las
  // columnas sean reales y el query funcione bien en runtime.
  const { data: p } = await sb
    .from("programas")
    .select("nombre, moneda, pct_mk, pct_fee_tarjeta, asistencia_medica_dia, dias, modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modalidad_mk, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision, regla_comisionable_impuesto_por_acomodacion, pct_participacion_b2b, publicado")
    .eq("id", programaId)
    .maybeSingle();
  if (!p || p.publicado !== true) return null;
  // El concepto de "tarifa de proveedor" (base comisionable) existe en modo
  // salida, y en modo categoría SOLO cuando la matriz está en modalidad
  // 'pvp_proveedor' (#461) — en 'neto' (default, histórica) la celda sigue
  // siendo un neto plano sin esa tarifa, igual que siempre.
  const modoSalida = p.modo_precio === "salida";
  const modoCategoria = p.modo_precio === "categoria" && p.modo_precio_matriz === "pvp_proveedor";
  if (!modoSalida && !modoCategoria) return null;

  const nombre = p.nombre as string;
  const moneda = (p.moneda as string | null) ?? "COP";
  const cabecera: ProgramaPrecioCabecera = {
    moneda,
    pct_mk: Number(p.pct_mk) || 0,
    pct_fee_tarjeta: Number(p.pct_fee_tarjeta) || 0,
    asistencia_medica_dia: Number(p.asistencia_medica_dia) || 0,
    dias: p.dias as number | null,
    regla_comisionable: p.regla_comisionable as boolean | null,
    regla_comisionable_modalidad_mk: p.regla_comisionable_modalidad_mk as string | null,
    regla_comisionable_modo: p.regla_comisionable_modo as string | null,
    regla_comisionable_valor: p.regla_comisionable_valor as number | null,
    regla_comisionable_pct_comision: p.regla_comisionable_pct_comision as number | null,
    regla_comisionable_impuesto_por_acomodacion: p.regla_comisionable_impuesto_por_acomodacion as boolean | null,
    modo_precio_matriz: p.modo_precio_matriz as string | null,
  };

  if (modoSalida) {
    return cargarPorSalida(sb, programaId, nombre, moneda, cabecera, p, seleccion);
  }
  return cargarPorCategoria(sb, programaId, nombre, moneda, cabecera, p, seleccion);
}

async function cargarPorSalida(
  sb: SupabaseClient,
  programaId: number,
  nombre: string,
  moneda: string,
  cabecera: ProgramaPrecioCabecera,
  p: { regla_comisionable_pct_comision: unknown; pct_participacion_b2b: unknown; modo_precio: unknown },
  seleccion?: { salidaId?: number | null; habitaciones?: Record<string, number> | null },
): Promise<ComisionProgramaPortal> {
  const { data: salidasRaw } = await sb
    .from("programa_salidas")
    .select("id, etiqueta, noches, bajo_solicitud, tarifa_sencilla, tarifa_doble, tarifa_triple, tarifa_multiple, neto_sencilla, neto_doble, neto_triple, neto_multiple, impuesto_sencilla, impuesto_doble, impuesto_triple, impuesto_multiple, pvp_proveedor_sencilla, pvp_proveedor_doble, pvp_proveedor_triple, pvp_proveedor_multiple, pvp_proveedor_nino")
    .eq("programa_id", programaId)
    .order("orden");
  const salidasDisponibles = ((salidasRaw ?? []) as FilaSalida[]).filter((s) => !s.bajo_solicitud);
  if (!salidasDisponibles.length) {
    return { nombre, moneda, modo: "salida", ...SIN_COMISION };
  }

  const salidaElegida = salidasDisponibles.find((s) => s.id === seleccion?.salidaId) ?? salidasDisponibles[0];
  const salidas = salidasDisponibles.map((s) => ({ id: s.id, etiqueta: s.etiqueta, noches: s.noches as number | null }));

  const acomodaciones: AcomodacionComisionPortal[] = ACOMODACIONES_SALIDA
    // #461 (364): en «Precio de venta del proveedor» la acomodación se ofrece si trae su precio de venta (no un neto).
    .filter((a) => a.acomodacion !== "nino" && (cabecera.modo_precio_matriz === "pvp_proveedor"
      ? Number((salidaElegida as Record<string, unknown>)[`pvp_proveedor_${a.acomodacion}`]) > 0
      : salidaElegida[a.neto] != null && Number(salidaElegida[a.neto]) > 0))
    .map((a) => ({ acomodacion: a.acomodacion, label: LABEL_ACOM[a.acomodacion] ?? a.acomodacion, pax: paxDeAcomodacion(a.acomodacion) }));
  if (!acomodaciones.length) {
    return { nombre, moneda, modo: "salida", ...SIN_COMISION, salidas, salidaId: salidaElegida.id };
  }

  const habitaciones = habitacionesElegidas(seleccion?.habitaciones, acomodaciones);

  // MISMA función y MISMO agregado que decide el total de la reserva real
  // (`reservarProgramaInterno` → `liquidarSeleccion` → `baseComisionableProveedor`).
  const liq = liquidarSeleccion({ programa: cabecera, fuente: { modo: "salida", salida: salidaElegida }, habitaciones, ninos: 0 });
  if (!liq.ok) {
    return { nombre, moneda, modo: "salida", ...SIN_COMISION, salidas, salidaId: salidaElegida.id, acomodaciones, habitaciones, errorSeleccion: liq.error };
  }

  const comisionPorPersona1 = liq.lineas.length === 1 ? precioUnitarioSalida(cabecera, salidaElegida, liq.lineas[0].acomodacion) : null;
  return terminarLiquidacion({ nombre, moneda, modo: "salida", salidas, salidaId: salidaElegida.id, categorias: [], categoriaId: null, acomodaciones, habitaciones, liq, p, comisionPorPersona1 });
}

async function cargarPorCategoria(
  sb: SupabaseClient,
  programaId: number,
  nombre: string,
  moneda: string,
  cabecera: ProgramaPrecioCabecera,
  p: { regla_comisionable_pct_comision: unknown; pct_participacion_b2b: unknown; modo_precio: unknown },
  seleccion?: { categoriaId?: number | null; habitaciones?: Record<string, number> | null },
): Promise<ComisionProgramaPortal> {
  const { data: categoriasRaw } = await sb
    .from("programa_categorias")
    .select("id, nombre")
    .eq("programa_id", programaId)
    .order("orden");
  const categoriasDisponibles = categoriasRaw ?? [];
  if (!categoriasDisponibles.length) {
    return { nombre, moneda, modo: "categoria", ...SIN_COMISION };
  }
  const categoriaElegida = categoriasDisponibles.find((c) => c.id === seleccion?.categoriaId) ?? categoriasDisponibles[0];
  const categorias = categoriasDisponibles.map((c) => ({ id: c.id, nombre: c.nombre as string | null }));

  const { data: preciosRaw } = await sb
    .from("programa_precios")
    .select("acomodacion, neto, pvp_proveedor, bajo_solicitud")
    .eq("categoria_id", categoriaElegida.id);
  const precios = (preciosRaw ?? []) as NetoCategoria[];

  // "nino" se excluye de las HABITACIONES elegibles por el mismo motivo que
  // en modo salida: aquí el aliado solo compone habitaciones (sencilla/
  // doble/triple/cuadruple), no niños por cantidad (`liquidarSeleccion` se
  // llama siempre con `ninos: 0`, igual que en modo salida).
  const acomodaciones: AcomodacionComisionPortal[] = precios
    .filter((row) => row.acomodacion !== "nino" && !row.bajo_solicitud && precioUnitarioCategoria(cabecera, row) != null)
    .map((row) => ({ acomodacion: row.acomodacion, label: LABEL_ACOM[row.acomodacion] ?? row.acomodacion, pax: paxDeAcomodacion(row.acomodacion) }));
  if (!acomodaciones.length) {
    return { nombre, moneda, modo: "categoria", ...SIN_COMISION, categorias, categoriaId: categoriaElegida.id };
  }

  const habitaciones = habitacionesElegidas(seleccion?.habitaciones, acomodaciones);

  const liq = liquidarSeleccion({ programa: cabecera, fuente: { modo: "categoria", precios }, habitaciones, ninos: 0 });
  if (!liq.ok) {
    return { nombre, moneda, modo: "categoria", ...SIN_COMISION, categorias, categoriaId: categoriaElegida.id, acomodaciones, habitaciones, errorSeleccion: liq.error };
  }

  const filaUnica = liq.lineas.length === 1 ? precios.find((row) => row.acomodacion === liq.lineas[0].acomodacion) ?? null : null;
  const comisionPorPersona1 = filaUnica ? precioUnitarioCategoria(cabecera, filaUnica) : null;
  return terminarLiquidacion({ nombre, moneda, modo: "categoria", salidas: [], salidaId: null, categorias, categoriaId: categoriaElegida.id, acomodaciones, habitaciones, liq, p, comisionPorPersona1 });
}

/** Selección: la del aliado si trae al menos una habitación > 0; si no, 1 habitación de la primera acomodación disponible (default razonable, nunca "0 habitaciones" en la primera carga). */
function habitacionesElegidas(pedidas: Record<string, number> | null | undefined, acomodaciones: AcomodacionComisionPortal[]): Record<string, number> {
  const filtradas = Object.fromEntries(
    Object.entries(pedidas ?? {}).filter(([k, n]) => acomodaciones.some((a) => a.acomodacion === k) && Number.isFinite(Number(n)) && Number(n) > 0),
  );
  return Object.keys(filtradas).length ? filtradas : { [acomodaciones[0].acomodacion]: 1 };
}

/** Cierre común a ambos modos: comisión total + "por persona" a partir de una liquidación ya exitosa. */
function terminarLiquidacion(a: {
  nombre: string; moneda: string; modo: "salida" | "categoria";
  salidas: SalidaComisionPortal[]; salidaId: number | null;
  categorias: { id: number; nombre: string | null }[]; categoriaId: number | null;
  acomodaciones: AcomodacionComisionPortal[]; habitaciones: Record<string, number>;
  liq: Extract<ReturnType<typeof liquidarSeleccion>, { ok: true }>;
  p: { regla_comisionable_pct_comision: unknown; pct_participacion_b2b: unknown; modo_precio: unknown };
  comisionPorPersona1: ReturnType<typeof precioUnitarioSalida>;
}): ComisionProgramaPortal {
  const baseTotal = baseComisionableProveedor(a.liq);
  // `modoPrecio` solo decide si un proveedor sin % configurado cae en la
  // excepción de matriz (comisión $0 de respaldo) o exige configurarlo (que
  // para el aliado nunca se distingue — el filtro de abajo ya oculta
  // cualquier comisión en $0, sea por 0% explícito o por falta de config; el
  // aviso interno es solo para el personal, nunca se le muestra aquí al aliado).
  const comision = baseTotal != null
    ? calcularComisionProgramaVigente({
        base: baseTotal,
        pctProveedorPrograma: a.p.regla_comisionable_pct_comision as number | null,
        pctParticipacionPrograma: a.p.pct_participacion_b2b as number | null,
        moneda: a.moneda,
        modoPrecio: a.p.modo_precio as string | null,
      })
    : null;

  // "Por persona": solo tiene sentido con una única acomodación en la
  // selección (con dos acomodaciones distintas, un "por persona" único sería
  // ambiguo — se omite y la UI solo muestra el total).
  let comisionPorPersona: ComisionProgramaB2B | null = null;
  if (a.comisionPorPersona1?.baseComisionable != null) {
    comisionPorPersona = calcularComisionProgramaVigente({
      base: a.comisionPorPersona1.baseComisionable,
      pctProveedorPrograma: a.p.regla_comisionable_pct_comision as number | null,
      pctParticipacionPrograma: a.p.pct_participacion_b2b as number | null,
      moneda: a.moneda,
      modoPrecio: a.p.modo_precio as string | null,
    });
  }

  return {
    nombre: a.nombre,
    moneda: a.moneda,
    modo: a.modo,
    salidas: a.salidas,
    salidaId: a.salidaId,
    categorias: a.categorias,
    categoriaId: a.categoriaId,
    acomodaciones: a.acomodaciones,
    habitaciones: a.habitaciones,
    totalPax: a.liq.totalPax,
    errorSeleccion: null,
    comision: comision && comision.importe > 0 ? comision : null,
    comisionPorPersona: comisionPorPersona && comisionPorPersona.importe > 0 ? comisionPorPersona : null,
  };
}
