// #461 — servicios adicionales de un PROGRAMA, con las reglas CONFIRMADAS por el dueño (precio con el MK del programa, todo porcentaje es margen, el aliado gana el 50 % de la ganancia del servicio).
// Los importes esperados se calcularon A MANO antes de ejecutar (matriz en docs/tecnico/comision-programa-461-servicios-adicionales.md); ninguno se obtiene llamando al código que se prueba.
import test from "node:test";
import assert from "node:assert/strict";
import { liquidarServiciosPrograma, redondearParticipacion, MENSAJE_ASISTENCIA_YA_INCLUIDA, PARTICIPACION_ALIADO_SERVICIOS, validarConfigServicios, type ConfigServicioPrograma, type ServicioCatalogo, type TarifasServicio } from "../lib/programas/serviciosAdicionales461.ts";

const HOY = "2026-12-15";
const vig = (precio: number | null, infante: number | null = null) => ({ nombre: "Vig 2027", fecha_inicio: "2027-01-01", fecha_fin: "2027-12-31", compra_inicio: null, compra_fin: null, prioridad: 0, precio_persona: precio, precio_infante: infante, recargo_individual: 0 });
const srv = (id: number, nombre: string, categoria: string, liquidacion: string, moneda = "COP", proveedorId: number | null = 5): ServicioCatalogo => ({ id, nombre, categoria, moneda, liquidacion, proveedorId });

const CATALOGO = new Map<number, ServicioCatalogo>([
  [101, srv(101, "Asistencia médica", "asistencia", "dia")],
  [102, srv(102, "Tour a las islas", "tour_traslado", "paquete")],
  [103, srv(103, "Transporte privado", "otro", "paquete")],
  [104, srv(104, "Asistencia incluida", "asistencia", "dia")],
  [105, srv(105, "Asistencia USD", "asistencia", "dia", "USD")],
  [106, srv(106, "Asistencia 2", "asistencia", "dia")],
  [107, srv(107, "Sin proveedor", "otro", "paquete", "COP", null)],
  [108, srv(108, "Servicio del ejemplo del dueño", "otro", "paquete")],
  [109, srv(109, "Servicio de costo 100.001", "otro", "paquete")],
]);
const grupo = (...rangos: [number, number, number][]) => rangos.map(([d, h, p]) => ({ pax_desde: d, pax_hasta: h, precio: p, temporada: "Vig 2027" }));
const TARIFAS = new Map<number, TarifasServicio>([
  [101, { temporadas: [vig(10_000, 5_000)], grupos: [] }],
  [102, { temporadas: [vig(80_000)], grupos: [] }],
  [103, { temporadas: [vig(null)], grupos: grupo([1, 2, 200_000], [3, 4, 300_000]) }],
  [104, { temporadas: [vig(10_000)], grupos: [] }],
  [105, { temporadas: [vig(5)], grupos: [] }],
  [106, { temporadas: [vig(10_000)], grupos: [] }],
  [107, { temporadas: [vig(1_000)], grupos: [] }],
  [108, { temporadas: [vig(null)], grupos: grupo([1, 4, 100_000]) }],   // costo fijo 100.000 para 1–4 pasajeros
  [109, { temporadas: [vig(null)], grupos: grupo([1, 4, 100_001]) }],
]);
const cfg = (servicioId: number, origen: ConfigServicioPrograma["origen"], modo: "persona" | "grupo" = "persona"): ConfigServicioPrograma => ({ servicioId, origen, modo });
const PROG = { moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0, modo_precio_matriz: "pvp_proveedor", asistencia_medica_dia: 0 };
const base = { programa: PROG, catalogo: CATALOGO, tarifas: TARIFAS, fechaViaje: new Date("2027-03-15T00:00:00"), nochesViaje: 3, paxConSilla: 3, infantes: 0, hoy: HOY };

