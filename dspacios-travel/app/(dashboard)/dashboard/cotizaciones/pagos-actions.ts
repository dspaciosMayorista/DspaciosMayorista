"use server";

// ─────────────────────────────────────────────────────────────────────────
// Pagos previos de una cotización (migración 164) — corrección del Commit 4
// (auditoría A1/A2/A3).
//
// Un "pago previo" es un pre-pago MANUAL que un rol autorizado
// (superadmin/administracion/gerencia/operaciones — NUNCA venta ni externos)
// registra sobre una cotización abierta, ANTES de convertirla en contrato.
// No hay pasarela de pagos: el dinero se recibe por fuera (consignación/efectivo)
// y aquí solo se deja la constancia contable + la congelación del snapshot de
// condiciones en el PRIMER pago.
//
// ⚠️ Diseño (A2): TODO el trabajo con estado — escribir `cotizacion_condiciones`,
// guardar el resumen exigido, estampar `condicion_pago_congelada_en`/TRM/precio,
// insertar el pago y postear el asiento 280510 — ocurre en UN solo RPC /
// transacción PostgreSQL (`registrar_pago_previo`), que hace `FOR UPDATE` de la
// cotización y RE-lee estado/congelado antes de decidir. Aquí NO hay secuencias
// REST parciales ni compensaciones best-effort: o todo se persiste, o PostgreSQL
// revierte todo. Esta Server Action solo autoriza (rol/tenant/estado), calcula el
// snapshot por componente (lectura pura) cuando la cotización aún NO está
// congelada, y entrega ese snapshot como `jsonb` al RPC.
//
// ⚠️ Diseño (A1): la idempotencia la decide una CLAVE DE INTENTO generada en el
// cliente al iniciar el pago. El cliente la CONSERVA ante un resultado ambiguo
// (timeout/pérdida de respuesta/reintento) y la ROTA solo tras éxito confirmado
// o al iniciar conscientemente OTRO pago (su `signature` cambia). El RPC, ante
// una clave ya usada con idéntica identidad (cotización+moneda+monto+forma),
// devuelve el resultado ORIGINAL sin insertar ni pago ni asiento; con identidad
// distinta → rechazo cerrado.
//
// ⚠️ Alcance del Commit 4: el congelado por componente solo está resuelto para
// cotizaciones MANUALES. Las de tarifario/single y carrito llegan con la
// conversión a contrato único (Commit 5) — este commit las RECHAZA.
//
// ⚠️ Tipado: opera vía el cliente tipado BASE (`createAdminClient`); la
// superficie de la migración 164 vive en `types/database.ts`.
// ─────────────────────────────────────────────────────────────────────────
import { MENSAJES_COMPARATIVA, ROLES_INTERNOS_COMPARATIVA, TOKEN_ENLACE } from "@/lib/cotizacion/comparativa";
import { pctComisionAliado } from "@/lib/finanzas/comisionB2B";
import {
  calcularNetoHija, evaluarMargenNeto, puedeAutorizarMargen, puedeFijarNeto, aUnidades, type ServicioNeto,
} from "@/lib/cotizacion/netoHija";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ROLES_CONTRATO_COMPLETO } from "@/lib/roles";
import { construirSnapshot } from "@/lib/cotizacion/snapshotCondiciones";
import { componentesDeManual } from "@/lib/cotizacion/componentesManual";
import type { ServicioManualCondicionable } from "@/lib/cotizacion/componentesManual";
import type { Json } from "@/types/database";
import { fechaElegidaONegocio } from "@/lib/fechaNegocio";
import { mensajeEdicion39 } from "@/lib/cotizacion/edicionServiciosManual";
import { revalidatePath } from "next/cache";

// La misma lista que `_autorizado_pago_previo` en la migración 164:
// ('superadmin','administracion','gerencia','operaciones').
const ROLES_PAGO = new Set<string>(ROLES_CONTRATO_COMPLETO as string[]);

