// #461 (ronda 16b) — evidencia CONGELADA por clase (migración 374): se construye con la MISMA liquidación de la reserva, solo si TODA la base es verificable y suma exactamente la guardada, y alimenta el documento NETO
// aunque el fee bancario sea ≠ 0. Importes esperados calculados A MANO (comentarios), no con el código bajo prueba.
import { test } from "node:test";
import assert from "node:assert/strict";
import { liquidarSeleccion, baseComisionableProveedor, salidaPrecioDesdeBase, tarifasNocheConPvp, type ProgramaPrecioCabecera, type SalidaPrecio } from "../lib/programas/precioReserva57.ts";
import { construirEvidenciaClases, evidenciaClasesDeJson, evidenciaClasesParaColumna } from "../lib/programas/evidenciaClases461.ts";
import { presentarPaquetePrograma } from "../lib/contrato/paqueteProgramaDocumento.ts";
import { vacioPorAcom, type BaseHotelFila, type HotelEstancia, type NocheTarifaFila, type PorAcom } from "../lib/programas/estanciaHotel88.ts";

const prog = (over: Partial<ProgramaPrecioCabecera> = {}): ProgramaPrecioCabecera => ({
  moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0.03, asistencia_medica_dia: 0, dias: 4, proveedor_id: 9, modo_precio_matriz: "pvp_proveedor",
  regla_comisionable: false, regla_comisionable_modo: "pct", regla_comisionable_valor: 20, regla_comisionable_pct_comision: 10, ...over,
});
const cat = [{ acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: 1_000_000 }, { acomodacion: "nino", neto: null, bajo_solicitud: false, pvp_proveedor: 500_000 }];
const liquidar = (p: ProgramaPrecioCabecera, ninos: number) => {
  const liq = liquidarSeleccion({ programa: p, fuente: { modo: "categoria", precios: cat }, habitaciones: { doble: 1 }, ninos });
  assert.ok(liq.ok, liq.ok ? "" : liq.error);
  return liq;
};

test("categoría COP, fee 3 %, 2 adultos + 1 niño: 1.031.000 / 516.000 por persona; bases del proveedor 800.000 / 400.000 → evidencia por clase que suma la base guardada (2.000.000)", () => {
  const liq = liquidar(prog(), 1);
  const ev = construirEvidenciaClases(liq)!;
  assert.deepEqual(ev, { v: 1, noches: null, clases: [{ tipo: "adulto", tarifaCentavos: 103_100_000, personas: 2, baseCentavos: 160_000_000 }, { tipo: "nino", tarifaCentavos: 51_600_000, personas: 1, baseCentavos: 40_000_000 }] });
  assert.equal(baseComisionableProveedor(liq), 2_000_000);
});

test("DOCUMENTO NETO con esa evidencia (fee 3 %, adultos + niño): adulto 991.000 · niño 496.000 = 2.478.000 (antes: solo el total)", () => {
  const liq = liquidar(prog(), 1);
  const ev = construirEvidenciaClases(liq)!;
  const items = [{ id: 1, adultos: 2, ninos: 0, tarifa_adulto: 1_031_000, tarifa_nino: 0 }, { id: 2, adultos: 0, ninos: 1, tarifa_adulto: 0, tarifa_nino: 516_000 }];
  const pvp = 2 * 1_031_000 + 516_000; // 2.578.000 · comisión 5 % de 2.000.000 = 100.000 → exigible 2.478.000
  const base = { tipoPaquete: "programa", items, hayLineasNoAtribuibles: false, noches: null, hayNoches: false, neto: true, totalCentavos: (pvp - 100_000) * 100 };
  const evidencia = { baseCentavos: 200_000_000, comisionCentavos: 10_000_000, pctEfectivo: 0.05, regla: { modo: "pct" as const, valor: 20 } };
  const sin = presentarPaquetePrograma({ ...base, evidenciaNeto: evidencia });
  assert.ok(sin && sin.tipo === "paquete" && !sin.fila.detalladas, "sin evidencia congelada la base por clase NO se reconstruye (el precio guardado lleva el fee)");
  const con = presentarPaquetePrograma({ ...base, evidenciaNeto: { ...evidencia, clases: ev.clases, nochesBase: ev.noches } });
  assert.ok(con && con.tipo === "paquete" && con.fila.detalladas);
  assert.deepEqual([con.fila.tarifasAdulto, con.fila.tarifasNino], [[{ tarifa: 991_000, personas: 2 }], [{ tarifa: 496_000, personas: 1 }]]);
});

test("sin base verificable (modalidad de neto, tarifa de proveedor ausente) → null: no se guarda nada", () => {
  const liq = liquidarSeleccion({ programa: prog({ modo_precio_matriz: "neto" }), fuente: { modo: "categoria", precios: [{ acomodacion: "doble", neto: 800_000, bajo_solicitud: false }] }, habitaciones: { doble: 1 }, ninos: 0 });
  assert.ok(liq.ok);
  assert.equal(construirEvidenciaClases(liq), null);
});

