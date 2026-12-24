// #461 (ronda 4, cierre 1) — los datos de pasajero que la base rechazaría al guardar se rechazan ANTES de numerar la reserva de Programas.
// Antes: un menor con CC llegaba a `crear_pasajeros_contrato` DESPUÉS de crear contrato, comisión y obligación (y el deshacer podía fallar).
import { test } from "node:test";
import assert from "node:assert/strict";
import { errorPasajeroReserva, errorPasajerosReserva } from "../lib/personas/tiposDocumento.ts";

const ok = { nombres: "Ana", apellidos: "Ruiz", tipoDoc: "CC", numeroDoc: "2000100", fechaNacimiento: "1985-06-15" };

test("un adulto válido no tiene error", () => {
  assert.equal(errorPasajeroReserva(ok, 0, 41), null);
});

test("un menor con CC se rechaza con el mensaje de la base (usa RC o TI)", () => {
  assert.equal(errorPasajeroReserva({ ...ok, fechaNacimiento: "2018-06-15" }, 2, 8), "Pasajero 3: un menor no puede tener CC (usa RC o TI).");
});

test("sin tipo elegido el servidor asume CC: un menor sin tipo también se rechaza", () => {
  assert.match(errorPasajeroReserva({ ...ok, tipoDoc: "", fechaNacimiento: "2018-06-15" }, 0, 8) ?? "", /un menor no puede tener CC/);
});

test("un menor con RC o TI es válido; con 18 años cumplidos CC es válido", () => {
  assert.equal(errorPasajeroReserva({ ...ok, tipoDoc: "RC", fechaNacimiento: "2018-06-15" }, 0, 8), null);
  assert.equal(errorPasajeroReserva({ ...ok, tipoDoc: "TI", fechaNacimiento: "2012-06-15" }, 0, 14), null);
  assert.equal(errorPasajeroReserva({ ...ok, fechaNacimiento: "2009-03-15" }, 0, 18), null);
});

test("sin fecha de salida (edad desconocida) no se inventa la regla de menores", () => {
  assert.equal(errorPasajeroReserva(ok, 0, null), null);
});

test("nombre, documento y fecha son obligatorios; tipo inválido y formato se rechazan", () => {
  assert.match(errorPasajeroReserva({ ...ok, nombres: "", apellidos: " " }, 0, 41) ?? "", /nombre es obligatorio/);
  assert.match(errorPasajeroReserva({ ...ok, numeroDoc: " " }, 0, 41) ?? "", /número de documento es obligatorio/);
  assert.match(errorPasajeroReserva({ ...ok, numeroDoc: "12A45" }, 0, 41) ?? "", /solo números/);
  assert.equal(errorPasajeroReserva({ ...ok, tipoDoc: "PAS", numeroDoc: "AB123456" }, 0, 41), null, "el pasaporte admite letras");
  assert.match(errorPasajeroReserva({ ...ok, tipoDoc: "XX" }, 0, 41) ?? "", /tipo de documento no es válido/);
  assert.match(errorPasajeroReserva({ ...ok, fechaNacimiento: "" }, 0, null) ?? "", /fecha de nacimiento es obligatoria/);
});

test("la lista: devuelve el primer error por orden y rechaza el documento repetido", () => {
  const nino = { ...ok, numeroDoc: "2000102", fechaNacimiento: "2018-06-15" };
  assert.equal(errorPasajerosReserva([ok, { ...ok, numeroDoc: "2000101" }, nino], [41, 41, 8]), "Pasajero 3: un menor no puede tener CC (usa RC o TI).");
  assert.equal(errorPasajerosReserva([ok, { ...ok, numeroDoc: "2000101" }, { ...nino, tipoDoc: "RC" }], [41, 41, 8]), null);
  assert.equal(errorPasajerosReserva([ok, ok], [41, 41]), "Documento repetido en la lista de pasajeros.");
  assert.equal(errorPasajerosReserva([], []), null, "la vista previa de términos no manda pasajeros");
});
