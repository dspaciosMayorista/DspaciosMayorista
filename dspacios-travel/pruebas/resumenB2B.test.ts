// Resumen B2B (Dashboard → Ventas, botón "Resumen B2B") — reglas puras de
// lib/finanzas/resumenB2B.ts. Cubre los puntos pedidos por el dueño:
//  · Facturación conserva UNA venta por contrato bajo ventas.aliado_id;
//  · Comisión atribuye cada comisión PVP al aliado_id de SU fila registrada
//    (dos beneficiarios de un mismo contrato reciben su propio importe) y
//    cuenta la comisión NETO una sola vez, usando siempre la comisión
//    generada ANTES de retención como criterio común;
//  · el orden por facturación puede ser distinto al orden por comisión;
//  · los filtros y A–Z/Z–A funcionan en las dos pestañas;
//  · el formato de importes en USD conserva los centavos.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agruparComisionB2B,
  agruparFacturacionB2B,
  aniosDisponibles,
  aplicarFiltrosComunes,
  construirComisionB2B,
  construirFacturacionB2B,
  esContratoAnuladoOCancelado,
  ordenarRanking,
  paginar,
  type AliadoCatalogoRaw,
  type VentaB2BRaw,
} from "@/lib/finanzas/resumenB2B";
import { formatMonedaDocumento } from "@/lib/utils";
import type { FilaComisionB2B } from "@/lib/finanzas/comisionB2B";

const catalogo = (aliados: AliadoCatalogoRaw[]) => new Map(aliados.map((a) => [a.id, a]));
const porContrato = (filas: (FilaComisionB2B & { numero_contrato: string })[]) => {
  const m = new Map<string, FilaComisionB2B[]>();
  for (const f of filas) {
    const arr = m.get(f.numero_contrato) ?? [];
    arr.push(f);
    m.set(f.numero_contrato, arr);
  }
  return m;
};
const filaB2B = (extra: Partial<FilaComisionB2B & { numero_contrato: string }>): FilaComisionB2B & { numero_contrato: string } => ({
  id: 1, numero_contrato: "00-0001", precio_venta: 1_000_000, base_comision: null, base_explicita: true,
  comision_valor: null, pct_comision: 0.1, recobro_total: 0, pct_recobro_aliado: 0,
  aplica_retencion: false, pct_retencion: 0, estado: "pendiente", descontada_en_precio: false, aliado_id: null,
  ...extra,
});
const venta = (extra: Partial<VentaB2BRaw>): VentaB2BRaw => ({
  numero_contrato: "00-0001", aliado_id: 1, moneda: "COP", precio_venta: 1_000_000, estado: "confirmado",
  fecha_venta: "2026-03-10", comision_estado: null, comision_b2b: null, ...extra,
});

// ── esContratoAnuladoOCancelado ───────────────────────────────────────────
test("excluye anulado/anulada/cancelado/cancelada, sin importar mayúsculas", () => {
  for (const e of ["anulado", "ANULADA", "cancelado", "Cancelada "]) assert.equal(esContratoAnuladoOCancelado(e), true);
  for (const e of ["confirmado", "activo", "pendiente", null, undefined, ""]) assert.equal(esContratoAnuladoOCancelado(e), false);
});

// ── Facturación: una venta por contrato, bajo ventas.aliado_id ───────────
test("Facturación: descarta sin aliado_id, anulado/cancelado, y aliado fuera de catálogo", () => {
  const cat = catalogo([{ id: 1, nombre: "Viajes ACME", tipo: "agencia" }]);
  const ventas = [
    venta({ numero_contrato: "A", aliado_id: null }),
    venta({ numero_contrato: "B", estado: "anulada" }),
    venta({ numero_contrato: "C", estado: "cancelado" }),
    venta({ numero_contrato: "D", aliado_id: 99 }), // sin ficha en el catálogo
    venta({ numero_contrato: "E" }),
  ];
  const filas = construirFacturacionB2B(ventas, cat);
  assert.deepEqual(filas.map((f) => f.numeroContrato), ["E"]);
});

