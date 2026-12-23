// #461 — Cotización personalizada de un Programa para un ALIADO B2B autenticado (agencia/freelance activos). Guardada a su nombre; ve SU comisión; nunca costos del proveedor ni datos de otros aliados.
import { PortalGate } from "@/components/portal/PortalGate";
import { resolverContextoPortal } from "@/lib/portal/b2bPortalServidor";
import { PaginaCotizarPrograma } from "@/components/programas/PaginaCotizarPrograma";

export const dynamic = "force-dynamic";

export default async function CotizarProgramaAliado({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id: idStr } = await params;
  const ctx = await resolverContextoPortal();
  if (ctx.estado !== "ok") return <PortalGate ctx={ctx} />;
  // #461 (corrección Codex, dic-2026 — ronda 2, item 2): la selección elegida en la vista previa de comisión (`/portal/b2b/programas/[id]`) llega
  // aquí por la URL y solo siembra el estado inicial del formulario; se vuelve a validar/recalcular todo en el servidor igual que siempre.
  const sp = await searchParams;
  return <PaginaCotizarPrograma id={Number(idStr)} contexto="aliado" searchParams={sp} />;
}
