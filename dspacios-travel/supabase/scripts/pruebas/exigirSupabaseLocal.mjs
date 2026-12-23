// R23-1 / R23-1 follow-up (auditoría de seguridad de pruebas, dic-2026) — Guardia de identidad de
// destino para las herramientas de `supabase/scripts/pruebas/` que escriben contra Supabase real con
// service-role (ej. `storage-adjuntos.mjs`). El flag `--confirmar` solo reconoce que el operador SABE
// que escribe en una base real — NUNCA valida CUÁL base es. Por pedido explícito del dueño, ninguna
// herramienta de prueba puede alcanzar owner TEST o producción, con o sin confirmación.
//
// Dos capas, ambas obligatorias:
//   1) `NEXT_PUBLIC_SUPABASE_URL` debe ser loopback (127.0.0.1/localhost/::1) — nunca un host alojado.
//   2) R23-1 follow-up: loopback por sí solo NO distingue "este stack local" de "cualquier otro
//      servicio local en loopback". Se exige además que `SUPABASE_SERVICE_ROLE_KEY` decodifique (sin
//      verificar firma — el secreto de "supabase-demo" es público, no propio de este proyecto) a
//      `iss === "supabase-demo"` y `role === "service_role"` — la firma estándar de TODA instalación
//      local del CLI de Supabase, que un proyecto alojado real NUNCA tiene (emite sus claves con el
//      `iss` de su propio ref de proyecto). Esto rechaza categóricamente una clave de un proyecto
//      alojado aunque la URL configurada fuera, por error, loopback.
const EMISOR_LOCAL_ESPERADO = "supabase-demo";

function exigirClaveLocalDemo(jwt, nombreVar) {
  const partes = String(jwt ?? "").split(".");
  if (partes.length !== 3) {
    throw new Error(`exigirSupabaseLocal: ${nombreVar} no tiene forma de JWT — abortado (fallo cerrado); nunca se intentó ninguna conexión.`);
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8"));
  } catch {
    throw new Error(`exigirSupabaseLocal: ${nombreVar} no se pudo decodificar — abortado (fallo cerrado); nunca se intentó ninguna conexión.`);
  }
  if (payload.iss !== EMISOR_LOCAL_ESPERADO) {
    throw new Error(
      `exigirSupabaseLocal: ${nombreVar} tiene iss="${payload.iss}" — NO es la clave pública estándar del CLI local de Supabase ` +
      `("${EMISOR_LOCAL_ESPERADO}"). Una clave de un proyecto ALOJADO (owner TEST, producción u otro) nunca tiene este emisor, ` +
      `aunque la URL configurada sea loopback. Abortado (fallo cerrado); nunca se intentó ninguna conexión.`,
    );
  }
  if (payload.role !== "service_role") {
    throw new Error(`exigirSupabaseLocal: ${nombreVar} declara role="${payload.role}", se esperaba "service_role" — abortado (fallo cerrado).`);
  }
}

export function exigirSupabaseLocal(url, serviceKey) {
  if (!url || typeof url !== "string") {
    throw new Error("exigirSupabaseLocal: falta NEXT_PUBLIC_SUPABASE_URL — abortado (fallo cerrado); nunca se intentó ninguna conexión.");
  }
  let analizada;
  try {
    analizada = new URL(url);
  } catch {
    throw new Error(`exigirSupabaseLocal: NEXT_PUBLIC_SUPABASE_URL="${url}" no es una URL válida — abortado (fallo cerrado).`);
  }
  const host = analizada.hostname.toLowerCase();
  const esLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  if (!esLoopback) {
    throw new Error(
      `exigirSupabaseLocal: NEXT_PUBLIC_SUPABASE_URL="${url}" NO es loopback (host="${host}") — podría ser owner TEST, ` +
      `staging o producción. Esta herramienta escribe datos reales (usuarios, contratos, archivos de Storage) y NUNCA ` +
      `puede apuntar a un destino alojado, con o sin --confirmar. Abortado (fallo cerrado); nunca se intentó ninguna conexión.`,
    );
  }
  exigirClaveLocalDemo(serviceKey, "SUPABASE_SERVICE_ROLE_KEY");
  return analizada;
}
