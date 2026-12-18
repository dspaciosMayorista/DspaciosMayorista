// #461 (ronda 16b) — asistencia médica dentro de la TARIFA PÚBLICA de un Programa con «Precio de venta del proveedor». Lógica PURA, sin I/O.
//
// Qué cobra la reserva (y por tanto qué debe mostrar la tarifa pública), decidido por la CONFIGURACIÓN GUARDADA de servicios y nunca por la modalidad:
//   · asistencia INCLUIDA en el precio base (`incluido_en_precio_base`) → ya va dentro del precio: no se suma nada.
//   · asistencia ADICIONAL OBLIGATORIA (`obligatorio`) → la reserva NO suma la asistencia por día; suma ESE servicio, con su propia venta (costo / (1 − MK) / (1 − fee), una sola vez).
//   · ninguna de las dos → se suma la asistencia por día de General (si tiene valor).
// Incluida y obligatoria a la vez, o dos obligatorias, es una configuración que la reserva rechaza: aquí tampoco se publica un número.
//
// FALLA CERRADO: si la configuración no se pudo leer, está incompleta (un servicio configurado sin fila de catálogo), tiene un origen desconocido o el precio por persona del servicio obligatorio no es único
// (cobro por grupo, recargo individual, vigencias distintas dentro de la ventana, moneda distinta, sin proveedor…), la tarifa pública NO tiene importe (`null`): nunca un número adivinado.
import { costoServicioContrato, resolverTarifaServicio, type TemporadaServicioFila, type GrupoServicioFila } from "../calc/servicioTarifa.ts";
import { pvpPrograma, ventaAsistenciaDiariaPersona } from "../calc/programaPrecio.ts";
import { redondearDecimalExacto } from "../calc/redondeoDecimalExacto.ts";
import { normalizarCategoriaServicio } from "../reservar/serviciosPaquete.ts";

export type ConfigServicioPublica = { servicioId: number; origen: string; modo: "persona" | "grupo" };
export type CatalogoServicioPublico = { id: number; categoria: string | null; moneda: string | null; liquidacion: string | null; proveedorId: number | null; soloCarrito?: boolean };
export type TarifasServicioPublicas = { temporadas: TemporadaServicioFila[]; grupos: GrupoServicioFila[] };

/** Un servicio OBLIGATORIO del programa (cualquier categoría) con los datos para fijar su venta por persona. */
export type ServicioObligatorioPublico = { servicioId: number; modo: "persona" | "grupo"; catalogo: CatalogoServicioPublico; tarifas: TarifasServicioPublicas };

/**
 * Estado de la asistencia de UN programa según su configuración guardada (resuelto por el servidor; el navegador solo recibe importes).
 * `otros` (ronda 18, R18-1): los DEMÁS servicios obligatorios (tour, traslado, «otro»…): la reserva y la cotización los cobran siempre, así que la tarifa pública los suma también. Opcionales e incluidos en el precio base no entran.
 */
export type ConfigAsistenciaPublica = (
  | { tipo: "sin_configuracion" }
  | { tipo: "incluida" }
  | { tipo: "no_disponible" }
  | ({ tipo: "obligatoria" } & ServicioObligatorioPublico)
) & { otros?: readonly ServicioObligatorioPublico[] };

export type ProgramaPublico = { moneda: string; pct_mk: number; pct_fee_tarjeta?: number | null; asistencia_medica_dia?: number | null; modo_precio_matriz?: string | null };
/** Ventana de la oferta: fechas de salida (o vigencia del programa), días de asistencia y noches del viaje base. */
export type VentanaPublica = { desde: string | null; hasta: string | null; dias: number | null; noches: number | null };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const sumarDia = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const r2 = (n: number) => redondearDecimalExacto(n, 2);
const esAsistencia = (c: string | null | undefined) => normalizarCategoriaServicio(c) === "asistencia";

