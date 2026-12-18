// #461 — documento del CLIENTE de una reserva de PROGRAMA: UN solo ítem «Paquete Turístico …» con adultos y niños y sus tarifas en la misma fila.
// Regla del dueño: nada de filas técnicas por habitación/categoría ni un ítem aparte para el niño; los servicios adicionales no muestran precio propio; sin «Ajuste por
// redondeo»; el total guardado se conserva EXACTO; nada de hotel, plan de alimentación o reparto inventado. Solo presentación: ningún ítem guardado se reescribe.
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
const servicio = (nombre: string, pax: number, tarifa: number): Item => ({ id: ++seq, numero_contrato: "DTM-0001", descripcion: `Servicio · ${nombre}`, adultos: pax, ninos: 0, tarifa_adulto: tarifa, tarifa_nino: 0, orden: seq, modo_precio: "por_persona", valor_total: null });

const ventaBase = {
  numero_contrato: "DTM-0001", cliente: "Cliente Prueba", cliente_documento: "1000", cliente_direccion: null, cliente_telefono: null,
  asesor: "Asesora Interna", asesor_firma_nombre: "Asesora Interna", asesor_firma_cargo: "Asesor/a", asesor_firma_cc: null, asesor_firma_tel: null,
  estado: "pendiente", fecha_emision: "2026-12-14", fecha_salida: "2027-03-15", fecha_regreso: "2027-03-18", pax: 3, plan_nombre: CAT, tours_traslados: null,
  asistencia_medica: null, moneda: "COP", tenant: "mayorista", tipo_asesor: "agencia", agencia_nombre: "Agencia Aliada", freelance_nombre: null,
  destino: "Destino sintético 461", tipo_paquete: "programa",
};

function render(o: { items: Item[]; venta?: Record<string, unknown>; neto?: number | null; moneda?: string; hoteles?: unknown[]; estancia?: unknown; evidencia?: unknown }) {
  const moneda = o.moneda ?? "COP";
  const props = {
    venta: { ...ventaBase, moneda, ...(o.venta ?? {}) }, pasajeros: [], hoteles: o.hoteles ?? [], vuelos: [], items: o.items, totalPagado: 0,
    agencia: AGENCIA_PRUEBA, condiciones: null, habitacionesBernalo: [], netoTotalExigible: o.neto ?? null, ...(o.estancia ? { estancia: o.estancia } : {}), ...(o.evidencia ? { evidenciaNetoPrograma: o.evidencia } : {}),
  };
  const html = renderToStaticMarkup(createElement(ContratoDocumento as ComponentType<Record<string, unknown>>, props));
  const texto = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  // Celdas de cada fila «Paquete Turístico» de la tabla (impresión/escritorio).
  const filas = [...html.matchAll(/<tr[^>]*data-testid="fila-paquete-turistico"[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1].replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()));
  return { html, texto, filas };
}
/** Lo guardado al reservar (base = tarifa − 20 %, 10 % del proveedor × 50 %): base y comisión en centavos. */
const evid = (base: number, comision: number, regla: unknown = { modo: "pct", valor: 20 }) => ({ baseCentavos: base * 100, comisionCentavos: comision * 100, pctEfectivo: 0.05, regla });
const $ = (n: number, m = "COP") => formatMoneda(n, m).replace(/\s+/g, " ");
const TITULO = "Paquete Turístico Destino sintético 461";

function sinFilasTecnicas(texto: string) {
  assert.doesNotMatch(texto, /\d+ hab /, "ninguna fila técnica «N hab Doble (M pax)»");
  assert.doesNotMatch(texto, /niño\(s\)/i, "ningún ítem aparte «N niño(s)»");
  assert.doesNotMatch(texto, /Ajuste por redondeo/, "sin fila «Ajuste por redondeo»");
}

