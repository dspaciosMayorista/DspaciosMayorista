// Comisión B2B de una reserva desde el tarifario (#38).
//
// Antes, reservar insertaba la fila de `aliados_b2b` con el cliente de la
// sesión y descartaba el error: con un asesor `venta` (que convierte
// cotizaciones pero no escribe en `aliados_b2b` por RLS), o sin `aliadoId`, o
// si la lectura del aliado fallaba, el contrato quedaba SIN comisión y nadie
// se enteraba. Ahora:
//   · ANTES de numerar: una reserva B2B exige aliado y que se pueda leer
//     (`resolverAliadoReserva`); el plan de comisión es puro (`planComisionReserva`).
//   · DESPUÉS de crear la venta: la fila la crea `registrar_comision_b2b_reserva`
//     (migración 205, SECURITY DEFINER) que valida en la base usuario, rol,
//     tenant, aliado y venta, recalcula el importe y se niega a duplicar. Si
//     falla, quien llama revierte el contrato completo (nunca queda a medias).
import { pctComisionAliado } from "@/lib/finanzas/comisionB2B";
import { baseComisionableB2B } from "@/lib/calc/finanzas";
import { redondearDecimalExacto } from "@/lib/calc/redondeoDecimalExacto";
import type { createClient } from "@/lib/supabase/server";

type Sb = Awaited<ReturnType<typeof createClient>>;

export type TipoAsesor = "interno" | "agencia" | "freelance";
export type ModoCompra = "neta" | "comisionable";
/** Qué regla de redondeo produjo (o debe producir) la comisión ordinaria de un plan: "historica" = siempre
 * al peso/unidad entera, sin importar la moneda (la regla de SIEMPRE, antes de esta ronda); "actual" = USD
 * al centavo, el resto al peso (esta ronda). Un plan guardado SIN este campo (de antes de que existiera) se
 * trata como "historica" — nunca se reinterpreta en silencio con la regla nueva. */
export type ReglaOrdinaria = "historica" | "actual";

/** Aliado obligatorio y legible para una reserva B2B; devuelve el % con el que nace. */
export async function resolverAliadoReserva(
  sb: Sb,
  tipoAsesor: TipoAsesor,
  aliadoId: number | null | undefined,
): Promise<{ ok: true; aliadoId: number; pct: number } | { ok: false; error: string }> {
  if (tipoAsesor !== "agencia" && tipoAsesor !== "freelance") {
    return { ok: false, error: "Tipo de venta B2B inválido." };
  }
  if (!(Number.isInteger(aliadoId) && (aliadoId as number) > 0)) {
    return { ok: false, error: `Esta reserva es B2B: falta la ${tipoAsesor} del catálogo. Sin aliado no se puede registrar su comisión.` };
  }
  const { data: al, error } = await sb.from("aliados").select("id, tipo, pct_comision").eq("id", aliadoId as number).maybeSingle();
  if (error) return { ok: false, error: `No se pudo leer el aliado de la reserva (${error.message}).` };
  const aliado = al as { id: number; tipo: string | null; pct_comision: number | null } | null;
  if (!aliado) return { ok: false, error: "El aliado de la reserva no existe en el catálogo." };
  if (aliado.tipo && aliado.tipo !== tipoAsesor) {
    return { ok: false, error: `El aliado elegido es de tipo "${aliado.tipo}", no "${tipoAsesor}".` };
  }
  let valorParametro: unknown = null;
  if (aliado.pct_comision == null) {
    const parametro = tipoAsesor === "agencia" ? "COMISION_AGENCIA" : "COMISION_FREELANCE";
    const { data: p, error: ep } = await sb.from("parametros_tributarios").select("valor").eq("parametro", parametro).maybeSingle();
    // Sin el % del aliado, el parámetro decide: si no se puede leer, no se
    // adivina (la base lo recalcula y no cuadraría).
    if (ep) return { ok: false, error: `No se pudo leer el % de comisión general (${ep.message}).` };
    valorParametro = (p as { valor: unknown } | null)?.valor ?? null;
  }
  return { ok: true, aliadoId: aliado.id, pct: pctComisionAliado(aliado.pct_comision, valorParametro, tipoAsesor) };
}

export type PlanComisionReserva = {
  pct: number;
  base: number;
  /** ventas.comision_b2b (solo con modo de compra). */
  comision: number | null;
  modoCompra: ModoCompra | null;
  /** ventas.comision_estado: 'descontada' (neta) | 'pendiente' (comisionable) | null. */
  comisionEstado: "descontada" | "pendiente" | null;
  /** ventas.precio_venta: en neta, PVP − comisión. */
  precioFinal: number;
};

