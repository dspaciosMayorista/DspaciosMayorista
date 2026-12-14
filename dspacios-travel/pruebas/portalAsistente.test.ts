import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { clasificarIntencion, extraerNumero } from "../lib/portal/asistente/interpretar.ts";
import { emparejarFaq } from "../lib/portal/asistente/faq.ts";
import { responderAsistente, type ServiciosAsistente } from "../lib/portal/asistente/router.ts";
import type { CotizacionResumen, FaqAprobada, IdentidadPortal, SoporteResumen } from "../lib/portal/asistente/contrato.ts";

// Primer corte del asistente del Portal B2B (diseño, ver docs/futuro/portal-b2b-asistente.md).
// Estas pruebas demuestran, con datos sintéticos y SIN base de datos, que el router:
//   1. nunca deriva identidad ni permiso del texto del chat;
//   2. para "cotizaciones propias"/"soportes propios" solo puede ver lo que el servicio YA
//      autorizó para esa identidad — un número ajeno mencionado en el chat no abre nada;
//   3. responde "sin_coincidencia" en vez de inventar cuando no hay fuente aprobada;
//   4. al pedir asesor, nunca promete que alguien está disponible ahora mismo.

describe("clasificarIntencion / extraerNumero (puras)", () => {
  test("asesor, cotizaciones, soportes y faq se distinguen por palabra clave", () => {
    assert.equal(clasificarIntencion("quiero hablar con un asesor"), "asesor");
    assert.equal(clasificarIntencion("como va mi cotización 1234"), "cotizaciones");
    assert.equal(clasificarIntencion("subí un soporte y no veo el estado"), "soportes");
    assert.equal(clasificarIntencion("como funciona el pago en cuotas"), "faq");
    assert.equal(clasificarIntencion("asdkjaslkdj"), "desconocida");
  });
  test("asesor gana si el mensaje también menciona cotización (más específico primero)", () => {
    assert.equal(clasificarIntencion("mi cotización pero prefiero hablar con un asesor"), "asesor");
  });
  test("extraerNumero toma el primer número de 2+ cifras; sin número, null", () => {
    assert.equal(extraerNumero("mi cotización 1234 por favor"), "1234");
    assert.equal(extraerNumero("hola, como estas"), null);
  });
});

describe("emparejarFaq (pura)", () => {
  const candidatas: FaqAprobada[] = [
    { id: 1, pregunta: "¿Cómo pago en cuotas?", respuesta: "Puedes pagar en cuotas desde Cartera.", palabrasClave: ["cuotas", "pago en cuotas"] },
    { id: 2, pregunta: "¿Qué es un soporte de pago?", respuesta: "Es el comprobante que subes para respaldar un abono.", palabrasClave: ["soporte", "comprobante"] },
  ];
  test("elige la candidata con más palabras clave encontradas", () => {
    assert.equal(emparejarFaq("¿cómo funciona el pago en cuotas?", candidatas)?.id, 1);
  });
  test("sin ninguna coincidencia, null (nunca inventa)", () => {
    assert.equal(emparejarFaq("¿a qué hora cierra el aeropuerto?", candidatas), null);
  });
  test("una fila aprobada con palabras_clave vacías nunca puede emparejar (por diseño)", () => {
    const sinPalabras: FaqAprobada[] = [{ id: 9, pregunta: "x", respuesta: "y", palabrasClave: [] }];
    assert.equal(emparejarFaq("x", sinPalabras), null);
  });
});

// ── Router: datos sintéticos de DOS identidades distintas ──────────────────
const ALIADO_A: IdentidadPortal = { userId: "a-user", email: "a@aliado.test", tenant: "mayorista", aliadoId: 10 };
const ALIADO_B: IdentidadPortal = { userId: "b-user", email: "b@aliado.test", tenant: "mayorista", aliadoId: 20 };
const ALIADO_C_OTRO_TENANT: IdentidadPortal = { userId: "c-user", email: "c@aliado.test", tenant: "minorista", aliadoId: 30 };

const COT_A: CotizacionResumen = { id: 1001, codigo: "COT-A1", estado: "abierta", destino: "SAN ANDRES", vigenciaHasta: "2026-12-31", numeroContrato: null };
const COT_B: CotizacionResumen = { id: 2002, codigo: "COT-B1", estado: "convertida", destino: "CARTAGENA", vigenciaHasta: null, numeroContrato: "00-9999" };
const SOP_A: SoporteResumen = { id: 501, numeroContrato: "00-0001", vigente: true, subidoEn: "2026-12-01" };
const SOP_B: SoporteResumen = { id: 602, numeroContrato: "00-0002", vigente: true, subidoEn: "2026-12-02" };
const FAQ_APROBADA: FaqAprobada = { id: 7, pregunta: "¿Cómo pago en cuotas?", respuesta: "Puedes pagar en cuotas desde Cartera.", palabrasClave: ["cuotas"] };

