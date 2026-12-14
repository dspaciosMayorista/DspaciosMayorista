// Se ejecuta con npm run test:react (loader TSX/esbuild + jsdom), no con test:unit.
// #56-portal-b2b · widget «¿Necesitas ayuda?» del Portal B2B: dos recorridos desde la interfaz
// (encontrar una cotización propia; consultar un soporte y terminar pidiendo un asesor) y que,
// una vez el hilo pasa a un asesor, reabrir el widget muestra su respuesta sin que el bot vuelva
// a contestar encima.
import { test, mock, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document,
  HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, Node: dom.window.Node,
  getComputedStyle: dom.window.getComputedStyle, FormData: dom.window.FormData,
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
Element.prototype.getBoundingClientRect = () => ({ width: 300, height: 40, top: 0, left: 0, right: 300, bottom: 40, x: 0, y: 0, toJSON() {} });
Element.prototype.scrollIntoView = () => {};
Element.prototype.scrollTo = () => {};

const React = await import("react");
const { createRoot } = await import("react-dom/client");
let impls: Record<string, (...a: never[]) => unknown> = {};
const __setImpls = (next: Record<string, (...a: never[]) => unknown>) => { impls = { ...impls, ...next }; };
const via = (n: string) => async (...a: unknown[]) => (impls[n] as unknown as (...x: unknown[]) => unknown)(...a);
mock.module(new URL("../components/portal/asistente/acciones.ts", import.meta.url).href, {
  namedExports: {
    enviarMensajeAsistente: via("enviarMensajeAsistente"),
    obtenerConversacionAsistente: via("obtenerConversacionAsistente"),
    obtenerFaqAsistente: via("obtenerFaqAsistente"),
  },
});
const { AsistenteAyuda } = await import("../components/portal/asistente/AsistenteAyuda.tsx");
const { act, createElement: h } = React;

type Mensaje = { id: number; remitente: "cliente" | "bot" | "asesor"; cuerpo: string; creadoEn: string };
let hilo: { estado: "bot" | "con_asesor" | "cerrada"; mensajes: Mensaje[] };
let siguienteId = 1;

function reiniciarServidor() {
  hilo = { estado: "bot", mensajes: [] };
  siguienteId = 1;
}

__setImpls({
  obtenerFaqAsistente: async () => [{ id: 1, pregunta: "¿Cómo pago en cuotas?" }],
  obtenerConversacionAsistente: async () => ({ ok: true, estado: hilo.estado, mensajes: hilo.mensajes }),
  enviarMensajeAsistente: async (texto: string) => {
    if (hilo.estado === "cerrada") {
      // Mismo efecto que `portal_asistente_abrir()` sobre una conversación cerrada: la próxima
      // consulta nace en un hilo NUEVO, atendido por el asistente (estado "bot").
      hilo = { estado: "bot", mensajes: [] };
    }
    hilo.mensajes.push({ id: siguienteId++, remitente: "cliente", cuerpo: texto, creadoEn: new Date().toISOString() });
    if (hilo.estado === "con_asesor") return { ok: true, mensaje: null }; // seguimiento: queda en el hilo, sin respuesta automática
    let mensaje: { texto: string; intencion: string; fuente: string | null };
    if (/cotizacion/i.test(texto)) mensaje = { texto: 'Tu cotización COT-42 está "abierta" (Cartagena).', intencion: "cotizaciones", fuente: "cotizacion:42" };
    else if (/soporte/i.test(texto)) mensaje = { texto: "No tienes soportes de pago vigentes por ahora.", intencion: "soportes", fuente: null };
    else if (/asesor/i.test(texto)) { hilo.estado = "con_asesor"; mensaje = { texto: "Listo, dejé tu consulta para un asesor. Puede que no haya nadie disponible en este instante.", intencion: "asesor", fuente: null }; }
    else mensaje = { texto: "No tengo una respuesta verificada para eso.", intencion: "desconocida", fuente: null };
    hilo.mensajes.push({ id: siguienteId++, remitente: "bot", cuerpo: mensaje.texto, creadoEn: new Date().toISOString() });
    return { ok: true, mensaje };
  },
});

let root: ReturnType<typeof createRoot> | undefined;
let container: HTMLDivElement;
const texto = () => document.body.textContent ?? "";
const boton = (t: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(t)) as HTMLButtonElement | undefined;
async function montar() {
  reiniciarServidor();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(h(AsistenteAyuda, {})));
}
async function clic(btn: HTMLElement | undefined) {
  assert.ok(btn, "el botón existe");
  await act(async () => btn!.click());
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}
async function abrir() { await clic(boton("¿Necesitas ayuda?")); }
afterEach(async () => { await act(async () => root?.unmount()); root = undefined; container?.remove(); document.body.innerHTML = ""; });
after(() => dom.window.close());

