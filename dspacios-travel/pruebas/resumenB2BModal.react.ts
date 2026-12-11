// Se ejecuta con npm run test:react (loader TSX/esbuild + jsdom). Prueba de
// INTERACCIÓN REACT del botón/modal "Resumen B2B" (Dashboard → Ventas):
// abrir el modal, cambiar de pestaña (Facturación ↔ Comisión), filtros
// compartidos (mes/año, tipo de aliado, moneda, PVP/NETO, búsqueda), orden
// (mayor a menor / menor a mayor / A-Z / Z-A) y paginación (10 por página).
// La Server Action real (`./resumenB2BActions`, "use server" -> next/headers)
// se sustituye por un stub configurable (reactLoader.mjs + resumenB2BActionsStub.mjs),
// pero los datos que devuelve se construyen con las funciones PURAS reales
// (construirFacturacionB2B/construirComisionB2B) a partir de filas crudas de
// `ventas`/`aliados_b2b`, igual que en producción.
import { test, describe, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document,
  HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, Node: dom.window.Node,
  KeyboardEvent: dom.window.KeyboardEvent, MouseEvent: dom.window.MouseEvent,
  getComputedStyle: dom.window.getComputedStyle,
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
Element.prototype.getBoundingClientRect = () => ({ width: 300, height: 40, top: 0, left: 0, right: 300, bottom: 40, x: 0, y: 0, toJSON() {} });
Element.prototype.scrollIntoView = () => {};

const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { ResumenB2BModal } = await import("../app/(dashboard)/dashboard/ventas/ResumenB2BModal.tsx");
const { __setImpls } = await import("./support/stubs/resumenB2BActionsStub.mjs");
const { construirFacturacionB2B, construirComisionB2B } = await import("@/lib/finanzas/resumenB2B");
const { act, createElement: h } = React;

// ── Fixture: 12 aliados COP (10 "Agencia NN" en marzo + 1 en febrero + 1
// freelance) y 1 aliado USD — mismas filas crudas que traería el servidor. ──
type AliadoCatalogoRaw = { id: number; nombre: string; tipo: string | null };
type VentaB2BRaw = {
  numero_contrato: string; aliado_id: number | null; moneda: string | null; precio_venta: number | null;
  estado: string | null; fecha_venta: string | null; comision_estado: string | null; comision_b2b: number | null;
};
type FilaComisionB2B = {
  id: number; numero_contrato: string; precio_venta: number | null; base_comision: number | null; base_explicita: boolean | null;
  comision_valor: number | null; pct_comision: number | null; recobro_total: number | null; pct_recobro_aliado: number | null;
  aplica_retencion: boolean | null; pct_retencion: number | null; estado: string | null; descontada_en_precio: boolean | null; aliado_id: number | null;
};
const catalogo = new Map<number, AliadoCatalogoRaw>();
const ventas: VentaB2BRaw[] = [];
const b2b = new Map<string, FilaComisionB2B[]>();

function agregar(id: number, nombre: string, tipo: "agencia" | "freelance", moneda: "COP" | "USD", fecha: string, monto: number) {
  catalogo.set(id, { id, nombre, tipo });
  const numero = `B2B-${id}`;
  ventas.push({ numero_contrato: numero, aliado_id: id, moneda, precio_venta: monto, estado: "confirmado", fecha_venta: fecha, comision_estado: null, comision_b2b: null });
  b2b.set(numero, [{
    id, numero_contrato: numero, precio_venta: monto, base_comision: monto, base_explicita: true, comision_valor: null,
    pct_comision: 0.1, recobro_total: 0, pct_recobro_aliado: 0, aplica_retencion: false, pct_retencion: 0,
    estado: "pendiente", descontada_en_precio: false, aliado_id: id,
  }]);
}
for (let i = 1; i <= 10; i++) agregar(i, `Agencia ${String(i).padStart(2, "0")}`, "agencia", "COP", "2026-03-15", (11 - i) * 1_000_000); // 10M..1M
agregar(11, "Agencia 11", "agencia", "COP", "2026-02-10", 500_000); // único en FEBRERO, el más bajo de los COP de marzo
agregar(12, "Maria Freelance", "freelance", "COP", "2026-03-20", 300_000); // el más bajo de todos los COP
agregar(13, "Agencia Dolar", "agencia", "USD", "2026-03-15", 2_500.75); // único en USD (centavos)

const FACTURACION = construirFacturacionB2B(ventas, catalogo);
const COMISION = construirComisionB2B(ventas, b2b, catalogo);
const impidoExitoso = async () => ({ ok: true as const, facturacion: FACTURACION, comision: COMISION });

__setImpls({ obtenerResumenB2B: impidoExitoso });

let root: ReturnType<typeof createRoot> | undefined;
let container: HTMLDivElement;
const esperar = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

async function render() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(h(ResumenB2BModal)));
}
async function abrir() {
  await render();
  const boton = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Resumen B2B"))!;
  await act(async () => boton.click());
  await esperar(30); // carga la Server Action (stub) en una transición
}
const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const tab = (texto: string) => [...dialogo().querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent?.includes(texto))!;
const filas = () => [...dialogo().querySelectorAll("tbody tr")].filter((tr) => tr.children.length > 1); // descarta la fila "sin resultados"
const nombresVisibles = () => filas().map((tr) => tr.children[0]?.textContent);
// Ningún `<select>` de filtro tiene `<label>` propio (solo "Ordenar por:" lo
// tiene) — se localiza cada uno por un valor de `<option>` DISTINTIVO (único
// entre los selects del modal), nunca por texto de un ancestro compartido.
// Cada pestaña tiene SU PROPIO "Ordenar por" (ambos con las mismas 4
// opciones) — se descartan los que viven dentro de un panel oculto
// (`[hidden]`, el patrón ARIA estándar de paneles de pestaña inactivos) para
// no manipular por accidente el de la pestaña que no se ve.
const selectConOpcion = (valor: string) =>
  [...dialogo().querySelectorAll("select")]
    .filter((s) => !s.closest("[hidden]"))
    .find((s) => [...s.options].some((o) => o.value === valor));
