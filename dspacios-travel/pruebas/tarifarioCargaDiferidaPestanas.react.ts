// Se ejecuta con npm run test:react (loader TSX), no con test:unit.
//
// Primera pantalla /tarifario (B2C) — carga por pestaña. Prueba de
// INTERACCIÓN REACT (renderizado real, eventos DOM reales, montando
// TarifarioPublic de producción tal cual) para el pedido:
//   "acelerar la primera pantalla de /tarifario: Vista Booking → Paquetes
//    debe mostrar el buscador y las primeras tarjetas sin esperar Porción
//    terrestre/Receptivos/Programas/Dinámicos."
//
// Se controla el momento exacto en que las Server Actions diferidas
// resuelven (promesas "diferidas" propias, nunca temporizadores fijos) para
// demostrar, con eventos reales:
//   1) Paquetes (módulo "bloqueo") llega como prop normal y se pinta de
//      inmediato — nunca se llama ninguna carga diferida mientras el
//      visitante se queda en esa pestaña.
//   2) Abrir "Porción terrestre" (sub-pestaña de Vista Booking) dispara
//      obtenerModuloTarifarioDiferido("porcion_terrestre") UNA sola vez;
//      mientras está en vuelo se ve "Cargando…" (nunca "no hay resultados",
//      que sería afirmar algo falso); al resolver se ve el hotel real.
//   3) Volver a abrir la misma sub-pestaña NO vuelve a llamar la Server
//      Action (caché de la visita, `conCacheValor`).
//   4) "Programas" (pestaña de nivel superior): un fallo técnico se ve con
//      mensaje + botón "Reintentar"; al reintentar se vuelve a llamar la
//      Server Action (segunda llamada) y, si esta vez resuelve bien, se ve
//      el contenido real.
//   5) Enlace directo a "Dinámicos" (?vista=dinamicos): la Server Action se
//      llama YA, en el montaje inicial, sin esperar ningún clic.
import { JSDOM } from "jsdom";
import { test, describe, afterEach, after } from "node:test";
import assert from "node:assert/strict";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, Node: dom.window.Node,
  getComputedStyle: dom.window.getComputedStyle, requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id), ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  IS_REACT_ACT_ENVIRONMENT: true, FormData: dom.window.FormData,
});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });
Element.prototype.getBoundingClientRect = () => ({ width: 300, height: 40, top: 0, left: 0, right: 300, bottom: 40, x: 0, y: 0, toJSON() {} });
Element.prototype.scrollIntoView = () => {};

const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { act, createElement: h } = React;
const { TarifarioPublic } = await import("../app/tarifario/TarifarioPublic.tsx");
const { CartProvider } = await import("../lib/cart/CartContext.tsx");
const { __resetCacheParaPruebas } = await import("../lib/tarifario/detalleCliente.ts");

function diferido<T>() {
  let resolver!: (v: T) => void;
  let rechazar!: (e: unknown) => void;
  const promesa = new Promise<T>((res, rej) => { resolver = res; rechazar = rej; });
  return { promesa, resolver, rechazar };
}

