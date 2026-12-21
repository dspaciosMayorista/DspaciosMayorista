// #461 — SERVICIOS ADICIONALES de un PROGRAMA (asistencia médica de otro proveedor y demás servicios del catálogo). Lógica PURA, sin I/O.
//
// Reglas CONFIRMADAS por el dueño:
//   · El «Precio de venta del proveedor» es el precio del PROGRAMA BASE: este módulo SOLO calcula los servicios agregados y su resultado se SUMA al total (nunca toca el precio base).
//   · Todo porcentaje de venta es MARGEN, también el fee bancario: venta = costo / (1 − MK del programa) / (1 − fee del programa), con el proceso de precio de siempre (`pvpPrograma`: redondeo hacia arriba, COP al
//     millar y USD al dólar). NO hay un margen por servicio.
//   · El aliado gana el 50 % de la GANANCIA del servicio, además de la comisión base del programa. Ejemplo del dueño: costo 100.000, margen 20 % → venta 125.000, ganancia 25.000, aliado 12.500, agencia 12.500.
//     La obligación con el proveedor del servicio sigue siendo su costo (100.000). El % de comisión del proveedor del programa NO se aplica al servicio.
//   · Qué servicios aplican y de dónde sale su inclusión: la configuración guardada (`programa_servicios.origen`), jamás la modalidad de precio.
//       opcional → lo elige el comprador · obligatorio → siempre · incluido_en_precio_base → ya va en el precio base: ni se cobra ni genera obligación, y bloquea un duplicado.
//   · Precio, cobertura y moneda: las del CATÁLOGO de servicios, con las mismas funciones que la reserva de paquetes (`resolverTarifaServicio` + `costoServicioContrato`: vigencia por la fecha del viaje, adultos/niños desde
//     los 2 años a la tarifa de persona, menores de 2 a su tarifa de infante, rangos por grupo con los pasajeros que ocupan silla, liquidación por noche/día/paquete).
//   · ASISTENCIA POR DÍA del programa (pestaña General) en «Precio de venta del proveedor»: el precio del proveedor no la lleva, así que es un servicio MÁS (costo = valor por persona y día × días de cobertura × personas
//     que pagan; los infantes no pagan). Misma fórmula de los demás servicios (MK y fee como margen, una sola vez, con el redondeo de siempre), su propia obligación con el proveedor de asistencia del programa y su propia
//     ganancia para la participación del aliado. Cobertura = personas y días, nunca la unidad de cobro del hotel (persona o habitación). Si ya hay una asistencia incluida en el precio base o una asistencia adicional activa,
//     NO se suma (sin doble cobro). En la modalidad de neto de siempre la asistencia ya va dentro del precio: no se toca.
//   · Moneda: la venta se cobra en la moneda del programa y el servicio debe estar en ESA moneda (la regla de moneda de las obligaciones, H-1 de la migración 236: un costo en otra moneda que la de la oferta se rechaza).
//     Una conversión entre monedas distintas no tiene regla definida: se informa, nunca se inventa. La TRM de costos (provisional, se ingresa al generar el contrato) la maneja el flujo de siempre en la reserva.
import { resolverTarifaServicio, costoServicioContrato, MENSAJE_SIN_TARIFA, type TemporadaServicioFila, type GrupoServicioFila } from "../calc/servicioTarifa.ts";
import { pvpPrograma, ventaAsistenciaDiariaPersona } from "../calc/programaPrecio.ts";
import { sumarDiasIso } from "./estanciaHotel88.ts";
import { redondearDecimalExacto } from "../calc/redondeoDecimalExacto.ts";
import { redondearComisionOrdinaria } from "../reservar/comisionReserva.ts";
import { normalizarCategoriaServicio, tipoProveedorCxpServicio, type CategoriaServicio } from "../reservar/serviciosPaquete.ts";

export type OrigenServicioPrograma = "opcional" | "obligatorio" | "incluido_en_precio_base";
export const ORIGENES_SERVICIO_PROGRAMA: readonly OrigenServicioPrograma[] = ["opcional", "obligatorio", "incluido_en_precio_base"];

/** Participación del aliado en la ganancia de los servicios adicionales (confirmada por el dueño: 50 %). */
export const PARTICIPACION_ALIADO_SERVICIOS = 0.5;

/** Fila de `programa_servicios` (configuración guardada). El margen provisional anterior (`pct_mk`) NO se usa. */
export type ConfigServicioPrograma = { servicioId: number; origen: OrigenServicioPrograma; modo: "persona" | "grupo" };

