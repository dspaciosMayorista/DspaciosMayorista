// ─────────────────────────────────────────────────────────────────────────
// Ficha común de una página de tipo 'destino'.
//
// Única fuente de verdad del contenido y de las reglas de "obligatorio" para
// una página de destino: la usan por igual el formulario del CMS
// (app/cms/editors/DestinoForm.tsx), la Server Action que guarda
// (app/cms/actions.ts → guardarFichaDestino) y la plantilla pública
// (components/sitio/secciones/DestinoTemplate.jsx). Sin esto, cada lugar
// podía definir "obligatorio" de una forma distinta.
//
// Se sigue guardando en las MISMAS secciones (`hero` / `plan` / `texto` /
// `aviso`, migración 079) — no hay migración nueva. El orden de aparición en
// la página pública lo fija SIEMPRE la plantilla, nunca el campo `orden`
// guardado en cada fila.
// ─────────────────────────────────────────────────────────────────────────

export type FichaDestino = {
  heroImagen: string;
  heroSubtitulo: string;
  incluye: string[];
  noIncluye: string[];
  textoTitulo: string;
  textoCuerpo: string;
  aviso: string;
};

// Valores que hoy son 100% uniformes en las 18 páginas de destino ya
// publicadas (ver inventario) — se estandarizan en vez de pedirlos en el
// formulario.
export const INCLUYE_TITULO = "EL PLAN INCLUYE:";
export const NO_INCLUYE_TITULO = "EL PLAN NO INCLUYE:";
export const HERO_CTA_TEXTO = "Cotizar";
export const HERO_CTA_URL = "/tarifario";

export function fichaVacia(): FichaDestino {
  return {
    heroImagen: "",
    heroSubtitulo: "",
    incluye: [],
    noIncluye: [],
    textoTitulo: "",
    textoCuerpo: "",
    aviso: "",
  };
}

// Forma mínima de una fila de `web_secciones` que necesita este módulo — sin
// importar el tipo real (Database/SeccionRow) para que este archivo no
// dependa de nada server-only y pueda usarse tanto en el cliente (formulario)
// como en el servidor (Server Action) y en la plantilla pública.
export type SeccionMinima = { tipo: string; datos: unknown };

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function arrStr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

// Lee la ficha desde las secciones de la página (toma la PRIMERA de cada
// tipo; una página de destino bien formada tiene a lo sumo una de cada una).
export function extraerFichaDestino(secciones: SeccionMinima[]): FichaDestino {
  const hero = obj(secciones.find((s) => s.tipo === "hero")?.datos);
  const plan = obj(secciones.find((s) => s.tipo === "plan")?.datos);
  const texto = obj(secciones.find((s) => s.tipo === "texto")?.datos);
  const aviso = obj(secciones.find((s) => s.tipo === "aviso")?.datos);
  return {
    heroImagen: str(hero.imagen),
    heroSubtitulo: str(hero.subtitulo),
    incluye: arrStr(plan.incluye),
    noIncluye: arrStr(plan.no_incluye),
    textoTitulo: str(texto.titulo),
    textoCuerpo: str(texto.cuerpo),
    aviso: str(aviso.texto),
  };
}

export type ErroresFichaDestino = Partial<
  Record<"heroImagen" | "incluye" | "noIncluye" | "textoTitulo" | "textoCuerpo", string>
>;

// Campos obligatorios de la ficha común: imagen del hero, al menos un ítem en
// incluye/no incluye, y título + cuerpo de actividades. El aviso es siempre
// opcional (si no se escribe, la página de destino simplemente no lo muestra).
export function validarFichaDestino(input: FichaDestino): ErroresFichaDestino {
  const errores: ErroresFichaDestino = {};
  if (!input.heroImagen.trim())
    errores.heroImagen = "La imagen de fondo del hero es obligatoria.";
  if (input.incluye.filter((x) => x.trim()).length === 0)
    errores.incluye = "Agrega al menos un ítem en “El plan incluye”.";
  if (input.noIncluye.filter((x) => x.trim()).length === 0)
    errores.noIncluye = "Agrega al menos un ítem en “El plan no incluye”.";
  if (!input.textoTitulo.trim())
    errores.textoTitulo = "El título de actividades es obligatorio.";
  if (!input.textoCuerpo.trim())
    errores.textoCuerpo = "El cuerpo de actividades es obligatorio.";
  return errores;
}

