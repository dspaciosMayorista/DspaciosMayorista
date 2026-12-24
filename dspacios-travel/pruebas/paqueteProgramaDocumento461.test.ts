// #461 — `presentarPaquetePrograma` (lib/contrato/paqueteProgramaDocumento.ts) y `comisionPorClase` (lib/contrato/netoPrograma.ts): presentación del documento del CLIENTE de una reserva de
// Programa. Pruebas PURAS. Reglas: SIEMPRE UN solo ítem «Paquete Turístico» (adultos y niños contados una vez; las tarifas distintas se desglosan DENTRO del ítem, nunca en filas aparte);
// tarifas por persona SOLO cuando se pueden atribuir con certeza (PVP exacto; NETO demostrado contra la base y la comisión GUARDADAS, no en proporción al PVP); fila de total exacto en
// todo lo demás; error accionable (nunca filas técnicas ni servicios con precio) si los datos son inválidos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { presentarPaquetePrograma, NOTA_TOTAL_PAQUETE, MENSAJE_DETALLE_NO_VALIDO, type ItemProgramaDoc, type PresentacionPrograma } from "../lib/contrato/paqueteProgramaDocumento.ts";
import { comisionPorClase, baseUnidadCentavos, type EvidenciaNetoPrograma } from "../lib/contrato/netoPrograma.ts";

let id = 0;
const hab = (pax: number, tarifa: number): ItemProgramaDoc => ({ id: ++id, adultos: pax, ninos: 0, tarifa_adulto: tarifa, tarifa_nino: 0 });
const nino = (n: number, tarifa: number): ItemProgramaDoc => ({ id: ++id, adultos: 0, ninos: n, tarifa_adulto: 0, tarifa_nino: tarifa });
const pvpTotal = (items: ItemProgramaDoc[]) => items.reduce((s, it) => s + Math.round(Number(it.adultos) * Number(it.tarifa_adulto) * 100) + Math.round(Number(it.ninos) * Number(it.tarifa_nino) * 100), 0);
const pvp = (items: ItemProgramaDoc[], over: Partial<Parameters<typeof presentarPaquetePrograma>[0]> = {}) =>
  presentarPaquetePrograma({ tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: false, totalCentavos: pvpTotal(items), evidenciaNeto: null, ...over });
/** Evidencia guardada del caso del dueño: base = tarifa − 20 %, 10 % del proveedor × 50 % de participación = 5 % efectivo. */
const ev = (baseCentavos: number, comisionCentavos: number, regla: EvidenciaNetoPrograma["regla"] = { modo: "pct", valor: 20 }): EvidenciaNetoPrograma =>
  ({ baseCentavos, comisionCentavos, pctEfectivo: 0.05, regla });
const neto = (items: ItemProgramaDoc[], evidencia: EvidenciaNetoPrograma | null, totalCentavos: number, over: Partial<Parameters<typeof presentarPaquetePrograma>[0]> = {}) =>
  presentarPaquetePrograma({ tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: true, totalCentavos, evidenciaNeto: evidencia, ...over });
const m = (x: number) => x * 100;
/** Forma plana de la presentación (siempre UNA fila). */
const plano = (p: PresentacionPrograma | null) => {
  assert.ok(p && p.tipo === "paquete", "debe ser un ítem de paquete");
  const f = p.fila;
  return { adultos: f.adultos, ninos: f.ninos, tA: f.tarifasAdulto.map((t) => [t.personas, t.tarifa]), tN: f.tarifasNino.map((t) => [t.personas, t.tarifa]), total: f.totalCentavos, detalladas: f.detalladas, nota: p.nota };
};

// ── PVP ──
test("caso del dueño en PVP: UN ítem (2 adultos a 1.000.000 + 1 niño a 500.000)", () => {
  assert.deepEqual(plano(pvp([hab(2, 1_000_000), nino(1, 500_000)])), { adultos: 2, ninos: 1, tA: [[2, 1_000_000]], tN: [[1, 500_000]], total: m(2_500_000), detalladas: true, nota: null });
});

test("varias habitaciones de la misma tarifa suman en el MISMO ítem; tarifas distintas se desglosan DENTRO del ítem único (una fila, adultos contados una vez, sin promediar)", () => {
  assert.equal(plano(pvp([hab(2, 1_000_000), hab(2, 1_000_000), nino(1, 500_000)])).adultos, 4);
  const d = pvp([hab(2, 1_000_000), hab(1, 1_300_000), nino(1, 500_000)]);
  assert.equal(d!.tipo, "paquete");
  assert.ok(!("filas" in (d as object)), "ya no existe una lista de filas: es UN ítem");
  assert.deepEqual(plano(d), { adultos: 3, ninos: 1, tA: [[2, 1_000_000], [1, 1_300_000]], tN: [[1, 500_000]], total: m(3_800_000), detalladas: true, nota: null });
});