const base = {
  servicio_id: null, servicio_nombre: null, precio_sencilla: null, precio_triple: null, precio_multiple: null, precio_nino: null, precio_nino2: null,
  precio_infante: null, descripcion: null, recargo_individual: null, tipo_tarifa: null, moneda: "COP", categoria: "Estándar", regimen: "PAE",
};
const fecha = (d: number) => new Date(Date.now() + d * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
const IDA = fecha(30), REG = fecha(33);

const FILA_BLOQUEO = {
  ...base, modulo: "bloqueo", paquete_id: 11, paquete_nombre: "Bloqueo control", bloqueo_id: 111, bloqueo_label: "BOG-CTG", empaquetado_id: null, salida_id: null,
  hotel_id: 2111, hotel_nombre: "Hotel Paquetes Inicial", destino_id: 7, destino_nombre: "CARTAGENA", fecha_ida: IDA, fecha_regreso: REG, noches: 3,
  precio_doble: 800000, desde_adulto: 800000, desde_general: 800000,
};
// Destino DISTINTO del de Paquetes (CARTAGENA) a propósito: que aparezca en
// el buscador de Porción terrestre solo puede venir del módulo diferido
// (nunca del fixture de Paquetes, que ya trae CARTAGENA).
const FILA_PORCION = {
  ...base, modulo: "porcion_terrestre", paquete_id: 22, paquete_nombre: "Porción Santa Marta", bloqueo_id: null, bloqueo_label: null, empaquetado_id: null, salida_id: null,
  hotel_id: 2222, hotel_nombre: "Hotel Porcion Diferido", destino_id: 9, destino_nombre: "SANTA MARTA", fecha_ida: null, fecha_regreso: null, noches: 3,
  precio_doble: 500000, desde_adulto: 500000, desde_general: 500000,
};

function moduloVacio(filasVisibles: unknown[] = [], filasAddon: unknown[] = []) {
  return {
    filasVisibles, filasAddon,
    cuposPorBloqueo: {}, origenPorBloqueo: {}, origenPorSalida: {},
    fotosPorHotel: {}, galeriaPorHotel: {}, fotosPorServicio: {},
    infoPorHotel: {}, capPorHotel: {}, planesInfo: {},
    ventanaPorPaquete: {}, descripcionPorPaquete: {},
    prioridadesRecomendados: {}, condicionPorOferta: {}, politicaPorOferta: {},
    restriccionPorPaquete: {},
  };
}

let root: ReturnType<typeof createRoot> | null = null;
let cont: HTMLElement | null = null;
let llamadas: { fn: string; arg?: unknown }[] = [];

afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  cont?.remove(); root = null; cont = null;
  llamadas = [];
  delete (globalThis as { __cargaDiferidaFake?: unknown }).__cargaDiferidaFake;
  __resetCacheParaPruebas();
});
after(() => dom.window.close());

async function montar(extra: Record<string, unknown> = {}) {
  cont = document.createElement("div");
  document.body.appendChild(cont);
  root = createRoot(cont);
  await act(async () => {
    root!.render(h(CartProvider, null, h(TarifarioPublic, {
      filas: [FILA_BLOQUEO], programas: [], dinamicos: [], puedeReservar: false,
      cuposPorBloqueo: { 111: 5 }, origenPorBloqueo: { 111: "BOG" }, ...extra,
    } as never)));
  });
  return cont!;
}

const texto = (c: HTMLElement) => (c.textContent ?? "").replace(/\s+/g, " ");
const clic = async (el: Element) => { await act(async () => { el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); }); };
const boton = (c: HTMLElement, re: RegExp) => {
  const b = [...c.querySelectorAll("button")].find((x) => re.test((x.textContent ?? "").trim()));
  assert.ok(b, `no se encontró un botón que coincida con ${re}`);
  return b as HTMLButtonElement;
};
async function resolverMicrotareas(n = 5) {
  for (let i = 0; i < n; i++) await act(async () => { await Promise.resolve(); });
}
// Mismo patrón que pruebas/dinamicoEnPaquetes.react.ts: en el estado global
// inicial de Vista Booking (sin recomendados configurados) la grilla
// "resto" solo se muestra tras elegir un destino — eso prueba la pestaña
// Paquetes en sí (candidatos del motor), nunca la carga diferida de esta
// ronda, así que se reutiliza EXACTAMENTE ese paso previo.
async function elegirDestino(c: HTMLElement, etiqueta: string) {
  const sel = [...c.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.textContent === etiqueta)) as HTMLSelectElement | undefined;
  assert.ok(sel, `no hay un selector con la opción ${etiqueta}`);
  await act(async () => {
    const valor = [...sel!.options].find((o) => o.textContent === etiqueta)!.value;
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value")!.set!.call(sel, valor);
    sel!.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
}
// El "Destino" de Porción terrestre (BuscadorBooking) es un combobox tipo
// popup (no un <select> nativo) — las opciones viven en un popup que solo
// existe en el DOM una vez abierto (mismo patrón que
// pruebas/buscadorBookingPendienteInteraccion.react.ts).
async function opcionesPopupDestino(c: HTMLElement): Promise<string[]> {
  const trigger = c.querySelector('button[role="combobox"]');
  assert.ok(trigger, "no se encontró el trigger de Destino de Porción terrestre");
  await act(async () => {
    trigger!.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
  });
  const listaId = trigger!.getAttribute("aria-controls");
  assert.ok(listaId, "el trigger de Destino no expone aria-controls con el popup abierto");
  const lista = document.getElementById(listaId!);
  assert.ok(lista, `no se encontró el popup de Destino abierto (id="${listaId}")`);
  return [...lista!.querySelectorAll('[role="option"]')].map((o) => o.textContent ?? "");
}

describe("TarifarioPublic — primera pantalla B2C: Paquetes no espera a las demás pestañas", () => {
  test("Paquetes se pinta de inmediato; ninguna carga diferida se invoca mientras el visitante no abre otra pestaña", async () => {
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => { llamadas.push({ fn: "modulo", arg: m }); throw new Error("no debería llamarse"); },
      obtenerProgramasDiferido: async () => { llamadas.push({ fn: "programas" }); throw new Error("no debería llamarse"); },
      obtenerDinamicosDiferido: async () => { llamadas.push({ fn: "dinamicos" }); throw new Error("no debería llamarse"); },
    };
    const c = await montar({ hayProgramas: true, hayDinamicos: true });
    assert.match(texto(c), /Buscar hotel/i, "el buscador general debe estar visible de inmediato");
    // La tarjeta en sí (motor de recomendados/resto) exige elegir destino en
    // el estado global inicial — mismo paso que ya usa
    // pruebas/dinamicoEnPaquetes.react.ts; lo relevante de ESTA prueba es que
    // llega sin esperar ninguna carga diferida.
    await elegirDestino(c, "CARTAGENA");
    assert.match(texto(c), /Hotel Paquetes Inicial/, "la tarjeta de Paquetes debe quedar disponible sin pasar por ninguna carga diferida");
    assert.deepEqual(llamadas, [], "ninguna carga diferida debe dispararse sin que el visitante abra esa pestaña");
  });
});

