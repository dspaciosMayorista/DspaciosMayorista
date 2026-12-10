// ─────────────────────────────────────────────────────────────────────────
// Liquidación de un hotel por FECHAS — fórmula ÚNICA, extraída de
// `liquidarHotelPaquete` (lib/reservar/cotizar.ts) en dos piezas:
//  - `evaluarHotelPorFechas`: PURA, decide con datos YA CONSULTADOS (nunca
//    toca Supabase) — misma lógica exacta de siempre (temporada por noche,
//    blackouts totales/parciales, filtro categoría/régimen, servicios
//    incluidos, min_noches), byte a byte igual que antes de este refactor.
//  - El llamador (`cargarDatosHotelPaquete` en cotizar.ts, que sí toca
//    Supabase) consulta UNA sola vez por hotel/paquete y le pasa los datos
//    crudos acá — nunca vuelve a consultar por cada fecha candidata.
//
// Se extrae para reutilizar EXACTAMENTE el mismo motor en dos lugares:
//  1) `liquidarHotelPaquete` (sin cambios de comportamiento — computo.ts, el
//     motor autoritativo de reservar/checkout, sigue viéndolo idéntico).
//  2) `generarSugerenciasFechas` (nuevo, esta ronda): cuando la fecha
//     pedida por el cliente NO tiene tarifa, prueba un conjunto ACOTADO de
//     fechas candidatas contra este MISMO evaluador puro — nunca asume que
//     una temporada cargada equivale a una fecha cotizable (blackouts,
//     vigencia de compra, min_noches y la propia tarifa cargada pueden
//     negarla) — la validación real es la única fuente de verdad.
//
// Import relativo (no `@/…`) a propósito: mismo motivo que
// `distribucionHabitaciones.ts`/`edadesMenores.ts`/`liquidacionServicio.ts`
// — este módulo se importa DIRECTO desde `node --test` sin bundler.
// ─────────────────────────────────────────────────────────────────────────

import {
  marcar, componerTarifa, precioMenorDeDos, toTemporadaRango, minNochesAplicable,
  factorLiquidacion, normRangos, hoyISO, type TemporadaRango, type NocheNinoGratis,
} from "../calc/paquetes.ts";
import { basesPromoDeFilas, claveFilaTarifa, clavesPrecioFinal, netosDeColumna } from "../calc/netosPorTemporada.ts";
import { ajustarNochesNinoGratis } from "./ninoGratisPrecio.ts";
import {
  resolverReglaEdadEstadiaSegura, REGLA_SIN_MENORES, type FilaTarifaHotelEdadCruda, type ReglaEdadGeneralParcial,
} from "../calc/reglaEdadTarifa.ts";
import { PAX_TARIFA_DEFAULT, type AcomConfig, type AcomRoom } from "../acomodaciones.ts";
import { resolverDescuentoHotel, aplicarDescuentoNeta, type ReglaDescuentoHotel, type DescuentoAplicado } from "../calc/descuentoHotel.ts";
import { liquidarConPrecedencia, mismoDescuento, type DescuentoMostrado } from "../calc/precedenciaPromociones.ts";
import { promocionesAplicadasDe, type PromoAplicada, type PromocionMostrada } from "../calc/promoMostrada.ts";
import { evaluarComposicionHotel } from "./composicionHotelBusqueda.ts";
import {
  clasificarMenoresPorEdad, verificarTarifasMenoresDisponibles, type ClasificacionMenores,
} from "./edadesMenores.ts";
import { distribuirPorHabitaciones, type HabitacionConsultada } from "./distribucionHabitaciones.ts";
import { normalizarCategoriaServicio, type ServicioGrupoIncluido } from "./serviciosPaquete.ts";
import { incluidoPorUnidades, incluidoSeOmite, netoTotalPersona, tramosDeUnidades, type VigenciasServicio } from "../calc/servicioVigencias.ts";
import { aplicaPvpInfanteFijo } from "../paquetes/pvpInfanteFijo.ts";
import {
  condicionHotelEstadia, barridoRestriccionEstadia, type VigenciaHotelCondicion,
} from "../cotizacion/snapshotCondiciones.ts";
import { condicionDeVigenciaHotel, type HotelTemporadaCatalogo } from "../cotizacion/condicionDesdeCatalogo.ts";
import { type CondicionTipo } from "../cotizacion/condicionPago.ts";
import { type BaseMotor } from "../cotizacion/composicionPrecio.ts";
import { resolverCierresEstadia } from "../tarifario/cierresHotel.ts";

const MS_DIA = 86_400_000;

// Acomodaciones (incluye niños e infante) y su columna neta en tarifa_hotel —
// idéntico a la constante que tenía `cotizar.ts` antes de este refactor.
const ACOM_ALL = ["sencilla", "doble", "triple", "multiple", "nino", "nino2", "infante"] as const;
const ACOM_ROOMS_ALL = ["sencilla", "doble", "triple", "multiple"] as const;
const COL_NETO: Record<string, string> = {
  sencilla: "neto_sencilla", doble: "neto_doble", triple: "neto_triple",
  multiple: "neto_multiple", nino: "neto_nino", nino2: "neto_nino2", infante: "neto_infante",
};