test("Facturación: una fila por contrato, con el total exigible (precio_venta) y la fecha de venta", () => {
  const cat = catalogo([{ id: 1, nombre: "Viajes ACME", tipo: "agencia" }]);
  const ventas = [venta({ precio_venta: 1_234_000, fecha_venta: "2026-05-02" })];
  const [f] = construirFacturacionB2B(ventas, cat);
  assert.equal(f.aliadoId, 1);
  assert.equal(f.totalExigible, 1_234_000);
  assert.equal(f.fechaVenta, "2026-05-02");
});

// ── Comisión: atribución por beneficiario ─────────────────────────────────
test("Comisión PVP: dos beneficiarios de UN mismo contrato reciben su propio importe (20 y 10), antes de retención", () => {
  const cat = catalogo([
    { id: 101, nombre: "Beneficiario A", tipo: "agencia" },
    { id: 102, nombre: "Beneficiario B", tipo: "freelance" },
  ]);
  const ventas = [venta({ numero_contrato: "00-0002", aliado_id: 101 })];
  const b2b = porContrato([
    // Fila 1: base 200 × 10% = 20 de comisión. Con retención del 11%
    // configurada (totalPagar sería 17,8) para probar que el criterio común
    // es ANTES de retención: debe seguir siendo 20, no 17,8.
    filaB2B({ id: 10, numero_contrato: "00-0002", aliado_id: 101, base_comision: 200, base_explicita: true, pct_comision: 0.1, aplica_retencion: true, pct_retencion: 0.11 }),
    // Fila 2: beneficiario DISTINTO (102), base 100 × 10% = 10.
    filaB2B({ id: 11, numero_contrato: "00-0002", aliado_id: 102, base_comision: 100, base_explicita: true, pct_comision: 0.1 }),
  ]);
  const atribuciones = construirComisionB2B(ventas, b2b, cat);
  assert.equal(atribuciones.length, 2, "una atribución por fila/beneficiario, no una por contrato");
  const porAliado = new Map(atribuciones.map((a) => [a.aliadoId, a.comision]));
  assert.equal(porAliado.get(101), 20, "beneficiario A recibe exactamente 20 (antes de retención)");
  assert.equal(porAliado.get(102), 10, "beneficiario B recibe exactamente 10");
  assert.ok(atribuciones.every((a) => a.modalidad === "pvp"));

  const ranking = agruparComisionB2B(atribuciones);
  const total101 = ranking.find((r) => r.aliadoId === 101)!;
  const total102 = ranking.find((r) => r.aliadoId === 102)!;
  assert.equal(total101.totalComision, 20);
  assert.equal(total102.totalComision, 10);
});

test("Comisión PVP: una fila sin aliado_id propio (dato legado) cae al aliado de la venta", () => {
  const cat = catalogo([{ id: 1, nombre: "Viajes ACME", tipo: "agencia" }]);
  const ventas = [venta({ aliado_id: 1 })];
  const b2b = porContrato([filaB2B({ id: 10, numero_contrato: "00-0001", aliado_id: null, base_comision: 500_000, base_explicita: true, pct_comision: 0.1 })]);
  const [a] = construirComisionB2B(ventas, b2b, cat);
  assert.equal(a.aliadoId, 1);
  assert.equal(a.comision, 50_000);
});

test("Comisión PVP: una venta SIN aliado en la cabecera (ventas.aliado_id null) aun así se atribuye si su fila trae un aliado_id propio válido — y queda fuera de Facturación", () => {
  const cat = catalogo([{ id: 201, nombre: "Agencia Sol", tipo: "agencia" }]);
  const ventaSinCabecera = venta({ numero_contrato: "00-0001", aliado_id: null, estado: "confirmado", precio_venta: 5_000_000, fecha_venta: "2024-07-15" });
  const b2b = porContrato([filaB2B({ id: 10, numero_contrato: "00-0001", aliado_id: 201, base_comision: 1_200_000, base_explicita: true, pct_comision: 0.1 })]);

  const comision = construirComisionB2B([ventaSinCabecera], b2b, cat);
  assert.equal(comision.length, 1, "aparece UNA vez en Comisión");
  assert.equal(comision[0].aliadoId, 201);
  assert.equal(comision[0].aliadoNombre, "Agencia Sol");
  assert.equal(comision[0].comision, 120_000);
  assert.equal(comision[0].modalidad, "pvp");

  const facturacion = construirFacturacionB2B([ventaSinCabecera], cat);
  assert.deepEqual(facturacion, [], "sin aliado en la cabecera, Facturación no tiene a quién atribuirle el contrato");
});

