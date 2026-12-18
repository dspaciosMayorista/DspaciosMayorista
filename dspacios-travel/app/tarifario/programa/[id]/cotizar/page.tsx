// #461 — Cotización personalizada de un Programa para un VISITANTE (sin login). Un aliado B2B con sesión va a su portal; el personal interno usa la reserva interna.
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PaginaCotizarPrograma } from "@/components/programas/PaginaCotizarPrograma";

export const dynamic = "force-dynamic";

export default async function CotizarProgramaPublico({ params }: { params: Promise<{ id: string }> }) {
  const { id: idStr } = await params;
  const id = Number(idStr);
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (user) {
    const { data: perfil } = await sb.from("usuarios").select("rol, activo").eq("id", user.id).maybeSingle();
    if (perfil?.activo !== false && (perfil?.rol === "agencia" || perfil?.rol === "freelance")) redirect(`/portal/b2b/programas/${id}/cotizar`);
  }
  return <PaginaCotizarPrograma id={id} contexto="publico" />;
}