export type ComboCotizado = {
  categoria: string; regimen: string; precios: Record<string, number>; netos?: Record<string, number>;
  // #43/#60 entrega 4 (reparto exacto): neto EXACTO de UNA habitación en la estadía (con EBB/redondeo aplicados una vez)
  // y el descuento por habitación aplicado. Solo para acomodaciones con descuento por habitación.
  // Entrega 5: EBB / Long Stay de las acomodaciones donde la precedencia con una promoción decidió OTRO descuento que el de
  // la estadía (`descuentoHotel` del resultado). Ausente = todas usan el de la estadía.
  descuentoPorAcom?: Record<string, DescuentoAplicado | null>;
  // Lo que se MUESTRA de ese EBB / Long Stay para este combo (lo arma cotizarPorFechas; mixto si difiere por acomodación).
  descuentoHotel?: DescuentoMostrado | null;
  // #126-D: lo que se MUESTRA de la promoción ganadora de este combo (lo arma cotizarPorFechas desde `promosPorAcom`; sin costos). Ausente/null = ninguna.
  promocionHotel?: PromocionMostrada | null;
  // #126-D: promociones que REALMENTE ganaron en la estadía de cada acomodación de habitación (de la procedencia del liquidador; vacío = ninguna), con su alcance. Solo para la etiqueta.
  promosPorAcom?: Record<string, PromoAplicada[]>;
  netosHabitacion?: Record<string, { ocupantes: number; total: number; descuento: number }>;
  // Tarifa de infante (migración 226): precio de un MENOR DE 2 AÑOS por clase de
  // hotel (infante / nino / nino2) — parte de hotel de esa clase + servicios
  // incluidos con su precio de infante (o el de adulto si el servicio no lo
  // tiene). Aquí no hay vuelo (porción/dinámico por fechas), así que no lleva
  // fee. `precios` conserva su significado: adulto en vuelo y servicios.
  preciosMenor2?: Record<string, number>;
  // PVP fijo del infante (254): precio NORMAL de la clase infante en cada ruta cuando el fijo la reemplazó en `precios`/`preciosMenor2`
  // (solo la clave "infante"); sin la clave = el fijo no se aplicó. Lo usa la cotización si un servicio opcional le cobra al infante.
  preciosSinFijo?: Record<string, number>;
  preciosMenor2SinFijo?: Record<string, number>;
  // Nombres de las temporadas 'tarifa' de `tarifa_hotel` que realmente
  // aportaron neto/precio a CADA acomodación de HABITACIÓN (sencilla/doble/
  // triple/multiple) de esta estadía — POR ACOMODACIÓN, nunca una unión
  // global: una temporada usada solo por "triple" no debe influir en una
  // reserva/búsqueda que solo pidió "doble". Nunca incluye niño/niño2/
  // infante, para no ser circular con la propia regla de edad que las usa
  // para clasificarlos. El llamador debe unir SOLO las acomodaciones que de
  // verdad seleccionó (`input.habitaciones` con cantidad > 0) antes de
  // resolver la regla de edad efectiva (`resolverReglaEdadEstadiaSegura` en
  // `lib/calc/reglaEdadTarifa.ts`) — nunca volver a consultar ni inferir
  // desde el total agregado.
  temporadasTarifaPorAcom?: Record<string, string[]>;
  // Defecto real corregido (investigación "diagnóstico real de producción",
  // sep-2026): una vigencia de tipo descuento/promoción (`hotel_temporadas.
  // tipo !== 'tarifa'`, SIN `precio_final_autoritativo`) gana la noche por
  // PRIORIDAD, pero `resolverNetoNocheDetallado` (lib/calc/paquetes.ts)
  // reporta `temporadaTarifa = base.nombre` (la tarifa base usada para el
  // cálculo aritmético del descuento) — por diseño, así resuelve la regla de
  // EDAD (`temporadasTarifaPorAcom`, arriba). Si esa promoción tiene su
  // PROPIA fila en `tarifa_hotel` con `notas` (ej. "No reembolsable"), esa
  // nota se perdía por completo: `extraerCondicionesTarifa` solo miraba
  // `temporadasTarifaPorAcom`, que nunca incluía el nombre de la promoción
  // en este camino (SÍ lo incluye en el camino con `precio_final_
  // autoritativo=true`, donde `temporadaTarifa === temporadaGanadora`).
  // `temporadasCondicionPorAcom` es la unión de `temporadaTarifa` (la base)
  // Y `temporadaGanadora` de CADA noche (`procedencia`, ya deduplicada por
  // `liquidarHotelNochesConTemporadas`) — nunca reemplaza a
  // `temporadasTarifaPorAcom` (la regla de edad sigue exactamente igual),
  // solo amplía el conjunto que se usa para buscar condiciones de tarifa.
  temporadasCondicionPorAcom?: Record<string, string[]>;
  // #125: noches que ganó una promoción con «un niño gratis por habitación»: neto PAGADERO (ya con la promoción de estadía repartida) y con el EBB/Long Stay + redondeo de `netos` aplicados
  // al total de la promoción (Σ noches = lo que el niño paga de alojamiento por esa promoción). Ausente si ninguna.
  ninoGratisNoches?: Partial<Record<"nino" | "nino2", NocheNinoGratis[]>>;
};

// ── Datos crudos, YA CONSULTADOS por el llamador (una sola vez por hotel/
// paquete, sin importar cuántas fechas se evalúen después) — mismos campos
// exactos que ya seleccionaban las 6 consultas de `liquidarHotelPaquete`. ──
export type FilaArmadoPaqueteHotel = {
  pct_mk: number | null;
  /** PVP fijo de la clase infante del hotel (null = sin configurar; 0 es válido). */
  pvp_infante_fijo?: number | null;
  impuesto_fijo: number | null;
  destino_nombre: string | null;
  fecha_viaje_inicio: string | null;
  fecha_viaje_fin: string | null;
};
export type FilaArmadoHotel = {
  categorias: string[] | null;
  regimenes: string[] | null;
  hotel_nombre: string | null;
  hotel_moneda: string | null;
  // Adults Only: sin niños ni infantes, así que no se publica fila de infante.
  hotel_adults_only?: boolean | null;
  // #43/#60 entrega 4: `hotel_acomodaciones.pax_tarifa` por acomodación (sin fila = PAX_TARIFA_DEFAULT, como la reserva).
  hotel_pax_tarifa?: Partial<Record<string, number>> | null;
} | null; // null = no hay fila armado_hoteles para este par (mismo comportamiento que antes: sin filtro, moneda COP)
export type FilaTemporadaHotelRaw = {
  // `id`/`condicion_pago_*` = migración 164 (condiciones de pago por
  // componente). Opcionales porque no todos los llamadores de este tipo los
  // seleccionan todavía — solo los necesita `condicionHotelFechas` más abajo,
  // nunca la liquidación de precio (que sigue igual, byte a byte).
  id?: number | null;
  nombre: string; fecha_inicio: string | null; fecha_fin: string | null;
  prioridad?: number | null; compra_inicio?: string | null; compra_fin?: string | null;
  tipo?: string | null; descuento_valor?: number | null;
  rangos?: unknown; blackouts?: unknown; min_noches?: number | null;
  regimen_restringido?: string | null;
  // 353: días de la semana (1=lunes…7=domingo) que cubre esta vigencia, noche por noche. NULL/ausente = todos.
  dias_semana?: unknown;
  condicion_pago_tipo?: string | null;
  condicion_pago_pct_inicial?: number | null;
  condicion_pago_dias_saldo?: number | null;
  // #43/#60: grupos de días incrustados en la misma lectura (solo cuentan los activos).
  hotel_temporada_grupos?: unknown;
  // #43/#60 entrega 4: promociones (misma lectura, `SELECT_PROMO_VIGENCIA`).
  promo_base_id?: number | null; promo_sigue_base?: boolean | null;
  nino_gratis?: boolean | null; nino_gratis_edad_min?: number | null; nino_gratis_edad_max?: number | null;
  descuento_unidad?: string | null; noche_gratis_regla?: string | null;
  dias_promo?: unknown; hotel_promocion_reglas?: unknown;
};
export type FilaTarifaHotelRaw = Record<string, unknown>; // tipo_habitacion, alimentacion, temporada, neto_*
export type FilaServicioIncluidoRaw = {
  incluido: boolean; precio_persona: number | null; liquidacion: string | null;
  // NETO por infante (0 a 1,99 años) del servicio — NULL = el infante paga como adulto (migración 226).
  precio_infante?: number | null;
  // Identidad + modo de cobro (revisión PR #294). Un incluido con cobro POR
  // GRUPO no se puede hornear en la tarifa por persona (su costo depende del
  // tamaño del grupo): se expone aparte, en `serviciosGrupoIncluidos`, para que
  // cada superficie lo cobre con el pax real o lo marque si no lo conoce.
  servicio_id: number; modo: string | null; nombre: string | null; categoria: string | null;
  proveedor_id: number | null;
  rangos_grupo: { pax_desde: number; pax_hasta: number; precio: number }[];
  // Vigencias y rangos del servicio (más la tarifa base, solo para un traslado sin vigencia): el precio horneado sale de la vigencia del día de ida.
  vigencias?: VigenciasServicio;
};
export type FilaBlackoutHotelRaw = { fecha_inicio: string; fecha_fin: string; total: boolean; acomodaciones: string[] | null; categorias: string[] | null };

