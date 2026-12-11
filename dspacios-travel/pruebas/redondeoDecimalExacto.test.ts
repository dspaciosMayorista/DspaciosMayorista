import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { redondearDecimalExacto } from "@/lib/calc/redondeoDecimalExacto";

describe("redondearDecimalExacto — igualar el redondeo de JS con PostgreSQL en los medios centavos/pesos", () => {
  test("USD 1,13 al 50 %: la comisión es USD 0,57 (mitad de centavo EXACTA, no 0,56 por ruido de doble binario)", () => {
    assert.equal(redondearDecimalExacto(1.13 * 0.5, 2), 0.57);
  });
  test("USD 152,49 y USD 152,51 al 20 %: comisión USD 30,50 en AMBOS (sin casos límite, sigue correcto)", () => {
    assert.equal(redondearDecimalExacto(152.49 * 0.2, 2), 30.5);
    assert.equal(redondearDecimalExacto(152.51 * 0.2, 2), 30.5);
  });
  test("control COP: los mismos PVP al peso entero (30 y 31), sin el centavo", () => {
    assert.equal(redondearDecimalExacto(152.49 * 0.2, 0), 30);
    assert.equal(redondearDecimalExacto(152.51 * 0.2, 0), 31);
  });
  test("medio peso exacto en COP a mayor escala: 123.450 × 1 % = 1.234,5 → 1.235 (no 1.234 por ruido)", () => {
    assert.equal(redondearDecimalExacto(123_450 * 0.01, 0), 1235);
  });
  test("negativos: redondea la MAGNITUD hacia arriba, conserva el signo", () => {
    assert.equal(redondearDecimalExacto(-0.565, 2), -0.57);
  });
  test("casos sin ambigüedad de precisión (ya exactos): no cambia nada", () => {
    assert.equal(redondearDecimalExacto(2.5, 0), 3);
    assert.equal(redondearDecimalExacto(2.0, 2), 2);
    assert.equal(redondearDecimalExacto(0, 2), 0);
    assert.equal(redondearDecimalExacto(100, 2), 100);
  });
});