/** Sesión de un rol autorizado, con su tenant real (o null si no autorizado). */
async function sesionPagoAutorizada(): Promise<{
  userId: string;
  email: string | null;
  rol: string;
  tenant: string;
} | null> {
  const sb = await createClient(); // identidad:n/a — solo lee sesión/rol
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: perfil } = await sb
    .from("usuarios")
    .select("rol, tenant")
    .eq("id", user.id)
    .maybeSingle();
  if (!perfil || !perfil.rol || !ROLES_PAGO.has(perfil.rol)) return null;
  return { userId: user.id, email: user.email ?? null, rol: perfil.rol, tenant: perfil.tenant ?? "mayorista" };
}

/** Redondeo monetario de 2 decimales. */
const redondear2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Mensajes de error "seguros" para el navegador: nunca fugan detalles internos
 * de PostgreSQL (SQLSTATE, nombres de constraint, nombre de relación, etc.).
 * Los `raise exception` de nuestra propia función son frases en español limpias
 * y pasan tal cual; solo se enmascara lo que parezca error crudo de la BD.
 */
function mensajeSeguro(msg: string): string {
  const m = String(msg ?? "").trim();
  if (!m) return "No se pudo registrar el pago. Inténtalo de nuevo.";
  if (/(duplicate key|violates (foreign key|not-null|check) constraint|constraint "|relation "|pg_|sqlstate|serialization failure|contradice la política|new row violates)/i.test(m)) {
    return "No se pudo registrar el pago por un conflicto de datos. Reintenta; si persiste, verifica que no ya esté registrado.";
  }
  return m;
}

/** Errores propios de #39 (revisión/composición/frontera) con su texto; el resto, como siempre. */
function mensajeDinero(msg: string): string {
  return /PAGO_39_|FRONTERA_39/.test(String(msg ?? "")) ? mensajeEdicion39(msg) : mensajeSeguro(msg);
}

export interface RegistrarPagoPrevioInput {
  /** Monto pagado en la MONEDA de la cotización (COP para COP; USD para USD). */
  valor: number;
  moneda: string;
  /** TRM del día, obligatoria si la cotización es USD (para convertir a COP). */
  trm?: number;
  formaPago: string;
  referencia?: string;
  /** Fecha del pago (default: hoy). */
  fechaPago?: string;
}

/**
 * Registra un pago previo. `idempotencyKey` entra como `unknown` y se valida en
 * el límite (ver A1): la clave la genera el cliente y este servidor solo la
 * acepta como string no vacía. Reenviar la MISMA clave tras un resultado
 * ambiguo recupera el pago original; con identidad distinta el RPC la rechaza.
 */