export type DatosHotelPaquete = {
  paquete: FilaArmadoPaqueteHotel;
  armadoHotel: FilaArmadoHotel;
  temporadas: FilaTemporadaHotelRaw[];
  tarifas: FilaTarifaHotelRaw[];
  serviciosIncluidos: FilaServicioIncluidoRaw[];
  blackouts: FilaBlackoutHotelRaw[];
  // #120: aporte del vuelo del paquete (bloqueo/empaquetado) cuando se liquida un hotel a solicitud. Ausente = sin vuelo (comportamiento de siempre).
  vuelo?: { aporte: number; feeInfante: number };
  // #120: la neta de una solicitud se reparte entre personas y noches (decimales); se lleva a centavos para que el ruido de coma flotante no suba un millar al redondear la venta.
  redondeoCentavos?: boolean;
  // #90: reglas EBB / Long Stay del hotel y fecha de reserva que entrega el SERVIDOR (fechaNegocio). Sin reglas = tarifa base de siempre.
  reglasDescuento?: ReglaDescuentoHotel[];
  fechaReserva?: string;
};

export type ResultadoHotelFechas = {
  combos: ComboCotizado[]; destinoNombre: string | null; hotelNombre: string | null; minNoches: number; moneda: string;
  // #90: descuento EBB/Long Stay aplicado a la neta hotelera de esta estadía (null = ninguno).
  descuentoHotel?: DescuentoAplicado | null;
  // Entrega 5: alguna acomodación no se vende porque una promoción coincide con EBB / Long Stay sin configuración (o con
  // configuraciones contradictorias). Texto para quien cotiza; nunca se elige un descuento implícito.
  precedenciaSinResolver?: string;
  // Servicios incluidos con cobro POR GRUPO: NO están dentro de `combos`
  // (su costo depende del pax, que este motor no conoce). Quien sí conoce el
  // pax les suma el cargo con `cargoGrupoIncluido`; quien no, muestra la marca
  // "no es precio final". Vacío = el precio publicado es final.
  serviciosGrupoIncluidos: ServicioGrupoIncluido[];
  // Incluidos SIN tarifa vigente en esta fecha: se OMITEN (no se cobran, no se listan en «Incluye»/documentos, no generan costo ni CxP) y el hotel se ofrece igual.
  serviciosOmitidos?: { servicioId: number; nombre: string; motivo: string }[];
  // Incluidos que SÍ se incluyen y cobran en esta fecha (los demás del paquete se omitieron): base del «Incluye» por salida.
  serviciosEfectivos?: { servicioId: number; nombre: string }[];
  // Un incluido con franjas horarias o vigencias ambiguas es un error de configuración (no una omisión): mensaje legible para quien cotiza.
  errorServiciosIncluidos?: string;
  // Insumos con los que el motor compuso los precios de esta evaluación (markup, impuesto, vuelo y neto por persona de cada servicio incluido por persona). Solo se EXPONEN
  // —ningún importe cambia— para que la cotización conserve su composición; el neto de hotel por acomodación sale de `combos[].netos`.
  composicionBase?: Omit<BaseMotor, "netos" | "pvps">;
};

/**
 * Evalúa un hotel/paquete para UNA fecha/duración — PURA, sin I/O. Lógica
 * idéntica a la que tenía `liquidarHotelPaquete` (cotizar.ts) antes de este
 * refactor: temporada noche por noche, blackout total/parcial (por
 * categoría/acomodación), filtro de categorías/régimen del armado, servicios
 * incluidos horneados en el PVP, min_noches de la temporada de entrada.
 */