test("CASO DEL DUEÑO — NETO COP: UNA fila «Paquete Turístico», 2 adultos a 960.000, 1 niño a 480.000, total 2.400.000", () => {
  const { texto, filas } = render({ items: [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000)], neto: 2_400_000, evidencia: evid(2_000_000, 100_000) });
  assert.equal(filas.length, 1, "una sola fila de ítem");
  assert.deepEqual(filas[0], [TITULO, "2", "1", $(960_000), $(480_000), $(2_400_000)]);
  sinFilasTecnicas(texto);
  assert.ok(texto.includes(`Total del contrato ${$(2_400_000)}`), "el total guardado se conserva exacto");
  assert.ok(!texto.includes($(2_500_000)), "no aparece el PVP en un documento NETO");
});

test("PVP COP: UNA fila, 2 adultos a 1.000.000, 1 niño a 500.000, total 2.500.000", () => {
  const { texto, filas } = render({ items: [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000)] });
  assert.equal(filas.length, 1);
  assert.deepEqual(filas[0], [TITULO, "2", "1", $(1_000_000), $(500_000), $(2_500_000)]);
  sinFilasTecnicas(texto);
  assert.ok(texto.includes(`Total del contrato ${$(2_500_000)}`));
});

test("USD (PVP y NETO): una fila con adultos y niño", () => {
  const items = [hab(1, "Doble", 2, 1_000), nino(1, 500)];
  const pvp = render({ items, moneda: "USD" });
  assert.deepEqual(pvp.filas[0], [TITULO, "2", "1", $(1_000, "USD"), $(500, "USD"), $(2_500, "USD")]);
  sinFilasTecnicas(pvp.texto);
  const neto = render({ items, moneda: "USD", neto: 2_400, evidencia: evid(2_000, 100) });
  assert.deepEqual(neto.filas[0], [TITULO, "2", "1", $(960, "USD"), $(480, "USD"), $(2_400, "USD")]);
  sinFilasTecnicas(neto.texto);
});

test("solo adultos (sin niños): una fila con 0 niños", () => {
  const pvp = render({ items: [hab(1, "Doble", 2, 1_000_000)] });
  assert.deepEqual(pvp.filas[0], [TITULO, "2", "0", $(1_000_000), $(0), $(2_000_000)]);
  const neto = render({ items: [hab(1, "Doble", 2, 1_000_000)], neto: 1_920_000, evidencia: evid(1_600_000, 80_000) });
  assert.deepEqual(neto.filas[0], [TITULO, "2", "0", $(960_000), $(0), $(1_920_000)]);
  sinFilasTecnicas(neto.texto);
});

test("varias habitaciones de la MISMA tarifa: siguen siendo UNA fila (4 adultos + 1 niño)", () => {
  const { texto, filas } = render({ items: [hab(2, "Doble", 4, 1_000_000), nino(1, 500_000)] });
  assert.equal(filas.length, 1);
  assert.deepEqual(filas[0], [TITULO, "4", "1", $(1_000_000), $(500_000), $(4_500_000)]);
  sinFilasTecnicas(texto);
});

test("habitaciones con tarifas REALMENTE distintas: UN solo ítem (adultos contados una vez), con las tarifas desglosadas DENTRO del ítem; sin filas aparte ni promedios", () => {
  const { texto, filas, html } = render({ items: [hab(1, "Doble", 2, 1_000_000), hab(1, "Sencilla", 1, 1_300_000), nino(1, 500_000)] });
  assert.equal(filas.length, 1, "UNA sola fila de ítem, no una por tarifa");
  assert.deepEqual([filas[0][0], filas[0][1], filas[0][2], filas[0][5]], [TITULO, "3", "1", $(3_800_000)]);
  assert.ok(filas[0][3].includes(`2 × ${$(1_000_000)}`) && filas[0][3].includes(`1 × ${$(1_300_000)}`), `desglose de tarifas de adulto dentro del ítem (${filas[0][3]})`);
  assert.equal(filas[0][4], $(500_000));
  assert.equal((html.match(/data-testid="fila-paquete-turistico"/g) ?? []).length, 1);
  sinFilasTecnicas(texto);
  assert.ok(texto.includes(`Total del contrato ${$(3_800_000)}`));
});