// identidad:n/a — opera sobre la cotización (cotizacion_pagos_previos), sin tocar tablas de contrato
export async function registrarPagoPrevio(
  cotizacionId: number,
  input: RegistrarPagoPrevioInput,
  idempotencyKey: unknown,
): Promise<{ ok: boolean; error?: string; pagoId?: number }> {
  const sesion = await sesionPagoAutorizada();
  if (!sesion) {
    return { ok: false, error: "No autorizado: los pagos previos requieren superadmin/administración/gerencia/operaciones." };
  }

  // ── clave de idempotencia: validación estricta en el límite ──
  const key = typeof idempotencyKey === "string" && idempotencyKey.trim().length > 0 ? idempotencyKey.trim() : null;
  if (!key) {
    return { ok: false, error: "Falta la clave de idempotencia del pago. Recarga la página e inténtalo de nuevo." };
  }

  // ── validación estricta de entrada (nunca confiar en el navegador) ──
  const valor = redondear2(Number(input?.valor) || 0);
  if (!(valor > 0)) return { ok: false, error: "El valor del pago debe ser mayor a cero." };
  const formaPago = String(input?.formaPago ?? "").trim();
  if (!formaPago) return { ok: false, error: "Indica la forma de pago." };
  const referencia = String(input?.referencia ?? "").trim();
  const fechaPago = fechaElegidaONegocio(String(input?.fechaPago ?? ""));

  const admin = createAdminClient(); // identidad:n/a — pagos previos de COTIZACIÓN (no hay contrato: no se toca numero_contrato)

  // ── la cotización, su estado, su tenant y su moneda ──
  const { data: cot } = await admin
    .from("cotizaciones")
    .select("*")
    .eq("id", cotizacionId)
    .maybeSingle();
  if (!cot) return { ok: false, error: "La cotización no existe." };
  // #35: una comparativa (madre) NUNCA recibe pagos ni congela: el valor numérico no existe
  // (precio_venta es NULL) y el cálculo de abajo lo trataría como cero. La base también lo rechaza.
  if (cot.modo === "comparativa") return { ok: false, error: MENSAJES_COMPARATIVA.NO_COBRABLE };
  if (cot.estado !== "abierta") return { ok: false, error: "Solo se pueden registrar pagos previos en una cotización abierta." };
  if (cot.tenant !== sesion.tenant && sesion.rol !== "superadmin") {
    return { ok: false, error: "La cotización pertenece a otra agencia." };
  }
  const moneda = (cot.moneda ?? "COP") as string;
  if (input?.moneda && input.moneda !== moneda) {
    return { ok: false, error: "La moneda del pago no coincide con la de la cotización." };
  }
  // La TRM del día solo congela si es el PRIMER pago; después manda la congelada.
  const trm = moneda === "COP" ? 1 : Number(input?.trm);
  if (moneda !== "COP" && !(trm > 0)) {
    return { ok: false, error: "Indica la TRM del día para el pago (cotización en USD)." };
  }

  // ── alcance del Commit 4: solo cotizaciones manuales ──
  if ((cot.tipo as string) !== "manual") {
    return {
      ok: false,
      error: "En esta etapa los pagos previos solo aplican a cotizaciones manuales; las de tarifario/carrito llegan con la conversión a contrato único.",
    };
  }

  // ── snapshot del PRIMER pago: se calcula (lectura pura) SOLO si aún no está
  //    congelada. El RPC lo persiste de forma atómica; si ya está congelada, se
  //    reutiliza el snapshot/TRM guardados (no se envía nada).
  // #39: la revisión económica se toma de ESTA lectura, hecha ANTES de leer los
  // servicios: si algo cambia entre medio, el wrapper la ve distinta y rechaza.
  const revEsperada = Number(cot.economico_rev);
  const yaCongelada = Boolean(cot.condicion_pago_congelada_en);
  let snapshotJson: Json | undefined;
  let exigidoTotalMoneda: number | undefined;
  let pctEfectivo: number | undefined;

  if (!yaCongelada) {
    let precioTotalMoneda = redondear2(Number(cot.precio_venta) || 0);
    // Mismo orden estable que `p39_priv.componentes_manual` (orden, id): la 216
    // compara este snapshot fila por fila con los servicios guardados.
    const { data: servicios } = await admin
      .from("cotizacion_servicios")
      .select("id, tipo_servicio, valor, nombre_servicio")
      .eq("cotizacion_id", cotizacionId)
      .order("orden")
      .order("id");
    let componentes = componentesDeManual(
      (servicios ?? []) as ServicioManualCondicionable[],
      cot.fecha_salida as string | null,
    );
    // #50: una hija con precio NETO congela las condiciones sobre los valores NETO sellados (si no,
    // el "Pago mínimo" de cada fila dejaría despejar el PVP y la comisión). La base lo exige igual:
    // compara este snapshot con el reparto sellado y rechaza uno a PVP.
    const { data: sello } = await admin
      .from("cotizacion_neto")
      .select("modalidad, neto_total")
      .eq("cotizacion_id", cotizacionId)
      .maybeSingle();
    if (sello?.modalidad === "neto") {
      const { data: reparto } = await admin
        .from("cotizacion_neto_componentes")
        .select("orden, neto")
        .eq("cotizacion_id", cotizacionId)
        .order("orden");
      const filas = reparto ?? [];
      if (filas.length !== componentes.length || filas.some((r, i) => Number(r.orden) !== i) || !(Number(sello.neto_total) > 0)) {
        return { ok: false, error: "No se pudo leer el reparto del precio NETO de esta cotización; recarga la página." };
      }
      componentes = componentes.map((c, i) => ({ ...c, valor: redondear2(Number(filas[i].neto)) }));
      precioTotalMoneda = redondear2(Number(sello.neto_total));
    }
    const snapshot = construirSnapshot(componentes, { fechaPago, precioTotalMoneda, trm });
    // Objeto JSON plano (solo valores JSON) — claves que el RPC 164 espera.
    const filas = snapshot.filas.map((f) => ({
      orden: f.orden,
      tipo_componente: f.tipo_componente,
      referencia_externa: f.referencia_externa ?? null,
      valor_componente: f.valor_componente,
      condicion_pago_tipo: f.condicion_pago_tipo,
      condicion_pago_pct_aplicable: f.condicion_pago_pct_aplicable ?? null,
      condicion_pago_dias_saldo: f.condicion_pago_dias_saldo ?? null,
      condicion_pago_fecha_limite: f.condicion_pago_fecha_limite ?? null,
      monto_exigido: f.monto_exigido,
      restriccion_comercial: f.restriccion_comercial,
      hotel_temporada_id: f.hotel_temporada_id ?? null,
    }));
    snapshotJson = filas as unknown as Json;
    exigidoTotalMoneda = redondear2(snapshot.resumen.monto_exigido_total);
    pctEfectivo = snapshot.resumen.pct_efectivo_informativo ?? undefined;
  }

  // ── RPC de dinero ÚNICO y atómico: persiste snapshot/resumen/congelado/pago/asiento ──
  // #39: por el wrapper `registrar_pago_previo_rev` (migración 216), que bloquea
  // la cotización, exige en el primer pago la MISMA revisión y la MISMA
  // composición de servicios, y llama la 198 sin cambios.
  const rpc = await admin.rpc("registrar_pago_previo_rev", {
    p_cotizacion_id: cotizacionId,
    p_valor: valor,
    p_moneda: moneda,
    p_trm: trm,
    p_forma_pago: formaPago,
    p_referencia: referencia,
    p_fecha_pago: fechaPago,
    p_usuario_id: sesion.userId,
    p_idempotency_key: key,
    p_rev_esperada: revEsperada,
    ...(snapshotJson !== undefined
      ? { p_snapshot: snapshotJson, p_exigido_total_moneda: exigidoTotalMoneda, p_pct_efectivo: pctEfectivo }
      : {}),
  });
  if (rpc.error) {
    return { ok: false, error: mensajeDinero(rpc.error.message) };
  }
  const txt = String(rpc.data ?? "");
  const pagoId = txt.startsWith("OK|") ? Number(txt.slice(3)) : undefined;

  revalidatePath(`/dashboard/cotizaciones/${cotizacionId}`);
  revalidatePath("/dashboard/cotizaciones");
  return { ok: true, pagoId };
}

