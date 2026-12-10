// ─────────────────────────────────────────────────────────────────────────
// Cotización EN VIVO de hoteles por fechas (porción/dinámico) — solo lectura.
// Extraído de app/(dashboard)/dashboard/reservar/actions.ts (paso 1 de la
// separación de ese archivo): liquidarHotelPaquete, cotizarPorFechas y
// buscarHoteles no insertan/actualizan nada, solo consultan y calculan.
// Requiere service-role porque `tarifa_hotel` es interno.
// ─────────────────────────────────────────────────────────────────────────

import { createAdminClient } from "@/lib/supabase/admin";
import { fechaNegocio } from "@/lib/fechaNegocio";
import { descuentoMostrado, type DescuentoMostrado } from "@/lib/calc/precedenciaPromociones";
import { promocionMostrada, type PromocionMostrada } from "@/lib/calc/promoMostrada";
import { soloAutorizadas } from "@/lib/reservar/reglasDescuentoHotel";
import {
  noches,
  temporadaParaFecha,
  toTemporadaRango,
} from "@/lib/calc/paquetes";
import { defaultAcomConfig, type AcomRoom, type AcomConfig } from "@/lib/acomodaciones";
import { aplicarNetaSolicitud, tarifaSinteticaPorTipo, type NetaSolicitud, type VueloSolicitud } from "@/lib/reservar/solicitudHotel";
import { modalidadDelVinculo } from "@/lib/reservar/solicitudHotelServidor";
import {
  validarCantidadMenores,
  validarEdadesMenores,
  validarHabitacionesConsultadas,
  validarNumHabitacionesConsulta,
  validarAdultosDeclarados,
  validarDestinoConsulta,
  validarPaxTotalConsulta,
  validarPaxServicioConsulta,
  validarRangoFechasConsulta,
  validarEntradaCotizarPorFechas,
  MAX_HABITACIONES_CONSULTA,
  type ClasificacionMenores,
} from "@/lib/reservar/edadesMenores";
import { validarOcupacionGlobal, type LineaDesglose } from "./asignacionHabitacionesBusqueda.ts";
import { evaluarComposicionHotel, type ComboEvaluado, type ResultadoComposicion } from "./composicionHotelBusqueda.ts";
import { ejecutarConsultaPaginada } from "@/lib/tarifario/paginacion";
import { desgloseNocheAdicional } from "./ninoGratisDesglose.ts";
import {
  construirContextoServicios, calcularResultadoServicio, resolverLiquidacionServicioPuntual,
  respuestaPublicaServicioPuntual, formatearLogLiquidacionServicioPuntual, fallaErrorConsulta,
  separarFranjas,
  type DatosServicioPar, type ResultadoServicio, type RespuestaPublicaServicioPuntual, type FilaTemporadaConFranjas,
} from "@/lib/reservar/liquidacionServicio";
import { validarHorasTramos, type HorasTramos } from "@/lib/calc/trasladoFranjas";
import { ALCANCE_BUSQUEDA_POR_DEFECTO, parseAlcanceVenta, type AlcanceVenta } from "@/lib/calc/servicioAlcance";
import { leerAlcanceDeServicios } from "@/lib/servicios/alcanceContexto";
import { combinarHoras, horasAcreditadasDelRecorrido } from "@/lib/reservar/horasRecorrido";
import { cargarVigenciasServicios, leerTemporadasServicio } from "@/lib/reservar/temporadasServicio";
import { SELECT_PROMO_VIGENCIA } from "@/lib/calc/promocionesGrupo";
import {
  evaluarHotelPorFechas, addDiasISO, generarSugerenciasFechas, consolidarSugerenciasGlobales, condicionHotelFechas,
  type ComboCotizado, type DatosHotelPaquete, type FilaTemporadaHotelRaw, type FilaTarifaHotelRaw,
  type FilaBlackoutHotelRaw, type SugerenciaFecha, type ComposicionSugerencia, type CondicionHotelFechas,
} from "@/lib/reservar/liquidacionHotel";
import { mensajeEdadesHotel, type FilaTarifaHotelEdadCruda, type ReglaEdadGeneralParcial } from "@/lib/calc/reglaEdadTarifa";

export type { ComboCotizado, SugerenciaFecha };

// Mensajes públicos FIJOS para fallos técnicos al cargar un hotel/paquete
// (ronda "fechas sugeridas") — nunca `error.message` de Supabase, nunca
// nombres de tabla/columna/policy, nunca "falta service-role". El detalle
// técnico real se registra SOLO server-side (console.error), con la etapa
// que falló — ver `cargarDatosHotelPaquete` más abajo.
const MENSAJE_HOTEL_ERROR_TECNICO = "No pudimos cotizar este hotel en este momento. Intenta nuevamente.";
const MENSAJE_HOTEL_SIN_TARIFA = "Para las fechas elegidas no encontramos una tarifa.";
const MENSAJE_PRECEDENCIA_SIN_RESOLVER = "Para las fechas elegidas el hotel tiene una promoción pendiente de configurar con sus descuentos por anticipación o larga estadía. Consulta con el área de producto.";
const MENSAJE_BUSQUEDA_HOTELES_NO_DISPONIBLE = "Búsqueda no disponible en este momento. Intenta nuevamente.";

type ResultadoCargaHotelPaquete =
  | { ok: true; datos: DatosHotelPaquete }
  | { ok: false; motivo: "paquete_no_encontrado" }
  | { ok: false; motivo: "hotel_no_asociado" }
  | { ok: false; motivo: "error_consulta"; etapa: string; detalleInterno: string };

// ── Carga EN VIVO (una sola vez por hotel/paquete, sin importar cuántas
// fechas se evalúen después) de todo lo que necesita `evaluarHotelPorFechas`
// (lib/reservar/liquidacionHotel.ts, módulo PURO — no toca Supabase). Cada
// una de las 6 consultas revisa su propio `error`: un fallo técnico real
// (RLS, tabla renombrada, columna eliminada) NUNCA debe verse igual que "no
// hay tarifa para esas fechas" — antes de esta ronda sí ocurría, porque el
// código seguía con `?? []`/`undefined` sin mirar el error de ninguna de
// estas consultas.
//
// Ronda 3, defecto real corregido (combinación paquete+hotel manipulable):
// si `armado_hoteles` NO tiene fila para este (paquete_id, hotel_id), esta
// función ANTES seguía adelante con `armadoHotel: null`, que
// `evaluarHotelPorFechas` interpreta como "sin filtro de categoría/régimen,
// moneda COP" — es decir, cotizaba usando el margen/impuesto/destino/
// servicios incluidos del PAQUETE junto con las tarifas/temporadas del
// HOTEL, aunque ese hotel nunca hubiera sido asociado a ese paquete. Se
// auditaron los 3 llamadores (`liquidarHotelPaquete`/`cotizarPorFechas`/
// `buscarHoteles`) y el checkout (`computo.ts` vía `liquidarHotelPaquete`,
// con `paqueteId`/`hotelId` que llegan del carrito público solo validados
// por TIPO, nunca por existencia del vínculo): ninguno re-valida el vínculo
// `armado_hoteles` de forma independiente, así que el candado tiene que
// vivir acá, en el ÚNICO punto que consulta esa tabla. No existe ningún
// flujo de negocio documentado que dependa de cotizar un hotel sin esa
// fila — el único caso real donde `hsel` puede faltar es un `tarifario_
// resultado` desactualizado (un hotel se desmarcó de un paquete sin
// regenerar el tarifario), que es justamente el caso en el que NO se debe
// seguir cotizando con datos mezclados. Ahora falla cerrado con un motivo
// ESTRUCTURADO (`hotel_no_asociado`, nunca un mensaje de texto) para que
// cada llamador decida su propio mensaje comercial/log sin tener que
// adivinar la causa.
async function cargarDatosHotelPaquete(
  admin: ReturnType<typeof createAdminClient>,
  paqueteId: number,
  hotelId: number
): Promise<ResultadoCargaHotelPaquete> {
  const { data: pq, error: pqErr } = await admin
    .from("armado_paquetes")
    .select("pct_mk, pvp_infante_fijo, impuesto_fijo, destino_id, destinos(nombre), fecha_viaje_inicio, fecha_viaje_fin")
    .eq("id", paqueteId)
    .maybeSingle();
  if (pqErr) return { ok: false, motivo: "error_consulta", etapa: "armado_paquetes", detalleInterno: pqErr.message };
  if (!pq) return { ok: false, motivo: "paquete_no_encontrado" };

  const [
    { data: hsel, error: hselErr },
    { data: temps, error: tempsErr },
    { data: tarifas, error: tarifasErr },
    { data: servSel, error: servSelErr },
    { data: blackouts, error: blackoutsErr },
    { data: reglasDesc, error: reglasDescErr },
  ] = await Promise.all([
    admin.from("armado_hoteles").select("categorias, regimenes, hoteles(nombre, moneda, adults_only, hotel_acomodaciones(acomodacion, pax_tarifa))").eq("paquete_id", paqueteId).eq("hotel_id", hotelId).maybeSingle(),
    admin.from("hotel_temporadas").select(`id, nombre, fecha_inicio, fecha_fin, prioridad, compra_inicio, compra_fin, tipo, descuento_valor, rangos, blackouts, min_noches, regimen_restringido, dias_semana, condicion_pago_tipo, condicion_pago_pct_inicial, condicion_pago_dias_saldo, hotel_temporada_grupos(id, dias, activo), ${SELECT_PROMO_VIGENCIA}`).eq("hotel_id", hotelId).order("orden").order("id"),
    admin.from("tarifa_hotel").select("*").eq("hotel_id", hotelId),
    admin.from("armado_servicios").select("incluido, servicio_id, modo, servicios_adicionales(nombre, categoria, precio_persona, precio_infante, liquidacion, proveedor_id)").eq("paquete_id", paqueteId),
    admin.from("hotel_blackouts").select("fecha_inicio, fecha_fin, total, acomodaciones, categorias").eq("hotel_id", hotelId),
    admin.from("hotel_reglas_descuento").select("tipo, umbral, pct, activa, autorizada").eq("hotel_id", hotelId).eq("activa", true),
  ]);
  if (hselErr) return { ok: false, motivo: "error_consulta", etapa: "armado_hoteles", detalleInterno: hselErr.message };
  if (!hsel) return { ok: false, motivo: "hotel_no_asociado" };
  if (tempsErr) return { ok: false, motivo: "error_consulta", etapa: "hotel_temporadas", detalleInterno: tempsErr.message };
  if (tarifasErr) return { ok: false, motivo: "error_consulta", etapa: "tarifa_hotel", detalleInterno: tarifasErr.message };
  if (servSelErr) return { ok: false, motivo: "error_consulta", etapa: "armado_servicios", detalleInterno: servSelErr.message };
  if (blackoutsErr) return { ok: false, motivo: "error_consulta", etapa: "hotel_blackouts", detalleInterno: blackoutsErr.message };


  if (reglasDescErr) return { ok: false, motivo: "error_consulta", etapa: "hotel_reglas_descuento", detalleInterno: reglasDescErr.message };
  const hotelMeta = hsel.hoteles as unknown as { nombre: string; moneda?: string | null; adults_only?: boolean | null; hotel_acomodaciones?: { acomodacion: string; pax_tarifa: number | null }[] | null } | null;
  const destinoNombre = (pq.destinos as unknown as { nombre: string } | null)?.nombre ?? null;

  const datos: DatosHotelPaquete = {
    paquete: {
      pct_mk: pq.pct_mk, pvp_infante_fijo: pq.pvp_infante_fijo == null ? null : Number(pq.pvp_infante_fijo), impuesto_fijo: pq.impuesto_fijo, destino_nombre: destinoNombre,
      fecha_viaje_inicio: pq.fecha_viaje_inicio, fecha_viaje_fin: pq.fecha_viaje_fin,
    },
    armadoHotel: {
      categorias: (hsel.categorias as string[] | null) ?? null,
      regimenes: (hsel.regimenes as string[] | null) ?? null,
      hotel_nombre: hotelMeta?.nombre ?? null,
      hotel_moneda: hotelMeta?.moneda ?? null,
      hotel_adults_only: hotelMeta?.adults_only ?? null,
      // #43/#60 entrega 4: ocupantes tarifados por habitación (configuración del hotel), en la MISMA lectura.
      hotel_pax_tarifa: Object.fromEntries((hotelMeta?.hotel_acomodaciones ?? []).filter((a) => a.pax_tarifa != null).map((a) => [a.acomodacion, Number(a.pax_tarifa)])),
    },
    temporadas: (temps ?? []) as FilaTemporadaHotelRaw[],
    tarifas: (tarifas ?? []) as FilaTarifaHotelRaw[],
    serviciosIncluidos: (servSel ?? []).map((s) => {
      const srv = s.servicios_adicionales as unknown as { nombre: string | null; categoria: string | null; precio_persona: number | null; precio_infante: number | null; liquidacion: string | null; proveedor_id: number | null } | null;
      return {
        incluido: !!s.incluido,
        precio_persona: srv?.precio_persona ?? null,
        precio_infante: srv?.precio_infante ?? null,
        liquidacion: srv?.liquidacion ?? null,
        servicio_id: s.servicio_id,
        modo: (s.modo as string | null) ?? null,
        nombre: srv?.nombre ?? null,
        categoria: srv?.categoria ?? null,
        proveedor_id: srv?.proveedor_id ?? null,
        // Se llenan abajo, en una sola consulta para todos los servicios.
        rangos_grupo: [] as { pax_desde: number; pax_hasta: number; precio: number }[],
      };
    }),
    blackouts: (blackouts ?? []) as FilaBlackoutHotelRaw[],
    reglasDescuento: soloAutorizadas(reglasDesc),
    fechaReserva: fechaNegocio(), // fecha autoritativa del servidor (Bogotá); el cliente nunca la envía
  };

  // Vigencias de los servicios INCLUIDOS (un traslado sin vigencia para la fecha usa su tarifa base, incluidoEnEstadia): el precio horneado y los rangos por grupo se resuelven por la fecha de ida en
  // `evaluarHotelPorFechas`. Falla CERRADO si la lectura falla: publicar el precio sin ellas sería mostrar un valor y cobrar otro.
  const incluidos = datos.serviciosIncluidos.filter((x) => x.incluido);
  if (incluidos.length) {
    const rv = await cargarVigenciasServicios(admin, incluidos.map((x) => ({ id: x.servicio_id, nombre: x.nombre ?? `#${x.servicio_id}` })));
    if (!rv.ok) return { ok: false, motivo: "error_consulta", etapa: "servicio_temporadas", detalleInterno: rv.error };
    for (const x of datos.serviciosIncluidos) x.vigencias = rv.porServicio.get(x.servicio_id);
  }
  return { ok: true, datos };
}

