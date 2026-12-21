// #461 — FEE BANCARIO y ASISTENCIA POR DÍA en «Precio de venta del proveedor» (reglas confirmadas por el dueño; sustituye a las pruebas que exigían ignorar el fee).
//   · el fee es MARGEN sobre lo que paga el cliente por el precio del proveedor: USD 200 con fee 5 % → 200 / 0,95 = 210,526… → 211 (redondeo del programa: USD al dólar hacia arriba);
//   · la base comisionable, la comisión del proveedor y la obligación neta salen de la tarifa ORIGINAL (200), nunca del precio con fee;
//   · la asistencia por día (General) es una línea de servicio: costo = valor × días × personas que pagan; venta = costo / (1 − MK) / (1 − fee) UNA sola vez; su propia obligación y su ganancia para el aliado;
//   · cobertura = personas y días (+1 por noche adicional), nunca la unidad de cobro del hotel; sin doble cobro con una asistencia incluida o adicional; la modalidad de neto no cambia.
// Todos los importes esperados se calcularon A MANO (en los comentarios), no con el código bajo prueba.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  precioUnitarioSalida, liquidarSeleccion, baseComisionableProveedor, coberturaDiariaAsistencia, salidaPrecioDesdeBase, tarifasNocheConPvp,
  type ProgramaPrecioCabecera, type SalidaPrecio,
} from "../lib/programas/precioReserva57.ts";
import { liquidarServiciosPrograma, lineaAsistenciaDiaria, type ServicioCatalogo, type ConfigServicioPrograma } from "../lib/programas/serviciosAdicionales461.ts";
import { cxpDeServicios, costosDeServicios } from "../lib/programas/obligacionesServicios461.ts";
import { desgloseConciliado } from "../lib/programas/desgloseConciliado461.ts";
import { vacioPorAcom, type BaseHotelFila, type HotelEstancia, type NocheTarifaFila, type PorAcom } from "../lib/programas/estanciaHotel88.ts";
import { conParticipacionServicios } from "../lib/programas/comisionB2BPrograma.ts";

const prog = (over: Partial<ProgramaPrecioCabecera> = {}): ProgramaPrecioCabecera => ({
  moneda: "USD", pct_mk: 0.2, pct_fee_tarjeta: 0.05, asistencia_medica_dia: 0, dias: 3, proveedor_id: 9, proveedor_asistencia_id: 77,
  modo_precio_matriz: "pvp_proveedor", regla_comisionable: false, regla_comisionable_modo: "pct", regla_comisionable_valor: 20, regla_comisionable_pct_comision: 10, ...over,
});
const salida = (over: Partial<SalidaPrecio> = {}): SalidaPrecio => ({ noches: 3, bajo_solicitud: false, pvp_proveedor_doble: 200, pvp_proveedor_nino: 100, ...over });
const sale = (p: ProgramaPrecioCabecera, habs: Record<string, number>, ninos = 0, infantes = 0, s = salida()) => {
  const liq = liquidarSeleccion({ programa: p, fuente: { modo: "salida", salida: s }, habitaciones: habs, ninos, infantes });
  assert.ok(liq.ok, liq.ok ? "" : liq.error);
  return liq;
};

// ── 1) BASE SOLA: el fee se aplica como margen al precio del proveedor ───────────────────────────────────────────────────────────────────────────────────────────
test("USD 200 con fee 5 %: 200 / 0,95 = 210,526… → 211 por persona; la base, la comisión y la obligación salen de 200", () => {
  const u = precioUnitarioSalida(prog(), salida(), "doble")!;
  assert.equal(u.pvp, 211, "210,526… redondeado hacia arriba al dólar");
  assert.equal(u.tarifaProveedor, 200);
  // regla «tarifa − 20 %»: base 160 → comisión del proveedor 10 % = 16 → neto a pagar 184 (de la tarifa 200, NO de 211)
  assert.equal(u.baseComisionable, 160);
  assert.equal(u.neto, 184);
  const liq = sale(prog(), { doble: 1 });
  assert.equal(liq.precioVenta, 422, "2 adultos × 211");
  assert.equal(liq.tarifaProveedorBase, 400);
  assert.equal(liq.costoNeto, 368, "2 × 184: la obligación con el proveedor no cambia con el fee");
  assert.equal(baseComisionableProveedor(liq), 320, "2 × 160");
});