// identidad:n/a — opera sobre la cotización, sin tocar tablas de contrato
export async function anularPagoPrevio(
  pagoId: number,
  motivo?: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!(Number(pagoId) > 0)) return { ok: false, error: "Pago inválido." };
  const sesion = await sesionPagoAutorizada();
  if (!sesion) {
    return { ok: false, error: "No autorizado: los pagos previos requieren superadmin/administración/gerencia/operaciones." };
  }
  const admin = createAdminClient(); // identidad:n/a — pagos previos de COTIZACIÓN (no hay contrato)

  // Verificación de tenant ANTES del RPC (el RPC vuelve a validar rol, pero la
  // propiedad por agencia la decide aquí).
  const { data: pago } = await admin
    .from("cotizacion_pagos_previos")
    .select("cotizacion_id, tenant, estado")
    .eq("id", pagoId)
    .maybeSingle();
  if (!pago) return { ok: false, error: "El pago no existe." };
  if (pago.tenant !== sesion.tenant && sesion.rol !== "superadmin") {
    return { ok: false, error: "El pago pertenece a otra agencia." };
  }
  if (pago.estado !== "activo") {
    return { ok: false, error: "Solo se pueden anular pagos previos activos." };
  }

  // #39: por el wrapper `anular_pago_previo_controlado` (bloquea la cotización
  // antes que el pago y comprueba el tenant en SQL); la 198 queda sin cambios.
  const rpc = await admin.rpc("anular_pago_previo_controlado", {
    p_pago_id: pagoId,
    p_motivo: String(motivo ?? "").trim() || null,
    p_usuario_id: sesion.userId,
  });
  if (rpc.error) return { ok: false, error: mensajeDinero(rpc.error.message) };

  revalidatePath(`/dashboard/cotizaciones/${pago.cotizacion_id}`);
  revalidatePath("/dashboard/cotizaciones");
  return { ok: true };
}