test("recorrido 1: abrir el widget y encontrar una cotización propia por el acceso rápido", async () => {
  await montar();
  await abrir();
  assert.match(texto(), /Escribe tu pregunta o usa un acceso rápido/);
  await clic(boton("Mis cotizaciones"));
  assert.match(texto(), /COT-42/, "el aliado ve su propia cotización");
  assert.match(texto(), /Asistente/, "la respuesta queda etiquetada como del asistente");
});

test("recorrido 2: consultar un soporte, pedir un asesor, y que el seguimiento quede en el MISMO hilo sin que el bot vuelva a contestar", async () => {
  await montar();
  await abrir();
  await clic(boton("Mis soportes"));
  assert.match(texto(), /No tienes soportes de pago vigentes/);

  await clic(boton("Hablar con un asesor"));
  assert.match(texto(), /dejé tu consulta para un asesor/, "aviso honesto: puede no haber nadie disponible ahora");
  assert.match(texto(), /Tu conversación está con un asesor/, "el panel avisa que ya está con un asesor");
  assert.equal(boton("Hablar con un asesor"), undefined, "los accesos rápidos se ocultan una vez escalado");

  // Mensaje de seguimiento DESPUÉS de escalar: queda en el hilo, pero el bot no contesta otra vez.
  const mensajesAntes = hilo.mensajes.length;
  const campo = container.querySelector<HTMLInputElement>('input[placeholder="Escribe tu pregunta…"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(campo, "¿Cuánto se demora la respuesta?");
    campo.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  const form = container.querySelector("form")!;
  await act(async () => { form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })); });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  assert.equal(hilo.mensajes.length, mensajesAntes + 1, "el seguimiento se agregó UNA sola vez: ningún mensaje de bot de más");
  assert.equal(hilo.mensajes.at(-1)!.remitente, "cliente");

  // Reabrir el MISMO hilo (cerrar y volver a abrir el widget) muestra la respuesta que dejó el asesor mientras tanto.
  hilo.mensajes.push({ id: siguienteId++, remitente: "asesor", cuerpo: "Hola, ya reviso tu caso y te confirmo en unos minutos.", creadoEn: new Date().toISOString() });
  await clic(boton("¿Necesitas ayuda?")); // cierra
  await abrir(); // reabre: vuelve a pedir la conversación al servidor
  assert.match(texto(), /ya reviso tu caso/, "al reabrir el mismo hilo se ve la respuesta del asesor");
  assert.match(texto(), /Tu asesor/, "etiquetada como del asesor, no del bot");
});

test("una respuesta automática que llega NULA (tardía, el hilo ya pasó a asesor) no agrega ninguna burbuja de bot", async () => {
  await montar();
  await abrir();
  hilo.estado = "con_asesor"; // ya escalado antes de este mensaje, como en una carrera real
  await clic(boton("Mis cotizaciones")); // el server (real) devolvería { ok: true, mensaje: null }
  const bots = hilo.mensajes.filter((m) => m.remitente === "bot");
  assert.equal(bots.length, 0, "ningún mensaje de bot: la respuesta tardía nunca se guarda ni se muestra");
  assert.match(texto(), /Tu conversación está con un asesor/);
});

test("conversación cerrada desde el CRM: el aliado sigue leyendo la respuesta anterior; su siguiente consulta abre un hilo NUEVO con el asistente", async () => {
  await montar();
  // Simula que esta conversación ya pasó por el asesor y el CRM la cerró.
  hilo = {
    estado: "cerrada",
    mensajes: [
      { id: 1, remitente: "cliente", cuerpo: "Quiero hablar con un asesor.", creadoEn: new Date().toISOString() },
      { id: 2, remitente: "asesor", cuerpo: "Ya quedó resuelto tu caso, cualquier otra cosa me escribes.", creadoEn: new Date().toISOString() },
    ],
  };
  await abrir();
  assert.match(texto(), /Ya quedó resuelto tu caso/, "el aliado sigue leyendo la respuesta anterior del asesor");
  assert.match(texto(), /Esta conversación se cerró/, "aviso de que está cerrada");
  assert.ok(boton("Mis cotizaciones"), "los accesos rápidos vuelven a estar disponibles (como en un hilo nuevo)");

  await clic(boton("Mis cotizaciones"));
  assert.match(texto(), /COT-42/, "la nueva consulta se responde con normalidad");
  assert.doesNotMatch(texto(), /Ya quedó resuelto tu caso/, "el hilo nuevo ya no muestra los mensajes de la conversación cerrada");
  assert.doesNotMatch(texto(), /Esta conversación se cerró/, "el aviso de cerrada desaparece: este hilo es nuevo y está activo");
});
