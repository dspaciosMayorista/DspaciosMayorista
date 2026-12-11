import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  extraerFichaDestino,
  validarFichaDestino,
  fichaEsValida,
  fichaVacia,
  usaPlantillaDestino,
  construirMensajePreview,
  esMensajePreviewListo,
  esMensajePreviewDatos,
  mensajeAutorizado,
  MSG_PREVIEW_DATOS,
  MSG_PREVIEW_LISTO,
  INCLUYE_TITULO,
  NO_INCLUYE_TITULO,
} from "../lib/sitio/destinoFicha.ts";

// ─────────────────────────────────────────────────────────────────────────
// `lib/sitio/destinoFicha.ts` es la única fuente de verdad del contenido y de
// las reglas de "obligatorio" para una página de destino — la comparten el
// formulario del CMS (DestinoForm), la Server Action que guarda
// (guardarFichaDestino) y la plantilla pública (DestinoTemplate). Estas
// pruebas fijan ese contrato con datos reales tomados de producción
// (Cartagena: ficha estándar; San Andrés: con aviso destacado) para que un
// cambio futuro en la extracción o en la validación no lo rompa en silencio.
// ─────────────────────────────────────────────────────────────────────────

describe("extraerFichaDestino", () => {
  test("lee hero/plan/texto reales (forma de Cartagena, sin aviso)", () => {
    const secciones = [
      {
        tipo: "hero",
        datos: { titulo: "Cartagena", subtitulo: "", imagen: "https://cdn/cartagena.webp", cta_texto: "Cotizar", cta_url: "/tarifario" },
      },
      {
        tipo: "plan",
        datos: {
          incluye_titulo: INCLUYE_TITULO,
          incluye: ["Tiquetes aéreos ida y regreso.", "Traslados aeropuerto–hotel–aeropuerto."],
          no_incluye_titulo: NO_INCLUYE_TITULO,
          no_incluye: ["Gastos personales."],
        },
      },
      {
        tipo: "texto",
        datos: { titulo: "Actividades Imperdibles en Cartagena:", cuerpo: "1. Recorre la Ciudad Amurallada." },
      },
    ];

    const ficha = extraerFichaDestino(secciones);
    assert.equal(ficha.heroImagen, "https://cdn/cartagena.webp");
    assert.equal(ficha.heroSubtitulo, "");
    assert.deepEqual(ficha.incluye, ["Tiquetes aéreos ida y regreso.", "Traslados aeropuerto–hotel–aeropuerto."]);
    assert.deepEqual(ficha.noIncluye, ["Gastos personales."]);
    assert.equal(ficha.textoTitulo, "Actividades Imperdibles en Cartagena:");
    assert.equal(ficha.textoCuerpo, "1. Recorre la Ciudad Amurallada.");
    assert.equal(ficha.aviso, ""); // sin sección aviso → cadena vacía, nunca null/undefined
  });

  test("lee el aviso cuando existe (caso San Andrés)", () => {
    const secciones = [
      { tipo: "hero", datos: { imagen: "https://cdn/san-andres.webp" } },
      { tipo: "aviso", datos: { texto: "La Tarjeta de Turismo se paga aparte." } },
    ];
    const ficha = extraerFichaDestino(secciones);
    assert.equal(ficha.aviso, "La Tarjeta de Turismo se paga aparte.");
  });

  test("una página sin plan/texto (placeholder, ej. destinos internacionales sin montar) no revienta: todo queda vacío", () => {
    const secciones = [{ tipo: "hero", datos: { titulo: "Europa", imagen: "" } }];
    const ficha = extraerFichaDestino(secciones);
    assert.equal(ficha.heroImagen, "");
    assert.deepEqual(ficha.incluye, []);
    assert.deepEqual(ficha.noIncluye, []);
    assert.equal(ficha.textoTitulo, "");
    assert.equal(ficha.textoCuerpo, "");
  });

  test("datos corruptos (no objeto, arrays con tipos mixtos) nunca lanzan — todo se degrada a vacío", () => {
    const secciones = [
      { tipo: "hero", datos: "no-es-un-objeto" },
      { tipo: "plan", datos: { incluye: ["ok", 5, null, "otro"], no_incluye: null } },
      { tipo: "texto", datos: null },
    ];
    const ficha = extraerFichaDestino(secciones as never);
    assert.equal(ficha.heroImagen, "");
    assert.deepEqual(ficha.incluye, ["ok", "otro"]);
    assert.deepEqual(ficha.noIncluye, []);
  });
});

describe("validarFichaDestino / fichaEsValida", () => {
  test("la ficha vacía falla con los 5 campos obligatorios", () => {
    const errores = validarFichaDestino(fichaVacia());
    assert.equal(Object.keys(errores).length, 5);
    assert.ok(errores.heroImagen);
    assert.ok(errores.incluye);
    assert.ok(errores.noIncluye);
    assert.ok(errores.textoTitulo);
    assert.ok(errores.textoCuerpo);
    assert.equal(fichaEsValida(fichaVacia()), false);
  });

  test("una ficha completa sin aviso es válida (el aviso NUNCA es obligatorio)", () => {
    const ficha = {
      heroImagen: "https://cdn/x.webp",
      heroSubtitulo: "",
      incluye: ["Algo"],
      noIncluye: ["Otra cosa"],
      textoTitulo: "Actividades",
      textoCuerpo: "Cuerpo",
      aviso: "",
    };
    assert.deepEqual(validarFichaDestino(ficha), {});
    assert.equal(fichaEsValida(ficha), true);
  });

  test("ítems en blanco no cuentan: una lista con solo espacios sigue siendo obligatoria", () => {
    const ficha = {
      heroImagen: "https://cdn/x.webp",
      heroSubtitulo: "",
      incluye: ["   ", ""],
      noIncluye: ["Algo"],
      textoTitulo: "T",
      textoCuerpo: "C",
      aviso: "",
    };
    const errores = validarFichaDestino(ficha);
    assert.ok(errores.incluye);
    assert.equal(errores.noIncluye, undefined);
  });
});

