// R23-1 (auditoría de seguridad de pruebas, dic-2026) — Guardia de identidad para los recorridos de
// navegador real de `localreview/` (revision_comun.mjs, humo_revision_102.mjs y similares). `REV_APP`
// (variable de entorno) y el argumento posicional de URL de `humo_revision_102.mjs` aceptaban CUALQUIER
// http(s) sin validar — un valor copiado por error (owner TEST, staging, producción) habría navegado el
// navegador real y enviado el formulario de login de verdad contra ese destino. `guardia_red_review.cjs`
// (precargado en los procesos de la app local, NO en estos scripts de Playwright que la navegan desde
// afuera) ya bloquea sockets TCP salientes no-loopback a nivel de red — esta guardia cierra la ventana
// correspondiente a nivel de aplicación, ANTES de cualquier `page.goto`/login/envío de formulario.
export function exigirAppLocal(url) {
  if (!url || typeof url !== "string") {
    throw new Error("exigirAppLocal: falta la URL de la app a recorrer — abortado (fallo cerrado); nunca se abrió un navegador.");
  }
  let analizada;
  try {
    analizada = new URL(url);
  } catch {
    throw new Error(`exigirAppLocal: "${url}" no es una URL válida — abortado (fallo cerrado).`);
  }
  const host = analizada.hostname.toLowerCase();
  const esLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  if (!esLoopback) {
    throw new Error(
      `exigirAppLocal: "${url}" NO es loopback (host="${host}") — podría ser owner TEST, staging o producción. ` +
      `Este recorrido inicia sesión de verdad y navega el navegador real; nunca puede apuntar a un destino alojado. ` +
      `Abortado (fallo cerrado); nunca se abrió un navegador ni se envió ninguna petición.`,
    );
  }
  return analizada;
}
