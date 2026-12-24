// #461 (ronda 18, R18-1) — la tarifa PÚBLICA de un Programa con «Precio de venta del proveedor» suma TODO servicio adicional OBLIGATORIO (tour, traslado, «otro», además de la asistencia), porque la reserva y la cotización
// lo cobran siempre. Reglas: opcionales e incluidos en el precio base no se suman · MK y fee UNA vez, con el redondeo por persona de la reserva (público × personas = cobrado) · si un obligatorio no tiene un importe
// ÚNICO por persona (cobro por grupo, recargo individual, vigencias distintas, otra moneda…) el programa NO tiene tarifa numérica («Consultar» / estado no disponible), nunca un precio parcial.
// Estructuras: categoría, salida y hotel + vigencia. Contra la BD en memoria del arnés (la misma lectura del servidor) y contra las funciones puras de la reserva.
import "./support/fechaNegocioArnes.ts";
import { usarBD } from "./support/fechaNegocioArnes.ts";
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";
const { getProgramaDetalle, getProgramasResumen } = await import("../lib/programas.ts");
const { cargarServiciosPrograma } = await import("../lib/programas/serviciosAdicionalesDatos461.ts");
const { clasificarAsistenciaPublica, ventaAsistenciaPublicaPersona } = await import("../lib/programas/asistenciaPublica461.ts");
const { liquidarServiciosPrograma } = await import("../lib/programas/serviciosAdicionales461.ts");
const { construirTablaHotelPvp, desdeDobleHoteles, pvpPublicoConAsistencia } = await import("../lib/programas/precioReserva57.ts");
const { desdeDobleDetallePrograma } = await import("../lib/tarifario/desdeDoble.ts");
const { createAdminClient } = await import("@/lib/supabase/admin");

type Fila = Record<string, unknown>;
const programa = (over: Fila = {}): Fila => ({
  id: 7, nombre: "Programa servicios", subtitulo: null, moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0, asistencia_medica_dia: 1000, modo_precio: "salida", modo_precio_matriz: "pvp_proveedor",
  dias: 4, noches: 3, proveedor_id: 9, proveedor_asistencia_id: 5, publicado: true, activo: true, destino_fijo_id: 1, vigencia_desde: "2027-01-01", vigencia_hasta: "2027-12-31",
  regla_comisionable: false, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0, regla_comisionable_pct_comision: 10,
  regla_comisionable_impuesto_por_acomodacion: false, proveedores: { nombre: "Operador" }, programa_destinos_fijos: { id: 1, nombre: "Destino", es_provisional: false }, ...over,
});
const salida = (): Fila => ({
  id: 70, programa_id: 7, orden: 0, etiqueta: "Marzo", fecha_desde: "2027-03-15", fecha_hasta: "2027-03-31", noches: 3, columna: null, bajo_solicitud: false,
  pvp_proveedor_doble: 1_000_000, pvp_proveedor_nino: 500_000, neto_doble: null, neto_nino: null,
});
/** Asistencia (id 90) y tour (id 80/81): 4.400 → 6.000 por persona; 10.000 → 12.500 → 13.000 por persona (MK 20 % como margen, redondeo al millar hacia arriba). */
const asistencia = (id: number, over: Fila = {}): Fila => ({ id, nombre: `Asistencia ${id}`, categoria: "asistencia", moneda: "COP", liquidacion: null, proveedor_id: 5, precio_persona: 4400, precio_infante: null, recargo_individual: null, ...over });
const tour = (id: number, over: Fila = {}): Fila => ({ id, nombre: `Tour ${id}`, categoria: "tour_traslado", moneda: "COP", liquidacion: null, proveedor_id: 6, precio_persona: 10_000, precio_infante: null, recargo_individual: null, ...over });
const cfg = (servicioId: number, origen: string, modo = "persona"): Fila => ({ programa_id: 7, servicio_id: servicioId, origen, modo, orden: servicioId });
const semilla = (extra: Record<string, Fila[]> = {}) => ({ programas: [programa()], programa_salidas: [salida()], programa_categorias: [], programa_precios: [], programa_ciudades: [], ...extra });
const doble = (det: NonNullable<Awaited<ReturnType<typeof getProgramaDetalle>>>) => det.salidas[0].precios.find((p) => p.acomodacion === "doble")!;
/** El tour (categoría distinta de asistencia) no tiene vigencia sintética: su tarifa vive en `servicio_temporadas` (una vigencia GENERAL que cubre 2027, con el precio y el recargo de su fila de catálogo). Las de `grupo` llevan además su rango. */
const vigencias = (e: Record<string, Fila[]>): Record<string, Fila[]> => {
  const temporadas = (e.servicios_adicionales ?? []).filter((s) => s.categoria !== "asistencia").map((s) => ({ id: 1000 + Number(s.id), servicio_id: s.id, nombre: "GENERAL", fecha_inicio: "2027-01-01", fecha_fin: "2027-12-31", compra_inicio: null, compra_fin: null, prioridad: 0, precio_persona: s.precio_persona, precio_infante: null, recargo_individual: s.recargo_individual ?? 0 }));
  const grupos = (e.programa_servicios ?? []).filter((c) => c.modo === "grupo").map((c) => ({ servicio_id: c.servicio_id, pax_desde: 1, pax_hasta: 99, precio: 50_000, temporada: "GENERAL" }));
  return { ...e, servicio_temporadas: temporadas, servicio_tarifa_pax: grupos };
};
const publicoDe = async (extra: Record<string, Fila[]>) => { usarBD(semilla(vigencias(extra))); return (await getProgramaDetalle(createAdminClient() as never, 7))!; };