test("NETO con tarifas de adulto distintas y evidencia guardada: UN ítem con el desglose NETO por tarifa (960.000 ×2, 1.248.000 ×1, niño 480.000) = 3.648.000", () => {
  const { filas, texto } = render({ items: [hab(1, "Doble", 2, 1_000_000), hab(1, "Sencilla", 1, 1_300_000), nino(1, 500_000)], neto: 3_648_000, evidencia: evid(3_040_000, 152_000) });
  assert.equal(filas.length, 1);
  assert.deepEqual([filas[0][1], filas[0][2], filas[0][5]], ["3", "1", $(3_648_000)]);
  assert.ok(filas[0][3].includes(`2 × ${$(960_000)}`) && filas[0][3].includes(`1 × ${$(1_248_000)}`), filas[0][3]);
  assert.equal(filas[0][4], $(480_000));
  sinFilasTecnicas(texto);
});

test("tarifas de adulto distintas + niño + noches adicionales: UN ítem de total exacto (no se adivina a qué habitación pertenece cada noche); las noches no muestran precio", () => {
  const items = [hab(1, "Doble", 2, 1_000_000), hab(1, "Sencilla", 1, 1_300_000), nino(1, 500_000),
    total("Noches adicionales · Hotel Sintético 461 · 3 pax en Doble/Sencilla · 1 noche(s) del 13 de marzo", 300_000)];
  const estancia = { ...noches2(100_000, null), noches_adicionales: 1, precio_noches: 300_000, noches: [{ fecha: "2027-03-13", vigencia_desde: "2027-03-01", vigencia_hasta: "2027-03-31", unidad: "persona", pvp_total: 300_000, lineas: [{ acomodacion: "doble", unidad: "persona", cantidad: 3, pvp_unit: 100_000 }] }] };
  const { filas, texto } = render({ items, estancia });
  assert.equal(filas.length, 1);
  assert.deepEqual(filas[0], [TITULO, "3", "1", "—", "—", $(4_100_000)]);
  assert.ok(texto.includes("no se detallan tarifas por persona"));
  sinFilasTecnicas(texto);
  assert.doesNotMatch(texto.replace(/Estancia y noches adicionales[\s\S]*$/, ""), /Noches adicionales ·/);
  assert.doesNotMatch(texto, new RegExp($(300_000).replace(/[$.]/g, "\\$&")), "ni el precio de las noches");
});

test("DATOS INVÁLIDOS (pasajeros en cero con importes): aviso accionable en lugar del ítem; NUNCA filas técnicas ni servicios con precio propio; el total sigue exacto", () => {
  const items = [hab(1, "Doble", 0, 1_000_000), servicio("Tour ciudad", 3, 100_000), total("Noches adicionales · Hotel Centro · 2 noche(s)", 300_000)];
  const { html, texto, filas } = render({ items });
  assert.equal(filas.length, 0, "sin ítem de paquete");
  assert.ok(html.includes('data-testid="paquete-error"') && html.includes('role="alert"'), "aviso accionable");
  assert.match(texto, /No se pudo presentar el detalle del paquete/);
  assert.match(texto, /Revise el contrato/);
  assert.doesNotMatch(texto, /\d+ hab |niño\(s\)/, "ninguna fila técnica");
  assert.doesNotMatch(texto, new RegExp($(100_000).replace(/[$.]/g, "\\$&")), "el servicio no muestra su precio");
  assert.doesNotMatch(texto, new RegExp($(300_000).replace(/[$.]/g, "\\$&")), "las noches no muestran su precio");
  assert.doesNotMatch(texto, /Noches adicionales ·/);
  assert.match(texto, /Total del contrato/, "el total del contrato sigue visible");
});