/** Columnas del catálogo `servicios_adicionales` que intervienen. */
export type ServicioCatalogo = {
  id: number; nombre: string; categoria: string | null; moneda: string | null; liquidacion: string | null; proveedorId: number | null;
  /** El servicio se vende por alcance de traslado o con suplementos por horario: solo desde el carrito. */
  soloCarrito?: boolean;
};

export type TarifasServicio = { temporadas: TemporadaServicioFila[]; grupos: GrupoServicioFila[] };

export type LineaServicioPrograma = {
  /** `null` = asistencia por día del programa (no es un servicio del catálogo). */
  servicioId: number | null; nombre: string; categoria: CategoriaServicio; tipoCxp: "asistencia" | "receptivo" | "otro";
  origen: "opcional" | "obligatorio"; modo: "persona" | "grupo";
  /** Costo NETO que se le debe al proveedor del servicio (moneda del servicio = del programa), a 2 decimales. */
  costo: number;
  /** Venta al cliente: costo / (1 − MK) / (1 − fee) del programa, redondeada hacia arriba como el resto del sistema. */
  pvp: number;
  /** Fee bancario incluido en la venta (venta × fee del programa), a 2 decimales: no es ganancia. */
  feeBancario: number;
  /** Ganancia ANTES de la participación del aliado: venta − costo − fee bancario. */
  ganancia: number;
  moneda: string; proveedorId: number;
  /** Pasajeros cubiertos: los que ocupan silla (a la tarifa de persona) e infantes (a su tarifa). */
  paxConSilla: number; infantes: number;
  /** Parte de `pvp` que corresponde SOLO a los infantes: presente (como número, incluido 0) siempre que esta línea calculó la parte de los infantes POR SEPARADO de la de `paxConSilla`
   * (nunca un promedio) — una tarifa de infante explícita $0 deja `pvpInfante: 0`, que SIGUE siendo evidencia autoritativa (no es lo mismo que "ausente"). `undefined` = esta línea no separó
   * nada (opcional, por grupo, sin infantes, o el servicio no distingue) — el único caso sin atribución verificable. */
  pvpInfante?: number;
  /** Ganancia (venta − costo − fee) atribuible SOLO a los infantes de esta línea, de SU PROPIA bolsa — nunca de un promedio ni de una proporción de venta con quienes pagan. Presente
   * (incluido 0) exactamente cuando `pvpInfante` también lo está (la misma rama que separa ambas bolsas); base de la participación del aliado por infante (`paqueteProgramaDocumento.ts`). */
  gananciaInfante?: number;
  vigencia: string;
  /** Asistencia por día del programa: cuántos días y personas cubre (informativo). */
  diaria?: { dias: number; pax: number; valorPersonaDia: number };
  /**
   * Fechas REALES de cobertura (ISO, ambas inclusivas), persistidas al reservar en la línea del contrato. Solo para asistencia (su cobertura es el viaje, de la fecha de salida/entrada al último día cubierto);
   * un servicio sin calendario propio (tour, traslado, «otro») NO lleva fechas: el documento dice «Por confirmar» y no se inventa ninguna.
   */
  fechas?: { desde: string; hasta: string };
};

/** Qué pasó con la asistencia por día del programa en esta liquidación. */
export type EstadoAsistenciaDiaria = "no_aplica" | "agregada" | "incluida_en_base" | "otra_asistencia";

export type ResultadoServiciosPrograma =
  | {
      ok: true;
      lineas: LineaServicioPrograma[];
      /** Servicios cuya inclusión viene del PRECIO BASE guardado: informativos, sin cobro ni obligación. */
      incluidosEnBase: { servicioId: number; nombre: string; categoria: CategoriaServicio }[];
      totalPvp: number;
      totalCosto: number;
      /** Σ ganancia de los servicios antes de la participación. */
      totalGanancia: number;
      /** Participación del aliado: 50 % de la ganancia total, redondeada como cualquier comisión ordinaria (COP al peso, USD al centavo). */
      participacionAliado: number;
      /** Lo que queda para la agencia: ganancia − participación. */
      gananciaAgencia: number;
      /** Σ `gananciaInfante` de las líneas que la tuvieron (corrección Codex, dic-2026): ganancia de servicios atribuible SOLO a los infantes, de SU PROPIA bolsa. 0 cuando ninguna línea
       * separó una bolsa de infante (sin infantes, o ninguna con tarifa de infante propia que generara ganancia distinta). */
      totalGananciaInfante: number;
      /** 50 % de `totalGananciaInfante`, ya redondeada — la evidencia que se persiste para que el documento NETO no tenga que repartir por proporción de venta (que da un número distinto
       * si la tarifa de servicio del infante no es igual a la de quienes pagan). */
      participacionAliadoInfante: number;
      asistenciaDiaria: EstadoAsistenciaDiaria;
    }
  | { ok: false; error: string; codigo: "no_configurado" | "incluido_en_base" | "duplicado" | "asistencia_duplicada" | "sin_proveedor" | "moneda" | "sin_tarifa" | "solo_carrito" | "invalido" };