/** Lo que cobra la cotización/reserva por los servicios para `pax` personas (misma liquidación del servidor). */
async function cobrado(pax: number) {
  const lectura = await cargarServiciosPrograma(createAdminClient() as never, 7);
  assert.ok(lectura.ok);
  const sv = liquidarServiciosPrograma({
    programa: { moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0, modo_precio_matriz: "pvp_proveedor", asistencia_medica_dia: 1000 }, configs: lectura.datos.configs, seleccion: [], catalogo: lectura.datos.catalogo, tarifas: lectura.datos.tarifas,
    fechaViaje: new Date("2027-03-15T00:00:00"), fechaIdaIso: "2027-03-15", nochesViaje: 3, paxConSilla: pax, infantes: 0, asistenciaDiaria: { pax, dias: 3, proveedorId: 5 },
  });
  assert.ok(sv.ok, sv.ok ? "" : sv.error);
  return sv;
}

test("TOUR obligatorio SOLO: la tarifa pública suma el tour (13.000) y la asistencia por día (4.000); público × personas − base = lo que cobra la cotización (1…7 personas)", async () => {
  const det = await publicoDe({ servicios_adicionales: [tour(80)], programa_servicios: [cfg(80, "obligatorio")] });
  assert.equal(doble(det).pvp, 1_000_000, "pvp (base de cálculo) no cambia");
  assert.equal(doble(det).pvpPublico, 1_017_000);
  assert.equal(det.tarifaPublicaNoDisponible, undefined);
  for (let pax = 1; pax <= 7; pax++) {
    const sv = await cobrado(pax);
    assert.equal(sv.lineas.length, 2, "asistencia por día + tour");
    assert.equal(pax * (doble(det).pvpPublico as number) - pax * 1_000_000, sv.totalPvp, `${pax} persona(s)`);
    assert.equal(sv.totalPvp, pax * 17_000);
  }
  const res = await getProgramasResumen(createAdminClient() as never, true);
  assert.equal(res.programas[0].desde_pvp, 1_017_000, "el «Desde» del listado incluye el tour");
});

test("TOUR obligatorio + ASISTENCIA obligatoria: suma las dos (6.000 + 13.000), sin asistencia por día; reconcilia con la cotización", async () => {
  const det = await publicoDe({ servicios_adicionales: [tour(80), asistencia(90)], programa_servicios: [cfg(80, "obligatorio"), cfg(90, "obligatorio")] });
  assert.equal(doble(det).pvpPublico, 1_019_000);
  for (let pax = 1; pax <= 7; pax++) {
    const sv = await cobrado(pax);
    assert.equal(sv.asistenciaDiaria, "otra_asistencia");
    assert.equal(pax * (doble(det).pvpPublico as number) - pax * 1_000_000, sv.totalPvp, `${pax} persona(s)`);
  }
});

test("TOUR obligatorio + asistencia INCLUIDA en el precio base: solo el tour (13.000); sin doble cobro de asistencia", async () => {
  const det = await publicoDe({ servicios_adicionales: [tour(80), asistencia(91)], programa_servicios: [cfg(80, "obligatorio"), cfg(91, "incluido_en_precio_base")] });
  assert.equal(doble(det).pvpPublico, 1_013_000);
  const sv = await cobrado(2);
  assert.equal(sv.totalPvp, 26_000);
});

test("OPCIONAL o INCLUIDO EN EL PRECIO BASE (no asistencia) no se suman: solo la asistencia por día (4.000)", async () => {
  const det = await publicoDe({ servicios_adicionales: [tour(80), tour(81)], programa_servicios: [cfg(80, "opcional"), cfg(81, "incluido_en_precio_base")] });
  assert.equal(doble(det).pvpPublico, 1_004_000);
});

