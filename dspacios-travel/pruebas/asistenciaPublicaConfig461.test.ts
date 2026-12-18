// #461 (ronda 16b) — la tarifa PÚBLICA suma por asistencia exactamente lo que la reserva cobra según la configuración guardada, y FALLA CERRADO cuando no la puede leer.
//   · asistencia INCLUIDA en el precio base → no se suma nada (la reserva tampoco).
//   · asistencia ADICIONAL OBLIGATORIA → la reserva NO suma la asistencia por día: suma ESE servicio (MK y fee una sola vez, redondeo por persona); la tarifa pública suma lo mismo (antes: nada, «cubierta»).
//   · configuración ilegible, incompleta o ambigua → SIN tarifa numérica (`pvpPublico` null + `tarifaPublicaNoDisponible`), sin error crudo, y se recupera sola cuando la lectura vuelve.
// Contra la BD en memoria del arnés (la misma lectura que hace el servidor con la clave de servicio).
import "./support/fechaNegocioArnes.ts";
import { usarBD } from "./support/fechaNegocioArnes.ts";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";
const { getProgramaDetalle, getProgramasResumen } = await import("../lib/programas.ts");
const { cargarConfigAsistenciaPublica } = await import("../lib/programas/asistenciaCubierta461.ts");
const { cargarServiciosPrograma } = await import("../lib/programas/serviciosAdicionalesDatos461.ts");
const { clasificarAsistenciaPublica, ventaAsistenciaPublicaPersona } = await import("../lib/programas/asistenciaPublica461.ts");
const { liquidarServiciosPrograma } = await import("../lib/programas/serviciosAdicionales461.ts");
const { desdeDobleDetallePrograma } = await import("../lib/tarifario/desdeDoble.ts");
const { createAdminClient } = await import("@/lib/supabase/admin");

type Fila = Record<string, unknown>;
const programa = (over: Fila = {}): Fila => ({
  id: 7, nombre: "Programa asistencia", subtitulo: null, moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0, asistencia_medica_dia: 1000, modo_precio: "salida", modo_precio_matriz: "pvp_proveedor",
  dias: 4, noches: 3, proveedor_id: 9, proveedor_asistencia_id: 5, publicado: true, activo: true, destino_fijo_id: 1, vigencia_desde: "2027-01-01", vigencia_hasta: "2027-12-31",
  regla_comisionable: false, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0, regla_comisionable_pct_comision: 10,
  regla_comisionable_impuesto_por_acomodacion: false, proveedores: { nombre: "Operador" }, programa_destinos_fijos: { id: 1, nombre: "Destino", es_provisional: false }, ...over,
});
const salida = (): Fila => ({
  id: 70, programa_id: 7, orden: 0, etiqueta: "Marzo", fecha_desde: "2027-03-15", fecha_hasta: "2027-03-31", noches: 3, columna: null, bajo_solicitud: false,
  pvp_proveedor_doble: 1_000_000, pvp_proveedor_nino: 500_000, neto_doble: null, neto_nino: null,
});
const servicio = (id: number, over: Fila = {}): Fila => ({ id, nombre: `Servicio ${id}`, categoria: "asistencia", moneda: "COP", liquidacion: null, proveedor_id: 5, precio_persona: 4400, precio_infante: null, recargo_individual: null, ...over });
const fila = (servicioId: number, origen: string, modo = "persona"): Fila => ({ programa_id: 7, servicio_id: servicioId, origen, modo, orden: servicioId });
const semilla = (extra: Record<string, Fila[]> = {}) => ({ programas: [programa()], programa_salidas: [salida()], programa_categorias: [], programa_precios: [], programa_ciudades: [], ...extra });
const doble = (det: NonNullable<Awaited<ReturnType<typeof getProgramaDetalle>>>) => det.salidas[0].precios.find((p) => p.acomodacion === "doble")!;

