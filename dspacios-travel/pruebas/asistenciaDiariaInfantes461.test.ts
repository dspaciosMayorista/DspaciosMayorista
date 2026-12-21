// #461 (dic-2026) — REGLA NUEVA del dueño: la ASISTENCIA POR DÍA del programa (General, "Precio de venta del proveedor") ahora cubre y cobra también al INFANTE, al MISMO valor por
// persona y día que un adulto/niño — este concepto nunca tuvo (y sigue sin tener) una tarifa de infante propia, a diferencia de los servicios del catálogo (que sí distinguen tarifa de
// infante explícita/ausente, ver `pruebas/serviciosInfantes461.test.ts`, SIN TOCAR por este cambio).
//
// Antes: `lineaAsistenciaDiaria`/`coberturaDiariaAsistencia` excluían al infante de `pax` por completo (ni costo, ni venta, ni cobertura) — un infante no cambiaba el costo ni la venta de
// la asistencia, y el documento mostraba "N de M pasajeros" con N < M aunque el programa llevara 4 pasajeros reales.
//
// Control INDEPENDIENTE del dueño (hoja de cálculo, ANTES de aplicar el redondeo por persona del sistema — "no es el total esperado de la captura del dueño"):
//   USD, costo del proveedor 2/persona/día, 3 días cubiertos, MK 20 %, fee 0 %.
//   Cada pasajero cubierto, SIN redondear: costo 2×3 = 6 → venta 6/0,8 = 7,50 → ganancia 1,50 → aliado al 50 % = 0,75.
//   Dos adultos + un niño + un infante = CUATRO pasajeros cubiertos, SIN redondear: obligación 4×6 = 24; venta 4×7,50 = 30; ganancia 6; aliado 3.
// El sistema real SÍ redondea la venta por persona hacia arriba (ronda 16: "redondeo por persona... antes se redondeaba el total") — para USD, al dólar entero (`redondearPvp`): 7,50 → 8.
// Por eso el total REAL de abajo es 4×8 = 32 (no 30) — MISMA relación/lógica del control del dueño (infante = adulto/niño, sin promediar, cobertura completa), con el redondeo de siempre
// aplicado de la misma manera a TODOS los pasajeros cubiertos (nunca distinto para el infante). Se deja la cuenta sin redondear como comentario para que quede trazable contra el control.
import { test } from "node:test";
import assert from "node:assert/strict";
import { liquidarServiciosPrograma, lineaAsistenciaDiaria } from "../lib/programas/serviciosAdicionales461.ts";

const programa = (over: Partial<{ moneda: string; pct_mk: number; pct_fee_tarjeta: number; asistencia_medica_dia: number }> = {}) => ({
  moneda: "USD", pct_mk: 0.2, pct_fee_tarjeta: 0, asistencia_medica_dia: 2, ...over,
});

test("CONTROL DEL DUEÑO — 2 adultos + 1 niño + 1 infante = 4 pasajeros cubiertos (con el redondeo por persona del sistema: 7,50 → 8/persona)", () => {
  const r = lineaAsistenciaDiaria({ programa: programa(), pax: 3, dias: 3, infantes: 1, proveedorId: 77 });
  assert.ok(r.ok && r.linea);
  const l = r.linea!;
  assert.equal(l.costo, 24, "4 pasajeros × 3 días × 2 = 24 (sin redondeo: costo NETO, igual que el control del dueño)");
  assert.equal(l.pvp, 32, "4 × ceil(2×3/0,8)=8 = 32 (el control del dueño da 30 SIN el redondeo por persona al dólar entero; con él, 32)");
  assert.equal(l.feeBancario, 0);
  assert.equal(l.ganancia, 8, "32 − 24 − 0");
  assert.equal(l.pvpInfante, 8, "la parte de la venta que corresponde SOLO al infante: 1 × 8 — EL MISMO valor por persona que un adulto/niño, nunca un promedio ni una tarifa distinta");
  assert.equal(l.paxConSilla, 3, "el infante NUNCA ocupa silla ni cuenta como adulto/niño, aunque ahora pague");
  assert.equal(l.infantes, 1);
  assert.equal(l.diaria?.pax, 4, "informativo: personas TOTALES cubiertas (antes excluía al infante: mostraba 3, no 4)");

  // Participación del aliado en la ganancia (50 %), vía liquidarServiciosPrograma (el camino real de la reserva).
  const sv = liquidarServiciosPrograma({
    programa: { ...programa(), modo_precio_matriz: "pvp_proveedor" }, configs: [], seleccion: [], catalogo: new Map(), tarifas: new Map(),
    fechaViaje: new Date("2027-03-15T00:00:00"), nochesViaje: 2, paxConSilla: 3, infantes: 1,
    asistenciaDiaria: { pax: 3, dias: 3, infantes: 1, proveedorId: 77 },
  });
  assert.ok(sv.ok);
  assert.equal(sv.totalGanancia, 8);
  assert.equal(sv.participacionAliado, 4, "50 % de 8");
});

