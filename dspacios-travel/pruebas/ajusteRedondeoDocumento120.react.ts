// Se ejecuta con npm run test:react (loader del arnés).
//
// #120 · Presentación al CLIENTE de la línea de ajuste de redondeo del reparto de un hotel a solicitud.
// ⚠️ Ronda dic-2026 (instrucción MÁS RECIENTE del dueño): el ajuste de redondeo ya NO se muestra como fila
// aparte «Ajuste por redondeo» — se refleja SOLO en el TOTAL de la(s) fila(s) de habitación real, incluso con
// varias habitaciones (repartido proporcional a su peso), SIN cambiar la tarifa por adulto que se muestra
// (`lib/contrato/plegarAjusteRedondeo.ts`). El niño (gratis o con tarifa real) nunca se funde con los adultos:
// el gratis queda en la fila de su habitación (mecanismo de siempre, sin cambios); el que paga conserva su
// propia fila cuando la atribución es inequívoca
// (`lib/contrato/identificarNinoPorHabitacion.ts`) — ambos mecanismos son independientes del ajuste. NO cambia
// ningún importe total: la suma de las filas del documento y el total que imprime son los de siempre (también
// con el ajuste en negativo). El texto completo («…del reparto del hotel») sigue sin aparecer en el documento
// de cliente.
import { test, describe } from "node:test";
import { AGENCIA_PRUEBA } from "./support/agenciaPrueba.ts";
import assert from "node:assert/strict";
import { createElement, type ComponentType } from "react";

const { renderToStaticMarkup } = await import("react-dom/server");
const { ContratoDocumento } = await import("../components/contrato/ContratoDocumento.tsx");
const { DESCRIPCION_AJUSTE_REDONDEO, ETIQUETA_AJUSTE_CLIENTE, esLineaAjusteRedondeo } = await import("../lib/reservar/solicitudHotel.ts");

const venta = {
  numero_contrato: "", cliente: "Cliente Prueba", cliente_documento: "1000", cliente_direccion: null, cliente_telefono: null, asesor: "Asesora", asesor_firma_nombre: "Asesora",
  asesor_firma_cargo: "Asesor/a", asesor_firma_cc: null, asesor_firma_tel: null, estado: "pendiente", fecha_emision: "2030-10-01", fecha_salida: "2030-10-15",
  pax: 3, plan_nombre: null, tours_traslados: null, asistencia_medica: null, moneda: "COP", tenant: "mayorista", tipo_asesor: null, agencia_nombre: null, freelance_nombre: null,
};
const HOTELES = [{ id: 1, nombre: "Hotel Almirante", categoria: "Estándar", ciudad: "Cartagena", alimentacion: "PC", acomodacion: "Doble", fecha_ingreso: "2030-10-15", fecha_salida: "2030-10-18" }];
const item = (id: number, descripcion: string, adultos: number, ninos: number, ta: number, tn: number) => ({ id, numero_contrato: "", descripcion, adultos, ninos, tarifa_adulto: ta, tarifa_nino: tn, orden: id, modo_precio: "por_persona", valor_total: null });
// 2 adultos × 1.000.000 + 1 niño × 751.000 = 2.751.000; con ajuste +1.000 = 2.752.000 (el caso S3 del navegador)
const base = [item(1, "1 hab Doble (2 pax) · A confirmar / A confirmar", 2, 0, 1_000_000, 0), item(2, "Niño 1 · A confirmar / A confirmar", 0, 1, 0, 751_000)];
const dosHabitaciones = [
  item(1, "1 hab Doble (2 pax) · A confirmar / A confirmar", 2, 0, 1_000_000, 0),
  item(4, "1 hab Triple (3 pax) · A confirmar / A confirmar", 3, 0, 500_000, 0),
  item(2, "Niño 1 · A confirmar / A confirmar", 0, 1, 0, 751_000),
];