export function evaluarHotelPorFechas(
  datos: DatosHotelPaquete,
  fechaIda: string,
  numNoches: number
): ResultadoHotelFechas | null {
  if (numNoches <= 0) return null;
  const pctMk = Number(datos.paquete.pct_mk) || 0;
  const impuesto = Number(datos.paquete.impuesto_fijo) || 0;
  const destinoNombre = datos.paquete.destino_nombre;

  // #127: la regla de cierre general vive en UN solo módulo (lib/tarifario/cierresHotel.ts), el mismo que usan la generación, la vitrina y la venta.
  const cierres = resolverCierresEstadia(datos.blackouts, fechaIda, numNoches);
  const cierreTotal = cierres.totalCerrado;
  const reglasCierre = cierres.cubren;
  const estaCerrada = (categoria: string, acom: string) => cierres.cerrada(categoria, acom);
  const monedaHotel = (datos.armadoHotel?.hotel_moneda ?? "COP") === "USD" ? "USD" : "COP";
  if (cierreTotal) return { combos: [], destinoNombre, hotelNombre: datos.armadoHotel?.hotel_nombre ?? null, minNoches: 1, moneda: monedaHotel, serviciosGrupoIncluidos: [] };
  const filtroCat = datos.armadoHotel?.categorias ?? null;
  const filtroReg = datos.armadoHotel?.regimenes ?? null;
  const hotelNombre = datos.armadoHotel?.hotel_nombre ?? null;
  const temporadas: TemporadaRango[] = datos.temporadas.map(toTemporadaRango);
  // #90: un solo descuento (el mayor %) sobre la neta hotelera, antes del markup. Aplica igual a adultos y menores.
  const descuentoHotel = resolverDescuentoHotel(datos.reglasDescuento, { fechaReserva: datos.fechaReserva ?? hoyISO(), fechaIda, numNoches });
  const ctxPrecedencia = { reglas: datos.reglasDescuento, fechaReserva: datos.fechaReserva ?? hoyISO() };
  let precedenciaSinResolver: string | undefined;

  let aporteServ = 0;
  let aporteServMenor = 0; // igual que aporteServ pero con el precio de infante de cada servicio
  // Los mismos aportes SIN asistencia: la asistencia no cuenta como cargo para decidir si aplica el PVP fijo del infante.
  let aporteServSinAsis = 0;
  let aporteServMenorSinAsis = 0;
  // Incluidos con cobro POR GRUPO: se apartan (no se pueden hornear por
  // persona) y viajan en el resultado para que quien conozca el pax les sume
  // el cargo real — ver `cargoGrupoIncluido` en serviciosPaquete.ts.
  const serviciosGrupoIncluidos: ServicioGrupoIncluido[] = [];
  let errorServiciosIncluidos: string | undefined;
  const serviciosOmitidos: { servicioId: number; nombre: string; motivo: string }[] = [];
  const serviciosEfectivos: { servicioId: number; nombre: string }[] = [];
  const composicionServicios: BaseMotor["servicios"] = [];
  for (const s of datos.serviciosIncluidos) {
    if (!s.incluido) continue;
    // La vigencia del día de ida decide el precio por persona o los rangos de grupo (un traslado sin vigencia: su tarifa base).
    const modoInc = s.modo === "grupo" ? "grupo" : "persona";
    const inc = s.vigencias ? incluidoPorUnidades({ ...s.vigencias, liquidacion: s.liquidacion ?? s.vigencias.liquidacion }, modoInc, fechaIda, fechaIda, numNoches) : null;
    if (!inc) { errorServiciosIncluidos ??= `No se cargaron las vigencias del servicio incluido «${s.nombre ?? s.servicio_id}».`; continue; }
    if (!inc.ok) {
      if (incluidoSeOmite(inc)) serviciosOmitidos.push({ servicioId: s.servicio_id, nombre: s.nombre ?? "Servicio", motivo: inc.error });
      else errorServiciosIncluidos ??= inc.error;
      continue;
    }
    serviciosEfectivos.push({ servicioId: s.servicio_id, nombre: s.nombre ?? "Servicio" });
    if (s.modo === "grupo") {
      serviciosGrupoIncluidos.push({
        servicioId: s.servicio_id,
        nombre: s.nombre ?? "Servicio",
        categoria: normalizarCategoriaServicio(s.categoria),
        liquidacion: s.liquidacion,
        proveedorId: s.proveedor_id,
        rangos: inc.rangos,
        unidades: inc.unidades,
      });
      continue;
    }
    if (inc.netoPersona == null) continue;
    const factorServ = factorLiquidacion(s.liquidacion, numNoches);
    // Total por persona de la estadía: suma de sus unidades día/noche (o el neto único × factor); el markup es lineal, así que se aplica al total.
    const netoTot = netoTotalPersona(inc, factorServ), netoTotMenor = netoTotalPersona(inc, factorServ, true);
    const tramos = tramosDeUnidades(inc.unidades);
    composicionServicios.push({ nombre: s.nombre ?? "Servicio", neto: netoTot, netoMenor: netoTotMenor, ...(tramos ? { tramos } : {}) });
    aporteServ += marcar(netoTot, pctMk);
    const menorServ = marcar(netoTotMenor, pctMk);
    aporteServMenor += menorServ;
    if (normalizarCategoriaServicio(s.categoria) !== "asistencia") {
      aporteServSinAsis += marcar(netoTot, pctMk);
      aporteServMenorSinAsis += menorServ;
    }
  }
  if (errorServiciosIncluidos) return { combos: [], destinoNombre, hotelNombre: datos.armadoHotel?.hotel_nombre ?? null, minNoches: 1, moneda: monedaHotel, serviciosGrupoIncluidos: [], errorServiciosIncluidos };
  // PVP fijo del infante (sin vuelo en este cálculo): reemplaza el precio completo solo sin cargo de servicios atribuible.
  const fijoInfante = datos.paquete.pvp_infante_fijo ?? null;
  const hayGrupoIncluido = serviciosGrupoIncluidos.length > 0;
  const aporteVueloSol = Number(datos.vuelo?.aporte) || 0;
  const feeInfanteSol = Number(datos.vuelo?.feeInfante) || 0;
  const fijoMayor2 = aplicaPvpInfanteFijo(fijoInfante, { vuelo: aporteVueloSol, servicios: aporteServSinAsis, grupoIncluido: hayGrupoIncluido, menorDeDos: false }) ? Number(fijoInfante) : null;
  const fijoMenor2 = aplicaPvpInfanteFijo(fijoInfante, { vuelo: feeInfanteSol, servicios: aporteServMenorSinAsis, grupoIncluido: hayGrupoIncluido, menorDeDos: true }) ? Number(fijoInfante) : null;

  const grupos = new Map<string, Map<string, FilaTarifaHotelRaw>>();
  for (const r of datos.tarifas) {
    const cat = (r.tipo_habitacion as string) ?? "";
    const reg = (r.alimentacion as string) ?? "";
    const key = `${cat}|||${reg}`;
    if (!grupos.has(key)) grupos.set(key, new Map());
    grupos.get(key)!.set(claveFilaTarifa(r), r); // #43/#60: nombre, o nombre + grupo de días
  }

  const combos: ComboCotizado[] = [];
  for (const [key, tempMap] of grupos) {
    const [categoria, regimen] = key.split("|||");
    if (filtroCat && filtroCat.length && !filtroCat.includes(categoria)) continue;
    if (filtroReg && filtroReg.length && !filtroReg.includes(regimen)) continue;
    const precios: Record<string, number> = {};
    const netos: Record<string, number> = {};
    const preciosMenor2: Record<string, number> = {};
    const preciosSinFijo: Record<string, number> = {};
    const preciosMenor2SinFijo: Record<string, number> = {};
    const temporadasTarifaPorAcom: Record<string, string[]> = {};
    const temporadasCondicionPorAcom: Record<string, string[]> = {};
    // Filas de esta combinación categoría/régimen marcadas como PRECIO FINAL
    // AUTORITATIVO (migración 179 — promoción Dubai con su descuento/
    // suplemento/edades propios ya horneados) — se pasa a los dos liquidadores
    // de abajo para que nunca recalculen el descuento desde la base. Vacío en
    // filas legacy/base (comportamiento histórico sin cambios).
    const precioFinalTemporadas = new Set<string>();
    for (const k of clavesPrecioFinal(tempMap)) precioFinalTemporadas.add(k);
    const basePromoPorClave = basesPromoDeFilas(tempMap);
    const netosHabitacion: Record<string, { ocupantes: number; total: number; descuento: number }> = {};
    const descuentoPorAcom: Record<string, DescuentoAplicado | null> = {};
    const promosPorAcom: Record<string, PromoAplicada[]> = {};
    const ninoGratisNoches: Partial<Record<"nino" | "nino2", NocheNinoGratis[]>> = {};
    for (const acom of ACOM_ALL) {
      const col = COL_NETO[acom];
      const netoPorTemporada = netosDeColumna(tempMap, col);
      const esRoom = acom !== "nino" && acom !== "nino2" && acom !== "infante";
      let costoHotel: number | null;
      let temporadasAcom: string[] = [];
      let temporadasCondicionAcom: string[] = [];
      // Entrega 5: la precedencia promoción / EBB / Long Stay decide el descuento (y si la promoción entra) por acomodación.
      const ocupantes = esRoom ? datos.armadoHotel?.hotel_pax_tarifa?.[acom] ?? PAX_TARIFA_DEFAULT[acom as AcomRoom] : undefined;
      const lp = liquidarConPrecedencia({ fechaIda, numNoches, temporadas, netoPorTemporada, regimen, precioFinalTemporadas, basePromoPorClave, acomodacion: acom, ocupantes }, ctxPrecedencia);
      if (lp && !lp.ok) { precedenciaSinResolver ??= lp.detalle; continue; }
      const descAcom = lp ? lp.descuento : descuentoHotel;
      if (!mismoDescuento(descAcom, descuentoHotel)) descuentoPorAcom[acom] = descAcom;
      if (esRoom) {
        const r = lp?.r ?? null;
        costoHotel = r?.total ?? null;
        if (r?.habitacion) netosHabitacion[acom] = r.habitacion;
        if (r) {
          temporadasAcom = r.temporadasTarifa;
          promosPorAcom[acom] = promocionesAplicadasDe(r.procedencia, temporadas, r.nochesPorGanadora);
          // Unión de la identidad de EDAD (temporadaTarifa/base) con la
          // identidad de la VIGENCIA GANADORA de cada noche (temporadaGanadora,
          // vía `procedencia`, ya deduplicada) — ver el comentario largo en
          // `ComboCotizado.temporadasCondicionPorAcom` (arriba en este archivo).
          temporadasCondicionAcom = [...new Set([...r.temporadasTarifa, ...r.procedencia.map((p) => p.temporadaGanadora)])];
        }
      } else {
        costoHotel = lp?.r.total ?? null;
        if ((acom === "nino" || acom === "nino2") && lp?.r.ninoGratisNoches?.length) {
          // F1: lo PAGADERO tras la promoción de estadía (el motor ya lo reparte entre las noches) y con EBB/Long Stay + redondeo aplicados al TOTAL de la promoción, igual que `costoHotel` de la clase.
          ninoGratisNoches[acom] = ajustarNochesNinoGratis(lp.r.ninoGratisNoches, (suma) => {
            const neto = aplicarDescuentoNeta(suma, descAcom, monedaHotel);
            return datos.redondeoCentavos ? Math.round(neto * 100) / 100 : neto;
          });
        }
      }
      if (costoHotel == null) continue;
      costoHotel = aplicarDescuentoNeta(costoHotel, descAcom, monedaHotel);
      if (datos.redondeoCentavos) costoHotel = Math.round(costoHotel * 100) / 100;
      if (esRoom && costoHotel <= 0) continue;
      // Reparto exacto (T.3): el neto de la HABITACIÓN se descuenta y redondea una sola vez sobre su total;
      // la tarifa por persona de arriba solo alimenta el precio de venta por persona (redondeo de venta de siempre).
      const nh = netosHabitacion[acom];
      if (nh) {
        let tot = aplicarDescuentoNeta(nh.total, descAcom, monedaHotel);
        if (datos.redondeoCentavos) tot = Math.round(tot * 100) / 100;
        netosHabitacion[acom] = { ...nh, total: tot };
      }
      const t = componerTarifa({ aporteHotel: marcar(costoHotel, pctMk), aporteServicios: aporteServ, aporteVuelo: aporteVueloSol, impuesto, moneda: monedaHotel });
      precios[acom] = acom === "infante" && fijoMayor2 != null ? fijoMayor2 : t.pvp;
      if (acom === "infante" && fijoMayor2 != null) preciosSinFijo.infante = t.pvp;
      netos[acom] = costoHotel;
      if (!esRoom) {
        const normalMenor2 = precioMenorDeDos({ aporteHotel: marcar(costoHotel, pctMk), aporteServiciosMenor: aporteServMenor, feeInfante: feeInfanteSol, moneda: monedaHotel });
        preciosMenor2[acom] = acom === "infante" && fijoMenor2 != null ? fijoMenor2 : normalMenor2;
        if (acom === "infante" && fijoMenor2 != null) preciosMenor2SinFijo.infante = normalMenor2;
      }
      if (esRoom) { temporadasTarifaPorAcom[acom] = temporadasAcom; temporadasCondicionPorAcom[acom] = temporadasCondicionAcom; }
    }
    // Infante (migración 226): un hotel sin tarifa de infante para este combo
    // NO deja al menor de 2 años gratis en silencio — se publica la fila con
    // hotel $0 para que los servicios incluidos con su precio de infante (y el
    // vuelo, cuando lo hay) se cobren igual. Solo si el combo tiene alguna
    // habitación y el hotel acepta niños.
    if (precios.infante == null && !datos.armadoHotel?.hotel_adults_only && ACOM_ROOMS_ALL.some((a) => precios[a] != null)) {
      const normalMayor2 = componerTarifa({ aporteHotel: 0, aporteServicios: aporteServ, aporteVuelo: aporteVueloSol, impuesto, moneda: monedaHotel }).pvp;
      const normalMenor2 = precioMenorDeDos({ aporteHotel: 0, aporteServiciosMenor: aporteServMenor, feeInfante: feeInfanteSol, moneda: monedaHotel });
      precios.infante = fijoMayor2 ?? normalMayor2;
      netos.infante = 0;
      preciosMenor2.infante = fijoMenor2 ?? normalMenor2;
      if (fijoMayor2 != null) preciosSinFijo.infante = normalMayor2;
      if (fijoMenor2 != null) preciosMenor2SinFijo.infante = normalMenor2;
    }
    if (Object.keys(precios).length) combos.push({ categoria, regimen, precios, netos, preciosMenor2, preciosSinFijo, preciosMenor2SinFijo, temporadasTarifaPorAcom, temporadasCondicionPorAcom,
      ...(Object.keys(netosHabitacion).length ? { netosHabitacion } : {}), ...(Object.keys(descuentoPorAcom).length ? { descuentoPorAcom } : {}),
      ...(Object.keys(promosPorAcom).length ? { promosPorAcom } : {}),
      ...(Object.keys(ninoGratisNoches).length ? { ninoGratisNoches } : {}) });
  }
  if (reglasCierre.length) {
    for (const c of combos) {
      for (const a of Object.keys(c.precios)) {
        if (estaCerrada(c.categoria, a)) { delete c.precios[a]; delete c.netos?.[a]; delete c.preciosMenor2?.[a]; delete c.preciosSinFijo?.[a]; delete c.preciosMenor2SinFijo?.[a]; delete c.temporadasTarifaPorAcom?.[a]; delete c.temporadasCondicionPorAcom?.[a]; delete c.promosPorAcom?.[a]; if (a === "nino" || a === "nino2") delete c.ninoGratisNoches?.[a]; }
      }
    }
  }
  const combosF = combos.filter((c) => Object.keys(c.precios).some((a) => a !== "nino" && a !== "nino2" && a !== "infante"));
  return { combos: combosF, destinoNombre, hotelNombre, minNoches: minNochesAplicable(temporadas, fechaIda), moneda: monedaHotel, descuentoHotel, serviciosGrupoIncluidos, serviciosEfectivos, ...(precedenciaSinResolver ? { precedenciaSinResolver } : {}), ...(serviciosOmitidos.length ? { serviciosOmitidos } : {}),
    composicionBase: { pctMk, impuesto, vuelo: aporteVueloSol, vueloNeto: null, feeInfante: feeInfanteSol, servicios: composicionServicios, fijo: { mayor2: fijoMayor2 != null, menor2: fijoMenor2 != null } } };
}