// ── Hotel + vigencia con noches adicionales ──
const hotel: HotelEstancia = { id: 1, nombre: "H", zona: null, tipoHabitacion: null, maxPaxHabitacion: 4, maxMenoresHabitacion: 2, proveedorId: null };
const baseHotel: BaseHotelFila = { id: 1, hotelId: 1, desde: "2027-03-01", hasta: "2027-03-31", modalidad: "privado", bajoSolicitud: false, neto: vacioPorAcom(), pvp: { ...vacioPorAcom(), doble: 1_000_000, nino: 500_000 } as PorAcom };
const noche: NocheTarifaFila = { id: 1, hotelId: 1, desde: "2027-03-01", hasta: "2027-04-30", unidad: "persona", neto: vacioPorAcom(), pvp: { ...vacioPorAcom(), doble: 100_000, nino: 50_000 } as PorAcom };

test("hotel + 2 noches adicionales por persona, fee 3 %: la evidencia trae la base de las noches por clase (adulto 2 × 2 × 80.000 = 320.000 · niño 2 × 40.000 = 80.000) y suma la base total", () => {
  const p = prog();
  const salida: SalidaPrecio = salidaPrecioDesdeBase(baseHotel);
  const liq = liquidarSeleccion({
    programa: p, fuente: { modo: "salida", salida }, habitaciones: { doble: 1 }, ninos: 1,
    estancia: { hotel, tarifasNoche: tarifasNocheConPvp(p, [noche], null), fechaEntrada: "2027-03-10", nochesIncluidas: 3, nochesAdicionales: 2 },
  });
  assert.ok(liq.ok, liq.ok ? "" : liq.error);
  const ev = construirEvidenciaClases(liq)!;
  assert.ok(ev);
  assert.deepEqual(ev.noches, { adulto: 32_000_000, nino: 8_000_000 });
  assert.equal(ev.clases.reduce((s, c) => s + c.baseCentavos, 0) + ev.noches!.adulto + ev.noches!.nino, 240_000_000, "1.600.000 + 400.000 + 320.000 + 80.000 = 2.400.000");
});

test("forma guardada: ida y vuelta (snake_case de la columna) y rechazo de cualquier forma inesperada", () => {
  const ev = construirEvidenciaClases(liquidar(prog(), 1))!;
  const col = evidenciaClasesParaColumna(ev);
  assert.deepEqual(Object.keys(col), ["v", "clases", "noches"]);
  assert.deepEqual(evidenciaClasesDeJson(col), { clases: ev.clases, nochesBase: null });
  for (const malo of [null, {}, { v: 2, clases: [] }, { v: 1, clases: [] }, { v: 1, clases: [{ tipo: "otro", tarifa_centavos: 1, personas: 1, base_centavos: 1 }] }, { v: 1, clases: [{ tipo: "adulto", tarifa_centavos: 1.5, personas: 1, base_centavos: 1 }] }, { v: 1, clases: [{ tipo: "adulto", tarifa_centavos: 1, personas: 0, base_centavos: 1 }] }, { v: 1, clases: [{ tipo: "adulto", tarifa_centavos: 1, personas: 1, base_centavos: 1 }], noches: { adulto: -1, nino: 0 } }]) {
    assert.equal(evidenciaClasesDeJson(malo), null);
  }
});

test("CABLEADO: la reserva B2B con «Precio de venta del proveedor» congela la evidencia con un update que revierte el contrato si falla; el cargador y el payload de la cotización la leen", async () => {
  const { readFileSync } = await import("node:fs");
  const act = readFileSync("app/(dashboard)/dashboard/reservar/actions.ts", "utf8");
  assert.match(act, /if \(aliadoPrograma && prog\.modo_precio_matriz === "pvp_proveedor"\) \{\s+const evClases = construirEvidenciaClases\(liq\);/);
  assert.match(act, /update\(\{ evidencia_clases: evidenciaClasesParaColumna\(evClases\) as never \}\)\.eq\("numero_contrato", numero\)/);
  assert.match(act, /if \(errEv\) return await _errorHijas\("error_evidencia_clases", errEv\)/);
  assert.match(act, /clases: cong\.clases, nochesBase: cong\.noches/);
  assert.match(readFileSync("lib/contrato/evidenciaNetoPrograma.server.ts", "utf8"), /evidencia_clases/);
  assert.match(readFileSync("lib/cotizacion/paqueteSnapshotDocumento.ts", "utf8"), /evidenciaClasesDeJson/);
  const mig = readFileSync("supabase/migrations/20260601000374_aliados_b2b_evidencia_clases.sql", "utf8");
  assert.match(mig, /add column if not exists evidencia_clases jsonb/);
  assert.doesNotMatch(mig, /\b(update|delete)\b[^;]*public\./i, "la migración es aditiva: no reescribe filas");
});