describe("Porción terrestre (sub-pestaña de Vista Booking) — carga diferida, caché de la visita", () => {
  test("abrir la pestaña dispara la Server Action UNA vez; muestra 'Cargando…' mientras está en vuelo; vuelve a abrirla no repite la llamada", async () => {
    const dModulo = diferido<{ ok: true; datos: unknown }>();
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => { llamadas.push({ fn: "modulo", arg: m }); return dModulo.promesa; },
    };
    const c = await montar();
    await clic(boton(c, /^Porción terrestre$/));
    assert.deepEqual(llamadas, [{ fn: "modulo", arg: "porcion_terrestre" }], "debe pedir el módulo porcion_terrestre exactamente una vez al abrir la pestaña");
    assert.match(texto(c), /Cargando tarifas de porción terrestre/, "mientras está en vuelo debe decir 'Cargando…', nunca 'no hay resultados'");
    assert.doesNotMatch(texto(c), /No hay resultados/);

    await act(async () => { dModulo.resolver({ ok: true, datos: moduloVacio([FILA_PORCION]) }); await Promise.resolve(); });
    await resolverMicrotareas();
    assert.doesNotMatch(texto(c), /Cargando tarifas de porción terrestre/, "al resolver debe dejar de mostrar el isotipo de carga");
    // La grilla "resto" en el estado global inicial exige una búsqueda real
    // (sin destino propio en Porción terrestre, ver VistaBooking.tsx) — lo
    // que SÍ prueba que el módulo diferido llegó es que su destino ya figura
    // en el buscador (derivado de los `filas` MERGED, no solo de las de
    // Paquetes).
    assert.ok((await opcionesPopupDestino(c)).includes("SANTA MARTA"), "el destino del módulo diferido debe aparecer en el buscador una vez resuelto");

    // Ir a Paquetes y volver a Porción terrestre: NO debe repetir la llamada (caché de la visita).
    await clic(boton(c, /^Paquetes$/));
    await clic(boton(c, /^Porción terrestre$/));
    assert.equal(llamadas.length, 1, "reabrir la misma pestaña debe reutilizar el caché, no volver a llamar la Server Action");
    assert.doesNotMatch(texto(c), /Cargando tarifas de porción terrestre/, "reabrir no debe volver a mostrar el isotipo de carga");
  });
});

