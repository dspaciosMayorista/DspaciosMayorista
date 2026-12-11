import { Button } from "@/components/ui/button";
import { formatMonedaDocumento } from "@/lib/utils";
import type { CambioComisionPrograma } from "@/lib/programas/comisionB2BPrograma";

/**
 * Banner de reconfirmación cuando la comisión B2B de un programa cambió entre lo que el
 * aliado confirmó y lo vigente (migración 355). `cambio.anterior` siempre se muestra con SU
 * PROPIA moneda (`monedaAnterior`, que puede diferir de `cambio.moneda`, la vigente) — nunca
 * se asume que son la misma: un cambio de moneda del programa con un importe que coincide
 * numéricamente (ej. "COP 50" → "USD 50") es un término distinto, no el mismo mostrado dos veces.
 *
 * Componente propio (en su archivo, sin depender de los imports de `next/navigation` del
 * formulario que lo usa) para poder probar el texto visible real sin montar todo
 * `ProgramaReservaForm` y su máquina de estados asíncrona.
 */
export function BannerCambioComisionPrograma({
  cambio,
  pending,
  onAceptar,
}: {
  cambio: CambioComisionPrograma;
  pending: boolean;
  onAceptar: () => void;
}) {
  return (
    <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-medium">La comisión B2B del programa cambió. No se creó ningún contrato ni se consumió un número.</p>
      <p>
        {cambio.anterior != null ? <>Habías visto {formatMonedaDocumento(cambio.anterior, cambio.monedaAnterior ?? cambio.moneda)}. </> : null}
        Comisión actual: <strong>{formatMonedaDocumento(cambio.nuevo, cambio.moneda)}</strong>.
      </p>
      <Button type="button" disabled={pending} onClick={onAceptar} style={{ backgroundColor: "var(--brand-primary)" }}>
        {pending ? "Generando…" : `Aceptar ${formatMonedaDocumento(cambio.nuevo, cambio.moneda)} y generar reserva`}
      </Button>
    </div>
  );
}