test("la categoría y el hotel guardados siguen en sus secciones; el plan de alimentación NO se inventa", () => {
  const hoteles = [{ id: 1, numero_contrato: "DTM-0001", nombre: "Hotel Sintético", categoria: CAT, ciudad: "Cartagena", alimentacion: null, acomodacion: null, detalle_acomodacion: "3 pax", orden: 0 }];
  const { texto } = render({ items: [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000)], hoteles });
  assert.ok(texto.includes("Servicio / Plan") && texto.includes(CAT), "la categoría sigue en «Servicio / Plan»");
  assert.ok(texto.includes(`Hotel Sintético · ${CAT}`), "el hotel guardado sigue en su tarjeta");
  assert.ok(texto.includes("Alimentación: —"), "sin plan guardado se muestra «—», nunca uno inventado");
  assert.doesNotMatch(texto, /\b(PAM|PC|PAE|Todo incluido|Desayuno)\b/);
});

test("FALLBACKS: un contrato que NO es de Programa conserva su presentación de siempre; en un Programa lo no atribuible va en UNA fila de total (sin filas técnicas, noches ni servicios con precio)", () => {
  const base = [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000)];
  // No es Programa (tipo_paquete distinto o ausente, p. ej. contratos históricos): nada cambia.
  for (const tipo of ["bloqueo", "empaquetado", null]) {
    const r = render({ items: base, venta: { tipo_paquete: tipo } });
    assert.equal(r.filas.length, 0, `tipo_paquete=${tipo}: no se pliega`);
    assert.match(r.texto, /1 hab Doble \(2 pax\)/);
    assert.match(r.texto, /1 niño\(s\)/);
  }
  // Programa con una línea de precio total que NO es de noches adicionales: una fila de total, sin tarifas inventadas.
  const conTotal = render({ items: [...base, total("Otro concepto · Hotel Centro", 300_000)] });
  assert.equal(conTotal.filas.length, 1);
  assert.deepEqual(conTotal.filas[0], [TITULO, "2", "1", "—", "—", $(2_800_000)]);
  assert.ok(conTotal.texto.includes("no se detallan tarifas por persona"));
  sinFilasTecnicas(conTotal.texto);
  assert.doesNotMatch(conTotal.texto, /Otro concepto/);
  // Programa con un servicio con precio propio: el servicio NO muestra su precio; el total del paquete lo incluye.
  const conServicio = render({ items: [...base, servicio("Tour ciudad", 3, 100_000)] });
  assert.deepEqual(conServicio.filas[0], [TITULO, "2", "1", "—", "—", $(2_800_000)]);
  assert.doesNotMatch(conServicio.texto, /Valor total\s*\$?\s*300\.000/);
  assert.ok(conServicio.texto.includes("Tour ciudad"), "el servicio sigue nombrado como incluido");
  assert.doesNotMatch(conServicio.texto, new RegExp($(100_000).replace(/[$.]/g, "\\$&")), "sin el precio del servicio");
  // NETO sin evidencia guardada (o con una base que no cuadra): una fila de total NETO, nunca tarifas repartidas en proporción al PVP.
  for (const evidencia of [undefined, evid(1_999_999, 100_000)]) {
    const r = render({ items: base, neto: 2_400_000, evidencia });
    assert.deepEqual(r.filas[0], [TITULO, "2", "1", "—", "—", $(2_400_000)]);
  }
});

// ── Hotel + vigencia con 2 noches adicionales (#461, 365): las noches van DENTRO de la única fila, atribuidas desde la foto guardada de la estancia ──
const noches2 = (adultoUnit: number, ninoUnit: number | null) => ({
  hotel_nombre: "Hotel Sintético 461", zona: null, tipo_habitacion: null, modalidad_servicios: "privado", moneda: "COP", fecha_entrada: "2027-03-10", noches_incluidas: 3, noches_adicionales: 2,
  fecha_regreso: "2027-03-15", base_vigencia_desde: "2027-03-01", base_vigencia_hasta: "2027-03-31", precio_base: 2_500_000, precio_noches: 2 * (2 * adultoUnit + (ninoUnit ?? 0)), itinerario: [],
  noches: [0, 1].map((i) => ({ fecha: `2027-03-1${3 + i}`, vigencia_desde: "2027-03-01", vigencia_hasta: "2027-04-30", unidad: "persona", pvp_total: 2 * adultoUnit + (ninoUnit ?? 0),
    lineas: [{ acomodacion: "doble", unidad: "persona", cantidad: 2, pvp_unit: adultoUnit }, ...(ninoUnit == null ? [] : [{ acomodacion: "nino", unidad: "persona", cantidad: 1, pvp_unit: ninoUnit }])] })),
});
const itemsNoches = () => [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000),
  total("Noches adicionales · Hotel Sintético 461 · 2 pax en Doble · 2 noche(s) del 13 al 14 de marzo", 400_000), total("Noches adicionales · Hotel Sintético 461 · 1 menor(es) · 2 noche(s) del 13 al 14 de marzo", 100_000)];