/**
 * Comisión ORDINARIA B2B (ronda dic-2026, instrucción del dueño): en USD se liquida AL CENTAVO (2 decimales);
 * en cualquier otra moneda (COP, o ausente — el default histórico) se sigue liquidando al PESO, exactamente
 * como siempre. Nunca toca el redondeo de la participación del aliado en el recobro (#97/#14-A), que tiene su
 * propia regla en `acuerdoComision.ts` (`redondear`) — ni los importes ya sellados de acuerdos previos
 * (fórmula pura, solo afecta a un cálculo NUEVO, nunca recalcula ni sobrescribe lo ya guardado).
 *
 * `regla` distingue EXPLÍCITAMENTE qué fórmula aplica: "historica" (default ausente en planes guardados de
 * antes de esta ronda) SIEMPRE al peso/unidad entera, sin importar la moneda — así un plan USD ya sellado
 * (ej. PVP 152,49, comisión 30,00, NETO 122,49) se relee y convierte EXACTO, nunca recalculado al centavo.
 * "actual" (el default de cualquier cálculo NUEVO) aplica la regla de esta ronda. El redondeo en sí usa
 * `redondearDecimalExacto` (nunca `Math.round` plano) para que JS y PostgreSQL coincidan en los medios
 * centavos/pesos exactos (ej. USD 1,13 × 50 % = 0,565 matemático exacto → 0,57, no 0,56 por el binario de JS).
 */
export function redondearComisionOrdinaria(monto: number, moneda: string | null | undefined, regla: ReglaOrdinaria = "actual"): number {
  if (regla === "historica") return redondearDecimalExacto(monto, 0);
  return moneda === "USD" ? redondearDecimalExacto(monto, 2) : redondearDecimalExacto(monto, 0);
}

/**
 * (ronda dic-2026, 5ª vuelta) Un contrato NETO sin plan #97 vinculado (nace directo en `aliados_b2b`, p. ej.
 * con el ciclo de comisión apagado) no tiene una columna persistida que diga con qué regla se liquidó — a
 * diferencia del plan (`comision_plan.redondeo_regla`), que SÍ la guarda explícita. No se puede, entonces,
 * asumir "actual" a ciegas (eso reescribiría en el documento la tarifa/ajuste de un contrato USD histórico
 * con la regla equivocada). Se infiere de la EVIDENCIA ya guardada: la comisión ordinaria que de hecho quedó
 * escrita (`ventas.comision_b2b` menos la participación del aliado en el recobro, que siempre redondea al
 * peso/dólar entero sin importar la regla) se compara contra lo que CADA regla habría producido para la
 * misma base/porcentaje. Solo distingue en USD — en COP ambas reglas dan el mismo número, así que no hay
 * ambigüedad que resolver. Sin evidencia suficiente (base/pct/comisión faltantes), el default seguro es
 * "actual": nunca se INVENTA un histórico que los datos no respaldan.
 *
 * (6ª vuelta) Cuando la comisión final EMPATA entre ambas reglas (el producto base×pct con el ajuste #120 ya
 * incluido cae justo en un dólar entero, aunque SIN el ajuste no habría empatado — ej. PVP 180 con ajuste
 * +2, comisión 36,00/NETO 144,00 en ambas reglas, pero la tarifa por adulto sí difiere: 71,00 histórica vs.
 * 71,20 actual) la aritmética por sí sola no alcanza. `reglaCotizacion` es la evidencia COMPLEMENTARIA
 * persistida para ese empate — típicamente `cotizaciones.payload.b2bAsistido.regla_ordinaria` de la
 * cotización de carrito que originó el contrato (`ventas.cotizacion_origen_id`, 238, inmutable) — y SOLO
 * decide cuando la aritmética empata o falta; con evidencia aritmética inequívoca, esa sigue mandando.
 *
 * (7ª vuelta) Un contrato USD DIRECTO (sin plan #97 NI cotización de carrito detrás) no tiene NINGUNA de las
 * dos evidencias anteriores — ni `comision_plan.redondeo_regla` ni `cotizaciones.payload.b2bAsistido.
 * regla_ordinaria`. Si además la aritmética empata, el ÚLTIMO recurso es `corteFijadoEn`/`creadoEn`: el
 * corte persistido en `public.corte_regla_ordinaria` (fijado UNA vez, al aplicar la 351) comparado contra
 * `ventas.created_at` — anterior o igual al corte ⇒ "historica" (el contrato nació antes de que existiera la
 * regla nueva), posterior ⇒ "actual". Sin ninguna de las tres evidencias, el default sigue siendo "actual".
 */
