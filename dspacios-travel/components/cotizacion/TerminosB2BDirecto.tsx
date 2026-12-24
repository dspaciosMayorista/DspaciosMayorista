import { BadgePercent } from "lucide-react";
import { formatMoneda, formatMonedaDocumento } from "@/lib/utils";
import { ETIQUETA_MODO_B2B } from "@/lib/cotizacion/asistidaB2B";
import type { TerminosAliadoB2B } from "@/lib/cotizacion/terminosAliadoB2B";

function Fila({ etiqueta, valor, destacado = false, testid }: { etiqueta: string; valor: string; destacado?: boolean; testid?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1 text-sm ${destacado ? "border-t border-gray-200 pt-2 font-semibold text-gray-900" : "text-gray-600"}`}>
      <dt>{etiqueta}</dt>
      <dd className="text-right tabular-nums" data-testid={testid}>{valor}</dd>
    </div>
  );
}

/**
 * #461 (corrección Codex, dic-2026 — ronda 2, item 1): vista B2B-DIRECTA del propio ALIADO — NUNCA la interna `TerminosB2BAsistido`
 * (esa trae base comisionable del proveedor y, con servicios, la bolsa de ganancia total antes de repartir; ver
 * `lib/cotizacion/terminosAliadoB2B.ts`). Mismos tres bloques PRECIO / TU COMISIÓN / LIQUIDACIÓN, con SOLO los campos
 * allowlist: montos de venta autorizados, sus propios componentes de comisión, la liquidación y el origen ya validado por el
 * servidor. Sin "Solo uso interno" (sí lo es para el aliado — es SU compra) ni bloque técnico de bases/porcentajes del
 * proveedor.
 */
export function TerminosB2BDirecto({ plan, previa = false }: { plan: TerminosAliadoB2B; previa?: boolean }) {
  // USD con centavos se muestra EXACTA (igual criterio que la vista interna): `formatMoneda` redondea al dólar entero.
  const m = (n: number) => (String(plan.moneda).toUpperCase() === "USD" && !Number.isInteger(n) ? formatMonedaDocumento(n, plan.moneda) : formatMoneda(n, plan.moneda));
  const neta = plan.modo_compra === "neta";
  const servicios = plan.servicios ?? null;
  const importePrograma = servicios ? Math.round((plan.pvp - servicios.venta) * 100) / 100 : plan.pvp;
  const pctParticipacionTexto = servicios ? `${(servicios.pct * 100).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %` : "";
  return (
    <section className="rounded-xl border border-sky-200 bg-sky-50/60 p-4" data-testid={previa ? "terminos-b2b-directo-previa" : "terminos-b2b-directo"} aria-label="Tus términos B2B (compra directa)">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-800">
        <BadgePercent className="h-4 w-4" aria-hidden style={{ color: "var(--brand-primary)" }} />
        Tus términos B2B
      </h3>
      <p className="mt-1 text-xs text-gray-500">
        {previa
          ? "Vista previa calculada por el servidor con el mismo cálculo de tu cotización. Al generarla se vuelve a validar y se congelan los términos vigentes en ese momento."
          : "Términos congelados al cotizar. Si el precio o tu comisión cambian antes de contratar, la conversión se rechaza y hay que generar una cotización nueva."}
      </p>
      <dl className="mt-3">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Precio</p>
        {servicios ? (
          <>
            <Fila etiqueta="Programa" valor={m(importePrograma)} testid="b2b-directo-precio-programa" />
            <Fila etiqueta="Servicios adicionales" valor={m(servicios.venta)} testid="b2b-directo-venta-servicios" />
          </>
        ) : null}
        <Fila etiqueta="Total precio de venta (PVP)" valor={m(plan.pvp)} destacado testid="b2b-directo-pvp" />

        <p className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Tu comisión</p>
        {servicios ? (
          <>
            <Fila etiqueta="Comisión del programa" valor={m(servicios.comision_programa)} testid="b2b-directo-comision-programa" />
            <Fila etiqueta={`Tu participación en la ganancia de los servicios (${pctParticipacionTexto})`} valor={m(servicios.participacion)} testid="b2b-directo-participacion-servicios" />
          </>
        ) : null}
        <Fila etiqueta="Total de tu comisión" valor={m(plan.comision)} destacado testid="b2b-directo-comision" />

        <p className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Liquidación</p>
        <Fila etiqueta="Modalidad" valor={ETIQUETA_MODO_B2B[plan.modo_compra]} testid="b2b-directo-modalidad" />
        {neta ? (
          <>
            <Fila etiqueta="Comisión: descontada del precio" valor={`−${m(plan.comision)}`} testid="b2b-directo-liquidacion-comision" />
            <Fila etiqueta="Total exigible (NETO)" valor={m(plan.total_exigible)} destacado testid="b2b-directo-total-exigible" />
          </>
        ) : (
          <>
            <Fila etiqueta="Comisión: pendiente de liquidar" valor={m(plan.comision)} testid="b2b-directo-liquidacion-comision" />
            <Fila etiqueta="Total a pagar (PVP)" valor={m(plan.total_exigible)} destacado testid="b2b-directo-total-exigible" />
          </>
        )}
      </dl>
    </section>
  );
}
