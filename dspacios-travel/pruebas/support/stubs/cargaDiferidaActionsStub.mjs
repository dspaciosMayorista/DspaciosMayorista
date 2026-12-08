// Stub de app/tarifario/cargaDiferidaActions.ts ("use server" -> next/headers,
// y transitivamente "server-only" vía lib/paqueteDinamico/cargarPublico.ts)
// para montar TarifarioPublic en pruebas de interacción React — mismo patrón
// EXACTO que detalleActionsStub.mjs: por defecto cada función lanza (nadie
// debería invocarla sin que la prueba lo espere); una prueba que SÍ ejercita
// la carga diferida de una pestaña registra su doble en
// `globalThis.__cargaDiferidaFake`.
const nunca = (n) => async (...args) => {
  const f = globalThis.__cargaDiferidaFake?.[n];
  if (f) return f(...args);
  throw new Error(`${n}: no implementado en el stub de pruebas`);
};
export const obtenerModuloTarifarioDiferido = nunca("obtenerModuloTarifarioDiferido");
export const obtenerProgramasDiferido = nunca("obtenerProgramasDiferido");
export const obtenerDinamicosDiferido = nunca("obtenerDinamicosDiferido");