test("Comisión NETO: una venta SIN aliado en la cabecera NO se atribuye (a diferencia de PVP, NETO necesita el aliado de la venta)", () => {
  const cat = catalogo([{ id: 201, nombre: "Agencia Sol", tipo: "agencia" }]);
  const ventaNetaSinCabecera = venta({ aliado_id: null, comision_estado: "descontada", comision_b2b: 90_000 });
  const comision = construirComisionB2B([ventaNetaSinCabecera], new Map(), cat);
  assert.deepEqual(comision, [], "NETO nunca se adivina sin ventas.aliado_id");
});

test("aniosDisponibles: el año de un contrato sin aliado en la cabecera existe solo en Comisión — la unión de los dos rankings lo conserva", () => {
  const cat = catalogo([
    { id: 201, nombre: "Agencia Sol", tipo: "agencia" },
    { id: 101, nombre: "Beneficiario A", tipo: "agencia" },
  ]);
  const ventas = [
    venta({ numero_contrato: "00-0001", aliado_id: null, fecha_venta: "2024-07-15" }), // sin cabecera, año exclusivo de Comisión
    venta({ numero_contrato: "00-0002", aliado_id: 101, fecha_venta: "2026-01-10" }),
  ];
  const b2b = porContrato([
    filaB2B({ id: 1, numero_contrato: "00-0001", aliado_id: 201, base_comision: 1_200_000, base_explicita: true, pct_comision: 0.1 }),
    filaB2B({ id: 2, numero_contrato: "00-0002", aliado_id: 101, base_comision: 100_000, base_explicita: true, pct_comision: 0.1 }),
  ]);
  const facturacion = construirFacturacionB2B(ventas, cat);
  const comision = construirComisionB2B(ventas, b2b, cat);
  assert.deepEqual(aniosDisponibles(facturacion), [2026], "2024 no existe en Facturación (el contrato sin cabecera no entra ahí)");
  assert.deepEqual(aniosDisponibles(comision), [2026, 2024], "2024 SÍ existe en Comisión");
  assert.deepEqual(aniosDisponibles([...facturacion, ...comision]), [2026, 2024], "el filtro de año del modal debe usar la unión de los dos — 2024 no se puede perder");
});

test("Comisión PVP sin fila aliados_b2b todavía ('por definir'): no produce ninguna atribución, no se inventa", () => {
  const cat = catalogo([{ id: 1, nombre: "Viajes ACME", tipo: "agencia" }]);
  const atribuciones = construirComisionB2B([venta({})], new Map(), cat);
  assert.deepEqual(atribuciones, []);
});

test("Comisión NETO: se atribuye UNA SOLA VEZ al aliado de la venta — NUNCA se suma además ninguna fila aliados_b2b del contrato (no duplica)", () => {
  const cat = catalogo([{ id: 1, nombre: "Viajes ACME", tipo: "agencia" }]);
  // Caso real documentado en #38: una venta NETO puede tener además una fila
  // aliados_b2b histórica ("NETO · revisión manual") que NO debe sumarse.
  const b2b = porContrato([
    filaB2B({ id: 10, numero_contrato: "00-0001", aliado_id: 1, pct_comision: 0.1, base_comision: 1_000_000, base_explicita: true, estado: "pagada" }),
  ]);
  const ventaNeta = venta({ comision_estado: "descontada", comision_b2b: 90_000, precio_venta: 910_000 });
  const atribuciones = construirComisionB2B([ventaNeta], b2b, cat);
  assert.equal(atribuciones.length, 1, "UNA sola atribución por contrato NETO, nunca una por cada fila aliados_b2b");
  assert.equal(atribuciones[0].modalidad, "neto");
  assert.equal(atribuciones[0].comision, 90_000, "debe ser EXACTAMENTE el descuento de ventas.comision_b2b, no + la fila histórica");

  const facturacion = construirFacturacionB2B([ventaNeta], cat);
  assert.equal(facturacion[0].totalExigible, 910_000, "el total exigible es precio_venta, ya neto de la comisión");
});

