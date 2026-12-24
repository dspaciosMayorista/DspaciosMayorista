import { createAdminClient } from "@/lib/supabase/admin";
import { notFound } from "next/navigation";
import { ContratoDocumento } from "@/components/contrato/ContratoDocumento";
import { PrintButton } from "@/components/contrato/PrintButton";
import { adjuntarNotaRegimen } from "@/lib/contrato/regimenNotas";
import { agenciaDe } from "@/lib/tenant.server";
import type { Tenant } from "@/lib/tenant";
import { tituloDocumento } from "@/lib/utils/tituloDocumento";
import { resolverCondicionesContrato } from "@/lib/contrato/condicionesContrato";
import { habitacionesBernaloDeContrato } from "@/lib/reservar/alojamientoBernaloDocumento";
import { leerResumenContrato } from "@/lib/contrato/resumenPreciosContrato";
import { condicionesTarifaParaRender } from "@/lib/calc/condicionesTarifa";
import { desgloseNetoB2B } from "@/lib/finanzas/netoB2B";
import { terminosNetoAjusteDeContrato } from "@/lib/contrato/netoContrato.server";
import { cobroDeVenta } from "@/lib/finanzas/cobro";
import { cargarAcuerdoMinimo } from "@/lib/contrato/acuerdoMinimo";
import { cargarEvidenciaNetoPrograma } from "@/lib/contrato/evidenciaNetoPrograma.server";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const sb = createAdminClient();
  const { data } = await sb
    .from("ventas")
    .select("numero_contrato, cliente")
    .eq("share_token", token)
    .single();
  return {
    title: {
      absolute: data
        ? tituloDocumento("Contrato", data.numero_contrato, data.cliente)
        : "Contrato",
    },
  };
}

export default async function ContratoPublicoPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const sb = createAdminClient();

  const { data: venta } = await sb
    .from("ventas")
    .select("*")
    .eq("share_token", token)
    .single();

  if (!venta) notFound();

  const agencia = await agenciaDe((venta.tenant as Tenant | null) ?? undefined);

  const numero = venta.numero_contrato;
  const [
    { data: pasajeros },
    { data: hoteles },
    { data: vuelos },
    { data: items },
    { data: abonos },
    { data: planes },
    { data: contratoCondiciones },
    { data: overridesCondiciones },
    { data: estancia },
    habitacionesBernalo,
    resumenContrato,
    terminosNetoAjuste,
  ] = await Promise.all([
    sb.from("contrato_pasajeros").select("*").eq("numero_contrato", numero).order("orden"),
    sb.from("contrato_hoteles").select("*").eq("numero_contrato", numero).order("orden"),
    sb.from("contrato_vuelos").select("*").eq("numero_contrato", numero).order("orden"),
    sb.from("contrato_items").select("*").eq("numero_contrato", numero).order("orden"),
    sb.from("abonos").select("valor_abono").eq("numero_contrato", numero),
    sb.from("planes_alimentacion").select("codigo, nombre, nota_especial"),
    sb.from("contrato_condiciones").select("*").eq("numero_contrato", numero).order("orden"),
    sb.from("restriccion_overrides").select("*").eq("numero_contrato", numero).order("creado_en"),
    // #88/#461: foto de la estancia (hotel + vigencia con noches adicionales; sin netos). El documento la usa para presentar las noches dentro del ÚNICO ítem «Paquete Turístico …».
    sb.from("contrato_programa_estancia").select("*").eq("numero_contrato", numero).maybeSingle(),
    // Fase 3F-4B: la autorización aquí es el `share_token` secreto — ya
    // verificado arriba (regla 19).
    habitacionesBernaloDeContrato(numero),
    // #94: resumen de precios por pasajero congelado al convertir (solo importes de cara al cliente). Sin fila = contrato histórico (presentación de siempre); un error de lectura se LANZA, no se disfraza de histórico.
    leerResumenContrato(sb, numero),
    // (ronda dic-2026, 4ª vuelta): `venta` ya es la fila completa (service-role, por `share_token`) — se
    // reutiliza como `ventaConocida` para no repetir la consulta a `ventas`.
    terminosNetoAjusteDeContrato(numero, venta),
  ]);

  const totalPagado = (abonos ?? []).reduce(
    (s, a) => s + (a.valor_abono ?? 0),
    0
  );
  const hotelesConNota = adjuntarNotaRegimen(hoteles ?? [], planes ?? []).map((h) => ({
    ...h, condiciones_tarifa: condicionesTarifaParaRender(h.condiciones_tarifa),
  }));
  const acuerdoMinimo = await cargarAcuerdoMinimo(venta.numero_contrato);
  // #461: lo guardado al reservar (base comisionable, comisión y regla) para repartir el NETO por clase; sin eso el documento NETO muestra solo el total exigible.
  const evidenciaNetoPrograma = await cargarEvidenciaNetoPrograma(venta.numero_contrato);
  const condicionesResueltas = resolverCondicionesContrato(
    (contratoCondiciones ?? []) as unknown as Parameters<typeof resolverCondicionesContrato>[0],
    (overridesCondiciones ?? []) as unknown as Parameters<typeof resolverCondicionesContrato>[1],
    { monedaContrato: cobroDeVenta(venta).moneda, precioVenta: cobroDeVenta(venta).total, fechaViaje: venta.fecha_salida, acuerdo: acuerdoMinimo.estado === "acuerdo" ? acuerdoMinimo.acuerdo : null, minimoNoVerificable: acuerdoMinimo.estado === "error" },
  );

  return (
    <div className="min-h-screen bg-gray-100 py-6">
      <div className="mx-auto mb-4 flex max-w-3xl items-center justify-end px-4 print:hidden">
        <PrintButton />
      </div>

      <div className="mx-auto max-w-3xl px-4 print:max-w-none print:px-0">
        <div className="overflow-hidden rounded-xl shadow-sm print:rounded-none print:shadow-none">
          <ContratoDocumento
            venta={venta}
            pasajeros={pasajeros ?? []}
            hoteles={hotelesConNota}
            vuelos={vuelos ?? []}
            items={items ?? []}
            totalPagado={totalPagado}
            cobro={cobroDeVenta(venta)}
            agencia={agencia}
            condiciones={condicionesResueltas}
            habitacionesBernalo={habitacionesBernalo}
            estancia={estancia}
            evidenciaNetoPrograma={evidenciaNetoPrograma}
            resumenPrecios={resumenContrato}
            netoTotalExigible={desgloseNetoB2B(venta)?.totalExigible ?? null}
            terminosNetoAjuste={terminosNetoAjuste}
          />
        </div>
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: `
            .contrato-doc, .contrato-doc * {
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            @page { size: A4; margin: 12mm; }
            @media print {
              html, body { background: #fff !important; }
              .contrato-doc { box-shadow: none !important; }
            }
          `,
        }}
      />
    </div>
  );
}