// ── Liquidación EN VIVO de un hotel para fechas elegidas (motor por fechas) ──
// Reutiliza el mismo motor del generador de tarifario, pero para las noches que
// el asesor elige en Reservar (porción/dinámico). Devuelve SOLO PVP por
// categoría/régimen/acomodación (los costos netos no se exponen al cliente;
// sí se devuelven aquí como `netos`, autoritativos, para uso interno del
// cómputo de la reserva).
//
// Envoltorio delgado (ronda "fechas sugeridas"): la carga (I/O, con revisión
// de error por consulta) vive en `cargarDatosHotelPaquete`; el cálculo
// (idéntico al de siempre, byte a byte) vive en `evaluarHotelPorFechas`
// (lib/reservar/liquidacionHotel.ts, módulo PURO, testeable sin Supabase).
// Firma y contrato de retorno SIN CAMBIOS — `computo.ts` (el motor
// autoritativo de reservar/checkout) sigue viendo exactamente el mismo
// `{...} | null`: un fallo técnico ahora se comporta igual que "paquete no
// encontrado" se comportaba antes (`null`), nunca peor ni distinto para ese
// consumidor — el manejo de error MÁS específico (mensaje sanado + log) vive
// en `cotizarPorFechas`/`buscarHoteles`, que sí llaman `cargarDatosHotelPaquete`
// directo para poder distinguirlo.
/** #120: liquidación de un hotel «bajo solicitud» con la neta que cargó un operador (tarifa sintética en memoria; nunca se escribe en tarifa_hotel). */
export type OpcionesSolicitudLiquidacion = {
  neta: NetaSolicitud; categoria: string; regimen: string; fechaRegreso: string; vuelo: VueloSolicitud | null;
};

export async function liquidarHotelPaquete(
  admin: ReturnType<typeof createAdminClient>,
  paqueteId: number,
  hotelId: number,
  fechaIda: string,
  numNoches: number
): Promise<{ combos: ComboCotizado[]; destinoNombre: string | null; hotelNombre: string | null; minNoches: number; moneda: string } | null> {
  if (numNoches <= 0) return null;
  const carga = await cargarDatosHotelPaquete(admin, paqueteId, hotelId);
  if (!carga.ok) {
    // Ronda 2, defecto real corregido: un fallo TÉCNICO al cargar (RLS,
    // tabla renombrada, columna eliminada) se devolvía como `null` sin dejar
    // rastro — indistinguible en los logs de "paquete/hotel no encontrado".
    // Ronda 3: mismo criterio para `hotel_no_asociado` — este es el ÚNICO
    // llamador que alimenta directamente el checkout (computo.ts), con
    // `paqueteId`/`hotelId` que llegan del carrito público validados solo
    // por tipo, así que un intento de combinar un paquete real con un hotel
    // no asociado a él debe quedar registrado acá. El contrato de retorno
    // (`null`) no cambia en ningún caso — `computo.ts` sigue viendo
    // exactamente lo mismo — solo se agrega el registro server-side.
    if (carga.motivo === "error_consulta") {
      console.error(`[liquidarHotelPaquete] etapa=${carga.etapa} paqueteId=${paqueteId} hotelId=${hotelId} detalle=${carga.detalleInterno}`);
    } else if (carga.motivo === "hotel_no_asociado") {
      console.error(`[liquidarHotelPaquete] etapa=hotel_no_asociado paqueteId=${paqueteId} hotelId=${hotelId} detalle=el hotel no tiene fila armado_hoteles para este paquete — combinación rechazada`);
    }
    return null;
  }
  return evaluarHotelPorFechas(carga.datos, fechaIda, numNoches);
}

/** #120: igual que liquidarHotelPaquete pero con la neta que cargó un operador (solo hotel marcado bajo solicitud y seleccionado en el paquete). Fallo de lectura = null. */
export async function liquidarHotelPaqueteSolicitud(
  admin: ReturnType<typeof createAdminClient>,
  paqueteId: number,
  hotelId: number,
  fechaIda: string,
  numNoches: number,
  solicitud: OpcionesSolicitudLiquidacion
): Promise<{ combos: ComboCotizado[]; destinoNombre: string | null; hotelNombre: string | null; minNoches: number; moneda: string } | null> {
  if (numNoches <= 0) return null;
  const carga = await cargarDatosHotelPaquete(admin, paqueteId, hotelId);
  if (!carga.ok) return null;
  // La neta SOLO sustituye a las tarifas de un hotel marcado bajo solicitud; en un hotel tarifado jamás se aplica.
  const mod = await modalidadDelVinculo(admin, paqueteId, hotelId);
  if (!mod.ok || mod.modalidad !== "bajo_solicitud") return null;
  // Tarifa por TIPO de viajero (adulto / niño / infante $0) con la elección congelada de la solicitud.
  const sintetica = tarifaSinteticaPorTipo({ reparto: solicitud.neta.reparto, noches: numNoches, categoria: solicitud.categoria, regimen: solicitud.regimen, fechaIda, fechaRegreso: solicitud.fechaRegreso });
  if (!sintetica) return null;
  return evaluarHotelPorFechas(aplicarNetaSolicitud(carga.datos, { sintetica, vuelo: solicitud.vuelo }), fechaIda, numNoches);
}

export type CotizarResult =
  // `condicion` = badge SOLO informativo (migración 164/165, ver
  // `condicionHotelFechas`) — `undefined`/`null` si el hotel no tiene
  // vigencias con condición configurada; nunca afecta `combos`/`moneda`.
  | {
      ok: true; combos: ComboCotizado[]; noches: number; moneda: string; condicion?: CondicionHotelFechas | null;
      // Nombres de los servicios INCLUIDOS con cobro por grupo. Si viene con
      // elementos, los precios por acomodación de `combos` NO son el precio
      // final: falta el servicio grupal, que se calcula con el número real de
      // viajeros al armar la reserva. La UI debe decirlo (decisión del dueño,
      // revisión PR #294) — nunca mostrarlo como si estuviera incluido gratis.
      serviciosGrupoPendientes: string[];
      incluidosDeLaSalida?: IncluidosDeLaSalida;
      // #90: regla EBB / Long Stay que usó este cálculo (null = sin descuento). Solo se muestra. Entrega 5: si algún combo decidió
      // otro por acomodación, cada combo trae el suyo (`combos[i].descuentoHotel`) y este es el del primero.
      descuentoHotel?: DescuentoMostrado | null;
      // #126-D: promoción ganadora del primer combo (cada combo trae la suya en `combos[i].promocionHotel`).
      promocionHotel?: PromocionMostrada | null;
    }
  | { ok: false; error: string; sugerencias: SugerenciaFecha[] };

/**
 * Cotiza un hotel para las fechas que elige el asesor/cliente (porción/
 * dinámico). Cuando la fecha pedida no tiene tarifa (o exige más noches),
 * devuelve además hasta 4 `sugerencias` de fechas cercanas donde este MISMO
 * hotel/paquete SÍ cotiza — validadas con el mismo motor real
 * (`generarSugerenciasFechas`, lib/reservar/liquidacionHotel.ts), nunca
 * derivadas solo de los límites de una temporada. `sugerencias` es siempre
 * un arreglo (vacío si no aplica o si el fallo fue técnico) para que el
 * llamador no tenga que distinguir `undefined` de "no hay".
 *
 * FRONTERA PÚBLICA: `inputRaw` se trata como `unknown` (ronda 2, defecto real
 * corregido: esta función seguía tipada como `{ paqueteId; hotelId; fechaIda;
 * fechaRegreso }` directo, sin validar la forma — un caller manipulado podía
 * mandar `null`, un arreglo, ids decimales/negativos/`Infinity` o fechas
 * imposibles). `validarEntradaCotizarPorFechas` (lib/reservar/edadesMenores.ts)
 * valida objeto → ids enteros seguros positivos → fechas reales → rango →
 * "no antes de hoy" → noches acotadas, ANTES de leer una sola propiedad para
 * tocar Supabase. El detalle interno de un fallo técnico o de catálogo
 * (mensaje real de Supabase, o qué temporada específica falta cargar) NUNCA
 * cruza hacia el navegador — se registra con `console.error` server-side; el
 * cliente recibe siempre uno de dos mensajes fijos y comerciales
 * (`MENSAJE_HOTEL_SIN_TARIFA`/`MENSAJE_HOTEL_ERROR_TECNICO`).
 */
