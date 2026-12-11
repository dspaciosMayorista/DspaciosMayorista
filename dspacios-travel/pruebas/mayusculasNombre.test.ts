// 356 — normalización de nombres de CLIENTE y PASAJERO a mayúsculas.
// Alcance acotado por el dueño: solo clientes/pasajeros, nunca asesor/firma/agencia/freelance.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { aMayusculasNombre } from "../lib/texto/mayusculas.ts";

describe("aMayusculasNombre", () => {
  test("María-José Muñoz -> MARÍA-JOSÉ MUÑOZ (tildes/Ñ nativos, guion intacto)", () => {
    assert.equal(aMayusculasNombre("María-José Muñoz"), "MARÍA-JOSÉ MUÑOZ");
  });

  test("apóstrofe intacto", () => {
    assert.equal(aMayusculasNombre("O'Connor"), "O'CONNOR");
  });

  test("recorta espacios en los bordes, conserva los internos", () => {
    assert.equal(aMayusculasNombre("  Ana   Pérez  "), "ANA   PÉREZ");
  });

  test("null/undefined/vacío -> cadena vacía, nunca lanza", () => {
    assert.equal(aMayusculasNombre(null), "");
    assert.equal(aMayusculasNombre(undefined), "");
    assert.equal(aMayusculasNombre(""), "");
    assert.equal(aMayusculasNombre("   "), "");
  });

  test("ya en mayúsculas: idempotente", () => {
    assert.equal(aMayusculasNombre("JUAN PÉREZ"), "JUAN PÉREZ");
  });
});
