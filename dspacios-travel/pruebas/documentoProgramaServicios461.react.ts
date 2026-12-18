// #461 — documento del CLIENTE de un Programa con SERVICIOS / ASISTENCIA POR DÍA: el presentador NO puede suprimir las tarifas por persona solo porque exista un servicio.
// Regla del dueño (rechazo de la Preview): UNA fila «Paquete Turístico» con las tarifas de adulto y de niño que INCLUYEN lo atribuible (asistencia, servicios, noches); los servicios siguen listados
// como incluidos, sin precio propio. Se atribuye SOLO con componentes guardados y verificables (línea del servicio = pasajeros que pagan × importe exacto por persona; en NETO, la participación
// guardada en la ganancia de los servicios repartida entre las mismas personas). Nunca promedios, nunca re-cotizar con el catálogo de hoy, y el total guardado se conserva EXACTO.
// Se renderiza el componente REAL (react-dom/server) con los ítems TAL COMO los guarda `reservarProgramaInterno`.
// Se ejecuta con `node --experimental-test-module-mocks --import ./pruebas/support/registrarProgramasRuta.mjs --experimental-loader ./pruebas/support/reactLoader.mjs --test <este archivo>`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, type ComponentType } from "react";
import { AGENCIA_PRUEBA } from "./support/agenciaPrueba.ts";

const { renderToStaticMarkup } = await import("react-dom/server");
const { ContratoDocumento } = await import("../components/contrato/ContratoDocumento.tsx");
const { formatMoneda } = await import("../lib/utils.ts");

type Item = { id: number; numero_contrato: string; descripcion: string; adultos: number; ninos: number; tarifa_adulto: number; tarifa_nino: number; orden: number; modo_precio: string; valor_total: number | null };
const CAT = "[461] Estándar";
let seq = 0;
const hab = (n: number, label: string, pax: number, tarifa: number): Item => ({ id: ++seq, numero_contrato: "DTM-0001", descripcion: `${n} hab ${label} (${pax} pax) · ${CAT}`, adultos: pax, ninos: 0, tarifa_adulto: tarifa, tarifa_nino: 0, orden: seq, modo_precio: "por_persona", valor_total: null });
const nino = (n: number, tarifa: number): Item => ({ id: ++seq, numero_contrato: "DTM-0001", descripcion: `${n} niño(s) · ${CAT}`, adultos: 0, ninos: n, tarifa_adulto: 0, tarifa_nino: tarifa, orden: seq, modo_precio: "por_persona", valor_total: null });
const total = (descripcion: string, valor: number): Item => ({ id: ++seq, numero_contrato: "DTM-0001", descripcion, adultos: 0, ninos: 0, tarifa_adulto: 0, tarifa_nino: 0, orden: seq, modo_precio: "total", valor_total: valor });
/** Línea de servicio TAL COMO la guarda la reserva: «Servicio · nombre[ · fechas] · N pax», adultos 1, tarifa = importe TOTAL de la línea. */
const servicio = (nombre: string, pax: number, pvp: number, fechas = ""): Item => ({ id: ++seq, numero_contrato: "DTM-0001", descripcion: `Servicio · ${nombre}${fechas ? ` · ${fechas}` : ""} · ${pax} pax`, adultos: 1, ninos: 0, tarifa_adulto: pvp, tarifa_nino: 0, orden: 100 + seq, modo_precio: "por_persona", valor_total: null });
const ASIS = (pax: number, pvp: number) => servicio("Asistencia médica", pax, pvp, "2027-03-15 → 2027-03-18");

const ventaBase = {
  numero_contrato: "DTM-0001", cliente: "Cliente Prueba", cliente_documento: "1000", cliente_direccion: null, cliente_telefono: null,
  asesor: "Asesora Interna", asesor_firma_nombre: "Asesora Interna", asesor_firma_cargo: "Asesor/a", asesor_firma_cc: null, asesor_firma_tel: null,
  estado: "pendiente", fecha_emision: "2026-12-14", fecha_salida: "2027-03-15", fecha_regreso: "2027-03-18", pax: 3, plan_nombre: CAT, tours_traslados: null,
  asistencia_medica: true, moneda: "COP", tenant: "mayorista", tipo_asesor: "agencia", agencia_nombre: "Agencia Aliada", freelance_nombre: null,
  destino: "Destino sintético 461", tipo_paquete: "programa",
};

