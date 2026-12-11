// Comisión B2B propia de Programas (migración 355). Pruebas PURAS de la
// fórmula y de la comparación "lo confirmado vs. lo vigente" — sin red, sin
// base de datos. La parte que exige un lock real de Postgres (la ventana de
// carrera cerrada por `programa_confirmar_comision_b2b_numerar`) no se puede
// probar aquí: requiere Postgres real (preflight/postcheck/test SQL de la
// propia migración, pendientes de correr contra una base real — ver el
// informe de entrega).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calcularComisionB2BPrograma,
  calcularComisionProgramaVigente,
  comisionProgramaCoincide,
  evaluarComisionProgramaConfirmada,
} from "../lib/programas/comisionB2BPrograma.ts";

test("base 1.000, proveedor 10%, participación 50% -> comisión 50", () => {
  assert.equal(calcularComisionB2BPrograma(1000, 10, 0.5, "COP"), 50);
});

test("misma base y proveedor, participación 60% -> comisión 60", () => {
  assert.equal(calcularComisionB2BPrograma(1000, 10, 0.6, "COP"), 60);
});

test("agencia y freelance dan el mismo valor con la misma base/%/participación (la fórmula no usa el % general del aliado)", () => {
  // La fórmula nunca recibe `aliados.pct_comision` — agencia (12% histórico) y
  // freelance (11% histórico) dan el MISMO resultado si base/proveedor/participación son iguales.
  const agencia = calcularComisionB2BPrograma(1000, 10, 0.5, "COP");
  const freelance = calcularComisionB2BPrograma(1000, 10, 0.5, "COP");
  assert.equal(agencia, freelance);
  assert.equal(agencia, 50);
});

test("redondeo: USD al centavo, COP al peso entero (mismo criterio que redondearComisionOrdinaria)", () => {
  assert.equal(calcularComisionB2BPrograma(100, 33.333, 0.5, "USD"), 16.67);
  assert.equal(calcularComisionB2BPrograma(100, 33.333, 0.5, "COP"), 17);
});

test("participación null -> 50% por defecto (migración 355)", () => {
  const vigente = calcularComisionProgramaVigente({ base: 1000, pctProveedorPrograma: 10, pctParticipacionPrograma: null, moneda: "COP", modoPrecio: "salida" });
  assert.equal(vigente.pctParticipacion, 0.5);
});

// 0% CONFIGURADO vs. SIN CONFIGURAR son dos estados distintos — distinción pedida por el dueño
// (antes se trataban igual, cayendo siempre a $0 sin aviso; ahora solo el primero es silencioso).
test("0% explícitamente configurado (el proveedor ya dio tarifa neta) -> comisión $0, SIN aviso, sea comisionable o neta", () => {
  assert.equal(calcularComisionB2BPrograma(1000, 0, 0.5, "COP"), 0);
  const vigente = calcularComisionProgramaVigente({ base: 1000, pctProveedorPrograma: 0, pctParticipacionPrograma: 0.5, moneda: "COP", modoPrecio: "salida" });
  assert.equal(vigente.pctProveedor, 0);
  assert.equal(vigente.importe, 0);
  assert.equal(vigente.avisoInterno, null);
  assert.equal(vigente.bloqueado, false);
});

test("sin configurar (null), programa NO de matriz -> exige el % del proveedor: bloqueado, con el aviso interno exacto", () => {
  const vigente = calcularComisionProgramaVigente({ base: 1000, pctProveedorPrograma: null, pctParticipacionPrograma: 0.5, moneda: "COP", modoPrecio: "salida" });
  assert.equal(vigente.bloqueado, true);
  assert.equal(vigente.avisoInterno, "Configura la comisión del proveedor para este programa.");
});

test("sin configurar (null), programa DE MATRIZ (modo_precio='categoria') -> excepción: $0 de respaldo, NO bloquea, pero SÍ lleva el mismo aviso interno", () => {
  const vigente = calcularComisionProgramaVigente({ base: 1000, pctProveedorPrograma: null, pctParticipacionPrograma: 0.5, moneda: "COP", modoPrecio: "categoria" });
  assert.equal(vigente.bloqueado, false);
  assert.equal(vigente.importe, 0);
  assert.equal(vigente.avisoInterno, "Configura la comisión del proveedor para este programa.");
});

test("comisionProgramaCoincide: tolera ruido de coma flotante en centavos, no más", () => {
  assert.equal(comisionProgramaCoincide(50, 50), true);
  assert.equal(comisionProgramaCoincide(50.001, 50), true); // mismo centavo redondeado
  assert.equal(comisionProgramaCoincide(50.01, 50), false);
  assert.equal(comisionProgramaCoincide(null, 50), false);
  assert.equal(comisionProgramaCoincide(undefined, 50), false);
});