// ── Condición de pago del hotel para un rango de fechas (badge, solo lectura) ──
//
// Deliberadamente SEPARADA de `evaluarHotelPorFechas`: esa función es el
// motor de PRECIO (probado exhaustivamente, byte a byte igual desde el
// refactor) y no se toca para agregar esto. La condición de pago de una
// temporada es intrínseca al RANGO DE FECHAS de la vigencia (no varía por
// categoría/régimen — la tarifa neta sí, la condición comercial no), así que
// se resuelve UNA sola vez por hotel+estadía, no por combo.
export type CondicionHotelFechas = {
  condicionPagoTipo: CondicionTipo;
  pctInicial: number | null;
  diasSaldo: number | null;
  /** true = no reembolsable Y no endosable (siempre las dos juntas, ver `restriccionImplicitaHotel`). */
  restringido: boolean;
};

/**
 * Condición de pago comercial vigente para un hotel en `[fechaIda, fechaRegreso)`
 * — SOLO para mostrarla al usuario (badge en booking/carrito), NUNCA para
 * calcular precio. Reutiliza el MISMO motor puro que congela la condición en
 * el contrato al reservar (`lib/contrato/congelarCondicionesContrato.ts`,
 * Rama B / PR #282: `condicionHotelEstadia` + `barridoRestriccionEstadia`),
 * así que el badge que ve el usuario ANTES de reservar es exactamente la
 * misma condición que queda congelada en el contrato después — una sola
 * fórmula, nunca dos criterios distintos que puedan divergir.
 *
 * Devuelve `null` — nunca una condición neutra inventada — si ninguna
 * temporada de este hotel trae `id`/fechas/`condicion_pago_tipo` completos
 * (dato incompleto: mismo criterio que `vigenciasCondicionDeHotel`). Si SÍ
 * hay vigencias pero ninguna cubre las noches pedidas (huecos/temporadas
 * futuras), resuelve a la condición neutra real (`sin_condicion`, sin
 * restricción) — es la respuesta correcta, no un dato faltante.
 *
 * `fechaPago` (default: hoy real) solo afecta el bump de cierre de
 * `anticipo_saldo` (dentro de los últimos `diasSaldo` días antes del viaje ya
 * no se acepta saldo, se exige el 100%) — igual mecánica que
 * `condicionHotelEstadia`. Se expone explícito para que las pruebas nunca
 * dependan de la fecha real del sistema (mismo criterio que el resto de
 * `pruebas/liquidacionHotel.test.ts`).
 *
 * ⚠️ LIMITACIÓN CONOCIDA — `regimen_restringido` (heredada de Rama B/PR #282,
 * no nueva de este cambio): el motor de PRECIO (`entradasNoche` en
 * `lib/calc/paquetes.ts`) sí filtra las vigencias de una noche por régimen
 * (`t.regimen_restringido == null || t.regimen_restringido === regimen`) —
 * un hotel puede tener una vigencia "PC" y otra "PAM" solapadas en las mismas
 * fechas, cada una con su propia condición de pago. Esta función NO recibe
 * régimen/categoría y evalúa TODAS las vigencias que cubran el rango de
 * fechas sin filtrar por régimen, así que puede devolver la condición de una
 * vigencia restringida a un régimen distinto al que el usuario está
 * cotizando (caso reportado: vigencia restringida a PC aparece como badge al
 * generar PAM). Corregirlo de raíz requeriría pasar régimen/categoría hasta
 * acá y decidir el criterio de "más exigente" por combo, no por hotel+fechas
 * — se deja fuera de alcance de este cambio (ver "Pendiente" en el PR); el
 * badge hereda la misma imprecisión que ya tiene el congelado del contrato.
 */