export function fichaEsValida(input: FichaDestino): boolean {
  return Object.keys(validarFichaDestino(input)).length === 0;
}

// Decide, para UNA página, si debe publicarse/editarse con la ficha común
// (DestinoTemplate/DestinoForm) o seguir con el lienzo libre de siempre
// (SeccionRenderer genérico/LienzoVivo). Única fuente de verdad del
// interruptor — la usan por igual la plantilla pública (PaginaRenderer) y el
// CMS (CmsClient), así nunca pueden quedar desincronizados sobre qué página
// está "activa". Recibe `tipo`/`activa` sueltos (no un objeto) a propósito:
// el llamador público lee de `Pagina` (camelCase, `fichaDestinoActiva`) y el
// del CMS de la fila cruda de Supabase (snake_case, `ficha_destino_activa`) —
// esta función no necesita saber cuál de las dos formas tiene cada uno.
// Páginas no-'destino', o sin el flag (incluido el fallback estático, que
// nunca trae esta columna), siempre caen al camino de siempre.
export function usaPlantillaDestino(tipo: string, activa: boolean | null | undefined): boolean {
  return tipo === "destino" && !!activa;
}

// ─────────────────────────────────────────────────────────────────────────
// Contrato del mensaje postMessage entre DestinoForm (padre, el formulario) y
// /vista-previa-destino (hijo, dentro de un <iframe>) — así ambos lados
// comparten la MISMA forma sin duplicarla, y se puede probar sin DOM real.
//
// El hijo nunca lee la base ni ninguna Server Action: solo renderiza lo que
// recibe por mensaje. Por construcción, lo que se ve ahí es SIEMPRE el
// borrador en memoria del formulario — nunca puede confundirse con lo
// publicado, porque no tiene ningún camino para leerlo.
// ─────────────────────────────────────────────────────────────────────────
export const MSG_PREVIEW_LISTO = "destino-preview-listo" as const;
export const MSG_PREVIEW_DATOS = "destino-preview-datos" as const;

export type MensajePreviewDatos = {
  tipo: typeof MSG_PREVIEW_DATOS;
  titulo: string;
  ficha: FichaDestino;
  config: unknown;
};

export function construirMensajePreview(
  titulo: string,
  ficha: FichaDestino,
  config: unknown
): MensajePreviewDatos {
  return { tipo: MSG_PREVIEW_DATOS, titulo, ficha, config };
}

export function esMensajePreviewListo(data: unknown): boolean {
  return !!data && typeof data === "object" && (data as { tipo?: unknown }).tipo === MSG_PREVIEW_LISTO;
}

export function esMensajePreviewDatos(data: unknown): data is MensajePreviewDatos {
  return (
    !!data &&
    typeof data === "object" &&
    (data as { tipo?: unknown }).tipo === MSG_PREVIEW_DATOS &&
    typeof (data as { titulo?: unknown }).titulo === "string" &&
    !!(data as { ficha?: unknown }).ficha
  );
}

// Autoriza un `MessageEvent` en los DOS sentidos: el origen (mismo-origen,
// nunca "*") Y la VENTANA emisora exacta (`event.source`) — no solo que diga
// venir del origen correcto. Sin el segundo chequeo, cualquier otra pestaña u
// otra ventana del MISMO origen (ej. otra pestaña del propio /cms) podría
// mandarle al hijo un mensaje de datos falso (cambiando lo que ve la vista
// previa) o mandarle al padre un "listo" falso (para que le reenvíe el
// borrador) — el origen por sí solo no distingue ESA ventana de cualquier
// otra abierta al mismo sitio. `fuenteEsperada` nulo/indefinido SIEMPRE
// rechaza (fail-closed: sin una ventana conocida contra la que comparar, no
// hay nada que autorizar).
export function mensajeAutorizado(
  origenRecibido: string,
  origenEsperado: string,
  fuenteRecibida: unknown,
  fuenteEsperada: unknown
): boolean {
  return (
    fuenteEsperada != null &&
    origenRecibido === origenEsperado &&
    fuenteRecibida === fuenteEsperada
  );
}