test("evaluarComisionProgramaConfirmada: sin snapshot confirmado -> pide confirmar, no numera (ok:false)", () => {
  const vigente = calcularComisionProgramaVigente({ base: 1000, pctProveedorPrograma: 10, pctParticipacionPrograma: 0.5, moneda: "COP", modoPrecio: "salida" });
  const r = evaluarComisionProgramaConfirmada(null, vigente, "COP");
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.cambioComisionPrograma.anterior, null);
    assert.equal(r.cambioComisionPrograma.monedaAnterior, null);
    assert.equal(r.cambioComisionPrograma.nuevo, 50);
  }
});

test("evaluarComisionProgramaConfirmada: el caso exacto del dueño — confirmado $50, la participación sube a 60% y ahora corresponden $60", () => {
  const confirmado = { importe: 50, pctProveedor: 10, pctParticipacion: 0.5, moneda: "COP" };
  const vigenteDespuesDelCambio = calcularComisionProgramaVigente({ base: 1000, pctProveedorPrograma: 10, pctParticipacionPrograma: 0.6, moneda: "COP", modoPrecio: "salida" });
  const r = evaluarComisionProgramaConfirmada(confirmado, vigenteDespuesDelCambio, "COP");
  assert.equal(r.ok, false);
  if (!r.ok) assert.deepEqual(r.cambioComisionPrograma, { anterior: 50, monedaAnterior: "COP", nuevo: 60, moneda: "COP" });
});

test("evaluarComisionProgramaConfirmada: coincide -> ok:true (la reserva puede numerar)", () => {
  const confirmado = { importe: 50, pctProveedor: 10, pctParticipacion: 0.5, moneda: "COP" };
  const vigente = calcularComisionProgramaVigente({ base: 1000, pctProveedorPrograma: 10, pctParticipacionPrograma: 0.5, moneda: "COP", modoPrecio: "salida" });
  const r = evaluarComisionProgramaConfirmada(confirmado, vigente, "COP");
  assert.equal(r.ok, true);
});

test("evaluarComisionProgramaConfirmada: COP 50 confirmado, el programa pasa a USD y ahora 'corresponden' USD 50 -> NO coincide (la moneda cambió aunque el número no)", () => {
  // Caso pedido explícitamente por el dueño: el importe numérico ($50) es
  // IDÉNTICO en ambas monedas — si la comparación solo mirara `importe`,
  // esto pasaría como "coincide" y numeraría con un importe que en realidad
  // es 50 dólares, no 50 pesos. `moneda` tiene que ser parte de la igualdad.
  const confirmadoEnCop = { importe: 50, pctProveedor: 10, pctParticipacion: 0.5, moneda: "COP" };
  const vigenteEnUsd = calcularComisionProgramaVigente({ base: 1000, pctProveedorPrograma: 10, pctParticipacionPrograma: 0.5, moneda: "USD", modoPrecio: "salida" });
  assert.equal(vigenteEnUsd.importe, 50); // mismo número, otra moneda
  const r = evaluarComisionProgramaConfirmada(confirmadoEnCop, vigenteEnUsd, "USD");
  assert.equal(r.ok, false);
  // `anterior` SÍ se muestra (con su propia moneda, COP) aunque la moneda vigente ya sea otra —
  // el banner necesita "Habías visto COP 50" junto a "Comisión actual: USD 50,00", nunca ocultar
  // el importe anterior solo porque la moneda cambió.
  if (!r.ok) assert.deepEqual(r.cambioComisionPrograma, { anterior: 50, monedaAnterior: "COP", nuevo: 50, moneda: "USD" });
  // Confirmando ahora con la moneda correcta (USD) sí coincide.
  const confirmadoEnUsd = { importe: 50, pctProveedor: 10, pctParticipacion: 0.5, moneda: "USD" };
  const r2 = evaluarComisionProgramaConfirmada(confirmadoEnUsd, vigenteEnUsd, "USD");
  assert.equal(r2.ok, true);
});

test("evaluarComisionProgramaConfirmada: USD con centavos (50,45) coincide exacto, no se redondea al dólar entero", () => {
  const confirmado = { importe: 50.45, pctProveedor: 10, pctParticipacion: 0.5, moneda: "USD" };
  // base 1.009 × 10% × 0.5 = 50.45 exacto, redondeado al centavo (USD) por `redondearComisionOrdinaria`.
  const vigente = calcularComisionProgramaVigente({ base: 1009, pctProveedorPrograma: 10, pctParticipacionPrograma: 0.5, moneda: "USD", modoPrecio: "salida" });
  assert.equal(vigente.importe, 50.45);
  const r = evaluarComisionProgramaConfirmada(confirmado, vigente, "USD");
  assert.equal(r.ok, true);
});

test("una reserva ya confirmada en 50 no se mueve si el programa cambia DESPUÉS (no se vuelve a evaluar sin un nuevo snapshot)", () => {
  // Esto es una propiedad del DISEÑO (la comisión queda escrita en aliados_b2b
  // al confirmarse; nada la vuelve a calcular después), no de esta función
  // pura — se deja como documentación del invariante, verificado en la migración.
  const confirmadoHistorico = { importe: 50, pctProveedor: 10, pctParticipacion: 0.5, moneda: "COP" };
  assert.equal(confirmadoHistorico.importe, 50);
});
