// #461 (corrección, dic-2026) — Infante en el ítem único «Paquete Turístico»: regla aprobada por el dueño ("muestra cantidad y tarifa de infante en la misma fila"). El infante NUNCA tiene
// línea de alojamiento propia (`items` no lo conoce); su única presencia posible en el total es lo que le cobre un servicio por persona con venta separable (asistencia diaria u otro
// servicio obligatorio con tarifa de infante propia — ver `pruebas/serviciosInfantes461.test.ts` y `pruebas/asistenciaDiariaInfantes461.test.ts`). Pruebas PURAS de `presentarPaquetePrograma`
// (lib/contrato/paqueteProgramaDocumento.ts) y de `itemsDeServicios` (lib/programas/obligacionesServicios461.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { presentarPaquetePrograma, type ItemProgramaDoc, type PresentacionPrograma, type ServicioPrograma } from "../lib/contrato/paqueteProgramaDocumento.ts";
import type { EvidenciaNetoPrograma } from "../lib/contrato/netoPrograma.ts";
import { itemsDeServicios } from "../lib/programas/obligacionesServicios461.ts";
import type { LineaServicioPrograma } from "../lib/programas/serviciosAdicionales461.ts";

let id = 0;
const hab = (pax: number, tarifa: number): ItemProgramaDoc => ({ id: ++id, adultos: pax, ninos: 0, tarifa_adulto: tarifa, tarifa_nino: 0 });
const nino = (n: number, tarifa: number): ItemProgramaDoc => ({ id: ++id, adultos: 0, ninos: n, tarifa_adulto: 0, tarifa_nino: tarifa });
const m = (x: number) => x * 100;
const plano = (p: PresentacionPrograma | null) => {
  assert.ok(p && p.tipo === "paquete", "debe ser un ítem de paquete");
  const f = p.fila;
  return {
    adultos: f.adultos, ninos: f.ninos, infantes: f.infantes,
    tA: f.tarifasAdulto.map((t) => [t.personas, t.tarifa]), tN: f.tarifasNino.map((t) => [t.personas, t.tarifa]), tI: f.tarifasInfante.map((t) => [t.personas, t.tarifa]),
    total: f.totalCentavos, detalladas: f.detalladas, nota: p.nota,
  };
};

// ── PVP ──
test("PVP: 2 adultos + 1 niño + 1 infante, con un servicio por persona que cobra a los 3 que pagan y OTRO aparte al infante (misma venta por persona) — una sola fila con las tres tarifas", () => {
  const items = [hab(2, 1_000_000), nino(1, 500_000)];
  const servicios: ServicioPrograma[] = [
    { centavos: m(300_000), pax: 3 }, // 3 que pagan × 100.000
    { centavos: m(100_000), pax: 1, esInfante: true }, // el infante, MISMO valor por persona
  ];
  const p = presentarPaquetePrograma({
    tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: false,
    totalCentavos: m(2_900_000), evidenciaNeto: null, servicios, infantes: 1,
  });
  assert.deepEqual(plano(p), {
    adultos: 2, ninos: 1, infantes: 1,
    tA: [[2, 1_100_000]], tN: [[1, 600_000]], tI: [[1, 100_000]],
    total: m(2_900_000), detalladas: true, nota: null,
  });
});

test("PVP: infante declarado pero SIN ningún servicio que lo cobre → tarifa de infante $0, nunca se inventa ni se mezcla con la de adultos/niños", () => {
  const items = [hab(2, 1_000_000), nino(1, 500_000)];
  const p = presentarPaquetePrograma({
    tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: false,
    totalCentavos: m(2_500_000), evidenciaNeto: null, infantes: 1,
  });
  assert.deepEqual(plano(p), { adultos: 2, ninos: 1, infantes: 1, tA: [[2, 1_000_000]], tN: [[1, 500_000]], tI: [[1, 0]], total: m(2_500_000), detalladas: true, nota: null });
});

test("PVP: MÚLTIPLES infantes — la tarifa de infante es SU PROPIO importe ÷ cantidad de infantes, nunca un promedio con adultos/niños", () => {
  const items = [hab(3, 1_000_000)];
  const servicios: ServicioPrograma[] = [{ centavos: m(300_000), pax: 3 }, { centavos: m(200_000), pax: 2, esInfante: true }];
  const p = presentarPaquetePrograma({
    tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: false,
    totalCentavos: m(3_500_000), evidenciaNeto: null, servicios, infantes: 2,
  });
  assert.deepEqual(plano(p), { adultos: 3, ninos: 0, infantes: 2, tA: [[3, 1_100_000]], tN: [], tI: [[2, 100_000]], total: m(3_500_000), detalladas: true, nota: null });
});

