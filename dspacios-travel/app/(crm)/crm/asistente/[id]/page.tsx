import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CRM_LEAD_ROLES } from "@/lib/crm/leads";
import { AsistenteConversacionClient, type ConversacionDetalle, type MensajeHiloRow } from "./AsistenteConversacionClient";

export const dynamic = "force-dynamic";

export default async function CrmAsistenteDetallePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const conversacionId = Number(id);
  if (!Number.isFinite(conversacionId)) notFound();

  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  const { data: perfil } = user
    ? await sb.from("usuarios").select("id, rol").eq("id", user.id).maybeSingle()
    : { data: null };

  if (!CRM_LEAD_ROLES.includes((perfil?.rol ?? "") as never)) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <h1 className="text-2xl font-semibold text-gray-900">Conversación</h1>
        <p className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-700">Módulo comercial interno.</p>
      </div>
    );
  }

  // Mismo cast mínimo que en page.tsx (lista) y en lib/portal/asistente/servidor.ts: las tablas
  // de la migración 358 todavía no están en types/database.ts. La RLS de la propia tabla es la
  // que de verdad decide si esta fila existe para esta sesión — un aliado ajeno o de otro tenant
  // simplemente recibe `null` aquí (nunca una fila que no le corresponde), y esta página responde
  // con notFound() exactamente igual que si el id no existiera: no revela que la conversación es
  // de otro aliado.
  const [{ data: conv }, { data: mensajes }] = await Promise.all([
    (sb as any) // eslint-disable-line @typescript-eslint/no-explicit-any
      .from("portal_asistente_conversaciones")
      .select("id, tenant, estado, asesor_id, b2b_usuario_id, crm_lead_id, creado_en, actualizado_en")
      .eq("id", conversacionId)
      .maybeSingle(),
    (sb as any) // eslint-disable-line @typescript-eslint/no-explicit-any
      .from("portal_asistente_mensajes")
      .select("id, remitente, cuerpo, creado_en")
      .eq("conversacion_id", conversacionId)
      .order("id", { ascending: true }),
  ]);
  if (!conv) notFound();

  const idsUsuarios = [conv.b2b_usuario_id, conv.asesor_id].filter((v): v is string => !!v);
  const { data: usuarios } = idsUsuarios.length
    ? await sb.from("usuarios").select("id, nombre, email").in("id", idsUsuarios)
    : { data: [] as { id: string; nombre: string | null; email: string | null }[] };
  const nombrePorId = new Map((usuarios ?? []).map((u) => [u.id, u.nombre ?? u.email ?? "—"]));

  const detalle: ConversacionDetalle = {
    id: conv.id,
    tenant: conv.tenant,
    estado: conv.estado,
    asesorId: conv.asesor_id,
    asesorNombre: conv.asesor_id ? nombrePorId.get(conv.asesor_id) ?? null : null,
    crmLeadId: conv.crm_lead_id,
    aliadoNombre: nombrePorId.get(conv.b2b_usuario_id) ?? "Aliado",
  };

  return (
    <div className="mx-auto max-w-4xl p-4 md:p-8">
      <Link href="/crm/asistente" className="text-sm font-medium text-gray-500 hover:text-gray-800">← Asistente del Portal B2B</Link>
      <div className="mb-5 mt-3">
        <h1 className="text-2xl font-bold text-gray-900">{detalle.aliadoNombre}</h1>
        <p className="mt-1 text-sm text-gray-500">Conversación del asistente · {detalle.tenant}</p>
      </div>
      <AsistenteConversacionClient conversacion={detalle} mensajes={(mensajes ?? []) as MensajeHiloRow[]} />
    </div>
  );
}