export const MENSAJE_ASISTENCIA_YA_INCLUIDA = "La asistencia médica ya está incluida en el precio base de este programa: no se cobra una segunda vez.";

// Decimal EXACTO (mitades hacia arriba, igual que `round(numeric, s)` de PostgreSQL): con `Math.round(n * 100) / 100` un USD 2,175 daba 2,17 en JS y 2,18 en la base, y la RPC rechazaba la reserva.
const r2 = (n: number) => redondearDecimalExacto(n, 2);
/** Comisión ordinaria: COP al peso entero, USD al centavo (la regla de `redondearComisionOrdinaria`). */
export function redondearParticipacion(monto: number, moneda: string): number {
  return redondearComisionOrdinaria(monto, String(moneda).toUpperCase() === "USD" ? "USD" : "COP");
}

export function liquidarServiciosPrograma(e: {
  programa: { moneda: string; pct_mk: number; pct_fee_tarjeta?: number | null; modo_precio_matriz?: string | null; asistencia_medica_dia?: number | null };
  configs: readonly ConfigServicioPrograma[];
  /** Ids elegidos por el comprador (solo `opcional`). */
  seleccion: readonly number[];
  catalogo: ReadonlyMap<number, ServicioCatalogo>;
  tarifas: ReadonlyMap<number, TarifasServicio>;
  /** Fecha de entrada/salida del viaje (decide la vigencia) y noches del viaje (liquidación por noche/día). */
  fechaViaje: Date;
  nochesViaje: number;
  /** Adultos + niños que ocupan silla, e infantes declarados. */
  paxConSilla: number;
  infantes: number;
  hoy?: string;
  /** Fecha ISO de salida/entrada (la misma de `fechaViaje`): con ella se calculan las fechas de cobertura de la asistencia. */
  fechaIdaIso?: string;
  /** Asistencia por día del programa (solo «Precio de venta del proveedor»): personas que pagan, días de cobertura, infantes cubiertos (regla del dueño, dic-2026: la asistencia diaria SÍ cubre y cobra
   * infante, al mismo valor por persona que un adulto — no hay tarifa de infante propia para este concepto) y proveedor de asistencia del programa. */
  asistenciaDiaria?: { pax: number; dias: number | null; infantes?: number; proveedorId: number | null };
}): ResultadoServiciosPrograma {
  const moneda = String(e.programa.moneda ?? "COP").toUpperCase();
  const mk = Number(e.programa.pct_mk);
  const fee = Number(e.programa.pct_fee_tarjeta) || 0;
  const cfgPorId = new Map<number, ConfigServicioPrograma>();
  for (const c of e.configs) {
    if (cfgPorId.has(c.servicioId)) return { ok: false, codigo: "invalido", error: "La configuración de servicios del programa repite un servicio." };
    cfgPorId.set(c.servicioId, c);
  }
  const nombreDe = (id: number) => e.catalogo.get(id)?.nombre ?? `#${id}`;
  const categoriaDe = (id: number) => normalizarCategoriaServicio(e.catalogo.get(id)?.categoria);

  const vistos = new Set<number>();
  for (const id of e.seleccion) {
    if (!Number.isInteger(id) || id <= 0) return { ok: false, codigo: "invalido", error: "La selección de servicios adicionales no es válida." };
    if (vistos.has(id)) return { ok: false, codigo: "duplicado", error: `El servicio «${nombreDe(id)}» está repetido en la selección: no se cobra dos veces.` };
    vistos.add(id);
    const c = cfgPorId.get(id);
    if (!c) return { ok: false, codigo: "no_configurado", error: `El servicio «${nombreDe(id)}» no está configurado para este programa.` };
    if (c.origen === "incluido_en_precio_base") return { ok: false, codigo: "incluido_en_base", error: `«${nombreDe(id)}» ya está incluido en el precio base de este programa: no se cobra aparte.` };
    if (c.origen === "obligatorio") return { ok: false, codigo: "duplicado", error: `«${nombreDe(id)}» es obligatorio en este programa y ya se agrega solo: no se elige.` };
  }

  const activos = e.configs.filter((c) => c.origen === "obligatorio" || vistos.has(c.servicioId));
  const incluidosEnBase = e.configs.filter((c) => c.origen === "incluido_en_precio_base").map((c) => ({ servicioId: c.servicioId, nombre: nombreDe(c.servicioId), categoria: categoriaDe(c.servicioId) }));

  // Sin doble cobro de asistencia: la fuente de la inclusión es la configuración guardada (una fila «incluido en el precio base» de asistencia, o —en la modalidad de neto de siempre— la
  // asistencia por día del propio programa, que ya va dentro de su precio). NO se deduce de la modalidad de precio elegida.
  const asistenciasActivas = activos.filter((c) => categoriaDe(c.servicioId) === "asistencia");
  if (asistenciasActivas.length > 1) return { ok: false, codigo: "asistencia_duplicada", error: "Hay más de una asistencia médica adicional: solo se puede agregar una." };
  if (asistenciasActivas.length === 1) {
    const incluidaEnFila = e.configs.some((c) => c.origen === "incluido_en_precio_base" && categoriaDe(c.servicioId) === "asistencia");
    const incluidaEnNeto = e.programa.modo_precio_matriz !== "pvp_proveedor" && (Number(e.programa.asistencia_medica_dia) || 0) > 0;
    if (incluidaEnFila || incluidaEnNeto) return { ok: false, codigo: "asistencia_duplicada", error: MENSAJE_ASISTENCIA_YA_INCLUIDA };
  }
  // Asistencia por día del programa (solo con precio de venta del proveedor): se suma salvo que ya esté cubierta.
  const valorDia = Number(e.programa.asistencia_medica_dia) || 0;
  const diariaConfigurada = e.programa.modo_precio_matriz === "pvp_proveedor" && valorDia > 0 && e.asistenciaDiaria != null;
  const cubiertaPor: EstadoAsistenciaDiaria | null = !diariaConfigurada ? null
    : e.configs.some((c) => c.origen === "incluido_en_precio_base" && categoriaDe(c.servicioId) === "asistencia") ? "incluida_en_base"
    : asistenciasActivas.length ? "otra_asistencia" : null;
  const agregaDiaria = diariaConfigurada && cubiertaPor == null;
  if ((activos.length || agregaDiaria) && !(Number.isFinite(mk) && mk >= 0 && mk < 1)) return { ok: false, codigo: "invalido", error: "El markup (MK) del programa no es válido: sin él no se puede calcular la venta de los servicios." };
  if (!(fee >= 0 && fee < 1)) return { ok: false, codigo: "invalido", error: "El fee bancario del programa no es válido." };

  const lineas: LineaServicioPrograma[] = [];
  if (agregaDiaria) {
    const d = lineaAsistenciaDiaria({ programa: e.programa, ...e.asistenciaDiaria!, fechaIdaIso: e.fechaIdaIso });
    if (!d.ok) return d;
    if (d.linea) lineas.push(d.linea);
  }
  for (const c of activos) {
    const srv = e.catalogo.get(c.servicioId);
    if (!srv) return { ok: false, codigo: "no_configurado", error: `El servicio #${c.servicioId} configurado para este programa ya no existe en el catálogo.` };
    if (srv.soloCarrito) return { ok: false, codigo: "solo_carrito", error: `«${srv.nombre}» se vende por alcance de traslado o con suplemento por horario: solo se puede cotizar desde el carrito.` };
    if (srv.proveedorId == null) return { ok: false, codigo: "sin_proveedor", error: `«${srv.nombre}» no tiene proveedor en el catálogo de servicios: sin él no se puede registrar la obligación de pago.` };
    const monedaServicio = String(srv.moneda ?? "COP").toUpperCase();
    if (monedaServicio !== moneda) return { ok: false, codigo: "moneda", error: `«${srv.nombre}» está en ${monedaServicio} y el programa en ${moneda}: no hay una regla de conversión definida para venderlo en este programa.` };

    const t = e.tarifas.get(c.servicioId) ?? { temporadas: [], grupos: [] };
    const modo = c.modo === "grupo" ? "grupo" : "persona";
    const res = resolverTarifaServicio({ temporadas: t.temporadas, grupos: t.grupos, modo, pax: Math.max(0, e.paxConSilla), fecha: e.fechaViaje, hoy: e.hoy });
    if (!res.ok) return { ok: false, codigo: "sin_tarifa", error: `«${srv.nombre}»: ${MENSAJE_SIN_TARIFA[res.motivo]}` };
    const vig = t.temporadas.find((x) => x.nombre === res.temporada);
    const costoCrudo = costoServicioContrato({
      modo, netoPersona: res.netoPersona,
      netoInfanteVigencia: vig?.precio_infante ?? undefined,
      grupos: modo === "grupo" ? t.grupos.filter((g) => g.temporada === res.temporada).map((g) => ({ pax_desde: g.pax_desde, pax_hasta: g.pax_hasta, precio: g.precio })) : [],
      paxConSilla: Math.max(0, e.paxConSilla), numMenoresDeDos: Math.max(0, e.infantes), liquidacion: srv.liquidacion, nochesStay: Math.max(0, e.nochesViaje),
      totalPax: Math.max(0, e.paxConSilla) + Math.max(0, e.infantes), recargoIndividual: res.recargoIndividual,
    });
    const costo = r2(costoCrudo);
    if (!Number.isFinite(costo) || costo < 0) return { ok: false, codigo: "sin_tarifa", error: `«${srv.nombre}»: el costo calculado no es válido.` };
    // Proceso de precio ESTABLECIDO del programa: costo / (1 − MK) / (1 − fee), redondeado hacia arriba (sin asistencia por día: el servicio YA es la asistencia/otro).
    let pvp = pvpPrograma(costo, { pctMk: mk, pctFee: fee, asistenciaDia: 0, dias: 0, moneda });
    // `pvpInfante`: parte de `pvp` separable de la de `paxConSilla` — solo cuando el servicio la calculó aparte (rama de abajo). Ausente en el resto de los casos (opcional, por grupo, o sin infantes/costo).
    let pvpInfante: number | undefined;
    // `gananciaInfante` (corrección Codex, dic-2026): la GANANCIA (no solo la venta) atribuible SOLO al infante — venta − costo − fee, cada uno de SU PROPIA bolsa, nunca de un promedio con
    // quienes pagan. Es la base de la participación del aliado en infante, que de otro modo (repartir la ganancia TOTAL por proporción de venta) da un número distinto cuando la tarifa de
    // infante no es igual a la de adulto/niño — ver `paqueteProgramaDocumento.ts`.
    let gananciaInfante: number | undefined;
    // Rondas 16b, 18 y 19: todo servicio OBLIGATORIO por persona (asistencia, tour, traslado…) se redondea POR PERSONA y se multiplica por quienes pagan, igual que la asistencia por día: así la tarifa pública
    // (venta por persona de cada obligatorio, sumada) × personas = lo cobrado. Los adultos/niños que pagan y los infantes se precian POR SEPARADO con su tarifa aplicable y la misma duración (nunca se promedian sus
    // costos): infante con tarifa explícita 0 = gratis; sin tarifa de infante (ausente) = la del adulto, como en `costoServicioContrato`. Los opcionales y los de grupo conservan su redondeo de siempre (sobre el total de la línea).
    if (c.origen === "obligatorio" && modo === "persona" && e.paxConSilla > 0 && costo > 0) {
      const infantes = Math.max(0, e.infantes);
      const costoInfantes = infantes > 0 ? r2(costoServicioContrato({
        modo, netoPersona: res.netoPersona, netoInfanteVigencia: vig?.precio_infante ?? undefined, grupos: [], paxConSilla: 0, numMenoresDeDos: infantes, liquidacion: srv.liquidacion,
        nochesStay: Math.max(0, e.nochesViaje), totalPax: Math.max(0, e.paxConSilla) + infantes, recargoIndividual: 0,
      })) : 0;
      const costoPagan = r2(costo - costoInfantes);
      const venta = (costoGrupo: number, n: number) => (n > 0 && costoGrupo > 0 ? pvpPrograma(r2(costoGrupo / n), { pctMk: mk, pctFee: fee, asistenciaDia: 0, dias: 0, moneda }) * n : 0);
      const ventaPagan = venta(costoPagan, e.paxConSilla);
      const ventaInfantes = venta(costoInfantes, infantes);
      pvp = r2(ventaPagan + ventaInfantes);
      // Codex (corrección, ronda post-publicación): ANTES solo se guardaba `pvpInfante` cuando `ventaInfantes > 0`, así que una tarifa de infante EXPLÍCITA 0 (gratis, un dato real y
      // autoritativo — no "sin evidencia") perdía su atribución: la línea volvía a quedar combinada con «N pax» = pagan+infantes, y el documento ya no podía repartirla entre los adultos
      // que sí pagaron. Hay evidencia separable SIEMPRE que haya infantes dentro de esta rama (que calculó su costo/venta por separado, sea $0 o no): se guarda el importe exacto,
      // nunca un promedio ni una inferencia de "ausente = gratis".
      if (infantes > 0) {
        pvpInfante = ventaInfantes;
        const feeInfante = r2(ventaInfantes * fee);
        gananciaInfante = r2(ventaInfantes - costoInfantes - feeInfante);
      }
    }
    if (costo > 0 && !(pvp > 0)) return { ok: false, codigo: "sin_tarifa", error: `«${srv.nombre}»: la venta calculada no es válida.` };
    const feeBancario = r2(pvp * fee);
    const categoria = categoriaDe(c.servicioId);
    // Asistencia del catálogo: cubre el viaje (de la salida/entrada al regreso = noches del viaje, adicionales incluidas). Cualquier otro servicio no tiene calendario propio: sin fechas.
    const fechasAsistencia = categoria === "asistencia" && e.fechaIdaIso && /^\d{4}-\d{2}-\d{2}$/.test(e.fechaIdaIso)
      ? { fechas: { desde: e.fechaIdaIso, hasta: sumarDiasIso(e.fechaIdaIso, Math.max(0, e.nochesViaje)) } } : {};
    lineas.push({
      ...fechasAsistencia,
      servicioId: c.servicioId, nombre: srv.nombre, categoria, tipoCxp: tipoProveedorCxpServicio(categoria),
      origen: c.origen === "obligatorio" ? "obligatorio" : "opcional", modo, costo, pvp, feeBancario, ganancia: r2(pvp - costo - feeBancario),
      moneda, proveedorId: srv.proveedorId, paxConSilla: Math.max(0, e.paxConSilla), infantes: Math.max(0, e.infantes), vigencia: res.temporada,
      ...(pvpInfante != null ? { pvpInfante } : {}), ...(gananciaInfante != null ? { gananciaInfante } : {}),
    });
  }
  const cent = (n: number) => redondearDecimalExacto(n * 100, 0);
  const totalPvp = lineas.reduce((s, l) => s + cent(l.pvp), 0) / 100;
  const totalCosto = lineas.reduce((s, l) => s + cent(l.costo), 0) / 100;
  const totalGanancia = lineas.reduce((s, l) => s + cent(l.ganancia), 0) / 100;
  const participacionAliado = redondearParticipacion(totalGanancia * PARTICIPACION_ALIADO_SERVICIOS, moneda);
  const totalGananciaInfante = lineas.reduce((s, l) => s + cent(l.gananciaInfante ?? 0), 0) / 100;
  const participacionAliadoInfante = redondearParticipacion(totalGananciaInfante * PARTICIPACION_ALIADO_SERVICIOS, moneda);
  const asistenciaDiaria: EstadoAsistenciaDiaria = !diariaConfigurada ? "no_aplica" : cubiertaPor ?? (lineas.some((l) => l.diaria) ? "agregada" : "no_aplica");
  return {
    ok: true, lineas, incluidosEnBase, totalPvp, totalCosto, totalGanancia, participacionAliado, gananciaAgencia: r2(totalGanancia - participacionAliado),
    totalGananciaInfante, participacionAliadoInfante, asistenciaDiaria,
  };
}

