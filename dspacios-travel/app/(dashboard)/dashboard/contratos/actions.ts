"use server";

import { randomUUID } from "node:crypto";
import { validarTrmPago } from "@/lib/finanzas/pagoUsd";
import { validarFechasViaje } from "@/lib/reglas/duracionViaje";
import { tipoDocumentoCliente } from "@/lib/personas/tiposDocumento";
import { identidadDe, parseIdentidad, mensajeSiIdentidad, type IdentidadContrato } from "@/lib/contrato/identidad";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import { precioServicio, noches, factorLiquidacion } from "@/lib/calc/paquetes";
import { normalizarCategoriaServicio, resumirServiciosContrato, tipoProveedorCxpServicio, costosServicioPorColumna } from "@/lib/reservar/serviciosPaquete";
import { liquidarServicioPuntual } from "@/lib/reservar/cotizar";
import { liquidarCostoTour } from "@/lib/reservar/costosObligacionesCarrito";
import { formatearHora, parseHora } from "@/lib/calc/trasladoFranjas";
import { planReconciliacionCxpServicios, type ServicioObjetivo } from "@/lib/reservar/cxpCobertura";
import { clasificarObligacionesServicio, categoriaDesdeTipoProveedor } from "@/lib/reservar/clasificacionServiciosContrato";
import { asegurarCuentasPorPagar } from "@/lib/reservar/asegurarCuentasPorPagar";
import { idsCxpMaterializadas, postearAsientosDeObligaciones } from "@/lib/reservar/asientosObligaciones";
import { mensajeErrorRpc } from "@/lib/vuelos/operaciones";
import { formatMoneda, calcularEdad } from "@/lib/utils";
import { verificarRestriccionesHotelCatalogo } from "@/lib/catalogo/restriccionesHotel";
import { prepararHotelesContrato } from "@/lib/catalogo/prepararManual";
import { fechaElegidaONegocio, fechaNegocio } from "@/lib/fechaNegocio";
import { siguienteNumeroContrato } from "@/lib/contrato/numeracion";
import { contextoCrearContrato } from "@/lib/contrato/contexto";
import { postearAsientoCxP, eliminarAsientoCxP, postearAsientoAbonoAtomico, rpcFinanciero } from "@/lib/contabilidad/asientos";
import { mensajeExcedente, type DatosExcedente } from "@/lib/finanzas/excedenteAbono";
import { numeroVisible } from "@/lib/tenant";
import { esInfantePorEdad, pasajeroConsumeSilla } from "@/lib/reservar/pasajeros";
import { payloadGuardarPasajeros } from "@/lib/reservar/pasajerosEdicion";
import {
  planNetoContratoManual, comisionCoincide, esAsesorPropio, aplicarNetoContratoManual, type PlanNetoManual,
} from "@/lib/contrato/netoManual";
import { resolverAliadoReserva, planComisionReserva, registrarComisionReserva, type PlanComisionReserva } from "@/lib/reservar/comisionReserva";
import { evaluarMargenContrato, puedeAprobarMargenBajo, mensajeMargenInsuficiente } from "@/lib/contrato/margenContrato";
import type { Json } from "@/types/database";
import {
  generarFlujoId, crearMedidor, registrarEtapa, registrarErrorTecnico,
  crearEstadoFlujo, elevarEstadoFlujo, resultadoTotal,
  type Medidor, type ResultadoEtapa, type EstadoFlujo,
} from "@/lib/observabilidad/medicion";
import { revertirContratoIncompleto, registrarFinancieroContrato, type CxPFinanciera, type CostosContrato } from "@/lib/reservar/financieroContrato";
import { netoTotalExigibleDeContrato } from "@/lib/contrato/netoContrato.server";
import { cobroDeVenta } from "@/lib/finanzas/cobro";

// #30 (CXP-1) — escritura financiera del contrato manual: las mismas RPC de
// sistema que usa reservar (migraciones 171/172, solo service_role), con
// despacho explícito por nombre. Las CxP llevan la marca de "automática"
// (`marca_cxp_automatica()`, como prefijo) para que un reintento las
// reemplace en vez de duplicarlas.
const OBS_CXP_MANUAL = "Generado automáticamente desde el tarifario (contrato manual)";
// #75: toda escritura sobre el contrato declara su identidad (la del INSERT del propio flujo).
async function rpcFinancieroManual(id: IdentidadContrato, fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }> {
  const admin = createAdminClient(id);
  if (fn === "registrar_financiero_contrato") {
    const { data, error } = await admin.rpc("registrar_financiero_contrato", {
      p_numero_contrato: String(args.p_numero_contrato ?? ""),
      p_tenant: String(args.p_tenant ?? ""),
      p_costos: (args.p_costos ?? {}) as Json,
      p_cxp: (args.p_cxp ?? []) as Json,
    });
    return { data: data as unknown, error: error ? { message: error.message } : null };
  }
  if (fn === "revertir_contrato_incompleto") {
    const { data, error } = await admin.rpc("revertir_contrato_incompleto", {
      p_numero_contrato: String(args.p_numero_contrato ?? ""),
      p_tenant: String(args.p_tenant ?? ""),
    });
    return { data: data as unknown, error: error ? { message: error.message } : null };
  }
  return { data: null, error: { message: `RPC no soportado: ${fn}` } };
}
function depsFinancieroManual(id: IdentidadContrato, numeroContrato: string, tenant: string, fecha: string) {
  return {
    rpc: (fn: string, args: Record<string, unknown>) => rpcFinancieroManual(id, fn, args),
    postearAsiento: (c: { id: number; tipo_proveedor: string | null; proveedor: string | null; servicio: string | null; valor_total: number }) =>
      postearAsientoCxP({
        cuentaId: c.id, numeroContrato, tipoProveedor: c.tipo_proveedor, proveedor: c.proveedor,
        servicio: c.servicio, valorTotal: c.valor_total, fecha, tenant,
      }),
    eliminarAsiento: (cuentaId: number) => eliminarAsientoCxP(cuentaId),
    // Intención durable (172): su propio commit, antes del RPC.
    guardarPendiente: async (p: { numeroContrato: string; tenant: string; costos: CostosContrato; cxp: CxPFinanciera[]; contratoUid?: string | null }) => {
      const { error } = await createAdminClient(id).from("contrato_financiero_pendiente").upsert({
        numero_contrato: p.numeroContrato, tenant: p.tenant, costos: p.costos as Json, cxp: p.cxp as unknown as Json, contrato_uid: p.contratoUid ?? id[p.numeroContrato] ?? null,
      }, { onConflict: "numero_contrato" });
      return error ? { ok: false, error: error.message } : { ok: true };
    },
  };
}

// Deshace un contrato manual que quedó a medias: borra la venta y sus hijas y
// libera SOLO sus sillas (`revertir_contrato_incompleto`, migración 171). Es
// la misma reversión de la reserva desde tarifario; necesita service_role.
async function revertirContratoManual(id: IdentidadContrato, numero: string, tenant: string): Promise<{ ok: boolean; error?: string }> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, error: "Falta la clave de servicio para revertir el contrato." };
  const admin = createAdminClient(id);
  return revertirContratoIncompleto({
    rpc: async (_fn, args) => {
      const { data, error } = await admin.rpc("revertir_contrato_incompleto", {
        p_numero_contrato: String(args.p_numero_contrato ?? ""),
        p_tenant: String(args.p_tenant ?? ""),
      });
      return { data: data as unknown, error: error ? { message: error.message } : null };
    },
  }, numero, tenant);
}

// Postea (o reemplaza) el asiento de un abono: Debe Caja/Bancos (según forma
// de pago) / Haber Anticipos de clientes (280505) si el contrato AÚN no está
// facturado, o Clientes (130505) si ya lo está. Nunca bloquea el registro del
// abono en sí, pero un fallo ya no es silencioso: se devuelve para avisarlo.
// 208 (M1): lo escribe UNA RPC atómica con el abono y la venta bloqueados (el
// asiento nunca sobrevive a su abono), en los libros de la agencia DEL
// CONTRATO; la cuenta acreedora la decide la base con la factura vigente a la
// vista y se conserva al re-postear. El actor es el usuario de la sesión.
async function postearAsientoAbono(
  sb: Awaited<ReturnType<typeof createClient>>, abonoId: number, tenant: string | undefined, id: IdentidadContrato,
): Promise<string | null> {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return "sesión no válida";
  const r = await postearAsientoAbonoAtomico(abonoId, tenant ?? "mayorista", user.id, id);
  return r.ok ? null : r.error;
}

// Margen mínimo de un contrato manual (dinámico/empaquetado): 20 % sobre el
// PVP; 6 % sobre el total exigible si el comprador B2B compra en NETO (#30).
// Regla y tolerancia en lib/contrato/margenContrato.ts.

// Mensajes públicos FIJOS para fallos TÉCNICOS de crearContrato() (revisión
// posterior — ronda 3, defecto "ERROR.MESSAGE TODAVÍA LLEGA AL NAVEGADOR"):
// antes, un INSERT/consulta de Supabase fallido devolvía `error.message`
// directo al navegador — un mensaje de Postgres puede revelar tablas,
// constraints, policies o valores de fila. Estos dos mensajes son literales
// fijos, nunca derivados del error real (que se registra aparte, server-side,
// vía el helper `registrarErrorTecnico`). Diferenciados solo para que el asesor sepa
// si falló la VERIFICACIÓN (nada se guardó) o el GUARDADO (pudo quedar a
// medias) — ninguno de los dos incluye detalle técnico.
const MSG_ERROR_VALIDACION_CONTRATO = "No fue posible verificar la información del contrato. Intenta nuevamente o contacta a soporte.";
const MSG_ERROR_GUARDAR_CONTRATO = "No fue posible guardar el contrato. Intenta nuevamente o contacta a soporte.";

export type TipoPaquete = "bloqueo" | "porcion_terrestre" | "empaquetado" | "dinamico";

export type PasajeroInput = {
  nombres: string;
  apellidos: string;
  tipoId: string;
  identificacion: string;
  fechaNacimiento: string;
  esInfante: boolean;
  // Posición (0-based) del adulto responsable dentro de este mismo arreglo
  // — solo aplica si este pasajero resulta infante por fecha de nacimiento
  // real. Ver PasajeroReserva en lib/reservar/computo.ts (mismo criterio).
  responsableIndex?: number | null;
};

export type HotelInput = {
  nombre: string;
  categoria: string;
  proveedor: string;
  ciudad: string;
  alimentacion: string;
  acomodacion: string;
  detalleAcomodacion: string;
  fechaIngreso: string;
  fechaSalida: string;
  costo?: number;   // costo neto del hotel (alimenta costo_hotel + CxP al proveedor)
  /** #95 (B95-3): id del hotel del catálogo ELEGIDO en el formulario (null/ausente = texto libre). Solo sirve para comprobar sus restricciones establecidas; no se guarda en el contrato. */
  catalogoHotelId?: number | null;
  /** B95-15: cómo se compró el hotel (obligatorio en un contrato dinámico/empaquetado nuevo). «plataforma»: la plataforma es el proveedor a pagar; «directa»: el proveedor del hotel. */
  compra?: "directa" | "plataforma";
  /** B95-15: nombre de la plataforma cuando la compra es por plataforma. */
  plataforma?: string;
  /** B95-20: cantidad de habitaciones por tipo; `acomodacion` se DERIVA de aquí en el servidor (ya no se escribe a mano). */
  habitaciones?: Partial<Record<"sencilla" | "doble" | "triple" | "multiple", number>>;
  /** Derivados por el servidor (lo que llegue del navegador se descarta): origen de la compra y plataforma que se guardan en contrato_hoteles. */
  compraOrigen?: string | null;
  plataformaCompra?: string | null;
};

// Un tramo/trayecto = una sola dirección de vuelo (aerolínea, origen→destino,
// fecha, número de vuelo, horas). Un viaje redondo son 2 filas (ida y
// regreso); un multi-ciudad, tantas filas como tramos.
export type VueloInput = {
  aerolinea: string;
  record: string;
  direccion: string; // "ida" | "regreso" | "" (tramo suelto/multi-ciudad)
  origenCodigo: string;
  origenCiudad: string;
  destinoCodigo: string;
  destinoCiudad: string;
  numeroVuelo: string;
  fecha: string;
  horaSalida: string;
  horaLlegada: string;
  servicios: string;
  // Índice de la COMPRA (en `compras`) a la que pertenece este tramo, o null si
  // el tramo no tiene costo propio (ej. una escala informativa). El costo ya NO
  // vive en el tramo: ver ComprasAereo abajo.
  compraIdx?: number | null;
};

// Una COMPRA aérea = un pago real a un proveedor/consolidador, que puede cubrir
// VARIOS tramos (ej. ida con Copa + regreso con Wingo compradas juntas en una
// sola transacción) o solo uno. El costo y la cuenta por pagar cuelgan de la
// compra, no del tramo — antes el costo era por tramo, lo que obligaba a
// inventar a qué tramo "cargarle" el total de una compra combinada (y dejaba
// los demás en $0 para no duplicar la CxP).
export type CompraAereaInput = {
  proveedor: string;  // aerolínea, consolidador, OTA… (proveedor real de la CxP)
  referencia: string; // n.º de factura/orden/localizador de la compra (opcional)
  costo: number;      // costo neto TOTAL de la compra (todos sus tramos juntos)
};

export type ItemInput = {
  descripcion: string;
  adultos: number;
  ninos: number;
  tarifaAdulto: number;
  tarifaNino: number;
};

// Servicio con proveedor propio (asistencia médica, traslados, tours…), aparte
// de hotel/vuelo: alimenta el costo interno correspondiente y su CxP.
export type TipoServicio = "asistencia" | "traslado" | "tour" | "otro";
export type ServicioInput = {
  tipo: TipoServicio;
  descripcion: string;
  proveedor: string;
  costo?: number;
  /** #95 (B95-3): servicio del catálogo ELEGIDO por id (null/ausente = texto libre). Solo lo usa la pantalla para distinguir la elección real; no se guarda. */
  catalogoServicioId?: number | null;
};