// ═════════════════════════════════════════════════════════════════════════
// #50 · Modalidad PVP/NETO de la hija B2B de una comparativa manual.
//
// Contexto para el selector de la interfaz: ¿esta comparativa pide elegir la
// modalidad?, ¿qué puede hacer el rol de quien mira? y, para quien puede fijar
// NETO, la vista previa de cada opción (descuento, NETO y margen) calculada con
// el espejo TS de la base (lib/cotizacion/netoHija.ts). NO decide nada: la base
// vuelve a calcular y a validar al sellar la hija (migración 222).
// ═════════════════════════════════════════════════════════════════════════
export type VistaNeto = {
  reconoce: boolean;
  /** ¿Hay descuento? Con descuento 0 no hay NETO. */
  hayDescuento: boolean;
  pvp: number;
  neto: number;
  descuento: number;
  base: number;
  ordinaria: number;
  participacion: number;
  costos: number;
  /** Fracción (0,0678 = 6,78 %). */
  margen: number;
  pisoPct: number;
  soloTiquetes: boolean;
  cumple: boolean;
  bajoCosto: boolean;
  costoCero: boolean;
};
export type ContextoModalidad =
  | { permite: false }
  | {
      permite: true;
      puedeNeto: boolean;
      puedeAutorizar6: boolean;
      puedeAutorizar2: boolean;
      /** Clave "A/doble" → vista con y sin reconocer la participación del recobro. */
      vista: Record<string, { moneda: string; conReconoce: VistaNeto; sinReconoce: VistaNeto }>;
    };

