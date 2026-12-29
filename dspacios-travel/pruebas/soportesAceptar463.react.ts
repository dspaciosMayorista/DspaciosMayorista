// Se ejecuta con npm run test:react:463 (loader TSX/esbuild + jsdom).
// PR #463 · R463-1 y R463-2 — lo que la PERSONA ve y envía:
//   R463-1: los DOS formularios reales de abono (ficha del contrato y Cartera) ofrecen los soportes del aliado aceptables, y lo ELEGIDO viaja en la llamada al servidor
//           (último argumento `soporteId`), dentro del envío congelado (mismo envío = misma operación = mismo soporte, aunque el formulario cambie detrás).
//   R463-2: la tarjeta del ALIADO muestra un soporte aceptado (abono_id) como solo lectura —sin Reemplazar ni Retirar, con «Aceptado»—, y conserva los controles de uno NO aceptado.
// Las Server Actions son dobles que capturan los argumentos; su comportamiento real contra PostgreSQL está en soportesAceptar463.pg.ts.
import { test, mock, afterEach, after, describe } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, Node: dom.window.Node,
  getComputedStyle: dom.window.getComputedStyle, FormData: dom.window.FormData, File: dom.window.File,
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0), cancelAnimationFrame: (id: number) => clearTimeout(id),
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
Element.prototype.getBoundingClientRect = () => ({ width: 300, height: 40, top: 0, left: 0, right: 300, bottom: 40, x: 0, y: 0, toJSON() {} });
Element.prototype.scrollIntoView = () => {};

const React = await import("react");
const { createRoot } = await import("react-dom/client");
type Fn = (...a: never[]) => unknown;
let impls: Record<string, Fn> = {};
const via = (n: string) => async (...a: unknown[]) => (impls[n] as unknown as (...x: unknown[]) => unknown)(...a);
mock.module(new URL("../app/(dashboard)/dashboard/contratos/actions.ts", import.meta.url).href, {
  namedExports: { registrarAbono: via("registrarAbono"), actualizarAbono: via("actualizarAbono"), anularAbono: via("anularAbono") },
});
mock.module(new URL("../app/(dashboard)/dashboard/cartera/actions.ts", import.meta.url).href, {
  namedExports: { registrarAbonoCartera: via("registrarAbonoCartera"), actualizarAbonoCartera: via("actualizarAbonoCartera"), anularAbonoCartera: via("anularAbonoCartera") },
});
// El componente del aliado importa sus acciones por el alias «@/…» (el loader lo resuelve por su cuenta): se sustituyen con un gancho de resolución, igual que soportesRechazo345.rev2.react.ts.
import * as nodeModule from "node:module";
const portalLlamadas: unknown[][] = [];
(globalThis as unknown as { __sa463: unknown[][] }).__sa463 = portalLlamadas;
const stubAcciones = ["subirSoporte", "reemplazarSoporte", "retirarSoporte", "corregirSoporte", "urlSoporteAliado", "eliminarSoporteRechazado", "verificarSoporteRechazado"]
  .map((n) => `export async function ${n}(...a) { globalThis.__sa463.push(['${n}', ...a]); return { ok: false, error: 'doble de prueba' }; }`).join("\n");
(nodeModule as unknown as { registerHooks: (h: { resolve: (s: string, c: unknown, n: (s: string, c: unknown) => unknown) => unknown }) => void }).registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/app/portal/b2b/cartera/soportes-actions") return { url: `data:text/javascript,${encodeURIComponent(stubAcciones)}`, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const { AbonoForm } = await import("../app/(dashboard)/dashboard/contratos/[numero]/AbonoForm.tsx");
const { CarteraList } = await import("../app/(dashboard)/dashboard/cartera/CarteraList.tsx");
const { SoportesPago } = await import("../components/portal/SoportesPago.tsx");
const { soportesAceptables, soporteIdDeSeleccion } = await import("../lib/soportes/aceptar.ts");
const { act, createElement: h } = React;