test("DOS tours obligatorios suman cada uno su venta por persona (13.000 + 13.000)", async () => {
  const det = await publicoDe({ servicios_adicionales: [tour(80), tour(81)], programa_servicios: [cfg(80, "obligatorio"), cfg(81, "obligatorio")] });
  assert.equal(doble(det).pvpPublico, 1_030_000);
  const sv = await cobrado(3);
  assert.equal(3 * 1_030_000 - 3 * 1_000_000, sv.totalPvp);
});

test("tour obligatorio con COBRO POR GRUPO: no hay importe único por persona → SIN tarifa numérica (estado no disponible, «Consultar»), nunca un precio parcial", async () => {
  const det = await publicoDe({ servicios_adicionales: [tour(80)], programa_servicios: [cfg(80, "obligatorio", "grupo")] });
  assert.equal(doble(det).pvpPublico, null);
  assert.equal(det.tarifaPublicaNoDisponible, true);
  assert.equal(doble(det).pvp, 1_000_000, "la base de cálculo no se toca");
  assert.equal(desdeDobleDetallePrograma(det), null);
  const res = await getProgramasResumen(createAdminClient() as never, true);
  assert.equal(res.programas[0].desde_pvp, null, "el listado dice «Consultar»");
  // y tampoco con asistencia obligatoria por persona al lado: un servicio sin importe único invalida el total completo
  const det2 = await publicoDe({ servicios_adicionales: [tour(80), asistencia(90)], programa_servicios: [cfg(80, "obligatorio", "grupo"), cfg(90, "obligatorio")] });
  assert.equal(doble(det2).pvpPublico, null);
  assert.equal(det2.tarifaPublicaNoDisponible, true);
});

test("tour obligatorio con RECARGO INDIVIDUAL, otra moneda, sin proveedor o sin tarifa: sin tarifa numérica", async () => {
  for (const over of [{ recargo_individual: 500 }, { moneda: "USD" }, { proveedor_id: null }]) {
    const det = await publicoDe({ servicios_adicionales: [tour(80, over)], programa_servicios: [cfg(80, "obligatorio")] });
    assert.equal(doble(det).pvpPublico, null, JSON.stringify(over));
  }
});

test("estructura CATEGORÍA: el tour obligatorio entra en la ficha y en el «Desde» (1.000.000 + 13.000 + 4.000 de asistencia por día de 4 días = 1.018.000)", async () => {
  usarBD({
    programas: [programa({ modo_precio: "categoria", noches: 3, dias: 4 })], programa_salidas: [], programa_ciudades: [],
    programa_categorias: [{ id: 20, programa_id: 7, orden: 0, nombre: "Estándar" }],
    programa_precios: [{ categoria_id: 20, acomodacion: "doble", neto: null, pvp_proveedor: 1_000_000, bajo_solicitud: false }],
    ...vigencias({ servicios_adicionales: [tour(80)], programa_servicios: [cfg(80, "obligatorio")] }),
  });
  const det = (await getProgramaDetalle(createAdminClient() as never, 7))!;
  const p = det.categorias[0].precios.find((x) => x.acomodacion === "doble")!;
  assert.equal(p.pvp, 1_000_000);
  assert.equal(p.pvpPublico, 1_018_000);
  const res = await getProgramasResumen(createAdminClient() as never, true);
  assert.equal(res.programas[0].desde_pvp, 1_018_000);
  usarBD({
    programas: [programa({ modo_precio: "categoria" })], programa_salidas: [], programa_ciudades: [],
    programa_categorias: [{ id: 20, programa_id: 7, orden: 0, nombre: "Estándar" }],
    programa_precios: [{ categoria_id: 20, acomodacion: "doble", neto: null, pvp_proveedor: 1_000_000, bajo_solicitud: false }],
    ...vigencias({ servicios_adicionales: [tour(80)], programa_servicios: [cfg(80, "obligatorio", "grupo")] }),
  });
  const det2 = (await getProgramaDetalle(createAdminClient() as never, 7))!;
  assert.equal(det2.categorias[0].precios.find((x) => x.acomodacion === "doble")!.pvpPublico, null);
  assert.equal(det2.tarifaPublicaNoDisponible, true);
});

// ── Estructura HOTEL + VIGENCIA (pura) ──
const PROG = { moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0, asistencia_medica_dia: 1000, modo_precio_matriz: "pvp_proveedor", dias: 4 };
const GENERAL = { nombre: "GENERAL", fecha_inicio: "2027-01-01", fecha_fin: "2027-12-31", precio_persona: 10_000, recargo_individual: 0 };
const catalogo = (id: number, over: Record<string, unknown> = {}) => ({ id, categoria: "tour_traslado", moneda: "COP", liquidacion: null as string | null, proveedorId: 6, ...over });
const clasificar = (configs: { servicioId: number; origen: string; modo: "persona" | "grupo" }[], cats: Record<string, unknown>[]) =>
  clasificarAsistenciaPublica({ configs, catalogo: new Map(cats.map((c) => [c.id as number, c as never])), tarifas: new Map(cats.map((c) => [c.id as number, { temporadas: [GENERAL] as never[], grupos: [] }])) });