export async function cotizarPorFechas(inputRaw: unknown): Promise<CotizarResult> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error("[cotizarPorFechas] etapa=arranque detalle=SUPABASE_SERVICE_ROLE_KEY no configurada");
    return { ok: false, error: MENSAJE_HOTEL_ERROR_TECNICO, sugerencias: [] };
  }
  const vEntrada = validarEntradaCotizarPorFechas(inputRaw);
  if (!vEntrada.ok) return { ok: false, error: vEntrada.error, sugerencias: [] };
  const input = vEntrada.input;
  const numNoches = input.noches;

  const admin = createAdminClient();
  const carga = await cargarDatosHotelPaquete(admin, input.paqueteId, input.hotelId);
  if (!carga.ok) {
    if (carga.motivo === "paquete_no_encontrado") return { ok: false, error: MENSAJE_HOTEL_SIN_TARIFA, sugerencias: [] };
    if (carga.motivo === "hotel_no_asociado") {
      // Ronda 3: combinación paquete+hotel sin fila `armado_hoteles` — nunca
      // se evalúan tarifas ni se generan sugerencias (no hay `datos` reales
      // que ofrecer), el cliente recibe el mismo mensaje comercial genérico
      // que "sin tarifa" (nunca revela que el par es inválido), y el detalle
      // se registra server-side para poder detectar caché desactualizada o
      // un intento de combinación fabricada.
      console.error(`[cotizarPorFechas] etapa=hotel_no_asociado paqueteId=${input.paqueteId} hotelId=${input.hotelId} detalle=el par no tiene fila armado_hoteles`);
      return { ok: false, error: MENSAJE_HOTEL_SIN_TARIFA, sugerencias: [] };
    }
    console.error(`[cotizarPorFechas] etapa=${carga.etapa} paqueteId=${input.paqueteId} hotelId=${input.hotelId} detalle=${carga.detalleInterno}`);
    return { ok: false, error: MENSAJE_HOTEL_ERROR_TECNICO, sugerencias: [] };
  }
  const { datos } = carga;

  if (datos.paquete.fecha_viaje_inicio && input.fechaIda < datos.paquete.fecha_viaje_inicio)
    return { ok: false, error: `La ida no puede ser antes del ${datos.paquete.fecha_viaje_inicio} (rango del paquete).`, sugerencias: [] };
  if (datos.paquete.fecha_viaje_fin && input.fechaRegreso > datos.paquete.fecha_viaje_fin)
    return { ok: false, error: `El regreso no puede ser después del ${datos.paquete.fecha_viaje_fin} (rango del paquete).`, sugerencias: [] };

  const res = evaluarHotelPorFechas(datos, input.fechaIda, numNoches);
  if (res?.errorServiciosIncluidos) return { ok: false, error: res.errorServiciosIncluidos, sugerencias: [] };
  if (res && numNoches < (res.minNoches ?? 1)) {
    const sugerencias = generarSugerenciasFechas({ datos, fechaIdaSolicitada: input.fechaIda, numNochesSolicitadas: numNoches });
    return { ok: false, error: `Este alojamiento exige un mínimo de ${res.minNoches} noche(s) para esas fechas.`, sugerencias };
  }
  if (res?.precedenciaSinResolver && !res.combos.length) {
    // Entrega 5: una promoción coincide con EBB / Long Stay sin configuración: no se elige ningún descuento implícito.
    console.error(`[cotizarPorFechas] etapa=precedencia_promociones paqueteId=${input.paqueteId} hotelId=${input.hotelId} detalle=${res.precedenciaSinResolver}`);
    return { ok: false, error: MENSAJE_PRECEDENCIA_SIN_RESOLVER, sugerencias: [] };
  }
  if (!res || !res.combos.length) {
    // Diagnóstico técnico (SOLO para el log — nunca al cliente, ver mensaje
    // fijo más abajo): ¿qué temporada de las noches elegidas no tiene tarifa
    // cargada? Reutiliza los datos YA CONSULTADOS por `cargarDatosHotelPaquete`
    // — antes de esta ronda esto repetía 2 consultas más a Supabase.
    const temporadas = datos.temporadas.map(toTemporadaRango);
    const conTarifa = new Set(datos.tarifas.map((t) => ((t.temporada as string) ?? "").trim()));
    const base = new Date(`${input.fechaIda}T00:00:00`).getTime();
    const faltan = new Set<string>();
    let hayNocheSinTemp = false;
    for (let n = 0; n < numNoches; n++) {
      const temp = temporadaParaFecha(new Date(base + n * 86_400_000), temporadas);
      if (!temp) hayNocheSinTemp = true;
      else if (!conTarifa.has(temp.trim())) faltan.add(temp);
    }
    let detalle = "sin diagnóstico adicional (0 combos)";
    if (faltan.size) detalle = `falta cargar la tarifa de la temporada: ${[...faltan].join(", ")}`;
    else if (hayNocheSinTemp) detalle = "hay noches que no caen en ninguna temporada del hotel";
    console.error(`[cotizarPorFechas] etapa=sin_tarifa paqueteId=${input.paqueteId} hotelId=${input.hotelId} detalle=${detalle}`);

    const sugerencias = generarSugerenciasFechas({ datos, fechaIdaSolicitada: input.fechaIda, numNochesSolicitadas: numNoches });
    return { ok: false, error: MENSAJE_HOTEL_SIN_TARIFA, sugerencias };
  }
  // Se devuelve al cliente SIN `netos` (el costo interno no sale del servidor).
  // Precios de VENTA de menores (226) y precio normal del infante cuando el PVP fijo lo reemplazó (254): sin costos.
  const combosPublicos = res.combos.map((c) => ({
    categoria: c.categoria, regimen: c.regimen, precios: c.precios,
    // Entrega 5: solo si la precedencia decidió aquí otro EBB / Long Stay que el de la estadía (regla y %, sin importes netos).
    // y lo que se muestra de él, por acomodación si difiere (nunca el de una como si fuera de todas).
    ...(c.descuentoPorAcom ? { descuentoPorAcom: c.descuentoPorAcom, descuentoHotel: descuentoMostrado(res.descuentoHotel, c.descuentoPorAcom, Object.keys(c.precios)) } : {}),
    preciosMenor2: c.preciosMenor2, preciosSinFijo: c.preciosSinFijo, preciosMenor2SinFijo: c.preciosMenor2SinFijo,
    promocionHotel: promocionMostrada(c.promosPorAcom, Object.keys(c.precios).filter((a) => a !== "nino" && a !== "nino2" && a !== "infante")),
  }));
  const condicion = condicionHotelFechas(datos.temporadas, { fechaIda: input.fechaIda, fechaRegreso: input.fechaRegreso });
  return {
    ok: true, combos: combosPublicos, noches: numNoches, moneda: res.moneda, condicion,
    // #90: regla EBB / Long Stay que usó ESTE cálculo (null = no se aplicó descuento): solo para mostrarla, no cambia ningún importe.
    descuentoHotel: combosPublicos[0] && "descuentoHotel" in combosPublicos[0] ? combosPublicos[0].descuentoHotel ?? null : descuentoMostrado(res.descuentoHotel, undefined, []),
    promocionHotel: combosPublicos[0]?.promocionHotel ?? null,
    // Marca honesta (decisión del dueño): esta tabla es POR PERSONA y no
    // conoce el tamaño del grupo, así que un servicio incluido con cobro por
    // grupo no puede estar en `precios`. Se nombra para que la UI advierta
    // que el precio no es final — nunca se muestra como si fuera gratis.
    serviciosGrupoPendientes: res.serviciosGrupoIncluidos.map((g) => g.nombre),
    incluidosDeLaSalida: incluidosDeLaSalida(res),
  };
}

// ── Mini-motor de búsqueda (público): liquida TODOS los hoteles de porción para
// las fechas y la composición de habitaciones, y devuelve los que CABEN ya con
// precio (el combo categoría/régimen más barato por hotel). Los menores se
// declaran por EDAD EXACTA (nunca fecha de nacimiento) y se clasifican
// infante/niño PER HOTEL, porque cada hotel puede tener un umbral de edad
// distinto (`edad_infante_max`/`edad_nino_max`, ver
// lib/reservar/edadesMenores.ts). Quién paga Niño 1/Niño 2 se decide
// DESPUÉS, repartiendo por HABITACIÓN (`distribuirPorHabitaciones`, ver
// lib/reservar/distribucionHabitaciones.ts) — NO es un límite de 2 niños en
// toda la búsqueda: un hotel cuyas habitaciones consultadas no alcanzan a
// acomodar la composición (por edad, por capacidad de niño/infante o por la
// cantidad de adultos declarada) simplemente no aparece en el resultado — es
// una búsqueda entre varios hoteles, no un solo cálculo que deba fallar
// entero por uno de ellos. `adultos` es la cantidad REAL declarada por el
// usuario (campo "Adultos" de Vista Booking) — debe coincidir con lo que las
// habitaciones elegidas implican (`pax_tarifa` por habitación), si no la
// búsqueda entera falla con un mensaje claro (no es un rechazo por hotel). ──
export type BusquedaInput = {
  fechaIda: string;
  fechaRegreso: string;
  // #102 — modo de la búsqueda general: CUÁNTAS habitaciones; cada hotel decide el reparto válido.
  numHabitaciones?: number;
  // Modo heredado (revalidación del carrito): un tipo por habitación, en orden de captura. Exactamente UNO de los dos modos.
  habitaciones?: { acom: AcomRoom }[];
  // #102 — la Vista tabla pide además el valor de UNA noche más sobre la misma estadía (mismo motor, mismos datos cargados).
  nocheAdicional?: boolean;
  adultos: number; // adultos declarados; los menores que un hotel cobre como adulto se suman SOLO en ese hotel
  cantidadMenores: number;
  edadesMenores: number[]; // edad exacta de cada menor
  destino?: string; // filtra por destino (vacío = todos)
};
/** Qué incluidos del paquete se cobran en esta fecha y cuáles se omiten (sin tarifa vigente): base del «Incluye» de la salida. Sin costos. */
export type IncluidosDeLaSalida = { efectivos: { servicioId: number; nombre: string }[]; omitidos: { servicioId: number; nombre: string }[] };
function incluidosDeLaSalida(res: { serviciosEfectivos?: { servicioId: number; nombre: string }[]; serviciosOmitidos?: { servicioId: number; nombre: string }[] }): IncluidosDeLaSalida {
  return {
    efectivos: (res.serviciosEfectivos ?? []).map((s) => ({ servicioId: s.servicioId, nombre: s.nombre })),
    omitidos: (res.serviciosOmitidos ?? []).map((s) => ({ servicioId: s.servicioId, nombre: s.nombre })),
  };
}
/** #102 — valor de UNA noche más sobre la misma estadía: `total(N+1) − total(N)`, nunca un promedio. */
export type NocheAdicional =
  | { estado: "ok"; fecha: string; total: number; desglose?: LineaDesglose[] }
  | { estado: "no_disponible"; fecha: string; motivo: string };
// Lo de siempre (categoría/régimen/total/pax/menores) + el detalle de ocupación de #102. Los campos nuevos son
// opcionales para no invalidar carritos/fixtures anteriores; `buscarHoteles` los llena siempre.
export type ComboBusqueda = Pick<ComboEvaluado, "categoria" | "regimen" | "total" | "pax" | "menores"> &
  Partial<Pick<ComboEvaluado, "habitaciones" | "edadesMenores" | "edadesComoAdulto" | "asignacion" | "resumenHabitaciones" | "desglose" | "descuento" | "promocion" | "beneficioNinoGratis">> &
  { nocheAdicional?: NocheAdicional };