/** Hace que cualquier lectura de `tabla` falle con un error técnico (lo que haría Supabase caído / sin permiso). */
function fallarLectura(tabla: string) {
  const g = globalThis as unknown as { __arnesFechas: { sb: { from: (t: string) => unknown } } };
  const real = g.__arnesFechas.sb;
  const falla: Record<string, unknown> = {};
  Object.assign(falla, { eq: () => falla, in: () => falla, order: () => falla, maybeSingle: () => falla, single: () => falla, then: (res: (v: unknown) => unknown) => res({ data: null, error: { message: "fallo inyectado: relation secreta_interna", code: "XX000" } }) });
  g.__arnesFechas.sb = new Proxy(real, { get(t, p, r) { if (p === "from") return (n: string) => (n === tabla ? { select: () => falla } : t.from(n)); return Reflect.get(t, p, r); } }) as never;
  return () => { g.__arnesFechas.sb = real as never; };
}
beforeEach(() => undefined);

test("asistencia OBLIGATORIA: la tarifa pública suma la venta de ESE servicio (no «cubierta» sin importe) y reconcilia con la cotización para 1…7 personas", async () => {
  usarBD(semilla({ servicios_adicionales: [servicio(90)], programa_servicios: [fila(90, "obligatorio")] }));
  const det = (await getProgramaDetalle(createAdminClient() as never, 7))!;
  // 4.400 / 0,8 = 5.500 → al millar hacia arriba = 6.000 por persona (la asistencia por día habría sumado 5.000: NO se suma)
  assert.equal(doble(det).pvp, 1_000_000);
  assert.equal(doble(det).pvpPublico, 1_006_000);
  assert.equal(det.tarifaPublicaNoDisponible, undefined);
  const lectura = await cargarServiciosPrograma(createAdminClient() as never, 7);
  assert.ok(lectura.ok);
  for (let pax = 1; pax <= 7; pax++) {
    const sv = liquidarServiciosPrograma({
      programa: { moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0, modo_precio_matriz: "pvp_proveedor", asistencia_medica_dia: 1000 }, configs: lectura.datos.configs, seleccion: [], catalogo: lectura.datos.catalogo, tarifas: lectura.datos.tarifas,
      fechaViaje: new Date("2027-03-15T00:00:00"), fechaIdaIso: "2027-03-15", nochesViaje: 3, paxConSilla: pax, infantes: 0, asistenciaDiaria: { pax, dias: 4, proveedorId: 5 },
    });
    assert.ok(sv.ok);
    assert.equal(sv.asistenciaDiaria, "otra_asistencia", "la reserva NO suma la asistencia por día");
    assert.equal(sv.totalPvp, pax * 6_000, `${pax} persona(s): la línea del servicio = ${pax} × la venta por persona`);
    assert.equal(pax * (doble(det).pvpPublico as number) - pax * 1_000_000, sv.totalPvp, "tarifa pública × personas − base = lo que cobra la cotización por la asistencia");
  }
});

test("asistencia INCLUIDA en el precio base: la tarifa pública no suma nada (y la cotización tampoco)", async () => {
  usarBD(semilla({ servicios_adicionales: [servicio(91)], programa_servicios: [fila(91, "incluido_en_precio_base")] }));
  const det = (await getProgramaDetalle(createAdminClient() as never, 7))!;
  assert.equal(doble(det).pvpPublico, 1_000_000);
  const lectura = await cargarServiciosPrograma(createAdminClient() as never, 7);
  assert.ok(lectura.ok);
  const sv = liquidarServiciosPrograma({
    programa: { moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0, modo_precio_matriz: "pvp_proveedor", asistencia_medica_dia: 1000 }, configs: lectura.datos.configs, seleccion: [], catalogo: lectura.datos.catalogo, tarifas: lectura.datos.tarifas,
    fechaViaje: new Date("2027-03-15T00:00:00"), nochesViaje: 3, paxConSilla: 2, infantes: 0, asistenciaDiaria: { pax: 2, dias: 4, proveedorId: 5 },
  });
  assert.ok(sv.ok && sv.asistenciaDiaria === "incluida_en_base" && sv.totalPvp === 0);
});