test("EJEMPLO EXACTO DEL DUEÑO: costo 100.000, margen del programa 20 % → venta 125.000 → ganancia 25.000 → aliado 12.500 y agencia 12.500; el proveedor del servicio sigue siendo 100.000", () => {
  const r = liquidarServiciosPrograma({ ...base, configs: [cfg(108, "opcional", "grupo")], seleccion: [108] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual([r.lineas[0].costo, r.lineas[0].pvp, r.lineas[0].feeBancario, r.lineas[0].ganancia], [100_000, 125_000, 0, 25_000]);
  assert.deepEqual([r.totalPvp, r.totalCosto, r.totalGanancia, r.participacionAliado, r.gananciaAgencia], [125_000, 100_000, 25_000, 12_500, 12_500]);
  assert.equal(PARTICIPACION_ALIADO_SERVICIOS, 0.5);
});

test("asistencia por persona y por día (3 pax × 4 días × 10.000 = 120.000 → venta 150.000, ganancia 30.000, aliado 15.000)", () => {
  const r = liquidarServiciosPrograma({ ...base, configs: [cfg(101, "opcional")], seleccion: [101] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual([r.lineas[0].costo, r.lineas[0].pvp, r.lineas[0].ganancia, r.lineas[0].tipoCxp], [120_000, 150_000, 30_000, "asistencia"]);
  assert.deepEqual([r.totalPvp, r.totalCosto, r.participacionAliado], [150_000, 120_000, 15_000]);
});

test("otro servicio: tour por persona (3 × 80.000 = 240.000 → venta 300.000, ganancia 60.000, aliado 30.000)", () => {
  const r = liquidarServiciosPrograma({ ...base, configs: [cfg(102, "opcional")], seleccion: [102] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual([r.lineas[0].costo, r.lineas[0].pvp, r.lineas[0].ganancia, r.participacionAliado, r.lineas[0].tipoCxp], [240_000, 300_000, 60_000, 30_000, "receptivo"]);
});

test("asistencia + otro servicio + transporte por grupo: TODOS con el MK del programa (20 %), no con un margen propio: 150.000 + 300.000 + 375.000", () => {
  const r = liquidarServiciosPrograma({ ...base, configs: [cfg(101, "opcional"), cfg(102, "opcional"), cfg(103, "opcional", "grupo")], seleccion: [101, 102, 103] });
  assert.equal(r.ok, true); if (!r.ok) return;
  // Transporte: 3 pasajeros → rango 3–4 = 300.000 → 300.000 / 0,8 = 375.000.
  assert.deepEqual(r.lineas.map((l) => [l.servicioId, l.costo, l.pvp]), [[101, 120_000, 150_000], [102, 240_000, 300_000], [103, 300_000, 375_000]]);
  // Totales: venta 825.000 · costo 660.000 · ganancia 165.000 · aliado 82.500 · agencia 82.500.
  assert.deepEqual([r.totalPvp, r.totalCosto, r.totalGanancia, r.participacionAliado, r.gananciaAgencia], [825_000, 660_000, 165_000, 82_500, 82_500]);
});

test("cobertura: un infante paga su tarifa de infante (asistencia: (10.000×3 + 5.000×1)×4 = 140.000 → 175.000) y en un tour sin tarifa de infante paga la de adulto (320.000 → 400.000)", () => {
  const a = liquidarServiciosPrograma({ ...base, infantes: 1, configs: [cfg(101, "opcional"), cfg(102, "opcional")], seleccion: [101, 102] });
  assert.equal(a.ok, true); if (!a.ok) return;
  assert.deepEqual(a.lineas.map((l) => [l.costo, l.pvp, l.ganancia]), [[140_000, 175_000, 35_000], [320_000, 400_000, 80_000]]);
  // En modo grupo el infante NO cuenta para el rango ni paga extra.
  const g = liquidarServiciosPrograma({ ...base, infantes: 2, configs: [cfg(103, "opcional", "grupo")], seleccion: [103] });
  assert.equal(g.ok, true); if (!g.ok) return;
  assert.deepEqual([g.lineas[0].costo, g.lineas[0].pvp], [300_000, 375_000]);
});

test("las noches del viaje cambian los días de la asistencia (5 noches → 6 días: 3 × 6 × 10.000 = 180.000 → 225.000, ganancia 45.000, aliado 22.500)", () => {
  const r = liquidarServiciosPrograma({ ...base, nochesViaje: 5, configs: [cfg(101, "opcional")], seleccion: [101] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual([r.lineas[0].costo, r.lineas[0].pvp, r.lineas[0].ganancia, r.participacionAliado], [180_000, 225_000, 45_000, 22_500]);
});

test("USD en un programa en USD: 3 × 4 × 5 = 60 → venta 75 (al dólar) → ganancia 15 → aliado 7,50 (al centavo)", () => {
  const r = liquidarServiciosPrograma({ ...base, programa: { ...PROG, moneda: "USD" }, configs: [cfg(105, "opcional")], seleccion: [105] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual([r.lineas[0].costo, r.lineas[0].pvp, r.lineas[0].moneda, r.totalGanancia, r.participacionAliado, r.gananciaAgencia], [60, 75, "USD", 15, 7.5, 7.5]);
});

test("moneda distinta: sin regla de conversión definida el servicio NO se vende (misma regla que H-1 de las obligaciones): COP en USD y USD en COP", () => {
  const a = liquidarServiciosPrograma({ ...base, configs: [cfg(105, "opcional")], seleccion: [105] });
  assert.deepEqual(a.ok ? null : [a.codigo, /regla de conversión/.test(a.error)], ["moneda", true]);
  const b = liquidarServiciosPrograma({ ...base, programa: { ...PROG, moneda: "USD" }, configs: [cfg(101, "opcional")], seleccion: [101] });
  assert.equal(b.ok ? null : b.codigo, "moneda");
});

test("margen: el fee bancario también es MARGEN — venta = costo / (1 − MK) / (1 − fee) redondeada hacia arriba; el fee NO es ganancia (costo 100.000, MK 20 %, fee 5 % → 131.578,9 → 132.000; fee 6.600; ganancia 25.400; aliado 12.700)", () => {
  const r = liquidarServiciosPrograma({ ...base, programa: { ...PROG, pct_fee_tarjeta: 0.05 }, configs: [cfg(108, "opcional", "grupo")], seleccion: [108] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual([r.lineas[0].pvp, r.lineas[0].feeBancario, r.lineas[0].ganancia, r.participacionAliado, r.gananciaAgencia], [132_000, 6_600, 25_400, 12_700, 12_700]);
});

test("redondeo: costo 100.001 / 0,8 = 125.001,25 → venta 126.000 (al millar hacia arriba); el excedente del redondeo queda en la ganancia: 25.999 → aliado 13.000 (12.999,5 al peso)", () => {
  const r = liquidarServiciosPrograma({ ...base, configs: [cfg(109, "opcional", "grupo")], seleccion: [109] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual([r.lineas[0].costo, r.lineas[0].pvp, r.lineas[0].ganancia, r.participacionAliado, r.gananciaAgencia], [100_001, 126_000, 25_999, 13_000, 12_999]);
});

test("el MK del programa decide: con MK 0 la venta es el costo (ganancia 0, aliado 0); con MK 25 % el costo 100.000 → 133.334 → 134.000", () => {
  const cero = liquidarServiciosPrograma({ ...base, programa: { ...PROG, pct_mk: 0 }, configs: [cfg(108, "opcional", "grupo")], seleccion: [108] });
  assert.equal(cero.ok, true); if (!cero.ok) return;
  assert.deepEqual([cero.lineas[0].pvp, cero.totalGanancia, cero.participacionAliado], [100_000, 0, 0]);
  const veinticinco = liquidarServiciosPrograma({ ...base, programa: { ...PROG, pct_mk: 0.25 }, configs: [cfg(108, "opcional", "grupo")], seleccion: [108] });
  assert.equal(veinticinco.ok, true); if (!veinticinco.ok) return;
  assert.deepEqual([veinticinco.lineas[0].pvp, veinticinco.totalGanancia], [134_000, 34_000]);
});

test("un MK del programa inválido (≥ 100 % o no numérico) con servicios activos se informa; sin servicios activos no estorba", () => {
  const mal = liquidarServiciosPrograma({ ...base, programa: { ...PROG, pct_mk: 1 }, configs: [cfg(108, "opcional", "grupo")], seleccion: [108] });
  assert.equal(mal.ok ? null : mal.codigo, "invalido");
  const sin = liquidarServiciosPrograma({ ...base, programa: { ...PROG, pct_mk: 1 }, configs: [cfg(108, "opcional", "grupo")], seleccion: [] });
  assert.equal(sin.ok, true);
});

test("un obligatorio se agrega solo, aunque el comprador no elija nada", () => {
  const r = liquidarServiciosPrograma({ ...base, configs: [cfg(102, "obligatorio")], seleccion: [] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual(r.lineas.map((l) => [l.servicioId, l.origen, l.pvp]), [[102, "obligatorio", 300_000]]);
});

test("sin servicios elegidos ni obligatorios no hay ninguna línea (el precio base no cambia y no hay participación)", () => {
  const r = liquidarServiciosPrograma({ ...base, configs: [cfg(101, "opcional")], seleccion: [] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual([r.lineas.length, r.totalPvp, r.totalCosto, r.totalGanancia, r.participacionAliado], [0, 0, 0, 0, 0]);
});

test("asistencia YA incluida en el precio base: queda informativa (sin cobro ni costo ni participación) y bloquea una segunda asistencia", () => {
  const info = liquidarServiciosPrograma({ ...base, configs: [cfg(104, "incluido_en_precio_base")], seleccion: [] });
  assert.equal(info.ok, true); if (!info.ok) return;
  assert.deepEqual([info.lineas.length, info.totalPvp, info.totalCosto, info.participacionAliado, info.incluidosEnBase.map((x) => x.nombre)], [0, 0, 0, 0, ["Asistencia incluida"]]);
  const mismo = liquidarServiciosPrograma({ ...base, configs: [cfg(104, "incluido_en_precio_base")], seleccion: [104] });
  assert.equal(mismo.ok ? null : mismo.codigo, "incluido_en_base");
  const doble = liquidarServiciosPrograma({ ...base, configs: [cfg(104, "incluido_en_precio_base"), cfg(101, "opcional")], seleccion: [101] });
  assert.deepEqual(doble.ok ? null : [doble.codigo, doble.error], ["asistencia_duplicada", MENSAJE_ASISTENCIA_YA_INCLUIDA]);
  const tour = liquidarServiciosPrograma({ ...base, configs: [cfg(104, "incluido_en_precio_base"), cfg(102, "opcional")], seleccion: [102] });
  assert.equal(tour.ok, true);
});

test("la fuente de la inclusión es la configuración, no la modalidad: con neto y asistencia por día del programa hay inclusión; con precio de venta y sin fila explícita NO", () => {
  const neto = liquidarServiciosPrograma({ ...base, programa: { ...PROG, modo_precio_matriz: "neto", asistencia_medica_dia: 8_000 }, configs: [cfg(101, "opcional")], seleccion: [101] });
  assert.deepEqual(neto.ok ? null : neto.codigo, "asistencia_duplicada");
  const pvp = liquidarServiciosPrograma({ ...base, programa: { ...PROG, asistencia_medica_dia: 8_000 }, configs: [cfg(101, "opcional")], seleccion: [101] });
  assert.equal(pvp.ok, true);
});

test("dos asistencias a la vez: rechazado", () => {
  const r = liquidarServiciosPrograma({ ...base, configs: [cfg(101, "opcional"), cfg(106, "opcional")], seleccion: [101, 106] });
  assert.equal(r.ok ? null : r.codigo, "asistencia_duplicada");
});

test("rechazos que informan qué falta: no configurado, repetido, sin proveedor, sin vigencia, sin rango por grupo", () => {
  const c = (r: ReturnType<typeof liquidarServiciosPrograma>) => (r.ok ? null : r.codigo);
  assert.equal(c(liquidarServiciosPrograma({ ...base, configs: [], seleccion: [101] })), "no_configurado");
  assert.equal(c(liquidarServiciosPrograma({ ...base, configs: [cfg(101, "opcional")], seleccion: [101, 101] })), "duplicado");
  assert.equal(c(liquidarServiciosPrograma({ ...base, configs: [cfg(102, "obligatorio")], seleccion: [102] })), "duplicado");
  assert.equal(c(liquidarServiciosPrograma({ ...base, configs: [cfg(107, "opcional")], seleccion: [107] })), "sin_proveedor");
  assert.equal(c(liquidarServiciosPrograma({ ...base, fechaViaje: new Date("2028-03-15T00:00:00"), configs: [cfg(101, "opcional")], seleccion: [101] })), "sin_tarifa");
  assert.equal(c(liquidarServiciosPrograma({ ...base, paxConSilla: 5, configs: [cfg(103, "opcional", "grupo")], seleccion: [103] })), "sin_tarifa");
});

test("un servicio de traslado por alcance o con suplementos por horario no se vende desde un programa", () => {
  const cat = new Map(CATALOGO); cat.set(102, { ...CATALOGO.get(102)!, soloCarrito: true });
  const r = liquidarServiciosPrograma({ ...base, catalogo: cat, configs: [cfg(102, "opcional")], seleccion: [102] });
  assert.equal(r.ok ? null : r.codigo, "solo_carrito");
});

test("validarConfigServicios: ya NO exige margen por servicio (el precio usa el MK del programa) y conserva el resto de reglas", () => {
  const ok = validarConfigServicios({ programa: PROG, filas: [cfg(101, "opcional"), cfg(102, "obligatorio")], catalogo: CATALOGO });
  assert.equal(ok, null);
  assert.match(validarConfigServicios({ programa: PROG, filas: [cfg(107, "opcional")], catalogo: CATALOGO }) ?? "", /no tiene proveedor/);
  assert.match(validarConfigServicios({ programa: PROG, filas: [cfg(105, "opcional")], catalogo: CATALOGO }) ?? "", /regla de conversión/);
  assert.equal(validarConfigServicios({ programa: PROG, filas: [cfg(104, "incluido_en_precio_base"), cfg(101, "opcional")], catalogo: CATALOGO }), MENSAJE_ASISTENCIA_YA_INCLUIDA);
  assert.match(validarConfigServicios({ programa: PROG, filas: [cfg(101, "opcional"), cfg(106, "opcional")], catalogo: CATALOGO }) ?? "", /una asistencia/);
});

// ── Fee bancario NO CERO — política confirmada: ganancia = venta REDONDEADA − costo − fee (venta × fee); el excedente del redondeo ES ganancia; aliado 50 %.
// Importes calculados a mano (no salen del código bajo prueba), MK 20 %, fee 5 %:
//   COP  100.000 → 125.000 → 131.578,95 → 132.000 · fee 6.600 · ganancia 25.400 · aliado 12.700
//        asistencia 120.000 → 150.000 → 157.894,74 → 158.000 · fee 7.900 · ganancia 30.100 | tour 240.000 → 300.000 → 315.789,47 → 316.000 · fee 15.800 · ganancia 60.200 → total 90.300 · aliado 45.150
//   USD  asistencia 60 → 75 → 78,95 → 79 · fee 3,95 · ganancia 15,05 · aliado 7,525 → 7,53
//        servicio 17,65 → 22,0625 → 23,22 → 24 · fee 1,20 · ganancia 5,15 | total 20,20 · aliado 10,10
const PROG_FEE = { ...PROG, pct_fee_tarjeta: 0.05 };
const CAT_FEE = new Map(CATALOGO).set(110, srv(110, "Servicio USD centavos", "otro", "paquete", "USD"));
const TAR_FEE = new Map(TARIFAS).set(110, { temporadas: [vig(null)], grupos: grupo([1, 4, 17.65]) });
const baseFee = { ...base, programa: PROG_FEE, catalogo: CAT_FEE, tarifas: TAR_FEE };

test("FEE 5 % COP: asistencia + tour — venta 158.000 y 316.000 (redondeo al millar), fee 7.900 y 15.800, ganancia 30.100 y 60.200, aliado 45.150 sobre la ganancia TOTAL 90.300", () => {
  const r = liquidarServiciosPrograma({ ...baseFee, configs: [cfg(101, "opcional"), cfg(102, "opcional")], seleccion: [101, 102] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual(r.lineas.map((l) => [l.costo, l.pvp, l.feeBancario, l.ganancia]), [[120_000, 158_000, 7_900, 30_100], [240_000, 316_000, 15_800, 60_200]]);
  assert.deepEqual([r.totalPvp, r.totalCosto, r.totalGanancia, r.participacionAliado, r.gananciaAgencia], [474_000, 360_000, 90_300, 45_150, 45_150]);
});

test("FEE 5 % USD: asistencia 79 (fee 3,95, ganancia 15,05) → aliado 7,525 redondea al centavo HACIA ARRIBA = 7,53, igual que round(numeric) de PostgreSQL", () => {
  const r = liquidarServiciosPrograma({ ...baseFee, programa: { ...PROG_FEE, moneda: "USD" }, configs: [cfg(105, "opcional")], seleccion: [105] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual([r.lineas[0].costo, r.lineas[0].pvp, r.lineas[0].feeBancario, r.lineas[0].ganancia, r.participacionAliado, r.gananciaAgencia], [60, 79, 3.95, 15.05, 7.53, 7.52]);
});

test("FEE 5 % USD con centavos: 79 + 24 → ganancia 15,05 + 5,15 = 20,20 → aliado 10,10 (el redondeo se hace UNA vez, sobre el total)", () => {
  const r = liquidarServiciosPrograma({ ...baseFee, programa: { ...PROG_FEE, moneda: "USD" }, configs: [cfg(105, "opcional"), cfg(110, "opcional", "grupo")], seleccion: [105, 110] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual(r.lineas.map((l) => [l.costo, l.pvp, l.feeBancario, l.ganancia]), [[60, 79, 3.95, 15.05], [17.65, 24, 1.2, 5.15]]);
  assert.deepEqual([r.totalPvp, r.totalCosto, r.totalGanancia, r.participacionAliado], [103, 77.65, 20.2, 10.1]);
});

test("REDONDEO exacto (defecto hallado por el cierre de la ronda 9): una ganancia USD 5,35 al 50 % = 2,675 → 2,68 (decimal exacto, igual que la base); el redondeo binario de JS daba 2,67 y la RPC rechazaba la reserva", () => {
  // costo 17,65 sin fee: venta 17,65/0,8 = 22,0625 → 23 · ganancia 5,35 · aliado 2,675 → 2,68
  const r = liquidarServiciosPrograma({ ...base, programa: { ...PROG, moneda: "USD" }, catalogo: CAT_FEE, tarifas: TAR_FEE, configs: [cfg(110, "opcional", "grupo")], seleccion: [110] });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.deepEqual([r.lineas[0].pvp, r.lineas[0].ganancia, r.participacionAliado], [23, 5.35, 2.68]);
  assert.equal(redondearParticipacion(4.35 * 0.5, "USD"), 2.18, "2,175 → 2,18 (el binario daba 2,17)");
  assert.equal(redondearParticipacion(0.565, "USD"), 0.57);
});
