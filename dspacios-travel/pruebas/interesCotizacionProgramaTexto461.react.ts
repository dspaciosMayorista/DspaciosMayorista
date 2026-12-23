// #461 (corrección Codex, dic-2026 — ronda 8) — Auditoría corregida: `registrarInteresCotizacionPrograma`
// descartaba `RPC.notificados`, mientras `InteresCotizacionPrograma` SIEMPRE afirmaba que un asesor fue avisado
// o lo está gestionando, sin importar el resultado real. Esta prueba MONTA el componente real (react-dom + jsdom,
// mismo patrón que pruebas/resultadoInteraccion.react.ts), con `registrarInteresCotizacionPrograma` CONFIGURABLE
// (pruebas/support/stubs/reservarActionsStub.mjs), y verifica:
//   1. notificados=0 NUNCA renderiza "Avisamos" ni promete una gestión activa.
//   2. notificados>0 renderiza la confirmación correspondiente.
//   3. Una solicitud DUPLICADA (ya_solicitada/ya_registrado) reconoce la existente sin afirmar un aviso nuevo.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
// @ts-expect-error -- asignación deliberada de globals de jsdom, igual que resultadoInteraccion.react.ts.
global.window = dom.window;
global.document = dom.window.document;
Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true });
global.HTMLElement = dom.window.HTMLElement;
global.localStorage = dom.window.localStorage;
global.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0) as unknown as number;
global.cancelAnimationFrame = (id: number) => clearTimeout(id);
(global as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { act } = React;
const { InteresCotizacionPrograma } = await import("../components/programas/InteresCotizacionPrograma.tsx");
const { __setRegistrarInteres, __setResolverOrigenInteres } = await import("./support/stubs/reservarActionsStub.mjs");
const h = React.createElement;

function esperar(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

describe("InteresCotizacionPrograma — texto honesto según notificados (ronda 8)", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  before(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });
  after(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function montarYEnviar(origen: "b2b_directo" | "visitante", resultado: { estado: string; notificados: number }) {
    __setResolverOrigenInteres(async () => origen);
    __setRegistrarInteres(async () => ({ ok: true, origen, estado: resultado.estado, notificados: resultado.notificados }));
    root = createRoot(container);
    await act(async () => {
      root.render(h(InteresCotizacionPrograma, { token: "11111111-1111-4111-8111-111111111111" }));
      await esperar(20);
    });
    const boton = [...container.querySelectorAll("button")].find((b) => /Pedir confirmación|Me interesa/.test(b.textContent ?? ""));
    assert.ok(boton, "debe existir el botón de envío");
    await act(async () => {
      boton!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
      await esperar(20);
    });
    const texto = container.querySelector('[data-testid="interes-confirmado"]')?.textContent ?? "";
    act(() => root.unmount());
    container.innerHTML = "";
    return texto;
  }

  test("1) B2B-directo, NUEVA solicitud, notificados=0 — NUNCA dice 'Avisamos' ni promete gestión activa", async () => {
    const texto = await montarYEnviar("b2b_directo", { estado: "solicitada", notificados: 0 });
    assert.doesNotMatch(texto, /Avisamos/i, `no debe decir "Avisamos" con 0 destinatarios reales: "${texto}"`);
    assert.doesNotMatch(texto, /confirme y convierta|la está gestionando|un asesor te contactará/i, `no debe prometer una gestión activa sin destinatarios: "${texto}"`);
    assert.match(texto, /Solicitud de contrato registrada/i);
    assert.match(texto, /aún no hay responsables configurados/i);
  });

  test("1b) visitante, NUEVA solicitud, notificados=0 — NUNCA dice 'Avisamos' ni promete gestión activa", async () => {
    const texto = await montarYEnviar("visitante", { estado: "registrado", notificados: 0 });
    assert.doesNotMatch(texto, /Avisamos/i, `no debe decir "Avisamos" con 0 destinatarios reales: "${texto}"`);
    assert.doesNotMatch(texto, /un asesor te contactará/i);
    assert.match(texto, /interés quedó registrado/i);
    assert.match(texto, /no hay responsables configurados/i);
  });

  test("2) B2B-directo, NUEVA solicitud, notificados>0 — SÍ confirma el aviso real", async () => {
    const texto = await montarYEnviar("b2b_directo", { estado: "solicitada", notificados: 3 });
    assert.match(texto, /Solicitud de contrato registrada\. Avisamos a D'spacios\./);
  });

  test("2b) visitante, NUEVA solicitud, notificados>0 — SÍ confirma el aviso real", async () => {
    const texto = await montarYEnviar("visitante", { estado: "registrado", notificados: 2 });
    assert.match(texto, /¡Listo! Avisamos a un asesor para que te contacte\./);
  });

  test("3) B2B-directo, DUPLICADA (ya_solicitada) — reconoce la existente, NUNCA afirma un aviso nuevo ni gestión activa", async () => {
    // El RPC devuelve "ya_solicitada", pero `registrarInteresCotizacionPrograma` YA lo colapsa a "ya_registrado"
    // antes de devolverlo al cliente (ver reservar/actions.ts) — el mock de la acción debe reproducir ESO, no el
    // estado crudo del RPC, o la prueba estaría simulando un contrato que la acción real nunca cumple.
    const texto = await montarYEnviar("b2b_directo", { estado: "ya_registrado", notificados: 5 });
    assert.doesNotMatch(texto, /Avisamos/i, `una duplicada NUNCA debe afirmar un aviso NUEVO, aunque notificados>0 de la solicitud original: "${texto}"`);
    assert.doesNotMatch(texto, /la está gestionando|confirme y convierta/i);
    assert.match(texto, /Ya habías solicitado este contrato y la cotización no ha cambiado desde entonces\./);
  });

  test("3b) visitante, DUPLICADA (ya_registrado) — reconoce el interés existente, NUNCA afirma un aviso nuevo", async () => {
    const texto = await montarYEnviar("visitante", { estado: "ya_registrado", notificados: 5 });
    assert.doesNotMatch(texto, /Avisamos/i);
    assert.doesNotMatch(texto, /un asesor te contactará/i);
    assert.match(texto, /Ya habíamos registrado tu interés anteriormente\./);
  });
});