test("fee 0 %: el precio es el del proveedor, igual que antes", () => {
  const u = precioUnitarioSalida(prog({ pct_fee_tarjeta: 0 }), salida(), "doble")!;
  assert.deepEqual([u.pvp, u.neto, u.baseComisionable], [200, 184, 160]);
});

test("COP con fee 3 %: 1.000.000 / 0,97 = 1.030.927,8 → 1.031.000 (al millar hacia arriba); neto y base de la tarifa original", () => {
  const u = precioUnitarioSalida(prog({ moneda: "COP", pct_fee_tarjeta: 0.03 }), salida({ pvp_proveedor_doble: 1_000_000 }), "doble")!;
  assert.deepEqual([u.pvp, u.neto, u.baseComisionable], [1_031_000, 920_000, 800_000]);
});

test("el MK del programa NO se aplica al componente base (solo fee): con MK 60 % el precio es el mismo", () => {
  assert.equal(precioUnitarioSalida(prog({ pct_mk: 0.6 }), salida(), "doble")!.pvp, 211);
});

// ── 2) ASISTENCIA POR DÍA: cobertura = personas y días ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const P3 = prog({ pct_fee_tarjeta: 0.03, asistencia_medica_dia: 2 }); // dueño: USD 2 por persona y día, MK 20 %, fee 3 %
test("caso del dueño: 3 días × 2 personas × USD 2 = costo 12 → 12 / 0,8 / 0,97 = 15,46 → venta 16; ganancia 16 − 12 − 0,48 = 3,52", () => {
  const liq = sale(P3, { doble: 1 });
  assert.deepEqual([liq.diasAsistencia, liq.paxCubiertos], [3, 2]);
  const cob = coberturaDiariaAsistencia(liq);
  const r = lineaAsistenciaDiaria({ programa: P3, pax: cob.pax, dias: cob.dias, proveedorId: 77 });
  assert.ok(r.ok && r.linea);
  const l = r.linea!;
  assert.deepEqual([l.costo, l.pvp, l.feeBancario, l.ganancia], [12, 16, 0.48, 3.52]);
  assert.deepEqual([l.categoria, l.tipoCxp, l.proveedorId, l.servicioId], ["asistencia", "asistencia", 77, null]);
  // precio base con fee 3 %: 200 / 0,97 = 206,19 → 207 por persona; total = 2 × 207 + 16 = 430
  assert.equal(liq.precioVenta + l.pvp, 430);
});

