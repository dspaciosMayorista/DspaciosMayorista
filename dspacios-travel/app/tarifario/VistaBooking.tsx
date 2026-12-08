"use client";

import { DateInput } from "@/components/ui/DateInput";
import { CargosMenoresUnidad } from "./CargosMenoresUnidad";
import { DesgloseUnidad } from "./DesgloseUnidad";
import { MENSAJE_EDADES_HOTEL_PUBLICO, validarEdadesGeneralesHotel } from "@/lib/calc/reglaEdadTarifa";
import { useEscapeCerrar } from "@/components/ui/useEscapeCerrar";
import { useEffect, useId, useMemo, useRef, useState, useTransition, type ReactNode, type CSSProperties, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { formatMoneda } from "@/lib/utils";
import {
  Categoria, EtiquetasHotel, DescripcionHotelExpandible, UbicacionHotel, SeccionesIncluye, IncluyeSalida, IncluyeCompacto, AddonsPaquete, ReceptivoModal,
  type Receptivo, type ReceptivoModalInfo,
} from "./tarjetaHotelCompartida";
import { claveConsultaServicios, evaluarEdicionServicios, serviciosParaCarrito, type HotelParaServicios, type RecorridoServicios } from "@/lib/tarifario/servicioAdicionalPaquete";
import { serviciosDeHotel } from "@/lib/cart/vinculoServicios";
import {
  DesgloseServicios, EdicionServiciosCarrito, PISTA_EDITAR_SERVICIOS, ServiciosEnCarrito, avisoTarifaHotel, conjuntoGuardadoDe,
  etiquetaAgregarConjunto, mensajeRechazoConjunto, revalidarServicios, seleccionParaModal, useCotizacionServicios, useSeleccionServicios,
} from "./serviciosHotel";
import { ACOM_ROOMS, ACOM_ROOM_LABEL, defaultAcomConfig, textoEdadesHotel, type AcomRoom, type AcomConfig } from "@/lib/acomodaciones";
import { useCart, type HotelCartItem, type HotelCartItemBernalo, type HotelCartItemPersona, type TourCartItem, type TourSinVinculo } from "@/lib/cart/CartContext";
import { cotizarPorFechas } from "@/app/(dashboard)/dashboard/reservar/actions";
import { type BusquedaResultado, type ComboCotizado, type SugerenciaFecha } from "@/lib/reservar/cotizar";
import { CondicionHotelBadges, CondicionCompacta, type CondicionHotelBadgeData } from "@/components/cotizacion/CondicionHotelBadges";
import {
  EDAD_MENOR_MAX,
  MAX_MENORES_POR_CONSULTA,
  ajustarCantidadEdades,
  parseEdadMenor,
  clasificarMenoresPorEdad,
  verificarTarifasMenoresDisponibles,
} from "@/lib/reservar/edadesMenores";
import { contarMenoresDeDos, tarifarMenores } from "@/lib/reservar/menoresDeDos";
import { tarifaPorMenor } from "@/lib/reservar/tarifaPorMenor";
import { precioInfanteConServiciosOpcionales } from "@/lib/paquetes/pvpInfanteFijo";
import { distribuirPorHabitaciones, type HabitacionConsultada } from "@/lib/reservar/distribucionHabitaciones";
import {
  construirHabitacionesUI,
  idsHabitacionesPorConteo,
  sincronizarHabitaciones,
  ajustarCantidadEdadesHabitacion,
  establecerEdad,
  construirPayloadHabitaciones,
  validarHabitacionesOcupacion,
  type EdadesPorHabitacion,
  type HabitacionOcupacionEntrada,
} from "@/lib/reservar/ocupacionPorHabitacion";
import {
  cotizarAlojamientoBernaloPublico,
  type ResultadoCotizarAlojamientoBernaloPublico,
  type SalidaSeleccionadaBernaloEntrada,
} from "./cotizacionBernaloActions";
import type { HotelBernaloDescubierto, SalidaAereaBernalo } from "@/lib/tarifario/datosBernalo";
import type { HotelBajoSolicitud } from "@/lib/tarifario/datosSolicitud";
import { SolicitudHotelCard } from "./SolicitudHotelCard";
import { itemRestoDeSolicitud, limitarPorPaquete, MAX_SOLICITUD_POR_PAQUETE_PORTADA, NOTA_RECOMENDADOS } from "@/lib/tarifario/solicitudVista";
import { obtenerDetalleHotel } from "./detalle-actions";
import { obtenerDetalleSalida } from "./detalle-actions";
import { conCacheDetalle, claveDetalleHotel, type EstadoDetalle } from "@/lib/tarifario/detalleCliente";
import { claveComboAlcanceNormalizada } from "@/lib/tarifario/comboKey";
import { DinamicoModal, InsigniaFechasSalida } from "./DinamicoModal";
import {
  accesoCotizacionDinamica, destinosDinamicos, esOfertaDinamica, etiquetaSalidaDinamica, filaDinamicaVisibleEnPaquetes, hotelUnidadVisibleConSalida, leerSalidaElegida,
  origenesDinamicos, salidaIdsDinamicas, salidasDinamicasSelector, valorSalidaElegida, type SalidaElegida,
} from "@/lib/tarifario/dinamicoBooking";
import { claveOrigen, etiquetaOrigen } from "@/lib/iata";
import { RegimenInfo, type PlanesInfo } from "./RegimenInfo";
import { BuscadorBooking, Resultado, type EstadoBusquedaPorcion } from "./BuscadorBooking";
import { useCotizacionTarjeta, type SeleccionTarjeta } from "./TarjetaHotelFechas";
import { entradaSalida, useCotizacionSalidaModal, type CotizacionSalida } from "./cotizacionSalidaModal";
type CotizadaTarjeta = Extract<Awaited<ReturnType<typeof import("./cotizarTarjetaActions").cotizarTarjetaHotel>>, { ok: true }>;
import type { OpcionUnidadConfirmada } from "./busquedaUnidadActions";
import { claveBusquedaUnidad, claveReservaUnidad, revalidarReservaUnidad } from "@/lib/tarifario/identidadReservaUnidad";
import { BuscadorReceptivos } from "./BuscadorReceptivos";
import { TextoCategoriaHotel, TextosCategoriaProvider, type TextosCategoriaPorHotel } from "./TextoCategoriaHotel";
import { ExploraReceptivos } from "./ExploraReceptivos";
import { ModoComparativaBooking } from "@/lib/cotizacion/comparativaBooking";
import { BackgroundVideo } from "@/components/BackgroundVideo";
import { CarruselFotoHotel } from "./CarruselFotoHotel";
import { LoadingScreen } from "@/components/LoadingScreen";
import type { FilaTarifario, CapHotel } from "./TarifarioPublic";
import type { FilaResumen } from "@/lib/tarifario/resumen";
import { tieneAcomodacionResumen } from "@/lib/tarifario/resumenCliente";
import { desdeDoble, origenDesdeDoble, estadiaDesdeDoble, textoEstadiaDesde } from "@/lib/tarifario/desdeDoble";
import type { DescripcionPaqueteRaw } from "@/lib/tarifario/descripcionPaquete";
import { destinosPorcionPublica } from "@/lib/tarifario/destinosPorcion";
import { EtiquetaOferta } from "./EtiquetaOferta";
import {
  seleccionarRecomendadosGlobalInicial, seleccionarRecomendadosPorDestino, claveOferta,
  agruparOpcionesUnidadPorOferta, ofertasConPrioridad,
  type OfertaPrioridad, type GrupoOfertaUnidad,
} from "@/lib/tarifario/recomendados";
import {
  ordenarYFiltrarResto, filtrarPorFiltros, pasaFiltrosResto, filtrosVacios, filtrosEfectivos, restablecerFiltrosOcultos,
  zonasDisponibles, estrellasDisponibles,
  contarFiltrosActivos,
  type ItemResto, type OrdenResto, type FiltrosResto,
} from "@/lib/tarifario/inventarioResto";
import { esNeutra } from "@/lib/cotizacion/condicionPago";
import type { CondicionHotelFechas } from "@/lib/reservar/liquidacionHotel";
import { combinarTernario, etiquetaCondicion, etiquetaPolitica, type EvidenciaTernaria } from "@/lib/tarifario/condicionOferta";
import { personaCoincideFiltros, unidadCoincideFiltros, type FiltrosBusquedaBooking, type ComboPersonaElegido } from "@/lib/tarifario/filtrosBusqueda";
import { EtiquetaDescuentoHotel } from "@/components/cotizacion/EtiquetaDescuentoHotel";
import { EtiquetaPromocionHotel } from "@/components/cotizacion/EtiquetaPromocionHotel";
import { ArrowUpDown, SlidersHorizontal, X, PawPrint, BadgeCheck, PlaneTakeoff, PlaneLanding, CalendarClock } from "lucide-react";

const CAP_VACIA = { paxMin: null as number | null, paxMax: null as number | null, acom: [] as AcomConfig[] };

const MSG_ERROR_DETALLE_HOTEL = "No fue posible cargar el detalle en este momento. Intenta nuevamente en unos segundos.";

// Detalle de una oferta DINÁMICA (hotel + paquete): una salida = una consulta acotada (`obtenerDetalleSalida`, ya cacheada y
// validada en el servidor con los mismos filtros de vigencia), restringida a los combos de ESTE hotel. Se juntan todas las salidas
// de la oferta en un solo detalle; si alguna falla, falla el conjunto (nunca un detalle parcial presentado como completo).
async function cargarDetalleDinamico(filas: readonly FilaResumen[]): Promise<{ ok: true; filas: FilaTarifario[] } | { ok: false; error: string }> {
  const ids = salidaIdsDinamicas(filas);
  const rs = await Promise.all(ids.map((id) => obtenerDetalleSalida({ modulo: "dinamico", salidaId: id, combos: filas.filter((f) => f.salida_id === id) })));
  for (const r of rs) if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, filas: rs.flatMap((r) => (r.ok ? r.filas : [])) };
}

// ── Modelo de la vista dinámica: tarjetas por hotel, detalle con opciones ────
// `filas` de cada tarjeta son de RESUMEN (Tier 1, `FilaResumen[]`) — traen el
// precio por acomodación ya agregado (sencilla/doble/triple/multiple/nino/
// nino2), suficiente para "desde" y para el filtro de acomodación de la
// grilla. La matriz completa (con niño/niño2/infante fila por fila,
// descripción, recargo) solo llega al abrir el modal ("Ver opciones"), vía
// `obtenerDetalleHotel()` (Tier 2) — ver `abrirHotel`/`HotelModal` abajo.
type HotelCard = {
  hotelId: number;
  hotelNombre: string;
  destino: string | null;
  foto: string | null;
  desde: number | null;
  /** #43/#60 entrega 6: estadía que justifica el «desde» (porción con grupos); null = como siempre. */
  desdeEstadia?: { entrada: string; salida: string; noches: number } | null;
  estrellas: number | null;
  clasificacion: string | null;
  descripcion: string | null;
  ubicacion: string | null;
  // `hoteles.zona` (filtro "Zona" del panel del resto) — texto libre, sin
  // normalizar aquí (ver `normalizarZonaClave` en `inventarioResto.ts`).
  zona: string | null;
  video_url: string | null;
  ninoMin: number | null; ninoMax: number | null; infMin: number | null; infMax: number | null;
  adultsOnly: boolean;
  petFriendly: boolean;
  // Badge compacto "Con condiciones" (lib/tarifario/resumen.ts) — solo para
  // esta tarjeta de exploración; el detalle completo vive en modal/resultado/
  // carrito (ver CondicionCompacta).
  tieneCondicion: boolean;
  filas: FilaResumen[];
  moneda?: string | null;
  // Identidad de OFERTA (hotel+paquete) — siempre presentes: `filas` queda
  // acotada a ESE paquete (nunca un merge entre paquetes), así que
  // "Incluye/No incluye"/add-ons/condiciones de esta card son siempre del
  // paquete correcto, y el nombre del paquete se puede etiquetar en la
  // tarjeta aunque la oferta NO sea recomendada. El estado de recomendación
  // (`recomendada`, una MARCA BOOLEANA) vive en la `Tarjeta`, no acá: es una
  // propiedad de la SELECCIÓN, no de la card. Nunca un consecutivo: la
  // prioridad es un namespace por paquete y su valor autoritativo es el de
  // `armado_hoteles` para el par (paqueteId, hotelId).
  paqueteId?: number;
  paqueteNombre?: string | null;
};

// Corrección posterior (auditoría): antes se agrupaba SIEMPRE por `hotelId`
// (P1-2 original) — un mismo hotel unidad en dos paquetes distintos
// terminaba en UNA sola tarjeta con `ofertas` mezclando ambos paquetes, lo
// que impedía que "hoteles recomendados" (por paquete, migración 183)
// tratara cada oferta como independiente. Ahora `HotelUnidadCard` es, igual
// que `HotelCard`, UNA tarjeta por (hotelId, paqueteId) — `ofertas` sigue
// siendo un arreglo (compatibilidad con `HotelBernaloCotizarModal`, que ya
// soporta `ofertas.length === 1`) pero en la práctica trae SIEMPRE una sola
// entrada: la de ESE paquete. `paqueteId`/`paqueteNombre` espejan
// `HotelCard` — mismo criterio de identidad, misma etiqueta de oferta.
type HotelUnidadCard = {
  hotelId: number;
  hotelNombre: string;
  destino: string | null;
  ofertas: HotelBernaloDescubierto[];
  paqueteId?: number;
  paqueteNombre?: string | null;
  // Cierre de UX de la tarjeta unidad en modo búsqueda: SOLO presente ahí —
  // TODAS las combinaciones que el servidor CONFIRMÓ disponibles
  // (`buscarAlojamientosUnidadPorFechas`), ordenadas (la más barata primero,
  // la preseleccionada por defecto). Cuando está presente, la tarjeta se
  // pinta INLINE (`TarjetaUnidadBusqueda`: selectores + precio + "Agregar al
  // carrito", sin abrir modal ni volver a pedir fechas/ocupación). En
  // exploración queda `undefined` y la tarjeta sigue abriendo el modal de
  // siempre (ahí todavía no hay fechas/ocupación que reutilizar). Los
  // `precioVenta` que trae NUNCA son autoridad para el carrito — "Agregar al
  // carrito" revalida con `cotizarAlojamientoBernaloPublico` antes de
  // agregar (ver `TarjetaUnidadBusqueda`).
  opcionesBusqueda?: OpcionUnidadConfirmada[];
  // Combo forzado por los filtros generales de arriba (Categoría/
  // Alimentación) cuando el combo por defecto (el más barato) no los cumple
  // pero otro sí — ver `lib/tarifario/filtrosBusqueda.ts::unidadCoincideFiltros`.
  // `null`/ausente = sin filtro activo o el combo por defecto ya cumple; la
  // tarjeta preselecciona la opción más barata como siempre.
  catForzada?: string | null;
  regForzada?: string | null;
  // Contrato explícito: Categoría/Alimentación no solo deciden qué hoteles
  // aparecen — cuando están activos, ACOTAN qué opciones puede ofrecer el
  // selector interno de la tarjeta (`opcionesRestringidas`). `null`/ausente =
  // sin filtro activo, el selector sigue mostrando TODAS las `opcionesBusqueda`
  // (comportamiento de siempre) — nunca dos copias de la misma regla.
  opcionesRestringidas?: OpcionUnidadConfirmada[] | null;
};

// Una sola lista visible en la grilla — para el cliente, un hotel por unidad
// (Bernalo) no es otro tipo de producto, solo cambia su forma interna de
// cálculo. `key` es la identidad estable de React (evita colisiones entre
// las dos fuentes); el resto de la lógica (abrir el modal correcto) discrimina
// por `tipo`.
//
// La tercera rama ("busqueda") es la MISMA lista en modo búsqueda: una fila
// persona ya liquidada por el motor (`buscarHoteles`) en vez de una tarjeta de
// exploración. Antes esa fila la pintaba `BuscadorBooking` en SU propia grilla
// y esta vista volvía a pintar la suya DEBAJO — dos listas para una sola
// búsqueda. Ahora hay una sola colección y un solo lugar donde se pinta.
type Tarjeta =
  | { tipo: "persona"; key: string; card: HotelCard; recomendada?: boolean }
  | { tipo: "unidad"; key: string; hotel: HotelUnidadCard; recomendada?: boolean }
  // #120: hotel sin tarifa publicada («Tarifa y disponibilidad bajo solicitud»): sin precio, integrado entre los resultados de una búsqueda.
  | { tipo: "solicitud"; key: string; hotel: HotelBajoSolicitud }
  | {
      tipo: "busqueda"; key: string; r: BusquedaResultado; recomendada?: boolean;
      catForzada?: string | null; regForzada?: string | null;
      // Ver el comentario junto a `opcionesRestringidas` en `HotelUnidadCard`
      // — mismo contrato, versión persona.
      combosRestringidos?: ComboPersonaElegido[] | null;
    };

// Marca de recomendación (+ combo forzado/restringido por los filtros
// generales, ver `lib/tarifario/filtrosBusqueda.ts`) que reciben los
// builders de tarjeta. Va en un OBJETO a propósito: un `.map(tarjetaPersona)`
// accidental le pasaría el ÍNDICE como segundo argumento, y con un objeto la
// marca queda `undefined` (falsa) en vez de convertirse en "recomendado" por
// el número. La prioridad autoritativa es la de `armado_hoteles` para el par
// (paqueteId, hotelId) — acá solo viaja el booleano de si ESA oferta quedó
// seleccionada, y —desde este ajuste— cuál combo mostrar/permitir si los
// filtros generales fuerzan/restringen uno distinto del más barato por
// defecto.
type MarcaOferta = {
  recomendada?: boolean;
  catForzada?: string | null;
  regForzada?: string | null;
  combosRestringidos?: ComboPersonaElegido[] | null;
  opcionesRestringidas?: OpcionUnidadConfirmada[] | null;
};