export type ContratoInput = {
  tipoPaquete: TipoPaquete;
  paqueteId: number | null;
  bloqueoId: number | null; // record asignado (solo bloqueo)
  cliente: string;
  clienteDocumento: string;
  /** #40: tipo del documento del cliente (catálogo de personas); vacío = sin tipo elegido. */
  clienteTipoDocumento?: string;
  clienteTelefono: string;
  clienteDireccion: string;
  destino: string;
  /** B95-13: destino elegido del catálogo (id). Obligatorio en un contrato dinámico/empaquetado nuevo; su nombre canónico pisa `destino`. */
  destinoId?: number | null;
  fechaSalida: string;
  fechaRegreso: string;
  fechaEmision: string;
  asistenciaMedica: boolean;
  planNombre: string;
  toursTraslados: string;
  asesorNombre: string;
  asesorCargo: string;
  asesorCc: string;
  asesorTel: string;
  pasajeros: PasajeroInput[];
  hoteles: HotelInput[];
  vuelos: VueloInput[];
  // Compras aéreas (1 pago = 1+ tramos). Los tramos apuntan aquí por índice.
  comprasAereas?: CompraAereaInput[];
  servicios?: ServicioInput[];
  items: ItemInput[];
  // BNC (Base No Comisionable) — se elige al crear el contrato (dinámico/empaquetado
  // no la traen). modo 'tiquetes' = BNC es el valor de los tiquetes; 'fijo' = un
  // valor fijo que NUNCA puede ser menor al valor de los tiquetes.
  bncModo?: "tiquetes" | "fijo";
  valorTiquetes?: number;
  bncFijo?: number;
  // Canal / asesor. Todo contrato lleva asesor interno; B2B además agencia o freelance.
  tipoVenta?: "interno" | "agencia" | "freelance";
  aliadoId?: number | null;   // id del catálogo de agencias/freelance (B2B)
  // #30 (entrega B): cómo compra el aliado B2B. "pvp" (default) = paga el
  // total y su comisión queda "Por definir" (como dejó #38); "neto" = paga
  // PVP − su comisión, ya descontada. `comisionNetoEsperada` es la comisión
  // que el asesor vio en pantalla: si el servidor o la base calculan otra, se
  // niegan en vez de cobrar un total distinto al mostrado.
  modoCompra?: "pvp" | "neto";
  comisionNetoEsperada?: number | null;
  // Moneda del contrato. En empaquetado/dinámico (todo manual) el asesor puede
  // venderlo en USD; el resto (abonos con TRM, estado de cuenta) fluye igual.
  moneda?: string;
  // Aprobación explícita de superadmin/administración para crear el contrato
  // aunque el margen no cubra el mínimo (lib/contrato/margenContrato.ts). El rol
  // se revalida siempre en el servidor — nunca se confía en este flag solo.
  forzarMargen?: boolean;
};

const oNull = (s: string) => (s && s.trim() !== "" ? s.trim() : null);

// `advertencias`: fallas NO bloqueantes que sí se reportan honestamente
// (nunca se tragan en silencio) — hoy solo las usa el guardado best-effort
// de nombres/apellidos estructurados (migración 187): el contrato y sus
// sillas quedan completos y correctos de todas formas, pero si ese UPDATE
// posterior falla, la creación SIGUE siendo un éxito (`ok: true`) y el
// detalle real de Supabase viaja aquí para que la UI lo muestre.
export type CrearContratoResult =
  | { ok: true; numero: string; advertencias?: string[] }
  | { ok: false; error: string; margenInsuficiente?: true; margenActual?: number; pvpMinimo?: number };

// Flujo real (revisión posterior — corrección de observabilidad): la Server
// Action exportada es un wrapper delgado que SOLO se encarga de generar el
// `flujo_id` de esta ejecución y de medir la duración TOTAL percibida por el
// asesor (incluye `revalidatePath` y cualquier trabajo posterior al último
// INSERT) — la etapa "total" se registra en `finally`, así que se emite
// tanto en éxito como en cualquier rechazo de validación (early-return) o
// excepción no capturada, sin tener que tocar cada uno de los `return`
// anticipados de la lógica real. `crearContratoInterno` es exactamente el
// cuerpo que existía antes de esta ronda, con las llamadas de medición ahora
// atadas al mismo `flujo_id` y con la clasificación de resultado corregida
// (ver `lib/observabilidad/medicion.ts` y el detalle etapa por etapa abajo).
// identidad:n/a — crea el contrato; el uid sale del INSERT (se genera en el servidor y viaja en la propia fila)
export async function crearContrato(
  input: ContratoInput
): Promise<CrearContratoResult> {
  const flujoId = generarFlujoId();
  const medir = crearMedidor("crear_contrato", flujoId);
  // Estado técnico INTERNO (revisión posterior — ronda 2): distingue un
  // rechazo de negocio/sesión (`{ok:false}` sin nada técnico de por medio) de
  // un fallo TÉCNICO bloqueante (RPC de numeración, insert de `ventas`, un
  // insert obligatorio de tabla hija — también `{ok:false}`, antes ambos se
  // reportaban igual como "rechazado") y de un contrato creado con éxito
  // pero con un paso best-effort caído (antes reportado "ok" a ciegas). Se
  // muta DENTRO de `crearContratoInterno` en los puntos donde la lógica real
  // ya sabe que algo técnico falló; nunca se expone al navegador ni cambia
  // el contrato público de esta función (ver `lib/observabilidad/medicion.ts`).
  const estado = crearEstadoFlujo();
  const _tTotal0 = performance.now();
  let _resultadoTotal: ResultadoEtapa = "error";
  try {
    const res = await crearContratoInterno(input, flujoId, medir, estado);
    _resultadoTotal = resultadoTotal(estado, res.ok);
    return res;
  } catch (err) {
    _resultadoTotal = "error";
    registrarErrorTecnico("crear_contrato", flujoId, "total", "excepcion", err);
    throw err;
  } finally {
    registrarEtapa("crear_contrato", flujoId, "total", Math.round(performance.now() - _tTotal0), _resultadoTotal);
  }
}