test("comision_b2b negativo o nulo en NETO no produce comisión negativa", () => {
  const cat = catalogo([{ id: 1, nombre: "Viajes ACME", tipo: "agencia" }]);
  const [a] = construirComisionB2B([venta({ comision_estado: "descontada", comision_b2b: null })], new Map(), cat);
  assert.equal(a.comision, 0);
  const [b] = construirComisionB2B([venta({ numero_contrato: "00-0002", comision_estado: "descontada", comision_b2b: -5 })], new Map(), cat);
  assert.equal(b.comision, 0);
});

test("agruparComisionB2B cuenta contratos DISTINTOS — dos filas del mismo contrato para el mismo aliado no duplican el conteo", () => {
  const cat = catalogo([{ id: 1, nombre: "Viajes ACME", tipo: "agencia" }]);
  const ventas = [venta({ numero_contrato: "X1" }), venta({ numero_contrato: "X2" })];
  const b2b = porContrato([
    filaB2B({ id: 1, numero_contrato: "X1", aliado_id: 1, base_comision: 100, base_explicita: true, pct_comision: 0.1 }),
    filaB2B({ id: 2, numero_contrato: "X1", aliado_id: 1, base_comision: 50, base_explicita: true, pct_comision: 0.1 }),
    filaB2B({ id: 3, numero_contrato: "X2", aliado_id: 1, base_comision: 100, base_explicita: true, pct_comision: 0.1 }),
  ]);
  const atribuciones = construirComisionB2B(ventas, b2b, cat);
  const [row] = agruparComisionB2B(atribuciones);
  assert.equal(row.contratos, 2, "X1 aporta 2 filas pero es 1 solo contrato; X2 es otro — total 2");
});

// ── filtros compartidos ────────────────────────────────────────────────────
function datasetFacturacion() {
  const cat = catalogo([
    { id: 1, nombre: "Viajes ACME", tipo: "agencia" },
    { id: 2, nombre: "María Pérez", tipo: "freelance" },
  ]);
  const ventas = [
    venta({ numero_contrato: "A1", aliado_id: 1, moneda: "COP", fecha_venta: "2026-01-15", precio_venta: 2_000_000 }),
    venta({ numero_contrato: "A2", aliado_id: 1, moneda: "COP", fecha_venta: "2026-02-20", precio_venta: 1_000_000 }),
    venta({ numero_contrato: "A3", aliado_id: 1, moneda: "USD", fecha_venta: "2026-02-20", precio_venta: 500 }),
    venta({ numero_contrato: "M1", aliado_id: 2, moneda: "COP", fecha_venta: "2026-02-05", precio_venta: 3_000_000, comision_estado: "descontada", comision_b2b: 300_000 }),
  ];
  return construirFacturacionB2B(ventas, cat);
}

test("aplicarFiltrosComunes: filtra por moneda (COP vs USD) — nunca mezcla totales de las dos", () => {
  const filas = datasetFacturacion();
  const cop = aplicarFiltrosComunes(filas, { moneda: "COP" });
  const usd = aplicarFiltrosComunes(filas, { moneda: "USD" });
  assert.deepEqual(cop.map((f) => f.numeroContrato).sort(), ["A1", "A2", "M1"]);
  assert.deepEqual(usd.map((f) => f.numeroContrato), ["A3"]);
});

test("aplicarFiltrosComunes: filtra por año y mes (fecha_venta)", () => {
  const filas = datasetFacturacion();
  const ene = aplicarFiltrosComunes(filas, { moneda: "COP", anio: 2026, mes: 1 });
  assert.deepEqual(ene.map((f) => f.numeroContrato), ["A1"]);
  const feb = aplicarFiltrosComunes(filas, { moneda: "COP", anio: 2026, mes: 2 });
  assert.deepEqual(feb.map((f) => f.numeroContrato).sort(), ["A2", "M1"]);
  const otroAnio = aplicarFiltrosComunes(filas, { moneda: "COP", anio: 2025 });
  assert.equal(otroAnio.length, 0);
});