const hotel = { id: 1, nombre: "Hotel", zona: null, tipoHabitacion: null, maxPaxHabitacion: 4, maxMenoresHabitacion: 2, proveedorId: null, minPax: null, maxPax: null, acomodaciones: [] } as never;
const base = [{ id: 1, hotelId: 1, desde: "2027-03-01", hasta: "2027-03-31", modalidad: "privado", bajoSolicitud: false, neto: { sencilla: null, doble: null, triple: null, multiple: null, nino: null }, pvp: { sencilla: null, doble: 1_000_000, triple: null, multiple: null, nino: 500_000 } }] as never;

test("estructura HOTEL + VIGENCIA: la tabla trae el tour obligatorio en `pvpPublico` (doble y niño), `pvp` intacto, y el «Desde»; por grupo → tabla sin importe", () => {
  const c = clasificar([{ servicioId: 80, origen: "obligatorio", modo: "persona" }], [catalogo(80)]);
  const t = construirTablaHotelPvp(PROG as never, hotel, base, [], { cfg: c, noches: 3 });
  assert.equal(t.base[0].pvp.doble, 1_000_000);
  assert.equal(t.base[0].pvpPublico?.doble, 1_000_000 + 5_000 + 13_000, "tour + asistencia por día (4 días: 4.000 / 0,8)");
  assert.equal(t.base[0].pvpPublico?.nino, 500_000 + 5_000 + 13_000, "el niño también paga los servicios obligatorios");
  assert.equal(desdeDobleHoteles([t]), 1_018_000);
  assert.equal(t.tarifaPublicaNoDisponible, undefined);
  const g = clasificar([{ servicioId: 80, origen: "obligatorio", modo: "grupo" }], [catalogo(80)]);
  const tg = construirTablaHotelPvp(PROG as never, hotel, base, [], { cfg: g, noches: 3 });
  assert.equal(tg.base[0].pvpPublico?.doble, null);
  assert.equal(tg.tarifaPublicaNoDisponible, true);
  assert.equal(desdeDobleHoteles([tg]), null);
  assert.equal(tg.asistenciaPorNocheAdicional, false, "sin tarifa publicable no se afirma que «la tarifa de la estancia incluye» la asistencia");
  assert.ok(!tg.serviciosObligatoriosPorNocheAdicional);
  const porNoche = clasificar([{ servicioId: 80, origen: "obligatorio", modo: "persona" }], [catalogo(80, { liquidacion: "noche" })]);
  const tn = construirTablaHotelPvp(PROG as never, hotel, base, [], { cfg: porNoche, noches: 3 });
  assert.equal(tn.serviciosObligatoriosPorNocheAdicional, true, "un servicio por noche avisa que cada noche adicional lo suma otra vez");
  assert.equal(t.serviciosObligatoriosPorNocheAdicional, undefined);
});

test("resolución pura: tour + asistencia obligatoria = suma de ambas; MK y fee una sola vez por servicio (fee 3 %); modalidad de neto = 0", () => {
  const c = clasificar([{ servicioId: 80, origen: "obligatorio", modo: "persona" }, { servicioId: 90, origen: "obligatorio", modo: "persona" }], [catalogo(80), catalogo(90, { categoria: "asistencia", proveedorId: 5 })]);
  const v = { desde: "2027-03-15", hasta: "2027-03-31", dias: 4, noches: 3 };
  assert.equal(ventaAsistenciaPublicaPersona(c, PROG, v, "2026-12-16"), 26_000, "13.000 (tour: 10.000/0,8) + 13.000 (10.000 de asistencia en este catálogo de prueba)");
  assert.equal(ventaAsistenciaPublicaPersona(c, { ...PROG, pct_fee_tarjeta: 0.03 }, v, "2026-12-16"), 26_000 + 0, "10.000 / 0,8 / 0,97 = 12.887 → 13.000 por servicio: el fee no cambia el redondeo aquí");
  assert.equal(ventaAsistenciaPublicaPersona(c, { ...PROG, modo_precio_matriz: "neto" }, v), 0);
  assert.equal(pvpPublicoConAsistencia(1_000_000, ventaAsistenciaPublicaPersona(c, PROG, v, "2026-12-16")), 1_026_000);
});