export function condicionHotelFechas(
  temporadas: FilaTemporadaHotelRaw[],
  estadia: { fechaIda: string; fechaRegreso: string },
  fechaPago?: string,
): CondicionHotelFechas | null {
  const vigencias: VigenciaHotelCondicion[] = [];
  for (const t of temporadas) {
    if (t.id == null || t.fecha_inicio == null || t.fecha_fin == null || t.condicion_pago_tipo == null) continue;
    const fila: HotelTemporadaCatalogo = {
      id: t.id,
      nombre: t.nombre,
      fecha_inicio: t.fecha_inicio,
      fecha_fin: t.fecha_fin,
      condicion_pago_tipo: t.condicion_pago_tipo,
      condicion_pago_pct_inicial: t.condicion_pago_pct_inicial ?? null,
      condicion_pago_dias_saldo: t.condicion_pago_dias_saldo ?? null,
    };
    vigencias.push(condicionDeVigenciaHotel(fila));
  }
  if (!vigencias.length) return null;
  const exigencia = condicionHotelEstadia(estadia, vigencias, { fechaPago });
  const barrido = barridoRestriccionEstadia(estadia, vigencias);
  return {
    condicionPagoTipo: exigencia.tipo,
    pctInicial: exigencia.pctInicial,
    diasSaldo: exigencia.diasSaldo,
    restringido: barrido.tocaRestriccion,
  };
}

// ── Sugerencias de fecha ────────────────────────────────────────────────
export type SugerenciaFecha = { fechaIda: string; fechaRegreso: string; noches: number; etiqueta: string };

// Composición (habitaciones + menores) opcional: cuando el llamador ya la
// conoce (búsqueda general — `buscarHoteles`), una sugerencia solo es real
// si ADEMÁS de tener tarifa, esa composición cabe — nunca una fecha con
// tarifa pero incompatible con Adults Only, capacidad de habitación o la
// tarifa de niño/infante que hace falta. Cuando no se conoce todavía (el
// selector por fechas de UN hotel, antes de elegir habitaciones), se omite
// y la sugerencia solo exige "al menos un combo cotizable".
export type ComposicionSugerencia = {
  adultosDeclarados: number;
  habitacionesConsultadas: HabitacionConsultada[];
  // #102 — búsqueda general: cuántas habitaciones; cada hotel reparte las suyas con su propia configuración
  // (`reglasAcom`). `habitacionesConsultadas` queda vacío en ese modo.
  numHabitaciones?: number;
  reglasAcom?: AcomConfig[];
  edadesMenores: number[];
  // Filas CRUDAS de `tarifa_hotel` ya cargadas (`datos.tarifas`, nunca una
  // consulta nueva) + la regla general del hotel — la regla de edad efectiva
  // se resuelve POR COMBO (categoría/régimen), acá abajo, a partir de las
  // acomodaciones realmente consultadas — nunca un único umbral fijo para
  // todo el hotel (eso era `edadInfanteMax`/`edadNinoMax`, reemplazados).
  filasTarifa: FilaTarifaHotelEdadCruda[];
  generalEdad: ReglaEdadGeneralParcial;
  adultsOnly: boolean;
};

function compatibleConComposicion(resultado: ResultadoHotelFechas, comp: ComposicionSugerencia): boolean {
  if (comp.adultsOnly && comp.edadesMenores.length > 0) return false;
  if (comp.numHabitaciones != null) {
    // Solo factibilidad de la composición (sin el cargo de servicios por grupo): mismo motor que la búsqueda.
    return evaluarComposicionHotel({
      res: { combos: resultado.combos, serviciosGrupoIncluidos: [] }, filasTarifa: comp.filasTarifa, pctMk: 0, numNoches: 1,
      adultos: comp.adultosDeclarados, edades: comp.edadesMenores, reglasAcom: comp.reglasAcom ?? [], generalEdad: comp.generalEdad,
      numHabitaciones: comp.numHabitaciones, soloFactibilidad: true,
    }).combos.length > 0;
  }
  const porAcom = new Map<AcomRoom, number>();
  for (const h of comp.habitacionesConsultadas) porAcom.set(h.acom, (porAcom.get(h.acom) ?? 0) + 1);

  for (const combo of resultado.combos) {
    // Regla de edad EFECTIVA de ESTE combo, a partir de SOLO las temporadas
    // que liquidaron las acomodaciones REALMENTE consultadas (nunca la unión
    // global del combo) — falla cerrado (fila faltante/duplicada/override
    // parcial/reglas distintas) descarta ESTE combo, nunca cae al fallback
    // general por accidente.
    const temporadasUsadas = new Set<string>();
    for (const acom of porAcom.keys()) for (const t of combo.temporadasTarifaPorAcom?.[acom] ?? []) temporadasUsadas.add(t);
    // O3: sin menores la regla de edad es irrelevante; con menores y sin la configuración de edades del hotel (obligatoria) no se sugiere nada.
    const rRegla = comp.edadesMenores.length > 0
      ? resolverReglaEdadEstadiaSegura({
        filas: comp.filasTarifa, categoria: combo.categoria, regimen: combo.regimen,
        temporadasUsadas, general: comp.generalEdad,
      })
      : { ok: true as const, regla: REGLA_SIN_MENORES };
    if (!rRegla.ok) continue;

    // `distribuirPorHabitaciones` valida SIEMPRE (no solo cuando hay menores):
    // también es la única fuente de verdad de "¿la cantidad de adultos
    // declarada cuadra con las habitaciones elegidas?" (adultosDeclarados vs.
    // Σ pax_tarifa) y de la coherencia de configuración de cada habitación —
    // un problema de capacidad/configuración es de COMPOSICIÓN, ninguna fecha
    // lo arregla, así que nunca debe colarse una sugerencia cuando esto falla.
    const rClasif = comp.edadesMenores.length > 0
      ? clasificarMenoresPorEdad(comp.edadesMenores, rRegla.regla.infanteMax, rRegla.regla.ninoMax)
      : { ok: true as const, c: { ninos: 0, infantes: 0 } };
    if (!rClasif.ok) continue;
    const rDist = distribuirPorHabitaciones({
      adultosDeclarados: comp.adultosDeclarados, ninos: rClasif.c.ninos, infantes: rClasif.c.infantes,
      habitaciones: comp.habitacionesConsultadas,
    });
    if (!rDist.ok) continue;
    const menoresTotales: ClasificacionMenores = { infantes: rDist.totales.infantes, nino: rDist.totales.nino, nino2: rDist.totales.nino2 };
    const errTarifa = verificarTarifasMenoresDisponibles(menoresTotales, { nino: combo.precios["nino"] != null, nino2: combo.precios["nino2"] != null });
    if (errTarifa) continue;
    let ok = true;
    for (const acom of porAcom.keys()) { if (combo.precios[acom] == null) { ok = false; break; } }
    if (ok) return true;
  }
  return false;
}

