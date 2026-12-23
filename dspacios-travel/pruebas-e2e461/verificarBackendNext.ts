// R23-1 follow-up (seguimiento, dic-2026) — Extraído de `globalSetupE2E461.ts` para poder probarse con
// un espía de `fetch` (sin un navegador ni un servidor Next real) en
// `pruebas/e2e461TransportGuardsGuardia.test.ts`. El PostgREST desechable validado por
// `destinoE2E461.mjs` y el servidor Next real bajo prueba son DOS procesos independientes — validar uno
// no prueba nada del otro; esta función pide al propio servidor Next (vía
// `app/api/e2e461-diagnostico/route.ts`) qué backend tiene configurado y exige que coincida EXACTAMENTE
// con el destino ya validado, ANTES de que cualquier test navegue, haga login o envíe un formulario.
export const APP_ORIGEN = "http://localhost:3100";

// R23-1 defectos pendientes (seguimiento) — nunca volcar una URL completa (el backend reportado por el
// diagnóstico es una entrada externa) ni el `.message` de un error de `fetch` (puede repetir la URL
// completa con query/userinfo — comprobado con un marcador sintético). Solo origen SANEADO y `code`.
function origenSaneado(url: string | null): string {
  if (!url) return "(ninguno)";
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.hostname}${u.port ? ":" + u.port : ""}`;
  } catch {
    return "(url-invalida)";
  }
}
function codigoSeguro(e: unknown): string {
  const err = e as { code?: string; name?: string } | undefined;
  return err?.code ?? err?.name ?? "error de red desconocido";
}

export async function verificarBackendNextCoincide(destino: { url: string }, fetchImpl: typeof fetch = fetch): Promise<void> {
  let r;
  try {
    r = await fetchImpl(`${APP_ORIGEN}/api/e2e461-diagnostico`, { redirect: "manual" });
  } catch (e) {
    throw new Error(
      `globalSetupE2E461: no se pudo contactar ${APP_ORIGEN}/api/e2e461-diagnostico para confirmar el backend del servidor Next ` +
      `(${codigoSeguro(e)}) — abortado (fallo cerrado); ningún test navega ni envía un formulario sin esta confirmación.`,
    );
  }
  if (r.type === "opaqueredirect" || (r.status >= 300 && r.status < 400)) {
    throw new Error(`globalSetupE2E461: la verificación del backend de ${APP_ORIGEN} recibió una REDIRECCIÓN — rechazada. Abortado (fallo cerrado).`);
  }
  if (r.status === 404) {
    throw new Error(
      `globalSetupE2E461: ${APP_ORIGEN}/api/e2e461-diagnostico respondió 404 — el servidor Next bajo prueba no tiene el diagnóstico habilitado ` +
      `(falta E2E461_DIAGNOSTICO_HABILITADO=1 en su entorno, o el build en ejecución es anterior a este endpoint). Sin él no se puede confirmar que ` +
      `este servidor usa el mismo backend ya validado — abortado (fallo cerrado); ningún test navega ni envía un formulario sin esta confirmación.`,
    );
  }
  if (!r.ok) {
    throw new Error(`globalSetupE2E461: ${APP_ORIGEN}/api/e2e461-diagnostico respondió HTTP ${r.status} — abortado (fallo cerrado).`);
  }
  const cuerpo = (await r.json()) as { supabaseUrl: string | null };
  if (cuerpo.supabaseUrl !== destino.url) {
    throw new Error(
      `globalSetupE2E461: el servidor Next en ${APP_ORIGEN} está configurado contra un backend (destino=${origenSaneado(cuerpo.supabaseUrl)}) que NO ` +
      `coincide con el destino ya validado (destino=${origenSaneado(destino.url)}) — build/configuración DESALINEADOS. Abortado (fallo cerrado) ANTES ` +
      `de cualquier login o envío de formulario; nunca se asume que "localhost" implica el backend correcto.`,
    );
  }
}
