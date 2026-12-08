"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Star, Plane, Bus, Search, X, UtensilsCrossed, BedDouble, Tag } from "lucide-react";
import { formatMoneda } from "@/lib/utils";
import { ImagenCatalogo } from "@/components/ImagenCatalogo";
import { VistaBooking } from "./VistaBooking";
import type { TextosCategoriaPorHotel } from "@/lib/tarifario/textosCategoria";
import { PorDinamicos, type EvaluarSeleccionFn } from "./PorDinamicos";
import type { DinamicoPublico } from "@/lib/paqueteDinamico/publico";
import { RegimenInfo, type PlanesInfo } from "./RegimenInfo";
import { BriefFlyerButton } from "./BriefFlyerButton";
import { EtiquetaDescuentoHotel } from "@/components/cotizacion/EtiquetaDescuentoHotel";
import { EtiquetaPromocionHotel } from "@/components/cotizacion/EtiquetaPromocionHotel";
import { entradaSalida, useCotizacionesHoteles } from "./cotizacionSalidaModal";
import { BuscadorBooking, type EstadoBusquedaPorcion } from "./BuscadorBooking";
import { TablaResultadosBusqueda } from "./TablaResultadosBusqueda";
import type { SugerenciaFecha } from "@/lib/reservar/liquidacionHotel";
import { destinosPorcionPublica } from "@/lib/tarifario/destinosPorcion";
import type { ProcedenciaTemporadaJSON } from "@/lib/tarifario/procedenciaTarifario";
import { ResponsiveTableShell } from "@/components/ui/ResponsiveTableShell";

import { textoEdadesHotel, type AcomConfig } from "@/lib/acomodaciones";
import { obtenerDetalleSalida, obtenerDetallePaquete, obtenerDetalleServicios } from "./detalle-actions";
import { conCacheDetalle, claveDetalleSalida, claveDetallePaquete, type EstadoDetalle } from "@/lib/tarifario/detalleCliente";
import { claveDetalleEmpaquetado } from "@/lib/tarifario/detalleCliente";
import {
  conCacheValor, claveModuloDiferido, claveProgramasDiferido, claveDinamicosDiferido, expiracionDeModuloDiferido,
  type ResultadoValor,
} from "@/lib/tarifario/detalleCliente";
import { obtenerModuloTarifarioDiferido, obtenerProgramasDiferido, obtenerDinamicosDiferido } from "./cargaDiferidaActions";
import type { FilaResumen, DatosResumenTarifario } from "@/lib/tarifario/resumen";
import { instantesDeFila, podarFilaPorAcom } from "@/lib/tarifario/resumenCliente";
import type { DescripcionPaqueteRaw } from "@/lib/tarifario/descripcionPaquete";
import type { HotelBernaloDescubierto } from "@/lib/tarifario/datosBernalo";
import type { HotelBajoSolicitud } from "@/lib/tarifario/datosSolicitud";
import { destinosParaFiltro } from "@/lib/programas/destinoFijo";

export type CapHotel = Record<number, { paxMin: number | null; paxMax: number | null; acom: AcomConfig[] }>;

export type ProgramaResumen = {
  id: number;
  nombre: string;
  subtitulo: string | null;
  dias: number | null;
  noches: number | null;
  moneda: string;
  desde_pvp: number | null;
  tipo_transporte: "ninguno" | "aereo" | "terrestre";
  portada_url: string | null;
  ciudades: string[];
  /** Destino fijo comercial (migración 213). El filtro público usa SOLO este campo, nunca `ciudades`. */
  destino: { id: number; nombre: string; es_provisional?: boolean | null } | null;
};

export type FilaTarifario = {
  modulo: "bloqueo" | "porcion_terrestre" | "servicios" | "dinamico";
  bloqueo_label: string | null;
  bloqueo_id?: number | null;
  empaquetado_id?: number | null;
  salida_id?: number | null;
  paquete_id?: number;
  hotel_id?: number | null;
  fecha_ida: string | null;
  fecha_regreso: string | null;
  noches: number | null;
  destino_nombre: string | null;
  paquete_nombre: string | null;
  hotel_nombre: string | null;
  servicio_id?: number | null;
  servicio_nombre?: string | null;
  tipo_tarifa?: string | null;
  pax_desde?: number | null;
  pax_hasta?: number | null;
  categoria: string | null;
  regimen: string | null;
  acomodacion: string | null;
  precio_pvp: number;
  // Migración 226: precio de un MENOR DE 2 AÑOS (fee de infante del vuelo + servicios
  // con su precio de infante + hotel de su clase). NULL en habitaciones adultas.
  precio_pvp_menor2?: number | null;
  // Migración 254: precio NORMAL del infante cuando el PVP fijo del paquete lo reemplazó (por ruta). NULL = el fijo no se aplicó.
  precio_pvp_sin_fijo?: number | null;
  precio_pvp_menor2_sin_fijo?: number | null;
  descripcion?: string | null;
  recargo_individual?: number | null;
  moneda?: string | null;
  /** #43/#60 entrega 6 (302): entrada de la estadía que justifica el «desde» de una porción con grupos. */
  desde_entrada?: string | null;
  /** #1 (identidad de vigencia): procedencia exacta de ESTE precio — ver lib/tarifario/vigencia.ts. Nunca se muestra; solo la lee la verificación de vigencia. */
  procedencia_temporadas?: ProcedenciaTemporadaJSON[] | null;
};

const MODULOS: { key: FilaTarifario["modulo"]; label: string }[] = [
  { key: "bloqueo", label: "Paquetes" },
  { key: "dinamico", label: "Salidas dinámicas" },
  { key: "porcion_terrestre", label: "Porción terrestre" },
  { key: "servicios", label: "Servicios" },
];

const COLS: [string, string][] = [
  ["sencilla", "Sencilla"],
  ["doble", "Doble"],
  ["triple", "Triple"],
  ["multiple", "Múltiple"],
  ["nino", "Chd1"],
  ["nino2", "Chd2"],
  ["infante", "Infante (menor de 2 años)"],
];

function fmtFecha(s: string | null): string {
  if (!s) return "";
  const [y, m, d] = s.split("-");
  return `${d}/${m}/${y.slice(2)}`;
}

type Pivotada = {
  hotel: string;
  categoria: string;
  regimen: string;
  precios: Record<string, number>;
  // Precio del menor de 2 años por clase de hotel (migración 226).
  preciosMenor2?: Record<string, number>;
  paquete_id?: number;
  hotel_id?: number | null;
  bloqueo_id?: number | null;
  empaquetado_id?: number | null;
  salida_id?: number | null;
  modulo: FilaTarifario["modulo"];
  destino?: string | null;
  noches?: number | null;
  moneda?: string | null;
};

function pivotar(filas: FilaTarifario[]): Pivotada[] {
  const map = new Map<string, Pivotada>();
  for (const f of filas) {
    const hotel = f.hotel_nombre ?? "—";
    const categoria = f.categoria ?? "—";
    const regimen = f.regimen ?? "—";
    const key = `${hotel}|||${categoria}|||${regimen}`;
    let row = map.get(key);
    if (!row) {
      row = {
        hotel, categoria, regimen, precios: {},
        paquete_id: f.paquete_id, hotel_id: f.hotel_id, bloqueo_id: f.bloqueo_id, empaquetado_id: f.empaquetado_id, salida_id: f.salida_id, modulo: f.modulo,
        destino: f.destino_nombre, noches: f.noches, moneda: f.moneda ?? "COP",
      };
      map.set(key, row);
    }
    if (f.acomodacion) {
      row.precios[f.acomodacion] = f.precio_pvp;
      if (f.precio_pvp_menor2 != null) (row.preciosMenor2 ??= {})[f.acomodacion] = f.precio_pvp_menor2;
    }
  }
  return [...map.values()].sort(
    (a, b) => a.hotel.localeCompare(b.hotel) || a.categoria.localeCompare(b.categoria) || a.regimen.localeCompare(b.regimen)
  );
}

// #90: precio de una fila de Vista tabla calculado con el motor de la tarjeta (promoción vigente HOY para ESA salida). Mientras no sea "ok" no se muestra ninguna tarifa base.
type FilaVivo =
  | { estado: "ok"; precios: Record<string, number>; preciosMenor2: Record<string, number>; descuento: { etiqueta: string } | null; promocion?: { etiqueta: string } | null }
  | { estado: "cargando" }
  | { estado: "error"; mensaje: string; reintentar: () => void }
  | { estado: "sin" };

type ModuloKey = FilaTarifario["modulo"] | "programas";

type InfoHotel = Record<number, { estrellas: number | null; clasificacion: string | null; descripcion: string | null; ubicacion: string | null; zona?: string | null; ninoMin?: number | null; ninoMax?: number | null; infMin?: number | null; infMax?: number | null; infanteCargo?: boolean; infanteNota?: string | null; ninoNota?: string | null; adultsOnly?: boolean; petFriendly?: boolean; petCargo?: boolean; petCostoDesc?: string | null; petNota?: string | null }>;

// Texto de rango de edad de niño/infante (helper centralizado en lib).
// Tolera `info` undefined (hoteles sin config) devolviendo null.
const rangoEdades = (info?: Parameters<typeof textoEdadesHotel>[0]): string | null =>
  info ? textoEdadesHotel(info) : null;

// Notas especiales de niño/infante (ej. "comparte cama con los padres", cargo
// obligatorio de alimentación) — informativo, el valor exacto se ve al reservar.
// La tarifa/nota de infante vive en la tarifa neta (como niño 1/niño 2); si el
// hotel puso una nota ahí, esa ya suele explicar el cargo (ej. "solo paga
// seguro hotelero"), así que el aviso genérico solo se agrega si no hay nota.
function notasNinoInfante(info?: InfoHotel[number]): string | null {
  if (!info) return null;
  const partes: string[] = [];
  if (info.infanteNota?.trim()) partes.push(info.infanteNota.trim());
  else if (info.infanteCargo) partes.push("Infantes: aplica cargo adicional, se confirma al reservar.");
  if (info.ninoNota?.trim()) partes.push(info.ninoNota.trim());
  if (info.petFriendly) partes.push(`Acepta mascotas${info.petCargo ? " (aplica cargo adicional, se confirma al reservar)" : " (sin costo)"}${info.petCostoDesc ? ` — ${info.petCostoDesc}` : ""}.`);
  if (info.petNota?.trim()) partes.push(info.petNota.trim());
  return partes.length ? partes.join(" ") : null;
}

// Estrellas (★) o clasificación (Boutique/Luxury…) al lado del nombre del hotel.
function CategoriaInline({ info }: { info?: { estrellas: number | null; clasificacion: string | null } }) {
  if (!info) return null;
  if (info.estrellas && info.estrellas > 0)
    return (
      <span className="ml-1 inline-flex align-middle text-amber-400" title={`${info.estrellas} estrellas`}>
        {Array.from({ length: info.estrellas }).map((_, i) => <Star key={i} size={12} fill="currentColor" strokeWidth={0} />)}
      </span>
    );
  if (info.clasificacion?.trim())
    return <span className="ml-1 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gray-500">{info.clasificacion}</span>;
  return null;
}

// Aviso "Adults Only" — hotel que no acepta niños ni infantes.
function AdultsOnlyBadge({ info }: { info?: { adultsOnly?: boolean } }) {
  if (!info?.adultsOnly) return null;
  return (
    <span className="ml-1 rounded-full bg-gray-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white" title="Este hotel no acepta niños ni infantes">
      Adults Only
    </span>
  );
}

// Aviso "Pet friendly" — hotel que acepta mascotas.
function PetFriendlyBadge({ info }: { info?: { petFriendly?: boolean } }) {
  if (!info?.petFriendly) return null;
  return (
    <span className="ml-1 rounded-full bg-[var(--brand-success)]/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--brand-success)]" title="Este hotel acepta mascotas">
      Pet friendly
    </span>
  );
}

// Acomodaciones para el filtro (mismas claves que COLS).
const ACOM_OPCIONES = COLS;

// Estructura mínima que necesitan los filtros de texto/categoría/régimen —
// tanto `FilaResumen` (carga inicial) como `FilaTarifario` (detalle bajo
// demanda) la cumplen, así que `coincideFiltro` sirve para las dos sin
// duplicar la función.
type FilaFiltrableTexto = {
  hotel_nombre: string | null;
  paquete_nombre: string | null;
  servicio_nombre?: string | null;
  categoria: string | null;
  regimen: string | null;
};

function coincideFiltro(f: FilaFiltrableTexto, q: string, fCat: string, fReg: string): boolean {
  if (q) {
    const hay = `${f.hotel_nombre ?? ""} ${f.paquete_nombre ?? ""} ${f.servicio_nombre ?? ""}`.toLowerCase();
    if (!hay.includes(q.toLowerCase())) return false;
  }
  if (fCat && (f.categoria ?? "") !== fCat) return false;
  if (fReg && (f.regimen ?? "") !== fReg) return false;
  return true;
}

const MSG_ERROR_DETALLE_TABLA = "No fue posible cargar el detalle en este momento. Intenta nuevamente en unos segundos.";

/**
 * Detalle bajo demanda (Tier 2) para Vista tabla: `filas` (prop de
 * `TarifarioPublic`, viene del resumen — sin niño/niño2/infante/escalas) solo
 * alcanza para las listas de salidas/paquetes; la tabla pivotada de cada uno
 * necesita la matriz completa. `clave` identifica QUÉ detalle corresponde
 * (null = nada seleccionado todavía); cambia el detalle cuando cambia la
 * clave, dedupe/cachea con `conCacheDetalle` (mismo módulo que usa
 * VistaBooking.tsx para "Ver opciones"), y descarta una respuesta que ya no
 * corresponde a la clave vigente (misma guarda contra carreras).
 */