/** Suma `dias` días a una fecha ISO (yyyy-mm-dd). */
export function addDiasISO(fechaISO: string, dias: number): string {
  const t = new Date(`${fechaISO}T00:00:00`).getTime() + dias * MS_DIA;
  return new Date(t).toISOString().slice(0, 10);
}

// Techo ESTRICTO de candidatos evaluados por hotel — nunca un barrido diario
// sin límite. `PASOS_DIARIOS` es un barrido local ACOTADO (2 semanas,
// bidireccional) para encontrar fechas cercanas primero (lo que de verdad
// quiere el cliente); `PASOS_SEMANALES` extiende la búsqueda hasta el
// horizonte en saltos de 7 días (también bidireccional). Ambos son semillas
// de BARRIDO — nunca se aceptan sin pasar por `evaluarHotelPorFechas` (el
// motor real), y nunca desplazan a una semilla ESTRUCTURAL (ver más abajo).
const MAX_CANDIDATOS = 60;
const PASOS_DIARIOS = 13;
const PASOS_SEMANALES = 50;

function distanciaDiasFirmada(fecha: string, referencia: string): number {
  return Math.round(
    (new Date(`${fecha}T00:00:00`).getTime() - new Date(`${referencia}T00:00:00`).getTime()) / MS_DIA
  );
}

/**
 * Compara dos fechas ISO por CERCANÍA a `referencia` — nunca por orden
 * cronológico simple (ronda 2, defecto real corregido: `candidatosFecha`
 * ordenaba `[...set].sort()`, así que una temporada vieja-pero-todavía-
 * futura podía aparecer antes que una fecha a un solo día de la solicitada).
 * Criterio: 1) menor distancia absoluta en días gana; 2) en empate, la fecha
 * POSTERIOR a `referencia` gana (más útil para replanificar el viaje que una
 * que ya casi pasó); 3) último desempate, orden ISO determinista.
 */
export function compararPorCercania(a: string, b: string, referencia: string): number {
  const da = Math.abs(distanciaDiasFirmada(a, referencia));
  const db = Math.abs(distanciaDiasFirmada(b, referencia));
  if (da !== db) return da - db;
  const posA = a > referencia;
  const posB = b > referencia;
  if (posA !== posB) return posA ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Candidatas de fecha de ida — semillas ACOTADAS, sin duplicados, dentro de
 * [ventanaInicio, ventanaFin], nunca la fecha ya solicitada, ordenadas por
 * CERCANÍA a `fechaIdaSolicitada` (ver `compararPorCercania`). Dos familias
 * de semillas, con prioridad estricta entre ellas (ronda 2, reestructurado):
 *
 * 1) ESTRUCTURALES (inicio de cada rango de cobertura de temporada, fin+1 de
 *    cada black-out de temporada/hotel) — SIEMPRE entran primero, sin que el
 *    barrido las desplace: una temporada corta y lejana solo existe en este
 *    candidate-set por su fecha de inicio, y ningún salto diario/semanal
 *    garantiza caer justo dentro de ella. `compra_inicio` NUNCA es semilla:
 *    es vigencia de COMPRA (cuándo se puede reservar), no una fecha para
 *    HOSPEDARSE — presentarla como tal sugeriría una fecha de viaje sin
 *    relación real con la disponibilidad de esa noche (puede influir en la
 *    validación del motor, pero nunca como semilla de viaje por sí sola).
 * 2) BARRIDO (diario cercano bidireccional + saltos semanales bidireccionales
 *    hasta el horizonte) — solo llena lo que sobra del cupo después de las
 *    estructurales, nunca las desplaza.
 *
 * Ninguna de las dos familias se devuelve "tal cual" como sugerencia: son
 * solo semillas — cada candidata pasa después por `evaluarHotelPorFechas`
 * (el motor real) en `generarSugerenciasFechas`.
 */
export function candidatosFecha(
  datos: DatosHotelPaquete,
  fechaIdaSolicitada: string,
  ventanaInicio: string,
  ventanaFin: string
): string[] {
  const dentro = (f: string | null | undefined): f is string =>
    !!f && f >= ventanaInicio && f <= ventanaFin && f !== fechaIdaSolicitada;
  const porCercania = (a: string, b: string) => compararPorCercania(a, b, fechaIdaSolicitada);

  const estructurales = new Set<string>();
  for (const t of datos.temporadas) {
    const rangos = normRangos(t.rangos);
    const base = rangos.length ? rangos : (t.fecha_inicio && t.fecha_fin ? [{ fecha_inicio: t.fecha_inicio, fecha_fin: t.fecha_fin }] : []);
    for (const r of base) if (dentro(r.fecha_inicio)) estructurales.add(r.fecha_inicio);
    for (const b of normRangos(t.blackouts)) { const f = addDiasISO(b.fecha_fin, 1); if (dentro(f)) estructurales.add(f); }
  }
  for (const b of datos.blackouts) { const f = addDiasISO(b.fecha_fin, 1); if (dentro(f)) estructurales.add(f); }

  const barrido = new Set<string>();
  for (let i = 1; i <= PASOS_DIARIOS; i++) {
    const adelante = addDiasISO(fechaIdaSolicitada, i); if (dentro(adelante)) barrido.add(adelante);
    const atras = addDiasISO(fechaIdaSolicitada, -i); if (dentro(atras)) barrido.add(atras);
  }
  for (let i = 1; i <= PASOS_SEMANALES; i++) {
    const adelante = addDiasISO(fechaIdaSolicitada, i * 7); if (dentro(adelante)) barrido.add(adelante);
    const atras = addDiasISO(fechaIdaSolicitada, -i * 7); if (dentro(atras)) barrido.add(atras);
  }

  // Las estructurales entran primero (sin que el barrido las desplace); si
  // por sí solas ya llenan el cupo se priorizan también por cercanía. El
  // barrido solo agrega lo que sobra, sin duplicar una fecha ya incluida.
  const resultado = [...estructurales].sort(porCercania).slice(0, MAX_CANDIDATOS);
  if (resultado.length < MAX_CANDIDATOS) {
    const yaIncluidas = new Set(resultado);
    const restante = MAX_CANDIDATOS - resultado.length;
    const extra = [...barrido].filter((f) => !yaIncluidas.has(f)).sort(porCercania).slice(0, restante);
    resultado.push(...extra);
  }
  return resultado.sort(porCercania);
}

