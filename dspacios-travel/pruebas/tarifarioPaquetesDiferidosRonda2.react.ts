// Se ejecuta con npm run test:react:resto (loader TSX).
//
// Segunda ronda de /tarifario (B2C) — Paquetes TAMBIÉN es carga diferida,
// pedida de inmediato al montar (`paquetesDiferidos`, ver TarifarioPublic.tsx
// y app/tarifario/page.tsx). Cubre, con interacción React real, los 5
// escenarios pedidos explícitamente para esta ronda:
//   1) Entrada real con una consulta inicial DEMORADA: encabezado y buscador
//      visibles de inmediato; los filtros de Categoría/Alimentación quedan
//      deshabilitados ("Cargando…") hasta que la consulta resuelve.
//   2) Los módulos pedidos a Supabase: cubierto con ejecución real en
//      pruebas/tarifarioResumen.test.ts (filtro .in("modulo",...) en la
//      consulta) y pruebas/cargaDiferidaActionsWiring.test.ts (el mapeo
//      "paquetes" -> ["bloqueo","dinamico"]) — acá se verifica, con la
//      interacción real, que el CLIENTE pide el GRUPO correcto para cada
//      pestaña (nunca el nombre crudo de columna).
//   3) Un catálogo con SOLO Receptivos: Porción terrestre y Receptivos
//      siguen siendo alcanzables aunque Paquetes resuelva vacío.
//   4) Una salida dinámica DENTRO de Paquetes: el grupo "paquetes" trae
//      bloqueo+dinamico juntos — la salida dinámica aparece en la pestaña
//      Paquetes de Vista Booking sin tocar la pestaña superior "Dinámicos".
//   5) Una vigencia que vence con la pestaña abierta: TTL corto + el
//      re-chequeo automático de `useCargaDiferida` retira la tarifa vencida
//      "hasta comprobarla de nuevo" (nunca la deja pegada tras expirar).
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

const FILA_BLOQUEO = {
  ...base, modulo: "bloqueo", paquete_id: 11, paquete_nombre: "Bloqueo Paquetes", bloqueo_id: 111, bloqueo_label: "BOG-CTG", empaquetado_id: null, salida_id: null,
  hotel_id: 2111, hotel_nombre: "Hotel Paquetes Diferido", destino_id: 7, destino_nombre: "CARTAGENA", fecha_ida: IDA, fecha_regreso: REG, noches: 3,
  precio_doble: 800000, desde_adulto: 800000, desde_general: 800000, categoria: "Superior",
};
const FILA_DINAMICO = {
  ...base, modulo: "dinamico", paquete_id: 54, paquete_nombre: "Nacional 54", bloqueo_id: null, bloqueo_label: "BOG-CTG", empaquetado_id: null, salida_id: 540,
  hotel_id: 2540, hotel_nombre: "Hotel Nacional Dinamico", destino_id: 7, destino_nombre: "CARTAGENA", fecha_ida: IDA, fecha_regreso: REG, noches: 3,
  precio_doble: 900000, desde_adulto: 900000, desde_general: 900000,
};
const FILA_SERVICIO = {
  modulo: "servicios", paquete_id: 33, paquete_nombre: null, bloqueo_id: null, bloqueo_label: null, empaquetado_id: null, salida_id: null, hotel_id: null, hotel_nombre: null,
  servicio_id: 900, servicio_nombre: "Tour a las Islas", destino_id: 9, destino_nombre: "SANTA MARTA", categoria: null, regimen: null, fecha_ida: null, fecha_regreso: null,
  noches: null, moneda: "COP", precio_sencilla: null, precio_doble: null, precio_triple: null, precio_multiple: null, precio_nino: null, precio_nino2: null,
  precio_infante: null, desde_adulto: null, desde_general: 150000, descripcion: null, recargo_individual: null, tipo_tarifa: null,
};