test("sin servicios configurados: se suma la asistencia por día de la salida (3 noches → 4.000); un servicio OPCIONAL no se anticipa", async () => {
  usarBD(semilla({ servicios_adicionales: [servicio(92)], programa_servicios: [fila(92, "opcional")] }));
  const det = (await getProgramaDetalle(createAdminClient() as never, 7))!;
  assert.equal(doble(det).pvpPublico, 1_004_000);
});

test("FALLA CERRADO — lectura de la configuración caída: sin tarifa numérica, sin «desde», sin error crudo; al volver la lectura se recupera sola", async () => {
  usarBD(semilla({ servicios_adicionales: [servicio(90)], programa_servicios: [fila(90, "obligatorio")] }));
  const restaurar = fallarLectura("programa_servicios");
  const det = (await getProgramaDetalle(createAdminClient() as never, 7))!;
  assert.equal(doble(det).pvpPublico, null, "nada de pvp + 5.000 adivinado ni del pvp sin asistencia");
  assert.equal(det.tarifaPublicaNoDisponible, true);
  assert.equal(doble(det).pvp, 1_000_000, "pvp (base de cálculo) no cambia: la reserva decide por su cuenta y también falla cerrado");
  assert.equal(desdeDobleDetallePrograma(det), null, "el «Desde» tampoco se publica");
  assert.doesNotMatch(JSON.stringify(det), /secreta_interna|XX000|fallo inyectado/, "ningún texto del error técnico llega a la ficha");
  const res = await getProgramasResumen(createAdminClient() as never, true);
  assert.equal(res.programas[0].desde_pvp, null, "el listado dice «Consultar»");
  assert.doesNotMatch(JSON.stringify(res), /secreta_interna|XX000|fallo inyectado/);
  restaurar();
  const det2 = (await getProgramaDetalle(createAdminClient() as never, 7))!;
  assert.equal(doble(det2).pvpPublico, 1_006_000, "RECUPERACIÓN: sin recargar nada, vuelve la tarifa completa");
  assert.equal(det2.tarifaPublicaNoDisponible, undefined);
  assert.equal((await getProgramasResumen(createAdminClient() as never, true)).programas[0].desde_pvp, 1_006_000);
});

test("FALLA CERRADO — fila de catálogo ausente (lectura incompleta) o servicio sin catálogo: no se asume «sin asistencia»", async () => {
  usarBD(semilla({ servicios_adicionales: [], programa_servicios: [fila(90, "obligatorio")] }));
  const r = await cargarConfigAsistenciaPublica([7]);
  assert.equal(r.porPrograma.get(7)?.tipo, "no_disponible");
  assert.equal(r.hayNoDisponibles, true);
  const det = (await getProgramaDetalle(createAdminClient() as never, 7))!;
  assert.equal(doble(det).pvpPublico, null);
  assert.equal(det.tarifaPublicaNoDisponible, true);
});

test("FALLA CERRADO — catálogo de servicios caído o origen desconocido: sin tarifa numérica", async () => {
  usarBD(semilla({ servicios_adicionales: [servicio(90)], programa_servicios: [fila(90, "obligatorio")] }));
  const restaurar = fallarLectura("servicios_adicionales");
  assert.equal((await cargarConfigAsistenciaPublica([7])).porPrograma.get(7)?.tipo, "no_disponible");
  restaurar();
  usarBD(semilla({ servicios_adicionales: [servicio(90)], programa_servicios: [fila(90, "regalo")] }));
  assert.equal((await cargarConfigAsistenciaPublica([7])).porPrograma.get(7)?.tipo, "no_disponible", "origen desconocido = configuración inválida");
});

// ── Resolución pura ──
const PROG = { moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0, asistencia_medica_dia: 1000, modo_precio_matriz: "pvp_proveedor" };
const VENT = { desde: "2027-03-15", hasta: "2027-03-31", dias: 4, noches: 3 };
const cat = (id: number, over: Record<string, unknown> = {}) => ({ id, categoria: "asistencia", moneda: "COP", liquidacion: null as string | null, proveedorId: 5, ...over });
const tarifas = (temporadas: Record<string, unknown>[]) => ({ temporadas: temporadas as never[], grupos: [] });
const GENERAL = { nombre: "GENERAL", fecha_inicio: "2027-01-01", fecha_fin: "2027-12-31", precio_persona: 4400, recargo_individual: 0 };
const obligatoria = (c: Record<string, unknown> = {}, t = tarifas([GENERAL]), modo: "persona" | "grupo" = "persona") =>
  clasificarAsistenciaPublica({ configs: [{ servicioId: 1, origen: "obligatorio", modo }], catalogo: new Map([[1, cat(1, c) as never]]), tarifas: new Map([[1, t]]) });