/** Fake de servicios: cada función SOLO devuelve lo de la identidad que recibe como parámetro — nunca lee el texto del chat ni una variable global compartida. */
function serviciosFake(opts: { pedirAsesor?: (id: IdentidadPortal) => void } = {}): ServiciosAsistente {
  const porUsuario: Record<string, { cot: CotizacionResumen[]; sop: SoporteResumen[] }> = {
    "a-user": { cot: [COT_A], sop: [SOP_A] },
    "b-user": { cot: [COT_B], sop: [SOP_B] },
    "c-user": { cot: [], sop: [] },
  };
  return {
    faqAprobadas: async () => [FAQ_APROBADA],
    cotizacionesPropias: async (id) => porUsuario[id.userId]?.cot ?? [],
    soportesPropios: async (id) => porUsuario[id.userId]?.sop ?? [],
    pedirAsesor: async (id) => void opts.pedirAsesor?.(id),
  };
}

describe("router: cotizaciones/soportes propios — nunca cruzan identidad", () => {
  test("aliado A ve SU cotización por número; aliado B con el MISMO mensaje ve la suya, nunca la de A", async () => {
    const servicios = serviciosFake();
    const rA = await responderAsistente(ALIADO_A, { texto: "cómo va mi cotización 1001" }, servicios);
    assert.match(rA.texto, /COT-A1/);
    assert.equal(rA.fuente, "cotizacion:1001");
    const rB = await responderAsistente(ALIADO_B, { texto: "cómo va mi cotización 1001" }, servicios);
    assert.doesNotMatch(rB.texto, /COT-A1/);
    assert.match(rB.texto, /No encontré la cotización 1001 entre las tuyas/);
  });
  test("el texto puede nombrar un número AJENO real: el router nunca confirma que existe, solo que no está entre las suyas", async () => {
    const servicios = serviciosFake();
    const r = await responderAsistente(ALIADO_B, { texto: "busco la cotización 1001" }, servicios); // 1001 es de A, no de B
    assert.match(r.texto, /No encontré la cotización 1001 entre las tuyas/);
    assert.doesNotMatch(r.texto, /SAN ANDRES/);
  });
  test("otro tenant sin cotizaciones/soportes: respuesta vacía honesta, no un error ni datos de otro", async () => {
    const servicios = serviciosFake();
    const r = await responderAsistente(ALIADO_C_OTRO_TENANT, { texto: "mis cotizaciones" }, servicios);
    assert.match(r.texto, /No tienes cotizaciones abiertas/);
  });
  test("soportes: mismo criterio — número ajeno no encontrado, nunca filtrado por el texto sino por la identidad", async () => {
    const servicios = serviciosFake();
    const r = await responderAsistente(ALIADO_A, { texto: "mi soporte 602" }, servicios); // 602 es de B
    assert.match(r.texto, /No encontré un soporte 602 entre los tuyos/);
  });
});

describe("router: traspaso a un asesor — nunca promete disponibilidad", () => {
  test("pide el traspaso CON la identidad real (nunca con algo del texto) y avisa que puede no haber nadie ahora", async () => {
    const vistos: IdentidadPortal[] = [];
    const servicios = serviciosFake({ pedirAsesor: (id) => vistos.push(id) });
    const r = await responderAsistente(ALIADO_A, { texto: "quiero hablar con un asesor" }, servicios);
    assert.deepEqual(vistos, [ALIADO_A]);
    assert.match(r.texto, /puede que no haya nadie disponible/i);
    assert.doesNotMatch(r.texto, /te responderá ahora|en línea|conectado/i);
  });
});

describe("router: FAQ — nunca inventa sin fuente aprobada", () => {
  test("coincidencia aprobada: responde con la fuente trazable", async () => {
    const servicios = serviciosFake();
    const r = await responderAsistente(ALIADO_A, { texto: "¿cómo pago en cuotas?" }, servicios);
    assert.equal(r.intencion, "faq");
    assert.equal(r.fuente, "faq:7");
  });
  test("sin coincidencia verificable: lo dice, no adivina, y ofrece el asesor como alternativa", async () => {
    const servicios = serviciosFake();
    const r = await responderAsistente(ALIADO_A, { texto: "¿a qué hora cierra el aeropuerto de San Andrés?" }, servicios);
    assert.equal(r.intencion, "desconocida");
    assert.equal(r.fuente, null);
    assert.match(r.texto, /No tengo una respuesta verificada/);
  });
});
