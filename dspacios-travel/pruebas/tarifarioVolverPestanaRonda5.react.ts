// Se ejecuta con npm run test:react:resto (loader TSX).
//
// Corrección sobre la quinta ronda ("conserva el vencimiento por acomodación
// en las filas agrupadas"): pruebas/tarifarioRetiroPorOfertaRonda4.react.ts
// (descripción 3) ya prueba el recálculo por acomodación MIENTRAS el
// visitante se queda en "Paquetes" todo el tiempo (el temporizador local de
// `useModuloVigente` dispara ahí mismo). Lo que esa prueba NUNCA ejercita es
// "sale de Paquetes (inactiva), la vigencia de Doble vence MIENTRAS está
// inactiva — sin ningún temporizador armado, ver `useCargaDiferida`/
// `useModuloVigente` — y vuelve": el `useMemo` que poda por acomodación solo
// recalculaba al disparar un temporizador futuro o al cambiar los datos, así
// que volver a una pestaña que YA venció mientras estaba afuera seguía
// mostrando el precio viejo hasta el PRÓXIMO vencimiento (el de Triple, muy
// lejano) — nunca desde el momento real de volver. Corregido agregando
// `activo` a las dependencias de ese `useMemo` (TarifarioPublic.tsx,
// `useVigenciaFiltrada`/`useModuloVigente`) — mismo criterio de "vuelve a
// evaluar con un `Date.now()` fresco" que ya usa `tick`, ahora también al
// reactivarse.
//
// Reutiliza, sin tocar, la revalidación EXISTENTE del módulo
// (`useCargaDiferida`, "al volver a una pestaña... comprueba si sus datos
// siguen vigentes" — líneas 442-454 de TarifarioPublic.tsx): el caché del
// módulo entero (`conCacheValor`) ya queda con `expiraEn` igual al
// `vigenteHasta` AGREGADO (el MENOR de todas las acomodaciones — en este
// fixture, el de Doble), así que volver a "Paquetes" dispara, por su cuenta
// y sin ningún código nuevo, una verificación real en segundo plano — la
// prueba la deja deliberadamente DEMORADA para comprobar que el recálculo
// local no espera esa respuesta.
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
  servicio_id: null, servicio_nombre: null, precio_sencilla: null, precio_multiple: null, precio_nino: null, precio_nino2: null,
  precio_infante: null, descripcion: null, recargo_individual: null, tipo_tarifa: null, moneda: "COP", categoria: "Estándar", regimen: "PAE",
};
const fecha = (d: number) => new Date(Date.now() + d * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
const IDA = fecha(30), REG = fecha(33);

// Misma oferta (un solo hotel/combo) con Doble $800.000 y Triple $900.000 —
// cada una con su PROPIO `vigentePorAcom`, igual que
// pruebas/tarifarioRetiroPorOfertaRonda4.react.ts (FILA_COMBO_DOBLE_TRIPLE).
const FILA_COMBO = {
  ...base, modulo: "bloqueo", paquete_id: 85, paquete_nombre: "Combo", bloqueo_id: 855, bloqueo_label: "BOG-CTG", empaquetado_id: null, salida_id: null,
  hotel_id: 2805, hotel_nombre: "Hotel Combo Vuelve Pestana", destino_id: 7, destino_nombre: "CARTAGENA", fecha_ida: IDA, fecha_regreso: REG, noches: 3,
  precio_doble: 800000, precio_triple: 900000, desde_adulto: 800000, desde_general: 800000, desde_entrada_doble: "2026-12-01",
};

function moduloConVigencia(filas: Record<string, unknown>[], vigenteHasta: number | null = null) {
  return {
    filasVisibles: filas, filasAddon: [],
    cuposPorBloqueo: { 855: 5 }, origenPorBloqueo: {}, origenPorSalida: {},
    fotosPorHotel: {}, galeriaPorHotel: {}, fotosPorServicio: {},
    infoPorHotel: {}, capPorHotel: {}, planesInfo: {},
    ventanaPorPaquete: {}, descripcionPorPaquete: {},
    prioridadesRecomendados: {}, condicionPorOferta: {}, politicaPorOferta: {},
    restriccionPorPaquete: {}, vigenteHasta,
  };
}
const ok = (filas: Record<string, unknown>[], vigenteHasta: number | null = null) => ({ ok: true as const, datos: moduloConVigencia(filas, vigenteHasta), textosCategoria: {} });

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
// Filtro "Acomodación" (TarifarioPublic.tsx) — prueba, a nivel de DOM real,
// que Triple sigue estructuralmente disponible (tieneAcomodacionResumen):
// filtrar por "triple" y seguir viendo el hotel es la prueba de que su
// `precio_triple` sigue publicado, sin depender del badge "Desde" de la
// tarjeta (que NUNCA muestra Triple — #92/#114, ver desdeDoble.test.ts).
async function elegirAcomodacion(c: HTMLElement, etiqueta: string) {
  const sel = c.querySelector('select[aria-label="Acomodación"]') as HTMLSelectElement | null;
  assert.ok(sel, "no se encontró el selector de Acomodación");
  await act(async () => {
    const valor = [...sel!.options].find((o) => o.textContent === etiqueta)!.value;
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value")!.set!.call(sel, valor);
    sel!.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
}

const TTL_LARGO = 10 * 60_000; // el TTL plano nunca debe mandar en esta prueba — lo que acota la reutilización del caché del módulo es `vigenteHasta` (agregado), igual que en producción.
const MARGEN_SEGURO_MS = 1500;
const ESPERA_CRUCE_MS = 1800;
// Solo los dígitos (nunca el símbolo "$"): `formatMoneda`/Intl pueden separar
// moneda e importe con un espacio NO estándar (NBSP) según el motor ICU —
// los dígitos con separador de miles son suficientes para identificar el
// importe sin depender de ese detalle de formato.
const PRECIO_DOBLE_RE = /800\.000/;

describe("Volver a 'Paquetes' tras pasar por otra sub-pestaña: Doble vence estando inactiva", () => {
  test("Doble se retira DESDE el momento de volver (sin esperar la revalidación, deliberadamente demorada); Triple sigue disponible; la tarjeta dice «Consultar»; ninguna consulta se disparó mientras Paquetes estuvo inactiva", async () => {
    __establecerTtlParaPruebas(TTL_LARGO);
    // `vigenteHasta` de Doble: pronto. De Triple: muy lejano (no vence en esta prueba).
    const vigenteHastaDoble = Date.now() + MARGEN_SEGURO_MS;
    const vigenteHastaTriple = Date.now() + 10 * 60_000;
    const filaCombo = { ...FILA_COMBO, vigentePorAcom: { doble: vigenteHastaDoble, triple: vigenteHastaTriple } };
    // El agregado del módulo (`vigenteHasta`) es, como en el servidor real,
    // el MENOR de sus acomodaciones — el de Doble. Es lo que usa
    // `conCacheValor` para decidir cuándo el caché del módulo entero queda
    // vencido y, por lo tanto, cuándo `useCargaDiferida` dispara su propia
    // revalidación al volver (mecanismo EXISTENTE, no tocado por esta ronda).
    const filaVerificada = { ...filaCombo, precio_doble: null, vigentePorAcom: { triple: vigenteHastaTriple }, desde_adulto: 900000, desde_general: 900000, desde_entrada_doble: null };

    const dRevalidacion = diferido<unknown>();
    let intentoPaquetes = 0;
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => {
        llamadas.push({ fn: "modulo", arg: m });
        if (m !== "paquetes") return ok([]); // Receptivos pide su propio módulo al abrirse; vacío, no es lo que esta prueba verifica.
        intentoPaquetes += 1;
        if (intentoPaquetes === 1) return ok([filaCombo], vigenteHastaDoble);
        return dRevalidacion.promesa; // revalidación al volver: deliberadamente demorada.
      },
    };

    const c = await montar();
    await resolverMicrotareas();
    await elegirDestino(c, "CARTAGENA");
    assert.match(texto(c), /Hotel Combo Vuelve Pestana/, "la oferta se ve en Paquetes");
    assert.match(texto(c), PRECIO_DOBLE_RE, "antes de vencer, el «Desde» muestra la DOBLE ($800.000)");
    const llamadasPaquetes = () => llamadas.filter((l) => l.arg === "paquetes").length;
    assert.equal(llamadasPaquetes(), 1);

    // Sale de Paquetes: queda inactiva.
    await clic(boton(c, /^Receptivos$/));

    // Cruza el vencimiento de Doble MIENTRAS Paquetes está inactiva — sin
    // ningún temporizador armado para "Paquetes" (ver useModuloVigente/
    // useCargaDiferida, ambos condicionados a `activo`).
    await esperar(ESPERA_CRUCE_MS);
    await resolverMicrotareas();
    assert.equal(llamadasPaquetes(), 1, "ninguna consulta de Paquetes debió dispararse mientras estuvo inactiva, aunque su vigencia ya venció");

    // Vuelve a Paquetes.
    await clic(boton(c, /^Paquetes$/));

    // Desde el momento mismo de volver (sin esperar la revalidación, que
    // sigue sin resolver a propósito): Doble retirada, «Consultar» en su
    // lugar.
    assert.doesNotMatch(texto(c), PRECIO_DOBLE_RE, "la doble debe estar retirada DESDE que se vuelve, sin esperar ninguna respuesta");
    assert.match(texto(c), /Consultar/, "sin DOBLE publicable, la tarjeta debe decir «Consultar» (#92/#114) — nunca el precio viejo ni el de Triple");
    assert.match(texto(c), /Hotel Combo Vuelve Pestana/, "la oferta sigue visible: Triple, todavía vigente, la sostiene");

    // La revalidación EXISTENTE del módulo (useCargaDiferida, sin tocar en
    // esta ronda) SÍ debió disparar al volver, porque el caché del módulo ya
    // estaba vencido (`vigenteHasta` agregado = el de Doble) — pero su
    // respuesta sigue demorada a propósito.
    assert.equal(llamadasPaquetes(), 2, "al volver con el caché del módulo ya vencido, la revalidación existente debe dispararse por su cuenta");

    // Triple ($900.000) sigue estructuralmente disponible: el filtro de
    // Acomodación "Triple" todavía encuentra la oferta.
    await elegirAcomodacion(c, "Triple");
    assert.match(texto(c), /Hotel Combo Vuelve Pestana/, "con el filtro Triple, la oferta sigue apareciendo: su precio_triple sigue publicado");
    await elegirAcomodacion(c, "Todas");

    // Llega, al fin, la revalidación real del servidor — ya sin Doble.
    await act(async () => { dRevalidacion.resolver(ok([filaVerificada])); await Promise.resolve(); });
    await resolverMicrotareas();

    assert.doesNotMatch(texto(c), PRECIO_DOBLE_RE, "estado final: la doble nunca vuelve a aparecer");
    assert.match(texto(c), /Consultar/, "estado final: sigue en «Consultar»");
    assert.match(texto(c), /Hotel Combo Vuelve Pestana/, "estado final: la oferta sigue disponible (Triple la sostiene)");
  });
});
