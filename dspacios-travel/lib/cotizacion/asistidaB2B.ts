// #102 — Cotización ASISTIDA B2B desde el carrito del Tarifario: reglas PURAS (sin I/O).
//
// Un empleado de Mayorista cotiza el carrito para un aliado identificado (agencia o freelance) del catálogo
// `aliados`, en una de dos modalidades:
//   · "comisionable" (PVP con comisión): el comprador paga el PVP; la comisión queda PENDIENTE.
//   · "neta" (NETO): el comprador paga PVP − comisión; la comisión queda DESCONTADA y no se paga dos veces.
//
// Aquí NO se inventa ninguna fórmula: la comisión sale de `planComisionReserva` (#38/#30, espejo de la migración 205:
// base = máximo(PVP − impuesto, 0), % propio del aliado o parámetro general si es NULL, un 0 explícito se respeta) y el % de
// `pctComisionAliado`. Lo nuevo es (1) QUIÉN puede asistir, (2) el CONGELADO de los términos dentro de la cotización y
// (3) la comparación de ese congelado contra lo vivo al convertir, que rechaza antes de numerar en vez de recalcular en silencio.
//
// El navegador solo ELIGE (aliado + modalidad). Nada de lo que mande —canal, porcentaje, base, total— es autoridad.
import { pctComisionAliado } from "@/lib/finanzas/comisionB2B";
import { planComisionReserva, type ModoCompra, type PlanComisionReserva, type ReglaOrdinaria } from "@/lib/reservar/comisionReserva";
import { acuerdosPorContrato } from "@/lib/cotizacion/recobroCarrito";
import { aCentavos } from "@/lib/cotizacion/netoHija";
import type { TerminosLiquidacionNeto } from "@/lib/contrato/efectoAjusteRedondeoNeto";
import { aMayusculasNombre } from "@/lib/texto/mayusculas";

/**
 * Roles que pueden ASISTIR una venta B2B (lista explícita, decisión del dueño). No se deriva de ROLES_INTERNOS: `control_vuelo`
 * es interno pero no comercial. `venta` conoce los términos comerciales de la cotización (aliado, %, comisión, total exigible)
 * y elige PVP/NETO; no gana ningún acceso nuevo a costos ni márgenes internos.
 */
export const ROLES_ASISTENCIA_B2B = ["superadmin", "gerencia", "administracion", "operaciones", "venta"] as const;
export type RolAsistenciaB2B = (typeof ROLES_ASISTENCIA_B2B)[number];

/** El carrito del Tarifario es un producto exclusivo de Mayorista (la cotización nace con este tenant fijo). */
export const TENANT_ASISTENCIA_B2B = "mayorista";

export type TipoAliadoB2B = "agencia" | "freelance";
export type OrigenPctB2B = "aliado" | "general" | "defecto";

/** Una unidad cotizada (hotel/bloqueo o servicio) con lo que aporta al PVP y al impuesto no comisionable. */
export type LineaB2B = {
  clave: string;
  /** PVP de la unidad tal como lo liquida el tarifario (SIN recobro). */
  pvp: number;
  impuesto: number;
  /** #14-A: parte del recobro del carrito que cae en esta unidad (dentro de la tarifa de adulto; reparto por igual entre adultos). Ausente = 0. */
  recobro?: number;
};

/** #14-A: recobro sellado en el plan. `participacion` es el IMPORTE FINAL (entero de moneda) ya resuelto en el servidor; `pct_participacion`/`origen_participacion` solo documentan de dónde salió. */
export type RecobroPlan = { total: number; participacion: number; pct_participacion: number | null; origen_participacion: "formulario" | "parametro" };
/** Quién selló el plan: personal interno (venta asistida) o el propio aliado (carrito del aliado directo, derivado de su sesión). */
export type OrigenPlanB2B = "asistida" | "aliado_directo";
export type RolActorPlan = RolAsistenciaB2B | "agencia" | "freelance";

export type PlanB2BCotizacion = {
  version: 1;
  aliado_id: number;
  /** Solo para mostrar; la autoridad es `aliado_id` (se vuelve a leer del catálogo al convertir). */
  aliado_nombre: string;
  /**
   * Documento fiscal del aliado (sin tipo) y su tipo TAL COMO se mostraron como cliente de la cotización NETO (catálogo `aliados`, resueltos en servidor).
   * Congelados con el plan: la conversión exige que el catálogo vivo diga lo mismo (`compararIdentidadAliadoConCongelada`). `undefined` = plan guardado
   * antes de este campo (no se puede acreditar qué se mostró); `null` = el aliado no tenía documento al cotizar.
   */
  aliado_documento?: string | null;
  aliado_tipo_documento?: string | null;
  tipo_asesor: TipoAliadoB2B;
  modo_compra: ModoCompra;
  moneda: string;
  /** Regla de redondeo de la comisión ORDINARIA (ronda dic-2026): EXPLÍCITA en todo plan nuevo ("actual" —
   * USD al centavo, el resto al peso). `undefined` = plan sellado ANTES de que este campo existiera: se trata
   * como "historica" (siempre al peso/unidad entera) al releerlo/convertirlo, NUNCA se reinterpreta con la
   * regla nueva — así un plan USD ya sellado conserva su comisión/NETO exactos. */
  regla_ordinaria?: ReglaOrdinaria;
  pvp: number;
  impuesto: number;
  base: number;
  pct: number;
  pct_origen: OrigenPctB2B;
  comision: number;
  comision_estado: "pendiente" | "descontada";
  /** Lo que se le cobra al comprador: PVP en comisionable, PVP − comisión en neta. */
  total_exigible: number;
  /** Una línea por unidad (`item-N` / `tour-N`): permite comparar por grupo cuando se convierte "1 contrato por destino". */
  lineas: LineaB2B[];
  /** Empleado que asistió (autor interno) o, en el carrito del aliado directo, el propio aliado. El beneficiario es SIEMPRE el aliado. */
  asistido_por: { id: string; email: string | null; rol: RolActorPlan };
  /** Ausente = venta asistida (formato anterior). */
  origen?: OrigenPlanB2B;
  /** Ausente = sin recobro: toda la liquidación es la de siempre. */
  recobro?: RecobroPlan;
  congelado_en: string;
};

