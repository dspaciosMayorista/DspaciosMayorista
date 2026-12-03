import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { distribuirReduccionConTope } from "@/lib/contrato/distribuirReduccionConTope";

describe("distribuirReduccionConTope", () => {
  test("un solo índice con margen de sobra: absorbe todo, sin restante", () => {
    const r = distribuirReduccionConTope(100, [150], [149]);
    assert.deepEqual(r, { partes: [-100], restante: 0 });
  });

  test("un índice sin margen (tope 0) excluido; el otro absorbe todo", () => {
    const r = distribuirReduccionConTope(100, [1, 150], [0, 149]);
    assert.deepEqual(r, { partes: [0, -100], restante: 0 });
  });

  test("dos índices con margen de sobra: reparto proporcional por peso, suma exacta", () => {
    const r = distribuirReduccionConTope(100, [200, 200], [199, 199]);
    assert.deepEqual(r, { partes: [-50, -50], restante: 0 });
  });

  test("uno se satura y el excedente cae ENTERO sobre el otro (water-filling de una vuelta)", () => {
    const r = distribuirReduccionConTope(30, [1, 1, 1], [8, 8, 1000]);
    assert.deepEqual(r.partes, [-8, -8, -14]);
    assert.equal(r.restante, 0);
  });

  test("el margen RESTANTE (no el tope original) decide la saturación en vueltas posteriores — sin esto un índice puede perder más de su propio tope", () => {
    // Si la 2ª vuelta comparara contra el tope ORIGINAL (12) en vez del margen que le queda (2, tras ya
    // habérsele quitado 10 en la 1ª vuelta), el índice 2 terminaría perdiendo 14 — más que su propio tope.
    const r = distribuirReduccionConTope(30, [1, 1, 1], [8, 8, 12]);
    assert.deepEqual(r.partes, [-8, -8, -12]);
    assert.equal(r.restante, 2, "los topes combinados (8+8+12=28) no alcanzan para 30: el faltante real es 2");
    assert.ok(r.partes.every((p, i) => Math.abs(p) <= [8, 8, 12][i]), "ningún índice pierde más que su propio tope");
  });

  test("ningún margen (todos los topes en 0): nada se quita, todo queda como restante", () => {
    const r = distribuirReduccionConTope(100, [1, 1], [0, 0]);
    assert.deepEqual(r, { partes: [0, 0], restante: 100 });
  });

  test("topes combinados insuficientes: satura a todos exactamente en su tope, el resto queda como restante", () => {
    const r = distribuirReduccionConTope(50, [1, 1], [10, 10]);
    assert.deepEqual(r.partes, [-10, -10]);
    assert.equal(r.restante, 30);
  });

  test("magnitud 0 o lista vacía: sin cambios", () => {
    assert.deepEqual(distribuirReduccionConTope(0, [1, 1], [10, 10]), { partes: [0, 0], restante: 0 });
    assert.deepEqual(distribuirReduccionConTope(10, [], []), { partes: [], restante: 10 });
  });
});