function render(o: { items: Item[]; venta?: Record<string, unknown>; neto?: number | null; moneda?: string; evidencia?: unknown; estancia?: unknown }) {
  const moneda = o.moneda ?? "COP";
  const props = {
    venta: { ...ventaBase, moneda, ...(o.venta ?? {}) }, pasajeros: [], hoteles: [], vuelos: [], items: o.items, totalPagado: 0,
    agencia: AGENCIA_PRUEBA, condiciones: null, habitacionesBernalo: [], netoTotalExigible: o.neto ?? null, ...(o.estancia ? { estancia: o.estancia } : {}), ...(o.evidencia ? { evidenciaNetoPrograma: o.evidencia } : {}),
  };
  const html = renderToStaticMarkup(createElement(ContratoDocumento as ComponentType<Record<string, unknown>>, props));
  const texto = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const filas = [...html.matchAll(/<tr[^>]*data-testid="fila-paquete-turistico"[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1].replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()));
  return { html, texto, filas };
}
/** Evidencia guardada (centavos): base comisionable y comisión del PROGRAMA, y la participación en la ganancia de los servicios. */
const evid = (base: number, comision: number, comisionServicios = 0) => ({ baseCentavos: base * 100, comisionCentavos: comision * 100, comisionServiciosCentavos: comisionServicios * 100, pctEfectivo: 0.05, regla: { modo: "pct", valor: 20 } });
const $ = (n: number, m = "COP") => formatMoneda(n, m).replace(/\s+/g, " ");
const TITULO = "Paquete Turístico Destino sintético 461";

function sinFilasTecnicas(texto: string) {
  assert.doesNotMatch(texto, /\d+ hab /, "ninguna fila técnica «N hab Doble (M pax)»");
  assert.doesNotMatch(texto, /niño\(s\)/i, "ningún ítem aparte «N niño(s)»");
  assert.doesNotMatch(texto, /Ajuste por redondeo/, "sin fila «Ajuste por redondeo»");
}

test("EJEMPLO 1 DEL DUEÑO — PVP B2C, 2 adultos con asistencia: UNA fila con 1.005.000 por adulto y total 2.010.000", () => {
  const { texto, filas } = render({ items: [hab(1, "Doble", 2, 1_000_000), ASIS(2, 10_000)], venta: { tipo_asesor: "interno", agencia_nombre: null } });
  assert.equal(filas.length, 1, "UNA sola fila «Paquete Turístico»");
  assert.deepEqual(filas[0], [TITULO, "2", "0", $(1_005_000), $(0), $(2_010_000)], "la tarifa de adulto INCLUYE la asistencia y reconcilia con el total exacto");
  assert.match(texto, /Asistencia médica/, "la asistencia sigue listada como incluida");
  assert.ok(!texto.includes($(10_000)), "sin precio propio de la asistencia");
  assert.ok(texto.includes(`Total del contrato ${$(2_010_000)}`));
  sinFilasTecnicas(texto);
});

test("EJEMPLO 2 DEL DUEÑO — NETO, 2 adultos + 1 niño con asistencia: tarifas NETO por clase que suman el total exigible exacto (comisión del programa por su base + participación de los servicios por persona)", () => {
  // Programa: 2 adultos a 1.000.000 + 1 niño a 500.000 (base = tarifa − 20 %, comisión 5 % efectivo → 80.000 + 20.000). Asistencia: 3 pax × 5.000 = 15.000 (ganancia 3.000 → participación 1.500).
  const items = [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000), ASIS(3, 15_000)];
  const { texto, filas } = render({ items, neto: 2_413_500, evidencia: evid(2_000_000, 100_000, 1_500) });
  assert.equal(filas.length, 1);
  assert.deepEqual(filas[0], [TITULO, "2", "1", $(964_500), $(484_500), $(2_413_500)]);
  assert.ok(texto.includes(`Total del contrato ${$(2_413_500)}`));
  assert.ok(!texto.includes($(2_515_000)), "no aparece el PVP en un documento NETO");
  sinFilasTecnicas(texto);
});

test("PVP con asistencia, 2 adultos + 1 niño: el niño también paga la asistencia (1.005.000 y 505.000) = 2.515.000", () => {
  const { filas } = render({ items: [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000), ASIS(3, 15_000)] });
  assert.deepEqual(filas[0], [TITULO, "2", "1", $(1_005_000), $(505_000), $(2_515_000)]);
});