test("sin infantes: el comportamiento NO cambia (2 adultos + 1 niño = 3 pasajeros, igual que siempre)", () => {
  const r = lineaAsistenciaDiaria({ programa: programa(), pax: 3, dias: 3, infantes: 0, proveedorId: 77 });
  assert.ok(r.ok && r.linea);
  assert.deepEqual([r.linea!.costo, r.linea!.pvp, r.linea!.infantes], [18, 24, 0], "3 × 3 × 2 = 18; venta por persona ceil(6/0,8)=8 × 3 = 24");
  assert.equal(r.linea!.pvpInfante, undefined, "sin infantes no hay parte de infante que mostrar aparte: nunca se inventa un $0 separado");
  assert.equal(r.linea!.diaria?.pax, 3);
});

test("sin pasar `infantes` (llamador antiguo): default 0, mismo resultado que sin infantes — compatibilidad hacia atrás", () => {
  const r = lineaAsistenciaDiaria({ programa: programa(), pax: 3, dias: 3, proveedorId: 77 });
  assert.ok(r.ok && r.linea);
  assert.deepEqual([r.linea!.costo, r.linea!.pvp, r.linea!.infantes], [18, 24, 0]);
});

test("solo infantes (sin adultos/niños que paguen en esta línea): también se cobra — un infante no deja de serlo por no viajar con un pagador en esta línea", () => {
  const r = lineaAsistenciaDiaria({ programa: programa(), pax: 0, dias: 3, infantes: 2, proveedorId: 77 });
  assert.ok(r.ok && r.linea);
  assert.equal(r.linea!.costo, 12, "2 infantes × 3 días × 2");
  assert.equal(r.linea!.pvp, 16, "2 × ceil(6/0,8)=8 = 16");
  assert.equal(r.linea!.pvpInfante, 16, "toda la venta es de infantes");
  assert.equal(r.linea!.paxConSilla, 0);
});

test("MÚLTIPLES infantes con pasajeros que pagan (COP): cada grupo se multiplica por el MISMO valor por persona (no se promedian), redondeo COP al millar", () => {
  // COP, MK 25 %, fee 0: costo por persona y día = 10.000; 4 días; 2 que pagan + 3 infantes.
  const p = { moneda: "COP", pct_mk: 0.25, pct_fee_tarjeta: 0, asistencia_medica_dia: 10000 };
  const r = lineaAsistenciaDiaria({ programa: p, pax: 2, dias: 4, infantes: 3, proveedorId: 77 });
  assert.ok(r.ok && r.linea);
  // costo = 5 pasajeros × 4 días × 10.000 = 200.000; venta por persona = ceil_1000(10.000×4/0,75) = ceil_1000(53.333,3) = 54.000; venta = 5 × 54.000 = 270.000; infante = 3 × 54.000 = 162.000
  assert.equal(r.linea!.costo, 200000);
  assert.equal(r.linea!.pvp, 270000);
  assert.equal(r.linea!.pvpInfante, 162000);
  assert.equal(r.linea!.infantes, 3);
});

test("fee bancario ≠ 0 con infantes: el fee se calcula UNA vez sobre la venta total (pagan + infantes), igual que siempre", () => {
  const p = { moneda: "USD", pct_mk: 0.2, pct_fee_tarjeta: 0.05, asistencia_medica_dia: 2 };
  const r = lineaAsistenciaDiaria({ programa: p, pax: 2, dias: 3, infantes: 1, proveedorId: 77 });
  assert.ok(r.ok && r.linea);
  // venta por persona = ceil(2×3/0,8/0,95) = ceil(7,894…) = 8 (USD al dólar hacia arriba); venta total = 3×8 = 24; fee = 24×0,05 = 1,2; costo = 3×2×3 = 18
  assert.equal(r.linea!.pvp, 24);
  assert.equal(r.linea!.feeBancario, 1.2);
  assert.equal(r.linea!.pvpInfante, 8, "1 infante × 8");
  assert.equal(r.linea!.ganancia, 4.8, "24 − 18 − 1,2");
});
