// #461 (migración 365) — «Precio de venta del proveedor» en HOTEL + VIGENCIA: estancia incluida y NOCHES ADICIONALES. Pruebas PURAS del motor (`liquidarSeleccion` + `tarifasNocheConPvp`).
// Caso aprobado del dueño sobre la estancia incluida (2 adultos × 1.000.000 + niño 500.000; tarifa − 20 %; comisión 10 %; B2B 50 %) y su extensión a noches adicionales por persona y por habitación.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  liquidarSeleccion, baseComisionableProveedor, montoNoComisionablePrograma, salidaPrecioDesdeBase, tarifasNocheConPvp, resolverBaseHotel,
  type ProgramaPrecioCabecera,
} from "../lib/programas/precioReserva57.ts";
import { calcularComisionProgramaVigente } from "../lib/programas/comisionB2BPrograma.ts";
import { vacioPorAcom, type BaseHotelFila, type HotelEstancia, type NocheTarifaFila, type PorAcom } from "../lib/programas/estanciaHotel88.ts";

const porAcom = (o: Partial<PorAcom>): PorAcom => ({ ...vacioPorAcom(), ...o });
const prog = (over: Partial<ProgramaPrecioCabecera> = {}): ProgramaPrecioCabecera => ({
  moneda: "COP", pct_mk: 0.25, pct_fee_tarjeta: 0, asistencia_medica_dia: 5, dias: 4, proveedor_id: 9,
  modo_precio_matriz: "pvp_proveedor", regla_comisionable: false, regla_comisionable_modo: "pct", regla_comisionable_valor: 20, regla_comisionable_pct_comision: 10, ...over,
});
const hotel = (over: Partial<HotelEstancia> = {}): HotelEstancia => ({ id: 1, nombre: "Hotel Sintético", zona: null, tipoHabitacion: null, maxPaxHabitacion: 4, maxMenoresHabitacion: 2, proveedorId: null, ...over });
const base = (pvp: Partial<PorAcom> = { doble: 1_000_000, nino: 500_000 }, over: Partial<BaseHotelFila> = {}): BaseHotelFila =>
  ({ id: 1, hotelId: 1, desde: "2027-03-01", hasta: "2027-03-31", modalidad: "privado", bajoSolicitud: false, neto: vacioPorAcom(), pvp: porAcom(pvp), ...over });
const noche = (pvp: Partial<PorAcom>, unidad: "persona" | "habitacion" = "persona", desde = "2027-03-01", hasta = "2027-04-30", id = 1): NocheTarifaFila =>
  ({ id, hotelId: 1, desde, hasta, unidad, neto: vacioPorAcom(), pvp: porAcom(pvp) });

function reservar(o: { p?: ProgramaPrecioCabecera; h?: HotelEstancia; b?: BaseHotelFila; noches?: NocheTarifaFila[]; entrada?: string; extra?: number; habs?: Record<string, number>; ninos?: number; pct?: number | null }) {
  const p = o.p ?? prog(); const h = o.h ?? hotel(); const b = o.b ?? base();
  const liq = liquidarSeleccion({
    programa: p, fuente: { modo: "salida", salida: salidaPrecioDesdeBase(b) }, habitaciones: o.habs ?? { doble: 1 }, ninos: o.ninos ?? 1,
    estancia: { hotel: h, tarifasNoche: tarifasNocheConPvp(p, o.noches ?? [noche({ doble: 100_000, nino: 50_000 })], h.proveedorId), fechaEntrada: o.entrada ?? "2027-03-10", nochesIncluidas: 3, nochesAdicionales: o.extra ?? 0 },
  });
  if (!liq.ok) return { liq, error: liq.error } as const;
  const baseTotal = baseComisionableProveedor(liq);
  const pct = o.pct === undefined ? 10 : o.pct;
  const com = calcularComisionProgramaVigente({ base: baseTotal, pctProveedorPrograma: pct, pctParticipacionPrograma: 0.5, moneda: p.moneda, modoPrecio: "hotel" });
  return { liq, base: baseTotal, com, noCom: montoNoComisionablePrograma(liq), error: null } as const;
}
const ok = (r: ReturnType<typeof reservar>) => { assert.equal(r.error, null, String(r.error)); return r as Extract<ReturnType<typeof reservar>, { error: null }>; };

