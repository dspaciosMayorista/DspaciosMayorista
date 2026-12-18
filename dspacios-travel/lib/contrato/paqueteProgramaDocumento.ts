// #461 — Ítem «Paquete Turístico …» del documento del CLIENTE para una reserva de PROGRAMA. Lógica PURA y SOLO de presentación: nunca escribe ni cambia un ítem guardado
// (`contrato_items` conserva sus líneas técnicas para el equipo) y nunca cambia el total guardado.
//
// Regla del dueño: el cliente ve **UN solo ítem** «Paquete Turístico …» con adultos y niños y sus tarifas; ni filas técnicas por habitación/categoría, ni un ítem aparte
// para el niño, ni filas separadas por tarifa, ni las noches adicionales ni los servicios incluidos con su propio precio. El hotel, la categoría y el plan siguen en sus secciones.
//
// Tres resultados, todos con el total EXACTO guardado y ninguno con atribución, promedio o conteo inventado:
//   · `paquete` con tarifas — UNA fila: adultos y niños se cuentan UNA vez; las tarifas se desglosan DENTRO del ítem (p. ej. «2 × $1.000.000» y «1 × $1.300.000» son partes de
//     los 3 adultos, no filas ni pasajeros adicionales). Solo cuando cada importe se atribuye con certeza a una clase (grupo de tarifa de adulto / niño):
//       – las líneas de adultos se agrupan por su TARIFA guardada y las de niños por la suya;
//       – las noches adicionales (hotel + vigencia) se suman a la clase que las generó solo desde la FOTO guardada de la estancia y solo con UN grupo de adultos;
//       – en NETO cada clase recibe la comisión guardada que le toca por SU base comisionable, demostrada contra `aliados_b2b.base_comision` y `ventas.comision_b2b`
//         (`netoPrograma.ts`); el reparto proporcional al PVP NO se usa como evidencia.
//   · `paquete` de total — la MISMA fila pero sin tarifas por persona («—») y con una nota, cuando una sola tarifa no puede representar la venta (noches con varias tarifas
//     de adulto, servicios o vuelos con precio propio, niño gratis, NETO sin evidencia de base comisionable, histórico…).
//   · `error` — los datos mismos son inválidos (conteos no enteros, sin pasajeros, total que no es un número entero de centavos, líneas de precio sin pasajeros que las respalden):
//     el documento muestra un aviso accionable en lugar del ítem. NUNCA se restauran filas técnicas ni servicios con precio propio.
// `null` solo cuando no aplica (no es un Programa, o es un registro histórico sin ninguna línea).
import { tarifaPaquete } from "../cotizacion/tarifaPaquete.ts";
import { baseUnidadCentavos, comisionPorClase, type ClaseParaNeto, type EvidenciaNetoPrograma } from "./netoPrograma.ts";
import { repartirProporcional } from "../cotizacion/tarifaPaquete.ts";

export type ItemProgramaDoc = {
  id: number;
  adultos: number | string;
  ninos: number | string;
  tarifa_adulto: number | string;
  tarifa_nino: number | string;
};

/** Parte de un conjunto de pasajeros que paga una misma tarifa (exacta por persona). */
export type TarifaPersonas = { tarifa: number; personas: number };

export type FilaPaquetePrograma = {
  clave: string;
  /** Adultos y niños del paquete, contados UNA sola vez. */
  adultos: number;
  ninos: number;
  /** Desglose de tarifas de los adultos / niños (suma de `personas` = adultos / niños). Vacío si la fila es de total (sin tarifas por persona). */
  tarifasAdulto: TarifaPersonas[];
  tarifasNino: TarifaPersonas[];
  /** Total exacto del paquete (centavos). */
  totalCentavos: number;
  /** false = fila de TOTAL (sin tarifa por persona: no hay atribución verificable). */
  detalladas: boolean;
};

export type PresentacionPrograma =
  | { tipo: "paquete"; fila: FilaPaquetePrograma; nota: string | null }
  | { tipo: "error"; mensaje: string };

/**
 * Línea de SERVICIO guardada («Servicio · nombre · … · N pax»): importe TOTAL de la línea (centavos) y los pasajeros que dice cubrir (null = no se pudo leer). Se atribuye a las clases SOLO si cubre
 * exactamente a las personas que pagan y su importe se divide en centavos exactos entre ellas (la asistencia por día y los servicios por persona se guardan así); de lo contrario no hay atribución verificable.
 */
export type ServicioPrograma = { centavos: number; pax: number | null };