test("USD: asistencia y un tour por persona dentro de las tarifas de adulto y de niño; los servicios quedan como incluidos sin precio", () => {
  const items = [hab(1, "Doble", 2, 1_000), nino(1, 500), ASIS(3, 15), servicio("Tour a las islas", 3, 30)];
  const { texto, filas } = render({ items, moneda: "USD" });
  assert.deepEqual(filas[0], [TITULO, "2", "1", $(1_015, "USD"), $(515, "USD"), $(2_545, "USD")]);
  assert.match(texto, /Tour a las islas/);
  assert.ok(!texto.includes($(30, "USD")), "sin el precio del tour");
});

test("tarifas de adulto distintas + asistencia: cada grupo conserva su tarifa y suma la misma asistencia por persona (sin promedios)", () => {
  const { filas } = render({ items: [hab(1, "Doble", 2, 1_000_000), hab(1, "Sencilla", 1, 1_300_000), nino(1, 500_000), ASIS(4, 20_000)] });
  assert.equal(filas.length, 1);
  assert.match(filas[0][3], new RegExp(`2 × ${$(1_005_000).replace(/[$.]/g, "\\$&")}`));
  assert.match(filas[0][3], new RegExp(`1 × ${$(1_305_000).replace(/[$.]/g, "\\$&")}`));
  assert.equal(filas[0][5], $(3_820_000));
});

test("FALLBACK legítimo: un servicio que NO se puede atribuir (pasajeros de la línea ≠ pasajeros que pagan, p. ej. incluye un infante) → UNA fila de total exacto, sin tarifas inventadas", () => {
  const { filas } = render({ items: [hab(1, "Doble", 2, 1_000_000), servicio("Tour a las islas", 3, 30_000)] });
  assert.deepEqual(filas[0], [TITULO, "2", "0", "—", "—", $(2_030_000)]);
});

test("FALLBACK legítimo: el importe del servicio no se divide en centavos exactos entre las personas que pagan → total exacto, nunca un promedio", () => {
  const { filas } = render({ items: [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000), servicio("Tour a las islas", 3, 100_000)] });
  assert.deepEqual(filas[0], [TITULO, "2", "1", "—", "—", $(2_600_000)]);
});

// ── NETO con fee bancario ≠ 0 ──
// Cada línea guardada lleva el fee y el precio del proveedor por clase no se guarda: con UNA sola clase (solo adultos con una misma tarifa) no hay nada que repartir y la clase lleva toda la comisión guardada;
// con adultos y niño la base por clase no se puede demostrar y el documento conserva el total exacto (nunca un reparto proporcional al PVP).
test("NETO con fee, SOLO ADULTOS (una clase): tarifa NETO por adulto = (PVP − comisión del programa − participación) ÷ 2 — USD 430 − 16 − 1,76 = 412,24 → 206,12", () => {
  const { filas } = render({ items: [hab(1, "Doble", 2, 207), ASIS(2, 16)], moneda: "USD", neto: 412.24, evidencia: evid(320, 16, 1.76) });
  assert.deepEqual(filas[0], [TITULO, "2", "0", "USD $206.12", "USD $0", "USD $412.24"], "precisión exacta en centavos (el documento NETO nunca redondea la tarifa)");
});

test("NETO con fee, adultos + niño: la base por clase NO se demuestra con lo guardado → UNA fila de total exacto, sin tarifas inventadas", () => {
  // base guardada 2 × 160 + 80 = 400 (precio del proveedor); las líneas guardadas llevan el fee (207 / 104), así que la base por clase reconstruida no coincide.
  const { filas, texto } = render({ items: [hab(1, "Doble", 2, 207), nino(1, 104), ASIS(3, 24)], moneda: "USD", neto: 538.9, evidencia: evid(400, 20, 3) });
  assert.deepEqual(filas[0].slice(0, 5), [TITULO, "2", "1", "—", "—"]);
  assert.match(filas[0][5], /^USD \$538\.9/);
  assert.match(texto, /no se detallan tarifas por persona/);
});

// ── Ronda 16b: EVIDENCIA CONGELADA por clase (migración 374) ──
// Para reservas/cotizaciones NUEVAS la base comisionable por clase se guarda tal como se liquidó (con cualquier fee). Con ella el documento NETO muestra las tarifas de adulto y de niño aunque el fee sea ≠ 0.
const congelada = (clases: { tipo: "adulto" | "nino"; tarifaCentavos: number; personas: number; baseCentavos: number }[], nochesBase: { adulto: number; nino: number } | null = null) => ({ clases, nochesBase });

