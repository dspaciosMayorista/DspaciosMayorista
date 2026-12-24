// #461 (corrección Codex, dic-2026 — ronda 2/3, item 1) — `terminosAliadoDirectoDe` reduce el objeto INTERNO completo (`TerminosVisibles`, que
// trae la base comisionable del proveedor y, con servicios, la bolsa de ganancia TOTAL antes de repartir) al allowlist que puede ver un aliado:
// montos de venta autorizados, SUS componentes de comisión, liquidación y el origen ya validado. Nunca reutiliza el componente interno con el
// objeto completo "para ahorrarse una conversión".
import { test } from "node:test";
import assert from "node:assert/strict";
import { terminosAliadoDirectoDe } from "../lib/cotizacion/terminosAliadoB2B.ts";
import type { TerminosVisibles } from "../components/cotizacion/TerminosB2BAsistido.tsx";

const BASE: TerminosVisibles = {
  aliado_nombre: "Viajes Sol", tipo_asesor: "agencia", modo_compra: "comisionable", moneda: "COP",
  pvp: 2_500_000, impuesto: 150_000, base: 2_000_000, pct: 0.08, pct_origen: "general",
  comision: 160_000, total_exigible: 2_500_000,
};

test("sin servicios: SOLO los campos allowlist — nunca 'base', 'impuesto' ni 'pct_origen'", () => {
  const out = terminosAliadoDirectoDe(BASE);
  assert.deepEqual(out, {
    aliado_nombre: "Viajes Sol", tipo_asesor: "agencia", modo_compra: "comisionable", moneda: "COP",
    pvp: 2_500_000, total_exigible: 2_500_000, comision: 160_000, origen: "aliado_directo",
  });
  assert.ok(!("base" in out), "la base comisionable del proveedor (equivalente a su costo) nunca sale hacia el aliado");
  assert.ok(!("impuesto" in out));
  assert.ok(!("pct_origen" in out));
  assert.ok(!("pct" in out), "el % crudo del proveedor tampoco sale — solo los MONTOS de comisión ya calculados");
});

test("con servicios adicionales: la GANANCIA TOTAL (bolsa antes de repartir) NUNCA sale — solo la participación YA calculada del aliado", () => {
  const conServicios: TerminosVisibles = {
    ...BASE,
    servicios: { venta: 300_000, ganancia: 120_000, participacion: 60_000, pct: 0.5, comision_programa: 100_000 },
    comision: 160_000,
  };
  const out = terminosAliadoDirectoDe(conServicios);
  assert.deepEqual(out.servicios, { venta: 300_000, comision_programa: 100_000, participacion: 60_000, pct: 0.5 });
  assert.ok(!("ganancia" in (out.servicios as object)), "la bolsa de ganancia TOTAL de los servicios (antes de repartir) es un margen interno — nunca sale");
});

test("origen SIEMPRE se fija a 'aliado_directo' — nunca se copia de un campo que el navegador pudiera haber influido", () => {
  const out = terminosAliadoDirectoDe({ ...BASE, origen: "asistida" } as TerminosVisibles & { origen: string });
  assert.equal(out.origen, "aliado_directo");
});

test("sin objeto de servicios cuando el programa no los tiene: 'servicios' no aparece ni como undefined explícito", () => {
  const out = terminosAliadoDirectoDe(BASE);
  assert.ok(!("servicios" in out));
});

test("los montos de venta y liquidación SÍ viajan intactos (son autorizados, no internos)", () => {
  const out = terminosAliadoDirectoDe({ ...BASE, modo_compra: "neta", total_exigible: 2_340_000 });
  assert.equal(out.pvp, 2_500_000);
  assert.equal(out.total_exigible, 2_340_000);
  assert.equal(out.modo_compra, "neta");
  assert.equal(out.comision, 160_000);
});