const botonEn = (el: ParentNode, texto: string) => [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) as HTMLButtonElement | undefined;

async function clic(el: HTMLElement | undefined, fallo = "elemento no encontrado") {
  assert.ok(el, fallo);
  await act(async () => el!.click());
  await esperar();
}
async function elegir(select: HTMLSelectElement | undefined, valor: string) {
  assert.ok(select, "select no encontrado");
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value")!.set!.call(select, valor);
    select!.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
  await esperar();
}
async function escribir(input: HTMLInputElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await esperar();
}

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  container?.remove();
  document.body.innerHTML = "";
  __setImpls({ obtenerResumenB2B: impidoExitoso }); // ninguna prueba deja un stub de rechazo activo para la siguiente
});
after(() => dom.window.close());

describe("Resumen B2B — abrir el modal", () => {
  test("el botón 'Resumen B2B' abre el diálogo con las dos pestañas; Facturación activa por defecto, con la primera página (10 de 12 aliados COP)", async () => {
    await abrir();
    const d = dialogo();
    assert.ok(d, "se abre el diálogo");
    assert.ok(!container.contains(d), "vive en un portal sobre la pantalla");
    assert.match(d.textContent ?? "", /Resumen B2B/);
    const tabs = [...d.querySelectorAll('[role="tab"]')].map((t) => t.textContent);
    assert.equal(tabs.length, 2);
    assert.match(tabs[0] ?? "", /Facturación/);
    assert.match(tabs[1] ?? "", /Comisión/);
    assert.equal(tab("Facturación").getAttribute("aria-selected"), "true");
    assert.equal(nombresVisibles().length, 10, "10 por página");
    assert.deepEqual(nombresVisibles(), ["Agencia 01", "Agencia 02", "Agencia 03", "Agencia 04", "Agencia 05", "Agencia 06", "Agencia 07", "Agencia 08", "Agencia 09", "Agencia 10"]);
    assert.match(d.textContent ?? "", /12 aliado\(s\)/, "12 aliados COP en total (sin filtro de mes)");
    assert.match(d.textContent ?? "", /Página 1 de 2/);
  });
});

describe("Resumen B2B — cambio de pestaña", () => {
  test("la pestaña Comisión muestra sus propias columnas (PVP/NETO/Total) y respeta el filtro ya aplicado", async () => {
    await abrir();
    await clic(tab("Comisión"));
    assert.equal(tab("Comisión").getAttribute("aria-selected"), "true");
    const d = dialogo();
    assert.match(d.textContent ?? "", /Comisión PVP/);
    assert.match(d.textContent ?? "", /Comisión NETO/);
    assert.match(d.textContent ?? "", /Total comisión/);
    // Mismo universo de 12 aliados COP que Facturación (comisión = 10% de cada contrato, mismo orden relativo).
    assert.equal(nombresVisibles().length, 10);
    assert.equal(nombresVisibles()[0], "Agencia 01");
  });
});