const EPS = 0.005;
const redondear2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const finito = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export const MENSAJE_TERMINOS_CAMBIARON =
  "Los términos B2B de esta cotización cambiaron desde que se cotizó (precio, impuesto, porcentaje de comisión o aliado). No se creó ningún contrato: genera una cotización nueva desde el tarifario para congelar los valores vigentes.";
export const MENSAJE_IDENTIDAD_ALIADO_CAMBIO =
  "La identidad fiscal del aliado (nombre o documento) cambió desde que se cotizó, y en una venta NETO el aliado es el cliente del contrato. No se creó ningún contrato: genera una cotización nueva desde el tarifario para congelar la identidad vigente.";
export const MENSAJE_COTIZACION_B2B_INVALIDA =
  "Los términos B2B guardados en esta cotización están incompletos o no son consistentes; no se puede convertir. Genera una cotización nueva desde el tarifario.";
export const MENSAJE_SIN_PERMISO_B2B = "Tu rol no puede cotizar ni convertir ventas B2B asistidas.";

// ── Quién puede asistir ─────────────────────────────────────────────────────

export type PerfilAsistencia = { rol: string | null | undefined; activo: boolean | null | undefined; tenant: string | null | undefined };

/**
 * Autoridad del ACTOR (sale de la sesión + `usuarios`, nunca del navegador): usuario activo, rol de la lista explícita y agencia
 * Mayorista (superadmin opera sobre cualquiera). Falla cerrado ante cualquier dato ausente.
 */
export function autorizarActorAsistenciaB2B(
  perfil: PerfilAsistencia | null | undefined,
): { ok: true; rol: RolAsistenciaB2B; superadmin: boolean } | { ok: false; error: string } {
  if (!perfil || perfil.activo !== true) return { ok: false, error: "Tu sesión no es válida. Vuelve a iniciar sesión." };
  const rol = perfil.rol;
  if (typeof rol !== "string" || !(ROLES_ASISTENCIA_B2B as readonly string[]).includes(rol)) return { ok: false, error: MENSAJE_SIN_PERMISO_B2B };
  const superadmin = rol === "superadmin";
  if (!superadmin && perfil.tenant !== TENANT_ASISTENCIA_B2B) {
    return { ok: false, error: "La venta B2B asistida solo está disponible para el personal de Mayorista." };
  }
  return { ok: true, rol: rol as RolAsistenciaB2B, superadmin };
}

// ── Entrada del navegador (solo ELIGE) ───────────────────────────────────────

/** Desglose que el usuario VIO en la vista previa (lo que el navegador devuelve para confirmar). Solo se COMPARA con el cálculo del servidor; nunca lo reemplaza. */
export type TerminosVistos = Pick<PlanB2BCotizacion, "modo_compra" | "moneda" | "pvp" | "impuesto" | "base" | "pct" | "pct_origen" | "comision" | "total_exigible">;
export type EntradaAsistencia = { aliadoId: number; modo: ModoCompra; vistos?: TerminosVistos };

export const MENSAJE_TERMINOS_VISTOS_CAMBIARON =
  "Los términos de la venta B2B cambiaron desde el desglose que viste (precio, impuesto, base, porcentaje, comisión o total). No se creó la cotización: revisa el desglose actualizado y confirma de nuevo.";

function leerVistos(v: unknown): TerminosVistos | null {
  if (!esObjeto(v)) return null;
  if (v.modo_compra !== "comisionable" && v.modo_compra !== "neta") return null;
  if (typeof v.moneda !== "string" || !v.moneda) return null;
  if (v.pct_origen !== "aliado" && v.pct_origen !== "general" && v.pct_origen !== "defecto") return null;
  for (const k of ["pvp", "impuesto", "base", "pct", "comision", "total_exigible"] as const) if (!finito(v[k])) return null;
  return { modo_compra: v.modo_compra, moneda: v.moneda, pct_origen: v.pct_origen, pvp: v.pvp as number, impuesto: v.impuesto as number, base: v.base as number, pct: v.pct as number, comision: v.comision as number, total_exigible: v.total_exigible as number };
}

/**
 * #14-A: el aliado directo no manda `asistencia`; si vio la liquidación con recobro, manda `vistos` al nivel de la solicitud y el servidor los compara con lo que liquida AL GENERAR (mismo mecanismo
 * de la venta asistida). Ausente ⇒ sin comparación (el servidor igual recalcula todo); ilegible ⇒ error, nunca se ignora en silencio.
 */
export function leerVistosEntrada(raw: unknown): { ok: true; vistos?: TerminosVistos } | { ok: false; error: string } {
  if (!esObjeto(raw) || raw.vistos === undefined || raw.vistos === null) return { ok: true };
  const vistos = leerVistos(raw.vistos);
  return vistos ? { ok: true, vistos } : { ok: false, error: "El desglose que se confirmó no es válido. Vuelve a calcular la liquidación." };
}