async function crearContratoInterno(
  input: ContratoInput,
  flujoId: string,
  medir: Medidor,
  estado: EstadoFlujo
): Promise<CrearContratoResult> {
  // Fallas NO bloqueantes que SÍ se reportan (ver el comentario de
  // CrearContratoResult) — hoy solo las llena el guardado best-effort de
  // nombres/apellidos estructurados, más abajo.
  const advertencias: string[] = [];

  // Contexto fail-closed: sesión + activo=true + rol con permiso real de
  // escritura sobre `ventas` (revisión posterior al PR #274 — antes se
  // resolvía el tenant con la cookie de agencia a secas, sin sesión ni rol
  // verificados, y como el generador de número corre ahora con service_role,
  // esta validación de aplicación es la ÚNICA barrera real antes de gastar
  // un consecutivo DTM/MIN).
  // Medición server-side por etapas (sin PII — solo flujo, flujo_id, nombre
  // de etapa, duración y resultado técnico): diagnóstico de la demora del
  // botón "Generar contrato" pedido en la revisión posterior al PR #274.
  // `contexto` incluye las sub-etapas medidas dentro de
  // `contextoCrearContrato()` (auth.getUser + consulta de perfil, ya no
  // duplicadas — ver lib/contrato/contexto.ts), atadas al mismo `flujo_id`.
  const ctx = await medir("contexto", () => contextoCrearContrato("crear_contrato", flujoId), (r) => (r.ok ? "ok" : r.tecnico ? "error" : "rechazado"));
  if (!ctx.ok) {
    // `ctx.tecnico` (revisión posterior — ronda 3): un fallo TÉCNICO real de
    // auth.getUser()/la consulta de usuarios (nunca un rechazo de negocio
    // legítimo) eleva el TOTAL a "error" — antes quedaba indistinguible de
    // "rechazado". El mensaje público (`ctx.error`) es SIEMPRE el mismo, no
    // cambia según `tecnico` — ese indicador nunca llega al navegador.
    if (ctx.tecnico) elevarEstadoFlujo(estado, "error");
    return { ok: false, error: ctx.error };
  }
  // Reutiliza el MISMO cliente de sesión que `contextoCrearContrato()` ya
  // creó y autenticó — en vez de crear uno nuevo aquí (optimización posterior
  // al PR #274, ver el comentario en `lib/contrato/contexto.ts`).
  const { tenant } = ctx;
  let sb = ctx.sb; // #75: tras el INSERT se reasigna a un cliente que declara la identidad del contrato recién creado

  // Etapa "validacion_negocio": tarifas del negociado, ítems, BNC, margen
  // mínimo y catálogo de aliado B2B — varias validaciones con retorno
  // anticipado; el cierre de esta etapa se loguea justo antes de generar el
  // número de contrato (único punto que se alcanza solo si todas pasaron).
  const _tValidacion0 = performance.now();
  // Revisión posterior — ronda 2: antes, un rechazo DENTRO de esta sección
  // (cualquiera de los `return` de abajo) no dejaba NINGÚN log de la etapa —
  // solo se registraba si llegaba al final con éxito. `_rechazarValidacion`
  // envuelve cada `return` de rechazo para que la etapa quede en "rechazado"
  // SIN duplicar el log de éxito (mutuamente excluyentes: solo se ejecuta un
  // `return`) y sin reordenar ninguna validación.
  const _rechazarValidacion = (resultado: CrearContratoResult): CrearContratoResult => {
    registrarEtapa("crear_contrato", flujoId, "validacion_negocio", Math.round(performance.now() - _tValidacion0), "rechazado");
    return resultado;
  };
  // Entrega L: un contrato manual NUEVO respeta la estadía máxima (antes de reservar el consecutivo; los guardados no cambian).
  const vViaje = validarFechasViaje(input.fechaSalida, input.fechaRegreso);
  if (!vViaje.ok) return _rechazarValidacion(vViaje);
  // #40: un tipo de documento fuera del catálogo se rechaza AQUÍ, antes de reservar el consecutivo (no consume número).
  const tipoCliente = tipoDocumentoCliente(input.clienteTipoDocumento, input.clienteDocumento);
  if (!tipoCliente.ok) return _rechazarValidacion({ ok: false, error: tipoCliente.error });
  // Revisión posterior — ronda 3, defecto "ERRORES DE CONSULTA CONFUNDIDOS
  // CON RECHAZOS COMERCIALES": las consultas de esta sección (paquete_precios,
  // aliados) desestructuraban solo `data` e ignoraban `error` — un fallo
  // TÉCNICO de Supabase (timeout, RLS inesperada, etc.) se comportaba
  // exactamente igual que "sin fila" y terminaba como un rechazo comercial
  // ("El paquete negociado no tiene tarifas configuradas...") en vez de un
  // fallo técnico real. `_errorValidacion` es el camino para ese caso: eleva
  // el TOTAL a "error" (nunca "rechazado"), registra el detalle técnico
  // server-side, y devuelve un mensaje público FIJO y genérico — nunca el
  // `error.message` crudo de Supabase/Postgres.
  const _errorValidacion = (detalle: string, error: unknown): CrearContratoResult => {
    registrarEtapa("crear_contrato", flujoId, "validacion_negocio", Math.round(performance.now() - _tValidacion0), "error");
    registrarErrorTecnico("crear_contrato", flujoId, "validacion_negocio", detalle, error);
    elevarEstadoFlujo(estado, "error");
    return { ok: false, error: MSG_ERROR_VALIDACION_CONTRATO };
  };

  // Precio BLOQUEADO del producto para negociados: se ignoran las tarifas que
  // venga del cliente y se usan las del paquete (el asesor no puede cambiarlas).
  let items = input.items;
  const negociado =
    input.tipoPaquete === "bloqueo" || input.tipoPaquete === "porcion_terrestre";
  if (negociado && input.paqueteId) {
    const { data: precios, error: preciosError } = await sb
      .from("paquete_precios")
      .select("acomodacion, precio")
      .eq("paquete_id", input.paqueteId);
    if (preciosError) return _errorValidacion("error_consulta_paquete_precios", preciosError);
    if (precios && precios.length) {
      const doble =
        precios.find((p) => p.acomodacion === "doble")?.precio ??
        Math.min(...precios.map((p) => p.precio));
      const nino = precios.find((p) => p.acomodacion === "nino")?.precio ?? 0;
      items = input.items.map((it) => ({ ...it, tarifaAdulto: doble, tarifaNino: nino }));
    } else {
      // Sin tarifas configuradas en el catálogo no hay precio confiable que
      // bloquear: mejor fallar que aceptar en silencio la tarifa que mande el
      // cliente para un contrato marcado como negociado.
      return _rechazarValidacion({ ok: false, error: "El paquete negociado no tiene tarifas configuradas. Configúralas antes de reservar." });
    }
  }

  // Las tarifas/cantidades de un item vienen del cliente (aun en no-negociado);
  // deben ser números finitos y no negativos antes de sumar el PVP.
  for (const it of items) {
    if (![it.adultos, it.ninos, it.tarifaAdulto, it.tarifaNino].every((n) => Number.isFinite(n) && n >= 0)) {
      return _rechazarValidacion({ ok: false, error: "Cantidades o tarifas inválidas en los ítems del contrato." });
    }
  }

  // #95 (B95-3): restricción ESTABLECIDA de los hoteles del catálogo que el asesor eligió por id (Adults Only): la comprueba el servidor, no solo el aviso de la pantalla.
  {
    const edadMenor = (p: PasajeroInput) => p.esInfante || (() => { const e = calcularEdad(p.fechaNacimiento, input.fechaSalida || null); return e != null && e < 18; })();
    const hayMenores = items.some((it) => it.ninos > 0) || (input.pasajeros ?? []).some(edadMenor);
    const idsCatalogo = (input.hoteles ?? []).map((h) => h.catalogoHotelId);
    // Sin hoteles del catálogo no hay nada que comprobar: no se crea el cliente de servicio (un negociado sin llave debe rechazarse con SU mensaje, más abajo, antes de numerar).
    if (idsCatalogo.some((id) => id != null)) {
      const verif = await verificarRestriccionesHotelCatalogo(createAdminClient(), idsCatalogo, hayMenores); // identidad:n/a — solo lectura del catálogo de hoteles
      if (!verif.ok) return _rechazarValidacion({ ok: false, error: verif.error });
    }
  }
  // B95-13/15/20: destino del catálogo, hotel ↔ destino, compra directa/plataforma (proveedor a pagar) y acomodación estructurada contra los pasajeros reales; el servidor decide.
  // Un producto NEGOCIADO del tarifario no pasa por aquí: su hotel y su precio salen del paquete (no hay captura manual que validar).
  if (!negociado) {
    const prep = await prepararHotelesContrato(createAdminClient(), { // identidad:n/a — solo lectura del catálogo (destinos, hoteles y su proveedor)
      destinoId: input.destinoId, fechaSalida: input.fechaSalida, fechaRegreso: input.fechaRegreso, negociado,
      pasajeros: (input.pasajeros ?? []).map((p) => ({ fechaNacimiento: p.fechaNacimiento, esInfante: p.esInfante })), hoteles: input.hoteles ?? [],
    });
    if (!prep.ok) return _rechazarValidacion({ ok: false, error: prep.error });
    input = { ...input, destino: prep.destino ?? input.destino, hoteles: prep.hoteles };
  }

  const precioVenta = items.reduce(
    (s, it) => s + it.adultos * it.tarifaAdulto + it.ninos * it.tarifaNino,
    0
  );
  // pax = cantidad total de pasajeros (todos: adultos + niños/infantes) — si no
  // se cargaron pasajeros nombrados al crear el contrato, cae al detalle de
  // valores. Ahí "niños" también recibe filas de infante (ej. "Asistencia
  // Médica Infante"), así que suma adultos+niños, no solo adultos.
  const pax =
    input.pasajeros.length ||
    items.reduce((s, it) => s + it.adultos + it.ninos, 0) ||
    1;

  // BNC (Base No Comisionable): tiquetes o valor fijo (≥ tiquetes y ≤ PVP).
  const tiquetes = Math.max(0, Number(input.valorTiquetes) || 0);
  let bnc = tiquetes;
  if (input.bncModo === "fijo") {
    const fijo = Math.max(0, Number(input.bncFijo) || 0);
    if (fijo < tiquetes) return _rechazarValidacion({ ok: false, error: "La BNC fija no puede ser menor al valor de los tiquetes." });
    bnc = fijo;
  }
  if (bnc > precioVenta) return _rechazarValidacion({ ok: false, error: "La BNC no puede ser mayor al valor total del contrato (PVP)." });

  // Costos netos del contrato manual (dinámico/empaquetado): el asesor conoce el
  // costo del hotel y del vuelo; alimentan costo_hotel/costo_aereo, las CxP al
  // proveedor y la rentabilidad. (En negociado los costos vienen del producto.)
  const monedaContrato = !negociado && (input.moneda ?? "COP") === "USD" ? "USD" : "COP";
  const costoHotelManual = !negociado ? input.hoteles.reduce((s, h) => s + Math.max(0, Number(h.costo) || 0), 0) : 0;
  // El costo aéreo sale de las COMPRAS (1 pago = 1+ tramos), no de los tramos:
  // una compra combinada (ida con una aerolínea + regreso con otra, pagadas
  // juntas) se registra una sola vez con su proveedor real. NO se filtra la
  // lista: `vuelos[].compraIdx` apunta por índice a esta misma posición.
  const comprasAereas = input.comprasAereas ?? [];
  const costoAereoManual = !negociado ? comprasAereas.reduce((s, c) => s + Math.max(0, Number(c.costo) || 0), 0) : 0;
  const servicios = input.servicios ?? [];
  // Costo de servicios con proveedor propio, repartido por tipo (columnas ya
  // existentes en ventas): asistencia → costo_asistencia; traslado/tour →
  // costo_receptivo; otro → otros_costos.
  const costoAsistenciaManual = !negociado ? servicios.filter((s) => s.tipo === "asistencia").reduce((s, x) => s + Math.max(0, Number(x.costo) || 0), 0) : 0;
  const costoReceptivoManual = !negociado ? servicios.filter((s) => s.tipo === "traslado" || s.tipo === "tour").reduce((s, x) => s + Math.max(0, Number(x.costo) || 0), 0) : 0;
  const otrosCostosManual = !negociado ? servicios.filter((s) => s.tipo === "otro").reduce((s, x) => s + Math.max(0, Number(x.costo) || 0), 0) : 0;
  const totalCostosManual = costoHotelManual + costoAereoManual + costoAsistenciaManual + costoReceptivoManual + otrosCostosManual;
  // Validación de margen mínimo: (PVP − costo) / PVP ≥ 20 %. Un superadmin o
  // administración puede aprobar explícitamente un contrato que no lo cumpla
  // (`forzarMargen`) — el rol se revalida aquí mismo, nunca se confía en el
  // flag del cliente solo. Si el comprador B2B eligió NETO (#30), el margen se
  // mide más abajo sobre el total exigible (6 %), con el plan NETO ya validado
  // y también antes de numerar.
  if (!negociado && totalCostosManual > 0 && input.modoCompra !== "neto") {
    const margen = evaluarMargenContrato({ modo: "pvp", ingreso: precioVenta, costos: totalCostosManual });
    // El rol ya se resolvió y verificó server-side en `contextoCrearContrato()`
    // (`ctx.rol`) — no hace falta una segunda consulta para revalidarlo aquí.
    if (!margen.cumple && !puedeAprobarMargenBajo(ctx.rol, input.forzarMargen)) {
      return _rechazarValidacion({
        ok: false,
        error: mensajeMargenInsuficiente(margen, (n) => formatMoneda(n, monedaContrato)),
        margenInsuficiente: true,
        margenActual: margen.margenActual,
        pvpMinimo: Math.ceil(margen.ingresoMinimo),
      });
    }
  }

  // Canal / asesor: B2C = solo interno; B2B = interno + agencia o freelance.
  const tipoVenta = input.tipoVenta ?? "interno";
  const canal = tipoVenta === "interno" ? "B2C" : "B2B";
  let agenciaNombre: string | null = null;
  let freelanceNombre: string | null = null;
  // El aliado sigue siendo obligatorio y del catálogo (vínculo ventas.aliado_id),
  // pero (antes de #97) el contrato manual no generaba la comisión B2B (decisión del dueño,
  // #38): nacía "Por definir"; desde #97 en PVP se registra sola (ver más abajo). Antes se registraba a mano en Comisiones
  // (el asesor de su propio contrato, o administración).
  if (tipoVenta !== "interno") {
    if (!input.aliadoId) return _rechazarValidacion({ ok: false, error: `Selecciona la ${tipoVenta} del catálogo.` });
    const { data, error: aliadoQueryError } = await sb.from("aliados").select("nombre").eq("id", input.aliadoId).maybeSingle();
    if (aliadoQueryError) return _errorValidacion("error_consulta_aliados", aliadoQueryError);
    if (!data) return _rechazarValidacion({ ok: false, error: "La agencia/freelance seleccionada no existe." });
    if (tipoVenta === "agencia") agenciaNombre = data.nombre; else freelanceNombre = data.nombre;
  }

  // #30 (entrega B): modalidad del comprador B2B. Se valida TODO antes de
  // numerar: un NETO que la base vaya a rechazar no gasta un consecutivo.
  const modoCompraManual = input.modoCompra ?? "pvp";
  if (modoCompraManual !== "pvp" && modoCompraManual !== "neto") {
    return _rechazarValidacion({ ok: false, error: "Modalidad de compra inválida." });
  }
  let planNeto: PlanNetoManual | null = null;
  if (modoCompraManual === "neto") {
    if (tipoVenta === "interno") {
      return _rechazarValidacion({ ok: false, error: "Una venta directa no tiene modalidad NETO: cobra el PVP (con o sin descuento comercial)." });
    }
    if (ctx.rol === "venta") {
      const { data: { user: yo } } = await sb.auth.getUser();
      const { data: perfilYo, error: perfilYoError } = yo
        ? await sb.from("usuarios").select("nombre, email").eq("id", yo.id).maybeSingle()
        : { data: null, error: null };
      if (perfilYoError) return _errorValidacion("error_consulta_asesor_neto", perfilYoError);
      if (!esAsesorPropio(input.asesorNombre, perfilYo)) {
        return _rechazarValidacion({ ok: false, error: "Solo puedes registrar en NETO tus propios contratos." });
      }
    }
    const plan = await planNetoContratoManual(sb, { tipoVenta, aliadoId: input.aliadoId, precioVenta, impuesto: bnc });
    if (!plan.ok) return _rechazarValidacion({ ok: false, error: plan.error });
    if (!comisionCoincide(input.comisionNetoEsperada, plan.plan.comision)) {
      return _rechazarValidacion({
        ok: false,
        error: `La comisión del aliado cambió: ahora es ${formatMoneda(plan.plan.comision, monedaContrato)} (total NETO ${formatMoneda(plan.plan.totalExigible, monedaContrato)}). Revisa el total antes de generar el contrato.`,
      });
    }
    // Margen NETO: (total exigible − costo) / total exigible ≥ 6 %, con el
    // total del plan recién validado (no el que mande el navegador). Misma
    // aprobación excepcional que en PVP.
    if (!negociado && totalCostosManual > 0) {
      const margen = evaluarMargenContrato({ modo: "neto", ingreso: plan.plan.totalExigible, costos: totalCostosManual });
      if (!margen.cumple && !puedeAprobarMargenBajo(ctx.rol, input.forzarMargen)) {
        return _rechazarValidacion({
          ok: false,
          error: mensajeMargenInsuficiente(margen, (n) => formatMoneda(n, monedaContrato)),
          margenInsuficiente: true,
          margenActual: margen.margenActual,
          // En NETO es el total exigible mínimo.
          pvpMinimo: Math.ceil(margen.ingresoMinimo),
        });
      }
    }
    planNeto = plan.plan;
  }
  // #97: PVP B2B asistido → la comisión del aliado se registra sola al crear el contrato. Se valida ANTES de numerar
  // (aliado del catálogo, tipo coincidente, % legible) para no gastar un consecutivo; no inventa % ni base (los resuelve la regla de #38).
  // Negociado (bloqueo / porción terrestre) B2B: nace 'pendiente' —lo que exige la RPC 205— y SOLO se cierra después de copiar los costos negociados.
  const registraComisionPvp = modoCompraManual === "pvp" && tipoVenta !== "interno";
  const negociadoB2B = registraComisionPvp && negociado;
  // Con paquete negociado la copia de costos es una dependencia del cierre: sin la llave de servicio no puede hacerse, así que se rechaza ANTES de numerar.
  const requiereCopiaCostos = negociadoB2B && !!input.paqueteId;
  if (requiereCopiaCostos && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return _rechazarValidacion({ ok: false, error: "No se puede crear este contrato B2B negociado: falta la configuración del servidor para copiar los costos del paquete. No se creó nada." });
  }
  // La RPC 205 exige que la venta ya diga cuánto vale su comisión (modo_compra + comision_b2b) y la recalcula: se escribe con el MISMO plan
  // puro de la reserva (base = PVP − BNC, % del aliado), no con una fórmula propia. Sin modo_compra la RPC fallaría (descontada_en_precio NULL).
  let planPvp: PlanComisionReserva | null = null;
  if (registraComisionPvp) {
    const al = await resolverAliadoReserva(sb, tipoVenta, input.aliadoId);
    if (!al.ok) return _rechazarValidacion({ ok: false, error: al.error });
    const pl = planComisionReserva({ modoCompra: "comisionable", precioVenta, impuesto: bnc, pct: al.pct });
    if (!pl.ok) return _rechazarValidacion({ ok: false, error: pl.error });
    planPvp = pl.plan;
  }
  registrarEtapa("crear_contrato", flujoId, "validacion_negocio", Math.round(performance.now() - _tValidacion0), "ok");

  // Número de contrato — se genera AQUÍ, justo antes del primer INSERT que lo
  // necesita, DESPUÉS de todas las validaciones que pueden fallar (tarifas del
  // negociado, ítems, BNC, margen mínimo, aliado B2B). Generarlo antes
  // gastaría un consecutivo DTM/MIN por cada formulario inválido — con el RPC
  // ahora en service_role (ver lib/contrato/numeracion.ts), este es el punto
  // razonable más tardío antes del INSERT que lo requiere.
  // Estado de nacimiento (regla de #75, no del interruptor de comisión): el manual de Mayorista nace PENDIENTE; Minorista conserva 'activo'.
  // Un manual pendiente con comisión B2B solo deja el PLAN (286), que se materializa al confirmar (288), con el interruptor en cualquier posición.
  // Lo que se exige son esas DEPENDENCIAS (no el interruptor): si faltan, se rechaza ANTES de numerar —nunca se marca activo ni se crea una comisión exigible—.
  if (registraComisionPvp && tenant !== "minorista") {
    const { data: faltan, error: eDep } = await createAdminClient().rpc("p97_dependencias_comision_faltantes"); // identidad:n/a — consulta de esquema (dependencias de la 286) antes de numerar; no toca tablas de contrato
    const sinFuncion = !!eDep && /PGRST202|42883|Could not find the function|does not exist/i.test(`${eDep.code ?? ""} ${eDep.message ?? ""}`);
    if (eDep && !sinFuncion) {
      elevarEstadoFlujo(estado, "error");
      return { ok: false, error: "No se pudieron verificar las dependencias de la comisión B2B. Inténtalo de nuevo." };
    }
    if (sinFuncion || faltan) {
      const detalle = sinFuncion ? "falta la migración 286 (plan de comisión)" : String(faltan);
      return _rechazarValidacion({ ok: false, error: `No se puede crear este contrato B2B: nace pendiente y su comisión necesita dependencias que faltan (${detalle}). No se creó nada.` });
    }
  }

  const numRes = await medir("numero_contrato", () => siguienteNumeroContrato(tenant), (r) => (r.ok ? "ok" : "error"));
  if (!numRes.ok) {
    // Fallo TÉCNICO bloqueante (el RPC de numeración falló) — nunca
    // "rechazado" (eso es para un rechazo de negocio/sesión, no para un
    // fallo técnico). `numRes.error` ya es un mensaje saneado por el propio
    // RPC (revisión posterior al PR #274, "sanitizar mensajes de error del
    // RPC") — no hay detalle crudo adicional que registrar aquí.
    elevarEstadoFlujo(estado, "error");
    return { ok: false, error: numRes.error };
  }
  const numero = numRes.numero;
  // 287: ticket de la reserva del consecutivo (nulo salvo que sea un DTM reutilizado); el trigger de `ventas` lo valida y lo descarta.
  const reservaToken = numRes.reservaToken ?? null;


  // 2. Crear la venta (cabecera del contrato) — estampada con la agencia activa.
  const _tVenta0 = performance.now();
  // #75: la identidad nace en el propio INSERT. El uid se fija aquí (en vez de pedir RETURNING) porque el rol `venta` puede insertar pero no leer `ventas`
  // (migración 144): un `.select()` posterior fallaría por RLS para él. Todo lo que se escribe después declara `idc`.
  const contratoUid = randomUUID();
  const idc = identidadDe(numero, contratoUid);
  const { error: ve } = await sb.from("ventas").insert({
    numero_contrato: numero,
    reserva_token: reservaToken,
    contrato_uid: contratoUid,
    tenant,
    cliente: input.cliente.trim(),
    destino: oNull(input.destino),
    fecha_salida: oNull(input.fechaSalida),
    fecha_regreso: oNull(input.fechaRegreso),
    fecha_emision: oNull(input.fechaEmision),
    pax,
    precio_venta: precioVenta,
    impuesto: bnc,
    // 288 (#75): Mayorista nace PENDIENTE como todo contrato (información preparada; las obligaciones nacen al confirmar). Minorista conserva su estado «activo» (fuera del alcance de #75).
    estado: tenant === "minorista" ? "activo" : "pendiente",
    // Solo empaquetado/dinámico (manual) pueden ir en USD; negociado sigue su producto (COP).
    moneda: monedaContrato,
    ...(!negociado
      ? {
          costo_hotel: costoHotelManual,
          costo_aereo: costoAereoManual,
          costo_asistencia: costoAsistenciaManual,
          costo_receptivo: costoReceptivoManual,
          otros_costos: otrosCostosManual,
          // #30 (CXP-1): nace con la escritura financiera PENDIENTE — no admite
          // abonos (trigger de la 172) hasta que `registrar_financiero_contrato`
          // escriba costos y CxP en una transacción y lo marque 'completo'. Si
          // el proceso muere antes, la reconciliación lo completa o lo revierte.
          financiero_estado: "pendiente",
        }
      : {}),
    tipo_paquete: input.tipoPaquete,
    // Vínculo DURABLE contrato→bloqueo (columna `bloqueo_ref_id`, migración
    // 022 — ya existía y ya la estampa `reservarDesdeTarifarioInterno`, pero
    // este flujo manual nunca la había llenado). Sin esto, una vez que las
    // sillas del contrato se liberan por completo (0 pax con silla), no hay
    // forma de volver a descubrir a qué bloqueo pertenecía para reasignarle
    // sillas de nuevo — `sillas.numero_contrato` queda null en todas y
    // `ajustar_sillas_por_pasajeros` no tiene de dónde leer el bloqueo_id.
    bloqueo_ref_id: input.tipoPaquete === "bloqueo" ? input.bloqueoId ?? null : null,
    asesor: oNull(input.asesorNombre),
    canal,
    tipo_asesor: tipoVenta,
    agencia_nombre: agenciaNombre,
    freelance_nombre: freelanceNombre,
    // Vínculo FUERTE con el catálogo de aliados (migración 143). El nombre se
    // sigue guardando para el documento y como respaldo de los contratos
    // viejos, pero la pertenencia en el portal B2B se resuelve por este id.
    aliado_id: tipoVenta !== "interno" ? input.aliadoId ?? null : null,
    // #97: PVP B2B asistido → modalidad comisionable (el comprador paga el PVP; la comisión del aliado queda pendiente).
    ...(planPvp ? { modo_compra: "comisionable", comision_b2b: planPvp.comision, comision_estado: planPvp.comisionEstado } : {}),
    // Negociado B2B: 'pendiente' hasta que los costos negociados estén copiados (no se presenta como completo un proceso a medias).
    ...(negociadoB2B ? { financiero_estado: "pendiente" } : {}),
    cliente_documento: oNull(input.clienteDocumento),
    ...(tipoCliente.tipo && { cliente_tipo_documento: tipoCliente.tipo }),
    cliente_telefono: oNull(input.clienteTelefono),
    cliente_direccion: oNull(input.clienteDireccion),
    // #51: el documento lee SOLO esta bandera. Un servicio de asistencia cargado (con su costo y su obligación con el proveedor) no puede convivir con «Asistencia médica: No»:
    // si hay fila de asistencia la bandera se enciende aunque la casilla no se marcara. (La casilla sola, sin fila, sigue siendo válida: asistencia incluida sin costo propio.)
    asistencia_medica: input.asistenciaMedica || servicios.some((s) => s.tipo === "asistencia" && s.descripcion.trim().length > 0),
    plan_nombre: oNull(input.planNombre),
    tours_traslados: oNull(input.toursTraslados),
    asesor_firma_nombre: oNull(input.asesorNombre),
    asesor_firma_cargo: oNull(input.asesorCargo) ?? "Asesor/a",
    asesor_firma_cc: oNull(input.asesorCc),
    asesor_firma_tel: oNull(input.asesorTel),
  });
  registrarEtapa("crear_contrato", flujoId, "insert_venta", Math.round(performance.now() - _tVenta0), ve ? "error" : "ok");
  if (ve) {
    elevarEstadoFlujo(estado, "error");
    registrarErrorTecnico("crear_contrato", flujoId, "insert_venta", "error_insert_venta", ve);
    return { ok: false, error: MSG_ERROR_GUARDAR_CONTRATO };
  }

  // Clientes de TODO lo que sigue al INSERT: declaran la identidad del contrato recién creado.
  sb = await createClient(idc);
  // 3. Tablas hijas — 5 inserts secuenciales (pasajeros/hoteles/vuelos/
  // servicios/items), medidos como un solo grupo (etapa=insert_hijas): no se
  // reordenan ni paralelizan sin antes demostrar sus dependencias (ninguna
  // depende del resultado de otra, pero todas comparten `numero_contrato` de
  // la venta recién creada, así que el orden actual —secuencial, después de
  // la venta— se conserva tal cual en esta ronda).
  //
  // `_errorHijas`: registra la etapa como "error" (nunca "ok" por omisión —
  // antes, un retorno anticipado dentro de este grupo no dejaba NINGÚN log,
  // lo cual se podía confundir con una ejecución exitosa) y manda el detalle
  // técnico SOLO al helper `registrarErrorTecnico` (server-side, saneado),
  // nunca al navegador — el `return` devuelve el mensaje público FIJO
  // `MSG_ERROR_GUARDAR_CONTRATO` (revisión posterior — ronda 3), no
  // `error.message` crudo de Supabase/Postgres.
  // A partir de aquí la venta YA existe: un fallo de las hijas revierte el
  // contrato entero (venta, hijas y sillas, `revertir_contrato_incompleto`)
  // en vez de dejarlo numerado y a medias. Si la reversión misma falla, el
  // mensaje lo dice con el número del contrato.
  const _tHijas0 = performance.now();
  const _errorHijas = async (detalle: string, error: unknown) => {
    registrarEtapa("crear_contrato", flujoId, "insert_hijas", Math.round(performance.now() - _tHijas0), "error");
    registrarErrorTecnico("crear_contrato", flujoId, "insert_hijas", detalle, error);
    elevarEstadoFlujo(estado, "error");
    const rev = await revertirContratoManual(idc, numero, tenant);
    if (rev.ok) return { ok: false as const, error: MSG_ERROR_GUARDAR_CONTRATO };
    registrarErrorTecnico("crear_contrato", flujoId, "insert_hijas", "reversion_fallida", rev.error);
    return { ok: false as const, error: `${MSG_ERROR_GUARDAR_CONTRATO} El contrato ${numero} quedó creado a medias y no se pudo deshacer automáticamente: revísalo antes de volver a intentarlo.` };
  };
  // `es_infante` se recalcula SIEMPRE server-side desde la fecha de
  // nacimiento contra `input.fechaSalida` (la misma fecha ya guardada como
  // `ventas.fecha_salida`) — nunca se confía en el checkbox "Es infante"
  // que manda el cliente (ver lib/reservar/pasajeros.ts). El mismo arreglo
  // se reutiliza más abajo para decidir qué pasajeros ocupan silla.
  const esInfanteReal = input.pasajeros.map((p) => esInfantePorEdad(p.fechaNacimiento, input.fechaSalida));

  // Pasajeros + responsable + sillas del bloqueo negociado, TODOS EN UNA
  // SOLA LLAMADA transaccional (segunda revisión de alto riesgo — B5): antes,
  // los pasajeros se insertaban AQUÍ (bloqueando la creación si fallaban) y
  // las sillas se asignaban DESPUÉS, dentro del bloque best-effort
  // "negociado_admin" más abajo — si el RPC de sillas fallaba por falta de
  // cupo, el contrato quedaba creado con pasajeros pero SIN sillas, marcado
  // solo "parcial", y esta función terminaba devolviendo `ok: true` de
  // todas formas. Ahora `crear_pasajeros_contrato` hace ambas cosas en una
  // sola transacción Postgres: pasajeros, vínculo INF→responsable (exigido
  // por el trigger de la migración 167 para todo infante nuevo — B1) y
  // reconciliación de sillas se confirman o revierten JUNTOS. Si el bloqueo
  // se quedó sin cupo, esto FALLA y BLOQUEA la creación completa del
  // contrato (nunca `ok: true` con estado parcial).
  // `p_holders_min`: igual criterio que ya tenía la sección de sillas —
  // `holders.length` (conteo real por edad) manda siempre que haya
  // pasajeros nombrados, y solo cae a `pax` (total, ver comentario en su
  // definición más arriba) cuando NO se capturaron pasajeros nombrados.
  const esBloqueoConCupo = input.tipoPaquete === "bloqueo" && !!input.bloqueoId;
  let holdersMinPiso = 0;
  if (esBloqueoConCupo) {
    const holdersPiso = input.pasajeros.filter((_, i) => pasajeroConsumeSilla(esInfanteReal[i]));
    holdersMinPiso = input.pasajeros.length ? holdersPiso.length : pax;
  }
  if (input.pasajeros.length || esBloqueoConCupo) {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return _errorHijas("sin_service_role_para_pasajeros", null);
    }
    const { data: { user: actorPasajeros } } = await ctx.sb.auth.getUser();
    if (!actorPasajeros) return _errorHijas("sin_usuario_para_pasajeros", null);
    const admin = createAdminClient(idc);
    const payloadPasajeros = payloadGuardarPasajeros(
      input.pasajeros.map((p, i) => ({
        nombre: `${p.nombres ?? ""} ${p.apellidos ?? ""}`.trim(),
        tipoId: oNull(p.tipoId) ?? "CC",
        identificacion: oNull(p.identificacion) ?? "",
        fechaNacimiento: p.fechaNacimiento ?? "",
        esInfante: esInfanteReal[i] ?? false,
        responsableIndex: p.responsableIndex ?? null,
      }))
    );
    // Migración 201: la misma transacción reserva las sillas y les copia los
    // datos del pasajero (`sillas.pasajero_*` es el manifiesto del vuelo); si
    // la copia falla, se revierte todo y `_errorHijas` deshace el contrato.
    const { data: pasajerosCreados, error: pasajerosErr } = await admin.rpc("crear_pasajeros_contrato_con_sillas", {
      p_numero_contrato: numero,
      p_pasajeros: payloadPasajeros as unknown as Json,
      p_holders_min: holdersMinPiso,
      p_usuario_id: actorPasajeros.id,
      p_comun: {
        asesor: oNull(input.asesorNombre),
        hotel: input.hoteles[0]?.nombre ?? null,
        acomodacion: input.hoteles[0]?.acomodacion ?? null,
      },
      p_datos_pasajeros: input.pasajeros.map((p) => ({
        pasajero_nombres: oNull(p.nombres),
        pasajero_apellidos: oNull(p.apellidos),
        tipo_doc: oNull(p.tipoId),
        numero_doc: oNull(p.identificacion),
        nacimiento: oNull(p.fechaNacimiento),
      })),
    });
    if (pasajerosErr) return _errorHijas("pasajeros_y_sillas", pasajerosErr);

    // nombres/apellidos ESTRUCTURADOS — POSTERIOR al RPC atómico (no forman
    // parte de v_claves_validas de _reemplazar_pasajeros_nucleo, migración
    // 167; ver el comentario de la migración 187). Un fallo NO revierte el
    // contrato (ya quedó completo y correcto por el RPC de arriba), pero SÍ
    // se revisa `{ error }` de cada UPDATE y se reporta honestamente en
    // `advertencias` — a diferencia del snapshot de `sillas.pasajero_*` de
    // más abajo (que de verdad es solo cosmético para un listado operativo),
    // nombres/apellidos son el dato real que el asesor capturó.
    const filasPasajerosCreados = (pasajerosCreados ?? []).slice().sort((a, b) => a.orden - b.orden);
    await Promise.all(
      filasPasajerosCreados.map(async (f, i) => {
        const p = input.pasajeros[i];
        const patch: { nombres?: string; apellidos?: string } = {};
        const nom = oNull(p?.nombres);
        const ape = oNull(p?.apellidos);
        if (nom) patch.nombres = nom;
        if (ape) patch.apellidos = ape;
        if (Object.keys(patch).length === 0) return;
        const { error: errDemografico } = await admin.from("contrato_pasajeros").update(patch).eq("id", f.id);
        if (errDemografico) {
          const etiqueta = `${p?.nombres ?? ""} ${p?.apellidos ?? ""}`.trim() || `pasajero #${i + 1}`;
          advertencias.push(`No se pudo guardar nombres/apellidos estructurados de ${etiqueta}: ${errDemografico.message}`);
        }
      })
    );
  }

  if (input.hoteles.length) {
    const { error } = await sb.from("contrato_hoteles").insert(
      input.hoteles.map((h, i) => ({
        numero_contrato: numero,
        nombre: h.nombre.trim(),
        categoria: oNull(h.categoria),
        proveedor: oNull(h.proveedor),
        ciudad: oNull(h.ciudad),
        alimentacion: oNull(h.alimentacion),
        acomodacion: oNull(h.acomodacion),
        detalle_acomodacion: oNull(h.detalleAcomodacion),
        compra_origen: h.compraOrigen ?? null,   // migración 346
        plataforma: h.plataformaCompra ?? null,
        fecha_ingreso: oNull(h.fechaIngreso),
        fecha_salida: oNull(h.fechaSalida),
        orden: i,
      }))
    );
    if (error) return _errorHijas("hoteles", error);
  }

  if (input.vuelos.length) {
    const { error } = await sb.from("contrato_vuelos").insert(
      input.vuelos.map((v, i) => ({
        numero_contrato: numero,
        aerolinea: oNull(v.aerolinea),
        record: oNull(v.record),
        direccion: oNull(v.direccion),
        origen_codigo: oNull(v.origenCodigo),
        origen_ciudad: oNull(v.origenCiudad),
        destino_codigo: oNull(v.destinoCodigo),
        destino_ciudad: oNull(v.destinoCiudad),
        numero_vuelo: oNull(v.numeroVuelo),
        hora_salida: oNull(v.horaSalida),
        hora_llegada: oNull(v.horaLlegada),
        servicios: oNull(v.servicios),
        fecha_salida: oNull(v.fecha),
        orden: i,
      }))
    );
    if (error) return _errorHijas("vuelos", error);
  }

  if (servicios.length) {
    const { error } = await sb.from("contrato_servicios").insert(
      servicios.filter((s) => s.descripcion.trim()).map((s, i) => ({
        numero_contrato: numero,
        tipo: s.tipo,
        descripcion: s.descripcion.trim(),
        proveedor: oNull(s.proveedor),
        costo: Math.max(0, Number(s.costo) || 0),
        orden: i,
      }))
    );
    if (error) return _errorHijas("servicios", error);
  }

  if (items.length) {
    const { error } = await sb.from("contrato_items").insert(
      items.map((it, i) => ({
        numero_contrato: numero,
        descripcion: it.descripcion.trim(),
        adultos: it.adultos,
        ninos: it.ninos,
        tarifa_adulto: it.tarifaAdulto,
        tarifa_nino: it.tarifaNino,
        orden: i,
      }))
    );
    if (error) return _errorHijas("items", error);
  }
  registrarEtapa("crear_contrato", flujoId, "insert_hijas", Math.round(performance.now() - _tHijas0), "ok");

  // #30 (entrega B): NETO, último paso OBLIGATORIO. El contrato nació como PVP
  // con la comisión "Por definir"; `aplicar_neto_contrato_manual` rebaja el
  // precio y crea la comisión descontada en UNA transacción (o ninguna de las
  // dos). Si falla, se deshace el contrato entero; si tampoco se puede
  // deshacer, queda como PVP "Por definir" — nunca NETO sin su comisión — y el
  // mensaje nombra el número.
  if (planNeto) {
    const comisionNeto = planNeto.comision;
    const neto = await medir(
      "neto_manual",
      () => aplicarNetoContratoManual(sb, numero, input.aliadoId as number, comisionNeto),
      (r) => (r.ok ? "ok" : "error"),
    );
    if (!neto.ok) {
      elevarEstadoFlujo(estado, "error");
      registrarErrorTecnico("crear_contrato", flujoId, "neto_manual", "error_aplicar_neto", neto.error);
      const rev = await revertirContratoManual(idc, numero, tenant);
      if (rev.ok) {
        return { ok: false, error: `No se pudo registrar el contrato en NETO (${neto.error}), así que no se creó. Revisa los datos e inténtalo de nuevo.` };
      }
      registrarErrorTecnico("crear_contrato", flujoId, "neto_manual", "reversion_fallida", rev.error);
      return {
        ok: false,
        error: `No se pudo registrar el contrato en NETO (${neto.error}) y tampoco se pudo deshacer el contrato ${numero} automáticamente (${rev.error ?? "motivo desconocido"}). Quedó como PVP con la comisión por definir: revísalo antes de volver a intentarlo.`,
      };
    }
  }

  // #97: PVP B2B — comisión del ALIADO (nunca del asesor interno) registrada una sola vez por la RPC 205 (rechaza duplicados y
  // serializa con FOR UPDATE). Si falla se deshace el contrato: nunca queda B2B sin comisión ni a medias.
  if (!planNeto && registraComisionPvp) {
    const com = await registrarComisionReserva(sb, numero, input.aliadoId as number);
    if (!com.ok) {
      elevarEstadoFlujo(estado, "error");
      registrarErrorTecnico("crear_contrato", flujoId, "comision_pvp", "error_comision_pvp", com.error);
      const rev = await revertirContratoManual(idc, numero, tenant);
      return {
        ok: false,
        error: rev.ok
          ? `${com.error} El contrato no se creó; revisa los datos e inténtalo de nuevo.`
          : `${com.error} Tampoco se pudo deshacer el contrato ${numero} (${rev.error ?? "motivo desconocido"}): revísalo antes de usarlo.`,
      };
    }
  }

  // ── Costos y CxP del contrato manual (dinámico/empaquetado) ──────────────
  // Una cuenta por pagar por hotel, por compra aérea y por servicio con costo
  // > 0 y proveedor, en la moneda del contrato, con la retención del catálogo
  // de proveedores.
  // #30 (CXP-1): ya NO es best-effort. Antes se insertaban con el cliente de
  // SESIÓN: para el rol `venta` la RLS de `cuentas_por_pagar` (116) negaba el
  // insert (42501) y el contrato quedaba creado y cobrable SIN sus costos de
  // proveedor ni su IRT. Ahora va por la escritura financiera del sistema
  // (`registrarFinancieroContrato`, migraciones 171/172 — la misma de
  // reservar): intención durable en `contrato_financiero_pendiente`, costos +
  // CxP en UNA transacción que marca `financiero_estado='completo'`, y si
  // falla, el contrato se revierte entero (o, si ni eso se puede, queda
  // 'pendiente': sin abonos y en manos de la reconciliación). Un reintento no
  // duplica: el RPC reemplaza las CxP automáticas sin pagos ni retenciones.
  // El asiento de cada CxP sigue siendo best-effort (convención contable del
  // proyecto; la reconciliación postea los que falten).
  const _tCxp0 = performance.now();
  let _resultadoCxp: ResultadoEtapa = "ok";
  if (!negociado) {
    const cxpRows: { proveedor: string; tipo: string; servicio: string; valor: number }[] = [];
    for (const h of input.hoteles) {
      const costo = Math.max(0, Number(h.costo) || 0);
      if (costo > 0 && h.proveedor?.trim()) cxpRows.push({ proveedor: h.proveedor.trim(), tipo: "hotel", servicio: `Hotel ${h.nombre}`.trim(), valor: costo });
    }
    // Una CxP por COMPRA aérea (no por tramo): el proveedor es quien cobró
    // (aerolínea, consolidador, OTA) y el servicio nombra los tramos que cubre.
    comprasAereas.forEach((c, ci) => {
      const costo = Math.max(0, Number(c.costo) || 0);
      if (costo <= 0 || !c.proveedor?.trim()) return;
      const rutas = input.vuelos
        .filter((v) => v.compraIdx === ci)
        .map((v) => `${v.origenCodigo || "?"}-${v.destinoCodigo || "?"}`)
        .join(" / ");
      const ref = c.referencia?.trim() ? ` · ${c.referencia.trim()}` : "";
      cxpRows.push({
        proveedor: c.proveedor.trim(), tipo: "aereo",
        servicio: `Aéreo ${c.proveedor.trim()}${rutas ? ` (${rutas})` : ""}${ref}`.trim(),
        valor: costo,
      });
    });
    for (const s of servicios) {
      const costo = Math.max(0, Number(s.costo) || 0);
      if (costo > 0 && s.proveedor?.trim()) cxpRows.push({ proveedor: s.proveedor.trim(), tipo: "servicio", servicio: s.descripcion.trim() || s.tipo, valor: costo });
    }
    const fallarFinanciero = (motivo: string, tecnico: unknown) => {
      elevarEstadoFlujo(estado, "error");
      registrarErrorTecnico("crear_contrato", flujoId, "cxp_automaticas", "error_financiero_manual", tecnico);
      registrarEtapa("crear_contrato", flujoId, "cxp_automaticas", Math.round(performance.now() - _tCxp0), "error");
      return { ok: false as const, error: motivo };
    };
    // Retención del catálogo (lectura de sistema: el asesor no necesita leer
    // proveedores para que su contrato quede completo). Si no se puede leer,
    // no se inventa una retención: se revierte el contrato.
    let provMap = new Map<string, { aplica_retencion: boolean | null; pct_retencion: number | null }>();
    if (cxpRows.length) {
      const nombres = [...new Set(cxpRows.map((r) => r.proveedor))];
      const { data: provs, error: provsError } = await createAdminClient(idc).from("proveedores").select("nombre, aplica_retencion, pct_retencion").in("nombre", nombres);
      if (provsError) {
        const rev = await revertirContratoIncompleto({ rpc: (fn, a) => rpcFinancieroManual(idc, fn, a) }, numero, tenant);
        return fallarFinanciero(rev.ok
          ? "No se pudo leer el catálogo de proveedores, así que el contrato no se creó. Inténtalo de nuevo."
          : `No se pudo leer el catálogo de proveedores y tampoco se pudo deshacer el contrato ${numero} (${rev.error ?? "motivo desconocido"}). Quedó sin abonos hasta revisarlo.`, provsError);
      }
      provMap = new Map((provs ?? []).map((p) => [p.nombre as string, p]));
    }
    const hoyCxP = fechaElegidaONegocio(input.fechaEmision);
    const cxp: CxPFinanciera[] = cxpRows.map((r) => {
      const p = provMap.get(r.proveedor);
      return {
        proveedor: r.proveedor,
        tipo_proveedor: r.tipo,
        servicio: r.servicio,
        valor_total: r.valor,
        moneda: monedaContrato,
        fecha_obligacion: hoyCxP,
        aplica_retencion: p?.aplica_retencion ?? false,
        pct_retencion: Number(p?.pct_retencion) || 0,
        observaciones: OBS_CXP_MANUAL,
        servicio_id: null,
      };
    });
    const costos: CostosContrato = {
      costo_hotel: costoHotelManual, costo_aereo: costoAereoManual, costo_asistencia: costoAsistenciaManual,
      costo_receptivo: costoReceptivoManual, otros_costos: otrosCostosManual,
    };
    const fin = await registrarFinancieroContrato(depsFinancieroManual(idc, numero, tenant, hoyCxP), {
      numeroContrato: numero, tenant, costos, cxp, fecha: hoyCxP, contratoUid,
    });
    if (!fin.ok) return fallarFinanciero(fin.error, fin.error);
    if (fin.avisos.length) {
      _resultadoCxp = "parcial";
      registrarErrorTecnico("crear_contrato", flujoId, "cxp_automaticas", "error_asiento_cxp", fin.avisos.join(" | "));
    }
  }
  registrarEtapa("crear_contrato", flujoId, "cxp_automaticas", Math.round(performance.now() - _tCxp0), _resultadoCxp);
  // Un asiento de CxP sin postear no bloquea (el dinero ya quedó escrito),
  // pero eleva el TOTAL a "parcial".
  if (_resultadoCxp !== "ok") elevarEstadoFlujo(estado, "parcial");

  // ── Productos negociados: costos desde el módulo de producto + cupos ──────
  // Se hace con el cliente service-role para que el asesor nunca vea los costos
  // ni necesite permisos sobre sillas. Si no hay llave service-role, se omite.
  const esNegociado =
    input.tipoPaquete === "bloqueo" || input.tipoPaquete === "porcion_terrestre";
  const _tAdmin0 = performance.now();
  let _huboBloqueAdmin = false;
  // Best-effort igual que antes: ningún error de este bloque bloquea la
  // creación del contrato. La diferencia es que la MÉTRICA ya no dice "ok"
  // a ciegas: "parcial" si algún paso individual devolvió `error` sin lanzar
  // excepción (el patrón normal del cliente Supabase), "error" si entró al
  // catch (una excepción real, ej. `createAdminClient(idc)` sin llave configurada).
  let _resultadoAdmin: ResultadoEtapa = "ok";
  // #97: costos realmente copiados al contrato (null = no se copiaron) y el motivo si falló; solo gobiernan el cierre del negociado B2B.
  let costosCopiados: CostosContrato | null = null;
  let falloCopia: string | null = requiereCopiaCostos ? "los costos del paquete no se copiaron" : null;
  if ((esNegociado && input.paqueteId) || (input.tipoPaquete === "bloqueo" && input.bloqueoId)) {
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      _huboBloqueAdmin = true;
      try {
        const admin = createAdminClient(idc);

        // 1) Copiar costos negociados del paquete a la venta (ocultos al asesor)
        if (esNegociado && input.paqueteId) {
          const { data: costos, error: costosError } = await admin
            .from("paquete_costos")
            .select("*")
            .eq("paquete_id", input.paqueteId)
            .maybeSingle();
          if (costosError) {
            falloCopia = "no se pudieron leer los costos del paquete";
            _resultadoAdmin = "parcial";
            registrarErrorTecnico("crear_contrato", flujoId, "negociado_admin", "error_consulta_costos", costosError);
          }
          if (!costos && !costosError) falloCopia = "el paquete no tiene costos negociados configurados";
          if (costos) {
            const { error: updateError } = await admin
              .from("ventas")
              .update({
                costo_hotel: costos.costo_hotel,
                costo_aereo: costos.costo_aereo,
                costo_receptivo: costos.costo_receptivo,
                costo_asistencia: costos.costo_asistencia,
                otros_costos: costos.otros_costos,
              })
              .eq("numero_contrato", numero);
            if (updateError) {
              falloCopia = "no se pudieron guardar los costos en el contrato";
              _resultadoAdmin = "parcial";
              registrarErrorTecnico("crear_contrato", flujoId, "negociado_admin", "error_update_costos", updateError);
            } else {
              falloCopia = null;
              costosCopiados = {
                costo_hotel: Number(costos.costo_hotel) || 0, costo_aereo: Number(costos.costo_aereo) || 0, costo_receptivo: Number(costos.costo_receptivo) || 0,
                costo_asistencia: Number(costos.costo_asistencia) || 0, otros_costos: Number(costos.otros_costos) || 0,
              };
            }
          }
        }

        // El descuento de cupos (sillas del bloqueo negociado) ya NO vive
        // aquí — se movió a la llamada única y BLOQUEANTE a
        // `crear_pasajeros_contrato`, antes de este bloque (best-effort),
        // junto con la creación de pasajeros y su vínculo de responsable
        // (revisión de alto riesgo — B5: un fallo de capacidad no puede
        // quedar como "parcial" con `ok: true`, debe bloquear la creación).
      } catch (e) {
        // No bloquear la creación del contrato si falla el paso
        // administrativo (comportamiento histórico sin cambios) — pero la
        // métrica SÍ debe decir "error", nunca "ok".
        _resultadoAdmin = "error";
        if (requiereCopiaCostos) falloCopia = "error inesperado al copiar los costos del paquete";
        registrarErrorTecnico("crear_contrato", flujoId, "negociado_admin", "excepcion", e);
      }
    }
  }
  if (_huboBloqueAdmin) {
    registrarEtapa("crear_contrato", flujoId, "negociado_admin", Math.round(performance.now() - _tAdmin0), _resultadoAdmin);
    // Best-effort (oculto al asesor): un fallo aquí nunca bloquea el
    // contrato, pero SÍ debe elevar el TOTAL a "parcial" (nunca "ok" a ciegas).
    if (_resultadoAdmin !== "ok") elevarEstadoFlujo(estado, "parcial");
  }

  // #97: cierre del negociado B2B. Solo con los costos YA copiados (o sin paquete que copiar) se marca el financiero completo; si no, el contrato se
  // deshace por completo (comisión, sillas, hijas) y se dice por qué. Nunca queda 'completo' con costos faltantes ni 'pendiente' sin avisar.
  if (negociadoB2B) {
    const deshacer = async (motivo: string): Promise<CrearContratoResult> => {
      elevarEstadoFlujo(estado, "error");
      registrarErrorTecnico("crear_contrato", flujoId, "cierre_negociado", "error_cierre_negociado", motivo);
      const rev = await revertirContratoManual(idc, numero, tenant);
      return {
        ok: false,
        error: rev.ok
          ? `No se pudo crear el contrato B2B negociado: ${motivo}. No se creó nada (sin comisión ni sillas asignadas); inténtalo de nuevo o avisa a administración.`
          : `No se pudo crear el contrato B2B negociado (${motivo}) y tampoco se pudo deshacer el contrato ${numero} (${rev.error ?? "motivo desconocido"}). Quedó pendiente y sin abonos: avisa a administración.`,
      };
    };
    if (falloCopia) return deshacer(falloCopia);
    const fin = await registrarFinancieroContrato(depsFinancieroManual(idc, numero, tenant, fechaElegidaONegocio(input.fechaEmision)), {
      numeroContrato: numero, tenant, costos: costosCopiados ?? {}, cxp: [], fecha: fechaElegidaONegocio(input.fechaEmision),
    });
    if (!fin.ok) return deshacer(`no se pudo cerrar el registro financiero (${fin.error})`);
  }

  revalidatePath("/dashboard/contratos");
  return { ok: true, numero, ...(advertencias.length ? { advertencias } : {}) };
}