export { ventaAsistenciaDiariaPersona };

/**
 * Línea de la ASISTENCIA POR DÍA del programa (precio de venta del proveedor): costo = valor por persona y día × días de cobertura × personas cubiertas; venta = (venta de UNA persona) × personas cubiertas, con
 * el redondeo del programa aplicado UNA sola vez por persona (ronda 16: antes se redondeaba el total, y la tarifa por persona mostrada no siempre multiplicaba hasta el importe cobrado). `linea: null` si el costo es 0
 * (sin personas cubiertas). Sin días del programa o sin proveedor de asistencia NO se calcula (falla cerrado).
 *
 * Regla del dueño (dic-2026): la asistencia diaria SÍ cubre y cobra al infante, al MISMO valor por persona que un adulto/niño — este concepto no tiene (ni tenía) una tarifa de infante propia, a diferencia
 * de los servicios del catálogo (`costoServicioContrato`, que sí distingue tarifa de infante explícita/ausente). Cobrar al infante no lo hace ocupar silla ni contar como adulto en ningún otro cálculo: `paxConSilla`
 * sigue siendo SOLO quienes pagan la tarifa de persona; el infante se cuenta aparte en `infantes` y su parte de la venta en `pvpInfante`, nunca promediada con la de `paxConSilla`.
 */
