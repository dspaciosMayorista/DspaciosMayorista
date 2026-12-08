// Se ejecuta con npm run test:react:resto (loader TSX).
//
// Tercera ronda de /tarifario (B2C) — "para los precios publicados, limita
// la reutilización al MENOR plazo entre el TTL y el vencimiento efectivo de
// las vigencias verificadas. Oculta el precio cuando alcance ese límite,
// incluso si la nueva consulta sigue pendiente. Al volver a una pestaña o al
// recuperar el foco de la ventana, comprueba si sus datos siguen vigentes.
// Evita las recargas periódicas de pestañas que el visitante ya dejó."
//
// El cálculo del INSTANTE EXACTO (`finVigenciaInstante`, cruce de
// medianoche en Bogotá) se prueba con ejecución real y reloj controlado en
// pruebas/fechaNegocio.test.ts (función pura, sin React) — ahí es donde de
// verdad se demuestra que una tarifa con `compra_fin` HOY deja de ser
// vigente exactamente al cruzar la medianoche de Bogotá, nunca antes ni un
// día después. Mezclar un reloj global simulado con jsdom/React (`act`,
// efectos, temporizadores reales) resultó inestable en este entorno — así
// que este archivo prueba el COMPORTAMIENTO observable que depende de ESE
// instante usando directamente el valor que produciría esa función (un
// `vigenteHasta` concreto, cercano a "ahora" en tiempo real), con
// interacción React real:
//   1) Con la respuesta de verificación deliberadamente demorada, el precio
//      de la tarifa que vence se retira AL LLEGAR a su vencimiento efectivo
//      — antes de que esa respuesta resuelva — y la tarifa VIGENTE del
//      mismo catálogo sigue disponible una vez que la respuesta llega (ya
//      sin la vencida).
//   2) Una pestaña que el visitante ya dejó (inactiva) no genera ninguna
//      solicitud periódica mientras su vigencia vence sin que nadie la esté
//      mirando — y volver a ella SÍ comprueba (y refresca) de una vez.
//   3) Mientras una sección está activa queda un listener de foco/
//      visibilidad registrado en la ventana; al dejar de estar activa, se
//      quita — así nunca sigue "escuchando" por una pestaña abandonada.
import { JSDOM } from "jsdom";
import { test, describe, afterEach, after, mock } from "node:test";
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
const { __resetCacheParaPruebas, __establecerTtlParaPruebas } = await import("../lib/tarifario/detalleCliente.ts");

function diferido<T>() {
  let resolver!: (v: T) => void;
  const promesa = new Promise<T>((res) => { resolver = res; });
  return { promesa, resolver };
}

const base = {
  servicio_id: null, servicio_nombre: null, precio_sencilla: null, precio_triple: null, precio_multiple: null, precio_nino: null, precio_nino2: null,
  precio_infante: null, descripcion: null, recargo_individual: null, tipo_tarifa: null, moneda: "COP", categoria: "Estándar", regimen: "PAE",
};
const fecha = (d: number) => new Date(Date.now() + d * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
const IDA = fecha(30), REG = fecha(33);

const FILA_VENCE = {
  ...base, modulo: "bloqueo", paquete_id: 61, paquete_nombre: "Vence hoy", bloqueo_id: 611, bloqueo_label: "BOG-CTG", empaquetado_id: null, salida_id: null,
  hotel_id: 2601, hotel_nombre: "Hotel Vence Hoy", destino_id: 7, destino_nombre: "CARTAGENA", fecha_ida: IDA, fecha_regreso: REG, noches: 3,
  precio_doble: 800000, desde_adulto: 800000, desde_general: 800000,
};
const FILA_VIGENTE = {
  ...base, modulo: "bloqueo", paquete_id: 62, paquete_nombre: "Sigue vigente", bloqueo_id: 622, bloqueo_label: "BOG-CTG", empaquetado_id: null, salida_id: null,
  hotel_id: 2602, hotel_nombre: "Hotel Sigue Vigente", destino_id: 7, destino_nombre: "CARTAGENA", fecha_ida: IDA, fecha_regreso: REG, noches: 3,
  precio_doble: 900000, desde_adulto: 900000, desde_general: 900000,
};

function moduloVacio(filasVisibles: unknown[] = [], vigenteHasta: number | null = null) {
  return {
    filasVisibles, filasAddon: [],
    cuposPorBloqueo: { 611: 5, 622: 5 }, origenPorBloqueo: {}, origenPorSalida: {},
    fotosPorHotel: {}, galeriaPorHotel: {}, fotosPorServicio: {},
    infoPorHotel: {}, capPorHotel: {}, planesInfo: {},
    ventanaPorPaquete: {}, descripcionPorPaquete: {},
    prioridadesRecomendados: {}, condicionPorOferta: {}, politicaPorOferta: {},
    restriccionPorPaquete: {}, vigenteHasta,
  };
}
const ok = (filas: unknown[], vigenteHasta: number | null = null) => ({ ok: true as const, datos: moduloVacio(filas, vigenteHasta), textosCategoria: {} });

let root: ReturnType<typeof createRoot> | null = null;
let cont: HTMLElement | null = null;
let llamadas: { fn: string; arg?: unknown }[] = [];

afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  cont?.remove(); root = null; cont = null;
  llamadas = [];
  delete (globalThis as { __cargaDiferidaFake?: unknown }).__cargaDiferidaFake;
  __establecerTtlParaPruebas(null);
  __resetCacheParaPruebas();
  mock.restoreAll();
});
after(() => dom.window.close());