function html(items: unknown[], esCotizacion = true) {
  const props = { venta, pasajeros: [], hoteles: HOTELES, vuelos: [], items, totalPagado: 0, agencia: AGENCIA_PRUEBA, condiciones: null, habitacionesBernalo: [], esCotizacion, codigo: "COT-1", vigenciaHasta: "2030-10-10", netoTotalExigible: null, paqueteSnapshot: null };
  return renderToStaticMarkup(createElement(ContratoDocumento as ComponentType<Record<string, unknown>>, { ...props, agencia: (props as { agencia?: unknown }).agencia ?? AGENCIA_PRUEBA }));
}
const plano = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&nbsp;| /g, " ").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ");
/** Celdas (texto) de la fila de la tabla de valores cuya primera celda empieza por `inicio`. */
function celdas(h: string, inicio: string): string[] | null {
  for (const m of h.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cs = [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => plano(c[1]).trim());
    if (cs[0]?.startsWith(inicio)) return cs;
  }
  return null;
}
/** Todas las filas de VALOR (td, no th) de la tabla de ítems — para sumar «Valor total» sin tener que nombrar cada fila. */
function filasValor(h: string): string[][] {
  const tabla = h.split("<table").find((x) => x.includes("Tarifa Adulto")) ?? "";
  return [...tabla.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .map((m) => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => plano(c[1]).trim()))
    .filter((f) => f.length > 0);
}
const numCop = (s: string) => (s.includes("-") ? -1 : 1) * Number(s.replace(/[^0-9,]/g, "").replace(",", "."));
const sumaFilas = (h: string) => filasValor(h).reduce((s, f) => s + numCop(f[5]), 0);

describe("línea de ajuste de redondeo en el documento de cliente — UNA sola habitación real: se refleja en su TOTAL, sin cambiar su tarifa por adulto; el niño sigue en su propia fila", () => {
  for (const [nombre, ajuste] of [["positivo", 1_000], ["negativo", -1_000]] as const) {
    test(`ajuste ${nombre} (${ajuste}): ya NO aparece «${ETIQUETA_AJUSTE_CLIENTE}» aparte — queda en el TOTAL de la habitación (tarifa por adulto SIN cambiar); el niño conserva su fila`, () => {
      const h = html([...base, item(3, DESCRIPCION_AJUSTE_REDONDEO, 1, 0, ajuste, 0)]);
      assert.equal(celdas(h, ETIQUETA_AJUSTE_CLIENTE), null, "ya no hay fila aparte de ajuste");
      const hab = celdas(h, "1 hab Doble")!;
      assert.deepEqual(hab.slice(1, 3), ["2", "0"]);
      assert.equal(hab[3], "$ 1.000.000", "la tarifa por adulto NO cambia por el ajuste");
      assert.equal(hab[5], `$ ${(2_000_000 + ajuste).toLocaleString("es-CO")}`, "el total de la habitación sí incluye el ajuste, exacto");
      const nino = celdas(h, "Niño 1")!;
      assert.deepEqual(nino.slice(1), ["0", "1", "$ 0", "$ 751.000", "$ 751.000"], "el niño conserva su tarifa real, intacta, en su propia fila");
      const filas = filasValor(h);
      assert.equal(filas.length, 2, `habitación y niño, cada uno en su fila (obtenidas ${JSON.stringify(filas)})`);
      assert.equal(plano(h).includes("reparto del hotel"), false, "ningún texto interno en el documento de cliente");
      assert.equal(plano(h).includes(DESCRIPCION_AJUSTE_REDONDEO), false);
    });
    test(`ajuste ${nombre}: el total del documento y la suma de sus filas NO cambian (2.751.000 ${ajuste < 0 ? "−" : "+"} 1.000)`, () => {
      const esperado = 2_751_000 + ajuste;
      const h = html([...base, item(3, DESCRIPCION_AJUSTE_REDONDEO, 1, 0, ajuste, 0)]);
      const t = plano(h);
      const fmt = esperado.toLocaleString("es-CO");
      assert.match(t, new RegExp(`TOTAL[^$]*\\$\\s?${fmt.replace(/\./g, "\\.")}`, "i"), `el total impreso es ${fmt}`);
      assert.equal(sumaFilas(h), esperado, "las filas visibles (habitación con el ajuste + niño) reproducen el total congelado");
    });
  }
  test("sin ajuste no aparece ninguna fila (documento idéntico al de siempre) y una fila de otro tipo con texto parecido NO se oculta ni se renombra", () => {
    const h = html([...base, item(3, "Ajuste de redondeo del paquete", 1, 0, 500, 0)]);
    assert.equal(celdas(h, ETIQUETA_AJUSTE_CLIENTE), null);
    const otra = celdas(h, "Ajuste de redondeo del paquete");
    assert.ok(otra && otra[1] === "1", "solo la constante exacta se re-rotula; cualquier otra fila conserva sus columnas");
    assert.equal(celdas(html(base), ETIQUETA_AJUSTE_CLIENTE), null);
  });
  test("el reconocimiento es por la constante ÚNICA (igualdad exacta)", () => {
    assert.equal(esLineaAjusteRedondeo(DESCRIPCION_AJUSTE_REDONDEO), true);
    assert.equal(esLineaAjusteRedondeo(ETIQUETA_AJUSTE_CLIENTE), false);
    assert.equal(esLineaAjusteRedondeo(undefined), false);
    assert.equal(esLineaAjusteRedondeo("ajuste de redondeo del reparto del hotel"), false);
  });
  test("el mismo plegado en el documento del CONTRATO (no cotización)", () => {
    const h = html([...base, item(3, DESCRIPCION_AJUSTE_REDONDEO, 1, 0, 1_000, 0)], false);
    assert.equal(celdas(h, ETIQUETA_AJUSTE_CLIENTE), null);
    const filas = filasValor(h);
    assert.equal(filas.length, 2);
    const hab = celdas(h, "1 hab Doble")!;
    assert.equal(hab[3], "$ 1.000.000", "tarifa por adulto sin cambiar, también en el contrato");
    assert.equal(hab[5], `$ ${(2_000_000 + 1_000).toLocaleString("es-CO")}`);
  });
});