const MESES_ES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function etiquetaRango(fechaIda: string, fechaRegreso: string, noches: number, extendida: boolean): string {
  const iM = Number(fechaIda.slice(5, 7)) - 1, iD = Number(fechaIda.slice(8, 10));
  const rM = Number(fechaRegreso.slice(5, 7)) - 1, rD = Number(fechaRegreso.slice(8, 10));
  const rango = iM === rM ? `${iD}–${rD} ${MESES_ES[iM]}` : `${iD} ${MESES_ES[iM]} – ${rD} ${MESES_ES[rM]}`;
  const nochesTxt = `${noches} noche${noches === 1 ? "" : "s"}`;
  return extendida ? `${rango} · ${nochesTxt} (mínimo del hotel)` : `${rango} · ${nochesTxt}`;
}

export const MAX_SUGERENCIAS_FECHAS = 4;
export const HORIZONTE_DIAS_SUGERENCIAS = 365;

/**
 * Hasta `maxSugerencias` fechas REALES (validadas por `evaluarHotelPorFechas`,
 * nunca solo por límites de temporada) donde este hotel/paquete SÍ tiene
 * tarifa — para cuando la fecha pedida por el cliente no tiene. Preserva la
 * duración solicitada cuando es posible; si la temporada de la fecha
 * candidata exige más noches, sugiere esa duración mínima con la etiqueta
 * indicándolo. Solo fechas futuras dentro de [hoy, fecha_viaje_fin del
 * paquete o 12 meses — lo que ocurra primero], ordenadas de la más cercana a
 * la más lejana, sin duplicados.
 */
export function generarSugerenciasFechas(args: {
  datos: DatosHotelPaquete;
  fechaIdaSolicitada: string;
  numNochesSolicitadas: number;
  hoy?: string;
  maxSugerencias?: number;
  horizonteDias?: number;
  composicion?: ComposicionSugerencia | null;
}): SugerenciaFecha[] {
  if (args.numNochesSolicitadas <= 0) return [];
  if (args.composicion?.adultsOnly && args.composicion.edadesMenores.length > 0) return [];

  const hoy = args.hoy ?? hoyISO();
  const max = args.maxSugerencias ?? MAX_SUGERENCIAS_FECHAS;
  const horizonte = args.horizonteDias ?? HORIZONTE_DIAS_SUGERENCIAS;
  const finHorizonte = addDiasISO(hoy, horizonte);
  const fvi = args.datos.paquete.fecha_viaje_inicio;
  const fvf = args.datos.paquete.fecha_viaje_fin;
  const ventanaInicio = fvi && fvi > hoy ? fvi : hoy;
  const ventanaFin = fvf && fvf < finHorizonte ? fvf : finHorizonte;
  if (ventanaFin < ventanaInicio) return [];

  const candidatos = candidatosFecha(args.datos, args.fechaIdaSolicitada, ventanaInicio, ventanaFin);
  const sugerencias: SugerenciaFecha[] = [];

  for (const candidato of candidatos) {
    if (sugerencias.length >= max) break;
    const directa = evaluarHotelPorFechas(args.datos, candidato, args.numNochesSolicitadas);
    if (!directa) continue;

    if (directa.combos.length > 0 && args.numNochesSolicitadas >= directa.minNoches) {
      // La estancia con la duración PEDIDA nunca puede terminar después del
      // cierre de la ventana (fecha_viaje_fin del paquete, u horizonte) —
      // ronda 2, defecto real corregido: antes solo se acotaba `fechaIda`
      // contra la ventana, nunca el `fechaRegreso` resultante de sumarle las
      // noches, así que una candidata a 1–2 días del cierre "se veía" válida
      // y `cotizarPorFechas` la rechazaba igual al pulsarla.
      const fechaRegreso = addDiasISO(candidato, args.numNochesSolicitadas);
      if (fechaRegreso <= ventanaFin && (!args.composicion || compatibleConComposicion(directa, args.composicion))) {
        sugerencias.push({ fechaIda: candidato, fechaRegreso, noches: args.numNochesSolicitadas, etiqueta: etiquetaRango(candidato, fechaRegreso, args.numNochesSolicitadas, false) });
      }
      continue;
    }
    // El hotel exige más noches en esta fecha candidata que las pedidas:
    // se reintenta SOLO con el mínimo real de esa temporada (nunca menos de
    // lo pedido) — la etiqueta lo deja explícito. La EXTENSIÓN por mínimo
    // tampoco puede cruzar el cierre de la ventana (mismo defecto, mismo
    // candado que arriba).
    if (directa.minNoches > args.numNochesSolicitadas) {
      const fechaRegreso = addDiasISO(candidato, directa.minNoches);
      if (fechaRegreso > ventanaFin) continue;
      const extendido = evaluarHotelPorFechas(args.datos, candidato, directa.minNoches);
      if (extendido && extendido.combos.length > 0 && (!args.composicion || compatibleConComposicion(extendido, args.composicion))) {
        sugerencias.push({ fechaIda: candidato, fechaRegreso, noches: directa.minNoches, etiqueta: etiquetaRango(candidato, fechaRegreso, directa.minNoches, true) });
      }
    }
  }
  // Desempate final explícito (defensivo): `candidatosFecha` ya devuelve las
  // semillas ordenadas por cercanía, pero el resultado de ESTA función se
  // reordena igual para que sea correcto por construcción, no solo porque su
  // entrada ya lo esté (el rechazo por `fechaRegreso > ventanaFin` puede
  // saltarse una candidata cercana y aceptar una más lejana en su lugar).
  sugerencias.sort((a, b) => compararPorCercania(a.fechaIda, b.fechaIda, args.fechaIdaSolicitada));
  return sugerencias;
}

/**
 * Consolida las sugerencias de VARIOS hoteles en un solo resultado GLOBAL —
 * ronda 4, defecto real corregido: `sugerenciasBusquedaGeneral` (cotizar.ts)
 * antes recorría los hoteles candidatos y cortaba el bucle en cuanto el
 * PRIMER hotel aportaba 4 sugerencias (`if (sugerencias.length >= 4) break`),
 * así que un hotel evaluado DESPUÉS con una fecha mucho más cercana a la
 * solicitada nunca llegaba a evaluarse; y el resultado final se reordenaba
 * con `localeCompare` (cronológico simple), no con el criterio de cercanía
 * compartido. Esta función pura recibe el lote COMPLETO ya evaluado (un
 * arreglo por hotel, cada uno ya acotado internamente por
 * `generarSugerenciasFechas` a `MAX_SUGERENCIAS_FECHAS`), deduplica por
 * `fechaIda`+`fechaRegreso` y ordena el conjunto GLOBAL con el MISMO
 * `compararPorCercania` — nunca una fórmula de orden distinta — antes de
 * cortar a `max`.
 */
export function consolidarSugerenciasGlobales(
  porHotel: SugerenciaFecha[][],
  fechaIdaSolicitada: string,
  max: number = MAX_SUGERENCIAS_FECHAS
): SugerenciaFecha[] {
  const vistas = new Set<string>();
  const todas: SugerenciaFecha[] = [];
  for (const lote of porHotel) {
    for (const s of lote) {
      const key = `${s.fechaIda}|${s.fechaRegreso}`;
      if (vistas.has(key)) continue;
      vistas.add(key);
      todas.push(s);
    }
  }
  todas.sort((a, b) => compararPorCercania(a.fechaIda, b.fechaIda, fechaIdaSolicitada));
  return todas.slice(0, max);
}