export type VentaEditInput = {
  cliente: string;
  clienteDocumento: string;
  clienteTipoDocumento?: string;
  clienteTelefono: string;
  clienteEmail: string;
  clienteDireccion: string;
  destino: string;
  fechaSalida: string;
  fechaRegreso: string;
  plazo: string;
  tipoAsesor: string;
  agenciaNombre: string;
  agenciaAsesor: string;
  freelanceNombre: string;
  asesorNombre: string;
  planNombre: string;
  observaciones: string;
  precioVenta: string;
  pax: string;
};

export async function actualizarVenta(
  numero: string,
  input: VentaEditInput,
  identidad: IdentidadContrato
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!input.cliente.trim()) return { ok: false, error: "El nombre del cliente es obligatorio." };
  const tipoCliente = tipoDocumentoCliente(input.clienteTipoDocumento, input.clienteDocumento);
  if (!tipoCliente.ok) return { ok: false, error: tipoCliente.error };
  const precioVenta = Number(input.precioVenta);
  if (!Number.isFinite(precioVenta) || precioVenta < 0) return { ok: false, error: "El precio de venta debe ser un número ≥ 0." };
  const pax = Math.trunc(Number(input.pax));
  if (!Number.isFinite(pax) || pax < 1) return { ok: false, error: "La cantidad de pasajeros debe ser al menos 1." };
  const id = parseIdentidad(identidad);
  const sb = await createClient(id);
  // #30: un contrato NETO no cambia de modalidad ni de importes después de
  // emitido. Pasarlo a "interno" (B2C) dejaría un precio con la comisión del
  // aliado descontada en una venta directa; mover `precio_venta` lo
  // descuadraría de la comisión ya descontada (congelada en aliados_b2b por la
  // 205): o se cobra de más al aliado o la comisión deja de corresponder. Una
  // corrección de precio en NETO no se hace por este formulario.
  // La lectura va por la vista que todos los roles internos pueden leer (desde
  // la 144 `venta` no lee `ventas`), y la modalidad por la frontera
  // service-role, después de confirmar el acceso.
  const { data: actual, error: actualError } = await sb
    .from("ventas_basica")
    .select("tipo_asesor")
    .eq("numero_contrato", numero)
    .maybeSingle();
  if (actualError) return { ok: false, error: actualError.message };
  if (!actual) return { ok: false, error: "El contrato no existe o no tienes acceso." };
  // Tipo del documento: enviado = se guarda (vacío lo quita); NO enviado = se conserva solo si el número no cambió (un tipo no se hereda a otro número).
  let tipoAGuardar: { cliente_tipo_documento: string | null } | null = null;
  if (input.clienteTipoDocumento !== undefined) tipoAGuardar = { cliente_tipo_documento: tipoCliente.tipo };
  else {
    const { data: previo, error: previoError } = await sb.from("ventas").select("cliente_documento").eq("numero_contrato", numero).maybeSingle();
    if (previoError) return { ok: false, error: previoError.message };
    if ((previo?.cliente_documento ?? null) !== oNull(input.clienteDocumento)) tipoAGuardar = { cliente_tipo_documento: null };
  }
  const netoExigible = await netoTotalExigibleDeContrato(numero);
  if (netoExigible != null) {
    if (oNull(input.tipoAsesor) !== (actual.tipo_asesor ?? null)) {
      return { ok: false, error: "Contrato vendido en NETO: el tipo de venta (agencia/freelance) no se cambia después de emitido." };
    }
    if (Math.abs(precioVenta - netoExigible) > 0.005) {
      return { ok: false, error: "Contrato vendido en NETO: el precio de venta es el total exigible (PVP menos la comisión ya descontada) y no se edita aquí." };
    }
  }
  const { error } = await sb
    .from("ventas")
    .update({
      cliente: input.cliente.trim(),
      cliente_documento: oNull(input.clienteDocumento),
      // Ausente = no se toca (un llamador viejo no borra el tipo guardado); presente pero vacío = se quita.
      ...(tipoAGuardar),
      cliente_telefono: oNull(input.clienteTelefono),
      cliente_email: oNull(input.clienteEmail),
      cliente_direccion: oNull(input.clienteDireccion),
      destino: oNull(input.destino),
      fecha_salida: oNull(input.fechaSalida),
      fecha_regreso: oNull(input.fechaRegreso),
      plazo: oNull(input.plazo),
      tipo_asesor: oNull(input.tipoAsesor),
      agencia_nombre: oNull(input.agenciaNombre),
      agencia_asesor: oNull(input.agenciaAsesor),
      freelance_nombre: oNull(input.freelanceNombre),
      asesor_firma_nombre: oNull(input.asesorNombre),
      plan_nombre: oNull(input.planNombre),
      observaciones: oNull(input.observaciones),
      precio_venta: precioVenta,
      pax,
      updated_at: new Date().toISOString(),
    })
    .eq("numero_contrato", numero);
  if (error) return { ok: false, error: mensajeSiIdentidad(error) ?? error.message };
  revalidatePath(`/dashboard/contratos/${numero}`);
  return { ok: true };
}