test("ESTANCIA INCLUIDA (sin noches adicionales) = caso aprobado: PVP 2.500.000 · no comisionable 500.000 · base 2.000.000 · obligación 2.300.000 · B2B 100.000 · NETO 2.400.000", () => {
  const r = ok(reservar({ extra: 0 }));
  assert.equal(r.liq.precioVenta, 2_500_000); assert.equal(r.noCom, 500_000); assert.equal(r.base, 2_000_000);
  assert.equal(r.liq.costoNeto, 2_300_000); assert.equal(r.com.importe, 100_000); assert.equal(r.liq.precioVenta - r.com.importe, 2_400_000);
});

test("2 NOCHES ADICIONALES por persona (2 adultos × 100.000 + niño 50.000 por noche): PVP 3.000.000 · base 2.400.000 · obligación 2.760.000 · B2B 120.000 · NETO 2.880.000", () => {
  const r = ok(reservar({ extra: 2 }));
  assert.equal(r.liq.precioVenta, 3_000_000);
  assert.equal(r.liq.estancia!.precioNoches, 500_000);
  assert.equal(r.base, 2_400_000); assert.equal(r.noCom, 600_000);
  assert.equal(r.liq.costoNeto, 2_760_000); assert.equal(r.liq.precioVenta - r.liq.costoNeto, 240_000, "comisión del proveedor");
  assert.equal(r.com.importe, 120_000); assert.equal(r.liq.precioVenta - r.com.importe, 2_880_000);
});

test("noches adicionales POR HABITACIÓN: el niño va incluido (sin precio ni base propios); el cobro y la base son los de la habitación", () => {
  const r = ok(reservar({ extra: 2, noches: [noche({ doble: 300_000, nino: 999 }, "habitacion")] }));
  assert.equal(r.liq.estancia!.precioNoches, 600_000, "2 noches × 1 habitación × 300.000 (el valor cargado para el niño se ignora)");
  const lineaNino = r.liq.estancia!.noches[0].lineas.find((l) => l.acomodacion === "nino")!;
  assert.deepEqual([lineaNino.pvpUnit, lineaNino.incluidoEnHabitacion], [0, true]);
  assert.equal(r.liq.estancia!.baseNoches, 480_000, "base = 80 % de 600.000");
  assert.equal(r.liq.costoNeto - 2_300_000, 600_000 - 0.1 * 480_000);
});

test("el precio de venta NO lleva markup ni asistencia dentro del precio del proveedor (sí el fee, como margen; ver feeProgramaPvpProveedor461.test.ts)", () => {
  const a = ok(reservar({ extra: 2 }));
  const b = ok(reservar({ extra: 2, p: prog({ pct_mk: 0.6, asistencia_medica_dia: 80 }) }));
  assert.equal(b.liq.precioVenta, a.liq.precioVenta, "el MK y la asistencia por día NO entran al precio base ni a las noches (la asistencia es una línea de servicio aparte)");
  assert.equal(b.liq.costoNeto, a.liq.costoNeto);
  assert.equal(b.liq.estancia!.costoAsistenciaNoches, 0, "sin costo de asistencia dentro del precio de las noches");
});

test("BORDES DE VIGENCIA: la entrada en el primer y el último día de la vigencia sirve; un día fuera se bloquea; cada noche usa la tarifa de SU fecha", () => {
  const b = base();
  assert.equal(resolverBaseHotel([b], "privado", "2027-03-01", "H").ok, true);
  assert.equal(resolverBaseHotel([b], "privado", "2027-03-31", "H").ok, true);
  const fuera = resolverBaseHotel([b], "privado", "2027-04-01", "H");
  assert.equal(fuera.ok, false);
  // 3 noches incluidas desde el 27/03: las adicionales son 30/03, 31/03 (vigencia A, 100.000) y 01/04 (vigencia B, 120.000).
  const noches = [noche({ doble: 100_000, nino: 50_000 }, "persona", "2027-03-01", "2027-03-31", 1), noche({ doble: 120_000, nino: 60_000 }, "persona", "2027-04-01", "2027-04-30", 2)];
  const r = ok(reservar({ extra: 3, entrada: "2027-03-27", noches }));
  assert.equal(r.liq.estancia!.precioNoches, 250_000 + 250_000 + 300_000);
  assert.deepEqual(r.liq.estancia!.noches.map((n) => n.pvpCentavos / 100), [250_000, 250_000, 300_000]);
});

