"use client";

import { DateInput } from "@/components/ui/DateInput";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoneda, formatMonedaDocumento, calcularEdad } from "@/lib/utils";
import { paxDeAcomodacion, textoEdadesHotel } from "@/lib/acomodaciones";
import { esInfantePorEdad } from "@/lib/reservar/pasajeros";
import { truncarPasajeros, recalcularVinculosPorEdad } from "@/lib/reservar/pasajerosFilas";
import { OpcionesTipoDoc } from "@/components/personas/OpcionesTipoDoc";
import { aplicarCopiaTitular, copiaVigente, deshacerCopiaTitular, type CopiaTitular } from "@/lib/personas/copiaTitular";
import { BotonCopiarTitular } from "@/components/pasajeros/BotonCopiarTitular";
import { BuscarTitular } from "@/components/personas/BuscarTitular";
import { BuscarPasajeroDocumento } from "@/components/pasajeros/BuscarPasajeroDocumento";
import { reservarPrograma, terminosB2BPrograma, cotizarServiciosPrograma, calcularCotizacionPrograma, guardarCotizacionPrograma, type CotizacionServiciosPrograma, type VistaClienteCotizacion } from "../../actions";
import { TerminosB2BAsistido, type TerminosVisibles } from "@/components/cotizacion/TerminosB2BAsistido";
import { TerminosB2BDirecto } from "@/components/cotizacion/TerminosB2BDirecto";
import type { ComisionProgramaB2B, ComisionProgramaConfirmada, CambioComisionPrograma } from "@/lib/programas/comisionB2BPrograma";
import { BannerCambioComisionPrograma } from "@/components/programas/BannerCambioComisionPrograma";
import { blackoutQueAplica, mensajeBlackout, type BlackoutPrograma } from "@/lib/programas/blackouts409";
import { rangoViajeConTraslados, trasladosDeItinerario } from "@/lib/programas/trasladosFechas";
import type { AliadoListado } from "@/lib/cotizacion/asistidaB2BServidor";
import type { ModoCompra } from "@/lib/reservar/comisionReserva";
import { validarTrmCosto } from "@/lib/finanzas/costoTrmCarrito";
import { MENSAJE_TARIFA_NO_DISPONIBLE } from "@/lib/programas/tarifaPublica461";
import { totalDesdePrecios, cotizarEstanciaDesdePvp, resolverBaseHotel, type CambioPrecioPrograma, type TablaHotelPvp } from "@/lib/programas/precioReserva57";
import { queryStringDeSeleccion } from "@/lib/programas/seleccionPreviaUrl";
import {
  CLAVES_TARIFA,
  ETIQUETA_MODALIDAD,
  ETIQUETA_UNIDAD,
  MAX_NOCHES_ADICIONALES,
  MODALIDADES_SERVICIOS,
  fechaLegible,
  fechaRegresoEstancia,
  itinerarioConNochesExtra,
  validarItinerarioCompleto,
  type DiaItinerario,
  type ModalidadServicios,
} from "@/lib/programas/estanciaHotel88";

// Pax que cubre 1 habitación (Doble=2, Triple=3, Cuádruple=4, Sencilla=1).
const paxPorHab = (a: string) => paxDeAcomodacion(a);

export type CategoriaReserva = {
  id: number;
  nombre: string;
  /** `pvp` = tarifa del programa (cálculo y conciliación); `pvpPublico` = `pvp` + asistencia por día cuando aplica (lo que se muestra por persona). */
  precios: { acomodacion: string; pvp: number | null; pvpPublico?: number | null; bajoSolicitud: boolean }[];
  noches?: number | null;       // solo modo salida
  fechaSugerida?: string | null; // solo modo salida (fecha_desde)
};

const ACOM_LABEL: Record<string, string> = { sencilla: "Sencilla", doble: "Doble", triple: "Triple", cuadruple: "Cuádruple", nino: "Niño" };
const lbl = "mb-1 block text-xs font-medium text-gray-600";
const sel = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm";

type Pasajero = {
  nombres: string; apellidos: string; tipoDoc: string; numeroDoc: string; fechaNacimiento: string; nacionalidad: string;
  // Posición (0-based) del adulto responsable — solo aplica si este
  // pasajero resulta infante por fecha de nacimiento real (revisión de
  // alto riesgo — B1).
  responsableIndex?: number | null;
};
const pasajeroVacio = (): Pasajero => ({ nombres: "", apellidos: "", tipoDoc: "CC", numeroDoc: "", fechaNacimiento: "", nacionalidad: "Colombiana" });