test("aplicarFiltrosComunes: filtra por tipo de aliado (agencia/freelance) y por modalidad (PVP/NETO)", () => {
  const filas = datasetFacturacion();
  const agencias = aplicarFiltrosComunes(filas, { moneda: "COP", tipoAliado: "agencia" });
  assert.deepEqual(agencias.map((f) => f.numeroContrato).sort(), ["A1", "A2"]);
  const freelance = aplicarFiltrosComunes(filas, { moneda: "COP", tipoAliado: "freelance" });
  assert.deepEqual(freelance.map((f) => f.numeroContrato), ["M1"]);
  const neto = aplicarFiltrosComunes(filas, { moneda: "COP", modalidad: "neto" });
  assert.deepEqual(neto.map((f) => f.numeroContrato), ["M1"]);
  const pvp = aplicarFiltrosComunes(filas, { moneda: "COP", modalidad: "pvp" });
  assert.deepEqual(pvp.map((f) => f.numeroContrato).sort(), ["A1", "A2"]);
});

test("aplicarFiltrosComunes: busqueda por nombre del aliado, sin tildes/mayúsculas, parcial", () => {
  const filas = datasetFacturacion();
  const r1 = aplicarFiltrosComunes(filas, { moneda: "COP", busqueda: "maria perez" });
  assert.deepEqual(r1.map((f) => f.numeroContrato), ["M1"]);
  const r2 = aplicarFiltrosComunes(filas, { moneda: "COP", busqueda: "acme" });
  assert.deepEqual(r2.map((f) => f.numeroContrato).sort(), ["A1", "A2"]);
  const r3 = aplicarFiltrosComunes(filas, { moneda: "COP", busqueda: "" });
  assert.equal(r3.length, 3, "búsqueda vacía no filtra nada");
});

test("aplicarFiltrosComunes funciona igual sobre las atribuciones de Comisión (mismo shape de filtro)", () => {
  const cat = catalogo([{ id: 1, nombre: "Viajes ACME", tipo: "agencia" }, { id: 2, nombre: "María Pérez", tipo: "freelance" }]);
  const ventas = [
    venta({ numero_contrato: "A1", aliado_id: 1, fecha_venta: "2026-01-15" }),
    venta({ numero_contrato: "M1", aliado_id: 2, fecha_venta: "2026-02-05", comision_estado: "descontada", comision_b2b: 10_000 }),
  ];
  const b2b = porContrato([filaB2B({ id: 1, numero_contrato: "A1", aliado_id: 1, base_comision: 100_000, base_explicita: true, pct_comision: 0.1 })]);
  const atribuciones = construirComisionB2B(ventas, b2b, cat);
  const neto = aplicarFiltrosComunes(atribuciones, { moneda: "COP", modalidad: "neto" });
  assert.deepEqual(neto.map((a) => a.numeroContrato), ["M1"]);
});

// ── Agrupación + orden puede diferir entre pestañas ───────────────────────
test("facturación y comisión agrupan por aliado y su orden por importe puede ser distinto", () => {
  const cat = catalogo([
    { id: 1, nombre: "Aliado Grande", tipo: "agencia" },
    { id: 2, nombre: "Aliado Chico", tipo: "agencia" },
  ]);
  // Aliado Grande: factura más (2.000.000) pero con 0% de comisión.
  // Aliado Chico: factura menos (500.000) pero con una comisión alta (40%).
  const ventas = [
    venta({ numero_contrato: "G1", aliado_id: 1, precio_venta: 2_000_000 }),
    venta({ numero_contrato: "C1", aliado_id: 2, precio_venta: 500_000 }),
  ];
  const b2b = porContrato([
    filaB2B({ id: 1, numero_contrato: "G1", aliado_id: 1, pct_comision: 0, base_comision: 2_000_000, base_explicita: true }),
    filaB2B({ id: 2, numero_contrato: "C1", aliado_id: 2, pct_comision: 0.4, base_comision: 500_000, base_explicita: true }),
  ]);
  const facturacion = ordenarRanking(agruparFacturacionB2B(construirFacturacionB2B(ventas, cat)), "importe_desc", (r) => r.total, (r) => r.aliadoNombre);
  const comision = ordenarRanking(agruparComisionB2B(construirComisionB2B(ventas, b2b, cat)), "importe_desc", (r) => r.totalComision, (r) => r.aliadoNombre);

  assert.deepEqual(facturacion.map((r) => r.aliadoNombre), ["Aliado Grande", "Aliado Chico"]);
  assert.deepEqual(comision.map((r) => r.aliadoNombre), ["Aliado Chico", "Aliado Grande"], "el orden por comisión es distinto al de facturación");
});

