import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { esGeneracionActiva, filtrarPublicacionActiva } from "../lib/paquetes/publicacionActiva.ts";
import { agruparPorHotel, precioDobleReferencia } from "../lib/paquetes/armadoPestanas.ts";

describe("esGeneracionActiva", () => {
  test("sin publicación por lotes (porGeneracion=false): solo las filas SIN generación (heredadas)", () => {
    assert.equal(esGeneracionActiva({ generacion: null }, { porGeneracion: false, generacionPublicada: null }), true);
    assert.equal(esGeneracionActiva({ generacion: 3 }, { porGeneracion: false, generacionPublicada: null }), false, "una fila con generación nunca es 'activa' si el paquete no publica por lotes");
  });
  test("con publicación por lotes (porGeneracion=true): solo la generación publicada", () => {
    assert.equal(esGeneracionActiva({ generacion: 5 }, { porGeneracion: true, generacionPublicada: 5 }), true);
    assert.equal(esGeneracionActiva({ generacion: 4 }, { porGeneracion: true, generacionPublicada: 5 }), false, "una generación vieja o a medio publicar no es la activa");
    assert.equal(esGeneracionActiva({ generacion: null }, { porGeneracion: true, generacionPublicada: 5 }), false, "una fila heredada (sin generación) tampoco, en cuanto el paquete publica por lotes");
  });
});

describe("filtrarPublicacionActiva", () => {
  test("excluye generación inactiva Y filas manualmente ocultadas — ninguna influye en lo que sobrevive", () => {
    const filas = [
      { id: 1, generacion: null },
      { id: 2, generacion: 7 }, // otra generación: nunca la activa aquí
      { id: 3, generacion: null },
    ];
    const r = filtrarPublicacionActiva(filas, { porGeneracion: false, generacionPublicada: null }, new Set([3]));
    assert.deepEqual(r.map((f) => f.id), [1], "2 se descarta por generación distinta; 3 por estar en tarifario_fila_oculta");
  });

  test("una fila ocultada manualmente nunca aparece, aunque sea de la generación activa", () => {
    const filas = [{ id: 10, generacion: null }, { id: 11, generacion: null }];
    const r = filtrarPublicacionActiva(filas, { porGeneracion: false, generacionPublicada: null }, new Set([11]));
    assert.deepEqual(r.map((f) => f.id), [10]);
  });

  test("sin filas ocultadas y toda la misma generación: nada se descarta", () => {
    const filas = [{ id: 1, generacion: 2 }, { id: 2, generacion: 2 }];
    const r = filtrarPublicacionActiva(filas, { porGeneracion: true, generacionPublicada: 2 }, new Set());
    assert.deepEqual(r.map((f) => f.id), [1, 2]);
  });
});

describe("integración — Paquetes → Tarifario: una fila ocultada manualmente no aparece NI influye en «Doble desde»", () => {
  test("la fila doble más barata está ocultada: «Doble desde» toma la siguiente, nunca la ocultada", () => {
    const filas = [
      { id: 1, generacion: null, modulo: "bloqueo", hotel_nombre: "Hotel A", acomodacion: "doble", precio_pvp: 100000 }, // la más barata — SE OCULTA
      { id: 2, generacion: null, modulo: "bloqueo", hotel_nombre: "Hotel A", acomodacion: "doble", precio_pvp: 150000 },
      { id: 3, generacion: null, modulo: "bloqueo", hotel_nombre: "Hotel A", acomodacion: "sencilla", precio_pvp: 90000 },
    ];
    const activas = filtrarPublicacionActiva(filas, { porGeneracion: false, generacionPublicada: null }, new Set([1]));
    assert.deepEqual(activas.map((f) => f.id), [2, 3], "la fila 1 (ocultada) no debe llegar ni a la tabla ni a la agrupación");
    const [grupo] = agruparPorHotel(activas);
    assert.equal(grupo.dobleDesde, 150000, "nunca 100000 — ese precio está ocultado, no debe influir en «Doble desde»");
    assert.deepEqual(grupo.filas.map((f) => f.id), [2, 3], "la fila ocultada tampoco aparece en el detalle del grupo");
  });

  test("control: sin ocultar nada, «Doble desde» sí toma la más barata", () => {
    const filas = [
      { id: 1, generacion: null, modulo: "bloqueo", hotel_nombre: "Hotel A", acomodacion: "doble", precio_pvp: 100000 },
      { id: 2, generacion: null, modulo: "bloqueo", hotel_nombre: "Hotel A", acomodacion: "doble", precio_pvp: 150000 },
    ];
    const activas = filtrarPublicacionActiva(filas, { porGeneracion: false, generacionPublicada: null }, new Set());
    assert.equal(precioDobleReferencia(activas), 100000);
  });
});
