// #461 (migración 364) — «Precio de venta del proveedor» en la estructura de SALIDAS (precio por fecha). Pruebas PURAS del camino nuevo de `precioUnitarioSalida`/`liquidarSeleccion`
// con el caso aprobado del dueño (2 adultos × 1.000.000 + niño 500.000; tarifa − 20 %; comisión del proveedor 10 %; participación B2B 50 %) y con TODAS las reglas
// (tarifa completa / tarifa − % / tarifa − monto fijo), 0 % explícito, evidencia faltante, COP/USD, y la regresión del camino NETO histórico y de la casilla «tarifa comisionable».
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  precioUnitarioSalida, liquidarSeleccion, baseComisionableProveedor, montoNoComisionablePrograma,
  type ProgramaPrecioCabecera, type SalidaPrecio,
} from "../lib/programas/precioReserva57.ts";
import { calcularComisionProgramaVigente } from "../lib/programas/comisionB2BPrograma.ts";

const prog = (over: Partial<ProgramaPrecioCabecera> = {}): ProgramaPrecioCabecera => ({
  moneda: "COP", pct_mk: 0.25, pct_fee_tarjeta: 0, asistencia_medica_dia: 5, dias: 4,
  modo_precio_matriz: "pvp_proveedor", regla_comisionable: false, regla_comisionable_modo: "pct", regla_comisionable_valor: 20, regla_comisionable_pct_comision: 10, ...over,
});
const salida = (over: Partial<SalidaPrecio> = {}): SalidaPrecio => ({ noches: 3, bajo_solicitud: false, pvp_proveedor_doble: 1_000_000, pvp_proveedor_nino: 500_000, ...over });
const reservar = (p: ProgramaPrecioCabecera, s: SalidaPrecio, habs: Record<string, number>, ninos: number, pctProveedor: number | null = 10) => {
  const liq = liquidarSeleccion({ programa: p, fuente: { modo: "salida", salida: s }, habitaciones: habs, ninos });
  assert.ok(liq.ok, liq.ok ? "" : liq.error);
  const base = baseComisionableProveedor(liq);
  const com = calcularComisionProgramaVigente({ base, pctProveedorPrograma: pctProveedor, pctParticipacionPrograma: 0.5, moneda: p.moneda, modoPrecio: "salida" });
  return { liq, base, com, noCom: montoNoComisionablePrograma(liq) };
};

test("CASO DEL DUEÑO en SALIDAS: PVP 2.500.000 · no comisionable 500.000 · base 2.000.000 · comisión proveedor 200.000 · obligación 2.300.000 · B2B 100.000 · NETO 2.400.000", () => {
  const { liq, base, com, noCom } = reservar(prog(), salida(), { doble: 1 }, 1);
  assert.equal(liq.precioVenta, 2_500_000);
  assert.equal(noCom, 500_000);
  assert.equal(base, 2_000_000);
  assert.equal(liq.precioVenta - liq.costoNeto, 200_000);
  assert.equal(liq.costoNeto, 2_300_000);
  assert.equal(com.importe, 100_000);
  assert.equal(liq.precioVenta - com.importe, 2_400_000);
  assert.equal(com.bloqueado, false);
});

test("el precio de venta NO lleva markup ni asistencia dentro del precio del proveedor (aunque el programa los tenga configurados); el fee se prueba en feeProgramaPvpProveedor461.test.ts", () => {
  const u = precioUnitarioSalida(prog({ pct_mk: 0.5, asistencia_medica_dia: 50 }), salida(), "doble");
  assert.equal(u!.pvp, 1_000_000);
  const { liq } = reservar(prog({ pct_mk: 0.5, asistencia_medica_dia: 50 }), salida(), { doble: 1 }, 1);
  assert.equal(liq.precioVenta, 2_500_000, "la asistencia por día NO entra al precio base: es una línea de servicio aparte");
});

test("tres reglas de base comisionable: tarifa completa, tarifa − %, tarifa − monto fijo (el niño incluido)", () => {
  const ninguna = reservar(prog({ regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0 }), salida(), { doble: 1 }, 1);
  assert.equal(ninguna.base, 2_500_000); assert.equal(ninguna.noCom, 0); assert.equal(ninguna.com.importe, 125_000);
  const fijo = reservar(prog({ regla_comisionable_modo: "impuesto", regla_comisionable_valor: 100_000 }), salida(), { doble: 1 }, 1);
  assert.equal(fijo.base, 2_200_000); assert.equal(fijo.noCom, 300_000);
  const pct = reservar(prog(), salida(), { doble: 1 }, 0);
  assert.equal(pct.base, 1_600_000, "solo adultos: 2 × 800.000");
});

