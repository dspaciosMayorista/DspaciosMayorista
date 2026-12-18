// #461 R15-1 — presentación de una COTIZACIÓN de Programa (documento del cliente, pantalla e impresión): valor cotizado, vigencia y estado de la cotización; SIN total pagado, saldo
// ni cuerpo del contrato (cláusulas, constancia y firmas). El contrato REAL (sin `esCotizacion`) conserva exactamente su texto legal y sus valores. Se renderiza el componente REAL.
// Se ejecuta con `node --experimental-test-module-mocks --import ./pruebas/support/registrarProgramasRuta.mjs --experimental-loader ./pruebas/support/reactLoader.mjs --test <este archivo>`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, type ComponentType } from "react";
import { AGENCIA_PRUEBA } from "./support/agenciaPrueba.ts";

const { renderToStaticMarkup } = await import("react-dom/server");
const { ContratoDocumento } = await import("../components/contrato/ContratoDocumento.tsx");
const { CONTRATO_TITULO, CONTRATO_INTRO, CONSTANCIA_PREFIJO, CLAUSULAS, FIRMA_ETIQUETAS } = await import("../lib/contrato/plantilla.ts");
const { formatMoneda } = await import("../lib/utils.ts");

const CAT = "[461] Estándar";
const item = (id: number, descripcion: string, adultos: number, ninos: number, ta: number, tn: number) => ({ id, numero_contrato: "", descripcion, adultos, ninos, tarifa_adulto: ta, tarifa_nino: tn, orden: id, modo_precio: "por_persona", valor_total: null });
const ITEMS = [item(1, `1 hab Doble (2 pax) · ${CAT}`, 2, 0, 1_000_000, 0)];
const VENTA = {
  numero_contrato: "", cliente: "Cliente Prueba", cliente_documento: "", cliente_direccion: null, cliente_telefono: null, asesor: null, asesor_firma_nombre: null, asesor_firma_cargo: null, asesor_firma_cc: null, asesor_firma_tel: null,
  estado: "pendiente", fecha_emision: "2026-12-14", fecha_salida: "2027-03-15", fecha_regreso: "2027-03-18", pax: 2, plan_nombre: CAT, tours_traslados: null, asistencia_medica: null, moneda: "COP", tenant: "mayorista",
  tipo_asesor: null, agencia_nombre: null, freelance_nombre: null, destino: "Destino sintético 461", tipo_paquete: "programa",
};
function render(o: { cotizacion: boolean; venta?: Record<string, unknown>; neto?: number | null; estado?: { estado: "abierta" | "vencida" | "convertida" | "descartada"; numeroContrato?: string | null } | null; vigencia?: string | null }) {
  const props = {
    venta: { ...VENTA, ...(o.venta ?? {}) }, pasajeros: [], hoteles: [], vuelos: [], items: ITEMS, totalPagado: 0, agencia: AGENCIA_PRUEBA, condiciones: null, habitacionesBernalo: [], netoTotalExigible: o.neto ?? null,
    ...(o.cotizacion ? { esCotizacion: true, codigo: "C-0001", vigenciaHasta: o.vigencia === undefined ? "2026-12-20" : o.vigencia, estadoCotizacion: o.estado ?? { estado: "abierta" } } : {}),
  };
  const html = renderToStaticMarkup(createElement(ContratoDocumento as ComponentType<Record<string, unknown>>, props));
  return { html, texto: html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ") };
}
const $ = (n: number) => formatMoneda(n, "COP").replace(/\s+/g, " ");
const CUERPO_CONTRATO = [CONTRATO_TITULO, CONSTANCIA_PREFIJO, FIRMA_ETIQUETAS.cargo, CLAUSULAS[0].titulo, "Elaboró el contrato", "Total del contrato", "Total pagado", "Saldo pendiente", "CONTRATO CONFIRMADO", "COTIZACIÓN PENDIENTE"];

test("cotización de Programa (PVP): valor cotizado, vigencia y estado; nada de total pagado, saldo ni cuerpo del contrato", () => {
  const { texto } = render({ cotizacion: true });
  assert.match(texto, /COTIZACIÓN/);
  assert.ok(texto.includes("Cotización #: C-0001"));
  assert.ok(texto.includes(`Valor cotizado ${$(2_000_000)}`), "valor cotizado");
  assert.match(texto, /Válida hasta[^A-Za-z]*20 de diciembre de 2026/i);
  assert.match(texto, /Estado de la cotización Vigente/);
  assert.match(texto, /COTIZACIÓN VIGENTE hasta el 20 de diciembre de 2026/);
  for (const prohibido of CUERPO_CONTRATO) assert.ok(!texto.includes(prohibido), `no debe aparecer «${prohibido}»`);
  assert.ok(!texto.includes(CONTRATO_INTRO.slice(0, 40)), "sin la introducción del contrato");
  assert.ok(!/Contrato #/.test(texto), "sin número de contrato");
});

test("cotización de Programa NETO: el valor cotizado es el total exigible neto, nunca el PVP, y sigue sin saldo ni firmas", () => {
  const { texto } = render({ cotizacion: true, neto: 1_900_000 });
  assert.ok(texto.includes(`Valor cotizado ${$(1_900_000)}`));
  assert.ok(!texto.includes($(2_000_000)), "no aparece el PVP");
  for (const prohibido of CUERPO_CONTRATO) assert.ok(!texto.includes(prohibido), `no debe aparecer «${prohibido}»`);
});

test("estados de la cotización: vencida, convertida (con el número del contrato) y descartada", () => {
  const venc = render({ cotizacion: true, estado: { estado: "vencida" }, vigencia: "2026-12-10" }).texto;
  assert.match(venc, /COTIZACIÓN VENCIDA el 10 de diciembre de 2026/); assert.match(venc, /Estado de la cotización Vencida/);
  const conv = render({ cotizacion: true, estado: { estado: "convertida", numeroContrato: "DTM-0042" } }).texto;
  assert.match(conv, /COTIZACIÓN CONVERTIDA en el contrato DTM-0042/); assert.match(conv, /Estado de la cotización Convertida en contrato/);
  const desc = render({ cotizacion: true, estado: { estado: "descartada" } }).texto;
  assert.match(desc, /COTIZACIÓN DESCARTADA/);
  for (const t of [venc, conv, desc]) { assert.ok(!t.includes("Total pagado") && !t.includes("Saldo pendiente") && !t.includes(CONTRATO_TITULO)); }
});

test("el impresor/PDF usa el mismo documento: la cotización de Programa no contiene el cuerpo del contrato en ningún bloque (ni oculto en impresión)", () => {
  const { html } = render({ cotizacion: true });
  for (const prohibido of [CONTRATO_TITULO, CONSTANCIA_PREFIJO, CLAUSULAS[0].titulo, "Total pagado", "Saldo pendiente"]) assert.ok(!html.includes(prohibido), `ni siquiera en el HTML: «${prohibido}»`);
  assert.ok(html.includes('data-testid="valores-cotizacion"') && html.includes('data-testid="estado-cotizacion"'));
});

test("el CONTRATO real (convertido) no cambia: total, pagado, saldo, cláusulas completas, constancia y firmas", () => {
  const { texto, html } = render({ cotizacion: false, venta: { numero_contrato: "DTM-0042", estado: "confirmado", asesor_firma_nombre: "Asesora Interna", asesor: "Asesora Interna" }, neto: null });
  assert.ok(texto.includes(`Total del contrato ${$(2_000_000)}`) && texto.includes("Total pagado") && texto.includes("Saldo pendiente"));
  assert.ok(texto.includes(CONTRATO_TITULO) && texto.includes(CONTRATO_INTRO.slice(0, 40)) && texto.includes(CONSTANCIA_PREFIJO) && texto.includes(FIRMA_ETIQUETAS.cargo));
  for (const c of CLAUSULAS) assert.ok(texto.includes(c.titulo), `cláusula «${c.titulo}» presente`);
  for (const c of CLAUSULAS) for (const p of c.parrafos) assert.ok(texto.includes(p.replace(/\s+/g, " ").slice(0, 60)), `texto legal intacto: «${p.slice(0, 40)}…»`);
  assert.ok(!html.includes('data-testid="valores-cotizacion"') && !html.includes("Valor cotizado") && !html.includes('data-testid="estado-cotizacion"'));
  assert.match(texto, /CONTRATO CONFIRMADO/);
});

test("las cotizaciones que NO son de Programa conservan su presentación de siempre (alcance acotado)", () => {
  const { texto } = render({ cotizacion: true, venta: { tipo_paquete: "dinamico" } });
  assert.ok(texto.includes("Total del contrato") && texto.includes(CONTRATO_TITULO), "sin cambios fuera de Programas");
  assert.ok(!texto.includes("Valor cotizado"));
});

test("impresión (R15-1): solo la cotización de Programa compacta el espacio vertical entre bloques; el contrato real y las demás cotizaciones conservan sus clases", () => {
  const prog = render({ cotizacion: true }).html;
  assert.ok(prog.includes("print:space-y-4") && prog.includes("print:py-4"), "la cotización de Programa compacta solo los espacios al imprimir");
  assert.ok(!/print:text-/.test(prog), "no se reduce el tamaño del texto en impresión");
  const contrato = render({ cotizacion: false, venta: { numero_contrato: "DTM-0042", estado: "confirmado" } }).html;
  assert.ok(!contrato.includes("print:space-y-4"), "el contrato real no cambia");
  const otra = render({ cotizacion: true, venta: { tipo_paquete: "dinamico" } }).html;
  assert.ok(!otra.includes("print:space-y-4"), "las cotizaciones que no son de Programa no cambian");
  assert.match(leerPagina(), /print:min-h-0 print:bg-white print:py-0/);
});
import { readFileSync } from "node:fs";
function leerPagina() { return readFileSync(new URL("../app/cot/[token]/page.tsx", import.meta.url), "utf8"); }