test("resolución: servicio por persona con una sola vigencia → venta por persona; MK y fee UNA vez (fee 3 %: 4.400 / 0,8 / 0,97 = 5.670 → 6.000)", () => {
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria(), PROG, VENT, "2026-12-16"), 6_000);
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria(), { ...PROG, pct_fee_tarjeta: 0.03 }, VENT, "2026-12-16"), 6_000);
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria(), { ...PROG, pct_fee_tarjeta: 0.2 }, VENT, "2026-12-16"), 7_000, "fee 20 %: 5.500 / 0,8 = 6.875 → 7.000");
});

test("resolución: liquidación por noche usa las noches de la oferta (3 × 4.400 / 0,8 = 16.500 → 17.000)", () => {
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria({ liquidacion: "noche" }), PROG, VENT, "2026-12-16"), 17_000);
});

test("resolución: precio NO único → sin importe (cobro por grupo, recargo individual, vigencias con precios distintos en la ventana, moneda distinta, sin proveedor, solo carrito, dos obligatorias, incluida + obligatoria)", () => {
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria({}, tarifas([GENERAL]), "grupo"), PROG, VENT, "2026-12-16"), null, "por grupo depende de cuántos viajan");
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria({}, tarifas([{ ...GENERAL, recargo_individual: 500 }])), PROG, VENT, "2026-12-16"), null, "el recargo individual hace que el precio dependa del número de pasajeros");
  const dos = tarifas([{ ...GENERAL, nombre: "A", fecha_fin: "2027-03-20" }, { ...GENERAL, nombre: "B", fecha_inicio: "2027-03-21", precio_persona: 6000 }]);
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria({}, dos), PROG, VENT, "2026-12-16"), null, "la tarifa cambia dentro de la ventana de la salida");
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria({}, dos), PROG, { ...VENT, desde: "2027-03-15", hasta: "2027-03-18" }, "2026-12-16"), 6_000, "dentro de una sola vigencia sí es único");
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria({ moneda: "USD" }), PROG, VENT, "2026-12-16"), null);
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria({ proveedorId: null }), PROG, VENT, "2026-12-16"), null);
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria({ soloCarrito: true }), PROG, VENT, "2026-12-16"), null);
  assert.equal(ventaAsistenciaPublicaPersona(obligatoria({}, tarifas([])), PROG, VENT, "2026-12-16"), null, "sin vigencia no hay precio");
  const configs = [{ servicioId: 1, origen: "obligatorio", modo: "persona" as const }, { servicioId: 2, origen: "obligatorio", modo: "persona" as const }];
  const catalogo = new Map([[1, cat(1) as never], [2, cat(2) as never]]), t = new Map([[1, tarifas([GENERAL])], [2, tarifas([GENERAL])]]);
  assert.equal(clasificarAsistenciaPublica({ configs, catalogo, tarifas: t }).tipo, "no_disponible", "dos asistencias obligatorias: la reserva lo rechaza");
  assert.equal(clasificarAsistenciaPublica({ configs: [{ servicioId: 1, origen: "incluido_en_precio_base", modo: "persona" }, configs[1]], catalogo, tarifas: t }).tipo, "no_disponible", "incluida y obligatoria a la vez: la reserva lo rechaza");
});

test("resolución: la modalidad de neto no suma nada (la asistencia ya va dentro del precio), con cualquier configuración o sin ella", () => {
  assert.equal(ventaAsistenciaPublicaPersona({ tipo: "no_disponible" }, { ...PROG, modo_precio_matriz: "neto" }, VENT), 0);
});
