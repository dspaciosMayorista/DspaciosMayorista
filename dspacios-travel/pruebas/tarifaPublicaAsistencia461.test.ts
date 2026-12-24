// #461 (ronda 16) — la asistencia médica POR DÍA configurada en General es parte de la tarifa PÚBLICA (modalidad «Precio de venta del proveedor»): listados, «Desde», fichas, PDF y vistas del aliado.
// Una sola fórmula (`ventaAsistenciaDiariaPersona`: costo por persona × días, MK y fee del programa, UNA vez por persona, redondeo del programa): la línea de la reserva = esa venta × personas que pagan, así
// que «tarifa pública × personas» = importe cobrado. Pruebas PURAS contra las mismas funciones que usa la reserva.
import { test } from "node:test";
import assert from "node:assert/strict";
import { precioUnitarioCategoria, liquidarSeleccion, pvpPublicoConAsistencia, construirTablaHotelPvp, desdeDobleHoteles, type ProgramaPrecioCabecera } from "../lib/programas/precioReserva57.ts";
import { liquidarServiciosPrograma, lineaAsistenciaDiaria, ventaAsistenciaDiariaPersona } from "../lib/programas/serviciosAdicionales461.ts";
import { desdeDobleDetallePrograma } from "../lib/tarifario/desdeDoble.ts";
import { ventaAsistenciaPublicaPersona, type ConfigAsistenciaPublica } from "../lib/programas/asistenciaPublica461.ts";

/** Tarifa pública de una oferta (misma composición que usan listados, fichas y PDF): pvp + lo que la reserva suma por asistencia según la configuración. */
const SIN: ConfigAsistenciaPublica = { tipo: "sin_configuracion" };
const publico = (prog: ProgramaPrecioCabecera, pvp: number | null, dias: number | null, cfg: ConfigAsistenciaPublica = SIN) =>
  pvpPublicoConAsistencia(pvp, ventaAsistenciaPublicaPersona(cfg, prog, { desde: null, hasta: null, dias, noches: null }));

const programa = (over: Partial<ProgramaPrecioCabecera> = {}): ProgramaPrecioCabecera => ({
  moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0, asistencia_medica_dia: 1000, dias: 4, modo_precio_matriz: "pvp_proveedor",
  regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0, regla_comisionable_pct_comision: 10, proveedor_asistencia_id: 1, ...over,
});
const fila = (pvp: number) => ({ acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: pvp });
const reserva = (prog: ProgramaPrecioCabecera, pvp: number, adultos: number, ninos = 0, pvpNino = 0) => {
  const filas = [fila(pvp), ...(ninos ? [{ acomodacion: "nino", neto: null, bajo_solicitud: false, pvp_proveedor: pvpNino }] : [])];
  const liq = liquidarSeleccion({ programa: prog, fuente: { modo: "categoria", precios: filas }, habitaciones: { doble: adultos / 2 }, ninos });
  assert.ok(liq.ok);
  const sv = liquidarServiciosPrograma({
    programa: prog, configs: [], seleccion: [], catalogo: new Map(), tarifas: new Map(), fechaViaje: new Date("2027-03-15T00:00:00"), nochesViaje: 3,
    paxConSilla: adultos + ninos, infantes: 0, asistenciaDiaria: { pax: adultos + ninos, dias: prog.dias, proveedorId: 1 },
  });
  assert.ok(sv.ok);
  return { total: Math.round((liq.precioVenta + sv.totalPvp) * 100) / 100, base: liq.precioVenta, asistencia: sv.totalPvp };
};

test("CASO DEL DUEÑO (B2C, COP): 2 adultos → 2.010.000 en la reserva y 1.005.000 por adulto en la tarifa pública (antes: 1.000.000)", () => {
  const prog = programa();
  const u = precioUnitarioCategoria(prog, fila(1_000_000))!;
  assert.equal(u.pvp, 1_000_000, "`pvp` (tarifa del programa, base de la reserva) NO cambia");
  assert.equal(publico(prog, u.pvp, prog.dias), 1_005_000);
  const r = reserva(prog, 1_000_000, 2);
  assert.deepEqual([r.base, r.asistencia, r.total], [2_000_000, 10_000, 2_010_000]);
  assert.equal(r.total, 2 * (publico(prog, u.pvp, prog.dias) as number), "tarifa pública × adultos = total cobrado");
});

test("la tarifa pública multiplicada por las personas que pagan es EXACTAMENTE lo cobrado, con 1…7 personas, COP/USD, fee 0 y con fee, adultos y niños", () => {
  for (const moneda of ["COP", "USD"]) for (const fee of [0, 0.03, 0.05]) for (const dias of [3, 4, 7]) {
    const prog = programa({ moneda, pct_fee_tarjeta: fee, dias, asistencia_medica_dia: moneda === "USD" ? 2 : 1000 });
    const precio = moneda === "USD" ? 200 : 1_000_000, precioNino = moneda === "USD" ? 100 : 500_000;
    const persona = ventaAsistenciaDiariaPersona(prog, dias);
    assert.ok(persona > 0);
    for (let adultos = 2; adultos <= 6; adultos += 2) for (let ninos = 0; ninos <= 2; ninos++) {
      const r = reserva(prog, precio, adultos, ninos, precioNino);
      const tarifaPublica = adultos * (publico(prog, precioUnitarioCategoria(prog, fila(precio))!.pvp, dias) as number)
        + ninos * (publico(prog, precioUnitarioCategoria(prog, { acomodacion: "nino", neto: null, bajo_solicitud: false, pvp_proveedor: precioNino })!.pvp, dias) as number);
      assert.equal(Math.round(tarifaPublica * 100), Math.round(r.total * 100), `${moneda} fee ${fee} ${dias} días ${adultos}A+${ninos}N`);
    }
  }
});

