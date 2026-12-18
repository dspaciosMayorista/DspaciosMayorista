// #461 — comisión del aliado = comisión base del programa (base comisionable del proveedor × % × participación) + participación del 50 % en la GANANCIA de los servicios (otra base, otro cálculo).
// Importes calculados a mano. Ejemplo del dueño: servicio 100.000 → venta 125.000 → ganancia 25.000 → aliado 12.500; comisión del programa 100.000 → total 112.500.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calcularComisionB2BPrograma, conParticipacionServicios, calcularComisionProgramaVigente } from "../lib/programas/comisionB2BPrograma.ts";
import { liquidarServiciosPrograma, PARTICIPACION_ALIADO_SERVICIOS } from "../lib/programas/serviciosAdicionales461.ts";
import { PCT_PARTICIPACION_SERVICIOS_B2B } from "../lib/reservar/comisionProgramaReserva.ts";

const base = calcularComisionProgramaVigente({ base: 2_000_000, pctProveedorPrograma: 10, pctParticipacionPrograma: 0.5, moneda: "COP", modoPrecio: "salida" });

test("la comisión base del programa NO cambia: 2.000.000 × 10 % × 0,5 = 100.000", () => {
  assert.equal(calcularComisionB2BPrograma(2_000_000, 10, 0.5, "COP"), 100_000);
  assert.equal(base.importe, 100_000);
});

test("ejemplo del dueño: 100.000 + 12.500 = 112.500 TOTAL; en NETO el comprador paga 2.625.000 − 112.500 = 2.512.500; en PVP paga 2.625.000 y 112.500 quedan pendientes", () => {
  const c = conParticipacionServicios(base, { ganancia: 25_000, participacion: 12_500, pct: PCT_PARTICIPACION_SERVICIOS_B2B }, "COP");
  assert.deepEqual([c.importePrograma, c.importeServicios, c.gananciaServicios, c.pctParticipacionServicios, c.importe], [100_000, 12_500, 25_000, 0.5, 112_500]);
  assert.equal(2_500_000 + 125_000 - c.importe, 2_512_500);
  assert.equal(PCT_PARTICIPACION_SERVICIOS_B2B, PARTICIPACION_ALIADO_SERVICIOS);
});

test("las dos bases NO se confunden: la participación sale de la GANANCIA de los servicios (venta − costo), nunca de su venta ni de la base comisionable del proveedor; el % del proveedor no se aplica al servicio", () => {
  const prog = { moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0 };
  const cat = new Map([[1, { id: 1, nombre: "S", categoria: "otro", moneda: "COP", liquidacion: "paquete", proveedorId: 9 }]]);
  const tar = new Map([[1, { temporadas: [{ nombre: "V", fecha_inicio: "2027-01-01", fecha_fin: "2027-12-31", compra_inicio: null, compra_fin: null, prioridad: 0, precio_persona: null, precio_infante: null, recargo_individual: 0 }], grupos: [{ pax_desde: 1, pax_hasta: 4, precio: 100_000, temporada: "V" }] }]]);
  const r = liquidarServiciosPrograma({ programa: prog, configs: [{ servicioId: 1, origen: "opcional", modo: "grupo" }], seleccion: [1], catalogo: cat, tarifas: tar, fechaViaje: new Date("2027-03-15T00:00:00"), nochesViaje: 3, paxConSilla: 3, infantes: 0, hoy: "2026-12-15" });
  assert.equal(r.ok, true); if (!r.ok) return;
  assert.equal(r.participacionAliado, 12_500);
  // Con el 10 % del proveedor aplicado (error a evitar) saldrían 125.000 × 10 % × 0,5 = 6.250: no es la regla.
  assert.notEqual(r.participacionAliado, Math.round(r.totalPvp * 0.1 * 0.5));
  const c = conParticipacionServicios(base, { ganancia: r.totalGanancia, participacion: r.participacionAliado, pct: 0.5 }, "COP");
  assert.equal(c.importe, 112_500);
});

test("USD: la participación se suma al centavo (100 + 7,50 = 107,50); NETO 2.575 − 107,50 = 2.467,50", () => {
  const usd = calcularComisionProgramaVigente({ base: 2_000, pctProveedorPrograma: 10, pctParticipacionPrograma: 0.5, moneda: "USD", modoPrecio: "hotel" });
  const c = conParticipacionServicios(usd, { ganancia: 15, participacion: 7.5, pct: 0.5 }, "USD");
  assert.deepEqual([usd.importe, c.importeServicios, c.importe], [100, 7.5, 107.5]);
  assert.equal(Math.round((2_575 - c.importe) * 100) / 100, 2_467.5);
});

test("sin servicios (ganancia 0) la comisión total es EXACTAMENTE la de siempre", () => {
  const c = conParticipacionServicios(base, { ganancia: 0, participacion: 0, pct: 0.5 }, "COP");
  assert.equal(c.importe, base.importe);
});

// ── Cableado ──
const leer = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
test("la reserva envía la ganancia y la participación a la RPC y descuenta/retiene la comisión TOTAL", () => {
  const a = leer("app/(dashboard)/dashboard/reservar/actions.ts");
  assert.match(a, /comisionPrograma = conParticipacionServicios\(comisionPrograma, \{ ganancia: gananciaServicios, participacion: participacionServicios, pct: PCT_PARTICIPACION_SERVICIOS_B2B \}, prog\.moneda\)/);
  assert.match(a, /gananciaServicios,\s*\n\s*pctParticipacionServicios: PCT_PARTICIPACION_SERVICIOS_B2B,/);
  assert.match(a, /redondearComisionOrdinaria\(precioVenta - comisionPrograma\.importe, prog\.moneda\)/, "NETO: PVP total − comisión TOTAL");
  const w = leer("lib/reservar/comisionProgramaReserva.ts");
  assert.match(w, /p_ganancia_servicios: args\.gananciaServicios/);
  assert.match(w, /p_pct_participacion_servicios: args\.pctParticipacionServicios/);
});
