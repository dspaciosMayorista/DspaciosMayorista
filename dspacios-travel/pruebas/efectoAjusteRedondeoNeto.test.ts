// (ronda dic-2026, 4ª y 5ª vuelta) — pruebas PURAS del efecto NETO del ajuste de redondeo (#120): la MISMA
// liquidación B2B del flujo (`planComisionReserva`/`acuerdoComision`), incluido el recobro (#14-A) cuando la
// venta lo tiene congelado, nunca una fórmula aparte para el ajuste. Ver lib/contrato/efectoAjusteRedondeoNeto.ts.
//
// (5ª vuelta, instrucción del dueño) — el `pvp` que recibe esta función (suma de `adultos × tarifa_adulto` de
// las filas GUARDADAS) YA INCLUYE el recobro cuando la venta lo tiene (va DENTRO de la tarifa de adulto, nunca
// aparte — ver lib/cotizacion/recobroCarrito.ts #14-A); por eso `acuerdoComision` se liquida con
// `total = pvp` directamente, nunca `pvp + recobroTotal` (eso lo contaba dos veces).
import { test } from "node:test";
import assert from "node:assert/strict";
import { efectoAjusteRedondeoNeto } from "../lib/contrato/efectoAjusteRedondeoNeto.ts";

test("sin recobro: 2 adultos a USD 90 PVP, BNC USD 101, comisión 20 % — efecto asimétrico por el redondeo de la comisión (+2 → +2, −2 → −1)", () => {
  const terminos = { impuesto: 101, pct: 0.2, modoCompra: "neta" as const };
  const mas = efectoAjusteRedondeoNeto(180, 2, terminos);
  const menos = efectoAjusteRedondeoNeto(180, -2, terminos);
  assert.ok(mas.ok && menos.ok, JSON.stringify([mas, menos]));
  if (mas.ok && menos.ok) {
    assert.equal(mas.exigibleSinAjuste, 164);
    assert.equal(mas.efecto, 2);
    assert.equal(menos.efecto, -1);
  }
});

test("recobro CON participación del aliado (> 0): el efecto del ajuste es el MISMO que sin recobro — la participación es un monto fijo, se cancela al restar", () => {
  const sinRecobro = { impuesto: 0, pct: 0.2, modoCompra: "neta" as const };
  const conRecobro = { ...sinRecobro, recobro: { total: 50, participacion: 30 } };
  const a = efectoAjusteRedondeoNeto(100, 2, sinRecobro);
  const b = efectoAjusteRedondeoNeto(100, 2, conRecobro);
  assert.ok(a.ok && b.ok, JSON.stringify([a, b]));
  if (a.ok && b.ok) assert.equal(b.efecto, a.efecto, "la participación del aliado no cambia el efecto del ajuste");
});

test("recobro SIN participación del aliado (0, íntegro para la empresa): el recobro (ya incluido en `pvp`) entra a la base comisionable y SÍ puede mover el efecto del ajuste", () => {
  // BNC USD 101, comisión 20 %, recobro USD 2 (sin participación del aliado), 2 adultos: las tarifas GUARDADAS
  // ya suman PVP 182 (180 de hotel + 2 de recobro dentro de la tarifa de adulto). Sin ajuste: base =
  // 182 − 101 = 81 (el recobro se queda en la base al no haber participación) → comisión = round(16,2) = 16 →
  // exigible = 166 → tarifa $83/adulto. Con el ajuste +USD 2 (pvp 184): base = 83 → comisión = round(16,6) =
  // 17 → exigible = 167 — el efecto es +USD 1 (no +USD 2: el recobro en la base movió el redondeo).
  const terminos = { impuesto: 101, pct: 0.2, modoCompra: "neta" as const, recobro: { total: 2, participacion: 0 } };
  const r = efectoAjusteRedondeoNeto(182, 2, terminos);
  assert.ok(r.ok, JSON.stringify(r));
  if (r.ok) {
    assert.equal(r.exigibleSinAjuste, 166, "tarifa $83/adulto (166 ÷ 2), antes del ajuste");
    assert.equal(r.efecto, 1, "el ajuste +USD 2 traslada solo +USD 1 (166 → 167): el recobro, ya dentro de la base, también movió el redondeo de la comisión");
  }

  // Sin participación, el recobro (ya dentro de `pvp`) paga comisión exactamente como PVP puro — el aliado SÍ
  // cobra sobre él (misma regla que `acuerdoComision`: "el recobro entra a la base y el aliado cobra el %
  // sobre él"), así que la liquidación con y sin el campo `recobro` da el MISMO resultado sobre el mismo `pvp`.
  const comoPvpPuro = efectoAjusteRedondeoNeto(182, 2, { impuesto: 101, pct: 0.2, modoCompra: "neta" });
  assert.ok(comoPvpPuro.ok, JSON.stringify(comoPvpPuro));
  if (comoPvpPuro.ok) assert.equal(comoPvpPuro.efecto, r.ok ? r.efecto : null, "sin participación, el recobro ya incorporado se trata exactamente como PVP puro");
});

test("modalidad comisionable con recobro: el exigible es `pvp` (que YA incluye el recobro) tal cual — no se descuenta comisión ni se vuelve a sumar nada", () => {
  const terminos = { impuesto: 0, pct: 0.2, modoCompra: "comisionable" as const, recobro: { total: 10, participacion: 0 } };
  const r = efectoAjusteRedondeoNeto(100, 5, terminos);
  assert.ok(r.ok, JSON.stringify(r));
  if (r.ok) {
    assert.equal(r.exigibleSinAjuste, 100, "el exigible es `pvp` tal cual — el recobro ya viene dentro, nunca se suma otra vez");
    assert.equal(r.efecto, 5);
  }
});

test("recobro en total 0 (ausente o explícito): se comporta exactamente como sin recobro", () => {
  const base = { impuesto: 0, pct: 0.2, modoCompra: "neta" as const };
  const a = efectoAjusteRedondeoNeto(100, 2, base);
  const b = efectoAjusteRedondeoNeto(100, 2, { ...base, recobro: null });
  const c = efectoAjusteRedondeoNeto(100, 2, { ...base, recobro: { total: 0, participacion: 0 } });
  assert.ok(a.ok && b.ok && c.ok, JSON.stringify([a, b, c]));
  if (a.ok && b.ok && c.ok) {
    assert.equal(b.efecto, a.efecto);
    assert.equal(c.efecto, a.efecto);
  }
});

test("modoCompra inválido: falla ok:false — el llamador cae a la razón aproximada, nunca inventa un exigible", () => {
  const r = efectoAjusteRedondeoNeto(100, 2, { impuesto: 0, pct: 0.2, modoCompra: "invalida" as never });
  assert.equal(r.ok, false);
});

test("modoCompra null (venta interna/sin B2B): el exigible es el PVP tal cual, el efecto es el ajuste crudo íntegro", () => {
  const r = efectoAjusteRedondeoNeto(100, 2, { impuesto: 0, pct: 0.2, modoCompra: null });
  assert.ok(r.ok, JSON.stringify(r));
  if (r.ok) {
    assert.equal(r.exigibleSinAjuste, 100);
    assert.equal(r.efecto, 2);
  }
});
