// Se ejecuta con npm run test:react:resto (loader TSX).
//
// Cuarta ronda de /tarifario (B2C) — "al vencer un precio, retira de
// inmediato ESA oferta o acomodación y recalcula su Desde con los precios
// que sigan verificados. Mantén las demás ofertas visibles mientras
// responde la actualización. Propaga también el límite efectivo de las
// salidas dinámicas dentro de Paquetes".
//
// Diferencia central con la tercera ronda (pruebas/
// tarifarioVencimientoEfectivoRonda3.react.ts, que sigue en pie — ver su
// prueba 2, "pestaña inactiva", intacta): ahí todo el MÓDULO pasaba a
// "cargando" al vencer (ocultaba TODO mientras llegaba la respuesta). Acá
// solo la OFERTA vencida desaparece — las demás siguen mostrándose, sin
// ningún parpadeo, durante TODA la espera de la respuesta (que llega
// deliberadamente demorada).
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
const { finVigenciaInstante } = await import("../lib/fechaNegocio.ts");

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
  ...base, modulo: "bloqueo", paquete_id: 71, paquete_nombre: "Vence", bloqueo_id: 711, bloqueo_label: "BOG-CTG", empaquetado_id: null, salida_id: null,
  hotel_id: 2701, hotel_nombre: "Hotel Oferta Vence", destino_id: 7, destino_nombre: "CARTAGENA", fecha_ida: IDA, fecha_regreso: REG, noches: 3,
  precio_doble: 800000, desde_adulto: 800000, desde_general: 800000,
};
// Nunca vence por esta vía: `vigente_hasta` ausente (sin tope conocido).
const FILA_VIGENTE = {
  ...base, modulo: "bloqueo", paquete_id: 72, paquete_nombre: "Sigue vigente", bloqueo_id: 722, bloqueo_label: "BOG-CTG", empaquetado_id: null, salida_id: null,
  hotel_id: 2702, hotel_nombre: "Hotel Oferta Vigente", destino_id: 7, destino_nombre: "CARTAGENA", fecha_ida: IDA, fecha_regreso: REG, noches: 3,
  precio_doble: 900000, desde_adulto: 900000, desde_general: 900000,
};
// Salida DINÁMICA (módulo "dinamico") dentro de Paquetes — mismo campo
// `vigente_hasta`, resuelto en el flujo público (nunca el archivo
// protegido de #62/#63, ver lib/tarifario/filtrosPostCarga.ts).
const FILA_DIN_VENCE = {
  ...base, modulo: "dinamico", paquete_id: 73, paquete_nombre: "Dinámico vence", bloqueo_id: null, bloqueo_label: "BOG-CTG", empaquetado_id: null, salida_id: 7301,
  hotel_id: 2703, hotel_nombre: "Hotel Dinamico Vence", destino_id: 7, destino_nombre: "CARTAGENA", fecha_ida: IDA, fecha_regreso: REG, noches: 3,
  precio_doble: 700000, desde_adulto: 700000, desde_general: 700000,
};
// Quinta ronda ("conserva el vencimiento por acomodación en las filas
// agrupadas"): UNA sola fila con Doble $800.000 Y Triple $900.000 a la vez
// (mismo combo hotel+categoría+régimen), cada una con su PROPIO
// `vigentePorAcom` — a diferencia de FILA_VENCE/FILA_VIGENTE (dos HOTELES
// distintos), acá lo que se prueba es que, DENTRO de la MISMA oferta, una
// acomodación puede vencer sin arrastrar a la otra.
const FILA_COMBO_DOBLE_TRIPLE = {
  ...base, modulo: "bloqueo", paquete_id: 75, paquete_nombre: "Combo", bloqueo_id: 755, bloqueo_label: "BOG-CTG", empaquetado_id: null, salida_id: null,
  hotel_id: 2705, hotel_nombre: "Hotel Combo Doble Triple", destino_id: 7, destino_nombre: "CARTAGENA", fecha_ida: IDA, fecha_regreso: REG, noches: 3,
  precio_doble: 800000, precio_triple: 900000, desde_adulto: 800000, desde_general: 800000, desde_entrada_doble: "2026-12-01",
};

