// #461 — presentación del formulario de reserva de Programas: fecha de salida sin corrimiento y etiqueta del % efectivo.
// La prueba de zona horaria real (TZ=America/Bogota) se corre en un contenedor Linux: Node en Windows ignora TZ.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatFecha } from "../lib/utils.ts";

test("formatFecha: una fecha sola (YYYY-MM-DD) conserva el día en cualquier zona", () => {
  assert.match(formatFecha("2027-03-15"), /^15 de mar\.? de 2027$/);
  assert.match(formatFecha("2027-01-01"), /^01 de ene\.? de 2027$/);
});

test("el formulario de Programas no muestra el % del aliado y etiqueta el % efectivo del programa", () => {
  const form = readFileSync(new URL("../app/(dashboard)/dashboard/reservar/programa/[id]/ProgramaReservaForm.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(form, /aliadoElegido\.pct/);
  assert.match(form, /etiquetaPct=/);
  assert.match(form, /Comisión efectiva del programa/);
  const panel = readFileSync(new URL("../components/cotizacion/TerminosB2BAsistido.tsx", import.meta.url), "utf8");
  assert.match(panel, /etiquetaPct \?\? ETIQUETA_ORIGEN_PCT\[plan\.pct_origen\]/);
});
