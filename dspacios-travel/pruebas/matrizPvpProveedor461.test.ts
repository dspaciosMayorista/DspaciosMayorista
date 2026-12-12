// #461 — matriz de Programas, modalidad "Precio de venta del proveedor"
// (migración 360). Pruebas PURAS (sin red, sin base de datos) del camino
// nuevo en `precioUnitarioCategoria`/`liquidarSeleccion`
// (lib/programas/precioReserva57.ts): la celda ya es el PVP, se publica tal
// cual (sin markup/fee/asistencia) y, con `calcularNetoPrograma`, se reparte
// entre comisión del proveedor (D'spacios), neto a pagar (la CxP) y —
// multiplicada por `pct_participacion_b2b` — la participación del aliado
// B2B, EXACTAMENTE igual para agencia y freelance (la fórmula no distingue
// tipo de aliado).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  precioUnitarioCategoria,
  liquidarSeleccion,
  baseComisionableProveedor,
  type ProgramaPrecioCabecera,
} from "../lib/programas/precioReserva57.ts";
import { calcularNetoPrograma } from "../lib/calc/programaPrecio.ts";
import { calcularComisionB2BPrograma } from "../lib/programas/comisionB2BPrograma.ts";

const PCT_PARTICIPACION_DEFAULT = 0.5;

function programa(over: Partial<ProgramaPrecioCabecera> = {}): ProgramaPrecioCabecera {
  return {
    moneda: "COP",
    pct_mk: 0.25, // deliberadamente distinto de 0: si el camino nuevo lo usara por error, el PVP cambiaría.
    pct_fee_tarjeta: 0.03,
    asistencia_medica_dia: 5,
    dias: 7,
    modo_precio_matriz: "pvp_proveedor",
    regla_comisionable_modo: "ninguno",
    regla_comisionable_valor: 0,
    regla_comisionable_pct_comision: null,
    ...over,
  };
}

// ── Caso A: $1.000 de venta -> $900 de CxP -> $50 para el aliado (base completa) ──
test("A: base completa (modo ninguno), comisión 10% -> PVP 1.000 / CxP 900 / aliado 50", () => {
  const prog = programa({ regla_comisionable_modo: "ninguno", regla_comisionable_pct_comision: 10 });
  const u = precioUnitarioCategoria(prog, { acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: 1000 });
  assert.ok(u);
  assert.equal(u!.pvp, 1000); // tal cual cargado — SIN markup/fee/asistencia.
  assert.equal(u!.baseComisionable, 1000); // "base completa".
  assert.equal(u!.neto, 900); // la CxP (lo que se paga al proveedor).
  const comisionAliado = calcularComisionB2BPrograma(u!.baseComisionable!, prog.regla_comisionable_pct_comision!, PCT_PARTICIPACION_DEFAULT, prog.moneda);
  assert.equal(comisionAliado, 50);
});

// ── Caso B: $1.000 de venta -> $920 de CxP -> $40 para el aliado (base $800) ──
test("B: base $800 (modo pct 20%), comisión 10% -> PVP 1.000 / CxP 920 / aliado 40", () => {
  const prog = programa({ regla_comisionable_modo: "pct", regla_comisionable_valor: 20, regla_comisionable_pct_comision: 10 });
  const u = precioUnitarioCategoria(prog, { acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: 1000 });
  assert.ok(u);
  assert.equal(u!.pvp, 1000);
  assert.equal(u!.baseComisionable, 800);
  assert.equal(u!.neto, 920);
  const comisionAliado = calcularComisionB2BPrograma(u!.baseComisionable!, prog.regla_comisionable_pct_comision!, PCT_PARTICIPACION_DEFAULT, prog.moneda);
  assert.equal(comisionAliado, 40);
});

// ── Caso B, misma base por la vía "modo impuesto" (equivalente a restar 200 de 1.000) ──
test("B (equivalente, modo impuesto 200): mismo PVP/CxP/aliado que con pct 20%", () => {
  const prog = programa({ regla_comisionable_modo: "impuesto", regla_comisionable_valor: 200, regla_comisionable_pct_comision: 10 });
  const u = precioUnitarioCategoria(prog, { acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: 1000 });
  assert.ok(u);
  assert.equal(u!.baseComisionable, 800);
  assert.equal(u!.neto, 920);
  const comisionAliado = calcularComisionB2BPrograma(u!.baseComisionable!, prog.regla_comisionable_pct_comision!, PCT_PARTICIPACION_DEFAULT, prog.moneda);
  assert.equal(comisionAliado, 40);
});

// ── 0% explícito: neto completo, sin comisión (igual que el camino de siempre) ──
test("proveedor con 0% EXPLÍCITO -> se registra como neto sin comisión (CxP = PVP completo)", () => {
  const prog = programa({ regla_comisionable_modo: "ninguno", regla_comisionable_pct_comision: 0 });
  const u = precioUnitarioCategoria(prog, { acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: 1000 });
  assert.ok(u);
  assert.equal(u!.neto, 1000);
  assert.equal(u!.baseComisionable, 1000); // la base SIEMPRE se calcula (no depende de si hay % configurado).
});

// ── Sin % configurado (null, nunca se ha guardado): "excepción de matriz" (355) — $0 con aviso interno, nunca bloquea ──
test("sin % de comisión configurado (null) -> CxP = PVP completo (comisión $0, caso reconocido por la 355, no por esta función)", () => {
  const prog = programa({ regla_comisionable_modo: "ninguno", regla_comisionable_pct_comision: null });
  const u = precioUnitarioCategoria(prog, { acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: 1000 });
  assert.ok(u);
  assert.equal(u!.neto, 1000);
  // baseComisionable SÍ se calcula igual (no es null): quien decide "falta configurar" es
  // `calcularComisionProgramaVigente`/la RPC 355, mirando `regla_comisionable_pct_comision`
  // directo — no mirando si esta base es null (ver comentario de `precioUnitarioCategoria`).
  assert.equal(u!.baseComisionable, 1000);
});