/** Un hotel que NO pudo evaluarse por una política de edades ambigua/incompleta: pide revisión, nunca un precio inventado. */
export type HotelEnRevision = {
  hotelId: number; hotelNombre: string | null; paqueteId: number;
  /** O3: motivo accionable cuando el hotel no se puede cotizar CON menores por falta/invalidez de su configuración obligatoria de edades (nunca se omite en silencio). */
  motivo?: string; codigo?: "edades_hotel_incompletas";
};
export type BusquedaResultado = {
  incluidosDeLaSalida?: IncluidosDeLaSalida;
  hotelId: number; hotelNombre: string | null; destino: string | null;
  paqueteId: number; categoria: string; regimen: string;
  // Nombre del paquete de ESTA oferta (hallazgo 2) — sale de
  // `tarifario_resultado.paquete_nombre`, denormalizado por paquete, de la
  // MISMA fila que ya aporta `paquete_id`/`hotel_id`. Es la fuente autoritativa
  // para etiquetar la tarjeta cuando el mismo hotel aparece en dos paquetes
  // (ej. normal + 3x2); nunca se deriva por `hotelId` ni se inventa un texto.
  paqueteNombre: string | null;
  total: number; noches: number; fechaIda: string; fechaRegreso: string;
  // Moneda de `total`/`combos[].total`: la MISMA que resolvió el motor para
  // este hotel (`evaluarHotelPorFechas` → `hoteles.moneda`, "USD" o "COP").
  // Solo viaja para presentarla; nunca entra al cálculo de la liquidación.
  moneda: string;
  // Habitaciones EVALUADAS por tipo (las del combo más barato; cada combo trae las suyas).
  habitaciones: Record<string, number>;
  menores: ClasificacionMenores; // totales de la distribución por habitación, para ESTE hotel
  // Solo quienes pagan tarifa de menor en este hotel. Quien el hotel cobra como adulto va en
  // `edadesComoAdulto` (conserva la edad real; no se reescribe al pasajero).
  edadesMenores: number[];
  edadesComoAdulto?: number[];
  pax: number;
  // Todos los combos válidos (categoría × régimen) para esta composición, con su
  // precio. El top-level categoria/regimen/total es el más barato (predeterminado).
  combos: ComboBusqueda[];
  // #125: «un niño gratis por habitación» del combo más barato (solo alojamiento promocionado; `total` ≤ 0 ya está restado de `total`). Ausente sin beneficio.
  beneficioNinoGratis?: { total: number; descripcion: string };
  // Badge SOLO informativo (migración 164/165, ver `condicionHotelFechas` en
  // liquidacionHotel.ts) — `null`/ausente si el hotel no tiene vigencias con
  // condición configurada. Nunca afecta `total`/`combos`.
  condicion?: CondicionHotelFechas | null;
  // #90: regla EBB / Long Stay que aplicó el cálculo de ESTE precio (mismas fechas; null = sin descuento). Solo para mostrarla junto al precio.
  // Entrega 5: mixta (`porAcomodacion`) si la precedencia decidió distinto por acomodación de esta composición.
  descuentoHotel?: DescuentoMostrado | null;
  // #126-D: promoción que realmente ganó en el combo más barato (cada combo trae la suya en `combos[i].promocion`).
  promocionHotel?: PromocionMostrada | null;
};

// Máximo de hoteles/paquetes cuyo `DatosHotelPaquete` (ya cargado durante la
// búsqueda principal, sin I/O adicional) se usa para intentar sugerencias de
// fecha — acota el trabajo extra (fetch de acomodaciones/edades por hotel,
// necesario SOLO para validar composición) cuando el destino consultado
// tiene muchos hoteles.
const MAX_HOTELES_SUGERENCIA_FECHA = 6;

// Recorre un subconjunto ACOTADO de los pares hotel/paquete cuya carga fue
// exitosa (cacheada durante el bucle principal de `buscarHoteles`, cero
// consultas nuevas para eso) y les pide sugerencias de fecha reales.
//
// Ronda 2, defecto real corregido (N+1): antes se consultaba
// `hotel_acomodaciones`/`hoteles` UNA VEZ POR HOTEL dentro del bucle
// (hasta `MAX_HOTELES_SUGERENCIA_FECHA` × 2 consultas). Ahora se toman
// primero los `hotelId` candidatos y se hacen exactamente DOS consultas
// totales con `.in(...)` — nunca dos por hotel — armando mapas en memoria.
// Cada consulta revisa su propio error POR SEPARADO: si cualquiera falla, no
// se muestran sugerencias engañosas (fail-closed) para NINGÚN hotel de este
// lote — el detalle técnico se registra solo server-side.
//
// Ronda 4, defecto real corregido (elección global, no por el primer hotel):
// el bucle antes cortaba con `if (sugerencias.length >= 4) break` apenas el
// PRIMER hotel del lote aportaba 4 sugerencias, y el resultado final se
// reordenaba con `localeCompare` (cronológico simple) en vez del criterio de
// cercanía compartido — un hotel evaluado DESPUÉS con una fecha mucho más
// cercana a `input.fechaIda` nunca llegaba a evaluarse. Ahora se evalúan
// TODOS los candidatos del lote (cada uno sigue acotado internamente a
// `MAX_SUGERENCIAS_FECHAS` por `generarSugerenciasFechas`, sin cambios ahí —
// hasta `MAX_HOTELES_SUGERENCIA_FECHA` × `MAX_SUGERENCIAS_FECHAS` = 24
// candidatas en memoria, ninguna consulta nueva) y la selección final es una
// decisión GLOBAL de `consolidarSugerenciasGlobales`
// (lib/reservar/liquidacionHotel.ts, pura y testeable), que dedupe y ordena
// con el MISMO `compararPorCercania` que ya usa `generarSugerenciasFechas`.
async function sugerenciasBusquedaGeneral(
  admin: ReturnType<typeof createAdminClient>,
  datosPorPar: { paquete: number; hotel: number; datos: DatosHotelPaquete }[],
  input: BusquedaInput,
  numNoches: number
): Promise<SugerenciaFecha[]> {
  const candidatos = datosPorPar.slice(0, MAX_HOTELES_SUGERENCIA_FECHA);
  let acomCfgPorHotel: Map<number, AcomConfig[]> | null = null;
  let hotelRowPorId: Map<number, { edad_infante_min: number | null; edad_infante_max: number | null; edad_nino_min: number | null; edad_nino_max: number | null; adults_only: boolean | null }> | null = null;

  const hayComposicion = !!(input.habitaciones?.length || input.numHabitaciones);
  if (hayComposicion && candidatos.length) {
    const hotelIds = [...new Set(candidatos.map((c) => c.hotel))];
    const [{ data: acomCfg, error: acomCfgErr }, { data: hotelRows, error: hotelRowsErr }] = await Promise.all([
      admin.from("hotel_acomodaciones").select("hotel_id, acomodacion, pax_tarifa, pax_max, adt_min, adt_max, chd_min, chd_max, inf_min, inf_max").in("hotel_id", hotelIds),
      admin.from("hoteles").select("id, edad_infante_min, edad_infante_max, edad_nino_min, edad_nino_max, adults_only").in("id", hotelIds),
    ]);
    if (acomCfgErr || hotelRowsErr) {
      console.error(`[buscarHoteles.sugerenciasBusquedaGeneral] etapa=hotel_acomodaciones_o_hoteles detalle=${acomCfgErr?.message ?? hotelRowsErr?.message}`);
      return []; // fail-closed: sin datos de composición confiables, no se sugiere nada engañoso
    }
    acomCfgPorHotel = new Map();
    for (const r of (acomCfg ?? []) as (AcomConfig & { hotel_id: number })[]) {
      const arr = acomCfgPorHotel.get(r.hotel_id) ?? [];
      arr.push(r);
      acomCfgPorHotel.set(r.hotel_id, arr);
    }
    hotelRowPorId = new Map();
    for (const h of hotelRows ?? []) hotelRowPorId.set(h.id, h);
  }

  const porHotel: SugerenciaFecha[][] = [];
  for (const { hotel, datos } of candidatos) {
    let composicion: ComposicionSugerencia | null = null;
    if (hayComposicion) {
      // Ronda 3, defecto real corregido: si la consulta a `hoteles` tuvo
      // éxito pero NO trajo fila para este hotel puntual (fila maestra
      // faltante — inconsistencia real, no un error técnico), el código
      // antes caía a `?? 2`/`?? 10`/`false` — inventando umbrales de
      // edad y "no es Adults Only" sin ninguna base. Eso podría sugerir una
      // fecha realmente incompatible (ej. un hotel Adults Only real
      // apareciendo como si aceptara menores). Fail-closed POR HOTEL: sin la
      // fila maestra, este hotel no participa de las sugerencias — nunca se
      // inventa la restricción, solo se omite (no revienta el resto del
      // lote). La ausencia de `hotel_acomodaciones` (reglas.length === 0) es
      // otro caso, ya cubierto por `defaultAcomConfig` — regla deliberada y
      // documentada del sistema (mismo fallback 1/2/3/4 que usa el resto del
      // motor de reservas cuando un hotel no configuró acomodaciones), no se
      // toca acá.
      const hotelRow = hotelRowPorId?.get(hotel);
      if (!hotelRow) {
        console.error(`[buscarHoteles.sugerenciasBusquedaGeneral] etapa=hotel_sin_fila_maestra hotelId=${hotel} detalle=falta la fila en 'hoteles' para este candidato — se omite del lote de sugerencias`);
        continue;
      }
      const reglas = acomCfgPorHotel?.get(hotel) ?? [];
      const configDe = (a: AcomRoom): AcomConfig => reglas.find((x) => x.acomodacion === a) ?? defaultAcomConfig(a);
      composicion = {
        adultosDeclarados: input.adultos,
        habitacionesConsultadas: (input.habitaciones ?? []).map((h) => ({ acom: h.acom, config: configDe(h.acom) })),
        numHabitaciones: input.numHabitaciones, reglasAcom: reglas,
        edadesMenores: input.edadesMenores,
        // Regla de edad efectiva: se resuelve POR COMBO dentro de
        // `compatibleConComposicion` (lib/reservar/liquidacionHotel.ts) a
        // partir de las filas ya cargadas (`datos.tarifas`, sin consulta
        // nueva) — nunca un único umbral fijo por hotel.
        filasTarifa: datos.tarifas as unknown as FilaTarifaHotelEdadCruda[],
        generalEdad: {
          infanteMin: hotelRow.edad_infante_min ?? null, infanteMax: hotelRow.edad_infante_max ?? null,
          ninoMin: hotelRow.edad_nino_min ?? null, ninoMax: hotelRow.edad_nino_max ?? null,
        },
        adultsOnly: !!hotelRow.adults_only,
      };
    }
    const propias = generarSugerenciasFechas({ datos, fechaIdaSolicitada: input.fechaIda, numNochesSolicitadas: numNoches, composicion });
    if (propias.length) porHotel.push(propias);
  }
  return consolidarSugerenciasGlobales(porHotel, input.fechaIda);
}