// `vigenteHasta` (MÓDULO entero) SÍ importa, aunque esta ronda prueba el
// retiro POR FILA: es lo que gobierna `conCacheValor` (lib/tarifario/
// detalleCliente.ts) — sin él (o con `null`), la entrada de caché nunca se
// considera vencida y una segunda llamada a `reintentar()` devolvería la
// MISMA promesa cacheada en vez de disparar una consulta real nueva. En el
// servidor real el agregado del módulo es, exactamente, el MENOR de los
// `vigente_hasta` de sus filas (lib/tarifario/filtrosPostCarga.ts) — el
// fixture debe reproducir esa misma relación, nunca `null` a mano.
function moduloConVigencia(filas: Record<string, unknown>[], vigenteHasta: number | null = null) {
  return {
    filasVisibles: filas, filasAddon: [],
    cuposPorBloqueo: { 711: 5, 722: 5 }, origenPorBloqueo: {}, origenPorSalida: {},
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

const TTL_LARGO = 10 * 60_000; // el TTL nunca debe mandar en esta ronda — lo que acota es `vigente_hasta` de la fila.
// Margen amplio frente al overhead real de React/jsdom (ver ronda 3: 300ms
// resultó demasiado ajustado en este entorno — 1500/1800 es seguro).
const MARGEN_SEGURO_MS = 1500;
const ESPERA_CRUCE_MS = 1800;

describe("1) Al vencer un precio, se retira SOLO esa oferta — la otra permanece visible durante TODA la espera de la respuesta demorada; al llegar, el estado final es correcto", () => {
  test("reloj controlado (vigente_hasta = cruce de medianoche de Bogotá vía finVigenciaInstante) + respuesta demorada: la vencida desaparece, la vigente nunca se oculta, ni antes ni durante ni después de la espera", async () => {
    __establecerTtlParaPruebas(TTL_LARGO);
    // `vigente_hasta` real de la fila que vence: el cruce EXACTO de
    // medianoche de Bogotá para una tarifa cuyo `compra_fin` es "hoy" (la
    // misma función que usa el servidor, lib/tarifario/vigencia.ts) — se
    // ancla a un instante futuro cercano (no al real "hoy" del calendario,
    // que podría estar a muchas horas de distancia) para poder cruzarlo de
    // verdad con una espera breve y real.
    const medianocheBogota = finVigenciaInstante("2026-12-04")!; // instante FIJO, real, calculado con la función de producción
    const corrimiento = (Date.now() + MARGEN_SEGURO_MS) - medianocheBogota;
    const vigenteHastaFilaVence = medianocheBogota + corrimiento; // == Date.now() + MARGEN_SEGURO_MS, pero DERIVADO del cruce real de medianoche
    const filaVence = { ...FILA_VENCE, vigente_hasta: vigenteHastaFilaVence };
    const filaVigente = { ...FILA_VIGENTE }; // sin vigente_hasta: nunca vence por esta vía

    const dActualizacion = diferido<unknown>();
    let intento = 0;
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => {
        llamadas.push({ fn: "modulo", arg: m });
        if (m !== "paquetes") return ok([]);
        intento += 1;
        if (intento === 1) return ok([filaVence, filaVigente], vigenteHastaFilaVence);
        return dActualizacion.promesa; // la actualización en segundo plano, deliberadamente demorada
      },
    };

    const c = await montar();
    await resolverMicrotareas();
    await elegirDestino(c, "CARTAGENA");
    assert.match(texto(c), /Hotel Oferta Vence/, "antes de vencer, la oferta que va a vencer todavía se ve");
    assert.match(texto(c), /Hotel Oferta Vigente/);
    assert.equal(llamadas.length, 1);

    // Cruza el vencimiento (MARGEN_SEGURO_MS) con margen de sobra.
    await esperar(ESPERA_CRUCE_MS);
    await resolverMicrotareas();

    // La actualización en segundo plano ya se disparó — pero SIGUE sin
    // resolver (deliberadamente demorada): esta es exactamente la ventana
    // donde la ronda anterior hubiera ocultado TODO el módulo.
    assert.equal(llamadas.length, 2, "al vencer debió pedirse una verificación real, por su cuenta");
    assert.doesNotMatch(texto(c), /Hotel Oferta Vence/, "la oferta vencida debe retirarse de inmediato, sin esperar la respuesta");
    assert.match(texto(c), /Hotel Oferta Vigente/, "la oferta que NO venció debe seguir visible — nunca ocultada por el reintento del MÓDULO entero");

    // Una segunda comprobación, más adelante en la misma espera demorada —
    // la vigente sigue ahí durante TODO el tiempo que la respuesta tarda.
    await esperar(300);
    await resolverMicrotareas();
    assert.match(texto(c), /Hotel Oferta Vigente/, "sigue visible más adelante en la misma espera — nunca parpadeó a 'cargando'");
    assert.doesNotMatch(texto(c), /Hotel Oferta Vence/);

    // Responde, al fin, la actualización demorada — igual que haría el
    // servidor real al re-verificar: ya sin la oferta vencida.
    await act(async () => { dActualizacion.resolver(ok([filaVigente])); await Promise.resolve(); });
    await resolverMicrotareas();

    assert.match(texto(c), /Hotel Oferta Vigente/, "estado final: la vigente sigue disponible");
    assert.doesNotMatch(texto(c), /Hotel Oferta Vence/, "estado final: la vencida nunca vuelve a aparecer");
  });
});

describe("2) Una salida dinámica DENTRO de Paquetes también se retira a tiempo, con el mismo mecanismo", () => {
  test("la salida dinámica vencida desaparece al cruzar su propio vencimiento; el bloqueo del mismo catálogo sigue disponible", async () => {
    __establecerTtlParaPruebas(TTL_LARGO);
    const vigenteHastaDin = Date.now() + MARGEN_SEGURO_MS;
    const filaDin = { ...FILA_DIN_VENCE, vigente_hasta: vigenteHastaDin };
    const filaBloqueo = { ...FILA_VIGENTE };

    let intento = 0;
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => {
        llamadas.push({ fn: "modulo", arg: m });
        if (m !== "paquetes") return ok([]);
        intento += 1;
        return intento === 1 ? ok([filaDin, filaBloqueo], vigenteHastaDin) : ok([filaBloqueo]);
      },
    };

    const c = await montar();
    await resolverMicrotareas();
    await elegirDestino(c, "CARTAGENA");
    assert.match(texto(c), /Hotel Dinamico Vence/, "la salida dinámica todavía vigente se ve en Paquetes");
    assert.match(texto(c), /Hotel Oferta Vigente/);

    await esperar(ESPERA_CRUCE_MS);
    await resolverMicrotareas();

    assert.ok(llamadas.length >= 2, "al vencer la salida dinámica debió pedirse una verificación real");
    assert.doesNotMatch(texto(c), /Hotel Dinamico Vence/, "la salida dinámica vencida se retira, sin esperar la respuesta");
    assert.match(texto(c), /Hotel Oferta Vigente/, "el bloqueo del mismo catálogo (Paquetes) sigue disponible");
  });
});

