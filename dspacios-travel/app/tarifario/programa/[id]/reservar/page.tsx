// #461 — Puerta ÚNICA del botón «Reservar» de un Programa. La ruta interna `/dashboard/reservar/programa/[id]` solo la abre el personal interno (proxy.ts redirige a agencia/freelance al portal), así que el
// enlace público decide AQUÍ, por el rol de la sesión, a dónde va cada quien — sin que ningún rol externo llegue a una ruta interna ni se salte una compuerta:
//   · personal interno (superadmin, gerencia, administración, operaciones, venta) → reserva interna;
//   · agencia / freelance → directo a su cotización B2B (ver el comentario junto al redirect, abajo);
//   · sin sesión o cualquier otro rol → la ficha pública del programa (nunca una pantalla interna).
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const INTERNOS = ["superadmin", "operaciones", "gerencia", "administracion", "venta"];

export default async function ReservarProgramaPuerta({ params }: { params: Promise<{ id: string }> }) {
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isInteger(id) || id <= 0) redirect("/tarifario");
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect(`/tarifario/programa/${id}`);
  const { data: perfil } = await sb.from("usuarios").select("rol, activo").eq("id", user.id).maybeSingle();
  const rol = perfil?.activo === false ? null : perfil?.rol ?? null;
  if (rol && INTERNOS.includes(rol)) redirect(`/dashboard/reservar/programa/${id}`);
  // #461 (corrección): un aliado no "reserva" aquí (eso lo hace el personal interno) — su acción real es cotizar. Antes esto lo mandaba a la vista previa de comisión
  // (`/portal/b2b/programas/[id]`), que solo cubre salida/categoría-pvp_proveedor y mostraba "No hay comisión B2B configurada" también para estructuras simplemente no
  // soportadas por esa vista previa (hotel/vigencia) — confundiendo "sin configurar" con "este preview no aplica". El flujo de cotización real SÍ cubre las tres estructuras.
  if (rol === "agencia" || rol === "freelance") redirect(`/portal/b2b/programas/${id}/cotizar`);
  redirect(`/tarifario/programa/${id}`);
}
