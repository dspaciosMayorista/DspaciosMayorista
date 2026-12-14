// Se ejecuta con npm run test:react (loader TSX/esbuild + jsdom), no con test:unit.
// #56-portal-b2b · bandeja del CRM para el asistente del Portal B2B: tomar una conversación sin
// asesor y responder deja el mensaje en el MISMO hilo que lee el aliado (el propio componente
// solo llama las Server Actions; la pertenencia/rol real la decide la RPC — ver
// supabase/scripts/test_358_portal_asistente.sh para la prueba de aislamiento en SQL).
import { test, mock, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document,
  HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, Node: dom.window.Node,
  getComputedStyle: dom.window.getComputedStyle,
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
Element.prototype.getBoundingClientRect = () => ({ width: 300, height: 40, top: 0, left: 0, right: 300, bottom: 40, x: 0, y: 0, toJSON() {} });
Element.prototype.scrollIntoView = () => {};

// "next/navigation" (useRouter) se sustituye desde pruebas/support/reactLoader.mjs, que ya
// tiene registrada la ruta de AsistenteConversacionClient.tsx en su lista de componentes que
// usan `useRouter` (mismo mecanismo que LeadDetalleClient y el resto de clientes del CRM).
const React = await import("react");
const { createRoot } = await import("react-dom/client");
let impls: Record<string, (...a: never[]) => unknown> = {};
const __setImpls = (next: Record<string, (...a: never[]) => unknown>) => { impls = { ...impls, ...next }; };
const via = (n: string) => async (...a: unknown[]) => (impls[n] as unknown as (...x: unknown[]) => unknown)(...a);
mock.module(new URL("../app/(crm)/crm/asistente/actions.ts", import.meta.url).href, {
  namedExports: {
    tomarConversacionAsistente: via("tomarConversacionAsistente"),
    responderConversacionAsistente: via("responderConversacionAsistente"),
    cerrarConversacionAsistente: via("cerrarConversacionAsistente"),
  },
});
const { AsistenteConversacionClient } = await import("../app/(crm)/crm/asistente/[id]/AsistenteConversacionClient.tsx");
const { act, createElement: h } = React;

type Llamada = { fn: string; id: number; cuerpo?: string };
const llamadas: Llamada[] = [];
__setImpls({
  tomarConversacionAsistente: async (id: number) => { llamadas.push({ fn: "tomar", id }); return { ok: true }; },
  responderConversacionAsistente: async (id: number, cuerpo: string) => { llamadas.push({ fn: "responder", id, cuerpo }); return { ok: true }; },
  cerrarConversacionAsistente: async (id: number) => { llamadas.push({ fn: "cerrar", id }); return { ok: true }; },
});

const CONVERSACION = { id: 7, tenant: "mayorista", estado: "con_asesor" as const, asesorId: null, asesorNombre: null, crmLeadId: 3, aliadoNombre: "Aliado de Prueba" };
const MENSAJES = [
  { id: 1, remitente: "cliente" as const, cuerpo: "Quiero hablar con un asesor sobre mi cotización.", creado_en: new Date().toISOString() },
  { id: 2, remitente: "bot" as const, cuerpo: "Listo, dejé tu consulta para un asesor.", creado_en: new Date().toISOString() },
];

let root: ReturnType<typeof createRoot> | undefined;
let container: HTMLDivElement;
const texto = () => document.body.textContent ?? "";
const boton = (t: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(t)) as HTMLButtonElement | undefined;
async function montar(props: Parameters<typeof AsistenteConversacionClient>[0]) {
  llamadas.length = 0;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(h(AsistenteConversacionClient, props)));
}
async function clic(btn: HTMLElement | undefined) {
  assert.ok(btn, "el botón existe");
  await act(async () => btn!.click());
  await act(async () => { await Promise.resolve(); });
}
afterEach(async () => { await act(async () => root?.unmount()); root = undefined; container?.remove(); document.body.innerHTML = ""; });
after(() => dom.window.close());

test("sin asesor asignado: muestra «Tomar conversación» y, al tomarla, llama la action con el id correcto", async () => {
  await montar({ conversacion: CONVERSACION, mensajes: MENSAJES });
  assert.match(texto(), /Quiero hablar con un asesor/, "el hilo muestra el mensaje del cliente");
  assert.match(texto(), /Sin tomar|Responsable: Sin tomar/i);
  await clic(boton("Tomar conversación"));
  assert.deepEqual(llamadas, [{ fn: "tomar", id: 7 }]);
  assert.match(texto(), /Conversación tomada/);
});

test("con asesor ya asignado: NO ofrece «Tomar conversación»", async () => {
  await montar({ conversacion: { ...CONVERSACION, asesorId: "staff-1", asesorNombre: "Asesor Uno" }, mensajes: MENSAJES });
  assert.equal(boton("Tomar conversación"), undefined);
  assert.match(texto(), /Asesor Uno/);
});

test("responder: el texto llega a la MISMA conversación (id) y el aliado la verá en su hilo al reabrirlo", async () => {
  await montar({ conversacion: { ...CONVERSACION, asesorId: "staff-1", asesorNombre: "Asesor Uno" }, mensajes: MENSAJES });
  const area = container.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value")!.set!.call(area, "Ya revisé tu cotización, te confirmo en unos minutos.");
    area.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await clic(boton("Enviar respuesta"));
  assert.deepEqual(llamadas, [{ fn: "responder", id: 7, cuerpo: "Ya revisé tu cotización, te confirmo en unos minutos." }]);
  assert.match(texto(), /verá en este mismo hilo/);
});

test("enlace de aviso al lead del CRM, cuando la conversación quedó enlazada", async () => {
  await montar({ conversacion: CONVERSACION, mensajes: MENSAJES });
  const link = [...document.querySelectorAll("a")].find((a) => a.getAttribute("href") === "/crm/leads/3");
  assert.ok(link, "enlaza al lead #3 del CRM");
});

test("sin asesor asignado: NO ofrece «Cerrar conversación» (cerrar no toma una conversación libre)", async () => {
  await montar({ conversacion: CONVERSACION, mensajes: MENSAJES }); // asesorId: null
  assert.equal(boton("Cerrar conversación"), undefined);
});

test("con asesor asignado: «Cerrar conversación» llama la action con el id correcto", async () => {
  await montar({ conversacion: { ...CONVERSACION, asesorId: "staff-1", asesorNombre: "Asesor Uno" }, mensajes: MENSAJES });
  await clic(boton("Cerrar conversación"));
  assert.deepEqual(llamadas, [{ fn: "cerrar", id: 7 }]);
  assert.match(texto(), /aliado sigue leyendo/, "el mensaje de confirmación aclara que el aliado sigue viendo el hilo");
});

test("conversación cerrada: sin «Tomar», sin formulario de responder, sin «Cerrar» otra vez — solo una nota de solo lectura", async () => {
  await montar({ conversacion: { ...CONVERSACION, estado: "cerrada", asesorId: "staff-1", asesorNombre: "Asesor Uno" }, mensajes: MENSAJES });
  assert.equal(boton("Tomar conversación"), undefined);
  assert.equal(boton("Cerrar conversación"), undefined);
  assert.equal(boton("Enviar respuesta"), undefined);
  assert.equal(container.querySelector("textarea"), null);
  assert.match(texto(), /está cerrada/);
  assert.match(texto(), /Quiero hablar con un asesor/, "el hilo sigue siendo legible para el personal");
});