// ⚠️ Estado asincrónico (revisión posterior, defecto "react-hooks/set-state-
// in-effect" — la ronda anterior toleraba este aviso porque eliminarlo con
// el patrón oficial de React ["ajustar estado durante el render" con una
// ref] introducía un error PEOR, `react-hooks/refs`. Esta ronda lo corrige
// de verdad con un enfoque distinto, sin suprimir la regla): en vez de un
// `setEstado({estado:"cargando"})` síncrono dentro del efecto (un side
// effect que no sincroniza con nada externo — exactamente el antipatrón que
// señala la regla), el resultado se guarda ASOCIADO a la "solicitud" que lo
// produjo (`clave` + `intento`, la combinación exacta que identifica ESE
// pedido concreto — dos reintentos de la misma clave son solicitudes
// distintas). "Cargando" se DERIVA en cada render: si la solicitud vigente
// (`clave` + `intento` actuales) no coincide con la solicitud del último
// resultado guardado, todavía no hay nada que mostrar → cargando. El único
// `setState` real queda donde pertenece: dentro de los callbacks async
// (`.then()`/`.catch()`), disparados por un evento externo genuino (la
// respuesta del servidor) — eso nunca dispara la regla.
type ResultadoPorSolicitud<T> = { solicitud: string; estado: EstadoDetalle<T> };