/** Los términos que el servidor liquida AHORA deben ser los que el usuario vio: cualquier diferencia (más allá de medio centavo) ⇒ no se crea nada. */
export function compararTerminosVistos(vistos: TerminosVistos, plan: PlanB2BCotizacion): { ok: true } | { ok: false; error: string } {
  const igual = (a: number, b: number) => Math.abs(a - b) <= EPS;
  const cuadra = vistos.modo_compra === plan.modo_compra && vistos.moneda === plan.moneda && vistos.pct_origen === plan.pct_origen
    && igual(vistos.pvp, plan.pvp) && igual(vistos.impuesto, plan.impuesto) && igual(vistos.base, plan.base)
    && Math.abs(vistos.pct - plan.pct) <= 1e-9 && igual(vistos.comision, plan.comision) && igual(vistos.total_exigible, plan.total_exigible);
  return cuadra ? { ok: true } : { ok: false, error: MENSAJE_TERMINOS_VISTOS_CAMBIARON };
}

/**
 * `asistencia` ausente / null / `{canal:"b2c"}` ⇒ cotización B2C de siempre. `{canal:"b2b", aliadoId, modo}` ⇒ B2B asistida.
 * Cualquier otra forma se rechaza (nunca se interpreta como B2C en silencio). Esto NO autoriza nada: ver `autorizarActorAsistenciaB2B`.
 */
export function leerAsistenciaB2BEntrada(raw: unknown): { ok: true; asistencia: EntradaAsistencia | null } | { ok: false; error: string } {
  if (!esObjeto(raw) || raw.asistencia === undefined || raw.asistencia === null) return { ok: true, asistencia: null };
  const a = raw.asistencia;
  if (!esObjeto(a)) return { ok: false, error: "La venta asistida no es válida." };
  if (a.canal === "b2c") return { ok: true, asistencia: null };
  if (a.canal !== "b2b") return { ok: false, error: "Elige si la venta es para un cliente final (B2C) o para un aliado (B2B)." };
  const id = a.aliadoId;
  if (!(typeof id === "number" && Number.isInteger(id) && id > 0)) return { ok: false, error: "Elige el aliado (agencia o freelance) de la venta B2B." };
  if (a.modo !== "comisionable" && a.modo !== "neta") return { ok: false, error: "Elige la modalidad de la venta B2B: PVP con comisión o NETO." };
  // `vistos` es opcional, pero si llega debe ser un desglose bien formado: uno ilegible no se ignora en silencio.
  if (a.vistos === undefined || a.vistos === null) return { ok: true, asistencia: { aliadoId: id, modo: a.modo } };
  const vistos = leerVistos(a.vistos);
  if (!vistos) return { ok: false, error: "El desglose que se confirmó no es válido. Vuelve a elegir el aliado para recalcularlo." };
  return { ok: true, asistencia: { aliadoId: id, modo: a.modo, vistos } };
}

// ── Aliado (catálogo) y porcentaje ───────────────────────────────────────────

export type FilaAliadoCatalogo = {
  id: number | null | undefined;
  nombre: string | null | undefined;
  tipo: string | null | undefined;
  pct_comision: number | string | null | undefined;
  activo: boolean | null | undefined;
};

export type AliadoAsistencia = { id: number; nombre: string; tipo: TipoAliadoB2B; pctAliado: number | null };

/** El aliado existe, está ACTIVO y es agencia o freelance. El tipo sale del catálogo, no del navegador. */
export function evaluarAliadoAsistencia(fila: FilaAliadoCatalogo | null | undefined): { ok: true; aliado: AliadoAsistencia } | { ok: false; error: string } {
  if (!fila || !(typeof fila.id === "number" && fila.id > 0)) return { ok: false, error: "El aliado elegido no existe en el catálogo." };
  if (fila.activo !== true) return { ok: false, error: "El aliado elegido está inactivo; no se le pueden cotizar ventas." };
  if (fila.tipo !== "agencia" && fila.tipo !== "freelance") return { ok: false, error: "El aliado elegido no es una agencia ni un freelance." };
  const nombre = (fila.nombre ?? "").trim();
  if (!nombre) return { ok: false, error: "El aliado elegido no tiene nombre en el catálogo." };
  const pct = fila.pct_comision == null || fila.pct_comision === "" ? null : Number(fila.pct_comision);
  return { ok: true, aliado: { id: fila.id, nombre, tipo: fila.tipo, pctAliado: pct != null && Number.isFinite(pct) ? pct : null } };
}

/**
 * % con el que nace la comisión y DE DÓNDE sale: el propio del aliado (un 0 explícito se respeta), si no el parámetro general
 * de su tipo, si no el 12 % agencia / 11 % freelance. El número lo calcula `pctComisionAliado` (la misma función que usan
 * `resolverAliadoReserva` y la base); aquí solo se etiqueta el origen con los MISMOS predicados.
 */
export function resolverPctB2B(pctAliado: number | null | undefined, valorParametro: unknown, tipo: TipoAliadoB2B): { pct: number; origen: OrigenPctB2B } {
  const propio = pctAliado != null && Number.isFinite(Number(pctAliado));
  const param = valorParametro == null || valorParametro === "" ? NaN : Number(valorParametro);
  const origen: OrigenPctB2B = propio ? "aliado" : Number.isFinite(param) ? "general" : "defecto";
  return { pct: pctComisionAliado(pctAliado, valorParametro, tipo), origen };
}