function moduloVacio(filasVisibles: unknown[] = [], filasAddon: unknown[] = []) {
  return {
    filasVisibles, filasAddon,
    cuposPorBloqueo: { 111: 5 }, origenPorBloqueo: { 111: "BOG" }, origenPorSalida: {},
    fotosPorHotel: {}, galeriaPorHotel: {}, fotosPorServicio: {},
    infoPorHotel: {}, capPorHotel: {}, planesInfo: {},
    ventanaPorPaquete: {}, descripcionPorPaquete: {},
    prioridadesRecomendados: {}, condicionPorOferta: {}, politicaPorOferta: {},
    restriccionPorPaquete: {},
  };
}
const ok = (filas: unknown[] = []) => ({ ok: true as const, datos: moduloVacio(filas), textosCategoria: {} });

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
function selectPorAriaLabel(c: HTMLElement, ariaLabel: string): HTMLSelectElement {
  const sel = c.querySelector(`select[aria-label="${ariaLabel}"]`) as HTMLSelectElement | null;
  assert.ok(sel, `no se encontró el <select aria-label="${ariaLabel}">`);
  return sel!;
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

describe("1) Entrada real con la consulta inicial de Paquetes DEMORADA", () => {
  test("el encabezado y el buscador aparecen de inmediato; Categoría/Alimentación quedan deshabilitados ('Cargando…') hasta que Paquetes resuelve, y entonces se habilitan con sus opciones reales", async () => {
    const dPaquetes = diferido<unknown>();
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => { llamadas.push({ fn: "modulo", arg: m }); return dPaquetes.promesa; },
    };
    const c = await montar();

    // Encabezado/buscador — nunca esperan la consulta.
    assert.match(texto(c), /Buscar hotel/i, "el buscador general debe estar visible de inmediato");
    assert.deepEqual(llamadas, [{ fn: "modulo", arg: "paquetes" }], "Paquetes se pide DE INMEDIATO al montar, nunca esperando un clic");

    // Filtros deshabilitados mientras la consulta sigue pendiente.
    const selCat = selectPorAriaLabel(c, "Categoría de habitación");
    const selReg = selectPorAriaLabel(c, "Alimentación / régimen");
    assert.equal(selCat.disabled, true, "Categoría debe estar deshabilitada mientras Paquetes sigue pendiente");
    assert.equal(selReg.disabled, true, "Alimentación debe estar deshabilitada mientras Paquetes sigue pendiente");
    assert.equal(selCat.options[0]!.textContent, "Cargando…");

    // Resuelve la consulta demorada.
    await act(async () => { dPaquetes.resolver(ok([FILA_BLOQUEO])); await Promise.resolve(); });
    await resolverMicrotareas();

    assert.equal(selCat.disabled, false, "Categoría debe habilitarse al recibir sus opciones");
    assert.equal(selReg.disabled, false, "Alimentación debe habilitarse al recibir sus opciones");
    assert.equal(selCat.options[0]!.textContent, "Todas");
    assert.ok([...selCat.options].some((o) => o.textContent === "Superior"), "la categoría real de Paquetes debe estar entre las opciones");

    await elegirDestino(c, "CARTAGENA");
    assert.match(texto(c), /Hotel Paquetes Diferido/, "la tarjeta de Paquetes debe pintarse una vez resuelta la consulta demorada");
  });
});

describe("3) Catálogo con SOLO Receptivos — Porción terrestre y Receptivos siguen alcanzables aunque Paquetes esté vacío", () => {
  test("Paquetes resuelve vacío; las pestañas Porción terrestre y Receptivos se abren igual y muestran su propio contenido real", async () => {
    const dServicios = diferido<unknown>();
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => {
        llamadas.push({ fn: "modulo", arg: m });
        if (m === "paquetes") return ok([]); // catálogo con SOLO Receptivos: Paquetes vacío
        if (m === "porcion_terrestre") return ok([]);
        return dServicios.promesa; // "servicios" (Receptivos)
      },
    };
    const c = await montar();
    await resolverMicrotareas();
    assert.doesNotMatch(texto(c), /Tarifario en preparación/, "con Paquetes vacío la página sigue montada (la guarda de preparación vive en page.tsx, no acá)");

    // Porción terrestre sigue alcanzable.
    await clic(boton(c, /^Porción terrestre$/));
    await resolverMicrotareas();
    assert.doesNotMatch(texto(c), /No fue posible cargar/, "Porción terrestre no debe fallar solo porque Paquetes esté vacío");

    // Receptivos sigue alcanzable y muestra su propio contenido.
    await clic(boton(c, /^Receptivos$/));
    assert.ok(llamadas.some((l) => l.arg === "servicios"), "Receptivos debe pedirse igual, independiente de Paquetes");
    assert.match(texto(c), /Cargando receptivos/);
    await act(async () => { dServicios.resolver(ok([FILA_SERVICIO])); await Promise.resolve(); });
    await resolverMicrotareas();
    assert.match(texto(c), /Tour a las Islas/, "Receptivos muestra su catálogo real aunque Paquetes nunca haya tenido filas");
  });
});

