"use server";

// Server Actions de la bandeja del asistente del Portal B2B en el CRM: tomar / responder.
// Mismos roles comerciales que `/crm/leads` (CRM_LEAD_ROLES) — la RPC vuelve a validar rol,
// tenant y pertenencia por su cuenta; esto solo evita un viaje a una sesión sin permiso.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { CRM_LEAD_ROLES } from "@/lib/crm/leads";

type Result = { ok: true } | { ok: false; error: string };
type Perfil = { id: string; rol: string | null } | null;

const idValido = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;

async function perfilActual(): Promise<{ sb: Awaited<ReturnType<typeof createClient>>; perfil: Perfil }> {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { sb, perfil: null };
  const { data } = await sb.from("usuarios").select("id, rol").eq("id", user.id).maybeSingle();
  return { sb, perfil: data as Perfil };
}

function autorizado(perfil: Perfil) {
  return CRM_LEAD_ROLES.includes((perfil?.rol ?? "") as never);
}

export async function tomarConversacionAsistente(id: number): Promise<Result> {
  const { sb, perfil } = await perfilActual();
  if (!autorizado(perfil)) return { ok: false, error: "Sin permiso para tomar conversaciones del asistente." };
  if (!idValido(id)) return { ok: false, error: "Conversación inválida." };

  const { error } = await sb.rpc("portal_asistente_tomar", { p_conversacion_id: id });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/crm/asistente");
  revalidatePath(`/crm/asistente/${id}`);
  return { ok: true };
}

export async function cerrarConversacionAsistente(id: number): Promise<Result> {
  const { sb, perfil } = await perfilActual();
  if (!autorizado(perfil)) return { ok: false, error: "Sin permiso para cerrar conversaciones del asistente." };
  if (!idValido(id)) return { ok: false, error: "Conversación inválida." };

  const { error } = await sb.rpc("portal_asistente_cerrar", { p_conversacion_id: id });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/crm/asistente");
  revalidatePath(`/crm/asistente/${id}`);
  return { ok: true };
}

export async function responderConversacionAsistente(id: number, cuerpo: string): Promise<Result> {
  const { sb, perfil } = await perfilActual();
  if (!autorizado(perfil)) return { ok: false, error: "Sin permiso para responder en el asistente." };
  if (!idValido(id)) return { ok: false, error: "Conversación inválida." };
  const texto = cuerpo.trim();
  if (!texto) return { ok: false, error: "Escribe una respuesta." };

  const { error } = await sb.rpc("portal_asistente_responder_asesor", { p_conversacion_id: id, p_cuerpo: texto });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/crm/asistente");
  revalidatePath(`/crm/asistente/${id}`);
  return { ok: true };
}
