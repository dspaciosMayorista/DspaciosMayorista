// (ronda dic-2026, instrucción del dueño) — la comisión ORDINARIA B2B (`planComisionReserva`/`acuerdoComision`) se liquida AL CENTAVO en USD y
// SIGUE liquidándose al PESO en COP (o sin moneda — el default histórico). Nunca cambia: la BNC, el % pactado, las reglas de recobro
// (`redondear`/`participacionAliado`, siguen al peso/unidad entera), el redondeo del PVP, ni los importes de acuerdos YA SELLADOS (fórmula
// pura — solo afecta a un cálculo NUEVO).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { planComisionReserva, redondearComisionOrdinaria } from "@/lib/reservar/comisionReserva";
import { acuerdoComision, participacionAliado } from "@/lib/cotizacion/acuerdoComision";
import { efectosAjusteRedondeoNeto, plegarAjusteRedondeoNetoValores } from "@/lib/contrato/plegarAjusteRedondeo";
import { valoresNetosDocumento } from "@/lib/contrato/valoresNetosDocumento";
import { DESCRIPCION_AJUSTE_REDONDEO } from "@/lib/reservar/solicitudHotel";

describe("comisión ordinaria B2B — USD al centavo, COP al peso (flujo completo)", () => {
  test("PVP USD 152,49 y USD 152,51 (BNC 0, comisión 20 %): comisión USD 30,50 en AMBOS; NETO USD 121,99 y USD 122,01", () => {
    const a = planComisionReserva({ modoCompra: "neta", precioVenta: 152.49, impuesto: 0, pct: 0.2, moneda: "USD" });
    const b = planComisionReserva({ modoCompra: "neta", precioVenta: 152.51, impuesto: 0, pct: 0.2, moneda: "USD" });
    assert.ok(a.ok && b.ok);
    assert.equal(a.plan.comision, 30.5, "152,49 × 20 % = 30,498 → al centavo, 30,50");
    assert.equal(b.plan.comision, 30.5, "152,51 × 20 % = 30,502 → al centavo, 30,50 también");
    assert.equal(Math.round(a.plan.precioFinal * 100) / 100, 121.99);
    assert.equal(Math.round(b.plan.precioFinal * 100) / 100, 122.01);
  });

  test("CONTROL en COP (mismos importes, sin moneda o moneda COP): la comisión sigue al PESO entero — diverge de USD, prueba que la regla es por moneda", () => {
    const sinMoneda = planComisionReserva({ modoCompra: "neta", precioVenta: 152.49, impuesto: 0, pct: 0.2 });
    const cop = planComisionReserva({ modoCompra: "neta", precioVenta: 152.49, impuesto: 0, pct: 0.2, moneda: "COP" });
    const cop2 = planComisionReserva({ modoCompra: "neta", precioVenta: 152.51, impuesto: 0, pct: 0.2, moneda: "COP" });
    assert.ok(sinMoneda.ok && cop.ok && cop2.ok);
    assert.equal(sinMoneda.plan.comision, 30, "sin moneda = default histórico (peso entero), nunca cambia por esta regla");
    assert.equal(cop.plan.comision, 30, "152,49 × 20 % = 30,498 → al peso, 30");
    assert.equal(cop2.plan.comision, 31, "152,51 × 20 % = 30,502 → al peso, 31 (no 30,50: eso es solo USD)");
  });

  test("aritmética DECIMAL desde los importes de entrada: PVP USD 1.000,00, BNC USD 997,95, 30 % → comisión USD 0,62 (no 0,61 por el ruido de la resta en doble precisión)", () => {
    // 1.000,00 − 997,95 en doble precisión binaria da 2,0499999999999545 (no 2,05 exacto); ese ruido, sin
    // limpiar, arrastra 2,05 × 30 % = 0,615 matemático exacto hacia 0,61 en vez de 0,62. La base (y el
    // producto) se calculan limpiando la resta primero — ver baseComisionableB2B / acuerdoComision.
    const r = planComisionReserva({ modoCompra: "neta", precioVenta: 1000, impuesto: 997.95, pct: 0.3, moneda: "USD" });
    assert.ok(r.ok, r.ok ? "" : r.error);
    assert.equal(r.plan.base, 2.05, "la base ya sale limpia: 1.000,00 − 997,95 = 2,05 exacto");
    assert.equal(r.plan.comision, 0.62, "2,05 × 30 % = 0,615 exacto → al centavo, 0,62");
  });

  test("BNC y recobro en USD: la ordinaria se liquida al centavo; la participación del aliado en el recobro SIGUE al dólar entero (regla de recobro intacta)", () => {
    // Total USD 200,49, BNC 50, recobro 10 con participación 4 (importe YA resuelto, entero, como siempre #97/#14-A).
    const r = acuerdoComision({ total: 200.49, bnc: 50, recobroTotal: 10, participacion: 4, pct: 0.2, moneda: "USD" });
    assert.equal(r.base, 140.49, "200,49 − 50 − 10 (el recobro sale de la base: participación > 0)");
    assert.equal(r.ordinaria, 28.1, "140,49 × 20 % = 28,098 → al centavo, 28,10 (antes habría dado 28 al dólar entero)");
    assert.equal(r.totalAliado, 32.1, "ordinaria 28,10 + participación 4 (la participación nunca cambia de regla)");
    // La participación en sí, calculada desde un %, sigue redondeando al dólar entero (reglas de recobro intactas).
    assert.equal(participacionAliado(10, { modo: "pct", pct: 0.42 }), 4, "10 × 42 % = 4,2 → al dólar entero, 4 (no 4,20) — #14-A sin cambios");
  });

  test("acuerdo previo (COP, ya sellado): reproduce EXACTO el mismo importe histórico — #97 \"total (100 % del recobro al aliado)\"", () => {
    // Mismo caso de pruebas/acuerdoComision97.test.ts (tabla compartida con supabase/scripts/test_97_acuerdo_grid.sql): un acuerdo
    // COP sellado ANTES de esta regla se recalcula IDÉNTICO, centavo por centavo — la regla nueva solo afecta USD.
    const r = acuerdoComision({ total: 2_000_000, bnc: 400_000, recobroTotal: 100_000, participacion: 100_000, pct: 0.1 });
    assert.deepEqual([r.base, r.ordinaria, r.totalAliado], [1_500_000, 150_000, 250_000], "ni un peso cambia frente al acuerdo ya sellado");
  });

  test("redondearComisionOrdinaria: USD al centavo, cualquier otra (o ausente) al peso", () => {
    assert.equal(redondearComisionOrdinaria(30.498, "USD"), 30.5);
    assert.equal(redondearComisionOrdinaria(30.502, "USD"), 30.5);
    assert.equal(redondearComisionOrdinaria(30.498, "COP"), 30);
    assert.equal(redondearComisionOrdinaria(30.502, "COP"), 31);
    assert.equal(redondearComisionOrdinaria(30.498, null), 30);
    assert.equal(redondearComisionOrdinaria(30.498, undefined), 30);
  });
});