describe("Receptivos (sub-pestaña de Vista Booking) — carga diferida independiente de Paquetes", () => {
  test("Paquetes sigue intacta mientras Receptivos está pendiente; al resolver muestra la vitrina", async () => {
    const dServicios = diferido<{ ok: true; datos: unknown }>();
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => { llamadas.push({ fn: "modulo", arg: m }); return dServicios.promesa; },
    };
    const c = await montar();
    await elegirDestino(c, "CARTAGENA");
    assert.match(texto(c), /Hotel Paquetes Inicial/, "Paquetes ya estaba pintada antes de tocar Receptivos");

    await clic(boton(c, /^Receptivos$/));
    assert.deepEqual(llamadas, [{ fn: "modulo", arg: "servicios" }], "Receptivos pide el módulo 'servicios' exactamente una vez");
    assert.match(texto(c), /Cargando receptivos/, "mientras está en vuelo debe decir 'Cargando…', nunca 'No hay receptivos publicados'");
    assert.doesNotMatch(texto(c), /No hay receptivos publicados/);

    // Paquetes no se vio afectado por la carga pendiente de Receptivos: al volver, su tarjeta sigue ahí, intacta.
    await clic(boton(c, /^Paquetes$/));
    assert.match(texto(c), /Hotel Paquetes Inicial/, "Paquetes sigue disponible mientras Receptivos todavía está pendiente");

    await clic(boton(c, /^Receptivos$/));
    const SERVICIO = { modulo: "servicios", paquete_id: 33, paquete_nombre: null, bloqueo_id: null, bloqueo_label: null, empaquetado_id: null, salida_id: null, hotel_id: null, hotel_nombre: null, servicio_id: 900, servicio_nombre: "Tour a las Islas", destino_id: 9, destino_nombre: "SANTA MARTA", categoria: null, regimen: null, fecha_ida: null, fecha_regreso: null, noches: null, moneda: "COP", precio_sencilla: null, precio_doble: null, precio_triple: null, precio_multiple: null, precio_nino: null, precio_nino2: null, precio_infante: null, desde_adulto: null, desde_general: 150000, descripcion: null, recargo_individual: null, tipo_tarifa: null };
    await act(async () => { dServicios.resolver({ ok: true, datos: moduloVacio([SERVICIO]) }); await Promise.resolve(); });
    await resolverMicrotareas();
    assert.match(texto(c), /Tour a las Islas/, "al resolver debe mostrarse la vitrina real de receptivos");
    assert.equal(llamadas.length, 1, "sigue sin repetir la Server Action tras el primer éxito");
  });
});

describe("Programas (pestaña de nivel superior) — error con reintentar", () => {
  test("un fallo técnico se ve con mensaje + botón Reintentar; reintentar vuelve a llamar la Server Action", async () => {
    const dPrograma1 = diferido<unknown>();
    const dPrograma2 = diferido<unknown>();
    let intentoActual = 0;
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerProgramasDiferido: async () => {
        intentoActual += 1;
        llamadas.push({ fn: "programas" });
        return intentoActual === 1 ? dPrograma1.promesa : dPrograma2.promesa;
      },
    };
    const c = await montar({ hayProgramas: true });
    await clic(boton(c, /^Programas$/));
    assert.equal(llamadas.length, 1);
    assert.match(texto(c), /Cargando programas/);

    await act(async () => { dPrograma1.resolver({ ok: false, error: "No fue posible cargar los programas en este momento." }); await Promise.resolve(); });
    await resolverMicrotareas();
    assert.match(texto(c), /No fue posible cargar los programas/, "un fallo técnico debe mostrarse con su mensaje, nunca como catálogo vacío");

    await clic(boton(c, /^Reintentar$/));
    assert.equal(llamadas.length, 2, "Reintentar debe volver a invocar la Server Action");

    await act(async () => { dPrograma2.resolver({ ok: true, programas: [] }); await Promise.resolve(); });
    await resolverMicrotareas();
    assert.match(texto(c), /No hay programas publicados/, "tras un reintento exitoso con catálogo vacío, el mensaje debe ser el de catálogo vacío, no el de error");
  });
});

describe("Enlace directo a Dinámicos (?vista=dinamicos) — carga diferida desde el montaje inicial", () => {
  test("la Server Action de Dinámicos se llama YA, sin esperar ningún clic", async () => {
    const dDin = diferido<unknown>();
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerDinamicosDiferido: async () => { llamadas.push({ fn: "dinamicos" }); return dDin.promesa; },
    };
    await montar({ hayDinamicos: true, vistaInicial: "dinamicos" });
    assert.deepEqual(llamadas, [{ fn: "dinamicos" }], "el enlace directo debe disparar la carga de Dinámicos sin esperar un clic");
  });
});