test("noches adicionales: un día más por noche → costo 16 y 20 (con 1 y 2 noches); el hotel por persona o por habitación no cambia el costo", () => {
  const hotel: HotelEstancia = { id: 1, nombre: "H", zona: null, tipoHabitacion: null, maxPaxHabitacion: 4, maxMenoresHabitacion: 2, proveedorId: null };
  const base: BaseHotelFila = { id: 1, hotelId: 1, desde: "2027-03-01", hasta: "2027-03-31", modalidad: "privado", bajoSolicitud: false, neto: vacioPorAcom(), pvp: { ...vacioPorAcom(), doble: 200, nino: 100 } as PorAcom };
  const noche = (unidad: "persona" | "habitacion", doble: number): NocheTarifaFila => ({ id: 1, hotelId: 1, desde: "2027-03-01", hasta: "2027-04-30", unidad, neto: vacioPorAcom(), pvp: { ...vacioPorAcom(), doble, nino: unidad === "persona" ? 20 : null } as PorAcom });
  const sim = (unidad: "persona" | "habitacion", doble: number, extra: number) => {
    const liq = liquidarSeleccion({
      programa: P3, fuente: { modo: "salida", salida: salidaPrecioDesdeBase(base) }, habitaciones: { doble: 1 }, ninos: 0,
      estancia: { hotel, tarifasNoche: tarifasNocheConPvp(P3, [noche(unidad, doble)], null), fechaEntrada: "2027-03-10", nochesIncluidas: 2, nochesAdicionales: extra },
    });
    assert.ok(liq.ok, liq.ok ? "" : liq.error);
    const cob = coberturaDiariaAsistencia(liq);
    const r = lineaAsistenciaDiaria({ programa: P3, pax: cob.pax, dias: cob.dias, proveedorId: 77 });
    assert.ok(r.ok && r.linea);
    return { liq, linea: r.linea!, cob };
  };
  for (const unidad of ["persona", "habitacion"] as const) {
    const costos = [0, 1, 2].map((k) => sim(unidad, unidad === "persona" ? 40 : 80, k).linea.costo);
    assert.deepEqual(costos, [12, 16, 20], `${unidad}: 2 personas × (3 + k) días × USD 2`);
  }
  // ventas (ronda 16: el redondeo del programa se aplica UNA vez POR PERSONA y se multiplica por las personas que pagan, para que la tarifa pública × personas = lo cobrado):
  //   3 días 6/0,8/0,97 = 7,73 → 8 × 2 = 16 · 4 días 8/0,8/0,97 = 10,31 → 11 × 2 = 22 (antes, redondeando el total: 16/0,776 = 20,62 → 21) · 5 días 10/0,8/0,97 = 12,89 → 13 × 2 = 26
  assert.deepEqual([0, 1, 2].map((k) => sim("persona", 40, k).linea.pvp), [16, 22, 26]);
  // noches por persona con fee: 40 / 0,97 = 41,24 → 42 por persona y noche; por habitación: 80 / 0,97 = 82,47 → 83 por habitación y noche
  assert.equal(sim("persona", 40, 1).liq.estancia!.precioNoches, 84, "2 personas × 42");
  assert.equal(sim("habitacion", 80, 1).liq.estancia!.precioNoches, 83, "1 habitación × 83");
  // el precio ORIGINAL de las noches (para la obligación y la base) no lleva fee: 2 × 40 y 1 × 80
  assert.equal(sim("persona", 40, 1).liq.estancia!.tarifaProveedorNoches, 80);
  assert.equal(sim("habitacion", 80, 1).liq.estancia!.tarifaProveedorNoches, 80);
});

test("niños pagan y están cubiertos en la habitación; el infante NUNCA ocupa silla: 2 adultos + 1 niño + 1 infante → 3 pasajeros CON SILLA", () => {
  const liq = sale(P3, { doble: 1 }, 1, 1);
  assert.equal(liq.paxCubiertos, 3, "ocupación del hotel/silla: el infante no cuenta aquí (regla sin cambios)");
  const cob = coberturaDiariaAsistencia(liq);
  // Esta llamada NO pasa `infantes` a `lineaAsistenciaDiaria` (propósito de la prueba: `cob.pax` solo trae a quienes pagan la tarifa de persona del hotel) — por eso da el mismo resultado de
  // siempre. La regla NUEVA del dueño (dic-2026: la asistencia diaria SÍ cobra al infante) se prueba enhebrando también el infante, en `pruebas/asistenciaDiariaInfantes461.test.ts`.
  const l = (lineaAsistenciaDiaria({ programa: P3, pax: cob.pax, dias: cob.dias, proveedorId: 77 }) as { linea: { costo: number; pvp: number } }).linea;
  assert.deepEqual([l.costo, l.pvp], [18, 24], "3 × 3 días × 2 = 18; 18 / 0,8 / 0,97 = 23,2 → 24 (sin infante en esta línea)");
});

test("sin proveedor de asistencia o sin días: NO se calcula (falla cerrado), nunca se omite la asistencia", () => {
  const sinProv = lineaAsistenciaDiaria({ programa: P3, pax: 2, dias: 3, proveedorId: null });
  assert.ok(!sinProv.ok && sinProv.codigo === "sin_proveedor");
  const sinDias = lineaAsistenciaDiaria({ programa: P3, pax: 2, dias: null, proveedorId: 77 });
  assert.ok(!sinDias.ok && sinDias.codigo === "invalido");
});

