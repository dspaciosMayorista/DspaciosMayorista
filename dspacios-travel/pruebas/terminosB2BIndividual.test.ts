import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  aplicaCandadoTerminosB2B, compararTerminosB2BIndividual, MENSAJE_TERMINOS_CAMBIO, MENSAJE_TERMINOS_NO_VERIFICABLE,
  type TerminosB2BIndividual,
} from "@/lib/reservar/terminosB2BIndividual";

// Candado de TÉRMINOS B2B de la cotización individual del tarifario (fuera de la oferta #63, que ya se protege con
// su propia huella, y fuera del carrito asistido #102, que ya se protege con `compararLineasConCongeladas`).
// Reemplaza al candado anterior (solo BNC): ahora el bloque completo — aliado, modalidad, moneda, PVP, BNC,
// porcentaje, comisión y total exigible — se compara y se acepta como UNA sola unidad.

const base = (over: Partial<TerminosB2BIndividual> = {}): TerminosB2BIndividual => ({
  aliadoId: 9205, modoCompra: "neta", moneda: "COP", pvp: 1_000_000, impuesto: 200_000, pct: 0.10, comision: 80_000, precioFinal: 920_000,
  ...over,
});

describe("aplicaCandadoTerminosB2B — a qué ventas aplica el candado", () => {
  test("B2B (agencia/freelance) fuera de #63: aplica", () => {
    assert.equal(aplicaCandadoTerminosB2B({ tipoAsesor: "agencia", enOferta63: false }), true);
    assert.equal(aplicaCandadoTerminosB2B({ tipoAsesor: "freelance", enOferta63: false }), true);
  });
  test("interno (B2C): nunca aplica — sin comisión que proteger", () => {
    assert.equal(aplicaCandadoTerminosB2B({ tipoAsesor: "interno", enOferta63: false }), false);
    assert.equal(aplicaCandadoTerminosB2B({ tipoAsesor: "interno", enOferta63: true }), false);
  });
  test("B2B EN la oferta #63: no aplica (esa ya se protege con su propia huella, más estricta)", () => {
    assert.equal(aplicaCandadoTerminosB2B({ tipoAsesor: "agencia", enOferta63: true }), false);
  });
});