test("REPRODUCCIÓN → CORRECCIÓN · NETO con fee 3 %, 2 adultos + 1 niño con asistencia: sin evidencia congelada (histórico) = total exacto; CON evidencia congelada = tarifas por clase que suman el total", () => {
  const items = [hab(1, "Doble", 2, 207), nino(1, 104), ASIS(3, 24)];
  // base del precio del proveedor: 2 × 160 + 80 = 400 (la regla «tarifa − 20 %»); comisión 20 (5 %) + participación en la asistencia 3 → exigible 542 − 23 = 519
  const sin = render({ items, moneda: "USD", neto: 519, evidencia: evid(400, 20, 3) });
  assert.deepEqual(sin.filas[0].slice(3, 5), ["—", "—"], "histórico: no se infiere la base por clase (no se inventa nada)");
  const con = render({
    items, moneda: "USD", neto: 519,
    evidencia: { ...evid(400, 20, 3), ...congelada([{ tipo: "adulto", tarifaCentavos: 20_700, personas: 2, baseCentavos: 32_000 }, { tipo: "nino", tarifaCentavos: 10_400, personas: 1, baseCentavos: 8_000 }]) },
  });
  // adultos: 2 × (207 + 8) − 16 − 2 = 412 → 206 · niño: 104 + 8 − 4 − 1 = 107 · total 519
  assert.deepEqual(con.filas[0], [TITULO, "2", "1", "USD $206", "USD $107", "USD $519"]);
  assert.ok(con.texto.includes("Total del contrato USD $519"));
});

test("evidencia congelada con la tarifa de una línea que NO coincide con la guardada, o que no cubre a las personas → total exacto (nunca un reparto inventado)", () => {
  const items = [hab(1, "Doble", 2, 207), nino(1, 104), ASIS(3, 24)];
  const malaTarifa = render({ items, moneda: "USD", neto: 519, evidencia: { ...evid(400, 20, 3), ...congelada([{ tipo: "adulto", tarifaCentavos: 20_800, personas: 2, baseCentavos: 32_000 }, { tipo: "nino", tarifaCentavos: 10_400, personas: 1, baseCentavos: 8_000 }]) } });
  assert.deepEqual(malaTarifa.filas[0].slice(3, 5), ["—", "—"]);
  const pocasPersonas = render({ items, moneda: "USD", neto: 519, evidencia: { ...evid(400, 20, 3), ...congelada([{ tipo: "adulto", tarifaCentavos: 20_700, personas: 1, baseCentavos: 16_000 }, { tipo: "nino", tarifaCentavos: 10_400, personas: 1, baseCentavos: 8_000 }]) } });
  assert.deepEqual(pocasPersonas.filas[0].slice(3, 5), ["—", "—"]);
  const baseNoSuma = render({ items, moneda: "USD", neto: 519, evidencia: { ...evid(400, 20, 3), ...congelada([{ tipo: "adulto", tarifaCentavos: 20_700, personas: 2, baseCentavos: 32_000 }, { tipo: "nino", tarifaCentavos: 10_400, personas: 1, baseCentavos: 9_000 }]) } });
  assert.deepEqual(baseNoSuma.filas[0].slice(3, 5), ["—", "—"], "la suma de las bases congeladas debe ser EXACTAMENTE la base guardada");
});

test("evidencia congelada con DOS grupos de adultos de distinta tarifa + niño: cada grupo usa SU base congelada (sin promedios)", () => {
  // doble 2 × 207 (base 160 c/u) y sencilla 1 × 260 (base 208 c/u); niño 104 (base 80); fee 3 %. Base total 320 + 208 + 80 = 608 · comisión 5 % = 30,40 · sin servicios
  const items = [hab(1, "Doble", 2, 207), hab(1, "Sencilla", 1, 260), nino(1, 104)];
  const total = 2 * 207 + 260 + 104;
  const ev = { ...evid(608, 30.4), ...congelada([{ tipo: "adulto", tarifaCentavos: 20_700, personas: 2, baseCentavos: 32_000 }, { tipo: "adulto", tarifaCentavos: 26_000, personas: 1, baseCentavos: 20_800 }, { tipo: "nino", tarifaCentavos: 10_400, personas: 1, baseCentavos: 8_000 }]) };
  const { filas } = render({ items, moneda: "USD", neto: total - 30.4, evidencia: ev });
  // adultos doble: 414 − 30,4 × 320/608 = 414 − 16 = 398 → 199 c/u · sencilla: 260 − 10,4 = 249,6 · niño: 104 − 4 = 100
  assert.match(filas[0][3], /2 × USD \$199/);
  assert.match(filas[0][3], /1 × USD \$249\.6/);
  assert.equal(filas[0][4], "USD $100");
});

