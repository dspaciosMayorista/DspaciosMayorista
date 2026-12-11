// Se ejecuta con npm run test:react (loader del arnés).
//
// Comisión B2B de Programas (migración 355) — banner de reconfirmación cuando la comisión
// cambió entre lo confirmado y lo vigente. Prueba el TEXTO VISIBLE real (no solo los valores
// del objeto `CambioComisionPrograma`, ya cubiertos en pruebas/comisionB2BPrograma355.test.ts):
// "Habías visto <moneda anterior> <importe anterior>" usa SIEMPRE la moneda en la que el
// aliado confirmó, nunca la vigente; "Comisión actual: <moneda vigente> <importe nuevo>" usa
// la vigente. Ambos pasan por `formatMonedaDocumento` (pedido explícito del dueño), así que el
// texto esperado es el que ESE helper produce de verdad (COP sin prefijo de código, solo "$";
// USD con prefijo "USD $" y centavos) — no una redacción inventada aparte.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createElement, type ComponentType } from "react";

const { renderToStaticMarkup } = await import("react-dom/server");
const { JSDOM } = await import("jsdom");
const { BannerCambioComisionPrograma } = await import("../components/programas/BannerCambioComisionPrograma.tsx");
const { formatMonedaDocumento } = await import("../lib/utils.ts");
import type { CambioComisionPrograma } from "../lib/programas/comisionB2BPrograma.ts";

const html = (cambio: CambioComisionPrograma, pending = false) =>
  renderToStaticMarkup(createElement(BannerCambioComisionPrograma as ComponentType<Record<string, unknown>>, { cambio, pending, onAceptar: () => {} }));
const doc = (h: string) => new JSDOM(`<body>${h}</body>`).window.document;

describe("BannerCambioComisionPrograma — texto visible", () => {
  test("caso del dueño: confirmó COP 50, ahora vigente USD 50 — cada importe con SU PROPIA moneda", () => {
    const cambio: CambioComisionPrograma = { anterior: 50, monedaAnterior: "COP", nuevo: 50, moneda: "USD" };
    const textoCop = formatMonedaDocumento(50, "COP"); // "$ 50" (sin prefijo de código) — el helper real, no una redacción aparte.
    const textoUsd = formatMonedaDocumento(50, "USD"); // "USD $50.00"
    assert.notEqual(textoCop, textoUsd); // si fueran iguales esta prueba no demostraría nada — confirma que de verdad están en monedas distintas.

    const texto = doc(html(cambio)).body.textContent ?? "";
    assert.match(texto, new RegExp(`Habías visto ${textoCop.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.`));
    assert.match(texto, new RegExp(`Comisión actual: ${textoUsd.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.`));

    // La cifra "anterior" NUNCA debe aparecer con el prefijo "USD" (esa fue la fuga original:
    // ambos importes se formateaban con la moneda vigente, mostrando "USD $50.00" dos veces).
    const fraseAnterior = texto.split("Comisión actual")[0];
    assert.ok(!fraseAnterior.includes("USD"), `la frase "Habías visto" no debe mencionar USD: "${fraseAnterior}"`);
  });

  test("USD con centavos (50,45) — el botón de aceptar también muestra el importe con centavos, vía formatMonedaDocumento", () => {
    const cambio: CambioComisionPrograma = { anterior: 50, monedaAnterior: "COP", nuevo: 50.45, moneda: "USD" };
    const texto = doc(html(cambio)).body.textContent ?? "";
    assert.ok(texto.includes(formatMonedaDocumento(50.45, "USD")), `debe mostrar los centavos exactos: "${texto}"`);
    assert.ok(!texto.includes("$50.00"), "no debe redondear 50.45 a un dólar entero");
  });

  test("sin confirmación previa (anterior null) — no muestra la frase 'Habías visto'", () => {
    const cambio: CambioComisionPrograma = { anterior: null, monedaAnterior: null, nuevo: 60, moneda: "COP" };
    const texto = doc(html(cambio)).body.textContent ?? "";
    assert.ok(!texto.includes("Habías visto"), `sin importe anterior no debe aparecer esa frase: "${texto}"`);
    assert.ok(texto.includes(formatMonedaDocumento(60, "COP")));
  });

  test("misma moneda en ambos lados (solo cambió el importe) — sigue funcionando igual que antes", () => {
    const cambio: CambioComisionPrograma = { anterior: 50, monedaAnterior: "COP", nuevo: 60, moneda: "COP" };
    const texto = doc(html(cambio)).body.textContent ?? "";
    assert.ok(texto.includes(`Habías visto ${formatMonedaDocumento(50, "COP")}.`));
    assert.ok(texto.includes(`Comisión actual: ${formatMonedaDocumento(60, "COP")}.`));
  });
});