test("tres reglas: tarifa completa, tarifa − %, tarifa − monto fijo (con noches adicionales el monto fijo NO se inventa por noche: sin base verificable)", () => {
  const ninguna = ok(reservar({ extra: 2, p: prog({ regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0 }) }));
  assert.equal(ninguna.base, 3_000_000); assert.equal(ninguna.noCom, 0);
  const fijoSinNoches = ok(reservar({ extra: 0, p: prog({ regla_comisionable_modo: "impuesto", regla_comisionable_valor: 100_000 }) }));
  assert.equal(fijoSinNoches.base, 2_200_000, "la estancia incluida sí: (1.000.000 − 100.000) × 2 + (500.000 − 100.000)");
  const fijoConNoches = ok(reservar({ extra: 2, p: prog({ regla_comisionable_modo: "impuesto", regla_comisionable_valor: 100_000 }) }));
  assert.equal(fijoConNoches.base, null, "no hay un monto fijo guardado por noche");
  assert.equal(fijoConNoches.com.bloqueado, true);
  assert.equal(fijoConNoches.com.motivoBloqueo, "sin_base");
});

test("noches de un hotel con OTRO proveedor: sin % de comisión guardado no hay base (B2B se bloquea) y el neto de esas noches es su precio completo", () => {
  const r = ok(reservar({ extra: 2, h: hotel({ proveedorId: 77 }) }));
  assert.equal(r.base, null);
  assert.equal(r.com.bloqueado, true);
  assert.equal(r.liq.estancia!.costoNetoNoches, 500_000, "sin comisión conocida el neto de la noche = su precio");
  // El mismo proveedor del programa, o sin proveedor propio, sí comisiona.
  assert.equal(ok(reservar({ extra: 2, h: hotel({ proveedorId: 9 }) })).base, 2_400_000);
});

test("0 % explícito: base calculada, comisión B2B 0, obligación = precio completo; sin evidencia (sin tarifa de noche / de menor) no se cotiza", () => {
  const cero = ok(reservar({ extra: 2, p: prog({ regla_comisionable_pct_comision: 0 }), pct: 0 }));
  assert.equal(cero.com.importe, 0); assert.equal(cero.liq.costoNeto, 3_000_000); assert.equal(cero.com.bloqueado, false);
  const sinNocheDoble = reservar({ extra: 1, noches: [noche({ sencilla: 90_000 })] });
  assert.match(String(sinNocheDoble.error), /no tiene tarifa de noche adicional para Doble/);
  const sinNinoPersona = reservar({ extra: 1, noches: [noche({ doble: 100_000 })] });
  assert.match(String(sinNinoPersona.error), /no tiene tarifa adicional de menor/);
  const sinBaseNino = reservar({ extra: 0, b: base({ doble: 1_000_000 }) });
  assert.equal(sinBaseNino.error !== null, true, "la estancia sin precio de niño no se cotiza con un niño");
});

test("USD con centavos: caso aprobado en dólares (2 × 1.000 + 500; noches 100/50)", () => {
  const r = ok(reservar({ extra: 2, p: prog({ moneda: "USD" }), b: base({ doble: 1_000, nino: 500 }), noches: [noche({ doble: 100, nino: 50 })] }));
  assert.equal(r.liq.precioVenta, 3_000); assert.equal(r.base, 2_400); assert.equal(r.com.importe, 120); assert.equal(r.liq.precioVenta - r.com.importe, 2_880);
});

test("REGRESIÓN: el hotel en modalidad NETO (default) no cambia — el precio de venta guardado no se mira y el PVP sale con markup/fee/asistencia como siempre", () => {
  const netoProg = prog({ modo_precio_matriz: "neto" });
  const b = base({ doble: 999, nino: 999 }, { neto: porAcom({ doble: 800_000, nino: 400_000 }) });
  const noches = [{ ...noche({ doble: 1 }), neto: porAcom({ doble: 100_000, nino: 50_000 }) }];
  const liq = liquidarSeleccion({ programa: netoProg, fuente: { modo: "salida", salida: salidaPrecioDesdeBase(b) }, habitaciones: { doble: 1 }, ninos: 1, estancia: { hotel: hotel(), tarifasNoche: tarifasNocheConPvp(netoProg, noches, null), fechaEntrada: "2027-03-10", nochesIncluidas: 3, nochesAdicionales: 1 } });
  assert.ok(liq.ok);
  assert.ok(liq.precioVenta > 1_200_000 * 2, "con markup: más que el neto");
  assert.equal(baseComisionableProveedor(liq), null, "sin tarifa de proveedor en hotel/neto no hay base (comportamiento de siempre)");
  assert.equal(liq.costoNetoBase, 800_000 * 2 + 400_000);
});