describe("línea de ajuste de redondeo — DOS habitaciones reales: se reparte proporcional entre ambas (ya no queda aparte)", () => {
  test("con dos habitaciones reales: el ajuste se reparte proporcional al peso de cada una SIN cambiar sus tarifas por adulto; el niño (ambiguo entre las dos) sigue en su propia fila, SIN identificar", () => {
    const h = html([...dosHabitaciones, item(3, DESCRIPCION_AJUSTE_REDONDEO, 1, 0, 1_000, 0)]);
    assert.equal(celdas(h, ETIQUETA_AJUSTE_CLIENTE), null, "el ajuste ya no queda como fila aparte, ni con dos habitaciones");
    const ninoFila = celdas(h, "Niño 1");
    assert.ok(ninoFila, "el niño, ambiguo entre las dos habitaciones, sigue en su propia fila, sin prefijo de habitación");
    assert.deepEqual(ninoFila!.slice(1), ["0", "1", "$ 0", "$ 751.000", "$ 751.000"]);
    const filas = filasValor(h);
    assert.equal(filas.length, 3, `Doble, Triple y Niño 1 (obtenidas ${JSON.stringify(filas)})`);
    const doble = filas.find((f) => f[0].startsWith("1 hab Doble"))!;
    const triple = filas.find((f) => f[0].startsWith("1 hab Triple"))!;
    assert.equal(doble[1], "2");
    assert.equal(doble[3], "$ 1.000.000", "tarifa por adulto de la Doble sin cambiar");
    assert.equal(triple[1], "3");
    assert.equal(triple[3], "$ 500.000", "tarifa por adulto de la Triple sin cambiar");
    // 2.751.000 (base) + 1.000 (ajuste) = 2.752.000, repartido proporcional al peso de cada habitación (2.000.000 y 1.500.000) más el niño.
    assert.equal(sumaFilas(h), 2_000_000 + 1_500_000 + 1_000 + 751_000, "las tres filas reproducen EXACTO el total, aunque el ajuste no divida exacto entre las habitaciones ni entre sus adultos");
  });
});