describe("compararTerminosB2BIndividual — comparación al convertir", () => {
  test("todos los términos iguales: ok", () => {
    const r = compararTerminosB2BIndividual({ guardados: base(), vivos: base() });
    assert.deepEqual(r, { ok: true });
  });

  test("BNC sigue en 200.000 COP pero el porcentaje pasa del 10% al 20%: la aceptación anterior NO genera el contrato NETO", () => {
    const guardados = base({ pct: 0.10, comision: 80_000, precioFinal: 920_000 });
    // El aliado cambió de % entre que se cotizó y se convierte: misma BNC, misma base, pero comisión y total exigible distintos.
    const vivos = base({ pct: 0.20, comision: 160_000, precioFinal: 840_000 });
    const r = compararTerminosB2BIndividual({ guardados, vivos });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, MENSAJE_TERMINOS_CAMBIO);
    // Tampoco basta una "aceptación" que reenvíe los términos VIEJOS: siguen sin coincidir con lo vivo.
    const r2 = compararTerminosB2BIndividual({ guardados, vivos, confirmados: guardados });
    assert.equal(r2.ok, false);
    if (!r2.ok) assert.equal(r2.error, MENSAJE_TERMINOS_CAMBIO);
  });

  test("cambio de PVP con BNC igual: se rechaza igual (afecta la base comisionable, la comisión y el total exigible)", () => {
    const guardados = base({ pvp: 1_000_000, impuesto: 200_000, comision: 80_000, precioFinal: 920_000 });
    const vivos = base({ pvp: 1_200_000, impuesto: 200_000, comision: 100_000, precioFinal: 1_100_000 });
    const r = compararTerminosB2BIndividual({ guardados, vivos });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, MENSAJE_TERMINOS_CAMBIO);
  });

  test("aceptación con TODOS los términos iguales: se permite continuar", () => {
    const guardados = base();
    const vivos = base();
    const r = compararTerminosB2BIndividual({ guardados, vivos });
    assert.deepEqual(r, { ok: true });
  });

  test("cambio de aliado, de modalidad o de moneda: se rechaza aunque los importes coincidan", () => {
    assert.equal(compararTerminosB2BIndividual({ guardados: base(), vivos: base({ aliadoId: 9999 }) }).ok, false);
    assert.equal(compararTerminosB2BIndividual({ guardados: base(), vivos: base({ modoCompra: "comisionable", comision: 80_000, precioFinal: 1_000_000 }) }).ok, false);
    assert.equal(compararTerminosB2BIndividual({ guardados: base(), vivos: base({ moneda: "USD" }) }).ok, false);
  });

  test("tolerancia de redondeo en importes (±0,005): no se rechaza por ruido de coma flotante; el porcentaje exige coincidencia casi exacta", () => {
    assert.deepEqual(compararTerminosB2BIndividual({ guardados: base(), vivos: base({ pvp: 1_000_000.004 }) }), { ok: true });
    assert.equal(compararTerminosB2BIndividual({ guardados: base(), vivos: base({ pvp: 1_000_000.01 }) }).ok, false);
    assert.equal(compararTerminosB2BIndividual({ guardados: base(), vivos: base({ pct: 0.100001 }) }).ok, false);
  });

  test("cotización antigua SIN términos registrados (anterior al candado): «no verificable», adjunta el bloque VIVO", () => {
    const vivos = base();
    const r1 = compararTerminosB2BIndividual({ guardados: null, vivos });
    const r2 = compararTerminosB2BIndividual({ guardados: undefined, vivos });
    for (const r of [r1, r2]) {
      assert.equal(r.ok, false);
      if (!r.ok) { assert.equal(r.error, MENSAJE_TERMINOS_NO_VERIFICABLE); assert.equal(r.noVerificable, true); assert.deepEqual(r.vivos, vivos); }
    }
  });

  test("cotización antigua + aceptar EXACTAMENTE el bloque recalculado (lo que se mostró): se permite continuar", () => {
    const vivos = base();
    const r = compararTerminosB2BIndividual({ guardados: null, vivos, confirmados: vivos });
    assert.deepEqual(r, { ok: true });
  });

  test("cotización antigua + confirmados que NO coinciden con lo vivo (nada mostrado, o algo cambió entre mostrar y aceptar): se vuelve a pedir, con el bloque NUEVO", () => {
    assert.deepEqual(compararTerminosB2BIndividual({ guardados: null, vivos: base() }), { ok: false, error: MENSAJE_TERMINOS_NO_VERIFICABLE, noVerificable: true, vivos: base() });
    // Se aceptó un bloque (pct 10%) pero AHORA el motor recalcula otro (pct 20%, p. ej. el aliado cambió entre mostrar y aceptar):
    // la aceptación vieja NO cubre el nuevo bloque — se rechaza otra vez, con el bloque NUEVO.
    const viejo = base({ pct: 0.10, comision: 80_000, precioFinal: 920_000 });
    const nuevo = base({ pct: 0.20, comision: 160_000, precioFinal: 840_000 });
    const r = compararTerminosB2BIndividual({ guardados: null, vivos: nuevo, confirmados: viejo });
    assert.deepEqual(r, { ok: false, error: MENSAJE_TERMINOS_NO_VERIFICABLE, noVerificable: true, vivos: nuevo });
  });

  test("valores no finitos (NaN/Infinity) en cualquier campo numérico: se rechaza, nunca se compara a ciegas", () => {
    assert.equal(compararTerminosB2BIndividual({ guardados: base({ pvp: Number.NaN }), vivos: base() }).ok, false);
    assert.equal(compararTerminosB2BIndividual({ guardados: base(), vivos: base({ precioFinal: Number.POSITIVE_INFINITY }) }).ok, false);
    assert.equal(compararTerminosB2BIndividual({ guardados: null, vivos: base({ comision: Number.NaN }) }).ok, false);
  });

  test("comisión null (sin modalidad elegida) en ambos lados sigue siendo válido; null en un lado y número en el otro se rechaza", () => {
    assert.deepEqual(compararTerminosB2BIndividual({ guardados: base({ modoCompra: null, comision: null }), vivos: base({ modoCompra: null, comision: null }) }), { ok: true });
    assert.equal(compararTerminosB2BIndividual({ guardados: base({ comision: null }), vivos: base({ comision: 80_000 }) }).ok, false);
  });
});
