// #461 (defecto del dueño en la Preview, tras la ronda 3) — la base comisionable
// del PROVEEDOR de una reserva de Programas debe incluir al NIÑO cuando su
// tarifa guardada tiene regla comisionable (matriz «Precio de venta del
// proveedor»), y el monto NO comisionable (PVP − base) debe cubrir a TODOS los
// pasajeros. Antes: el niño «nunca aportaba» ⇒ base 1.600.000 en vez de
// 2.000.000, comisión B2B 80.000 en vez de 100.000, NETO 2.420.000 en vez de
// 2.400.000, y la pantalla mostraba «no comisionable 0».
//
// Caso del dueño: 2 adultos a 1.000.000 + 1 niño a 500.000, base = tarifa −
// 20 %, comisión del proveedor 10 %, participación B2B 50 %.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  liquidarSeleccion,
  baseComisionableProveedor,
  montoNoComisionablePrograma,
  type ProgramaPrecioCabecera,
  type NetoCategoria,
  type SalidaPrecio,
} from "../lib/programas/precioReserva57.ts";
import { calcularComisionProgramaVigente } from "../lib/programas/comisionB2BPrograma.ts";

function programa(over: Partial<ProgramaPrecioCabecera> = {}): ProgramaPrecioCabecera {
  return {
    moneda: "COP",
    pct_mk: 0.25,
    pct_fee_tarjeta: 0.03,
    asistencia_medica_dia: 5,
    dias: 7,
    modo_precio_matriz: "pvp_proveedor",
    regla_comisionable: true,
    regla_comisionable_modo: "pct",
    regla_comisionable_valor: 20,
    regla_comisionable_pct_comision: 10,
    ...over,
  };
}

const matriz = (doble: number, nino: number): NetoCategoria[] => [
  { acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: doble },
  { acomodacion: "nino", neto: null, bajo_solicitud: false, pvp_proveedor: nino },
];

function reservar(prog: ProgramaPrecioCabecera, precios: NetoCategoria[], ninos: number, pctProveedor: number | null = 10) {
  const liq = liquidarSeleccion({ programa: prog, fuente: { modo: "categoria", precios }, habitaciones: { doble: 1 }, ninos });
  assert.ok(liq.ok, "la liquidación debe ser válida");
  const base = baseComisionableProveedor(liq);
  const com = calcularComisionProgramaVigente({ base, pctProveedorPrograma: pctProveedor, pctParticipacionPrograma: 0.5, moneda: prog.moneda, modoPrecio: "categoria" });
  return { liq, base, com, noComisionable: montoNoComisionablePrograma(liq) };
}

test("caso del dueño (COP): 2 adultos 1.000.000 + 1 niño 500.000, base = tarifa − 20 %, 10 %, 50 %", () => {
  const { liq, base, com, noComisionable } = reservar(programa(), matriz(1_000_000, 500_000), 1);
  assert.equal(liq.precioVenta, 2_500_000); // PVP
  assert.equal(base, 2_000_000); // 2 × 800.000 + niño 400.000
  assert.equal(noComisionable, 500_000); // 200.000 × 2 + 100.000 del niño
  assert.equal(liq.precioVenta - liq.costoNeto, 200_000); // comisión del proveedor 10 % × 2.000.000
  assert.equal(liq.costoNeto, 2_300_000); // obligación con el proveedor
  assert.equal(com.importe, 100_000); // comisión B2B = 2.000.000 × 10 % × 50 %
  assert.equal(liq.precioVenta - com.importe, 2_400_000); // NETO que paga el aliado
  assert.equal(com.bloqueado, false);
});

test("modalidad PVP: el cliente paga el total y la misma comisión B2B queda pendiente", () => {
  const { liq, com } = reservar(programa(), matriz(1_000_000, 500_000), 1);
  assert.equal(liq.precioVenta, 2_500_000); // en PVP no se descuenta nada del cobro
  assert.equal(com.importe, 100_000); // misma comisión que en NETO
});

test("solo adultos (sin niño): base 1.600.000, no comisionable 400.000, comisión B2B 80.000 (sin cambios)", () => {
  const { liq, base, com, noComisionable } = reservar(programa(), matriz(1_000_000, 500_000), 0);
  assert.equal(liq.precioVenta, 2_000_000);
  assert.equal(base, 1_600_000);
  assert.equal(noComisionable, 400_000);
  assert.equal(com.importe, 80_000);
  assert.equal(liq.precioVenta - com.importe, 1_920_000);
});

test("dos niños: la base del niño se multiplica por la cantidad", () => {
  const { base, com, noComisionable } = reservar(programa(), matriz(1_000_000, 500_000), 2);
  assert.equal(base, 2_400_000); // 1.600.000 + 2 × 400.000
  assert.equal(noComisionable, 600_000);
  assert.equal(com.importe, 120_000);
});