export const ETIQUETA_ORIGEN_PCT: Record<OrigenPctB2B, string> = {
  aliado: "Porcentaje propio del aliado",
  general: "Porcentaje general del sistema",
  defecto: "Porcentaje por defecto (el parámetro general no está configurado)",
};
export const ETIQUETA_MODO_B2B: Record<ModoCompra, string> = { comisionable: "PVP con comisión", neta: "NETO" };

// ── Construcción y consistencia del plan congelado ───────────────────────────

function sumarLineas(lineas: readonly LineaB2B[]): { pvp: number; impuesto: number } {
  return { pvp: redondear2(lineas.reduce((s, l) => s + l.pvp, 0)), impuesto: redondear2(lineas.reduce((s, l) => s + l.impuesto, 0)) };
}

function lineasValidas(lineas: readonly LineaB2B[]): boolean {
  if (!lineas.length) return false;
  const claves = new Set<string>();
  for (const l of lineas) {
    if (!l || typeof l.clave !== "string" || !l.clave || claves.has(l.clave)) return false;
    claves.add(l.clave);
    if (!finito(l.pvp) || l.pvp < 0 || !finito(l.impuesto) || l.impuesto < 0) return false;
    if (l.recobro != null && (!finito(l.recobro) || l.recobro < 0)) return false;
  }
  return true;
}

function pctValido(pct: number): boolean {
  return Number.isFinite(pct) && pct >= 0 && pct <= 1;
}

export type LiquidacionPlanB2B = {
  pvp: number; impuesto: number; base: number;
  /** Lo que gana el aliado en total (ordinaria + participación). Sin recobro = la comisión de siempre. */
  comision: number; comisionEstado: "pendiente" | "descontada"; totalExigible: number;
};

/**
 * ÚNICA fórmula del plan (cotizar y releer lo guardado). Sin recobro: `planComisionReserva`, exactamente como antes. Con recobro: `acuerdosPorContrato` (#97) sobre un solo contrato =
 * el carrito completo: PVP con recobro, base sin BNC y sin el recobro cuando hay participación, y en NETO exigible = PVP con recobro − (ordinaria + participación).
 */
export function liquidarPlanB2B(args: { modo: ModoCompra; pct: number; moneda: string; regla?: ReglaOrdinaria; lineas: readonly LineaB2B[]; recobro?: Pick<RecobroPlan, "total" | "participacion"> | null }): { ok: true; liq: LiquidacionPlanB2B } | { ok: false; error: string } {
  const { pvp: pvpSin, impuesto } = sumarLineas(args.lineas);
  const recobroLineas = redondear2(args.lineas.reduce((x, l) => x + (l.recobro ?? 0), 0));
  const total = args.recobro?.total ?? 0;
  if (!(recobroLineas > 0) && !(total > 0)) {
    const r = planComisionReserva({ modoCompra: args.modo, precioVenta: pvpSin, impuesto, pct: args.pct, moneda: args.moneda, regla: args.regla });
    if (!r.ok) return r;
    const p = r.plan;
    return { ok: true, liq: { pvp: pvpSin, impuesto, base: p.base, comision: p.comision ?? 0, comisionEstado: p.comisionEstado === "descontada" ? "descontada" : "pendiente", totalExigible: p.precioFinal } };
  }
  if (aCentavos(recobroLineas) !== aCentavos(total)) return { ok: false, error: "El recobro repartido en las unidades no suma el recobro del carrito." };
  const a = acuerdosPorContrato({
    contratos: [{ clave: "carrito", pvpCent: aCentavos(pvpSin), bncCent: aCentavos(impuesto), recobroCent: aCentavos(total) }],
    recobroTotal: total, participacion: { modo: "valor", valor: args.recobro?.participacion ?? 0 }, pct: args.pct, moneda: args.moneda, regla: args.regla,
  });
  if (!a.ok) return a;
  const c = a.valor[0];
  const neta = args.modo === "neta";
  return { ok: true, liq: { pvp: Number(c.totalCent) / 100, impuesto, base: Number(c.baseCent) / 100, comision: Number(c.totalAliadoCent) / 100, comisionEstado: neta ? "descontada" : "pendiente", totalExigible: Number(neta ? c.exigibleNetoCent : c.totalCent) / 100 } };
}