// ── "bajo solicitud" no publica precio, en ninguna modalidad ──
test("bajo_solicitud -> sin precio, aunque haya un pvp_proveedor cargado", () => {
  const prog = programa();
  const u = precioUnitarioCategoria(prog, { acomodacion: "doble", neto: null, bajo_solicitud: true, pvp_proveedor: 1000 });
  assert.equal(u, null);
});

// ── Control: matriz histórica (modalidad 'neto', default) sigue calculando EXACTAMENTE el mismo PVP ──
test("control — modalidad 'neto' (histórica): PVP = pvpPrograma(neto, opt), sin cambios por esta migración", () => {
  const prog = programa({ modo_precio_matriz: "neto", pct_mk: 0.25, pct_fee_tarjeta: 0.03, asistencia_medica_dia: 5, dias: 7, moneda: "COP" });
  const u = precioUnitarioCategoria(prog, { acomodacion: "doble", neto: 1000, bajo_solicitud: false, pvp_proveedor: null });
  assert.ok(u);
  // neto=1000, +asistencia 5×7=35 -> 1035; ÷(1-0.25)=1380; ÷(1-0.03)=1422.68…; redondeo COP al millar hacia arriba -> 2000.
  assert.equal(u!.pvp, 2000);
  assert.equal(u!.neto, 1000);
  assert.equal(u!.baseComisionable, null); // la modalidad histórica NUNCA aporta base comisionable (igual que siempre).
});

// ── Doble de dos adultos: la comisión/el reparto se calculan UNA SOLA VEZ por persona, y se multiplican, nunca al revés ──
test("habitación Doble (2 adultos): PVP/CxP/base se multiplican × pax, la fórmula no se vuelve a aplicar sobre el total ya doblado", () => {
  const prog = programa({ regla_comisionable_modo: "ninguno", regla_comisionable_pct_comision: 10 });
  const liq = liquidarSeleccion({
    programa: prog,
    fuente: { modo: "categoria", precios: [{ acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: 1000 }] },
    habitaciones: { doble: 1 }, // 1 habitación Doble = 2 pax
    ninos: 0,
  });
  assert.ok(liq.ok);
  assert.equal(liq.totalPax, 2);
  assert.equal(liq.precioVenta, 2000); // 1.000 × 2 pax
  assert.equal(liq.costoNeto, 1800); // 900 (neto por persona) × 2 pax — NUNCA calcularNetoPrograma(2000,...).neto
  const base = baseComisionableProveedor(liq);
  assert.equal(base, 2000); // 1.000 (base completa por persona, modo 'ninguno') × 2 pax
  const comisionAliado = calcularComisionB2BPrograma(base!, 10, PCT_PARTICIPACION_DEFAULT, prog.moneda);
  // Con modo 'ninguno' la base escala linealmente, así que multiplicar antes o después da lo
  // mismo — la prueba de que SÍ importa el orden (modo 'impuesto', un monto FIJO por persona
  // que no escala) queda explícita en el siguiente test.
  assert.equal(comisionAliado, 100); // 2.000 × 10% × 50%
});

// ── La misma línea con modo 'impuesto' demuestra por qué DEBE calcularse por persona antes de multiplicar ──
test("Doble con modo 'impuesto' (monto fijo por persona): multiplicar el PVP antes de calcular la base daría un número distinto (y equivocado)", () => {
  const prog = programa({ regla_comisionable_modo: "impuesto", regla_comisionable_valor: 200, regla_comisionable_pct_comision: 10 });
  const liq = liquidarSeleccion({
    programa: prog,
    fuente: { modo: "categoria", precios: [{ acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: 1000 }] },
    habitaciones: { doble: 1 },
    ninos: 0,
  });
  assert.ok(liq.ok);
  const baseCorrecta = baseComisionableProveedor(liq);
  assert.equal(baseCorrecta, 1600); // (1.000 − 200) × 2 pax — el impuesto se resta POR PERSONA antes de × 2.
  const baseIncorrectaSiSeEscalaraPrimero = calcularNetoPrograma({ tarifa: 2000, modo: "impuesto", valor: 200, pctComision: 10 }).baseComisionable;
  assert.equal(baseIncorrectaSiSeEscalaraPrimero, 1800); // (2.000 − 200) — distinto de 1.600: confirma que escalar primero sería un error.
  assert.notEqual(baseCorrecta, baseIncorrectaSiSeEscalaraPrimero);
});

// ── Agencia y freelance: la fórmula de participación B2B no distingue tipo de aliado ──
test("agencia y freelance obtienen la MISMA participación con la misma base/%/participación", () => {
  const prog = programa({ regla_comisionable_modo: "ninguno", regla_comisionable_pct_comision: 10 });
  const u = precioUnitarioCategoria(prog, { acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: 1000 });
  assert.ok(u);
  const agencia = calcularComisionB2BPrograma(u!.baseComisionable!, 10, PCT_PARTICIPACION_DEFAULT, "COP");
  const freelance = calcularComisionB2BPrograma(u!.baseComisionable!, 10, PCT_PARTICIPACION_DEFAULT, "COP");
  assert.equal(agencia, freelance);
  assert.equal(agencia, 50);
});