test("sin infantes (comportamiento IDÉNTICO al de siempre): `infantes` ausente o 0 no agrega ninguna clase ni columna", () => {
  const items = [hab(2, 1_000_000), nino(1, 500_000)];
  const sinParam = presentarPaquetePrograma({ tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: false, totalCentavos: m(2_500_000), evidenciaNeto: null });
  const conCero = presentarPaquetePrograma({ tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: false, totalCentavos: m(2_500_000), evidenciaNeto: null, infantes: 0 });
  for (const p of [sinParam, conCero]) assert.deepEqual(plano(p), { adultos: 2, ninos: 1, infantes: 0, tA: [[2, 1_000_000]], tN: [[1, 500_000]], tI: [], total: m(2_500_000), detalladas: true, nota: null });
});

// ── Atribución insegura → degrada a total exacto (nunca un número inventado) ──
test("una línea de servicio vieja (combinada, sin separar por infante) no cuadra con NINGUNA bolsa (ni pagan ni infantes) → fila de TOTAL exacto, con el conteo de infantes honesto", () => {
  const items = [hab(2, 1_000_000), nino(1, 500_000)];
  // Formato histórico (antes de esta corrección): «N pax» = pagan + infantes combinados, sin marca `esInfante`.
  const servicios: ServicioPrograma[] = [{ centavos: m(400_000), pax: 4 }];
  const p = presentarPaquetePrograma({
    tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: false,
    totalCentavos: m(2_900_000), evidenciaNeto: null, servicios, infantes: 1,
  });
  const f = plano(p);
  assert.equal(f.detalladas, false);
  assert.deepEqual([f.adultos, f.ninos, f.infantes, f.total, f.tA, f.tN, f.tI], [2, 1, 1, m(2_900_000), [], [], []]);
});

test("una línea marcada `esInfante` sin infantes declarados (inconsistencia de datos) → degrada a total, nunca se le atribuye a los que pagan", () => {
  const items = [hab(2, 1_000_000), nino(1, 500_000)];
  const servicios: ServicioPrograma[] = [{ centavos: m(100_000), pax: 1, esInfante: true }];
  const p = presentarPaquetePrograma({
    tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: false,
    totalCentavos: m(2_600_000), evidenciaNeto: null, servicios, infantes: 0,
  });
  assert.equal(plano(p).detalladas, false);
});

// ── NETO: comisión del proveedor siempre $0 para el infante (base 0); participación en la ganancia de servicios SOLO con evidencia autoritativa guardada (nunca por proporción de
// venta, que inventa un reparto distinto cuando la tarifa de servicio del infante no es igual a la de quienes pagan — hallazgo Codex, corrección post-publicación) ──
test("NETO: infante con base comisionable 0 (comisión del proveedor $0) y SU parte de la participación en la ganancia de los servicios, tomada de la evidencia guardada (no inventada)", () => {
  const items = [hab(3, 1_000_000)];
  const servicios: ServicioPrograma[] = [{ centavos: m(300_000), pax: 3 }, { centavos: m(100_000), pax: 1, esInfante: true }];
  const evidenciaNeto: EvidenciaNetoPrograma = {
    baseCentavos: m(2_400_000), comisionCentavos: m(120_000), comisionServiciosCentavos: m(30_000), comisionServiciosInfanteCentavos: m(7_500), pctEfectivo: 0.05, regla: { modo: "pct", valor: 20 },
    clases: [{ tipo: "adulto", tarifaCentavos: m(1_000_000), personas: 3, baseCentavos: m(2_400_000) }],
  };
  const p = presentarPaquetePrograma({
    tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: true,
    totalCentavos: m(3_250_000), evidenciaNeto, servicios, infantes: 1,
  });
  // adulto: PVP 3.300.000 (3.000.000 hotel + 300.000 servicio) − comisión 120.000 − participación 22.500 (30.000 − 7.500 de la evidencia del infante, repartido por personas entre adultos: UNA sola clase) = 3.157.500 → ÷3 = 1.052.500
  // infante: PVP 100.000 − comisión 0 (base 0) − participación 7.500 (de la evidencia guardada, calculada al reservar sobre SU PROPIA ganancia) = 92.500
  assert.deepEqual(plano(p), { adultos: 3, ninos: 0, infantes: 1, tA: [[3, 1_052_500]], tN: [], tI: [[1, 92_500]], total: m(3_250_000), detalladas: true, nota: null });
});