export function inferirReglaOrdinariaDeLiquidacion(args: {
  moneda: string | null | undefined;
  baseComision: number | null | undefined;
  pctComision: number | null | undefined;
  ordinariaGuardada: number | null | undefined;
  reglaCotizacion?: ReglaOrdinaria | null;
  /** Último recurso (7ª vuelta): fecha de creación del contrato, para compararla contra `corteFijadoEn`. */
  creadoEn?: string | number | Date | null;
  /** `public.corte_regla_ordinaria.fijado_en` — el momento en que se activó la regla nueva. */
  corteFijadoEn?: string | number | Date | null;
}): ReglaOrdinaria {
  const porCorte = (): ReglaOrdinaria => {
    if (args.reglaCotizacion) return args.reglaCotizacion;
    if (args.creadoEn == null || args.corteFijadoEn == null) return "actual";
    const creado = new Date(args.creadoEn).getTime();
    const corte = new Date(args.corteFijadoEn).getTime();
    if (!Number.isFinite(creado) || !Number.isFinite(corte)) return "actual";
    return creado <= corte ? "historica" : "actual";
  };
  if (args.moneda !== "USD") return "actual";
  const base = Number(args.baseComision);
  const pct = Number(args.pctComision);
  const guardada = Number(args.ordinariaGuardada);
  if (!Number.isFinite(base) || !Number.isFinite(pct) || !Number.isFinite(guardada)) return porCorte();
  const producto = base * pct;
  const historica = redondearComisionOrdinaria(producto, args.moneda, "historica");
  const actual = redondearComisionOrdinaria(producto, args.moneda, "actual");
  const coincideHistorica = Math.abs(guardada - historica) < 0.005;
  const coincideActual = Math.abs(guardada - actual) < 0.005;
  if (coincideHistorica && !coincideActual) return "historica"; // evidencia inequívoca de la regla vieja
  if (coincideActual && !coincideHistorica) return "actual"; // evidencia inequívoca de la regla nueva
  // Empate (ambas coinciden, o ninguna cuadra): decide la evidencia complementaria de la cotización, si la
  // hay, y si no, el corte persistido.
  return porCorte();
}

/** Mismo cálculo que recalcula registrar_comision_b2b_reserva en la base. */
export function planComisionReserva(args: {
  modoCompra: string | null | undefined;
  precioVenta: number;
  impuesto: number;
  pct: number;
  /** Moneda de la venta — decide el redondeo de la comisión ORDINARIA (ver `redondearComisionOrdinaria`). Ausente = COP (comportamiento histórico). */
  moneda?: string | null;
  /** "historica" solo para RELEER un plan ya sellado antes de esta ronda (nunca para un cálculo nuevo). Ausente = "actual". */
  regla?: ReglaOrdinaria;
}): { ok: true; plan: PlanComisionReserva } | { ok: false; error: string } {
  const modo = args.modoCompra ?? null;
  if (modo !== null && modo !== "neta" && modo !== "comisionable") {
    return { ok: false, error: "Modo de compra B2B inválido." };
  }
  const base = baseComisionableB2B(args.precioVenta, args.impuesto);
  if (modo === null) {
    return { ok: true, plan: { pct: args.pct, base, comision: null, modoCompra: null, comisionEstado: null, precioFinal: args.precioVenta } };
  }
  const comision = redondearComisionOrdinaria(base * args.pct, args.moneda, args.regla);
  return {
    ok: true,
    plan: {
      pct: args.pct,
      base,
      comision,
      modoCompra: modo,
      comisionEstado: modo === "neta" ? "descontada" : "pendiente",
      precioFinal: modo === "neta" ? Math.max(0, args.precioVenta - comision) : args.precioVenta,
    },
  };
}

/** Crea la fila de aliados_b2b de la reserva; el error NUNCA se descarta. */
export async function registrarComisionReserva(
  sb: Sb,
  numero: string,
  aliadoId: number,
): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  let data: unknown;
  try {
    const r = await sb.rpc("registrar_comision_b2b_reserva", { p_numero: numero, p_aliado_id: aliadoId });
    if (r.error) return { ok: false, error: `No se pudo registrar la comisión B2B de la reserva: ${r.error.message}` };
    data = r.data;
  } catch (e) {
    // Un fallo de red/cliente tampoco puede saltarse la reversión del contrato.
    return { ok: false, error: `No se pudo registrar la comisión B2B de la reserva: ${e instanceof Error ? e.message : "error desconocido"}` };
  }
  if (typeof data !== "number" && typeof data !== "string") {
    return { ok: false, error: "No se pudo registrar la comisión B2B de la reserva (sin confirmación de la base)." };
  }
  return { ok: true, id: Number(data) };
}
