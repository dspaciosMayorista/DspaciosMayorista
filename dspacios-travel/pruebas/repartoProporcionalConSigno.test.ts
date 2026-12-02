import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { repartoProporcionalConSigno } from "@/lib/contrato/repartoProporcionalConSigno";

describe("repartoProporcionalConSigno", () => {
  test("total positivo que divide exacto por peso: reparto exacto, suma = total", () => {
    assert.deepEqual(repartoProporcionalConSigno(1000, [50, 50]), [500, 500]);
  });
  test("total positivo que NO divide exacto: el residuo va a la fracción más alta; suma = total", () => {
    const r = repartoProporcionalConSigno(100, [1, 1, 1]);
    assert.equal(r.reduce((s, x) => s + x, 0), 100);
    assert.deepEqual(r.sort((a, b) => b - a), [34, 33, 33]);
  });
  test("total NEGATIVO: mismo reparto proporcional, con signo negativo en todas las partes; suma = total", () => {
    const r = repartoProporcionalConSigno(-100, [1, 1, 1]);
    assert.equal(r.reduce((s, x) => s + x, 0), -100);
    assert.deepEqual(r.map(Math.abs).sort((a, b) => b - a), [34, 33, 33]);
  });
  test("pesos desiguales: proporcional al peso, suma exacta", () => {
    const r = repartoProporcionalConSigno(1000, [300, 100]);
    assert.equal(r.reduce((s, x) => s + x, 0), 1000);
    assert.deepEqual(r, [750, 250]);
  });
  test("total cero: todas las partes en cero", () => {
    assert.deepEqual(repartoProporcionalConSigno(0, [50, 50]), [0, 0]);
  });
  test("sin pesos positivos: todo el total va al primero (no se pierde)", () => {
    assert.deepEqual(repartoProporcionalConSigno(100, [0, 0]), [100, 0]);
  });
  test("un solo peso: todo el total va ahí", () => {
    assert.deepEqual(repartoProporcionalConSigno(777, [1]), [777]);
  });
  test("lista vacía: lista vacía", () => {
    assert.deepEqual(repartoProporcionalConSigno(100, []), []);
  });
});