// Recalcula TRM promedio (USD) y confirma la venta pendiente si el abonado ya
// alcanza el % mínimo — compartido por registrar/editar un abono (el umbral se
// revisa igual después de cualquiera de las dos operaciones).
// Devuelve un error EXPLÍCITO si la venta debía confirmarse y no se pudo (W7,
// §6.8). La confirmación (venta + sillas) es UNA transacción de la base
// (`confirmar_venta`, migración 197, con la RLS de quien llama): o se aplica
// entera o no cambia nada.
async function recalcularEstadoAbono(sb: Awaited<ReturnType<typeof createClient>>, numeroContrato: string, id: IdentidadContrato): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: venta, error: ventaError } = await sb
    .from("ventas")
    .select("estado, precio_venta, tipo_paquete, moneda, financiero_estado, moneda_cobro, trm_cobro, total_cobro")
    .eq("numero_contrato", numeroContrato)
    .maybeSingle();
  if (ventaError || !venta) return { ok: true };
  // 235 (#90 F): los abonos se llevan en la MONEDA DE COBRO (la de la oferta salvo que se haya elegido otra al contratar).
  const cobro = cobroDeVenta(venta);
  const esUSD = cobro.moneda === "USD";
  const { data: abs } = await sb.from("abonos").select("valor_abono, monto_cop").eq("numero_contrato", numeroContrato);
  const totalAbonado = (abs ?? []).reduce((s, a) => s + (a.valor_abono ?? 0), 0);   // en moneda del contrato
  const totalCop = (abs ?? []).reduce((s, a) => s + (Number(a.monto_cop) || 0), 0); // en pesos

  // TRM efectiva del contrato = promedio ponderado (Σcop / Σmonto-en-moneda).
  if (esUSD && totalAbonado > 0) {
    await sb.from("ventas").update({ trm_contrato: totalCop / totalAbonado }).eq("numero_contrato", numeroContrato);
  }

  // Parte 3 (#75): UNA sola regla del mínimo, decidida por la BASE (NETO aliado = total NETO; condición congelada; % histórico solo sin condiciones). Antes esta función
  // aplicaba su propio 30 % (config_cobros) aparte de la regla que muestran la pantalla y el documento. Misma autorización que confirmar a mano (RPC INVOKER).
  if (venta?.estado === "pendiente" && venta.financiero_estado !== "pendiente") {
    const { data: rc, error: eConf } = await sb.rpc("reintentar_confirmacion_pago", { p_numero: numeroContrato });
    if (eConf) return { ok: false, error: mensajeErrorRpc(eConf).error };
    if ((rc as { confirmada?: boolean } | null)?.confirmada === true) {
      await postearAsientosDeObligaciones(numeroContrato, idsCxpMaterializadas(rc), id);   // 288: asiento de las CxP que la confirmación materializó
      // Respaldo: generar cuentas por pagar desde los costos si aún no existen (contratos históricos).
      await asegurarCuentasPorPagar(numeroContrato, id);
    }
  }
  return { ok: true };
}