// ── 3) UNIFICACIÓN: la línea entra por el MISMO camino que los servicios (obligación propia, costo_asistencia, participación 50 %) ─────────────────────────────────
const catalogo = (cat: string): ReadonlyMap<number, ServicioCatalogo> => new Map([[500, { id: 500, nombre: "Asistencia otro proveedor", categoria: cat, moneda: "USD", liquidacion: "dia", proveedorId: 88 }]]);
const base2 = { fechaViaje: new Date("2027-03-15T00:00:00"), nochesViaje: 3, paxConSilla: 2, infantes: 0, tarifas: new Map(), seleccion: [] as number[] };
const diaria = { pax: 2, dias: 3, proveedorId: 77 };
test("la asistencia por día genera su obligación con ASSISTI (tipo asistencia), costo_asistencia y la participación del 50 % de su ganancia", () => {
  const r = liquidarServiciosPrograma({ ...base2, programa: P3, configs: [], catalogo: new Map(), asistenciaDiaria: diaria });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.asistenciaDiaria, "agregada");
  assert.deepEqual([r.totalPvp, r.totalCosto, r.totalGanancia], [16, 12, 3.52]);
  assert.equal(r.participacionAliado, 1.76, "50 % de 3,52, USD al centavo");
  const o = cxpDeServicios(r.lineas, new Map([[77, { nombre: "ASSISTI", aplicaRetencion: false, pctRetencion: 0 }]]), { fecha: "2027-03-01", programaNombre: "P", trmCosto: 4100, equivalenteCop: (v, t) => v * t });
  assert.ok(o.ok);
  if (!o.ok) return;
  assert.deepEqual(o.filas.map((f) => [f.proveedor, f.tipo_proveedor, f.valor_total, f.servicio_id]), [["ASSISTI", "asistencia", 12, null]]);
  assert.deepEqual(costosDeServicios(r.lineas), { costo_receptivo: 0, costo_asistencia: 12 });
  // base 2 × 160 = 320 → 320 × 10 % × 50 % = 16 de comisión base; + 1,76 de participación en la ganancia de la asistencia
  const c = conParticipacionServicios({ importePrograma: 16, importe: 16 } as never, { ganancia: r.totalGanancia, participacion: r.participacionAliado, pct: 0.5 }, "USD") as { importe?: number };
  assert.equal(c.importe, 17.76);
});

test("SIN doble cobro: asistencia incluida en el precio base, asistencia obligatoria o la que el comprador elige → la de por día NO se suma", () => {
  const incl: ConfigServicioPrograma[] = [{ servicioId: 500, origen: "incluido_en_precio_base", modo: "persona" }];
  const a = liquidarServiciosPrograma({ ...base2, programa: P3, configs: incl, catalogo: catalogo("asistencia"), asistenciaDiaria: diaria });
  assert.ok(a.ok && a.asistenciaDiaria === "incluida_en_base" && a.lineas.length === 0);
  const obl: ConfigServicioPrograma[] = [{ servicioId: 500, origen: "obligatorio", modo: "persona" }];
  const b = liquidarServiciosPrograma({ ...base2, programa: P3, configs: obl, catalogo: catalogo("asistencia"), tarifas: new Map([[500, { temporadas: [{ id: 1, servicio_id: 500, nombre: "V", fecha_inicio: "2027-01-01", fecha_fin: "2027-12-31", compra_inicio: null, compra_fin: null, prioridad: 1, precio_persona: 1, precio_infante: null, recargo_individual: null } as never], grupos: [] }]]), asistenciaDiaria: diaria });
  assert.ok(b.ok && b.asistenciaDiaria === "otra_asistencia" && b.lineas.every((l) => !l.diaria) && b.lineas.length === 1);
  // otra categoría (tour) NO cubre la asistencia: la de por día sí se suma
  const tour = liquidarServiciosPrograma({ ...base2, programa: P3, configs: [], catalogo: catalogo("tour_traslado"), asistenciaDiaria: diaria });
  assert.ok(tour.ok && tour.asistenciaDiaria === "agregada");
});