// ── #102 — política de ocupación/edades de los hoteles de una búsqueda, en LOTES ──
// Antes: 2 consultas (hotel_acomodaciones + hoteles) por cada hotel evaluado. Ahora: 2 por lote de
// `LOTE_META_HOTELES` ids, sin importar cuántos hoteles se evalúen. Solo trae lo que el reparto de
// habitaciones y la clasificación de edades necesitan (≤ 4 filas de acomodación por hotel: un lote
// nunca se acerca al límite de filas por respuesta).
const LOTE_META_HOTELES = 100;
type FilaHotelMeta = { id: number; edad_infante_min: number | null; edad_infante_max: number | null; edad_nino_min: number | null; edad_nino_max: number | null; adults_only: boolean | null };
type MetaHoteles =
  | { ok: true; acomodaciones: Map<number, AcomConfig[]>; hoteles: Map<number, FilaHotelMeta> }
  | { ok: false; detalle: string };
async function cargarMetaHoteles(admin: ReturnType<typeof createAdminClient>, hotelIds: number[]): Promise<MetaHoteles> {
  const acomodaciones = new Map<number, AcomConfig[]>();
  const hoteles = new Map<number, FilaHotelMeta>();
  for (let i = 0; i < hotelIds.length; i += LOTE_META_HOTELES) {
    const ids = hotelIds.slice(i, i + LOTE_META_HOTELES);
    const [{ data: acom, error: acomErr }, { data: hs, error: hsErr }] = await Promise.all([
      admin.from("hotel_acomodaciones").select("hotel_id, acomodacion, pax_tarifa, pax_max, adt_min, adt_max, chd_min, chd_max, inf_min, inf_max").in("hotel_id", ids),
      admin.from("hoteles").select("id, edad_infante_min, edad_infante_max, edad_nino_min, edad_nino_max, adults_only").in("id", ids),
    ]);
    if (acomErr || hsErr) return { ok: false, detalle: acomErr?.message ?? hsErr?.message ?? "error desconocido" };
    for (const r of (acom ?? []) as (AcomConfig & { hotel_id: number })[]) {
      const arr = acomodaciones.get(r.hotel_id) ?? [];
      arr.push(r);
      acomodaciones.set(r.hotel_id, arr);
    }
    for (const h of (hs ?? []) as FilaHotelMeta[]) hoteles.set(h.id, h);
  }
  return { ok: true, acomodaciones, hoteles };
}

// ── #102 — valor de UNA noche más, sobre la MISMA estadía y los MISMOS datos ya cargados ──
// `total(N+1 noches desde la misma ida) − total(N noches)`: es exactamente la noche del día de regreso,
// con la temporada/grupo/promoción que la gobiernan, sin dividir el total ni inventar un promedio.
// Si la composición cambia al alargar la estadía (otro reparto, otra clasificación de edades) la
// diferencia no sería de una noche: se declara no disponible en vez de mostrar un número engañoso.
function calcularNocheAdicional(args: {
  datos: DatosHotelPaquete; input: BusquedaInput; numNoches: number; comp: ResultadoComposicion;
  entrada: Omit<Parameters<typeof evaluarComposicionHotel>[0], "res" | "numNoches">;
}): Map<string, NocheAdicional> {
  const { datos, input, numNoches, comp, entrada } = args;
  const fecha = input.fechaRegreso;
  const out = new Map<string, NocheAdicional>();
  const sinDato = (motivo: string) => { for (const c of comp.combos) out.set(`${c.categoria}|||${c.regimen}`, { estado: "no_disponible", fecha, motivo }); };
  const vRango = validarRangoFechasConsulta(input.fechaIda, addDiasISO(input.fechaRegreso, 1));
  if (!vRango.ok) { sinDato(vRango.error); return out; }
  const res1 = evaluarHotelPorFechas(datos, input.fechaIda, numNoches + 1);
  if (!res1 || !res1.combos.length) { sinDato("Esa noche no tiene tarifa vigente o está cerrada en este hotel."); return out; }
  const comp1 = evaluarComposicionHotel({ ...entrada, res: res1, numNoches: numNoches + 1 });
  for (const c0 of comp.combos) {
    const clave = `${c0.categoria}|||${c0.regimen}`;
    const c1 = comp1.combos.find((c) => c.categoria === c0.categoria && c.regimen === c0.regimen);
    if (!c1) {
      const motivo = comp1.falloReglaEdad
        ? "Con una noche más la estadía cruza temporadas con reglas de edad de niño/infante distintas; consúltala como una estadía nueva."
        : "Esa noche no tiene tarifa vigente o no admite esta composición para esta categoría y alimentación.";
      out.set(clave, { estado: "no_disponible", fecha, motivo });
      continue;
    }
    const misma = JSON.stringify([c0.habitaciones, c0.menores, c0.edadesComoAdulto]) === JSON.stringify([c1.habitaciones, c1.menores, c1.edadesComoAdulto]);
    if (!misma) { out.set(clave, { estado: "no_disponible", fecha, motivo: "Con una noche más cambia la composición de habitaciones o edades; consúltalo como una estadía nueva." }); continue; }
    // I1: las líneas ya son lo que se PAGA (con el niño gratis aplicado), así que la diferencia por pasajero suma exactamente total(N+1) − total(N).
    const desglose = desgloseNocheAdicional(c0.desglose, c1.desglose);
    out.set(clave, { estado: "ok", fecha, total: c1.total - c0.total, ...(desglose ? { desglose } : {}) });
  }
  return out;
}

// `inputRaw` se trata como `unknown` — esta función es alcanzable desde el
// navegador (Server Action) con cualquier body HTTP, sin importar lo que
// declare el tipo `BusquedaInput`. Se valida la FORMA completa (objeto,
// fechas, destino, adultos, habitaciones, cantidad de menores, edades) antes
// de tocar la base de datos o el motor de liquidación.
export async function buscarHoteles(inputRaw: unknown): Promise<
  { ok: true; resultados: BusquedaResultado[]; diagnostico?: string; diagnosticoConfig?: boolean; sugerenciasFecha?: SugerenciaFecha[]; enRevision?: HotelEnRevision[] } | { ok: false; error: string }
> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error("[buscarHoteles] etapa=arranque detalle=SUPABASE_SERVICE_ROLE_KEY no configurada");
    return { ok: false, error: MENSAJE_BUSQUEDA_HOTELES_NO_DISPONIBLE };
  }
  if (typeof inputRaw !== "object" || inputRaw === null || Array.isArray(inputRaw)) {
    return { ok: false, error: "La consulta no tiene una forma válida." };
  }
  const o = inputRaw as Record<string, unknown>;
  // Ronda 3, defecto real corregido: antes solo se validaba fecha real +
  // rango (regreso > ida), sin exigir "ida no anterior a hoy" ni acotar el
  // número de noches — un payload manipulado podía pedir un rango de años/
  // décadas, y `evaluarHotelPorFechas` construye `nochesStay` recorriendo
  // `numNoches` uno a uno POR CADA hotel candidato de la búsqueda. Mismo
  // validador compartido que usa `cotizarPorFechas`/`buscarReceptivos` — la
  // regla vive en un solo lugar (`validarRangoFechasConsulta`).
  const vRango = validarRangoFechasConsulta(o.fechaIda, o.fechaRegreso);
  if (!vRango.ok) return { ok: false, error: vRango.error };
  const vDestino = validarDestinoConsulta(o.destino);
  if (!vDestino.ok) return { ok: false, error: vDestino.error };
  // Exactamente UNO: `numHabitaciones` (búsqueda general, el hotel reparte) o `habitaciones` (heredado: carrito).
  const hayNum = o.numHabitaciones !== undefined;
  const hayTipos = o.habitaciones !== undefined;
  if (hayNum === hayTipos) return { ok: false, error: "Indica cuántas habitaciones necesitas." };
  const vNumHab = hayNum ? validarNumHabitacionesConsulta(o.numHabitaciones) : null;
  if (vNumHab && !vNumHab.ok) return { ok: false, error: vNumHab.error };
  const vHabs = hayTipos ? validarHabitacionesConsultadas(o.habitaciones) : null;
  if (vHabs && !vHabs.ok) return { ok: false, error: vHabs.error };
  if (o.nocheAdicional !== undefined && typeof o.nocheAdicional !== "boolean") return { ok: false, error: "La consulta no tiene una forma válida." };
  const vAdultos = validarAdultosDeclarados(o.adultos);
  if (!vAdultos.ok) return { ok: false, error: vAdultos.error };
  const vCant = validarCantidadMenores(o.cantidadMenores);
  if (!vCant.ok) return { ok: false, error: vCant.error };
  const vEdades = validarEdadesMenores(o.edadesMenores, vCant.cantidad);
  if (!vEdades.ok) return { ok: false, error: vEdades.error };

  const input: BusquedaInput = {
    fechaIda: vRango.fechaIda, fechaRegreso: vRango.fechaRegreso,
    ...(vNumHab && vNumHab.ok ? { numHabitaciones: vNumHab.numHabitaciones } : {}),
    ...(vHabs && vHabs.ok ? { habitaciones: vHabs.habitaciones } : {}),
    nocheAdicional: o.nocheAdicional === true,
    adultos: vAdultos.adultos, cantidadMenores: vCant.cantidad, edadesMenores: vEdades.edades,
    destino: vDestino.destino || undefined,
  };
  const edades = input.edadesMenores;
  const numNoches = vRango.noches;
  const vPaxTotal = validarPaxTotalConsulta(input.adultos, edades.length);
  if (!vPaxTotal.ok) return { ok: false, error: vPaxTotal.error };
  // Toda la validación sin hoteles ocurre ANTES de leer una sola fila del catálogo (el reparto concreto depende de cada hotel).
  if (input.numHabitaciones != null) {
    const vOcup = validarOcupacionGlobal({ numHabitaciones: input.numHabitaciones, adultos: input.adultos, cantidadMenores: edades.length, maxHabitaciones: MAX_HABITACIONES_CONSULTA });
    if (!vOcup.ok) return { ok: false, error: vOcup.error };
  }

  const admin = createAdminClient();
  // Paginado robusto (ronda posterior — incidente "RECEPTIVOS ADZ"): esta
  // consulta no acota por paquete/hotel puntual, solo por módulo/destino —
  // con el catálogo real (~16.000 filas en tarifario_resultado) puede
  // superar el límite "Max Rows" del proyecto, y un `.select()` sin
  // `.range()` lo trunca EN SILENCIO (sin `error`). Ver
  // lib/tarifario/paginacion.ts (`ejecutarConsultaPaginada`).
  const { data: filas, error: filasErr } = await ejecutarConsultaPaginada<{
    paquete_id: number; hotel_id: number | null; destino_nombre: string | null; paquete_nombre: string | null;
  }>((from, hasta) => {
    let q = admin
      .from("tarifario_resultado_publicable")
      .select("paquete_id, hotel_id, destino_nombre, paquete_nombre")
      .eq("modulo", "porcion_terrestre")
      .eq("paquete_activo", true);
    if (input.destino?.trim()) q = q.eq("destino_nombre", input.destino.trim());
    return q.order("id").range(from, hasta);
  });
  if (filasErr) {
    console.error(`[buscarHoteles] etapa=tarifario_resultado detalle=${filasErr instanceof Error ? filasErr.message : JSON.stringify(filasErr)}`);
    return { ok: false, error: MENSAJE_BUSQUEDA_HOTELES_NO_DISPONIBLE };
  }
  const pares = new Map<string, { paquete: number; hotel: number; paqueteNombre: string | null }>();
  for (const f of filas ?? []) {
    if (f.paquete_id == null || f.hotel_id == null) continue;
    const clave = `${f.paquete_id}-${f.hotel_id}`;
    // `paquete_nombre` es denormalizado por paquete: todas las filas del mismo
    // paquete traen el mismo valor. Aun así, una fila con el nombre en blanco
    // no debe pisar el nombre REAL ya visto para ese par (nunca se degrada un
    // dato autoritativo con uno vacío).
    const previo = pares.get(clave);
    if (previo && (previo.paqueteNombre != null || f.paquete_nombre == null)) continue;
    pares.set(clave, { paquete: f.paquete_id, hotel: f.hotel_id, paqueteNombre: f.paquete_nombre });
  }

  const resultados: BusquedaResultado[] = [];
  // Motivo de rechazo por hotel evaluado — nunca se expone cuál hotel dio
  // cuál motivo; solo sirve para armar un diagnóstico agregado si la
  // búsqueda entera queda en 0 resultados por la misma composición.
  const rechazos = new Map<string, number>();
  let evaluados = 0;
  let falloTecnico = false;
  const registrarRechazo = (motivo: string) => rechazos.set(motivo, (rechazos.get(motivo) ?? 0) + 1);
  // O-1: motivos que describen la CONFIGURACIÓN interna del hotel (no capacidad/fechas/Adults Only). Este motor devuelve el detalle completo;
  // la acción de servidor que lo expone (`reservar/actions.ts`) lo sanea según la sesión antes de que salga hacia el navegador.
  const motivosConfig = new Set<string>();
  const enRevision: HotelEnRevision[] = [];
  // Datos crudos de cada hotel/paquete cuya carga tuvo éxito pero NO tenía
  // tarifa para la fecha pedida (o exigía más noches) — se guardan (sin
  // I/O extra, ya están en memoria) para poder intentar sugerencias de
  // fecha DESPUÉS, solo si la búsqueda completa termina en 0 resultados por
  // motivo de fechas (ver el cierre de la función).
  const datosSinTarifaParaFecha: { paquete: number; hotel: number; datos: DatosHotelPaquete }[] = [];

  // #102 — capacidad por acomodación y umbrales de edad de TODOS los hoteles de la búsqueda en lotes
  // acotados (2 consultas por lote de LOTE_META_HOTELES hoteles), no 2 por hotel evaluado: es la política que el
  // reparto de habitaciones y la clasificación de edades de cada hotel necesitan.
  const metaHoteles = await cargarMetaHoteles(admin, [...new Set([...pares.values()].map((p) => p.hotel))]);

  for (const { paquete, hotel, paqueteNombre } of pares.values()) {
    const carga = await cargarDatosHotelPaquete(admin, paquete, hotel);
    if (!carga.ok) {
      if (carga.motivo === "error_consulta") {
        console.error(`[buscarHoteles] etapa=${carga.etapa} paqueteId=${paquete} hotelId=${hotel} detalle=${carga.detalleInterno}`);
        falloTecnico = true;
      } else if (carga.motivo === "hotel_no_asociado") {
        // Ronda 3: `pares` sale de `tarifario_resultado`, que es un CACHÉ —
        // puede quedar desactualizado si un hotel se desmarca de un paquete
        // (armado_hoteles) sin regenerar el tarifario, o el par podría ser
        // fabricado. En ningún caso corresponde cotizar mezclando margen/
        // impuesto/servicios del paquete con tarifas de un hotel que HOY no
        // está asociado — se ignora el par (no cuenta como `evaluados` ni
        // entra a `datosSinTarifaParaFecha`, tampoco es un fallo técnico) y
        // se registra para poder detectar caché desactualizada.
        console.error(`[buscarHoteles] etapa=hotel_no_asociado paqueteId=${paquete} hotelId=${hotel} detalle=el par no tiene fila armado_hoteles — posible tarifario_resultado desactualizado`);
      }
      continue; // "paquete_no_encontrado" no debería pasar (viene de tarifario_resultado), pero tampoco revienta la búsqueda de los demás pares
    }
    const { datos } = carga;
    const res = evaluarHotelPorFechas(datos, input.fechaIda, numNoches);
    if (!res || !res.combos.length || numNoches < (res.minNoches ?? 1)) {
      // Sin tarifa para ESTA fecha (o exige más noches) — motivo de fecha,
      // nunca de composición: se guarda para sugerencias, nunca se cuenta
      // en `evaluados` (esa cuenta es exclusiva de los pares que SÍ tenían
      // tarifa y llegaron a la etapa de composición).
      datosSinTarifaParaFecha.push({ paquete, hotel, datos });
      continue;
    }

    if (!metaHoteles.ok) {
      console.error(`[buscarHoteles] etapa=hotel_acomodaciones_o_hoteles paqueteId=${paquete} hotelId=${hotel} detalle=${metaHoteles.detalle}`);
      falloTecnico = true;
      continue;
    }
    const hotelRow = metaHoteles.hoteles.get(hotel) ?? null;
    evaluados++;
    if (edades.length > 0 && hotelRow?.adults_only) { registrarRechazo("Este hotel es Adults Only y no acepta menores."); continue; }

    const entradaComposicion = {
      filasTarifa: datos.tarifas as unknown as FilaTarifaHotelEdadCruda[],
      pctMk: Number(datos.paquete.pct_mk) || 0,
      adultos: input.adultos, edades,
      reglasAcom: metaHoteles.acomodaciones.get(hotel) ?? [],
      generalEdad: {
        infanteMin: hotelRow?.edad_infante_min ?? null, infanteMax: hotelRow?.edad_infante_max ?? null,
        ninoMin: hotelRow?.edad_nino_min ?? null, ninoMax: hotelRow?.edad_nino_max ?? null,
      } satisfies ReglaEdadGeneralParcial,
      numHabitaciones: input.numHabitaciones, habitacionesExplicitas: input.habitaciones,
    };
    // Reparto de habitaciones, clasificación de edades y precio por combo: UN solo motor puro
    // (lib/reservar/composicionHotelBusqueda.ts) para la tarjeta, la tabla y la noche adicional.
    const comp = evaluarComposicionHotel({ ...entradaComposicion, res, numNoches });
    // O3: con menores en la consulta y sin la configuración de edades del hotel (obligatoria) NO se inventa una regla ni se omite el hotel en silencio:
    // se devuelve el motivo accionable (también como diagnóstico si todos los hoteles quedan así). Una consulta de solo adultos nunca llega acá.
    if (comp.edadesHotelIncompletas) {
      const motivo = mensajeEdadesHotel(res.hotelNombre, comp.edadesHotelIncompletas.faltantes, comp.edadesHotelIncompletas.invalidos);
      registrarRechazo(motivo);
      motivosConfig.add(motivo);
      if (enRevision.length < 20) enRevision.push({ hotelId: hotel, hotelNombre: res.hotelNombre, paqueteId: paquete, motivo, codigo: "edades_hotel_incompletas" });
      continue;
    }
    for (const motivo of comp.rechazos) registrarRechazo(motivo);
    if (comp.combos.length) {
      const ordenados = comp.combos.slice().sort((a, b) => a.total - b.total); // más barato primero (predeterminado)
      const mejor = ordenados[0];
      const extras = input.nocheAdicional ? calcularNocheAdicional({ datos, input, numNoches, comp, entrada: entradaComposicion }) : null;
      const combosValidos: ComboBusqueda[] = ordenados.map((c) => ({ ...c, ...(extras?.has(`${c.categoria}|||${c.regimen}`) ? { nocheAdicional: extras.get(`${c.categoria}|||${c.regimen}`) } : {}) }));
      const condicion = condicionHotelFechas(datos.temporadas, { fechaIda: input.fechaIda, fechaRegreso: input.fechaRegreso });
      resultados.push({
        hotelId: hotel, hotelNombre: res.hotelNombre, destino: res.destinoNombre,
        paqueteId: paquete, paqueteNombre, categoria: mejor.categoria, regimen: mejor.regimen,
        total: mejor.total, noches: numNoches, fechaIda: input.fechaIda, fechaRegreso: input.fechaRegreso, moneda: res.moneda,
        habitaciones: mejor.habitaciones, menores: mejor.menores, edadesMenores: mejor.edadesMenores, edadesComoAdulto: mejor.edadesComoAdulto, pax: mejor.pax,
        combos: combosValidos, condicion, incluidosDeLaSalida: incluidosDeLaSalida(res),
        descuentoHotel: mejor.descuento ?? null,
        promocionHotel: mejor.promocion ?? null,
        ...(mejor.beneficioNinoGratis ? { beneficioNinoGratis: mejor.beneficioNinoGratis } : {}),
      });
    } else if (comp.falloReglaEdad) {
      const motivoAmbiguo = "No se pudo determinar con certeza la regla de edad de niño/infante para ningún combo de este hotel (configuración ambigua o incompleta).";
      registrarRechazo(motivoAmbiguo);
      motivosConfig.add(motivoAmbiguo);
      if (enRevision.length < 20) enRevision.push({ hotelId: hotel, hotelNombre: res.hotelNombre, paqueteId: paquete });
    } else if (!comp.rechazos.length) {
      // Solo cuando NINGÚN combo dio un motivo concreto (capacidad, edades, tarifa de niño…): el motivo real nunca queda tapado por este genérico.
      registrarRechazo("Ninguna categoría/régimen de este hotel tiene tarifa configurada para esa composición.");
    }
  }
  resultados.sort((a, b) => a.total - b.total);

  // Un fallo técnico real en TODOS los pares evaluados nunca debe verse como
  // "sin resultados" a secas — aborta con el mensaje genérico saneado. Si
  // solo ALGUNOS pares fallaron técnicamente pero otros sí se evaluaron con
  // éxito (con o sin resultado), la búsqueda sigue: esos pares puntuales
  // simplemente no aparecen, igual que "sin tarifa" — mismo criterio que
  // `buscarReceptivos` (ronda 7) adaptado a que acá son MUCHOS pares
  // independientes por búsqueda, no una sola liquidación puntual.
  if (!resultados.length && falloTecnico && evaluados === 0 && !datosSinTarifaParaFecha.length) {
    return { ok: false, error: MENSAJE_BUSQUEDA_HOTELES_NO_DISPONIBLE };
  }

  // Nunca "sin resultados" a secas si sí había hoteles candidatos y todos
  // quedaron descartados por la misma composición: se entrega el motivo más
  // frecuente entre los evaluados, sin exponer cuál hotel lo dio.
  let diagnostico: string | undefined;
  let sugerenciasFecha: SugerenciaFecha[] | undefined;
  if (!resultados.length && evaluados > 0 && rechazos.size) {
    diagnostico = [...rechazos.entries()].sort((a, b) => b[1] - a[1])[0][0];
  } else if (!resultados.length && evaluados === 0 && datosSinTarifaParaFecha.length > 0) {
    // NINGÚN par llegó siquiera a la etapa de composición (edad/capacidad/
    // Adults Only) — el motivo de los 0 resultados es 100% de fechas, nunca
    // de composición, así que sí vale la pena sugerir fechas cercanas con
    // tarifa real para esta MISMA composición (nunca al revés: si algún par
    // sí llegó a composición y fue rechazado ahí, `evaluados > 0` gana
    // arriba y no se sugieren fechas — cambiar de fecha no arreglaría un
    // problema de capacidad/edad/Adults Only).
    sugerenciasFecha = await sugerenciasBusquedaGeneral(admin, datosSinTarifaParaFecha, input, numNoches);
  }
  return {
    ok: true, resultados, diagnostico, sugerenciasFecha,
    ...(diagnostico && motivosConfig.has(diagnostico) ? { diagnosticoConfig: true } : {}),
    ...(enRevision.length ? { enRevision } : {}),
  };
}