test("comisión: desglose PVP vs NETO por aliado ('cuánto corresponde a cada modalidad')", () => {
  const cat = catalogo([{ id: 1, nombre: "Aliado Mixto", tipo: "agencia" }]);
  const ventas = [
    venta({ numero_contrato: "P1", aliado_id: 1, precio_venta: 1_000_000 }),
    venta({ numero_contrato: "N1", aliado_id: 1, precio_venta: 900_000, comision_estado: "descontada", comision_b2b: 90_000 }),
  ];
  const b2b = porContrato([filaB2B({ id: 1, numero_contrato: "P1", aliado_id: 1, pct_comision: 0.1, base_comision: 1_000_000, base_explicita: true })]);
  const [row] = agruparComisionB2B(construirComisionB2B(ventas, b2b, cat));
  assert.equal(row.comisionPvp, 100_000);
  assert.equal(row.comisionNeto, 90_000);
  assert.equal(row.totalComision, 190_000);
  assert.equal(row.contratos, 2);
});

// ── Orden A–Z / Z–A funciona en las dos pestañas ──────────────────────────
test("ordenarRanking: importe asc/desc y nombre A-Z/Z-A, en facturación y comisión", () => {
  const cat = catalogo([
    { id: 1, nombre: "Beta", tipo: "agencia" },
    { id: 2, nombre: "Alfa", tipo: "agencia" },
    { id: 3, nombre: "Gamma", tipo: "agencia" },
  ]);
  const ventas = [
    venta({ numero_contrato: "B1", aliado_id: 1, precio_venta: 200 }),
    venta({ numero_contrato: "A1", aliado_id: 2, precio_venta: 300 }),
    venta({ numero_contrato: "G1", aliado_id: 3, precio_venta: 100 }),
  ];
  const fact = agruparFacturacionB2B(construirFacturacionB2B(ventas, cat));
  const com = agruparComisionB2B(construirComisionB2B(ventas, new Map(), cat));

  assert.deepEqual(ordenarRanking(fact, "importe_desc", (r) => r.total, (r) => r.aliadoNombre).map((r) => r.aliadoNombre), ["Alfa", "Beta", "Gamma"]);
  assert.deepEqual(ordenarRanking(fact, "importe_asc", (r) => r.total, (r) => r.aliadoNombre).map((r) => r.aliadoNombre), ["Gamma", "Beta", "Alfa"]);
  assert.deepEqual(ordenarRanking(fact, "nombre_asc", (r) => r.total, (r) => r.aliadoNombre).map((r) => r.aliadoNombre), ["Alfa", "Beta", "Gamma"]);
  assert.deepEqual(ordenarRanking(fact, "nombre_desc", (r) => r.total, (r) => r.aliadoNombre).map((r) => r.aliadoNombre), ["Gamma", "Beta", "Alfa"]);
  // Misma capacidad de orden en la pestaña de Comisión (aunque esté vacía en importe, el orden por nombre no depende del importe).
  assert.deepEqual(ordenarRanking(com, "nombre_asc", (r) => r.totalComision, (r) => r.aliadoNombre).map((r) => r.aliadoNombre), []);
});