// identidad:n/a — solo lectura
export async function contextoModalidadNeto(
  entrada: { token?: string | null; solicitudId?: number | null },
): Promise<ContextoModalidad> {
  const NO: ContextoModalidad = { permite: false };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NO;
  const sb = await createClient(); // identidad:n/a — solo lectura
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NO;
  const { data: perfil } = await sb.from("usuarios").select("rol, activo, tenant").eq("id", user.id).maybeSingle();
  const rol = perfil?.rol ?? null;
  if (!rol || perfil?.activo !== true || !(ROLES_INTERNOS_COMPARATIVA as readonly string[]).includes(rol)) return NO;

  const admin = createAdminClient(); // identidad:n/a — solo lectura
  let madreId: number | null = null;
  if (typeof entrada?.token === "string" && TOKEN_ENLACE.test(entrada.token.trim())) {
    const { data } = await admin.from("cotizaciones").select("id").eq("share_token", entrada.token.trim().toLowerCase()).maybeSingle();
    madreId = data?.id ?? null;
  } else if (Number.isInteger(entrada?.solicitudId) && (entrada.solicitudId as number) > 0) {
    const { data } = await admin.from("cotizacion_comparativa_solicitudes").select("cotizacion_id").eq("id", entrada.solicitudId as number).maybeSingle();
    madreId = data?.cotizacion_id ?? null;
  }
  if (madreId == null) return NO;
  const { data: madre } = await admin.from("cotizaciones")
    .select("id, tenant, tipo, modo, estado, aliado_id, payload").eq("id", madreId).maybeSingle();
  if (!madre || madre.modo !== "comparativa" || madre.tipo !== "comparativa_manual" || madre.estado !== "abierta") return NO;
  // Misma regla que `autorizaTenant`: su agencia (superadmin, cualquiera). Sin importar `server-only`
  // (este módulo se carga también desde pruebas de interfaz).
  if (rol !== "superadmin" && perfil?.tenant !== madre.tenant) return NO;
  const tipoAsesor = String((madre.payload as { tipoAsesor?: string } | null)?.tipoAsesor ?? "interno");
  if ((tipoAsesor !== "agencia" && tipoAsesor !== "freelance") || madre.aliado_id == null) return NO;

  const puedeNeto = puedeFijarNeto(rol);
  const base: ContextoModalidad = {
    permite: true,
    puedeNeto,
    puedeAutorizar6: puedeAutorizarMargen(rol, false),
    puedeAutorizar2: puedeAutorizarMargen(rol, true),
    vista: {},
  };
  if (!puedeNeto) return base;

  const [{ data: opciones }, { data: servs }, { data: aliado }, { data: param }] = await Promise.all([
    admin.from("cotizacion_opciones").select("opcion_ref, acomodacion_ref, total, moneda, plantilla_hija").eq("cotizacion_id", madre.id),
    admin.from("cotizacion_servicios").select("id, orden, tipo_servicio, valor, costo_neto, opcion_ref").eq("cotizacion_id", madre.id).order("orden").order("id"),
    admin.from("aliados").select("id, tipo, pct_comision").eq("id", madre.aliado_id).maybeSingle(),
    admin.from("parametros_tributarios").select("valor").eq("parametro", tipoAsesor === "agencia" ? "COMISION_AGENCIA" : "COMISION_FREELANCE").maybeSingle(),
  ]);
  if (!aliado) return base;
  const pct = Math.round(pctComisionAliado(aliado.pct_comision, param?.valor ?? null, tipoAsesor) * 10000) / 10000;

  // #97 (286): la vista previa usa la misma regla que sellará la base (activa solo tras la fase 3; antes, la de siempre).
  const { data: reglaNueva } = await admin.rpc("p97_regla_neto_activa");
  const vista = (e: Parameters<typeof calcularNetoHija>[0]): VistaNeto => {
    const r = calcularNetoHija({ ...e, reglaParticipacion: reglaNueva === true });
    const ev = evaluarMargenNeto(r.neto, r.costos, r.soloTiquetes);
    return {
      reconoce: e.reconoceRecobro, hayDescuento: r.descuento > BigInt(0), pvp: aUnidades(r.precio),
      neto: aUnidades(r.neto), descuento: aUnidades(r.descuento), base: aUnidades(r.base),
      ordinaria: aUnidades(r.ordinaria), participacion: aUnidades(r.participacion), costos: aUnidades(r.costos),
      margen: ev.margen, pisoPct: ev.pisoBps / 100, soloTiquetes: r.soloTiquetes,
      cumple: ev.cumple, bajoCosto: ev.bajoCosto, costoCero: ev.costoCero,
    };
  };
  for (const op of opciones ?? []) {
    const pl = (op.plantilla_hija ?? {}) as { payload?: { recobro?: number; ninos?: number; tarifaNino?: number; recobroAliado?: number } };
    const pay = pl.payload ?? {};
    // Mismas filas que copia `crear_hija`: las comunes y las de esta opción.
    const filas: ServicioNeto[] = (servs ?? [])
      .filter((s) => s.opcion_ref == null || s.opcion_ref === op.opcion_ref)
      .map((s) => ({ id: s.id, orden: Number(s.orden), tipo: String(s.tipo_servicio), valor: Number(s.valor) || 0, costoNeto: Number(s.costo_neto) || 0 }));
    const comun = {
      servicios: filas, precioVenta: Number(op.total) || 0, recobro: Number(pay.recobro) || 0, ninos: Number(pay.ninos) || 0,
      tarifaNino: Number(pay.tarifaNino) || 0, recobroAliado: Number(pay.recobroAliado) || 0, pct, moneda: op.moneda,
    };
    base.vista[`${op.opcion_ref}/${op.acomodacion_ref}`] = {
      moneda: String(op.moneda),
      conReconoce: vista({ ...comun, reconoceRecobro: true }),
      sinReconoce: vista({ ...comun, reconoceRecobro: false }),
    };
  }
  return base;
}