/** Líneas de las noches adicionales tal como las guarda la foto de la estancia (por unidad de cobro). */
export type NochesPrograma = {
  lineas: readonly { clase: "adulto" | "nino"; cantidad: number; pvpUnit: number }[];
  /** Suma (centavos) de las líneas «Noches adicionales · …» del contrato: debe cuadrar EXACTO con la foto. */
  itemsCentavos: number;
};

export const NOTA_TOTAL_PAQUETE = "El valor del paquete incluye todos sus servicios y noches; no se detallan tarifas por persona.";
export const MENSAJE_DETALLE_NO_VALIDO = "No se pudo presentar el detalle del paquete porque los pasajeros o los importes guardados en este contrato no son válidos. Revise el contrato (Contratos → este contrato) antes de enviarlo al cliente; el total del contrato no cambia.";

const cent = (n: unknown) => Math.round(Number(n) * 100);
const entero = (v: unknown) => { const n = Number(v); return Number.isSafeInteger(n) && n >= 0 ? n : null; };

type Linea = { personas: number; pvp: number; unit: number };
type Clase = { clave: string; tipo: "adulto" | "nino"; personas: number; pvp: number; baseSin: number; baseCon: number | null };

export function presentarPaquetePrograma(e: {
  tipoPaquete: string | null | undefined;
  /** Líneas de alojamiento por persona (sin noches ni niño gratis ni servicios). */
  items: readonly ItemProgramaDoc[];
  /** Hay niño gratis fusionado, vuelos con precio propio, u otras líneas de precio total que NO son noches adicionales ni servicios. */
  hayLineasNoAtribuibles: boolean;
  /** Servicios adicionales y asistencia por día guardados (cada uno con su importe total y los pasajeros que cubre). Vacío = ninguno. */
  servicios?: readonly ServicioPrograma[];
  /** Noches adicionales atribuibles desde la foto de la estancia; null = no se pudo (o no hay). */
  noches: NochesPrograma | null;
  /** Hay líneas de noches adicionales en el contrato (aunque no se hayan podido atribuir). */
  hayNoches: boolean;
  /** El documento es NETO: `totalCentavos` es el total exigible y los importes por clase salen de la comisión guardada. */
  neto: boolean;
  /** Total que imprime el documento (centavos). */
  totalCentavos: number;
  /** Lo guardado al reservar; sin esto no hay tarifas NETO por persona. */
  evidenciaNeto: EvidenciaNetoPrograma | null;
}): PresentacionPrograma | null {
  if (e.tipoPaquete !== "programa") return null;
  const error: PresentacionPrograma = { tipo: "error", mensaje: MENSAJE_DETALLE_NO_VALIDO };
  if (e.items.length === 0) {
    // Sin ninguna línea por persona: un registro histórico sin detalle (nada que presentar) — pero si hay líneas de precio (noches, servicios) no se muestran con precio propio.
    return e.hayLineasNoAtribuibles || e.hayNoches ? error : null;
  }
  if (!Number.isSafeInteger(e.totalCentavos) || e.totalCentavos < 0) return error;

  let adultosTot = 0, ninosTot = 0;
  for (const it of e.items) {
    const a = entero(it.adultos), n = entero(it.ninos);
    if (a === null || n === null) return error;
    adultosTot += a; ninosTot += n;
  }
  if (adultosTot + ninosTot < 1) return error;

  const soloTotal = (): PresentacionPrograma => ({
    tipo: "paquete",
    fila: { clave: "programa-total", adultos: adultosTot, ninos: ninosTot, tarifasAdulto: [], tarifasNino: [], totalCentavos: e.totalCentavos, detalladas: false },
    nota: NOTA_TOTAL_PAQUETE,
  });
  if (e.hayLineasNoAtribuibles || (e.hayNoches && !e.noches)) return soloTotal();

  const adultos: Linea[] = [];
  const ninos: Linea[] = [];
  for (const it of e.items) {
    const a = entero(it.adultos) as number, n = entero(it.ninos) as number;
    if ((a > 0) === (n > 0)) return soloTotal(); // una línea es de adultos O de niños (como las guarda la reserva de Programas)
    if (a > 0) {
      if (cent(it.tarifa_nino) !== 0) return soloTotal();
      adultos.push({ personas: a, pvp: a * cent(it.tarifa_adulto), unit: cent(it.tarifa_adulto) });
    } else {
      if (cent(it.tarifa_adulto) !== 0) return soloTotal();
      ninos.push({ personas: n, pvp: n * cent(it.tarifa_nino), unit: cent(it.tarifa_nino) });
    }
  }
  const agrupar = (ls: Linea[]) => {
    const m = new Map<number, Linea[]>();
    for (const l of ls) m.set(l.unit, [...(m.get(l.unit) ?? []), l]);
    return [...m.values()];
  };
  const gA = agrupar(adultos);
  const gN = agrupar(ninos);

  // Noches adicionales: se atribuyen por clase desde la foto, solo con UN grupo de adultos (con varios no se sabe a cuál pertenece cada noche) y a lo sumo UN grupo de niños.
  const nochesPvp = { adulto: 0, nino: 0 };
  if (e.noches) {
    if (gA.length !== 1 || gN.length > 1) return soloTotal();
    for (const l of e.noches.lineas) {
      const c = cent(l.pvpUnit) * l.cantidad;
      if (!Number.isSafeInteger(c) || c < 0 || !Number.isSafeInteger(l.cantidad)) return soloTotal();
      nochesPvp[l.clase] += c;
    }
    if (nochesPvp.adulto + nochesPvp.nino !== e.noches.itemsCentavos) return soloTotal();
    if (nochesPvp.nino > 0 && gN.length !== 1) return soloTotal();
  }

  // Servicios: cada uno debe cubrir EXACTAMENTE a las personas que pagan (adultos y niños; los infantes no pagan) y su importe dividirse en centavos exactos entre ellas. Su importe por persona es el mismo
  // para todas (la asistencia por día y los servicios por persona cobran igual a adultos y niños desde los 2 años); nunca un promedio ni el catálogo de hoy.
  const servicios = e.servicios ?? [];
  const pagan = adultosTot + ninosTot;
  let servicioPorPersona = 0;
  for (const s of servicios) {
    if (!Number.isSafeInteger(s.centavos) || s.centavos < 0 || s.pax !== pagan || s.centavos % pagan !== 0) return soloTotal();
    servicioPorPersona += s.centavos / pagan;
  }

  const regla = e.evidenciaNeto?.regla ?? null;
  const suma = (ls: Linea[], k: "personas" | "pvp") => ls.reduce((s, l) => s + l[k], 0);
  // EVIDENCIA CONGELADA por clase (ronda 16b): para reservas/cotizaciones nuevas la base comisionable de cada clase se guarda tal como se liquidó (con cualquier fee bancario), identificada por su tarifa guardada.
  // Es la ÚNICA fuente cuando existe: nunca se mezcla con una base reconstruida con la regla de hoy. Las clases deben cubrir exactamente a las personas del grupo, o no hay atribución.
  const congelada = (e.evidenciaNeto?.clases?.length ?? 0) > 0;
  const baseDe = (ls: Linea[], tipo: "adulto" | "nino") => {
    if (!congelada) return regla ? ls.reduce((s, l) => s + baseUnidadCentavos(l.unit / 100, regla) * l.personas, 0) : 0;
    const m = (e.evidenciaNeto!.clases ?? []).filter((c) => c.tipo === tipo && c.tarifaCentavos === ls[0].unit);
    return m.reduce((s, c) => s + c.personas, 0) === suma(ls, "personas") ? m.reduce((s, c) => s + c.baseCentavos, 0) : -1; // -1 = sin respaldo guardado para este grupo
  };
  const nochesBaseCongelada = e.evidenciaNeto?.nochesBase ?? null;
  const baseNoches = (clase: "adulto" | "nino") =>
    congelada ? (nochesBaseCongelada ? nochesBaseCongelada[clase] : 0)
      : e.noches && regla ? e.noches.lineas.filter((l) => l.clase === clase).reduce((s, l) => s + baseUnidadCentavos(l.pvpUnit, regla) * l.cantidad, 0) : 0;
  // Con la regla «monto fijo» las noches NO tienen base definida (el monto guardado es por persona de la estancia incluida): nunca se inventa. Con evidencia congelada las noches tienen base solo si se guardó.
  const nochesTienenBase = !e.noches || (congelada ? nochesBaseCongelada !== null : regla !== null && regla.modo !== "impuesto");

  const clases: Clase[] = [];
  gA.forEach((g, i) => {
    const conNoches = e.noches ? nochesPvp.adulto : 0;
    clases.push({ clave: `a${i}`, tipo: "adulto", personas: suma(g, "personas"), pvp: suma(g, "pvp") + conNoches + servicioPorPersona * suma(g, "personas"), baseSin: baseDe(g, "adulto"), baseCon: nochesTienenBase ? baseDe(g, "adulto") + (e.noches ? baseNoches("adulto") : 0) : null });
  });
  gN.forEach((g, i) => {
    const conNoches = e.noches ? nochesPvp.nino : 0;
    clases.push({ clave: `n${i}`, tipo: "nino", personas: suma(g, "personas"), pvp: suma(g, "pvp") + conNoches + servicioPorPersona * suma(g, "personas"), baseSin: baseDe(g, "nino"), baseCon: nochesTienenBase ? baseDe(g, "nino") + (e.noches ? baseNoches("nino") : 0) : null });
  });

  if (e.neto && congelada && clases.some((c) => c.baseSin < 0)) return soloTotal(); // algún grupo sin base congelada que lo respalde

  // Importe de cada clase: PVP guardado, o NETO = PVP − la parte de la comisión guardada que le toca por su base (demostrada contra lo guardado).
  let importe: Map<string, number>;
  if (!e.neto) {
    importe = new Map(clases.map((c) => [c.clave, c.pvp] as const));
  } else {
    const ev = e.evidenciaNeto;
    const para: ClaseParaNeto[] = clases.map((c) => ({ clave: c.clave, pvpCentavos: c.pvp, baseCentavos: c.baseSin, baseConNochesCentavos: c.baseCon }));
    // UNA sola clase (solo adultos con una misma tarifa): no hay nada que repartir, así que no se necesita la base por clase —que con fee bancario ≠ 0 no se puede demostrar porque el precio del proveedor por clase no se guarda—:
    // la clase lleva TODA la comisión guardada (coherente con base × % efectivo) y el total exigible lo comprueba más abajo. Con varias clases la comisión se reparte solo por bases demostradas (`comisionPorClase`).
    const unica = clases.length === 1 && ev && Number.isSafeInteger(ev.comisionCentavos) && ev.comisionCentavos >= 0
      && (ev.comisionCentavos === 0 || (ev.baseCentavos > 0 && ev.pctEfectivo > 0 && Math.abs(Math.round(ev.baseCentavos * ev.pctEfectivo) - ev.comisionCentavos) <= 100));
    const comisiones = unica ? new Map([[clases[0].clave, (ev as EvidenciaNetoPrograma).comisionCentavos]]) : ev && (ev.regla || congelada || ev.comisionCentavos === 0) ? comisionPorClase(para, ev) : null;
    if (!comisiones) return soloTotal();
    // Participación del aliado en la ganancia de los servicios (guardada): la misma ganancia por persona para todas, así que se reparte entre las clases según las personas que pagan.
    const partServ = servicios.length ? ev?.comisionServiciosCentavos ?? 0 : 0;
    if (!servicios.length && (ev?.comisionServiciosCentavos ?? 0) > 0) return soloTotal();
    if (!Number.isSafeInteger(partServ) || partServ < 0) return soloTotal();
    const partes = repartirProporcional(partServ, clases.map((c) => c.personas));
    if (partes.reduce((s, p) => s + p, 0) !== partServ) return soloTotal();
    importe = new Map(clases.map((c, i) => [c.clave, c.pvp - (comisiones.get(c.clave) ?? 0) - partes[i]] as const));
  }
  const todos = [...importe.values()];
  if (todos.some((x) => !Number.isSafeInteger(x) || x < 0) || todos.reduce((s, x) => s + x, 0) !== e.totalCentavos) return soloTotal();

  // UNA sola fila: cada clase aporta su tarifa exacta por persona (importe ÷ personas); el total es la suma exacta de las clases.
  const tarifas = (tipo: "adulto" | "nino"): TarifaPersonas[] =>
    clases.filter((c) => c.tipo === tipo).map((c) => ({ tarifa: (importe.get(c.clave) as number) / c.personas / 100, personas: c.personas }));
  // Comprobación de coherencia con la función común de tarifas (mismo resultado con UNA tarifa de adulto y una de niño).
  if (clases.length === 2 || (clases.length === 1)) {
    const a = clases.find((c) => c.tipo === "adulto"), n = clases.find((c) => c.tipo === "nino");
    const t = tarifaPaquete({ adultos: a?.personas ?? 0, ninos: n?.personas ?? 0, baseAdultoCentavos: a ? (importe.get(a.clave) as number) : 0, baseNinoCentavos: n ? (importe.get(n.clave) as number) : 0, adicionales: [], neto: e.neto });
    if (!t.ok || t.totalCentavos !== e.totalCentavos) return soloTotal();
  }
  return {
    tipo: "paquete",
    fila: { clave: "programa", adultos: adultosTot, ninos: ninosTot, tarifasAdulto: tarifas("adulto"), tarifasNino: tarifas("nino"), totalCentavos: e.totalCentavos, detalladas: true },
    nota: null,
  };
}
