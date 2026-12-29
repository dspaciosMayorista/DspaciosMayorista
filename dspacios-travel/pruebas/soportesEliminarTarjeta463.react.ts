// 463 · ELIMINAR un soporte rechazado, lo que la PERSONA ve: la tarjeta se identifica por el ID (varios rechazos con el MISMO nombre de archivo), un clic quita exactamente esa tarjeta,
// el mensaje dice si quedan otros rechazos, un fallo deja la tarjeta y permite reintentar, y una respuesta perdida no afirma nada que no se sepa. La acción real contra la base: soportesRechazo345.pg.ts + ui_eliminar_463.mjs.
import * as nodeModule from "node:module";
import { test, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

type ResolveHook = (specifier: string, context: { parentURL?: string }, nextResolve: (s: string, c: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
const datos = (src: string) => `data:text/javascript,${encodeURIComponent(src)}`;
const G = globalThis as unknown as { __sr345: { llamadas: unknown[][]; respuestas: Record<string, (...a: unknown[]) => Promise<unknown>> } };
G.__sr345 = { llamadas: [], respuestas: {} };
const stub = (nombres: string[]) => nombres.map((n) => `export async function ${n}(...a) { globalThis.__sr345.llamadas.push(['${n}', ...a.map((x) => (x && typeof x.get === 'function' && typeof x.entries === 'function' ? { formData: Object.fromEntries([...x.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : 'FILE:' + v.name])) } : x))]); return globalThis.__sr345.respuestas['${n}'](...a); }`).join("\n");
registerHooks({
  resolve(specifier, context, nextResolve) {
    const padre = context.parentURL ?? "";
    if (specifier === "./soportes-actions" && /SoportesPagoInterno/.test(padre)) return { url: datos(stub(["urlSoporteInterno", "rechazarSoporte", "reintentarAvisoRechazo"])), shortCircuit: true };
    if (specifier === "@/app/portal/b2b/cartera/soportes-actions") return { url: datos(stub(["subirSoporte", "reemplazarSoporte", "retirarSoporte", "corregirSoporte", "urlSoporteAliado", "eliminarSoporteRechazado", "verificarSoporteRechazado"])), shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, Node: dom.window.Node, File: dom.window.File, FormData: dom.window.FormData, getComputedStyle: dom.window.getComputedStyle, IS_REACT_ACT_ENVIRONMENT: true, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { act, createElement: h } = React;
const { SoportesPagoInterno } = await import("../app/(dashboard)/dashboard/contratos/[numero]/SoportesPagoInterno.tsx");
const { SoportesPago } = await import("../components/portal/SoportesPago.tsx");

const R = G.__sr345.respuestas;
const llamadas = (n: string) => G.__sr345.llamadas.filter((l) => l[0] === n);
let root: ReturnType<typeof createRoot> | undefined; let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => { root!.unmount(); }); root = undefined; container?.remove(); G.__sr345.llamadas.length = 0; });

after(() => dom.window.close());
async function montar(el: unknown) {
  container = document.createElement("div"); document.body.appendChild(container);
  root = createRoot(container); await act(async () => { root!.render(el as never); });
}
const texto = () => container.textContent ?? "";
const boton = (re: RegExp) => [...container.querySelectorAll("button, label")].find((b) => re.test(b.textContent ?? "")) as HTMLElement | undefined;
const escribir = async (el: HTMLTextAreaElement, v: string) => { await act(async () => { const set = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value")!.set!; set.call(el, v); el.dispatchEvent(new dom.window.Event("input", { bubbles: true })); }); };
const clic = async (el: Element) => { await act(async () => { el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); }); };


const base = { numero: "DTM-9301", cliente: "Cliente 9301", abonos: 1, soportes: [], identidad: { "DTM-9301": "uid" } };
const dos = [
  { id: 20, nombre_original: "comprobante.pdf", motivo: "Falta la fecha", rechazado_en: "2026-11-21T16:30:00Z" },
  { id: 21, nombre_original: "comprobante.pdf", motivo: "Monto ilegible", rechazado_en: "2026-11-21T17:45:00Z" },
];
const props = (rechazados: { id: number; nombre_original: string; motivo: string; rechazado_en: string }[]) => ({ contratos: [{ ...base, rechazados }], maximo: 4_000_000, maximoTexto: "4 MB" });
const ids = () => [...container.querySelectorAll("[data-testid^=rechazado-]")].map((e) => Number(e.getAttribute("data-testid")!.replace("rechazado-", "")));
const eliminarBtn = (id: number) => container.querySelector(`[data-testid=rechazado-${id}] button`) as HTMLElement;

test("dos rechazos con el MISMO nombre son dos tarjetas distintas (por id), cada una con su motivo, hora y numeración", async () => {
  await montar(h(SoportesPago, props(dos)));
  assert.deepEqual(ids(), [20, 21]);
  const [a, b] = [20, 21].map((i) => container.querySelector(`[data-testid=rechazado-${i}]`)!.textContent ?? "");
  assert.match(a, /rechazo 1 de 2/); assert.match(b, /rechazo 2 de 2/);
  assert.match(a, /Falta la fecha/); assert.match(b, /Monto ilegible/);
  assert.notEqual(a, b);
});

test("un clic elimina EXACTAMENTE esa tarjeta, la otra se queda, y el mensaje dice que aún queda otro rechazo (con el mismo nombre)", async () => {
  R.eliminarSoporteRechazado = async () => ({ ok: true });
  dom.window.confirm = () => true;
  await montar(h(SoportesPago, props(dos)));
  await clic(eliminarBtn(20));
  assert.deepEqual(llamadas("eliminarSoporteRechazado"), [["eliminarSoporteRechazado", 20, { "DTM-9301": "uid" }]]);
  assert.deepEqual(ids(), [21], "la tarjeta eliminada desaparece al instante, sin recargar; la otra sigue");
  assert.match(texto(), /Soporte eliminado: «comprobante\.pdf»/);
  assert.match(texto(), /Todavía queda 1 soporte rechazado en este contrato \(uno con el mismo nombre\)/);
  assert.ok(!texto().includes("Ya puedes subir el comprobante correcto"), "no promete subir el correcto mientras quede un rechazo");
  assert.match(container.querySelector("[data-testid=rechazado-21]")!.textContent ?? "", /Monto ilegible/);
  await clic(eliminarBtn(21));
  assert.deepEqual(ids(), []);
  assert.match(texto(), /Soporte eliminado\. Ya puedes subir el comprobante correcto\./);
});

test("fallo del servidor: la tarjeta SIGUE con su error, sin afirmar que se eliminó, y se puede reintentar hasta lograrlo", async () => {
  let intento = 0;
  R.eliminarSoporteRechazado = async () => (++intento === 1 ? { ok: false, error: "No se pudo eliminar el archivo. Inténtalo de nuevo." } : { ok: true });
  dom.window.confirm = () => true;
  await montar(h(SoportesPago, props(dos.slice(0, 1))));
  await clic(eliminarBtn(20));
  assert.deepEqual(ids(), [20]);
  assert.match(container.querySelector("[data-testid=rechazado-20] [role=alert]")?.textContent ?? "", /No se pudo eliminar el archivo/);
  assert.ok(!texto().includes("Soporte eliminado"));
  assert.equal((eliminarBtn(20) as HTMLButtonElement).disabled, false, "queda accionable para reintentar");
  await clic(eliminarBtn(20));
  assert.deepEqual(ids(), []);
  assert.equal(container.querySelector("[role=alert]"), null, "al lograrlo desaparece el error anterior");
  assert.match(texto(), /Soporte eliminado\./);
});

// ── Respuesta perdida: el resultado es DESCONOCIDO hasta una verificación AUTORITATIVA por id (R463-UI1). Refrescar la página o que el id falte en la lista NO lo prueban. ──
const perdida = async () => { throw new Error("fetch failed"); };
const verificaciones = () => llamadas("verificarSoporteRechazado");
const alertas = () => [...container.querySelectorAll("[role=alert]")].map((e) => e.textContent ?? "").join(" | ");
const sinConf = (id: number) => container.querySelector(`[data-testid=sin-confirmar-${id}]`);
const afirmaEliminado = () => /(se eliminó\.|sí se eliminó|Soporte eliminado)/.test(texto()) && !/no se eliminó/i.test(texto());
const afirmaNoEliminado = () => /(no se eliminó|sigue en la lista)/i.test(texto());

test("respuesta perdida + verificación OK «pendiente»: el servidor dice que sigue rechazado → NO se eliminó (afirmación respaldada por la verificación), botón disponible", async () => {
  R.eliminarSoporteRechazado = perdida; R.verificarSoporteRechazado = async () => ({ ok: true, estado: "pendiente" });
  dom.window.confirm = () => true;
  await montar(h(SoportesPago, props(dos.slice(0, 1))));
  await clic(eliminarBtn(20));
  assert.equal(verificaciones().length, 1, "una sola verificación, por id");
  assert.deepEqual(verificaciones()[0], ["verificarSoporteRechazado", 20, { "DTM-9301": "uid" }]);
  assert.deepEqual(ids(), [20]);
  assert.match(alertas(), /Verificado con el servidor: el soporte sigue en la lista; no se eliminó/);
  assert.equal(sinConf(20), null);
  assert.equal((eliminarBtn(20) as HTMLButtonElement).disabled, false);
});

test("respuesta perdida + verificación OK «eliminado» (el servidor sí borró): la tarjeta sale y se confirma con el servidor", async () => {
  R.eliminarSoporteRechazado = perdida; R.verificarSoporteRechazado = async () => ({ ok: true, estado: "eliminado" });
  dom.window.confirm = () => true;
  await montar(h(SoportesPago, props(dos)));
  await clic(eliminarBtn(20));
  assert.deepEqual(ids(), [21], "solo ese id");
  assert.match(texto(), /Confirmado con el servidor: el soporte «comprobante\.pdf» se eliminó\./);
  assert.equal(verificaciones().length, 1);
});

test("el servidor SÍ borró, la respuesta se perdió Y la verificación también falla: resultado SIN CONFIRMAR (ni «eliminado» ni «no eliminado»), la tarjeta se conserva y no se ofrece repetir el borrado", async () => {
  R.eliminarSoporteRechazado = perdida; R.verificarSoporteRechazado = async () => { throw new Error("fetch failed"); };
  dom.window.confirm = () => true;
  await montar(h(SoportesPago, props(dos.slice(0, 1))));
  await clic(eliminarBtn(20));
  assert.deepEqual(ids(), [20], "la tarjeta se conserva");
  assert.ok(sinConf(20), "estado explícito «sin confirmar»");
  assert.match(sinConf(20)!.textContent ?? "", /No pudimos confirmar el resultado de la eliminación/);
  assert.ok(!afirmaEliminado(), "no afirma que se eliminó");
  assert.ok(!afirmaNoEliminado(), "no afirma que NO se eliminó");
  assert.equal((eliminarBtn(20) as HTMLButtonElement).disabled, true, "no se repite el borrado mientras se ignore el resultado");
  assert.equal(llamadas("eliminarSoporteRechazado").length, 1);
  assert.equal(verificaciones().length, 1, "sin bucles de reintento");
  assert.ok(boton(/Comprobar estado/), "solo se ofrece comprobarlo");
});

test("la acción nunca se ejecutó y la verificación falla (ok:false): igual de DESCONOCIDO — ninguna de las dos afirmaciones", async () => {
  R.eliminarSoporteRechazado = perdida; R.verificarSoporteRechazado = async () => ({ ok: false, error: "No se pudo comprobar el estado del soporte." });
  dom.window.confirm = () => true;
  await montar(h(SoportesPago, props(dos.slice(0, 1))));
  await clic(eliminarBtn(20));
  assert.ok(sinConf(20));
  assert.ok(!afirmaEliminado() && !afirmaNoEliminado());
  assert.deepEqual(ids(), [20]);
});

test("props viejas/nuevas NO son evidencia: con la verificación fallida, ni el id presente («sigue») ni su ausencia en props nuevas («eliminado») cambian el estado a una afirmación", async () => {
  R.eliminarSoporteRechazado = perdida; R.verificarSoporteRechazado = async () => ({ ok: false, error: "x" });
  dom.window.confirm = () => true;
  await montar(h(SoportesPago, props(dos)));
  await clic(eliminarBtn(20));
  assert.ok(sinConf(20)); assert.ok(!afirmaNoEliminado(), "props viejas (id presente) no prueban «no eliminado»");
  // llegan props NUEVAS sin el id 20 (p. ej. una corrección concurrente o un borrado): sigue sin confirmar, no se dice «eliminado».
  await act(async () => { root!.render(h(SoportesPago, props(dos.slice(1))) as never); });
  assert.deepEqual(ids(), [21]);
  assert.ok(sinConf(20), "el resultado sigue desconocido, ahora fuera de la lista");
  assert.ok(!afirmaEliminado(), "la ausencia del id en la lista no prueba el borrado");
  assert.equal(verificaciones().length, 1, "las props nuevas no disparan verificaciones ni reintentos");
});

test("«Comprobar estado» (acción de la persona, una consulta): tras fallar, una verificación OK «eliminado» confirma y quita la tarjeta; «pendiente» devuelve el botón de eliminar", async () => {
  R.eliminarSoporteRechazado = perdida; let n = 0;
  R.verificarSoporteRechazado = async () => (++n === 1 ? { ok: false, error: "x" } : n === 2 ? { ok: true, estado: "pendiente" } : { ok: true, estado: "eliminado" });
  dom.window.confirm = () => true;
  await montar(h(SoportesPago, props(dos.slice(0, 1))));
  await clic(eliminarBtn(20));
  assert.ok(sinConf(20));
  await clic(boton(/Comprobar estado/)!);
  assert.equal(sinConf(20), null);
  assert.match(alertas(), /no se eliminó/);
  assert.equal((eliminarBtn(20) as HTMLButtonElement).disabled, false, "verificado «pendiente»: se puede volver a eliminar");
  await clic(eliminarBtn(20));   // la acción sigue perdiéndose; la verificación (3.ª) ya confirma el borrado
  assert.deepEqual(ids(), []);
  assert.match(texto(), /Confirmado con el servidor: el soporte «comprobante\.pdf» se eliminó\./);
  assert.equal(n, 3);
});

test("corrección CONCURRENTE: el id sale de la lista de pendientes porque se CORRIGIÓ, no porque se borrara — la verificación «corregido» lo dice y nunca afirma un borrado", async () => {
  R.eliminarSoporteRechazado = perdida; R.verificarSoporteRechazado = async () => ({ ok: true, estado: "corregido" });
  dom.window.confirm = () => true;
  await montar(h(SoportesPago, props(dos)));
  await clic(eliminarBtn(20));
  assert.deepEqual(ids(), [21]);
  assert.match(texto(), /ya tiene su corrección; no se eliminó/);
  assert.ok(!/se eliminó\./.test(texto().replace(/no se eliminó\./g, "")), "no afirma borrado");
});

test("verificación «no-disponible» (aceptado/archivado/ajeno): no se confirma ningún borrado y la tarjeta deja de ofrecerse como pendiente", async () => {
  R.eliminarSoporteRechazado = perdida; R.verificarSoporteRechazado = async () => ({ ok: true, estado: "no-disponible" });
  dom.window.confirm = () => true;
  await montar(h(SoportesPago, props(dos.slice(0, 1))));
  await clic(eliminarBtn(20));
  assert.deepEqual(ids(), []);
  assert.match(alertas(), /no se confirmó que se haya eliminado/);
  assert.ok(!afirmaEliminado());
});

test("la respuesta definitiva de error del servidor NO dispara verificación (solo la respuesta perdida)", async () => {
  R.eliminarSoporteRechazado = async () => ({ ok: false, error: "No se pudo eliminar el archivo. Inténtalo de nuevo." });
  R.verificarSoporteRechazado = async () => ({ ok: true, estado: "eliminado" });
  dom.window.confirm = () => true;
  await montar(h(SoportesPago, props(dos.slice(0, 1))));
  await clic(eliminarBtn(20));
  assert.equal(verificaciones().length, 0);
  assert.deepEqual(ids(), [20]);
});