test("CONTROL DE CODEX — tarifas de servicio DISTINTAS entre quienes pagan y el infante: NUNCA se reparte por proporción de venta (inventaría 5.287,50); con evidencia autoritativa da el NETO exacto (11.500 c/u y 5.200)", () => {
  // 2 adultos (costo servicio 10.000 c/u, venta 13.000 c/u) + 1 infante (costo 4.400, venta 6.000). COP, MK 20 %, fee 0. Ganancia total 7.600; participación 50 % = 3.800.
  // Ganancia SOLO del infante: 6.000 − 4.400 = 1.600 → participación 50 % = 800 (NO 3.800 × 6.000/32.000 = 712,50, que es lo que daba el reparto por proporción de venta).
  const items = [hab(2, 0)]; // sin base de alojamiento propia: aísla la participación de servicios
  const servicios: ServicioPrograma[] = [{ centavos: m(26_000), pax: 2 }, { centavos: m(6_000), pax: 1, esInfante: true }];
  const base = {
    tipoPaquete: "programa" as const, items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: true,
    servicios, infantes: 1,
  };
  // (a) CON evidencia autoritativa: NETO exacto, nunca el número de la proporción de venta.
  const conEvidencia = presentarPaquetePrograma({
    ...base, totalCentavos: m(28_200), evidenciaNeto: { baseCentavos: 0, comisionCentavos: 0, comisionServiciosCentavos: m(3_800), comisionServiciosInfanteCentavos: m(800), pctEfectivo: 0, regla: null },
  });
  assert.deepEqual(plano(conEvidencia), { adultos: 2, ninos: 0, infantes: 1, tA: [[2, 11_500]], tN: [], tI: [[1, 5_200]], total: m(28_200), detalladas: true, nota: null });

  // (b) SIN evidencia (histórico, o guardado antes de esta corrección): el infante SÍ generó ganancia de servicios (6.000 > 4.400) y no hay dato separable → degrada a total exacto,
  // NUNCA inventa un reparto por proporción de venta (ni los 5.287,50 del hallazgo, ni ningún otro número no demostrado).
  const sinEvidencia = presentarPaquetePrograma({
    ...base, totalCentavos: m(28_200), evidenciaNeto: { baseCentavos: 0, comisionCentavos: 0, comisionServiciosCentavos: m(3_800), pctEfectivo: 0, regla: null },
  });
  assert.equal(plano(sinEvidencia).detalladas, false);
  assert.equal(plano(sinEvidencia).total, m(28_200));

  // (c) El infante NO generó ganancia de servicios (su venta de servicio es $0, p. ej. tarifa de infante explícita gratis): su participación es $0 por construcción — NO hace falta
  // evidencia guardada para saberlo, y el documento sigue mostrando el detalle (nunca degrada sin necesidad).
  const serviciosInfanteGratis: ServicioPrograma[] = [{ centavos: m(26_000), pax: 2 }, { centavos: 0, pax: 1, esInfante: true }];
  const sinGananciaInfante = presentarPaquetePrograma({
    ...base, servicios: serviciosInfanteGratis, totalCentavos: m(23_700), evidenciaNeto: { baseCentavos: 0, comisionCentavos: 0, comisionServiciosCentavos: m(2_300), pctEfectivo: 0, regla: null },
  });
  // adulto: PVP 26.000 − participación 2.300 (TODA, el infante no generó nada) = 23.700 → ÷2 = 11.850; infante: PVP 0 − 0 = 0.
  assert.deepEqual(plano(sinGananciaInfante), { adultos: 2, ninos: 0, infantes: 1, tA: [[2, 11_850]], tN: [], tI: [[1, 0]], total: m(23_700), detalladas: true, nota: null });
});

// ── itemsDeServicios: persistencia dividida en dos ítems cuando hay venta separable de infante ──
const lineaServicio = (over: Partial<LineaServicioPrograma>): LineaServicioPrograma => ({
  servicioId: null, nombre: "Asistencia médica", categoria: "asistencia", tipoCxp: "asistencia", origen: "obligatorio", modo: "persona",
  costo: 0, pvp: 0, feeBancario: 0, ganancia: 0, moneda: "COP", proveedorId: 1, paxConSilla: 0, infantes: 0, vigencia: "General", ...over,
});