describe("4) Salida dinámica DENTRO de Paquetes — independiente de la pestaña superior Dinámicos", () => {
  test("el grupo 'paquetes' trae bloqueo+dinamico juntos; la salida dinámica aparece en Vista Booking → Paquetes sin tocar la pestaña 'Dinámicos'", async () => {
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => {
        llamadas.push({ fn: "modulo", arg: m });
        return m === "paquetes" ? ok([FILA_BLOQUEO, FILA_DINAMICO]) : ok([]);
      },
      obtenerDinamicosDiferido: async () => { llamadas.push({ fn: "dinamicos" }); throw new Error("Dinámicos (pestaña superior) no debe pedirse por esto"); },
    };
    // hayDinamicos=true habilita el botón de la pestaña superior "Dinámicos" — nunca se abre en esta prueba.
    const c = await montar({ hayDinamicos: true });
    await resolverMicrotareas();
    await elegirDestino(c, "CARTAGENA");
    assert.match(texto(c), /Hotel Paquetes Diferido/, "el bloqueo del grupo 'paquetes' se ve en la pestaña Paquetes");
    assert.match(texto(c), /Hotel Nacional Dinamico/, "la salida dinámica del MISMO grupo 'paquetes' se ve junto al bloqueo, en la misma pestaña");
    assert.deepEqual(llamadas.filter((l) => l.fn === "dinamicos"), [], "la pestaña superior 'Dinámicos' nunca se pidió — son fuentes independientes");
  });
});

describe("5) Vigencia que vence con la pestaña abierta — se retira hasta comprobarse de nuevo", () => {
  test("con un TTL corto, el re-chequeo automático reemplaza el resultado cacheado por una consulta fresca; una tarifa que ya no aparece en esa consulta se retira de la tarjeta sin recargar la página", async () => {
    // TTL de prueba: el real (2 min) nunca terminaría a tiempo este test.
    // Debe ser mayor que la propia interacción de armar el estado inicial
    // (elegir destino espera ~60ms) para no vencer a mitad de la verificación
    // inicial, pero corto para esperarlo deliberadamente más abajo.
    __establecerTtlParaPruebas(250);
    let intento = 0;
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => {
        llamadas.push({ fn: "modulo", arg: m });
        if (m !== "paquetes") return ok([]);
        intento += 1;
        // Primera consulta: el hotel vigente. Segunda (tras el TTL): la
        // tarifa ya no verifica — el servidor deja de devolverla (vencida/
        // ya no verificable), como pide el encargo ("retírala hasta
        // comprobarla de nuevo").
        return intento === 1 ? ok([FILA_BLOQUEO]) : ok([]);
      },
    };
    const c = await montar();
    await resolverMicrotareas();
    await elegirDestino(c, "CARTAGENA");
    assert.match(texto(c), /Hotel Paquetes Diferido/, "la tarifa vigente se ve en la primera consulta");
    assert.equal(llamadas.length, 1);

    // Pasado el TTL, `useCargaDiferida` reprograma sola una consulta fresca
    // (sin que el visitante haga nada) — se espera un poco más que el TTL de
    // prueba para darle tiempo al setTimeout real de disparar.
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    await resolverMicrotareas();
    assert.ok(llamadas.length >= 2, "el re-chequeo automático debe disparar una segunda consulta real tras vencer el TTL");
    assert.doesNotMatch(texto(c), /Hotel Paquetes Diferido/, "la tarifa que ya no verifica debe retirarse de la tarjeta, nunca quedar pegada del caché vencido");
  });
});