export function construirPlanB2B(args: {
  aliado: AliadoAsistencia;
  pct: number;
  pctOrigen: OrigenPctB2B;
  modo: ModoCompra;
  moneda: string;
  lineas: readonly LineaB2B[];
  /** Documento y tipo del aliado según el catálogo, para congelarlos junto al nombre. */
  identidad?: { documento: string | null; tipoDocumento: string | null };
  actor: { id: string; email: string | null; rol: RolActorPlan };
  congeladoEn: string;
  /** #14-A. `origen` ausente = venta asistida (formato anterior). */
  origen?: OrigenPlanB2B;
  recobro?: RecobroPlan | null;
}): { ok: true; plan: PlanB2BCotizacion } | { ok: false; error: string } {
  if (!lineasValidas(args.lineas)) return { ok: false, error: "No se pudieron determinar los valores de la cotización para la venta B2B." };
  if (!pctValido(args.pct)) return { ok: false, error: "El porcentaje de comisión del aliado está fuera de rango (0 a 100 %); corrígelo en el catálogo de aliados." };
  const sinRecobro = sumarLineas(args.lineas);
  if (!(sinRecobro.pvp > 0)) return { ok: false, error: "La cotización no tiene un total mayor que cero; no se puede asistir como venta B2B." };
  const recobro = args.recobro && args.recobro.total > 0 ? args.recobro : null;
  // Toda cotización NUEVA se sella con la regla "actual" — EXPLÍCITA, nunca inferida: así, releerla después
  // (incluso dentro de años) nunca se confunde con un plan histórico, sin importar qué regla esté vigente
  // entonces.
  const l = liquidarPlanB2B({ modo: args.modo, pct: args.pct, moneda: args.moneda, regla: "actual", lineas: args.lineas, recobro });
  if (!l.ok) return { ok: false, error: l.error };
  const { pvp, impuesto } = l.liq;
  const p = { base: l.liq.base, comision: l.liq.comision, comisionEstado: l.liq.comisionEstado, precioFinal: l.liq.totalExigible };
  return {
    ok: true,
    plan: {
      version: 1,
      aliado_id: args.aliado.id,
      aliado_nombre: aMayusculasNombre(args.aliado.nombre), // política universal: la copia congelada del nombre fiscal va en mayúsculas
      aliado_documento: args.identidad?.documento ?? null,
      aliado_tipo_documento: args.identidad?.tipoDocumento ?? null,
      tipo_asesor: args.aliado.tipo,
      modo_compra: args.modo,
      moneda: args.moneda,
      regla_ordinaria: "actual",
      pvp,
      impuesto,
      base: p.base,
      pct: args.pct,
      pct_origen: args.pctOrigen,
      comision: p.comision ?? 0,
      comision_estado: p.comisionEstado === "descontada" ? "descontada" : "pendiente",
      total_exigible: p.precioFinal,
      lineas: args.lineas.map((l) => ({ clave: l.clave, pvp: l.pvp, impuesto: l.impuesto, ...(l.recobro != null && l.recobro > 0 ? { recobro: l.recobro } : {}) })),
      asistido_por: args.actor,
      ...(args.origen ? { origen: args.origen } : {}),
      ...(recobro ? { recobro: { total: recobro.total, participacion: recobro.participacion, pct_participacion: recobro.pct_participacion, origen_participacion: recobro.origen_participacion } } : {}),
      congelado_en: args.congeladoEn,
    },
  };
}

/**
 * Lee lo guardado en `cotizaciones.payload.b2bAsistido`. Ausente ⇒ cotización B2C/legada (`plan: null`). PRESENTE pero malformada
 * o inconsistente (comisión, base, total o líneas que no cuadran con su propio %) ⇒ error: nunca se convierte "como B2C".
 */
