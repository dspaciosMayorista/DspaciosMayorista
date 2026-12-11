import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { CRM_LEAD_ROLES } from "@/lib/crm/leads";

export const dynamic = "force-dynamic";

type ConversacionFila = {
  id: number;
  tenant: string;
  estado: "bot" | "con_asesor" | "cerrada";
  asesor_id: string | null;
  b2b_usuario_id: string;
  crm_lead_id: number | null;
  creado_en: string;
  actualizado_en: string;
};

const ESTADO_LABEL: Record<string, string> = { con_asesor: "Con un asesor", cerrada: "Cerrada" };

export default async function CrmAsistentePage() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  const { data: perfil } = user
    ? await sb.from("usuarios").select("id, rol").eq("id", user.id).maybeSingle()
    : { data: null };

  if (!CRM_LEAD_ROLES.includes((perfil?.rol ?? "") as never)) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <h1 className="text-2xl font-semibold text-gray-900">Asistente del Portal B2B</h1>
        <p className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-700">Módulo comercial interno.</p>
      </div>
    );
  }

  // `portal_asistente_conversaciones` (migración 358) todavía no está en los tipos generados de
  // Supabase (types/database.ts) — mismo cast mínimo que ya usa `lib/portal/asistente/servidor.ts`
  // para esta misma tabla, nunca un tipo propio inventado para esta pantalla.
  // Solo lo escalado a un asesor: una conversación que nunca pidió ayuda humana no tiene nada que
  // "tomar" ni "responder" aquí — la RLS igual sigue siendo la autorización real si alguien abre
  // la ficha por URL directa.
  const { data: conversaciones } = await (sb as any) // eslint-disable-line @typescript-eslint/no-explicit-any
    .from("portal_asistente_conversaciones")
    .select("id, tenant, estado, asesor_id, b2b_usuario_id, crm_lead_id, creado_en, actualizado_en")
    .neq("estado", "bot")
    .order("actualizado_en", { ascending: false })
    .limit(200);

  const filas = (conversaciones ?? []) as ConversacionFila[];
  const idsAliados = [...new Set(filas.map((f) => f.b2b_usuario_id))];
  const { data: aliados } = idsAliados.length
    ? await sb.from("usuarios").select("id, nombre, email").in("id", idsAliados)
    : { data: [] as { id: string; nombre: string | null; email: string | null }[] };
  const nombrePorId = new Map((aliados ?? []).map((a) => [a.id, a.nombre ?? a.email ?? "Aliado"]));

  return (
    <div className="mx-auto max-w-5xl p-4 md:p-8">
      <div className="mb-5">
        <h1 className="text-2xl font-bold text-gray-900">Asistente del Portal B2B</h1>
        <p className="mt-1 text-sm text-gray-500">Conversaciones que pidieron un asesor — ábrelas, tómalas y responde desde aquí.</p>
      </div>
      {filas.length === 0 && (
        <p className="rounded-lg border border-gray-100 bg-white p-6 text-sm text-gray-500">No hay conversaciones esperando un asesor por ahora.</p>
      )}
      <ul className="space-y-2">
        {filas.map((f) => (
          <li key={f.id}>
            <Link href={`/crm/asistente/${f.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-100 bg-white p-3 text-sm hover:bg-gray-50">
              <div className="min-w-0">
                <p className="truncate font-semibold text-gray-900">{nombrePorId.get(f.b2b_usuario_id) ?? "Aliado"}</p>
                <p className="text-xs text-gray-500">{f.tenant} · {new Date(f.actualizado_en).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}</p>
              </div>
              <div className="flex items-center gap-2">
                {f.estado === "con_asesor" && !f.asesor_id && (
                  <span className="rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700">Sin tomar</span>
                )}
                <span className="rounded-md bg-gray-100 px-2 py-1 text-xs font-medium text-gray-700">{ESTADO_LABEL[f.estado] ?? f.estado}</span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