function useDetalleTabla(
  clave: string | null,
  cargar: () => Promise<{ ok: true; filas: FilaTarifario[] } | { ok: false; error: string }>
): [EstadoDetalle<FilaTarifario> | null, () => void] {
  // `intento` fuerza un reintento manual aunque la clave no haya cambiado —
  // `conCacheDetalle` nunca cachea un fallo (se puede reintentar de verdad),
  // pero el efecto solo vuelve a correr si alguna de sus dependencias cambia.
  const [intento, setIntento] = useState(0);
  const [resultado, setResultado] = useState<ResultadoPorSolicitud<FilaTarifario> | null>(null);
  const solicitudRef = useRef<string | null>(null);
  const solicitudActual = clave ? `${clave}#${intento}` : null;

  useEffect(() => {
    if (!clave) {
      solicitudRef.current = null;
      return;
    }
    const solicitud = `${clave}#${intento}`;
    solicitudRef.current = solicitud;
    conCacheDetalle(clave, cargar)
      .then((r) => {
        if (solicitudRef.current !== solicitud) return; // otra clave/reintento se disparó mientras tanto
        setResultado({ solicitud, estado: r.ok ? { estado: "ok", filas: r.filas } : { estado: "error", mensaje: r.error } });
      })
      .catch(() => {
        if (solicitudRef.current !== solicitud) return;
        setResultado({ solicitud, estado: { estado: "error", mensaje: MSG_ERROR_DETALLE_TABLA } });
      });
    // Solo re-ejecuta cuando cambia la CLAVE (o el contador de reintento
    // manual) — no cuando `cargar` cambia de identidad entre renders, mismo
    // patrón ya usado en este archivo para `filasConCupo` (ver `PorSalida`).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, intento]);

  if (!solicitudActual) return [null, () => setIntento((n) => n + 1)];
  if (resultado && resultado.solicitud === solicitudActual) return [resultado.estado, () => setIntento((n) => n + 1)];
  return [{ estado: "cargando" }, () => setIntento((n) => n + 1)];
}

function EstadoCargaTabla({ detalle, onReintentar }: { detalle: EstadoDetalle<FilaTarifario> | null; onReintentar: () => void }) {
  if (detalle === null || detalle.estado === "cargando") {
    return <p className="py-8 text-center text-sm text-gray-400">Cargando tarifas…</p>;
  }
  if (detalle.estado === "error") {
    return (
      <div className="py-8 text-center">
        <p className="text-sm text-red-500">{detalle.mensaje}</p>
        <button type="button" onClick={onReintentar} className="mt-2 text-xs font-medium" style={{ color: "var(--brand-accent)" }}>
          Reintentar
        </button>
      </div>
    );
  }
  return null;
}

// ── Carga diferida por pestaña (primera pantalla /tarifario B2C) ──────────
// Mismo patrón EXACTO de `useDetalleTabla` arriba (derivar "cargando" en el
// render en vez de un `setState` síncrono dentro del efecto; el único
// `setState` real vive en el `.then()`/`.catch()` del cierre async), pero
// genérico y disparado por un booleano ("¿ya se pidió esta pestaña en esta
// visita?") en vez de una clave combo-dependiente. `solicitado` nace en
// `false` y se vuelve `true` SOLO cuando el visitante abre esa pestaña (o un
// enlace directo la pide desde el estado inicial) — nunca antes. Una vez en
// `true` se queda así (no hay forma de "despedir" la pestaña), así que
// `conCacheValor` + el Map en memoria de lib/tarifario/detalleCliente.ts
// bastan para "reutilizar la carga al volver a una pestaña durante la misma
// visita": la segunda vez que `solicitado` vuelve a ser relevante (el
// componente no se desmontó, React solo deja de pintar esa rama) el mismo
// resultado ya resuelto sigue en `resultado` sin disparar nada nuevo.
//
// Tercera ronda — `activo` (NUEVO parámetro, "¿esta pestaña es la que el
// visitante está mirando AHORA MISMO?"): a diferencia de `solicitado`, que
// nunca "se despide", `activo` sí entra y sale de `true` en cada cambio de
// pestaña — y es la ÚNICA condición que dispara trabajo SIN que el
// visitante pida nada a propósito:
//   · "Oculta el precio... incluso si la nueva consulta sigue pendiente":
//     mientras `activo`, se programa un temporizador LOCAL (sin red) que
//     expira exactamente en `expiracionDeModuloDiferido(clave)` — al
//     llegar ahí, `setIntento` cambia la "solicitud vigente" y el valor
//     cacheado deja de mostrarse DE INMEDIATO (ver el `if` final: la
//     solicitud ya no coincide), aunque la consulta fresca que se dispara
//     en el mismo instante todavía no haya respondido.
//   · "Al volver a una pestaña o recuperar el foco... comprueba si sus
//     datos siguen vigentes": activarse (false→true) o un evento de foco/
//     visibilidad MIENTRAS está activa solo fuerzan una consulta nueva si
//     el caché YA está vencido (`Date.now() >= expiraEn`) — nunca a ciegas,
//     para no convertir cada clic/alt-tab en una llamada de red.
//   · "Evita las recargas periódicas de pestañas que el visitante ya
//     dejó": NINGÚN temporizador ni listener de foco/visibilidad se
//     programa mientras `activo` es `false` — a diferencia de la ronda
//     anterior (que reprogramaba un `setTimeout` tras CADA resolución, sin
//     mirar si la pestaña seguía siendo la activa), una pestaña abandonada
//     simplemente deja de generar tráfico hasta que el visitante vuelve.
type EstadoCarga<T> = { estado: "cargando" } | { estado: "ok"; valor: T } | { estado: "error"; mensaje: string };
type ResultadoPorSolicitudValor<T> = { solicitud: string; estado: EstadoCarga<T> };

const MSG_ERROR_CARGA_DIFERIDA = "No fue posible cargar esta sección en este momento. Intenta nuevamente en unos segundos.";

function useCargaDiferida<T>(
  solicitado: boolean,
  activo: boolean,
  clave: string,
  cargar: () => Promise<ResultadoValor<T>>
): [EstadoCarga<T> | null, () => void] {
  const [intento, setIntento] = useState(0);
  const [resultado, setResultado] = useState<ResultadoPorSolicitudValor<T> | null>(null);
  // Cuarta ronda — "mantén las demás ofertas visibles mientras responde la
  // actualización": el ÚLTIMO valor resuelto con éxito de ESTA `clave`,
  // SIN importar qué `intento` lo produjo — a diferencia de `resultado`
  // (atado a la solicitud EXACTA, para que un error viejo nunca se muestre
  // bajo una solicitud nueva), esto NUNCA se limpia solo porque empezó un
  // reintento en segundo plano. Solo se actualiza (nunca se limpia a
  // ciegas) cuando una respuesta NUEVA resuelve con éxito; un reintento
  // fallido sí lo descarta (mismo criterio "nunca cachea/conserva un
  // fallo" que ya usa conCacheValor/conCacheDetalle).
  const [ultimoOk, setUltimoOk] = useState<T | null>(null);
  const solicitudRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const solicitudActual = solicitado ? `${clave}#${intento}` : null;
  const reintentar = () => setIntento((n) => n + 1);

  // Dispara la consulta (una vez por `solicitud`) y, mientras `activo`,
  // programa el temporizador local que oculta el valor exactamente cuando
  // el caché lo marque como vencido — NUNCA mientras está inactiva (eso es
  // lo que evita la recarga periódica de una pestaña abandonada).
  useEffect(() => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (!solicitado) { solicitudRef.current = null; return; }
    const solicitud = `${clave}#${intento}`;
    solicitudRef.current = solicitud;
    conCacheValor(clave, cargar)
      .then((r) => {
        if (solicitudRef.current !== solicitud) return; // otra pestaña/reintento ya se disparó mientras tanto
        setResultado({ solicitud, estado: r.ok ? { estado: "ok", valor: r.valor } : { estado: "error", mensaje: r.error } });
        if (r.ok) { setUltimoOk(r.valor); } else { setUltimoOk(null); }
        if (r.ok && activo) {
          const expiraEn = expiracionDeModuloDiferido(clave);
          const espera = expiraEn != null ? Math.max(0, expiraEn - Date.now()) : null;
          if (espera != null) {
            timerRef.current = setTimeout(() => {
              if (solicitudRef.current === solicitud) setIntento((n) => n + 1);
            }, espera);
          }
        }
      })
      .catch(() => {
        if (solicitudRef.current !== solicitud) return;
        setResultado({ solicitud, estado: { estado: "error", mensaje: MSG_ERROR_CARGA_DIFERIDA } });
        setUltimoOk(null);
      });
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    // Solo re-ejecuta cuando cambia `solicitado`/`activo`/`clave`/el
    // contador de reintento (manual o automático por vencimiento) — no
    // cuando `cargar` cambia de identidad entre renders (mismo criterio que
    // `useDetalleTabla`).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solicitado, activo, clave, intento]);

  // "Al volver a una pestaña... comprueba si sus datos siguen vigentes":
  // activarse (false→true) revisa el caché de ESTA clave — si ya venció,
  // fuerza una consulta fresca; si no, no hace nada (ni temporizador ni red:
  // el valor ya en pantalla sigue siendo válido).
  const activoPrevRef = useRef(activo);
  useEffect(() => {
    const volvioActivo = activo && !activoPrevRef.current;
    activoPrevRef.current = activo;
    if (!volvioActivo || !solicitado) return;
    const expiraEn = expiracionDeModuloDiferido(clave);
    if (expiraEn != null && Date.now() >= expiraEn) reintentar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo, solicitado, clave]);

  // "Al recuperar el foco de la ventana... comprueba": mismo criterio que
  // arriba (solo revisa, nunca fuerza si todavía está vigente), pero
  // disparado por el navegador en vez de por un cambio de pestaña interno —
  // SOLO mientras esta sección sigue siendo la activa (nunca para una que
  // el visitante ya dejó).
  useEffect(() => {
    if (!activo || !solicitado) return;
    const revisar = () => {
      if (document.visibilityState !== "visible") return;
      const expiraEn = expiracionDeModuloDiferido(clave);
      if (expiraEn != null && Date.now() >= expiraEn) reintentar();
    };
    window.addEventListener("focus", revisar);
    document.addEventListener("visibilitychange", revisar);
    return () => {
      window.removeEventListener("focus", revisar);
      document.removeEventListener("visibilitychange", revisar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo, solicitado, clave]);

  if (!solicitudActual) return [null, reintentar];
  if (resultado && resultado.solicitud === solicitudActual) return [resultado.estado, reintentar];
  // La solicitud VIGENTE todavía no resolvió — "mantén las demás ofertas
  // visibles mientras responde la actualización": si ESTA clave ya tuvo un
  // valor bueno antes (de cualquier intento anterior), se sigue mostrando
  // tal cual (nunca "cargando") hasta que la respuesta nueva llegue.
  if (ultimoOk != null) return [{ estado: "ok", valor: ultimoOk }, reintentar];
  return [{ estado: "cargando" }, reintentar];
}

// Cada módulo del resumen trae, además de `DatosResumenTarifario`, su propia
// porción de `textosCategoria` (#45/303, decorativo) — calculada en
// cargaDiferidaActions.ts a partir de los `hotelId` de ESE módulo. A nivel
// de módulo (no de componente) para que `useModuloVigente` pueda declararse
// fuera de `TarifarioPublic`, junto al resto de los Hooks reutilizables.
type DatosModuloConTextos = DatosResumenTarifario & { textosCategoria: TextosCategoriaPorHotel };

// ── Vencimiento efectivo POR FILA/OFERTA (cuarta ronda) ────────────────────
// "Al vencer un precio, retira de inmediato esa oferta o acomodación...
// mantén las demás visibles mientras responde la actualización": a
// diferencia de `useCargaDiferida` (que decide si el MÓDULO entero sigue
// mostrando su último valor bueno), esto filtra, DENTRO de ese valor, las
// filas/ítems cuyo `vigente_hasta` PROPIO ya pasó — en el instante exacto,
// sin esperar ninguna respuesta de red. `items` es el último valor bueno
// del módulo (puede seguir siendo el mismo objeto mientras un reintento en
// segundo plano está en vuelo — `useCargaDiferida` ya lo garantiza), así
// que esto nunca "parpadea" a vacío: solo quita la fila concreta que venció
// y deja las demás intactas. `onVencio` (el `reintentar()` del módulo) se
// llama en ESE mismo instante para pedir una verificación real — pero
// `activo` decide si vale la pena molestarse: una pestaña abandonada no
// programa ningún temporizador (mismo criterio que `useCargaDiferida`).
function useVigenciaFiltrada<F>(
  items: F[] | null,
  vigenteHastaDe: (f: F) => number | null | undefined,
  activo: boolean,
  onVencio: () => void
): F[] | null {
  // Tick LOCAL (nunca el reloj en sí) — su único trabajo es forzar que el
  // `useMemo` de abajo recalcule exactamente cuando una fila cruza su
  // propio vencimiento, incluso si `items` (la referencia del módulo) no
  // cambió todavía (la respuesta de red sigue en camino). ⚠️ Debe viajar
  // como DEPENDENCIA explícita del `useMemo` de abajo (no solo disparar un
  // re-render): un `useMemo` nunca vuelve a correr solo porque el
  // componente se re-renderizó por OTRA razón — sin `tick` en sus deps, el
  // filtro quedaría pegado al resultado de la última vez que `items`
  // cambió, sin importar cuánto tiempo real haya pasado desde entonces.
  const [tick, marcarVencimiento] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (!activo || !items?.length) return;
    const ahora = Date.now();
    let proxima: number | null = null;
    for (const f of items) {
      const v = vigenteHastaDe(f);
      if (v == null || v <= ahora) continue; // ya vencida (se filtra abajo) o sin tope conocido
      if (proxima == null || v < proxima) proxima = v;
    }
    if (proxima == null) return;
    timerRef.current = setTimeout(() => {
      marcarVencimiento((n) => n + 1); // recalcula el filtro YA, sin esperar la respuesta
      onVencio(); // y pide, en segundo plano, que se verifique de verdad
    }, Math.max(0, proxima - Date.now()));
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    // Recalcula la próxima vez que haya que programar: cuando cambia
    // `items` (nuevos datos reales) o tras el propio disparo (`tick`,
    // incrementado por el `setTimeout` de arriba) — nunca cuando cambia
    // `onVencio`/`vigenteHastaDe` de identidad entre renders (mismo
    // criterio que el resto del archivo).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo, items, tick]);

  return useMemo(() => {
    if (items == null) return null;
    const ahora = Date.now();
    return items.filter((f) => { const v = vigenteHastaDe(f); return v == null || v > ahora; });
    // `tick` SÍ es dependencia real acá (ver la nota de arriba) — es lo que
    // obliga a releer `Date.now()` cuando el temporizador dispara, aunque
    // `items` siga siendo la MISMA referencia. `activo` TAMBIÉN: el efecto de
    // arriba, al reactivarse, solo reprograma el temporizador para el
    // PRÓXIMO vencimiento futuro (correcto) — pero si algo YA venció MIENTRAS
    // esta sección estaba inactiva, ningún temporizador llegó a dispararse
    // para avisarlo (no se arma ninguno estando inactiva), así que sin
    // `activo` acá este filtro seguiría mostrando el valor de ANTES de
    // irse hasta el próximo vencimiento FUTURO. Al volver (`activo`
    // false→true) hace falta esta misma recomputación, con un `Date.now()`
    // fresco, para retirarlo DESDE el momento de volver — nunca después.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, tick, activo]);
}

// ── Vencimiento efectivo POR ACOMODACIÓN en filas agrupadas (quinta ronda) ──
// "Conserva el vencimiento por acomodación en las filas agrupadas. Al vencer
// Doble, retira solo ese precio, limpia su fecha de entrada asociada y
// recalcula el Desde con las acomodaciones aún vigentes": una `FilaResumen`
// agrupa hasta 7 acomodaciones (ver vigentePorAcom, lib/tarifario/resumen.ts)
// — a diferencia de la cuarta ronda (`useVigenciaFiltrada`, que retira la
// fila ENTERA al vencer su `vigente_hasta` único), acá cada acomodación
// vencida se anula SOLA, sin importar que otras de la MISMA fila sigan
// vigentes. `instantesDeFila`/`podarFilaPorAcom` viven en resumenCliente.ts
// (sin imports de React/Next) para poder testearlos con ejecución real,
// mismo patrón que el resto de ese módulo.
//
// ⚠️ El "Desde" que ve el visitante en la tarjeta de hotel (VistaBooking.tsx,
// `desdeDoble()`, #92/#114) sigue siendo EXCLUSIVAMENTE de la acomodación
// DOBLE — esa regla no cambia en esta ronda. Lo que se recalcula acá es
// `desde_adulto`/`desde_general` DE LA FILA (el agregado interno del combo,
// no el badge de la tarjeta): si Doble vence y la fila sigue teniendo OTRA
// acomodación vigente (ej. Triple), la fila/oferta permanece visible — pero
// la tarjeta, sin Doble, muestra "Consultar", igual que siempre.

/** `useVigenciaFiltrada` aplicado a un módulo completo del resumen (filasVisibles + filasAddon, un solo temporizador compartido) — PERO podando por acomodación (ver arriba) en vez de retirar la fila entera. */
function useModuloVigente(
  datos: DatosModuloConTextos | null, activo: boolean, onVencio: () => void
): DatosModuloConTextos | null {
  const combinado = useMemo(() => (datos ? [...datos.filasVisibles, ...datos.filasAddon] : null), [datos]);

  // Mismo mecanismo de temporizador que `useVigenciaFiltrada` (ver su nota
  // larga), pero el "próximo instante a vigilar" es el MENOR entre TODOS los
  // topes de TODAS las acomodaciones de TODAS las filas — nunca solo el de
  // la fila completa, o un vencimiento parcial (ej. solo Doble) pasaría
  // desapercibido hasta el siguiente vencimiento de fila.
  const [tick, marcarVencimiento] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (!activo || !combinado?.length) return;
    const ahora = Date.now();
    let proxima: number | null = null;
    for (const f of combinado) {
      for (const v of instantesDeFila(f)) {
        if (v <= ahora) continue;
        if (proxima == null || v < proxima) proxima = v;
      }
    }
    if (proxima == null) return;
    timerRef.current = setTimeout(() => {
      marcarVencimiento((n) => n + 1);
      onVencio();
    }, Math.max(0, proxima - Date.now()));
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo, combinado, tick]);

  return useMemo(() => {
    if (!datos) return null;
    if (!combinado) return datos;
    const ahora = Date.now();
    // ⚠️ `Map.get()` puede devolver legítimamente `null` (la fila se retiró
    // por completo) — un `?? f` ahí confundiría "se retiró" con "no estaba
    // en el mapa" y revertiría la poda. Cada fila de `combinado` SIEMPRE
    // quedó con una entrada propia (ver el `for` de arriba), así que leer
    // directo con `.get()` es seguro: nunca hay un miss real que cubrir.
    const podadas = new Map<FilaResumen, FilaResumen | null>();
    for (const f of combinado) podadas.set(f, podarFilaPorAcom(f, ahora));
    const filasVisibles = datos.filasVisibles.map((f) => podadas.get(f) ?? null).filter((f): f is FilaResumen => f != null);
    const filasAddon = datos.filasAddon.map((f) => podadas.get(f) ?? null).filter((f): f is FilaResumen => f != null);
    return { ...datos, filasVisibles, filasAddon };
    // `activo` en las deps por la MISMA razón que en `useVigenciaFiltrada`
    // (ver su nota): el efecto de arriba, al reactivarse, solo reprograma el
    // temporizador para el PRÓXIMO vencimiento futuro — un vencimiento que ya
    // pasó MIENTRAS esta sub-pestaña estaba inactiva (ningún temporizador se
    // arma estando inactiva) nunca disparó el `tick` que lo retiraría. Sin
    // `activo` acá, "Doble" seguiría mostrándose tal cual estaba al salir
    // hasta el próximo vencimiento FUTURO (el de Triple) — nunca desde el
    // momento real de volver. Al volver, este `useMemo` debe recalcular con
    // un `Date.now()` fresco, exactamente igual que si el temporizador
    // hubiera disparado en ese instante.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, combinado, tick, activo]);
}

/** Mensaje + reintentar para una pestaña diferida que falló — mismo patrón visual que EstadoCargaTabla. */
function EstadoErrorPestana({ mensaje, onReintentar }: { mensaje: string; onReintentar: () => void }) {
  return (
    <div className="py-12 text-center">
      <p className="text-sm text-red-500">{mensaje}</p>
      <button type="button" onClick={onReintentar} className="mt-2 text-xs font-medium" style={{ color: "var(--brand-accent)" }}>
        Reintentar
      </button>
    </div>
  );
}

/** Fusiona N objetos tipo Record (o `undefined`) en uno solo — últimas claves ganan. Usado para combinar el enriquecimiento de cada módulo cargado por separado. */
function fusionarRecords<T extends object>(...objetos: (T | undefined)[]): T {
  return Object.assign({}, ...objetos.filter((o): o is T => o != null)) as T;
}

export function TarifarioPublic({
  filas = [],
  programas = [],
  dinamicos = [],
  paquetesDiferidos = false,
  hayProgramas = false,
  hayDinamicos = false,
  evaluarDinamico,
  vistaInicial,
  dinAbierto = null,
  puedeReservar = false,
  cuposPorBloqueo = {},
  origenPorBloqueo = {},
  origenPorSalida = {},
  fotosPorHotel = {},
  galeriaPorHotel = {},
  fotosPorServicio = {},
  ventanaPorPaquete = {},
  infoPorHotel = {},
  planesInfo = {},
  capPorHotel = {},
  textosCategoria = {},
  descripcionPorPaquete = {},
  filasAddon = [],
  hotelesBernalo = [],
  hotelesSolicitud = [],
  hotelIdsUnidadAutoritativos = [],
  prioridadesRecomendados = {},
  condicionPorOferta = {},
  politicaPorOferta = {},
  restriccionPorPaquete = {},
}: {
  // Carga inicial (Tier 1) — resumen, SIN expansión sintética (ver
  // lib/tarifario/resumen.ts). `FilaTarifario` (matriz completa por
  // acomodación) solo existe como resultado de una consulta de detalle bajo
  // demanda (Tier 2, app/tarifario/detalle-actions.ts).
  //
  // ⚠️ Primera pantalla /tarifario B2C — SEGUNDA ronda (`paquetesDiferidos`):
  // en la página pública, `filas` (y los 15 Record/array de enriquecimiento
  // de abajo) ya NO llegan con NINGÚN módulo de `tarifario_resumen` — ni
  // siquiera "Paquetes" (bloqueo+dinamico). `page.tsx` solo pasa lo que YA
  // tenía eager de verdad (Bernalo/solicitud, sus propios ids) y sondas
  // baratas de existencia. "Paquetes" se pide DE INMEDIATO al montar (ver
  // `solicitarPaquetes` más abajo) por el MISMO mecanismo que ya usan
  // Porción terrestre/Receptivos (`useCargaDiferida`) — la única diferencia
  // es que no espera un clic. `/dashboard/tarifario` y `/dashboard/reservar`
  // (`paquetesDiferidos` en `false`, su default) siguen pasando `filas` con
  // el catálogo COMPLETO, como siempre — sin cambios de comportamiento ahí.
  // Nada más abajo reasigna estos parámetros salvo el bloque de fusión,
  // justo después de esta firma: ahí cada uno (bindings normales, no
  // `const` — una función puede reasignar sus propios parámetros) se
  // REASIGNA a su versión fusionada con lo que se cargó bajo demanda —
  // mismo nombre de siempre, para que el resto del archivo
  // (`PorSalida`/`PorPaquete`/`PorcionTerrestreTabla`/`PorServicios` y las
  // props que se pasan a `VistaBooking`) no distinga de dónde vino cada dato.
  filas?: FilaResumen[];
  programas?: ProgramaResumen[];
  dinamicos?: DinamicoPublico[];
  /** Página pública /tarifario: "Paquetes" (bloqueo+dinamico) es TAMBIÉN carga diferida, pedida de inmediato al montar (nunca esperando un clic). `false` (su default) preserva el comportamiento histórico de /dashboard/tarifario y /dashboard/reservar, que siguen pasando `filas` ya completo. */
  paquetesDiferidos?: boolean;
  /** Sonda barata (page.tsx) — hay AL MENOS un programa publicado, aunque el catálogo completo todavía no se haya pedido. Decide el botón de la pestaña. */
  hayProgramas?: boolean;
  /** Sonda barata (page.tsx) — hay AL MENOS una salida dinámica vigente, aunque el catálogo completo todavía no se haya pedido. Decide el botón de la pestaña. */
  hayDinamicos?: boolean;
  /** Server Action de vista previa del paquete dinámico (la pasa la página; ver PorDinamicos). */
  evaluarDinamico?: EvaluarSeleccionFn;
  /** Volver desde el checkout dinámico: abre la pestaña «Dinámicos» y la tarjeta que se estaba cotizando. */
  vistaInicial?: "dinamicos";
  dinAbierto?: string | null;
  puedeReservar?: boolean;
  cuposPorBloqueo?: Record<number, number>;
  origenPorBloqueo?: Record<number, string>;
  // Origen real de cada salida dinámica (`salida_id` → IATA): filtro Origen de "Paquetes" en Vista Booking.
  origenPorSalida?: Record<number, string>;
  fotosPorHotel?: Record<number, string>;
  galeriaPorHotel?: Record<number, string[]>;
  fotosPorServicio?: Record<number, string>;
  ventanaPorPaquete?: Record<number, { min: string | null; max: string | null }>;
  infoPorHotel?: InfoHotel;
  planesInfo?: PlanesInfo;
  capPorHotel?: CapHotel;
  descripcionPorPaquete?: Record<number, DescripcionPaqueteRaw>;
  // Add-ons de paquetes de hotel (bloqueo/porción), SIN el recorte que oculta
  // esas filas de la vitrina plana de Servicios — solo para ofrecerlos scoped
  // dentro del modal de su propio hotel en Vista Booking (ver VistaBooking.tsx).
  filasAddon?: FilaResumen[];
  // Fase 3E Bernalo — descubrimiento PARALELO, ver `lib/tarifario/datosBernalo.ts`.
  hotelesBernalo?: HotelBernaloDescubierto[];
  // #120: hoteles sin tarifa publicada (a solicitud): lib/tarifario/datosSolicitud.ts.
  hotelesSolicitud?: HotelBajoSolicitud[];
  // Hallazgo confirmado (validación final): identidad AUTORITATIVA de "este
  // hotel es modelo unidad ahora mismo" (`lib/tarifario/datosBernalo.ts`,
  // `hotelIdsUnidadAutoritativos`) — a diferencia de `hotelesBernalo`, NUNCA
  // se filtra por acomodación/categoría/régimen/texto antes de llegar a
  // VistaBooking (ver más abajo, se pasa TAL CUAL, sin pasar por
  // `hotelesBernaloFiltrados` ni por el gate de `fAcom`). Solo sirve para
  // excluir tarjetas persona obsoletas — nunca decide qué tarjeta unidad
  // mostrar.
  hotelIdsUnidadAutoritativos?: number[];
  // Hoteles recomendados (migración 183) — `claveOferta(hotelId,paqueteId) ->
  // prioridad`. Se pasa tal cual hasta VistaBooking, que decide la selección
  // (lib/tarifario/recomendados.ts) — este componente no la interpreta.
  prioridadesRecomendados?: Record<string, number>;
  // Condición de pago / política comercial POR OFERTA (hotelId,paqueteId) —
  // filtros "Con/Sin condiciones" y "Flexible/No reembolsable" de Vista
  // Booking (lib/tarifario/resumen.ts). Clave = claveOferta(hotelId,
  // paqueteId); sin entrada = desconocido (nunca se infiere). Se pasa tal
  // cual hasta VistaBooking, este componente no la interpreta.
  condicionPorOferta?: Record<string, "con" | "sin">;
  politicaPorOferta?: Record<string, "flexible" | "no_reembolsable">;
  // Condición/restricción SOLO del paquete (clave paqueteId) — VistaBooking
  // la combina en modo búsqueda con `BusquedaResultado.condicion` (fecha
  // exacta buscada), nunca con `condicionPorOferta`/`politicaPorOferta`
  // (que reflejan el rango genérico de exploración).
  restriccionPorPaquete?: Record<number, { condicionNoNeutra: boolean; restriccionNoNeutra: boolean }>;
  /** #45 (303): textos por categoría dentro de cada hotel (solo presentación). */
  textosCategoria?: TextosCategoriaPorHotel;
}) {
  // `vista`/`subBookingActiva` se adelantan aquí (antes vivían más abajo,
  // junto al resto de los selectores de UI) porque las llamadas a
  // `useCargaDiferida` de abajo necesitan saber, YA, cuál pestaña/sub-
  // pestaña es la "activa" — nunca pueden calcularse después de los Hooks
  // que las consumen. `subBookingActiva` la mantiene al día `VistaBooking`
  // (prop `onSubActiva`, ver más abajo) — este componente nunca decide por
  // su cuenta a qué sub-pestaña cambiar, solo escucha.
  const [vista, setVista] = useState<"tabla" | "booking" | "programas" | "dinamicos">(vistaInicial === "dinamicos" && hayDinamicos ? "dinamicos" : "booking");
  const [subBookingActiva, setSubBookingActiva] = useState<"bloqueo" | "porcion_terrestre" | "receptivos">("bloqueo");

  // ── Carga diferida por pestaña — disparadores ──────────────────────────
  // `solicitarX` nace en `false` (Paquetes y el deep link de Dinámicos
  // aparte, ver abajo) y se vuelve `true`, para siempre, cuando el
  // visitante abre esa pestaña por primera vez en la visita. "Vista tabla"
  // necesita los módulos del resumen que le falten (Porción terrestre/
  // Servicios — Paquetes YA se pidió al montar, incluye su submódulo
  // "Salidas dinámicas") — se piden juntos al abrirla (ver el selector de
  // vista más abajo); Vista Booking pide Porción terrestre/Receptivos uno a
  // la vez, exactamente cuando su propia pestaña (`VistaBooking.cambiarSub`)
  // cambia a esa sub-pestaña (prop `onRequiereModulo`, ver más abajo).
  //
  // "Paquetes" (bloqueo+dinamico) se pide DE INMEDIATO al montar cuando
  // `paquetesDiferidos` — nunca esperando un clic: es la pestaña por
  // defecto, y el pedido original de esta ronda es que el encabezado y el
  // buscador aparezcan MIENTRAS esa consulta sigue pendiente, nunca
  // después de ella.
  const [solicitarPaquetes, setSolicitarPaquetes] = useState(() => paquetesDiferidos);
  const [solicitarPorcion, setSolicitarPorcion] = useState(false);
  const [solicitarServicios, setSolicitarServicios] = useState(false);
  const [solicitarProgramas, setSolicitarProgramas] = useState(false);
  // Enlace directo (?vista=dinamicos, ver page.tsx): pide el catálogo YA, en
  // el estado inicial, sin esperar un clic — mismo criterio que `vista` más
  // abajo, que también abre esa pestaña directamente en este caso.
  const [solicitarDinamicosTop, setSolicitarDinamicosTop] = useState(() => vistaInicial === "dinamicos" && hayDinamicos);
  const pedirPorcion = () => setSolicitarPorcion(true);
  const pedirServicios = () => setSolicitarServicios(true);
  const pedirProgramas = () => setSolicitarProgramas(true);
  const pedirDinamicosTop = () => setSolicitarDinamicosTop(true);

  // "Activa" = la pestaña/sub-pestaña que el visitante está mirando AHORA
  // MISMO — nunca más de una a la vez (VistaBooking solo pinta su `sub`
  // actual; `vista` tampoco combina dos vistas). Ver la nota larga sobre
  // `activo` en `useCargaDiferida`.
  const activoPaquetes = vista === "booking" && subBookingActiva === "bloqueo";
  const activoPorcion = vista === "booking" && subBookingActiva === "porcion_terrestre";
  const activoServicios = vista === "booking" && subBookingActiva === "receptivos";
  const activoProgramas = vista === "programas";
  const activoDinamicosTop = vista === "dinamicos";

  // `vigenteHasta` (el del MÓDULO entero, usado por `conCacheValor` para
  // saber el MENOR plazo entre TTL y vigencia) viaja SUELTO, fuera de
  // `valor` — `valor` en sí lleva, fila por fila, su propio `vigente_hasta`
  // (lib/tarifario/filtrosPostCarga.ts), el que de verdad usa
  // `useModuloVigente` más abajo para retirar UNA oferta sin tocar las demás.
  const cargarModulo = (grupo: "paquetes" | "porcion_terrestre" | "servicios"): Promise<ResultadoValor<DatosModuloConTextos>> =>
    obtenerModuloTarifarioDiferido(grupo).then((r) =>
      r.ok
        ? { ok: true as const, valor: { ...r.datos, textosCategoria: r.textosCategoria }, vigenteHasta: r.datos.vigenteHasta }
        : { ok: false as const, error: r.error }
    );

  const [estadoPaquetes, reintentarPaquetes] = useCargaDiferida<DatosModuloConTextos>(
    solicitarPaquetes, activoPaquetes, claveModuloDiferido("paquetes"), () => cargarModulo("paquetes")
  );
  const [estadoPorcion, reintentarPorcion] = useCargaDiferida<DatosModuloConTextos>(
    solicitarPorcion, activoPorcion, claveModuloDiferido("porcion_terrestre"), () => cargarModulo("porcion_terrestre")
  );
  const [estadoServicios, reintentarServicios] = useCargaDiferida<DatosModuloConTextos>(
    solicitarServicios, activoServicios, claveModuloDiferido("servicios"), () => cargarModulo("servicios")
  );
  const [estadoProgramas, reintentarProgramas] = useCargaDiferida<ProgramaResumen[]>(
    solicitarProgramas, activoProgramas, claveProgramasDiferido(),
    () => obtenerProgramasDiferido().then((r) => (r.ok ? { ok: true, valor: r.programas } : { ok: false, error: r.error }))
  );
  const [estadoDinamicosTop, reintentarDinamicosTop] = useCargaDiferida<DinamicoPublico[]>(
    solicitarDinamicosTop, activoDinamicosTop, claveDinamicosDiferido(),
    () => obtenerDinamicosDiferido().then((r) => (r.ok ? { ok: true, valor: r.dinamicos } : { ok: false, error: r.error }))
  );

  // "Al vencer un precio, retira de inmediato esa oferta o acomodación...
  // mantén las demás visibles mientras responde la actualización": filtra,
  // DENTRO del último valor bueno de cada módulo, las filas cuyo propio
  // `vigente_hasta` ya pasó — sin esperar ninguna respuesta — y pide (en
  // segundo plano, solo mientras la pestaña sigue activa) que se verifique
  // de verdad. La salida dinámica dentro de Paquetes (módulo `dinamico`,
  // mismo `FilaResumen`) queda cubierta por el MISMO mecanismo, sin código
  // aparte: su `vigente_hasta` ya incorpora el límite de su propia salida
  // (lib/tarifario/filtrosPostCarga.ts, resuelto en el flujo público — ver
  // la nota ahí sobre el archivo protegido de #62/#63).
  const datosPaquetes = useModuloVigente(estadoPaquetes?.estado === "ok" ? estadoPaquetes.valor : null, activoPaquetes, reintentarPaquetes);
  const datosPorcion = useModuloVigente(estadoPorcion?.estado === "ok" ? estadoPorcion.valor : null, activoPorcion, reintentarPorcion);
  const datosServicios = useModuloVigente(estadoServicios?.estado === "ok" ? estadoServicios.valor : null, activoServicios, reintentarServicios);

  // Fusión de lo ya cargado eager (Bernalo/solicitud, por sus propios ids —
  // nunca "persona") con lo que fue llegando por pestaña — mismos nombres
  // de siempre (`filas`, `cuposPorBloqueo`, etc.) para que el resto del
  // archivo no distinga de dónde vino cada dato. `filas`/`filasAddon`
  // concatenan (cada módulo trae SUS filas, nunca se repiten entre
  // módulos); el resto son Record y se fusionan por spread — un mismo
  // hotel/paquete en dos módulos trae el MISMO dato real (fotos, info de
  // hotel…), así que una colisión de clave nunca pierde información.
  const datosModulosExtra = useMemo(
    () => [datosPaquetes, datosPorcion, datosServicios].filter((d): d is DatosModuloConTextos => d != null),
    [datosPaquetes, datosPorcion, datosServicios]
  );
  // ⚠️ Reasignación DELIBERADA de los parámetros de la función (nunca una
  // redeclaración: `filas`/`cuposPorBloqueo`/etc. son los mismos bindings de
  // la firma, de ahí que arriba se destructuren SIN alias/sufijo — así los
  // wiring tests que fijan ese texto exacto siguen intactos). Cada línea lee
  // el valor ENTRANTE (eager, de Bernalo/solicitud o del catálogo completo
  // en /dashboard/tarifario y /dashboard/reservar) en el lado derecho y lo
  // sustituye por la versión fusionada — el resto del archivo, leído más
  // abajo, ve solo el resultado final. Es un cálculo PURO cada vez (no se
  // acumula sobre el resultado de la reasignación anterior: `filas`/
  // `cuposPorBloqueo`/etc. del lado derecho son el PARÁMETRO de ESTE
  // render, siempre el mismo prop original — nunca el valor ya fusionado de
  // un render previo), así que un re-chequeo automático por vencimiento de
  // vigencia (ver `useCargaDiferida`) que trae datos DISTINTOS a los de la
  // vez anterior nunca deja filas viejas mezcladas con las nuevas: la fila
  // que ya no verifica simplemente deja de estar en `datosModulosExtra` y
  // por lo tanto en el resultado fusionado — "retirada hasta comprobarla de
  // nuevo".
  filas = useMemo(() => [...filas, ...datosModulosExtra.flatMap((d) => d.filasVisibles)], [filas, datosModulosExtra]);
  filasAddon = useMemo(() => [...filasAddon, ...datosModulosExtra.flatMap((d) => d.filasAddon)], [filasAddon, datosModulosExtra]);
  cuposPorBloqueo = useMemo(() => fusionarRecords(cuposPorBloqueo, ...datosModulosExtra.map((d) => d.cuposPorBloqueo)), [cuposPorBloqueo, datosModulosExtra]);
  origenPorBloqueo = useMemo(() => fusionarRecords(origenPorBloqueo, ...datosModulosExtra.map((d) => d.origenPorBloqueo)), [origenPorBloqueo, datosModulosExtra]);
  origenPorSalida = useMemo(() => fusionarRecords(origenPorSalida, ...datosModulosExtra.map((d) => d.origenPorSalida)), [origenPorSalida, datosModulosExtra]);
  fotosPorHotel = useMemo(() => fusionarRecords(fotosPorHotel, ...datosModulosExtra.map((d) => d.fotosPorHotel)), [fotosPorHotel, datosModulosExtra]);
  galeriaPorHotel = useMemo(() => fusionarRecords(galeriaPorHotel, ...datosModulosExtra.map((d) => d.galeriaPorHotel)), [galeriaPorHotel, datosModulosExtra]);
  fotosPorServicio = useMemo(() => fusionarRecords(fotosPorServicio, ...datosModulosExtra.map((d) => d.fotosPorServicio)), [fotosPorServicio, datosModulosExtra]);
  ventanaPorPaquete = useMemo(() => fusionarRecords(ventanaPorPaquete, ...datosModulosExtra.map((d) => d.ventanaPorPaquete)), [ventanaPorPaquete, datosModulosExtra]);
  infoPorHotel = useMemo(() => fusionarRecords(infoPorHotel, ...(datosModulosExtra.map((d) => d.infoPorHotel) as unknown as (typeof infoPorHotel)[])), [infoPorHotel, datosModulosExtra]);
  planesInfo = useMemo(() => fusionarRecords(planesInfo, ...datosModulosExtra.map((d) => d.planesInfo)), [planesInfo, datosModulosExtra]);
  capPorHotel = useMemo(() => fusionarRecords(capPorHotel, ...(datosModulosExtra.map((d) => d.capPorHotel) as unknown as (typeof capPorHotel)[])), [capPorHotel, datosModulosExtra]);
  descripcionPorPaquete = useMemo(() => fusionarRecords(descripcionPorPaquete, ...datosModulosExtra.map((d) => d.descripcionPorPaquete)), [descripcionPorPaquete, datosModulosExtra]);
  prioridadesRecomendados = useMemo(() => fusionarRecords(prioridadesRecomendados, ...datosModulosExtra.map((d) => d.prioridadesRecomendados)), [prioridadesRecomendados, datosModulosExtra]);
  condicionPorOferta = useMemo(() => fusionarRecords(condicionPorOferta, ...datosModulosExtra.map((d) => d.condicionPorOferta)), [condicionPorOferta, datosModulosExtra]);
  politicaPorOferta = useMemo(() => fusionarRecords(politicaPorOferta, ...datosModulosExtra.map((d) => d.politicaPorOferta)), [politicaPorOferta, datosModulosExtra]);
  restriccionPorPaquete = useMemo(() => fusionarRecords(restriccionPorPaquete, ...datosModulosExtra.map((d) => d.restriccionPorPaquete)), [restriccionPorPaquete, datosModulosExtra]);
  textosCategoria = useMemo(() => fusionarRecords(textosCategoria, ...datosModulosExtra.map((d) => d.textosCategoria)), [textosCategoria, datosModulosExtra]);

  programas = estadoProgramas?.estado === "ok" ? estadoProgramas.valor : programas;
  // "Propaga también el límite efectivo... el de la pestaña Dinámicos": cada
  // `DinamicoPublico.vigenteHasta` (lib/paqueteDinamico/publico.ts, resuelto
  // leyendo `paquete_din` directamente — nunca pasa por el archivo
  // protegido del frente #62/#63) se filtra con el MISMO mecanismo que las
  // filas del resumen.
  const dinamicosCrudos = estadoDinamicosTop?.estado === "ok" ? estadoDinamicosTop.valor : null;
  const dinamicosVigentes = useVigenciaFiltrada(dinamicosCrudos, (d) => d.vigenteHasta, activoDinamicosTop, reintentarDinamicosTop);
  dinamicos = dinamicosVigentes ?? dinamicos;

  // Recibe de VistaBooking cuándo su sub-pestaña necesita un módulo que
  // todavía no se pidió (Porción terrestre/Receptivos → módulo "servicios").
  const onRequiereModuloBooking = (modulo: "porcion_terrestre" | "servicios") => {
    if (modulo === "porcion_terrestre") pedirPorcion();
    else pedirServicios();
  };

  const [q, setQ] = useState("");
  const [fCat, setFCat] = useState("");
  const [fReg, setFReg] = useState("");
  const [fAcom, setFAcom] = useState("");
  // Estado de UI puro (no de filtro): visibilidad del panel compacto de
  // "Filtros" en móvil. Los valores q/fCat/fReg/fAcom de arriba siguen siendo
  // la ÚNICA fuente — este booleano solo decide si el bloque se ve o no en
  // pantallas angostas (en `sm:` en adelante el panel se ve siempre, ver
  // clases responsive más abajo).
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  // Slot DOM donde `VistaBooking` porta sus propias pestañas de producto
  // (Paquetes/Porción terrestre/Receptivos) para que compartan la misma fila
  // que el selector de vista — sin mover el estado `sub` fuera de
  // `VistaBooking` (sigue siendo el único dueño de esa pestaña y de todo lo
  // que dispara al cambiarla). Si `VistaBooking` aún no montó el nodo (o no
  // está montado porque `vista !== "booking"`), queda `null` y no pasa nada:
  // el slot vacío no ocupa espacio visible.
  const [subtabsSlot, setSubtabsSlot] = useState<HTMLDivElement | null>(null);

  // Opciones únicas para los selects (de toda la base, ordenadas). Incluyen
  // las categorías/alimentaciones de los hoteles por unidad (Bernalo) —
  // para el usuario es el mismo filtro de "Categoría"/"Alimentación" sin
  // importar cómo se calcula la tarifa de cada hotel.
  const cats = useMemo(
    () =>
      [...new Set([...filas.map((f) => f.categoria), ...hotelesBernalo.flatMap((h) => h.categorias)].filter((x): x is string => !!x))].sort((a, b) =>
        a.localeCompare(b)
      ),
    [filas, hotelesBernalo]
  );
  const regs = useMemo(
    () =>
      [...new Set([...filas.map((f) => f.regimen), ...hotelesBernalo.flatMap((h) => h.regimenes)].filter((x): x is string => !!x))].sort((a, b) =>
        a.localeCompare(b)
      ),
    [filas, hotelesBernalo]
  );

  const filasFiltradas = useMemo(
    () => filas.filter((f) => coincideFiltro(f, q.trim(), fCat, fReg)),
    [filas, q, fCat, fReg]
  );
  // Mismo filtro de texto/categoría/alimentación que `filasFiltradas`, pero
  // sobre los hoteles por unidad — para el cliente son el mismo buscador, no
  // uno aparte. P2: la búsqueda por texto compara nombre DE HOTEL Y destino/
  // ciudad (mismo criterio que `coincideFiltro`, que también compara contra
  // `paquete_nombre` para persona — el destino es el equivalente funcional
  // de "dónde queda esto" cuando no hay nombre de paquete que enseñar). El
  // filtro de acomodación (`fAcom`) no aplica: esas acomodaciones (sencilla/
  // doble/triple) son per-cápita y un hotel por unidad cobra por pareja/
  // habitación/apartamento, así que activarlo excluye estos hoteles del
  // resultado (ver VistaBooking, donde se hace el cruce).
  const hotelesBernaloFiltrados = useMemo(
    () =>
      hotelesBernalo.filter((h) => {
        if (q.trim()) {
          const hay = `${h.hotelNombre} ${h.destinoNombre ?? ""}`.toLowerCase();
          if (!hay.includes(q.trim().toLowerCase())) return false;
        }
        if (fCat && !h.categorias.includes(fCat)) return false;
        if (fReg && !h.regimenes.includes(fReg)) return false;
        return true;
      }),
    [hotelesBernalo, q, fCat, fReg]
  );
  // #120: hoteles bajo solicitud con los filtros PERTINENTES (texto, categoría y régimen contra el catálogo configurado del propio hotel). Sin tarifa no tienen acomodaciones,
  // así que el filtro de acomodación los excluye (igual que a los hoteles por unidad).
  const hotelesSolicitudFiltrados = useMemo(
    () =>
      hotelesSolicitud.filter((h) => {
        if (fAcom) return false;
        if (q.trim() && !`${h.hotelNombre} ${h.destinoNombre ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())) return false;
        if (fCat && !h.categorias.includes(fCat)) return false;
        if (fReg && !h.regimenes.some((r) => r.codigo === fReg)) return false;
        return true;
      }),
    [hotelesSolicitud, q, fCat, fReg, fAcom]
  );
  const hayFiltro = !!(q.trim() || fCat || fReg || fAcom);
  // "Habilita los filtros al recibir sus opciones": Categoría/Alimentación
  // dependen de `cats`/`regs`, derivados de `filas` — mientras Paquetes
  // (eager-on-mount) siga pendiente, esas opciones todavía no llegaron.
  // `false` para /dashboard/tarifario y /dashboard/reservar (`paquetesDiferidos`
  // en su default), que siguen recibiendo `filas` ya completo — nunca deshabilitados ahí.
  const filtrosPaquetesListos = !paquetesDiferidos || estadoPaquetes?.estado === "ok";

  const tabs: { key: ModuloKey; label: string }[] = MODULOS.filter((m) =>
    filasFiltradas.some((f) => f.modulo === m.key)
  );
  const [moduloSel, setModuloSel] = useState<ModuloKey>("bloqueo");
  // Si el módulo activo se queda sin resultados por el filtro, salta al primero con datos.
  const modulo = tabs.some((t) => t.key === moduloSel) ? moduloSel : (tabs[0]?.key ?? "bloqueo");

  // Dos variantes de control (estructura vs. valor concreto elegido): azul
  // (borde/foco) es el estado neutro de estructura; verde es el acento de
  // "esto SÍ está filtrando algo" — el propio control lo comunica con color,
  // no solo el contador del disparador móvil. `campoCls`/`iconCls` los arma
  // una sola vez para los 4 campos de abajo (mismo criterio que
  // BuscadorBooking/BuscadorReceptivos/VistaBooking).
  const selBase = "w-full rounded-lg border py-2 pl-8 pr-3 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)]";
  const campoCls = (activo: boolean) =>
    `${selBase} ${activo ? "border-[var(--brand-success)] bg-[var(--brand-success)]/10 text-slate-900 font-semibold" : "border-slate-200 bg-slate-50 text-slate-800"}`;
  const iconCls = (activo: boolean) => `pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 ${activo ? "text-[var(--brand-success)]" : "text-slate-400"}`;
  const contadorFiltros = [q.trim(), fCat, fReg, fAcom].filter(Boolean).length;

  // Controles de filtro (mismos 4 de siempre) — UN SOLO render: en `sm:` y
  // superior van siempre visibles (columna de acceso rápido, aprovechando el
  // ancho); en móvil el mismo bloque queda oculto por defecto y solo se ve
  // si `filtrosAbiertos` está en true (botón "Filtros" de abajo). No hay dos
  // copias del formulario — es el mismo JSX, la visibilidad la decide CSS.
  const panelFiltros = (
    <div className={`${filtrosAbiertos ? "grid" : "hidden"} grid-cols-2 gap-2 sm:grid sm:grid-cols-4 sm:gap-3`}>
      <div className="col-span-2 sm:col-span-1">
        <label htmlFor="tarifario-buscar-hotel" className="mb-1 block text-xs font-semibold text-slate-700">Buscar hotel</label>
        <div className="relative">
          <Search className={iconCls(!!q.trim())} aria-hidden />
          <input
            id="tarifario-buscar-hotel"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nombre del hotel…"
            className={campoCls(!!q.trim())}
          />
        </div>
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-700">Categoría</label>
        <div className="relative">
          <Tag className={iconCls(!!fCat)} aria-hidden />
          <select
            value={fCat}
            onChange={(e) => setFCat(e.target.value)}
            disabled={!filtrosPaquetesListos}
            className={`${campoCls(!!fCat)} disabled:cursor-wait disabled:opacity-60`}
            aria-label="Categoría de habitación"
          >
            <option value="">{filtrosPaquetesListos ? "Todas" : "Cargando…"}</option>
            {cats.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-700">Alimentación</label>
        <div className="relative">
          <UtensilsCrossed className={iconCls(!!fReg)} aria-hidden />
          <select
            value={fReg}
            onChange={(e) => setFReg(e.target.value)}
            disabled={!filtrosPaquetesListos}
            className={`${campoCls(!!fReg)} disabled:cursor-wait disabled:opacity-60`}
            aria-label="Alimentación / régimen"
          >
            <option value="">{filtrosPaquetesListos ? "Todas" : "Cargando…"}</option>
            {regs.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-700">Acomodación</label>
        <div className="relative">
          <BedDouble className={iconCls(!!fAcom)} aria-hidden />
          <select value={fAcom} onChange={(e) => setFAcom(e.target.value)} className={campoCls(!!fAcom)} aria-label="Acomodación">
            <option value="">Todas</option>
            {ACOM_OPCIONES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative">
      {/* Franja de navegación única: pestañas de producto (portadas por
          VistaBooking al slot de abajo cuando vista==="booking") + selector
          de vista (tabla/Booking/programas), en la misma fila — igual
          jerarquía que la referencia. El slot queda vacío (sin tamaño) si
          VistaBooking no está montado. */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div ref={setSubtabsSlot} className="flex flex-wrap items-center gap-2" />
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
            {([...(puedeReservar ? [["tabla", "Vista tabla"] as const] : []), ["booking", "Vista Booking"], ...(hayProgramas ? [["programas", "Programas"] as const] : []), ...(hayDinamicos ? [["dinamicos", "Dinámicos"] as const] : [])] as const).map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  setVista(v);
                  // Carga diferida por pestaña: pedir el módulo correspondiente
                  // la primera vez que se abre (conCacheValor dedupe/cachea las
                  // siguientes). "Vista tabla" necesita los módulos que le
                  // faltan (sus propias sub-pestañas Porción terrestre/
                  // Servicios) — Paquetes/Salidas dinámicas ya se pidió al
                  // montar (paquetesDiferidos).
                  if (v === "tabla") { pedirPorcion(); pedirServicios(); }
                  else if (v === "programas") pedirProgramas();
                  else if (v === "dinamicos") pedirDinamicosTop();
                }}
                className="rounded-lg border border-transparent px-3.5 py-2 text-[13px] font-semibold transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)] sm:text-sm"
                // Seleccionada = verde D'Spacios (texto oscuro legible +
                // fondo pálido + borde sutil, las tres derivadas de
                // --brand-success en globals.css) — mismo criterio que las
                // pestañas de producto de VistaBooking (Paquetes/Porción
                // terrestre/Receptivos), nunca texto verde sobre un fondo
                // azul sólido.
                style={vista === v
                  ? { backgroundColor: "var(--brand-success-bg)", color: "var(--brand-success-dark)", borderColor: "var(--brand-success)" }
                  : { color: "#475569" }}
              >
                {label}
              </button>
            ))}
          </div>
          {/* Disparador del buscador general (nombre/categoría/alimentación/
              acomodación) — SOLO visible en móvil (`sm:hidden`): en
              escritorio el panel ya va abierto a la derecha (ver más abajo),
              así que este botón sobraría. Etiqueta "Buscar" a propósito,
              DISTINTA de "Más filtros" (PanelFiltrosResto, dentro de
              VistaBooking: orden/zona/estrellas/Pet friendly/Adults Only) —
              son dos paneles distintos y el usuario los confundía. Con
              filtros activos, el borde/ícono se pone verde (acento de
              "filtro activo") para que siga siendo reconocible con el panel
              cerrado — no solo el número entre paréntesis. */}
          {vista !== "programas" && vista !== "dinamicos" && (
            <button
              type="button"
              onClick={() => setFiltrosAbiertos((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)] sm:hidden ${contadorFiltros > 0 ? "border-[var(--brand-success)] bg-[var(--brand-success)]/10 text-slate-900" : "border-slate-200 bg-white text-slate-700"}`}
            >
              {filtrosAbiertos ? <X className="h-3.5 w-3.5" /> : <Search className={`h-3.5 w-3.5 ${contadorFiltros > 0 ? "text-[var(--brand-success)]" : ""}`} />}
              Buscar{contadorFiltros > 0 && ` (${contadorFiltros})`}
            </button>
          )}
        </div>
      </div>

      {/* Panel de filtros generales — en escritorio (`sm:` en adelante) va
          siempre visible como fila compacta de acceso rápido; en móvil solo
          aparece al abrir "Filtros" (arriba), para no interponer un segundo
          panel completo antes del buscador del modo activo. */}
      {vista !== "programas" && vista !== "dinamicos" && (
        <div className={filtrosAbiertos ? "mb-3 rounded-2xl border border-slate-200 bg-white p-3 sm:border-0 sm:bg-transparent sm:p-0" : "mb-3 hidden sm:block"}>
          {panelFiltros}
          {hayFiltro && (
            <div className="mt-2 flex justify-end sm:mt-1">
              <button
                type="button"
                onClick={() => { setQ(""); setFCat(""); setFReg(""); setFAcom(""); }}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Limpiar filtros
              </button>
            </div>
          )}
        </div>
      )}

      {vista === "dinamicos" ? (
        estadoDinamicosTop?.estado === "error" ? (
          <EstadoErrorPestana mensaje={estadoDinamicosTop.mensaje} onReintentar={reintentarDinamicosTop} />
        ) : estadoDinamicosTop?.estado !== "ok" ? (
          <p className="py-12 text-center text-sm text-gray-400" role="status">Cargando salidas dinámicas…</p>
        ) : (
          <PorDinamicos dinamicos={dinamicos} evaluar={evaluarDinamico ?? (async () => ({ ok: false as const, error: "No disponible." }))} abierta={dinAbierto} />
        )
      ) : vista === "programas" ? (
        estadoProgramas?.estado === "error" ? (
          <EstadoErrorPestana mensaje={estadoProgramas.mensaje} onReintentar={reintentarProgramas} />
        ) : estadoProgramas?.estado !== "ok" ? (
          <p className="py-12 text-center text-sm text-gray-400" role="status">Cargando programas…</p>
        ) : (
          <PorProgramas programas={programas} puedeReservar={puedeReservar} />
        )
      ) : vista === "booking" ? (
        <VistaBooking filas={filasFiltradas} subtabsSlot={subtabsSlot} fotosPorHotel={fotosPorHotel} galeriaPorHotel={galeriaPorHotel} fotosPorServicio={fotosPorServicio} cuposPorBloqueo={cuposPorBloqueo} origenPorBloqueo={origenPorBloqueo} origenPorSalida={origenPorSalida} puedeReservar={puedeReservar} ventanaPorPaquete={ventanaPorPaquete} infoPorHotel={infoPorHotel} planesInfo={planesInfo} capPorHotel={capPorHotel} soloAcom={fAcom || null} filtroTexto={q} filtroCategoria={fCat} filtroRegimen={fReg} descripcionPorPaquete={descripcionPorPaquete} filasAddon={filasAddon} hotelesBernalo={fAcom ? [] : hotelesBernaloFiltrados} hotelesSolicitud={hotelesSolicitudFiltrados} hotelIdsUnidadAutoritativos={hotelIdsUnidadAutoritativos} prioridadesRecomendados={prioridadesRecomendados} condicionPorOferta={condicionPorOferta} politicaPorOferta={politicaPorOferta} restriccionPorPaquete={restriccionPorPaquete} textosCategoria={textosCategoria} onRequiereModulo={onRequiereModuloBooking} moduloPaquetesCargando={solicitarPaquetes && estadoPaquetes?.estado !== "ok" && estadoPaquetes?.estado !== "error"} moduloPorcionCargando={solicitarPorcion && estadoPorcion?.estado !== "ok" && estadoPorcion?.estado !== "error"} moduloServiciosCargando={solicitarServicios && estadoServicios?.estado !== "ok" && estadoServicios?.estado !== "error"} moduloPaquetesError={estadoPaquetes?.estado === "error" ? estadoPaquetes.mensaje : null} moduloPorcionError={estadoPorcion?.estado === "error" ? estadoPorcion.mensaje : null} moduloServiciosError={estadoServicios?.estado === "error" ? estadoServicios.mensaje : null} onReintentarModuloPaquetes={reintentarPaquetes} onReintentarModuloPorcion={reintentarPorcion} onReintentarModuloServicios={reintentarServicios} onSubActiva={setSubBookingActiva} />
      ) : (
        <>
          {/* Tabs de módulos */}
          <div className="mb-5 flex flex-wrap gap-2">
            {tabs.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setModuloSel(m.key)}
                className="rounded-full px-4 py-1.5 text-sm font-medium transition-colors"
                style={
                  modulo === m.key
                    ? { backgroundColor: "var(--brand-primary)", color: "white" }
                    : { backgroundColor: "white", color: "#4b5563", border: "1px solid #e5e7eb" }
                }
              >
                {m.label}
              </button>
            ))}
          </div>

          {tabs.length === 0 ? (
            <p className="py-12 text-center text-sm text-gray-400">No hay resultados para los filtros aplicados.</p>
          ) : modulo === "bloqueo" ? (
            <PorSalida filas={filasFiltradas.filter((f) => f.modulo === "bloqueo")} puedeReservar={puedeReservar} cuposPorBloqueo={cuposPorBloqueo} soloAcom={fAcom || null} infoPorHotel={infoPorHotel} planesInfo={planesInfo} />
          ) : modulo === "dinamico" ? (
            <PorSalida filas={filasFiltradas.filter((f) => f.modulo === "dinamico")} puedeReservar={puedeReservar} soloAcom={fAcom || null} infoPorHotel={infoPorHotel} planesInfo={planesInfo} />
          ) : modulo === "porcion_terrestre" ? (
            <PorcionTerrestreTabla filas={filasFiltradas.filter((f) => f.modulo === "porcion_terrestre")} puedeReservar={puedeReservar} soloAcom={fAcom || null} infoPorHotel={infoPorHotel} planesInfo={planesInfo} q={q.trim()} fCat={fCat} fReg={fReg} hotelesUnidad={hotelesBernalo} />
          ) : (
            <PorServicios q={q.trim()} fCat={fCat} fReg={fReg} puedeReservar={puedeReservar} />
          )}
        </>
      )}

      <p className="mt-4 text-center text-xs text-gray-400">
        Tarifas por persona por paquete, sujetas a disponibilidad. Los programas se cotizan en su moneda.
      </p>
    </div>
  );
}

// ── Módulo BLOQUEOS: elige una salida (ciclo aéreo) y ve los hoteles ───────
function PorSalida({ filas, puedeReservar, cuposPorBloqueo = {}, soloAcom = null, infoPorHotel = {}, planesInfo = {} }: { filas: FilaResumen[]; puedeReservar: boolean; cuposPorBloqueo?: Record<number, number>; soloAcom?: string | null; infoPorHotel?: InfoHotel; planesInfo?: PlanesInfo }) {
  // Cupos de una salida (un bloqueo). undefined = desconocido (no ocultar).
  const cuposDe = (f: FilaResumen): number | undefined =>
    f.bloqueo_id != null ? cuposPorBloqueo[f.bloqueo_id] : undefined;
  // Oculta salidas sin cupos disponibles (obs 4): solo si se conoce y es 0.
  const filasConCupo = useMemo(
    () => filas.filter((f) => { const c = cuposDe(f); return c === undefined || c > 0; }),
    [filas] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const salidas = useMemo(() => {
    const map = new Map<string, FilaResumen>();
    for (const f of filasConCupo) {
      const key = `${f.destino_nombre}|||${f.bloqueo_label}|||${f.fecha_ida}|||${f.empaquetado_id ?? ""}`;
      if (!map.has(key)) map.set(key, f);
    }
    return [...map.entries()].map(([key, f]) => ({ key, f }));
  }, [filasConCupo]);

  const [sel, setSel] = useState(salidas[0]?.key ?? "");
  const selFila = salidas.find((s) => s.key === sel)?.f;

  // Detalle bajo demanda (Tier 2) de la salida elegida — `selFila` viene del
  // resumen (sin niño/niño2/infante); la tabla pivotada necesita la matriz
  // completa de ESA salida puntual, pero SOLO de los combos que el filtro
  // activo (búsqueda/categoría/régimen de TarifarioPublic — ya aplicado
  // sobre `filas`, la prop de este componente) sigue dejando visibles.
  //
  // ⚠️ Ronda 6, ítem 2: la versión anterior acotaba SOLO por
  // `bloqueo_id`/`salida_id` — un id estructural exacto, pero sin ningún
  // filtro adicional — así que abrir una salida devolvía TODOS sus hoteles/
  // categorías/regímenes aunque el usuario ya hubiera buscado por texto o
  // elegido una categoría/régimen puntual. `combosSalida` (derivado de
  // `filasConCupo`, que YA es exactamente el conjunto de combos visibles
  // para el módulo bloqueo/dinámico bajo el filtro activo) se declara como
  // alcance obligatorio — la Server Action lo usa como allow-list
  // autoritativo (post-filtra, no solo un hint de consulta).
  const moduloSel = selFila?.modulo as "bloqueo" | "dinamico" | undefined;
  const combosSalida = useMemo(() => {
    if (!selFila) return [];
    return moduloSel === "bloqueo"
      ? filasConCupo.filter((f) => f.bloqueo_id === selFila.bloqueo_id)
      : filasConCupo.filter((f) => f.salida_id === selFila.salida_id);
  }, [filasConCupo, moduloSel, selFila]);
  const claveDetalle =
    moduloSel === "bloqueo" && selFila?.bloqueo_id != null ? claveDetalleSalida("bloqueo", selFila.bloqueo_id, combosSalida)
      : moduloSel === "bloqueo" && selFila?.empaquetado_id != null ? claveDetalleEmpaquetado(selFila.empaquetado_id, combosSalida)
      : moduloSel === "dinamico" && selFila?.salida_id != null ? claveDetalleSalida("dinamico", selFila.salida_id, combosSalida)
      : null;
  const [detalle, reintentarDetalle] = useDetalleTabla(claveDetalle, () =>
    moduloSel === "bloqueo"
      ? (selFila!.bloqueo_id != null
        ? obtenerDetalleSalida({ modulo: "bloqueo", bloqueoId: selFila!.bloqueo_id, combos: combosSalida })
        : obtenerDetalleSalida({ modulo: "bloqueo", empaquetadoId: selFila!.empaquetado_id, combos: combosSalida }))
      : obtenerDetalleSalida({ modulo: "dinamico", salidaId: selFila!.salida_id, combos: combosSalida })
  );
  // Solo las filas de la salida elegida (un empaquetado distinto con las mismas fechas es otra oferta).
  const filasSalida = useMemo(
    () => (detalle?.estado === "ok" ? detalle.filas.filter((f) => (f.empaquetado_id ?? null) === (selFila?.empaquetado_id ?? null)) : []),
    [detalle, selFila],
  );
  const rows = useMemo(() => pivotar(filasSalida), [filasSalida]);
  // #90: UNA cotización por hotel de la salida elegida (no de las demás), con concurrencia limitada.
  const { entradas, claveDe } = useMemo(() => {
    const porHotel = new Map<string, FilaTarifario[]>();
    for (const r of rows) {
      const k = `${r.hotel_id}|${r.paquete_id}`;
      if (!porHotel.has(k)) porHotel.set(k, []);
    }
    for (const f of filasSalida) porHotel.get(`${f.hotel_id}|${f.paquete_id}`)?.push(f);
    const lista: { clave: string; input: Record<string, unknown> }[] = [];
    const mapa = new Map<string, string>();
    for (const [k, fs2] of porHotel) {
      const e = fs2[0]?.paquete_id != null && fs2[0]?.hotel_id != null ? entradaSalida(fs2, fs2[0].paquete_id, fs2[0].hotel_id) : null;
      if (!e) continue;
      const clave = `${e.clave}|${k}`;
      lista.push({ clave, input: e.input });
      mapa.set(k, clave);
    }
    return { entradas: lista, claveDe: mapa };
  }, [rows, filasSalida]);
  const cotizaciones = useCotizacionesHoteles({ entradas });
  const vivo = (r: Pivotada): FilaVivo => {
    const clave = claveDe.get(`${r.hotel_id}|${r.paquete_id}`);
    if (!clave) return { estado: "sin" };
    const c = cotizaciones.de(clave);
    if (c.estado === "cargando") return c;
    if (c.estado === "error") return { estado: "error", mensaje: c.mensaje, reintentar: () => cotizaciones.reintentar(clave) };
    const combo = c.cot.combos.find((x) => x.categoria === r.categoria && x.regimen === r.regimen);
    return combo ? { estado: "ok", precios: combo.precios, preciosMenor2: combo.preciosMenor2, descuento: combo.descuento, promocion: combo.promocion ?? null } : { estado: "sin" };
  };

  return (
    <div className="space-y-4">
      {/* Lista de salidas (horizontal) */}
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Salidas</p>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {salidas.map(({ key, f }) => (
            <button
              key={key}
              type="button"
              onClick={() => setSel(key)}
              className="shrink-0 rounded-lg border px-3 py-2 text-left text-sm transition-colors"
              style={
                sel === key
                  ? { borderColor: "var(--brand-accent)", backgroundColor: "rgba(38,187,217,0.08)" }
                  : { borderColor: "#e5e7eb", backgroundColor: "white" }
              }
            >
              <span className="block whitespace-nowrap font-medium text-gray-800">{f.destino_nombre ?? "—"}</span>
              <span className="block whitespace-nowrap text-xs text-gray-500">
                {fmtFecha(f.fecha_ida)} → {fmtFecha(f.fecha_regreso)} · {f.noches}N
              </span>
              <span className="block whitespace-nowrap text-[11px] text-gray-400">{f.bloqueo_label}</span>
              {(() => { const c = cuposDe(f); return c !== undefined ? (
                <span className="mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ backgroundColor: "rgba(102,181,150,0.18)", color: "var(--brand-success)" }}>
                  {c} cupo(s) disponible(s)
                </span>
              ) : null; })()}
            </button>
          ))}
        </div>
      </div>

      {/* Tabla horizontal */}
      <div className="min-w-0">
        {selFila && (
          <p className="mb-2 text-sm text-gray-600">
            <b style={{ color: "var(--brand-primary)" }}>{selFila.destino_nombre}</b> ·{" "}
            {fmtFecha(selFila.fecha_ida)} → {fmtFecha(selFila.fecha_regreso)} ({selFila.noches} noches)
          </p>
        )}
        {detalle?.estado === "ok" ? (
          <TablaHorizontal rows={rows} vivo={vivo} puedeReservar={puedeReservar} soloAcom={soloAcom} infoPorHotel={infoPorHotel} planesInfo={planesInfo} />
        ) : (
          <EstadoCargaTabla detalle={detalle} onReintentar={reintentarDetalle} />
        )}
      </div>
    </div>
  );
}

// ── Módulo PORCIÓN TERRESTRE (#102): buscador externo + matriz del paquete ─────
// El buscador es el MISMO de Vista Booking (mismas entradas, mismo motor: una sola llamada a \`buscarHoteles\`
// para todo el destino). Con una búsqueda vigente la tabla muestra SUS resultados (estadía + una noche adicional);
// sin ella, la matriz de tarifas por paquete de siempre. Los hoteles por unidad se evalúan en la misma búsqueda (una acción más por clic) y la tabla los muestra en su propia sección, por habitación.
function PorcionTerrestreTabla({ filas, puedeReservar, soloAcom = null, infoPorHotel = {}, planesInfo = {}, q, fCat, fReg, hotelesUnidad = [] }: {
  filas: FilaResumen[]; puedeReservar: boolean; soloAcom?: string | null; infoPorHotel?: InfoHotel; planesInfo?: PlanesInfo; q: string; fCat: string; fReg: string; hotelesUnidad?: HotelBernaloDescubierto[];
}) {
  const [busqueda, setBusqueda] = useState<EstadoBusquedaPorcion | null>(null);
  const [buscando, setBuscando] = useState(false);
  // O4: «extender el regreso 1 noche» reutiliza el mecanismo de sugerencias del buscador: aplica ida/regreso, conserva destino, habitaciones, viajeros y filtros, y repite UNA búsqueda por clic (nonce).
  const [extension, setExtension] = useState<(SugerenciaFecha & { nonce: number }) | null>(null);
  // Owner 2026-11-18: la unión persona + unidad es la MISMA de Vista Booking; con `[]` un destino que solo existe por hoteles de unidad (CARTAGENA U1) nunca se podía elegir en la tabla.
  const destinos = useMemo(() => destinosPorcionPublica(filas, hotelesUnidad), [filas, hotelesUnidad]);
  return (
    <div className="space-y-4">
      <BuscadorBooking modo="tabla" destinos={destinos} onBusqueda={setBusqueda} onPendingChange={setBuscando} sugerenciaPedida={extension} />
      {busqueda?.avisoUnidad && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">{busqueda.avisoUnidad}</p>}
      {!!busqueda?.enRevision?.length && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800" data-testid="hoteles-en-revision">
          <p className="font-medium">{busqueda.enRevision.length === 1 ? "1 hotel no se pudo cotizar" : `${busqueda.enRevision.length} hoteles no se pudieron cotizar`} con estas edades de menores:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {busqueda.enRevision.map((h) => (
              <li key={`${h.paqueteId}-${h.hotelId}`}>{h.motivo ?? `${h.hotelNombre ?? "Un hotel"}: su configuración de edades de niño/infante es ambigua o está incompleta y requiere revisión.`}</li>
            ))}
          </ul>
        </div>
      )}
      {buscando ? (
        <p className="py-8 text-center text-sm text-gray-400" role="status">Buscando tarifas…</p>
      ) : busqueda ? (
        <TablaResultadosBusqueda
          estado={busqueda} q={q} fCat={fCat} fReg={fReg} puedeReservar={puedeReservar} extendiendo={buscando}
          onExtenderRegreso={(e) => setExtension({ fechaIda: e.fechaIda, fechaRegreso: e.fechaRegreso, noches: e.noches, etiqueta: "Regreso extendido 1 noche", nonce: (extension?.nonce ?? 0) + 1 })}
          hotelExtras={(id) => (
            <>
              <CategoriaInline info={infoPorHotel[id]} />
              <AdultsOnlyBadge info={infoPorHotel[id]} />
              <PetFriendlyBadge info={infoPorHotel[id]} />
              {rangoEdades(infoPorHotel[id]) && <span className="mt-0.5 block text-[11px] font-normal text-gray-400">{rangoEdades(infoPorHotel[id])}</span>}
            </>
          )}
        />
      ) : (
        <PorPaquete filas={filas} puedeReservar={puedeReservar} soloAcom={soloAcom} infoPorHotel={infoPorHotel} planesInfo={planesInfo} conNocheAdicional />
      )}
    </div>
  );
}

// ── Módulo PORCIÓN TERRESTRE: elige un paquete ─────────────────────────────
function PorPaquete({ filas, puedeReservar, soloAcom = null, infoPorHotel = {}, planesInfo = {}, conNocheAdicional = false }: { filas: FilaResumen[]; puedeReservar: boolean; soloAcom?: string | null; infoPorHotel?: InfoHotel; planesInfo?: PlanesInfo; conNocheAdicional?: boolean }) {
  const paquetes = useMemo(() => {
    const map = new Map<string, FilaResumen>();
    for (const f of filas) {
      const key = `${f.paquete_nombre}`;
      if (!map.has(key)) map.set(key, f);
    }
    return [...map.entries()].map(([key, f]) => ({ key, f }));
  }, [filas]);

  const [sel, setSel] = useState(paquetes[0]?.key ?? "");
  const selFila = paquetes.find((p) => p.key === sel)?.f;

  // Detalle bajo demanda (Tier 2), acotado por `paquete_id` + el alcance de
  // combos visible bajo el filtro activo (búsqueda/categoría/régimen) —
  // mismo criterio y mismo defecto corregido que `PorSalida` (ronda 6, ítem
  // 2): la versión anterior solo acotaba por `paquete_id`, así que abrir un
  // paquete devolvía TODAS sus categorías/regímenes sin importar el filtro.
  // `filas` (la prop de este componente) ya es exactamente el conjunto de
  // combos porción-terrestre visibles bajo ese filtro.
  const combosPaquete = useMemo(
    () => (selFila?.paquete_id != null ? filas.filter((f) => f.paquete_id === selFila.paquete_id) : []),
    [filas, selFila]
  );
  const claveDetalle = selFila?.paquete_id != null ? claveDetallePaquete(selFila.paquete_id, combosPaquete) : null;
  const [detalle, reintentarDetalle] = useDetalleTabla(claveDetalle, () =>
    obtenerDetallePaquete({ paqueteId: selFila!.paquete_id, combos: combosPaquete })
  );
  const rows = useMemo(() => pivotar(detalle?.estado === "ok" ? detalle.filas : []), [detalle]);

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Paquetes</p>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {paquetes.map(({ key, f }) => (
            <button
              key={key}
              type="button"
              onClick={() => setSel(key)}
              className="shrink-0 rounded-lg border px-3 py-2 text-left text-sm transition-colors"
              style={
                sel === key
                  ? { borderColor: "var(--brand-accent)", backgroundColor: "rgba(38,187,217,0.08)" }
                  : { borderColor: "#e5e7eb", backgroundColor: "white" }
              }
            >
              <span className="block whitespace-nowrap font-medium text-gray-800">{f.paquete_nombre}</span>
              <span className="block whitespace-nowrap text-xs text-gray-500">{f.destino_nombre} · {f.noches}N</span>
            </button>
          ))}
        </div>
      </div>
      <div className="min-w-0">
        {conNocheAdicional && selFila && (
          <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h3 className="text-sm font-bold text-slate-800">Paquete de {selFila.noches} noche{selFila.noches === 1 ? "" : "s"}</h3>
            <span className="text-[11px] uppercase tracking-wide text-slate-400">Tarifa por persona para las {selFila.noches} noches del paquete</span>
          </div>
        )}
        {detalle?.estado === "ok" ? (
          <TablaHorizontal rows={rows} referencia puedeReservar={puedeReservar} soloAcom={soloAcom} infoPorHotel={infoPorHotel} planesInfo={planesInfo} />
        ) : (
          <EstadoCargaTabla detalle={detalle} onReintentar={reintentarDetalle} />
        )}
      </div>
      {conNocheAdicional && (
        <section aria-labelledby="sec-noche-info" className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3" data-testid="noche-adicional-info">
          <h3 id="sec-noche-info" className="text-sm font-bold text-slate-800">Una noche adicional</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
            El valor de UNA noche más depende de la fecha de esa noche (temporada, grupo de días y promociones), por eso no hay un precio único.
            Elige las fechas de la estadía, las habitaciones y los viajeros en el buscador de arriba: la tabla mostrará, como <b>valor referencial</b>, lo que cambia al sumar
            la noche del día de regreso. Ese valor no se suma a ningún total: para reservar con una noche más se recalcula la estadía completa.
          </p>
        </section>
      )}
    </div>
  );
}

// ── Módulo SERVICIOS ───────────────────────────────────────────────────────
// Detalle bajo demanda (Tier 2): el resumen no trae escalas por rango de pax
// ni descripción/recargo por fila — se pide la matriz completa de servicios
// UNA vez al entrar a esta pestaña (acotada por módulo=servicios, nunca junto
// a la matriz de hoteles). `q`/`fCat`/`fReg` se aplican aquí, sobre las filas
// YA completas — igual que antes se aplicaban sobre `filas` (el prop, ya
// filtrado) antes de llegarle a este componente.
function PorServicios({ q, fCat, fReg, puedeReservar = false }: { q: string; fCat: string; fReg: string; puedeReservar?: boolean }) {
  const [detalle, reintentarDetalle] = useDetalleTabla("servicios", () => obtenerDetalleServicios());
  if (detalle === null || detalle.estado === "cargando" || detalle.estado === "error") {
    return <EstadoCargaTabla detalle={detalle} onReintentar={reintentarDetalle} />;
  }
  const filas = detalle.filas.filter((f) => coincideFiltro(f, q, fCat, fReg));
  if (!filas.length) return <p className="py-12 text-center text-sm text-gray-400">No hay servicios publicados.</p>;
  // Agrupa por paquete → servicio
  const porPaquete = new Map<number, FilaTarifario[]>();
  for (const f of filas) {
    const k = f.paquete_id ?? -1;
    const arr = porPaquete.get(k) ?? [];
    arr.push(f);
    porPaquete.set(k, arr);
  }
  return (
    <div className="space-y-5">
      {[...porPaquete.entries()].map(([pid, rows]) => {
        const servicios = new Map<string, FilaTarifario[]>();
        for (const f of rows) {
          const arr = servicios.get(f.servicio_nombre ?? "—") ?? [];
          arr.push(f);
          servicios.set(f.servicio_nombre ?? "—", arr);
        }
        const f0 = rows[0];
        return (
          <div key={pid}>
            <div className="mb-1 flex items-center justify-between">
              <p className="text-sm font-semibold" style={{ color: "var(--brand-primary)" }}>{f0.paquete_nombre ?? "Servicios"}</p>
              {puedeReservar && pid > 0 && (
                <Link href={`/dashboard/reservar/nuevo?paquete=${pid}&modulo=servicios`} className="text-xs font-medium" style={{ color: "var(--brand-accent)" }}>
                  Reservar →
                </Link>
              )}
            </div>
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <table className="w-full text-sm">
                <tbody>
                  {[...servicios.entries()].map(([nombre, srows]) => {
                    const esGrupo = (srows[0].tipo_tarifa ?? "persona") === "grupo";
                    const escalas = [...srows].sort((a, b) => (a.pax_desde ?? 0) - (b.pax_desde ?? 0));
                    const descripcion = srows[0].descripcion?.trim() || "";
                    const recargo = Math.max(Number(srows[0].recargo_individual) || 0, 0);
                    return esGrupo ? (
                      escalas.map((e, i) => (
                        <tr key={`${nombre}-${i}`} className="border-t border-gray-100">
                          <td className="px-3 py-1.5 font-medium text-gray-800">
                            {i === 0 ? nombre : ""}
                            {i === 0 && descripcion && <div className="text-xs font-normal text-gray-500">{descripcion}</div>}
                          </td>
                          <td className="px-3 py-1.5 text-gray-500">{e.pax_desde}–{e.pax_hasta} pax</td>
                          <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: "var(--brand-primary)" }}>
                            {formatMoneda(e.precio_pvp, e.moneda)} <span className="text-xs text-gray-400">/grupo</span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr key={nombre} className="border-t border-gray-100">
                        <td className="px-3 py-1.5 font-medium text-gray-800">
                          {nombre}
                          {descripcion && <div className="text-xs font-normal text-gray-500">{descripcion}</div>}
                          {recargo > 0 && <div className="text-xs font-normal text-amber-600">+{formatMoneda(recargo, srows[0].moneda)} si viaja 1 pax (recargo individual)</div>}
                        </td>
                        <td className="px-3 py-1.5 text-gray-500">Por persona</td>
                        <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: "var(--brand-primary)" }}>
                          {formatMoneda(srows[0].precio_pvp, srows[0].moneda)} <span className="text-xs text-gray-400">/persona</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function reservarHref(r: Pivotada): string {
  const p = new URLSearchParams();
  if (r.paquete_id != null) p.set("paquete", String(r.paquete_id));
  if (r.hotel_id != null) p.set("hotel", String(r.hotel_id));
  if (r.bloqueo_id != null) p.set("bloqueo", String(r.bloqueo_id));
  if (r.empaquetado_id != null) p.set("empaquetado", String(r.empaquetado_id));
  if (r.salida_id != null) p.set("salida", String(r.salida_id));
  p.set("modulo", r.modulo);
  return `/dashboard/reservar/nuevo?${p.toString()}`;
}

export function TablaHorizontal({ rows, vivo, referencia = false, puedeReservar = false, soloAcom = null, infoPorHotel = {}, planesInfo = {} }: { rows: Pivotada[]; /** Precio calculado por fila (salida con fechas); sin él, el importe es el publicado. */ vivo?: (r: Pivotada) => FilaVivo; /** Importes publicados SIN fechas: son una referencia, no el precio de una promoción. */ referencia?: boolean; puedeReservar?: boolean; soloAcom?: string | null; infoPorHotel?: InfoHotel; planesInfo?: PlanesInfo }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // Filtro de acomodación: restringe las columnas a esa acomodación y deja solo
  // las filas (hotel/categoría/régimen) que tienen tarifa en ella.
  const cols = soloAcom ? COLS.filter(([k]) => k === soloAcom) : COLS;
  const rowsVisibles = soloAcom ? rows.filter((r) => r.precios[soloAcom] != null) : rows;

  if (!rowsVisibles.length) return <p className="py-8 text-center text-sm text-gray-400">Sin tarifas para esta selección.</p>;

  // Agrupa por hotel conservando el orden
  const byHotel = new Map<string, Pivotada[]>();
  for (const r of rowsVisibles) {
    const arr = byHotel.get(r.hotel) ?? [];
    arr.push(r);
    byHotel.set(r.hotel, arr);
  }

  function toggle(hotel: string) {
    setExpanded((prev) => {
      const n = new Set(prev);
      if (n.has(hotel)) n.delete(hotel);
      else n.add(hotel);
      return n;
    });
  }

  return (
    // #102: anchos de columna coherentes (hotel/categoría/alimentación fijos, el resto repartido por igual), precios
    // alineados a la derecha con cifras tabulares y, bajo el ancho útil del contenedor, cada fila se apila como tarjeta
    // (mismo patrón ResponsiveTableShell que el resto del sistema) en vez de recortar columnas.
    <ResponsiveTableShell minWidth={760} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      {referencia && (
        <p data-testid="tabla-referencia" className="border-b border-gray-100 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          Importes publicados de referencia, sin fechas. Las promociones (EBB / Long Stay) se calculan al elegir fechas concretas en Vista Booking.
        </p>
      )}
      <table className="w-full min-w-[760px] table-fixed text-sm">
        <colgroup>
          <col className="w-[24%]" /><col className="w-[12%]" /><col className="w-[10%]" />
          {cols.map(([k]) => <col key={k} />)}
        </colgroup>
        <thead>
          <tr className="bg-gray-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <th className="px-3 py-2.5">Hotel</th>
            <th className="px-3 py-2.5">Categoría</th>
            <th className="px-3 py-2.5">Alimentación</th>
            {cols.map(([k, label]) => (
              <th key={k} className="px-3 py-2.5 text-right">{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...byHotel.entries()].map(([hotel, hrows]) => {
            const isOpen = expanded.has(hotel);
            const visibles = isOpen ? hrows : hrows.slice(0, 1);
            const ocultas = hrows.length - 1;
            return (
              <Fragment key={hotel}>
                {visibles.map((r, i) => {
                  const v = vivo?.(r);
                  const precios = v?.estado === "ok" ? v.precios : r.precios;
                  const preciosMenor2 = v?.estado === "ok" ? v.preciosMenor2 : r.preciosMenor2;
                  const listo = !vivo || v?.estado === "ok";
                  return (
                  <tr key={`${hotel}-${i}`} className={i === 0 ? "border-t border-gray-200" : "border-t border-gray-100"}>
                    <td className="px-3 py-2.5 align-top font-medium text-gray-800" data-label="">
                      {i === 0 ? <span className="font-semibold text-slate-800">{r.hotel}</span> : <span className="text-slate-500">{r.hotel}</span>}
                      {i === 0 && r.hotel_id != null && <CategoriaInline info={infoPorHotel[r.hotel_id]} />}
                      {i === 0 && r.hotel_id != null && <AdultsOnlyBadge info={infoPorHotel[r.hotel_id]} />}
                      {i === 0 && r.hotel_id != null && <PetFriendlyBadge info={infoPorHotel[r.hotel_id]} />}
                      {i === 0 && r.hotel_id != null && rangoEdades(infoPorHotel[r.hotel_id]) && (
                        <span className="mt-0.5 block text-[11px] font-normal text-gray-400">{rangoEdades(infoPorHotel[r.hotel_id])}</span>
                      )}
                      {i === 0 && r.hotel_id != null && notasNinoInfante(infoPorHotel[r.hotel_id]) && (
                        <span className="mt-0.5 block text-[11px] font-normal text-amber-600">{notasNinoInfante(infoPorHotel[r.hotel_id])}</span>
                      )}
                      {i === 0 && listo && puedeReservar && r.paquete_id != null && r.hotel_id != null && (
                        <Link href={reservarHref(r)} className="mt-0.5 block text-xs font-normal" style={{ color: "var(--brand-accent)" }}>
                          Reservar →
                        </Link>
                      )}
                      {i === 0 && listo && puedeReservar && (
                        <BriefFlyerButton
                          className="mt-0.5 block"
                          datos={{
                            destino: r.destino, hotel: r.hotel, categoria: r.categoria, regimen: r.regimen,
                            noches: r.noches, precios,
                            edadNino: r.hotel_id != null ? rangoEdades(infoPorHotel[r.hotel_id]) : null,
                          }}
                        />
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top text-gray-600" data-label="Categoría">
                      {r.categoria}
                      {v?.estado === "ok" && v.descuento && <div className="mt-1"><EtiquetaDescuentoHotel descuento={v.descuento} className="rounded-lg! whitespace-normal" /></div>}
                      {v?.estado === "ok" && v.promocion && <div className="mt-1"><EtiquetaPromocionHotel promocion={v.promocion} /></div>}
                      {/* El estado va junto a la categoría (siempre visible), no al final de una tabla que en móvil se desplaza. */}
                      {v && v.estado !== "ok" && (
                        <div data-testid="fila-sin-precio" className="mt-1 max-w-[11rem] whitespace-normal text-xs text-gray-500">
                          {v.estado === "cargando" && "Calculando el precio de esta salida…"}
                          {v.estado === "sin" && "Sin precio calculado para esta combinación."}
                          {v.estado === "error" && (
                            <span role="alert"><span className="text-red-600">{v.mensaje}</span>{" "}
                              <button type="button" onClick={v.reintentar} className="font-medium" style={{ color: "var(--brand-accent)" }}>Reintentar</button></span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top text-gray-600" data-label="Alimentación">
                      <RegimenInfo codigo={r.regimen} info={planesInfo[(r.regimen ?? "").trim().toUpperCase()]} />
                    </td>
                    {v && v.estado !== "ok" ? (
                      <td colSpan={cols.length} className="px-3 py-2 text-center text-gray-300" data-label="">—</td>
                    ) : cols.map(([k, label]) => {
                      // En habitaciones, 0 = no aplica (no gratis) → "—". En niños
                      // (nino/nino2) e infante el 0 es válido (gratis) y sí se muestra.
                      const esRoom = k !== "nino" && k !== "nino2" && k !== "infante";
                      // Infante = menor de 2 años: su precio (fee de vuelo + servicios de
                      // infante), no el de un niño de 2 años clasificado infante por el hotel.
                      const v = k === "infante" ? (preciosMenor2?.infante ?? precios.infante) : precios[k];
                      const mostrar = v != null && (!esRoom || v > 0);
                      return (
                        <td key={k} className="px-3 py-2.5 text-right align-top tabular-nums" data-label={label}>
                          {mostrar ? (
                            <span style={{ color: "var(--brand-primary)" }}>{formatMoneda(v, r.moneda)}</span>
                          ) : (
                            <span className="text-gray-300">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  );
                })}
                {ocultas > 0 && (
                  <tr>
                    <td colSpan={3 + cols.length} className="px-3 pb-2 pt-0.5" data-label="">
                      <button
                        type="button"
                        onClick={() => toggle(hotel)}
                        className="text-xs font-medium"
                        style={{ color: "var(--brand-accent)" }}
                      >
                        {isOpen ? "Ver menos" : `Ver ${ocultas} opción${ocultas > 1 ? "es" : ""} más de ${hotel} →`}
                      </button>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {cols.some(([k]) => k === "infante") && (
        <p className="border-t border-gray-100 px-3 py-2 text-[11px] text-gray-500">
          Infante: menor de 2 años; en el vuelo paga solo su fee de infante y en cada servicio su precio de infante.
          Desde los 2 años, el vuelo y los servicios se cobran como adulto (el hotel aplica su propia edad de niño e infante).
        </p>
      )}
    </ResponsiveTableShell>
  );
}

// ── Programas (circuitos) — vista de cards flotantes con filtro de destino ────
function PorProgramas({ programas, puedeReservar = false }: { programas: ProgramaResumen[]; puedeReservar?: boolean }) {
  const [destino, setDestino] = useState("");
  const [transporte, setTransporte] = useState<"" | "aereo" | "terrestre" | "ninguno">("");

  // Destinos del filtro: SOLO los destinos fijos asignados a los programas (migración
  // 213), nunca las ciudades del circuito.
  const destinos = useMemo(() => destinosParaFiltro(programas), [programas]);

  const filtrados = useMemo(
    () =>
      programas.filter((p) => {
        if (destino && String(p.destino?.id ?? "") !== destino) return false;
        if (transporte && p.tipo_transporte !== transporte) return false;
        return true;
      }),
    [programas, destino, transporte]
  );

  if (!programas.length) {
    return <p className="py-12 text-center text-gray-400">No hay programas publicados.</p>;
  }

  return (
    <div>
      {/* Barra de filtros */}
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-500">Destino</label>
          <select
            value={destino}
            onChange={(e) => setDestino(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">Todos los destinos</option>
            {destinos.map((d) => (
              <option key={d.id} value={String(d.id)}>{d.nombre}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-500">Traslado</label>
          <div className="flex flex-wrap gap-1">
            {([["", "Todos", null], ["aereo", "Con aéreo", Plane], ["terrestre", "Salida terrestre", Bus], ["ninguno", "Porción terrestre", null]] as const).map(([v, l, Icon]) => (
              <button
                key={v}
                type="button"
                onClick={() => setTransporte(v)}
                className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-medium transition-all"
                style={
                  transporte === v
                    ? { borderColor: "var(--brand-primary)", color: "var(--brand-primary)", backgroundColor: "rgba(29,124,154,0.08)" }
                    : { borderColor: "#e5e7eb", color: "#6b7280" }
                }
              >
                {Icon && <Icon size={12} />}{l}
              </button>
            ))}
          </div>
        </div>
        <span className="ml-auto self-center text-xs text-gray-400">{filtrados.length} programa(s)</span>
      </div>

      {filtrados.length === 0 ? (
        <p className="py-12 text-center text-gray-400">No hay programas para ese filtro.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtrados.map((p, i) => (
            <div
              key={p.id}
              className="flex flex-col justify-between overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm transition-all hover:-translate-y-0.5 hover:border-[var(--brand-primary)] hover:shadow-lg"
            >
          <Link href={`/tarifario/programa/${p.id}`} className="block">
            {p.portada_url ? (
              <div className="relative h-40 w-full bg-gray-100">
                <ImagenCatalogo src={p.portada_url} alt={p.nombre} prioridad={i === 0} />
              </div>
            ) : (
              // Portada por defecto: degradado de marca con el nombre del programa.
              <div className="bg-brand-gradient flex h-40 w-full items-end p-4">
                <span className="text-sm font-semibold leading-tight text-white drop-shadow">{p.nombre}</span>
              </div>
            )}
            <div className="p-5 pb-0">
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-gray-800">{p.nombre}</div>
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                  style={
                    p.tipo_transporte === "aereo"
                      ? { backgroundColor: "rgba(29,124,154,0.12)", color: "var(--brand-primary)" }
                      : p.tipo_transporte === "terrestre"
                        ? { backgroundColor: "rgba(102,181,150,0.15)", color: "var(--brand-success)" }
                        : { backgroundColor: "#f3f4f6", color: "#6b7280" }
                  }
                >
                  {p.tipo_transporte === "aereo" ? (
                    <><Plane size={11} /> Con aéreo</>
                  ) : p.tipo_transporte === "terrestre" ? (
                    <><Bus size={11} /> Salida terrestre</>
                  ) : (
                    "Porción terrestre"
                  )}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-gray-500">
                {p.subtitulo ?? ""}
                {p.dias ? ` · ${p.dias} días / ${p.noches ?? ""} noches` : ""}
              </p>
            </div>
          </Link>
          <div className="px-5 pb-5 pt-0">
          <div className="mt-3 flex items-end justify-between">
            {p.desde_pvp != null ? (
              <div>
                <div className="text-xs text-gray-400">desde</div>
                <div className="text-lg font-semibold" style={{ color: "var(--brand-primary)" }}>
                  {formatMoneda(p.desde_pvp, p.moneda)}
                </div>
                <div className="text-[10px] text-gray-400">por persona</div>
              </div>
            ) : (
              <span className="text-sm text-gray-400">Consultar</span>
            )}
            <div className="flex items-center gap-3">
              <Link href={`/tarifario/programa/${p.id}`} className="text-xs font-medium" style={{ color: "var(--brand-accent)" }}>
                Ver
              </Link>
              {puedeReservar && (
                <Link
                  href={`/dashboard/reservar/programa/${p.id}`}
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  Reservar →
                </Link>
              )}
            </div>
          </div>
          </div>
        </div>
          ))}
        </div>
      )}
    </div>
  );
}