export function ProgramaReservaForm({
  programaId,
  moneda,
  dias,
  vigenciaDesde,
  vigenciaHasta,
  categorias,
  asesores,
  modoSalida = false,
  edadNinoMin = 2,
  edadNinoMax = 11,
  edadInfanteMax = 1,
  hoteles,
  nochesIncluidas = null,
  errorPrograma = null,
  itinerario = [],
  aliados = [],
  blackouts = [],
  errorItinerarioPrograma = null,
  serviciosPrograma = [],
  asistenciaDiariaPvp = false,
  modo = "reserva",
  contextoCotizacion = "publico",
  precarga,
  seleccionInicial,
  soloPreview = false,
}: {
  /** #461: conversión de una cotización guardada — la selección y el cliente vienen precargados; `cambio` = el precio de hoy difiere del cotizado y exige reconfirmación EXPRESA. */
  precarga?: {
    cotizacionId: number; categoriaId: number; paxPorAcom: Record<string, number>; ninos: number; infantes: number; fechaIda: string;
    estancia?: { hotelId: number; modalidad: ModalidadServicios; nochesAdicionales: number }; serviciosAdicionales: number[];
    cliente: { nombres: string; apellidos: string; telefono: string; email: string };
    b2b?: { tipoAsesor: "agencia" | "freelance"; aliadoId: number; modoCompra: ModoCompra };
    precioCotizado: number; cambio: { anterior: number; actual: number } | null;
    pasajeros?: { nombres: string; apellidos: string; tipoDoc: string; numeroDoc: string; fechaNacimiento: string; nacionalidad: string }[];
  };
  /**
   * #461 (corrección Codex, dic-2026 — ronda 2, item 2): solo SELECCIÓN (nunca cliente ni pasajeros) para seguir cotizando con lo mismo que ya se
   * eligió en la vista previa de comisión (`soloPreview`) — viaja por la URL del enlace "Cotizar este programa para un cliente" y solo siembra el
   * estado inicial del formulario; el servidor vuelve a validar/recalcular todo al cotizar, igual que con cualquier otra selección manual.
   */
  seleccionInicial?: {
    categoriaId?: number; habs?: Record<string, number>; ninos?: number; infantes?: number; fechaIda?: string; serviciosSel?: number[];
    estancia?: { hotelId: number; modalidad: ModalidadServicios; nochesAdicionales: number }; modoCompra?: ModoCompra;
  };
  /**
   * #461 (corrección Codex, dic-2026 — ronda 2, item 2): vista previa de comisión DE UN ALIADO (siempre `modo="cotizacion"` + `contextoCotizacion=
   * "aliado"`) — reutiliza el MISMO formulario/cálculo completo (categoría, salida, hotel+vigencia, habitaciones, niños/infantes, servicios) en vez
   * de un motor aparte, pero sin pedir los datos del cliente ni permitir guardar nada: oculta el bloque "Datos de tu cliente" y el botón final, y
   * en su lugar ofrece seguir a la cotización real (`/portal/b2b/programas/[id]/cotizar`) con la MISMA selección ya elegida.
   */
  soloPreview?: boolean;
  /** #461: «cotizacion» = cotización personalizada (visitante o aliado B2B): sin pasajeros, sin TRM de costos, sin selector de aliado; guarda la cotización y lleva a su documento. */
  modo?: "reserva" | "cotizacion";
  contextoCotizacion?: "publico" | "aliado";
  programaId: number;
  moneda: string;
  dias: number | null;
  vigenciaDesde: string | null;
  vigenciaHasta: string | null;
  categorias: CategoriaReserva[];
  asesores: { nombre: string; email: string }[];
  modoSalida?: boolean;
  edadNinoMin?: number;
  edadNinoMax?: number;
  edadInfanteMax?: number;
  /** #88 — programa por hotel y vigencia: tablas de PVP por hotel (nunca netos). Presente = modo hotel. */
  hoteles?: TablaHotelPvp[];
  /** Noches incluidas del programa (para las fechas de las noches adicionales). */
  nochesIncluidas?: number | null;
  /** Por qué el programa no permite calcular la estancia (días/noches sin configurar o incoherentes). */
  errorPrograma?: string | null;
  /** Itinerario base del programa (para mostrar el desplazado con las noches extra). */
  itinerario?: DiaItinerario[];
  /** PR #409 — aliados ACTIVOS del catálogo (agencia/freelance) con su % vigente, para vender B2B con PVP o NETO. */
  aliados?: AliadoListado[];
  /** PR #409 — blackouts del programa (con su alcance): la misma regla de la reserva en el servidor, aplicada aquí antes de enviar. */
  blackouts?: BlackoutPrograma[];
  /** PR #409 — por qué el itinerario del programa no permite calcular ni reservar (días 1..N incompletos), en cualquier modo. */
  errorItinerarioPrograma?: string | null;
  /** #461 — servicios adicionales configurados para este programa (qué son y su origen; los importes los calcula el servidor). */
  serviciosPrograma?: { servicioId: number; nombre: string; categoria: string; origen: string }[];
  /** #461: el programa vende con «Precio de venta del proveedor» y trae asistencia por día en General: se suma como un servicio más (la calcula el servidor). */
  asistenciaDiariaPvp?: boolean;
}) {
  const router = useRouter();
  const esCot = modo === "cotizacion";
  const esAliadoCot = esCot && contextoCotizacion === "aliado";
  const modoHotel = hoteles !== undefined;
  const [categoriaId, setCategoriaId] = useState<number>(precarga?.categoriaId ?? seleccionInicial?.categoriaId ?? categorias[0]?.id ?? 0);

  const [habs, setHabs] = useState<Record<string, number>>(precarga?.paxPorAcom ?? seleccionInicial?.habs ?? {}); // habitaciones por acomodación
  const [ninos, setNinos] = useState(precarga?.ninos ?? seleccionInicial?.ninos ?? 0);
  const [infantes, setInfantes] = useState(precarga?.infantes ?? seleccionInicial?.infantes ?? 0);
  // En modo salida, la fecha va atada a la salida elegida (no es un calendario
  // libre): arranca con la de la primera salida.
  const [fechaIda, setFechaIda] = useState(() => precarga?.fechaIda ?? seleccionInicial?.fechaIda ?? (modoSalida ? (categorias[0]?.fechaSugerida ?? "") : ""));

  // #88 — hotel, modalidad de servicios y noches adicionales. La base sale de la vigencia de la
  // fecha de ENTRADA; cada noche adicional, de la vigencia de su propia fecha. Todo con las
  // MISMAS funciones puras que usa el servidor (precioReserva57 / estanciaHotel88).
  const [hotelId, setHotelId] = useState<number>(precarga?.estancia?.hotelId ?? seleccionInicial?.estancia?.hotelId ?? hoteles?.[0]?.hotel.id ?? 0);
  const [modalidad, setModalidad] = useState<ModalidadServicios>(precarga?.estancia?.modalidad ?? seleccionInicial?.estancia?.modalidad ?? "privado");
  const [adicionales, setAdicionales] = useState(precarga?.estancia?.nochesAdicionales ?? seleccionInicial?.estancia?.nochesAdicionales ?? 0);
  const [reconfirmado, setReconfirmado] = useState(false);
  // TRM de costos (pesos por dólar): solo programas por hotel en USD. La ingresa quien reserva; el servidor la exige y la congela en cada CxP.
  // #461 — servicios adicionales: elegidos por el comprador (opcionales) y su venta calculada por el servidor. Los obligatorios se agregan solos; los «incluidos en el precio base» solo se informan.
  const [serviciosSel, setServiciosSel] = useState<number[]>(precarga?.serviciosAdicionales ?? seleccionInicial?.serviciosSel ?? []);
  const [cotServ, setCotServ] = useState<{ clave: string; r: CotizacionServiciosPrograma } | null>(null);
  const hayServicios = asistenciaDiariaPvp || serviciosPrograma.some((s) => s.origen !== "incluido_en_precio_base");
  const pideTrmCosto = !esCot && moneda.toUpperCase() === "USD" && (modoHotel || (hayServicios && (asistenciaDiariaPvp || serviciosSel.length > 0 || serviciosPrograma.some((s) => s.origen === "obligatorio"))));
  const [trmCosto, setTrmCosto] = useState("");
  const tablaHotel = modoHotel ? (hoteles ?? []).find((t) => t.hotel.id === hotelId) ?? null : null;
  const baseHotel = tablaHotel && fechaIda ? resolverBaseHotel(tablaHotel.base, modalidad, fechaIda, tablaHotel.hotel.nombre) : null;
  const cat: CategoriaReserva | undefined = modoHotel
    ? {
        id: 0,
        nombre: tablaHotel ? `${tablaHotel.hotel.nombre} · ${ETIQUETA_MODALIDAD[modalidad]}` : "",
        precios: baseHotel?.ok && !baseHotel.fila.bajoSolicitud
          ? CLAVES_TARIFA.map((k) => ({ acomodacion: k, pvp: baseHotel.fila.pvp[k], pvpPublico: baseHotel.fila.pvpPublico ? baseHotel.fila.pvpPublico[k] : baseHotel.fila.pvp[k], bajoSolicitud: false }))
          : [],
      }
    : categorias.find((c) => c.id === categoriaId) ?? categorias[0];

  // Acomodaciones (excepto niño) con precio disponible
  const acomsAdulto = (cat?.precios ?? []).filter((p) => p.acomodacion !== "nino" && p.pvp != null && !p.bajoSolicitud);
  const precioNino = (cat?.precios ?? []).find((p) => p.acomodacion === "nino" && p.pvp != null && !p.bajoSolicitud)?.pvp ?? null;
  const filaNino = (cat?.precios ?? []).find((p) => p.acomodacion === "nino" && p.pvp != null && !p.bajoSolicitud);
  // `pvpPublico`: undefined = no aplica (usa `pvp`); null = SIN importe publicable (configuración de asistencia no disponible): se muestra «—», nunca el `pvp` sin asistencia como si fuera la tarifa completa.
  const publicoDe = (x: { pvp: number | null; pvpPublico?: number | null } | undefined) => (x == null ? null : x.pvpPublico !== undefined ? x.pvpPublico : x.pvp);
  const precioNinoPublico = publicoDe(filaNino);
  const tarifaNoDisponible = (cat?.precios ?? []).some((p) => p.pvp != null && !p.bajoSolicitud && publicoDe(p) == null);

  const textoEdades = textoEdadesHotel({ ninoMin: edadNinoMin, ninoMax: edadNinoMax, infMin: 0, infMax: edadInfanteMax });

  const [cliente, setCliente] = useState({ nombres: precarga?.cliente.nombres ?? "", apellidos: precarga?.cliente.apellidos ?? "", tipoDoc: "", numeroDoc: "", telefono: precarga?.cliente.telefono ?? "", email: precarga?.cliente.email ?? "" });
  const [tipoAsesor, setTipoAsesor] = useState<"interno" | "agencia" | "freelance">(precarga?.b2b?.tipoAsesor ?? "interno");
  const [asesorInterno, setAsesorInterno] = useState(asesores[0]?.email ?? "");
  const [agenciaAsesor, setAgenciaAsesor] = useState("");
  // PR #409 — B2B: aliado del catálogo y elección EXPRESA (sin valor por defecto) de PVP o NETO antes de generar el contrato.
  const [aliadoId, setAliadoId] = useState<number | null>(precarga?.b2b?.aliadoId ?? null);
  const [modoCompra, setModoCompra] = useState<ModoCompra | "">(precarga?.b2b?.modoCompra ?? seleccionInicial?.modoCompra ?? "");
  const [terminos, setTerminos] = useState<TerminosVisibles | null>(null);
  const [terminosError, setTerminosError] = useState<string | null>(null);
  const [calculandoTerminos, setCalculandoTerminos] = useState(false);
  // Comisión B2B propia del PROGRAMA (migración 355) — lo que el aliado ve antes de
  // confirmar. `comisionConfirmada` es el snapshot que se envía con la reserva: la
  // vista previa lo fija, y un cambio detectado por el servidor (abajo) lo actualiza
  // al valor nuevo para que "aceptar y generar" reenvíe exactamente lo que se mostró.
  const [comisionPrograma, setComisionPrograma] = useState<ComisionProgramaB2B | null>(null);
  const [comisionConfirmada, setComisionConfirmada] = useState<ComisionProgramaConfirmada | null>(null);
  const [cambioComision, setCambioComision] = useState<{ clave: string; datos: CambioComisionPrograma } | null>(null);
  const esB2B = tipoAsesor !== "interno";
  const aliadosDelTipo = aliados.filter((a) => a.tipo === tipoAsesor);
  const aliadoElegido = aliadosDelTipo.find((a) => a.id === aliadoId) ?? null;
  const [plazo, setPlazo] = useState("");

  // Pasajeros que ocupan silla (adultos por habitación + niños). Los infantes
  // van como pasajeros adicionales para poder validar sus edades.
  const paxConSilla = useMemo(
    () =>
      Object.entries(habs).reduce((s, [a, n]) => s + (Number(n) || 0) * paxPorHab(a), 0) +
      (Number(ninos) || 0),
    [habs, ninos]
  );
  const totalPax = paxConSilla + (Number(infantes) || 0);

  // #57: misma aritmética (centavos) y mismos precios por persona que la ficha y
  // que la liquidación del servidor (`lib/programas/precioReserva57.ts`).
  const totalMatriz = useMemo(
    () => totalDesdePrecios({ adultos: acomsAdulto, precioNino, habitaciones: habs, ninos: Number(ninos) || 0 }),
    [acomsAdulto, habs, ninos, precioNino]
  );
  // #88: en modo hotel el total es el de la estancia (base + noches adicionales), con el desglose por fecha.
  const cotizacionHotel =
    modoHotel && tablaHotel && nochesIncluidas != null && fechaIda
      ? cotizarEstanciaDesdePvp(tablaHotel, nochesIncluidas, {
          modalidad, fechaEntrada: fechaIda, nochesAdicionales: adicionales, habitaciones: habs, ninos: Number(ninos) || 0, infantes: Number(infantes) || 0,
        })
      : null;
  const totalBase = modoHotel ? (cotizacionHotel?.ok ? cotizacionHotel.total : 0) : totalMatriz;
  // #461: el precio base NO cambia; los servicios adicionales (calculados por el servidor para esta misma selección) se suman.
  const claveServicios = JSON.stringify([fechaIda, paxConSilla, Number(infantes) || 0, hotelId, modalidad, adicionales, categoriaId, serviciosSel]);
  const cotServVigente = cotServ && cotServ.clave === claveServicios ? cotServ.r : null;
  const totalServicios = cotServVigente?.ok ? cotServVigente.totalPvp : 0;
  const errorServicios = !hayServicios ? null : cotServVigente && !cotServVigente.ok ? cotServVigente.error : null;
  const esperandoServicios = hayServicios && !!fechaIda && paxConSilla > 0 && !cotServVigente;
  const total = Math.round((totalBase + totalServicios) * 100) / 100;
  // Con noches adicionales se desplaza el último día: un itinerario al que le falta un día pondría la recogida en el día equivocado.
  // PR #409: el itinerario debe traer los días 1..N en TODOS los modos (antes solo con noches adicionales en modo hotel).
  const errorItinerario = errorItinerarioPrograma ?? (modoHotel ? validarItinerarioCompleto(itinerario, dias) : null);
  // Blackouts: la entrada, o —si el blackout es de alcance «viaje»— cualquier día del viaje (noches adicionales incluidas).
  const nochesDelViaje = modoHotel
    ? (nochesIncluidas != null ? nochesIncluidas + adicionales : 0)
    : (modoSalida ? (categorias.find((c) => c.id === categoriaId)?.noches ?? null) : null) ?? (dias ? Math.max(0, dias - 1) : 0);
  // Mismo cálculo que el servidor (lib/programas/trasladosFechas.ts): el traslado previo/posterior se cuenta una vez en las fechas del viaje.
  const rangoViaje = fechaIda ? rangoViajeConTraslados(modoHotel ? "hotel" : "salida", fechaIda, nochesDelViaje, trasladosDeItinerario(itinerario)) : null;
  const blackoutAplicado = rangoViaje ? blackoutQueAplica(blackouts, rangoViaje) : null;
  const errorBlackout = blackoutAplicado && rangoViaje ? mensajeBlackout(blackoutAplicado, rangoViaje) : null;
  const errorEstancia = !modoHotel ? null : errorPrograma ? errorPrograma : errorItinerario ? errorItinerario : !tablaHotel ? "Elige el hotel." : cotizacionHotel && !cotizacionHotel.ok ? cotizacionHotel.error : baseHotel && !baseHotel.ok ? baseHotel.error : null;
  const itinerarioReserva = (modoHotel && fechaIda && tablaHotel ? itinerarioConNochesExtra(itinerario, adicionales, fechaIda, tablaHotel.hotel.nombre, dias) : null) ?? [];

  // #57: el servidor recalcula el precio al confirmar. Si cambió, no crea nada y
  // devuelve el nuevo importe; solo un clic EXPRESO del usuario lo acepta. La
  // aceptación y el aviso valen únicamente para la selección en la que se
  // produjeron (cambiar categoría, fecha, habitaciones o niños los descarta).
  const claveSeleccion = JSON.stringify([categoriaId, fechaIda, habs, Number(ninos) || 0, Number(infantes) || 0, hotelId, modalidad, adicionales, serviciosSel]);
  const [cambio, setCambio] = useState<{ clave: string; datos: CambioPrecioPrograma } | null>(null);
  const cambioVigente = cambio && cambio.clave === claveSeleccion ? cambio.datos : null;
  const cambioComisionVigente = cambioComision && cambioComision.clave === claveSeleccion ? cambioComision.datos : null;

  // Pasajeros: tantos como pax total
  // Conversión de una cotización: el titular (posición 0) queda vacío para «copiar del cliente» y los adicionales que preparó el aliado se precargan para que el personal los revise.
  const [pasajeros, setPasajeros] = useState<Pasajero[]>(() => (precarga?.pasajeros?.length ? [pasajeroVacio(), ...precarga.pasajeros.map((p) => ({ ...pasajeroVacio(), ...p, tipoDoc: p.tipoDoc || "CC", nacionalidad: p.nacionalidad || "Colombiana" }))] : []));
  const sincronizarPasajeros = (n: number) => {
    setPasajeros((prev) => {
      const arr = [...prev];
      while (arr.length < n) arr.push(pasajeroVacio());
      // `truncarPasajeros` (compartida, B7 #3): al reducir `n` no solo
      // recorta el arreglo, también limpia cualquier `responsableIndex` que
      // quedara apuntando a una fila recortada — nunca lo reasigna en
      // silencio a quien quede en esa posición.
      return truncarPasajeros(arr, n);
    });
  };
  // Mantener el número de pasajeros sincronizado al cambiar pax.
  if (pasajeros.length !== totalPax) sincronizarPasajeros(totalPax);

  const updHab = (acom: string, v: string) => setHabs((p) => ({ ...p, [acom]: Number(v) || 0 }));
  const updPasajero = (i: number, k: keyof Pasajero, v: string) =>
    setPasajeros((p) => {
      const next = p.map((x, j) => (j === i ? { ...x, [k]: v } : x));
      // Cambio de fecha de nacimiento (B8, ronda 3): recalcula si sigue
      // calificando como infante o como responsable de otro.
      return k === "fechaNacimiento" ? recalcularVinculosPorEdad(next, fechaIda || null) : next;
    });
  const setPasajeroResponsable = (i: number, responsableIndex: number | null) =>
    setPasajeros((p) => p.map((x, j) => (j === i ? { ...x, responsableIndex } : x)));
  // Cambiar la fecha de salida (fecha de REFERENCIA para calcular edades)
  // también puede mover pasajeros entre categorías — mismo recálculo que un
  // cambio de fecha de nacimiento (B8, ronda 3).
  const cambiarFechaIda = (v: string) => {
    setFechaIda(v);
    setPasajeros((p) => recalcularVinculosPorEdad(p, v || null));
  };
  // Los datos del cliente solo se copian a UN pasajero (PR #409); deshacer devuelve lo que tenía.
  const [copiaTitularRaw, setCopiaTitular] = useState<CopiaTitular>(null);
  const copiaTitular = copiaVigente(copiaTitularRaw, pasajeros.length);
  const copiarCliente = (i: number) => {
    const r = aplicarCopiaTitular(pasajeros, i, cliente, copiaTitular);
    if (!r) return;
    setPasajeros(r.pax);
    setCopiaTitular(r.copia);
  };
  const deshacerCopiaCliente = () => {
    const r = deshacerCopiaTitular(pasajeros, copiaTitular);
    setPasajeros(r.pax);
    setCopiaTitular(r.copia);
  };

  const [error, setError] = useState<string | null>(null);
  // #461: contrato que quedó a medias (la reversión automática falló): bloquea el reenvío hasta recargar, para no duplicar la reserva.
  const [contratoIncompleto, setContratoIncompleto] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // #461 — COTIZACIÓN personalizada: el servidor recalcula TODO (el navegador no manda ningún importe), guarda la cotización y lleva al documento del cliente.
  const [claveEnvio] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "00000000-0000-4000-8000-000000000000"));
  const [vistaAliado, setVistaAliado] = useState<VistaClienteCotizacion | null>(null);
  const entradaCotizacion = () => {
    const d = datosReserva(0);
    return {
      programaId: d.programaId, categoriaId: d.categoriaId, ...(d.salidaId ? { salidaId: d.salidaId } : {}), fechaIda: d.fechaIda, paxPorAcom: d.paxPorAcom, ninos: d.ninos, infantes: d.infantes,
      ...(d.estancia ? { estancia: d.estancia } : {}), serviciosAdicionales: d.serviciosAdicionales,
      cliente: { nombres: cliente.nombres, apellidos: cliente.apellidos, telefono: cliente.telefono, email: cliente.email },
      ...(esAliadoCot && modoCompra ? { modoCompra } : {}), claveEnvio,
    };
  };
  /**
   * #461 (corrección Codex, dic-2026 — ronda 2, item 2): "preserve selection when continuing to quotation" — codifica la selección ACTUAL de
   * `soloPreview` en la URL de la cotización real, nunca ningún importe (el servidor siempre revalida/recalcula todo con esta misma selección al
   * cargar y al cotizar). Solo lee estado de SELECCIÓN (nunca cliente ni pasajeros, que `soloPreview` ni siquiera pide).
   */
  const hrefCotizarConSeleccion = () => {
    // #461 (corrección Codex, dic-2026 — ronda 3, item 3): la codificación vive en `lib/programas/seleccionPreviaUrl.ts` (pura, sin React) —
    // probada con un round-trip exacto contra `seleccionDesdeSearchParams` en `pruebas/seleccionPreviaUrl461.test.ts`.
    const query = queryStringDeSeleccion({ modoSalida, modoHotel, categoriaId, hotelId, modalidad, adicionales, fechaIda, ninos, infantes, habs, serviciosSel, modoCompra });
    return `/portal/b2b/programas/${programaId}/cotizar${query ? `?${query}` : ""}`;
  };
  function guardarCot() {
    setError(null);
    if (errorItinerario) return setError(errorItinerario);
    if (errorBlackout) return setError(errorBlackout);
    if (!fechaIda) return setError(modoHotel ? "Elige la fecha de entrada al hotel." : "Elige la fecha de salida.");
    if (modoHotel && errorEstancia) return setError(errorEstancia);
    if (errorServicios) return setError(errorServicios);
    if (esperandoServicios) return setError("Espera: se están calculando los servicios adicionales.");
    if (totalPax <= 0) return setError("Indica cuántas habitaciones cotizas en cada acomodación.");
    if (esAliadoCot && !modoCompra) return setError("Elige si cotizas a PVP (comisión pendiente) o a NETO (comisión descontada).");
    startTransition(async () => {
      const res = await guardarCotizacionPrograma(entradaCotizacion());
      if (!res.ok) return setError(res.error);
      router.push(res.url);
    });
  }
  // Aliado: SU comisión y el total exigible según su modalidad (el servidor los calcula; nunca costos ni márgenes).
  useEffect(() => {
    if (!esAliadoCot || !modoCompra || !fechaIda || totalPax <= 0) { setVistaAliado(null); return; }
    let vigente = true;
    const t = setTimeout(async () => {
      const r = await calcularCotizacionPrograma(entradaCotizacion());
      if (vigente) setVistaAliado(r.ok ? r.vista : null);
    }, 400);
    return () => { vigente = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esAliadoCot, modoCompra, claveSeleccion, claveServicios]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    // #461 (corrección Codex, dic-2026 — ronda 2, item 2): `soloPreview` nunca guarda ni reserva nada (no hay botón de envío) — un Enter accidental
    // en algún campo numérico no debe disparar `guardarCotizacionPrograma` igual.
    if (soloPreview) return;
    if (esCot) return guardarCot();
    // Con un cambio de precio o de comisión B2B pendiente NO se reenvía el valor
    // viejo: se acepta el nuevo con su botón, o se cambia la selección.
    if (cambioVigente || cambioComisionVigente) return;
    enviar(total);
  }

  /** Todo lo que el servidor necesita menos los pasajeros: lo comparten «generar reserva» y la vista previa de términos B2B. */
  const datosReserva = (precioConfirmado: number) => ({
    precioConfirmado,
    programaId,
    ...(precarga ? { cotizacionProgramaId: precarga.cotizacionId, ...(reconfirmado ? { reconfirmaCambioCotizacion: precioConfirmado } : {}) } : {}),
    categoriaId: modoHotel ? 0 : categoriaId,
    salidaId: modoSalida ? categoriaId : undefined,
    estancia: modoHotel ? { hotelId, modalidad, nochesAdicionales: adicionales } : undefined,
    serviciosAdicionales: serviciosSel,
    trmCosto: pideTrmCosto ? trmCosto : undefined,
    fechaIda,
    paxPorAcom: habs, // ahora son HABITACIONES por acomodación (el server expande a pax)
    ninos: Number(ninos) || 0,
    infantes: Number(infantes) || 0,
    cliente,
    tipoAsesor,
    asesorInterno,
    // El nombre del aliado sale del catálogo en el servidor; aquí solo viaja la ELECCIÓN.
    agenciaNombre: "",
    agenciaAsesor,
    freelanceNombre: "",
    aliadoId: esB2B ? aliadoId : null,
    modoCompra: esB2B && modoCompra ? modoCompra : undefined,
    plazo,
    // #57 de este lote (migración 355): el snapshot de comisión B2B del programa que
    // se le mostró al aliado. Sin él, el servidor no numera (pide confirmación).
    comisionProgramaConfirmada: comisionConfirmada,
  });

  useEffect(() => {
    if (!hayServicios || !fechaIda || paxConSilla <= 0) return;
    let vigente = true;
    const t = setTimeout(async () => {
      const r = await cotizarServiciosPrograma({ programaId, fechaIda, nochesViaje: nochesDelViaje, paxConSilla, infantes: Number(infantes) || 0, seleccion: serviciosSel, salidaId: modoSalida ? categoriaId : undefined, nochesAdicionales: modoHotel ? adicionales : 0 });
      if (vigente) setCotServ({ clave: claveServicios, r });
    }, 250);
    return () => { vigente = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveServicios, hayServicios]);

  // Vista previa de los términos B2B: la calcula el servidor con las reglas de siempre y NO crea nada.
  useEffect(() => {
    setTerminos(null);
    setTerminosError(null);
    setComisionPrograma(null);
    setComisionConfirmada(null);
    if (!esB2B || !aliadoId || !modoCompra) return;
    let vigente = true;
    setCalculandoTerminos(true);
    const t = setTimeout(async () => {
      const r = await terminosB2BPrograma({ ...datosReserva(total), pasajeros: [] });
      if (!vigente) return;
      setCalculandoTerminos(false);
      if (r.ok) {
        setTerminos(r.terminos);
        if (r.comisionPrograma) {
          setComisionPrograma(r.comisionPrograma);
          // La moneda confirmada es la de los TÉRMINOS que se le mostraron al aliado en
          // este instante (`r.terminos.moneda`) — no la que el programa tenga más
          // adelante al momento de enviar; así la comparación detecta un cambio de
          // moneda aunque el importe coincida numéricamente.
          setComisionConfirmada({ importe: r.comisionPrograma.importe, pctProveedor: r.comisionPrograma.pctProveedor, pctParticipacion: r.comisionPrograma.pctParticipacion, moneda: r.terminos.moneda });
        }
      } else setTerminosError(r.error);
    }, 350);
    return () => { vigente = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esB2B, aliadoId, modoCompra, claveSeleccion, tipoAsesor]);

  function enviar(precioConfirmado: number) {
    // #461: con un contrato a medias, reenviar crearía un segundo contrato: se corta aquí aunque el envío no venga del botón (Enter, otra pestaña…).
    if (contratoIncompleto) return setError(`El contrato ${contratoIncompleto} quedó a medias: revísalo en Contratos y recarga la página antes de reservar otra vez.`);
    setError(null);
    if (errorItinerario) return setError(errorItinerario);
    if (errorBlackout) return setError(errorBlackout);
    if (esB2B && !aliadoId) return setError(`Selecciona la ${tipoAsesor} del catálogo.`);
    if (esB2B && !modoCompra) return setError("Elige si el contrato se genera a PVP o a NETO.");
    if (!fechaIda) return setError(modoHotel ? "Elige la fecha de entrada al hotel." : "Elige la fecha de salida.");
    if (modoHotel && errorEstancia) return setError(errorEstancia);
    if (errorServicios) return setError(errorServicios);
    if (esperandoServicios) return setError("Espera: se están calculando los servicios adicionales.");
    if (pideTrmCosto) {
      const v = validarTrmCosto(trmCosto);
      if (!v.ok) return setError(v.error);
    }
    if (totalPax <= 0) return setError("Indica cuántas habitaciones reservas en cada acomodación.");
    if (!`${cliente.nombres}${cliente.apellidos}`.trim()) return setError("El nombre del cliente es obligatorio.");
    if (cliente.numeroDoc.trim() && !cliente.tipoDoc) return setError("Elige el tipo de documento del cliente.");
    startTransition(async () => {
      const res = await reservarPrograma({
        ...datosReserva(precioConfirmado),
        pasajeros: pasajeros.map((p, i) => ({
          nombres: p.nombres,
          apellidos: p.apellidos,
          tipoDoc: p.tipoDoc,
          numeroDoc: p.numeroDoc,
          fechaNacimiento: p.fechaNacimiento,
          nacionalidad: p.nacionalidad,
          // Los últimos N pasajeros corresponden a los infantes declarados
          // (clasificación por composición, solo informativa aquí) — el
          // servidor SIEMPRE recalcula por fecha de nacimiento real contra
          // fechaIda (crear_pasajeros_contrato, migración 167).
          esInfante: i >= paxConSilla,
          responsableIndex: p.responsableIndex ?? null,
        })),
      });
      if (!res.ok) {
        if ("cambioPrecio" in res) {
          setCambio({ clave: claveSeleccion, datos: res.cambioPrecio });
          return setError(null);
        }
        if ("cambioComisionPrograma" in res) {
          setCambioComision({ clave: claveSeleccion, datos: res.cambioComisionPrograma });
          // El importe nuevo pasa a ser lo "confirmado" para el próximo intento —
          // aceptar el cambio y reenviar debe llevar exactamente ese valor.
          setComisionConfirmada((prev) => ({ importe: res.cambioComisionPrograma.nuevo, pctProveedor: prev?.pctProveedor ?? 0, pctParticipacion: prev?.pctParticipacion ?? 0, moneda: res.cambioComisionPrograma.moneda }));
          return setError(null);
        }
        if ("contratoIncompleto" in res && res.contratoIncompleto) setContratoIncompleto(res.contratoIncompleto);
        return setError(res.error);
      }
      setCambio(null);
      setCambioComision(null);
      if (res.advertencias?.length) window.alert(`Contrato creado, pero con avisos:\n\n${res.advertencias.join("\n")}`);
      router.push(`/dashboard/contratos/${encodeURIComponent(res.numero)}`);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      {/* Programa por hotel y vigencia (#88) */}
      {modoHotel && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={lbl}>Hotel</label>
              <select aria-label="Hotel" value={hotelId} onChange={(e) => setHotelId(Number(e.target.value))} className={sel}>
                {(hoteles ?? []).map((t) => (
                  <option key={t.hotel.id} value={t.hotel.id}>{[t.hotel.nombre, t.hotel.zona, t.hotel.tipoHabitacion].filter(Boolean).join(" · ")}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={lbl}>Servicios</label>
              <select aria-label="Servicios" value={modalidad} onChange={(e) => setModalidad(e.target.value as ModalidadServicios)} className={sel}>
                {MODALIDADES_SERVICIOS.map((m) => <option key={m} value={m}>{ETIQUETA_MODALIDAD[m]}</option>)}
              </select>
            </div>
            <div>
              <label className={lbl}>Fecha de entrada al hotel</label>
              <DateInput aria-label="Fecha de entrada al hotel" type="date" value={fechaIda} min={vigenciaDesde ?? undefined} max={vigenciaHasta ?? undefined} onValueChange={(dateValue) => cambiarFechaIda(dateValue)} />
            </div>
            <div>
              <label className={lbl}>Noches adicionales (después de la estancia incluida)</label>
              <Input
                aria-label="Noches adicionales"
                type="number"
                min={0}
                max={MAX_NOCHES_ADICIONALES}
                value={adicionales || ""}
                onChange={(e) => setAdicionales(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
                placeholder="0"
              />
            </div>
          </div>

          {pideTrmCosto && (
            <div>
              <label className={lbl}>TRM de costos (pesos por dólar)</label>
              <Input aria-label="TRM de costos" inputMode="decimal" value={trmCosto} onChange={(e) => setTrmCosto(e.target.value)} placeholder="Ej. 4100" className="w-48" />
              <p className="mt-1 text-xs text-gray-400">Se congela en el contrato y en cada cuenta por pagar en dólares. No es la TRM de cobro.</p>
            </div>
          )}

          {errorEstancia && (fechaIda || errorPrograma || errorItinerario) && <p role="alert" className="text-sm text-amber-700">{errorEstancia}</p>}

          {fechaIda && nochesIncluidas != null && !errorEstancia && (
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700" aria-label="Resumen de la estancia">
              <p>
                Estancia incluida: <strong>{fechaLegible(fechaIda)}</strong> a <strong>{fechaLegible(fechaRegresoEstancia(fechaIda, nochesIncluidas, 0))}</strong> ({nochesIncluidas} noches).
              </p>
              {adicionales > 0 && cotizacionHotel?.ok && (
                <>
                  <p className="mt-1">
                    Regreso con {adicionales} noche(s) adicional(es): <strong>{fechaLegible(fechaRegresoEstancia(fechaIda, nochesIncluidas, adicionales))}</strong>.
                  </p>
                  <table className="mt-2 w-full text-xs">
                    <thead>
                      <tr className="text-left uppercase tracking-wide text-gray-400">
                        <th className="py-1 pr-2">Noche</th><th className="py-1 pr-2">Vigencia</th><th className="py-1 pr-2">Se cobra</th><th className="py-1 text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cotizacionHotel.noches.map((n) => (
                        <tr key={n.fecha} className="border-t border-gray-100">
                          <td className="py-1 pr-2">{fechaLegible(n.fecha)}</td>
                          <td className="py-1 pr-2 text-gray-500">{fechaLegible(n.vigenciaDesde)} — {fechaLegible(n.vigenciaHasta)}</td>
                          <td className="py-1 pr-2 text-gray-500">{ETIQUETA_UNIDAD[n.unidad]}</td>
                          <td className="py-1 text-right tabular-nums">{formatMoneda(n.pvpCentavos / 100, moneda)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-gray-200 font-medium">
                        <td className="py-1" colSpan={3}>Estancia incluida</td>
                        <td className="py-1 text-right tabular-nums">{formatMoneda(cotizacionHotel.totalBase, moneda)}</td>
                      </tr>
                      <tr className="font-medium">
                        <td className="py-1" colSpan={3}>Noches adicionales</td>
                        <td className="py-1 text-right tabular-nums">{formatMoneda(cotizacionHotel.totalNoches, moneda)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </>
              )}
              {itinerarioReserva.length > 0 && (
                <ol className="mt-3 space-y-0.5 text-xs text-gray-600" aria-label="Itinerario con las noches adicionales">
                  {itinerarioReserva.map((d) => (
                    <li key={d.dia} className={d.libre ? "text-[#1D7C9A]" : ""}>
                      {d.tipo_tramo === "traslado_previo" ? "Traslado previo" : d.tipo_tramo === "traslado_posterior" ? "Traslado posterior" : `Día ${d.dia}`}{d.fecha ? ` (${fechaLegible(d.fecha)})` : ""}: {d.titulo ?? "—"}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      )}

      {/* Salida (ya trae su fecha concatenada) o Categoría + fecha libre */}
      {modoHotel ? null : modoSalida ? (
        <div>
          <label className={lbl}>Salida</label>
          <select
            value={categoriaId}
            onChange={(e) => {
              const id = Number(e.target.value);
              setCategoriaId(id);
              const c = categorias.find((x) => x.id === id);
              cambiarFechaIda(c?.fechaSugerida ?? "");
            }}
            className={sel}
          >
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>{c.nombre}</option>
            ))}
          </select>
          {cat?.noches != null && <p className="mt-1 text-xs text-gray-400">{cat.noches} noches.</p>}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={lbl}>Categoría (hoteles)</label>
            <select value={categoriaId} onChange={(e) => setCategoriaId(Number(e.target.value))} className={sel}>
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>{c.nombre}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={lbl}>Fecha de salida</label>
            <DateInput aria-label="Fecha de salida" type="date" value={fechaIda} min={vigenciaDesde ?? undefined} max={vigenciaHasta ?? undefined} onValueChange={(dateValue) => cambiarFechaIda(dateValue)} />
            {dias ? (
              <p className="mt-1 text-xs text-gray-400">Regreso estimado a {dias} días de la salida.</p>
            ) : null}
          </div>
        </div>
      )}

      {/* Habitaciones por acomodación */}
      <div>
        <label className={lbl}>Habitaciones por acomodación (Doble = 2 pax, Triple = 3, Sencilla = 1)</label>
        {tarifaNoDisponible && <p role="status" data-testid="tarifa-no-disponible" className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{MENSAJE_TARIFA_NO_DISPONIBLE}</p>}
        {textoEdades && <p className="mb-2 text-xs text-gray-400">{textoEdades}</p>}
        <div className="flex flex-wrap gap-3">
          {acomsAdulto.map((a) => {
            const cap = paxPorHab(a.acomodacion);
            const nHab = Number(habs[a.acomodacion]) || 0;
            return (
              <div key={a.acomodacion} className="w-44 rounded-lg border border-gray-200 bg-white p-2">
                <div className="text-xs font-medium text-gray-600">{ACOM_LABEL[a.acomodacion] ?? a.acomodacion} <span className="text-gray-400">· {cap} pax/hab</span></div>
                <div className="mb-1 text-xs" style={{ color: "var(--brand-primary)" }}>
                  {publicoDe(a) == null ? "—" : formatMoneda((publicoDe(a) as number) * cap, moneda)} <span className="text-gray-400">/ hab</span>
                </div>
                <Input type="number" min={0} value={habs[a.acomodacion] ?? ""} onChange={(e) => updHab(a.acomodacion, e.target.value)} placeholder="0" />
                {nHab > 0 && <div className="mt-1 text-[11px] text-gray-400">{nHab} hab = {nHab * cap} pax</div>}
              </div>
            );
          })}
          {precioNino != null && (
            <div className="w-44 rounded-lg border border-gray-200 bg-white p-2">
              <div className="text-xs font-medium text-gray-600">Niños <span className="text-gray-400">· por cantidad</span></div>
              <div className="mb-1 text-xs" style={{ color: "var(--brand-primary)" }}>{precioNinoPublico == null ? "—" : formatMoneda(precioNinoPublico, moneda)} <span className="text-gray-400">c/u</span></div>
              <Input type="number" min={0} value={ninos || ""} onChange={(e) => setNinos(Number(e.target.value) || 0)} placeholder="0" />
            </div>
          )}
          <div className="w-44 rounded-lg border border-gray-200 bg-white p-2">
            <div className="text-xs font-medium text-gray-600">Infantes <span className="text-gray-400">· por cantidad</span></div>
            <div className="mb-1 text-xs text-gray-400">{edadInfanteMax != null ? `hasta ${edadInfanteMax} año${edadInfanteMax === 1 ? "" : "s"}` : "sin costo"}</div>
            <Input type="number" min={0} value={infantes || ""} onChange={(e) => setInfantes(Number(e.target.value) || 0)} placeholder="0" />
          </div>
        </div>
        {acomsAdulto.length === 0 && !(modoHotel && (!fechaIda || errorEstancia)) && (
          <p className="mt-2 text-sm text-amber-700">Esta categoría no tiene precios publicados (revisa “a solicitud”).</p>
        )}
      </div>

      {asistenciaDiariaPvp && (() => {
        const diaria = cotServVigente?.ok ? cotServVigente.lineas.find((l) => l.diaria) : undefined;
        const omitida = cotServVigente?.ok ? cotServVigente.asistenciaDiaria : undefined;
        return (
          <div>
          <p className="text-sm text-gray-700" data-testid="asistencia-diaria">
            Asistencia médica por día
            {diaria ? <span className="text-xs text-gray-500"> · {diaria.diaria?.pax} persona(s) × {diaria.diaria?.dias} día(s) · {formatMoneda(diaria.pvp, moneda)}</span>
              : omitida === "incluida_en_base" || omitida === "otra_asistencia" ? <span className="text-xs text-gray-400"> · no se suma: la reserva ya tiene asistencia ({omitida === "incluida_en_base" ? "incluida en el precio base" : "servicio adicional"})</span> : null}
          </p>
          {/* Sin servicios configurados no hay recuadro de servicios: el error de la cotización y la TRM de costos (USD fuera del modo hotel) se muestran aquí. */}
          {serviciosPrograma.length === 0 && errorServicios && <p role="alert" className="mt-2 text-sm text-amber-700" data-testid="error-servicios">{errorServicios}</p>}
          {serviciosPrograma.length === 0 && pideTrmCosto && !modoHotel && (
            <div className="mt-3">
              <label className={lbl}>TRM de costos (pesos por dólar)</label>
              <Input aria-label="TRM de costos" inputMode="decimal" value={trmCosto} onChange={(e) => setTrmCosto(e.target.value)} placeholder="Ej. 4100" className="w-48" />
              <p className="mt-1 text-xs text-gray-400">Se congela en el contrato y en cada cuenta por pagar en dólares. No es la TRM de cobro.</p>
            </div>
          )}
          </div>
        );
      })()}
      {serviciosPrograma.length > 0 && (
        <fieldset className="rounded-xl border border-gray-200 p-4" data-testid="servicios-adicionales-reserva">
          <legend className="px-1 text-sm font-semibold text-gray-700">Servicios adicionales</legend>
          <p className="mb-2 text-xs text-gray-500">El precio del programa no cambia: cada servicio se suma aparte, con su propio proveedor.</p>
          <ul className="space-y-1.5 text-sm">
            {serviciosPrograma.map((s) => {
              const linea = cotServVigente?.ok ? cotServVigente.lineas.find((l) => l.servicioId === s.servicioId) : undefined;
              if (s.origen === "incluido_en_precio_base") {
                return <li key={s.servicioId} className="text-gray-600" data-testid="servicio-incluido-base">{s.nombre} <span className="text-xs text-gray-400">· ya incluido en el precio base (no se cobra aparte)</span></li>;
              }
              if (s.origen === "obligatorio") {
                return <li key={s.servicioId} className="text-gray-700" data-testid="servicio-obligatorio">{s.nombre} <span className="text-xs text-gray-400">· obligatorio{linea ? ` · ${formatMoneda(linea.pvp, moneda)}` : ""}</span></li>;
              }
              const marcado = serviciosSel.includes(s.servicioId);
              return (
                <li key={s.servicioId}>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" aria-label={`Agregar ${s.nombre}`} checked={marcado} onChange={(e) => setServiciosSel((p) => (e.target.checked ? [...p, s.servicioId] : p.filter((x) => x !== s.servicioId)))} />
                    <span>{s.nombre}</span>
                    {marcado && linea && <span className="text-xs text-gray-500" data-testid="servicio-precio">· {formatMoneda(linea.pvp, moneda)}</span>}
                  </label>
                </li>
              );
            })}
          </ul>
          {errorServicios && <p role="alert" className="mt-2 text-sm text-amber-700" data-testid="error-servicios">{errorServicios}</p>}
          {pideTrmCosto && !modoHotel && (
            <div className="mt-3">
              <label className={lbl}>TRM de costos (pesos por dólar)</label>
              <Input aria-label="TRM de costos" inputMode="decimal" value={trmCosto} onChange={(e) => setTrmCosto(e.target.value)} placeholder="Ej. 4100" className="w-48" />
              <p className="mt-1 text-xs text-gray-400">Se congela en el contrato y en cada cuenta por pagar en dólares. No es la TRM de cobro.</p>
            </div>
          )}
        </fieldset>
      )}

      {/* Total: cuando hay servicios o asistencia por día se muestra la CONCILIACIÓN (precio del programa + cada servicio = total); el precio por persona de la ficha NO incluye la asistencia. */}
      {cotServVigente?.ok && cotServVigente.lineas.length > 0 && (
        <dl className="rounded-xl border border-dashed border-gray-300 px-4 py-2 text-sm text-gray-700" data-testid="conciliacion-total">
          <div className="flex justify-between"><dt>Precio del programa{asistenciaDiariaPvp ? " (sin asistencia)" : ""}</dt><dd className="tabular-nums" data-testid="conciliacion-base">{formatMoneda(totalBase, moneda)}</dd></div>
          {cotServVigente.lineas.map((l, i) => (
            <div key={i} className="flex justify-between"><dt>{l.nombre}{l.diaria ? ` (${l.diaria.pax} persona(s) × ${l.diaria.dias} día(s))` : ""}</dt><dd className="tabular-nums" data-testid="conciliacion-linea">{formatMoneda(l.pvp, moneda)}</dd></div>
          ))}
        </dl>
      )}
      <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
        <span className="text-sm text-gray-600">{totalPax} pasajero(s)</span>
        <span className="text-lg font-semibold" style={{ color: "var(--brand-primary)" }}>{formatMoneda(total, moneda)}</span>
      </div>

      {/*
       * #461 (corrección Codex, dic-2026 — ronda 2, item 2): PVP/NETO + el desglose de comisión del aliado viven FUERA del fieldset de cliente —
       * `soloPreview` (vista previa de comisión, sin pedir datos del cliente) los sigue mostrando aunque oculte ese fieldset más abajo.
       */}
      {esAliadoCot && (
        <div className="rounded-xl border border-gray-200 p-4 text-sm" data-testid="cotizacion-modalidad">
          <div className="mb-1 text-xs font-medium text-gray-600">¿Cómo cotizas? (obligatorio)</div>
          <label className="mr-4 inline-flex items-center gap-1"><input type="radio" name="modoCotizacion" checked={modoCompra === "comisionable"} onChange={() => setModoCompra("comisionable")} /> PVP (el cliente paga el total; tu comisión queda pendiente)</label>
          <label className="inline-flex items-center gap-1"><input type="radio" name="modoCotizacion" checked={modoCompra === "neta"} onChange={() => setModoCompra("neta")} /> NETO (se descuenta tu comisión)</label>
          {/*
           * #461 (corrección Codex, dic-2026 — ronda 2, item 1): antes esta sección solo mostraba el total de la comisión y el total exigible.
           * `vistaAliado.terminos` ahora trae el desglose PRECIO/TU COMISIÓN/LIQUIDACIÓN — pero SOLO el allowlist del aliado (`TerminosAliadoB2B`,
           * ver `lib/cotizacion/terminosAliadoB2B.ts`), nunca la `TerminosVisibles` interna completa (esa es la que usa `TerminosB2BAsistido` más
           * abajo, para la venta ASISTIDA por personal). `TerminosB2BDirecto` es el componente correspondiente a ese allowlist — mismo cálculo,
           * misma selección, SIN base comisionable del proveedor ni la bolsa de ganancia de servicios. El resumen corto queda como respaldo
           * defensivo si `terminos` no llegara por alguna razón.
           */}
          {vistaAliado?.terminos ? (
            <div className="mt-3" data-testid="cotizacion-comision-aliado">
              <TerminosB2BDirecto plan={vistaAliado.terminos} previa />
            </div>
          ) : vistaAliado?.aliado && (
            <p className="mt-2 rounded-lg bg-gray-50 p-2 text-xs text-gray-700" data-testid="cotizacion-comision-aliado">
              Tu comisión: <b data-testid="cotizacion-comision-valor">{formatMonedaDocumento(vistaAliado.aliado.comision, moneda)}</b> ({vistaAliado.aliado.comisionEstado === "descontada" ? "descontada del precio" : "pendiente, se liquida aparte"}) · Total que paga el cliente: <b data-testid="cotizacion-total-exigible">{formatMonedaDocumento(vistaAliado.aliado.totalExigible, moneda)}</b>
            </p>
          )}
        </div>
      )}

      {/* Cliente */}
      {esCot && !soloPreview && (
        <fieldset className="rounded-xl border border-gray-200 p-4" data-testid="datos-cliente-cotizacion">
          <legend className="px-1 text-sm font-semibold text-gray-700">{esAliadoCot ? "Datos de tu cliente" : "Tus datos de contacto"}</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div><label className={lbl}>Nombres</label><Input aria-label="Nombres del cliente" value={cliente.nombres} onChange={(e) => setCliente({ ...cliente, nombres: e.target.value })} /></div>
            <div><label className={lbl}>Apellidos</label><Input aria-label="Apellidos del cliente" value={cliente.apellidos} onChange={(e) => setCliente({ ...cliente, apellidos: e.target.value })} /></div>
            <div><label className={lbl}>Teléfono{esAliadoCot ? "" : " *"}</label><Input aria-label="Teléfono del cliente" value={cliente.telefono} onChange={(e) => setCliente({ ...cliente, telefono: e.target.value })} /></div>
            <div><label className={lbl}>Correo{esAliadoCot ? "" : " *"}</label><Input aria-label="Correo del cliente" value={cliente.email} onChange={(e) => setCliente({ ...cliente, email: e.target.value })} /></div>
          </div>
        </fieldset>
      )}
      <fieldset hidden={esCot} className="rounded-xl border border-gray-200 p-4">
        <legend className="px-1 text-sm font-semibold text-gray-700">Cliente</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={lbl}>Número de documento</label>
            <div className="flex gap-1">
              <Input value={cliente.numeroDoc} onChange={(e) => setCliente({ ...cliente, numeroDoc: e.target.value })} />
              <BuscarTitular numero={cliente.numeroDoc} actual={cliente} campos={["nombres", "apellidos", "telefono", "email"]} onAplicar={({ tipoDoc, ...d }) => setCliente((p) => ({ ...p, tipoDoc, ...d }))} />
            </div>
          </div>
          <div className="sm:col-span-2"><label className={lbl}>Tipo de documento</label>
            <select value={cliente.tipoDoc} onChange={(e) => setCliente({ ...cliente, tipoDoc: e.target.value })} className={sel}>
              <option value="">Elige el tipo…</option>
              <OpcionesTipoDoc />
            </select>
          </div>
          <div><label className={lbl}>Nombres</label><Input value={cliente.nombres} onChange={(e) => setCliente({ ...cliente, nombres: e.target.value })} /></div>
          <div><label className={lbl}>Apellidos</label><Input value={cliente.apellidos} onChange={(e) => setCliente({ ...cliente, apellidos: e.target.value })} /></div>
          <div><label className={lbl}>Teléfono</label><Input value={cliente.telefono} onChange={(e) => setCliente({ ...cliente, telefono: e.target.value })} /></div>
          <div><label className={lbl}>Email</label><Input value={cliente.email} onChange={(e) => setCliente({ ...cliente, email: e.target.value })} /></div>
        </div>
      </fieldset>

      {/* Pasajeros */}
      {!esCot && pasajeros.length > 0 && (
        <fieldset className="rounded-xl border border-gray-200 p-4">
          <legend className="px-1 text-sm font-semibold text-gray-700">Pasajeros ({pasajeros.length})</legend>
          <div className="space-y-3">
            {(() => {
              // Edad REAL contra fechaIda — mismo criterio que usará el
              // servidor (crear_pasajeros_contrato) para exigir un adulto
              // responsable vinculado a todo infante nuevo (B1).
              const refFecha = fechaIda || null;
              const edadesReales = pasajeros.map((p) => calcularEdad(p.fechaNacimiento, refFecha));
              const esInfanteRealRow = pasajeros.map((p) => esInfantePorEdad(p.fechaNacimiento, refFecha));
              return pasajeros.map((p, i) => (
                <div key={i} className="rounded-lg border border-gray-100 bg-gray-50 p-3">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-500">Pasajero {i + 1}</span>
                    <BotonCopiarTitular indice={i} copia={copiaTitular} onCopiar={() => copiarCliente(i)} onDeshacer={deshacerCopiaCliente} etiqueta="Copiar del cliente" />
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <Input value={p.nombres} onChange={(e) => updPasajero(i, "nombres", e.target.value)} placeholder="Nombres" />
                    <Input value={p.apellidos} onChange={(e) => updPasajero(i, "apellidos", e.target.value)} placeholder="Apellidos" />
                    <select value={p.tipoDoc} onChange={(e) => updPasajero(i, "tipoDoc", e.target.value)} className={sel}>
                      {/* value="PAS" (no "PASAPORTE"): el núcleo atómico de la
                          migración 167 compara literalmente contra 'PAS' para
                          eximir del chequeo "solo dígitos" (un pasaporte real
                          puede traer letras) — mismo valor que usan los otros
                          4 formularios que capturan pasajeros. Con
                          "PASAPORTE" ese chequeo SIEMPRE se aplicaba (bug
                          preexistente, corregido aquí) y además la búsqueda
                          por documento (migración 187) nunca cruzaba con un
                          pasaporte cargado desde otro formulario. */}
                      <OpcionesTipoDoc pasajero />
                    </select>
                    <div className="flex items-center gap-1">
                      <Input value={p.numeroDoc} onChange={(e) => updPasajero(i, "numeroDoc", e.target.value)} placeholder="Documento" />
                      <BuscarPasajeroDocumento
                        tipoId={p.tipoDoc}
                        identificacion={p.numeroDoc}
                        onAplicar={(datos) => {
                          if (datos.fechaNacimiento) updPasajero(i, "fechaNacimiento", datos.fechaNacimiento);
                          if (datos.nacionalidad) updPasajero(i, "nacionalidad", datos.nacionalidad);
                          // nombres/apellidos SOLO si la fila encontrada ya
                          // los trae estructurados (migración 187) — nunca se
                          // parte `nombreHistorico` por heurística.
                          if (datos.nombres) updPasajero(i, "nombres", datos.nombres);
                          if (datos.apellidos) updPasajero(i, "apellidos", datos.apellidos);
                        }}
                      />
                    </div>
                    <DateInput aria-label="Fecha de nacimiento" type="date" value={p.fechaNacimiento} onValueChange={(dateValue) => updPasajero(i, "fechaNacimiento", dateValue)} />
                    <Input value={p.nacionalidad} onChange={(e) => updPasajero(i, "nacionalidad", e.target.value)} placeholder="Nacionalidad" />
                  </div>
                  {esInfanteRealRow[i] && (
                    <div className="mt-2">
                      <label className={lbl}>Adulto responsable *</label>
                      <select
                        value={p.responsableIndex ?? ""}
                        onChange={(e) => setPasajeroResponsable(i, e.target.value === "" ? null : Number(e.target.value))}
                        className={sel}
                      >
                        <option value="">Sin vincular (se rechazará al generar)</option>
                        {pasajeros.map((otro, j) => {
                          if (j === i) return null;
                          const edadOtro = edadesReales[j];
                          if (edadOtro == null || edadOtro < 18) return null;
                          const nombre = `${otro.nombres} ${otro.apellidos}`.trim() || `Pasajero ${j + 1}`;
                          return <option key={j} value={j}>{nombre}</option>;
                        })}
                      </select>
                      <p className="mt-1 text-xs text-gray-400">Todo infante debe quedar vinculado a un adulto (18+ años) del mismo contrato.</p>
                    </div>
                  )}
                </div>
              ));
            })()}
          </div>
        </fieldset>
      )}

      {/* Tipo de venta */}
      <fieldset hidden={esCot} className="rounded-xl border border-gray-200 p-4">
        <legend className="px-1 text-sm font-semibold text-gray-700">Tipo de venta</legend>
        <div className="mb-3 flex flex-wrap gap-3 text-sm">
          {(["interno", "agencia", "freelance"] as const).map((t) => (
            <label key={t} className="flex items-center gap-1">
              <input type="radio" checked={tipoAsesor === t} onChange={() => setTipoAsesor(t)} /> {t === "interno" ? "Interno (B2C)" : t === "agencia" ? "Agencia (B2B)" : "Freelance (B2B)"}
            </label>
          ))}
        </div>
        {tipoAsesor === "interno" && (
          <div>
            <label className={lbl}>Asesor</label>
            <select value={asesorInterno} onChange={(e) => setAsesorInterno(e.target.value)} className={sel}>
              {asesores.map((a) => <option key={a.email} value={a.email}>{a.nombre}</option>)}
            </select>
          </div>
        )}
        {esB2B && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={lbl} htmlFor="aliado-b2b">{tipoAsesor === "agencia" ? "Agencia" : "Freelance"} (catálogo)</label>
                <select id="aliado-b2b" value={aliadoId ?? ""} onChange={(e) => setAliadoId(e.target.value ? Number(e.target.value) : null)} className={sel}>
                  <option value="">Selecciona…</option>
                  {aliadosDelTipo.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                </select>
                {!aliadosDelTipo.length && <p className="mt-1 text-xs text-amber-700">No hay {tipoAsesor === "agencia" ? "agencias" : "freelances"} activos en el catálogo.</p>}
                {aliadoElegido && (
                  <p className="mt-1 text-xs text-gray-500">
                    En Programas la comisión sale del porcentaje del proveedor y la participación B2B del programa, no del porcentaje del aliado.
                  </p>
                )}
              </div>
              {tipoAsesor === "agencia" && (
                <div><label className={lbl} htmlFor="agencia-asesor">Asesor de la agencia</label><Input id="agencia-asesor" value={agenciaAsesor} onChange={(e) => setAgenciaAsesor(e.target.value)} /></div>
              )}
            </div>

            <fieldset className="rounded-lg border border-gray-200 p-3">
              <legend className="px-1 text-xs font-medium text-gray-600">¿Cómo se genera el contrato? (obligatorio)</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {([
                  ["comisionable", "PVP", "Se cobra el total del programa; la comisión del aliado se liquida aparte. Cliente: la persona."],
                  ["neta", "NETO", "Se cobra el PVP menos la comisión. Cliente: el aliado; la persona queda como titular de la reserva."],
                ] as const).map(([valor, titulo, ayuda]) => (
                  <label key={valor} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${modoCompra === valor ? "border-[#1D7C9A] bg-sky-50" : "border-gray-200"}`}>
                    <input type="radio" name="modo-compra-b2b" className="mt-1" checked={modoCompra === valor} onChange={() => setModoCompra(valor)} />
                    <span><strong>{titulo}</strong><span className="block text-xs text-gray-500">{ayuda}</span></span>
                  </label>
                ))}
              </div>
              {!modoCompra && <p className="mt-2 text-xs text-gray-500">Elige PVP o NETO para ver la base comisionable, el impuesto no comisionable, el porcentaje y la comisión.</p>}
            </fieldset>

            {calculandoTerminos && <p className="text-xs text-gray-500" role="status">Calculando términos…</p>}
            {terminosError && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800" role="status">No se pueden mostrar los términos todavía: {terminosError}</p>}
            {terminos && (
              <TerminosB2BAsistido
                plan={terminos}
                previa
                etiquetaPct={comisionPrograma
                  ? `Comisión efectiva del programa (${comisionPrograma.pctProveedor.toLocaleString("es-CO", { maximumFractionDigits: 2 })} % del proveedor × ${(comisionPrograma.pctParticipacion * 100).toLocaleString("es-CO", { maximumFractionDigits: 2 })} % de participación B2B)`
                  : "Comisión efectiva del programa"}
              />
            )}
            {comisionPrograma && (
              <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                Tu comisión por este programa es de <strong>{formatMonedaDocumento(comisionPrograma.importe, terminos?.moneda ?? "COP")}</strong>.
              </p>
            )}
          </div>
        )}
        <div className="mt-3">
          <label className={lbl}>Plazo de pago (opcional)</label>
          <DateInput aria-label="Plazo de pago (opcional)" type="date" value={plazo} onValueChange={(dateValue) => setPlazo(dateValue)} className="w-48" />
        </div>
      </fieldset>

      {errorItinerario && !modoHotel && <p role="alert" className="text-sm text-amber-700" data-testid="error-itinerario">{errorItinerario} No se puede reservar hasta completarlo.</p>}
      {errorBlackout && <p role="alert" className="text-sm text-amber-700" data-testid="error-blackout">{errorBlackout}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {cambioVigente && (
        <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">El precio de la reserva cambió. No se creó ningún contrato.</p>
          <p>
            {cambioVigente.anterior != null ? <>Habías confirmado {formatMoneda(cambioVigente.anterior, cambioVigente.moneda)}. </> : null}
            Importe actual: <strong>{formatMoneda(cambioVigente.nuevo, cambioVigente.moneda)}</strong>.
          </p>
          <Button
            type="button"
            disabled={pending}
            onClick={() => enviar(cambioVigente.nuevo)}
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            {pending ? "Generando…" : `Aceptar ${formatMoneda(cambioVigente.nuevo, cambioVigente.moneda)} y generar reserva`}
          </Button>
        </div>
      )}
      {cambioComisionVigente && (
        <BannerCambioComisionPrograma cambio={cambioComisionVigente} pending={pending} onAceptar={() => enviar(total)} />
      )}
      {contratoIncompleto && (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="contrato-incompleto">
          Este formulario no se puede reenviar: el contrato {contratoIncompleto} quedó a medias y reservar otra vez crearía un segundo contrato. Revísalo en Contratos y luego recarga la página.
        </p>
      )}
      {precarga && (
        <div className={`rounded-lg border p-3 text-sm ${precarga.cambio ? "border-amber-300 bg-amber-50 text-amber-900" : "border-gray-200 bg-gray-50 text-gray-700"}`} data-testid="conversion-cotizacion">
          <p>Convirtiendo la cotización #{precarga.cotizacionId} (precio cotizado {formatMoneda(precarga.precioCotizado, moneda)}).</p>
          {precarga.cambio && (
            <label className="mt-2 flex items-start gap-2" data-testid="reconfirmar-precio-cotizado">
              <input type="checkbox" checked={reconfirmado} onChange={(e) => setReconfirmado(e.target.checked)} aria-label="Confirmo el nuevo precio" />
              <span><b>El precio cambió</b> desde que se cotizó: antes {formatMoneda(precarga.cambio.anterior, moneda)}, hoy {formatMoneda(precarga.cambio.actual, moneda)}. Confirmo el precio de hoy para generar la reserva.</span>
            </label>
          )}
        </div>
      )}
      {/*
       * #461 (corrección Codex, dic-2026 — ronda 2, item 2): en `soloPreview` nunca se guarda ni se reserva nada — el botón final se reemplaza por
       * un enlace que lleva la MISMA selección (categoría/salida/hotel/habitaciones/niños/infantes/servicios/modalidad) a la cotización real por la
       * URL (`hrefCotizarConSeleccion`), que solo siembra el estado inicial del formulario — el servidor revalida/recalcula todo igual que siempre.
       * Color en el MISMO `style` inline que el fondo (nunca la utilidad `text-white`): un estilo en línea siempre gana sobre cualquier regla de
       * hoja de estilos (incluida `.raiz :where(a)` del portal), así este enlace es legible sin importar si este formulario se renderiza dentro
       * del tema "vidrio" del portal o en el dashboard interno plano.
       */}
      {soloPreview ? (
        <a href={hrefCotizarConSeleccion()} className="inline-flex items-center justify-center rounded-lg px-4 py-2.5 text-sm font-semibold" style={{ backgroundColor: "var(--brand-primary)", color: "#FFFFFF" }} data-testid="continuar-cotizar-con-seleccion">
          Cotizar este programa para un cliente →
        </a>
      ) : (
        <Button type="submit" disabled={pending || !!cambioVigente || !!cambioComisionVigente || !!contratoIncompleto || (!!precarga?.cambio && !reconfirmado)} style={{ backgroundColor: "var(--brand-primary)" }}>
          {pending ? (esCot ? "Guardando…" : "Generando…") : esCot ? "Guardar cotización" : "Generar reserva"}
        </Button>
      )}
    </form>
  );
}
