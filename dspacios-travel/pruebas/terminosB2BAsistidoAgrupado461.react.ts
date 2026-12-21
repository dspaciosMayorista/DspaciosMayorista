// #461 (dic-2026) — pedido del dueño: la explicación de la comisión B2B ASISTIDA de un Programa (con servicios adicionales) estaba en una sola lista plana y confundía. Esta prueba
// verifica la reorganización en tres grupos — PRECIO (programa + servicios = total de venta) / TU COMISIÓN (comisión del programa + participación en la ganancia de los servicios = total
// de tu comisión) / LIQUIDACIÓN (PVP: pendiente · NETO: descontada) — con EXACTAMENTE los mismos campos y la misma aritmética de siempre (nunca una fórmula nueva), y que el detalle
// técnico (bases/%/ganancia) sigue disponible, solo que colapsado. El consumidor SIN servicios de Programa (recobro del carrito u otro caso) conserva la tabla plana de siempre — probado
// aparte en pruebas/recobroFormularioCarrito14a.react.ts y pruebas/cotizacionAsistidaB2B102.react.ts, que no se tocan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";

const { renderToStaticMarkup } = await import("react-dom/server");
const { TerminosB2BAsistido } = await import("../components/cotizacion/TerminosB2BAsistido.tsx");

const dato = (html: string, testid: string): string => {
  const m = new RegExp(`data-testid="${testid}"[^>]*>([^<]*)<`).exec(html);
  if (!m) throw new Error(`no se encontró data-testid="${testid}" en el HTML`);
  return m[1].trim();
};
const contiene = (html: string, testid: string) => new RegExp(`data-testid="${testid}"`).test(html);

const planPvp = {
  aliado_nombre: "Viajes Aurora", tipo_asesor: "agencia" as const, modo_compra: "comisionable" as const, moneda: "COP",
  // `pct_origen` es un campo GENÉRICO del resolvedor de aliado ("aliado" | "general" | "defecto"); Programas no agrega un valor propio — reutiliza el mismo tipo y
  // relabela el texto con `etiquetaPct` en el llamador real (ProgramaReservaForm.tsx), nunca aquí. Cualquiera de los tres valores es equivalente para esta prueba.
  pvp: 1_300_000, impuesto: 100_000, base: 1_200_000, pct: 0.1, pct_origen: "general" as const,
  // comisión del programa (base × % × participación, YA calculada) + participación del aliado en la ganancia de los servicios = comisión TOTAL.
  comision: 95_000, total_exigible: 1_300_000,
  servicios: { venta: 300_000, ganancia: 60_000, participacion: 15_000, pct: 0.5, comision_programa: 80_000 },
};

test("PVP: PRECIO (programa + servicios = total), TU COMISIÓN (programa + participación = total) y LIQUIDACIÓN (pendiente de liquidar, total = PVP)", () => {
  const html = renderToStaticMarkup(createElement(TerminosB2BAsistido, { plan: planPvp }));
  assert.match(dato(html, "b2b-precio-programa"), /\$\s?1\.000\.000/, "1.300.000 (pvp) − 300.000 (servicios) = 1.000.000");
  assert.match(dato(html, "b2b-venta-servicios"), /\$\s?300\.000/);
  assert.match(dato(html, "b2b-pvp"), /\$\s?1\.300\.000/);
  assert.match(dato(html, "b2b-comision-programa"), /\$\s?80\.000/);
  assert.match(dato(html, "b2b-participacion-servicios"), /\$\s?15\.000/);
  assert.match(dato(html, "b2b-comision"), /\$\s?95\.000/, "80.000 + 15.000 = 95.000: EXACTAMENTE el mismo total de siempre (plan.comision), sin signo menos en PVP");
  assert.doesNotMatch(dato(html, "b2b-comision"), /−/, "PVP: la comisión queda pendiente, nunca descontada");
  assert.match(html, /pendiente de liquidar/);
  assert.match(dato(html, "b2b-total-exigible"), /\$\s?1\.300\.000/, "PVP: el cliente paga el total completo");
  // El detalle técnico sigue presente (colapsado), con los mismos campos y el mismo literal que ya prueba otra suite (etiquetaPct ?? ETIQUETA_ORIGEN_PCT[...]).
  assert.ok(contiene(html, "b2b-detalle-tecnico"));
  assert.match(dato(html, "b2b-aliado"), /Viajes Aurora/);
  assert.match(dato(html, "b2b-impuesto"), /\$\s?100\.000/);
  assert.match(dato(html, "b2b-base"), /\$\s?1\.200\.000/);
  assert.equal(dato(html, "b2b-pct"), "10 %");
  assert.match(dato(html, "b2b-ganancia-servicios"), /\$\s?60\.000/);
});

test("NETO: la comisión se descuenta del precio y el total exigible es el PVP menos esa comisión", () => {
  const planNeto = { ...planPvp, modo_compra: "neta" as const, total_exigible: 1_205_000 }; // 1.300.000 − 95.000
  const html = renderToStaticMarkup(createElement(TerminosB2BAsistido, { plan: planNeto }));
  // «Tu comisión» siempre muestra el total llano (95.000, sin signo): es el importe que te corresponde, no una resta. El signo menos (la DEDUCCIÓN) vive en «Liquidación», que es la
  // única fila que distingue PVP (pendiente) de NETO (descontada) — nunca se duplica la resta en dos filas.
  assert.match(dato(html, "b2b-comision"), /^\$\s?95\.000$/, "mismo total de siempre, sin signo: no es una resta, es tu comisión");
  assert.match(dato(html, "b2b-liquidacion-comision"), /^−\$\s?95\.000$/, "en Liquidación SÍ se ve como deducción");
  assert.match(html, /descontada del precio/);
  assert.doesNotMatch(html, /pendiente de liquidar/);
  assert.match(dato(html, "b2b-total-exigible"), /\$\s?1\.205\.000/, "1.300.000 − 95.000");
});

test("sin servicios de Programa: conserva la tabla plana de siempre (no se agrupa), con los mismos testid de antes", () => {
  const { servicios, ...sinServicios } = planPvp;
  void servicios;
  const html = renderToStaticMarkup(createElement(TerminosB2BAsistido, { plan: sinServicios }));
  assert.ok(!contiene(html, "b2b-precio-programa"), "sin servicios no hay nada que agrupar: el layout plano de siempre");
  assert.ok(!contiene(html, "b2b-detalle-tecnico"));
  assert.match(dato(html, "b2b-pvp"), /\$\s?1\.300\.000/);
  assert.match(dato(html, "b2b-comision"), /\$\s?95\.000/);
});