async function montar(extra: Record<string, unknown> = {}) {
  cont = document.createElement("div");
  document.body.appendChild(cont);
  root = createRoot(cont);
  await act(async () => {
    root!.render(h(CartProvider, null, h(TarifarioPublic, {
      paquetesDiferidos: true, programas: [], dinamicos: [], puedeReservar: false, ...extra,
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
async function esperar(ms: number) {
  await act(async () => { await new Promise((r) => setTimeout(r, ms)); });
}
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

// TTL deliberadamente MUY largo: en toda esta prueba lo que acota la
// reutilización es `vigenteHasta` (el vencimiento efectivo), nunca el TTL
// plano — así una falla al combinar "el MENOR de los dos" (ej. si el código
// solo mirara el TTL) haría fallar la prueba en vez de pasar por casualidad.
const TTL_LARGO = 10 * 60_000;

// ⚠️ Cuarta ronda — superada A PROPÓSITO (nunca borrada: sigue probando algo
// real, solo que la ASERCIÓN de "todo el módulo a 'cargando'" era la
// ronda 3; ahora, con vigencia POR FILA/OFERTA (vigente_hasta en cada
// `FilaResumen`, ver lib/tarifario/vigencia.ts/filtrosPostCarga.ts) y
// `useCargaDiferida` en modo "mantén lo último bueno mientras se revalida",
// una tarifa vigente del MISMO módulo YA NO se oculta mientras la vencida se
// reverifica — ver pruebas/tarifarioRetiroPorOfertaRonda4.react.ts para la
// cobertura completa y nueva de ese comportamiento (reloj controlado
// cruzando medianoche de Bogotá, respuesta demorada, salida dinámica).
describe("1) El precio se retira al llegar a su vencimiento efectivo, ANTES de que responda la verificación demorada; la tarifa vigente del mismo catálogo sigue disponible (nunca se oculta, ni siquiera mientras se reverifica)", () => {
  test("oculta la tarifa vencida de inmediato (sin esperar la respuesta lenta); la vigente del mismo módulo sigue visible todo el tiempo, antes y durante la espera", async () => {
    __establecerTtlParaPruebas(TTL_LARGO);
    // Margen amplio (1500ms) para que la primera verificación (justo al
    // montar) nunca compita con el propio overhead de React/jsdom — el
    // vencimiento real se cruza más abajo, con una espera deliberadamente
    // mayor (1800ms). Cuarta ronda: el tope vive EN LA FILA (`vigente_hasta`,
    // lo que de verdad retira SOLO esa oferta) — se mantiene también como
    // agregado del módulo (mismo valor, igual que en el servidor real) para
    // que el reintento en segundo plano de `useCargaDiferida` se dispare en
    // sincronía.
    const vigenteHasta = Date.now() + 1500;
    const filaVence = { ...FILA_VENCE, vigente_hasta: vigenteHasta };
    const dVerificacion = diferido<unknown>();
    let intento = 0;
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => {
        llamadas.push({ fn: "modulo", arg: m });
        if (m !== "paquetes") return ok([]);
        intento += 1;
        if (intento === 1) return ok([filaVence, FILA_VIGENTE], vigenteHasta);
        return dVerificacion.promesa; // segunda consulta (tras vencer): deliberadamente demorada
      },
    };

    const c = await montar();
    await resolverMicrotareas();
    await elegirDestino(c, "CARTAGENA");
    assert.match(texto(c), /Hotel Vence Hoy/, "antes de vencer, la tarifa que va a vencer todavía se ve");
    assert.match(texto(c), /Hotel Sigue Vigente/);
    assert.equal(llamadas.length, 1, "todavía no debió dispararse ninguna verificación nueva");

    // Cruza el vencimiento efectivo (1500ms) con margen de sobra (1800ms).
    await esperar(1800);
    await resolverMicrotareas();

    assert.equal(llamadas.length, 2, "al vencer debió disparar una verificación nueva, por su cuenta");
    assert.doesNotMatch(texto(c), /Hotel Vence Hoy/, "el precio vencido debe retirarse DE INMEDIATO, sin esperar la respuesta (que sigue sin resolver)");
    assert.match(texto(c), /Hotel Sigue Vigente/, "cuarta ronda: la oferta vigente del MISMO módulo NUNCA se oculta mientras se reverifica — solo la vencida se retira");

    // Responde, al fin, la verificación demorada — ya sin la tarifa vencida
    // (igual que haría el servidor real al re-chequear `compra_fin`).
    await act(async () => { dVerificacion.resolver(ok([FILA_VIGENTE])); await Promise.resolve(); });
    await resolverMicrotareas();

    assert.match(texto(c), /Hotel Sigue Vigente/, "la tarifa vigente del mismo catálogo debe seguir disponible");
    assert.doesNotMatch(texto(c), /Hotel Vence Hoy/, "la tarifa vencida nunca debe reaparecer");
  });
});

describe("2) Pestaña que el visitante ya dejó — sin recargas periódicas; volver a ella SÍ comprueba vigencia", () => {
  test("mientras Paquetes queda inactiva (el visitante está en Receptivos), vencer su vigencia no dispara ninguna solicitud nueva; volver a Paquetes sí la dispara", async () => {
    __establecerTtlParaPruebas(TTL_LARGO);
    const vigenteHasta = Date.now() + 300;
    let intentoPaquetes = 0;
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => {
        llamadas.push({ fn: "modulo", arg: m });
        if (m === "servicios") return ok([]);
        intentoPaquetes += 1;
        return ok([FILA_VIGENTE], intentoPaquetes === 1 ? vigenteHasta : null);
      },
    };
    const c = await montar();
    await resolverMicrotareas();
    assert.equal(llamadas.filter((l) => l.arg === "paquetes").length, 1, "Paquetes se pidió al montar");

    // El visitante deja Paquetes y abre Receptivos — Paquetes queda inactiva
    // (esto, por sí solo, cancela el temporizador local que había quedado
    // programado para dentro de 300ms).
    await clic(boton(c, /^Receptivos$/));
    await resolverMicrotareas();

    // Se espera MÁS que el vencimiento de Paquetes (300ms) mientras sigue
    // inactiva — si el temporizador NO se hubiera cancelado, dispararía acá.
    await esperar(450);
    await resolverMicrotareas();
    assert.equal(
      llamadas.filter((l) => l.arg === "paquetes").length, 1,
      "una pestaña que el visitante ya dejó NO debe generar ninguna solicitud periódica, aunque su vigencia haya vencido"
    );

    // Vuelve a Paquetes: AHORA sí debe comprobar (y refrescar, porque ya venció).
    await clic(boton(c, /^Paquetes$/));
    await resolverMicrotareas();
    assert.equal(
      llamadas.filter((l) => l.arg === "paquetes").length, 2,
      "al volver a la pestaña, si sus datos ya no están vigentes, debe comprobar de una vez"
    );
  });
});

describe("3) Listener de foco/visibilidad — solo mientras la sección está activa", () => {
  test("se registra un listener de foco/visibilidad mientras Paquetes está activa; se retira en cuanto deja de estarlo", async () => {
    const addWin = mock.method(dom.window, "addEventListener");
    const remWin = mock.method(dom.window, "removeEventListener");
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => { llamadas.push({ fn: "modulo", arg: m }); return ok(m === "paquetes" ? [FILA_VIGENTE] : []); },
    };
    const c = await montar();
    await resolverMicrotareas();

    const tiposRegistrados = () => addWin.mock.calls.map((call) => call.arguments[0]);
    assert.ok(tiposRegistrados().includes("focus"), "mientras Paquetes está activa debe registrar un listener de 'focus'");

    // El visitante deja Paquetes (abre Receptivos) — debe RETIRAR ese listener.
    await clic(boton(c, /^Receptivos$/));
    await resolverMicrotareas();
    const tiposRetirados = () => remWin.mock.calls.map((call) => call.arguments[0]);
    assert.ok(tiposRetirados().includes("focus"), "al dejar de estar activa debe retirar su listener de 'focus' — nunca seguir escuchando por una pestaña abandonada");
  });
});
