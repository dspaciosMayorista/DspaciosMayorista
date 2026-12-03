import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Candado de BNC del CARRITO B2B (PVP y NETO): `computarReserva` solo distingue error/ausente de un $0 real cuando
// `input.exigirBncVerificada` (o `tipoAsesor !== "interno"`) es verdadero — ver lib/reservar/computo.ts y
// pruebas/impuestoBncTiqueteBloqueoEmpaquetado.test.ts. El carrito arma cada `ReservaInput` con `tipoAsesor:
// "interno"` SIEMPRE (el motor de precio por hotel no necesita saber quién compra; la comisión se decide aparte, a
// nivel de GRUPO, con `opts.b2b`/`planB2BCot`), así que sin este flag el candado nunca se activaría para un carrito
// B2B. Esta prueba es de TEXTO (lee el archivo fuente): confirma que cada construcción de `ReservaInput` del carrito
// efectivamente usa el contexto B2B resuelto por el servidor — nunca `tipoAsesor` ni nada que venga del navegador.

function leer(rel: string): string {
  return readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}

describe("checkout/actions.ts (crearCotizacionCarrito, AL COTIZAR) — exigirBncVerificada usa el contexto B2B real", () => {
  const src = leer("app/tarifario/checkout/actions.ts");

  test("la función toma `opts: OpcionesCarrito` con `b2b?: ContextoAsistenciaB2B | null` resuelto por el servidor (prepararAsistenciaB2B/resolverAliadoDirecto), nunca algo que mande el navegador", () => {
    assert.match(src, /async function crearCotizacionCarrito\(input: \{/);
    assert.match(src, /b2b\?: ContextoAsistenciaB2B \| null;/);
  });

  test("el ReservaInput de cada hotel persona marca exigirBncVerificada desde opts.b2b (nunca desde tipoAsesor, que queda 'interno')", () => {
    const i = src.indexOf("async function crearCotizacionCarrito");
    const fin = src.indexOf("\nasync function", i + 10);
    const cuerpo = src.slice(i, fin > i ? fin : undefined);
    assert.match(cuerpo, /tipoAsesor: "interno", asesorInterno: "", agenciaNombre: "", agenciaAsesor: "", freelanceNombre: "",/, "el motor de precio sigue sin cambiar: tipoAsesor interno");
    assert.match(cuerpo, /exigirBncVerificada: !!opts\?\.b2b,/, "la BNC exige verificación cuando el servidor ya resolvió un aliado B2B real");
    // El flag vive DENTRO del mismo objeto `reserva` que arma `computarReserva`, no suelto en otra parte.
    const iReserva = cuerpo.indexOf("const reserva: ReservaInput = {");
    const iFlag = cuerpo.indexOf("exigirBncVerificada: !!opts?.b2b,", iReserva);
    const iCierre = cuerpo.indexOf("const comp = await computarReserva(sb, reserva);", iReserva);
    assert.ok(iReserva > -1 && iFlag > iReserva && iFlag < iCierre, "exigirBncVerificada debe estar dentro del objeto `reserva` que recibe computarReserva");
  });
});

describe("reservar/actions.ts (convertirCotizacionCarrito, AL CONVERTIR) — exigirBncVerificada usa planB2BCot", () => {
  const src = leer("app/(dashboard)/dashboard/reservar/actions.ts");

  test("planB2BCot sale de leerPlanB2BDePayload(cot.payload) — lo que el servidor congeló al cotizar, nunca algo recibido del cliente en esta llamada", () => {
    assert.match(src, /const planB2BCot: PlanB2BCotizacion \| null = lecturaB2B\.plan;/);
  });

  test("el ReservaInput reconstruido por ítem persona marca exigirBncVerificada desde planB2BCot (nunca desde tipoAsesor, que queda 'interno')", () => {
    const i = src.indexOf("export async function convertirCotizacionCarrito(");
    assert.ok(i > -1, "no se encontró convertirCotizacionCarrito");
    const fin = src.indexOf("\nexport async function", i + 10);
    const cuerpo = src.slice(i, fin > i ? fin : undefined);
    assert.match(cuerpo, /tipoAsesor: "interno", asesorInterno: opts\.asesorInterno \|\| "", agenciaNombre: "", agenciaAsesor: "", freelanceNombre: "",/);
    assert.match(cuerpo, /exigirBncVerificada: planB2BCot != null,/);
    const iReserva = cuerpo.lastIndexOf("const reserva: ReservaInput = {", cuerpo.indexOf("exigirBncVerificada: planB2BCot != null,"));
    const iFlag = cuerpo.indexOf("exigirBncVerificada: planB2BCot != null,", iReserva);
    const iCierre = cuerpo.indexOf("const comp = await computarReserva(sb, reserva);", iReserva);
    assert.ok(iReserva > -1 && iFlag > iReserva && iFlag < iCierre, "exigirBncVerificada debe estar dentro del objeto `reserva` que recibe computarReserva");
  });
});