// ── Mini-motor de búsqueda de RECEPTIVOS (servicios): liquida EN VIVO cada
// tour/servicio publicado para el destino, fechas y pax elegidos — misma idea
// que buscarHoteles, pero resolviendo temporada (si el servicio tiene tarifa
// por fecha) y el rango de grupo/persona según el pax buscado. ──────────────
export type BusquedaServiciosInput = {
  fechaIda: string;
  fechaRegreso: string;
  pax: number;
  destino?: string; // vacío = todos
  // Alcance opcional: "+ Agregar servicios / tours" desde el carrito conserva
  // la identidad del paquete de origen (ver `AddonsIntentBase.paqueteId`,
  // lib/cart/addonsIntent.ts) — cuando llega, la búsqueda queda ACOTADA a los
  // servicios opcionales de ESE paquete. `null`/ausente = búsqueda general por
  // destino (comportamiento de siempre, entrada directa a Receptivos).
  paqueteId?: number | null;
  // Horas locales del recorrido (llegada del vuelo de ida / salida del de regreso, o la hora prevista) para traslados con franjas horarias.
  // Sin ellas la búsqueda muestra la tarifa SIN suplemento y marca `requiereHora`.
  horas?: HorasTramos;
};
export type { ResultadoServicio, RespuestaPublicaServicioPuntual };

// Frontera pública para `paqueteId`: NUNCA se confía en lo que mande el
// navegador. Ausente/null = búsqueda general (válido); presente debe ser un
// entero positivo real — cualquier otra cosa (decimal, negativo, cero,
// string, NaN/Infinity) se rechaza, nunca se normaliza en silencio a "sin
// paquete" (eso ampliaría el alcance sin que el usuario lo haya pedido).
function validarPaqueteIdConsultaOpcional(v: unknown): { ok: true; paqueteId: number | null } | { ok: false; error: string } {
  if (v === undefined || v === null) return { ok: true, paqueteId: null };
  if (typeof v !== "number" || !Number.isInteger(v) || !Number.isFinite(v) || v <= 0) {
    return { ok: false, error: "El identificador del paquete no es válido." };
  }
  return { ok: true, paqueteId: v };
}

// Mensaje público ÚNICO para cualquier fallo técnico de esta búsqueda
// (ronda 7) — nunca revela configuración interna (antes: "falta
// service-role", que expone que el servidor depende de una service-role key)
// ni texto de Supabase (nombres de tabla/columna/policy). El detalle técnico
// real se registra con `console.error` en cada punto de falla, server-side.
const MENSAJE_BUSQUEDA_RECEPTIVOS_NO_DISPONIBLE = "Búsqueda no disponible en este momento. Intenta nuevamente.";

// `inputRaw` se trata como `unknown` — igual que `buscarHoteles` — esta
// función es alcanzable desde el navegador (Server Action, ver
// app/(dashboard)/dashboard/reservar/actions.ts) con cualquier body HTTP.
// Se valida la FORMA completa (objeto, fechas reales de calendario + rango,
// pax entero acotado, destino con longitud máxima) ANTES de tocar la base de
// datos con service-role — ningún payload manipulado (null, arreglos,
// fechas imposibles, pax decimal/NaN/Infinity/negativo/gigante, destino
// gigante) debe poder lanzar un TypeError ni llegar a consultar Supabase.
//
// FALLA CERRADA en cada consulta (ronda 7): defecto real corregido — la
// consulta inicial a `tarifario_resultado` y las 5 consultas paralelas
// posteriores (paquetes/armado/servicios/grupos/temporadas) descartaban su
// `error` y seguían con `?? []`, así que un fallo técnico real de Supabase
// (RLS, tabla renombrada, columna eliminada) se veía IDÉNTICO a "no hay
// servicios" o a "faltan datos de configuración para ese par" — resultado
// funcional y financieramente incorrecto (omitir servicios en silencio).
// Ahora CADA consulta conserva y revisa su `error`; cualquier fallo aborta
// la búsqueda COMPLETA con el mensaje genérico de arriba — "sin resultados"
// solo se devuelve cuando las consultas fueron exitosas y de verdad no hay
// servicios para esos filtros.
export async function buscarReceptivos(inputRaw: unknown): Promise<{ ok: true; resultados: ResultadoServicio[] } | { ok: false; error: string }> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error("[buscarReceptivos] etapa=arranque detalle=SUPABASE_SERVICE_ROLE_KEY no configurada");
    return { ok: false, error: MENSAJE_BUSQUEDA_RECEPTIVOS_NO_DISPONIBLE };
  }
  if (typeof inputRaw !== "object" || inputRaw === null || Array.isArray(inputRaw)) {
    return { ok: false, error: "La consulta no tiene una forma válida." };
  }
  const o = inputRaw as Record<string, unknown>;
  // Ronda 3, mismo defecto real y misma corrección que `buscarHoteles`: sin
  // "ida no anterior a hoy" ni tope de noches, un rango de años/décadas
  // llegaba a `calcularResultadoServicio` (recorre las noches una a una) por
  // cada servicio/tour candidato. Comparte el validador — la fórmula de
  // liquidación no se toca.
  const vRango = validarRangoFechasConsulta(o.fechaIda, o.fechaRegreso);
  if (!vRango.ok) return { ok: false, error: vRango.error };
  const vDestino = validarDestinoConsulta(o.destino);
  if (!vDestino.ok) return { ok: false, error: vDestino.error };
  const vPax = validarPaxServicioConsulta(o.pax);
  if (!vPax.ok) return { ok: false, error: vPax.error };
  const vPaquete = validarPaqueteIdConsultaOpcional(o.paqueteId);
  if (!vPaquete.ok) return { ok: false, error: vPaquete.error };
  const vHoras = validarHorasTramos(o.horas);
  if (!vHoras.ok) return { ok: false, error: vHoras.error };
  // 262: alcance del traslado (llegada | salida | ida_regreso) elegido en la búsqueda; cualquier otro valor se rechaza.
  const vAlcance = parseAlcanceVenta(o.alcance);
  if (!vAlcance.ok) return { ok: false, error: "El alcance del traslado no es válido." };
  // Hora ACREDITADA por el vuelo del hotel (bloqueo/dinámico): el servidor la lee de la base y pisa la del navegador. Sin recorrido, solo vale la hora capturada.
  let horasEfectivas = vHoras.horas;
  const rec = o.recorrido;
  if (rec !== undefined && rec !== null) {
    const r = rec as Record<string, unknown>;
    const idOk = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;
    const valido = typeof rec === "object" && !Array.isArray(rec) && ((r.modulo === "bloqueo" && idOk(r.bloqueoId)) || (r.modulo === "dinamico" && idOk(r.salidaId)));
    if (!valido) return { ok: false, error: "El recorrido del vuelo no es válido." };
    // El vuelo/salida debe pertenecer al paquete y a las fechas consultados; si no, falla sin cotizar (nunca se usa la hora de un vuelo ajeno).
    if (vPaquete.paqueteId == null) return { ok: false, error: "El recorrido del vuelo no corresponde a esta consulta." };
    const h = await horasAcreditadasDelRecorrido(createAdminClient(), {
      paqueteId: vPaquete.paqueteId, fechaIda: vRango.fechaIda, fechaRegreso: vRango.fechaRegreso,
      recorrido: r.modulo === "bloqueo" ? { modulo: "bloqueo", bloqueoId: r.bloqueoId as number } : { modulo: "dinamico", salidaId: r.salidaId as number },
    });
    if (!h.ok) {
      console.error(`[buscarReceptivos] etapa=horas_recorrido motivo=${h.motivo} detalle=${h.detalle}`);
      return { ok: false, error: h.motivo === "no_corresponde" ? "El recorrido del vuelo no corresponde a esta consulta." : MENSAJE_BUSQUEDA_RECEPTIVOS_NO_DISPONIBLE };
    }
    horasEfectivas = combinarHoras(vHoras.horas, h.horas);
  }

  const input: BusquedaServiciosInput = {
    fechaIda: vRango.fechaIda, fechaRegreso: vRango.fechaRegreso, pax: vPax.pax, destino: vDestino.destino || undefined,
    paqueteId: vPaquete.paqueteId, horas: horasEfectivas,
  };

  const numNoches = vRango.noches;
  const pax = input.pax;

  const admin = createAdminClient();
  // Paginado robusto (ronda posterior — incidente "RECEPTIVOS ADZ", causa
  // raíz confirmada del segundo síntoma): un servicio recién publicado podía
  // quedar fuera de una respuesta truncada en silencio por el límite "Max
  // Rows" del proyecto. Mismo helper que buscarHoteles (arriba) — ver
  // lib/tarifario/paginacion.ts (`ejecutarConsultaPaginada`).
  const { data: filas, error: filasErr } = await ejecutarConsultaPaginada<{
    paquete_id: number; servicio_id: number; servicio_nombre: string | null; destino_nombre: string | null; descripcion: string | null;
  }>((from, hasta) => {
    let q = admin
      .from("tarifario_resultado_publicable")
      .select("paquete_id, servicio_id, servicio_nombre, destino_nombre, descripcion")
      .eq("modulo", "servicios")
      .eq("paquete_activo", true)
      .not("servicio_id", "is", null);
    // Alcance acotado (carrito → "+ Agregar servicios / tours"): filtra por
    // el `paquete_id` de origen ANTES de traer ninguna fila — la fuente
    // autoritativa de "qué servicios tiene este paquete" es esta misma
    // consulta a `tarifario_resultado`/`armado_servicios`, nunca una lista de
    // ids que mande el navegador (`paqueteId` es solo el ALCANCE, no el
    // catálogo). Sin paqueteId, se conserva el filtro de destino de siempre
    // (búsqueda general, entrada directa a Receptivos).
    if (input.paqueteId != null) q = q.eq("paquete_id", input.paqueteId);
    if (input.destino?.trim()) q = q.eq("destino_nombre", input.destino.trim());
    return q.order("id").range(from, hasta);
  });
  if (filasErr) {
    console.error(`[buscarReceptivos] etapa=tarifario_resultado detalle=${filasErr instanceof Error ? filasErr.message : JSON.stringify(filasErr)}`);
    return { ok: false, error: MENSAJE_BUSQUEDA_RECEPTIVOS_NO_DISPONIBLE };
  }
  const pares = new Map<string, DatosServicioPar>();
  for (const f of filas ?? []) {
    if (f.paquete_id == null || f.servicio_id == null) continue;
    pares.set(`${f.paquete_id}-${f.servicio_id}`, {
      paqueteId: f.paquete_id, servicioId: f.servicio_id,
      nombre: f.servicio_nombre ?? "Servicio", destino: f.destino_nombre, descripcion: f.descripcion,
    });
  }
  // "Sin resultados" solo se devuelve acá porque la consulta de arriba SÍ
  // tuvo éxito (ya se abortó antes si `filasErr` venía presente) — un
  // arreglo vacío en este punto significa de verdad "no hay servicios
  // publicados para ese destino", nunca "la consulta falló".
  if (!pares.size) return { ok: true, resultados: [] };

  const paqueteIds = [...new Set([...pares.values()].map((p) => p.paqueteId))];
  const servicioIds = [...new Set([...pares.values()].map((p) => p.servicioId))];

  const [
    { data: paquetes, error: paquetesErr },
    { data: armado, error: armadoErr },
    { data: servicios, error: serviciosErr },
    { data: grupos, error: gruposErr },
    { data: temporadas, error: temporadasErr },
  ] = await Promise.all([
    admin.from("armado_paquetes").select("id, pct_mk").in("id", paqueteIds),
    admin.from("armado_servicios").select("paquete_id, servicio_id, modo, incluido").in("paquete_id", paqueteIds).in("servicio_id", servicioIds),
    admin.from("servicios_adicionales").select("id, precio_persona, recargo_individual, liquidacion, moneda, categoria, proveedor_id").in("id", servicioIds),
    admin.from("servicio_tarifa_pax").select("servicio_id, pax_desde, pax_hasta, precio, temporada").in("servicio_id", servicioIds),
    leerTemporadasServicio(admin, servicioIds),
  ]);

  // Cualquiera de las 5 consultas paralelas que falle aborta la búsqueda
  // COMPLETA — nunca se sigue con `?? []` sobre una consulta que SÍ falló
  // (eso escondería el fallo como "sin tarifa"/"sin armado" para todos los
  // pares, un resultado funcional y financieramente incorrecto).
  if (paquetesErr || armadoErr || serviciosErr || gruposErr || temporadasErr) {
    const detalle = [
      paquetesErr && `armado_paquetes: ${paquetesErr.message}`,
      armadoErr && `armado_servicios: ${armadoErr.message}`,
      serviciosErr && `servicios_adicionales: ${serviciosErr.message}`,
      gruposErr && `servicio_tarifa_pax: ${gruposErr.message}`,
      temporadasErr && `servicio_temporadas: ${temporadasErr.message}`,
    ].filter(Boolean).join(" | ");
    console.error(`[buscarReceptivos] etapa=consultas_paralelas detalle=${detalle}`);
    return { ok: false, error: MENSAJE_BUSQUEDA_RECEPTIVOS_NO_DISPONIBLE };
  }

  const { temporadas: filasTemp, franjas } = separarFranjas((temporadas ?? []) as unknown as FilaTemporadaConFranjas[]);
  // 262: clasificación y precios propios por alcance. Falla técnica -> se aborta la búsqueda; sin la 262 aplicada se comporta como siempre (y un alcance pedido se rechaza).
  const lecAlc = await leerAlcanceDeServicios(admin, servicioIds, filasTemp.map((t) => t.id).filter((x): x is number => x != null));
  if (!lecAlc.ok) {
    console.error(`[buscarReceptivos] etapa=alcance detalle=${lecAlc.error}`);
    return { ok: false, error: MENSAJE_BUSQUEDA_RECEPTIVOS_NO_DISPONIBLE };
  }
  if (!lecAlc.disponible && vAlcance.alcance) return { ok: false, error: "El alcance del traslado todavía no está habilitado." };
  const ctx = construirContextoServicios({
    paquetes: paquetes ?? [], armado: armado ?? [], servicios: servicios ?? [], grupos: grupos ?? [], temporadas: filasTemp, franjas,
    ...(lecAlc.disponible ? { clasificaciones: lecAlc.clasificaciones, preciosAlcance: lecAlc.preciosAlcance } : {}),
  });

  // Un servicio INCLUIDO (`armado_servicios.incluido = true`) ya se hornea en
  // el PVP del hotel (ver lib/reservar/serviciosPaquete.ts) — nunca debe
  // ofrecerse también como add-on opcional, o el cliente lo pagaría dos veces
  // (una horneada, otra "opcional"). Esta búsqueda solo publica servicios
  // OPCIONALES: se excluye cualquier par marcado incluido en el catálogo real
  // (nunca una lista del navegador — `armado` sale de la consulta de arriba).
  const paresIncluidos = new Set(
    (armado ?? []).filter((a) => a.incluido === true).map((a) => `${a.paquete_id}-${a.servicio_id}`)
  );

  const fechaIdaDate = new Date(`${input.fechaIda}T00:00:00`);
  const resultados: ResultadoServicio[] = [];
  // Sin modalidad (URL o estado antiguos) la búsqueda cotiza el traslado como ida y regreso; nunca con la tarifa de un trayecto. Si falta esa tarifa, el resultado dice que no la tiene.
  const alcanceBusqueda = vAlcance.alcance ?? ALCANCE_BUSQUEDA_POR_DEFECTO;
  for (const par of pares.values()) {
    if (paresIncluidos.has(`${par.paqueteId}-${par.servicioId}`)) continue;
    const r = calcularResultadoServicio(par, ctx, fechaIdaDate, numNoches, pax, input.horas, alcanceBusqueda);
    if (r) resultados.push(r);
  }
  resultados.sort((a, b) => a.total - b.total);
  return { ok: true, resultados };
}

