// Stub de "@/app/(dashboard)/dashboard/reservar/actions" para las pruebas de
// interacción React (cargadas por pruebas/support/reactLoader.mjs). El
// archivo real es "use server" y termina importando `next/headers` (contexto
// de request de Next) — fuera de un servidor Next real eso no resuelve.
//
// `buscarHoteles` es CONFIGURABLE (`__setBuscarHoteles`): la prueba de
// `Resultado` (pruebas/resultadoInteraccion.react.ts) nunca la llama —
// `Resultado` no ejercita el FORMULARIO de búsqueda, solo pinta una tarjeta
// ya liquidada — así que por defecto sigue lanzando (si algo la invocara sin
// querer, se nota). La prueba del formulario en sí
// (pruebas/buscadorBookingDestinoInteraccion.react.ts) SÍ necesita observar
// qué se le manda (destino/adultos/etc.) al hacer clic en "Buscar hoteles",
// así que instala una implementación real (una spy que resuelve con un
// fixture) antes de disparar esa búsqueda.
let implBuscarHoteles = null;
export function __setBuscarHoteles(fn) {
  implBuscarHoteles = fn;
}
export async function buscarHoteles(input) {
  if (implBuscarHoteles) return implBuscarHoteles(input);
  throw new Error("buscarHoteles: no implementado en el stub de pruebas — instala una implementación con __setBuscarHoteles si tu prueba SÍ ejercita el buscador");
}
export async function cotizarPorFechas(...args) {
  if (globalThis.__cotizarPorFechasFake) return globalThis.__cotizarPorFechasFake(...args);
  throw new Error("cotizarPorFechas: no implementado en el stub de pruebas");
}
// CONFIGURABLE (`__setBuscarReceptivos`) — mismo criterio que
// `buscarHoteles`: por defecto lanza; la prueba de interacción de
// `BuscadorReceptivos` instala una implementación antes de ejercitar su
// botón "Buscar receptivos".
let implBuscarReceptivos = null;
export function __setBuscarReceptivos(fn) {
  implBuscarReceptivos = fn;
}
export async function buscarReceptivos(input) {
  if (implBuscarReceptivos) return implBuscarReceptivos(input);
  throw new Error("buscarReceptivos: no implementado en el stub de pruebas — instala una implementación con __setBuscarReceptivos si tu prueba SÍ ejercita el buscador");
}
// CONFIGURABLE (`__setConvertirCotizacionCarrito`) — la usa la vista previa
// de la conversión del carrito (ConvertirCarritoBtn). Por defecto lanza.
let implConvertirCotizacionCarrito = null;
export function __setConvertirCotizacionCarrito(fn) {
  implConvertirCotizacionCarrito = fn;
}
export async function convertirCotizacionCarrito(id, opts) {
  if (implConvertirCotizacionCarrito) return implConvertirCotizacionCarrito(id, opts);
  throw new Error("convertirCotizacionCarrito: no implementado en el stub de pruebas — instala una implementación con __setConvertirCotizacionCarrito");
}

// #461 — interés anónimo en una cotización de programa / solicitud B2B-directa (importado por
// components/programas/InteresCotizacionPrograma.tsx desde /cot/[token]). CONFIGURABLE (mismo criterio que
// buscarHoteles/buscarReceptivos arriba): por defecto devuelve un error (ninguna prueba de rutas lo ejercita);
// la prueba de texto honesto de InteresCotizacionPrograma (ronda 8) instala implementaciones concretas.
let implRegistrarInteres = null;
export function __setRegistrarInteres(fn) {
  implRegistrarInteres = fn;
}
export async function registrarInteresCotizacionPrograma(...args) {
  if (implRegistrarInteres) return implRegistrarInteres(...args);
  return { ok: false, error: "stub" };
}
let implResolverOrigenInteres = null;
export function __setResolverOrigenInteres(fn) {
  implResolverOrigenInteres = fn;
}
export async function resolverOrigenInteresCotizacionPrograma(...args) {
  if (implResolverOrigenInteres) return implResolverOrigenInteres(...args);
  return "visitante";
}
