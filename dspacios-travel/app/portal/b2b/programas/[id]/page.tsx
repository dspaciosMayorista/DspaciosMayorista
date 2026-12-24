import { PortalShell } from "@/components/portal/PortalShell";
import { BotonTarifario } from "@/components/portal/BotonTarifario";
import { PortalGate } from "@/components/portal/PortalGate";
import { resolverContextoPortal } from "@/lib/portal/b2bPortalServidor";
import { PaginaCotizarPrograma } from "@/components/programas/PaginaCotizarPrograma";

export const dynamic = "force-dynamic";

/**
 * Vista previa de la comisión B2B de un programa (#355), ANTES de comprar. Solo lectura — el aliado no reserva aquí (eso sigue
 * siendo del personal interno, `reservarPrograma`); esta página solo muestra el número para que lo vea con su propia sesión,
 * algo que `/dashboard/reservar/programa/[id]` nunca permite (gateado a `ROLES_INTERNOS` en `proxy.ts`/`lib/constants.ts` — un
 * aliado que entra ahí termina en `/portal/b2b`, nunca ve ese formulario).
 *
 * #461 (corrección Codex, dic-2026 — ronda 2, item 2): ya no tiene su propia selección ni su propio cálculo de comisión (antes
 * `lib/portal/comisionProgramaPortal.ts`, que rechazaba programas por hotel+vigencia y no cubría niños/infantes/servicios
 * opcionales). Ahora renderiza el MISMO `ProgramaReservaForm` que usa la cotización real (`PaginaCotizarPrograma`, con
 * `soloPreview`): cubre las TRES estructuras de precio (categoría, salida, hotel+vigencia) con el MISMO cálculo autoritativo —
 * nunca un motor aparte — sin pedir los datos del cliente ni permitir guardar nada. "Cotizar este programa para un cliente"
 * lleva la MISMA selección ya elegida a la cotización real, que la revalida en el servidor.
 */
export default async function PortalComisionPrograma({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await resolverContextoPortal();
  if (ctx.estado !== "ok") return <PortalGate ctx={ctx} />;
  const { id } = await params;
  return (
    <PortalShell nombre={ctx.nombre} rol={ctx.rol} cta={<BotonTarifario />}>
      <PaginaCotizarPrograma id={Number(id)} contexto="aliado" soloPreview />
    </PortalShell>
  );
}