export function lineaAsistenciaDiaria(e: {
  programa: { moneda: string; pct_mk: number; pct_fee_tarjeta?: number | null; asistencia_medica_dia?: number | null };
  pax: number; dias: number | null; infantes?: number; proveedorId: number | null;
  /** Fecha ISO de salida/entrada: con ella la línea lleva sus fechas de cobertura (días cubiertos desde esa fecha). */
  fechaIdaIso?: string;
}): { ok: true; linea: LineaServicioPrograma | null } | { ok: false; error: string; codigo: "invalido" | "sin_proveedor" } {
  const moneda = String(e.programa.moneda ?? "COP").toUpperCase();
  const mk = Number(e.programa.pct_mk);
  const fee = Number(e.programa.pct_fee_tarjeta) || 0;
  const valorDia = Number(e.programa.asistencia_medica_dia) || 0;
  if (!(Number.isFinite(mk) && mk >= 0 && mk < 1)) return { ok: false, codigo: "invalido", error: "El markup (MK) del programa no es válido: sin él no se puede calcular la venta de los servicios." };
  if (!(fee >= 0 && fee < 1)) return { ok: false, codigo: "invalido", error: "El fee bancario del programa no es válido." };
  if (!(Number(e.dias) > 0)) return { ok: false, codigo: "invalido", error: "El programa no tiene definidos sus días: la asistencia por día no se puede calcular. Corrígelo en la pestaña General." };
  if (e.proveedorId == null) return { ok: false, codigo: "sin_proveedor", error: "La asistencia médica de este programa tiene costo y no tiene configurado el proveedor de la asistencia: asígnalo en la pestaña General del programa antes de reservar." };
  const pax = Math.max(0, Math.trunc(Number(e.pax) || 0));
  const infantes = Math.max(0, Math.trunc(Number(e.infantes) || 0));
  const costoPagan = r2(valorDia * Number(e.dias) * pax);
  const costoInfantes = r2(valorDia * Number(e.dias) * infantes);
  const costo = r2(costoPagan + costoInfantes);
  if (!(costo > 0)) return { ok: true, linea: null };
  const ventaUnitPersona = ventaAsistenciaDiariaPersona({ ...e.programa, modo_precio_matriz: "pvp_proveedor" }, e.dias);
  const pvpPagan = r2(ventaUnitPersona * pax);
  const pvpInfante = r2(ventaUnitPersona * infantes);
  const pvp = r2(pvpPagan + pvpInfante);
  const feeBancario = r2(pvp * fee);
  // Ganancia atribuible SOLO al infante, de SU PROPIA bolsa (fee incluido): base de SU participación — la asistencia diaria no tiene tarifa de infante propia (cobra lo mismo que un
  // adulto), pero costo/venta/fee se calculan por separado igual que en los servicios del catálogo, así que la ganancia también se puede separar sin inventar nada.
  const feeBancarioInfante = r2(pvpInfante * fee);
  const gananciaInfante = infantes > 0 ? r2(pvpInfante - costoInfantes - feeBancarioInfante) : undefined;
  return {
    ok: true,
    linea: {
      servicioId: null, nombre: "Asistencia médica", categoria: "asistencia", tipoCxp: "asistencia", origen: "obligatorio", modo: "persona",
      costo, pvp, feeBancario, ganancia: r2(pvp - costo - feeBancario), moneda, proveedorId: e.proveedorId, paxConSilla: pax, infantes, vigencia: "General",
      // `diaria.pax` = TOTAL de personas cubiertas (pagan + infantes): es lo que de verdad se multiplica contra `valorPersonaDia` para las noches adicionales (abajo, reservar/actions.ts) y lo que
      // muestran las vistas previas — antes excluía al infante y esas vistas (y el prorrateo de noches adicionales) se quedaban cortas frente a lo realmente cobrado.
      diaria: { dias: Number(e.dias), pax: pax + infantes, valorPersonaDia: valorDia },
      // Igual que en los servicios del catálogo (Codex, corrección): la evidencia se guarda siempre que haya infantes en esta rama, no solo cuando `pvpInfante > 0` — aquí en la práctica
      // la asistencia diaria SIEMPRE cobra lo mismo al infante que a un adulto (no tiene tarifa de infante propia), así que `pvpInfante` solo sería 0 sin infantes declarados; se deja la
      // misma condición `infantes > 0` por coherencia con el resto del módulo.
      ...(infantes > 0 ? { pvpInfante, gananciaInfante } : {}),
      ...(e.fechaIdaIso && /^\d{4}-\d{2}-\d{2}$/.test(e.fechaIdaIso) ? { fechas: { desde: e.fechaIdaIso, hasta: sumarDiasIso(e.fechaIdaIso, Number(e.dias) - 1) } } : {}),
    },
  };
}