// `confirmacion` solo viene con ok=false cuando el contrato ya está cubierto: no se escribió nada y la pantalla
// debe pedir confirmación y reintentar con `confirmarExcedente=true`.
// confirmacionPendiente: el abono QUEDÓ registrado pero la confirmación del contrato falló (288): la pantalla debe decirlo, no permitir registrarlo de nuevo y reintentar con la MISMA operación.
export type ResultadoAbono = { ok: boolean; error?: string; confirmacion?: DatosExcedente; confirmacionPendiente?: boolean };

const UUID_OPERACION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type RegistroAbonoSql =
  | { estado: "registrado"; abono_id: number; asiento_error?: string; confirmacion?: unknown; confirmacion_error?: string }
  | { estado: "ya_registrado"; abono_id: number; asiento_error?: string; confirmacion?: unknown; confirmacion_error?: string }
  | { estado: "requiere_confirmacion"; contrato: string; total: number; pagado: number; nuevo: number; moneda: "COP" | "USD" };

// El registro lo decide UNA RPC de la base (migración 248, `registrar_abono`) con la venta bloqueada: la comprobación
// «contrato ya pagado», la confirmación y el insert no se pueden separar por otra solicitud, y la misma
// `operacionId` (una por intento de formulario) nunca crea dos abonos. Aquí solo se validan datos y se interpreta.
export async function registrarAbono(
  numeroContrato: string,
  valor: number,            // monto PAGADO en COP (en USD se convierte con la TRM)
  formaPago: string,
  referencia: string,
  trmInput: number | undefined,        // TRM del día (obligatoria si el contrato es USD)
  fecha: string | undefined,           // fecha del abono (por defecto hoy; editable para registrar abonos atrasados)
  confirmarExcedente: boolean | undefined, // pago adicional intencional sobre un contrato ya cubierto
  operacionId: string | undefined,     // idempotencia: misma operación = mismo abono (doble pulsación / reintento)
  identidad: IdentidadContrato,        // #75: el contrato que la pantalla abrió (último argumento OBLIGATORIO)
  // #126: moneda en que LLEGÓ el dinero (solo contratos cobrados en USD): USD = dólares recibidos y `valor` es su equivalente contable en pesos a `trmInput`. Opcional y DESPUÉS de la
  // identidad para no cambiar a ningún llamador existente.
  monedaPago?: "COP" | "USD",
  // 354: soporte de pago (del ALIADO) aceptado como evidencia de este abono — se vincula en la MISMA transacción que lo registra.
  // Opcional y al final para no cambiar a ningún llamador existente.
  soporteId?: number,
): Promise<ResultadoAbono> {
  const id = parseIdentidad(identidad);
  const sb = await createClient(id);
  const { data: venta, error: ventaError } = await sb
    .from("ventas")
    .select("estado, precio_venta, tipo_paquete, moneda, tenant, financiero_estado, moneda_cobro, trm_cobro, total_cobro")
    .eq("numero_contrato", numeroContrato)
    .maybeSingle();
  if (ventaError || !venta) return { ok: false, error: ventaError?.message ?? "Contrato no encontrado." };
  // 235 (#90 F): el abono "vale" en la MONEDA DE COBRO del contrato (no en la de la oferta si se cobra en la otra).
  const esUSD = cobroDeVenta(venta).moneda === "USD";
  if (venta?.financiero_estado === "pendiente") {
    return { ok: false, error: "Este contrato todavía tiene pendiente su registro financiero. No se pueden registrar abonos hasta completar la reconciliación." };
  }
  const montoCop = Math.max(0, Number(valor) || 0);
  // #126-A: cada pago de un contrato en USD lleva SU TRM explícita (sin valor por defecto ni la del contrato).
  const trmPago = esUSD ? validarTrmPago(trmInput) : null;
  if (trmPago && !trmPago.ok) return { ok: false, error: trmPago.error };
  const trm = trmPago?.ok ? trmPago.trm : 1;
  if (monedaPago != null && monedaPago !== "COP" && monedaPago !== "USD") return { ok: false, error: "La moneda del pago debe ser COP o USD." };
  if (monedaPago != null && !esUSD) return { ok: false, error: "La moneda del pago solo se registra en contratos cobrados en USD." };
  if (operacionId != null && !UUID_OPERACION.test(operacionId)) return { ok: false, error: "Operación no válida; recarga la página e inténtalo de nuevo." };
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { ok: false, error: "Sesión no válida." };

  // 313 (#126, F3): UNA sola operación atómica registra el abono Y la moneda en que llegó el dinero (nace con la fila; repetir con otra moneda se rechaza). Sin segunda escritura.
  // 354: si se eligió un soporte del aliado como evidencia aceptada, el vínculo se hace en la MISMA transacción (registrar_abono_con_soporte) —
  // si falla el vínculo (otro contrato, ya rechazado, ya aceptado por otro abono), el abono tampoco queda registrado.
  const sId = Number.isInteger(soporteId) && (soporteId as number) > 0 ? (soporteId as number) : null;
  const r = await rpcFinanciero<RegistroAbonoSql>(sId == null ? "registrar_abono_moneda" : "registrar_abono_con_soporte", {
    p_numero: numeroContrato,
    p_tenant: (venta as { tenant?: string }).tenant ?? "mayorista",
    p_actor: user.id,
    p_monto_cop: montoCop,
    p_trm: esUSD ? trm : null,
    p_forma: formaPago || null,
    p_ref: referencia || null,
    p_fecha: fechaElegidaONegocio(fecha),
    p_confirmar: confirmarExcedente === true,
    p_operacion: operacionId ?? null,
    p_moneda_pago: monedaPago ?? null,
    ...(sId == null ? {} : { p_soporte_id: sId }),
  }, id);
  if (!r.ok) return { ok: false, error: mensajeSiIdentidad({ message: r.error, code: r.code }) ?? r.error };

  if (r.data.estado === "requiere_confirmacion") {
    // Pago adicional: la base ya vio el contrato cubierto con los abonos vigentes y NO escribió nada.
    const d = r.data;
    const datos: DatosExcedente = { contrato: numeroVisible(numeroContrato), total: d.total, pagado: d.pagado, nuevo: d.nuevo, moneda: d.moneda };
    return { ok: false, error: mensajeExcedente(datos), confirmacion: datos };
  }
  // «ya_registrado» (reintento de la misma operación) también trae el estado contable real: la base reintentó el asiento.
  const errAsiento = r.data.asiento_error ?? null;
  // 288 (#75): la base decide la confirmación por pago EN LA MISMA transacción que el abono (confirmar + materializar son todo-o-nada; el abono nunca se pierde).
  if (r.data.confirmacion) await postearAsientosDeObligaciones(numeroContrato, idsCxpMaterializadas(r.data.confirmacion), id);
  if (r.data.confirmacion_error) {
    revalidatePath(`/dashboard/contratos/${numeroContrato}`);
    return { ok: false, confirmacionPendiente: true, error: `Abono registrado; confirmación pendiente: ${r.data.confirmacion_error}` };
  }
  const conf = await recalcularEstadoAbono(sb, numeroContrato, id);
  if (!conf.ok) {
    revalidatePath(`/dashboard/contratos/${numeroContrato}`);
    return { ok: false, confirmacionPendiente: true, error: `Abono registrado; confirmación pendiente: ${conf.error}` };
  }
  if (errAsiento) {
    revalidatePath(`/dashboard/contratos/${numeroContrato}`);
    revalidatePath("/dashboard/cartera");
    return { ok: false, error: `El abono quedó registrado, pero su asiento contable no: ${errAsiento}. Vuelve a pulsar Registrar para reintentar el asiento (no duplica el abono) o contabilízalo desde Contabilidad → Facturación.` };
  }
  revalidatePath(`/dashboard/contratos/${numeroContrato}`);
  revalidatePath("/dashboard/cartera");
  revalidatePath("/dashboard/contabilidad/libro-diario");
  revalidatePath("/dashboard/contabilidad/libro-auxiliar");
  return { ok: true };
}