// Re-liquida EN VIVO un único servicio/tour puntual — usado por el checkout
// público para volver a calcular el precio real de un tour del carrito,
// nunca confiando en nombre/precio/moneda/pax que mande el navegador (ver
// FRONTERA en app/tarifario/checkout/actions.ts). Confirma primero que el par
// (paqueteId, servicioId) esté REALMENTE publicado y activo en
// `tarifario_resultado` — el nombre/destino/descripción canónicos salen de
// ahí, nunca del cliente.
//
// FALLA CERRADO (ronda 4): esta función solo consulta — TODA la decisión de
// qué hacer con lo consultado (incl. no usar defaults de modo/markup, exigir
// que el armado pertenezca exactamente al par, y distinguir un error técnico
// de una configuración incompleta de un servicio genuinamente no disponible)
// vive en `resolverLiquidacionServicioPuntual` (lib/reservar/liquidacionServicio.ts,
// módulo puro, testeable con node --test sin tocar Supabase). El llamador
// (`crearCotizacionCarrito` en checkout/actions.ts) debe abortar la
// cotización COMPLETA ante `tipo: "error_consulta"` o `"configuracion_invalida"`
// — solo `"no_disponible"` es un motivo legítimo para excluir el tour del
// carrito y seguir con el resto.
//
// FRONTERA PÚBLICA (ronda 6): esta función devuelve `RespuestaPublicaServicioPuntual`
// (`respuestaPublicaServicioPuntual`, lib/reservar/liquidacionServicio.ts) — NUNCA
// el `ResultadoServicioPuntual` interno con `detalleInterno` (mensajes reales
// de Supabase, nombres de tabla/columna, valores de configuración). El
// detalle técnico se registra ACÁ, server-side, con `console.error` — este
// es el único punto de esta función que de verdad toca Supabase/consola, así
// que es donde debe vivir el logging (el resolutor puro no hace I/O).
export async function liquidarServicioPuntual(input: {
  paqueteId: number; servicioId: number; fechaIda: string; fechaRegreso: string; pax: number;
  /** Hora local de llegada del vuelo de ida / de salida del de regreso, o la hora prevista capturada (traslados con franjas). */
  horas?: HorasTramos;
  /** 262: alcance del traslado (llegada | salida | ida_regreso). Obligatorio para un servicio clasificado como traslado; rechazado para cualquier otro. */
  alcance?: AlcanceVenta;
}): Promise<RespuestaPublicaServicioPuntual> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const r = fallaErrorConsulta("service_role_faltante", "SUPABASE_SERVICE_ROLE_KEY no configurada");
    if (!r.ok) {
      console.error(formatearLogLiquidacionServicioPuntual({
        servicioId: input.servicioId, paqueteId: input.paqueteId, tipo: r.tipo, codigo: r.codigo, detalle: r.detalleInterno,
      }));
    }
    return respuestaPublicaServicioPuntual(r);
  }
  const numNoches = Math.max(1, noches(input.fechaIda, input.fechaRegreso));
  const pax = Math.max(1, Math.trunc(input.pax) || 1);

  const admin = createAdminClient();
  const { data: fila, error: filaErr } = await admin
    .from("tarifario_resultado_publicable")
    .select("servicio_nombre, destino_nombre, descripcion")
    .eq("modulo", "servicios")
    .eq("paquete_activo", true)
    .eq("paquete_id", input.paqueteId)
    .eq("servicio_id", input.servicioId)
    .limit(1)
    .maybeSingle();

  const par: DatosServicioPar = {
    servicioId: input.servicioId, paqueteId: input.paqueteId,
    nombre: fila?.servicio_nombre ?? "Servicio", destino: fila?.destino_nombre ?? null, descripcion: fila?.descripcion ?? null,
  };

  // Se consultan las 5 tablas restantes en paralelo sin importar si la fila
  // del tarifario se confirmó — `resolverLiquidacionServicioPuntual` revisa
  // `filaTarifarioError`/`filaTarifarioEncontrada` ANTES que cualquier otro
  // dato, así que un tarifario ausente/erróneo aborta igual sin depender de
  // que estas consultas hayan encontrado algo.
  const [
    { data: paquete, error: paqueteErr },
    { data: armado, error: armadoErr },
    { data: servicio, error: servicioErr },
    { data: grupos, error: gruposErr },
    { data: temporadas, error: temporadasErr },
  ] = await Promise.all([
    admin.from("armado_paquetes").select("id, pct_mk").eq("id", input.paqueteId).maybeSingle(),
    admin.from("armado_servicios").select("paquete_id, servicio_id, modo").eq("paquete_id", input.paqueteId).eq("servicio_id", input.servicioId).maybeSingle(),
    admin.from("servicios_adicionales").select("id, precio_persona, recargo_individual, liquidacion, moneda, categoria, proveedor_id").eq("id", input.servicioId).maybeSingle(),
    admin.from("servicio_tarifa_pax").select("servicio_id, pax_desde, pax_hasta, precio, temporada").eq("servicio_id", input.servicioId),
    leerTemporadasServicio(admin, [input.servicioId]),
  ]);
  const sep = separarFranjas((temporadas ?? []) as unknown as FilaTemporadaConFranjas[]);
  // 262: clasificación del servicio y sus precios propios por alcance (tolerante a que la 262 no esté aplicada).
  const lecAlc = await leerAlcanceDeServicios(admin, [input.servicioId], sep.temporadas.map((t) => t.id).filter((x): x is number => x != null));

  const fechaIdaDate = new Date(`${input.fechaIda}T00:00:00`);
  const resultado = resolverLiquidacionServicioPuntual({
    par, fechaIdaDate, numNoches, pax,
    filaTarifarioEncontrada: !!fila,
    filaTarifarioError: filaErr?.message ?? null,
    paquete: paquete ?? null, paqueteError: paqueteErr?.message ?? null,
    armado: armado ?? null, armadoError: armadoErr?.message ?? null,
    servicio: servicio ?? null, servicioError: servicioErr?.message ?? null,
    grupos: grupos ?? [], gruposError: gruposErr?.message ?? null,
    temporadas: sep.temporadas, temporadasError: temporadasErr?.message ?? null,
    franjas: sep.franjas, horas: input.horas,
    alcance: input.alcance,
    ...(lecAlc.ok && lecAlc.disponible ? { clasificacion: lecAlc.clasificaciones.find((x) => x.servicio_id === input.servicioId) ?? null, preciosAlcance: lecAlc.preciosAlcance } : {}),
    alcanceError: lecAlc.ok ? null : lecAlc.error,
  });
  // El detalle técnico real (mensaje de Supabase, tabla/columna/valor de
  // configuración involucrado) se registra SOLO acá, server-side — nunca
  // sale de esta función (ver `respuestaPublicaServicioPuntual` abajo).
  if (!resultado.ok) {
    console.error(formatearLogLiquidacionServicioPuntual({
      servicioId: input.servicioId, paqueteId: input.paqueteId,
      tipo: resultado.tipo, codigo: resultado.codigo, detalle: resultado.detalleInterno,
    }));
  }
  return respuestaPublicaServicioPuntual(resultado);
}
