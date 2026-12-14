// ─────────────────────────────────────────────────────────────────────────
// Cálculo de una reserva (SIN efectos): precios, líneas, pax, impuesto.
// Extraído de app/(dashboard)/dashboard/reservar/actions.ts (paso 2 de la
// separación de ese archivo). Bloque de solo-lectura compartido por
// reservarDesdeTarifario (que luego inserta contrato/sillas/CxP) y por
// crearCotizacion (que solo guarda el snapshot). Tener una única fuente del
// precio evita que cotización y contrato diverjan.
// ─────────────────────────────────────────────────────────────────────────

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MENSAJE_TRASLADO_POR_ALCANCE_SOLO_CARRITO, trasladosPorAlcance } from "@/lib/servicios/alcanceContexto";
import { MENSAJE_PAQUETE_NO_DISPONIBLE_CLIENTE, tarifarioFallido } from "@/lib/reservar/tarifarioNoVendible";
import {
  precioServicio,
  noches,
  liquidarHotelNochesConTemporadas,
  hoyISO,
  temporadaVigenteParaFecha,
  toTemporadaRango,
  marcar,
  compraVigente,
  type TemporadaRango,
  type NocheNinoGratis,
} from "@/lib/calc/paquetes";
import type { ProcedenciaTemporadaJSON } from "@/lib/tarifario/procedenciaTarifario";
import { calcularBeneficioNinoGratis, asignarMenores } from "@/lib/hoteles/ninoGratis";
import { basesPromoDeFilas, clavesPrecioFinal, filasPorClave, netosDeColumna } from "@/lib/calc/netosPorTemporada";
import { SELECT_PROMO_VIGENCIA } from "@/lib/calc/promocionesGrupo";
import {
  REGLA_SIN_MENORES,
  validarEdadesGeneralesHotel,
  MENSAJE_EDADES_HOTEL_PUBLICO,
  resolverReglaEdadEstadiaSegura,
  type FilaTarifaHotelEdadCruda,
  type ReglaEdadGeneralParcial,
  type ReglaEdadTarifa,
} from "@/lib/calc/reglaEdadTarifa";
import { extraerCondicionesTarifa, type CondicionTarifaAplicada } from "@/lib/calc/condicionesTarifa";
import {
  ACOM_ROOMS,
  PAX_TARIFA_DEFAULT,
  clasificarPorEdad,
  validarReservaHabitaciones,
  defaultAcomConfig,
  type AcomRoom,
  type AcomConfig,
} from "@/lib/acomodaciones";
import { calcularEdad } from "@/lib/utils";
import { validarCantidadMenores, validarEdadesMenores, clasificarMenoresPorEdad, verificarTarifasMenoresDisponibles } from "@/lib/reservar/edadesMenores";
import { distribuirPorHabitaciones, type HabitacionConsultada, type AsignacionHabitacion } from "@/lib/reservar/distribucionHabitaciones";
import { liquidarHotelPaquete, liquidarHotelPaqueteSolicitud, type OpcionesSolicitudLiquidacion } from "@/lib/reservar/cotizar";
import { construirComposicion, type BaseMotor, type Composicion } from "@/lib/cotizacion/composicionPrecio";
import { claveComposicion, leerComposicionTarifario, origenDeClave } from "@/lib/tarifario/composicionTarifario";
import { aplicarDescuentoNeta, pvpInfanteNormalConDescuento, pvpPublicadoConDescuento, resolverDescuentoHotel, type DescuentoAplicado } from "@/lib/calc/descuentoHotel";
import { cargarReglasDescuentoHotel } from "@/lib/reservar/reglasDescuentoHotel";
import { validarNochesViaje } from "@/lib/reglas/duracionViaje";
import { descuentoMostrado, liquidarConPrecedencia, mismoDescuento, resolverPrecedencia, type DescuentoMostrado } from "@/lib/calc/precedenciaPromociones";
import { promocionesAplicadasDe, promocionMostrada, type PromoAplicada, type PromocionMostrada } from "@/lib/calc/promoMostrada";
import type { ReglaDescuentoHotel } from "@/lib/calc/descuentoHotel";
import { normCombinacion, type CombinacionPromo } from "@/lib/calc/promocionesGrupo";
import { leerCompartida, type LecturasCompartidas } from "@/lib/reservar/lecturasCompartidas";
import { fechaNegocio } from "@/lib/fechaNegocio";
import { ajusteRedondeoReparto, DESCRIPCION_AJUSTE_REDONDEO, MENSAJE_HOTEL_SOLO_SOLICITUD, repartoDeReferencia, type NetaSolicitud } from "@/lib/reservar/solicitudHotel";
import { errorPlazasLibres, repartirAdultosReales } from "@/lib/reservar/solicitudOcupacion";
import { resolverVueloSolicitud } from "@/lib/reservar/solicitudHotelServidor";
import { resolverOrigenVuelo, empaquetadoVigente, hoyBogota, type OrigenVuelo } from "@/lib/reservar/origen";
import { cargarCierresHoteles, resolverCierresEstadia, MENSAJE_HOTEL_CERRADO } from "@/lib/tarifario/cierresHotel";
import { verificarSalidaDinamicaVigente, mensajeSalidaNoVigente } from "@/lib/reservar/salidaDinamicaVigente";
import { validarOrigenAereoPaquete, MENSAJES as MENSAJES_DEST_AEREOS } from "@/lib/paquetes/destinosAereos67";
import {
  normalizarCategoriaServicio, costoNetoServicioIncluido, cargoGrupoIncluido, mensajeGrupoSinCobertura,
  type CategoriaServicio, type ServicioEfectivo, type ServicioGrupoIncluido,
} from "@/lib/reservar/serviciosPaquete";
import { validarModoServicio } from "@/lib/reservar/liquidacionServicio";
import { cargarVigenciasServicios } from "@/lib/reservar/temporadasServicio";
import { referenciaPublicacion, incluidoPorUnidades, incluidoSeOmite } from "@/lib/calc/servicioVigencias";
import { idsDeJson, MENSAJE_EVIDENCIA_NO_DISPONIBLE, verificarComposicionPublicada } from "@/lib/reservar/composicionPublicada";
import { resolverTarifaServicio, rangoCubrePax, MENSAJE_SIN_TARIFA } from "@/lib/calc/servicioTarifa";
import { precioInfanteConServiciosOpcionales, type ServicioOpcionalSeleccionado } from "@/lib/paquetes/pvpInfanteFijo";
import { contarMenoresDeDos, esMenorDeDos, tarifarMenores, totalMenoresDeDos, type ConteoMenores, type LineaMenor } from "@/lib/reservar/menoresDeDos";
import { impuestoPorPersona63, impuestoTotal63, monedaNormalizada63, aMoneda63 } from "@/lib/reservar/ofertaDinamica63";
import { ajustarNochesNinoGratis, ventaNinoCondonada } from "@/lib/reservar/ninoGratisPrecio";
import { resolverOfertaSalida63, type Oferta63 } from "@/lib/reservar/prepararOferta63";
import type { VigenciaCompra63 } from "@/lib/reservar/aceptacion63";
import { resolverDatosVuelo } from "@/lib/reservar/empaquetadoOrigen";
import type { TerminosB2BIndividual } from "@/lib/reservar/terminosB2BIndividual";

export type PasajeroReserva = {
  nombres: string;
  apellidos: string;
  tipoDoc: string;
  numeroDoc: string;
  fechaNacimiento: string;
  nacionalidad: string;
  esInfante: boolean;
  // Posición (0-based, índice dentro de este mismo arreglo) del pasajero
  // ADULTO responsable de este infante — solo aplica si, por fecha de
  // nacimiento real, este pasajero resulta infante. Se traduce a
  // `responsableOrden` (1-based) al construir el payload de
  // crear_pasajeros_contrato (revisión de alto riesgo — B1: la autoridad
  // real es el trigger de la migración 167, esto solo permite capturarlo
  // desde la UI de creación en vez de que el RPC rechace todo infante sin
  // vínculo con un mensaje genérico).
  responsableIndex?: number | null;
  // #42: identidad estable del puesto en la cotización (UUID asignado en servidor, migración 219).
  // Las conversiones lo ignoran.
  ref?: string;
};

export type ReservaInput = {
  paqueteId: number;
  bloqueoId: number | null;
  empaquetadoId?: number | null;  // vuelo de SISTEMA (tabla empaquetados, migración 156) — mutuamente excluyente con bloqueoId
  salidaId?: number | null;   // salida dinámica (modulo 'dinamico')
  modulo: "bloqueo" | "porcion_terrestre" | "servicios" | "dinamico";
  hotelId: number;
  paxServicios?: number;   // pax cuando es paquete tipo servicios (sin hotel)
  fechaIda?: string;       // motor por fechas (porción/dinámico): fechas elegidas
  fechaRegreso?: string;
  categoria: string;
  regimen: string;
  habitaciones: Record<string, number>; // CANTIDAD DE HABITACIONES por tipo (sencilla/doble/…)
  ninos: number;                          // cantidad de niños (Niño 1) — ignorado si viene `edadesMenores`
  ninos2: number;                         // cantidad de niños (Niño 2) — ignorado si viene `edadesMenores`
  infantes: number;                       // cantidad de infantes (sin silla, $0) — ignorado si viene `edadesMenores`
  // Edad EXACTA de cada menor, capturada en la consulta (Vista Booking) — NUNCA
  // fecha de nacimiento. Cuando viene presente (incluso vacío `[]`), es la
  // ÚNICA fuente de verdad para clasificar infante/Niño 1/Niño 2: el servidor
  // ignora `ninos`/`ninos2`/`infantes` de arriba y los recalcula solo, contra
  // el umbral REAL del hotel (edad_infante_max/edad_nino_max) — nunca confía
  // en el reparto que haya hecho el cliente. `cantidadMenores` es redundante
  // con `edadesMenores.length` en un cliente bien portado; se exige igual
  // como chequeo de forma independiente (ver lib/reservar/edadesMenores.ts).
  edadesMenores?: number[];
  cantidadMenores?: number;
  mascotas?: number;                      // cantidad de mascotas (pet friendly)
  // #120 (SOLO hoteles a solicitud, y solo cuando la neta la pasa el servidor): adultos que viajan de verdad. Ausente = las plazas de adulto de las habitaciones. Cualquier otro
  // llamador (hoteles tarifados) lo ignora por completo: el navegador no puede cambiar la ocupación de un hotel tarifado mandando este campo.
  adultosReales?: number;
  cliente: { nombres: string; apellidos: string; tipoDoc: string; numeroDoc: string; telefono: string; email: string };
  tipoAsesor: "interno" | "agencia" | "freelance";
  asesorInterno: string;
  agenciaNombre: string;
  agenciaAsesor: string;
  freelanceNombre: string;
  aliadoId?: number | null;   // id del catálogo de agencias/freelance (B2B)
  modoCompra?: "neta" | "comisionable";  // B2B: cómo compra el aliado
  plazo: string;
  pasajeros: PasajeroReserva[];
  // Cotización sin pasajeros que igual debe respetar la ocupación de las habitaciones (capacidad de la acomodación y pax del hotel): SalesBot. Sin esta marca la validación solo corre con pasajeros, como siempre.
  validarOcupacion?: boolean;
  servicios?: number[];   // ids de servicios add-on seleccionados
  // Servicios opcionales que se cobran FUERA de este cómputo (los tours/receptivos del carrito vinculados a este hotel) y que, si cobran un
  // importe positivo, devuelven al infante con PVP fijo a la fórmula normal completa (254). Solo entran a la decisión; este cómputo no los suma.
  opcionalesInfante?: ServicioOpcionalSeleccionado[];
  // #63: la cotización de una oferta en COP con TRM guarda aquí la huella de lo que se mostró (la escribe el servidor al
  // cotizar; `convertirCotizacion` la pasa tal cual). La reserva la compara con lo que va a cobrar.
  // `cotizacionId` lo pone SOLO `convertirCotizacion` (con el id de la cotización que el usuario puede ver); lo que venga del
  // navegador al cotizar se descarta.
  oferta63?: { huella?: string | null; modo?: string | null; trm?: number | null; cotizacionId?: number | null; trmProvisional?: number | null;
    /** 235 (#90 F): moneda de COBRO que elige quien convierte (null = la de la oferta) y su TRM (solo si difiere). Los pone SOLO `convertirCotizacion`. */
    monedaCobro?: string | null; trmCobro?: number | null } | null;
  // B2B fuera de la oferta #63 (sin TRM): términos COMPLETOS (aliado, modalidad, moneda, PVP, BNC, porcentaje,
  // comisión y total exigible) congelados al cotizar (`crearCotizacionInterna`, cotización individual del tarifario
  // — no el carrito, que ya se congela aparte en `cotizacion_asistida_b2b`/`compararLineasConCongeladas`).
  // `reservarDesdeTarifarioInterno` los compara, como UN SOLO BLOQUE, contra los recalculados en vivo ANTES de
  // numerar o escribir nada: una diferencia en cualquier campo nunca se cobra en silencio. Ausente = cotización
  // anterior a este candado (no se puede verificar; exige recotizar o aceptar expresamente los términos
  // recalculados, ver `costo.confirmarTerminosB2B`). Nunca viene del navegador al cotizar: lo escribe únicamente el
  // servidor dentro de `inputPersistido`.
  terminosB2B?: TerminosB2BIndividual | null;
  // Candado de lectura de BNC (ver `impuesto_tipo`/`impuesto_fijo` más abajo): true cuando el LLAMADOR ya resolvió,
  // con el contexto del servidor (`getContextoB2B`/`leerPlanB2BDePayload`/el `b2bAsistido` de la cotización asistida),
  // que esta valoración es B2B — nunca se infiere aquí de `tipoAsesor`, que en el carrito (checkout/actions.ts,
  // reservar/actions.ts::convertirCotizacionCarrito) siempre viaja "interno" para el motor de precio aunque la venta
  // completa SÍ sea B2B (la comisión se decide aparte, a nivel de grupo, con `planB2BCot`/`b2bAsistido`). En la
  // cotización individual basta `tipoAsesor !== "interno"` (ya refleja la realidad ahí) y este flag se puede omitir.
  exigirBncVerificada?: boolean;
};

/** #125: niño(s) gratis concedidos. `ninos[].venta` = lo condonado del PVP de ESE niño (alojamiento; el resumen por pasajero y la línea firmada usan exactamente este importe); `posicion` = lugar dentro de su línea de tarifa. */
export type BeneficioNinoGratisComputo = {
  total: number; descripcion: string; costoNeto: number;
  ninos: { clase: "nino" | "nino2"; venta: number; edad: number | null; habitacion: number; posicion: number }[];
};