// Corrige un abono ya registrado (valor, fecha, forma de pago o referencia) —
// para cuando el asesor se equivoca al digitar y no quiere crear un segundo
// abono para "cuadrar" el saldo.
export async function actualizarAbono(
  abonoId: number,
  numeroContrato: string,
  input: { valor: number; fecha: string; formaPago: string; referencia: string; trmInput?: number },
  identidad: IdentidadContrato
): Promise<{ ok: boolean; error?: string }> {
  if (!(input.valor > 0)) return { ok: false, error: "El valor debe ser mayor a 0." };
  const id = parseIdentidad(identidad);
  const sb = await createClient(id);
  const { data: venta } = await sb.from("ventas").select("moneda, tenant, precio_venta, moneda_cobro, trm_cobro, total_cobro").eq("numero_contrato", numeroContrato).maybeSingle();
  const esUSD = cobroDeVenta(venta).moneda === "USD";
  const montoCop = Math.max(0, Number(input.valor) || 0);
  const trmPago = esUSD ? validarTrmPago(input.trmInput) : null;
  if (trmPago && !trmPago.ok) return { ok: false, error: trmPago.error };
  const trm = trmPago?.ok ? trmPago.trm : 1;
  const valorAbono = esUSD ? montoCop / trm : montoCop;
  const fechaAbono = fechaElegidaONegocio(input.fecha);
  // #126: un pago recibido en dólares no se «corrige en pesos» (se reescribiría su equivalente y los dólares recibidos): solo fecha, forma y referencia.
  const { data: previo } = await sb.from("abonos").select("moneda_pago, monto_cop, trm").eq("id", abonoId).maybeSingle();
  if (previo?.moneda_pago === "USD" && (Math.abs(Number(previo.monto_cop) - montoCop) > 0.005 || Math.abs(Number(previo.trm) - trm) > 0.00005)) {
    return { ok: false, error: "Este pago se recibió en dólares: su valor y su TRM no se corrigen en pesos. Anúlalo y vuelve a registrarlo." };
  }

  const { error } = await sb.from("abonos").update({
    valor_abono: valorAbono,
    monto_cop: montoCop,
    trm,
    fecha_abono: fechaAbono,
    forma_pago: input.formaPago || null,
    referencia: input.referencia || null,
  }).eq("id", abonoId);
  if (error) return { ok: false, error: mensajeSiIdentidad(error) ?? error.message };

  const errAsiento = await postearAsientoAbono(sb, abonoId, (venta as { tenant?: string } | null)?.tenant ?? undefined, id);
  const conf = await recalcularEstadoAbono(sb, numeroContrato, id);
  if (!conf.ok) {
    revalidatePath(`/dashboard/contratos/${numeroContrato}`);
    return { ok: false, error: `El abono quedó actualizado, pero la venta no se pudo confirmar: ${conf.error}` };
  }
  if (errAsiento) {
    revalidatePath(`/dashboard/contratos/${numeroContrato}`);
    revalidatePath("/dashboard/cartera");
    return { ok: false, error: `El abono quedó actualizado, pero su asiento contable no: ${errAsiento}` };
  }
  revalidatePath(`/dashboard/contratos/${numeroContrato}`);
  revalidatePath("/dashboard/cartera");
  revalidatePath("/dashboard/contabilidad/libro-diario");
  revalidatePath("/dashboard/contabilidad/libro-auxiliar");
  return { ok: true };
}

// Anula un abono (con o sin asiento contable) en UNA transacción de la base (migración 248, RPC `anular_abono`):
// retira el asiento, borra el abono y deja la huella con actor y motivo. Las guardas de la 208 siguen activas.
// Contrato, agencia y rol los revalida la RPC contra `usuarios`; aquí solo se deriva el actor de la sesión.
export async function anularAbono(abonoId: number, numeroContrato: string, motivo: string, identidad: IdentidadContrato): Promise<{ ok: boolean; error?: string }> {
  const id = parseIdentidad(identidad);
  const sb = await createClient(id);
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { ok: false, error: "Sesión no válida." };
  if (!motivo || motivo.trim().length < 3) return { ok: false, error: "Indica el motivo de la anulación (mínimo 3 caracteres)." };
  const { data: venta } = await sb.from("ventas").select("tenant").eq("numero_contrato", numeroContrato).maybeSingle();
  if (!venta) return { ok: false, error: "Contrato no encontrado." };
  const r = await rpcFinanciero<{ estado: string }>("anular_abono", {
    p_abono_id: abonoId, p_numero: numeroContrato, p_tenant: (venta.tenant as string | null) ?? "mayorista", p_actor: user.id, p_motivo: motivo.trim(),
  }, id);
  if (!r.ok) return { ok: false, error: mensajeSiIdentidad({ message: r.error, code: r.code }) ?? r.error };
  // La TRM efectiva (USD) se promedia sobre los abonos que quedan; el resultado de la confirmación no cambia la anulación ya hecha.
  await recalcularEstadoAbono(sb, numeroContrato, id);
  revalidatePath(`/dashboard/contratos/${numeroContrato}`);
  revalidatePath("/dashboard/cartera");
  revalidatePath("/dashboard/contabilidad/libro-diario");
  revalidatePath("/dashboard/contabilidad/libro-auxiliar");
  return { ok: true };
}