// ── Panel de orden/filtro del RESTO del inventario ──────────────────────────
// Superficie compacta (una barra + panel colapsable) que agrupa TODOS los
// controles de orden/filtro de Vista Booking — reutiliza Pet friendly/Adults
// Only (mismo estado que ya existía, `soloPetFriendly`/`soloAdultsOnly`, que
// afecta a TODA la grilla incluidos los recomendados) para no dejar dos
// controles duplicados. Los controles de zona/estrellas/condición/política
// (que sí son EXCLUSIVOS del resto — nunca reordenan/filtran los
// recomendados, ver `lib/tarifario/inventarioResto.ts`) solo se muestran
// cuando el resto puede aparecer (`mostrarControlesResto`).
function PanelFiltrosResto({
  ordenResto, onOrdenChange, filtros, onFiltrosChange, zonas, estrellas,
  soloPetFriendly, onSoloPetFriendlyChange, soloAdultsOnly, onSoloAdultsOnlyChange,
  mostrarControlesResto,
}: {
  ordenResto: OrdenResto;
  onOrdenChange: (o: OrdenResto) => void;
  filtros: FiltrosResto;
  onFiltrosChange: (f: FiltrosResto) => void;
  zonas: { clave: string; etiqueta: string }[];
  estrellas: (number | "sin_clasificar")[];
  soloPetFriendly: boolean;
  onSoloPetFriendlyChange: (v: boolean) => void;
  soloAdultsOnly: boolean;
  onSoloAdultsOnlyChange: (v: boolean) => void;
  mostrarControlesResto: boolean;
}) {
  // Nombre deliberadamente DISTINTO del `abierto`/`setAbierto` del hotel
  // (estado del modal, en VistaBooking) — mismo patrón textual habría
  // confundido a los tests de wiring que buscan `setAbierto(` en TODO el
  // archivo para garantizar que la tarjeta abre por `abrirHotel`, nunca
  // directo.
  const [panelAbierto, setPanelAbierto] = useState(false);
  const activos = contarFiltrosActivos(filtros) + (soloPetFriendly ? 1 : 0) + (soloAdultsOnly ? 1 : 0);

  function limpiar() {
    onFiltrosChange(filtrosVacios());
    onSoloPetFriendlyChange(false);
    onSoloAdultsOnlyChange(false);
  }
  function toggleZona(clave: string) {
    const siguiente = new Set(filtros.zonas);
    if (siguiente.has(clave)) siguiente.delete(clave);
    else siguiente.add(clave);
    onFiltrosChange({ ...filtros, zonas: siguiente });
  }
  function toggleEstrella(valor: number | "sin_clasificar") {
    const siguiente = new Set(filtros.estrellas);
    if (siguiente.has(valor)) siguiente.delete(valor);
    else siguiente.add(valor);
    onFiltrosChange({ ...filtros, estrellas: siguiente });
  }

  // Sin `backgroundColor` explícito en el estado inactivo (a diferencia de
  // antes): un inline style SIEMPRE gana sobre `:hover` por CSS, así que
  // ponerlo en blanco fijo bloqueaba cualquier hover de Tailwind en ese
  // botón. El fondo blanco del contenedor ya se ve igual sin declararlo acá.
  const segmentoBtn = (activo: boolean): CSSProperties =>
    activo
      ? { backgroundColor: "var(--brand-primary)", color: "white" }
      : { color: "#4b5563" };

  return (
    <div className="mb-4 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {mostrarControlesResto && (
          <label className="flex items-center gap-1.5 text-xs text-gray-600">
            <ArrowUpDown className="h-3.5 w-3.5 text-gray-400" aria-hidden />
            <select
              value={ordenResto}
              onChange={(e) => onOrdenChange(e.target.value as OrdenResto)}
              className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-700"
            >
              <option value="predeterminado">Ordenar por: Predeterminado</option>
              <option value="precio_asc">Precio: menor a mayor</option>
              <option value="precio_desc">Precio: mayor a menor</option>
              <option value="estrellas_desc">Estrellas: mayor a menor</option>
              <option value="estrellas_asc">Estrellas: menor a mayor</option>
              <option value="nombre_asc">Nombre: A-Z</option>
              <option value="nombre_desc">Nombre: Z-A</option>
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => setPanelAbierto((v) => !v)}
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)] ${activos > 0 ? "border-[var(--brand-success)] bg-[var(--brand-success)]/10 text-slate-900" : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"}`}
        >
          {/* Etiqueta "Más filtros" a propósito, DISTINTA del disparador
              "Buscar" de TarifarioPublic (nombre/categoría/alimentación/
              acomodación) — este panel es orden/zona/estrellas/Pet friendly/
              Adults Only, un control aparte. El usuario los confundía por
              compartir el mismo texto "Filtros". Con filtros activos el
              borde/ícono se pone verde (acento de "filtro activo"), igual
              criterio que el disparador "Buscar" — reconocible con el panel
              cerrado, no solo por el contador. */}
          <SlidersHorizontal className={`h-3.5 w-3.5 ${activos > 0 ? "text-[var(--brand-success)]" : ""}`} aria-hidden />
          Más filtros
          {activos > 0 && (
            <span
              className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white"
              style={{ backgroundColor: "var(--brand-success)" }}
            >
              {activos}
            </span>
          )}
        </button>
        {activos > 0 && (
          <button type="button" onClick={limpiar} className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600">
            <X className="h-3 w-3" aria-hidden />
            Limpiar filtros
          </button>
        )}
      </div>

      {panelAbierto && (
        <div className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-3 text-xs text-gray-600 sm:flex-row sm:flex-wrap sm:gap-6">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={soloPetFriendly} onChange={(e) => onSoloPetFriendlyChange(e.target.checked)} className="accent-[var(--brand-success)]" />
            <PawPrint className="h-3.5 w-3.5" aria-hidden />
            Pet friendly
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={soloAdultsOnly} onChange={(e) => onSoloAdultsOnlyChange(e.target.checked)} className="accent-[var(--brand-success)]" />
            <BadgeCheck className="h-3.5 w-3.5" aria-hidden />
            Adults Only
          </label>

          {mostrarControlesResto && (
            <>
              {zonas.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-semibold uppercase tracking-wide text-gray-400">Zona</span>
                  <div className="flex max-w-[220px] flex-wrap gap-x-3 gap-y-1">
                    {zonas.map((z) => (
                      <label key={z.clave} className="flex items-center gap-1">
                        <input type="checkbox" checked={filtros.zonas.has(z.clave)} onChange={() => toggleZona(z.clave)} className="accent-[var(--brand-success)]" />
                        {z.etiqueta}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {estrellas.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-semibold uppercase tracking-wide text-gray-400">Estrellas</span>
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {estrellas.map((e) => (
                      <label key={String(e)} className="flex items-center gap-1">
                        <input type="checkbox" checked={filtros.estrellas.has(e)} onChange={() => toggleEstrella(e)} className="accent-[var(--brand-success)]" />
                        {e === "sin_clasificar" ? "Sin clasificar" : `${e}★`}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <span className="font-semibold uppercase tracking-wide text-gray-400">Condiciones de pago</span>
                <div className="flex overflow-hidden rounded-lg border border-gray-200">
                  {(
                    [
                      ["todas", "Todas"],
                      ["con", "Con condiciones"],
                      ["sin", "Sin condiciones"],
                    ] as const
                  ).map(([v, l]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => onFiltrosChange({ ...filtros, condicion: v })}
                      className="whitespace-nowrap px-2.5 py-1.5 transition-colors hover:bg-gray-50 focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]"
                      style={segmentoBtn(filtros.condicion === v)}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="font-semibold uppercase tracking-wide text-gray-400">Política</span>
                <div className="flex overflow-hidden rounded-lg border border-gray-200">
                  {(
                    [
                      ["todas", "Todas"],
                      ["flexible", "Flexible"],
                      ["no_reembolsable", "No reembolsable"],
                    ] as const
                  ).map(([v, l]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => onFiltrosChange({ ...filtros, politica: v })}
                      className="whitespace-nowrap px-2.5 py-1.5 transition-colors hover:bg-gray-50 focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]"
                      style={segmentoBtn(filtros.politica === v)}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// P2 (hallazgo confirmado): tarjeta ÚNICA compartida por hoteles persona y
// unidad — antes cada rama de `tarjetas.map(...)` tenía su propia copia
// visual (JSX duplicado), con el riesgo real de que las dos divergieran con
// el tiempo (ya había divergido: la tarjeta unidad ignoraba foto/estrellas/
// descripción/etiquetas reales y mostraba "Sin foto" siempre). Un solo
// componente, con los datos ya resueltos por el llamador — nunca lógica de
// "cuál modelo es" adentro de la tarjeta misma.
export function TarjetaHotelCard({
  onClick, foto, fotos, hotelNombre, destino, estrellas = null, clasificacion = null,
  adultsOnly = false, petFriendly = false, tieneCondicion, descripcion, desde = null, desdeEstadia = null, moneda,
  badgeEsquina, controlesFechas = null, precioFechas = null, etiquetaDescuento = null, etiquetaPromocion = null, calculando = false,
}: {
  /** #43/#60 entrega 6: noches y entrada de la estadía que produce el «desde» (porción con grupos). */
  desdeEstadia?: { entrada: string; noches: number } | null;
  onClick: () => void;
  foto: string | null;
  /** Galería completa (portada primero); sin ella, solo `foto`. */
  fotos?: string[];
  hotelNombre: string;
  destino: string | null;
  estrellas?: number | null;
  clasificacion?: string | null;
  adultsOnly?: boolean;
  petFriendly?: boolean;
  tieneCondicion?: boolean;
  descripcion?: string | null;
  desde?: number | null;
  moneda?: string | null;
  badgeEsquina?: ReactNode;
  /** #90: controles para elegir fechas/salida DESDE la tarjeta (ver TarjetaHotelFechas.tsx). */
  controlesFechas?: ReactNode;
  /** #90: precio por persona calculado para las fechas elegidas (reemplaza al «desde» solo mientras sea vigente). */
  precioFechas?: { total: number; moneda: string; rotulo: string } | null;
  /** #90: regla EBB / Long Stay del MISMO cálculo que `precioFechas`; nunca junto al «desde». */
  etiquetaDescuento?: { etiqueta: string } | null;
  /** #126-D: promoción ganadora del mismo cálculo por fechas. */
  etiquetaPromocion?: { etiqueta: string } | null;
  calculando?: boolean;
}) {
  return (
    // Tarjeta = contenedor + un solo botón de enlace estirado (z-10) que abre las opciones;
    // las flechas del carrusel (z-20) son hermanas de ese botón, nunca hijas: sin botones anidados.
    <div className="group relative flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white text-left transition-all hover:-translate-y-1 hover:shadow-[0_20px_48px_rgba(0,0,0,0.14)] hover:border-[var(--brand-accent)]">
      <button
        type="button"
        onClick={onClick}
        aria-label={`Ver opciones de ${hotelNombre}`}
        className="absolute inset-0 z-10 cursor-pointer rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-accent)]"
      />
      <CarruselFotoHotel
        fotos={fotos ?? (foto ? [foto] : [])}
        alt={hotelNombre}
        className="object-cover transition-transform group-hover:scale-[1.03]"
      >
        {badgeEsquina}
      </CarruselFotoHotel>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-gray-800">{hotelNombre}</span>
          <Categoria estrellas={estrellas} clasificacion={clasificacion} className="text-sm" />
          <EtiquetasHotel adultsOnly={adultsOnly} petFriendly={petFriendly} />
          {tieneCondicion !== undefined && <CondicionCompacta activo={tieneCondicion} />}
          {precioFechas && <EtiquetaDescuentoHotel descuento={etiquetaDescuento} />}
          {precioFechas && <EtiquetaPromocionHotel promocion={etiquetaPromocion} />}
        </div>
        <div className="mt-0.5 text-xs text-gray-500">{destino ?? ""}</div>
        {descripcion?.trim() && (
          <p className="mt-1 line-clamp-2 text-xs text-gray-400">{descripcion}</p>
        )}
        {controlesFechas && <div className="relative z-20">{controlesFechas}</div>}
        <div className="mt-3 flex items-end justify-between">
          {calculando ? (
            <div data-testid="precio-calculando"><div className="text-[10px] uppercase tracking-wide text-gray-400">precio para tus fechas</div><div className="text-sm text-gray-400">Calculando…</div></div>
          ) : precioFechas ? (
            <div data-testid="precio-fechas">
              <div className="text-[10px] uppercase tracking-wide text-gray-400">para {precioFechas.rotulo}</div>
              <div className="text-xl font-extrabold tracking-tight" style={{ color: "var(--brand-primary)" }}>{formatMoneda(precioFechas.total, precioFechas.moneda)}</div>
              <div className="text-[10px] text-gray-400">por persona · hab. doble</div>
            </div>
          ) : desde != null ? (
            <div data-testid="precio-desde">
              <div className="text-[10px] uppercase tracking-wide text-gray-400">desde</div>
              <div className="text-xl font-extrabold tracking-tight" style={{ color: "var(--brand-primary)" }}>{formatMoneda(desde, moneda)}</div>
              {desdeEstadia && <div data-testid="estadia-desde" className="text-[11px] text-gray-500">por persona · {textoEstadiaDesde(desdeEstadia)}</div>}
              <div className="text-[10px] text-gray-400">por persona</div>
            </div>
          ) : <span className="text-sm text-gray-400">Consultar</span>}
          <span className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90" style={{ backgroundColor: "var(--brand-accent)" }}>
            Ver opciones →
          </span>
        </div>
      </div>
    </div>
  );
}

/** #90: la tarjeta «desde» con selector de fechas/salida; precio y etiqueta salen de UNA cotización y caducan juntos (selección o día de negocio distintos). */
export function TarjetaHotelConFechas({ card, ventana, cotizar, hoy, onClick, ...resto }: Omit<ComponentProps<typeof TarjetaHotelCard>, "controlesFechas" | "precioFechas" | "etiquetaDescuento" | "etiquetaPromocion" | "calculando" | "onClick"> & {
  /** Recibe la selección de la tarjeta para que «Ver opciones» la conserve. */
  onClick: (seleccion: SeleccionTarjeta | null) => void;
  card: Pick<HotelCard, "filas" | "paqueteId" | "hotelId">;
  ventana?: { min: string | null; max: string | null };
  cotizar?: Parameters<typeof useCotizacionTarjeta>[0]["cotizar"];
  hoy?: () => string;
}) {
  const q = useCotizacionTarjeta({ filas: card.filas, paqueteId: card.paqueteId ?? 0, hotelId: card.hotelId, ventana, cotizar, hoy });
  return <TarjetaHotelCard {...resto} onClick={() => onClick(q.seleccion)} controlesFechas={q.controles} precioFechas={q.precio} etiquetaDescuento={q.etiqueta} etiquetaPromocion={q.etiquetaPromocion} calculando={q.calculando} />;
}

type Opcion = {
  key: string;
  modulo: "bloqueo" | "porcion_terrestre" | "dinamico";
  paqueteId: number;
  bloqueoId: number | null;
  empaquetadoId?: number | null;
  // Solo `dinamico`: la salida elegida en su modal (el servidor re-liquida con ESA salida).
  salidaId?: number | null;
  label: string;
  destino: string | null;
  origen: string | null;
  cupos: number | null;
  fechaIda: string | null;
  fechaRegreso: string | null;
  noches: number | null;
  filas: FilaTarifario[];
};

function fmtFecha(s: string | null): string {
  if (!s) return "";
  const [y, m, d] = s.split("-");
  return `${d}/${m}/${y.slice(2)}`;
}

function calcNoches(ida: string, regreso: string): number {
  const a = new Date(`${ida}T00:00:00`).getTime();
  const b = new Date(`${regreso}T00:00:00`).getTime();
  return Math.round((b - a) / 86_400_000);
}


export function VistaBooking({
  filas,
  subtabsSlot = null,
  fotosPorHotel = {},
  galeriaPorHotel = {},
  fotosPorServicio = {},
  cuposPorBloqueo = {},
  origenPorBloqueo = {},
  origenPorSalida = {},
  puedeReservar = false,
  ventanaPorPaquete = {},
  infoPorHotel = {},
  planesInfo = {},
  capPorHotel = {},
  textosCategoria = {},
  soloAcom = null,
  filtroTexto = "",
  filtroCategoria = "",
  filtroRegimen = "",
  descripcionPorPaquete = {},
  filasAddon = [],
  hotelesBernalo = [],
  hotelesSolicitud = [],
  hotelIdsUnidadAutoritativos = [],
  onRequiereModulo,
  moduloPaquetesCargando = false,
  moduloPorcionCargando = false,
  moduloServiciosCargando = false,
  moduloPaquetesError = null,
  moduloPorcionError = null,
  moduloServiciosError = null,
  onReintentarModuloPaquetes,
  onReintentarModuloPorcion,
  onReintentarModuloServicios,
  onSubActiva,
  prioridadesRecomendados = {},
  condicionPorOferta = {},
  politicaPorOferta = {},
  restriccionPorPaquete = {},
}: {
  filas: FilaResumen[];
  // Nodo DOM (portado por `TarifarioPublic`, en la misma fila que su
  // selector de vista) donde se pintan las pestañas de producto (Paquetes/
  // Porción terrestre/Receptivos) de abajo — `sub` sigue viviendo acá, esto
  // solo mueve DÓNDE se ve el botón, vía `createPortal`. `null` (valor por
  // defecto, y durante SSR/el primer render de hidratación, antes de que el
  // ref-callback de `TarifarioPublic` confirme el nodo) hace que las
  // pestañas simplemente no se pinten todavía — nunca en una posición
  // "provisional" que después salte a la definitiva (ver el comentario junto
  // a `subtabsBotones`, más abajo).
  subtabsSlot?: HTMLDivElement | null;
  fotosPorHotel?: Record<number, string>;
  /** Todas las fotos por hotel (portada primero) para el carrusel de las tarjetas. */
  galeriaPorHotel?: Record<number, string[]>;
  fotosPorServicio?: Record<number, string>;
  cuposPorBloqueo?: Record<number, number>;
  origenPorBloqueo?: Record<number, string>;
  // Origen REAL de cada salida dinámica (`salida_id` → IATA). Sin entrada = desconocido: con un origen elegido, esa salida no se muestra.
  origenPorSalida?: Record<number, string>;
  puedeReservar?: boolean;
  ventanaPorPaquete?: Record<number, { min: string | null; max: string | null }>;
  infoPorHotel?: Record<number, { estrellas: number | null; clasificacion: string | null; descripcion: string | null; ubicacion: string | null; zona?: string | null; video_url?: string | null; ninoMin?: number | null; ninoMax?: number | null; infMin?: number | null; infMax?: number | null; adultsOnly?: boolean; petFriendly?: boolean; tieneCondicion?: boolean }>;
  planesInfo?: PlanesInfo;
  capPorHotel?: CapHotel;
  soloAcom?: string | null;
  // Los 3 filtros generales de arriba (`TarifarioPublic`: Buscar hotel/
  // Categoría/Alimentación) — antes SOLO se aplicaban filtrando `filas`
  // (exploración); en MODO BÚSQUEDA (`EstadoBusquedaPorcion`) esta vista
  // arma sus tarjetas desde otro array por completo (`resultados`/`unidad`,
  // el motor de liquidación en vivo), que nunca pasaba por ese filtrado.
  // Estos 3 props cierran ese hueco — ver `lib/tarifario/filtrosBusqueda.ts`
  // y el uso junto a `soloAcom` (que ya existía) en `datosBase` más abajo.
  filtroTexto?: string;
  filtroCategoria?: string;
  filtroRegimen?: string;
  // Descripción manual del paquete (migración 169): incluye/no incluye/
  // tarifas especiales/condiciones comerciales — texto libre configurado UNA
  // sola vez en el paquete y compartido por todos sus hoteles/opciones.
  descripcionPorPaquete?: Record<number, DescripcionPaqueteRaw>;
  // Add-ons (modulo="servicios") de TODOS los paquetes de hotel, sin el
  // recorte que aplica `filas` para la vitrina plana de Servicios — de acá
  // sale `addonsPorPaquete`, scoped al hotel que se está viendo.
  filasAddon?: FilaResumen[];
  // Fase 3E Bernalo — descubrimiento PARALELO (regla 6 del encargo): hoteles
  // `modelo_tarifario = 'unidad'` de paquetes activos, sin precio (nunca
  // pasan por `tarifario_resultado`/`filas` de arriba). Se muestran en su
  // propia sección, con "Consultar tarifa" en vez de un precio.
  hotelesBernalo?: HotelBernaloDescubierto[];
  // #120: hoteles SIN tarifa publicada («Tarifa y disponibilidad bajo solicitud»): tarjeta sin precio y solicitud de cotización propia, fuera del carrito.
  hotelesSolicitud?: HotelBajoSolicitud[];
  // Hallazgo confirmado (validación final): identidad AUTORITATIVA de "este
  // hotel es modelo unidad ahora mismo" (`lib/tarifario/datosBernalo.ts`) —
  // canal SEPARADO de `hotelesBernalo`, que en TarifarioPublic se filtra por
  // acomodación/categoría/régimen/texto antes de llegar aquí. Se usa
  // EXCLUSIVAMENTE para excluir tarjetas persona obsoletas (ver `tarjetas`
  // más abajo) — nunca para decidir qué tarjeta unidad mostrar (eso lo
  // sigue haciendo `hotelesUnidadVisibles`, derivado de `hotelesBernalo`).
  hotelIdsUnidadAutoritativos?: number[];
  // Hoteles recomendados (migración 183) — `claveOferta(hotelId,paqueteId) ->
  // prioridad`. Cubre las DOS fuentes de oferta: hoteles persona (carga de
  // `lib/tarifario/resumen.ts`) y hoteles unidad/Bernalo (carga de
  // `cargarPrioridadesRecomendadosBernalo`, fusionada en `page.tsx` — mismo
  // espacio de claves, así que combinan sin colisión). Decide la sección de
  // recomendados del estado global inicial y de la búsqueda por destino.
  prioridadesRecomendados?: Record<string, number>;
  // Condición de pago / política comercial POR OFERTA (hotelId,paqueteId,
  // ver `lib/tarifario/resumen.ts`) — filtros "Con/Sin condiciones" y
  // "Flexible/No reembolsable" del panel de filtros del resto. Sin entrada =
  // desconocido (nunca se infiere) — cubre SIEMPRE persona; unidad/Bernalo
  // queda desconocido por diseño (su fuente no está conectada a este cálculo).
  condicionPorOferta?: Record<string, "con" | "sin">;
  politicaPorOferta?: Record<string, "flexible" | "no_reembolsable">;
  // Condición/restricción SOLO del paquete (clave paqueteId, ver
  // `lib/tarifario/resumen.ts`) — se combina en modo BÚSQUEDA con
  // `BusquedaResultado.condicion` (la condición del hotel para la fecha
  // EXACTA buscada, nunca el rango genérico de exploración que usa
  // `condicionPorOferta`).
  restriccionPorPaquete?: Record<number, { condicionNoNeutra: boolean; restriccionNoNeutra: boolean }>;
  /** #45 (303): descripción y «qué incluye» por categoría DENTRO de cada hotel (solo texto). */
  textosCategoria?: TextosCategoriaPorHotel;
  // ── Carga diferida por pestaña (primera pantalla /tarifario B2C) ────────
  // `filas`/`filasAddon`/`fotosPorServicio` de arriba llegan vacíos de
  // módulo "porcion_terrestre"/"servicios" hasta que `TarifarioPublic` pida
  // ese módulo — este componente avisa CUÁNDO pedirlo (al cambiar de
  // sub-pestaña, en `cambiarSub`) y recibe de vuelta si esa carga sigue en
  // vuelo o falló, para no mostrar "no hay resultados" mientras en realidad
  // todavía no se pidió nada. "Paquetes" (bloqueo+dinamico, sub "bloqueo")
  // es TAMBIÉN carga diferida, pero eager-on-mount — nunca disparada por
  // `onRequiereModulo` (no espera un clic de sub-pestaña) — solo expone su
  // estado de carga/error para la grilla de esa sub-pestaña.
  onRequiereModulo?: (modulo: "porcion_terrestre" | "servicios") => void;
  moduloPaquetesCargando?: boolean;
  moduloPorcionCargando?: boolean;
  moduloServiciosCargando?: boolean;
  moduloPaquetesError?: string | null;
  moduloPorcionError?: string | null;
  moduloServiciosError?: string | null;
  onReintentarModuloPaquetes?: () => void;
  onReintentarModuloPorcion?: () => void;
  onReintentarModuloServicios?: () => void;
  /**
   * Tercera ronda ("evita las recargas periódicas de pestañas que el
   * visitante ya dejó"): avisa al padre CUÁL de las tres sub-pestañas es la
   * que el visitante está mirando ahora mismo — nunca decide nada por sí
   * mismo, solo informa. `TarifarioPublic.tsx` lo usa para saber si cada
   * módulo diferido (`paquetes`/`porcion_terrestre`/`servicios`) está
   * "activo" — y así decidir si vale la pena revisar/refrescar su vigencia,
   * o si el visitante ya lo dejó y no hay que tocarlo. Se dispara en CADA
   * cambio de `sub` (incluido el valor inicial, al montar) — nunca falta un
   * aviso.
   */
  onSubActiva?: (sub: "bloqueo" | "porcion_terrestre" | "receptivos") => void;
}) {
  // Submódulos de la vista Booking.
  const [sub, setSub] = useState<"bloqueo" | "porcion_terrestre" | "receptivos">("bloqueo");
  // Avisa al padre cuál sub-pestaña está activa — al montar (con el valor
  // inicial "bloqueo") y en cada cambio real de `sub`. Nunca es un `setState`
  // local (es un callback hacia afuera, nada que ver con la regla `react-
  // hooks/set-state-in-effect`); vive en un efecto, no dentro de
  // `cambiarSub`, para que un REMONTE de este componente (ej. el visitante
  // salió a "Programas" y volvió a "Vista Booking", perdiendo el `sub`
  // anterior sin que el padre se entere por ningún otro camino) también
  // corrija al padre de inmediato, sin esperar un clic nuevo.
  useEffect(() => {
    onSubActiva?.(sub);
  }, [sub, onSubActiva]);
  // Fase 3E Bernalo: hotel (con TODAS sus ofertas — P1-2) cuyo modal de
  // cotización está abierto.
  const [modalBernalo, setModalBernalo] = useState<HotelUnidadCard | null>(null);
  // Buscador de bloqueos: origen → destino → salida (vuelo).
  const [origenSel, setOrigenSel] = useState("");
  const [destinoSel, setDestinoSel] = useState("");
  // Salida elegida en «Salida (vuelo)»: record de Bloqueo o salida dinámica, con su TIPO (los ids pueden coincidir); null = Todas.
  const [salidaSel, setSalidaSel] = useState<SalidaElegida>(null);
  // El filtro de destino de la grilla de Porción terrestre se ELIMINÓ: era un
  // `<select>` de exploración que solo podía OCULTAR tarjetas, y con hoteles
  // recomendados por paquete eso contradecía la regla del estado global
  // inicial (top 2 de CADA paquete antes de buscar). Quien elige destino en
  // Porción terrestre es el BUSCADOR (`BuscadorBooking`), que ejecuta una
  // búsqueda real y acota el universo a lo que el motor devolvió.
  // MODO BÚSQUEDA de Porción terrestre: lo que el buscador (`BuscadorBooking`)
  // comunica hacia arriba cuando ejecuta una búsqueda con éxito, y `null`
  // cuando la limpia o cuando los criterios mostrados dejan de corresponder a
  // los resultados. Mientras está activo, esta vista NO es un catálogo de
  // exploración: la grilla queda CERRADA al destino buscado (persona + unidad
  // por igual) y se deja de ofrecer "O explora todos los alojamientos" — que
  // era exactamente lo que mezclaba un hotel unidad del destino buscado con
  // hoteles de otros destinos, por debajo de los resultados (ver el informe
  // de la tarea).
  const [busquedaPorcion, setBusquedaPorcion] = useState<EstadoBusquedaPorcion | null>(null);
  // Búsqueda de Porción terrestre EN CURSO (`BuscadorBooking.onPendingChange`)
  // — distinto de `busquedaPorcion == null`: eso es "no hay búsqueda vigente"
  // (nunca se ejecutó, o se limpió/quedó obsoleta) y hace que la grilla caiga
  // al catálogo de exploración; esta bandera es "hay una EN VUELO ahora
  // mismo" y evita esa caída — mientras esté activa se muestra el isotipo de
  // carga en el área de resultados en vez del catálogo (ver `enBusquedaPorcion`
  // más abajo). Sin esto, pulsar "Buscar hoteles" mostraba el catálogo de
  // exploración completo durante toda la búsqueda (bug reportado en Preview):
  // `onBusqueda(null)` limpia `busquedaPorcion` de inmediato al arrancar, y sin
  // esta señal nada distinguía "sin búsqueda" de "buscando".
  const [buscandoPorcion, setBuscandoPorcion] = useState(false);
  // Orden/filtro del RESTO del inventario (nunca de los recomendados, que
  // nunca se reordenan por estos controles — ver `lib/tarifario/
  // inventarioResto.ts`). Solo tiene efecto cuando el resto se muestra
  // (destino/búsqueda activos); en el estado global inicial el resto sigue
  // vacío y estos controles ni se pintan.
  const [ordenResto, setOrdenResto] = useState<OrdenResto>("predeterminado");
  const [filtrosResto, setFiltrosResto] = useState<FiltrosResto>(filtrosVacios());
  // Destino que ACOTA la grilla de Porción terrestre: **solo el de una
  // búsqueda EJECUTADA** (`busquedaPorcion`), "" si no hay ninguna.
  //
  // Hallazgo 1 (corrección): antes este valor era "efectivo" — caía a un
  // selector de exploración local cuando no había búsqueda, y los dos memos de
  // candidatos (persona y unidad) filtraban por él. Eso hacía que ELEGIR un
  // destino sin pulsar Buscar ya recortara el universo: los recomendados de
  // paquetes de otros destinos desaparecían antes de que existiera una
  // búsqueda, justo lo contrario de la regla del estado global inicial (top 2
  // recomendados de CADA paquete). Ese selector se ELIMINÓ (ya no quedaba
  // ningún control honesto que pudiera hacer): el universo de candidatos solo
  // cambia al ejecutar una búsqueda (estado B) o al limpiarla (vuelve al
  // estado A). Quien elige destino es el buscador real (`BuscadorBooking`).
  const destinoPorcionBusqueda = busquedaPorcion ? busquedaPorcion.destino : "";
  const enBusquedaPorcion = sub === "porcion_terrestre" && busquedaPorcion != null;
  // Sugerencia de fecha pedida por el usuario desde los chips del estado vacío
  // (que ahora viven acá, junto a la lista unificada). El `nonce` se
  // incrementa en cada clic: baja al buscador, que la aplica UNA vez por clic
  // (ver `sugerenciaPedida` en `BuscadorBooking`).
  const [sugerenciaPedida, setSugerenciaPedida] = useState<(SugerenciaFecha & { nonce: number }) | null>(null);

  // MODO ACOTADO de Receptivos (fix "add-ons propios reemplazados por el
  // catálogo general del destino"): `paqueteId` cuando la búsqueda de
  // `BuscadorReceptivos` quedó atada al paquete de origen (abierta desde
  // "+ Agregar servicios / tours" del carrito), `null` en cualquier otro caso
  // (entrada directa a Receptivos, o tras "Limpiar resultados"). Solo se usa
  // para decidir si se muestra debajo la vitrina estática "O explora todos
  // los receptivos" — nunca para filtrar nada por su cuenta (el filtrado real
  // vive en el servidor, ver `buscarReceptivos`/`lib/reservar/cotizar.ts`).
  const [receptivosAcotado, setReceptivosAcotado] = useState<number | null>(null);

  // Hallazgo confirmado (auditoría independiente): `BuscadorBooking` se
  // desmonta al abandonar Porción terrestre (solo se renderiza cuando
  // `sub === "porcion_terrestre"`, más abajo), pero `busquedaPorcion`/
  // `sugerenciaPedida` viven ACÁ, en el padre — nada los limpiaba al cambiar
  // de pestaña. Volver a Porción terrestre remontaba un formulario en blanco
  // (perdía su propio estado interno) mientras la grilla seguía "congelada"
  // en modo búsqueda (encabezado, contador y estado vacío de la búsqueda
  // anterior), sin el botón "Limpiar resultados" a la vista (vive dentro del
  // `BuscadorBooking` recién montado, gateado por SU propio estado, que
  // volvió a nacer en `null`).
  //
  // Único punto de cambio de `sub`: centraliza la limpieza en el HANDLER que
  // cambia de pestaña (nunca en un `useEffect` que compare `sub` — sería un
  // `setState` síncrono dentro de un efecto, exactamente lo que se pidió
  // evitar cuando el handler ya puede resolverlo). Lee `sub` del cierre del
  // render actual (nunca queda obsoleto: se llama de forma síncrona desde un
  // clic, no desde un efecto), así que siempre compara contra el valor
  // vigente.
  function cambiarSub(next: typeof sub) {
    if (sub === "porcion_terrestre" && next !== "porcion_terrestre") {
      setBusquedaPorcion(null);
      setSugerenciaPedida(null);
      setBuscandoPorcion(false);
    }
    // `BuscadorReceptivos` se desmonta al salir de "receptivos" (solo se
    // renderiza cuando `sub === "receptivos"`, más abajo) — su estado local
    // (incl. `paqueteAcotado`) se pierde con él. `receptivosAcotado` vive ACÁ
    // (en el padre, que no se desmonta) para poder ocultar la vitrina general
    // mientras dura el modo acotado — se limpia al salir de la pestaña para
    // que un regreso posterior sin un intent nuevo no arrastre un acotado ya
    // huérfano (su fuente real ya no existe).
    if (sub === "receptivos" && next !== "receptivos") {
      setReceptivosAcotado(null);
    }
    // Poda/reseteo de zona/estrellas/condición/política al cambiar de
    // pestaña — aunque el ORIGEN sea Bloqueo (antes solo se hacía al salir de
    // Porción terrestre, dejando que una zona elegida en Bloqueo siguiera
    // filtrando en silencio el estado global de Porción terrestre). Se
    // evalúa el destino REAL de la pestaña `next`, nunca la que se abandona:
    //   · "bloqueo": global solo si NO hay `destinoSel` ya elegido (si lo hay,
    //     es EL MISMO destino de Bloqueo, así que sus zonas/estrellas siguen
    //     siendo válidas — se podan contra ESE destino, no se resetean).
    //   · "porcion_terrestre": SIEMPRE global al llegar (la búsqueda se
    //     limpia al salir de esta pestaña, arriba — nunca puede haber una
    //     búsqueda vigente esperando en otra pestaña).
    //   · "receptivos": no hay inventario de hoteles que filtrar por zona/
    //     estrellas ahí — global trivial.
    if (next !== sub) {
      if (next === "bloqueo" && destinoSel) {
        podarZonasEstrellas(candidatosDeBloqueo(destinoSel));
      } else {
        restablecerControlesOcultos();
      }
    }
    // Carga diferida por pestaña (primera pantalla /tarifario B2C): avisa al
    // padre que esta sub-pestaña necesita su módulo del resumen — la primera
    // vez dispara la Server Action, las siguientes reutilizan el caché
    // (`conCacheValor`, ver TarifarioPublic.tsx). "receptivos" usa el módulo
    // "servicios" (mismas filas que la vitrina plana de Servicios).
    if (next === "porcion_terrestre") onRequiereModulo?.("porcion_terrestre");
    else if (next === "receptivos") onRequiereModulo?.("servicios");
    setSub(next);
  }

  // ── Poda/reseteo de zona/estrellas/condición/política al cambiar contexto ──
  // Regla cerrada: una zona/estrella que deja de existir en el destino
  // siguiente NO debe revivir sola si un destino posterior la vuelve a
  // ofrecer — así que el estado CRUDO (`filtrosResto`) se recorta de verdad
  // acá, en el mismo handler síncrono que confirma/limpia el destino/
  // búsqueda/pestaña (nunca en un `useEffect` reaccionando al cambio).
  // `candidatos` es la lista de hotelId/zona/estrellas del destino QUE VA A
  // QUEDAR activo.
  function podarZonasEstrellas(candidatos: { zona: string | null; estrellas: number | null }[]) {
    setFiltrosResto((prev) => filtrosEfectivos(prev, zonasDisponibles(candidatos), estrellasDisponibles(candidatos)));
  }
  // Estado GLOBAL (sin destino/búsqueda activo): el panel no muestra zona/
  // estrellas/condición/política ahí (`mostrarControlesResto` en falso), así
  // que esos cuatro se restablecen a su valor vacío — nunca quedan
  // "escondidos pero activos" filtrando en silencio la próxima vez que el
  // panel los muestre. Pet friendly/Adults Only NO se tocan: sus controles
  // SÍ están visibles en global (siempre, ver PanelFiltrosResto).
  function restablecerControlesOcultos() {
    setFiltrosResto(restablecerFiltrosOcultos);
  }
  function candidatosDe(hotelIds: Iterable<number>): { zona: string | null; estrellas: number | null }[] {
    return [...new Set(hotelIds)].map((id) => ({ zona: infoPorHotel[id]?.zona ?? null, estrellas: infoPorHotel[id]?.estrellas ?? null }));
  }
  // Candidatos de Bloqueo para UN destino dado: hoteles persona (`filas`,
  // módulo bloqueo) + hoteles unidad (`hotelesBernalo`, tipo bloqueo) de ese
  // destino — reutilizado por `confirmarDestinoBloqueo` y por `cambiarSub`
  // (al volver a Bloqueo con un `destinoSel` ya elegido).
  function candidatosDeBloqueo(destino: string): { zona: string | null; estrellas: number | null }[] {
    const idsPersona = filas
      .filter((f) => (f.modulo === "bloqueo" || f.modulo === "dinamico") && f.hotel_id != null && (f.destino_nombre ?? "") === destino)
      .map((f) => f.hotel_id as number);
    const idsUnidad = hotelesBernalo
      .filter((h) => h.tipo === "bloqueo" && (h.destinoNombre ?? "") === destino)
      .map((h) => h.hotelId);
    return candidatosDe([...idsPersona, ...idsUnidad]);
  }
  // Destino de Bloqueo: `""` (limpiar/"Todos") es el estado GLOBAL de esa
  // pestaña — restablece zona/estrellas/condición/política; un destino real
  // solo poda zona/estrellas contra sus candidatos (condición/política
  // siguen siendo controles visibles ahí, no se tocan).
  function confirmarDestinoBloqueo(nuevoDestino: string) {
    setDestinoSel(nuevoDestino);
    setSalidaSel(null);
    if (!nuevoDestino) { restablecerControlesOcultos(); return; }
    podarZonasEstrellas(candidatosDeBloqueo(nuevoDestino));
  }
  // Búsqueda de Porción terrestre: `null` (limpiar) es el estado GLOBAL de
  // esa pestaña — restablece zona/estrellas/condición/política; una búsqueda
  // real solo poda zona/estrellas contra EXACTAMENTE lo que el motor
  // confirmó (persona + unidad).
  function confirmarBusquedaPorcion(resultado: EstadoBusquedaPorcion | null) {
    setBusquedaPorcion(resultado);
    if (!resultado) { restablecerControlesOcultos(); return; }
    const idsPersona = resultado.resultados.map((r) => r.hotelId);
    const idsUnidad = resultado.unidad.map((u) => u.hotelId);
    podarZonasEstrellas(candidatosDe([...idsPersona, ...idsUnidad]));
  }

  // Filtros de la grilla de hoteles: pet friendly / adults only.
  const [soloPetFriendly, setSoloPetFriendly] = useState(false);
  const [soloAdultsOnly, setSoloAdultsOnly] = useState(false);

  // Cuántos ALOJAMIENTOS trajo la búsqueda vigente ANTES de los filtros del
  // usuario. Sirve para que el estado vacío diga la verdad: "tus filtros
  // ocultaron lo que la búsqueda sí encontró" es un problema DISTINTO (y con
  // otra salida) que "la búsqueda no encontró nada" — y confundirlos mandaría
  // al usuario a cambiar fechas cuando el problema es un checkbox.
  // Cuenta ALOJAMIENTOS, no filas: `buscarHoteles` devuelve una fila por
  // (paquete, hotel), así que un mismo hotel en dos paquetes del destino
  // inflaría el número por encima de lo que la grilla realmente pinta (una
  // tarjeta por hotel — ver `tarjetas`).
  const resultadosBusquedaVisibles = useMemo(() => {
    if (!busquedaPorcion) return 0;
    const idsUnidad = new Set(hotelIdsUnidadAutoritativos);
    const hotelesPersona = new Set<number>();
    for (const r of busquedaPorcion.resultados) {
      if (!idsUnidad.has(r.hotelId)) hotelesPersona.add(r.hotelId);
    }
    return hotelesPersona.size + busquedaPorcion.unidad.length;
  }, [busquedaPorcion, hotelIdsUnidadAutoritativos]);

  const { add, openDrawer, addonsIntent, setAddonsIntent } = useCart();
  // `cambiarSub` no es un `useState` setter (React no lo reconoce como
  // referencia estable) — se re-crea en cada render porque lee `sub` del
  // cierre. Pasarlo directo como dependencia del efecto de abajo dispararía
  // el efecto en CADA render mientras `addonsIntent` siga activo (bucle). Se
  // llama a través de un ref "último valor" — mismo patrón ya usado para
  // `aplicarSugerenciaFecha` en `BuscadorBooking.tsx` — así el efecto solo
  // depende de `addonsIntent`.
  const cambiarSubRef = useRef(cambiarSub);
  useEffect(() => { cambiarSubRef.current = cambiarSub; });
  // Señal del carrito ("+ Agregar servicios/tours" con un hotel ya elegido):
  // salta directo a Receptivos con destino/fechas/pax ya puestos.
  useEffect(() => {
    if (addonsIntent) cambiarSubRef.current("receptivos");
  }, [addonsIntent]);

  // Salidas (bloqueos) con cupos > 0, con su origen/destino/fechas/cupos.
  const salidasBloqueo = useMemo(() => {
    const map = new Map<number, { id: number; origen: string; destino: string; label: string; fechaIda: string | null; fechaRegreso: string | null; noches: number | null; cupos: number }>();
    for (const f of filas) {
      if (f.modulo !== "bloqueo" || f.bloqueo_id == null) continue;
      const cupos = cuposPorBloqueo[f.bloqueo_id];
      if (cupos !== undefined && cupos <= 0) continue;
      if (map.has(f.bloqueo_id)) continue;
      map.set(f.bloqueo_id, {
        id: f.bloqueo_id,
        origen: origenPorBloqueo[f.bloqueo_id] ?? "",
        destino: f.destino_nombre ?? "",
        label: f.bloqueo_label ?? "Salida",
        fechaIda: f.fecha_ida, fechaRegreso: f.fecha_regreso, noches: f.noches,
        cupos: cupos ?? 0,
      });
    }
    // De la salida más cercana a la más lejana; sin fecha, al final.
    return [...map.values()].sort((a, b) => (a.fechaIda ?? "9999-99-99").localeCompare(b.fechaIda ?? "9999-99-99"));
  }, [filas, cuposPorBloqueo, origenPorBloqueo]);

  // Orígenes de Bloqueo + los orígenes REALES de las salidas Dinámicas (un Dinámico puede salir de un origen sin Bloqueo).
  const origenes = useMemo(
    () => [...new Set([...salidasBloqueo.map((s) => claveOrigen(s.origen)), ...origenesDinamicos(filas, origenPorSalida)].filter(Boolean))]
      .map((clave) => ({ clave, etiqueta: etiquetaOrigen(clave) }))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, "es")),
    [salidasBloqueo, filas, origenPorSalida]
  );
  // P3 (hallazgo confirmado, validación final): los destinos del selector
  // salían SOLO de `salidasBloqueo` (derivada de `filas`, hoteles persona) —
  // un destino que solo existe en un hotel por unidad (`hotelesBernalo`)
  // nunca aparecía como opción, así que ese hotel quedaba inalcanzable desde
  // el selector aunque `hotelesUnidadVisibles` SÍ sepa filtrar por
  // `destinoSel` cuando coincide (ver más abajo). Se agregan los destinos de
  // ofertas `tipo: "bloqueo"`, deduplicados y ordenados junto con los
  // legacy. Nunca se filtran por `origenSel`: un hotel unidad no tiene
  // concepto de origen/salida aérea (esa integración no existe todavía, ver
  // `hotelesUnidadVisibles`) — filtrar su destino por el origen elegido
  // sería inventar un dato que no se tiene.
  const destinosBloqueo = useMemo(() => {
    const legacy = salidasBloqueo.filter((s) => !origenSel || claveOrigen(s.origen) === origenSel).map((s) => s.destino);
    const unidad = hotelesBernalo.filter((h) => h.tipo === "bloqueo" && h.destinoNombre).map((h) => h.destinoNombre as string);
    return [...new Set([...legacy, ...unidad])].filter(Boolean).sort();
  }, [salidasBloqueo, origenSel, hotelesBernalo]);
  // Destinos que ofrece el selector de "Paquetes": los de Bloqueo (persona y unidad) MÁS los de los paquetes Dinámicos, cuyo destino es
  // el del paquete/hotel. Con un origen elegido, solo los de Dinámicos con alguna salida REAL desde ese origen.
  const destinosPaquetes = useMemo(
    () => [...new Set([...destinosBloqueo, ...destinosDinamicos(filas, origenSel, origenPorSalida)])].sort(),
    [destinosBloqueo, origenSel, filas, origenPorSalida]
  );
  const salidasFiltradas = useMemo(
    () => salidasBloqueo.filter((s) => (!origenSel || claveOrigen(s.origen) === origenSel) && (!destinoSel || s.destino === destinoSel)),
    [salidasBloqueo, origenSel, destinoSel]
  );
  // Salidas DINÁMICAS reales para el mismo selector (fecha, noches, origen real de la salida, destino del paquete), con el
  // mismo origen/destino que acotan arriba. Sin cupos ni datos de vuelo: un Dinámico no los tiene en el tarifario.
  const salidasDinamicasFiltradas = useMemo(
    () => salidasDinamicasSelector(filas, { origenSel, destinoSel, origenPorSalida }),
    [filas, origenSel, destinoSel, origenPorSalida]
  );

  // Destino/búsqueda EFECTIVOS del submódulo activo — gobiernan el estado A
  // (global inicial) vs B (después de buscar) de "hoteles recomendados".
  //   · Bloqueo no tiene un paso de "ejecutar búsqueda" separado — el
  //     selector de destino ES la única interacción, así que sigue siendo el
  //     gatillo (sin cambios respecto a la ronda anterior).
  //   · Porción terrestre SÍ lo tiene (`BuscadorBooking`/`busquedaPorcion`) —
  //     el gatillo es `busquedaPorcion` en sí (una búsqueda REALMENTE
  //     ejecutada y vigente). Mientras no exista, sigue siendo estado A
  //     (top 2 de cada paquete, sin resto) sin importar qué tenga el selector
  //     de exploración, que ya no acota nada (ver hallazgo 1 arriba). Limpiar
  //     resultados (`setBusquedaPorcion(null)`, ver `BuscadorBooking`) vuelve
  //     a dejar esto vacío → estado A de nuevo.
  const destinoActivoSub = sub === "bloqueo"
    ? destinoSel
    : sub === "porcion_terrestre"
      ? destinoPorcionBusqueda
      : "";

  // Tarjetas CANDIDATAS de hotel persona del submódulo activo — SIEMPRE UNA
  // por (hotelId, paqueteId), NUNCA fusionadas por hotel_id.
  //
  // Corrección posterior (auditoría): la versión anterior fusionaba el
  // "resto del inventario" por `hotel_id` (un mismo hotel en dos paquetes
  // distintos terminaba en UNA sola tarjeta, con "desde"/Incluye/add-ons de
  // AMBOS paquetes mezclados) — la identidad hotelId+paqueteId solo se
  // preservaba para las recomendadas. Ahora TODA oferta persona (recomendada
  // o no) es una tarjeta independiente por (hotelId, paqueteId) — la
  // selección de CUÁLES son recomendadas y CUÁLES son "resto" (y la
  // combinación con hoteles unidad/Bernalo, hallazgo 3) se resuelve en
  // `tarjetas` más abajo, que es quien conoce ambas fuentes.
  const hoteles = useMemo<HotelCard[]>(() => {
    const mod = sub === "receptivos" ? null : sub;
    const conHotel = filas.filter((f) => {
      if (mod == null || f.hotel_id == null) return false;
      // Dinámico: va dentro de "Paquetes", con su propia regla (sin cupos; destino del paquete; origen real de su salida).
      if (f.modulo === "dinamico") return mod === "bloqueo" && filaDinamicaVisibleEnPaquetes(f, { origenSel, salidaSel, destinoSel, origenPorSalida });
      if (f.modulo !== mod) return false;
      // Una salida DINÁMICA elegida deja solo las filas de esa salida (arriba): ninguna fila de Bloqueo aplica.
      if (mod === "bloqueo" && salidaSel?.tipo === "dinamico") return false;
      if (mod === "bloqueo" && f.bloqueo_id != null) {
        const c = cuposPorBloqueo[f.bloqueo_id];
        if (c !== undefined && c <= 0) return false; // sin cupos: no se muestra
        if (origenSel && claveOrigen(origenPorBloqueo[f.bloqueo_id]) !== origenSel) return false;
        if (destinoSel && (f.destino_nombre ?? "") !== destinoSel) return false;
        if (salidaSel && f.bloqueo_id !== salidaSel.id) return false;
      }
      if (mod === "porcion_terrestre" && destinoPorcionBusqueda && (f.destino_nombre ?? "") !== destinoPorcionBusqueda) return false;
      return true;
    });

    const porOferta = new Map<string, HotelCard>();
    for (const f of conHotel) {
      const id = f.hotel_id as number;
      const paqueteId = f.paquete_id as number;
      const clave = claveOferta(id, paqueteId);
      let c = porOferta.get(clave);
      if (!c) {
        const info = infoPorHotel[id];
        c = {
          hotelId: id, hotelNombre: f.hotel_nombre ?? "—", destino: f.destino_nombre,
          foto: fotosPorHotel[id] ?? null, desde: null,
          estrellas: info?.estrellas ?? null, clasificacion: info?.clasificacion ?? null, descripcion: info?.descripcion ?? null,
          ubicacion: info?.ubicacion ?? null, zona: info?.zona ?? null, video_url: info?.video_url ?? null,
          ninoMin: info?.ninoMin ?? null, ninoMax: info?.ninoMax ?? null, infMin: info?.infMin ?? null, infMax: info?.infMax ?? null,
          adultsOnly: info?.adultsOnly ?? false, petFriendly: info?.petFriendly ?? false,
          tieneCondicion: info?.tieneCondicion ?? false,
          filas: [], moneda: f.moneda ?? "COP",
          paqueteId, paqueteNombre: f.paquete_nombre ?? null,
        };
        porOferta.set(clave, c);
      }
      c.filas.push(f);
    }
    let arr = [...porOferta.values()];
    // Filtro de acomodación (de la barra superior): el hotel se muestra solo si
    // tiene tarifa para esa acomodación. Incluye Chd1/Chd2 (revisión
    // posterior, defecto "los filtros Chd1/Chd2 no devolvían los mismos
    // hoteles que antes" — el resumen ahora trae precio_nino/precio_nino2
    // por combo, así que este filtro ya no depende de una expansión
    // sintética que nunca incluía niños).
    // Pet friendly / Adults Only YA NO filtran acá (defecto corregido: excluir
    // antes de elegir recomendados podía dejar que otra prioridad ascendiera
    // al lugar de la excluida). Ahora son filtros de `FiltrosResto`
    // (`filtrosVistaEfectivos.petFriendly`/`.adultsOnly`, mezclados desde
    // `soloPetFriendly`/`soloAdultsOnly`) aplicados DESPUÉS de seleccionar
    // recomendados, en el `tarjetas` final — ver más abajo.
    if (soloAcom) arr = arr.filter((c) => c.filas.some((f) => tieneAcomodacionResumen(f, soloAcom)));
    // «Desde» (TASKS #92): SIEMPRE la tarifa DOBLE publicable de las filas que esta tarjeta realmente ofrece (ya filtradas por
    // paquete, salida, hotel y vigencia) y de SU moneda; sin DOBLE queda null → «Consultar». Nunca sencilla/triple/niño/infante.
    for (const c of arr) c.desde = desdeDoble(c.filas, c.moneda);
    // #43/#60 entrega 6: la estadía que justifica ese mismo «desde» (porción con grupos); null = la tarjeta de siempre.
    for (const c of arr) c.desdeEstadia = estadiaDesdeDoble(c.filas, c.moneda);
    return arr;
  }, [filas, fotosPorHotel, infoPorHotel, sub, cuposPorBloqueo, origenPorBloqueo, origenPorSalida, origenSel, destinoSel, destinoPorcionBusqueda, salidaSel, soloAcom]);

  // Hoteles por unidad (Bernalo) visibles en el submódulo/filtros ACTIVOS —
  // para el cliente son hoteles normales, así que responden a la misma
  // pestaña (Paquetes/Porción terrestre, por `h.tipo`, el tipo real del
  // paquete al que pertenecen) y al destino de su propia pestaña
  // (`destinoSel` en Bloqueo — el selector que SÍ acota, porque en Bloqueo
  // elegir un destino es la única interacción; `destinoPorcionBusqueda` en
  // Porción terrestre, que solo existe cuando hay una búsqueda EJECUTADA y es
  // "" mientras no la haya — hallazgo 1: en Porción terrestre NO existe ningún
  // control de destino sobre la grilla; el único es el buscador real).
  // Nunca aparecen en Receptivos (no son un servicio).
  //
  // P2 (hallazgo confirmado, superado por la corrección de Pet/Adults post-
  // recomendados): Pet friendly/Adults Only YA NO filtran acá tampoco —
  // mismo criterio que `hoteles` arriba, se aplican DESPUÉS de seleccionar
  // recomendados vía `FiltrosResto` en el `tarjetas` final.
  const hotelesSolicitudVisibles = useMemo(() => {
    if (sub === "receptivos") return [];
    const destinoPedido = sub === "bloqueo"
      ? destinoSel
      : destinoPorcionBusqueda;
    return hotelesSolicitud.filter((h) => h.tipo === sub && (!destinoPedido || (h.destinoNombre ?? "") === destinoPedido));
  }, [hotelesSolicitud, sub, destinoSel, destinoPorcionBusqueda]);

  // Con búsqueda o destino, los «bajo solicitud» se integran entre los resultados y pasan por los MISMOS filtros; en la portada van en su propia sección (más abajo).
  const itemsSolicitud = useMemo(
    () => (destinoActivoSub !== "" || enBusquedaPorcion ? hotelesSolicitudVisibles.map(itemRestoDeSolicitud) : []),
    [hotelesSolicitudVisibles, destinoActivoSub, enBusquedaPorcion]
  );

  const hotelesUnidadVisibles = useMemo(() => {
    if (sub === "receptivos") return [];
    let arr = hotelesBernalo.filter((h) => h.tipo === sub);
    if (sub === "bloqueo" && destinoSel) arr = arr.filter((h) => (h.destinoNombre ?? "") === destinoSel);
    // Salida elegida: una dinámica no pertenece a ningún hotel por unidad; un record de Bloqueo, solo a los que lo tienen en `salidas`.
    if (sub === "bloqueo" && salidaSel) arr = arr.filter((h) => hotelUnidadVisibleConSalida(h, salidaSel));
    if (sub === "porcion_terrestre" && destinoPorcionBusqueda) arr = arr.filter((h) => (h.destinoNombre ?? "") === destinoPorcionBusqueda);
    return arr;
  }, [hotelesBernalo, sub, destinoSel, salidaSel, destinoPorcionBusqueda]);

  // Una sola colección para la grilla — persona y unidad mezclados, sin
  // sección aparte (el usuario ve hoteles, no "modelos de cálculo"). Clave
  // estable por tipo + OFERTA (hotelId + paqueteId).
  //
  // P1-2 quedó SUPERADO por el hallazgo 3 de la auditoría: la versión vieja
  // agrupaba las ofertas unidad por `hotelId` (una tarjeta por hotel con
  // TODAS sus ofertas) — justamente lo que impedía tratar cada oferta
  // hotel+paquete como independiente, que es lo que exige "hoteles
  // recomendados" (migración 183, la recomendación es POR PAQUETE). Ahora cada
  // entrada de `hotelesUnidadVisibles` (que ya es una oferta, un row por
  // hotel+paquete) arma su PROPIA tarjeta, y `ofertas` queda con ESE único
  // elemento (compatibilidad con `HotelBernaloCotizarModal`, que ya soporta
  // `ofertas.length === 1`) — ver `HotelUnidadCard`.
  //
  // P1 (hallazgo confirmado, validación final): `modelo_tarifario` es
  // exclusivo por hotel — un hotel NO puede ser persona y unidad a la vez.
  // Pero `tarifario_resultado` es una CACHÉ escrita por `generarTarifario`,
  // que puede quedar desactualizada: si un hotel pasó de persona a unidad
  // (`hoteles.modelo_tarifario = 'unidad'`) y su paquete no se ha vuelto a
  // generar, su fila persona sigue viva en `tarifario_resultado`/`filas`
  // aunque ya sea obsoleta. Se elimina del conjunto PERSONA todo `hotelId`
  // presente en `hotelIdsUnidadAutoritativos` — nunca al revés — así la
  // oferta unidad vigente siempre prevalece sobre una tarjeta persona
  // obsoleta del mismo hotel. Un hotel realmente persona (su hotelId no
  // aparece ahí) sigue su camino normal, sin cambios.
  //
  // ⚠️ Hallazgo confirmado (validación real, ronda 2): la primera versión de
  // esta corrección derivaba el set de exclusión de `hotelesBernalo` (el
  // prop tal cual llega a este componente) — pero en TarifarioPublic ese
  // prop YA es `hotelesBernaloFiltrados`/`fAcom ? [] : ...` (filtrado por
  // acomodación/categoría/régimen/texto antes de bajar hasta acá). Con un
  // filtro activo, un hotel unidad podía desaparecer de `hotelesBernalo` y
  // su tarjeta persona obsoleta REAPARECÍA — el bug seguía presente, solo
  // que condicionado a los filtros. `hotelIdsUnidadAutoritativos` es un
  // canal aparte que viaja SIN pasar por ningún filtro de visibilidad
  // (`lib/tarifario/datosBernalo.ts` → `page.tsx` → `TarifarioPublic.tsx` →
  // acá) — la única fuente correcta para esta exclusión.
  // `itemsRestoCandidatos` viaja junto a `tarjetas` (mismo useMemo, mismas
  // dependencias) para que el panel de filtros del resto (fuera de este
  // useMemo, ver más abajo) conozca las zonas/estrellas REALMENTE disponibles
  // ahora mismo sin recalcular la lógica de bloqueo búsqueda/exploración por
  // segunda vez. Vacío cuando el resto no se muestra (estado global inicial).
  // `datosBase` — candidatos crudos (recomendados + resto), SIN aplicar
  // orden/filtro del panel. Deliberadamente separado del useMemo `tarjetas`
  // (más abajo) para que NO se recalcule solo porque el usuario tocó
  // `ordenResto`/`filtrosResto` — así `zonasRestoDisponibles`/
  // `estrellasRestoDisponibles` (que dependen de `datosBase`) se mantienen
  // referencialmente estables mientras destino/búsqueda no cambien de
  // verdad, lo que a su vez deja que "filtro fantasma"/reseteo de selección
  // se resuelva SOLO por intersección en cada lectura (`filtrosEfectivos`),
  // sin useEffect ni handlers de sincronización dedicados (ver más abajo).
  const datosBase = useMemo<{
    itemsRecomendados: ItemResto[];
    tarjetaPorClaveRecomendada: Map<string, Tarjeta>;
    itemsRestoCandidatos: ItemResto[];
    tarjetaPorClaveResto: Map<string, Tarjeta>;
  }>(() => {
    const idsUnidadAutoritativa = new Set(hotelIdsUnidadAutoritativos);

    // ── Constructores de ItemResto (lib/tarifario/inventarioResto.ts) ────
    // Traducen cada fuente de oferta (persona/unidad, exploración/búsqueda,
    // recomendada o no) al DTO plano que consume el motor puro de orden/
    // filtro — NUNCA el motor de recomendados, que sigue trabajando sobre
    // las fuentes reales. En EXPLORACIÓN, condición/política salen del rango
    // genérico por oferta (`condicionPorOferta`/`politicaPorOferta`, ver
    // resumen.ts) — sin entrada = "desconocido" (nunca se infiere).
    const condicionDe = (hotelId: number, paqueteId: number): ItemResto["condicion"] =>
      condicionPorOferta[claveOferta(hotelId, paqueteId)] ?? "desconocido";
    const politicaDe = (hotelId: number, paqueteId: number): ItemResto["politica"] =>
      politicaPorOferta[claveOferta(hotelId, paqueteId)] ?? "desconocido";
    // En BÚSQUEDA, el lado HOTEL usa `BusquedaResultado.condicion` — ya
    // calculado por el motor para la fecha EXACTA buscada (nunca el rango
    // genérico de exploración) — combinado con la restricción UNIFORME del
    // paquete (`restriccionPorPaquete`, un valor de catálogo sin fecha, así
    // que jamás se contamina con otras salidas/fechas del mismo paquete).
    // Sin ninguna de las dos fuentes → desconocido (nunca se inventa).
    const condicionPoliticaBusqueda = (
      condicionHotel: CondicionHotelFechas | null | undefined,
      paqueteId: number
    ): { condicion: ItemResto["condicion"]; politica: ItemResto["politica"] } => {
      const paquete = restriccionPorPaquete[paqueteId];
      // Combinación TERNARIA (lib/tarifario/condicionOferta.ts): evidencia
      // POSITIVA de cualquier lado gana siempre (un paquete restringido SÍ
      // se puede conocer aunque el hotel sea desconocido, típico de Bernalo);
      // "sin condición"/"flexible" exige que los DOS lados confirmen
      // neutralidad — un paquete neutro NUNCA convierte un hotel desconocido
      // en flexible, ni viceversa.
      const hotelCondTri: EvidenciaTernaria = condicionHotel ? !esNeutra(condicionHotel.condicionPagoTipo) : null;
      const hotelRestrTri: EvidenciaTernaria = condicionHotel ? condicionHotel.restringido : null;
      const paqueteCondTri: EvidenciaTernaria = paquete ? paquete.condicionNoNeutra : null;
      const paqueteRestrTri: EvidenciaTernaria = paquete ? paquete.restriccionNoNeutra : null;
      return {
        condicion: etiquetaCondicion(combinarTernario(hotelCondTri, paqueteCondTri)),
        politica: etiquetaPolitica(combinarTernario(hotelRestrTri, paqueteRestrTri)),
      };
    };
    const itemDePersona = (c: HotelCard): ItemResto => ({
      hotelId: c.hotelId, paqueteId: c.paqueteId as number, nombre: c.hotelNombre,
      precio: c.desde, estrellas: c.estrellas, zona: c.zona,
      petFriendly: c.petFriendly, adultsOnly: c.adultsOnly,
      condicion: condicionDe(c.hotelId, c.paqueteId as number),
      politica: politicaDe(c.hotelId, c.paqueteId as number),
    });
    // Unidad en EXPLORACIÓN nunca tiene precio precargado (regla: no se
    // cotiza en background solo para poder ordenar) y su condición/política
    // no está conectada a ningún cálculo — siempre "desconocido".
    // Unidad en EXPLORACIÓN: el lado HOTEL sigue siempre desconocido (Bernalo
    // no tiene `condicionHotelFechas` calculada para ningún rango), pero el
    // lado PAQUETE SÍ es determinable (`restriccionPorPaquete`, un valor de
    // catálogo sin fecha) — misma combinación ternaria que la búsqueda
    // (`condicionPoliticaBusqueda(undefined, h.paqueteId)`), nunca
    // "desconocido" fijo. Un paquete restringido demuestra "con"/
    // "no_reembolsable" aunque el hotel sea desconocido; un paquete neutro
    // deja el resultado en "desconocido" (nunca inventa que el hotel sea
    // flexible). Se aplica igual a la unidad recomendada y a la no
    // recomendada — ambas pasan por este mismo constructor.
    const itemDeUnidadExploracion = (h: HotelBernaloDescubierto): ItemResto => {
      const info = infoPorHotel[h.hotelId];
      const { condicion, politica } = condicionPoliticaBusqueda(undefined, h.paqueteId);
      return {
        hotelId: h.hotelId, paqueteId: h.paqueteId, nombre: h.hotelNombre,
        precio: null, estrellas: info?.estrellas ?? null, zona: info?.zona ?? null,
        petFriendly: info?.petFriendly ?? false, adultsOnly: info?.adultsOnly ?? false,
        condicion, politica,
      };
    };
    // `precioForzado`: cuando un filtro general (Categoría/Alimentación/
    // Niño 1/Niño 2) obliga a un combo distinto del más barato por defecto,
    // el precio que ordena/pinta el panel del resto debe ser el del combo
    // REALMENTE mostrado en la tarjeta — nunca el de un combo que el usuario
    // ya descartó al elegir el filtro (ver `personaCoincideFiltros`).
    const itemDeBusquedaPersona = (r: BusquedaResultado, precioForzado?: number): ItemResto => {
      const info = infoPorHotel[r.hotelId];
      const { condicion, politica } = condicionPoliticaBusqueda(r.condicion, r.paqueteId);
      return {
        hotelId: r.hotelId, paqueteId: r.paqueteId, nombre: r.hotelNombre ?? "—",
        precio: precioForzado ?? r.total, estrellas: info?.estrellas ?? null, zona: info?.zona ?? null,
        petFriendly: info?.petFriendly ?? false, adultsOnly: info?.adultsOnly ?? false,
        condicion, politica,
      };
    };
    // Unidad en BÚSQUEDA sí trae precio confirmado por el motor (nunca se
    // recalcula acá): el mínimo entre sus combinaciones confirmadas. El lado
    // HOTEL de condición/política queda siempre desconocido (Bernalo no
    // tiene `condicionHotelFechas` calculada para ninguna fecha) — solo
    // aporta el paquete, si su restricción es determinable.
    // `precioForzado`: mismo criterio que la versión persona de arriba — si
    // un filtro general obliga a una opción distinta de la más barata, el
    // precio que ordena/pinta el panel del resto es el de ESA opción, no el
    // mínimo de todo el grupo (que podría ni ser la que se está mostrando).
    const itemDeBusquedaUnidad = (g: GrupoOfertaUnidad<OpcionUnidadConfirmada>, precioForzado?: number): ItemResto => {
      const info = infoPorHotel[g.hotelId];
      const precios = g.opciones.map((o) => o.precioVenta).filter((v): v is number => v != null && v > 0);
      const { condicion, politica } = condicionPoliticaBusqueda(undefined, g.paqueteId);
      return {
        hotelId: g.hotelId, paqueteId: g.paqueteId, nombre: g.opciones[0]?.hotelNombre ?? "—",
        precio: precioForzado ?? (precios.length ? Math.min(...precios) : null),
        estrellas: info?.estrellas ?? null, zona: info?.zona ?? null,
        petFriendly: info?.petFriendly ?? false, adultsOnly: info?.adultsOnly ?? false,
        condicion, politica,
      };
    };

    // ── Modo búsqueda: UNA sola lista, la de la búsqueda ──────────────────
    // Cuando hay una búsqueda vigente, la grilla deja de ser el catálogo de
    // exploración y pasa a ser EXACTAMENTE lo que esa búsqueda produjo:
    //   · persona → las filas que devolvió `buscarHoteles`
    //     (`busquedaPorcion.resultados`), que ya validó fechas, ocupación y
    //     tarifa. NUNCA se completa con la grilla precargada: por eso un hotel
    //     que el motor rechazó no puede reaparecer acá por estar en el
    //     catálogo del destino.
    //   · unidad → los alojamientos que el servidor CONFIRMÓ disponibles
    //     (`busquedaPorcion.unidad`, ya filtrado a `estado === "disponible"`).
    //     Un `sin_disponibilidad` no es un resultado disponible y no llega
    //     hasta acá; un estado desconocido por error técnico tampoco.
    // Los filtros de Pet friendly / Adults Only SÍ aplican (son del usuario).
    // Buscar hotel/Categoría/Alimentación/Acomodación (`filtroTexto`/
    // `filtroCategoria`/`filtroRegimen`/`soloAcom`) TAMBIÉN aplican desde
    // este ajuste — hallazgo corregido: antes `soloAcom` se ignoraba acá
    // ("la búsqueda ya resolvió la composición que se pidió", cierto para
    // Acomodación por HABITACIÓN, ver la auditoría en
    // `lib/tarifario/filtrosBusqueda.ts`) y los otros tres ni siquiera
    // llegaban como prop — la búsqueda por destino usa
    // `busquedaPorcion.resultados`/`.unidad` (este bloque), un array
    // completamente distinto del `filas` que `TarifarioPublic` sí filtraba.
    // Se aplican MÁS ABAJO, después de elegir recomendados (mismo criterio
    // que Pet friendly/Adults Only: una prioridad 1 incompatible desaparece
    // sin promover la 3 al lugar de la 2 — nunca se reordena la selección).
    // Igual que en exploración, la fila persona de un hotel que hoy es unidad
    // se excluye por el canal autoritativo: sería la caché obsoleta de
    // `tarifario_resultado`, no una oferta vigente.
    //
    // Corrección posterior (auditoría) — hoteles recomendados TAMBIÉN
    // ordenan los resultados REALES de la búsqueda: hasta 6 por paquete
    // coincidente (prioridad 1→6), después el resto de lo que el motor
    // devolvió — NUNCA se reintroduce una oferta que la búsqueda rechazó (la
    // selección de recomendados se construye ÚNICAMENTE a partir de
    // `resultadosPersona`/`gruposUnidadBusqueda`, ambos ya acotados a lo que
    // el motor confirmó). Identidad SIEMPRE (hotelId, paqueteId): antes se
    // deduplicaba persona por `hotelId` a secas (`vistos.has(r.hotelId)`),
    // descartando ofertas reales del mismo hotel en un paquete distinto
    // (ej. paquete normal + paquete 3x2) — ya no hay ningún dedup por
    // hotelId, solo por (hotelId,paqueteId), defensivo (`buscarHoteles` ya
    // entrega como máximo una fila por esa combinación).
    if (enBusquedaPorcion && busquedaPorcion) {
      const vistasPersona = new Set<string>();
      const resultadosPersona: BusquedaResultado[] = [];
      // Pet friendly/Adults Only YA NO acotan este candidato inicial (mismo
      // criterio que exploración): se aplican DESPUÉS de elegir recomendados,
      // vía FiltrosResto en el `tarjetas` final — así una prioridad 1
      // incompatible desaparece sin promover la 3 al lugar de la 2.
      for (const r of busquedaPorcion.resultados) {
        if (idsUnidadAutoritativa.has(r.hotelId)) continue;
        const clave = claveOferta(r.hotelId, r.paqueteId);
        if (vistasPersona.has(clave)) continue;
        vistasPersona.add(clave);
        resultadosPersona.push(r);
      }

      // Unidad: `busquedaPorcion.unidad` trae UNA entrada por hotelId con
      // TODAS sus opciones confirmadas — que pueden pertenecer a paquetes
      // DISTINTOS. `agruparOpcionesUnidadPorOferta` (función pura, probada en
      // pruebas/recomendados.test.ts) las reparte por (hotelId,paqueteId):
      // cada grupo conserva EXCLUSIVAMENTE las opciones cotizadas de ESE
      // paquete, nunca las de otro (antes una sola tarjeta mezclaba
      // categorías/alimentaciones de paquetes distintos bajo el mismo hotel).
      // La fuente de precio/disponibilidad (`opcionSel.precioVenta`, ya
      // confirmado por `computarReservaBernalo`) NO cambia — solo se reparte el
      // MISMO arreglo `opciones`, ya autoritativo, por paquete.
      const gruposUnidadBusqueda = agruparOpcionesUnidadPorOferta(
        busquedaPorcion.unidad.flatMap((u) => u.opciones)
      );
      const gruposUnidadPorClave = new Map(
        gruposUnidadBusqueda.map((g) => [claveOferta(g.hotelId, g.paqueteId), g])
      );

      const ofertasPersonaBusqueda = ofertasConPrioridad(resultadosPersona, prioridadesRecomendados);
      const ofertasUnidadBusqueda = ofertasConPrioridad(gruposUnidadBusqueda, prioridadesRecomendados);
      // Una búsqueda siempre está acotada a UN destino — regla de "hasta 6"
      // (nunca la de "top 2", esa es exclusiva del estado global sin búsqueda).
      const paqueteIdsBusqueda = new Set<number>([
        ...resultadosPersona.map((r) => r.paqueteId),
        ...gruposUnidadBusqueda.map((g) => g.paqueteId),
      ]);
      const recomendadasBusqueda = seleccionarRecomendadosPorDestino(
        [...ofertasPersonaBusqueda, ...ofertasUnidadBusqueda],
        paqueteIdsBusqueda
      );
      const clavesRecomendadasBusqueda = new Set(recomendadasBusqueda.map((o) => claveOferta(o.hotelId, o.paqueteId)));

      const tarjetaPersona = (r: BusquedaResultado, marca: MarcaOferta = {}): Tarjeta => ({
        tipo: "busqueda" as const,
        // La key incluye el combo forzado: si el usuario cambia el filtro
        // de Categoría/Alimentación mientras la tarjeta ya está montada, un
        // `key` distinto fuerza un remount limpio (la tarjeta reinicia su
        // selector interno al nuevo combo elegido) en vez de quedarse
        // pegada a la selección manual que tenía antes de cambiar el
        // filtro — mismo criterio que el resto del archivo: nunca un
        // `useEffect` reaccionando al cambio, siempre el remount/handler.
        key: `b-${r.paqueteId}-${r.hotelId}-${marca.catForzada ?? ""}-${marca.regForzada ?? ""}`,
        r, recomendada: marca.recomendada, catForzada: marca.catForzada, regForzada: marca.regForzada,
        combosRestringidos: marca.combosRestringidos,
      });
      // Cierre de UX de la tarjeta unidad: `g.opciones` trae TODAS las
      // combinaciones confirmadas DE ESE PAQUETE (nunca de otro), cada una
      // con su precio público ya saneado — la tarjeta las pinta INLINE
      // (`opcionesBusqueda`, ver `TarjetaUnidadBusqueda`) sin abrir ningún
      // modal ni volver a pedir nada. `ofertas` queda vacío a propósito: esa
      // lista solo la usa el modal de EXPLORACIÓN, que esta tarjeta nunca abre.
      const tarjetaUnidad = (g: GrupoOfertaUnidad<OpcionUnidadConfirmada>, marca: MarcaOferta = {}): Tarjeta => ({
        tipo: "unidad" as const,
        recomendada: marca.recomendada,
        // La `key` incluye paqueteId + la identidad de la BÚSQUEDA vigente
        // (fechas + ocupación + combinaciones confirmadas) + el combo
        // forzado (mismo motivo que la tarjeta persona, arriba) — nunca solo
        // `hotelId`: dos ofertas del mismo hotel en paquetes distintos deben
        // tener claves DISTINTAS (antes colisionaban en `u-${hotelId}-...`,
        // aunque en la práctica solo existía una tarjeta por hotel).
        key: `u-${g.hotelId}-${g.paqueteId}-${claveBusquedaUnidad(g.opciones)}-${marca.catForzada ?? ""}-${marca.regForzada ?? ""}`,
        hotel: {
          hotelId: g.hotelId, hotelNombre: g.opciones[0].hotelNombre, destino: g.opciones[0].destinoNombre,
          ofertas: [], opcionesBusqueda: g.opciones, paqueteId: g.paqueteId, paqueteNombre: g.opciones[0].paqueteNombre,
          catForzada: marca.catForzada, regForzada: marca.regForzada, opcionesRestringidas: marca.opcionesRestringidas,
        },
      });

      // Buscar hotel/Categoría/Alimentación/Acomodación — ver
      // `lib/tarifario/filtrosBusqueda.ts`. Un solo objeto estable para las
      // dos funciones puras de abajo (persona/unidad).
      const filtrosBusqueda: FiltrosBusquedaBooking = {
        texto: filtroTexto, categoria: filtroCategoria, regimen: filtroRegimen, acomodacion: soloAcom,
      };

      // ⚠️ Defecto 2 (corregido, sigue vigente): un builder pasado SUELTO a
      // `.map` recibiría el ÍNDICE como 2º argumento y lo confundiría con la
      // marca de recomendación — por eso todo builder se llama con un
      // callback explícito de UN solo argumento, nunca `.map(tarjetaPersona)`.
      //
      // `recomendadasBusqueda` (arriba) se calculó con el universo COMPLETO,
      // sin filtrar — los filtros generales solo deciden, acá, si la oferta
      // YA elegida como recomendada se pinta o no. Una recomendada que no
      // cumple simplemente no entra a `itemsRecomendados`/
      // `tarjetaPorClaveRecomendada`: deja un hueco (una prioridad 1 menos en
      // pantalla), nunca promueve la prioridad 2/3 a su lugar — mismo
      // criterio que Pet friendly/Adults Only, ya establecido arriba.
      const itemsRecomendados: ItemResto[] = [];
      const tarjetaPorClaveRecomendada = new Map<string, Tarjeta>();
      for (const o of recomendadasBusqueda) {
        const clave = claveOferta(o.hotelId, o.paqueteId);
        const r = resultadosPersona.find((x) => x.hotelId === o.hotelId && x.paqueteId === o.paqueteId);
        if (r) {
          const m = personaCoincideFiltros(r, filtrosBusqueda);
          if (!m.coincide) continue;
          const catForzada = m.comboForzado?.categoria ?? null;
          const regForzada = m.comboForzado?.regimen ?? null;
          tarjetaPorClaveRecomendada.set(clave, tarjetaPersona(r, { recomendada: true, catForzada, regForzada, combosRestringidos: m.combosRestringidos }));
          itemsRecomendados.push(itemDeBusquedaPersona(r, m.comboForzado?.total));
          continue;
        }
        const g = gruposUnidadPorClave.get(clave);
        if (g) {
          const m = unidadCoincideFiltros(g, filtrosBusqueda);
          if (!m.coincide) continue;
          const catForzada = m.opcionForzada?.categoria ?? null;
          const regForzada = m.opcionForzada?.alimentacion ?? null;
          tarjetaPorClaveRecomendada.set(clave, tarjetaUnidad(g, { recomendada: true, catForzada, regForzada, opcionesRestringidas: m.opcionesRestringidas }));
          itemsRecomendados.push(itemDeBusquedaUnidad(g, m.opcionForzada?.precioVenta));
        }
      }
      const restoPersonaCandidatas = resultadosPersona.filter((r) => !clavesRecomendadasBusqueda.has(claveOferta(r.hotelId, r.paqueteId)));
      const restoUnidadCandidatas = gruposUnidadBusqueda.filter((g) => !clavesRecomendadasBusqueda.has(claveOferta(g.hotelId, g.paqueteId)));
      // El resto SÍ es una lista filtrada de entrada (a diferencia de los
      // recomendados, no hay ninguna prioridad que proteger acá): un hotel
      // que no cumple los filtros generales simplemente no aparece en la
      // grilla de "resto del inventario".
      const tarjetaPorClaveResto = new Map<string, Tarjeta>();
      const itemsRestoCandidatos: ItemResto[] = [];
      for (const r of restoPersonaCandidatas) {
        const m = personaCoincideFiltros(r, filtrosBusqueda);
        if (!m.coincide) continue;
        const catForzada = m.comboForzado?.categoria ?? null;
        const regForzada = m.comboForzado?.regimen ?? null;
        tarjetaPorClaveResto.set(claveOferta(r.hotelId, r.paqueteId), tarjetaPersona(r, { catForzada, regForzada, combosRestringidos: m.combosRestringidos }));
        itemsRestoCandidatos.push(itemDeBusquedaPersona(r, m.comboForzado?.total));
      }
      for (const g of restoUnidadCandidatas) {
        const m = unidadCoincideFiltros(g, filtrosBusqueda);
        if (!m.coincide) continue;
        const catForzada = m.opcionForzada?.categoria ?? null;
        const regForzada = m.opcionForzada?.alimentacion ?? null;
        tarjetaPorClaveResto.set(claveOferta(g.hotelId, g.paqueteId), tarjetaUnidad(g, { catForzada, regForzada, opcionesRestringidas: m.opcionesRestringidas }));
        itemsRestoCandidatos.push(itemDeBusquedaUnidad(g, m.opcionForzada?.precioVenta));
      }
      return { itemsRecomendados, tarjetaPorClaveRecomendada, itemsRestoCandidatos, tarjetaPorClaveResto };
    }

    // ── Exploración (sin búsqueda vigente): recomendados (persona + unidad
    // combinados, hallazgo 3) + resto ──────────────────────────────────────
    const cardsPersona = hoteles.filter((c) => !idsUnidadAutoritativa.has(c.hotelId));
    const claveCardPersona = (c: HotelCard) => `p-${c.hotelId}-${c.paqueteId}`;
    const claveCardUnidad = (h: HotelBernaloDescubierto) => `u-${h.hotelId}-${h.paqueteId}`;

    const ofertasPersona = ofertasConPrioridad(cardsPersona, prioridadesRecomendados);
    const ofertasUnidad = ofertasConPrioridad(hotelesUnidadVisibles, prioridadesRecomendados);
    const recomendadas: OfertaPrioridad[] = destinoActivoSub
      ? seleccionarRecomendadosPorDestino(
          [...ofertasPersona, ...ofertasUnidad],
          new Set([...cardsPersona.map((c) => c.paqueteId).filter((p): p is number => p != null), ...hotelesUnidadVisibles.map((h) => h.paqueteId)])
        )
      : seleccionarRecomendadosGlobalInicial([...ofertasPersona, ...ofertasUnidad]);
    const clavesRecomendadas = new Set(recomendadas.map((o) => claveOferta(o.hotelId, o.paqueteId)));
    const esRecomendada = (hotelId: number, paqueteId: number | undefined | null) =>
      paqueteId != null && clavesRecomendadas.has(claveOferta(hotelId, paqueteId));

    const itemsRecomendados: ItemResto[] = [];
    const tarjetaPorClaveRecomendada = new Map<string, Tarjeta>();
    for (const o of recomendadas) {
      const clave = claveOferta(o.hotelId, o.paqueteId);
      const cPersona = cardsPersona.find((c) => c.hotelId === o.hotelId && c.paqueteId === o.paqueteId);
      if (cPersona) {
        tarjetaPorClaveRecomendada.set(clave, { tipo: "persona" as const, key: claveCardPersona(cPersona), card: cPersona, recomendada: true });
        itemsRecomendados.push(itemDePersona(cPersona));
        continue;
      }
      const hUnidad = hotelesUnidadVisibles.find((h) => h.hotelId === o.hotelId && h.paqueteId === o.paqueteId);
      if (hUnidad) {
        tarjetaPorClaveRecomendada.set(clave, {
          tipo: "unidad" as const,
          key: claveCardUnidad(hUnidad),
          recomendada: true,
          hotel: {
            hotelId: hUnidad.hotelId, hotelNombre: hUnidad.hotelNombre, destino: hUnidad.destinoNombre,
            ofertas: [hUnidad], paqueteId: hUnidad.paqueteId, paqueteNombre: hUnidad.paqueteNombre,
          },
        });
        itemsRecomendados.push(itemDeUnidadExploracion(hUnidad));
      }
    }

    // Estado global inicial (A): SIN búsqueda/destino activo, el resto del
    // inventario NO se muestra — solo recomendados (si hay). Con destino/
    // búsqueda (B): resto (persona Y unidad, cada oferta por su propia
    // identidad hotelId+paqueteId — nunca fusionada), excluyendo cualquier
    // oferta ya mostrada como recomendada. El orden/filtro real se aplica
    // más abajo (`tarjetas`), nunca acá.
    let itemsRestoCandidatos: ItemResto[] = [];
    const tarjetaPorClaveResto = new Map<string, Tarjeta>();
    if (destinoActivoSub) {
      const restoPersonaCandidatas = cardsPersona.filter((c) => !esRecomendada(c.hotelId, c.paqueteId));
      const restoUnidadCandidatas = hotelesUnidadVisibles.filter((h) => !esRecomendada(h.hotelId, h.paqueteId));
      for (const c of restoPersonaCandidatas) {
        tarjetaPorClaveResto.set(claveOferta(c.hotelId, c.paqueteId as number), { tipo: "persona" as const, key: claveCardPersona(c), card: c });
      }
      for (const h of restoUnidadCandidatas) {
        tarjetaPorClaveResto.set(claveOferta(h.hotelId, h.paqueteId), {
          tipo: "unidad" as const,
          key: claveCardUnidad(h),
          hotel: { hotelId: h.hotelId, hotelNombre: h.hotelNombre, destino: h.destinoNombre, ofertas: [h], paqueteId: h.paqueteId, paqueteNombre: h.paqueteNombre },
        });
      }
      itemsRestoCandidatos = [
        ...restoPersonaCandidatas.map(itemDePersona),
        ...restoUnidadCandidatas.map(itemDeUnidadExploracion),
      ];
    }
    return { itemsRecomendados, tarjetaPorClaveRecomendada, itemsRestoCandidatos, tarjetaPorClaveResto };
  }, [
    hoteles, hotelesUnidadVisibles, hotelIdsUnidadAutoritativos, enBusquedaPorcion, busquedaPorcion, infoPorHotel,
    destinoActivoSub, prioridadesRecomendados, condicionPorOferta, politicaPorOferta,
    restriccionPorPaquete, filtroTexto, filtroCategoria, filtroRegimen, soloAcom,
  ]);

  // Opciones REALES del panel de filtros — nunca una lista global inventada
  // (regla: sin destino, no hay zonas que ofrecer). Incluyen TANTO
  // recomendados como resto (regla cerrada 1: los filtros aplican a TODAS
  // las ofertas visibles) y se derivan de `datosBase` — referencialmente
  // estables mientras destino/búsqueda no cambien de verdad, así que tocar
  // un filtro/orden nunca las recalcula ni las "resetea".
  const universoFiltrable = useMemo(
    () => [...datosBase.itemsRecomendados, ...datosBase.itemsRestoCandidatos, ...itemsSolicitud],
    [datosBase, itemsSolicitud]
  );
  const zonasRestoDisponibles = useMemo(() => zonasDisponibles(universoFiltrable), [universoFiltrable]);
  const estrellasRestoDisponibles = useMemo(() => estrellasDisponibles(universoFiltrable), [universoFiltrable]);
  // `filtrosResto` (estado crudo) SÍ se poda/restablece de verdad —
  // `podarZonasEstrellas`/`restablecerControlesOcultos` (ver `cambiarSub`,
  // `confirmarDestinoBloqueo`, `confirmarBusquedaPorcion` más arriba) lo
  // recortan en el mismo handler síncrono que confirma/limpia destino/
  // búsqueda/pestaña — nunca con un `useEffect` reaccionando al cambio, y
  // nunca dejando que una zona/estrella/condición/política elegida en un
  // contexto (ej. Bloqueo) siga filtrando en silencio otro contexto (ej. el
  // estado global de Porción terrestre). `filtrosVistaEfectivos` sigue
  // intersectando zona/estrellas contra lo disponible AHORA como una defensa
  // adicional (nunca hace daño, cubre cualquier caso donde la poda del
  // handler no alcanzara a correr todavía en este mismo render) — pero el
  // contrato real es que, tras cualquier cambio de contexto, `filtrosResto`
  // YA queda correcto por sí solo, sin depender de esta intersección.
  // Pet friendly/Adults Only se mezclan AQUÍ (nunca antes de seleccionar
  // recomendados, ver `datosBase` más arriba) — mismo estado reutilizado
  // (`soloPetFriendly`/`soloAdultsOnly`, un solo control, sin duplicar) pero
  // ahora aplicado como filtro POSTERIOR, igual que zona/estrellas/condición/
  // política: excluye ofertas incompatibles sin promover ninguna otra.
  const filtrosVistaEfectivos = useMemo(
    () => ({
      ...filtrosEfectivos(filtrosResto, zonasRestoDisponibles, estrellasRestoDisponibles),
      petFriendly: soloPetFriendly,
      adultsOnly: soloAdultsOnly,
    }),
    [filtrosResto, zonasRestoDisponibles, estrellasRestoDisponibles, soloPetFriendly, soloAdultsOnly]
  );

  // `tarjetas` — filtra TODO (recomendados + resto) por los mismos filtros;
  // los recomendados que sobreviven conservan su prioridad/bloque exactos
  // (`filtrarPorFiltros`, sin reordenar); el resto pasa además por el orden
  // elegido (`ordenarYFiltrarResto`) — el selector de orden NUNCA toca los
  // recomendados.
  const tarjetas = useMemo<Tarjeta[]>(() => {
    const recomendadasFiltradas = filtrarPorFiltros(datosBase.itemsRecomendados, filtrosVistaEfectivos)
      .map((it) => datosBase.tarjetaPorClaveRecomendada.get(claveOferta(it.hotelId, it.paqueteId)))
      .filter((t): t is Tarjeta => t != null);
    const solicitudPorClave = new Map<string, Tarjeta>(
      hotelesSolicitudVisibles.map((h) => [claveOferta(h.hotelId, h.paqueteId), { tipo: "solicitud" as const, key: `s-${h.hotelId}-${h.paqueteId}`, hotel: h }])
    );
    const restoOrdenado = ordenarYFiltrarResto([...datosBase.itemsRestoCandidatos, ...itemsSolicitud], { orden: ordenResto, filtros: filtrosVistaEfectivos })
      .map((it) => datosBase.tarjetaPorClaveResto.get(claveOferta(it.hotelId, it.paqueteId)) ?? solicitudPorClave.get(claveOferta(it.hotelId, it.paqueteId)))
      .filter((t): t is Tarjeta => t != null);
    return [...recomendadasFiltradas, ...restoOrdenado];
  }, [datosBase, itemsSolicitud, hotelesSolicitudVisibles, ordenResto, filtrosVistaEfectivos]);

  // Portada (sin búsqueda ni destino): «Hoteles bajo solicitud» va DESPUÉS de los recomendados, con los mismos filtros siempre visibles
  // (Pet friendly / Adults Only) y un máximo de tarjetas por paquete.
  const solicitudesPortada = useMemo(
    () => (destinoActivoSub !== "" || enBusquedaPorcion
      ? []
      : limitarPorPaquete(hotelesSolicitudVisibles.filter((h) => pasaFiltrosResto(itemRestoDeSolicitud(h), filtrosVistaEfectivos)), MAX_SOLICITUD_POR_PAQUETE_PORTADA)),
    [hotelesSolicitudVisibles, destinoActivoSub, enBusquedaPorcion, filtrosVistaEfectivos]
  );

  // El panel de orden/zona/estrellas/condición/política del RESTO solo tiene
  // sentido cuando el resto puede mostrarse (regla cerrada 1: en el estado
  // global inicial, sin destino/búsqueda, el resto sigue vacío siempre).
  const mostrarControlesResto = destinoActivoSub !== "" || enBusquedaPorcion;

  const [abierto, setAbierto] = useState<HotelCard | null>(null);
  const [detalleHotel, setDetalleHotel] = useState<EstadoDetalle<FilaTarifario> | null>(null);
  const [receptivoAbierto, setReceptivoAbierto] = useState<ReceptivoModalInfo | null>(null);
  // Clave del hotel/módulo actualmente abierto — se lee dentro del `.then()`
  // para descartar una respuesta que ya no corresponde a lo que el usuario
  // tiene abierto AHORA (carrera: abrir el hotel A, cerrarlo y abrir el hotel
  // B antes de que la respuesta de A llegue). Un `ref` (no el estado
  // `abierto`) porque el cierre del `.then` capturaría el valor de `abierto`
  // en el momento en que se llamó `abrirHotel`, no en el momento en que la
  // respuesta realmente llega.
  const claveAbiertaRef = useRef<string | null>(null);
  // #90: fechas/salida elegidas en la tarjeta; el modal las conserva y muestra los importes calculados para ellas (null = precios publicados de referencia).
  const [seleccionAbierta, setSeleccionAbierta] = useState<SeleccionTarjeta | null>(null);

  // Abrir un hotel dispara el detalle bajo demanda (Tier 2) — la tarjeta y el
  // resto de la grilla YA están pintadas (vienen del resumen); un error acá
  // NUNCA las borra ni las altera, solo afecta lo que se ve DENTRO del modal
  // (ver `HotelModal` más abajo). `conCacheDetalle` deduplica si el mismo
  // hotel/módulo/ALCANCE ya está en vuelo y reutiliza un detalle ya resuelto
  // durante esta visita, sin volver a pedirlo.
  //
  // ⚠️ Alcance activo (ronda 6, ítem 2 — endurece la revisión anterior, que
  // solo usaba `salidasFiltradas.map(s => s.id)` como `bloqueoIds`): eso
  // dejaba fuera `salidaSel` (`salidasFiltradas` solo aplica origen/destino,
  // no la salida puntual elegida en el tercer selector — ver más arriba) y
  // no cubría categoría/régimen/búsqueda ni el submódulo Porción terrestre
  // (que no tenía NINGÚN alcance). `h.filas` (las filas de resumen de ESTA
  // tarjeta, ya armadas por el `useMemo` de `hoteles` de arriba) es la
  // fuente correcta: ya refleja TODOS los filtros activos en cascada — los
  // de TarifarioPublic.tsx (búsqueda/categoría/régimen, aplicados ANTES de
  // que `filas` llegue como prop a este componente) Y los propios de esta
  // vista (submódulo/cupos/origen/destino/salidaSel, aplicados al construir
  // `conHotel`/`hoteles`). Cada `FilaResumen` de `h.filas` ya trae los 10
  // campos de `ComboIdentidad` (módulo/paquete/bloqueo/salida/hotel/
  // categoría/régimen/fechas/moneda) — se pasa TAL CUAL como alcance, sin
  // transformar. Los combos entran en la CLAVE de caché (`claveDetalleHotel`)
  // Y como allow-list autoritativo en el servidor (`obtenerDetalleHotel`,
  // post-filtra ahí, no solo usa el alcance como hint de consulta): cambiar
  // CUALQUIER filtro y volver a abrir el MISMO hotel nunca reutiliza el
  // detalle cacheado de un alcance distinto, y el servidor nunca devuelve un
  // combo que el usuario ya no tiene visible.
  function abrirHotel(h: HotelCard, seleccion: SeleccionTarjeta | null = null) {
    setAbierto(h);
    setSeleccionAbierta(seleccion);
    setDetalleHotel({ estado: "cargando" });
    const esBloqueo = sub === "bloqueo";
    const dinamico = esOfertaDinamica(h.filas);
    const clave = dinamico
      ? `hotel:dinamico:${h.hotelId}:${h.paqueteId}:${claveComboAlcanceNormalizada(h.filas)}`
      : claveDetalleHotel(esBloqueo ? "bloqueo" : "porcion_terrestre", h.hotelId, h.filas);
    claveAbiertaRef.current = clave;
    const args = esBloqueo
      ? { modulo: "bloqueo" as const, hotelId: h.hotelId, combos: h.filas }
      : { modulo: "porcion_terrestre" as const, hotelId: h.hotelId, combos: h.filas };
    conCacheDetalle(clave, () => (dinamico ? cargarDetalleDinamico(h.filas) : obtenerDetalleHotel(args)))
      .then((r) => {
        if (claveAbiertaRef.current !== clave) return; // otro hotel/alcance se abrió mientras tanto
        setDetalleHotel(r.ok ? { estado: "ok", filas: r.filas } : { estado: "error", mensaje: r.error });
      })
      .catch(() => {
        if (claveAbiertaRef.current !== clave) return;
        setDetalleHotel({ estado: "error", mensaje: MSG_ERROR_DETALLE_HOTEL });
      });
  }

  function cerrarHotel() {
    claveAbiertaRef.current = null;
    setAbierto(null);
    setSeleccionAbierta(null);
    setDetalleHotel(null);
  }

  // Receptivos (servicios) para su submódulo: agrupados por nombre con su
  // "desde", y luego por destino (una sección por destino) para no mezclarlos.
  const SIN_DESTINO = "Otros / todo destino";
  const receptivosPorDestino = useMemo(() => {
    const map = new Map<string, Receptivo>();
    for (const f of filas.filter((f) => f.modulo === "servicios" && f.servicio_nombre)) {
      const k = `${f.servicio_nombre}|${f.destino_nombre ?? ""}`;
      const prev = map.get(k);
      // `desde_general` = ya es el mínimo agregado de ese servicio (sin
      // acomodación, calculado en SQL) — el resumen NO trae `precio_pvp` por
      // fila (esa columna solo existe en el detalle completo, bajo demanda).
      const p = Number(f.desde_general) || 0;
      if (!prev) {
        map.set(k, {
          servicioId: f.servicio_id ?? null, paqueteId: f.paquete_id ?? null, nombre: f.servicio_nombre as string, destino: f.destino_nombre,
          descripcion: f.descripcion ?? null, foto: f.servicio_id != null ? (fotosPorServicio[f.servicio_id] ?? null) : null,
          desde: p, moneda: f.moneda,
        });
      } else if (p > 0 && p < prev.desde) prev.desde = p;
    }
    const porDestino = new Map<string, Receptivo[]>();
    for (const r of map.values()) {
      const key = r.destino ?? SIN_DESTINO;
      const arr = porDestino.get(key) ?? [];
      arr.push(r);
      porDestino.set(key, arr);
    }
    for (const arr of porDestino.values()) arr.sort((a, b) => a.nombre.localeCompare(b.nombre));
    return [...porDestino.entries()].sort(([a], [b]) => (a === SIN_DESTINO ? 1 : b === SIN_DESTINO ? -1 : a.localeCompare(b)));
  }, [filas, fotosPorServicio]);

  // Servicios opcionales (add-on) de CADA paquete puntual — de `filasAddon`
  // (sin el recorte que aplica `filas`/`filasVisibles` para la vitrina plana
  // de Servicios), agrupados por paquete_id en vez de por destino, para
  // ofrecer en el modal del hotel SOLO los add-on de su propio paquete (nunca
  // los de otros destinos, a diferencia de la pestaña Receptivos).
  const addonsPorPaquete = useMemo(() => {
    const map = new Map<number, Map<string, Receptivo>>();
    for (const f of filasAddon) {
      if (f.modulo !== "servicios" || !f.servicio_nombre || f.paquete_id == null) continue;
      let porNombre = map.get(f.paquete_id);
      if (!porNombre) { porNombre = new Map(); map.set(f.paquete_id, porNombre); }
      const prev = porNombre.get(f.servicio_nombre);
      const p = Number(f.desde_general) || 0;
      if (!prev) {
        porNombre.set(f.servicio_nombre, {
          servicioId: f.servicio_id ?? null, paqueteId: f.paquete_id, nombre: f.servicio_nombre, destino: f.destino_nombre,
          descripcion: f.descripcion ?? null, foto: f.servicio_id != null ? (fotosPorServicio[f.servicio_id] ?? null) : null,
          desde: p, moneda: f.moneda,
        });
      } else if (p > 0 && p < prev.desde) prev.desde = p;
    }
    const out = new Map<number, Receptivo[]>();
    for (const [pid, porNombre] of map) out.set(pid, [...porNombre.values()].sort((a, b) => a.nombre.localeCompare(b.nombre)));
    return out;
  }, [filasAddon, fotosPorServicio]);

  const SUBTABS = [
    { key: "bloqueo", label: "Paquetes" },
    { key: "porcion_terrestre", label: "Porción terrestre" },
    { key: "receptivos", label: "Receptivos" },
  ] as const;

  // Destinos de Porción terrestre — la UNIÓN real (persona + unidad), y la
  // ÚNICA lista de destinos de esta pestaña: alimenta el selector de
  // exploración de la grilla Y el selector del motor de búsqueda
  // (`BuscadorBooking`).
  //
  // Antes había DOS listas, y la del motor se armaba SÓLO con filas persona:
  // un destino que existía únicamente por hoteles unidad quedaba fuera de su
  // desplegable, así que el motor —que desde `buscarAlojamientosUnidadPorFechas`
  // SÍ sabe resolver esos hoteles— no se podía invocar para ese destino desde la
  // UI. Un destino ofrecible que no se puede seleccionar es un destino que no se
  // puede buscar.
  //
  // La unión vive en `destinosPorcionPublica` (función pura) y no acá: así la
  // prueba la ejercita con un catálogo de fixture —incluido el caso
  // "sin ninguna fila persona y con un hotel unidad"— en vez de verificar su
  // forma por texto fuente.
  const destinosPorcion = useMemo(
    () => destinosPorcionPublica(filas, hotelesBernalo),
    [filas, hotelesBernalo]
  );
  // Destinos disponibles de RECEPTIVOS para el filtro de su mini-motor.
  const destinosServicios = useMemo(
    () => [...new Set(filas.filter((f) => f.modulo === "servicios" && f.destino_nombre).map((f) => f.destino_nombre as string))].sort((a, b) => a.localeCompare(b)),
    [filas]
  );

  // Submódulos: Bloqueos · Porción terrestre · Receptivos — pestañas de tipo
  // de producto, mismo patrón segmentado que el resto del shell. `sub` sigue
  // siendo el único estado (acá mismo); esto solo decide DÓNDE se pintan los
  // botones: se portan al slot que monta `TarifarioPublic` (misma fila que
  // su selector de vista).
  //
  // Corrección (verificación en navegador, hallazgo confirmado con CPU
  // throttling 4x): un fallback inline "mientras el slot no está listo"
  // parecía prudente, pero el slot SIEMPRE llega null en el primer render
  // (SSR y primera pasada de hidratación no tienen DOM todavía) — así que ese
  // fallback SIEMPRE se pintaba primero, en SU posición (una fila propia,
  // debajo de la franja superior), y saltaba a la posición final del slot en
  // cuanto el ref-callback confirmaba el nodo. El salto era real (~50px) y
  // perceptible, no una duda teórica. Nunca hay DOS copias visibles a la vez
  // (esto sigue siendo un solo render condicional), pero la posición sí
  // cambiaba. `null` mientras el slot no está listo evita la reserva de una
  // fila en el lugar equivocado: las pestañas aparecen directamente en su
  // posición final (el slot), sin una parada intermedia que después salte.
  const subtabsBotones = (
    <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
      {SUBTABS.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => cambiarSub(t.key)}
          className="rounded-lg border border-transparent px-3.5 py-2 text-[13px] font-semibold transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)] sm:text-sm"
          // Seleccionada = verde D'Spacios (texto oscuro legible + fondo
          // pálido + borde sutil, derivadas de --brand-success en
          // globals.css) — mismo criterio que el selector de vista de
          // TarifarioPublic (Vista tabla/Booking/Programas), nunca texto
          // verde sobre un fondo azul sólido.
          style={sub === t.key
            ? { backgroundColor: "var(--brand-success-bg)", color: "var(--brand-success-dark)", borderColor: "var(--brand-success)" }
            : { color: "#475569" }}
        >
          {t.label}
        </button>
      ))}
    </div>
  );

  // Mismo criterio de color que TarifarioPublic (azul = estructura, verde =
  // valor concreto elegido en vez del placeholder "Todos"/"Todas las
  // salidas"): se reutiliza para Origen/Destino/Salida de Bloqueo, la única
  // búsqueda de esta vista que no vive en un componente `Buscador*` aparte.
  const campoBloqueoCls = (activo: boolean) =>
    `w-full rounded-lg border py-2 pl-8 pr-3 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)] ${activo ? "border-[var(--brand-success)] bg-[var(--brand-success)]/10 text-slate-900 font-semibold" : "border-slate-200 bg-slate-50 text-slate-800"}`;
  const iconoBloqueoCls = (activo: boolean) => `pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 ${activo ? "text-[var(--brand-success)]" : "text-slate-400"}`;

  return (
    <TextosCategoriaProvider textos={textosCategoria}>
    <div>
      {subtabsSlot && createPortal(subtabsBotones, subtabsSlot)}

      {/* #35: modo explícito «Cotización comparativa» (apagado por defecto) */}
      <ModoComparativaBooking />

      {/* Buscador de BLOQUEOS: origen → destino → salida (vuelo) */}
      {sub === "bloqueo" && (
        <div className="mb-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_10px_25px_-5px_rgba(29,124,154,0.08),0_8px_10px_-6px_rgba(29,124,154,0.04)] sm:p-5">
          <p className="mb-3 text-sm font-bold text-slate-900">Buscar vuelo + hotel (paquete)</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Origen</label>
              <div className="relative">
                <PlaneTakeoff className={iconoBloqueoCls(!!origenSel)} aria-hidden />
                <select value={origenSel} onChange={(e) => { setOrigenSel(e.target.value); confirmarDestinoBloqueo(""); }} className={campoBloqueoCls(!!origenSel)}>
                  <option value="">Todos</option>
                  {origenes.map((o) => <option key={o.clave} value={o.clave}>{o.etiqueta.toLocaleUpperCase("es")}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Destino</label>
              <div className="relative">
                <PlaneLanding className={iconoBloqueoCls(!!destinoSel)} aria-hidden />
                <select value={destinoSel} onChange={(e) => confirmarDestinoBloqueo(e.target.value)} className={campoBloqueoCls(!!destinoSel)}>
                  <option value="">Todos</option>
                  {destinosPaquetes.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Salida (vuelo)</label>
              <div className="relative">
                <CalendarClock className={iconoBloqueoCls(salidaSel !== null)} aria-hidden />
                <select value={valorSalidaElegida(salidaSel)} onChange={(e) => setSalidaSel(leerSalidaElegida(e.target.value))} className={campoBloqueoCls(salidaSel !== null)}>
                  <option value="">Todas las salidas</option>
                  {salidasFiltradas.map((s) => (
                    <option key={`b:${s.id}`} value={valorSalidaElegida({ tipo: "bloqueo", id: s.id })}>
                      {s.origen} → {s.destino} · {fmtFecha(s.fechaIda)}–{fmtFecha(s.fechaRegreso)}{s.noches ? ` (${s.noches}N)` : ""} · {s.cupos} cupos
                    </option>
                  ))}
                  {salidasDinamicasFiltradas.map((s) => (
                    <option key={`d:${s.id}`} value={valorSalidaElegida({ tipo: "dinamico", id: s.id })}>{etiquetaSalidaDinamica(s)}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-slate-400">Elige el origen y el destino; las fechas salen del vuelo (no son libres). El resto (habitaciones y acomodación) se elige en cada hotel.</p>
        </div>
      )}

      {sub === "receptivos" ? (
        moduloServiciosError ? (
          // Carga diferida del módulo "servicios" (primera pantalla B2C): un
          // fallo técnico se muestra con reintentar — nunca como "No hay
          // receptivos publicados" (eso afirmaría algo que no se sabe: la
          // consulta ni se pudo completar).
          <div className="py-12 text-center">
            <p className="text-sm text-red-500">{moduloServiciosError}</p>
            <button type="button" onClick={onReintentarModuloServicios} className="mt-2 text-xs font-medium" style={{ color: "var(--brand-accent)" }}>
              Reintentar
            </button>
          </div>
        ) : moduloServiciosCargando ? (
          <div className="relative min-h-[360px]">
            <LoadingScreen fullScreen={false} label="Cargando receptivos…" />
          </div>
        ) : (
        <>
        <BuscadorReceptivos
          destinos={destinosServicios}
          fotosPorServicio={fotosPorServicio}
          initial={addonsIntent}
          onConsumedInitial={() => setAddonsIntent(null)}
          onModoAcotado={setReceptivosAcotado}
          onAgregar={(item) => { add(item); openDrawer(); }}
          onVerDetalle={(r) => setReceptivoAbierto({
            nombre: r.nombre, destino: r.destino, descripcion: r.descripcion,
            foto: fotosPorServicio[r.servicioId] ?? null, precio: r.total, moneda: r.moneda,
            notaPrecio: `total · ${r.pax} pax · ${r.noches} noche${r.noches === 1 ? "" : "s"}`,
            paqueteId: r.paqueteId ?? null,
          })}
        />
        {/* Modo acotado (abierto desde "+ Agregar servicios / tours" con un
            paquete de origen): la vitrina general del destino NO se muestra
            debajo — mostrarla ahí se leía como si esos ~100 servicios también
            fueran parte del paquete (la causa raíz del defecto reportado).
            Vuelve a aparecer solo tras "Limpiar resultados" (ver
            `BuscadorReceptivos`/`receptivosAcotado`) o en entrada directa a
            Receptivos, donde nunca estuvo acotada. */}
        {receptivosAcotado == null && (
          receptivosPorDestino.length === 0 ? (
            <p className="py-12 text-center text-sm text-gray-400">No hay receptivos publicados.</p>
          ) : (
            <ExploraReceptivos porDestino={receptivosPorDestino} onVer={setReceptivoAbierto} />
          )
        )}
        </>
        )
      ) : (
      <>
      {/* Mini-motor por fechas: solo en Porción terrestre (en bloqueo manda el
          vuelo). Recibe `destinosPorcion` — la unión persona + unidad —, no una
          lista propia: el motor resuelve las dos mitades, así que su selector
          tiene que ofrecer exactamente lo que el motor puede devolver. */}
      {sub === "porcion_terrestre" && (
        <BuscadorBooking destinos={destinosPorcion} onBusqueda={confirmarBusquedaPorcion} sugerenciaPedida={sugerenciaPedida} onPendingChange={setBuscandoPorcion} />
      )}

      {/* Aviso NO bloqueante: la mitad "unidad" de la búsqueda vigente no se
          pudo completar con confianza (fallo técnico o evaluación parcial —
          ver `EstadoBusquedaPorcion.avisoUnidad`). Los resultados persona de
          abajo siguen siendo los completos; esto nunca los reemplaza ni los
          oculta, solo avisa que la mitad unidad puede estar incompleta. */}
      {enBusquedaPorcion && busquedaPorcion?.avisoUnidad && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          {busquedaPorcion.avisoUnidad}
        </div>
      )}

      {/* #102 — hoteles que NO se pudieron evaluar porque su política de edades de niño/infante es ambigua o está incompleta:
          se declaran «en revisión» en vez de omitirlos en silencio o inventar una tarifa de menor. */}
      {enBusquedaPorcion && !!busquedaPorcion?.enRevision?.length && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800" data-testid="hoteles-en-revision">
          <p className="font-medium">{busquedaPorcion.enRevision.length === 1 ? "1 hotel no se pudo cotizar" : `${busquedaPorcion.enRevision.length} hoteles no se pudieron cotizar`} con estas edades de menores:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {busquedaPorcion.enRevision.map((h) => (
              <li key={`${h.paqueteId}-${h.hotelId}`}>{h.motivo ?? `${h.hotelNombre ?? "Un hotel"}: su configuración de edades de niño/infante es ambigua o está incompleta y requiere revisión.`}</li>
            ))}
          </ul>
        </div>
      )}

      {sub === "bloqueo" && moduloPaquetesError ? (
        // Carga diferida de "Paquetes" (bloqueo+dinamico), eager-on-mount en
        // la página pública: el encabezado/buscador ya están montados desde
        // antes de esta consulta — solo la grilla de abajo queda bloqueada
        // hasta reintentar.
        <div className="py-12 text-center">
          <p className="text-sm text-red-500">{moduloPaquetesError}</p>
          <button type="button" onClick={onReintentarModuloPaquetes} className="mt-2 text-xs font-medium" style={{ color: "var(--brand-accent)" }}>
            Reintentar
          </button>
        </div>
      ) : sub === "bloqueo" && moduloPaquetesCargando ? (
        <div className="relative min-h-[360px]">
          <LoadingScreen fullScreen={false} label="Cargando paquetes…" />
        </div>
      ) : sub === "porcion_terrestre" && moduloPorcionError ? (
        // Carga diferida del módulo "porcion_terrestre" (primera pantalla
        // B2C): un fallo técnico se muestra con reintentar — el buscador de
        // arriba sigue montado (reutiliza `destinosPorcion`, que ya incluye
        // los hoteles por unidad cargados eager), solo la grilla de abajo
        // queda bloqueada hasta reintentar.
        <div className="py-12 text-center">
          <p className="text-sm text-red-500">{moduloPorcionError}</p>
          <button type="button" onClick={onReintentarModuloPorcion} className="mt-2 text-xs font-medium" style={{ color: "var(--brand-accent)" }}>
            Reintentar
          </button>
        </div>
      ) : sub === "porcion_terrestre" && moduloPorcionCargando ? (
        <div className="relative min-h-[360px]">
          <LoadingScreen fullScreen={false} label="Cargando tarifas de porción terrestre…" />
        </div>
      ) : sub === "porcion_terrestre" && buscandoPorcion ? (
        // Búsqueda de Porción terrestre EN VUELO: `onBusqueda(null)` ya limpió
        // `busquedaPorcion` de forma síncrona al arrancar (ver `buscar()` en
        // BuscadorBooking.tsx), así que sin esta rama la grilla de abajo caía
        // al catálogo de exploración — visible como si fuera el resultado
        // nuevo (bug reportado en Preview). En su lugar, el isotipo ocupa
        // TODO el área de resultados (título/filtros/grilla no se pintan
        // mientras dura) — `min-h` evita un salto de layout cuando la sección
        // todavía no tiene la altura real de una grilla con tarjetas.
        <div className="relative min-h-[360px]">
          <LoadingScreen fullScreen={false} label="Buscando hoteles…" />
        </div>
      ) : (
      <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
          {!mostrarControlesResto ? (
            tarjetas.length ? "Hoteles recomendados" : ""
          ) : sub === "bloqueo" ? (
            "Hoteles disponibles"
          ) : enBusquedaPorcion ? (
            // Modo búsqueda: la grilla de abajo ya no es el catálogo de
            // exploración sino el resultado de la búsqueda. Decirlo evita
            // que se lea como "y además hay todo esto" — y deja claro por
            // qué desaparecieron los hoteles de otros destinos.
            <>
              Resultados de tu búsqueda{` en ${busquedaPorcion.destino}`}
              <span className="ml-2 font-normal normal-case text-gray-400">
                {busquedaPorcion.fechaIda} → {busquedaPorcion.fechaRegreso}
              </span>
            </>
          ) : (
            "O explora todos los alojamientos"
          )}
          <span className="ml-2 font-normal normal-case text-gray-400">({tarjetas.length})</span>
        </p>
      </div>
      {!mostrarControlesResto && tarjetas.length > 0 && (
        <p className="mb-3 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900" data-testid="nota-recomendados">{NOTA_RECOMENDADOS}</p>
      )}
      <PanelFiltrosResto
        ordenResto={ordenResto}
        onOrdenChange={setOrdenResto}
        filtros={filtrosVistaEfectivos}
        onFiltrosChange={setFiltrosResto}
        zonas={zonasRestoDisponibles}
        estrellas={estrellasRestoDisponibles}
        soloPetFriendly={soloPetFriendly}
        onSoloPetFriendlyChange={setSoloPetFriendly}
        soloAdultsOnly={soloAdultsOnly}
        onSoloAdultsOnlyChange={setSoloAdultsOnly}
        mostrarControlesResto={mostrarControlesResto}
      />
      {/* Estado vacío de la GRILLA (exploración). En modo búsqueda NO se
          pinta: hay un estado vacío ÚNICO de búsqueda más abajo, junto a la
          lista unificada — dos mensajes vacíos para la misma grilla dirían lo
          mismo dos veces, y el de acá además invitaría a "quitar filtros", que
          no es el problema cuando el resultado está cerrado por destino. */}
      {!tarjetas.length && !enBusquedaPorcion && !solicitudesPortada.length && <p className="py-8 text-center text-sm text-gray-400">No hay alojamientos para los filtros aplicados. Prueba quitar filtros o cambiar de pestaña (Paquetes/Porción).</p>}
      {/* Estado vacío ÚNICO de la búsqueda — uno solo para persona y unidad,
          porque la lista es una sola. Distingue dos situaciones que NO son la
          misma y no se resuelven igual:
            · la búsqueda SÍ trajo resultados y fueron los filtros del usuario
              los que los ocultaron (salida: quitar un filtro);
            · la búsqueda no encontró nada (salida: el diagnóstico real y,
              solo si el motivo fue de fechas, las fechas alternativas con
              tarifa — cambiar de fecha no arregla un problema de capacidad). */}
      {enBusquedaPorcion && !tarjetas.length && (
        <div className="rounded-xl border border-dashed border-gray-200 py-8 text-center">
          {resultadosBusquedaVisibles > 0 ? (
            <p className="text-sm text-gray-500">
              Tus filtros ocultaron los {resultadosBusquedaVisibles} resultado(s) de esta búsqueda. Quita un filtro para verlos de nuevo.
            </p>
          ) : (
            <>
              <p className="text-sm text-gray-400">
                {busquedaPorcion.diagnostico
                  ? busquedaPorcion.diagnostico
                  : "No hay hoteles que cumplan esa composición/fechas/filtros. Prueba otra acomodación, fechas o quita un filtro."}
              </p>
              {!!busquedaPorcion.sugerenciasFecha.length && (
                <div className="mt-3">
                  <p className="text-xs font-medium text-gray-500">Prueba estas fechas con tarifa</p>
                  <div className="mt-1.5 flex flex-wrap justify-center gap-1.5">
                    {busquedaPorcion.sugerenciasFecha.map((s) => (
                      <button
                        key={s.fechaIda}
                        type="button"
                        onClick={() => setSugerenciaPedida({ ...s, nonce: (sugerenciaPedida?.nonce ?? 0) + 1 })}
                        className="rounded-full border border-gray-300 bg-transparent px-3 py-1 text-xs font-medium text-gray-600 transition-colors hover:border-[var(--brand-accent)] hover:text-[var(--brand-accent)]"
                      >
                        {s.etiqueta}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tarjetas.map((t) =>
          t.tipo === "solicitud" ? (
            <SolicitudHotelCard key={t.key} hotel={t.hotel} />
          ) : t.tipo === "busqueda" ? (
            // Fila persona ya liquidada para estas fechas y ocupación; `Resultado`
            // (BuscadorBooking) conoce el carrito por persona. IncluyeSalida: «Incluye» de ESTA salida.
            <IncluyeSalida key={t.key} fechaIda={t.r.fechaIda} incluidos={t.r.incluidosDeLaSalida ?? null}>
            <Resultado
              r={t.r}
              recomendada={t.recomendada === true}
              foto={fotosPorHotel[t.r.hotelId] ?? null}
              fotos={galeriaPorHotel[t.r.hotelId]}
              info={infoPorHotel[t.r.hotelId]}
              descripcionPorPaquete={descripcionPorPaquete}
              addonsPorPaquete={addonsPorPaquete}
              catInicial={t.catForzada ?? undefined}
              regInicial={t.regForzada ?? undefined}
              combosPermitidos={t.combosRestringidos ?? undefined}
            />
            </IncluyeSalida>
          ) : t.tipo === "persona" ? (
            <TarjetaHotelConFechas
              key={t.key}
              card={t.card}
              ventana={ventanaPorPaquete[t.card.paqueteId ?? -1]}
              onClick={(s) => abrirHotel(t.card, s)}
              foto={t.card.foto}
              fotos={galeriaPorHotel[t.card.hotelId]}
              hotelNombre={t.card.hotelNombre}
              destino={t.card.destino}
              estrellas={t.card.estrellas}
              clasificacion={t.card.clasificacion}
              adultsOnly={t.card.adultsOnly}
              petFriendly={t.card.petFriendly}
              tieneCondicion={t.card.tieneCondicion}
              descripcion={t.card.descripcion}
              desde={t.card.desde}
              desdeEstadia={t.card.desdeEstadia ?? null}
              moneda={t.card.moneda}
              badgeEsquina={(() => {
                // Cupos disponibles (solo para bloqueos con datos)
                const ids = [...new Set(t.card.filas.filter((f) => f.bloqueo_id != null).map((f) => f.bloqueo_id as number))];
                const vals = ids.map((id) => cuposPorBloqueo[id]).filter((c): c is number => c != null && c > 0);
                const min = vals.length ? Math.min(...vals) : null;
                return (
                  <>
                    {/* Etiqueta de OFERTA (hallazgo 2): el nombre del paquete
                        va SIEMPRE — recomendada o no — porque el mismo hotel
                        puede estar en dos paquetes (normal + 3x2) y cada
                        tarjeta debe leerse como una oferta distinta. La
                        recomendación solo cambia el prefijo y el color. */}
                    <EtiquetaOferta paqueteNombre={t.card.paqueteNombre} recomendada={t.recomendada === true} />
                    {min !== null && (
                      <span className="absolute bottom-2 right-2 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white transition-opacity hover:opacity-90" style={{ backgroundColor: "rgba(0,0,0,0.55)" }}>
                        {min} cupo{min !== 1 ? "s" : ""}
                      </span>
                    )}
                    <InsigniaFechasSalida filas={t.card.filas} />
                  </>
                );
              })()}
            />
          ) : t.hotel.opcionesBusqueda ? (
            // Cierre de UX (ronda posterior): en modo búsqueda, un hotel
            // unidad se comporta EXACTAMENTE como uno persona — categoría,
            // alimentación, precio y "Agregar al carrito" directo, SIN abrir
            // modal ni repetir fechas/ocupación que el buscador ya tiene
            // (ver `TarjetaUnidadBusqueda`). Solo existe acá porque
            // `busquedaPorcion.unidad` ya viene filtrado a hoteles
            // CONFIRMADOS disponibles — nunca sin fundamento.
            <TarjetaUnidadBusqueda
              key={t.key}
              hotel={{ hotelId: t.hotel.hotelId, hotelNombre: t.hotel.hotelNombre, destino: t.hotel.destino }}
              opciones={t.hotel.opcionesBusqueda}
              recomendada={t.recomendada === true}
              foto={fotosPorHotel[t.hotel.hotelId] ?? null}
              fotos={galeriaPorHotel[t.hotel.hotelId]}
              videoUrl={infoPorHotel[t.hotel.hotelId]?.video_url ?? null}
              estrellas={infoPorHotel[t.hotel.hotelId]?.estrellas ?? null}
              clasificacion={infoPorHotel[t.hotel.hotelId]?.clasificacion ?? null}
              adultsOnly={infoPorHotel[t.hotel.hotelId]?.adultsOnly ?? false}
              petFriendly={infoPorHotel[t.hotel.hotelId]?.petFriendly ?? false}
              tieneCondicion={infoPorHotel[t.hotel.hotelId]?.tieneCondicion}
              descripcion={infoPorHotel[t.hotel.hotelId]?.descripcion ?? null}
              ubicacion={infoPorHotel[t.hotel.hotelId]?.ubicacion ?? null}
              descripcionPorPaquete={descripcionPorPaquete}
              addonsPorPaquete={addonsPorPaquete}
              catInicial={t.hotel.catForzada ?? undefined}
              alimInicial={t.hotel.regForzada ?? undefined}
              opcionesPermitidas={t.hotel.opcionesRestringidas ?? undefined}
            />
          ) : (
            // P2 (hallazgo confirmado): hotel por unidad (Bernalo) EN
            // EXPLORACIÓN (sin `opcionesBusqueda` — acá todavía no hay
            // fechas/ocupación que reutilizar, así que sigue abriendo el
            // cotizador en vivo por modal) con la MISMA tarjeta que persona
            // — antes usaba "Sin foto" fijo y nunca leía estrellas/
            // descripción/Adults Only/Pet friendly reales, aunque el hotel
            // SÍ los tuviera configurados. Ahora lee `fotosPorHotel`/
            // `infoPorHotel` por `hotelId` — el mismo enriquecimiento que ya
            // recibe un hotel persona (ver `page.tsx`, que ahora también
            // consulta `hoteles`/`hotel_fotos` para los hotelId unidad). Sin
            // "desde $X" (el precio no está precargado — "Consultar" es el
            // mismo fallback que ya usa un hotel persona sin tarifa mínima
            // resuelta).
            <TarjetaHotelCard
              key={t.key}
              onClick={() => setModalBernalo(t.hotel)}
              foto={fotosPorHotel[t.hotel.hotelId] ?? null}
              fotos={galeriaPorHotel[t.hotel.hotelId]}
              hotelNombre={t.hotel.hotelNombre}
              destino={t.hotel.destino}
              estrellas={infoPorHotel[t.hotel.hotelId]?.estrellas ?? null}
              clasificacion={infoPorHotel[t.hotel.hotelId]?.clasificacion ?? null}
              adultsOnly={infoPorHotel[t.hotel.hotelId]?.adultsOnly ?? false}
              petFriendly={infoPorHotel[t.hotel.hotelId]?.petFriendly ?? false}
              tieneCondicion={infoPorHotel[t.hotel.hotelId]?.tieneCondicion}
              descripcion={infoPorHotel[t.hotel.hotelId]?.descripcion ?? null}
              desde={null}
              badgeEsquina={
                // Etiqueta de OFERTA (hallazgo 2) — mismo criterio que la
                // tarjeta persona: el nombre del paquete va SIEMPRE, para que
                // el mismo hotel unidad repetido en dos paquetes se lea como
                // dos ofertas distintas. `TarjetaHotelCard` ya envuelve el
                // badge en el contenedor relativo de la foto.
                <EtiquetaOferta paqueteNombre={t.hotel.paqueteNombre} recomendada={t.recomendada === true} />
              }
            />
          )
        )}
      </div>
      {solicitudesPortada.length > 0 && (
        <section className="mt-10 border-t-2 border-gray-200 pt-6" data-testid="hoteles-bajo-solicitud" aria-labelledby="titulo-bajo-solicitud">
          <h2 id="titulo-bajo-solicitud" className="text-xs font-semibold uppercase tracking-wide text-gray-500">Hoteles bajo solicitud</h2>
          <p className="mb-3 mt-1 text-sm text-gray-500">Sin tarifa publicada: pide la cotización y un asesor confirma disponibilidad y precio.</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {solicitudesPortada.map((h) => <SolicitudHotelCard key={`${h.paqueteId}-${h.hotelId}`} hotel={h} />)}
          </div>
        </section>
      )}
      </>
      )}
      </>
      )}

      {abierto && (
        esOfertaDinamica(abierto.filas) ? <DinamicoModal origenDesde={(() => { const o = origenDesdeDoble(abierto.filas, abierto.moneda); return o ? { salidaId: o.salida_id, categoria: o.categoria, regimen: o.regimen } : null; })()} hotel={abierto} detalle={detalleHotel} onReintentar={() => abrirHotel(abierto, seleccionAbierta)} salidaInicial={seleccionAbierta?.tipo === "salida" ? seleccionAbierta.salida.salidaId : null} semilla={seleccionAbierta?.tipo === "salida" && seleccionAbierta.salida.salidaId != null ? { salidaId: seleccionAbierta.salida.salidaId, cot: seleccionAbierta.cot } : null} descripcionPorPaquete={descripcionPorPaquete} acceso={accesoCotizacionDinamica({ puedeReservar })} onClose={cerrarHotel}
          cotizador={(salidaId, filasDetalle, cotizacion, comboInicial) => <CotizadorDinamico salidaId={salidaId} cotizada={cotizacion.cot} cotizacion={cotizacion} comboInicial={comboInicial} filas={filasDetalle} hotel={abierto} puedeReservar={puedeReservar} planesInfo={planesInfo} cap={capPorHotel[abierto.hotelId] ?? CAP_VACIA} onAgregado={cerrarHotel} />} /> :
        <HotelModal hotel={abierto} seleccion={seleccionAbierta} detalle={detalleHotel} onReintentar={() => abrirHotel(abierto, seleccionAbierta)} cuposPorBloqueo={cuposPorBloqueo} origenPorBloqueo={origenPorBloqueo} puedeReservar={puedeReservar} ventanaPorPaquete={ventanaPorPaquete} planesInfo={planesInfo} cap={capPorHotel[abierto.hotelId] ?? CAP_VACIA} descripcionPorPaquete={descripcionPorPaquete} addonsPorPaquete={addonsPorPaquete} onClose={cerrarHotel} />
      )}

      {modalBernalo && (
        <HotelBernaloCotizarModal
          hotelGrupo={modalBernalo}
          foto={fotosPorHotel[modalBernalo.hotelId] ?? null}
          info={infoPorHotel[modalBernalo.hotelId]}
          descripcionPorPaquete={descripcionPorPaquete}
          addonsPorPaquete={addonsPorPaquete}
          onClose={() => setModalBernalo(null)}
        />
      )}

      {receptivoAbierto && (
        <ReceptivoModal receptivo={receptivoAbierto} onClose={() => setReceptivoAbierto(null)} />
      )}
    </div>
    </TextosCategoriaProvider>
  );
}

// ── Modal de detalle: elige opción (salida/paquete), categoría/régimen y
//    habitaciones; calcula el precio y agrega al carrito ─────────────────────
// Servicios adicionales que una superficie (modal) le pasa al editor del
// hotel: la selección vive en el modal (el modal de cada servicio la cambia)
// y el editor la cotiza con SUS fechas/pax/precio (ver serviciosHotel.tsx).
type ServiciosTarjeta = {
  addons: Receptivo[];
  seleccion: readonly number[];
  quitar: (servicioId: number) => void;
};
type ServiciosEditor = ServiciosTarjeta & {
  paqueteId: number;
  hotelNombre: string;
  fechaIda: string | null;
  fechaRegreso: string | null;
  /** Elecciones del hotel que invalidan la cotización de servicios si cambian. */
  firma: string;
  /** Vuelo del hotel (bloqueo) para acreditar la hora del traslado en el servidor. */
  recorrido?: RecorridoServicios | null;
};
const SIN_SELECCION: readonly number[] = [];
const SIN_ADDONS: Receptivo[] = [];

export function HotelModal({
  hotel, seleccion = null, detalle, onReintentar, cuposPorBloqueo, origenPorBloqueo, puedeReservar, ventanaPorPaquete, planesInfo, cap, descripcionPorPaquete, addonsPorPaquete, onClose,
}: {
  hotel: HotelCard;
  seleccion?: SeleccionTarjeta | null;
  // Detalle bajo demanda (Tier 2) — mientras no llegue en "ok", el modal ya
  // está ABIERTO (mismo diseño de siempre) pero sin opciones para elegir
  // todavía. Un error acá nunca toca la tarjeta/grilla de fuera.
  detalle: EstadoDetalle<FilaTarifario> | null;
  onReintentar: () => void;
  cuposPorBloqueo: Record<number, number>; origenPorBloqueo: Record<number, string>; puedeReservar: boolean;
  ventanaPorPaquete: Record<number, { min: string | null; max: string | null }>; planesInfo: PlanesInfo;
  cap: { paxMin: number | null; paxMax: number | null; acom: AcomConfig[] };
  descripcionPorPaquete: Record<number, DescripcionPaqueteRaw>; addonsPorPaquete: Map<number, Receptivo[]>;
  onClose: () => void;
}) {
  const { addConjunto, openDrawer } = useCart();
  const [addonAbierto, setAddonAbierto] = useState<ReceptivoModalInfo | null>(null);

  const opciones = useMemo<Opcion[]>(() => {
    const filasDetalle = detalle?.estado === "ok" ? detalle.filas : [];
    const map = new Map<string, Opcion>();
    for (const f of filasDetalle) {
      // Bloqueo sin cupos → no se ofrece.
      if (f.modulo === "bloqueo" && f.bloqueo_id != null) {
        const c = cuposPorBloqueo[f.bloqueo_id];
        if (c !== undefined && c <= 0) continue;
      }
      const key = `${f.modulo}|${f.bloqueo_id ?? ""}|${f.empaquetado_id ?? ""}|${f.paquete_id ?? ""}|${f.fecha_ida ?? ""}|${f.fecha_regreso ?? ""}`;
      let o = map.get(key);
      if (!o) {
        o = {
          key,
          modulo: f.modulo as "bloqueo" | "porcion_terrestre",
          paqueteId: f.paquete_id as number,
          bloqueoId: f.bloqueo_id ?? null,
          empaquetadoId: f.empaquetado_id ?? null,
          label: f.modulo === "bloqueo" ? (f.bloqueo_label ?? "Salida") : (f.paquete_nombre ?? "Paquete"),
          destino: f.destino_nombre,
          origen: f.modulo === "bloqueo" && f.bloqueo_id != null ? (origenPorBloqueo[f.bloqueo_id] ?? null) : null,
          cupos: f.modulo === "bloqueo" && f.bloqueo_id != null ? (cuposPorBloqueo[f.bloqueo_id] ?? null) : null,
          fechaIda: f.fecha_ida,
          fechaRegreso: f.fecha_regreso,
          noches: f.noches,
          filas: [],
        };
        map.set(key, o);
      }
      o.filas.push(f);
    }
    // De la salida más cercana a la más lejana; sin fecha, al final.
    return [...map.values()].sort((a, b) => (a.fechaIda ?? "9999-99-99").localeCompare(b.fechaIda ?? "9999-99-99"));
  }, [detalle, cuposPorBloqueo, origenPorBloqueo]);

  // ⚠️ Estado asincrónico (revisión posterior, defecto "la primera opción no
  // se veía seleccionada"): `opciones` llega vacía en el primer render
  // (`detalle` todavía no resolvió) y se puebla asíncronamente cuando el
  // Tier 2 responde. Un `useState(opciones[0]?.key ?? "")` solo evalúa su
  // inicializador UNA vez — al llegar las opciones reales, `opKey` se
  // quedaba en `""` para siempre (nunca coincidía con ningún `o.key`), así
  // que la primera opción nunca se veía resaltada aunque `opcion` sí cayera
  // bien en ella por el `?? opciones[0]` de abajo. `opKeyEfectivo` se DERIVA
  // en cada render: si la clave elegida ya no existe en las opciones
  // actuales (llegaron opciones nuevas, o todavía no hay ninguna), cae a la
  // primera — sin depender de un efecto ni de cuándo se montó el componente.
  const [opKey, setOpKey] = useState("");
  // #90: sin elección manual, arranca en la salida que se eligió en la tarjeta.
  const opDeTarjeta = seleccion?.tipo === "salida" ? opciones.find((o) => o.paqueteId === seleccion.paqueteId && o.fechaIda === seleccion.salida.fechaIda && o.fechaRegreso === seleccion.salida.fechaRegreso && (seleccion.salida.bloqueoId == null || o.bloqueoId === seleccion.salida.bloqueoId) && (seleccion.salida.empaquetadoId == null || o.empaquetadoId === seleccion.salida.empaquetadoId)) : undefined;
  // #90: sin selección de la tarjeta, el modal abre en la oferta/salida y la combinación que ORIGINAN el «desde» anunciado (no en la primera fila publicada).
  const origenDesde = useMemo(() => origenDesdeDoble(hotel.filas, hotel.moneda), [hotel.filas, hotel.moneda]);
  const opDeDesde = seleccion == null && origenDesde
    ? opciones.find((o) => o.paqueteId === origenDesde.paquete_id && o.bloqueoId === (origenDesde.bloqueo_id ?? null) && (o.empaquetadoId ?? null) === (origenDesde.empaquetado_id ?? null) && o.fechaIda === origenDesde.fecha_ida && o.fechaRegreso === origenDesde.fecha_regreso)
    : undefined;
  const opKeyEfectivo = opciones.some((o) => o.key === opKey) ? opKey : (opDeTarjeta?.key ?? opDeDesde?.key ?? opciones[0]?.key ?? "");
  const opcion = opciones.find((o) => o.key === opKeyEfectivo);
  // #90: con salida elegida en la tarjeta o en el propio modal, la salida ACTIVA se calcula con el mismo motor de la tarjeta; sin elección se conservan los precios publicados.
  const [eligio, setEligio] = useState(false);
  const entradaActiva = useMemo(
    () => (opcion && opcion.modulo === "bloqueo" && (eligio || seleccion?.tipo === "salida") ? entradaSalida(opcion.filas, opcion.paqueteId, hotel.hotelId) : null),
    [opcion, eligio, seleccion, hotel.hotelId],
  );
  const cotizacionSalida = useCotizacionSalidaModal({
    activa: entradaActiva,
    semilla: seleccion?.tipo === "salida" ? { clave: seleccion.salida.clave, cot: seleccion.cot } : null,
  });

  // Descripción manual del paquete (migración 169): incluye/no incluye/
  // tarifas especiales/condiciones comerciales — texto libre configurado UNA
  // sola vez en el paquete y compartido por TODOS sus hoteles/opciones (nunca
  // varía por `hotel`, a diferencia de la vieja línea "Hospedaje en <hotel>").
  // Renderizado con `SeccionesIncluye` (helper compartido).
  const descripcionOpcion = opcion ? descripcionPorPaquete[opcion.paqueteId] : undefined;
  // Servicios opcionales (add-on) de ESTE paquete puntual — nunca los de otro
  // destino (a diferencia de irse a la pestaña Receptivos general).
  const addons: Receptivo[] = opcion ? (addonsPorPaquete.get(opcion.paqueteId) ?? []) : [];
  // Subelección de servicios de ESTE paquete (se vacía si cambia el paquete).
  const seleccionServicios = useSeleccionServicios(opcion?.paqueteId ?? null);
  const serviciosTarjeta: ServiciosTarjeta = { addons, seleccion: seleccionServicios.seleccion, quitar: seleccionServicios.quitar };
  useEscapeCerrar(true, onClose); // Escape = «Cerrar»

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative aspect-[16/9] w-full bg-gray-100">
          {hotel.video_url ? (
            <BackgroundVideo url={hotel.video_url} overlay={0} />
          ) : hotel.foto ? (
            <Image src={hotel.foto} alt={hotel.hotelNombre} fill sizes="640px" className="object-cover" unoptimized />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-gray-300">Sin foto</div>
          )}
          <button type="button" onClick={onClose} className="absolute right-3 top-3 rounded-full bg-white/90 px-3 py-1 text-sm font-medium text-gray-700 shadow">
            Cerrar ✕
          </button>
        </div>

        <div className="space-y-5 p-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-gray-900">{hotel.hotelNombre}</h2>
              <Categoria estrellas={hotel.estrellas} clasificacion={hotel.clasificacion} className="text-base" />
              <EtiquetasHotel adultsOnly={hotel.adultsOnly} petFriendly={hotel.petFriendly} />
            </div>
            <p className="text-sm text-gray-500">{hotel.destino ?? ""}</p>
            <DescripcionHotelExpandible texto={hotel.descripcion} />
          </div>

          <UbicacionHotel hotelNombre={hotel.hotelNombre} ubicacion={hotel.ubicacion} compacto />

          {detalle === null || detalle.estado === "cargando" ? (
            <p className="py-4 text-center text-sm text-gray-400">Cargando opciones…</p>
          ) : detalle.estado === "error" ? (
            <div className="py-4 text-center">
              <p className="text-sm text-red-500">{detalle.mensaje}</p>
              <button type="button" onClick={onReintentar} className="mt-2 text-xs font-medium" style={{ color: "var(--brand-accent)" }}>
                Reintentar
              </button>
            </div>
          ) : !opcion ? (
            <p className="text-sm text-gray-400">Sin disponibilidad publicada.</p>
          ) : (
            <>
              {/* Opciones de salida / paquete */}
              {opciones.length > 1 && (
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Elige tu salida</p>
                  <div className="flex flex-wrap gap-2">
                    {opciones.map((o) => (
                      <button
                        key={o.key}
                        type="button"
                        onClick={() => { setOpKey(o.key); setEligio(true); }}
                        className="rounded-lg border px-3 py-2 text-left text-sm transition-colors"
                        style={opKeyEfectivo === o.key
                          ? { borderColor: "var(--brand-accent)", backgroundColor: "rgba(38,187,217,0.08)" }
                          : { borderColor: "#e5e7eb", backgroundColor: "white" }}
                      >
                        <span className="block font-medium text-gray-800">{o.label}</span>
                        {o.origen && <span className="block text-[11px] text-gray-500">Origen: {o.origen}{o.destino ? ` → ${o.destino}` : ""}</span>}
                        <span className="block text-xs text-gray-500">
                          {o.fechaIda ? `${fmtFecha(o.fechaIda)} → ${fmtFecha(o.fechaRegreso)}` : ""}{o.noches ? ` · ${o.noches}N` : ""}
                        </span>
                        {o.cupos != null && (
                          <span className="mt-0.5 block text-[11px] font-medium" style={{ color: o.cupos > 0 ? "var(--brand-success)" : "#C0392B" }}>
                            {o.cupos} cupo{o.cupos === 1 ? "" : "s"} disponible{o.cupos === 1 ? "" : "s"}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {opcion.modulo === "bloqueo" && opcion.cupos != null && (
                <p className="text-xs text-gray-500">
                  {opcion.origen ? <>Origen <b>{opcion.origen}</b>{opcion.destino ? <> → <b>{opcion.destino}</b></> : null} · </> : null}
                  <b style={{ color: opcion.cupos > 0 ? "var(--brand-success)" : "#C0392B" }}>{opcion.cupos} cupo{opcion.cupos === 1 ? "" : "s"} disponible{opcion.cupos === 1 ? "" : "s"}</b>
                </p>
              )}

              {/* Motor interno: selector de categoría/régimen/habitaciones y
                  cálculo del precio — antes de Incluye/add-on, justo después
                  de elegir la salida. */}
              {opcion.modulo === "porcion_terrestre" ? (
                <SelectorPorFechas
                  key={opcion.key}
                  opcion={opcion}
                  hotel={hotel}
                  ventana={ventanaPorPaquete[opcion.paqueteId] ?? { min: null, max: null }}
                  fechasIniciales={seleccion?.tipo === "porcion" && seleccion.paqueteId === opcion.paqueteId ? { ida: seleccion.fechaIda, regreso: seleccion.fechaRegreso }
                    // #43/#60 entrega 6: sin fechas elegidas, la cotización abre con la estadía que justifica el «desde» anunciado (se recalcula en vivo).
                    : seleccion == null && hotel.desdeEstadia && origenDesde?.paquete_id === opcion.paqueteId ? { ida: hotel.desdeEstadia.entrada, regreso: hotel.desdeEstadia.salida } : undefined}
                  planesInfo={planesInfo}
                  cap={cap}
                  servicios={serviciosTarjeta}
                  onAgregar={(item, servicios) => {
                    // Hotel + servicios seleccionados en UNA sola actualización.
                    addConjunto(item, servicios);
                    openDrawer();
                    onClose();
                  }}
                />
              ) : (
                <Selector
                  key={`${opcion.modulo}|${opcion.paqueteId}`} /* estable entre salidas: conserva categoría, alimentación y composición */
                  opcion={opcion}
                  cotizada={cotizacionSalida.cot}
                  cotizacion={cotizacionSalida}
                  comboInicial={opDeDesde && opDeDesde.key === opcion.key && origenDesde?.categoria && origenDesde.regimen ? { categoria: origenDesde.categoria, regimen: origenDesde.regimen } : undefined}
                  hotel={hotel}
                  puedeReservar={puedeReservar}
                  planesInfo={planesInfo}
                  cap={cap}
                  servicios={serviciosTarjeta}
                  onAgregar={(item, servicios) => {
                    // Hotel + servicios seleccionados en UNA sola actualización.
                    addConjunto(item, servicios);
                    openDrawer();
                    onClose();
                  }}
                />
              )}

              {/* Descripción manual del paquete: encabezados fijos, un ítem de
                  lista por línea no vacía. Sección omitida por completo si no
                  tiene contenido (nunca un encabezado con lista vacía). */}
              <IncluyeSalida fechaIda={opcion?.fechaIda ?? null}><SeccionesIncluye descripcion={descripcionOpcion} compacto /></IncluyeSalida>

              {/* Servicios opcionales (add-on) del MISMO paquete — nunca de otro destino */}
              <AddonsPaquete addons={addons} onAbrir={setAddonAbierto} paqueteId={opcion.paqueteId} seleccion={seleccionServicios.seleccion} />
            </>
          )}
        </div>
      </div>
    </div>
    {addonAbierto && (
      <ReceptivoModal receptivo={addonAbierto} onClose={() => setAddonAbierto(null)}
        seleccion={seleccionParaModal(addonAbierto.servicioId, seleccionServicios, null)} />
    )}
    </>
  );
}

// ── Tarjeta unidad en MODO BÚSQUEDA: selectores + precio + "Agregar al
//    carrito" inline — sin modal, sin volver a pedir fechas/habitaciones/
//    adultos/edades (el buscador general ya las tiene). Para el usuario, un
//    hotel `modelo_tarifario = "unidad"` encontrado en la búsqueda se
//    comporta EXACTAMENTE como uno persona (`Resultado`, más arriba): la
//    diferencia tarifaria interna no lo convierte en otro tipo de producto
//    visual — mismo estilo, mismos controles, mismo botón.
//
// `opciones` viene de `busquedaPorcion.unidad` (ya sanada — ver
// `OpcionUnidadConfirmada`): SOLO combinaciones categoría×alimentación que
// REALMENTE pasaron `computarReservaBernalo`, ordenadas por precio ascendente
// (la primera es la preselección por defecto). Cambiar de categoría limita
// las alimentaciones a las válidas para esa categoría; si la alimentación
// elegida deja de ser válida, cae automáticamente a la primera que sí lo sea.
//
// "Agregar al carrito" NUNCA usa `opcionSel.precioVenta` como autoridad: por
// seguridad, revalida en servidor con la MISMA Server Action pública que ya
// usa el modal de exploración (`cotizarAlojamientoBernaloPublico`) antes de
// agregar — si la tarifa cambió o dejó de estar disponible, se muestra el
// mensaje real y la tarjeta se actualiza, nunca se agrega con un precio
// obsoleto. Esta revalidación es una llamada de servidor más, invisible para
// el usuario (estado de carga en el botón) — nunca una segunda pantalla de
// búsqueda ni un "Cotizar" aparte.
// Tarjeta completa (auditoría de alcance): recibe además `videoUrl`/
// `ubicacion` (mismo enriquecimiento por `hotelId` que ya usa `TarjetaHotelCard`/
// `HotelBernaloCotizarModal`, ver `infoPorHotel`) y `descripcionPorPaquete`/
// `addonsPorPaquete` — antes solo tenía foto/categoría/etiquetas/descripción,
// perdiendo ubicación/mapa e Incluye/No incluye/add-on aunque el resultado
// SÍ tenga un `paqueteId` inequívoco (`opcionSel.paqueteId`, la oferta
// confirmada por el combo categoría/alimentación elegido). Nunca fuente de
// precio/disponibilidad: eso sigue siendo EXCLUSIVO de `opcionSel.precioVenta`/
// `cotizarAlojamientoBernaloPublico` (revalidado en `agregar()`).
export function TarjetaUnidadBusqueda({
  hotel, opciones, recomendada = false, foto, fotos, videoUrl, estrellas, clasificacion, adultsOnly, petFriendly, tieneCondicion, descripcion, ubicacion,
  descripcionPorPaquete, addonsPorPaquete, catInicial, alimInicial, opcionesPermitidas,
}: {
  hotel: { hotelId: number; hotelNombre: string; destino: string | null };
  opciones: OpcionUnidadConfirmada[];
  /** ¿Esta oferta es una de las recomendadas del paquete coincidente? Solo
   * cambia la etiqueta de la tarjeta ("Recomendado · <paquete>" vs
   * "<paquete>") — nunca qué se muestra ni qué se cobra. */
  recomendada?: boolean;
  foto: string | null;
  /** Galería completa (portada primero); sin ella, solo `foto`. */
  fotos?: string[];
  videoUrl?: string | null;
  estrellas: number | null;
  clasificacion: string | null;
  adultsOnly: boolean;
  petFriendly: boolean;
  tieneCondicion?: boolean;
  descripcion?: string | null;
  ubicacion?: string | null;
  descripcionPorPaquete: Record<number, DescripcionPaqueteRaw>;
  addonsPorPaquete: Map<number, Receptivo[]>;
  /** Preselección forzada por los filtros generales de arriba (Categoría/
   * Alimentación, `lib/tarifario/filtrosBusqueda.ts`) cuando la opción más
   * barata (default) no los cumple pero otra sí. `undefined` = sin filtro
   * activo o el default ya cumple — se preselecciona la más barata, como
   * siempre. */
  catInicial?: string;
  alimInicial?: string;
  /** Contrato explícito (decisión de diseño): con Categoría/Alimentación
   * activos, estos filtros no solo deciden qué hoteles aparecen — también
   * ACOTAN qué puede ofrecer el selector interno de la tarjeta. Presente =
   * el usuario NO puede, dentro de la tarjeta, volver a una opción que el
   * filtro de arriba ya descartó (sería una contradicción visual: filtro
   * "Superior" arriba, "Estándar" seleccionable adentro). `undefined` = sin
   * filtro activo, el selector sigue ofreciendo TODAS las `opciones`
   * (comportamiento de siempre, el usuario elige libremente). */
  opcionesPermitidas?: OpcionUnidadConfirmada[];
}) {
  const { items, addConjunto, actualizarConjunto, remove, openDrawer } = useCart();
  const [addonAbierto, setAddonAbierto] = useState<ReceptivoModalInfo | null>(null);

  // `opcionesEfectivas`: la fuente ÚNICA de la que salen categorías/
  // alimentaciones/precio/carrito cuando hay un filtro general activo — el
  // resto del componente no vuelve a leer `opciones` directamente para nada
  // que el usuario pueda cambiar con los selectores.
  const opcionesEfectivas = opcionesPermitidas ?? opciones;
  const categorias = useMemo(() => [...new Set(opcionesEfectivas.map((o) => o.categoria))], [opcionesEfectivas]);
  const [cat, setCat] = useState(catInicial ?? opciones[0]?.categoria ?? "");
  const catEff = categorias.includes(cat) ? cat : (categorias[0] ?? "");
  const alimentaciones = useMemo(
    () => [...new Set(opcionesEfectivas.filter((o) => o.categoria === catEff).map((o) => o.alimentacion))],
    [opcionesEfectivas, catEff]
  );
  const [alim, setAlim] = useState(alimInicial ?? opciones[0]?.alimentacion ?? "");
  // La alimentación efectiva cae a la primera válida de la categoría actual
  // en cuanto la elegida deja de estarlo — nunca queda "colgada" de una
  // categoría anterior.
  const alimEff = alimentaciones.includes(alim) ? alim : (alimentaciones[0] ?? "");
  const opcionSel = opcionesEfectivas.find((o) => o.categoria === catEff && o.alimentacion === alimEff) ?? opcionesEfectivas[0];

  // Incluye/No incluye y add-ons son del PAQUETE de la oferta SELECCIONADA
  // (`opcionSel.paqueteId`) — nunca un paqueteId fijo. Dos ofertas del mismo
  // hotel pueden pertenecer a paquetes DISTINTOS (categorías/alimentaciones
  // repartidas entre varios `armado_hoteles`); cambiar de categoría/
  // alimentación puede cambiar de paqueteId, y este contenido debe cambiar
  // con él — nunca mezclar Incluye/add-on de una oferta con el precio de otra.
  const descripcionOpcion = descripcionPorPaquete[opcionSel.paqueteId];
  const addons: Receptivo[] = addonsPorPaquete.get(opcionSel.paqueteId) ?? [];

  // Precio EN VIVO local: nace del resultado ya calculado por el buscador
  // (`opcionSel.precioVenta`, ver el módulo puro) — cambiar de selector NUNCA
  // dispara una nueva búsqueda/consulta, solo relee `opciones`, que ya tiene
  // el precio de CADA combinación confirmada. Solo se actualiza si la
  // revalidación de "Agregar al carrito" trae un precio distinto (tarifa
  // cambiada entre la búsqueda y el clic) — nunca antes.
  const [precioActualizado, setPrecioActualizado] = useState<{ combo: string; precio: number; moneda: string } | null>(null);
  const claveCombo = `${opcionSel.paqueteId}|${opcionSel.categoria}|${opcionSel.alimentacion}`;
  const precioMostrado = precioActualizado?.combo === claveCombo ? precioActualizado.precio : opcionSel.precioVenta;
  const monedaMostrada = precioActualizado?.combo === claveCombo ? precioActualizado.moneda : opcionSel.moneda;

  const [agregando, setAgregando] = useState(false);
  const [errorAgregar, setErrorAgregar] = useState<string | null>(null);

  // Guarda contra setState tras desmontaje: una nueva búsqueda del mismo
  // hotel REMONTA esta tarjeta (la `key` incluye la búsqueda vigente — ver
  // `claveBusquedaUnidad`), así que una revalidación en vuelo puede resolver
  // cuando este componente ya no existe. Se marca en el cleanup y se revisa
  // antes de cualquier setState del callback asíncrono. Se marca `true` al
  // montar (no solo en el valor inicial): en modo estricto React desmonta y
  // vuelve a montar los efectos, y sin esto la marca quedaba en `false` y la
  // tarjeta nunca salía de "Confirmando…" (#54).
  const montadoRef = useRef(true);
  useEffect(() => { montadoRef.current = true; return () => { montadoRef.current = false; }; }, []);

  // `enCarrito` compara la identidad CANÓNICA COMPLETA de la reserva
  // (hotel + paquete + categoría + alimentación + salida/fechas + composición
  // de habitaciones: id/acomodación/adultos/edades) — no solo hotel+paquete+
  // categoría+alimentación. Así, una reserva del MISMO hotel para otras fechas
  // u ocupación NO se marca como agregada ni se elimina por error, y una
  // idéntica SÍ se encuentra. Ver `claveReservaUnidad`.
  const claveReserva = claveReservaUnidad({
    hotelId: opcionSel.hotelId,
    paqueteId: opcionSel.paqueteId,
    categoria: opcionSel.categoria,
    alimentacion: opcionSel.alimentacion,
    salida: { tipo: "sin_vuelo", fechaIda: opcionSel.fechaIda, fechaRegreso: opcionSel.fechaRegreso },
    habitaciones: opcionSel.ocupacion,
  });
  const enCarrito = items.find(
    (i): i is HotelCartItemBernalo =>
      i.tipo === "hotel" &&
      i.modeloTarifario === "unidad" &&
      claveReservaUnidad({
        hotelId: i.hotelId,
        paqueteId: i.paqueteId,
        categoria: i.categoria,
        alimentacion: i.alimentacion,
        salida: i.salida,
        habitaciones: i.habitaciones,
      }) === claveReserva
  );

  // Servicios adicionales = subelección de ESTA oferta: se cotizan con las
  // fechas/pax/precio de `opcionSel` (cambiar de combo o de precio cambia la
  // clave y obliga a recotizar) y viajan al carrito SOLO con el hotel.
  // #54: con la reserva exacta ya en el carrito, la selección se hidrata
  // desde lo guardado y los cambios quedan en un borrador hasta confirmar.
  const guardado = conjuntoGuardadoDe(items, enCarrito?.id);
  const seleccionServicios = useSeleccionServicios(opcionSel.paqueteId, guardado);
  const hotelServicios: HotelParaServicios = {
    paqueteId: opcionSel.paqueteId, hotelNombre: hotel.hotelNombre,
    fechaIda: opcionSel.fechaIda, fechaRegreso: opcionSel.fechaRegreso, pax: opcionSel.paxTotal,
    precio: precioMostrado, moneda: monedaMostrada,
    firma: JSON.stringify([opcionSel.categoria, opcionSel.alimentacion, opcionSel.ocupacion]),
  };
  const { evaluacion, reintentar, fijarConsulta } = useCotizacionServicios(hotelServicios, seleccionServicios.paraCotizar, addons);
  const serviciosVinculados = enCarrito ? serviciosDeHotel(items, enCarrito.id).filter((i): i is TourCartItem => i.tipo === "tour") : [];
  const edicion = seleccionServicios.edicion && guardado
    ? evaluarEdicionServicios({
        guardados: seleccionServicios.edicion.guardados, borrador: seleccionServicios.edicion.borrador, disponibles: addons, evaluacion,
        conjuntoVigente: seleccionServicios.edicion.firmaBase === guardado.firma,
      })
    : null;
  const [confirmando, setConfirmando] = useState(false);
  const [errorEdicion, setErrorEdicion] = useState<string | null>(null);
  const bloqueoSeleccion = guardado?.bloqueo
    ?? (agregando ? "Confirmando el hotel…" : confirmando ? "Actualizando el carrito…" : null);
  const fotosServicios = Object.fromEntries(addons.filter((a) => a.servicioId != null).map((a) => [a.servicioId as number, a.foto]));
  const nombresGuardados = Object.fromEntries(serviciosVinculados.filter((s) => s.servicioId != null).map((s) => [s.servicioId as number, s.nombre]));

  // Una confirmación a la vez (también ante doble clic) y solo la respuesta
  // del ÚLTIMO intento, para la MISMA reserva y la misma tarifa mostrada,
  // puede tocar el carrito.
  const enCursoRef = useRef(false);
  const intentoRef = useRef(0);
  const huella = JSON.stringify([claveReserva, claveConsultaServicios(hotelServicios)]);
  const huellaRef = useRef(huella);
  useEffect(() => { huellaRef.current = huella; });

  async function confirmarEdicion() {
    if (!enCarrito || !guardado || !seleccionServicios.edicion || !edicion?.listo || enCursoRef.current || agregando) return;
    const intento = ++intentoRef.current;
    const { firmaBase, borrador } = seleccionServicios.edicion;
    const hotelItemId = enCarrito.id;
    const huellaAlConfirmar = huella;
    const claveDeReserva = (h: HotelCartItem) => (h.modeloTarifario === "unidad"
      ? claveReservaUnidad({ hotelId: h.hotelId, paqueteId: h.paqueteId, categoria: h.categoria, alimentacion: h.alimentacion, salida: h.salida, habitaciones: h.habitaciones })
      : "");
    enCursoRef.current = true;
    setConfirmando(true);
    setErrorEdicion(null);
    try {
      // Retirar todos los servicios no introduce ningún precio nuevo: el hotel
      // queda tal cual está guardado, sin consultar nada.
      if (!borrador.length) {
        const res = actualizarConjunto({ hotelItemId, firmaEsperada: firmaBase, hotel: enCarrito, servicios: [], claveReserva: claveDeReserva });
        if (!res.ok) setErrorEdicion(mensajeRechazoConjunto(res.motivo));
        else seleccionServicios.descartar();
        return;
      }
      // Con servicios, el hotel se revalida en servidor (el precio de la
      // tarjeta nunca es autoridad, igual que al agregar) y los servicios se
      // vuelven a cotizar; las dos consultas van en paralelo.
      const habitaciones: HabitacionOcupacionEntrada[] = opcionSel.ocupacion.map((hab) => ({
        id: hab.id, acom: hab.acom, adultos: hab.adultos, cantidadMenores: hab.edadesMenores.length, edadesMenores: hab.edadesMenores,
      }));
      const salida: SalidaSeleccionadaBernaloEntrada = { tipo: "sin_vuelo", fechaIda: opcionSel.fechaIda, fechaRegreso: opcionSel.fechaRegreso };
      const [revHotel, revServicios] = await Promise.all([
        revalidarReservaUnidad(
          cotizarAlojamientoBernaloPublico,
          { paqueteId: opcionSel.paqueteId, hotelId: opcionSel.hotelId, categoria: opcionSel.categoria, alimentacion: opcionSel.alimentacion, salida, habitaciones },
          // Contra el precio que VE el usuario (no el de la búsqueda): si ya
          // se actualizó en un intento anterior, no vuelve a contar como cambio.
          precioMostrado, monedaMostrada,
        ),
        revalidarServicios(hotelServicios, borrador, addons, evaluacion),
      ]);
      if (!montadoRef.current || intento !== intentoRef.current || huellaRef.current !== huellaAlConfirmar) return;
      if (revHotel.estado !== "agregar") { setErrorEdicion(revHotel.mensaje); return; }
      if (revHotel.precioCambio) {
        // La tarjeta pasa a la tarifa real; eso cambia la clave de los
        // servicios, que se recotizan solos, y el usuario confirma de nuevo.
        setPrecioActualizado({ combo: claveCombo, precio: revHotel.precio, moneda: revHotel.moneda });
        setErrorEdicion("La tarifa del hotel cambió. Volvimos a cotizar los servicios con el precio actualizado: revisa el total y vuelve a confirmar.");
        return;
      }
      if (revServicios.estado === "error") { setErrorEdicion(revServicios.mensaje); return; }
      if (revServicios.estado === "cambio") { fijarConsulta(revServicios.consulta); setErrorEdicion(revServicios.mensaje); return; }
      const res = actualizarConjunto({
        hotelItemId, firmaEsperada: firmaBase, claveReserva: claveDeReserva,
        hotel: {
          tipo: "hotel", modeloTarifario: "unidad", paqueteId: opcionSel.paqueteId, hotelId: opcionSel.hotelId,
          hotelNombre: hotel.hotelNombre, destino: opcionSel.destinoNombre, fotoUrl: foto,
          categoria: opcionSel.categoria, alimentacion: opcionSel.alimentacion, salida, habitaciones,
          precio: revHotel.precio, moneda: revHotel.moneda, composicionHabitaciones: revHotel.composicionHabitaciones,
        },
        servicios: serviciosParaCarrito(revServicios.evaluacion, hotelServicios, fotosServicios),
      });
      if (!res.ok) { setErrorEdicion(mensajeRechazoConjunto(res.motivo)); return; }
      seleccionServicios.descartar();
    } finally {
      enCursoRef.current = false;
      if (montadoRef.current) setConfirmando(false);
    }
  }
  function descartarEdicion() {
    setErrorEdicion(null);
    seleccionServicios.descartar();
  }

  async function agregar() {
    if (agregando) return; // nunca doble envío mientras revalida
    if (!evaluacion.listo) return; // servicios sin cotizar/sin precio: nunca un conjunto incompleto
    // Foto del conjunto en el momento del clic: la selección queda bloqueada
    // mientras se revalida (ver `bloqueoSeleccion`).
    const serviciosConjunto = serviciosParaCarrito(evaluacion, hotelServicios, fotosServicios);
    setErrorAgregar(null);
    setErrorEdicion(null);
    setAgregando(true);
    const habitaciones: HabitacionOcupacionEntrada[] = opcionSel.ocupacion.map((h) => ({
      id: h.id, acom: h.acom, adultos: h.adultos, cantidadMenores: h.edadesMenores.length, edadesMenores: h.edadesMenores,
    }));
    const salida: SalidaSeleccionadaBernaloEntrada = { tipo: "sin_vuelo", fechaIda: opcionSel.fechaIda, fechaRegreso: opcionSel.fechaRegreso };
    // Revalidación OBLIGATORIA en servidor, con la Server Action pública que
    // YA existe (nunca se inventa una nueva): vuelve a validar pertenencia al
    // paquete, moneda y ventana de fechas, y recalcula el precio real en este
    // instante — el precio que mostraba la tarjeta nunca es autoridad.
    // `revalidarReservaUnidad` envuelve la llamada en try/catch y NUNCA lanza;
    // el `finally` de acá siempre libera `agregando` (aun ante excepción), y
    // el guard de montaje evita setState tras un remonte por nueva búsqueda.
    let rev: Awaited<ReturnType<typeof revalidarReservaUnidad>>;
    try {
      rev = await revalidarReservaUnidad(
        cotizarAlojamientoBernaloPublico,
        {
          paqueteId: opcionSel.paqueteId, hotelId: opcionSel.hotelId,
          categoria: opcionSel.categoria, alimentacion: opcionSel.alimentacion,
          salida, habitaciones,
        },
        // Contra el precio que la tarjeta MUESTRA (al inicio, el de la
        // búsqueda). Con `opcionSel.precioVenta`, tras un primer cambio de
        // tarifa con servicios elegidos cada nuevo clic volvía a contar como
        // cambio y el conjunto nunca se podía agregar (#54).
        precioMostrado,
        monedaMostrada,
      );
    } finally {
      if (montadoRef.current) setAgregando(false);
    }
    if (!montadoRef.current) return;
    if (rev.estado !== "agregar") {
      // Rechazo del servidor (dejó de estar disponible) o error técnico —
      // mensaje REAL/entendible, NUNCA se agrega al carrito.
      setErrorAgregar(rev.mensaje);
      return;
    }
    if (rev.precioCambio) {
      // Cambió la tarifa entre la búsqueda y este clic — la tarjeta se
      // actualiza con el precio REAL revalidado; el carrito usa este mismo
      // precio, nunca el que mostraba antes.
      setPrecioActualizado({ combo: claveCombo, precio: rev.precio, moneda: rev.moneda });
      // Con servicios seleccionados, el conjunto mostrado ya no es el que se
      // iba a agregar: se recotizan con el precio nuevo y el usuario confirma
      // de nuevo. Sin servicios, se agrega como siempre con el precio real.
      if (serviciosConjunto.length) {
        setErrorAgregar("La tarifa del hotel cambió. Volvimos a cotizar los servicios con el precio actualizado: revisa el total y vuelve a agregar.");
        return;
      }
    }
    addConjunto({
      tipo: "hotel",
      modeloTarifario: "unidad",
      paqueteId: opcionSel.paqueteId,
      hotelId: opcionSel.hotelId,
      hotelNombre: hotel.hotelNombre,
      destino: opcionSel.destinoNombre,
      fotoUrl: foto,
      categoria: opcionSel.categoria,
      alimentacion: opcionSel.alimentacion,
      salida,
      habitaciones,
      precio: rev.precio,
      moneda: rev.moneda,
      composicionHabitaciones: rev.composicionHabitaciones,
    }, serviciosConjunto);
    openDrawer();
  }

  const selCls = "rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs";

  return (
    <>
    <div className="flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white">
      <CarruselFotoHotel
        fotos={fotos ?? (foto ? [foto] : [])}
        alt={hotel.hotelNombre}
        fondo={videoUrl ? <BackgroundVideo url={videoUrl} overlay={0} /> : undefined}
      >
        {/* Etiqueta de OFERTA (hallazgo 2) — el nombre del paquete va SIEMPRE,
            recomendada o no: `opcionesBusqueda` son solo las de ESTE paquete
            (la tarjeta es una oferta hotel+paquete), así que el nombre es
            cierto para toda la tarjeta. */}
        <EtiquetaOferta paqueteNombre={opcionSel.paqueteNombre} recomendada={recomendada} />
        <span
          className="absolute bottom-2 right-2 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
          style={{ backgroundColor: "var(--brand-success)" }}
        >
          Disponible para tus fechas
        </span>
      </CarruselFotoHotel>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-gray-800">{hotel.hotelNombre}</span>
            <Categoria estrellas={estrellas} clasificacion={clasificacion} className="text-sm" />
            <EtiquetasHotel adultsOnly={adultsOnly} petFriendly={petFriendly} />
            {tieneCondicion !== undefined && <CondicionCompacta activo={tieneCondicion} />}
          </div>
          <div className="mt-0.5 text-xs text-gray-500">{hotel.destino ?? ""}</div>
          <DescripcionHotelExpandible texto={descripcion} className="mt-1" textClassName="text-xs text-gray-400" />
        </div>

        <UbicacionHotel hotelNombre={hotel.hotelNombre} ubicacion={ubicacion} compacto />

        <div className="grid grid-cols-1 gap-2">
          <label className="flex items-center gap-2 text-xs text-gray-500">
            <span className="w-20 shrink-0">Categoría</span>
            <select value={catEff} onChange={(e) => setCat(e.target.value)} className={`${selCls} flex-1`}>
              {categorias.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-gray-500">
            <span className="w-20 shrink-0">Alimentación</span>
            <select value={alimEff} onChange={(e) => setAlim(e.target.value)} className={`${selCls} flex-1`}>
              {alimentaciones.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>
        <TextoCategoriaHotel hotelId={hotel.hotelId} categoria={catEff} />

        {errorAgregar && <p className="text-xs text-red-600">{errorAgregar}</p>}

        <CargosMenoresUnidad menores={opcionSel.menores} moneda={opcionSel.moneda} className="space-y-0.5 text-[11px] text-gray-500" />
        <DesgloseUnidad precioVenta={opcionSel.precioVenta} moneda={opcionSel.moneda} ocupacion={opcionSel.ocupacion} menores={opcionSel.menores} />

        <div className="flex items-end justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-gray-400">total {opcionSel.paxTotal} pax</div>
            <div className="text-lg font-bold" style={{ color: "var(--brand-primary)" }}>{formatMoneda(precioMostrado, monedaMostrada)}</div>
          </div>
          <button
            type="button"
            disabled={agregando || (!enCarrito && !evaluacion.listo)}
            onClick={() => (enCarrito ? remove(enCarrito.id) : agregar())}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
            style={{ backgroundColor: enCarrito ? "var(--brand-success)" : "var(--brand-primary)" }}
          >
            {agregando
              ? "Confirmando…"
              : enCarrito
                ? (serviciosVinculados.length ? "✓ En el carrito · quitar hotel y servicios" : "✓ En el carrito · quitar")
                : etiquetaAgregarConjunto(evaluacion.servicios.length)}
          </button>
        </div>

        {enCarrito && edicion?.cambios ? (
          <EdicionServiciosCarrito hotelNombre={hotel.hotelNombre}
            precioHotel={edicion.retiroTotal ? enCarrito.precio : precioMostrado}
            moneda={edicion.retiroTotal ? enCarrito.moneda : monedaMostrada}
            evaluacion={evaluacion} edicion={edicion} nombres={nombresGuardados}
            avisoHotel={edicion.retiroTotal ? null : avisoTarifaHotel(enCarrito, { precio: precioMostrado, moneda: monedaMostrada })}
            error={errorEdicion} confirmando={confirmando}
            onQuitar={seleccionServicios.quitar} onReintentar={reintentar} onConfirmar={confirmarEdicion} onDescartar={descartarEdicion} />
        ) : enCarrito ? (
          <ServiciosEnCarrito servicios={serviciosVinculados}
            pista={guardado?.bloqueo ?? (addons.length ? PISTA_EDITAR_SERVICIOS : null)} />
        ) : (
          <DesgloseServicios hotelNombre={hotel.hotelNombre} precioHotel={precioMostrado} moneda={monedaMostrada} evaluacion={evaluacion}
            onQuitar={seleccionServicios.quitar} onReintentar={reintentar} soloLectura={agregando} />
        )}
        {errorEdicion && !(enCarrito && edicion?.cambios) && <p role="alert" className="text-xs text-red-600">{errorEdicion}</p>}

        {/* Incluye/No incluye y add-on de la OFERTA seleccionada — nunca
            fuente de precio/disponibilidad (eso sigue siendo exclusivo de
            opcionSel.precioVenta/cotizarAlojamientoBernaloPublico arriba). */}
        <IncluyeCompacto>
          <SeccionesIncluye descripcion={descripcionOpcion} />
        </IncluyeCompacto>
        <AddonsPaquete addons={addons} onAbrir={setAddonAbierto} paqueteId={opcionSel.paqueteId} seleccion={seleccionServicios.seleccion} />
      </div>
    </div>
    {addonAbierto && (
      <ReceptivoModal receptivo={addonAbierto} onClose={() => setAddonAbierto(null)}
        seleccion={seleccionParaModal(addonAbierto.servicioId, seleccionServicios, bloqueoSeleccion)} />
    )}
    </>
  );
}

// ── Fase 3E Bernalo — modal de cotización dinámica de un hotel descubierto
// (`hotelesBernalo`, ver `lib/tarifario/datosBernalo.ts`). A diferencia de
// `HotelModal` (hoteles "persona", con `tarifario_resultado` ya calculado),
// este modal no tiene ningún precio precargado — todo sale de `EditorPax`
// en modo Bernalo, que cotiza en vivo contra
// `cotizarAlojamientoBernaloPublico`. Sin "Agregar al carrito" (regla 19).
//
// P1-2 (hallazgo confirmado): recibe el GRUPO de ofertas del hotel (una por
// `paqueteId` en la que está vinculado) — nunca una sola oferta elegida de
// antemano. Si hay más de una, el usuario elige explícitamente ANTES de
// cotizar (mismo criterio fail-closed que la selección de salida dentro de
// `EditorPax`: nunca "toma la primera" en silencio); si hay solo una, no se
// añade ningún selector (nada que elegir). La oferta seleccionada es la
// ÚNICA fuente de `paqueteId`/categorías/alimentaciones/salidas que ve
// `EditorPax` — cotizar y agregar al carrito usan SIEMPRE el `paqueteId` de
// la oferta elegida.
// Contenido comercial de la tarjeta completa (foto/video, categoría,
// etiquetas Adults Only/Pet friendly, badge de condición, descripción,
// ubicación) para el mismo hotel FÍSICO que ya recibe `TarjetaHotelCard` y
// `HotelModal` (`fotosPorHotel`/`infoPorHotel`, por `hotelId`) — antes este
// modal solo recibía `hotelGrupo`/`onClose` y perdía todo esto, dejando una
// tarjeta genérica sin foto ni descripción mientras el motor interno sí la
// mostraba completa. Precio y disponibilidad siguen siendo EXCLUSIVAMENTE de
// `EditorPax`/`cotizarAlojamientoBernaloPublico` — estos props son solo
// contenido informativo, nunca una fuente alternativa de tarifa.
function HotelBernaloCotizarModal({
  hotelGrupo, foto, info, descripcionPorPaquete, addonsPorPaquete, onClose,
}: {
  hotelGrupo: HotelUnidadCard;
  foto: string | null;
  info?: { estrellas: number | null; clasificacion: string | null; descripcion: string | null; ubicacion: string | null; video_url?: string | null; adultsOnly?: boolean; petFriendly?: boolean; tieneCondicion?: boolean };
  descripcionPorPaquete: Record<number, DescripcionPaqueteRaw>;
  addonsPorPaquete: Map<number, Receptivo[]>;
  onClose: () => void;
}) {
  const { ofertas } = hotelGrupo;
  const [addonAbierto, setAddonAbierto] = useState<ReceptivoModalInfo | null>(null);
  // Identidad ESTABLE de la oferta elegida: `paqueteId`, nunca un índice de
  // arreglo — dos ofertas pueden compartir nombre de paquete (o incluso
  // rehacerse el orden si `hotelesBernalo` se recarga), pero `paqueteId` es
  // único por definición (`armado_hoteles` tiene una fila por (paquete_id,
  // hotel_id)).
  const [paqueteIdSel, setPaqueteIdSel] = useState<number | null>(ofertas.length === 1 ? ofertas[0].paqueteId : null);
  const ofertaSel = paqueteIdSel != null ? (ofertas.find((o) => o.paqueteId === paqueteIdSel) ?? null) : null;
  const hotel = ofertaSel;

  // B1.18: categorías/alimentación vacías = el hotel no es cotizable — mensaje
  // genérico de configuración incompleta, nunca texto libre ni un editor que
  // deje adivinar la clasificación.
  const configuracionIncompleta = !!hotel && (hotel.categorias.length === 0 || hotel.regimenes.length === 0);
  const { addConjunto, openDrawer } = useCart();

  // Incluye/No incluye y add-ons son del PAQUETE (`armado_paquetes.id` real,
  // igual identidad que usa `HotelModal`), no del hotel en abstracto — solo
  // se conocen una vez que hay una oferta elegida (`hotel`). Renderizado con
  // `SeccionesIncluye`/`AddonsPaquete` (helpers compartidos).
  const descripcionOferta = hotel ? descripcionPorPaquete[hotel.paqueteId] : undefined;
  const addons: Receptivo[] = hotel ? (addonsPorPaquete.get(hotel.paqueteId) ?? []) : [];
  // Subelección de servicios de la OFERTA elegida (se vacía si cambia).
  const seleccionServicios = useSeleccionServicios(hotel?.paqueteId ?? null);

  // Fase 3F-4A: EditorPax ya cotizó en vivo (resultadoCotizacion.ok) y reporta
  // SOLO las decisiones + el PVP/moneda que mostró — la identidad del
  // hotel/paquete la completa este modal (ya la conoce de `hotel`, la
  // oferta elegida). Nunca se agrega neto/costos/comisión/snapshot al
  // carrito (regla A.5).
  function agregarBernalo(item: {
    categoria: string; alimentacion: string; salida: SalidaSeleccionadaBernaloEntrada;
    habitaciones: HabitacionOcupacionEntrada[]; precio: number; moneda: string;
    composicionHabitaciones: { habitacionId: string; adultos: number; ninos: number; infantes: number }[];
    servicios: TourSinVinculo[];
  }) {
    if (!hotel) return;
    // Hotel + servicios seleccionados en UNA sola actualización.
    addConjunto({
      tipo: "hotel",
      modeloTarifario: "unidad",
      paqueteId: hotel.paqueteId,
      hotelId: hotel.hotelId,
      hotelNombre: hotel.hotelNombre,
      destino: hotel.destinoNombre,
      fotoUrl: null,
      categoria: item.categoria,
      alimentacion: item.alimentacion,
      salida: item.salida,
      habitaciones: item.habitaciones,
      precio: item.precio,
      moneda: item.moneda,
      composicionHabitaciones: item.composicionHabitaciones,
    }, item.servicios);
    openDrawer();
    onClose();
  }
  useEscapeCerrar(true, onClose); // Escape = «Cerrar»
  return (
    <>
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Identidad y contenido comercial del hotel FÍSICO — mismo bloque
            que `HotelModal` (foto/video, categoría, Adults Only/Pet friendly,
            descripción, ubicación); nunca fuente de precio/disponibilidad. */}
        <div className="relative aspect-[16/9] w-full bg-gray-100">
          {info?.video_url ? (
            <BackgroundVideo url={info.video_url} overlay={0} />
          ) : foto ? (
            <Image src={foto} alt={hotelGrupo.hotelNombre} fill sizes="640px" className="object-cover" unoptimized />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-gray-300">Sin foto</div>
          )}
          <button type="button" onClick={onClose} className="absolute right-3 top-3 rounded-full bg-white/90 px-3 py-1 text-sm font-medium text-gray-700 shadow">
            Cerrar ✕
          </button>
        </div>

        <div className="space-y-5 p-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-gray-900">{hotelGrupo.hotelNombre}</h2>
              <Categoria estrellas={info?.estrellas ?? null} clasificacion={info?.clasificacion ?? null} className="text-base" />
              <EtiquetasHotel adultsOnly={info?.adultsOnly ?? false} petFriendly={info?.petFriendly ?? false} />
              {info?.tieneCondicion !== undefined && <CondicionCompacta activo={info.tieneCondicion} />}
            </div>
            <p className="text-sm text-gray-500">{(hotel ?? ofertas[0])?.destinoNombre ?? ""}</p>
            <DescripcionHotelExpandible texto={info?.descripcion} />
          </div>

          <UbicacionHotel hotelNombre={hotelGrupo.hotelNombre} ubicacion={info?.ubicacion} compacto />

          {ofertas.length > 1 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Elige la oferta</p>
              <div className="flex flex-wrap gap-2">
                {ofertas.map((o) => (
                  <button
                    key={o.paqueteId}
                    type="button"
                    onClick={() => setPaqueteIdSel(o.paqueteId)}
                    className="rounded-lg border px-3 py-2 text-left text-sm transition-colors"
                    style={paqueteIdSel === o.paqueteId
                      ? { borderColor: "var(--brand-accent)", backgroundColor: "rgba(38,187,217,0.08)" }
                      : { borderColor: "#e5e7eb", backgroundColor: "white" }}
                  >
                    <span className="block font-medium text-gray-800">{o.paqueteNombre}</span>
                    <span className="block text-[11px] text-gray-500">{o.destinoNombre ?? ""}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {!hotel ? (
            <p className="py-4 text-center text-sm text-gray-400">Elige una oferta para continuar.</p>
          ) : configuracionIncompleta ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">
              Este hotel todavía no tiene su configuración completa (categorías/alimentación) —
              no está disponible para cotizar en línea. Contacta a un asesor.
            </p>
          ) : (
            <EditorPax
              // `key` fuerza un componente NUEVO al cambiar de oferta — nunca
              // arrastra habitaciones/edades/categoría/resultado de cotización
              // de la oferta anterior (paquete distinto = cotización distinta).
              key={hotel.paqueteId}
              pvp={{}}
              moneda={hotel.moneda}
              modeloTarifario="unidad"
              hotelId={hotel.hotelId}
              paqueteId={hotel.paqueteId}
              categoriasDisponibles={hotel.categorias}
              alimentacionesDisponibles={hotel.regimenes}
              salidas={hotel.salidas}
              servicios={{
                addons, seleccion: seleccionServicios.seleccion, quitar: seleccionServicios.quitar,
                paqueteId: hotel.paqueteId, hotelNombre: hotelGrupo.hotelNombre,
                // Bernalo toma las fechas de la salida/estadía elegida dentro del editor.
                fechaIda: null, fechaRegreso: null, firma: "",
              }}
              onAgregar={() => {}}
              onAgregarBernalo={agregarBernalo}
            />
          )}

          {/* Descripción manual del paquete: mismo criterio que `HotelModal`
              (encabezados fijos, un ítem por línea no vacía, sección omitida
              por completo si no tiene contenido) — depende de la oferta
              elegida, nunca de precio/disponibilidad. */}
          <SeccionesIncluye descripcion={descripcionOferta} compacto />

          {/* Servicios opcionales (add-on) del MISMO paquete — nunca de otro
              destino. Mismo `ReceptivoModal` que `HotelModal`: se seleccionan
              para el hotel y se cotizan/agregan junto con él (EditorPax). */}
          <AddonsPaquete addons={addons} onAbrir={setAddonAbierto} paqueteId={hotel?.paqueteId ?? null} seleccion={seleccionServicios.seleccion} />
        </div>
      </div>
    </div>
    {addonAbierto && (
      <ReceptivoModal receptivo={addonAbierto} onClose={() => setAddonAbierto(null)}
        seleccion={seleccionParaModal(addonAbierto.servicioId, seleccionServicios, hotel ? null : "Elige una oferta del hotel para seleccionar servicios.")} />
    )}
    </>
  );
}

function Selector({
  opcion, cotizada = null, cotizacion, comboInicial, hotel, puedeReservar, planesInfo, cap, onAgregar, servicios,
}: {
  /** #90: categoría/régimen que originan el «desde» de la tarjeta (sin selección de fechas/salida): apertura del modal sobre los precios PUBLICADOS. */
  comboInicial?: { categoria: string; regimen: string };
  /** #90: estado del cálculo de la salida activa. Mientras no esté "ok" no se muestra ni se agrega ningún importe (ni el publicado ni uno anterior). */
  cotizacion?: CotizacionSalida;
  opcion: Opcion; hotel: HotelCard; puedeReservar: boolean; planesInfo: PlanesInfo;
  /** #90: cotización de la tarjeta para ESTA salida (importes con la regla de hoy). null = precios publicados de referencia, sin afirmar descuento. */
  cotizada?: CotizadaTarjeta | null;
  cap: { paxMin: number | null; paxMax: number | null; acom: AcomConfig[] };
  onAgregar: (item: Omit<HotelCartItemPersona, "id">, servicios: TourSinVinculo[]) => void;
  servicios?: ServiciosTarjeta;
}) {
  const cc = cotizada?.combos.length ? cotizada.combos : null;
  const cats = useMemo(() => cc ? [...new Set(cc.map((c) => c.categoria))] : [...new Set(opcion.filas.map((f) => f.categoria).filter((x): x is string => !!x))], [opcion, cc]);
  const [cat, setCat] = useState(cc ? cotizada!.categoria : (comboInicial?.categoria ?? cats[0] ?? ""));
  // #90: sin elección explícita del usuario, la selección SIGUE a la cotización ganadora (la categoría/régimen que originan el precio de la tarjeta), aunque la cotización llegue
  // después del montaje. En cuanto el usuario elige, su elección manda (y sobrevive al cambio de salida mientras siga siendo válida).
  const [elegido, setElegido] = useState(false);
  const catGuia = cc ? cotizada!.categoria : comboInicial?.categoria; // combinación que origina el precio anunciado (cotizada, o publicada si no hay fechas)
  const regGuia = cc ? cotizada!.regimen : comboInicial?.regimen;
  const catBase = !elegido && catGuia ? catGuia : cat;
  // catEff/regEff: valor efectivo válido aunque el seleccionado quede obsoleto.
  const catEff = cats.includes(catBase) ? catBase : (cats[0] ?? "");
  const regs = useMemo(
    () => cc ? [...new Set(cc.filter((c) => c.categoria === catEff).map((c) => c.regimen))] : [...new Set(opcion.filas.filter((f) => f.categoria === catEff).map((f) => f.regimen).filter((x): x is string => !!x))],
    [opcion, catEff, cc]
  );
  const [reg, setReg] = useState(cc && cat === cotizada!.categoria ? cotizada!.regimen : (regs[0] ?? ""));
  const regBase = !elegido && regGuia && catEff === catGuia ? regGuia : reg;
  const regEff = regs.includes(regBase) ? regBase : (regs[0] ?? "");
  const comboCot = cc?.find((c) => c.categoria === catEff && c.regimen === regEff) ?? null;

  // Mapa de PVP por acomodación para la (categoría, régimen) elegidas.
  const pvp = useMemo(() => {
    if (cc) return comboCot?.precios ?? {}; // #90: importes calculados para la selección de la tarjeta; nunca mezclados con los publicados
    const m: Record<string, number> = {};
    for (const f of opcion.filas) {
      if (f.categoria === catEff && f.regimen === regEff && f.acomodacion) m[f.acomodacion] = f.precio_pvp;
    }
    return m;
  }, [opcion, catEff, regEff, cc, comboCot]);

  // Precio de un MENOR DE 2 AÑOS por clase de hotel (migración 226): fee de infante del vuelo + servicios con su
  // precio de infante + hotel de su clase. Vacío en un tarifario anterior a la 226.
  const pvpMenor2 = useMemo(() => {
    if (cc) return comboCot?.preciosMenor2 ?? {};
    const m: Record<string, number> = {};
    for (const f of opcion.filas) {
      if (f.categoria === catEff && f.regimen === regEff && f.acomodacion && f.precio_pvp_menor2 != null) m[f.acomodacion] = f.precio_pvp_menor2;
    }
    return m;
  }, [opcion, catEff, regEff, cc, comboCot]);

  // PVP fijo del infante (254): precio normal de la clase infante por ruta cuando el fijo la reemplazó; null = el fijo no se aplicó.
  const pvpInfanteSinFijo = useMemo(() => {
    if (cc) return comboCot?.infanteSinFijo ?? { mayor2: null, menor2: null }; // el mismo que usará el cómputo del servidor
    const f = opcion.filas.find((x) => x.categoria === catEff && x.regimen === regEff && x.acomodacion === "infante");
    return { mayor2: f?.precio_pvp_sin_fijo ?? null, menor2: f?.precio_pvp_menor2_sin_fijo ?? null };
  }, [opcion, catEff, regEff, cc, comboCot]);

  const selCls = "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm";

  const agregarItem = (habitaciones: Record<string, number>, ninos: number, ninos2: number, infantes: number, pax: number, precio: number, edadesMenores: number[], serviciosConjunto: TourSinVinculo[]) =>
    onAgregar({
      tipo: "hotel",
      modulo: opcion.modulo, paqueteId: opcion.paqueteId, hotelId: hotel.hotelId, bloqueoId: opcion.bloqueoId,
      ...(opcion.modulo === "dinamico" ? { salidaId: opcion.salidaId ?? null } : {}),
      hotelNombre: hotel.hotelNombre, destino: hotel.destino, fotoUrl: hotel.foto,
      categoria: catEff, regimen: regEff,
      fechaIda: opcion.fechaIda, fechaRegreso: opcion.fechaRegreso, noches: opcion.noches,
      habitaciones, ninos, ninos2, infantes, pax, precio, edadesMenores,
      // Misma moneda con la que el editor mostró `precio` (null = COP, como la tarjeta).
      moneda: hotel.moneda ?? "COP",
    }, serviciosConjunto);

  // #90: la elección del cliente sobrevive al cambio de salida; si deja de existir en la nueva, se usa una disponible y se avisa.
  const regsDe = (c: string) => cc ? [...new Set(cc.filter((x) => x.categoria === c).map((x) => x.regimen))] : [...new Set(opcion.filas.filter((f) => f.categoria === c).map((f) => f.regimen).filter((x): x is string => !!x))];
  const eligioOtra = elegido && cotizacion?.estado === "ok" && (cat !== catEff || reg !== regEff);
  const esperando = cotizacion != null && (cotizacion.estado === "cargando" || cotizacion.estado === "error");

  return (
    <div className="space-y-4 rounded-xl border border-gray-200 p-4">
      {cotizacion?.estado === "cargando" && <p role="status" data-testid="modal-calculando" className="py-2 text-center text-sm text-gray-500">Calculando el precio de esta salida…</p>}
      {cotizacion?.estado === "error" && (
        <div role="alert" data-testid="modal-error-precio" className="py-2 text-center">
          <p className="text-sm text-red-600">{cotizacion.error}</p>
          <button type="button" onClick={cotizacion.reintentar} className="mt-2 text-xs font-medium" style={{ color: "var(--brand-accent)" }}>Reintentar</button>
        </div>
      )}
      {/* Oculto (no desmontado) mientras no hay precio vigente: conserva la composición y nunca deja agregar un importe obsoleto. */}
      <div hidden={esperando} className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Categoría</label>
          <select value={catEff} onChange={(e) => { const c = e.target.value; const rs = regsDe(c); setElegido(true); setCat(c); setReg(rs.includes(regEff) ? regEff : (rs[0] ?? "")); }} className={selCls}>
            {cats.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Alimentación</label>
          <select value={regEff} onChange={(e) => { setElegido(true); setCat(catEff); setReg(e.target.value); }} className={selCls}>
            {regs.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          {regEff && (
            <div className="mt-1">
              <RegimenInfo codigo={regEff} info={planesInfo[regEff.trim().toUpperCase()]} variant="link" className="text-xs" />
            </div>
          )}
        </div>
      </div>
      <TextoCategoriaHotel hotelId={hotel.hotelId} categoria={catEff} />

      {eligioOtra && <p role="status" data-testid="modal-seleccion-ajustada" className="text-xs text-amber-700">Tu elección anterior no está disponible en esta salida: te mostramos {catEff} · {regEff}.</p>}
      {cc && <div data-testid="modal-precio-fechas" className="text-xs text-gray-500">Importes calculados para la salida que elegiste{comboCot?.descuento && <span className="ml-2"><EtiquetaDescuentoHotel descuento={comboCot.descuento} /></span>}{comboCot?.promocion && <span className="ml-2"><EtiquetaPromocionHotel promocion={comboCot.promocion} /></span>}</div>}
      <EditorPax pvp={pvp} pvpMenor2={pvpMenor2} pvpInfanteSinFijo={pvpInfanteSinFijo} acomConfig={cap.acom} paxMin={cap.paxMin} paxMax={cap.paxMax} moneda={hotel.moneda} edadesNota={textoEdadesHotel(hotel)} edadInfanteMax={hotel.infMax} edadNinoMax={hotel.ninoMax} nota={!puedeReservar ? "El valor es una estimación con tarifas publicadas; el precio final se confirma al generar la cotización." : undefined} onAgregar={agregarItem}
        servicios={servicios ? {
          ...servicios, paqueteId: opcion.paqueteId, hotelNombre: hotel.hotelNombre,
          // Bloqueo: las fechas son las del record (fijas).
          fechaIda: opcion.fechaIda, fechaRegreso: opcion.fechaRegreso,
          firma: JSON.stringify([opcion.key, catEff, regEff]),
          recorrido: opcion.modulo === "bloqueo" && opcion.bloqueoId != null ? { modulo: "bloqueo" as const, bloqueoId: opcion.bloqueoId } : null,
        } : undefined} />
      </div>
    </div>
  );
}

// Cotizador de UNA salida dinámica dentro de `DinamicoModal`: el mismo `Selector` (categoría/alimentación, habitaciones,
// edades) y el mismo carrito público que Bloqueo — de ahí a /tarifario/checkout, que no exige sesión y re-liquida en el
// servidor con `computarReserva` sobre esta salida. Fechas = las de la salida (fijas, como las del record de un Bloqueo).
function CotizadorDinamico({ salidaId, cotizada = null, cotizacion, comboInicial, filas, hotel, puedeReservar, planesInfo, cap, onAgregado }: {
  salidaId: number; cotizada?: CotizadaTarjeta | null; cotizacion?: CotizacionSalida; comboInicial?: { categoria: string; regimen: string }; filas: FilaTarifario[]; hotel: HotelCard; puedeReservar: boolean; planesInfo: PlanesInfo;
  cap: { paxMin: number | null; paxMax: number | null; acom: AcomConfig[] };
  onAgregado: () => void;
}) {
  const { addConjunto, openDrawer } = useCart();
  const deSalida = filas.filter((f) => f.modulo === "dinamico" && f.salida_id === salidaId);
  const f0 = deSalida[0];
  if (!f0 || hotel.paqueteId == null) return null;
  const opcion: Opcion = {
    key: `dinamico|${salidaId}|${hotel.paqueteId}`, modulo: "dinamico", paqueteId: hotel.paqueteId, bloqueoId: null, salidaId,
    label: f0.paquete_nombre ?? "Paquete", destino: f0.destino_nombre, origen: null, cupos: null,
    fechaIda: f0.fecha_ida, fechaRegreso: f0.fecha_regreso, noches: f0.noches, filas: deSalida,
  };
  return (
    <Selector key="dinamico" /* estable entre salidas: conserva categoría, alimentación y composición */ opcion={opcion} cotizada={cotizada} cotizacion={cotizacion} comboInicial={comboInicial} hotel={hotel} puedeReservar={puedeReservar} planesInfo={planesInfo} cap={cap}
      onAgregar={(item, servicios) => { addConjunto(item, servicios); openDrawer(); onAgregado(); }} />
  );
}

// Editor de habitaciones/menores + total + botón. Recibe el PVP por acomodación y
// reporta la selección (no conoce fechas ni módulo). Reutilizado por bloqueo y porción.
// La edad de cada menor se pide EXACTA (nunca fecha de nacimiento — esa se
// diligencia después, en el listado real de pasajeros del contrato) y decide
// sola, contra las reglas reales del hotel, si liquida como infante, Niño 1 o
// Niño 2 (ver lib/reservar/edadesMenores.ts) — nunca un conteo manual por tarifa.
function EditorPax({
  pvp, pvpMenor2 = {}, pvpInfanteSinFijo, acomConfig = [], paxMin = null, paxMax = null, nota, edadesNota,
  edadInfanteMax, edadNinoMax, onAgregar, onAgregarBernalo, btnLabel = "Agregar al carrito", moneda = "COP",
  modeloTarifario = null, hotelId, paqueteId, categoriasDisponibles = [], alimentacionesDisponibles = [], salidas = [], servicios,
}: {
  pvp: Record<string, number>;
  // Precio de un menor de 2 años por clase de hotel (migración 226); vacío = tarifario anterior a la 226.
  pvpMenor2?: Record<string, number>;
  // PVP fijo del infante (254): precio normal por ruta; solo se usa si un servicio opcional seleccionado le cobra al infante.
  pvpInfanteSinFijo?: { mayor2: number | null; menor2: number | null };
  acomConfig?: AcomConfig[];
  paxMin?: number | null;
  paxMax?: number | null;
  nota?: string;
  edadesNota?: string | null;
  edadInfanteMax?: number | null;
  edadNinoMax?: number | null;
  onAgregar: (habitaciones: Record<string, number>, ninos: number, ninos2: number, infantes: number, pax: number, precio: number, edadesMenores: number[], servicios: TourSinVinculo[]) => void;
  // Fase 3F-4A: SOLO se usa cuando `modeloTarifario === "unidad"` — forma
  // completamente distinta a `onAgregar` (persona) porque Bernalo no tiene
  // conteos por acomodación ni niños/infantes agregados, sino habitaciones
  // físicas con sus propias edades (regla A.2 del encargo). Se dispara
  // únicamente tras una cotización exitosa (`resultadoCotizacion.ok`).
  onAgregarBernalo?: (item: {
    categoria: string; alimentacion: string; salida: SalidaSeleccionadaBernaloEntrada;
    habitaciones: HabitacionOcupacionEntrada[]; precio: number; moneda: string;
    composicionHabitaciones: { habitacionId: string; adultos: number; ninos: number; infantes: number }[];
    servicios: TourSinVinculo[];
  }) => void;
  btnLabel?: string;
  moneda?: string | null;
  // Fase 3D/3E Bernalo: cuando llega "unidad", esta habitación se captura
  // por HABITACIÓN FÍSICA (edades propias por habitación) y se cotiza en
  // vivo contra el servidor — en vez del flujo legado (cantidad total +
  // arreglo plano + `pvp` ya calculado). `null`/ausente = comportamiento
  // EXACTO de siempre (regla 9 del encargo: hoteles "persona" sin cambios).
  modeloTarifario?: string | null;
  // Identidad REAL — obligatorios cuando `modeloTarifario === "unidad"`
  // (nunca placeholders, regla 9 de Fase 3E): sin ellos no se puede llamar
  // `cotizarAlojamientoBernaloPublico`, que re-valida pertenencia al
  // paquete server-side.
  hotelId?: number;
  paqueteId?: number;
  // Categoría/alimentación REALES habilitadas para este hotel en este
  // paquete (`armado_hoteles.categorias`/`regimenes`) — nunca un valor
  // normalizado inventado como "estandar" cuando el real es "Estándar".
  categoriasDisponibles?: string[];
  alimentacionesDisponibles?: string[];
  // A1: salidas aéreas REALES del paquete (`lib/tarifario/datosBernalo.ts`) —
  // vacío = porción terrestre (fechas libres, validadas por el servidor
  // contra la ventana del paquete); una = se autoselecciona; varias = la UI
  // exige elegir explícitamente. Nunca se "toma la primera" en silencio.
  salidas?: SalidaAereaBernalo[];
  // Servicios adicionales seleccionados para este hotel (subelección): se
  // cotizan con las fechas/pax/precio de ESTE editor y viajan al carrito
  // SOLO junto con el hotel. Ausente = editor sin servicios (como antes).
  servicios?: ServiciosEditor;
}) {
  const idBase = useId();
  const esBernalo = modeloTarifario === "unidad";
  // Este editor solo se monta desde el modal de EXPLORACIÓN ahora (el modo
  // búsqueda dejó de abrir modal — ver `TarjetaUnidadBusqueda`): nunca hay
  // fechas/ocupación previas que precargar, arranca siempre en blanco.
  const [habs, setHabs] = useState<Record<string, number>>({});
  const [cantidadMenores, setCantidadMenoresState] = useState(0);
  const [edadesTxt, setEdadesTxt] = useState<string[]>([]);
  // Fase 3D — estado canónico SOLO para Bernalo: una entrada por habitación
  // FÍSICA (id estable), nunca un conteo aparte (regla 14: single source —
  // ver `lib/reservar/ocupacionPorHabitacion.ts`).
  const [edadesPorHabitacion, setEdadesPorHabitacion] = useState<EdadesPorHabitacion>({});
  // Fase 3E — clasificación y fechas REALES elegidas para esta cotización
  // (nunca placeholders): categoría/alimentación salen de las opciones
  // realmente vinculadas al hotel/paquete (`categoriasDisponibles`/
  // `alimentacionesDisponibles`); las fechas las escribe el usuario, dentro
  // de la ventana que el servidor vuelve a validar.
  const [categoriaSel, setCategoriaSel] = useState("");
  const [alimentacionSel, setAlimentacionSel] = useState("");
  const [fechaIdaBernalo, setFechaIdaBernalo] = useState("");
  const [fechaRegresoBernalo, setFechaRegresoBernalo] = useState("");
  // A1: identidad de la salida elegida cuando hay MÁS de una — clave
  // `"tipo:id"`; vacío hasta que el usuario elige explícitamente (nunca se
  // autocompleta con la primera).
  const [salidaElegidaKey, setSalidaElegidaKey] = useState("");
  const [resultadoCotizacion, setResultadoCotizacion] = useState<ResultadoCotizarAlojamientoBernaloPublico | null>(null);
  const [validando, setValidando] = useState(false);

  // Fase 3E: independiente de `pvp` (que en Bernalo no existe todavía —
  // el precio sale de cotizar, no de una tabla precalculada) — cuántas
  // habitaciones se eligieron, sin importar ninguna tarifa por columna.
  const totalHabBernalo = ACOM_ROOMS.reduce((s, a) => s + (habs[a] ?? 0), 0);
  const hayHabBernalo = totalHabBernalo > 0;

  const setHab = (a: AcomRoom, n: number) => {
    const next = { ...habs, [a]: Math.max(0, n) };
    setHabs(next);
    // Regla 5: cambiar la distribución NUNCA reasigna una edad ya escrita a
    // otra habitación — solo limpia las de las habitaciones que ya no
    // existen (mismo id ⇒ misma habitación, siempre).
    if (esBernalo) {
      setEdadesPorHabitacion((ep) => sincronizarHabitaciones(ep, idsHabitacionesPorConteo(next)));
      setResultadoCotizacion(null);
    }
  };

  // Al cambiar la cantidad: agrega campos vacíos al final o quita solo los
  // sobrantes del final — las edades ya escritas nunca se reordenan/pierden.
  function setCantidadMenores(nRaw: number) {
    setCantidadMenoresState(Math.max(0, Math.min(MAX_MENORES_POR_CONSULTA, Math.trunc(nRaw) || 0)));
    setEdadesTxt((prev) => ajustarCantidadEdades(prev, nRaw));
  }
  const setEdadAt = (i: number, v: string) => setEdadesTxt((prev) => prev.map((x, idx) => (idx === i ? v : x)));

  // Config de cada acomodación (la del hotel o el default si no está configurada).
  const cfg = (a: AcomRoom): AcomConfig => acomConfig.find((x) => x.acomodacion === a) ?? defaultAcomConfig(a);

  // Adultos (por pax_tarifa) y CAPACIDADES según las habitaciones elegidas.
  let adultosPrecio = 0;
  let adultos = 0;
  let capPax = 0;   // máx personas que admiten las habitaciones elegidas
  let capChd = 0;   // máx niños
  let capInf = 0;   // máx infantes
  for (const a of ACOM_ROOMS) {
    const rooms = habs[a] ?? 0;
    if (rooms > 0 && pvp[a] != null) {
      const c = cfg(a);
      adultos += rooms * c.pax_tarifa;
      adultosPrecio += rooms * c.pax_tarifa * pvp[a];
      capPax += rooms * c.pax_max;
      capChd += rooms * c.chd_max;
      capInf += rooms * c.inf_max;
    }
  }
  const hayHab = adultos > 0;

  // Umbrales reales del hotel. O3: ya NO hay default (2/10): si el hotel no los configuró, con menores no se cotiza y se muestra el motivo accionable.
  const gEdadesHotel = validarEdadesGeneralesHotel({ infanteMax: edadInfanteMax ?? null, ninoMax: edadNinoMax ?? null });
  const infanteMax = gEdadesHotel.ok ? gEdadesHotel.regla.infanteMax : 0;
  const ninoMax = gEdadesHotel.ok ? gEdadesHotel.regla.ninoMax : 0;

  const edadesParsed = edadesTxt.map(parseEdadMenor);
  const edadesValidas = edadesParsed.every((p) => p.error == null);
  const edadesFaltantes = edadesParsed.filter((p) => p.valor == null).length;
  const edades = edadesParsed.map((p) => p.valor).filter((v): v is number => v != null);

  // Clasifica primero por edad (infante/niño, contra el umbral real del
  // hotel) y luego reparte Niño 1/Niño 2 POR HABITACIÓN — cada habitación
  // admite máximo un Niño 1 y un Niño 2 (nunca un límite de 2 en toda la
  // reserva); con varias habitaciones caben más niños. Ver
  // lib/reservar/distribucionHabitaciones.ts.
  let clasifError: string | null = null;
  let ninos = 0, ninos2 = 0, infantes = 0;
  if (cantidadMenores > 0 && edadesValidas) {
    const rClas = gEdadesHotel.ok ? clasificarMenoresPorEdad(edades, infanteMax, ninoMax) : { ok: false as const, error: MENSAJE_EDADES_HOTEL_PUBLICO };
    if (!rClas.ok) {
      clasifError = rClas.error;
    } else {
      const habitacionesConsultadas: HabitacionConsultada[] = [];
      for (const a of ACOM_ROOMS) {
        const rooms = habs[a] ?? 0;
        if (rooms > 0 && pvp[a] != null) {
          const c = cfg(a);
          for (let i = 0; i < rooms; i++) habitacionesConsultadas.push({ acom: a, config: c });
        }
      }
      const rDist = distribuirPorHabitaciones({
        adultosDeclarados: adultos, // ya = suma de pax_tarifa de las habitaciones elegidas
        ninos: rClas.c.ninos,
        infantes: rClas.c.infantes,
        habitaciones: habitacionesConsultadas,
      });
      if (!rDist.ok) {
        clasifError = rDist.error;
      } else {
        const totalesM = { infantes: rDist.totales.infantes, nino: rDist.totales.nino, nino2: rDist.totales.nino2 };
        const errTarifa = verificarTarifasMenoresDisponibles(totalesM, { nino: pvp["nino"] != null, nino2: pvp["nino2"] != null });
        if (errTarifa) clasifError = errTarifa;
        else ({ nino: ninos, nino2: ninos2, infantes } = totalesM);
      }
    }
  }

  // Menores (migración 226): parte de hotel por la clase del hotel y vuelo + servicios por EDAD — un menor de 2 años paga
  // la tarifa de infante (`pvpMenor2`); desde los 2 años, como adulto. Es solo la estimación: el servidor re-liquida.
  let precio = adultosPrecio;
  const tarifaMenores = tarifarMenores({
    totales: { infante: infantes, nino: ninos, nino2: ninos2 },
    menoresDeDos: contarMenoresDeDos(edades, infanteMax, { infante: infantes, nino: ninos, nino2: ninos2 }),
    pvp, pvpMenor2,
  });
  if (tarifaMenores.ok) {
    precio += tarifaMenores.total;
  } else {
    // Tarifario anterior a la 226 (sin precio de menor de 2): estimación histórica; al cotizar el servidor pide regenerarlo.
    if (ninos > 0 && pvp["nino"] != null) precio += ninos * pvp["nino"];
    if (ninos2 > 0 && pvp["nino2"] != null) precio += ninos2 * pvp["nino2"];
  }
  const ninosTotal = ninos + ninos2;
  const pax = adultos + ninosTotal;
  // Tarifa de venta de cada menor: sale de las MISMAS líneas que forman el total (`tarifarMenores`), nunca de una fórmula aparte.
  // Solo con todas las edades válidas, distribución por habitaciones válida y tarifas publicadas; si no, se explica el motivo.
  const menoresCompletos = cantidadMenores > 0 && edadesValidas && edadesFaltantes === 0 && !clasifError;
  const errorTarifaMenores = menoresCompletos && !tarifaMenores.ok ? tarifaMenores.error : null;

  // Topes efectivos (capacidad de habitaciones + límites del hotel).
  const maxPax = paxMax != null ? Math.min(capPax, paxMax) : capPax;

  const totalHab = ACOM_ROOMS.reduce((s, a) => s + (habs[a] ?? 0), 0);
  const muestraMenores = hayHab && (capChd > 0 || capInf > 0);

  const errores: string[] = [];
  if (totalHab > 8) errores.push("A partir de 9 habitaciones, contacta a un asesor.");
  if (hayHab) {
    if (ninosTotal > capChd) errores.push(`Las habitaciones elegidas admiten máximo ${capChd} niño(s).`);
    if (infantes > capInf) errores.push(`Las habitaciones elegidas admiten máximo ${capInf} infante(s).`);
    if (pax > maxPax) errores.push(`Las habitaciones elegidas admiten máximo ${maxPax} persona(s).`);
    if (paxMin != null && pax < paxMin) errores.push(`Este hotel exige un mínimo de ${paxMin} persona(s).`);
  }
  const menoresListos = cantidadMenores === 0 || (edadesValidas && !clasifError);
  const puede = adultosPrecio > 0 && errores.length === 0 && menoresListos;

  function agregar() {
    if (!puede || !evaluacionServicios.listo) return;
    const habitaciones: Record<string, number> = {};
    for (const a of ACOM_ROOMS) if ((habs[a] ?? 0) > 0) habitaciones[a] = habs[a];
    onAgregar(habitaciones, ninos, ninos2, infantes, pax, precioFinal, edades, serviciosConjunto());
  }

  const inputCls = "w-16 rounded-lg border border-gray-300 px-2 py-1.5 text-sm";
  // Campo de edad de la captura de menores (persona): ancho acotado dentro de su tarjeta, sin desbordar en móvil.
  const inputEdadMenorCls = "block w-full max-w-[5rem] rounded-lg border px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)]";
  const inputEdadCls = "w-14 rounded-lg border px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)]";

  // ── Fase 3D/3E Bernalo — captura por habitación física + cotización real ─
  // Todo lo de abajo solo se usa cuando `esBernalo`; para hoteles "persona"
  // no se evalúa (habitacionesUI queda vacío) y el bloque JSX de siempre
  // (más abajo) no cambia una sola línea.
  const habitacionesUI = esBernalo ? construirHabitacionesUI(habs) : [];
  const paxTarifaPorTipo: Record<string, number> = {};
  if (esBernalo) for (const a of ACOM_ROOMS) paxTarifaPorTipo[a] = cfg(a).pax_tarifa;
  const payloadBernalo = esBernalo ? construirPayloadHabitaciones(habs, paxTarifaPorTipo, edadesPorHabitacion) : [];
  // Preview EN VIVO con la MISMA función que re-corre el servidor (regla 8:
  // "la UI no es autoridad" — esto es solo feedback inmediato, nunca la
  // validación que de verdad autoriza nada).
  const previewBernalo = esBernalo && habitacionesUI.length > 0 ? validarHabitacionesOcupacion(payloadBernalo) : null;
  const erroresPorHabitacion = new Map<string, string[]>();
  if (previewBernalo && !previewBernalo.ok) {
    for (const e of previewBernalo.errores) {
      if (!e.habitacionId) continue;
      const arr = erroresPorHabitacion.get(e.habitacionId) ?? [];
      arr.push(e.mensaje);
      erroresPorHabitacion.set(e.habitacionId, arr);
    }
  }

  function cambiarCantidadMenoresHab(habId: string, n: number) {
    setEdadesPorHabitacion((ep) => ajustarCantidadEdadesHabitacion(ep, habId, n));
    setResultadoCotizacion(null);
  }
  function cambiarEdadHab(habId: string, i: number, v: string) {
    setEdadesPorHabitacion((ep) => establecerEdad(ep, habId, i, v));
    setResultadoCotizacion(null);
  }

  // A1: identidad discriminada de la salida elegida — nunca `[0]`. Con una
  // sola salida real se autoselecciona (regla A1.2); con varias, EXIGE que
  // el usuario elija una explícitamente (regla A1.3 — `salidaElegidaKey`
  // queda vacío hasta que el usuario hace clic, así que
  // `salidaElegidaKeyEfectiva` no cae en ninguna por defecto); sin ninguna
  // salida real, el paquete es porción terrestre y se cotiza con las fechas
  // escritas a mano.
  const salidaElegidaKeyEfectiva = salidas.length === 1
    ? `${salidas[0].tipo}:${salidas[0].id}`
    : (salidas.some((s) => `${s.tipo}:${s.id}` === salidaElegidaKey) ? salidaElegidaKey : "");
  const salidaElegida = salidas.find((s) => `${s.tipo}:${s.id}` === salidaElegidaKeyEfectiva) ?? null;

  const salidaPayload: SalidaSeleccionadaBernaloEntrada | null =
    salidas.length > 0
      ? (salidaElegida ? { tipo: salidaElegida.tipo, id: salidaElegida.id } : null)
      : (fechaIdaBernalo && fechaRegresoBernalo ? { tipo: "sin_vuelo", fechaIda: fechaIdaBernalo, fechaRegreso: fechaRegresoBernalo } : null);

  const bernaloListoParaCotizar =
    hayHabBernalo && !!hotelId && !!paqueteId && !!categoriaSel && !!alimentacionSel && !!salidaPayload;

  // ── Servicios adicionales seleccionados: mandan los datos de ESTE hotel.
  // Persona: fechas de la salida/cotización + pax/precio en vivo (solo si la
  // ocupación es válida). Bernalo: fechas de la salida/estadía elegida +
  // pax/precio de la cotización exitosa. Cualquier cambio de habitaciones,
  // edades, categoría, régimen o salida cambia la `firma` → se recotiza.
  const cotizacionHotelOk = resultadoCotizacion?.ok ? resultadoCotizacion : null;
  const hotelServicios: HotelParaServicios = esBernalo
    ? {
        paqueteId: servicios?.paqueteId ?? null, hotelNombre: servicios?.hotelNombre ?? "",
        fechaIda: salidaPayload?.tipo === "sin_vuelo" ? salidaPayload.fechaIda : (salidaElegida?.fechaIda ?? null),
        fechaRegreso: salidaPayload?.tipo === "sin_vuelo" ? salidaPayload.fechaRegreso : (salidaElegida?.fechaRegreso ?? null),
        pax: cotizacionHotelOk ? cotizacionHotelOk.paxTotal : null,
        precio: cotizacionHotelOk ? cotizacionHotelOk.pvp : null,
        moneda: cotizacionHotelOk ? cotizacionHotelOk.moneda : (moneda ?? null),
        firma: JSON.stringify([categoriaSel, alimentacionSel, salidaElegidaKeyEfectiva, payloadBernalo]),
      }
    : {
        paqueteId: servicios?.paqueteId ?? null, hotelNombre: servicios?.hotelNombre ?? "",
        fechaIda: servicios?.fechaIda ?? null, fechaRegreso: servicios?.fechaRegreso ?? null,
        // Todos los viajeros (infantes incluidos): misma base que exige el checkout.
        pax: puede ? pax + infantes : null, precio: puede ? precio : null, moneda: moneda ?? null,
        firma: JSON.stringify([servicios?.firma ?? "", habs, edades]),
        recorrido: servicios?.recorrido ?? null,
      };
  const { evaluacion: evaluacionServicios, reintentar: reintentarServicios } =
    useCotizacionServicios(hotelServicios, servicios?.seleccion ?? SIN_SELECCION, servicios?.addons ?? SIN_ADDONS);
  const serviciosConjunto = (): TourSinVinculo[] => serviciosParaCarrito(
    evaluacionServicios, hotelServicios,
    Object.fromEntries((servicios?.addons ?? []).filter((a) => a.servicioId != null).map((a) => [a.servicioId as number, a.foto])),
  );
  // PVP fijo del infante × servicios opcionales seleccionados (254). ESTIMACIÓN: de cada servicio cotizado solo se conoce el total (no el
  // precio de infante), así que uno con total positivo cuenta como cargo; el servidor decide con el precio real de infante al cotizar.
  const opcionalesEstimados = evaluacionServicios.servicios.flatMap((s) =>
    s.estado === "ok" && s.resultado ? [{ categoria: s.resultado.categoria, modo: "persona" as const, personaPvp: s.resultado.total, infantePvp: null }] : []);
  const lineasMenoresFinal = tarifaMenores.ok
    ? tarifaMenores.lineas.map((l) => (l.clase === "infante"
      ? { ...l, tarifa: precioInfanteConServiciosOpcionales(l.tarifa, l.menorDeDos ? pvpInfanteSinFijo?.menor2 : pvpInfanteSinFijo?.mayor2, opcionalesEstimados, l.menorDeDos) }
      : l))
    : null;
  const ajusteInfante = lineasMenoresFinal && tarifaMenores.ok ? lineasMenoresFinal.reduce((s, l, i) => s + l.cantidad * (l.tarifa - tarifaMenores.lineas[i].tarifa), 0) : 0;
  const precioFinal = precio + ajusteInfante;
  const tarifasPorMenor = menoresCompletos && lineasMenoresFinal ? tarifaPorMenor(edadesParsed.map((p) => p.valor), infanteMax, lineasMenoresFinal) : null;

  // Regla A.1: SOLO se habilita después de una cotización Bernalo exitosa.
  // `resultadoCotizacion` ya se limpia (null) ante cualquier cambio de
  // salida/clasificación/ocupación (ver setHab/cambiarCantidadMenoresHab/
  // cambiarEdadHab/los onChange de categoría-alimentación-salida más abajo),
  // así que este botón se deshabilita solo con recotizar pendiente —
  // ninguna lógica de invalidación nueva hace falta acá.
  function agregarBernaloClick() {
    if (!onAgregarBernalo || !resultadoCotizacion?.ok || !salidaPayload || !evaluacionServicios.listo) return;
    onAgregarBernalo({
      categoria: categoriaSel, alimentacion: alimentacionSel, salida: salidaPayload,
      habitaciones: payloadBernalo, precio: resultadoCotizacion.pvp, moneda: resultadoCotizacion.moneda,
      composicionHabitaciones: resultadoCotizacion.composicionHabitaciones,
      servicios: serviciosConjunto(),
    });
  }

  async function cotizarBernalo() {
    if (validando || !bernaloListoParaCotizar || !hotelId || !paqueteId || !salidaPayload) return;
    setValidando(true);
    setResultadoCotizacion(null);
    try {
      // El servidor vuelve a validar TODO (ocupación, pertenencia al
      // paquete, categoría/alimentación, salida real, ventana de fechas) —
      // nunca se confía en `previewBernalo` ni en nada calculado en el
      // navegador (reglas 2-3 de Fase 3E). La salida viaja como identidad
      // {tipo,id} (o "sin_vuelo" + fechas) — nunca un índice `[0]`.
      const r = await cotizarAlojamientoBernaloPublico({
        paqueteId, hotelId, categoria: categoriaSel, alimentacion: alimentacionSel,
        salida: salidaPayload,
        habitaciones: payloadBernalo,
      });
      setResultadoCotizacion(r);
    } finally {
      setValidando(false);
    }
  }

  return (
    <>
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Habitaciones</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ACOM_ROOMS.map((a) => {
            // Bernalo no tiene un PVP por columna precalculado (regla del
            // encargo: el precio sale de cotizar, no de una tabla) — todas
            // las acomodaciones quedan habilitadas; el servidor es quien
            // dice si esa categoría/habitación tiene tarifa publicada.
            const habilitada = esBernalo || pvp[a] != null;
            return (
              <div key={a} className={`rounded-lg border p-2 ${habilitada ? "" : "opacity-40"}`}>
                <div className="text-xs font-medium text-gray-700">{ACOM_ROOM_LABEL[a]}</div>
                <div className="text-[11px] text-gray-400">
                  {esBernalo ? "" : (pvp[a] != null ? `${formatMoneda(pvp[a], moneda)}/pers` : "No aplica")}
                </div>
                <input type="number" min={0} value={habs[a] ?? 0} disabled={!habilitada}
                  onChange={(e) => setHab(a, Number(e.target.value))} className={`${inputCls} mt-1`} />
              </div>
            );
          })}
        </div>
      </div>

      {esBernalo ? (
        // ── Fase 3D/3E: una fila compacta por habitación FÍSICA, cada una
        // con sus propias edades, más la clasificación/fechas REALES de
        // esta cotización — nunca un total + arreglo plano para toda la
        // solicitud, nunca un placeholder. Mismo contenedor/clases que el
        // resto del componente (sin tarjetas anidadas ni rediseño).
        hayHabBernalo && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label htmlFor={`${idBase}-categoria`} className="mb-1 block text-xs font-medium text-gray-600">Categoría</label>
                {/* B1: SOLO opciones reales vinculadas al hotel/paquete —
                    nunca texto libre. El gate de "configuración incompleta"
                    vive en HotelBernaloCotizarModal (no monta este editor si
                    no hay categorías/regímenes); por defensa en profundidad
                    el select queda deshabilitado y sin opciones en vez de
                    caer a un input de texto. */}
                <select id={`${idBase}-categoria`} value={categoriaSel} disabled={!categoriasDisponibles.length}
                  onChange={(e) => { setCategoriaSel(e.target.value); setResultadoCotizacion(null); }}
                  className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm">
                  <option value="">Elige…</option>
                  {categoriasDisponibles.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={`${idBase}-alimentacion`} className="mb-1 block text-xs font-medium text-gray-600">Alimentación</label>
                <select id={`${idBase}-alimentacion`} value={alimentacionSel} disabled={!alimentacionesDisponibles.length}
                  onChange={(e) => { setAlimentacionSel(e.target.value); setResultadoCotizacion(null); }}
                  className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm">
                  <option value="">Elige…</option>
                  {alimentacionesDisponibles.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              {salidas.length === 0 ? (
                // A1.6: sin salidas reales configuradas → porción terrestre;
                // las fechas SÍ las escribe el usuario, y el servidor las
                // vuelve a validar contra la ventana de viaje del paquete.
                <>
                  <div className="w-40 min-w-0">
                    <label htmlFor={`${idBase}-fecha-ida`} className="mb-1 block text-xs font-medium text-gray-600">Entrada</label>
                    <DateInput aria-label="Entrada" id={`${idBase}-fecha-ida`} type="date" value={fechaIdaBernalo}
                      onValueChange={(dateValue) => { setFechaIdaBernalo(dateValue); setResultadoCotizacion(null); }}
                      className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm" />
                  </div>
                  <div className="w-40 min-w-0">
                    <label htmlFor={`${idBase}-fecha-regreso`} className="mb-1 block text-xs font-medium text-gray-600">Salida</label>
                    <DateInput aria-label="Salida" id={`${idBase}-fecha-regreso`} type="date" value={fechaRegresoBernalo}
                      onValueChange={(dateValue) => { setFechaRegresoBernalo(dateValue); setResultadoCotizacion(null); }}
                      className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm" />
                  </div>
                </>
              ) : salidas.length === 1 ? (
                // A1.2: una sola salida real — se autoselecciona; solo se
                // muestra como información (fechas AUTORITATIVAS de esa
                // salida, nunca editables aquí).
                <div>
                  <span className="mb-1 block text-xs font-medium text-gray-600">Salida</span>
                  <p className="rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-sm text-gray-700">
                    {salidas[0].etiqueta ? `${salidas[0].etiqueta} · ` : ""}{fmtFecha(salidas[0].fechaIda)} → {fmtFecha(salidas[0].fechaRegreso)}
                  </p>
                </div>
              ) : null}
            </div>
            {salidas.length > 1 && (
              // A1.3: varias salidas reales — la UI EXIGE una elección
              // explícita, nunca "toma la primera" en silencio.
              <div>
                <p className="mb-1 text-xs font-medium text-gray-600">Elige tu salida</p>
                <div className="flex flex-wrap gap-2">
                  {salidas.map((s) => {
                    const key = `${s.tipo}:${s.id}`;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => { setSalidaElegidaKey(key); setResultadoCotizacion(null); }}
                        className="rounded-lg border px-3 py-2 text-left text-sm transition-colors"
                        style={salidaElegidaKeyEfectiva === key
                          ? { borderColor: "var(--brand-accent)", backgroundColor: "rgba(38,187,217,0.08)" }
                          : { borderColor: "#e5e7eb", backgroundColor: "white" }}
                      >
                        <span className="block font-medium text-gray-800">{s.etiqueta || (s.tipo === "bloqueo" ? "Bloqueo" : "Empaquetado")}</span>
                        <span className="block text-xs text-gray-500">{fmtFecha(s.fechaIda)} → {fmtFecha(s.fechaRegreso)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">Menores por habitación</span>
            </div>
            {edadesNota && <p className="mb-1 text-[11px] font-medium text-gray-500">{edadesNota}</p>}
            <div className="space-y-2">
              {habitacionesUI.map((h, idx) => {
                const edadesHab = edadesPorHabitacion[h.id] ?? [];
                const erroresHab = erroresPorHabitacion.get(h.id) ?? [];
                return (
                  <div key={h.id} className="rounded-lg border border-gray-200 p-2">
                    <div className="text-xs font-medium text-gray-700">
                      {ACOM_ROOM_LABEL[h.acom]} #{idx + 1}
                    </div>
                    <div className="mt-1 flex flex-wrap items-end gap-3">
                      <div>
                        <label htmlFor={`${idBase}-${h.id}-cant`} className="mb-1 block text-xs font-medium text-gray-600">
                          Cantidad de menores
                        </label>
                        <input
                          id={`${idBase}-${h.id}-cant`}
                          type="number" inputMode="numeric" min={0} max={MAX_MENORES_POR_CONSULTA}
                          value={edadesHab.length}
                          onChange={(e) => cambiarCantidadMenoresHab(h.id, Number(e.target.value))}
                          className={inputCls}
                        />
                      </div>
                      {edadesHab.map((v, i) => {
                        const err = parseEdadMenor(v).error;
                        const mostrarError = v.trim() !== "" && err;
                        return (
                          <div key={i}>
                            <label htmlFor={`${idBase}-${h.id}-edad-${i}`} className="mb-1 block text-xs font-medium text-gray-600">
                              Edad del menor {i + 1}
                            </label>
                            <input
                              id={`${idBase}-${h.id}-edad-${i}`}
                              type="number" inputMode="numeric" min={0} max={EDAD_MENOR_MAX}
                              value={v}
                              onChange={(e) => cambiarEdadHab(h.id, i, e.target.value)}
                              className={`${inputEdadCls} ${mostrarError ? "border-red-400" : "border-gray-300"}`}
                              aria-invalid={mostrarError ? true : undefined}
                            />
                            {mostrarError && <p className="mt-0.5 text-[10px] text-red-600">{err}</p>}
                          </div>
                        );
                      })}
                    </div>
                    {erroresHab.length > 0 && (
                      <p className="mt-1 text-[11px] text-red-600">{erroresHab.join(" ")}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : (
        muestraMenores && (
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor={`${idBase}-cant`} className="text-xs font-semibold uppercase tracking-wide text-gray-400">Menores</label>
            </div>
            {edadesNota && <p className="mb-1 text-[11px] font-medium text-gray-500">{edadesNota}</p>}
            <div>
              <label htmlFor={`${idBase}-cant`} className="mb-1 block text-xs font-medium text-gray-600">Cantidad de menores</label>
              <input id={`${idBase}-cant`} type="number" inputMode="numeric" min={0} max={MAX_MENORES_POR_CONSULTA}
                value={cantidadMenores} disabled={!hayHab}
                onChange={(e) => setCantidadMenores(Number(e.target.value))} className={inputCls} />
            </div>
            {edadesTxt.length > 0 && (
              <div className="mt-3 grid grid-cols-1 gap-2 min-[340px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
                {edadesTxt.map((v, i) => {
                  const err = edadesParsed[i]?.error;
                  const mostrarError = v.trim() !== "" && err;
                  const tarifa = !mostrarError && tarifasPorMenor ? tarifasPorMenor[i] : undefined;
                  return (
                    <div key={i} className="min-w-0 rounded-lg border border-gray-200 bg-gray-50 p-2">
                      <label htmlFor={`${idBase}-edad-${i}`} className="mb-1 block break-words text-xs font-medium text-gray-600">Edad menor {i + 1}</label>
                      <input
                        id={`${idBase}-edad-${i}`}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={EDAD_MENOR_MAX}
                        value={v}
                        onChange={(e) => setEdadAt(i, e.target.value)}
                        className={`${inputEdadMenorCls} ${mostrarError ? "border-red-400" : "border-gray-300"}`}
                        aria-invalid={mostrarError ? true : undefined}
                        aria-describedby={!mostrarError && tarifasPorMenor ? `${idBase}-tarifa-${i}` : undefined}
                      />
                      {mostrarError && <p className="mt-1 break-words text-[10px] text-red-600">{err}</p>}
                      {!mostrarError && tarifasPorMenor && (tarifa
                        ? (
                          <p id={`${idBase}-tarifa-${i}`} className="mt-1 break-words border-t border-gray-200 pt-1">
                            <span className="block text-[10px] font-medium uppercase tracking-wide text-gray-400">Tarifa menor {i + 1}</span>
                            <span className="block break-words text-sm font-semibold" style={{ color: "var(--brand-primary)" }}>{formatMoneda(tarifa.tarifa, moneda)}</span>
                            {tarifa.menorDeDos && <span className="block text-[10px] text-gray-500">menor de 2 años</span>}
                          </p>
                        )
                        : <p id={`${idBase}-tarifa-${i}`} className="mt-1 break-words text-[10px] text-amber-600">Sin tarifa para esta edad</p>)}
                    </div>
                  );
                })}
              </div>
            )}
            {errorTarifaMenores && <p className="mt-1 text-[11px] text-red-600">{errorTarifaMenores}</p>}
            {cantidadMenores > 0 && edadesValidas === false && edadesFaltantes > 0 && (
              <p className="mt-1 text-[11px] text-amber-600">Falta la edad de {edadesFaltantes} menor(es).</p>
            )}
            {clasifError && <p className="mt-1 text-[11px] text-red-600">{clasifError}</p>}
            {cantidadMenores > 0 && !clasifError && edadesValidas && (
              <p className="mt-1 text-[11px] text-gray-400">
                {[infantes > 0 ? `${infantes} infante(s)` : null, ninosTotal > 0 ? `${ninosTotal} niño(s)` : null].filter(Boolean).join(" · ") || "Todas las edades corresponden a adulto."}
              </p>
            )}
          </div>
        )
      )}

      {!esBernalo && errores.length > 0 && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{errores.join(" ")}</p>
      )}

      {servicios && (
        <DesgloseServicios hotelNombre={servicios.hotelNombre} precioHotel={ajusteInfante !== 0 && hotelServicios.precio != null ? precioFinal : hotelServicios.precio} moneda={hotelServicios.moneda}
          evaluacion={evaluacionServicios} onQuitar={servicios.quitar} onReintentar={reintentarServicios} />
      )}

      {esBernalo ? (
        // Fase 3F-4A: cotización dinámica real contra el servidor + "Agregar
        // al carrito" habilitado SOLO tras una cotización exitosa (regla
        // A.1). El TOTAL es la autoridad (regla 18); el promedio por viajero
        // es solo referencia visual, nunca el número que se resalta primero.
        <div className="space-y-2 border-t border-gray-100 pt-3">
          {resultadoCotizacion?.ok && (
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs text-gray-400">
                  Total solicitado{resultadoCotizacion.paxTotal > 0 ? ` · ${resultadoCotizacion.paxTotal} pax` : ""}
                </div>
                <div className="text-xl font-bold" style={{ color: "var(--brand-primary)" }}>
                  {formatMoneda(resultadoCotizacion.pvp, resultadoCotizacion.moneda)}
                </div>
                {/* O-2: el total se explica con base de la unidad + cargos propios de menores (+ equivalente por adulto cuando es honesto); sin eso queda el promedio de referencia de siempre. */}
                {!!resultadoCotizacion.menores && payloadBernalo.length > 0 && (
                  <DesgloseUnidad precioVenta={resultadoCotizacion.pvp} moneda={resultadoCotizacion.moneda}
                    ocupacion={payloadBernalo.map((h) => ({ acom: h.acom, adultos: h.adultos }))} menores={resultadoCotizacion.menores}
                    className="mt-1.5 w-full space-y-0.5 rounded-md bg-slate-50 px-2 py-1.5 text-[11px] text-slate-500" />
                )}
                {!(resultadoCotizacion.menores && payloadBernalo.length > 0) && (
                  <div className="text-[11px] text-gray-400">
                    ≈ {formatMoneda(resultadoCotizacion.promedioPorViajero, resultadoCotizacion.moneda)} por viajero (referencia)
                  </div>
                )}
              </div>
            </div>
          )}
          {resultadoCotizacion && !resultadoCotizacion.ok && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{resultadoCotizacion.mensaje}</p>
          )}
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={cotizarBernalo} disabled={!bernaloListoParaCotizar || validando}
              className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-semibold text-gray-700 disabled:opacity-40">
              {validando ? "Cotizando…" : resultadoCotizacion?.ok ? "Recotizar" : "Cotizar"}
            </button>
            {onAgregarBernalo && (
              <button type="button" onClick={agregarBernaloClick} disabled={!resultadoCotizacion?.ok || !evaluacionServicios.listo}
                className="rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
                style={{ backgroundColor: "var(--brand-primary)" }}>
                {etiquetaAgregarConjunto(evaluacionServicios.servicios.length)}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between border-t border-gray-100 pt-3">
          <div>
            <div className="text-xs text-gray-400">{evaluacionServicios.servicios.length ? "Hotel" : "Total estimado"}{pax > 0 ? ` · ${pax} pax` : ""}</div>
            <div className="text-xl font-bold" style={{ color: "var(--brand-primary)" }}>{formatMoneda(precioFinal, moneda)}</div>
          </div>
          <button type="button" onClick={agregar} disabled={!puede || !evaluacionServicios.listo}
            className="rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            style={{ backgroundColor: "var(--brand-primary)" }}>
            {etiquetaAgregarConjunto(evaluacionServicios.servicios.length, btnLabel)}
          </button>
        </div>
      )}
      {nota && <p className="text-[11px] text-gray-400">{nota}</p>}
    </>
  );
}

// Motor por fechas (porción/dinámico): el usuario elige las fechas reales y se
// liquida la tarifa noche por noche (cotizarPorFechas, service-role, solo PVP).
function SelectorPorFechas({
  opcion, hotel, ventana, fechasIniciales, planesInfo, cap, onAgregar, servicios,
}: {
  opcion: Opcion; hotel: HotelCard; ventana: { min: string | null; max: string | null }; planesInfo: PlanesInfo;
  /** #90: fechas elegidas en la tarjeta; se conservan y se cotizan solas con la regla vigente. */
  fechasIniciales?: { ida: string; regreso: string };
  cap: { paxMin: number | null; paxMax: number | null; acom: AcomConfig[] };
  onAgregar: (item: Omit<HotelCartItemPersona, "id">, servicios: TourSinVinculo[]) => void;
  servicios?: ServiciosTarjeta;
}) {
  // No se permite check-in en el pasado: el mínimo es HOY (o el inicio del rango
  // del paquete si es posterior). Si el paquete empieza antes de hoy, arranca hoy.
  const hoy = new Date().toISOString().slice(0, 10);
  const minIda = ventana.min && ventana.min > hoy ? ventana.min : hoy;
  const base = opcion.fechaIda ?? ventana.min ?? hoy;
  const idaInicial = fechasIniciales?.ida ?? (base < minIda ? minIda : base);
  const [fIda, setFIda] = useState(idaInicial);
  const [fReg, setFReg] = useState(fechasIniciales?.regreso ?? "");
  const [combos, setCombos] = useState<ComboCotizado[] | null>(null);
  const [nochesCot, setNochesCot] = useState<number | null>(null);
  // Badge de condición de pago/restricción (migración 164/165) — resuelto por
  // el servidor en `cotizarPorFechas`, a nivel de HOTEL+fechas (no por
  // categoría/régimen — ver limitación de `regimen_restringido` documentada
  // en `condicionHotelFechas`, lib/reservar/liquidacionHotel.ts). Solo
  // informativo: nunca participa en `pvp`/`precio`.
  const [condicion, setCondicion] = useState<CondicionHotelBadgeData>(null);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const [cat, setCat] = useState("");
  const [reg, setReg] = useState("");
  // Sugerencias de fecha cuando la cotización pedida no encontró tarifa —
  // siempre REALES (validadas por el mismo motor, ver
  // lib/reservar/liquidacionHotel.ts), nunca solo derivadas de límites de
  // temporada. `viaSugerencia` habilita el aviso "Tarifa cargada para esas
  // fechas..." solo cuando el resultado vino de pulsar una sugerencia (no de
  // una cotización manual normal). `sugerenciaAplicando` identifica cuál
  // botón está en curso, para su propio estado de carga.
  const [sugerencias, setSugerencias] = useState<SugerenciaFecha[]>([]);
  const [viaSugerencia, setViaSugerencia] = useState(false);
  const [sugerenciaAplicando, setSugerenciaAplicando] = useState<string | null>(null);
  // Servicios incluidos con cobro POR GRUPO: no caben en una tabla por
  // persona (su costo depende de cuántos viajen). Se nombran para avisar que
  // el precio mostrado no es el final — nunca se muestran como si fueran
  // gratis para cobrarlos después (decisión del dueño, revisión PR #294).
  const [serviciosGrupo, setServiciosGrupo] = useState<string[]>([]);
  // #90: regla EBB / Long Stay que usó esta cotización por fechas (null = sin descuento). Solo aquí, nunca junto al precio base de la vitrina.
  const [descuentoHotel, setDescuentoHotel] = useState<{ etiqueta: string } | null>(null);

  function cotizar(overrideIda?: string, overrideRegreso?: string, desdeSugerencia = false) {
    setErr("");
    const idaUsada = overrideIda ?? fIda;
    const regresoUsada = overrideRegreso ?? fReg;
    if (!idaUsada || !regresoUsada) { setErr("Indica fecha de ida y de regreso."); return; }
    start(async () => {
      const r = await cotizarPorFechas({ paqueteId: opcion.paqueteId, hotelId: hotel.hotelId, fechaIda: idaUsada, fechaRegreso: regresoUsada });
      if (r.ok) {
        setCombos(r.combos); setNochesCot(r.noches); setCondicion(r.condicion ?? null);
        setCat(r.combos[0]?.categoria ?? ""); setReg(r.combos[0]?.regimen ?? "");
        setSugerencias([]); setViaSugerencia(desdeSugerencia);
        setServiciosGrupo(r.serviciosGrupoPendientes ?? []);
        setDescuentoHotel(r.descuentoHotel ?? null);
      } else {
        setCombos(null); setCondicion(null); setErr(r.error); setSugerencias(r.sugerencias); setViaSugerencia(false);
        setServiciosGrupo([]); setDescuentoHotel(null);
      }
      setSugerenciaAplicando(null);
    });
  }

  // #90: con fechas traídas de la tarjeta, cotiza al abrir (mismo cálculo que el botón Cotizar).
  useEffect(() => {
    if (fechasIniciales) queueMicrotask(() => cotizar(fechasIniciales.ida, fechasIniciales.regreso));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montar
  }, []);

  // Pulsar una sugerencia: completa ida/regreso, conserva hotel (nada más
  // cambia de contexto — habitaciones/edades todavía no se han elegido en
  // este punto del flujo) y vuelve a cotizar. Nunca agrega nada al carrito.
  function aplicarSugerencia(s: SugerenciaFecha) {
    setFIda(s.fechaIda);
    setFReg(s.fechaRegreso);
    setSugerenciaAplicando(s.fechaIda);
    cotizar(s.fechaIda, s.fechaRegreso, true);
  }

  const cats = combos ? [...new Set(combos.map((c) => c.categoria))] : [];
  const catEff = cats.includes(cat) ? cat : (cats[0] ?? "");
  const regs = combos ? [...new Set(combos.filter((c) => c.categoria === catEff).map((c) => c.regimen))] : [];
  const regEff = regs.includes(reg) ? reg : (regs[0] ?? "");
  const pvp = combos?.find((c) => c.categoria === catEff && c.regimen === regEff)?.precios ?? {};
  const comboCot = combos?.find((c) => c.categoria === catEff && c.regimen === regEff);
  const pvpMenor2Cot = comboCot?.preciosMenor2 ?? {};
  const pvpInfanteSinFijoCot = { mayor2: comboCot?.preciosSinFijo?.["infante"] ?? null, menor2: comboCot?.preciosMenor2SinFijo?.["infante"] ?? null };

  const selCls = "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm";
  const dateCls = "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm";

  const agregarItem = (habitaciones: Record<string, number>, ninos: number, ninos2: number, infantes: number, pax: number, precio: number, edadesMenores: number[], serviciosConjunto: TourSinVinculo[]) =>
    onAgregar({
      tipo: "hotel",
      modulo: opcion.modulo, paqueteId: opcion.paqueteId, hotelId: hotel.hotelId, bloqueoId: null,
      hotelNombre: hotel.hotelNombre, destino: hotel.destino, fotoUrl: hotel.foto,
      categoria: catEff, regimen: regEff,
      fechaIda: fIda, fechaRegreso: fReg, noches: nochesCot ?? calcNoches(fIda, fReg),
      habitaciones, ninos, ninos2, infantes, pax, precio, edadesMenores, condicion,
      // Misma moneda con la que el editor mostró `precio` (null = COP, como la tarjeta).
      moneda: hotel.moneda ?? "COP",
    }, serviciosConjunto);

  return (
    <div className="space-y-4 rounded-xl border border-gray-200 p-4">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Elige tus fechas</p>
        <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
          <div className="min-w-0 sm:w-44">
            <label className="mb-1 block text-xs font-medium text-gray-600">Ida</label>
            <DateInput aria-label="Ida" type="date" value={fIda} min={minIda} max={ventana.max ?? undefined}
              onValueChange={(dateValue) => {
                const nueva = dateValue;
                setFIda(nueva);
                // Sin auto-relleno de regreso: si deja de ser posterior a la
                // nueva ida, se limpia (el usuario elige la fecha real).
                if (nueva && fReg && fReg <= nueva) setFReg("");
                setCombos(null); setCondicion(null); setSugerencias([]); setViaSugerencia(false);
              }}
              className={dateCls} />
          </div>
          <div className="min-w-0 sm:w-44">
            <label className="mb-1 block text-xs font-medium text-gray-600">Regreso</label>
            <DateInput aria-label="Regreso" type="date" value={fReg} min={fIda || minIda} max={ventana.max ?? undefined}
              onValueChange={(dateValue) => { setFReg(dateValue); setCombos(null); setCondicion(null); setSugerencias([]); setViaSugerencia(false); }}
              className={dateCls} />
          </div>
          <button type="button" onClick={() => cotizar()} disabled={pending || !fIda || !fReg}
            className="col-span-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" style={{ backgroundColor: "var(--brand-accent)" }}>
            {pending && !sugerenciaAplicando ? "Cotizando…" : "Cotizar"}
          </button>
        </div>
        {(ventana.min || ventana.max) && (
          <p className="mt-1 text-[11px] text-gray-400">Rango del paquete: {ventana.min ?? "—"} → {ventana.max ?? "—"}</p>
        )}
        {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
        {/* Entrega 5: el combo elegido trae su etiqueta si la precedencia decidió distinto por acomodación. */}
        {combos && (comboCot && "descuentoHotel" in comboCot ? comboCot.descuentoHotel : descuentoHotel) && <div className="mt-2"><EtiquetaDescuentoHotel descuento={comboCot && "descuentoHotel" in comboCot ? comboCot.descuentoHotel : descuentoHotel} /></div>}
        {combos && comboCot?.promocionHotel && <div className="mt-2" data-testid="promocion-del-combo"><EtiquetaPromocionHotel promocion={comboCot.promocionHotel} /></div>}
        {serviciosGrupo.length > 0 && (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">
            Este plan incluye {serviciosGrupo.join(", ")} con tarifa por grupo: su valor depende del
            número de viajeros, así que <strong>el precio de la tabla no es el total final</strong> —
            se calcula completo al elegir la composición.
          </p>
        )}
        {!!sugerencias.length && (
          <div className="mt-2">
            <p className="text-xs font-medium text-gray-500">Fechas con tarifa para este hotel</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {sugerencias.map((s) => (
                <button
                  key={s.fechaIda}
                  type="button"
                  onClick={() => aplicarSugerencia(s)}
                  disabled={pending}
                  className="rounded-full border border-gray-300 bg-transparent px-3 py-1 text-xs font-medium text-gray-600 transition-colors hover:border-[var(--brand-accent)] hover:text-[var(--brand-accent)] disabled:opacity-50"
                >
                  {pending && sugerenciaAplicando === s.fechaIda ? "Cotizando…" : s.etiqueta}
                </button>
              ))}
            </div>
          </div>
        )}
        {viaSugerencia && combos && combos.length > 0 && (
          <p className="mt-2 text-xs font-medium" style={{ color: "var(--brand-success)" }}>Tarifa cargada para esas fechas. Cupo sujeto a confirmación.</p>
        )}
      </div>

      {combos && combos.length > 0 && (
        <>
          <div className="flex flex-wrap gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">Categoría</label>
              <select value={catEff} onChange={(e) => setCat(e.target.value)} className={selCls}>
                {cats.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">Alimentación</label>
              <select value={regEff} onChange={(e) => setReg(e.target.value)} className={selCls}>
                {regs.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              {regEff && (
                <div className="mt-1">
                  <RegimenInfo codigo={regEff} info={planesInfo[regEff.trim().toUpperCase()]} variant="link" className="text-xs" />
                </div>
              )}
            </div>
            {nochesCot != null && <div className="self-end pb-2 text-xs text-gray-400">{nochesCot} noche(s)</div>}
          </div>
          <TextoCategoriaHotel hotelId={hotel.hotelId} categoria={catEff} />
          <div className="mt-1"><CondicionHotelBadges condicion={condicion} /></div>
          <EditorPax pvp={pvp} pvpMenor2={pvpMenor2Cot} pvpInfanteSinFijo={pvpInfanteSinFijoCot} acomConfig={cap.acom} paxMin={cap.paxMin} paxMax={cap.paxMax} moneda={hotel.moneda} edadesNota={textoEdadesHotel(hotel)} edadInfanteMax={hotel.infMax} edadNinoMax={hotel.ninoMax} onAgregar={agregarItem}
            servicios={servicios ? {
              ...servicios, paqueteId: opcion.paqueteId, hotelNombre: hotel.hotelNombre,
              // Porción: las fechas son las COTIZADAS (si cambian, `combos`
              // se limpia y este editor se desmonta hasta recotizar).
              fechaIda: fIda, fechaRegreso: fReg,
              firma: JSON.stringify([opcion.key, catEff, regEff, nochesCot]),
            } : undefined} />
        </>
      )}
    </div>
  );
}