test("ordenarRanking de Comisión con importes reales: A-Z/Z-A y mayor/menor", () => {
  const cat = catalogo([
    { id: 1, nombre: "Beta", tipo: "agencia" },
    { id: 2, nombre: "Alfa", tipo: "agencia" },
    { id: 3, nombre: "Gamma", tipo: "agencia" },
  ]);
  const ventas = [venta({ numero_contrato: "B1", aliado_id: 1 }), venta({ numero_contrato: "A1", aliado_id: 2 }), venta({ numero_contrato: "G1", aliado_id: 3 })];
  const b2b = porContrato([
    filaB2B({ id: 1, numero_contrato: "B1", aliado_id: 1, base_comision: 200, base_explicita: true, pct_comision: 0.1 }),
    filaB2B({ id: 2, numero_contrato: "A1", aliado_id: 2, base_comision: 300, base_explicita: true, pct_comision: 0.1 }),
    filaB2B({ id: 3, numero_contrato: "G1", aliado_id: 3, base_comision: 100, base_explicita: true, pct_comision: 0.1 }),
  ]);
  const com = agruparComisionB2B(construirComisionB2B(ventas, b2b, cat));
  assert.deepEqual(ordenarRanking(com, "importe_desc", (r) => r.totalComision, (r) => r.aliadoNombre).map((r) => r.aliadoNombre), ["Alfa", "Beta", "Gamma"]);
  assert.deepEqual(ordenarRanking(com, "importe_asc", (r) => r.totalComision, (r) => r.aliadoNombre).map((r) => r.aliadoNombre), ["Gamma", "Beta", "Alfa"]);
  assert.deepEqual(ordenarRanking(com, "nombre_asc", (r) => r.totalComision, (r) => r.aliadoNombre).map((r) => r.aliadoNombre), ["Alfa", "Beta", "Gamma"]);
  assert.deepEqual(ordenarRanking(com, "nombre_desc", (r) => r.totalComision, (r) => r.aliadoNombre).map((r) => r.aliadoNombre), ["Gamma", "Beta", "Alfa"]);
});

// ── Paginación: 10 por página ──────────────────────────────────────────────
test("paginar: 10 por página, acota la página pedida al rango válido", () => {
  const filas = Array.from({ length: 23 }, (_, i) => i);
  const p1 = paginar(filas, 1, 10);
  assert.deepEqual(p1.filas, filas.slice(0, 10));
  assert.equal(p1.totalPaginas, 3);
  assert.equal(p1.total, 23);
  const p3 = paginar(filas, 3, 10);
  assert.deepEqual(p3.filas, filas.slice(20, 23));
  assert.equal(p3.filas.length, 3);
  const masAlla = paginar(filas, 99, 10);
  assert.equal(masAlla.pagina, 3, "una página fuera de rango se acota a la última");
  const vacio = paginar<number>([], 1, 10);
  assert.equal(vacio.totalPaginas, 1);
  assert.deepEqual(vacio.filas, []);
});

// ── Años disponibles ────────────────────────────────────────────────────────
test("aniosDisponibles: únicos, descendente, ignora fechas vacías", () => {
  const cat = catalogo([{ id: 1, nombre: "X", tipo: "agencia" }]);
  const ventas = [
    venta({ numero_contrato: "1", fecha_venta: "2025-05-01" }),
    venta({ numero_contrato: "2", fecha_venta: "2026-01-01" }),
    venta({ numero_contrato: "3", fecha_venta: "2026-06-01" }),
    venta({ numero_contrato: "4", fecha_venta: null }),
  ];
  assert.deepEqual(aniosDisponibles(construirFacturacionB2B(ventas, cat)), [2026, 2025]);
});

// ── Formato de importes en USD (con centavos) ─────────────────────────────
test("formatMonedaDocumento en USD conserva los centavos: 30,50 se ve como 30,50 (no se redondea a 30 ni a 31)", () => {
  const texto = formatMonedaDocumento(30.5, "USD");
  assert.match(texto, /^USD \$/);
  assert.match(texto, /30[.,]50$/, `se esperaban los centavos ,50 preservados; se obtuvo "${texto}"`);
  assert.doesNotMatch(texto, /\$30$/, "no debe redondear hacia abajo perdiendo los centavos");
  assert.doesNotMatch(texto, /\$31/, "no debe redondear hacia arriba");
});

test("formatMonedaDocumento en COP sigue sin centavos (idéntico a formatMoneda)", () => {
  const texto = formatMonedaDocumento(1_250_000, "COP");
  assert.doesNotMatch(texto, /[.,]\d{2}$/, "COP no muestra centavos");
});
