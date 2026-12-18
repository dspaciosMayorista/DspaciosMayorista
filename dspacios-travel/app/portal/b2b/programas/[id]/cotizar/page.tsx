// #461 — Cotización personalizada de un Programa para un ALIADO B2B autenticado (agencia/freelance activos). Guardada a su nombre; ve SU comisión; nunca costos del proveedor ni datos de otros aliados.
import { PortalGate } from "@/components/portal/PortalGate";
import { resolverContextoPortal } from "@/lib/portal/b2bPortalServidor";
import { PaginaCotizarPrograma } from "@/components/programas/PaginaCotizarPrograma";

export const dynamic = "force-dynamic";

export default async function CotizarProgramaAliado({ params }: { params: Promise<{ id: string }> }) {
  const { id: idStr } = await params;
  const ctx = await resolverContextoPortal();
  if (ctx.estado !== "ok") return <PortalGate ctx={ctx} />;
  return <PaginaCotizarPrograma id={Number(idStr)} contexto="aliado" />;
}