export function leerPlanB2BDePayload(payload: unknown): { ok: true; plan: PlanB2BCotizacion | null } | { ok: false; error: string } {
  if (!esObjeto(payload) || !("b2bAsistido" in payload) || payload.b2bAsistido == null) return { ok: true, plan: null };
  const p = payload.b2bAsistido;
  const malo = { ok: false as const, error: MENSAJE_COTIZACION_B2B_INVALIDA };
  if (!esObjeto(p) || p.version !== 1) return malo;
  const aliadoId = p.aliado_id;
  if (!(typeof aliadoId === "number" && Number.isInteger(aliadoId) && aliadoId > 0)) return malo;
  if (p.tipo_asesor !== "agencia" && p.tipo_asesor !== "freelance") return malo;
  if (p.modo_compra !== "comisionable" && p.modo_compra !== "neta") return malo;
  if (typeof p.moneda !== "string" || !p.moneda) return malo;
  if (p.pct_origen !== "aliado" && p.pct_origen !== "general" && p.pct_origen !== "defecto") return malo;
  for (const k of ["pvp", "impuesto", "base", "pct", "comision", "total_exigible"] as const) if (!finito(p[k])) return malo;
  if (!Array.isArray(p.lineas)) return malo;
  const lineas: LineaB2B[] = [];
  for (const l of p.lineas) {
    if (!esObjeto(l) || typeof l.clave !== "string" || !finito(l.pvp) || !finito(l.impuesto)) return malo;
    if ("recobro" in l && l.recobro != null && !finito(l.recobro)) return malo;
    lineas.push({ clave: l.clave, pvp: l.pvp, impuesto: l.impuesto, ...(finito(l.recobro) && l.recobro > 0 ? { recobro: l.recobro } : {}) });
  }
  if (!lineasValidas(lineas) || !pctValido(p.pct as number)) return malo;
  const a = p.asistido_por;
  const origen = p.origen === undefined ? undefined : p.origen === "asistida" || p.origen === "aliado_directo" ? (p.origen as OrigenPlanB2B) : null;
  if (origen === null) return malo;
  const rolesPermitidos: readonly string[] = origen === "aliado_directo" ? ["agencia", "freelance"] : (ROLES_ASISTENCIA_B2B as readonly string[]);
  if (!esObjeto(a) || typeof a.id !== "string" || !rolesPermitidos.includes(a.rol as string)) return malo;
  // #14-A: recobro sellado (opcional). Debe ser coherente con las líneas: Σ recobro por unidad = recobro total; participación ≤ recobro.
  let recobro: RecobroPlan | undefined;
  if ("recobro" in p && p.recobro != null) {
    const r = p.recobro;
    if (!esObjeto(r) || !finito(r.total) || r.total <= 0 || !finito(r.participacion) || r.participacion < 0 || r.participacion > r.total + EPS) return malo;
    if (r.pct_participacion !== null && r.pct_participacion !== undefined && !finito(r.pct_participacion)) return malo;
    if (r.origen_participacion !== "formulario" && r.origen_participacion !== "parametro") return malo;
    recobro = { total: r.total, participacion: r.participacion, pct_participacion: finito(r.pct_participacion) ? r.pct_participacion : null, origen_participacion: r.origen_participacion };
  } else if (lineas.some((l) => (l.recobro ?? 0) > 0)) return malo;
  // Consistencia interna: el congelado debe poder reconstruirse desde sus propias líneas, su propio % y su propio recobro — incluida SU PROPIA moneda
  // (`p.moneda`, nunca la de hoy) Y SU PROPIA regla de redondeo (`p.regla_ordinaria`, AUSENTE = "historica": un plan sellado antes de que este campo
  // existiera SIEMPRE se reconstruye al peso/unidad entera, nunca con la regla nueva). Un plan sellado en COP, o en USD bajo la regla histórica, se
  // reconstruye EXACTO, sin cambio alguno — esto es lo que permite RELEER y CONVERTIR una cotización USD anterior (ej. PVP 152,49, comisión 30,00,
  // NETO 122,49) conservando esos importes.
  const reglaCongelada: ReglaOrdinaria = p.regla_ordinaria === "actual" ? "actual" : "historica";
  const esperado = liquidarPlanB2B({ modo: p.modo_compra as ModoCompra, pct: p.pct as number, moneda: p.moneda as string, regla: reglaCongelada, lineas, recobro });
  if (!esperado.ok) return malo;
  const e = esperado.liq;
  const pvp = e.pvp, impuesto = e.impuesto;
  const cuadra = Math.abs((p.pvp as number) - pvp) <= EPS && Math.abs((p.impuesto as number) - impuesto) <= EPS
    && Math.abs((p.base as number) - e.base) <= EPS && Math.abs((p.comision as number) - e.comision) <= EPS
    && Math.abs((p.total_exigible as number) - e.totalExigible) <= EPS
    && p.comision_estado === e.comisionEstado;
  if (!cuadra) return malo;
  return {
    ok: true,
    plan: {
      version: 1, aliado_id: aliadoId, aliado_nombre: typeof p.aliado_nombre === "string" ? p.aliado_nombre : "",
      ...("aliado_documento" in p ? { aliado_documento: typeof p.aliado_documento === "string" ? p.aliado_documento : null } : {}),
      ...("aliado_tipo_documento" in p ? { aliado_tipo_documento: typeof p.aliado_tipo_documento === "string" ? p.aliado_tipo_documento : null } : {}),
      tipo_asesor: p.tipo_asesor, modo_compra: p.modo_compra as ModoCompra, moneda: p.moneda, regla_ordinaria: reglaCongelada, pvp, impuesto, base: e.base, pct: p.pct as number,
      pct_origen: p.pct_origen, comision: e.comision, comision_estado: e.comisionEstado,
      total_exigible: e.totalExigible, lineas,
      asistido_por: { id: a.id as string, email: typeof a.email === "string" ? a.email : null, rol: a.rol as RolActorPlan },
      ...(origen ? { origen } : {}),
      ...(recobro ? { recobro } : {}),
      congelado_en: typeof p.congelado_en === "string" ? p.congelado_en : "",
    },
  };
}

// ── Conversión: congelado vs. vivo ───────────────────────────────────────────

/**
 * El aliado y su % VIVOS deben ser los congelados. Cambió el aliado (otro, inactivo, otro tipo) o su porcentaje ⇒ se rechaza.
 * Un cambio de solo el ORIGEN del % (p. ej. el aliado fija explícitamente el mismo número del general) no mueve dinero y no se rechaza.
 */
/** #64: el plan B2B de UNA opción de comparativa, re-liquidado ahora, debe ser el congelado al crearla (modalidad, aliado, porcentaje, importes y líneas). */
export function compararPlanesB2B(congelado: PlanB2BCotizacion, vivo: PlanB2BCotizacion): { ok: true } | { ok: false; error: string } {
  const igual = (a: number, b: number) => Math.abs(a - b) <= EPS;
  const mismo = congelado.modo_compra === vivo.modo_compra && congelado.moneda === vivo.moneda && congelado.aliado_id === vivo.aliado_id
    && congelado.tipo_asesor === vivo.tipo_asesor
    && (["pct", "pvp", "impuesto", "base", "comision", "total_exigible"] as const).every((k) => igual(congelado[k], vivo[k]))
    && congelado.lineas.length === vivo.lineas.length
    && congelado.lineas.every((l, i) => l.clave === vivo.lineas[i].clave && igual(l.pvp, vivo.lineas[i].pvp) && igual(l.impuesto, vivo.lineas[i].impuesto) && igual(l.recobro ?? 0, vivo.lineas[i].recobro ?? 0))
    && igual(congelado.recobro?.total ?? 0, vivo.recobro?.total ?? 0) && igual(congelado.recobro?.participacion ?? 0, vivo.recobro?.participacion ?? 0);
  return mismo ? { ok: true } : { ok: false, error: MENSAJE_TERMINOS_CAMBIARON };
}

export function compararAliadoConCongelado(plan: PlanB2BCotizacion, vivo: { aliadoId: number; tipo: TipoAliadoB2B; pct: number }): { ok: true } | { ok: false; error: string } {
  if (vivo.aliadoId !== plan.aliado_id || vivo.tipo !== plan.tipo_asesor || Math.abs(vivo.pct - plan.pct) > 1e-9) {
    return { ok: false, error: MENSAJE_TERMINOS_CAMBIARON };
  }
  return { ok: true };
}