test("evidencia congelada con NOCHES ADICIONALES: la base de las noches por clase también está congelada y el documento la usa", () => {
  const items = [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000), total("Noches adicionales · Hotel Sintético 461 · 2 pax en Doble · 2 noche(s) del 13 al 14 de marzo", 400_000), total("Noches adicionales · Hotel Sintético 461 · 1 menor(es) · 2 noche(s) del 13 al 14 de marzo", 100_000)];
  const estancia = {
    hotel_nombre: "Hotel Sintético 461", zona: null, tipo_habitacion: null, modalidad_servicios: "privado", moneda: "COP", fecha_entrada: "2027-03-10", noches_incluidas: 3, noches_adicionales: 2, fecha_regreso: "2027-03-15",
    base_vigencia_desde: "2027-03-01", base_vigencia_hasta: "2027-03-31", precio_base: 2_500_000, precio_noches: 500_000, itinerario: [],
    noches: [0, 1].map((i) => ({ fecha: `2027-03-1${3 + i}`, vigencia_desde: "2027-03-01", vigencia_hasta: "2027-04-30", unidad: "persona", pvp_total: 250_000, lineas: [{ acomodacion: "doble", unidad: "persona", cantidad: 2, pvp_unit: 100_000 }, { acomodacion: "nino", unidad: "persona", cantidad: 1, pvp_unit: 50_000 }] })),
  };
  // fee 3 %: bases del PROVEEDOR (tarifa − 20 %) distintas de las del precio guardado: estancia adultos 1.600.000 · niño 400.000 · noches adulto 2 × 2 × 80.000 = 320.000 · noches niño 2 × 40.000 = 80.000 → base 2.400.000 · comisión 5 % = 120.000 · PVP 3.000.000 → NETO 2.880.000
  const ev = { ...evid(2_400_000, 120_000), ...congelada([{ tipo: "adulto", tarifaCentavos: 100_000_000, personas: 2, baseCentavos: 160_000_000 }, { tipo: "nino", tarifaCentavos: 50_000_000, personas: 1, baseCentavos: 40_000_000 }], { adulto: 32_000_000, nino: 8_000_000 }) };
  const { filas } = render({ items, neto: 2_880_000, evidencia: ev, estancia });
  assert.deepEqual(filas[0], [TITULO, "2", "1", $(1_152_000), $(576_000), $(2_880_000)]);
});

// ── Ronda 20 (R20-1): la nota de «Servicios incluidos» habla del VALOR TOTAL del paquete, no de tarifas por pasajero (con solo el total exacto no se muestran) ──
const NOTA_SERVICIOS = /El valor de estos servicios está incluido en el valor total del paquete\./;
test("R20-1 — con tarifas por persona visibles Y con solo el total exacto (infante en el grupo) la nota dice «valor total del paquete» y no cita tarifas por pasajero", () => {
  const visibles = render({ items: [hab(1, "Doble", 2, 1_000_000), ASIS(2, 10_000)], venta: { tipo_asesor: "interno", agencia_nombre: null } });
  assert.deepEqual(visibles.filas[0], [TITULO, "2", "0", $(1_005_000), $(0), $(2_010_000)], "tarifas por persona visibles");
  assert.match(visibles.texto, NOTA_SERVICIOS);
  assert.doesNotMatch(visibles.texto, /tarifas por pasajero del paquete/);
  // 2 adultos + 1 niño + 1 infante: la línea del servicio cubre 4 («pax» = 3 que pagan + 1 infante) → no es atribuible por clase → solo el total exacto
  const soloTotal = render({ items: [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000), servicio("[461] Tour infante", 4, 45_000)], venta: { tipo_asesor: "interno", agencia_nombre: null } });
  assert.deepEqual(soloTotal.filas[0].slice(0, 5), [TITULO, "2", "1", "—", "—"], "solo el total exacto");
  assert.match(soloTotal.texto, /no se detallan tarifas por persona/);
  assert.match(soloTotal.texto, NOTA_SERVICIOS);
  assert.doesNotMatch(soloTotal.texto, /tarifas por pasajero del paquete/, "la nota ya no promete tarifas por pasajero que el documento no muestra");
  assert.match(soloTotal.filas[0][5], new RegExp($(2_000_000 + 500_000 + 45_000).replace(/[$.]/g, "\\$&")), "el total guardado no cambia");
});