type Reg = { numero: string; valor: number; forma: string; ref: string; trm: number | undefined; confirmar: boolean | undefined; operacion: string | undefined; monedaPago: string | undefined; soporteId: number | undefined; via: string };
const registros: Reg[] = [];
let modo: "ok" | "excedente" = "ok";
const EXCEDENTE = { contrato: "DTM-0001", total: 1000, pagado: 1000, nuevo: 300, moneda: "COP" as const };
const registrador = (v: string) => async (numero: string, valor: number, forma: string, ref: string, trm?: number, _fecha?: string, confirmar?: boolean, operacion?: string, _identidad?: unknown, monedaPago?: string, soporteId?: number) => {
  registros.push({ numero, valor, forma, ref, trm, confirmar, operacion, monedaPago, soporteId, via: v });
  if (modo === "excedente" && !confirmar) return { ok: false, error: "Este contrato ya está pagado.", confirmacion: EXCEDENTE };
  return { ok: true };
};
impls = { registrarAbono: registrador("ficha") as Fn, registrarAbonoCartera: registrador("cartera") as Fn };

let root: ReturnType<typeof createRoot> | undefined;
let container: HTMLDivElement;
const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
async function montar(el: React.ReactElement) {
  registros.length = 0; portalLlamadas.length = 0; modo = "ok";
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(el));
}
async function escribir(input: HTMLInputElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}
async function elegir(select: HTMLSelectElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value")!.set!.call(select, valor);
    select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
}
const campoValor = () => container.querySelector<HTMLInputElement>('form input[type="number"]')!;
const selectorSoporte = () => container.querySelector<HTMLSelectElement>('select[name="soporte_id"]');
const boton = (t: RegExp | string) => [...document.querySelectorAll("button")].find((b) => (typeof t === "string" ? norm(b.textContent).startsWith(t) : t.test(norm(b.textContent)))) as HTMLButtonElement | undefined;
async function clic(el: Element | undefined) { assert.ok(el, "el elemento existe"); await act(async () => { (el as HTMLElement).click(); }); await act(async () => { await Promise.resolve(); }); }
async function enviarFormulario() {
  const form = container.querySelector("form")!;
  await act(async () => { form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })); });
  await act(async () => { await Promise.resolve(); });
}
afterEach(async () => { await act(async () => root?.unmount()); root = undefined; container?.remove(); document.body.innerHTML = ""; });
after(() => dom.window.close());

const OPCIONES = [
  { id: 41, nombre_original: "transferencia-julio.pdf", subido_en: "2026-12-01T15:00:00Z" },
  { id: 42, nombre_original: "consignacion.png", subido_en: "2026-12-02T15:00:00Z" },
];
const abonoForm = (extra: Record<string, unknown> = {}) => h(AbonoForm, { identidad: {}, numeroContrato: "DTM-0001", formasPago: ["Transferencia"], moneda: "COP", saldo: 1000, soportesAceptables: OPCIONES, ...extra } as never);

describe("R463-1 · qué soportes se ofrecen (función pura)", () => {
  const base = { nombre_original: "x.pdf", subido_en: "2026-12-01T00:00:00Z", vigente: true, motivo_retiro: null, abono_id: null, archivado_en: null };
  test("solo vigentes, sin rechazar/reemplazar/retirar, sin abono y sin archivar", () => {
    const r = soportesAceptables([
      { ...base, id: 1 }, { ...base, id: 2, abono_id: 9 }, { ...base, id: 3, vigente: false, motivo_retiro: "rechazo" }, { ...base, id: 4, vigente: false, motivo_retiro: "reemplazo" },
      { ...base, id: 5, vigente: false, motivo_retiro: "retiro" }, { ...base, id: 6, archivado_en: "2026-12-03T00:00:00Z" }, { ...base, id: 7, abono_id: undefined },
    ]);
    assert.deepEqual(r.map((s) => s.id), [1, 7]);
  });
  test("el valor del <select> nunca inventa un id", () => {
    assert.equal(soporteIdDeSeleccion("42"), 42);
    for (const malo of ["", "0", "-3", "1.5", "abc", "1e3x", null, undefined, Number.NaN]) assert.equal(soporteIdDeSeleccion(malo as never), undefined, String(malo));
  });
});