test("itemsDeServicios: con `pvpInfante` separable, DOS ítems — uno para quienes pagan y otro, marcado «(infante)», solo para el infante; sus importes suman EXACTO el pvp de la línea", () => {
  const out = itemsDeServicios([lineaServicio({ pvp: 32, pvpInfante: 8, paxConSilla: 3, infantes: 1 })]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { descripcion: "Servicio · Asistencia médica · 3 pax", pvp: 24 });
  assert.deepEqual(out[1], { descripcion: "Servicio · Asistencia médica (infante) · 1 pax", pvp: 8 });
  assert.equal(out[0].pvp + out[1].pvp, 32);
});

test("itemsDeServicios: SIN `pvpInfante` (la mayoría de los servicios) — UN solo ítem combinado, exactamente como siempre", () => {
  const out = itemsDeServicios([lineaServicio({ pvp: 25_000, paxConSilla: 2, infantes: 1 })]);
  assert.deepEqual(out, [{ descripcion: "Servicio · Asistencia médica · 3 pax", pvp: 25_000 }]);
});

test("itemsDeServicios: `pvpInfante` en 0 (corrección Codex, dic-2026) — SIN infantes declarados en la línea, combinado como siempre (no hay bolsa de infante que separar); CON infantes, SÍ se divide en dos ítems aunque la parte del infante sea $0 exacto: una tarifa de infante EXPLÍCITA $0 es evidencia autoritativa (no es lo mismo que 'ausente'), y sin la línea aparte el documento del paquete único no podría atribuir el resto a los que pagaron (reproducción del hallazgo: ver el test de `presentarPaquetePrograma` más abajo)", () => {
  assert.deepEqual(itemsDeServicios([lineaServicio({ pvp: 25_000, paxConSilla: 2, infantes: 0, pvpInfante: 0 })]), [{ descripcion: "Servicio · Asistencia médica · 2 pax", pvp: 25_000 }]);
  assert.deepEqual(itemsDeServicios([lineaServicio({ pvp: 25_000, paxConSilla: 2, infantes: 1, pvpInfante: 0 })]), [
    { descripcion: "Servicio · Asistencia médica · 2 pax", pvp: 25_000 },
    { descripcion: "Servicio · Asistencia médica (infante) · 1 pax", pvp: 0 },
  ]);
});

test("REPRODUCCIÓN DEL HALLAZGO (Codex) — tour obligatorio con tarifa de infante EXPLÍCITA $0: el documento del paquete único SÍ atribuye el resto a los adultos (antes degradaba a total exacto)", () => {
  const items = [hab(2, 1_000_000)];
  // Asistencia diaria (4.000/persona, incluido infante) + tour con infante $0 explícito (venta pagan 26.000, infante 0) — reproducción exacta del hallazgo de Codex.
  const servicios: ServicioPrograma[] = [
    { centavos: m(8_000), pax: 2 }, { centavos: m(4_000), pax: 1, esInfante: true }, // asistencia: 2 pagan + 1 infante, 4.000 c/u
    { centavos: m(26_000), pax: 2 }, { centavos: m(0), pax: 1, esInfante: true }, // tour: infante $0 explícito
  ];
  const p = presentarPaquetePrograma({
    tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: false,
    totalCentavos: m(2_038_000), evidenciaNeto: null, servicios, infantes: 1,
  });
  assert.deepEqual(plano(p), { adultos: 2, ninos: 0, infantes: 1, tA: [[2, 1_017_000]], tN: [], tI: [[1, 4_000]], total: m(2_038_000), detalladas: true, nota: null });
});

test("itemsDeServicios: con fechas de cobertura, el formato de cada ítem conserva «ida → regreso» antes del conteo de pax", () => {
  const out = itemsDeServicios([lineaServicio({ pvp: 32, pvpInfante: 8, paxConSilla: 3, infantes: 1, fechas: { desde: "2027-03-15", hasta: "2027-03-18" } })]);
  assert.deepEqual(out, [
    { descripcion: "Servicio · Asistencia médica · 2027-03-15 → 2027-03-18 · 3 pax", pvp: 24 },
    { descripcion: "Servicio · Asistencia médica (infante) · 2027-03-15 → 2027-03-18 · 1 pax", pvp: 8 },
  ]);
});