/**
 * Validación al GUARDAR la configuración de servicios de un programa (el mismo criterio que usa la reserva y que la función de la base, para avisar antes): sin repetidos, origen válido, proveedor y moneda
 * del programa, sin traslados por alcance y sin doble cobro de asistencia. `null` = válida. NO hay margen por servicio: el precio usa el MK del programa.
 */
export function validarConfigServicios(e: {
  programa: { moneda: string; modo_precio_matriz?: string | null; asistencia_medica_dia?: number | null };
  filas: readonly ConfigServicioPrograma[];
  catalogo: ReadonlyMap<number, ServicioCatalogo>;
}): string | null {
  const moneda = String(e.programa.moneda ?? "COP").toUpperCase();
  const vistos = new Set<number>();
  for (const f of e.filas) {
    const s = e.catalogo.get(f.servicioId);
    if (!s) return `El servicio #${f.servicioId} no existe en el catálogo.`;
    if (vistos.has(f.servicioId)) return `El servicio «${s.nombre}» está repetido.`;
    vistos.add(f.servicioId);
    if (!ORIGENES_SERVICIO_PROGRAMA.includes(f.origen)) return `El origen de «${s.nombre}» no es válido.`;
    if (f.modo !== "persona" && f.modo !== "grupo") return `El modo de cobro de «${s.nombre}» no es válido.`;
    if (f.origen === "incluido_en_precio_base") continue;
    if (s.proveedorId == null) return `«${s.nombre}» no tiene proveedor en el catálogo de servicios.`;
    if (String(s.moneda ?? "COP").toUpperCase() !== moneda) return `«${s.nombre}» está en ${String(s.moneda ?? "COP").toUpperCase()} y el programa en ${moneda}: no hay una regla de conversión definida para venderlo.`;
    if (s.soloCarrito) return `«${s.nombre}» se vende por alcance de traslado o con suplemento por horario: solo se puede cotizar desde el carrito.`;
  }
  const categoria = (id: number) => normalizarCategoriaServicio(e.catalogo.get(id)?.categoria);
  const activas = e.filas.filter((f) => f.origen !== "incluido_en_precio_base" && categoria(f.servicioId) === "asistencia");
  if (activas.length > 1) return "Solo puede haber una asistencia médica adicional por programa.";
  if (activas.length === 1) {
    if (e.filas.some((f) => f.origen === "incluido_en_precio_base" && categoria(f.servicioId) === "asistencia")) return MENSAJE_ASISTENCIA_YA_INCLUIDA;
    if (e.programa.modo_precio_matriz !== "pvp_proveedor" && (Number(e.programa.asistencia_medica_dia) || 0) > 0) return "La asistencia por día de este programa ya va dentro de su precio (modalidad de neto): no se puede agregar otra asistencia adicional.";
  }
  return null;
}

