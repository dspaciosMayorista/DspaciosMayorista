// Stub de "app/(dashboard)/dashboard/ventas/resumenB2BActions" para las
// pruebas de interacción React (cargadas por pruebas/support/reactLoader.mjs).
// El archivo real es "use server" y termina importando "@/lib/supabase/server"
// -> "next/headers".
//
// CONFIGURABLE (`__setImpls`), mismo criterio que los demás stubs de Server
// Actions del proyecto (ver proveedoresActionsStub.mjs).
let impls = {};
export function __setImpls(next) {
  impls = { ...impls, ...next };
}
export async function obtenerResumenB2B() {
  if (impls.obtenerResumenB2B) return impls.obtenerResumenB2B();
  throw new Error("obtenerResumenB2B: no implementado en el stub de pruebas — usa __setImpls({ obtenerResumenB2B })");
}