test("HOTEL + VIGENCIA con 2 noches adicionales — PVP: UNA fila con la tarifa por persona de la estancia completa; sin líneas «Noches adicionales» sueltas; total exacto", () => {
  const { texto, filas } = render({ items: itemsNoches(), estancia: noches2(100_000, 50_000) });
  assert.equal(filas.length, 1);
  assert.deepEqual(filas[0], [TITULO, "2", "1", $(1_200_000), $(600_000), $(3_000_000)]);
  sinFilasTecnicas(texto);
  assert.ok(texto.includes(`Total del contrato ${$(3_000_000)}`));
  assert.doesNotMatch(texto.replace(/Estancia y noches adicionales[\s\S]*$/, ""), /Noches adicionales ·/, "las noches no salen como líneas aparte (el bloque de la estancia es otra sección, sin cambios)");
});

test("HOTEL + VIGENCIA con 2 noches — NETO 2.880.000: tarifas por persona demostradas con la base guardada (adulto 1.152.000, niño 576.000)", () => {
  const { filas, texto } = render({ items: itemsNoches(), estancia: noches2(100_000, 50_000), neto: 2_880_000, evidencia: evid(2_400_000, 120_000) });
  assert.deepEqual(filas[0], [TITULO, "2", "1", $(1_152_000), $(576_000), $(2_880_000)]);
  sinFilasTecnicas(texto);
});

test("las noches adicionales NO muestran precio propio en el documento del cliente: ni líneas, ni «Valor» por noche, ni «Total noches adicionales», ni el precio base", () => {
  const { texto } = render({ items: itemsNoches(), estancia: noches2(100_000, 50_000) });
  assert.ok(texto.includes("Estancia y noches adicionales"), "el bloque de la estancia sigue (hotel, fechas, vigencia)");
  assert.doesNotMatch(texto, /Total noches adicionales/);
  assert.doesNotMatch(texto, new RegExp($(500_000).replace(/[$.]/g, "\\$&")), "ni el total de las noches");
  assert.doesNotMatch(texto, new RegExp($(250_000).replace(/[$.]/g, "\\$&")), "ni el de cada noche");
  assert.doesNotMatch(texto, /Precio base vigente/);
});

test("la foto de la estancia que NO cuadra con las líneas guardadas → una fila de total exacto (nunca se inventa una tarifa por persona)", () => {
  const { filas } = render({ items: itemsNoches(), estancia: { ...noches2(100_000, 50_000), noches: [{ lineas: [{ acomodacion: "doble", cantidad: 1, pvp_unit: 1 }] }] } });
  assert.deepEqual(filas[0], [TITULO, "2", "1", "—", "—", $(3_000_000)]);
});

test("noches adicionales SIN foto de la estancia: una fila de total, sin líneas «Noches adicionales» con precio", () => {
  const { filas, texto } = render({ items: itemsNoches() });
  assert.deepEqual(filas[0], [TITULO, "2", "1", "—", "—", $(3_000_000)]);
  assert.doesNotMatch(texto.replace(/Estancia y noches adicionales[\s\S]*$/, ""), /Noches adicionales ·/);
});