// ── NETO: demostrado contra lo guardado ──
test("NETO caso del dueño: la comisión se reparte por la BASE de cada clase (adultos 1.600.000, niño 400.000) → 960.000 y 480.000", () => {
  const p = plano(neto([hab(2, 1_000_000), nino(1, 500_000)], ev(m(2_000_000), m(100_000)), m(2_400_000)));
  assert.deepEqual([p.tA, p.tN, p.total, p.detalladas], [[[2, 960_000]], [[1, 480_000]], m(2_400_000), true]);
});

test("NETO con monto fijo no comisionable: NO es proporcional al PVP (comisión adultos 90.000 y niño 20.000; proporcional daría 88.000 y 22.000)", () => {
  const items = [hab(2, 1_000_000), nino(1, 500_000)];
  const p = plano(neto(items, ev(m(2_200_000), m(110_000), { modo: "impuesto", valor: 100_000 }), m(2_500_000 - 110_000)));
  assert.deepEqual([p.tA, p.tN], [[[2, 955_000]], [[1, 480_000]]]);
  assert.notEqual(110_000 * 2_000_000 / 2_500_000, 90_000);
});

test("NETO con tarifas de adulto DISTINTAS: UN ítem; cada tarifa con la comisión de SU base dentro del desglose", () => {
  const items = [hab(2, 1_000_000), hab(1, 1_300_000), nino(1, 500_000)];
  // bases: 1.800.000 + 1.200.000 + 400.000 = 3.400.000 → 5 % = 170.000 → 90.000 / 60.000 / 20.000.
  const p = plano(neto(items, ev(m(3_400_000), m(170_000), { modo: "impuesto", valor: 100_000 }), m(3_800_000 - 170_000)));
  assert.deepEqual([p.adultos, p.ninos, p.tA, p.tN, p.total], [3, 1, [[2, 955_000], [1, 1_240_000]], [[1, 480_000]], m(3_630_000)]);
});

test("NETO sin evidencia, con base que no cuadra con lo guardado, o con regla cambiada → el MISMO ítem como TOTAL (sin tarifas por persona) y la nota", () => {
  const items = [hab(2, 1_000_000), nino(1, 500_000)];
  for (const evidencia of [null, ev(m(1_999_999), m(100_000)), ev(m(2_000_000), m(100_000), null), ev(m(2_000_000), m(100_000), { modo: "pct", valor: 30 })]) {
    const p = plano(neto(items, evidencia, m(2_400_000)));
    assert.deepEqual([p.detalladas, p.adultos, p.ninos, p.total, p.tA, p.tN, p.nota], [false, 2, 1, m(2_400_000), [], [], NOTA_TOTAL_PAQUETE]);
  }
});

test("NETO con comisión guardada 0 (0 % explícito): NETO = PVP, no hay nada que demostrar", () => {
  const p = plano(neto([hab(2, 1_000_000), nino(1, 500_000)], { baseCentavos: 0, comisionCentavos: 0, pctEfectivo: 0, regla: null }, m(2_500_000)));
  assert.deepEqual([p.tA, p.tN, p.detalladas], [[[2, 1_000_000]], [[1, 500_000]], true]);
});

// ── Noches adicionales (hotel + vigencia) ──
const noches = (lineas: { clase: "adulto" | "nino"; cantidad: number; pvpUnit: number }[]) =>
  ({ lineas, itemsCentavos: lineas.reduce((s, l) => s + Math.round(l.pvpUnit * 100) * l.cantidad, 0) });
const n2 = noches([{ clase: "adulto", cantidad: 4, pvpUnit: 100_000 }, { clase: "nino", cantidad: 2, pvpUnit: 50_000 }]); // 2 noches × (2 adultos + 1 niño)

test("noches por persona en PVP: UN ítem con la tarifa por persona de la estancia completa (adulto 1.200.000, niño 600.000)", () => {
  const p = plano(pvp([hab(2, 1_000_000), nino(1, 500_000)], { noches: n2, hayNoches: true, totalCentavos: m(3_000_000) }));
  assert.deepEqual([p.tA, p.tN, p.total], [[[2, 1_200_000]], [[1, 600_000]], m(3_000_000)]);
});

test("noches por persona en NETO: la base de las noches cuenta (estancia 2.000.000 + noches 400.000 = 2.400.000; 5 % = 120.000)", () => {
  const p = plano(neto([hab(2, 1_000_000), nino(1, 500_000)], ev(m(2_400_000), m(120_000)), m(3_000_000 - 120_000), { noches: n2, hayNoches: true }));
  // adultos: PVP 2.400.000, base 1.920.000 → comisión 96.000 → NETO 2.304.000 (1.152.000 c/u); niño: PVP 600.000, base 480.000 → 24.000 → 576.000.
  assert.deepEqual([p.tA, p.tN, p.total], [[[2, 1_152_000]], [[1, 576_000]], m(2_880_000)]);
});