test("modalidad de NETO (histórica): la asistencia por día ya va dentro del precio; no se agrega ninguna línea", () => {
  const r = liquidarServiciosPrograma({ ...base2, programa: { ...P3, modo_precio_matriz: "neto" }, configs: [], catalogo: new Map(), asistenciaDiaria: diaria });
  assert.ok(r.ok && r.asistenciaDiaria === "no_aplica" && r.lineas.length === 0);
});

// ── 4) DESGLOSE CONCILIADO: precio del proveedor + fee + redondeo + asistencia = total ─────────────────────────────────────────────────────────────────────────
test("desglose conciliado (USD 200, fee 5 %): 400 + 21,05 + 0,95 = 422; con asistencia (costo 12, MK, fee, redondeo) suma el total exacto", () => {
  const solo = desgloseConciliado({ moneda: "USD", pctMk: 0.2, pctFee: 0.05, tarifaProveedor: 400, precioBase: 422, asistencia: null });
  assert.deepEqual(solo.filas.map((f) => f.importe), [400, 21.05, 0.95]);
  assert.equal(solo.total, 422); assert.equal(solo.conciliado, true);
  const con = desgloseConciliado({ moneda: "USD", pctMk: 0.2, pctFee: 0.03, tarifaProveedor: 400, precioBase: 414, asistencia: { costo: 12, pvp: 16 } });
  assert.deepEqual(con.filas.map((f) => f.importe), [400, 12.37, 1.63, 12, 3, 0.46, 0.54], "400 + 12,37 (fee) + 1,63 (redondeo) = 414 · 12 + 3 (MK) + 0,46 (fee) + 0,54 (redondeo) = 16");
  assert.equal(con.total, 430); assert.equal(con.conciliado, true);
});

// ── P8 (categoría, COP): precio del proveedor 1.000.000 · MK 20 % · fee 3 % · asistencia COP 1.000/día · 4 días ──────────────────────────────────────────────────
import { precioUnitarioCategoria } from "../lib/programas/precioReserva57.ts";
test("P8: el «PVP con fee» NUNCA es la tarifa original: 1.000.000 / 0,97 = 1.030.927,8 → 1.031.000; la asistencia (4.000 por persona) va APARTE de «pvp»: 4.000/0,8/0,97 = 5.155 → 6.000 por persona × 2 = 12.000 (ronda 16: redondeo por persona; tarifa pública 1.037.000)", () => {
  const p = prog({ moneda: "COP", pct_fee_tarjeta: 0.03, asistencia_medica_dia: 1000, dias: 4 });
  const u = precioUnitarioCategoria(p, { acomodacion: "doble", neto: 800_000, pvp_proveedor: 1_000_000, bajo_solicitud: false })!;
  assert.equal(u.pvp, 1_031_000, "no 1.000.000");
  assert.equal(u.tarifaProveedor, 1_000_000);
  assert.equal(u.neto, 920_000, "obligación con el proveedor: de la tarifa original");
  const liq = liquidarSeleccion({ programa: p, fuente: { modo: "categoria", precios: [{ acomodacion: "doble", neto: 800_000, pvp_proveedor: 1_000_000, bajo_solicitud: false }] }, habitaciones: { doble: 1 }, ninos: 0 });
  assert.ok(liq.ok);
  if (!liq.ok) return;
  assert.equal(liq.precioVenta, 2_062_000, "el precio base NO incluye la asistencia");
  const cob = coberturaDiariaAsistencia(liq);
  assert.deepEqual([cob.pax, cob.dias], [2, 4]);
  const r = lineaAsistenciaDiaria({ programa: p, pax: cob.pax, dias: cob.dias, proveedorId: 77, fechaIdaIso: "2027-03-15" });
  assert.ok(r.ok && r.linea);
  const l = r.linea!;
  assert.deepEqual([l.costo, l.pvp, l.feeBancario, l.ganancia], [8000, 12000, 360, 3640], "costo 8.000 · venta 12.000 · fee 360 · ganancia 3.640 (aliado 1.820)");
  assert.deepEqual(l.fechas, { desde: "2027-03-15", hasta: "2027-03-18" });
  assert.equal(liq.precioVenta + l.pvp, 2_074_000, "total reservado = precio base + asistencia = 2 × 1.037.000 (la tarifa pública)");
});