/**
 * NETO: el aliado es el CLIENTE del contrato, así que su identidad fiscal (nombre, documento, tipo) debe ser exactamente la que se mostró al cotizar. Se compara el
 * catálogo vivo contra lo congelado ANTES de numerar. Un plan NETO sin identidad congelada (formato anterior) no se puede acreditar y se rechaza. En PVP con comisión el
 * cliente es la persona: no aplica y las reglas de comisión (`compararAliadoConCongelado`) no cambian.
 */
export function compararIdentidadAliadoConCongelada(
  plan: PlanB2BCotizacion,
  vivo: { nombre: string; documento: string | null; tipoDocumento: string | null },
): { ok: true } | { ok: false; error: string } {
  if (plan.modo_compra !== "neta") return { ok: true };
  if (plan.aliado_documento === undefined || plan.aliado_tipo_documento === undefined || !plan.aliado_nombre.trim()) return { ok: false, error: MENSAJE_COTIZACION_B2B_INVALIDA };
  const norm = (v: string | null) => (v == null ? null : v.trim() || null);
  // La comparación ignora mayúsculas: el catálogo puede tener la ficha histórica en minúsculas y la copia congelada ya va en mayúsculas (mismo nombre, otra grafía).
  if (aMayusculasNombre(plan.aliado_nombre) !== aMayusculasNombre(vivo.nombre) || norm(plan.aliado_documento) !== norm(vivo.documento) || norm(plan.aliado_tipo_documento) !== norm(vivo.tipoDocumento)) {
    return { ok: false, error: MENSAJE_IDENTIDAD_ALIADO_CAMBIO };
  }
  return { ok: true };
}

/** Cada unidad que se va a contratar debe valer EXACTAMENTE lo congelado (PVP e impuesto) y estar en la misma moneda. */
export function compararLineasConCongeladas(plan: PlanB2BCotizacion, vivas: readonly LineaB2B[], monedaConversion: string): { ok: true } | { ok: false; error: string } {
  if (monedaConversion !== plan.moneda) return { ok: false, error: MENSAJE_TERMINOS_CAMBIARON };
  for (const v of vivas) {
    const c = plan.lineas.find((l) => l.clave === v.clave);
    if (!c) return { ok: false, error: MENSAJE_COTIZACION_B2B_INVALIDA };
    if (!finito(v.pvp) || !finito(v.impuesto) || Math.abs(v.pvp - c.pvp) > EPS || Math.abs(v.impuesto - c.impuesto) > EPS) {
      return { ok: false, error: MENSAJE_TERMINOS_CAMBIARON };
    }
  }
  return { ok: true };
}


/**
 * Cobertura EXACTA: las claves de TODAS las unidades de la cotización (sumadas entre los grupos de la conversión, ya convertidos o pendientes) deben
 * coincidir exactamente UNA vez con las líneas del plan congelado. `compararLineasConCongeladas` solo mira cada grupo por separado y no puede ver una
 * unidad que falta (un tour quitado del payload dejaría la comisión calculada sobre menos PVP del congelado), repetida o en dos grupos a la vez.
 * Se evalúa ANTES de reservar número: conserva la conversión «por destino» (cada grupo aporta sus claves) y sus reintentos (los grupos ya convertidos
 * siguen aportando las suyas, así que el conjunto completo se verifica en cada intento).
 */
export function verificarCoberturaLineasB2B(plan: PlanB2BCotizacion, clavesPorGrupo: readonly (readonly string[])[]): { ok: true } | { ok: false; error: string } {
  const vistas = new Set<string>();
  for (const claves of clavesPorGrupo) {
    for (const k of claves) {
      if (typeof k !== "string" || !k || vistas.has(k)) return { ok: false, error: MENSAJE_COTIZACION_B2B_INVALIDA };
      vistas.add(k);
    }
  }
  if (vistas.size !== plan.lineas.length || plan.lineas.some((l) => !vistas.has(l.clave))) return { ok: false, error: MENSAJE_COTIZACION_B2B_INVALIDA };
  return { ok: true };
}
/**
 * Plan de UN contrato (grupo) con los términos CONGELADOS: mismo modo y % que la cotización, PVP e impuesto de las unidades del grupo.
 * Con un solo contrato coincide exactamente con el congelado; con "1 contrato por destino" cada uno redondea su propia comisión
 * (diferencia máxima de medio peso/dólar por contrato frente a la suma congelada).
 */
export function planDeGrupoB2B(plan: PlanB2BCotizacion, lineasDelGrupo: readonly LineaB2B[]): { ok: true; plan: PlanComisionReserva } | { ok: false; error: string } {
  if (!lineasValidas(lineasDelGrupo)) return { ok: false, error: MENSAJE_COTIZACION_B2B_INVALIDA };
  const { pvp, impuesto } = sumarLineas(lineasDelGrupo);
  return planComisionReserva({ modoCompra: plan.modo_compra, precioVenta: pvp, impuesto, pct: plan.pct, moneda: plan.moneda, regla: plan.regla_ordinaria === "actual" ? "actual" : "historica" });
}

export type PlanGrupoB2B = PlanComisionReserva & {
  /** Recobro de este contrato (dentro de su precio) y su reparto pactado. Ausente = el contrato no lleva recobro. */
  recobro?: { total: number; aliado: number; empresa: number };
  /** Total al aliado (ordinaria + participación): lo que cobra el aliado en PVP o lo que se le descontó en NETO. */
  totalAliado: number;
};