test("noches con monto fijo no comisionable: las noches NO tienen base definida; solo se acepta si la base guardada es la de la estancia incluida", () => {
  const items = [hab(2, 1_000_000), nino(1, 500_000)];
  const regla = { modo: "impuesto" as const, valor: 100_000 };
  assert.equal(plano(neto(items, ev(m(2_200_000), m(110_000), regla), m(3_000_000 - 110_000), { noches: n2, hayNoches: true })).detalladas, true);
  assert.equal(plano(neto(items, ev(m(2_600_000), m(130_000), regla), m(3_000_000 - 130_000), { noches: n2, hayNoches: true })).detalladas, false, "una base que incluyera noches con monto fijo no se puede demostrar");
});

test("noches con varias tarifas de adulto, foto que no cuadra, o sin foto → el MISMO ítem como total exacto (nunca se adivina a qué grupo pertenece cada noche)", () => {
  const dos = [hab(2, 1_000_000), hab(1, 1_300_000)];
  const a = plano(pvp(dos, { noches: noches([{ clase: "adulto", cantidad: 3, pvpUnit: 100_000 }]), hayNoches: true, totalCentavos: m(3_300_000 + 300_000) }));
  assert.deepEqual([a.detalladas, a.adultos, a.total, a.tA], [false, 3, m(3_600_000), []]);
  const b = plano(pvp([hab(2, 1_000_000)], { noches: { ...noches([{ clase: "adulto", cantidad: 2, pvpUnit: 100_000 }]), itemsCentavos: 5 }, hayNoches: true, totalCentavos: m(2_200_000) }));
  assert.equal(b.detalladas, false);
  const c = plano(pvp([hab(2, 1_000_000)], { noches: null, hayNoches: true, totalCentavos: m(2_200_000) }));
  assert.deepEqual([c.detalladas, c.total], [false, m(2_200_000)]);
});

// ── Otros casos y datos inválidos ──
test("servicios o vuelos con precio propio, niño gratis u otras líneas de total → el MISMO ítem como total exacto (sus precios no se muestran)", () => {
  const p = plano(pvp([hab(2, 1_000_000), nino(1, 500_000)], { hayLineasNoAtribuibles: true, totalCentavos: m(2_900_000) }));
  assert.deepEqual([p.detalladas, p.total, p.adultos, p.ninos], [false, m(2_900_000), 2, 1]);
});

test("DATOS INVÁLIDOS → error accionable, NUNCA filas técnicas: conteos no enteros, sin pasajeros, total no entero, líneas de precio sin pasajeros", () => {
  for (const p of [
    pvp([{ id: 1, adultos: 1.5, ninos: 0, tarifa_adulto: 100, tarifa_nino: 0 }]),
    pvp([{ id: 2, adultos: 0, ninos: 0, tarifa_adulto: 100, tarifa_nino: 0 }]),
    pvp([hab(2, 1_000_000)], { totalCentavos: 1.5 }),
    pvp([hab(2, 1_000_000)], { totalCentavos: -1 }),
    pvp([], { hayNoches: true }),
    pvp([], { hayLineasNoAtribuibles: true }),
  ]) {
    assert.deepEqual(p, { tipo: "error", mensaje: MENSAJE_DETALLE_NO_VALIDO });
  }
  assert.match(MENSAJE_DETALLE_NO_VALIDO, /Revise el contrato/);
});

test("no aplica (null): no es un Programa, o es un registro histórico sin ninguna línea", () => {
  assert.equal(pvp([hab(2, 1_000_000)], { tipoPaquete: "paquete" }), null);
  assert.equal(pvp([]), null);
});

test("comisionPorClase: reparto exacto por base y bases por regla", () => {
  const clases = [{ clave: "a", pvpCentavos: m(1_000_000), baseCentavos: m(800_000), baseConNochesCentavos: null }, { clave: "n", pvpCentavos: m(500_000), baseCentavos: m(400_000), baseConNochesCentavos: null }];
  const r = comisionPorClase(clases, ev(m(1_200_000), m(60_000)))!;
  assert.deepEqual([r.get("a"), r.get("n")], [m(40_000), m(20_000)]);
  assert.equal(baseUnidadCentavos(1_000_000, { modo: "pct", valor: 20 }), m(800_000));
  assert.equal(baseUnidadCentavos(1_000_000, { modo: "impuesto", valor: 100_000 }), m(900_000));
  assert.equal(baseUnidadCentavos(1_000_000, { modo: "ninguno", valor: 0 }), m(1_000_000));
});