test("USD: mismos porcentajes con centavos (1.000 + 1.000 adultos, niño 500)", () => {
  const { liq, base, com, noComisionable } = reservar(programa({ moneda: "USD" }), matriz(1_000, 500), 1);
  assert.equal(liq.precioVenta, 2_500);
  assert.equal(base, 2_000);
  assert.equal(noComisionable, 500);
  assert.equal(liq.costoNeto, 2_300);
  assert.equal(com.importe, 100);
  assert.equal(liq.precioVenta - com.importe, 2_400);
});

test("USD con centavos: tarifa de niño 333,33 sigue la misma regla y se redondea al centavo", () => {
  const { base, com } = reservar(programa({ moneda: "USD" }), matriz(1_000, 333.33), 1);
  assert.equal(base, 1_866.66); // 1.600 + 266,66
  assert.equal(com.importe, 93.33); // 1.866,66 × 10 % × 50 %
});

test("0 % explícito del proveedor: la base incluye al niño pero la comisión B2B es 0", () => {
  const { base, com, liq } = reservar(programa({ regla_comisionable_pct_comision: 0, asistencia_medica_dia: 0 }), matriz(1_000_000, 500_000), 1, 0);
  assert.equal(base, 2_000_000);
  assert.equal(com.importe, 0);
  assert.equal(com.bloqueado, false);
  assert.equal(liq.costoNeto, 2_500_000); // sin comisión del proveedor: obligación = PVP completo
});

test("regla «ninguno»: toda la tarifa es comisionable, incluido el niño; no comisionable = 0", () => {
  const { base, noComisionable, com } = reservar(programa({ regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0 }), matriz(1_000_000, 500_000), 1);
  assert.equal(base, 2_500_000);
  assert.equal(noComisionable, 0);
  assert.equal(com.importe, 125_000);
});

test("regla «impuesto» (monto fijo por persona): se aplica a cada pasajero cobrado, niño incluido", () => {
  const { base, noComisionable } = reservar(programa({ regla_comisionable_modo: "impuesto", regla_comisionable_valor: 100_000 }), matriz(1_000_000, 500_000), 1);
  assert.equal(base, 2_200_000); // 900.000 × 2 + 400.000
  assert.equal(noComisionable, 300_000); // 100.000 por cada uno de los 3 pasajeros cobrados
});

test("falta la tarifa del niño en la matriz: no se inventa (la liquidación se rechaza)", () => {
  const liq = liquidarSeleccion({
    programa: programa(),
    fuente: { modo: "categoria", precios: [{ acomodacion: "doble", neto: null, bajo_solicitud: false, pvp_proveedor: 1_000_000 }] },
    habitaciones: { doble: 1 },
    ninos: 1,
  });
  assert.equal(liq.ok, false);
});

test("base requerida ausente (matriz de NETO): base null y, con % > 0, la reserva se bloquea (no $0)", () => {
  const prog = programa({ modo_precio_matriz: "neto", regla_comisionable: false });
  const { base, com, noComisionable } = reservar(prog, [
    { acomodacion: "doble", neto: 800_000, bajo_solicitud: false },
    { acomodacion: "nino", neto: 400_000, bajo_solicitud: false },
  ], 1);
  assert.equal(base, null);
  assert.equal(noComisionable, null);
  assert.equal(com.bloqueado, true);
  assert.equal(com.motivoBloqueo, "sin_base");
});

test("trayectoria previa — modo salida con niño: el niño NO tiene tarifa de proveedor y no aporta base (sin cambios)", () => {
  const salida: SalidaPrecio = {
    noches: 3, bajo_solicitud: false,
    neto_doble: 910_000, tarifa_doble: 1_000_000, impuesto_doble: 100_000, neto_nino: 400_000,
  };
  const prog = programa({ modo_precio_matriz: "neto", regla_comisionable_modo: "impuesto", regla_comisionable_valor: 100_000 });
  const liq = liquidarSeleccion({ programa: prog, fuente: { modo: "salida", salida }, habitaciones: { doble: 1 }, ninos: 1 });
  assert.ok(liq.ok);
  assert.equal(baseComisionableProveedor(liq), 1_800_000); // solo los 2 adultos: (1.000.000 − 100.000) × 2
});

test("trayectoria previa — matriz histórica de neto sin niños: base null, PVP sin cambios", () => {
  const prog = programa({ modo_precio_matriz: "neto", regla_comisionable: false });
  const liq = liquidarSeleccion({ programa: prog, fuente: { modo: "categoria", precios: [{ acomodacion: "doble", neto: 800_000, bajo_solicitud: false }] }, habitaciones: { doble: 1 }, ninos: 0 });
  assert.ok(liq.ok);
  assert.equal(baseComisionableProveedor(liq), null);
});