describe("R463-1 · ficha del contrato (AbonoForm real): lo elegido VIAJA en el envío", () => {
  test("elegir el soporte #42 y enviar: la llamada lleva soporteId 42 junto con valor, forma y la operación; el formulario se limpia", async () => {
    await montar(abonoForm());
    assert.ok(selectorSoporte(), "hay selector de soporte");
    assert.deepEqual([...selectorSoporte()!.options].map((o) => o.value), ["", "41", "42"], "«Sin soporte» + los dos aceptables");
    await escribir(campoValor(), "250000");
    await elegir(selectorSoporte()!, "42");
    await enviarFormulario();
    assert.equal(registros.length, 1);
    assert.deepEqual({ via: registros[0].via, numero: registros[0].numero, valor: registros[0].valor, soporteId: registros[0].soporteId, confirmar: registros[0].confirmar }, { via: "ficha", numero: "DTM-0001", valor: 250_000, soporteId: 42, confirmar: false });
    assert.match(registros[0].operacion ?? "", /^[0-9a-f-]{36}$/);
    assert.equal(campoValor().value, ""); assert.equal(selectorSoporte()!.value, "", "tras registrar sin cambios la selección también se limpia");
  });

  test("sin elegir soporte: el argumento va vacío (el abono se registra como siempre)", async () => {
    await montar(abonoForm());
    await escribir(campoValor(), "100000");
    await enviarFormulario();
    assert.equal(registros.length, 1); assert.equal(registros[0].soporteId, undefined);
  });

  test("sin soportes aceptables no se pinta el selector y nada cambia", async () => {
    await montar(abonoForm({ soportesAceptables: [] }));
    assert.equal(selectorSoporte(), null);
    await escribir(campoValor(), "100000"); await enviarFormulario();
    assert.equal(registros[0].soporteId, undefined);
  });

  test("pago adicional (confirmación): se confirma el MISMO envío — misma operación y MISMO soporte — aunque la selección cambie detrás", async () => {
    await montar(abonoForm()); modo = "excedente";
    await escribir(campoValor(), "250000"); await elegir(selectorSoporte()!, "41");
    await enviarFormulario();
    assert.equal(registros.length, 1); assert.equal(registros[0].soporteId, 41); assert.equal(registros[0].confirmar, false);
    await elegir(selectorSoporte()!, "42");                    // la persona cambia de soporte mientras el diálogo está abierto
    await clic(boton("Registrar pago adicional"));
    assert.equal(registros.length, 2);
    assert.deepEqual({ soporteId: registros[1].soporteId, confirmar: registros[1].confirmar, operacion: registros[1].operacion }, { soporteId: 41, confirmar: true, operacion: registros[0].operacion }, "se confirma lo que se mostró, no lo que haya ahora");
    assert.equal(selectorSoporte()!.value, "42", "la selección cambió después del envío: el formulario no se limpia");
  });

  test("COP→USD: en un contrato cobrado en USD (dólares nativos) la moneda del pago y el soporte viajan juntos", async () => {
    await montar(abonoForm({ moneda: "USD", saldo: 1000 }));
    await clic(boton("Dólares (USD)"));
    await escribir(campoValor(), "300"); await escribir(container.querySelector<HTMLInputElement>('input[placeholder="COP por 1 USD"]')!, "4.100");
    await elegir(selectorSoporte()!, "42");
    await enviarFormulario();
    assert.equal(registros.length, 1);
    assert.deepEqual({ valor: registros[0].valor, trm: registros[0].trm, monedaPago: registros[0].monedaPago, soporteId: registros[0].soporteId }, { valor: 1_230_000, trm: 4100, monedaPago: "USD", soporteId: 42 });
  });
});

describe("R463-1 · Cartera (CarteraList real): el mismo selector y el mismo envío", () => {
  const fila = (o: Record<string, unknown> = {}) => ({
    numero_contrato: "DTM-0001", identidad: {}, cliente: "Cliente", destino: "CTG", precio_venta: 1000, estado: "confirmado", fecha_salida: "2030-03-01", moneda: "COP", pagado: 0, saldo: 1000,
    soportesAceptables: OPCIONES, abonos: [], ...o,
  });
  async function abrirFila(o: Record<string, unknown> = {}) {
    await montar(h(CarteraList, { rows: [fila(o)] as never, formasPago: ["Transferencia"] }));
    await clic([...container.querySelectorAll("tr")].find((t) => /DTM-0001/.test(t.textContent ?? "")) as HTMLElement);
  }
  test("elegir el soporte #41 y registrar desde Cartera: registrarAbonoCartera recibe soporteId 41", async () => {
    await abrirFila();
    assert.ok(selectorSoporte(), "Cartera también ofrece el selector");
    await escribir(campoValor(), "500000"); await elegir(selectorSoporte()!, "41");
    await enviarFormulario();
    assert.equal(registros.length, 1);
    assert.deepEqual({ via: registros[0].via, valor: registros[0].valor, soporteId: registros[0].soporteId }, { via: "cartera", valor: 500_000, soporteId: 41 });
    assert.equal(selectorSoporte()!.value, "");
  });
  test("una fila sin soportes aceptables (otra fila los tiene) no muestra selector ni envía soporte", async () => {
    await abrirFila({ soportesAceptables: [] });
    assert.equal(selectorSoporte(), null);
    await escribir(campoValor(), "500000"); await enviarFormulario();
    assert.equal(registros[0].soporteId, undefined);
  });
});