// ── Servicios adicionales de otro proveedor (migración 367): el documento los describe como INCLUIDOS, sin precio propio; UN solo ítem; total exacto ───────────────────────────────
const servicioPrograma = (nombre: string, pax: number, pvp: number): Item => ({ id: ++seq, numero_contrato: "DTM-0001", descripcion: `Servicio · ${nombre} · ${pax} pax`, adultos: 1, ninos: 0, tarifa_adulto: pvp, tarifa_nino: 0, orden: 100 + seq, modo_precio: "por_persona", valor_total: null });

test("SERVICIOS ADICIONALES — PVP: programa base 2.500.000 + asistencia 150.000 + tour 300.000 = 2.950.000; UN ítem con tarifas por persona que INCLUYEN los servicios (adulto 1.150.000, niño 650.000), servicios descritos como incluidos y SIN precio propio (ronda 16: antes era una fila de total)", () => {
  const { texto, filas } = render({ items: [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000), servicioPrograma("Asistencia médica", 3, 150_000), servicioPrograma("Tour a las islas", 3, 300_000)] });
  assert.equal(filas.length, 1, "UN solo ítem «Paquete Turístico»");
  assert.deepEqual(filas[0].slice(0, 3), [TITULO, "2", "1"], "adultos y niños una sola vez");
  assert.equal(filas[0][5], $(2_950_000), "el total exacto incluye los servicios");
  assert.deepEqual(filas[0].slice(3), [$(1_150_000), $(650_000), $(2_950_000)], "cada clase paga su tarifa + la asistencia (50.000) + el tour (100.000) por persona; 2×1.150.000 + 650.000 = total exacto");
  assert.match(texto, /Asistencia médica/); assert.match(texto, /Tour a las islas/);
  assert.ok(!texto.includes($(150_000)) && !texto.includes($(300_000)), "los servicios NO muestran su propio precio");
  assert.ok(texto.includes(`Total del contrato ${$(2_950_000)}`));
  sinFilasTecnicas(texto);
});

test("SERVICIOS ADICIONALES — NETO B2B: comisión SOLO sobre el programa base; el comprador paga 2.950.000 − 100.000 = 2.850.000 en UN ítem; los servicios sin precio", () => {
  const { texto, filas } = render({ items: [hab(1, "Doble", 2, 1_000_000), nino(1, 500_000), servicioPrograma("Asistencia médica", 3, 150_000), servicioPrograma("Tour a las islas", 3, 300_000)], neto: 2_850_000, evidencia: evid(2_000_000, 100_000) });
  assert.equal(filas.length, 1);
  assert.equal(filas[0][5], $(2_850_000));
  assert.ok(texto.includes(`Total del contrato ${$(2_850_000)}`));
  assert.ok(!texto.includes($(2_950_000)), "no aparece el PVP en un documento NETO");
  assert.ok(!texto.includes($(150_000)) && !texto.includes($(300_000)));
  sinFilasTecnicas(texto);
});

// ── Resumen «Asistencia Médica» = cobertura PERSISTIDA al reservar (cierre de la ronda 9) ────────────────────────────────────────────────────────────────────────────────────────────
// El documento lee SOLO `ventas.asistencia_medica`; nunca la deduce de los ítems ni del catálogo de hoy. La reserva la persiste (asistencia agregada, incluida en el precio base) o la deja sin marcar.
const pill = (texto: string) => (texto.match(/Asistencia Médica\s+(Sí|No)(?![\p{L}])/u) ?? [])[1];
const seccionServicios = (texto: string) => (texto.match(/Servicios incluidos(.*?)(?:El valor de estos servicios|Condiciones de pago|CONTRATO DE PRESTACIÓN)/) ?? [])[1] ?? "";

test("ASISTENCIA AGREGADA (persistida): el resumen dice «Sí» y «Servicios incluidos» lista la asistencia — ya no se contradicen", () => {
  const { texto } = render({ items: [total("Paquete Turístico", 2_650_000), servicio("[461] Asistencia médica", 3, 150_000)], venta: { asistencia_medica: true } });
  assert.equal(pill(texto), "Sí");
  assert.match(seccionServicios(texto), /Asistencia médica/);
});

