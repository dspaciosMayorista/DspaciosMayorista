// Se ejecuta con el loader React (jsdom + esbuild), no con test:unit:
//   node --experimental-test-module-mocks --import ./pruebas/support/registrarProgramasRuta.mjs \
//        --experimental-loader ./pruebas/support/reactLoader.mjs --test pruebas/cabeceraParticipacionB2b355.react.ts
//
// #355 — "Participación B2B" en el editor de programas: prueba REAL de render→guardar→reabrir
// (no un regex sobre el JSX). Monta `CabeceraForm` de verdad (jsdom + createRoot), cambia el
// campo a 60%, dispara el submit real (onSubmit) y confirma el payload enviado; luego vuelve a
// montar el formulario con `initial.pctParticipacionB2b = 0.6` (como si el editor hubiera vuelto
// a cargar el programa desde la base tras guardar) y confirma que el input MUESTRA 60, no el
// 50% por defecto ni un valor obsoleto.
import * as nodeModule from "node:module";
import { test, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

type ResolveHook = (specifier: string, context: { parentURL?: string }, nextResolve: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
const datos = (src: string) => `data:text/javascript,${encodeURIComponent(src)}`;

const NAVEGACION = datos(`
  export function useRouter() { return { push() {}, refresh() {}, replace() {} }; }
`);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const padre = context.parentURL ?? "";
    if (specifier === "next/navigation" && padre.endsWith("/producto/programas/CabeceraForm.tsx")) {
      return { url: NAVEGACION, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/dashboard/producto/programas/7" });
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element,
  Node: dom.window.Node, getComputedStyle: dom.window.getComputedStyle, IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { CabeceraForm } = await import("../app/(dashboard)/dashboard/producto/programas/CabeceraForm.tsx");
const h = React.createElement;

let desmontar: (() => Promise<void>) | undefined;
afterEach(async () => { await desmontar?.(); desmontar = undefined; });
after(() => dom.window.close());

async function montar(elemento: unknown) {
  const c = document.createElement("div");
  document.body.append(c);
  const raiz = createRoot(c);
  await React.act(async () => raiz.render(elemento as never));
  desmontar = async () => { await React.act(async () => raiz.unmount()); c.remove(); };
  return c;
}

function campoParticipacion(raiz: Element): HTMLInputElement {
  const label = [...raiz.querySelectorAll("label")].find((l) => (l.textContent ?? "").trim().startsWith("Participación B2B %"));
  assert.ok(label, "debe existir el campo 'Participación B2B %'");
  const input = label!.parentElement?.querySelector<HTMLInputElement>("input[type=number]");
  assert.ok(input, "el campo Participación B2B debe ser un <input type=number>");
  return input!;
}

async function cambiar(input: HTMLInputElement, valor: string) {
  await React.act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, valor);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}

async function enviar(raiz: Element) {
  const form = raiz.querySelector("form")!;
  await React.act(async () => {
    form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
  });
}

test("CabeceraForm: cambiar Participación B2B a 60% y guardar envía 0.6 al servidor (render real, no regex)", async () => {
  let enviado: { pctParticipacionB2b: number } | null = null;
  const onSubmit = async (input: { pctParticipacionB2b: number }) => {
    enviado = input;
    return { ok: true as const };
  };
  const c = await montar(
    h(CabeceraForm, {
      initial: { nombre: "PROGRAMA DE PRUEBA 355" },
      proveedores: [],
      destinosFijos: [],
      onSubmit,
      submitLabel: "Guardar",
    }),
  );
  const input = campoParticipacion(c);
  assert.equal(input.value, "50", "el default visible debe ser 50% antes de tocar el campo");
  await cambiar(input, "60");
  assert.equal(input.value, "60", "el input debe reflejar 60 de inmediato (controlado)");
  await enviar(c);
  assert.ok(enviado !== null, "onSubmit debe haberse llamado");
  const capturado = enviado as { pctParticipacionB2b: number };
  assert.equal(capturado.pctParticipacionB2b, 0.6, "debe enviarse como fracción (0.6), no como 60");
});

test("CabeceraForm: reabrir el editor tras guardar 60% muestra 60%, no el 50% por defecto", async () => {
  // Simula el editor volviendo a cargar el programa desde la base DESPUÉS del guardado anterior:
  // `initial.pctParticipacionB2b` llega como la fracción ya persistida (0.6).
  const c = await montar(
    h(CabeceraForm, {
      initial: { nombre: "PROGRAMA DE PRUEBA 355", pctParticipacionB2b: 0.6 },
      proveedores: [],
      destinosFijos: [],
      onSubmit: async () => ({ ok: true as const }),
      submitLabel: "Guardar",
    }),
  );
  const input = campoParticipacion(c);
  assert.equal(input.value, "60", "al reabrir con el valor guardado (0.6), el campo debe mostrar 60, no 50");
});