describe("R463-2 · tarjeta del ALIADO: lo aceptado es solo lectura", () => {
  const sop = (id: number, extra: Record<string, unknown> = {}) => ({ id, nombre_original: `comprobante-${id}.pdf`, mime: "application/pdf", size_bytes: 120_000, subido_en: "2026-12-01T15:00:00Z", ...extra });
  const tarjeta = (soportes: unknown[], abonos = 2) => h(SoportesPago, { contratos: [{ numero: "DTM-0001", cliente: "Cliente Prueba", abonos, soportes, identidad: {} }] as never, maximo: 5_000_000, maximoTexto: "5 MB" });
  // la fila MÁS INTERNA (el <li> del contrato también contiene todos los nombres)
  const filaDe = (id: number) => [...container.querySelectorAll("li")].find((li) => (li.textContent ?? "").includes(`comprobante-${id}.pdf`) && !li.querySelector("li")) as HTMLElement;
  const botonesDe = (li: HTMLElement) => [...li.querySelectorAll("button, label")].map((b) => norm(b.textContent));

  test("sonda del reporte (abono_id=777): ya NO ofrece Reemplazar/Retirar, SÍ muestra «Aceptado» y conserva Abrir; el id interno del abono no se expone", async () => {
    await montar(tarjeta([sop(5, { abono_id: 777 })]));
    const li = filaDe(5);
    const acciones = botonesDe(li);
    assert.ok(acciones.some((t) => /^Abrir/.test(t)), `Abrir sigue disponible (${acciones.join(" | ")})`);
    assert.ok(!acciones.some((t) => /Reemplazar|Retirar/.test(t)), `sin mutaciones sobre evidencia aceptada (${acciones.join(" | ")})`);
    assert.ok(li.querySelector('[data-testid="aceptado-5"]'), "etiqueta de aceptado");
    assert.match(norm(li.textContent), /Aceptado/);
    assert.ok(!norm(container.textContent).includes("777"), "el id interno del abono no se muestra al aliado");
    assert.equal(li.querySelectorAll('input[type="file"]').length, 0, "tampoco queda un <input type=file> de reemplazo");
  });

  test("control cercano: un soporte vigente NO aceptado conserva Abrir, Reemplazar y Retirar y no lleva etiqueta", async () => {
    await montar(tarjeta([sop(6, { abono_id: null }), sop(7)]));   // null y ausente (filas anteriores a la 354) se tratan igual
    for (const id of [6, 7]) {
      const li = filaDe(id); const acciones = botonesDe(li);
      assert.ok(acciones.some((t) => /^Abrir/.test(t)) && acciones.some((t) => /Reemplazar/.test(t)) && acciones.some((t) => /Retirar/.test(t)), `soporte ${id}: ${acciones.join(" | ")}`);
      assert.equal(li.querySelector(`[data-testid="aceptado-${id}"]`), null);
    }
  });

  test("mezcla en el mismo contrato: cada fila decide por SU abono_id", async () => {
    await montar(tarjeta([sop(8, { abono_id: 12 }), sop(9, { abono_id: null })]));
    assert.ok(!botonesDe(filaDe(8)).some((t) => /Reemplazar|Retirar/.test(t)));
    assert.ok(botonesDe(filaDe(9)).some((t) => /Reemplazar/.test(t)) && botonesDe(filaDe(9)).some((t) => /Retirar/.test(t)));
  });

  test("abrir un soporte aceptado sigue funcionando (llama a urlSoporteAliado con SU id) y retirar no se puede disparar desde la interfaz", async () => {
    await montar(tarjeta([sop(5, { abono_id: 777 })]));
    await clic([...filaDe(5).querySelectorAll("button")].find((b) => /^Abrir/.test(norm(b.textContent))));
    assert.equal(portalLlamadas.filter((l) => l[0] === "urlSoporteAliado").length, 1);
    assert.equal(portalLlamadas.find((l) => l[0] === "urlSoporteAliado")?.[1], 5);
    assert.equal(portalLlamadas.filter((l) => l[0] === "retirarSoporte" || l[0] === "reemplazarSoporte").length, 0);
  });
});
