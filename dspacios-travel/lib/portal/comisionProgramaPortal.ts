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
import type { SupabaseClient } from "@supabase/supabase-js";
import { calcularComisionProgramaVigente, type ComisionProgramaB2B } from "@/lib/programas/comisionB2BPrograma";
import {
  ACOMODACIONES_SALIDA,
  baseComisionableProveedor,
  liquidarSeleccion,
  precioUnitarioSalida,
  type ProgramaPrecioCabecera,
  type SalidaPrecio,
} from "@/lib/programas/precioReserva57";
import { paxDeAcomodacion } from "@/lib/acomodaciones";

export type SalidaComisionPortal = { id: number; etiqueta: string | null; noches: number | null };
export type AcomodacionComisionPortal = { acomodacion: string; label: string; pax: number };

export type ComisionProgramaPortal = {
  nombre: string;
  moneda: string;
  /** Solo las salidas NO "a solicitud" — no hay tarifa fija que mostrar en esas. */
  salidas: SalidaComisionPortal[];
  salidaId: number | null;
  /** Acomodaciones con precio real en la salida elegida (nunca "nino": sin tarifa de proveedor). */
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
};

type FilaSalida = SalidaPrecio & { id: number; etiqueta: string | null };

export async function cargarComisionProgramaPortal(
  sb: SupabaseClient,
  programaId: number,
  seleccion?: { salidaId?: number | null; habitaciones?: Record<string, number> | null },
): Promise<ComisionProgramaPortal> {
  // Select como literal de UNA sola pieza (nunca concatenado con `+`): el
  // tipado de Supabase-js infiere las columnas a partir del TIPO literal del
  // string — una concatenación ensancha a `string` y la fila completa cae a
  // `GenericStringError` (todas las propiedades "no existen"), aunque las
  // columnas sean reales y el query funcione bien en runtime.
  const { data: p } = await sb
    .from("programas")
    .select("nombre, moneda, pct_mk, pct_fee_tarjeta, asistencia_medica_dia, dias, modo_precio, regla_comisionable, regla_comisionable_modalidad_mk, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision, regla_comisionable_impuesto_por_acomodacion, pct_participacion_b2b, publicado")
    .eq("id", programaId)
    .maybeSingle();
  // El concepto de "tarifa de proveedor" (base comisionable) solo existe en modo
  // salida — modo categoría es un neto plano por categoría, sin esa tarifa.
  if (!p || p.publicado !== true || p.modo_precio !== "salida") return null;

  const { data: salidasRaw } = await sb
    .from("programa_salidas")
    .select("id, etiqueta, noches, bajo_solicitud, tarifa_sencilla, tarifa_doble, tarifa_triple, tarifa_multiple, neto_sencilla, neto_doble, neto_triple, neto_multiple, impuesto_sencilla, impuesto_doble, impuesto_triple, impuesto_multiple")
    .eq("programa_id", programaId)
    .order("orden");
  const nombre = p.nombre as string;
  const moneda = (p.moneda as string | null) ?? "COP";
  const salidasDisponibles = ((salidasRaw ?? []) as FilaSalida[]).filter((s) => !s.bajo_solicitud);
  if (!salidasDisponibles.length) {
    return { nombre, moneda, salidas: [], salidaId: null, acomodaciones: [], habitaciones: {}, totalPax: 0, errorSeleccion: null, comision: null, comisionPorPersona: null };
  }

  const salidaElegida = salidasDisponibles.find((s) => s.id === seleccion?.salidaId) ?? salidasDisponibles[0];
  const salidas = salidasDisponibles.map((s) => ({ id: s.id, etiqueta: s.etiqueta, noches: s.noches as number | null }));

  const acomodaciones: AcomodacionComisionPortal[] = ACOMODACIONES_SALIDA
    .filter((a) => a.acomodacion !== "nino" && salidaElegida[a.neto] != null && Number(salidaElegida[a.neto]) > 0)
    .map((a) => ({ acomodacion: a.acomodacion, label: LABEL_ACOM[a.acomodacion] ?? a.acomodacion, pax: paxDeAcomodacion(a.acomodacion) }));
  if (!acomodaciones.length) {
    return { nombre, moneda, salidas, salidaId: salidaElegida.id, acomodaciones: [], habitaciones: {}, totalPax: 0, errorSeleccion: null, comision: null, comisionPorPersona: null };
  }

  // Selección: la del aliado si trae al menos una habitación > 0; si no, 1
  // habitación de la primera acomodación disponible (default razonable, nunca
  // "0 habitaciones" en la primera carga).
  const habitacionesPedidas = Object.fromEntries(
    Object.entries(seleccion?.habitaciones ?? {}).filter(([k, n]) => acomodaciones.some((a) => a.acomodacion === k) && Number.isFinite(Number(n)) && Number(n) > 0),
  );
  const habitaciones = Object.keys(habitacionesPedidas).length ? habitacionesPedidas : { [acomodaciones[0].acomodacion]: 1 };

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
  };

  // MISMA función y MISMO agregado que decide el total de la reserva real
  // (`reservarProgramaInterno` → `liquidarSeleccion` → `baseComisionableProveedor`).
  const liq = liquidarSeleccion({ programa: cabecera, fuente: { modo: "salida", salida: salidaElegida }, habitaciones, ninos: 0 });
  if (!liq.ok) {
    return { nombre, moneda, salidas, salidaId: salidaElegida.id, acomodaciones, habitaciones, totalPax: 0, errorSeleccion: liq.error, comision: null, comisionPorPersona: null };
  }

  const baseTotal = baseComisionableProveedor(liq);
  // `modoPrecio` solo decide si un proveedor sin % configurado cae en la
  // excepción de matriz (comisión $0 de respaldo) o exige configurarlo (que
  // para el aliado nunca se distingue — el filtro de abajo ya oculta
  // cualquier comisión en $0, sea por 0% explícito o por falta de config; el
  // aviso interno es solo para el personal, nunca se le muestra aquí al aliado).
  const comision = baseTotal != null
    ? calcularComisionProgramaVigente({
        base: baseTotal,
        pctProveedorPrograma: p.regla_comisionable_pct_comision as number | null,
        pctParticipacionPrograma: p.pct_participacion_b2b as number | null,
        moneda,
        modoPrecio: p.modo_precio as string | null,
      })
    : null;

  // "Por persona": solo tiene sentido con una única acomodación en la
  // selección (con dos acomodaciones distintas, un "por persona" único sería
  // ambiguo — se omite y la UI solo muestra el total).
  let comisionPorPersona: ComisionProgramaB2B | null = null;
  if (liq.lineas.length === 1) {
    const unidad = precioUnitarioSalida(cabecera, salidaElegida, liq.lineas[0].acomodacion);
    if (unidad?.baseComisionable != null) {
      comisionPorPersona = calcularComisionProgramaVigente({
        base: unidad.baseComisionable,
        pctProveedorPrograma: p.regla_comisionable_pct_comision as number | null,
        pctParticipacionPrograma: p.pct_participacion_b2b as number | null,
        moneda,
        modoPrecio: p.modo_precio as string | null,
      });
    }
  }

  return {
    nombre,
    moneda,
    salidas,
    salidaId: salidaElegida.id,
    acomodaciones,
    habitaciones,
    totalPax: liq.totalPax,
    errorSeleccion: null,
    comision: comision && comision.importe > 0 ? comision : null,
    comisionPorPersona: comisionPorPersona && comisionPorPersona.importe > 0 ? comisionPorPersona : null,
  };
}