describe("documento — el ajuste de redondeo (#120) en USD: solo en el total de la fila, la tarifa por adulto sigue siendo un único importe", () => {
  test("PVP USD 152,49 (2 adultos), ajuste +USD 0,01, comisión 20 % USD: el efecto es limpio (+0,01, sin salto de dólar) y se pliega SOLO en el total", () => {
    const terminos = { impuesto: 0, pct: 0.2, modoCompra: "neta" as const, moneda: "USD" };
    const habA = { id: 1, descripcion: "1 hab Doble (2 pax) · A / B", modo_precio: "por_persona", valor_total: null, adultos: 2, ninos: 0, tarifa_adulto: 76.245, tarifa_nino: 0, orden: 0 };
    const ajA = { id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, modo_precio: "por_persona", valor_total: null, adultos: 1, ninos: 0, tarifa_adulto: 0.01, tarifa_nino: 0, orden: 202 };
    const items = [habA, ajA];
    const efectos = efectosAjusteRedondeoNeto(items, 1, 152.49, terminos);
    // Al redondear la comisión al CENTAVO, +USD 0,01 no cruza ningún umbral de redondeo: el efecto es EXACTO a su propio ajuste (antes, al peso/dólar entero, esto habría podido saltar hasta USD 1).
    assert.equal(Math.round(efectos.get(202)! * 100) / 100, 0.01, "efecto limpio: ni gana ni pierde por redondeo, gracias al centavo en USD");

    // La tarifa NETO por adulto se calcula ANTES del ajuste (único candidato ⇒ se lleva el exigible completo).
    const valores = valoresNetosDocumento([habA], 121.99); // NETO sin ajuste: 152,49 − comisión 30,50 (ver prueba de arriba)
    assert.ok(valores);
    const tarifaAdultoAntes = valores!.get(1)!.tarifaAdulto;
    assert.equal(valores!.get(1)!.total, 121.99);

    // El ajuste se pliega SOLO en el TOTAL de la fila — la tarifa por adulto (único importe) no se toca.
    const plegados = plegarAjusteRedondeoNetoValores(items, valores!, efectos);
    assert.equal(plegados.get(1)!.total, 122, "121,99 + 0,01 (el efecto) = 122,00");
    assert.equal(plegados.get(1)!.tarifaAdulto, tarifaAdultoAntes, "la tarifa por adulto sigue siendo UN SOLO importe, idéntico antes y después del ajuste");
  });
});