// ── Editar servicios adicionales de un contrato PENDIENTE ───────────────────
// Re-liquida los servicios del paquete según los seleccionados, actualiza los
// ítems de servicio, el precio de venta y (admin) el costo receptivo + las
// casillas Tours/Asistencia. Solo aplica a contratos en estado 'pendiente'.
export async function actualizarServiciosContrato(
  numeroContrato: string,
  serviciosIds: number[],
  identidad: IdentidadContrato
): Promise<{ ok: boolean; error?: string }> {
  const id = parseIdentidad(identidad);
  const sb = await createClient(id);
  const { data: venta } = await sb
    .from("ventas")
    .select("estado, pax, precio_venta, paquete_armado_id, fecha_salida, fecha_regreso, comision_estado, moneda")
    .eq("numero_contrato", numeroContrato)
    .maybeSingle();
  if (!venta) return { ok: false, error: "Contrato no encontrado." };
  // #30: en NETO, agregar o quitar servicios movería `precio_venta` a PVP de
  // esos servicios sin ajustar la comisión ya descontada (congelada por la
  // 205): el total exigible dejaría de ser PVP − comisión.
  if (venta.comision_estado === "descontada") {
    return { ok: false, error: "Contrato vendido en NETO: los servicios no se cambian después de emitido (el precio quedaría descuadrado de la comisión descontada)." };
  }
  if (venta.estado !== "pendiente") return { ok: false, error: "Solo se pueden editar servicios en contratos pendientes." };
  if (!venta.paquete_armado_id) return { ok: false, error: "El contrato no está enlazado a un paquete." };
  // Nunca se mezclan monedas: un servicio en otra moneda que la del contrato (la obligación prevista nace en la moneda del contrato) se rechaza antes de calcular o escribir nada.
  if (serviciosIds.length) {
    const { data: monedas, error: monedasErr } = await sb.from("servicios_adicionales").select("id, nombre, moneda").in("id", serviciosIds);
    if (monedasErr) return { ok: false, error: "No se pudo verificar la moneda de los servicios. No se cambió nada. Inténtalo de nuevo." };
    const monedaContrato = String(venta.moneda ?? "COP").toUpperCase();
    const distinto = (monedas ?? []).find((s) => String(s.moneda ?? "COP").toUpperCase() !== monedaContrato);
    if (distinto) return { ok: false, error: `El servicio «${distinto.nombre}» está en ${String(distinto.moneda ?? "COP").toUpperCase()} y este contrato es en ${monedaContrato}: no se mezclan monedas. No se cambió nada.` };
  }

  const pax = Number(venta.pax) || 0;

  // SIN «GENERAL»: cada servicio seleccionado se re-liquida EN VIVO con la MISMA función que la búsqueda y el carrito (`liquidarServicioPuntual`): vigencia de
  // la fecha de salida del contrato, rango de pasajeros de esa vigencia, suplemento por horario si el traslado lo tiene y margen del paquete. Si falta la
  // vigencia, el rango o la hora, se rechaza la edición con un mensaje legible y no se escribe nada.
  const fechaIdaC = venta.fecha_salida as string | null;
  const fechaRegC = venta.fecha_regreso as string | null;
  if (serviciosIds.length && (!fechaIdaC || !fechaRegC)) {
    return { ok: false, error: "El contrato necesita fecha de salida y de regreso para calcular los servicios." };
  }
  // Horas del traslado: llegada = hora de llegada del tramo de ida; salida = hora de salida del tramo de regreso (contrato_vuelos).
  const horasContrato: { llegada?: string; salida?: string } = {};
  if (serviciosIds.length) {
    const { data: tramosC, error: tramosErr } = await sb.from("contrato_vuelos").select("direccion, hora_salida, hora_llegada, orden").eq("numero_contrato", numeroContrato).order("orden");
    if (tramosErr) return { ok: false, error: "No se pudieron consultar los vuelos del contrato. Inténtalo de nuevo." };
    const ida = (tramosC ?? []).find((t) => t.direccion === "ida");
    const regreso = [...(tramosC ?? [])].reverse().find((t) => t.direccion === "regreso");
    const hl = parseHora(ida?.hora_llegada); const hs = parseHora(regreso?.hora_salida);
    if (hl != null) horasContrato.llegada = formatearHora(hl);
    if (hs != null) horasContrato.salida = formatearHora(hs);
  }

  // Nuevos ítems de servicio + total.
  const nuevos: { nombre: string; precio: number }[] = [];
  let nuevoTotal = 0;
  for (const id of serviciosIds) {
    const r = await liquidarServicioPuntual({ paqueteId: venta.paquete_armado_id, servicioId: id, fechaIda: fechaIdaC as string, fechaRegreso: fechaRegC as string, pax, horas: horasContrato });
    if (!r.ok) {
      const pide = r.tipo === "requiere_hora" ? " Captura la hora de llegada/salida en los vuelos del contrato (o en el tramo terrestre) y vuelve a intentar." : "";
      return { ok: false, error: `No se puede calcular el servicio #${id}: ${r.mensaje}${pide} No se cambió nada.` };
    }
    if (r.resultado.total > 0) { nuevos.push({ nombre: r.resultado.nombre, precio: r.resultado.total }); nuevoTotal += r.resultado.total; }
  }

  // ── Costos + reconciliación de CxP — TODO se resuelve ANTES de escribir ──
  // Esta función cambia el conjunto FINANCIERO del contrato (recalcula
  // `costo_receptivo` y el PVP), así que las cuentas por pagar de servicios
  // tienen que moverse con él: si no, el contrato dice una cosa y la
  // contabilidad otra. El emparejamiento es por `cuentas_por_pagar.servicio_id`
  // (migración 170), nunca por nombre.
  //
  // Orden deliberado (fallo cerrado): primero se calcula el objetivo y se
  // valida que el plan sea ejecutable; solo si lo es se escribe algo. Antes,
  // los ítems y el precio se modificaban de una vez y las CxP no se tocaban
  // nunca — el contrato quedaba editado y las obligaciones viejas vivas.
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { ok: false, error: "No se pueden editar los servicios: falta la configuración del servidor para actualizar costos y cuentas por pagar. Contacta a un administrador." };
  }
  const admin = createAdminClient(id);
  const nochesStay = venta.fecha_salida && venta.fecha_regreso ? noches(venta.fecha_salida, venta.fecha_regreso) : 1;

  // Objetivo: costo NETO por servicio seleccionado con la MISMA función que usa la CxP del carrito (`liquidarCostoTour`: vigencia + rango de pasajeros + suplementos
  // por horario, sin «GENERAL») + su proveedor real del catálogo.
  const objetivo: ServicioObjetivo[] = [];
  for (const idSrv of serviciosIds) {
    let liq: Awaited<ReturnType<typeof liquidarCostoTour>>;
    try {
      liq = await liquidarCostoTour(admin, { servicioId: idSrv, paqueteId: venta.paquete_armado_id, pax, fechaIda: fechaIdaC, fechaRegreso: fechaRegC, horas: horasContrato });
    } catch (e) {
      // Fallo cerrado: sin el costo no se puede reconciliar y editar igual dejaría CxP inconsistentes en silencio.
      return { ok: false, error: `No se puede calcular el costo del servicio #${idSrv}: ${e instanceof Error ? e.message : "error desconocido"}. No se cambió nada.` };
    }
    if (!liq) continue; // ya no está en el paquete
    const srv = liq.srv;
    const categoria = normalizarCategoriaServicio(srv?.categoria);
    objetivo.push({
      servicioId: idSrv,
      nombre: srv?.nombre ?? "Servicio",
      costoNeto: Number.isFinite(liq.costoNeto) ? liq.costoNeto : 0,
      tipoProveedor: tipoProveedorCxpServicio(categoria),
      proveedor: srv?.proveedores?.nombre ?? null,
      aplicaRetencion: srv?.proveedores?.aplica_retencion ?? false,
      pctRetencion: Number(srv?.proveedores?.pct_retencion) || 0,
    });
  }

  // CxP de servicios ya existentes (solo las que declaran su `servicio_id`:
  // hotel/aéreo/manuales/legado quedan intactas) + si ya tienen dinero movido.
  // #63: un contrato nacido de una oferta en COP con TRM tiene sus obligaciones con el equivalente en COP congelado a la TRM
  // de la reserva (`valor_cop_63`). Recalcular servicios aquí movería el precio y los costos con netos/monedas que no son
  // los de ese snapshot y dejaría el equivalente congelado distinto de la obligación: se rechaza (anular y volver a reservar).
  const { data: venta63, error: venta63Err } = await admin
    .from("ventas")
    .select("aceptacion_63_id")
    .eq("numero_contrato", numeroContrato)
    .maybeSingle();
  if (venta63Err) return { ok: false, error: "No se pudo verificar el contrato. Inténtalo de nuevo." };
  if (venta63?.aceptacion_63_id != null) {
    return { ok: false, error: "Este contrato nació de una oferta con conversión por TRM: sus servicios no se editan después de reservar (las obligaciones con proveedores quedaron congeladas a la TRM de la reserva). Anula y vuelve a reservar." };
  }
  const { data: cxpFilas, error: cxpErr } = await admin
    .from("cuentas_por_pagar")
    .select("id, servicio_id, valor_total, servicio, tipo_proveedor")
    .eq("numero_contrato", numeroContrato)
    .not("servicio_id", "is", null);
  if (cxpErr) return { ok: false, error: "No se pudieron consultar las cuentas por pagar del contrato. Inténtalo de nuevo." };
  const idsCxp = (cxpFilas ?? []).map((r) => r.id);
  const conMovimiento = new Set<number>();
  if (idsCxp.length) {
    const [{ data: pagos, error: pagosErr }, { data: rets, error: retsErr }] = await Promise.all([
      admin.from("cxp_pagos").select("cuenta_por_pagar_id").in("cuenta_por_pagar_id", idsCxp),
      admin.from("retenciones_cxp").select("cuenta_por_pagar_id").in("cuenta_por_pagar_id", idsCxp),
    ]);
    if (pagosErr || retsErr) return { ok: false, error: "No se pudieron verificar los pagos de las cuentas por pagar. Inténtalo de nuevo." };
    for (const r of pagos ?? []) conMovimiento.add(r.cuenta_por_pagar_id);
    for (const r of rets ?? []) conMovimiento.add(r.cuenta_por_pagar_id);
  }
  // 288 (#75): este contrato está PENDIENTE → sus obligaciones nuevas viven como PREVISTAS (no son CxP exigibles). Entran al mismo plan con id NEGATIVO
  // (-id de la prevista) para distinguirlas de las CxP reales de contratos pendientes anteriores a la 288 (que se reconcilian como siempre, sin tocar históricos).
  const { data: prevFilas, error: prevErr } = await admin
    .from("contrato_obligaciones_previstas")
    .select("id, payload")
    .eq("numero_contrato", numeroContrato).eq("clase", "cxp").is("materializada_en", null);
  // B95-2: sin poder leer las obligaciones previstas no se sabe qué hay que conservar: fallo cerrado antes de tocar nada.
  if (prevErr) return { ok: false, error: "No se pudieron consultar las obligaciones previstas del contrato. No se cambió nada. Inténtalo de nuevo." };
  const prevComoCxp = (prevFilas ?? [])
    .map((p) => ({ id: -p.id, payload: (p.payload ?? {}) as { servicio_id?: number | string | null; valor_total?: number | string | null; servicio?: string | null; tipo_proveedor?: string | null } }))
    .filter((p) => p.payload.servicio_id != null)
    .map((p) => ({ id: p.id, servicio_id: Number(p.payload.servicio_id), valor_total: Number(p.payload.valor_total) || 0, tieneMovimientos: false, servicio: p.payload.servicio ?? null, tipo_proveedor: p.payload.tipo_proveedor ?? null }));
  // #51: los servicios INCLUIDOS del paquete NO son parte de la selección editable (el editor solo lista y guarda los opcionales). La reserva dejó su obligación (prevista o CxP con su
  // `servicio_id`) y su costo en las columnas; si entraran al plan como «existentes que no están en el objetivo» se ELIMINARÍAN sus obligaciones y, al reescribir las columnas de costo solo
  // con los opcionales, el contrato perdería su costo (margen inflado). Quedan fuera del plan y sus costos se conservan abajo.
  const { data: catRows, error: catErr } = await admin
    .from("armado_servicios")
    .select("servicio_id, incluido, servicios_adicionales(nombre, categoria)")
    .eq("paquete_id", venta.paquete_armado_id);
  // B95-2: si el catálogo no se pudo leer NO se supone «ningún servicio incluido» (borraría obligaciones y costos incluidos): fallo cerrado antes de cualquier escritura.
  if (catErr) return { ok: false, error: "No se pudo consultar el paquete del contrato. No se cambió nada. Inténtalo de nuevo." };
  // Las líneas «Servicio · …» del contrato son la prueba propia de qué servicios fueron opcionales elegidos (el catálogo se puede editar después de reservar).
  const { data: oldItems, error: oldItemsErr } = await sb
    .from("contrato_items")
    .select("id, descripcion, adultos, ninos, tarifa_adulto, tarifa_nino")
    .eq("numero_contrato", numeroContrato);
  if (oldItemsErr) return { ok: false, error: "No se pudieron consultar las líneas del contrato. No se cambió nada. Inténtalo de nuevo." };
  const catPorServicio = new Map<number, { nombre: string | null; categoria: string | null }>();
  for (const r of catRows ?? []) {
    const srv = r.servicios_adicionales as unknown as { nombre: string | null; categoria: string | null } | null;
    catPorServicio.set(r.servicio_id, { nombre: srv?.nombre ?? null, categoria: srv?.categoria ?? null });
  }
  const incluidosIds = new Set<number>((catRows ?? []).filter((r) => r.incluido).map((r) => r.servicio_id));
  const existentesCxp = [
    ...(cxpFilas ?? []).map((r) => ({ id: r.id, servicio_id: r.servicio_id, valor_total: r.valor_total, tieneMovimientos: conMovimiento.has(r.id), servicio: r.servicio ?? null, tipo_proveedor: r.tipo_proveedor ?? null })),
    ...prevComoCxp,
  ];
  const clasif = clasificarObligacionesServicio({
    existentes: existentesCxp, incluidosCatalogo: incluidosIds, objetivoIds: new Set(objetivo.map((o) => o.servicioId)),
    descripcionesItems: (oldItems ?? []).map((it) => it.descripcion),
    catalogoNombres: new Map([...catPorServicio].map(([id, c]) => [id, c.nombre])),
  });
  // R2-2: elegir como opcional un servicio que ya tiene una obligación conservada (incluido en la reserva y reclasificado o quitado del paquete después) duplicaría esa obligación y su cobro.
  // No se resuelve en silencio ni se reescribe el costo histórico: se rechaza la edición completa antes de escribir nada.
  if (clasif.conflictos.length) {
    const nombres = [...new Set(clasif.conflictos.map((c) => c.servicio ?? "Servicio"))].join(", ");
    return { ok: false, error: `No se puede agregar como opcional «${nombres}»: este contrato ya tiene una obligación con ese servicio (quedó incluido al reservar). Se conserva tal cual para no duplicar ni perder ese costo. No se cambió nada.` };
  }
  const plan = planReconciliacionCxpServicios(clasif.editables, objetivo);
  // Costo de lo CONSERVADO (por columna del tipo de proveedor guardado en su propia obligación, no del catálogo vivo): se suma al de los opcionales al reescribir `costo_receptivo`/`costo_asistencia`.
  const costosIncluidos = clasif.conservadas.map((e) => ({ tipoCxp: e.tipo_proveedor ?? tipoProveedorCxpServicio(normalizarCategoriaServicio(catPorServicio.get(Number(e.servicio_id))?.categoria)), costo: Number(e.valor_total) || 0 }));
  // Fallo cerrado ANTES de tocar nada: quitar un servicio cuya cuenta ya
  // tiene pagos/retenciones exigiría borrar dinero ya movido. Se rechaza la
  // edición completa con un mensaje accionable, en vez de dejar el contrato
  // y la contabilidad diciendo cosas distintas.
  if (plan.bloqueados.length) {
    return {
      ok: false,
      error: `No se puede quitar/ajustar ${plan.bloqueados.length === 1 ? "un servicio que ya tiene" : "servicios que ya tienen"} pagos o retenciones registrados en su cuenta por pagar. Anula primero esos movimientos en la pestaña Proveedores.`,
    };
  }

  // Quitar ítems de servicio actuales (y su total) para recalcular el precio.
  let oldTotal = 0;
  const oldServiceIds: number[] = [];
  for (const it of oldItems ?? []) {
    if (it.descripcion?.startsWith("Servicio · ")) {
      oldTotal += it.adultos * it.tarifa_adulto + it.ninos * it.tarifa_nino;
      oldServiceIds.push(it.id);
    }
  }
  // 288 (#75): NADA se escribe hasta tenerlo todo calculado; la aplicación (ítems + precio + costos/resumen + obligaciones) es UNA transacción
  // (`pendiente_aplicar_servicios`): o queda todo consistente o se rechaza todo junto.
  const itemsNuevos = nuevos.map((s, i) => ({ descripcion: `Servicio · ${s.nombre}`, adultos: 1, ninos: 0, tarifa_adulto: s.precio, tarifa_nino: 0, orden: 100 + i }));
  const nuevoPrecio = Math.max(0, (Number(venta.precio_venta) || 0) - oldTotal + nuevoTotal);

  // ── Aplicar: costos, resumen y CxP reconciliadas ────────────────────────
  // El plan ya se validó arriba (nada bloqueado), así que acá solo se
  // ejecuta. Los servicios INCLUIDOS del paquete entran al resumen aunque no
  // sean parte de la selección editable: editar los opcionales nunca debe
  // "apagar" en el documento una asistencia/tour que sigue incluida.
  const efectivos: { servicioId: number; nombre: string; categoria: string | null; incluido: boolean }[] =
    objetivo.map((o) => ({ servicioId: o.servicioId, nombre: o.nombre, categoria: null, incluido: false }));
  // La categoría real de los opcionales ya se resolvió al armar `objetivo`
  // (tipoProveedor), pero el resumen necesita la categoría del catálogo tal
  // cual — se vuelve a leer junto con los incluidos en una sola consulta.
  for (const r of catRows ?? []) {
    const srv = r.servicios_adicionales as unknown as { nombre: string | null; categoria: string | null } | null;
    if (r.incluido) {
      efectivos.push({ servicioId: r.servicio_id, nombre: srv?.nombre ?? "Servicio", categoria: srv?.categoria ?? null, incluido: true });
    }
  }
  for (const c of clasif.conservadas) {
    if (c.servicio_id == null || efectivos.some((e) => e.servicioId === Number(c.servicio_id))) continue;
    efectivos.push({ servicioId: Number(c.servicio_id), nombre: c.servicio ?? "Servicio", categoria: categoriaDesdeTipoProveedor(c.tipo_proveedor), incluido: true });
  }
  for (const e of efectivos) {
    if (e.categoria == null && !e.incluido) e.categoria = catPorServicio.get(e.servicioId)?.categoria ?? null;
  }
  const resumen = resumirServiciosContrato(
    efectivos.map((e) => ({
      servicioId: e.servicioId, nombre: e.nombre, categoria: normalizarCategoriaServicio(e.categoria),
      incluido: e.incluido, costoNeto: 0, proveedorId: null,
    }))
  );

  // CxP: insertar las nuevas, ajustar el valor de las que siguen y eliminar
  // las de servicios quitados (ninguna con movimientos — ya se bloqueó
  // arriba). Cada cambio arrastra su asiento contable, con los mismos
  // helpers que usa el resto del módulo (`cxp:{id}` como referencia).
  const { data: ventaTenant } = await admin.from("ventas").select("tenant, moneda, plazo, fecha_salida").eq("numero_contrato", numeroContrato).maybeSingle();
  const tenantCxp = (ventaTenant?.tenant as string | null) ?? "mayorista";
  const hoyCxp = fechaNegocio();
  const OBS_EDIT = "Generado automáticamente al editar los servicios del contrato";

  // 288 (#75): lo PREVISTO (ids negativos) y los servicios nuevos son obligaciones previstas — no CxP exigibles hasta confirmar; las CxP reales (ids positivos)
  // solo existen en pendientes anteriores a la 288 y se ajustan en la MISMA transacción. Todo junto con los ítems, el precio y el resumen.
  const eliminarPrev = plan.eliminar.filter((d) => d.id < 0).map((d) => -d.id);
  const actualizarPrev = plan.actualizar.filter((u) => u.id < 0).map((u) => ({ id: -u.id, valor_total: u.valor, servicio: u.nombre, tipo_proveedor: u.tipoProveedor, proveedor: u.proveedor }));
  const insertarPrev = plan.insertar.map((o) => ({
    servicio_id: o.servicioId, proveedor: o.proveedor, tipo_proveedor: o.tipoProveedor, servicio: o.nombre,
    valor_total: Math.max(0, o.costoNeto), fecha_obligacion: hoyCxp,
    fecha_vencimiento: (ventaTenant?.plazo as string | null) ?? (ventaTenant?.fecha_salida as string | null) ?? null,
    aplica_retencion: o.aplicaRetencion, pct_retencion: o.pctRetencion, observaciones: OBS_EDIT,
  }));
  const eliminarCxp = plan.eliminar.filter((d) => d.id > 0);
  const actualizarCxp = plan.actualizar.filter((u) => u.id > 0);
  const { data: aplicado, error: errAplicar } = await admin.rpc("pendiente_aplicar_servicios", {
    p_numero: numeroContrato,
    p_items_borrar: oldServiceIds,
    p_items_nuevos: itemsNuevos as unknown as Json,
    // Cada costo de servicio en la columna de su CxP (asistencia → costo_asistencia). Las dos columnas se escriben siempre: el conjunto editado es completo.
    p_ventas: { precio_venta: nuevoPrecio, ...costosServicioPorColumna([...objetivo.map((o) => ({ tipoCxp: o.tipoProveedor, costo: o.costoNeto })), ...costosIncluidos]), tours_traslados: resumen.toursTraslados, asistencia_medica: resumen.asistenciaMedica } as unknown as Json,
    p_prev_eliminar: eliminarPrev,
    p_prev_actualizar: actualizarPrev as unknown as Json,
    p_prev_insertar: insertarPrev as unknown as Json,
    p_cxp_eliminar: eliminarCxp.map((d) => d.id),
    p_cxp_actualizar: actualizarCxp.map((u) => ({ id: u.id, valor_total: u.valor, servicio: u.nombre, tipo_proveedor: u.tipoProveedor, proveedor: u.proveedor })) as unknown as Json,
  });
  if (errAplicar || (aplicado as { aplicado?: boolean } | null)?.aplicado !== true) {
    return { ok: false, error: "No se pudieron actualizar los servicios del contrato: no se guardó ningún cambio. Inténtalo de nuevo." };
  }
  // Asientos de las CxP REALES de pendientes anteriores a la 288 (fuera de la transacción: best-effort e idempotente por `cxp:{id}`; el reconciliador repone fallos).
  for (const del of eliminarCxp) await eliminarAsientoCxP(del.id);
  for (const upd of actualizarCxp) {
    await postearAsientoCxP({
      cuentaId: upd.id, numeroContrato, tipoProveedor: upd.tipoProveedor, proveedor: upd.proveedor,
      servicio: upd.nombre, valorTotal: upd.valor, fecha: hoyCxp, tenant: tenantCxp,
    });
  }

  revalidatePath("/dashboard/pagos");
  revalidatePath("/dashboard/contabilidad/libro-diario");
  revalidatePath("/dashboard/contabilidad/libro-auxiliar");

  revalidatePath(`/dashboard/contratos/${numeroContrato}`);
  return { ok: true };
}

// #30 (entrega B): vista previa del NETO de un contrato manual B2B — el mismo
// plan que `crearContrato` vuelve a calcular antes de numerar (y la base al
// aplicarlo). Solo lectura: % del aliado (o el parámetro de su tipo) con la
// sesión de quien arma el contrato; no escribe nada.
// Misma puerta que `crearContrato` (sesión real, usuario activo y rol con
// escritura sobre `ventas`): el plan revela el % y la comisión del aliado, y
// una sesión cualquiera (control_vuelo, por ejemplo, que sí lee `aliados`) no
// debe obtenerlos por aquí. Prueba: pruebas/contratoManualNeto206.pg.ts (P3).
// identidad:n/a — solo lectura (vista previa): no escribe ninguna tabla del contrato
export async function previsualizarNetoContrato(input: {
  tipoVenta: string;
  aliadoId: number | null;
  precioVenta: number;
  impuesto: number;
}): Promise<{ ok: true; plan: PlanNetoManual } | { ok: false; error: string }> {
  const ctx = await contextoCrearContrato("previsualizar_neto", generarFlujoId());
  if (!ctx.ok) return { ok: false, error: ctx.error };
  return planNetoContratoManual(ctx.sb, {
    tipoVenta: input.tipoVenta,
    aliadoId: input.aliadoId,
    precioVenta: Number(input.precioVenta) || 0,
    impuesto: Number(input.impuesto) || 0,
  });
}
