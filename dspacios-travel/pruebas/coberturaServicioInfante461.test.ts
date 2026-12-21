// #461 (corrección Codex, dic-2026) — Item 3: "Coverage presentation". Cuando un servicio tiene su venta separable entre quienes pagan y el infante (`LineaServicioPrograma.pvpInfante`,
// migración #461-infantes), `itemsDeServicios` guarda DOS ítems («Asistencia médica» + «Asistencia médica (infante)») para que el documento del PAQUETE ÚNICO pueda atribuir su propia
// tarifa al infante (item 1/2 de esta corrección). Pero la sección «Servicios incluidos» (SIN precios, solo identidad/fechas/cobertura) debe seguir mostrando la MISMA asistencia real
// como UN solo servicio, con su cobertura real unificada (p. ej. "Todos los pasajeros (4)") — no como dos servicios distintos. Esta prueba fija ese comportamiento.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { serviciosDeDocumento } from "../lib/contrato/serviciosDocumento.ts";

describe("fusión del par «nombre» + «nombre (infante)» en la sección Servicios incluidos", () => {
  test("REPRODUCCIÓN DEL HALLAZGO — asistencia dividida en 2 ítems financieros se presenta como UN solo servicio cubriendo a todos (nunca «3 de 4» + «1 de 4» por separado)", () => {
    const lineas = [
      { id: 1, descripcion: "Servicio · Asistencia médica · 2027-03-15 → 2027-03-18 · 3 pax" },
      { id: 2, descripcion: "Servicio · Asistencia médica (infante) · 2027-03-15 → 2027-03-18 · 1 pax" },
    ];
    const out = serviciosDeDocumento(lineas, null, 4);
    assert.equal(out.length, 1, "UN solo servicio, no dos");
    assert.deepEqual(out[0], { nombre: "Asistencia médica", fechaIda: "2027-03-15", fechaRegreso: "2027-03-18", pax: 4, cubre: "Todos los pasajeros (4)" });
  });

  test("cobertura PARCIAL honesta: sin la mitad del infante (histórico, o un servicio que de verdad no la cubre) no se inventa una fusión — queda la pareja real con su «(infante)» visible y su propia cobertura", () => {
    const soloPagan = serviciosDeDocumento([{ id: 1, descripcion: "Servicio · Asistencia médica · 2027-03-15 → 2027-03-18 · 3 pax" }], null, 4);
    assert.deepEqual(soloPagan[0], { nombre: "Asistencia médica", fechaIda: "2027-03-15", fechaRegreso: "2027-03-18", pax: 3, cubre: "3 de 4 pasajeros" });

    const soloInfante = serviciosDeDocumento([{ id: 1, descripcion: "Servicio · Asistencia médica (infante) · 2027-03-15 → 2027-03-18 · 1 pax" }], null, 4);
    assert.deepEqual(soloInfante[0], { nombre: "Asistencia médica (infante)", fechaIda: "2027-03-15", fechaRegreso: "2027-03-18", pax: 1, cubre: "1 de 4 pasajeros" });
  });

  test("NO fusiona servicios genuinamente distintos que coincidan en fecha pero NO formen un par real (nombres distintos, sin sufijo exacto «(infante)»)", () => {
    const lineas = [
      { id: 1, descripcion: "Servicio · Tour Islas · 2027-03-15 → 2027-03-18 · 3 pax" },
      { id: 2, descripcion: "Servicio · Tour Volcán · 2027-03-15 → 2027-03-18 · 1 pax" },
    ];
    const out = serviciosDeDocumento(lineas, null, 4);
    assert.equal(out.length, 2, "dos servicios realmente distintos, nunca fusionados");
    assert.deepEqual(out.map((s) => s.nombre), ["Tour Islas", "Tour Volcán"]);
  });

  test("NO fusiona el mismo nombre+«(infante)» si las fechas NO coinciden (no son la misma línea partida en dos bolsas)", () => {
    const lineas = [
      { id: 1, descripcion: "Servicio · Asistencia médica · 2027-03-15 → 2027-03-18 · 3 pax" },
      { id: 2, descripcion: "Servicio · Asistencia médica (infante) · 2027-04-01 → 2027-04-04 · 1 pax" },
    ];
    const out = serviciosDeDocumento(lineas, null, 4);
    assert.equal(out.length, 2, "fechas distintas: no es el mismo par, se muestran aparte");
  });

  test("ítems con infante EXPLÍCITO $0 (item 1 de esta corrección): el tour se presenta como UN servicio que cubre a todos, sin exponer el $0 (esta sección nunca muestra precios)", () => {
    const lineas = [
      { id: 1, descripcion: "Servicio · Tour · 2 pax" },
      { id: 2, descripcion: "Servicio · Tour (infante) · 1 pax" },
    ];
    const out = serviciosDeDocumento(lineas, null, 3);
    assert.equal(out.length, 1);
    assert.deepEqual(out[0], { nombre: "Tour", fechaIda: null, fechaRegreso: null, pax: 3, cubre: "Todos los pasajeros (3)" });
  });

  test("sin infantes (comportamiento idéntico al de siempre): una sola línea de servicio nunca pasa por la fusión", () => {
    const out = serviciosDeDocumento([{ id: 1, descripcion: "Servicio · Tour · 2027-03-15 → 2027-03-18 · 2 pax" }], null, 2);
    assert.deepEqual(out[0], { nombre: "Tour", fechaIda: "2027-03-15", fechaRegreso: "2027-03-18", pax: 2, cubre: "Todos los pasajeros (2)" });
  });
});