test("ASISTENCIA INCLUIDA EN EL PRECIO BASE (persistida, sin línea de servicio aparte): el resumen dice «Sí» y no hay ningún servicio con precio", () => {
  const { texto } = render({ items: [total("Paquete Turístico", 2_500_000)], venta: { asistencia_medica: true } });
  assert.equal(pill(texto), "Sí");
  assert.doesNotMatch(texto, /Servicios incluidos/, "sin servicios adicionales no hay sección de servicios");
});

test("SIN ASISTENCIA: el resumen dice «No» y ningún servicio listado es una asistencia (un tour sí puede estar)", () => {
  const { texto } = render({ items: [total("Paquete Turístico", 2_800_000), servicio("[461] Tour a las islas", 3, 300_000)], venta: { asistencia_medica: false } });
  assert.equal(pill(texto), "No");
  assert.doesNotMatch(seccionServicios(texto), /asistencia/i);
  assert.match(seccionServicios(texto), /Tour a las islas/);
});

test("CONTRATO HISTÓRICO sin dato guardado (null): «No», sin deducirlo del catálogo ni de las líneas — no se reescribe ni se infiere nada", () => {
  const { texto } = render({ items: [total("Paquete Turístico", 2_500_000)], venta: { asistencia_medica: null } });
  assert.equal(pill(texto), "No");
});

// ── «Condiciones de pago» en pantallas angostas (cierre de la ronda 9) ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Medido en navegador real a 390 px: con `min-w-[520px]` el contenedor (318 px) escondía «Condición» y «Pago mínimo»; se podía deslizar con el dedo pero NO era visible ni con teclado. Ahora la tabla se ajusta.
const COND = {
  hayCondiciones: true, restringidas: [], resumen: null, minimoAcordado: null, minimoNoVerificable: false,
  filas: [{ key: "programa", referencia: "[461] E1 - SALIDA COP precio de venta del proveedor", nombreComponente: "Programa", condicionTexto: "Condición estándar", condicionDetalle: null, fechaLimite: null, exigido: 753_750, moneda: "COP" }],
};
test("CONDICIONES DE PAGO: la tabla ya no impone un ancho mínimo (se ajusta a 390 px), el monto del pago mínimo no se parte y el contenedor con desplazamiento queda solo como red de seguridad", () => {
  const { html } = render({ items: [total("Paquete Turístico", 2_500_000)], venta: { estado: "pendiente" }, ...({ } as object) });
  assert.doesNotMatch(html, /Condiciones de pago/, "sin condiciones congeladas no se renderiza la sección");
  const props = { venta: { ...ventaBase, estado: "pendiente" }, pasajeros: [], hoteles: [], vuelos: [], items: [total("Paquete Turístico", 2_500_000)], totalPagado: 0, agencia: AGENCIA_PRUEBA, condiciones: COND, habitacionesBernalo: [], netoTotalExigible: null };
  const h = renderToStaticMarkup(createElement(ContratoDocumento as ComponentType<Record<string, unknown>>, props));
  const ini = h.indexOf("Condiciones de pago"); const seccion = h.slice(ini, h.indexOf("CONTRATO DE PRESTACIÓN", ini));
  assert.match(seccion, /<th[^>]*>Componente<\/th>/); assert.match(seccion, /<th[^>]*>Condición<\/th>/); assert.match(seccion, /<th[^>]*>Pago mínimo<\/th>/);
  assert.doesNotMatch(seccion, /min-w-\[/, "sin ancho mínimo que fuerce el desplazamiento horizontal");
  assert.match(seccion, /overflow-x-auto/, "se conserva el contenedor con desplazamiento como red de seguridad");
  assert.match(seccion, /<td[^>]*whitespace-nowrap[^>]*>\s*\$\s?753\.750\s*<\/td>/, "el monto del pago mínimo no se parte en dos líneas");
  assert.match(seccion, /<td[^>]*break-words[^>]*>\s*\[461\] E1 - SALIDA COP precio de venta del proveedor/, "el nombre largo del componente se parte en lugar de ensanchar la tabla");
});