/**
 * Cobertura de asistencia médica de UNA reserva de programa, para persistirla en `ventas.asistencia_medica` al reservar (el documento del cliente lee SOLO ese dato guardado: nunca la deduce del catálogo de hoy).
 *  · agregada: hay una asistencia adicional cobrada aparte (línea de servicio de categoría asistencia);
 *  · incluidaEnBase: la configuración guardada la marca «incluida en el precio base», o —modalidad de neto de siempre— el programa trae asistencia por día dentro de su precio (la misma regla que evita el doble cobro);
 *  · sin ninguna de las dos: no hay asistencia (`cubierta = false`).
 */
export function coberturaAsistencia(e: {
  programa: { modo_precio_matriz?: string | null; asistencia_medica_dia?: number | null };
  lineas: readonly { categoria: string }[];
  incluidosEnBase: readonly { categoria: string }[];
}): { agregada: boolean; incluidaEnBase: boolean; cubierta: boolean } {
  const agregada = e.lineas.some((l) => l.categoria === "asistencia");
  const incluidaEnBase = e.incluidosEnBase.some((i) => i.categoria === "asistencia") || (e.programa.modo_precio_matriz !== "pvp_proveedor" && (Number(e.programa.asistencia_medica_dia) || 0) > 0);
  return { agregada, incluidaEnBase, cubierta: agregada || incluidaEnBase };
}