export type ComputoReserva = {
  origen: OrigenVuelo;
  meta: { hotel_nombre: string | null; destino_nombre: string | null; fecha_ida: string | null; fecha_regreso: string | null };
  pvpPorAcom: Record<string, number>;
  // Tarifa de infante (migración 226): precio de un MENOR DE 2 AÑOS por clase
  // de hotel (infante / nino / nino2). `pvpPorAcom` conserva su significado:
  // adulto en vuelo y servicios.
  pvpMenor2PorAcom: Record<string, number>;
  // PVP normal del infante cuando el fijo (254) la reemplazó; es el que usa el cómputo si un servicio opcional le cobra al infante. null = el fijo no se aplicó.
  pvpInfanteSinFijo: { mayor2: number | null; menor2: number | null };
  netoPorAcom: Record<string, number>; // costo neto/persona por acomodación (autoritativo)
  // #43/#60 entrega 4 (reparto exacto): neto EXACTO de UNA habitación en la estadía, solo para acomodaciones con
  // descuento por habitación. El costo de esas líneas es habitaciones × este total (nunca tarifa por persona × pax).
  netoHabitacionPorAcom: Record<string, { ocupantes: number; total: number; descuento: number }>;
  precioVenta: number;
  // Pasajeros de 2 años o más (ocupan silla, cuentan para el rango de un
  // servicio por grupo y pagan tarifa de adulto en vuelo y servicios).
  paxConSilla: number;
  // TODOS los pasajeros (paxConSilla + menores de 2 años).
  totalPax: number;
  numNinos: number;
  numNinos2: number;
  // Infantes según la CLASE DEL HOTEL (por defecto hasta los 2 años): incluye
  // niños de 2 años que el hotel llama infante. Los menores de 2 años están
  // en `menoresDeDos`.
  numInfantes: number;
  // Cuántos de cada clase de hotel son menores de 2 años (pagan fee de infante
  // en el vuelo y precio de infante en los servicios; no ocupan silla).
  menoresDeDos: ConteoMenores;
  numMenoresDeDos: number;
  // Líneas de precio de los menores (cantidad × tarifa) — fuente única para los
  // ítems de contrato/cotización.
  lineasMenores: LineaMenor[];
  // Distribución por habitación (quién paga Niño 1/Niño 2/infante EN CADA
  // habitación) — solo se calcula cuando la reserva llega con `edadesMenores`
  // (Vista Booking). `null` en el flujo legado (reparto manual ninos/ninos2/
  // infantes sin edad), que no tiene esta granularidad. Se persiste en el
  // snapshot jsonb de la cotización para trazabilidad (ver checkout/actions.ts).
  distribucionMenores: AsignacionHabitacion[] | null;
  // Edades EXACTAS que se usaron para clasificar (arreglo validado por
  // `validarEdadesMenores`, nunca la referencia cruda del llamador) — fuente
  // única para persistir "qué edad se cotizó" en el snapshot; `null` en el
  // flujo legado (sin `edadesMenores`).
  edadesMenoresUsadas: number[] | null;
  lineasHab: { acom: AcomRoom; habitaciones: number; pax: number; pvp: number }[];
  // Add-ons OPCIONALES realmente seleccionados (`input.servicios`). `precio`
  // ya está sumado UNA vez en `precioVenta` — nunca se vuelve a sumar aguas
  // abajo. `categoria`/`proveedorId` vienen del catálogo (servicios_adicionales),
  // nunca inventados — ver lib/reservar/serviciosPaquete.ts.
  serviciosItems: { servicioId: number; nombre: string; precio: number; categoria: CategoriaServicio; proveedorId: number | null }[];
  // Servicios INCLUIDOS del paquete (armado_servicios.incluido=true) — su
  // costo ya está horneado en `pvpPorAcom`/`precioVenta` (modo persona) o se
  // agregó como cargo aparte con pax real (modo grupo, ver más abajo); NUNCA
  // se debe volver a sumar. `costoNeto` es SOLO para generar la CxP del
  // proveedor real del servicio incluido (antes se perdía dentro de la CxP
  // de hotel). `null` cuando `!esServicios` no aplica o el paquete no tiene
  // servicios incluidos.
  serviciosIncluidos: ServicioEfectivo[];
  impuestoTotal: number;
  monedaReserva: string;
  notaNino: string | null;     // anotación informativa (ej. "debe pagar seguro hotelero obligatorio")
  cargoMascota: { total: number; descripcion: string | null } | null; // cargo de mascota (0 = gratis), ya incluido en precioVenta
  // #120: residuo de redondeo de «Distribuir» frente a «Cargar hotel a los adultos» (mismo total vendido), ya incluido en precioVenta; línea explícita en cotización y contrato. null = sin residuo.
  ajusteRedondeo?: { total: number; descripcion: string } | null;
  // #125: «un niño gratis por habitación» (solo alojamiento del hotel promocionado), ya restado de precioVenta. `total` ≤ 0; `costoNeto` = neto del hotel que deja de pagarse. null = sin beneficio.
  beneficioNinoGratis?: BeneficioNinoGratisComputo | null;
  notaMascota: string | null;  // anotación informativa (ej. "máximo 1 mascota por habitación")
  // Condiciones de tarifa/promoción REALMENTE APLICADAS (texto libre de
  // `tarifa_hotel.notas`, ej. "No reembolsable") — solo de las filas que
  // liquidaron las acomodaciones seleccionadas, ver
  // `lib/calc/condicionesTarifa.ts`. SIEMPRE un arreglo (vacío si no hay
  // condiciones o si el módulo `!esServicios`/sin service-role no llegó a
  // resolverlas) — nunca `null`/`undefined`, para que el llamador (checkout)
  // pueda persistirlo tal cual en el snapshot de la cotización.
  condicionesTarifa: CondicionTarifaAplicada[];
  // #63 — oferta en modo COP con TRM (salida vinculada a Empaquetados sin record, o salida manual de un
  // paquete en ese modo). `null`/ausente = el cómputo de siempre. `monedaHotel`/`monedaServicios` son la
  // moneda ORIGEN de los netos (las CxP se deben en esa moneda; la venta ya está en COP).
  oferta63?: (Oferta63 & { monedaHotel: "COP" | "USD"; monedaServicios: Record<number, "COP" | "USD"> }) | null;
  // #63: vigencias de COMPRA de las tarifas de hotel y servicios que respaldan el precio (la temporada que ganó cada noche /
  // cada servicio, con sus límites tal como se leyeron al cotizar). Van al snapshot de la oferta y `aceptar_oferta_63` las valida
  // con la fecha de negocio de Bogotá de SU transacción. SIEMPRE un arreglo (vacío fuera de una oferta 63).
  vigencias63: VigenciaCompra63[];
  // Composición del precio (hotel, vuelo, cada servicio incluido, markup global, redondeo) tal como la produjo el motor. Solo en la liquidación por fechas y sin conversión de moneda;
  // null = este camino no conserva componentes (tarifa publicada, oferta con TRM). Se guarda aparte y en privado (migración 272).
  composicion: Composicion | null;
  // #90: regla EBB / Long Stay que usó este cálculo (null = sin descuento). Solo para mostrarla. Entrega 5: mixta (`porAcomodacion`)
  // si la precedencia decidió distinto por acomodación.
  descuentoHotel: DescuentoMostrado | null;
  // #126-D: promoción que REALMENTE ganó en este cálculo (de la procedencia del liquidador, con su alcance); ausente/null = ninguna. Solo para mostrarla; ningún importe depende de ella.
  promocionHotel?: PromocionMostrada | null;
};

// Expande `habitaciones: {doble: 2, triple: 1}` (conteo por tipo, la única
// forma que hoy captura EditorPax — nunca tuvo un arreglo con una entrada
// por instancia de habitación) a una lista de habitaciones consultadas, una
// entrada por habitación, en el orden fijo de ACOM_ROOMS (mismo orden que ya
// usa el resto del motor para iterar acomodaciones) — determinista, no
// depende del orden de inserción del objeto.
function construirHabitacionesConsultadas(
  habitacionesInput: Record<string, number> | undefined,
  reglas: AcomConfig[]
): HabitacionConsultada[] {
  const lista: HabitacionConsultada[] = [];
  for (const a of ACOM_ROOMS) {
    const rooms = Math.max(0, Math.trunc(Number(habitacionesInput?.[a]) || 0));
    if (rooms <= 0) continue;
    const config = reglas.find((x) => x.acomodacion === a) ?? defaultAcomConfig(a);
    for (let i = 0; i < rooms; i++) lista.push({ acom: a, config });
  }
  return lista;
}

// Recalcula ninos/ninos2/infantes DESDE CERO a partir de `input.edadesMenores`
// + los umbrales reales del hotel — nunca a partir de lo que el cliente haya
// mandado en `input.ninos`/`ninos2`/`infantes` (ver comentario de esos campos
// en `ReservaInput`). Solo se llama cuando `input.edadesMenores !== undefined`
// (backward-compatible: los llamadores que no mandan edades individuales
// —hoy, el formulario interno de Reservar, `ReservaForm.tsx`, fuera del
// alcance de este cambio— siguen con el reparto manual de siempre).
//
// Clasifica por edad (infante/niño/edad-de-adulto) y LUEGO distribuye por
// habitación (`distribuirPorHabitaciones` — Niño 1/Niño 2 son un tope de 2
// POR HABITACIÓN, no en toda la reserva). EditorPax no pide un campo
// "Adultos" aparte (los adultos ya son exactamente los que implican las
// habitaciones elegidas — habitaciones × pax_tarifa, fórmula de precio sin
// cambios), así que se declara ese mismo valor implícito como "adultos
// declarados": la validación de `distribuirPorHabitaciones` pasa siempre
// para este llamador, y solo protege de verdad al llamador que sí pide
// Adultos por separado (`buscarHoteles`, ver lib/reservar/cotizar.ts).
function resolverMenoresPorEdad(
  input: ReservaInput,
  infanteMax: number,
  ninoMax: number,
  pvpPorAcom: Record<string, number>,
  reglas: AcomConfig[],
  adultosReales?: number | null
): { ok: true; numNinos: number; numNinos2: number; numInfantes: number; distribucion: AsignacionHabitacion[]; edades: number[]; edadesNinos: number[] } | { ok: false; error: string } {
  const vCant = validarCantidadMenores(input.cantidadMenores);
  if (!vCant.ok) return { ok: false, error: vCant.error };
  const vEdades = validarEdadesMenores(input.edadesMenores, vCant.cantidad);
  if (!vEdades.ok) return { ok: false, error: vEdades.error };
  const rClas = clasificarMenoresPorEdad(vEdades.edades, infanteMax, ninoMax);
  if (!rClas.ok) return { ok: false, error: rClas.error };

  const habitacionesConsultadas = construirHabitacionesConsultadas(input.habitaciones, reglas);
  if (!habitacionesConsultadas.length) return { ok: false, error: "Indica al menos una habitación (cantidad por tipo)." };
  const adultosImplicitos = habitacionesConsultadas.reduce((s, h) => s + h.config.pax_tarifa, 0);
  // #120: adultos REALES (solo hoteles a solicitud): el niño ocupa la plaza de adulto libre; sin él, los adultos son las plazas (como siempre).
  let adultosDeclarados = adultosImplicitos;
  let adultosPorHabitacion: number[] | undefined;
  if (adultosReales != null) {
    const rAd = repartirAdultosReales(habitacionesConsultadas.map((h) => h.config.pax_tarifa), adultosReales);
    if (!rAd.ok) return { ok: false, error: rAd.error };
    const errLibres = errorPlazasLibres(adultosImplicitos, adultosReales, rClas.c.ninos);
    if (errLibres) return { ok: false, error: errLibres };
    adultosDeclarados = adultosReales; adultosPorHabitacion = rAd.adultosPorHabitacion;
  }

  const rDist = distribuirPorHabitaciones({
    adultosDeclarados,
    ninos: rClas.c.ninos,
    infantes: rClas.c.infantes,
    habitaciones: habitacionesConsultadas,
    adultosPorHabitacion,
  });
  if (!rDist.ok) return { ok: false, error: rDist.error };

  const errTarifa = verificarTarifasMenoresDisponibles(
    { infantes: rDist.totales.infantes, nino: rDist.totales.nino, nino2: rDist.totales.nino2 },
    { nino: pvpPorAcom["nino"] != null, nino2: pvpPorAcom["nino2"] != null }
  );
  if (errTarifa) return { ok: false, error: errTarifa };
  // `vEdades.edades` es un arreglo NUEVO construido por `validarEdadesMenores`
  // (nunca la misma referencia que `input.edadesMenores`) — mutar el objeto
  // original del llamador después de este punto no puede alterar lo que se
  // devuelve aquí ni lo que termine en el snapshot (ver checkout/actions.ts).
  return { ok: true, numNinos: rDist.totales.nino, numNinos2: rDist.totales.nino2, numInfantes: rDist.totales.infantes, distribucion: rDist.habitaciones, edades: vEdades.edades,
    // #125: edades (años cumplidos) de los menores de tarifa NIÑO — sin infantes —; el reparto por habitación no las liga a una habitación concreta.
    edadesNinos: vEdades.edades.filter((e) => clasificarPorEdad([e], infanteMax, ninoMax).ninos === 1) };
}

// Best-effort: ¿la generación del tarifario de este paquete falló? Cualquier error de lectura se trata como «no» (queda el mensaje genérico de siempre).
async function paqueteConTarifarioFallido(paqueteId: number): Promise<boolean> {
  try {
    const { data } = await createAdminClient().from("armado_paquetes").select("tarifario_estado").eq("id", paqueteId).maybeSingle();
    return tarifarioFallido(data as { tarifario_estado?: string | null } | null);
  } catch { return false; }
}

/**
 * #120: `solicitud` (neta de un hotel «bajo solicitud») la pasa SOLO código de servidor que la leyó de `cotizacion_tarifa_solicitud`; nunca viene del navegador ni
 * de `ReservaInput`. Sin ella, un hotel bajo solicitud NO se calcula (no hay tarifa que mostrar ni vender).
 */
const MENSAJE_PRECEDENCIA_90 = "El hotel tiene una promoción pendiente de configurar con sus descuentos por anticipación o larga estadía para estas fechas: no se puede cotizar todavía. Consulta con el área de producto.";