describe("Resumen B2B — filtros compartidos", () => {
  test("mes: 'Febrero' aísla al único aliado de ese mes; 'Marzo' deja 11; limpiar vuelve a 12", async () => {
    await abrir();
    const selMes = selectConOpcion("2"); // value del <option> de Febrero, único entre los 6 selects
    await elegir(selMes, "2"); // Febrero
    assert.deepEqual(nombresVisibles(), ["Agencia 11"]);
    await elegir(selMes, "3"); // Marzo
    assert.equal(dialogo().textContent?.includes("11 aliado(s)"), true);
    await elegir(selMes, ""); // Todos los meses
    assert.match(dialogo().textContent ?? "", /12 aliado\(s\)/);
  });

  test("tipo de aliado: 'Freelance' aísla a Maria Freelance", async () => {
    await abrir();
    const selTipo = selectConOpcion("freelance");
    await elegir(selTipo, "freelance");
    assert.deepEqual(nombresVisibles(), ["Maria Freelance"]);
  });

  test("moneda: cambiar a USD muestra el aliado en dólares con los centavos (2.500,75), y oculta los de COP", async () => {
    await abrir();
    const selMoneda = selectConOpcion("USD");
    await elegir(selMoneda, "USD");
    assert.deepEqual(nombresVisibles(), ["Agencia Dolar"]);
    const texto = dialogo().textContent ?? "";
    assert.match(texto, /2[.,]500[.,]75/, `se esperaban los centavos del aliado USD preservados; texto: ${texto}`);
  });

  test("búsqueda por nombre: filtra sin tildes/mayúsculas", async () => {
    await abrir();
    const buscador = dialogo().querySelector<HTMLInputElement>('input[placeholder="Buscar aliado…"]')!;
    await escribir(buscador, "maria");
    assert.deepEqual(nombresVisibles(), ["Maria Freelance"]);
  });

  test("modalidad PVP/NETO: con datos solo PVP, elegir NETO deja la lista vacía ('Sin contratos B2B con estos filtros')", async () => {
    await abrir();
    const selModalidad = selectConOpcion("neto");
    await elegir(selModalidad, "neto");
    assert.equal(filas().length, 0);
    assert.match(dialogo().textContent ?? "", /Sin contratos B2B con estos filtros/);
    await elegir(selModalidad, "pvp");
    assert.equal(nombresVisibles().length, 10, "con PVP vuelven a aparecer los 12 (10 en esta página)");
  });
});

describe("Resumen B2B — orden", () => {
  test("'Nombre Z-A' pone a Maria Freelance primero (alfabéticamente después de todas las Agencia); por importe vuelve a Agencia 01", async () => {
    await abrir();
    const selOrden = selectConOpcion("nombre_desc");
    await elegir(selOrden, "nombre_desc");
    assert.equal(nombresVisibles()[0], "Maria Freelance");
    await elegir(selOrden, "importe_desc");
    assert.equal(nombresVisibles()[0], "Agencia 01");
    await elegir(selOrden, "importe_asc");
    assert.equal(nombresVisibles()[0], "Maria Freelance", "el menor importe (300.000) también es Maria Freelance");
  });
});

describe("Resumen B2B — paginación", () => {
  test("Siguiente muestra la página 2 (Agencia 11 y Maria Freelance); Anterior vuelve a la página 1", async () => {
    await abrir();
    await clic(botonEn(dialogo(), "Siguiente →"));
    assert.match(dialogo().textContent ?? "", /Página 2 de 2/);
    assert.deepEqual(nombresVisibles(), ["Agencia 11", "Maria Freelance"]);
    await clic(botonEn(dialogo(), "← Anterior"));
    assert.match(dialogo().textContent ?? "", /Página 1 de 2/);
    assert.equal(nombresVisibles()[0], "Agencia 01");
  });

  test("cambiar un filtro mientras se está en la página 2 vuelve a la página 1", async () => {
    await abrir();
    await clic(botonEn(dialogo(), "Siguiente →"));
    assert.match(dialogo().textContent ?? "", /Página 2 de 2/);
    const buscador = dialogo().querySelector<HTMLInputElement>('input[placeholder="Buscar aliado…"]')!;
    await escribir(buscador, "agencia");
    assert.match(dialogo().textContent ?? "", /Página 1 de 2/, "el filtro reinicia la paginación");
  });
});

describe("Resumen B2B — manejo del rechazo de la petición", () => {
  test("si la primera carga RECHAZA la promesa (no solo {ok:false}), aparece 'Reintentar'; el segundo intento muestra el ranking", async () => {
    let llamadas = 0;
    __setImpls({
      obtenerResumenB2B: async () => {
        llamadas++;
        if (llamadas === 1) throw new Error("Fallo de red simulado");
        return impidoExitoso();
      },
    });
    await abrir();
    const d = dialogo();
    assert.equal(llamadas, 1);
    assert.match(d.textContent ?? "", /No se pudo cargar el resumen B2B/i, "el rechazo se convierte en el estado de error del modal");
    const reintentar = botonEn(d, "Reintentar");
    assert.ok(reintentar, "debe ofrecer 'Reintentar' tras el rechazo, no quedarse cargando para siempre");
    assert.equal(filas().length, 0, "sin tabla mientras está en estado de error");

    await clic(reintentar);
    assert.equal(llamadas, 2, "Reintentar vuelve a llamar la Server Action");
    assert.doesNotMatch(dialogo().textContent ?? "", /No se pudo cargar el resumen B2B/i);
    assert.deepEqual(nombresVisibles(), ["Agencia 01", "Agencia 02", "Agencia 03", "Agencia 04", "Agencia 05", "Agencia 06", "Agencia 07", "Agencia 08", "Agencia 09", "Agencia 10"], "el segundo intento sí muestra el ranking");
  });
});
