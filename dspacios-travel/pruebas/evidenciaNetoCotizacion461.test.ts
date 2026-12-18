// #461 (ronda 16) — la cotización de Programa en NETO guarda en su `payload` (solo servidor) lo que el servidor liquidó para demostrar las tarifas por clase en el documento; el documento nunca recibe esos importes.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { evidenciaNetoDelPayload } from "../lib/cotizacion/paqueteSnapshotDocumento.ts";

const ok = { evidenciaNeto: { baseCentavos: 200_000_000, comisionCentavos: 10_000_000, comisionServiciosCentavos: 150_000, pctEfectivo: 0.05, regla: { modo: "pct", valor: 20 } } };

test("payload válido → evidencia (centavos enteros, regla del programa)", () => {
  assert.deepEqual(evidenciaNetoDelPayload(ok), { baseCentavos: 200_000_000, comisionCentavos: 10_000_000, comisionServiciosCentavos: 150_000, pctEfectivo: 0.05, regla: { modo: "pct", valor: 20 } });
  assert.equal(evidenciaNetoDelPayload({ evidenciaNeto: { ...ok.evidenciaNeto, comisionServiciosCentavos: undefined } })?.comisionServiciosCentavos, 0, "sin servicios = 0");
});

test("cualquier forma inesperada → null (el documento muestra el total exacto, sin tarifas inventadas)", () => {
  for (const malo of [null, undefined, {}, { evidenciaNeto: null }, { evidenciaNeto: { ...ok.evidenciaNeto, baseCentavos: 1.5 } }, { evidenciaNeto: { ...ok.evidenciaNeto, comisionCentavos: -1 } }, { evidenciaNeto: { ...ok.evidenciaNeto, pctEfectivo: "x" } }, { evidenciaNeto: { ...ok.evidenciaNeto, comisionServiciosCentavos: 0.5 } }]) {
    assert.equal(evidenciaNetoDelPayload(malo), null);
  }
  assert.equal(evidenciaNetoDelPayload({ evidenciaNeto: { ...ok.evidenciaNeto, regla: { modo: "otra", valor: 1 } } })?.regla, null, "regla desconocida = sin regla (el reparto se rechaza río abajo)");
});

test("CABLEADO: solo el aliado en NETO guarda la evidencia en el payload (no en el detalle público) y la vista del navegador no la lleva", () => {
  const src = fs.readFileSync("app/(dashboard)/dashboard/reservar/actions.ts", "utf8");
  assert.match(src, /actor\.tipo === "aliado" && cot\.plan\?\.modoCompra === "neta" && cot\.evidenciaNeto \? \{ evidenciaNeto: cot\.evidenciaNeto \} : \{\}/);
  const vista = src.slice(src.indexOf("function vistaClienteDe"), src.indexOf("/** Vista previa de la cotización"));
  assert.doesNotMatch(vista, /evidenciaNeto/);
  const guardar = src.slice(src.indexOf("export async function guardarCotizacionPrograma"));
  const det = guardar.slice(guardar.indexOf("const detalle = {"), guardar.indexOf("const payload = {"));
  assert.ok(det.length > 50 && det.length < 1500, "se aisló el bloque del detalle");
  assert.doesNotMatch(det, /evidenciaNeto/, "el detalle (que alimenta el documento) no lleva la evidencia");
  const pagina = fs.readFileSync("app/cot/[token]/page.tsx", "utf8");
  assert.match(pagina, /evidenciaNetoPrograma = cot\.tipo === "programa" && netoTotalExigible != null \? await evidenciaNetoDelDocumentoPublico\(sb, token\) : null/);
});