/**
 * Configuración de asistencia de un programa a partir de sus filas de `programa_servicios` y del catálogo YA leídos. `null` en `catalogo` de un servicio configurado = fila de catálogo ausente (lectura incompleta).
 * Devuelve `no_disponible` ante cualquier inconsistencia; el detalle de precios del servicio obligatorio lo resuelve `ventaAsistenciaPublicaPersona` por ventana.
 */
export function clasificarAsistenciaPublica(e: {
  configs: readonly ConfigServicioPublica[];
  catalogo: ReadonlyMap<number, CatalogoServicioPublico>;
  tarifas: ReadonlyMap<number, TarifasServicioPublicas>;
}): ConfigAsistenciaPublica {
  const ORIGENES = new Set(["opcional", "obligatorio", "incluido_en_precio_base"]);
  const incluidas: number[] = [];
  const obligatorias: number[] = [];
  const modoDe = new Map<number, "persona" | "grupo">();
  const otros: ServicioObligatorioPublico[] = [];
  for (const c of e.configs) {
    if (!ORIGENES.has(c.origen)) return { tipo: "no_disponible" };
    if (c.origen === "opcional") continue; // lo elige el comprador: no se anticipa en la tarifa pública
    const srv = e.catalogo.get(c.servicioId);
    if (!srv) return { tipo: "no_disponible" }; // fila de catálogo ausente: no se sabe si es asistencia
    if (!esAsistencia(srv.categoria)) {
      if (c.origen === "incluido_en_precio_base") continue; // ya va dentro del precio base: no se suma
      const tarifas = e.tarifas.get(c.servicioId); // obligatorio de otra categoría (tour, traslado…): la reserva lo cobra siempre
      if (!tarifas) return { tipo: "no_disponible" };
      otros.push({ servicioId: c.servicioId, modo: c.modo === "grupo" ? "grupo" : "persona", catalogo: srv, tarifas });
      continue;
    }
    (c.origen === "incluido_en_precio_base" ? incluidas : obligatorias).push(c.servicioId);
    modoDe.set(c.servicioId, c.modo === "grupo" ? "grupo" : "persona");
  }
  const con = <T extends ConfigAsistenciaPublica>(x: T): ConfigAsistenciaPublica => (otros.length ? { ...x, otros } : x);
  if (incluidas.length && obligatorias.length) return { tipo: "no_disponible" };
  if (obligatorias.length > 1) return { tipo: "no_disponible" };
  if (incluidas.length) return con({ tipo: "incluida" });
  if (obligatorias.length === 1) {
    const id = obligatorias[0];
    const catalogo = e.catalogo.get(id)!;
    const tarifas = e.tarifas.get(id);
    return tarifas ? con({ tipo: "obligatoria", servicioId: id, modo: modoDe.get(id) ?? "persona", catalogo, tarifas }) : { tipo: "no_disponible" };
  }
  return con({ tipo: "sin_configuracion" });
}

/** Costo NETO por persona de un servicio por persona (sin recargo individual ni infantes), a 2 decimales; con la MISMA función de costo de la reserva. */
export function costoUnitarioPersonaServicio(i: { netoPersona: number | null; liquidacion: string | null | undefined; noches: number }): number {
  const total = costoServicioContrato({ modo: "persona", netoPersona: i.netoPersona, netoInfanteVigencia: undefined, grupos: [], paxConSilla: 2, numMenoresDeDos: 0, liquidacion: i.liquidacion, nochesStay: Math.max(0, i.noches), totalPax: 2, recargoIndividual: 0 });
  return r2(total / 2);
}

/** Venta por persona de un costo por persona: MK y fee del programa UNA vez, con el redondeo del programa. */
export function ventaPersonaDeCosto(programa: ProgramaPublico, costoPersona: number): number {
  return pvpPrograma(costoPersona, { pctMk: Number(programa.pct_mk), pctFee: Number(programa.pct_fee_tarjeta) || 0, asistenciaDia: 0, dias: 0, moneda: String(programa.moneda ?? "COP").toUpperCase() });
}