export async function computarReserva(
  sb: Awaited<ReturnType<typeof createClient>>,
  input: ReservaInput,
  solicitud?: { neta: NetaSolicitud; /** Interno: la corrida de REFERENCIA («adultos») con la que se calcula el residuo de redondeo; no vuelve a calcular el residuo. */ referencia?: boolean },
  /**
   * #439: memo EXCLUSIVO de una llamada (lib/reservar/lecturasCompartidas.ts) para que varias combinaciones de la MISMA cotización de tarjeta no repitan lecturas idénticas
   * (paquete, hotel, origen, temporadas, incluidos, evidencia). Sin memo (Reservar, checkout, conversión) cada lectura se ejecuta como siempre. Una lectura que depende del combo no se memoiza.
   */
  lecturas?: LecturasCompartidas
): Promise<{ ok: true; data: ComputoReserva } | { ok: false; error: string }> {
  // Origen del vuelo — discriminante único y validado ANTES de cualquier
  // consulta. `computarReserva` es el primer paso, compartido, de TODO flujo
  // de reserva/cotización (`crearCotizacion`, `reservarDesdeTarifarioInterno`
  // vía `convertirCotizacion`) — un origen ambiguo o inválido nunca llega a
  // generar precio, contrato_vuelos, sillas ni CxP (ver `lib/reservar/origen.ts`).
  const resOrigen = resolverOrigenVuelo(input);
  if (!resOrigen.ok) return { ok: false, error: resOrigen.error };
  const origen = resOrigen.origen;
  let oferta63: Oferta63 | null = null;

  // Vigencia y activo del Empaquetado — revalidados en el momento exacto de
  // resolver la reserva (no solo al generar el tarifario): un empaquetado
  // puede desactivarse o vencer DESPUÉS de que el tarifario ya quedó
  // publicado, y `tarifario_resultado` es una caché, no la fuente de verdad.
  if (origen.tipo === "empaquetado") {
    const { data: eq, error: eqErr } = await leerCompartida(lecturas, `sb:empaquetados_basica:vigencia:${origen.id}`, () => sb
      .from("empaquetados_basica")
      .select("activo, compra_inicio, compra_fin")
      .eq("id", origen.id)
      .maybeSingle());
    if (eqErr) return { ok: false, error: `No se pudo validar el empaquetado: ${eqErr.message}` };
    if (!eq) return { ok: false, error: "El empaquetado seleccionado ya no existe." };
    if (!eq.activo) return { ok: false, error: "Este empaquetado fue desactivado y ya no se puede reservar." };
    if (!empaquetadoVigente(eq.compra_inicio, eq.compra_fin, hoyBogota(new Date())))
      return { ok: false, error: "Este empaquetado está fuera de su vigencia de compra." };
  }

  // Vigencia y estado de la SALIDA dinámica (#62) — misma razón que el
  // empaquetado de arriba: `tarifario_resultado` es una caché y la salida pudo
  // desactivarse, vencer su ventana de compra, pasar o eliminarse DESPUÉS de
  // publicar. Se valida contra la fila viva ANTES de leer precio/hotel/tarifa,
  // así que un rechazo no deja ninguna lectura de precio ni escritura posterior.
  // Se lee con el cliente de SERVICIO: por RLS (migración 094) `salidas_dinamicas`
  // solo la ven roles internos administrativos, y esta función también la
  // ejecutan `venta`, agencias B2B y el checkout público. Cualquier fallo (sin
  // llave de servicio, error de consulta, fila invisible) rechaza; nunca "disponible".
  if (origen.tipo === "salida") {
    let lector: ReturnType<typeof createAdminClient>;
    try {
      lector = createAdminClient();
    } catch {
      return { ok: false, error: mensajeSalidaNoVigente("error_lectura") };
    }
    const vigencia = await leerCompartida(lecturas, `admin:salida_vigente:${origen.id}`, () => verificarSalidaDinamicaVigente(lector, origen.id));
    if (!vigencia.ok) return { ok: false, error: vigencia.error };
    // #63: salida vinculada a Empaquetados sin record y/o paquete en modo COP con TRM. Se valida contra la
    // fuente VIVA; no consulta cupos (un Empaquetado no tiene sillas). En un paquete de siempre devuelve null.
    const resOferta63 = await leerCompartida(lecturas, `admin:oferta63:${input.paqueteId}:${origen.id}`, () => resolverOfertaSalida63(lector, input.paqueteId, origen.id));
    if (!resOferta63.ok) return { ok: false, error: resOferta63.error };
    oferta63 = resOferta63.oferta;
  }

  // Destino aéreo del vuelo elegido en Bloqueo/Sistema (#67). El destino de
  // llegada de la fuente (bloqueo negociado o empaquetado) debe estar entre los
  // destinos aéreos permitidos HOY del paquete: check apagado = destino
  // comercial exacto; encendido = comercial + alternativas válidas del mismo
  // país. `tarifario_resultado` es una caché: el país o el destino de la fuente
  // pudieron cambiar después de publicar, así que se valida contra los datos
  // vivos ANTES de leer precio. Se lee con el cliente de SERVICIO porque
  // `bloqueos_vuelo`/`empaquetados` no son legibles para todos los roles que
  // venden. Cualquier fallo rechaza, con un mensaje técnico distinto del de
  // "no corresponde" — nunca se interpreta como permitido.
  if (origen.tipo === "bloqueo" || origen.tipo === "empaquetado") {
    let lectorAereo: ReturnType<typeof createAdminClient>;
    try {
      lectorAereo = createAdminClient();
    } catch {
      return { ok: false, error: MENSAJES_DEST_AEREOS.tecnico };
    }
    const destinoAereo = await leerCompartida(lecturas, `admin:origen_aereo:${input.paqueteId}:${origen.tipo}:${origen.id}`, () => validarOrigenAereoPaquete(lectorAereo, input.paqueteId, { tipo: origen.tipo, id: origen.id }));
    if (!destinoAereo.ok) return { ok: false, error: destinoAereo.error };
  }

  const esServicios = input.modulo === "servicios";

  // Fase 3 Bernalo (guardia, ver informe de la tarea): un hotel con
  // `modelo_tarifario = 'unidad'` administra su tarifa en
  // `hotel_tarifas_unidad` (fase 2), NO en `tarifa_hotel`. Sin este chequeo,
  // Reservar seguiría leyendo `tarifa_hotel`/`tarifario_resultado` en
  // silencio — datos que para un hotel Bernalo pueden estar vacíos (precio
  // $0 invisible) o, peor, quedar viejos/obsoletos si el hotel usó el
  // editor por persona ANTES de migrar a Bernalo. Se verifica ANTES de leer
  // cualquier tabla de tarifa (tarifa_hotel/tarifario_resultado) — nunca
  // después de haber calculado ya un precio con la fuente equivocada.
  // La integración real de `hotel_tarifas_unidad` con Reservar (motor
  // `cotizarUnidadAlojamiento` por habitación) queda fuera de esta fase —
  // ver el informe de la tarea: el desglose por acomodación que consumen
  // `contrato_items`/CxP (`pvpPorAcom`/`netoPorAcom`/`lineasHab`, por
  // persona/columna) no tiene una forma no-ambigua de derivarse de una
  // tarifa Bernalo (comisión aplicada una sola vez al total, no por
  // categoría) sin aproximar — tocar esa descomposición excede el alcance
  // de esta fase (no se debía tocar contratos/CxP salvo lo estrictamente
  // necesario).
  if (!esServicios) {
    const { data: modeloRow, error: modeloError } = await leerCompartida(lecturas, `sb:hoteles:modelo:${input.hotelId}`, () => sb
      .from("hoteles")
      .select("modelo_tarifario, tarifa_bajo_solicitud")
      .eq("id", input.hotelId)
      .maybeSingle());
    if (modeloError) return { ok: false, error: "No se pudo validar el modelo tarifario del hotel." };
    // #120: la marca del hotel (misma lectura de siempre, sin consulta extra). Un hotel bajo solicitud solo se calcula con la neta cargada; un hotel tarifado jamás acepta una neta.
    // (Que el hotel esté seleccionado en ESTE paquete lo verifica `liquidarHotelPaquete` al liquidar con neta.)
    const marcaSolicitud = modeloRow?.tarifa_bajo_solicitud === true;
    if (marcaSolicitud && !solicitud) return { ok: false, error: MENSAJE_HOTEL_SOLO_SOLICITUD };
    if (solicitud && !marcaSolicitud) return { ok: false, error: "La solicitud no corresponde a un hotel bajo solicitud." };
    if (modeloRow?.modelo_tarifario === "unidad") {
      return {
        ok: false,
        error:
          "Este hotel administra su tarifa con el editor Bernalo por unidad (hotel_tarifas_unidad) — la reserva en vivo para este modelo todavía no está integrada en Reservar. Contacta al equipo técnico o usa un hotel con modelo tarifario \"persona\".",
      };
    }
  }

  if (solicitud && (input.modulo === "dinamico" || input.modulo === "servicios" || !input.fechaIda || !input.fechaRegreso || !process.env.SUPABASE_SERVICE_ROLE_KEY))
    return { ok: false, error: "La solicitud necesita las fechas del viaje y un paquete de bloqueo, empaquetado o porción terrestre." };

  const pvpPorAcom: Record<string, number> = {};
  // #1 (identidad de vigencia): procedencia EXACTA de cada acomodación, leída
  // de la MISMA fila publicada que da `pvpPorAcom` — permite rechazar la
  // reserva si la vigencia que generó ese precio ya no es verificable, en vez
  // de aceptar en silencio lo que liquide HOY (aunque sea una fuente distinta
  // con el mismo o distinto importe). Ver la verificación más abajo.
  const procedenciaPorAcom: Record<string, ProcedenciaTemporadaJSON[] | null | undefined> = {};
  let composicionBase: BaseMotor | null = null;
  const cargosGrupoComposicion: { nombre: string; pvp: number }[] = [];
  const pvpMenor2PorAcom: Record<string, number> = {};
  // PVP fijo del infante (254): precio NORMAL de la clase infante por ruta cuando el fijo lo reemplazó. Solo se usa si un servicio opcional
  // seleccionado le cobra al infante (entonces vale la fórmula normal completa, nunca el fijo + la normal).
  const pvpInfanteSinFijo: { mayor2: number | null; menor2: number | null } = { mayor2: null, menor2: null };
  const netoPorAcom: Record<string, number> = {};
  const netoHabitacionPorAcom: Record<string, { ocupantes: number; total: number; descuento: number }> = {};
  let menoresDeDos: ConteoMenores = { infante: 0, nino: 0, nino2: 0 };
  let lineasMenores: LineaMenor[] = [];
  let precioVenta = 0;
  let paxConSilla = 0;
  const lineasHab: { acom: AcomRoom; habitaciones: number; pax: number; pvp: number }[] = [];
  // `let`: si `input.edadesMenores` viene presente, estos 3 se RECALCULAN por
  // completo dentro de cada rama (usarFechas / tarifario_resultado) en cuanto
  // se conoce el umbral real de edad del hotel — nunca se usan los de arriba
  // en ese caso, solo sirven de valor por defecto/legado.
  let numNinos = Math.max(0, Math.trunc(Number(input.ninos) || 0));
  let numNinos2 = Math.max(0, Math.trunc(Number(input.ninos2) || 0));
  let numInfantes = Math.max(0, Math.trunc(Number(input.infantes) || 0));
  let distribucionMenores: AsignacionHabitacion[] | null = null;
  let edadesMenoresUsadas: number[] | null = null;
  // #125: edades de los menores de tarifa Niño y noches que ganó una promoción con «un niño gratis por habitación» (neto de la clase, ya ajustado).
  let edadesNinosUsadas: number[] | null = null;
  const nochesNinoGratis: Partial<Record<"nino" | "nino2", NocheNinoGratis[]>> = {};
  const nochesNinoGratisSet = (clase: "nino" | "nino2", n: NocheNinoGratis[] | undefined) => { if (n?.length) nochesNinoGratis[clase] = n; };
  const numMascotas = Math.max(0, Math.trunc(Number(input.mascotas) || 0));
  let meta: { hotel_nombre: string | null; destino_nombre: string | null; fecha_ida: string | null; fecha_regreso: string | null };
  let monedaReserva = "COP";  // moneda del paquete (USD si los hoteles son internacionales)
  // Nota especial de niño del hotel — se lee junto con el resto de datos del
  // hotel en cada rama. La tarifa/nota de INFANTE ya no vive aquí: vive en
  // tarifa_hotel (neto_infante/nota_infante), igual que niño 1/niño 2 — ver
  // el manejo de pvpPorAcom["infante"] más abajo.
  let ninoNotaTxt: string | null = null;
  let petCostoNeto = 0;
  let petCostoDesc: string | null = null;
  let petNotaTxt: string | null = null;
  let condicionesTarifa: CondicionTarifaAplicada[] = [];
  // #63: moneda origen del neto del hotel / de cada servicio (la venta publicada ya está en la moneda de la oferta: COP o USD).
  let monedaHotelOrigen63: "COP" | "USD" = "COP";
  const monedaServicios63: Record<number, "COP" | "USD"> = {};
  const vigencias63: VigenciaCompra63[] = [];
  const nombresVigHotel63 = new Set<string>();
  let descuentoHotel90: DescuentoAplicado | null = null; // #90: EBB/Long Stay vigente hoy para lo publicado (null = ninguno)
  // Entrega 5: reglas autorizadas leídas para lo publicado, y el descuento por acomodación cuando la precedencia con una promoción decide otro.
  let reglas90: ReglaDescuentoHotel[] | null = null;
  const descuentoPorAcom90: Record<string, DescuentoAplicado | null> = {};
  const descuento90De = (acom: string) => (acom in descuentoPorAcom90 ? descuentoPorAcom90[acom] : descuentoHotel90);
  let descuentoVivo90: DescuentoAplicado | null = null; // #90: el que aplicó el motor en vivo (porción/dinámico/empaquetado por fechas); solo para mostrar su etiqueta
  let porAcomVivo90: Record<string, DescuentoAplicado | null> | undefined; // entrega 5: el que decidió la precedencia por acomodación (motor en vivo)
  let rutaVivo90 = false;
  let promosVivo90: Record<string, PromoAplicada[]> | undefined; // #126-D: promociones ganadoras por acomodación (motor en vivo)
  const promosPublicado90: Record<string, PromoAplicada[]> = {}; // #126-D: idem para la re-liquidación de lo publicado

  const usarFechas = !!solicitud ||
    input.modulo !== "bloqueo" && input.modulo !== "dinamico" && !!input.fechaIda && !!input.fechaRegreso && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

  // Adults Only: el hotel no acepta niños ni infantes bajo ninguna circunstancia.
  // Pet friendly: el hotel debe aceptar mascotas para poder declararlas.
  // Cuenta menores tanto por el reparto manual legado (ninos/ninos2/infantes)
  // como por `edadesMenores` (su longitud, ANTES de clasificar por edad — acá
  // solo importa si hay alguien menor de edad, no en qué categoría cae).
  const hayMenoresDeclarados = numNinos > 0 || numNinos2 > 0 || numInfantes > 0 || (input.edadesMenores?.length ?? 0) > 0;
  if (!esServicios && (hayMenoresDeclarados || numMascotas > 0)) {
    const { data: hotelFlags } = await sb.from("hoteles").select("adults_only, pet_friendly").eq("id", input.hotelId).maybeSingle();
    if (hayMenoresDeclarados && hotelFlags?.adults_only)
      return { ok: false, error: "Este hotel es Adults Only: no acepta niños ni infantes." };
    if (numMascotas > 0 && !hotelFlags?.pet_friendly)
      return { ok: false, error: "Este hotel no acepta mascotas." };
  }

  // % de markup del paquete: el cargo de infante se configura a nivel NETO y
  // lleva el mismo margen que el resto de costos del hotel/servicios.
  let pctMk = 0;
  if (!esServicios) {
    const { data: pqMk } = await leerCompartida(lecturas, `sb:armado_paquetes:pct_mk:${input.paqueteId}`, () => sb.from("armado_paquetes").select("pct_mk").eq("id", input.paqueteId).maybeSingle());
    pctMk = Number(pqMk?.pct_mk) || 0;
  }

  if (!esServicios && usarFechas) {
    const numNoches = noches(input.fechaIda!, input.fechaRegreso!);
    if (numNoches <= 0) return { ok: false, error: "El regreso debe ser posterior a la ida." };
    { const vViaje = validarNochesViaje(numNoches); if (!vViaje.ok) return vViaje; } // entrega L: estadía máxima, también al reservar
    const admin = createAdminClient();
    let opcionesSolicitud: OpcionesSolicitudLiquidacion | undefined;
    if (solicitud) {
      const rv = await resolverVueloSolicitud(admin, input.paqueteId, origen);
      if (!rv.ok) return { ok: false, error: rv.error };
      opcionesSolicitud = {
        neta: solicitud.neta, categoria: input.categoria, regimen: input.regimen, fechaRegreso: input.fechaRegreso!, vuelo: rv.vuelo,
      };
    }
    const res = opcionesSolicitud
      ? await liquidarHotelPaqueteSolicitud(admin, input.paqueteId, input.hotelId, input.fechaIda!, numNoches, opcionesSolicitud)
      // Todas las combinaciones del hotel salen de UNA liquidación (devuelve `combos`); cada combinación elige la suya abajo. La clave lleva paquete, hotel, ida y noches.
      : await leerCompartida(lecturas, `admin:liquidarHotelPaquete:${input.paqueteId}:${input.hotelId}:${input.fechaIda}:${numNoches}`, () => liquidarHotelPaquete(admin, input.paqueteId, input.hotelId, input.fechaIda!, numNoches));
    const combo = res?.combos.find((c) => c.categoria === input.categoria && c.regimen === input.regimen);
    // Un servicio INCLUIDO sin vigencia/tarifa para esa fecha impide vender ese hotel (jamás sin el servicio): se dice cuál y por qué, no «sin tarifa».
    // (La firma pública de liquidarHotelPaquete no cambia: `errorServiciosIncluidos` viaja en el objeto que devuelve evaluarHotelPorFechas.)
    const errIncluidos = (res as { errorServiciosIncluidos?: string } | null)?.errorServiciosIncluidos;
    if (!combo && errIncluidos) return { ok: false, error: errIncluidos };
    const sinResolver = (res as { precedenciaSinResolver?: string } | null)?.precedenciaSinResolver;
    if (!combo && sinResolver) return { ok: false, error: MENSAJE_PRECEDENCIA_90 };
    if (!combo) return { ok: false, error: "No hay tarifa para esas fechas / categoría / régimen." };
    for (const [acom, p] of Object.entries(combo.precios)) pvpPorAcom[acom] = p;
    if (combo.preciosMenor2) for (const [acom, p] of Object.entries(combo.preciosMenor2)) pvpMenor2PorAcom[acom] = p;
    pvpInfanteSinFijo.mayor2 = combo.preciosSinFijo?.["infante"] ?? null;
    pvpInfanteSinFijo.menor2 = combo.preciosMenor2SinFijo?.["infante"] ?? null;
    if (combo.netos) for (const [acom, n] of Object.entries(combo.netos)) netoPorAcom[acom] = n;
    if (combo.netosHabitacion) for (const [acom, h] of Object.entries(combo.netosHabitacion)) netoHabitacionPorAcom[acom] = h;
    descuentoVivo90 = (res as { descuentoHotel?: DescuentoAplicado | null } | null)?.descuentoHotel ?? null;
    porAcomVivo90 = combo.descuentoPorAcom; // entrega 5: la etiqueta se arma por acomodación al final
    promosVivo90 = combo.promosPorAcom;
    rutaVivo90 = true;
    const baseFechas = (res as { composicionBase?: Omit<BaseMotor, "netos" | "pvps"> } | null)?.composicionBase;
    if (baseFechas) composicionBase = { ...baseFechas, netos: { ...(combo.netos ?? {}) }, ...(combo.netosHabitacion ? { netosHabitacion: { ...combo.netosHabitacion } } : {}) };
    meta = { hotel_nombre: res!.hotelNombre, destino_nombre: res!.destinoNombre, fecha_ida: input.fechaIda!, fecha_regreso: input.fechaRegreso! };

    const { data: hotelRowF, error: hotelRowFErr } = await leerCompartida(lecturas, `sb:hoteles:fila_por_fechas:${input.hotelId}`, () => sb
      .from("hoteles").select("edad_infante_min, edad_infante_max, edad_nino_min, edad_nino_max, pax_min, pax_max, moneda, nino_nota, pet_costo_neto, pet_costo_desc, pet_nota").eq("id", input.hotelId).maybeSingle());
    if (hotelRowFErr) return { ok: false, error: `No se pudo consultar el hotel: ${hotelRowFErr.message}` };
    monedaReserva = ((hotelRowF as { moneda?: string | null } | null)?.moneda) ?? "COP";
    if (solicitud && solicitud.neta.moneda !== monedaReserva) return { ok: false, error: "La moneda de la neta no coincide con la del hotel." };
    ninoNotaTxt = hotelRowF?.nino_nota ?? null;
    petCostoNeto = Number(hotelRowF?.pet_costo_neto) || 0;
    petCostoDesc = hotelRowF?.pet_costo_desc ?? null;
    petNotaTxt = hotelRowF?.pet_nota ?? null;

    const { data: acomCfgF } = await sb
      .from("hotel_acomodaciones")
      .select("acomodacion, pax_tarifa, pax_max, adt_min, adt_max, chd_min, chd_max, inf_min, inf_max")
      .eq("hotel_id", input.hotelId);
    const reglasF = (acomCfgF ?? []) as AcomConfig[];
    const paxTarifaF = (a: AcomRoom) => reglasF.find((x) => x.acomodacion === a)?.pax_tarifa ?? PAX_TARIFA_DEFAULT[a];

    // Regla de edad EFECTIVA de la estadía: override de las filas de
    // `tarifa_hotel` que REALMENTE liquidaron las acomodaciones de HABITACIÓN
    // que esta reserva SOLICITÓ (cantidad > 0 en `input.habitaciones`) —
    // nunca la unión de sencilla/doble/triple/multiple del combo completo:
    // una temporada usada solo por una acomodación no pedida no debe influir.
    // Identidad ya conocida vía `combo.temporadasTarifaPorAcom` — nunca se
    // vuelve a consultar ni se infiere desde el total agregado. ?? regla
    // general del hotel ?? defaults históricos. Sin temporadas identificadas
    // (paquete sin fechas reales o combo vacío), se queda con la regla
    // general normalizada.
    const generalEdadF: ReglaEdadGeneralParcial = {
      infanteMin: hotelRowF?.edad_infante_min ?? null, infanteMax: hotelRowF?.edad_infante_max ?? null,
      ninoMin: hotelRowF?.edad_nino_min ?? null, ninoMax: hotelRowF?.edad_nino_max ?? null,
    };
    // O3: la configuración de edades del hotel es OBLIGATORIA si hay menores (declarados por edad o por conteo): sin ella no se cotiza ni se reserva y el motivo es accionable.
    // Sin menores la regla no se usa (`REGLA_SIN_MENORES`), así que una reserva de solo adultos nunca depende de ella. Un override de tarifa no la reemplaza.
    let reglaEdadF: ReglaEdadTarifa = REGLA_SIN_MENORES;
    if (hayMenoresDeclarados) {
      const gF = validarEdadesGeneralesHotel(generalEdadF, meta.hotel_nombre);
      // O-1: este error también lo recibe un aliado B2B que reserva; el detalle de configuración queda solo en el log del servidor.
      if (!gF.ok) { console.error(`[computo] etapa=edades_hotel detalle=${gF.error}`); return { ok: false, error: MENSAJE_EDADES_HOTEL_PUBLICO }; }
      reglaEdadF = gF.regla;
    }
    const acomsSeleccionadasF = ACOM_ROOMS.filter((a) => Math.max(0, Math.trunc(Number(input.habitaciones?.[a]) || 0)) > 0);
    const temporadasSeleccionadasF = new Set<string>();
    for (const a of acomsSeleccionadasF) for (const t of combo.temporadasTarifaPorAcom?.[a] ?? []) temporadasSeleccionadasF.add(t);
    // Defecto real corregido (diagnóstico de producción, sep-2026): una
    // promoción de tipo descuento (SIN `precio_final_autoritativo`) gana la
    // noche por prioridad, pero la regla de edad sigue resolviendo contra la
    // tarifa BASE (`temporadasSeleccionadasF`, sin cambios) — así que las
    // CONDICIONES de tarifa necesitan un conjunto más amplio, que además
    // incluya la vigencia GANADORA de cada noche (`temporadasCondicionPorAcom`,
    // ver lib/reservar/liquidacionHotel.ts), para no perder la nota propia de
    // la promoción cuando su fila de `tarifa_hotel` la trae.
    const temporadasCondicionesF = new Set<string>(temporadasSeleccionadasF);
    for (const a of acomsSeleccionadasF) for (const t of combo.temporadasCondicionPorAcom?.[a] ?? []) temporadasCondicionesF.add(t);
    // #120: la tarifa sintética no tiene filas en tarifa_hotel: rige la regla de edad general del hotel.
    if (temporadasSeleccionadasF.size && !solicitud) {
      const { data: tarEdad, error: tarEdadErr } = await admin
        .from("tarifa_hotel")
        .select("tipo_habitacion, alimentacion, temporada, edad_infante_min, edad_infante_max, edad_nino_min, edad_nino_max, notas, grupo_id")
        .eq("hotel_id", input.hotelId)
        .eq("tipo_habitacion", input.categoria)
        .eq("alimentacion", input.regimen)
        .in("temporada", [...temporadasCondicionesF]);
      if (tarEdadErr) return { ok: false, error: `No se pudo validar la regla de edad de la tarifa: ${tarEdadErr.message}` };
      if (hayMenoresDeclarados) {
        const rEdadF = resolverReglaEdadEstadiaSegura({
          filas: (tarEdad ?? []) as FilaTarifaHotelEdadCruda[], categoria: input.categoria, regimen: input.regimen,
          temporadasUsadas: temporadasSeleccionadasF, general: generalEdadF,
        });
        if (!rEdadF.ok) return { ok: false, error: rEdadF.error };
        reglaEdadF = rEdadF.regla;
      }
      // Condiciones de tarifa/promoción realmente aplicadas — mismas filas ya
      // cargadas (ampliadas arriba para incluir la vigencia ganadora), nunca
      // una consulta ni resolución paralela (ver lib/calc/condicionesTarifa.ts).
      condicionesTarifa = extraerCondicionesTarifa({
        filas: (tarEdad ?? []) as { tipo_habitacion?: string | null; alimentacion?: string | null; temporada: string | null; notas?: string | null }[],
        categoria: input.categoria, regimen: input.regimen, temporadasUsadas: temporadasCondicionesF,
      });
    }

    // Reclasifica ninos/ninos2/infantes desde la edad real de cada menor
    // (nunca desde lo que haya mandado el cliente) ANTES de sumar su tarifa
    // al precio — necesita la regla de edad EFECTIVA (arriba) Y la config real
    // de habitaciones (para distribuir por habitación), ambas ya consultadas.
    if (input.edadesMenores !== undefined) {
      const rMenores = resolverMenoresPorEdad(input, reglaEdadF.infanteMax, reglaEdadF.ninoMax, pvpPorAcom, reglasF, solicitud ? input.adultosReales : undefined);
      if (!rMenores.ok) return { ok: false, error: rMenores.error };
      numNinos = rMenores.numNinos; numNinos2 = rMenores.numNinos2; numInfantes = rMenores.numInfantes;
      distribucionMenores = rMenores.distribucion;
      edadesMenoresUsadas = rMenores.edades;
      edadesNinosUsadas = rMenores.edadesNinos;
    }
    if (combo.ninoGratisNoches?.nino) nochesNinoGratis.nino = combo.ninoGratisNoches.nino;
    if (combo.ninoGratisNoches?.nino2) nochesNinoGratis.nino2 = combo.ninoGratisNoches.nino2;
    for (const a of ACOM_ROOMS) {
      const rooms = Math.max(0, Math.trunc(Number(input.habitaciones?.[a]) || 0));
      if (rooms <= 0 || pvpPorAcom[a] == null) continue;
      // #120: con adultos reales el hotel ocupa las plazas con menos adultos (el niño ocupa la plaza libre): `pax` = adultos REALES de esta acomodación (vuelo, sillas y servicios los siguen).
      const pax = solicitud && distribucionMenores ? distribucionMenores.filter((d) => d.acom === a).reduce((s, d) => s + d.adultos, 0) : rooms * paxTarifaF(a);
      precioVenta += pax * pvpPorAcom[a];
      paxConSilla += pax;
      lineasHab.push({ acom: a, habitaciones: rooms, pax, pvp: pvpPorAcom[a] });
    }
    // Menores (migración 226): parte de hotel por la CLASE del hotel (infante /
    // Niño 1 / Niño 2) y vuelo + servicios por EDAD — menor de 2 años = tarifa
    // de infante (no ocupa silla); desde los 2 años = adulto en vuelo y servicios.
    menoresDeDos = contarMenoresDeDos(input.edadesMenores !== undefined ? edadesMenoresUsadas : null, reglaEdadF.infanteMax, { infante: numInfantes, nino: numNinos, nino2: numNinos2 });
    const tarifaMenoresF = tarifarMenores({
      totales: { infante: numInfantes, nino: numNinos, nino2: numNinos2 },
      menoresDeDos, pvp: pvpPorAcom, pvpMenor2: pvpMenor2PorAcom,
    });
    if (!tarifaMenoresF.ok) return { ok: false, error: tarifaMenoresF.error };
    precioVenta += tarifaMenoresF.total; paxConSilla += tarifaMenoresF.paxConSilla;
    lineasMenores = tarifaMenoresF.lineas;
    if (paxConSilla <= 0) return { ok: false, error: "Indica al menos una habitación (cantidad por tipo)." };
    // #120: la elección de reparto congelada al valorar (adultos/niños/infantes) se REACREDITA contra la clasificación vigente: si cambió una regla de edad o la configuración
    // del hotel, no se cobra ni se convierte con importes calculados para otros conteos.
    if (solicitud) {
      const rp = solicitud.neta.reparto;
      const adultosAhora = lineasHab.reduce((s, l) => s + l.pax, 0);
      if (rp.adultos !== adultosAhora || rp.ninos !== numNinos + numNinos2 || rp.infantes !== numInfantes)
        return { ok: false, error: `La clasificación de los viajeros cambió desde que se valoró la solicitud (valorada con ${rp.adultos} adulto(s), ${rp.ninos} niño(s) y ${rp.infantes} infante(s); ahora ${adultosAhora}, ${numNinos + numNinos2} y ${numInfantes}): pide una nueva valoración.` };
    }

    const realF = clasificarPorEdad(
      input.pasajeros.map((p) => calcularEdad(p.fechaNacimiento, meta.fecha_ida)),
      reglaEdadF.infanteMax, reglaEdadF.ninoMax
    );
    // Sin pasajeros (cotización preliminar desde el carrito público) se omite la
    // validación de edades vs acomodación; se revalida al convertir en contrato.
    if (input.pasajeros.length || input.validarOcupacion) {
      const habNumF: Record<string, number> = {};
      for (const a of ACOM_ROOMS) { const n = Math.max(0, Math.trunc(Number(input.habitaciones?.[a]) || 0)); if (n > 0) habNumF[a] = n; }
      const valF = validarReservaHabitaciones({
        habitaciones: habNumF, reglas: reglasF, ninosDeclarados: numNinos + numNinos2,
        adultosReales: solicitud ? lineasHab.reduce((s, l) => s + l.pax, 0) : undefined,
        infantesDeclarados: numInfantes,
        paxMinHotel: hotelRowF?.pax_min ?? null, paxMaxHotel: hotelRowF?.pax_max ?? null, real: input.pasajeros.length ? realF : undefined,
      });
      if (valF.errores.length) return { ok: false, error: valF.errores.join(" ") };
    }
  } else if (!esServicios) {
    let q = sb
      .from("tarifario_resultado_publicable")
      .select("acomodacion, precio_pvp, precio_pvp_menor2, precio_pvp_sin_fijo, precio_pvp_menor2_sin_fijo, hotel_nombre, destino_nombre, fecha_ida, fecha_regreso, moneda, noches, procedencia_temporadas")
      .eq("paquete_id", input.paqueteId)
      .eq("hotel_id", input.hotelId)
      .eq("categoria", input.categoria)
      .eq("regimen", input.regimen);
    // El filtro sale ÚNICAMENTE del origen ya validado y discriminado por
    // `resolverOrigenVuelo` (nunca de los campos crudos `input.bloqueoId`/
    // `empaquetadoId`/`salidaId` por separado) — así la fila de tarifario
    // que se usa para el precio es exactamente la que pertenece al origen
    // resuelto, para este paquete/hotel/categoría/régimen, o no hay fila.
    if (origen.tipo === "salida") q = q.eq("salida_id", origen.id);
    else if (origen.tipo === "empaquetado") q = q.eq("empaquetado_id", origen.id);
    else if (origen.tipo === "bloqueo") q = q.eq("bloqueo_id", origen.id);
    else q = q.is("bloqueo_id", null).is("empaquetado_id", null).is("salida_id", null);
    const { data: filas, error: fe } = await q;
    if (fe) return { ok: false, error: fe.message };
    // Si el tarifario del paquete no se pudo publicar (generación fallida) no es que «no exista» la tarifa: se dice, con un aviso neutro (esta ruta también la usa el cliente).
    if ((!filas || !filas.length) && await paqueteConTarifarioFallido(input.paqueteId)) return { ok: false, error: MENSAJE_PAQUETE_NO_DISPONIBLE_CLIENTE };
    if (!filas || !filas.length) return { ok: false, error: "No se encontró la tarifa seleccionada en el tarifario." };
    // #127: la fila publicada es una caché de la estadía; el cierre general del hotel (`hotel_blackouts`) puede haberse cargado DESPUÉS de publicarla (o de abrir este carrito).
    // La venta nunca se apoya en que la regeneración haya llegado: se vuelve a comprobar aquí, contra la base, en cada reserva/cotización/conversión. Falla cerrada.
    const f0c = filas[0] as { fecha_ida?: string | null; noches?: number | null };
    if (f0c.fecha_ida && f0c.noches) {
      if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, error: "No se pudo validar la disponibilidad del hotel. Intenta de nuevo." };
      const rc = await leerCompartida(lecturas, `admin:hotel_blackouts:${input.hotelId}`, () => cargarCierresHoteles(createAdminClient(), [input.hotelId], hoyISO()));
      if (rc.error) {
        console.error(`[computarReserva] etapa=hotel_blackouts hotelId=${input.hotelId} detalle=${rc.error instanceof Error ? rc.error.message : JSON.stringify(rc.error)}`);
        return { ok: false, error: "No se pudo validar la disponibilidad del hotel. Intenta de nuevo." };
      }
      const cierre = resolverCierresEstadia(rc.porHotel.get(input.hotelId), f0c.fecha_ida, f0c.noches);
      if (cierre.totalCerrado) return { ok: false, error: MENSAJE_HOTEL_CERRADO };
      if (cierre.cubren.length) {
        const cerrada = (a: string) => cierre.cerrada(input.categoria, a);
        // Una habitación pedida y cerrada NO se omite en silencio (se vendería el resto sin esa habitación): se rechaza. Igual con menores si se cierra su clase.
        for (const a of ACOM_ROOMS) if (Math.max(0, Math.trunc(Number(input.habitaciones?.[a]) || 0)) > 0 && cerrada(a)) return { ok: false, error: MENSAJE_HOTEL_CERRADO };
        if (hayMenoresDeclarados && (["nino", "nino2", "infante"] as const).some(cerrada)) return { ok: false, error: MENSAJE_HOTEL_CERRADO };
        for (let i = filas.length - 1; i >= 0; i--) { const a = filas[i].acomodacion; if (a && cerrada(a)) filas.splice(i, 1); }
        if (!filas.length) return { ok: false, error: MENSAJE_HOTEL_CERRADO };
      }
    }
    for (const f of filas) {
      if (!f.acomodacion) continue;
      pvpPorAcom[f.acomodacion] = f.precio_pvp;
      procedenciaPorAcom[f.acomodacion] = (f as { procedencia_temporadas?: ProcedenciaTemporadaJSON[] | null }).procedencia_temporadas;
      if (f.precio_pvp_menor2 != null) pvpMenor2PorAcom[f.acomodacion] = f.precio_pvp_menor2;
      if (f.acomodacion === "infante") {
        pvpInfanteSinFijo.mayor2 = f.precio_pvp_sin_fijo ?? null;
        pvpInfanteSinFijo.menor2 = f.precio_pvp_menor2_sin_fijo ?? null;
      }
    }
    meta = filas[0];
    monedaReserva = (filas[0] as { moneda?: string | null }).moneda ?? "COP";
    // Composición que el generador guardó para ESTA estadía (generación publicada). Solo se lee; si falta, es ilegible o el precio de una línea no es exactamente el publicado, la cotización no la lleva.
    if (process.env.SUPABASE_SERVICE_ROLE_KEY && origen.tipo !== "ninguno") {
      const f0 = filas[0] as { fecha_ida?: string | null; noches?: number | null };
      if (f0.fecha_ida && f0.noches) {
        try {
          const adminC = createAdminClient();
          const { data: pqPub } = await leerCompartida(lecturas, `admin:armado_paquetes:generacion_publicada:${input.paqueteId}`, () => adminC.from("armado_paquetes").select("tarifario_generacion_publicada").eq("id", input.paqueteId).maybeSingle());
          composicionBase = await leerComposicionTarifario(adminC, {
            paqueteId: input.paqueteId, generacionPublicada: pqPub?.tarifario_generacion_publicada != null ? Number(pqPub.tarifario_generacion_publicada) : null,
            clave: claveComposicion({ ...origenDeClave(origen), hotelId: input.hotelId, categoria: input.categoria, regimen: input.regimen, fechaIda: f0.fecha_ida, noches: f0.noches }),
          });
        } catch {
          composicionBase = null; // dato interno: si no se puede leer, la cotización sigue sin composición (nunca se bloquea la venta)
        }
      }
    }

    // #90: EBB / Long Stay sobre lo PUBLICADO. La fila publicada guarda siempre la tarifa BASE (un % que depende del día de la compra no puede quedar congelado: se vencería).
    // Aquí, con la fecha del SERVIDOR (la misma al cotizar y al convertir), se recompone el PVP desde la composición que guardó el generador. Sin composición que lo acredite no se
    // inventa un precio: se rechaza. (La porción «desde» no es una estadía concreta: no se compone y no recibe descuento.)
    const f0d = filas[0] as { fecha_ida?: string | null; noches?: number | null };
    if (f0d.fecha_ida && f0d.noches) {
      // Sin la clave de servicio no se pueden leer las reglas (RLS las oculta a roles externos): seguir sería cotizar a precio base. Falla cerrado.
      if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, error: "No se pudieron validar las promociones del hotel. Intenta de nuevo." };
      const rg = await leerCompartida(lecturas, `admin:reglas_descuento:${input.hotelId}`, () => cargarReglasDescuentoHotel(createAdminClient(), input.hotelId));
      if (!rg.ok) {
        console.error(`[computarReserva] etapa=hotel_reglas_descuento hotelId=${input.hotelId} detalle=${rg.detalle}`);
        return { ok: false, error: "No se pudieron validar las promociones del hotel. Intenta de nuevo." };
      }
      descuentoHotel90 = resolverDescuentoHotel(rg.reglas, { fechaReserva: fechaNegocio(), fechaIda: f0d.fecha_ida, numNoches: f0d.noches });
      reglas90 = rg.reglas;
      // Entrega 5: si la estadía publicada lleva promociones, la precedencia con EBB / Long Stay se decide AQUÍ (fecha de compra real),
      // con la combinación VIGENTE de cada promoción. Si la promoción queda fuera, el precio se recompone con el neto sin ella.
      const promPub = composicionBase?.promociones;
      if (promPub && Object.keys(promPub).length) {
        // Solo cuando la estadía publicada lleva promociones: su combinación VIGENTE (la del momento de generar pudo cambiar).
        const { data: tempsC, error: tempsCErr } = await leerCompartida(lecturas, `admin:combinacion_promociones:${input.hotelId}`, () => createAdminClient().from("hotel_temporadas").select("nombre, tipo, hotel_promocion_combinacion(estado, alternativas, acumulable_ebb, acumulable_long_stay, orden)").eq("hotel_id", input.hotelId));
        if (tempsCErr) return { ok: false, error: "No se pudieron validar las promociones del hotel. Intenta de nuevo." };
        const comb = new Map<string, CombinacionPromo | null>();
        for (const t of (tempsC ?? []) as { nombre: string; tipo?: string | null; hotel_promocion_combinacion?: unknown }[]) if ((t.tipo ?? "tarifa") !== "tarifa") comb.set(t.nombre, normCombinacion(t.hotel_promocion_combinacion));
        const netosSin: Record<string, number> = {};
        for (const [acom, p] of Object.entries(promPub)) {
          const d = resolverPrecedencia({ promos: p.nombres.map((n) => ({ nombre: n, combinacion: comb.get(n) ?? null })), reglas: rg.reglas, fechaReserva: fechaNegocio(), fechaIda: f0d.fecha_ida, numNoches: f0d.noches });
          if (!d.ok) { console.error(`[computarReserva] etapa=precedencia_promociones hotelId=${input.hotelId} detalle=${d.detalle}`); return { ok: false, error: MENSAJE_PRECEDENCIA_90 }; }
          if (!mismoDescuento(d.descuento, descuentoHotel90)) descuentoPorAcom90[acom] = d.descuento;
          if (!d.usarPromocion) {
            if (p.netoSinPromocion == null) return { ok: false, error: MENSAJE_PRECEDENCIA_90 };
            netosSin[acom] = p.netoSinPromocion;
          }
        }
        // El precio publicado sigue verificándose contra su composición; solo cambia el neto desde el que se recompone.
        if (composicionBase && Object.keys(netosSin).length) {
          const nh = { ...(composicionBase.netosHabitacion ?? {}) };
          for (const a of Object.keys(netosSin)) delete nh[a];
          composicionBase = { ...composicionBase, netos: { ...composicionBase.netos, ...netosSin }, netosHabitacion: nh };
        }
      }
    }
    if (descuentoHotel90 || Object.keys(descuentoPorAcom90).length) {
      if (!composicionBase) return { ok: false, error: "Este hotel tiene una promoción por anticipación o estadía que no se puede aplicar al precio publicado: regenera el tarifario del paquete antes de cotizar o reservar." };
      const compPublicada = composicionBase; // netas SIN descuento: base para recomponer el precio normal del infante
      const netosD: Record<string, number> = { ...composicionBase.netos };
      const pvpsD: Record<string, { pvp: number; pvpMenor2: number | null }> = { ...(composicionBase.pvps ?? {}) };
      for (const acom of Object.keys(pvpPorAcom)) {
        const r = pvpPublicadoConDescuento(composicionBase, { clave: acom, pvpPublicado: pvpPorAcom[acom], menorDeDos: false, descuento: descuento90De(acom), moneda: monedaReserva });
        if (!r) return { ok: false, error: "El precio publicado no coincide con su composición, así que no se puede aplicar la promoción del hotel: regenera el tarifario del paquete antes de cotizar o reservar." };
        pvpPorAcom[acom] = r.pvp; netosD[acom] = r.neto;
        let menor2 = pvpsD[acom]?.pvpMenor2 ?? null;
        if (pvpMenor2PorAcom[acom] != null) {
          const m = pvpPublicadoConDescuento(composicionBase, { clave: acom, pvpPublicado: pvpMenor2PorAcom[acom], menorDeDos: true, descuento: descuento90De(acom), moneda: monedaReserva });
          if (!m) return { ok: false, error: "El precio publicado no coincide con su composición, así que no se puede aplicar la promoción del hotel: regenera el tarifario del paquete antes de cotizar o reservar." };
          pvpMenor2PorAcom[acom] = m.pvp; menor2 = m.pvp;
        }
        pvpsD[acom] = { pvp: r.pvp, pvpMenor2: menor2 };
      }
      composicionBase = { ...composicionBase, netos: netosD, pvps: pvpsD };
      // El precio NORMAL del infante (el que rige si un servicio opcional le cobra) también lleva el descuento: el PVP fijo, cuando no se activa la fórmula normal, queda intacto.
      for (const ruta of ["mayor2", "menor2"] as const) {
        const normal = pvpInfanteSinFijo[ruta];
        if (normal == null) continue;
        const d = pvpInfanteNormalConDescuento(compPublicada, { pvpNormalPublicado: normal, menorDeDos: ruta === "menor2", descuento: descuento90De("infante"), moneda: monedaReserva });
        if (d == null) return { ok: false, error: "El precio publicado no coincide con su composición, así que no se puede aplicar la promoción del hotel: regenera el tarifario del paquete antes de cotizar o reservar." };
        pvpInfanteSinFijo[ruta] = d;
      }
    }

    // Umbral real de edad del hotel — consultado ANTES de decidir cuántos
    // niños/infantes se cobran, para poder reclasificar por edad si
    // `input.edadesMenores` viene presente (nunca después: la fila se
    // reutiliza más abajo también para `nino_nota`/mascota y para la
    // validación de edades reales).
    const { data: hotelRow, error: hotelRowErr } = await leerCompartida(lecturas, `sb:hoteles:fila_publicada:${input.hotelId}`, () => sb
      .from("hoteles")
      .select("edad_infante_min, edad_infante_max, edad_nino_min, edad_nino_max, pax_min, pax_max, nino_nota, pet_costo_neto, pet_costo_desc, pet_nota, moneda")
      .eq("id", input.hotelId)
      .maybeSingle());
    if (hotelRowErr) return { ok: false, error: `No se pudo consultar el hotel: ${hotelRowErr.message}` };
    monedaHotelOrigen63 = monedaNormalizada63((hotelRow as { moneda?: string | null } | null)?.moneda);
    ninoNotaTxt = hotelRow?.nino_nota ?? null;
    petCostoNeto = Number(hotelRow?.pet_costo_neto) || 0;
    petCostoDesc = hotelRow?.pet_costo_desc ?? null;
    petNotaTxt = hotelRow?.pet_nota ?? null;

    const { data: acomCfg } = await leerCompartida(lecturas, `sb:hotel_acomodaciones:${input.hotelId}`, () => sb
      .from("hotel_acomodaciones")
      .select("acomodacion, pax_tarifa, pax_max, adt_min, adt_max, chd_min, chd_max, inf_min, inf_max")
      .eq("hotel_id", input.hotelId));
    const reglas = (acomCfg ?? []) as AcomConfig[];
    const paxTarifa = (a: AcomRoom) => {
      const c = reglas.find((x) => x.acomodacion === a);
      return c?.pax_tarifa ?? PAX_TARIFA_DEFAULT[a];
    };

    // Regla general del hotel normalizada — punto de partida; se reemplaza más
    // abajo por la regla EFECTIVA (override de las filas de `tarifa_hotel` que
    // realmente liquidan las habitaciones) en cuanto se conocen esas filas
    // (requiere service-role + fechas, igual candado que el costo neto).
    const generalEdad: ReglaEdadGeneralParcial = {
      infanteMin: hotelRow?.edad_infante_min ?? null, infanteMax: hotelRow?.edad_infante_max ?? null,
      ninoMin: hotelRow?.edad_nino_min ?? null, ninoMax: hotelRow?.edad_nino_max ?? null,
    };
    // O3: ver la nota de la ruta por fechas — obligatoria con menores, irrelevante sin ellos.
    let reglaEdad: ReglaEdadTarifa = REGLA_SIN_MENORES;
    if (hayMenoresDeclarados) {
      const g = validarEdadesGeneralesHotel(generalEdad, meta?.hotel_nombre ?? null);
      if (!g.ok) { console.error(`[computo] etapa=edades_hotel detalle=${g.error}`); return { ok: false, error: MENSAJE_EDADES_HOTEL_PUBLICO }; }
      reglaEdad = g.regla;
    }

    // `lineasHab` se arma ANTES de resolver menores/regla de edad — no
    // depende de ellas (solo de habitaciones × pvp del tarifario congelado).
    for (const a of ACOM_ROOMS) {
      const rooms = Math.max(0, Math.trunc(Number(input.habitaciones?.[a]) || 0));
      if (rooms <= 0 || pvpPorAcom[a] == null) continue;
      const pvp = pvpPorAcom[a];
      const pax = rooms * paxTarifa(a);
      precioVenta += pax * pvp;
      paxConSilla += pax;
      lineasHab.push({ acom: a, habitaciones: rooms, pax, pvp });
    }

    // Costo neto del hotel + control de VIGENCIA DE COMPRA. El PVP del tarifario
    // está congelado, pero la tarifa neta se liquida con la vigencia de HOY: si
    // la vigencia de compra del hotel ya venció (o ya no hay tarifa), NO se vende
    // —antes se creaba la venta con costo 0 (rentabilidad inflada y sin CxP de
    // hotel). Decisión del negocio: no dejar vender lo vencido. (Bloqueo: fechas
    // fijas del record.) Requiere service-role: la tarifa neta es interna.
    // De paso, es la ÚNICA rama que sabe qué filas de `tarifa_hotel` liquidaron
    // de verdad las habitaciones — de ahí sale la regla de edad EFECTIVA.
    const TARIFA_VENCIDA = "Esta tarifa ya no está vigente para compra (la vigencia del hotel venció). Pide regenerar el tarifario con vigencias vigentes antes de reservar.";
    let numNochesVig = 0;
    let temporadasVig: TemporadaRango[] = [];
    let tarRowsVig: FilaTarifaHotelEdadCruda[] = [];
    type TarRow = FilaTarifaHotelEdadCruda & { neto_sencilla: number | null; neto_doble: number | null; neto_triple: number | null; neto_multiple: number | null; neto_nino: number | null; neto_nino2: number | null; neto_infante: number | null; notas: string | null; precio_final_autoritativo: boolean | null };
    const colDe: Record<string, keyof TarRow> = { sencilla: "neto_sencilla", doble: "neto_doble", triple: "neto_triple", multiple: "neto_multiple", nino: "neto_nino", nino2: "neto_nino2", infante: "neto_infante" };
    // #43/#60: armado único del mapa de netos (clave = nombre, o nombre + grupo de días).
    const netoPorTemporadaDe = (rows: TarRow[], acom: string): Record<string, number | null> => {
      const col = colDe[acom];
      if (!col) return {};
      return netosDeColumna(filasPorClave(rows.filter((r) => r.temporada)), col);
    };
    // Temporadas marcadas como PRECIO FINAL AUTORITATIVO (migración 179,
    // `tarifa_hotel.precio_final_autoritativo`) dentro de las filas YA
    // filtradas por categoría/régimen — se pasa a los liquidadores de abajo
    // para que una promoción Dubai con descuento/suplemento/edades propios
    // nunca se recalcule desde su temporada base. Vacío = comportamiento
    // legacy sin cambios (ninguna fila marcada).
    const precioFinalTemporadasDe = (rows: TarRow[]): Set<string> =>
      clavesPrecioFinal(filasPorClave(rows.filter((r) => r.temporada)));
    // Entrega 5: el costo sale de la MISMA decisión de precedencia (promoción / EBB / Long Stay) que el precio. Sin reglas leídas
    // (`reglas90` null) es exactamente el cálculo de siempre: la promoción entra y no hay descuento.
    const costoConPrecedencia = (args: Parameters<typeof liquidarConPrecedencia>[0]) => liquidarConPrecedencia(args, { reglas: reglas90, fechaReserva: fechaNegocio() });
    const conServiceRole = !!process.env.SUPABASE_SERVICE_ROLE_KEY && !!meta.fecha_ida && !!meta.fecha_regreso;
    // #1 (identidad de vigencia): ¿sigue vigente, por IDENTIDAD, la fuente que
    // generó el precio PUBLICADO de `acom`? Verifica cada `temporada_id` de
    // `procedenciaPorAcom[acom]` contra las temporadas de ESTE hotel (`temporadaPorId`,
    // poblado abajo tras leer `hotel_temporadas`) — existe + vigencia de compra
    // cubre hoy — nunca vuelve a liquidar. Sin procedencia, o con algún
    // elemento sin `temporada_id` (publicación anterior a esta verificación),
    // no es resoluble de forma inequívoca: se rechaza hasta regenerar el
    // tarifario, aunque el cálculo por valor (más abajo) encuentre una fuente
    // alternativa. Declarada ANTES del `if (conServiceRole)` porque la usan
    // DOS bloques separados de esa rama (habitaciones y menores) — `let`
    // porque `temporadaPorId` recién se llena dentro del primero.
    let temporadaPorId = new Map<number, TemporadaRango>();
    const hoyIdentidad = hoyISO();
    const identidadVigenteAcom = (acom: string): boolean => {
      const procedencia = procedenciaPorAcom[acom];
      if (!procedencia?.length || procedencia.some((e) => e.temporada_id == null)) return false;
      return procedencia.every((e) => {
        const t = temporadaPorId.get(e.temporada_id as number);
        return !!t && compraVigente(t, hoyIdentidad);
      });
    };
    const TARIFA_PROCEDENCIA_NO_VERIFICABLE = "No se pudo verificar la vigencia exacta de esta tarifa (la publicación es anterior a este control, o su fuente ya no es la misma). Regenera el tarifario del paquete antes de cotizar o reservar.";
    if (conServiceRole) {
      const admin = createAdminClient();
      numNochesVig = noches(meta.fecha_ida!, meta.fecha_regreso!);
      const [{ data: temps, error: tempsErr }, { data: tarRows, error: tarRowsErr }] = await Promise.all([
        leerCompartida(lecturas, `admin:hotel_temporadas:${input.hotelId}`, () => admin.from("hotel_temporadas").select(`id, nombre, fecha_inicio, fecha_fin, prioridad, compra_inicio, compra_fin, tipo, descuento_valor, rangos, blackouts, min_noches, regimen_restringido, hotel_temporada_grupos(id, dias, activo), ${SELECT_PROMO_VIGENCIA}`).eq("hotel_id", input.hotelId).order("orden").order("id")),
        // La tarifa neta SÍ depende del combo (categoría y régimen): se lee por combo, sin memo.
        admin.from("tarifa_hotel").select("tipo_habitacion, alimentacion, temporada, neto_sencilla, neto_doble, neto_triple, neto_multiple, neto_nino, neto_nino2, neto_infante, edad_infante_min, edad_infante_max, edad_nino_min, edad_nino_max, notas, precio_final_autoritativo, grupo_id, temporada_base").eq("hotel_id", input.hotelId).eq("tipo_habitacion", input.categoria).eq("alimentacion", input.regimen),
      ]);
      if (tempsErr) return { ok: false, error: `No se pudo validar la vigencia de temporadas del hotel: ${tempsErr.message}` };
      if (tarRowsErr) return { ok: false, error: `No se pudo validar la tarifa neta del hotel: ${tarRowsErr.message}` };
      temporadasVig = (temps ?? []).map(toTemporadaRango);
      tarRowsVig = (tarRows ?? []) as TarRow[];
      temporadaPorId = new Map(temporadasVig.filter((t) => t.id != null).map((t) => [t.id as number, t] as const));

      // Solo las temporadas de las acomodaciones REALMENTE seleccionadas
      // (`lineasHab`, ya filtrado a `rooms > 0`) — nunca una unión global de
      // sencilla/doble/triple/multiple: una reserva de solo "doble" no debe
      // verse afectada por que "triple" (no pedida) haya usado otra temporada.
      const temporadasEstadia = new Set<string>();
      // Defecto real corregido (diagnóstico de producción, sep-2026): además
      // de `temporadaTarifa` (la base, para la regla de EDAD — sin cambios),
      // se acumula `temporadaGanadora` de cada noche (`r.procedencia`, ya
      // deduplicada) — una promoción de tipo descuento (sin `precio_final_
      // autoritativo`) gana la noche por prioridad pero `temporadaTarifa`
      // apunta a la base, así que su propia nota en `tarifa_hotel.notas` se
      // perdía. `tarRowsVig` ya trae TODAS las temporadas del combo (sin
      // filtro `.in("temporada", …)`, ver la consulta arriba), así que no
      // hace falta una consulta adicional — solo ampliar el set que se le
      // pasa a `extraerCondicionesTarifa`.
      const temporadasCondiciones = new Set<string>();
      const precioFinalTemporadasVig = precioFinalTemporadasDe(tarRowsVig as TarRow[]);
      const basePromoVig = basesPromoDeFilas(filasPorClave(tarRowsVig as TarRow[]));
      for (const l of lineasHab) {
        if (!identidadVigenteAcom(l.acom)) return { ok: false, error: TARIFA_PROCEDENCIA_NO_VERIFICABLE };
        const netoPorTemporada = netoPorTemporadaDe(tarRowsVig as TarRow[], l.acom);
        const lp = costoConPrecedencia({ fechaIda: meta.fecha_ida!, numNoches: numNochesVig, temporadas: temporadasVig, netoPorTemporada, regimen: input.regimen, precioFinalTemporadas: precioFinalTemporadasVig, basePromoPorClave: basePromoVig, acomodacion: l.acom, ocupantes: paxTarifa(l.acom) });
        if (lp == null) return { ok: false, error: TARIFA_VENCIDA };
        if (!lp.ok) return { ok: false, error: MENSAJE_PRECEDENCIA_90 };
        const r = lp.r;
        promosPublicado90[l.acom] = promocionesAplicadasDe(r.procedencia, temporadasVig, r.nochesPorGanadora);
        netoPorAcom[l.acom] = aplicarDescuentoNeta(r.total, lp.descuento, monedaHotelOrigen63);
        // Reparto exacto: el EBB y el redondeo se aplican UNA vez sobre el total de la habitación.
        if (r.habitacion) netoHabitacionPorAcom[l.acom] = { ...r.habitacion, total: aplicarDescuentoNeta(r.habitacion.total, lp.descuento, monedaHotelOrigen63) };
        for (const t of r.temporadasTarifa) { temporadasEstadia.add(t); temporadasCondiciones.add(t); }
        for (const p of r.procedencia) temporadasCondiciones.add(p.temporadaGanadora);
        if (oferta63) {
          for (const t of r.temporadasTarifa) nombresVigHotel63.add(t);
          for (const p of r.procedencia) nombresVigHotel63.add(p.temporadaGanadora);
        }
      }
      if (hayMenoresDeclarados) {
        const rEdad = resolverReglaEdadEstadiaSegura({
          filas: tarRowsVig, categoria: input.categoria, regimen: input.regimen,
          temporadasUsadas: temporadasEstadia, general: generalEdad,
        });
        if (!rEdad.ok) return { ok: false, error: rEdad.error };
        reglaEdad = rEdad.regla;
      }
      // Condiciones de tarifa/promoción realmente aplicadas — mismas filas
      // (`tarRowsVig`), conjunto de temporadas AMPLIADO (`temporadasCondiciones`,
      // ver comentario arriba) — nunca una consulta ni resolución paralela
      // (ver lib/calc/condicionesTarifa.ts).
      condicionesTarifa = extraerCondicionesTarifa({
        filas: tarRowsVig, categoria: input.categoria, regimen: input.regimen, temporadasUsadas: temporadasCondiciones,
      });
    }

    if (input.edadesMenores !== undefined) {
      const rMenores = resolverMenoresPorEdad(input, reglaEdad.infanteMax, reglaEdad.ninoMax, pvpPorAcom, reglas);
      if (!rMenores.ok) return { ok: false, error: rMenores.error };
      numNinos = rMenores.numNinos; numNinos2 = rMenores.numNinos2; numInfantes = rMenores.numInfantes;
      distribucionMenores = rMenores.distribucion;
      edadesMenoresUsadas = rMenores.edades;
      edadesNinosUsadas = rMenores.edadesNinos;
    }
    // Menores (migración 226) — misma regla que la rama por fechas de arriba.
    menoresDeDos = contarMenoresDeDos(input.edadesMenores !== undefined ? edadesMenoresUsadas : null, reglaEdad.infanteMax, { infante: numInfantes, nino: numNinos, nino2: numNinos2 });
    const tarifaMenores = tarifarMenores({
      totales: { infante: numInfantes, nino: numNinos, nino2: numNinos2 },
      menoresDeDos, pvp: pvpPorAcom, pvpMenor2: pvpMenor2PorAcom,
    });
    if (!tarifaMenores.ok) return { ok: false, error: tarifaMenores.error };
    precioVenta += tarifaMenores.total; paxConSilla += tarifaMenores.paxConSilla;
    lineasMenores = tarifaMenores.lineas;

    if (paxConSilla <= 0) return { ok: false, error: "Indica al menos una habitación (cantidad por tipo)." };

    if (conServiceRole) {
      const precioFinalTemporadasMenores = precioFinalTemporadasDe(tarRowsVig as TarRow[]);
      const basePromoMenores = basesPromoDeFilas(filasPorClave(tarRowsVig as TarRow[]));
      // #63: la vigencia de compra de la tarifa de un MENOR también respalda el precio (puede ganar otra temporada que la del adulto).
      const recogerVigenciaMenor63 = (acom: "nino" | "nino2" | "infante", precioFinal: Set<string>) => {
        const r = liquidarHotelNochesConTemporadas({ fechaIda: meta.fecha_ida!, numNoches: numNochesVig, temporadas: temporadasVig, netoPorTemporada: netoPorTemporadaDe(tarRowsVig as TarRow[], acom), regimen: input.regimen, precioFinalTemporadas: precioFinal, basePromoPorClave: basePromoMenores, acomodacion: acom });
        if (r == null) return;
        for (const t of r.temporadasTarifa) nombresVigHotel63.add(t);
        for (const p of r.procedencia) nombresVigHotel63.add(p.temporadaGanadora);
      };
      if (oferta63) {
        if (numNinos > 0) recogerVigenciaMenor63("nino", precioFinalTemporadasMenores);
        if (numNinos2 > 0) recogerVigenciaMenor63("nino2", precioFinalTemporadasMenores);
        if (numInfantes > 0) recogerVigenciaMenor63("infante", precioFinalTemporadasMenores);
        for (const t of temporadasVig) {
          if (nombresVigHotel63.has(t.nombre)) vigencias63.push({ origen: "hotel", ref: t.nombre, compra_inicio: t.compra_inicio ?? null, compra_fin: t.compra_fin ?? null });
        }
      }
      if (numNinos > 0) {
        if (!identidadVigenteAcom("nino")) return { ok: false, error: TARIFA_PROCEDENCIA_NO_VERIFICABLE };
        const lp = costoConPrecedencia({ fechaIda: meta.fecha_ida!, numNoches: numNochesVig, temporadas: temporadasVig, netoPorTemporada: netoPorTemporadaDe(tarRowsVig as TarRow[], "nino"), regimen: input.regimen, precioFinalTemporadas: precioFinalTemporadasMenores, basePromoPorClave: basePromoMenores, acomodacion: "nino" });
        if (lp == null) return { ok: false, error: TARIFA_VENCIDA };
        if (!lp.ok) return { ok: false, error: MENSAJE_PRECEDENCIA_90 };
        netoPorAcom["nino"] = aplicarDescuentoNeta(lp.r.total, lp.descuento, monedaHotelOrigen63);
        nochesNinoGratisSet("nino", ajustarNochesNinoGratis(lp.r.ninoGratisNoches, (suma) => aplicarDescuentoNeta(suma, lp.descuento, monedaHotelOrigen63)));
      }
      if (numNinos2 > 0) {
        if (!identidadVigenteAcom("nino2")) return { ok: false, error: TARIFA_PROCEDENCIA_NO_VERIFICABLE };
        const lp = costoConPrecedencia({ fechaIda: meta.fecha_ida!, numNoches: numNochesVig, temporadas: temporadasVig, netoPorTemporada: netoPorTemporadaDe(tarRowsVig as TarRow[], "nino2"), regimen: input.regimen, precioFinalTemporadas: precioFinalTemporadasMenores, basePromoPorClave: basePromoMenores, acomodacion: "nino2" });
        if (lp == null) return { ok: false, error: TARIFA_VENCIDA };
        if (!lp.ok) return { ok: false, error: MENSAJE_PRECEDENCIA_90 };
        netoPorAcom["nino2"] = aplicarDescuentoNeta(lp.r.total, lp.descuento, monedaHotelOrigen63);
        nochesNinoGratisSet("nino2", ajustarNochesNinoGratis(lp.r.ninoGratisNoches, (suma) => aplicarDescuentoNeta(suma, lp.descuento, monedaHotelOrigen63)));
      }
      // Infante: a diferencia de niño, si no está configurado NO bloquea la
      // reserva (queda gratis) — evita romper reservas de hoteles que todavía
      // no han cargado su tarifa de infante en tarifa_hotel.
      if (numInfantes > 0) {
        // #1 (identidad de vigencia): sin silla, el infante no pasa por
        // `lineasHab`/`identidadVigenteAcom` de arriba — si el hotel SÍ
        // publicó un precio de infante para este combo (`pvpPorAcom["infante"]
        // != null`; sin publicación sigue gratis, asimetría preservada), esa
        // procedencia debe verificarse igual que cualquier otra acomodación
        // realmente cobrada: una fuente vencida bloquea ANTES de calcular el
        // costo, nunca se cobra un precio que ya no se puede verificar.
        if (pvpPorAcom["infante"] != null && !identidadVigenteAcom("infante")) return { ok: false, error: TARIFA_PROCEDENCIA_NO_VERIFICABLE };
        const lp = costoConPrecedencia({ fechaIda: meta.fecha_ida!, numNoches: numNochesVig, temporadas: temporadasVig, netoPorTemporada: netoPorTemporadaDe(tarRowsVig as TarRow[], "infante"), regimen: input.regimen, precioFinalTemporadas: precioFinalTemporadasMenores, basePromoPorClave: basePromoMenores, acomodacion: "infante" });
        if (lp && !lp.ok) return { ok: false, error: MENSAJE_PRECEDENCIA_90 };
        netoPorAcom["infante"] = aplicarDescuentoNeta(lp?.r.total ?? 0, lp ? lp.descuento : descuentoHotel90, monedaHotelOrigen63);
      }
    }

    const real = clasificarPorEdad(
      input.pasajeros.map((p) => calcularEdad(p.fechaNacimiento, meta.fecha_ida)),
      reglaEdad.infanteMax,
      reglaEdad.ninoMax
    );
    if (input.pasajeros.length || input.validarOcupacion) {
      const habitacionesNum: Record<string, number> = {};
      for (const a of ACOM_ROOMS) {
        const n = Math.max(0, Math.trunc(Number(input.habitaciones?.[a]) || 0));
        if (n > 0) habitacionesNum[a] = n;
      }
      const val = validarReservaHabitaciones({
        habitaciones: habitacionesNum,
        reglas,
        ninosDeclarados: numNinos + numNinos2,
        infantesDeclarados: numInfantes,
        paxMinHotel: hotelRow?.pax_min ?? null,
        paxMaxHotel: hotelRow?.pax_max ?? null,
        real: input.pasajeros.length ? real : undefined,
      });
      if (val.errores.length) return { ok: false, error: val.errores.join(" ") };
    }
  } else {
    const { data: m } = await sb
      .from("tarifario_resultado_publicable")
      .select("destino_nombre, paquete_nombre")
      .eq("paquete_id", input.paqueteId)
      .eq("modulo", "servicios")
      .limit(1)
      .maybeSingle();
    meta = { hotel_nombre: m?.paquete_nombre ?? "Servicios", destino_nombre: m?.destino_nombre ?? null, fecha_ida: null, fecha_regreso: null };
  }

  // Cargo de mascota (pet friendly), igual mecánica que el de infante: costo
  // neto configurado por hotel × noches × mascotas, con el mismo markup del
  // paquete. 0 = gratis (no genera ítem, pero la reserva con mascota sí queda permitida).
  let cargoMascota: { total: number; descripcion: string | null } | null = null;
  if (!esServicios && numMascotas > 0 && petCostoNeto > 0 && meta.fecha_ida && meta.fecha_regreso) {
    const nochesMascota = noches(meta.fecha_ida, meta.fecha_regreso) || 1;
    const totalMascota = Math.round(numMascotas * nochesMascota * marcar(petCostoNeto, pctMk));
    if (totalMascota > 0) {
      precioVenta += totalMascota;
      cargoMascota = { total: totalMascota, descripcion: petCostoDesc };
    }
  }

  // #125: «un niño gratis por habitación» de la promoción que ganó las noches. SOLO alojamiento del hotel promocionado: lo que se condona es el PVP del niño menos el PVP recompuesto SIN
  // su alojamiento pagadero de esas noches (vuelo, servicios e impuesto se conservan; el redondeo se rehace) — nunca el PVP completo de un paquete. Ninguna omisión silenciosa (F4): si hay niños y
  // el beneficio no se puede resolver (sin edades por niño, sin desglose del precio, oferta con TRM sin TRM, menor de 2 años en tarifa Niño) la cotización se rechaza con una explicación accionable.
  let beneficioNinoGratis: BeneficioNinoGratisComputo | null = null;
  if (!esServicios && (nochesNinoGratis.nino?.length || nochesNinoGratis.nino2?.length) && numNinos + numNinos2 > 0) {
    if (!distribucionMenores) {
      return { ok: false, error: "Este hotel tiene una promoción con un niño gratis por habitación, que se calcula con la edad de cada niño y su habitación. Declara la edad de cada niño (no solo las cantidades de Niño 1 y Niño 2) para cotizar con la promoción." };
    }
    const monedaHotelNG = rutaVivo90 ? monedaNormalizada63(monedaReserva) : monedaHotelOrigen63;
    if (oferta63 && monedaHotelNG !== oferta63.moneda && !((oferta63.trm ?? 0) > 0)) {
      return { ok: false, error: "Este hotel tiene una promoción con un niño gratis por habitación y la oferta convierte monedas con TRM, pero la TRM de la oferta no está disponible: no se puede calcular el beneficio. Define la TRM de la oferta antes de cotizar." };
    }
    const aMonedaVentaNG = oferta63 ? (n: number) => aMoneda63(n, monedaHotelNG, oferta63!.moneda, oferta63!.trm ?? null) : undefined;
    let faltaDesglose = false;
    const b = calcularBeneficioNinoGratis({
      habitaciones: distribucionMenores.map((d) => ({ indice: d.indice, adultos: d.adultos, nino: d.nino, nino2: d.nino2, infantes: d.infantes })),
      edades: edadesNinosUsadas, nochesNino: nochesNinoGratis.nino, nochesNino2: nochesNinoGratis.nino2, pctMk, aMonedaVenta: aMonedaVentaNG,
      ventaCondonada: (clase, neto) => {
        if (!composicionBase || pvpPorAcom[clase] == null || netoPorAcom[clase] == null) { faltaDesglose = true; return 0; }
        return ventaNinoCondonada({ pvpCobrado: pvpPorAcom[clase], netoPagadero: netoPorAcom[clase], netoCondonado: neto, base: composicionBase, moneda: monedaReserva, aMonedaVenta: aMonedaVentaNG });
      },
    });
    if (b?.bloqueo) return { ok: false, error: b.bloqueo };
    if (faltaDesglose) return { ok: false, error: "Este hotel tiene una promoción con un niño gratis por habitación, pero el tarifario publicado no conserva el desglose de su precio para aplicarla solo al alojamiento. Regenera el tarifario del paquete antes de cotizar." };
    if (b) {
      if (b.ninos.some((n) => n.edad != null && esMenorDeDos(n.edad))) {
        return { ok: false, error: "El niño gratis de la promoción corresponde a un menor de 2 años con tarifa de Niño; ese caso todavía no se calcula. Consulta con el área de producto antes de cotizar." };
      }
      // Explicación visible (documentos): quién es el niño gratis y por qué otras habitaciones no lo tienen. Sin netos ni detalle por noche.
      condicionesTarifa = [...condicionesTarifa, ...b.explicaciones.map((texto) => ({ temporada: b.ninos[0]?.promocion ?? "Niño gratis", texto }))];
      if (b.total !== 0) {
        precioVenta += b.total;
        // Posición de cada niño gratis DENTRO de su línea de tarifa (clase de 2 años o más, en el orden declarado): es la identidad con que el resumen por pasajero le baja SU tarifa.
        const cont = { nino: 0, nino2: 0 };
        const posDe = new Map<number, number>();
        for (const m of asignarMenores(distribucionMenores.map((d) => ({ indice: d.indice, adultos: d.adultos, nino: d.nino, nino2: d.nino2, infantes: d.infantes })), edadesNinosUsadas)) {
          if (m.edad != null && esMenorDeDos(m.edad)) continue;
          posDe.set(m.orden, cont[m.clase]++);
        }
        beneficioNinoGratis = { total: b.total, descripcion: b.descripcion, costoNeto: b.costoNeto, ninos: b.ninos.map((n) => ({ clase: n.clase, venta: n.venta, edad: n.edad, habitacion: n.habitacion, posicion: posDe.get(n.orden) ?? 0 })) };
      }
    }
  }

  // Servicios (en tipo servicios es el total; en hotel son add-ons).
  // Menores de 2 años: no ocupan silla ni cuentan para el rango de un servicio
  // por grupo (decisión del dueño, 226); en un servicio por persona pagan su
  // precio de infante (o el de adulto si el servicio no lo configuró).
  const numMenoresDeDos = esServicios ? 0 : totalMenoresDeDos(menoresDeDos);
  const totalPax = esServicios ? (Number(input.paxServicios) || 0) : paxConSilla + numMenoresDeDos;
  const paxServAdulto = esServicios ? totalPax : paxConSilla;
  const serviciosItems: { servicioId: number; nombre: string; precio: number; categoria: CategoriaServicio; proveedorId: number | null }[] = [];
  // Opcionales que cobran al infante: los externos (carrito) más los realmente seleccionados aquí (se completan al resolver `byServ`).
  const opcionalesInfante: ServicioOpcionalSeleccionado[] = [...(input.opcionalesInfante ?? [])];
  if (input.servicios?.length) {
    // 262: un traslado clasificado se vende por ALCANCE y solo desde el carrito. Esta ruta (reserva interna y oferta #63) lo cotizaría con la tarifa clásica y sin alcance:
    // se rechaza antes de calcular nada (falla cerrado, y no se numera ni se acepta una oferta).
    const trasl = await trasladosPorAlcance(createAdminClient(), input.servicios); // admin: la RLS no puede ocultar la clasificación y dejar pasar un traslado
    if (!trasl.ok) return { ok: false, error: "No se pudo validar el tipo de los servicios seleccionados. Intenta de nuevo." };
    if (trasl.ids.length) return { ok: false, error: `${MENSAJE_TRASLADO_POR_ALCANCE_SOLO_CARRITO} (servicio${trasl.ids.length === 1 ? "" : "s"} ${trasl.ids.map((i) => `#${i}`).join(", ")})` };
    const { data: srvRows, error: srvRowsErr } = await sb
      .from("tarifario_resultado_publicable")
      .select("servicio_id, servicio_nombre, tipo_tarifa, pax_desde, pax_hasta, precio_pvp, precio_pvp_menor2, recargo_individual")
      .eq("paquete_id", input.paqueteId)
      .eq("modulo", "servicios")
      .in("servicio_id", input.servicios);
    if (srvRowsErr) return { ok: false, error: `No se pudieron consultar los servicios seleccionados: ${srvRowsErr.message}` };
    const byServ = new Map<number, { nombre: string; modo: "persona" | "grupo"; personaPvp: number | null; infantePvp: number | null; recargoIndividual: number; grupos: { pax_desde: number; pax_hasta: number; precio: number }[]; categoria: CategoriaServicio; proveedorId: number | null }>();
    for (const r of srvRows ?? []) {
      if (r.servicio_id == null) continue;
      let s = byServ.get(r.servicio_id);
      if (!s) {
        s = { nombre: r.servicio_nombre ?? "Servicio", modo: r.tipo_tarifa === "grupo" ? "grupo" : "persona", personaPvp: null, infantePvp: null, recargoIndividual: 0, grupos: [], categoria: "otro", proveedorId: null };
        byServ.set(r.servicio_id, s);
      }
      if (s.modo === "grupo") s.grupos.push({ pax_desde: r.pax_desde ?? 1, pax_hasta: r.pax_hasta ?? 1, precio: r.precio_pvp });
      else { s.personaPvp = r.precio_pvp; s.infantePvp = r.precio_pvp_menor2 ?? null; s.recargoIndividual = Math.max(Number(r.recargo_individual) || 0, 0); }
    }

    // Categoría/proveedor real del catálogo — SIEMPRE se consulta (no depende
    // de que haya temporada vigente ni fecha de viaje conocida): sin esto,
    // "asistencia_medica"/"tours_traslados" no se podrían clasificar. Falla
    // cerrado: un error técnico acá aborta la reserva completa, nunca se
    // clasifica un servicio como "otro" por defecto ante un fallo de consulta
    // (distinto de que el catálogo genuinamente no traiga `categoria` — eso sí
    // cae a "otro" vía `normalizarCategoriaServicio`, nunca inventa asistencia/tour).
    if (byServ.size) {
      const { data: catRows, error: catErr } = await sb
        .from("servicios_adicionales")
        .select("id, categoria, proveedor_id")
        .in("id", [...byServ.keys()]);
      if (catErr) return { ok: false, error: `No se pudo validar la categoría de los servicios seleccionados: ${catErr.message}` };
      for (const r of catRows ?? []) {
        const s = byServ.get(r.id);
        if (!s) continue;
        s.categoria = normalizarCategoriaServicio(r.categoria);
        s.proveedorId = r.proveedor_id ?? null;
      }
    }

    // Cada servicio opcional se cotiza con SU vigencia, SIN «GENERAL»: la fecha del viaje elige la vigencia y, por grupo, el pax elige un rango de ESA vigencia.
    // El snapshot publicado trae el precio de REFERENCIA (el mínimo entre las vigencias que cubren el viaje del paquete: lib/calc/servicioVigencias.ts, la misma
    // función que usa la publicación); aquí se escala por la razón neto_vigencia / neto_referencia (conserva markup, liquidación y redondeo). Lo que no se pueda
    // resolver —sin fecha, sin vigencia, sin rango, sin precio— FALLA con un mensaje legible antes de numerar; nunca se cae al precio publicado.
    const fechaViaje = meta.fecha_ida;
    if (byServ.size) {
      if (!fechaViaje) return { ok: false, error: "Indica la fecha del viaje para cotizar los servicios seleccionados." };
      const adminVig = createAdminClient();
      const { data: pqVent, error: pqVentErr } = await adminVig.from("armado_paquetes").select("fecha_viaje_inicio, fecha_viaje_fin").eq("id", input.paqueteId).maybeSingle();
      if (pqVentErr) return { ok: false, error: `No se pudo consultar el viaje del paquete: ${pqVentErr.message}` };
      const ventana = pqVent?.fecha_viaje_inicio && pqVent?.fecha_viaje_fin ? { desde: pqVent.fecha_viaje_inicio as string, hasta: pqVent.fecha_viaje_fin as string } : null;
      const rv = await cargarVigenciasServicios(adminVig, [...byServ].map(([id, x]) => ({ id, nombre: x.nombre })));
      if (!rv.ok) return { ok: false, error: `No se pudieron consultar las vigencias de los servicios: ${rv.error}` };
      const d = new Date(`${fechaViaje}T00:00:00`);
      for (const [id, s] of byServ) {
        const sv = rv.porServicio.get(id);
        if (!sv) return { ok: false, error: `El servicio «${s.nombre}» no se encontró en el catálogo.` };
        const ref = referenciaPublicacion(sv, s.modo, ventana, hoyISO());
        if (!ref.ok) return { ok: false, error: ref.error };
        const q = resolverTarifaServicio({ temporadas: sv.temporadas, grupos: sv.grupos, modo: s.modo, pax: paxServAdulto, fecha: d });
        if (!q.ok) return { ok: false, error: `El servicio «${s.nombre}»: ${MENSAJE_SIN_TARIFA[q.motivo]}` };
        if (sv.conFranjas.has(q.temporada)) return { ok: false, error: `El servicio «${s.nombre}» tiene suplementos por horario en esta vigencia; cotízalo desde el carrito indicando la hora del traslado (esta reserva interna no calcula suplementos por horario, por eso se rechaza antes de numerar).` };
        const fila = sv.temporadas.find((x) => x.nombre === q.temporada)!;
        if (oferta63) vigencias63.push({ origen: "servicio", ref: `${id}|${q.temporada}`, compra_inicio: fila.compra_inicio ?? null, compra_fin: fila.compra_fin ?? null });
        if (s.modo === "persona") {
          if (s.personaPvp == null) return { ok: false, error: `El servicio «${s.nombre}» no tiene precio por persona publicado; regenera el tarifario del paquete.` };
          const refN = ref.netoPersona as number;
          const nt = q.netoPersona as number;
          if (refN > 0) {
            const mkf = s.personaPvp / refN; // factor de markup del snapshot
            s.personaPvp = Math.round(s.personaPvp * (nt / refN));
            s.recargoIndividual = Math.round(q.recargoIndividual * mkf);
            // Infante: precio propio de la vigencia o, sin él, el de adulto de esa vigencia (NULL ≠ $0).
            if (s.infantePvp != null) {
              const vigInf = fila.precio_infante != null ? Number(fila.precio_infante) : nt;
              s.infantePvp = ref.netoInfante != null && ref.netoInfante > 0 ? Math.round(s.infantePvp * (vigInf / ref.netoInfante)) : Math.round(vigInf * mkf);
            }
          } else if (nt !== 0) {
            return { ok: false, error: `El servicio «${s.nombre}» se publicó sin costo y su vigencia «${q.temporada}» tiene costo; regenera el tarifario del paquete.` };
          }
        } else {
          for (const g of s.grupos) {
            const refR = ref.rangos.find((r) => r.pax_desde === g.pax_desde && r.pax_hasta === g.pax_hasta);
            const vigR = sv.grupos.find((x) => x.temporada === q.temporada && x.pax_desde === g.pax_desde && x.pax_hasta === g.pax_hasta);
            if (!refR || !vigR) return { ok: false, error: `El servicio «${s.nombre}» tiene publicado un rango de ${g.pax_desde} a ${g.pax_hasta} pasajeros que su vigencia «${q.temporada}» no tiene; regenera el tarifario del paquete.` };
            if (refR.precio > 0) g.precio = Math.round(g.precio * (Number(vigR.precio) / refR.precio));
            else if (Number(vigR.precio) !== 0) return { ok: false, error: `El servicio «${s.nombre}» se publicó sin costo en ese rango y su vigencia «${q.temporada}» tiene costo; regenera el tarifario del paquete.` };
          }
          // La vigencia cubre el pax (q.ok) pero el precio sale de los rangos PUBLICADOS: si el snapshot quedó atrás (la vigencia ganó un rango después de publicar),
          // precioServicio caería al rango más alto. Falla antes de numerar en vez de cobrar un rango que no corresponde.
          if (!rangoCubrePax(s.grupos, paxServAdulto)) return { ok: false, error: `El servicio «${s.nombre}» no tiene publicado un rango que cubra ${paxServAdulto} pasajeros (su vigencia «${q.temporada}» sí lo tiene); regenera el tarifario del paquete.` };
        }
      }
    }

    for (const [servicioId, s] of byServ) {
      // Persona: adultos (2+ años) a la tarifa de adulto + menores de 2 años a
      // su precio de infante (adulto si el servicio no lo configuró). Grupo: el
      // rango cuenta SOLO a los de 2+ años y el menor de 2 no paga extra.
      let p = precioServicio(s.modo, s.personaPvp, s.grupos, paxServAdulto);
      if (s.modo === "persona" && numMenoresDeDos > 0) p += (s.infantePvp ?? s.personaPvp ?? 0) * numMenoresDeDos;
      // Recargo individual: si el servicio va a 1 solo pax (cobro por persona),
      // se suma el suplemento a la tarifa.
      if (s.modo === "persona" && totalPax === 1 && s.recargoIndividual > 0) p += s.recargoIndividual;
      if (p > 0) {
        precioVenta += p;
        serviciosItems.push({ servicioId, nombre: s.nombre, precio: p, categoria: s.categoria, proveedorId: s.proveedorId });
      }
    }

    // PVP fijo del infante (254) × servicios opcionales realmente seleccionados: si alguno (la asistencia no cuenta) le cobra un importe
    // positivo a ese infante, vuelve a la fórmula normal COMPLETA de su ruta (menor de 2 años / 2 años o más) y el total se ajusta por la
    // diferencia; si todos son gratuitos conserva el fijo. Jamás se cobran el fijo y la fórmula normal a la vez.
    for (const s of byServ.values()) opcionalesInfante.push({ categoria: s.categoria, modo: s.modo, personaPvp: s.personaPvp, infantePvp: s.infantePvp });
  }
  for (const lm of lineasMenores) {
    if (lm.clase !== "infante") continue;
    const normal = lm.menorDeDos ? pvpInfanteSinFijo.menor2 : pvpInfanteSinFijo.mayor2;
    const final = precioInfanteConServiciosOpcionales(lm.tarifa, normal, opcionalesInfante, lm.menorDeDos);
    if (final !== lm.tarifa) { precioVenta += lm.cantidad * (final - lm.tarifa); lm.tarifa = final; }
  }

  // Servicios INCLUIDOS del paquete (armado_servicios.incluido=true). Modo
  // "persona" ya está horneado en pvpPorAcom (paquetes/actions.ts::
  // aporteServiciosIncluidos, lib/reservar/liquidacionHotel.ts::
  // evaluarHotelPorFechas) — acá SOLO se recupera su identidad (nombre/
  // categoría/proveedor) para el resumen y la CxP, `costoNeto` nunca se suma
  // a `precioVenta`. Modo "grupo" NO se hornea en pvpPorAcom (esas dos
  // funciones lo descartan en silencio si `precio_persona` es null, que
  // siempre lo es en modo grupo) — acá SÍ se resuelve y se cobra, con el pax
  // REAL de esta reserva (algo que el motor de "desde" del catálogo público
  // nunca conoce), como un cargo aparte — mismo patrón que `cargoMascota`.
  //
  // Lectura con service-role (como `tarifa_hotel`/`hotel_temporadas` más
  // arriba): `armado_servicios`, `servicios_adicionales` y
  // `servicio_tarifa_pax` son catálogo INTERNO por RLS. Con la sesión de un
  // usuario externo (checkout público/B2B) o de `venta`, la consulta devolvía
  // 0 filas sin error: el incluido desaparecía del resumen del documento
  // (asistencia "No"), de la CxP al convertir y, en modo grupo, del precio.
  // Solo se lee; los permisos públicos no cambian.
  const serviciosIncluidos: ServicioEfectivo[] = [];
  if (!esServicios) {
    const catalogo = createAdminClient();
    const { data: incRows, error: incErr } = await leerCompartida(lecturas, `admin:armado_servicios:incluidos:${input.paqueteId}`, () => catalogo
      .from("armado_servicios")
      .select("servicio_id, modo, servicios_adicionales(nombre, categoria, precio_persona, precio_infante, liquidacion, proveedor_id)")
      .eq("paquete_id", input.paqueteId)
      .eq("incluido", true));
    if (incErr) return { ok: false, error: `No se pudieron consultar los servicios incluidos del paquete: ${incErr.message}` };
    if (incRows?.length) {
      const ids = incRows.map((r) => r.servicio_id).filter((id): id is number => id != null);
      // El costo del incluido sale de la vigencia del día de ida (precio por persona o rangos de ESA vigencia); un traslado sin NINGUNA vigencia usa su tarifa base (incluidoEnEstadia). Sin tarifa, sin precio/rango o
      // con franjas horarias (un traslado con suplemento por hora no puede ir incluido) falla con un mensaje legible antes de numerar.
      if (!meta.fecha_ida) return { ok: false, error: "Indica la fecha del viaje para calcular los servicios incluidos del paquete." };
      // La clave lleva el paquete y los ids (ordenados) de los incluidos: las vigencias dependen solo de ellos, no del combo ni de la fecha (la fecha se aplica después, por combo).
      const rvInc = await leerCompartida(lecturas, `admin:vigencias_servicios_incluidos:${input.paqueteId}:${incRows.map((r) => r.servicio_id).sort((a, b) => Number(a) - Number(b)).join(",")}`, () => cargarVigenciasServicios(catalogo, incRows.map((r) => ({
        id: r.servicio_id as number, nombre: (r.servicios_adicionales as unknown as { nombre?: string | null } | null)?.nombre ?? `#${r.servicio_id}`,
      }))));
      if (!rvInc.ok) return { ok: false, error: `No se pudieron consultar las vigencias de los servicios incluidos: ${rvInc.error}` };
      void ids;
      const numNochesInc = meta.fecha_ida && meta.fecha_regreso ? (noches(meta.fecha_ida, meta.fecha_regreso) || 1) : 1;
      // Incluidos por GRUPO: se juntan y se cobran de una sola vez más abajo,
      // con la fórmula compartida (nunca uno por uno acá, para que el total
      // sea exactamente el que mostró el buscador).
      const gruposIncluidosPendientes: ServicioGrupoIncluido[] = [];
      // Incluidos que la composición VIVA incluye y cobra en esta fecha (los omitidos por falta de tarifa no están): se contrasta con lo horneado en la fila publicada.
      const idsVivos: number[] = [];
      for (const r of incRows) {
        if (r.servicio_id == null) continue;
        const srv = r.servicios_adicionales as unknown as { nombre: string | null; categoria: string | null; precio_persona: number | null; precio_infante: number | null; liquidacion: string | null; proveedor_id: number | null } | null;
        // `validarModoServicio` — mismo validador estricto que usa el resto
        // del sistema (lib/reservar/liquidacionServicio.ts): un modo inválido
        // (null/""/texto corrupto) es una configuración incompleta del
        // catálogo, nunca "persona" por default.
        const modo = validarModoServicio(r.modo);
        if (modo == null) {
          return { ok: false, error: `El servicio incluido "${srv?.nombre ?? r.servicio_id}" tiene un modo de cobro inválido en el catálogo (armado_servicios.modo) — corrígelo antes de reservar.` };
        }
        const svInc = rvInc.porServicio.get(r.servicio_id);
        if (!svInc) return { ok: false, error: `El servicio incluido "${srv?.nombre ?? r.servicio_id}" no se encontró en el catálogo.` };
        const inc = incluidoPorUnidades({ ...svInc, liquidacion: srv?.liquidacion ?? svInc.liquidacion }, modo, meta.fecha_ida, meta.fecha_ida, numNochesInc);
        // Sin tarifa vigente en la fecha de ida: el incluido se OMITE (no entra al PVP —la publicación y la liquidación en vivo tampoco lo hornearon—, ni al costo, ni
        // a la CxP, ni a «Incluye»/documentos). Los errores de configuración (franjas, vigencias ambiguas) siguen rechazando.
        if (!inc.ok) { if (incluidoSeOmite(inc)) continue; return { ok: false, error: inc.error }; }
        idsVivos.push(r.servicio_id);
        const costoNeto = costoNetoServicioIncluido(
          modo, inc.netoPersona, inc.rangos, paxServAdulto, srv?.liquidacion ?? null, numNochesInc,
          { cantidad: numMenoresDeDos, precioInfanteNeto: inc.netoInfante }, inc.unidades
        );
        if (modo === "persona") {
          // Ya horneado en pvpPorAcom — se registra para el resumen/CxP. Un cálculo fallido (null) NUNCA se convierte en costo/CxP $0 (el PVP sí lo cobra): se rechaza antes de
          // cotizar o numerar. El cero VÁLIDO (servicio gratuito: tarifa 0) llega como número 0 y se conserva.
          if (costoNeto == null) {
            return { ok: false, error: `No se pudo calcular el costo del servicio incluido «${srv?.nombre ?? r.servicio_id}» para esta reserva (tarifa incompleta o no válida): no se cotiza ni se reserva. Revisa su tarifa en Producto → Servicios.` };
          }
          serviciosIncluidos.push({
            servicioId: r.servicio_id, nombre: srv?.nombre ?? "Servicio", categoria: normalizarCategoriaServicio(srv?.categoria),
            incluido: true, costoNeto, proveedorId: srv?.proveedor_id ?? null,
          });
          continue;
        }
        // Modo grupo: nunca se hornea en pvpPorAcom (su costo depende del
        // TAMAÑO del grupo). Acá se conoce el pax REAL, así que se cobra —
        // una sola vez y con la MISMA fórmula que ya usó el buscador para
        // mostrar el total (`cargoGrupoIncluido`), por lo que lo mostrado y
        // lo cotizado coinciden para la misma composición. Las superficies
        // que NO conocen el pax (tarifario público, tabla por acomodación de
        // Reservar) no publican precio final: marcan el servicio grupal
        // (decisión del dueño, revisión PR #294).
        //
        // Si ningún rango cubre el pax real, falla CERRADO (nunca $0 en
        // silencio ni el rango más cercano).
        gruposIncluidosPendientes.push({
          servicioId: r.servicio_id,
          nombre: srv?.nombre ?? "Servicio",
          categoria: normalizarCategoriaServicio(srv?.categoria),
          liquidacion: srv?.liquidacion ?? null,
          proveedorId: srv?.proveedor_id ?? null,
          rangos: inc.rangos,
          unidades: inc.unidades,
        });
      }

      // Fila publicada (bloqueo/dinámico): el PVP sale del snapshot, el costo/CxP de la composición viva. ANTES de cotizar o numerar se acredita que el snapshot corresponde a
      // la regla vigente (evidencia de la generación publicada, regla vigente y mismos servicios horneados). Sin evidencia —toda fila anterior a la 258— o con discrepancia se
      // rechaza: nunca se cobra el PVP antiguo de un servicio que la composición actual omite.
      // #120: una solicitud con neta se liquida EN VIVO (no hay fila publicada que acreditar), así que esta verificación no aplica.
      if (!solicitud && (input.modulo === "bloqueo" || input.modulo === "dinamico")) {
        const fechaIdaEvidencia = meta.fecha_ida; // dentro de la lectura (función flecha) `meta` pierde el estrechamiento de tipo
        const [pqGen, evid] = await Promise.all([
          // Misma lectura (select, filtro y cliente) que la de la composición de arriba: misma clave.
          leerCompartida(lecturas, `admin:armado_paquetes:generacion_publicada:${input.paqueteId}`, () => catalogo.from("armado_paquetes").select("tarifario_generacion_publicada").eq("id", input.paqueteId).maybeSingle()),
          leerCompartida(lecturas, `admin:tarifario_composicion_publicada:${input.paqueteId}:${fechaIdaEvidencia}`, () => catalogo.from("tarifario_composicion_publicada").select("generacion, regla, servicios_incluidos").eq("paquete_id", input.paqueteId).eq("fecha_ida", fechaIdaEvidencia).maybeSingle()),
        ]);
        if (pqGen.error || evid.error) return { ok: false, error: MENSAJE_EVIDENCIA_NO_DISPONIBLE };
        const idsEvidencia = evid.data ? idsDeJson(evid.data.servicios_incluidos) : null;
        const veredicto = verificarComposicionPublicada({
          generacionPublicada: pqGen.data?.tarifario_generacion_publicada != null ? Number(pqGen.data.tarifario_generacion_publicada) : null,
          evidencia: evid.data && idsEvidencia ? { generacion: Number(evid.data.generacion), regla: Number(evid.data.regla), servicios: idsEvidencia } : null,
          idsVivos,
        });
        if (!veredicto.ok) return { ok: false, error: veredicto.error };
      }

      // Cargo ÚNICO de los servicios incluidos por grupo, con el pax real.
      // Misma función que usa el buscador de Vista Booking para mostrar el
      // total, así que lo mostrado y lo cotizado coinciden exactamente.
      if (gruposIncluidosPendientes.length) {
        const cargo = cargoGrupoIncluido(gruposIncluidosPendientes, paxServAdulto, pctMk, numNochesInc);
        if (!cargo.ok) {
          return {
            ok: false,
            error: mensajeGrupoSinCobertura(cargo.nombre, cargo.totalPax),
          };
        }
        precioVenta += cargo.pvp;
        cargosGrupoComposicion.push({ nombre: cargo.servicios.map((x) => x.nombre).join(", ") || "Servicios incluidos por grupo", pvp: cargo.pvp });
        serviciosIncluidos.push(...cargo.servicios);
      }
    }
  }

  if (esServicios && precioVenta <= 0) {
    return { ok: false, error: "Selecciona al menos un servicio y el número de pasajeros." };
  }

  // #63: en el modo COP con TRM cada servicio (opcional o incluido) conserva la moneda de SU neto: su CxP se debe en esa
  // moneda y el costo del contrato suma su equivalente en COP. Una sola consulta con el cliente de servicio; un error de
  // lectura rechaza (nunca se asume COP).
  if (oferta63) {
    const idsMoneda = [...new Set([...serviciosItems.map((x) => x.servicioId), ...serviciosIncluidos.map((x) => x.servicioId)])];
    if (idsMoneda.length) {
      const { data: monedasSrv, error: monedasErr } = await createAdminClient().from("servicios_adicionales").select("id, moneda").in("id", idsMoneda);
      if (monedasErr) return { ok: false, error: "No se pudo validar la moneda de los servicios del paquete. Intenta nuevamente." };
      for (const m of (monedasSrv ?? []) as { id: number; moneda?: string | null }[]) monedaServicios63[m.id] = monedaNormalizada63(m.moneda);
    }
  }

  // #90: el tarifario PUBLICADO que respalda el precio debe estar en la moneda de la oferta (la de publicación elegida del paquete). Si el
  // paquete cambió de moneda y aún no se regeneró, el precio leído de la caché estaría en otra moneda: se rechaza, nunca se mezcla.
  if (oferta63 && monedaNormalizada63(monedaReserva) !== oferta63.moneda) {
    return { ok: false, error: `El tarifario publicado de este paquete está en ${monedaNormalizada63(monedaReserva)} pero el paquete se publica en ${oferta63.moneda}. Regenera el tarifario del paquete antes de cotizar o reservar.` };
  }

  // BNC (Base No Comisionable) total = "Valor fijo del impuesto" × pax con tiquete.
  let impuestoTotal = 0;
  if (oferta63 && !esServicios) {
    // #63: BNC de la oferta (en su moneda: COP o USD). Tiquete = R (el precio del aéreo tal como se vende) × pax con silla; fijo =
    // el importe del paquete (ya capturado en esa moneda) × pax con silla. Los menores de 2 años no ocupan silla ni generan BNC.
    impuestoTotal = impuestoTotal63({
      impuestoPorPersona: impuestoPorPersona63({ tipo: oferta63.impuestoTipo, tarifaParaEmpaquetar: oferta63.tarifaParaEmpaquetar, fijo: oferta63.impuestoFijo }),
      paxConSilla,
    });
  } else if (!esServicios) {
    // El BNC es un dato de LIQUIDACIÓN del servidor, no algo que la sesión deba poder leer: un aliado B2B logueado no lee `armado_paquetes` (RLS) y con su sesión el impuesto salía 0 en silencio,
    // lo que inflaba su base comisionable y hacía que la conversión (hecha por el personal, con impuesto real) rechazara el plan congelado. Se lee con la llave de servicio; sin ella, con la sesión.
    const lectorImpuesto = process.env.SUPABASE_SERVICE_ROLE_KEY ? createAdminClient() : sb; // identidad:n/a — lectura de configuración de liquidación; no escribe tablas de contrato
    const { data: pqImp, error: pqImpError } = await leerCompartida(lecturas, `srv:armado_paquetes:impuesto_cfg:${input.paqueteId}`, () => lectorImpuesto
      .from("armado_paquetes")
      .select("impuesto_tipo, impuesto_fijo")
      .eq("id", input.paqueteId)
      .maybeSingle());
    // `impuesto_fijo` es `numeric not null default 0`: un valor de $0 configurado a propósito es tan válido como cualquier
    // otro y NUNCA debe tratarse como si faltara. Lo que SÍ hay que distinguir de un $0 real es: (a) un error de lectura
    // de la consulta (`pqImpError`), y (b) el paquete no encontrado (`pqImp === null` sin error — configuración ausente).
    // Para una venta B2B (donde este importe decide la base comisionable/NETO del aliado) ninguno de los dos se tolera
    // en silencio como $0: se rechaza ANTES de guardar la cotización o generar el contrato. Para una venta interna
    // (B2C, sin comisión que dependa de la BNC) se conserva el comportamiento de siempre (best-effort a $0).
    // `exigirBncVerificada` cubre el carrito (tipoAsesor viaja "interno" para el motor de precio aunque la venta sí
    // sea B2B; el llamador ya resolvió eso con el contexto real del servidor — ver el campo en `ReservaInput`).
    if ((pqImpError || !pqImp) && (input.exigirBncVerificada || input.tipoAsesor !== "interno")) {
      return {
        ok: false,
        error: pqImpError
          ? "No se pudo verificar la configuración del impuesto (BNC) de este paquete para una venta B2B. Intenta nuevamente o contacta al equipo técnico."
          : "No se pudo verificar la configuración del impuesto (BNC) de este paquete para una venta B2B: el paquete no se encontró. Contacta al equipo técnico.",
      };
    }
    const impuestoFijo = Number(pqImp?.impuesto_fijo) || 0;
    // "Valor neto del tiquete" (modo `tiquete`): la BNC debe salir de la MISMA tarifa con la que ESTE vuelo entra
    // al PVP (`tarifa_para_empaquetar`/`valor_tiquete` del bloqueo/empaquetado/salida que se está cotizando, ya en
    // la moneda de la oferta — ver `lib/reservar/empaquetadoOrigen.ts`), NUNCA el costo neto al proveedor (ese solo
    // alimenta la CxP) ni un valor de otro vuelo. Antes esta rama ignoraba `impuesto_tipo` por completo y SIEMPRE
    // usaba `impuesto_fijo` — un paquete en modo tiquete (fuera del modo con TRM de arriba) publicaba el BNC
    // correcto en el tarifario pero la cotización/reserva/conversión lo recalculaba mal (al valor fijo, incluso
    // $0 si el paquete nunca configuró uno). Sin vuelo (porción terrestre) no hay tiquete que leer: igual que
    // publica el generador, se usa el valor fijo siempre, sin importar `impuesto_tipo`.
    let tarifaTiquete = 0;
    if (pqImp?.impuesto_tipo === "tiquete" && origen.tipo !== "ninguno") {
      const rv = await leerCompartida(lecturas, `srv:datosVuelo:tarifa_empaquetar:${origen.tipo}:${origen.id}`, () => resolverDatosVuelo(lectorImpuesto, origen));
      if (!rv.ok) return { ok: false, error: `No se pudo validar la tarifa del vuelo para calcular el impuesto: ${rv.error}` };
      // `tarifa_para_empaquetar_cruda` distingue un $0 configurado a propósito (válido, sigue en 0) de una
      // tarifa AUSENTE o INVÁLIDA (columna NULL o no numérica — `null`). Para una venta B2B en modo tiquete
      // (donde este importe decide la base comisionable/NETO del aliado) lo segundo nunca se tolera como $0 en
      // silencio: se rechaza ANTES de guardar la cotización o generar el contrato, igual que ya hace el
      // `impuesto_fijo` del paquete más arriba. Para una venta interna (B2C) se conserva el best-effort a $0.
      if (rv.data?.tarifa_para_empaquetar_cruda == null && (input.exigirBncVerificada || input.tipoAsesor !== "interno")) {
        return {
          ok: false,
          error: "No se pudo verificar la tarifa del vuelo (BNC) de este paquete para una venta B2B: la tarifa para empaquetar del vuelo no está configurada. Contacta al equipo técnico.",
        };
      }
      tarifaTiquete = rv.data?.tarifa_para_empaquetar ?? 0;
    }
    const impuestoPorPersona = origen.tipo === "ninguno"
      ? impuestoFijo
      : impuestoPorPersona63({ tipo: pqImp?.impuesto_tipo ?? null, tarifaParaEmpaquetar: tarifaTiquete, fijo: impuestoFijo });
    impuestoTotal = impuestoTotal63({ impuestoPorPersona, paxConSilla });
  }

  // #120: «Distribuir» y «Cargar hotel a los adultos» producen el MISMO total vendido. El de referencia es el de «adultos» (mismo cómputo, misma neta); el residuo de redondeo por persona
  // se acredita en una línea explícita (ver `ajusteRedondeoReparto`). No toca costo del hotel, CxP ni la neta.
  let ajusteRedondeo: { total: number; descripcion: string } | null = null;
  if (solicitud && !solicitud.referencia && solicitud.neta.reparto.modo === "distribuir") {
    const ref = await computarReserva(sb, input, { neta: repartoDeReferencia(solicitud.neta), referencia: true });
    if (!ref.ok) return { ok: false, error: ref.error };
    const aj = ajusteRedondeoReparto({
      totalReferencia: ref.data.precioVenta, total: precioVenta,
      personasQueCargan: solicitud.neta.reparto.adultos + solicitud.neta.reparto.ninos, unidad: monedaReserva === "USD" ? 1 : 1000,
    });
    if (!aj.ok) return { ok: false, error: aj.error };
    if (aj.ajuste !== 0) { precioVenta += aj.ajuste; ajusteRedondeo = { total: aj.ajuste, descripcion: DESCRIPCION_AJUSTE_REDONDEO }; }
  }

  // Composición: solo si el motor la dio (liquidación por fechas) y no hubo conversión de moneda (oferta con TRM no se descompone aquí).
  // Con conversión (oferta con TRM) solo se compone si la TRM guardada al generar es la de esta cotización; la composición lleva esa TRM y los importes de origen.
  const trmCotizacion = oferta63 ? oferta63.trm : null;
  let composicion: Composicion | null = null;
  try {
    composicion = composicionBase && !esServicios && (composicionBase.trm ?? null) === trmCotizacion
    ? construirComposicion({
        base: composicionBase, moneda: monedaReserva, trm: trmCotizacion, lineasHab, lineasMenores, total: precioVenta,
        adicionales: [
          ...serviciosItems.map((x) => ({ tipo: "servicio_opcional" as const, nombre: x.nombre, total: x.precio })),
          ...cargosGrupoComposicion.map((x) => ({ tipo: "servicio_grupo" as const, nombre: x.nombre, total: x.pvp })),
          ...(cargoMascota && cargoMascota.total !== 0 ? [{ tipo: "mascota" as const, nombre: cargoMascota.descripcion ?? "Cargo de mascota", total: cargoMascota.total }] : []),
          ...(ajusteRedondeo ? [{ tipo: "ajuste_redondeo" as const, nombre: ajusteRedondeo.descripcion, total: ajusteRedondeo.total }] : []),
          ...(beneficioNinoGratis ? [{ tipo: "nino_gratis" as const, nombre: beneficioNinoGratis.descripcion, total: beneficioNinoGratis.total }] : []),
        ],
      })
    : null;
  } catch {
    composicion = null; // la composición es un dato interno: ningún fallo suyo bloquea el cálculo ni la venta
  }
  // #90: etiqueta de la regla que usó el cálculo (la del motor en vivo o la recompuesta sobre lo publicado). Ningún importe depende de ella.
  // Entrega 5: con las acomodaciones de ESTA reserva; si la precedencia decidió distinto por acomodación, una etiqueta por cada una.
  const acomsUsadas90 = [...ACOM_ROOMS.filter((a) => (Number(input.habitaciones?.[a]) || 0) > 0), ...(numNinos ? ["nino"] : []), ...(numNinos2 ? ["nino2"] : []), ...(numInfantes ? ["infante"] : [])];
  const descuentoHotel = rutaVivo90
    ? descuentoMostrado(descuentoVivo90 ?? descuentoHotel90, porAcomVivo90, acomsUsadas90)
    : descuentoMostrado(descuentoHotel90, descuentoPorAcom90, acomsUsadas90);
  if (composicion && descuentoHotel) composicion = { ...composicion, descuentoHotel };
  const promocionHotel = promocionMostrada(rutaVivo90 ? promosVivo90 : promosPublicado90, acomsUsadas90.filter((a) => a !== "nino" && a !== "nino2" && a !== "infante"));

  return {
    ok: true,
    data: { origen, meta, pvpPorAcom, pvpMenor2PorAcom, pvpInfanteSinFijo: { ...pvpInfanteSinFijo }, netoPorAcom, netoHabitacionPorAcom, precioVenta, paxConSilla, totalPax, numNinos, numNinos2, numInfantes, menoresDeDos, numMenoresDeDos, lineasMenores, distribucionMenores, edadesMenoresUsadas, lineasHab, serviciosItems, serviciosIncluidos, impuestoTotal, monedaReserva, notaNino: ninoNotaTxt, cargoMascota, ajusteRedondeo, notaMascota: petNotaTxt, condicionesTarifa, composicion, descuentoHotel, promocionHotel, ...(beneficioNinoGratis ? { beneficioNinoGratis } : {}), oferta63: oferta63 ? { ...oferta63, monedaHotel: monedaHotelOrigen63, monedaServicios: monedaServicios63 } : null, vigencias63 },
  };
}
