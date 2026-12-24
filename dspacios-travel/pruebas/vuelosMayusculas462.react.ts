/* eslint-disable @typescript-eslint/no-explicit-any -- filas de la BD en memoria del arnés: forma libre */
// R462 — vuelos: la acción REAL de edición de la silla manda nombres/apellidos en MAYÚSCULAS al RPC (BD en memoria del arnés).
import { usarBD } from "./support/fechaNegocioArnes.ts";
import { describe, test } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";
type F = Record<string, any>;

// ── Vuelos: edición de la silla por la acción real ──
const { editarPasajeroSilla } = await import("../app/(dashboard)/dashboard/vuelos/actions.ts");

describe("R462 — vuelos: edición de pasajero en la silla", () => {
  test("el RPC editar_pasajero_silla recibe nombres/apellidos en mayúsculas; documento y demás campos intactos", async () => {
    const bd = usarBD({}, { editar_pasajero_silla: () => null });
    const r = await editarPasajeroSilla(5, 2, {
      pasajero_nombres: " josé-luis ñúñez", pasajero_apellidos: "o'connor peña ", tipo_doc: "CC", numero_doc: "abc-123", nacimiento: "1990-01-01",
      asesor: "Asesor d'Ávila", hotel: "Hotel Sol", acomodacion: "Doble", plazo: "2027-01-01",
    }, { numero_contrato: null, contrato_manual: null, updated_at: "2026-12-01T00:00:00Z" }, { numero_contrato: "", record: "" } as never);
    assert.equal(r.ok, true, JSON.stringify(r));
    const d = (bd.llamadasRpc.find((c) => c.fn === "editar_pasajero_silla")!.args as F).p_datos;
    assert.deepEqual([d.pasajero_nombres, d.pasajero_apellidos, d.numero_doc, d.asesor], ["JOSÉ-LUIS ÑÚÑEZ", "O'CONNOR PEÑA", "abc-123", "ASESOR D'ÁVILA"]);
  });
});
