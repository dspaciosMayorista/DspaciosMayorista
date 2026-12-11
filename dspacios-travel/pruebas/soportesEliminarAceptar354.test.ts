// 354 · reglas PURAS de eliminar un soporte rechazado (sin red, sin base): orquestación de las dos fases
// (reservar en base → Storage → confirmar) con dependencias inyectadas.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { eliminarSoporteRechazado, type DepsEliminar, type ReclamoEliminar } from "../lib/soportes/eliminar.ts";
import { construirCorreoRechazo } from "../lib/soportes/rechazo.ts";

describe("construirCorreoRechazo (354) — texto exacto pedido por el dueño", () => {
  test("incluye literalmente «Tu soporte de abono fue rechazado. Motivo: ... Elimina el soporte rechazado y sube el comprobante correcto.»", () => {
    const c = construirCorreoRechazo({ numeroVisible: "00-0451", archivo: "pago.pdf", motivo: "no se lee el valor", url: "http://x/y" });
    assert.ok(c.texto.includes("Tu soporte de abono fue rechazado. Motivo: no se lee el valor. Elimina el soporte rechazado y sube el comprobante correcto."));
    assert.ok(c.html.includes("Tu soporte de abono fue rechazado. Motivo: no se lee el valor. Elimina el soporte rechazado y sube el comprobante correcto."));
  });
});

function deps(o: Partial<{
  reclamoData: ReclamoEliminar | null; reclamoError: string | null;
  storageError: string | null; cerrarError: string | null;
  llamadas: string[];
}> = {}) {
  const llamadas = o.llamadas ?? [];
  const d: DepsEliminar = {
    reclamar: async (id, actor) => {
      llamadas.push(`reclamar:${id}:${actor}`);
      return { data: o.reclamoData ?? { id, numero_contrato: "00-0001", path: `00-0001/${id}.pdf` }, error: o.reclamoError ? { message: o.reclamoError } : null };
    },
    borrarStorage: async (path) => { llamadas.push(`storage:${path}`); return { error: o.storageError ? { message: o.storageError } : null }; },
    cerrar: async (id, actor) => { llamadas.push(`cerrar:${id}:${actor}`); return { error: o.cerrarError ? { message: o.cerrarError } : null }; },
  };
  return { d, llamadas };
}

describe("eliminarSoporteRechazado — camino feliz", () => {
  test("reclama, borra Storage y cierra, en ese orden", async () => {
    const { d, llamadas } = deps();
    const r = await eliminarSoporteRechazado(9, "actor-1", d);
    assert.deepEqual(r, { ok: true });
    assert.deepEqual(llamadas, ["reclamar:9:actor-1", "storage:00-0001/9.pdf", "cerrar:9:actor-1"]);
  });
});

describe("eliminarSoporteRechazado — falla en reclamar (definitivo)", () => {
  test("SOPORTE_ACEPTADO: error traducido, NUNCA llega a tocar Storage", async () => {
    const { d, llamadas } = deps({ reclamoError: "SOPORTE_ACEPTADO: ..." });
    const r = await eliminarSoporteRechazado(9, "actor-1", d);
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, /ya fue aceptado/);
    assert.deepEqual(llamadas, ["reclamar:9:actor-1"]);
  });
  test("SOPORTE_YA_CORREGIDO: no borra nada", async () => {
    const { d, llamadas } = deps({ reclamoError: "SOPORTE_YA_CORREGIDO: ..." });
    const r = await eliminarSoporteRechazado(9, "actor-1", d);
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, /ya subiste la corrección/i);
    assert.deepEqual(llamadas, ["reclamar:9:actor-1"]);
  });
});

describe("eliminarSoporteRechazado — falla al borrar Storage: reintentable, NO se cierra", () => {
  test("no llama a cerrar; marca reintentable", async () => {
    const { d, llamadas } = deps({ storageError: "network" });
    const r = await eliminarSoporteRechazado(9, "actor-1", d);
    assert.equal(r.ok, false);
    if (!r.ok) { assert.equal(r.reintentable, true); assert.match(r.error, /Inténtalo de nuevo/); }
    assert.deepEqual(llamadas, ["reclamar:9:actor-1", "storage:00-0001/9.pdf"]);
  });
});

describe("eliminarSoporteRechazado — falla al cerrar: el archivo YA se borró, reintentable", () => {
  test("marca reintentable sin perder que el archivo ya no existe", async () => {
    const { d } = deps({ cerrarError: "transporte" });
    const r = await eliminarSoporteRechazado(9, "actor-1", d);
    assert.equal(r.ok, false);
    if (!r.ok) { assert.equal(r.reintentable, true); assert.match(r.error, /se eliminó, pero no se pudo confirmar/); }
  });
});

describe("eliminarSoporteRechazado — reintento tras un fallo de Storage (idempotente)", () => {
  test("una segunda llamada completa el ciclo sin volver a fallar en reclamar", async () => {
    const llamadas: string[] = [];
    // Primer intento: Storage falla.
    const r1 = await eliminarSoporteRechazado(9, "actor-1", deps({ storageError: "network", llamadas }).d);
    assert.equal(r1.ok, false);
    // Segundo intento: reclamar es idempotente (la base ya tenía la reserva puesta) y ahora Storage sí funciona.
    const r2 = await eliminarSoporteRechazado(9, "actor-1", deps({ llamadas }).d);
    assert.deepEqual(r2, { ok: true });
    assert.deepEqual(llamadas, [
      "reclamar:9:actor-1", "storage:00-0001/9.pdf",
      "reclamar:9:actor-1", "storage:00-0001/9.pdf", "cerrar:9:actor-1",
    ]);
  });
});

describe("eliminarSoporteRechazado — excepciones de transporte (no SOPORTE_*) se tratan como reintentables", () => {
  test("reclamar lanza en vez de devolver error: no se asume éxito", async () => {
    const d: DepsEliminar = {
      reclamar: async () => { throw new Error("timeout"); },
      borrarStorage: async () => ({ error: null }),
      cerrar: async () => ({ error: null }),
    };
    const r = await eliminarSoporteRechazado(9, "actor-1", d);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.reintentable, true);
  });
});
