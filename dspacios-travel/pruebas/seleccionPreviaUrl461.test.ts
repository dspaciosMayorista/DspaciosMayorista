// #461 (corrección Codex, dic-2026 — ronda 3, item 3) — "preserve selection when continuing to quotation": round-trip EXACTO entre
// `queryStringDeSeleccion` (lo que arma `ProgramaReservaForm.hrefCotizarConSeleccion` al salir de la vista previa de comisión) y
// `seleccionDesdeSearchParams` (lo que `PaginaCotizarPrograma` usa para sembrar el estado inicial de la cotización real). Cubre las tres
// estructuras de precio (categoría, salida, hotel+vigencia) con niños, infantes y servicios opcionales — nunca un importe viaja en la URL.
import { test } from "node:test";
import assert from "node:assert/strict";
import { queryStringDeSeleccion, seleccionDesdeSearchParams } from "../lib/programas/seleccionPreviaUrl.ts";

function spDe(qs: string): Record<string, string | string[] | undefined> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(qs)) out[k] = v;
  return out;
}

test("modo SALIDA con infantes y servicios opcionales: round-trip exacto", () => {
  const qs = queryStringDeSeleccion({
    modoSalida: true, modoHotel: false, categoriaId: 11, fechaIda: "2027-03-01",
    ninos: 1, infantes: 2, habs: { doble: 1, sencilla: 1 }, serviciosSel: [5, 9], modoCompra: "neta",
  });
  const sel = seleccionDesdeSearchParams(spDe(qs));
  assert.deepEqual(sel, {
    categoriaId: 11, habs: { doble: 1, sencilla: 1 }, ninos: 1, infantes: 2, fechaIda: "2027-03-01",
    serviciosSel: [5, 9], modoCompra: "neta",
  });
  assert.match(qs, /salida=11/, "modo salida codifica bajo el parámetro 'salida', no 'categoria'");
});

test("modo CATEGORÍA (matriz): round-trip exacto, sin estancia de hotel", () => {
  const qs = queryStringDeSeleccion({
    modoSalida: false, modoHotel: false, categoriaId: 7, fechaIda: "2027-05-10",
    ninos: 0, infantes: 0, habs: { doble: 2 }, serviciosSel: [], modoCompra: "comisionable",
  });
  const sel = seleccionDesdeSearchParams(spDe(qs));
  assert.deepEqual(sel, { categoriaId: 7, habs: { doble: 2 }, fechaIda: "2027-05-10", modoCompra: "comisionable" });
  assert.match(qs, /categoria=7/);
  assert.doesNotMatch(qs, /salida=|hotel=|modalidad=/);
});

test("modo HOTEL + VIGENCIA con noches adicionales y régimen regular: round-trip exacto", () => {
  const qs = queryStringDeSeleccion({
    modoSalida: false, modoHotel: true, categoriaId: 0, hotelId: 42, modalidad: "regular", adicionales: 3,
    fechaIda: "2027-07-01", ninos: 1, infantes: 0, habs: { doble: 1 }, serviciosSel: [3],
  });
  const sel = seleccionDesdeSearchParams(spDe(qs));
  assert.deepEqual(sel, {
    habs: { doble: 1 }, ninos: 1, fechaIda: "2027-07-01", serviciosSel: [3],
    estancia: { hotelId: 42, modalidad: "regular", nochesAdicionales: 3 },
  });
});

test("hotel sin noches adicionales ni régimen explícito: adicionales=0 y modalidad por defecto 'privado' NUNCA se envían como elegidos a propósito en la URL, pero la decodificación sigue dando la estancia completa", () => {
  const qs = queryStringDeSeleccion({
    modoSalida: false, modoHotel: true, categoriaId: 0, hotelId: 9, modalidad: "privado", adicionales: 0,
    habs: { sencilla: 1 }, serviciosSel: [],
  });
  assert.doesNotMatch(qs, /adicionales=/, "0 noches adicionales no se escribe en la URL");
  const sel = seleccionDesdeSearchParams(spDe(qs));
  assert.deepEqual(sel?.estancia, { hotelId: 9, modalidad: "privado", nochesAdicionales: 0 });
});

test("sin selección (0 habitaciones, sin fecha): seleccionDesdeSearchParams devuelve undefined — nunca un objeto vacío a medias", () => {
  assert.equal(seleccionDesdeSearchParams({}), undefined);
  assert.equal(seleccionDesdeSearchParams(undefined), undefined);
});

test("nunca se codifica ningún importe/precio en la URL — solo selección", () => {
  const qs = queryStringDeSeleccion({
    modoSalida: true, modoHotel: false, categoriaId: 1, habs: { doble: 2 }, serviciosSel: [1, 2], modoCompra: "neta",
  });
  for (const prohibido of ["precio", "total", "comision", "pvp", "neto", "importe"]) {
    assert.ok(!qs.toLowerCase().includes(prohibido), `la URL no debe mencionar '${prohibido}': ${qs}`);
  }
});

test("un parámetro hab_ inválido o en 0 se descarta en la decodificación (nunca una habitación fantasma)", () => {
  const sel = seleccionDesdeSearchParams({ categoria: "3", hab_doble: "0", hab_triple: "abc", hab_sencilla: "2" });
  assert.deepEqual(sel, { categoriaId: 3, habs: { sencilla: 2 } });
});