test("la línea de la asistencia es (venta de UNA persona) × personas: sin ruido del redondeo del total (antes 3 personas: 116.000 en vez de 3 × 39.000 = 117.000)", () => {
  const prog = programa({ pct_fee_tarjeta: 0.03, asistencia_medica_dia: 10_000, dias: 3 });
  const persona = ventaAsistenciaDiariaPersona(prog, 3);
  assert.equal(persona, 39_000, "30.000 / 0,8 / 0,97 = 38.659 → 39.000 (al millar, hacia arriba)");
  for (const n of [1, 2, 3, 4, 5]) {
    const l = lineaAsistenciaDiaria({ programa: prog, pax: n, dias: 3, proveedorId: 1 });
    assert.ok(l.ok && l.linea);
    assert.equal(l.linea!.pvp, n * 39_000);
    assert.equal(l.linea!.costo, n * 30_000, "el costo con el proveedor sigue siendo exacto (sin fee ni MK)");
  }
});

test("sin doble cobro: la asistencia ya cubierta por la configuración de servicios (incluida en el precio base / obligatoria) NO se suma a la tarifa pública", () => {
  const prog = programa();
  assert.equal(publico(prog, 1_000_000, 4, { tipo: "incluida" }), 1_000_000);
});

test("modalidad de NETO histórica: la asistencia ya va dentro del precio → la tarifa pública no la vuelve a sumar", () => {
  const prog = programa({ modo_precio_matriz: "neto" });
  assert.equal(ventaAsistenciaDiariaPersona(prog, 4), 0);
  assert.equal(publico(prog, 1_250_000, 4), 1_250_000);
});

test("sin asistencia configurada, sin días o sin precio: nada que sumar (null se conserva: «A solicitud»/«—» no se inventa)", () => {
  assert.equal(publico(programa({ asistencia_medica_dia: 0 }), 1_000_000, 4), 1_000_000);
  assert.equal(publico(programa(), 1_000_000, null), 1_000_000);
  assert.equal(publico(programa(), null, 4), null);
});

test("duración aplicable: SALIDA usa las noches de la salida (si vienen) y categoría/hotel los días del programa; la tarifa pública y la reserva coinciden", () => {
  const prog = programa({ dias: 4 });
  assert.equal(publico(prog, 1_000_000, 3), 1_000_000 + ventaAsistenciaDiariaPersona(prog, 3));
  assert.equal(ventaAsistenciaDiariaPersona(prog, 3), 4000, "3.000 / 0,8 = 3.750 → 4.000");
  assert.equal(ventaAsistenciaDiariaPersona(prog, 4), 5000);
});

test("«Desde» y ficha: la DOBLE más baja se calcula sobre la tarifa PÚBLICA (con asistencia) y no sobre `pvp`", () => {
  const det = {
    categorias: [{ precios: [{ acomodacion: "doble", pvp: 1_000_000, pvpPublico: 1_005_000 }, { acomodacion: "sencilla", pvp: 900_000, pvpPublico: 905_000 }] }],
    salidas: [{ precios: [{ acomodacion: "doble", pvp: 1_100_000, pvpPublico: 1_105_000 }] }],
  };
  assert.equal(desdeDobleDetallePrograma(det), 1_005_000);
  // Sin `pvpPublico` (modalidad de neto, histórico): el comportamiento de siempre.
  assert.equal(desdeDobleDetallePrograma({ categorias: [{ precios: [{ acomodacion: "doble", pvp: 750_000 }] }], salidas: [] }), 750_000);
});

test("HOTEL + VIGENCIA: la tabla trae `pvpPublico` (estancia incluida + asistencia por día), `pvp` intacto, y avisa que cada noche adicional suma un día de asistencia", () => {
  const hotel = { id: 1, nombre: "Hotel", zona: null, tipoHabitacion: null, maxPaxHabitacion: 4, maxMenoresHabitacion: 2, proveedorId: null, minPax: null, maxPax: null, acomodaciones: [] } as never;
  const base = [{ id: 1, hotelId: 1, desde: "2027-03-01", hasta: "2027-03-31", modalidad: "privado", bajoSolicitud: false, neto: { sencilla: null, doble: null, triple: null, multiple: null, nino: null }, pvp: { sencilla: null, doble: 1_000_000, triple: null, multiple: null, nino: 500_000 } }] as never;
  const prog = programa({ dias: 3 });
  const t = construirTablaHotelPvp(prog, hotel, base, []);
  assert.equal(t.base[0].pvp.doble, 1_000_000, "la tarifa del programa sin asistencia queda para el cálculo");
  assert.equal(t.base[0].pvpPublico?.doble, 1_000_000 + ventaAsistenciaDiariaPersona(prog, 3));
  assert.equal(t.base[0].pvpPublico?.nino, 500_000 + ventaAsistenciaDiariaPersona(prog, 3), "el niño también paga la asistencia");
  assert.equal(t.asistenciaPorNocheAdicional, true);
  assert.equal(desdeDobleHoteles([t]), 1_000_000 + ventaAsistenciaDiariaPersona(prog, 3));
  const cubierta = construirTablaHotelPvp(prog, hotel, base, [], { cfg: { tipo: "incluida" }, noches: null });
  assert.equal(cubierta.base[0].pvpPublico?.doble, 1_000_000);
  assert.equal(cubierta.asistenciaPorNocheAdicional, false);
});