/**
 * Importe que la tarifa pública suma por persona (adultos y menores que pagan). `null` = SIN importe publicable (falla cerrado).
 *   sin_configuracion → asistencia por día · incluida → 0 · obligatoria → venta por persona del servicio, única en toda la ventana · no_disponible → null.
 */
export function ventaAsistenciaPublicaPersona(cfg: ConfigAsistenciaPublica, programa: ProgramaPublico, ventana: VentanaPublica, hoy?: string): number | null {
  if (programa.modo_precio_matriz !== "pvp_proveedor") return 0; // modalidad de neto: la asistencia ya va dentro de su precio
  if (cfg.tipo === "no_disponible") return null;
  let total = cfg.tipo === "incluida" ? 0 : cfg.tipo === "sin_configuracion" ? ventaAsistenciaDiariaPersona(programa, ventana.dias) : ventaServicioObligatorioPersona(cfg, programa, ventana, hoy);
  // Ronda 18: cada servicio obligatorio que no es asistencia suma SU venta por persona; si alguno no tiene un importe único por persona, el programa no tiene tarifa pública completa.
  for (const o of cfg.otros ?? []) {
    if (total == null) return null;
    const v = ventaServicioObligatorioPersona(o, programa, ventana, hoy);
    total = v == null ? null : r2(total + v);
  }
  return total;
}

/** Venta por persona de UN servicio obligatorio en la oferta (MK y fee una sola vez); `null` = no hay un importe único por persona (por grupo, recargo individual, vigencias distintas, otra moneda, sin proveedor…). */
function ventaServicioObligatorioPersona(cfg: ServicioObligatorioPublico, programa: ProgramaPublico, ventana: VentanaPublica, hoy?: string): number | null {
  const mk = Number(programa.pct_mk), fee = Number(programa.pct_fee_tarjeta) || 0;
  if (!(Number.isFinite(mk) && mk >= 0 && mk < 1) || !(fee >= 0 && fee < 1)) return null;
  const srv = cfg.catalogo;
  if (srv.soloCarrito || srv.proveedorId == null) return null;
  if (String(srv.moneda ?? "COP").toUpperCase() !== String(programa.moneda ?? "COP").toUpperCase()) return null;
  if (cfg.modo !== "persona" || !cfg.tarifas.temporadas.length) return null; // por grupo el precio depende de cuántos viajan: sin importe por persona
  // Fechas a evaluar: extremos de la ventana y cada límite de vigencia que caiga dentro de ella. Si el precio por persona NO es el mismo en todas, no es único → sin importe.
  const desde = ventana.desde && ISO.test(ventana.desde) ? ventana.desde : null, hasta = ventana.hasta && ISO.test(ventana.hasta) ? ventana.hasta : desde;
  const fechas = new Set<string>();
  if (desde) { fechas.add(desde); if (hasta) fechas.add(hasta); }
  for (const t of cfg.tarifas.temporadas) {
    for (const f of [t.fecha_inicio, t.fecha_fin ? sumarDia(t.fecha_fin, 1) : null, t.fecha_fin]) {
      if (f && ISO.test(f) && (!desde || (f >= desde && f <= (hasta ?? desde)))) fechas.add(f);
    }
  }
  if (!fechas.size) return null;
  let unico: number | null = null;
  for (const f of fechas) {
    const res = resolverTarifaServicio({ temporadas: cfg.tarifas.temporadas, grupos: cfg.tarifas.grupos, modo: "persona", pax: 2, fecha: new Date(`${f}T00:00:00`), hoy });
    if (!res.ok || res.recargoIndividual > 0) return null; // sin vigencia, o el recargo individual hace que el precio dependa del número de pasajeros
    const venta = ventaPersonaDeCosto(programa, costoUnitarioPersonaServicio({ netoPersona: res.netoPersona, liquidacion: srv.liquidacion, noches: ventana.noches ?? 0 }));
    if (unico != null && venta !== unico) return null;
    unico = venta;
  }
  return unico;
}