/**
 * Planes de TODOS los contratos de la conversión, alineados con `grupos`. Sin recobro en el plan: cada contrato usa `planDeGrupoB2B`, exactamente como antes. Con recobro: el recobro de cada
 * contrato es la suma del de sus unidades; la participación total se reparte entre los contratos con `repartir` (exacta) y cada uno liquida con `acuerdoComision` (#97).
 * `ventas.comision_b2b` = ordinaria en PVP y ordinaria + participación en NETO (lo que la base recalcula y exige).
 */
export function planesDeGruposB2B(plan: PlanB2BCotizacion, grupos: readonly (readonly LineaB2B[])[]): { ok: true; planes: PlanGrupoB2B[] } | { ok: false; error: string } {
  for (const g of grupos) if (!lineasValidas(g)) return { ok: false, error: MENSAJE_COTIZACION_B2B_INVALIDA };
  if (!plan.recobro || !(plan.recobro.total > 0)) {
    const out: PlanGrupoB2B[] = [];
    for (const g of grupos) {
      const r = planDeGrupoB2B(plan, g);
      if (!r.ok) return r;
      out.push({ ...r.plan, totalAliado: r.plan.comision ?? 0 });
    }
    return { ok: true, planes: out };
  }
  const contratos = grupos.map((g, i) => {
    const { pvp, impuesto } = sumarLineas(g);
    return { clave: String(i), pvpCent: aCentavos(pvp), bncCent: aCentavos(impuesto), recobroCent: aCentavos(redondear2(g.reduce((x, l) => x + (l.recobro ?? 0), 0))) };
  });
  const r = acuerdosPorContrato({ contratos, recobroTotal: plan.recobro.total, participacion: { modo: "valor", valor: plan.recobro.participacion }, pct: plan.pct, moneda: plan.moneda, regla: plan.regla_ordinaria === "actual" ? "actual" : "historica" });
  if (!r.ok) return r;
  const neta = plan.modo_compra === "neta";
  return {
    ok: true,
    planes: r.valor.map((a) => {
      const ordinaria = Number(a.ordinariaCent) / 100, part = Number(a.participacionCent) / 100, rec = Number(a.recobroCent) / 100;
      return {
        pct: plan.pct, base: Number(a.baseCent) / 100, comision: neta ? ordinaria + part : ordinaria, modoCompra: plan.modo_compra, comisionEstado: neta ? "descontada" : "pendiente",
        precioFinal: Number(neta ? a.exigibleNetoCent : a.totalCent) / 100, totalAliado: ordinaria + part, recobro: { total: rec, aliado: part, empresa: Math.round((rec - part) * 100) / 100 },
      };
    }),
  };
}

// ── Documentos ───────────────────────────────────────────────────────────────

/**
 * Lo único que un documento EXTERNO (cotización imprimible / enlace público) puede saber del plan: el total exigible en NETO.
 * Nunca el PVP original ni la comisión (regla #30); en PVP con comisión el documento es el de siempre. null = documento normal.
 */
export function netoTotalExigibleParaDocumento(plan: PlanB2BCotizacion | null | undefined): number | null {
  return plan && plan.modo_compra === "neta" ? plan.total_exigible : null;
}

/**
 * Lectura del dato externo-seguro que `crearCotizacionCarrito` deja en `detalle.b2bExterno` (derivado de `netoTotalExigibleParaDocumento`).
 * Los documentos del comprador leen SOLO esto —nunca `payload`—: un valor ausente, no numérico o ≤ 0 se ignora (documento normal).
 */
export function netoTotalExigibleDeDetalle(b2bExterno: unknown): number | null {
  if (!esObjeto(b2bExterno)) return null;
  const n = b2bExterno.netoTotalExigible;
  return finito(n) && n > 0 ? n : null;
}

/**
 * (ronda dic-2026, 4ª vuelta, instrucción del dueño) — términos congelados de la cotización B2B asistida para
 * trasladar el efecto del ajuste de redondeo (#120) con la MISMA liquidación que calculó `total_exigible`,
 * nunca la razón NETO/PVP aproximada (ver `lib/contrato/efectoAjusteRedondeoNeto.ts`). Se lee del `payload`
 * (`b2bAsistido`, el plan congelado) — el payload SOLO se relee en el servidor para derivar esto, nunca llega
 * al documento; el prop que recibe `ContratoDocumento` solo expone importes calculados, jamás el BNC o el %
 * crudos. `null` (sin plan, o en modalidad "comisionable") = cae a la razón aproximada de siempre.
 */
export function terminosNetoAjusteDePlanB2B(plan: PlanB2BCotizacion | null | undefined): TerminosLiquidacionNeto | null {
  if (!plan || plan.modo_compra !== "neta") return null;
  return {
    impuesto: plan.impuesto,
    pct: plan.pct,
    modoCompra: "neta",
    recobro: plan.recobro && plan.recobro.total > 0 ? { total: plan.recobro.total, participacion: plan.recobro.participacion } : null,
    // (ronda dic-2026) `moneda`/`regla_ordinaria` del PLAN CONGELADO — nunca la vigente hoy: así el ajuste de
    // redondeo (#120) de una cotización USD histórica se traslada con SU PROPIA regla (al dólar entero),
    // nunca recalculado al centavo.
    moneda: plan.moneda,
    regla: plan.regla_ordinaria === "actual" ? "actual" : "historica",
  };
}