test("0 % explícito: base calculada, comisión B2B 0, obligación = precio completo; sin % configurado y B2B ⇒ se bloquea (nunca una base ni un % inventados)", () => {
  const cero = reservar(prog({ regla_comisionable_pct_comision: 0 }), salida(), { doble: 1 }, 1, 0);
  assert.equal(cero.com.importe, 0); assert.equal(cero.com.bloqueado, false); assert.equal(cero.liq.costoNeto, 2_500_000);
  const sinPct = reservar(prog({ regla_comisionable_pct_comision: null }), salida(), { doble: 1 }, 1, null);
  assert.equal(sinPct.com.bloqueado, true);
  assert.equal(sinPct.com.motivoBloqueo, "sin_porcentaje");
});

test("USD (con centavos): 2 × 1.000 + niño 500 ⇒ B2B USD 100, NETO USD 2.400", () => {
  const { liq, com } = reservar(prog({ moneda: "USD" }), salida({ pvp_proveedor_doble: 1_000, pvp_proveedor_nino: 500 }), { doble: 1 }, 1);
  assert.equal(liq.precioVenta, 2_500); assert.equal(com.importe, 100); assert.equal(liq.precioVenta - com.importe, 2_400);
});

test("evidencia faltante: sin precio de venta de la acomodación, «a solicitud», o sin precio de niño ⇒ no se ofrece ni se inventa", () => {
  assert.equal(precioUnitarioSalida(prog(), salida({ pvp_proveedor_doble: null }), "doble"), null);
  assert.equal(precioUnitarioSalida(prog(), salida({ pvp_proveedor_doble: 0 }), "doble"), null);
  assert.equal(precioUnitarioSalida(prog(), salida({ bajo_solicitud: true }), "doble"), null);
  const sinNino = liquidarSeleccion({ programa: prog(), fuente: { modo: "salida", salida: salida({ pvp_proveedor_nino: null }) }, habitaciones: { doble: 1 }, ninos: 1 });
  assert.equal(sinNino.ok, false);
  // En esta modalidad la columna neto_* NO se lee (aunque exista): un neto suelto no fabrica un precio.
  assert.equal(precioUnitarioSalida(prog(), { noches: 3, bajo_solicitud: false, neto_doble: 800_000 }, "doble"), null);
});

test("REGRESIÓN: el camino NETO histórico (modo_precio_matriz = 'neto') no cambia — ni con la casilla «tarifa comisionable» activa", () => {
  const neto = prog({ modo_precio_matriz: "neto", regla_comisionable: false });
  const u = precioUnitarioSalida(neto, { noches: 3, bajo_solicitud: false, neto_doble: 1_000_000, pvp_proveedor_doble: 999 }, "doble");
  assert.equal(u!.neto, 1_000_000, "usa el neto; el precio de venta guardado no se mira");
  assert.ok(u!.pvp > 1_000_000, "con markup/fee/asistencia como siempre");
  const comisionable = prog({ modo_precio_matriz: "neto", regla_comisionable: true, regla_comisionable_modo: "impuesto", regla_comisionable_valor: 100_000 });
  const c = precioUnitarioSalida(comisionable, { noches: 3, bajo_solicitud: false, neto_doble: 910_000, tarifa_doble: 1_000_000, impuesto_doble: 100_000 }, "doble");
  assert.equal(c!.baseComisionable, 900_000, "la tarifa comisionable histórica sigue dando su base (tarifa − impuesto)");
  assert.equal(c!.neto, 910_000);
});

test("mezcla de modalidades por programa: el mismo dato en 'neto' y en 'pvp_proveedor' no se confunde", () => {
  const s = salida({ neto_doble: 800_000 });
  assert.equal(precioUnitarioSalida(prog({ modo_precio_matriz: "neto" }), s, "doble")!.neto, 800_000);
  assert.equal(precioUnitarioSalida(prog({ modo_precio_matriz: "pvp_proveedor" }), s, "doble")!.pvp, 1_000_000);
});
