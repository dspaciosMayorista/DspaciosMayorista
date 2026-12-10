// Se ejecuta con el loader React (jsdom + esbuild):
//   node --experimental-test-module-mocks --import ./pruebas/support/registrarProgramasRuta.mjs \
//        --experimental-loader ./pruebas/support/reactLoader.mjs --test pruebas/vigenciaDiasSemanaFormulario.react.ts
//
// #353 — formulario REAL (HotelDetalleClient, Server Actions sustituidas por dobles): «Días de la
// vigencia» nace en «Todos los días» al crear, se puede restringir a días específicos y el payload
// exacto llega a crearTemporada/actualizarTemporada; al EDITAR una vigencia guardada con días
// específicos, el control reabre exactamente esos días marcados (no «todos», no vacío).
import * as nodeModule from "node:module";
import { test, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

type ResolveHook = (specifier: string, context: { parentURL?: string }, nextResolve: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
const datos = (src: string) => `data:text/javascript,${encodeURIComponent(src)}`;
const G = "globalThis.__v353f";

const ACCIONES = datos(`
  const reg = (n, a) => ${G}.llamadas.push([n, a]);
  export async function crearTemporada(...a) { reg('crearTemporada', a); return { ok: true }; }
  export async function actualizarTemporada(...a) { reg('actualizarTemporada', a); return { ok: true }; }
  export async function guardarCombinacionPromocion(...a) { reg('guardarCombinacionPromocion', a); return { ok: true }; }
  export async function activarCambioPromocion(...a) { reg('activarCambioPromocion', a); return { ok: true }; }
  export async function eliminarTemporada(...a) { reg('eliminarTemporada', a); return { ok: true }; }
  export async function copiarTemporadasDesdeHotel(...a) { reg('copiarTemporadasDesdeHotel', a); return { ok: true, copiadas: 0 }; }
  export async function crearTarifa(...a) { reg('crearTarifa', a); return { ok: true }; }
  export async function actualizarTarifa(...a) { reg('actualizarTarifa', a); return { ok: true }; }
  export async function eliminarTarifa(...a) { reg('eliminarTarifa', a); return { ok: true }; }
`);
const NAVEGACION = datos(`export function useRouter() { return { push() {}, refresh() {}, replace() {} }; }`);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const padre = context.parentURL ?? "";
    if (specifier === "../actions" && padre.endsWith("/HotelDetalleClient.tsx")) return { url: ACCIONES, shortCircuit: true };
    if (specifier === "next/navigation" && padre.includes("/producto/hoteles/")) return { url: NAVEGACION, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/dashboard/producto/hoteles/353" });
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element,
  Node: dom.window.Node, getComputedStyle: dom.window.getComputedStyle, IS_REACT_ACT_ENVIRONMENT: true, confirm: () => true,
});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
Element.prototype.scrollIntoView = () => {};
(dom.window as unknown as { scrollTo: () => void }).scrollTo = () => {};

const v353f = { llamadas: [] as [string, unknown[]][] };
(globalThis as unknown as { __v353f: typeof v353f }).__v353f = v353f;

const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { HotelDetalleClient } = await import("../app/(dashboard)/dashboard/producto/hoteles/[id]/HotelDetalleClient.tsx");
const h = React.createElement;
type Props = Parameters<typeof HotelDetalleClient>[0];

let desmontar: (() => Promise<void>) | undefined;
afterEach(async () => {
  await desmontar?.(); desmontar = undefined;
  v353f.llamadas.length = 0;
});
after(() => dom.window.close());

async function montar(props: Props) {
  const c = document.createElement("div");
  document.body.append(c);
  const raiz = createRoot(c);
  await React.act(async () => raiz.render(h(HotelDetalleClient, props) as never));
  desmontar = async () => { await React.act(async () => raiz.unmount()); c.remove(); };
  return c;
}
const pulsar = async (el: Element) => { await React.act(async () => { (el as HTMLElement).click(); await new Promise((r) => setImmediate(r)); }); };
async function escribir(input: HTMLInputElement, valor: string) {
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}
const botonTexto = (r: Element, t: string) => [...r.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === t) as HTMLButtonElement | undefined;
const campoFecha = (r: Element, etiqueta: string) => r.querySelector<HTMLInputElement>(`input[aria-label='${etiqueta}']`)!;
const panelTemporadas = (r: Element) => r.querySelector<HTMLElement>("#panel-hotel-temporadas")!;
const controlDias = (r: Element) => panelTemporadas(r).querySelector<HTMLElement>("[data-eleccion-dias='dias-vigencia']")!;
const radiosDias = (r: Element) => [...controlDias(r).querySelectorAll<HTMLInputElement>("input[type=radio]")];
// Orden fijo (DIAS: lunes…domingo) — el mismo que pinta EleccionDiasControl, siempre en ese orden.
const checksDias = (r: Element) => [...controlDias(r).querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
const editar = async (r: Element) => pulsar([...panelTemporadas(r).querySelectorAll("li button")].find((b) => b.textContent === "Editar")!);

const T_ALTA = { id: 1, nombre: "ALTA", fecha_inicio: "2026-12-15", fecha_fin: "2027-06-10", prioridad: 1, compra_inicio: null, compra_fin: "2099-01-01", tipo: "tarifa", min_noches: 1 };
// Guardada con VIE/SÁB/DOM (5,6,7) — lo que el formulario debe reabrir exacto al editar.
const T_FINDE = { id: 2, nombre: "FIN DE SEMANA", fecha_inicio: "2026-01-01", fecha_fin: "2027-12-31", prioridad: 1, compra_inicio: null, compra_fin: "2099-01-01", tipo: "tarifa", min_noches: 1, dias_semana: [5, 6, 7] };
const props = (over: Partial<Props> = {}): Props => ({
  hotelId: 353, categorias: ["ESTANDAR"], regimenes: ["PAM"], temporadas: [T_ALTA, T_FINDE], tarifas: [], otrosHoteles: [],
  adultsOnly: false, mostrarTarifaPersona: true, moneda: "COP", pestanaInicial: "temporadas",
  configuracion: h("div", null, "cfg"), calculadora: h("div", null, "calc"), tarifasExtra: h("div", null, "extra"), ...over,
} as Props);

test("crear una vigencia: el control nace en «Todos los días»", async () => {
  const r = await montar(props());
  assert.ok(controlDias(r), "el control de días de la vigencia existe para tipo tarifa (el default al crear)");
  const radios = radiosDias(r);
  assert.equal(radios[0].checked, true, "«Todos los días» marcado por defecto");
  assert.equal(radios[1].checked, false, "«Elegir días» NO marcado por defecto");
  assert.equal(checksDias(r).length, 0, "sin casillas visibles mientras está en «todos los días»");
});

test("crear una vigencia restringida a lunes y martes: el payload trae diasSemana = [1, 2]", async () => {
  const r = await montar(props());
  const pt = panelTemporadas(r);
  await escribir(pt.querySelector<HTMLInputElement>("input[placeholder^='ALTA, BAJA']")!, "ENTRE SEMANA");
  await escribir(campoFecha(r, "Viaje desde"), "2026-12-16");
  await escribir(campoFecha(r, "Viaje hasta"), "2027-06-10");
  await pulsar(radiosDias(r)[1]); // «Elegir días»
  const casillas = checksDias(r);
  assert.equal(casillas.length, 7, "las 7 casillas (lunes a domingo) aparecen al elegir días");
  await pulsar(casillas[0]); // lunes
  await pulsar(casillas[1]); // martes
  await pulsar(botonTexto(r, "Agregar temporada")!);
  assert.equal(v353f.llamadas.length, 1);
  assert.equal(v353f.llamadas[0][0], "crearTemporada");
  const enviado = v353f.llamadas[0][1][0] as { diasSemana: unknown };
  assert.deepEqual(enviado.diasSemana, [1, 2]);
});

test("editar FIN DE SEMANA (guardada con viernes/sábado/domingo): el control reabre exactamente esos tres días marcados", async () => {
  const r = await montar(props());
  const ediciones = [...panelTemporadas(r).querySelectorAll("li button")].filter((b) => b.textContent === "Editar");
  await pulsar(ediciones[1]); // segunda vigencia de la lista = FIN DE SEMANA
  assert.match(panelTemporadas(r).textContent ?? "", /Editando: FIN DE SEMANA/);
  const radios = radiosDias(r);
  assert.equal(radios[0].checked, false, "NO queda en «todos los días»");
  assert.equal(radios[1].checked, true, "queda en «Elegir días»");
  const marcados = checksDias(r).map((c) => c.checked);
  assert.deepEqual(marcados, [false, false, false, false, true, true, true], "L M X J sin marcar; V S D marcados");

  // Guardar sin tocar nada: el payload conserva exactamente los mismos 3 días.
  await pulsar(botonTexto(r, "Guardar cambios")!);
  assert.equal(v353f.llamadas.length, 1);
  assert.equal(v353f.llamadas[0][0], "actualizarTemporada");
  const enviado = v353f.llamadas[0][1][1] as { diasSemana: unknown };
  assert.deepEqual(enviado.diasSemana, [5, 6, 7]);
});

test("editar FIN DE SEMANA y volver a «Todos los días»: el payload envía diasSemana = 'todos'", async () => {
  const r = await montar(props());
  const ediciones = [...panelTemporadas(r).querySelectorAll("li button")].filter((b) => b.textContent === "Editar");
  await pulsar(ediciones[1]);
  await pulsar(radiosDias(r)[0]); // «Todos los días»
  assert.equal(checksDias(r).length, 0);
  await pulsar(botonTexto(r, "Guardar cambios")!);
  assert.equal(v353f.llamadas.length, 1);
  const enviado = v353f.llamadas[0][1][1] as { diasSemana: unknown };
  assert.equal(enviado.diasSemana, "todos");
});

test("un tipo distinto de «tarifa» no muestra el control de días", async () => {
  const r = await montar(props());
  const pt = panelTemporadas(r);
  assert.ok(controlDias(r), "para tipo tarifa (el default) el control está presente");
  const tipoSel = pt.querySelector<HTMLSelectElement>("select")!; // primer <select> del formulario de temporada = Tipo
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value")!.set!.call(tipoSel, "descuento_pct");
    tipoSel.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
  assert.equal(controlDias(r), null, "sin control de días fuera de la vigencia normal de tarifa");
  // Volver a «tarifa»: el control reaparece — no quedó destruido, solo oculto por tipo.
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value")!.set!.call(tipoSel, "tarifa");
    tipoSel.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
  assert.ok(controlDias(r), "vuelve a aparecer al volver a tipo tarifa");
});