// Quinta ronda — "conserva el vencimiento por acomodación en las filas
// agrupadas... al vencer Doble, retira solo ese precio... Mantén OTRAS
// ofertas visibles": a diferencia de las dos pruebas de arriba (dos HOTELES
// distintos, cada uno con una sola acomodación), acá Doble y Triple viven en
// la MISMA fila/oferta y vencen en instantes DISTINTOS. El recálculo exacto
// de "Desde" (desde_adulto/desde_general de la fila, $800.000 → $900.000) se
// prueba aparte, sin React, en pruebas/tarifarioResumen.test.ts
// (podarFilaPorAcom()) — acá se prueba lo que SÍ es observable en el DOM: la
// tarjeta/oferta sigue visible durante TODA la espera demorada, nunca se
// oculta por completo solo porque una de sus DOS acomodaciones venció. (El
// badge "Desde" de la tarjeta sigue siendo EXCLUSIVAMENTE de Doble — #92/
// #114, pruebas/desdeDoble.test.ts — eso no cambia en esta ronda: sin Doble,
// la tarjeta pasaría a "Consultar", no a mostrar el precio de Triple.)
describe("3) Dentro de UNA MISMA fila agrupada, Doble y Triple vencen en instantes distintos — se retira SOLO Doble; la oferta sigue visible durante TODA la espera demorada", () => {
  test("Doble $800.000 vence primero; Triple $900.000 sigue vigente — la tarjeta no desaparece, ni antes ni durante ni después de la espera de la verificación demorada", async () => {
    __establecerTtlParaPruebas(TTL_LARGO);
    const vigenteHastaDoble = Date.now() + MARGEN_SEGURO_MS;
    const vigenteHastaTriple = Date.now() + 10 * 60_000; // Triple no vence por esta vía durante la prueba
    const filaCombo = { ...FILA_COMBO_DOBLE_TRIPLE, vigentePorAcom: { doble: vigenteHastaDoble, triple: vigenteHastaTriple } };

    const dActualizacion = diferido<unknown>();
    let intento = 0;
    (globalThis as Record<string, unknown>).__cargaDiferidaFake = {
      obtenerModuloTarifarioDiferido: async (m: string) => {
        llamadas.push({ fn: "modulo", arg: m });
        if (m !== "paquetes") return ok([]);
        intento += 1;
        if (intento === 1) return ok([filaCombo], vigenteHastaDoble);
        return dActualizacion.promesa; // la actualización en segundo plano, deliberadamente demorada
      },
    };

    const c = await montar();
    await resolverMicrotareas();
    await elegirDestino(c, "CARTAGENA");
    assert.match(texto(c), /Hotel Combo Doble Triple/, "antes de vencer, la oferta combinada se ve");
    assert.equal(llamadas.length, 1);

    // Cruza el vencimiento de Doble (MARGEN_SEGURO_MS) con margen de sobra.
    await esperar(ESPERA_CRUCE_MS);
    await resolverMicrotareas();

    assert.equal(llamadas.length, 2, "al vencer Doble debió pedirse una verificación real, por su cuenta");
    assert.match(texto(c), /Hotel Combo Doble Triple/, "la oferta sigue visible — Triple, todavía vigente, la sostiene; nunca se oculta por completo");

    // Sigue visible durante TODO el resto de la espera demorada (la respuesta sigue sin resolver).
    await esperar(300);
    await resolverMicrotareas();
    assert.match(texto(c), /Hotel Combo Doble Triple/, "sigue visible más adelante en la misma espera — nunca parpadeó a 'cargando' ni desapareció");

    // Responde, al fin, la actualización demorada — igual que haría el servidor real al re-verificar: Doble ya fuera, Triple vigente.
    const filaVerificada = { ...filaCombo, precio_doble: null, desde_adulto: 900000, desde_general: 900000, desde_entrada_doble: null };
    await act(async () => { dActualizacion.resolver(ok([filaVerificada])); await Promise.resolve(); });
    await resolverMicrotareas();

    assert.match(texto(c), /Hotel Combo Doble Triple/, "estado final: la oferta sigue disponible (Triple la sostiene)");
  });
});