describe("usaPlantillaDestino — interruptor del piloto (migración 359)", () => {
  test("solo true cuando tipo='destino' Y el flag está activo", () => {
    assert.equal(usaPlantillaDestino("destino", true), true);
    assert.equal(usaPlantillaDestino("destino", false), false);
    assert.equal(usaPlantillaDestino("destino", null), false);
    assert.equal(usaPlantillaDestino("destino", undefined), false);
  });

  test("nunca true para otro tipo, aunque el flag viniera en true (no debería pasar, pero no debe confundir)", () => {
    assert.equal(usaPlantillaDestino("nosotros", true), false);
    assert.equal(usaPlantillaDestino("generica", true), false);
  });
});

describe("Contrato postMessage de la vista previa en vivo (DestinoForm <-> /vista-previa-destino)", () => {
  const ficha = { ...fichaVacia(), heroImagen: "https://cdn/x.webp" };

  test("construirMensajePreview arma la forma exacta que espera el hijo", () => {
    const msg = construirMensajePreview("San Andrés", ficha, { whatsappNumero: "123" });
    assert.deepEqual(msg, { tipo: MSG_PREVIEW_DATOS, titulo: "San Andrés", ficha, config: { whatsappNumero: "123" } });
  });

  test("esMensajePreviewListo reconoce SOLO el mensaje de 'listo' del hijo", () => {
    assert.equal(esMensajePreviewListo({ tipo: MSG_PREVIEW_LISTO }), true);
    assert.equal(esMensajePreviewListo({ tipo: MSG_PREVIEW_DATOS }), false);
    assert.equal(esMensajePreviewListo(null), false);
    assert.equal(esMensajePreviewListo("algo que no es un objeto"), false);
    assert.equal(esMensajePreviewListo({}), false);
  });

  test("esMensajePreviewDatos reconoce SOLO un mensaje de datos bien formado", () => {
    const msg = construirMensajePreview("Cartagena", ficha, null);
    assert.equal(esMensajePreviewDatos(msg), true);
    assert.equal(esMensajePreviewDatos({ tipo: MSG_PREVIEW_DATOS, titulo: "X" }), false); // sin ficha
    assert.equal(esMensajePreviewDatos({ tipo: MSG_PREVIEW_DATOS, ficha }), false); // sin titulo
    assert.equal(esMensajePreviewDatos({ tipo: MSG_PREVIEW_LISTO, titulo: "X", ficha }), false); // tipo equivocado
    assert.equal(esMensajePreviewDatos(null), false);
    assert.equal(esMensajePreviewDatos(42), false);
  });
});

describe("mensajeAutorizado — valida origen Y ventana emisora exacta, en los dos sentidos", () => {
  // Objetos cualquiera que representan "ventanas" distintas — mensajeAutorizado solo
  // compara identidad (===), nunca necesita un Window real de verdad.
  const ventanaPropia = { nombre: "iframe-propio" };
  const otraVentana = { nombre: "otra-pestana-mismo-origen" };
  const ORIGEN = "https://app.ejemplo.test";
  const OTRO_ORIGEN = "https://atacante.test";

  test("acepta: origen correcto Y exactamente la ventana esperada", () => {
    assert.equal(mensajeAutorizado(ORIGEN, ORIGEN, ventanaPropia, ventanaPropia), true);
  });

  test("rechaza: origen correcto pero OTRA ventana del mismo origen (el caso que motiva este chequeo)", () => {
    assert.equal(mensajeAutorizado(ORIGEN, ORIGEN, otraVentana, ventanaPropia), false);
  });

  test("rechaza: ventana correcta pero origen equivocado", () => {
    assert.equal(mensajeAutorizado(OTRO_ORIGEN, ORIGEN, ventanaPropia, ventanaPropia), false);
  });

  test("rechaza: ni el origen ni la ventana coinciden", () => {
    assert.equal(mensajeAutorizado(OTRO_ORIGEN, ORIGEN, otraVentana, ventanaPropia), false);
  });

  test("fail-closed: sin una ventana esperada conocida (null/undefined), SIEMPRE rechaza — incluso con el origen correcto", () => {
    assert.equal(mensajeAutorizado(ORIGEN, ORIGEN, ventanaPropia, null), false);
    assert.equal(mensajeAutorizado(ORIGEN, ORIGEN, ventanaPropia, undefined), false);
  });

  test("rechaza si la propia fuente recibida es null/undefined (no hay 'event.source' que comparar)", () => {
    assert.equal(mensajeAutorizado(ORIGEN, ORIGEN, null, ventanaPropia), false);
    assert.equal(mensajeAutorizado(ORIGEN, ORIGEN, undefined, ventanaPropia), false);
  });
});
