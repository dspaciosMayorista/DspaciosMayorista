// #461 — FECHAS REALES de cobertura de la asistencia (línea del contrato → documento del cliente). Los esperados se calcularon a mano.
//   · asistencia por día: de la fecha de salida/entrada al último día cubierto (días cubiertos = noches de la salida o días del programa, + 1 por noche adicional);
//   · asistencia del catálogo: del día de salida al regreso (noches del viaje, adicionales incluidas);
//   · un servicio sin calendario propio (tour, traslado, «otro») NO lleva fechas: el documento dice «Por confirmar»; los contratos históricos NO se reescriben.
import test from "node:test";
import assert from "node:assert/strict";
import { lineaAsistenciaDiaria, liquidarServiciosPrograma, type ServicioCatalogo, type ConfigServicioPrograma } from "../lib/programas/serviciosAdicionales461.ts";
import { itemsDeServicios } from "../lib/programas/obligacionesServicios461.ts";
import { serviciosDeDocumento, leerLineaServicio } from "../lib/contrato/serviciosDocumento.ts";

const P = { moneda: "USD", pct_mk: 0.2, pct_fee_tarjeta: 0.03, asistencia_medica_dia: 2 };
const linea = (dias: number, ida = "2027-03-10") => {
  const r = lineaAsistenciaDiaria({ programa: P, pax: 2, dias, proveedorId: 77, fechaIdaIso: ida });
  assert.ok(r.ok && r.linea); return r.linea!;
};

test("asistencia por día: 3 días desde el 10/03 → 10/03 → 12/03; +1 día por noche adicional (13/03, 14/03)", () => {
  assert.deepEqual(linea(3).fechas, { desde: "2027-03-10", hasta: "2027-03-12" });
  assert.deepEqual(linea(4).fechas, { desde: "2027-03-10", hasta: "2027-03-13" });
  assert.deepEqual(linea(5).fechas, { desde: "2027-03-10", hasta: "2027-03-14" });
});

test("cruza fin de mes y de año sin desfases (UTC puro)", () => {
  assert.equal(linea(4, "2027-03-30").fechas!.hasta, "2027-04-02");
  assert.equal(linea(3, "2027-12-30").fechas!.hasta, "2028-01-01");
});

test("la línea del contrato lleva «Servicio · nombre · ida → regreso · N pax» y el documento la lee de vuelta", () => {
  const [it] = itemsDeServicios([linea(4)]);
  assert.equal(it.descripcion, "Servicio · Asistencia médica · 2027-03-10 → 2027-03-13 · 2 pax");
  const leida = leerLineaServicio(it.descripcion)!;
  assert.deepEqual([leida.nombre, leida.fechaIda, leida.fechaRegreso, leida.pax], ["Asistencia médica", "2027-03-10", "2027-03-13", 2]);
  const [s] = serviciosDeDocumento([it], null, 2);
  assert.equal(s.fechaIda, "2027-03-10");
});

test("sin fecha de salida válida NO se inventa ninguna fecha (queda «Por confirmar»)", () => {
  const r = lineaAsistenciaDiaria({ programa: P, pax: 2, dias: 3, proveedorId: 77 });
  assert.ok(r.ok && r.linea && r.linea.fechas === undefined);
  const [it] = itemsDeServicios([r.linea!]);
  assert.equal(it.descripcion, "Servicio · Asistencia médica · 2 pax");
  assert.equal(serviciosDeDocumento([it], null, 2)[0].fechaIda, null);
});

test("contratos HISTÓRICOS: una línea guardada sin fechas sigue sin ellas (el documento no las deduce del catálogo de hoy)", () => {
  const s = serviciosDeDocumento([{ descripcion: "Servicio · Asistencia médica · 3 pax" }], null, 3)[0];
  assert.deepEqual([s.fechaIda, s.fechaRegreso], [null, null]);
});

const cat = (id: number, nombre: string, categoria: string): ReadonlyMap<number, ServicioCatalogo> => new Map([[id, { id, nombre, categoria, moneda: "USD", liquidacion: "dia", proveedorId: 88 }]]);
const tarifas = (id: number) => new Map([[id, { temporadas: [{ id: 1, servicio_id: id, nombre: "V", fecha_inicio: "2027-01-01", fecha_fin: "2027-12-31", compra_inicio: null, compra_fin: null, prioridad: 1, precio_persona: 5, precio_infante: null, recargo_individual: null } as never], grupos: [] }]]);
test("asistencia del CATÁLOGO: del día de salida al regreso (noches del viaje); el tour NO lleva fechas", () => {
  const cfg: ConfigServicioPrograma[] = [{ servicioId: 500, origen: "obligatorio", modo: "persona" }, { servicioId: 501, origen: "obligatorio", modo: "persona" }];
  const catalogo = new Map([...cat(500, "Asistencia X", "asistencia"), ...cat(501, "Tour Y", "tour_traslado")]);
  const r = liquidarServiciosPrograma({ programa: { ...P, asistencia_medica_dia: 0 }, configs: cfg, catalogo, tarifas: new Map([...tarifas(500), ...tarifas(501)]), seleccion: [], fechaViaje: new Date("2027-03-15T00:00:00"), fechaIdaIso: "2027-03-15", nochesViaje: 4, paxConSilla: 2, infantes: 0 });
  assert.ok(r.ok);
  if (!r.ok) return;
  const a = r.lineas.find((l) => l.categoria === "asistencia")!, t = r.lineas.find((l) => l.categoria !== "asistencia")!;
  assert.deepEqual(a.fechas, { desde: "2027-03-15", hasta: "2027-03-19" });
  assert.equal(t.fechas, undefined);
});
