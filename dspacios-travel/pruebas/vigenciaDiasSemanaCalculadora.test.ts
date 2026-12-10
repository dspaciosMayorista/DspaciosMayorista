import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { generarTarifas, type MixtaParams, type MixtaBase } from "../lib/calc/calculadoras.ts";
import { filasPorClave, netosDeColumna } from "../lib/calc/netosPorTemporada.ts";
import { liquidarHotelNoches, toTemporadaRango } from "../lib/calc/paquetes.ts";

// ───────────────────────────────────────────────────────────────────────────
// #353 — recorrido completo: generar tarifas con la calculadora NORMAL (Mixta, el camino de
// siempre — ni lee ni escribe `dias_semana`) y confirmar que su salida real (`TarifaGenerada[]`,
// la MISMA que el servidor guarda en `tarifa_hotel`) sigue liquidando correctamente cuando las
// vigencias de destino tienen días de la semana restringidos. `pruebas/vigenciaDiasSemana.test.ts`
// ya prueba el motor y los helpers con `netoPorTemporada` escrito a mano; esto cierra el único
// tramo que faltaba — el neto realmente viene de generarTarifas(), no de un literal de prueba.
// ───────────────────────────────────────────────────────────────────────────
const HOY = "2026-01-01";

function base(categoria: string, temporada: string, v: Partial<MixtaBase> = {}): MixtaBase {
  return { categoria, temporada, sencilla: 0, doble: 0, triple: 0, multiple: 0, nino: 0, nino2: null, infante: null, ...v };
}

describe("Calculadora Mixta genera tarifas reales para dos vigencias dias_semana — jue→dom = 400.000", () => {
  const params: MixtaParams = {
    regimen: "PAM", iva_pct: 0,
    acom: { sencilla: { modo: "pax", iva: false }, doble: { modo: "pax", iva: false }, triple: { modo: "pax", iva: false }, multiple: { modo: "pax", iva: false } },
    nino: { iva: false },
    pax: { sencilla: 1, doble: 2, triple: 3, multiple: 4 },
    bases: [
      base("Estandar", "LUN_JUE", { sencilla: 100_000, doble: 100_000, triple: 100_000, multiple: 100_000 }),
      base("Estandar", "VIE_DOM", { sencilla: 150_000, doble: 150_000, triple: 150_000, multiple: 150_000 }),
    ],
  };
  const filas = generarTarifas("mixta", params);

  test("la calculadora generó una fila real por vigencia, con el neto esperado", () => {
    assert.equal(filas.length, 2);
    assert.equal(filas.find((f) => f.temporada === "LUN_JUE")?.neto_doble, 100_000);
    assert.equal(filas.find((f) => f.temporada === "VIE_DOM")?.neto_doble, 150_000);
  });

  test("ese neto real (no un literal de prueba), con las vigencias restringidas a días, liquida 400.000 para jue→dom", () => {
    const netoPorTemporada = netosDeColumna(filasPorClave(filas), "neto_doble");
    const temporadas = [
      toTemporadaRango({
        nombre: "LUN_JUE", fecha_inicio: "2026-01-01", fecha_fin: "2026-12-31", prioridad: 1,
        compra_inicio: null, compra_fin: null, tipo: "tarifa", descuento_valor: null,
        rangos: [], blackouts: [], min_noches: 1, regimen_restringido: null, dias_semana: [1, 2, 3, 4],
      }),
      toTemporadaRango({
        nombre: "VIE_DOM", fecha_inicio: "2026-01-01", fecha_fin: "2026-12-31", prioridad: 1,
        compra_inicio: null, compra_fin: null, tipo: "tarifa", descuento_valor: null,
        rangos: [], blackouts: [], min_noches: 1, regimen_restringido: null, dias_semana: [5, 6, 7],
      }),
    ];
    // Jueves 2026-09-03 → domingo 2026-09-06 (3 noches: jue, vie, sáb).
    const total = liquidarHotelNoches({ fechaIda: "2026-09-03", numNoches: 3, temporadas, netoPorTemporada, hoy: HOY, regimen: "PAM" });
    assert.equal(total, 400_000);
  });
});
