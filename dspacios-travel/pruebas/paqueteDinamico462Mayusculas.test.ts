// PR #462 — dynamic package quotation (`construirCotizacionDin`): the personal titular is stored in UPPER CASE in the row, the payload and the document snapshot (all three
// read the same value), the registry of persons derived from the payload agrees, and agency / freelance / advisor identities, document, phone and e-mail are untouched.
// Real save/document path: see supabase/scripts/real_462/escenarios_din_462.mjs (production build + PostgreSQL).
import test from "node:test";
import assert from "node:assert/strict";
import { construirCotizacionDin } from "../lib/paqueteDinamico/cotizacion.ts";
import type { PaqueteDin } from "../lib/paqueteDinamico/calculo.ts";
import { participantesDesdeCotizacion } from "../lib/personas/cotizacion.ts";

const calc: PaqueteDin = {
  esquema: "neta_markup", pvpModo: null, moneda: "COP", pctMk: 0.2, usaVuelo: false, usaHotel: true, usaServicios: true,
  vuelo: { neto: { adulto: null, nino: null, infante: null }, pvp: { adulto: null, nino: null, infante: null } },
  hotel: { nombre: "Hotel Prueba", neto: { sencilla: 1, doble: 700000, triple: 1, multiple: 1, nino: 300000, nino2: 200000, infante: 0 }, pvp: {} },
  servicios: [{ id: "s1", nombre: "Tour", neto: 100000, pvp: null }],
};
const CLIENTE = { nombres: "ana-maría", apellidos: "muñoz d'ávila", tipoDoc: "CC", numeroDoc: "1005001462", telefono: "3001234567", email: "Ana.Maria@Example.test" };
const base = { paqueteId: 1, paqueteNombre: "Paq", destino: "Cartagena", hotelId: 1, vueloId: null, calc, composicion: { habitaciones: { doble: 1 }, ninos: 0, ninos2: 0, infantes: 0 },
  cliente: CLIENTE, fechaIda: "2030-05-10", fechaRegreso: "2030-05-13", vigenciaHasta: "2030-05-01", asesorInterno: "", agenciaNombre: "", freelanceNombre: "" };
const UP = "ANA-MARÍA MUÑOZ D'ÁVILA";
type Cab = { cliente: string; cliente_documento: string; asesor: string | null; payload: { cliente: Record<string, string>; agenciaNombre: string; freelanceNombre: string }; detalle: { venta: { cliente: string; asesor: string | null } } };

for (const [tipo, extra, asesor] of [
  ["interno", { tipoAsesor: "interno" as const, asesorInterno: "Luis Núñez" }, "LUIS NÚÑEZ"],
  ["agencia", { tipoAsesor: "agencia" as const, agenciaNombre: "Viajes d'Ávila S.A.S." }, "VIAJES D'ÁVILA S.A.S."],
  ["freelance", { tipoAsesor: "freelance" as const, freelanceNombre: "José Núñez-Peña" }, "JOSÉ NÚÑEZ-PEÑA"],
] as const) {
  test(`construirCotizacionDin (${tipo}): titular en mayúsculas en fila, payload y documento; identidad del asesor/aliado y contacto intactos`, () => {
    const r = construirCotizacionDin({ ...base, ...extra } as never);
    assert.ok(r.ok, r.ok ? "" : r.error);
    if (!r.ok) return;
    const c = r.cabecera as unknown as Cab;
    assert.equal(c.cliente, UP);
    assert.equal(c.detalle.venta.cliente, UP);
    assert.equal(c.payload.cliente.nombres, "ANA-MARÍA");
    assert.equal(c.payload.cliente.apellidos, "MUÑOZ D'ÁVILA");
    assert.equal(c.cliente_documento, "1005001462");
    assert.equal(c.payload.cliente.numeroDoc, "1005001462");
    assert.equal(c.payload.cliente.telefono, "3001234567");
    assert.equal(c.payload.cliente.email, "Ana.Maria@Example.test");
    assert.equal(c.asesor, asesor);
    assert.equal(c.detalle.venta.asesor, asesor);
    assert.equal(c.payload.agenciaNombre, extra.tipoAsesor === "agencia" ? "VIAJES D'ÁVILA S.A.S." : "");
    assert.equal(c.payload.freelanceNombre, extra.tipoAsesor === "freelance" ? "JOSÉ NÚÑEZ-PEÑA" : "");
  });
}

test("construirCotizacionDin: el registro de personas (titular) se deriva del mismo payload y queda en mayúsculas", () => {
  const r = construirCotizacionDin({ ...base, tipoAsesor: "interno", asesorInterno: "Luis" } as never);
  assert.ok(r.ok);
  if (!r.ok) return;
  const parts = participantesDesdeCotizacion({ id: 1, tenant: "mayorista", tipo: "manual", payload: r.cabecera.payload as never, creado_por_id: null } as never) as unknown as { observaciones: { campo: string; valor: string }[] }[] | { participantes?: unknown };
  const lista = Array.isArray(parts) ? parts : [];
  const obs = (lista[0]?.observaciones ?? []).filter((o) => o.campo === "nombres" || o.campo === "apellidos").map((o) => o.valor);
  assert.deepEqual(obs, ["ANA-MARÍA", "MUÑOZ D'ÁVILA"]);
});

test("construirCotizacionDin: solo nombre (sin apellidos) y nombre vacío", () => {
  const solo = construirCotizacionDin({ ...base, tipoAsesor: "interno", asesorInterno: "L", cliente: { ...CLIENTE, nombres: "ñandú", apellidos: "" } } as never);
  assert.ok(solo.ok);
  if (solo.ok) assert.equal((solo.cabecera as unknown as Cab).cliente, "ÑANDÚ");
  const vacio = construirCotizacionDin({ ...base, tipoAsesor: "interno", asesorInterno: "L", cliente: { ...CLIENTE, nombres: " ", apellidos: "" } } as never);
  assert.equal(vacio.ok, false);
});
