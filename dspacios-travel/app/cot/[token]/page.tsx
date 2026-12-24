import { createAdminClient } from "@/lib/supabase/admin";
import { notFound } from "next/navigation";
import { ContratoDocumento } from "@/components/contrato/ContratoDocumento";
import { InteresCotizacionPrograma } from "@/components/programas/InteresCotizacionPrograma";
import { CotizacionManualDocumento } from "@/components/contrato/CotizacionManualDocumento";
import { esSnapshotManual, itemsDeManual } from "@/lib/paqueteDinamico/documentoPublico";
import { PrintButton } from "@/components/contrato/PrintButton";
import type {
  Venta,
  ContratoPasajero,
  ContratoHotel,
  ContratoVuelo,
  ContratoItem,
} from "@/types/database";
import type { ComposicionBernaloDocumento, HabitacionBernaloDocumento } from "@/lib/reservar/alojamientoBernaloDocumento";
import { condicionesTarifaParaRender } from "@/lib/calc/condicionesTarifa";
import { tituloDocumento } from "@/lib/utils/tituloDocumento";
import { paginaPublicaComparativa } from "@/lib/cotizacion/comparativaDocumento";
import { netoTotalExigibleDeDetalle } from "@/lib/cotizacion/asistidaB2B";
import type { SnapshotPaquete } from "@/lib/cotizacion/tarifaPaquete";
import { snapshotDelDocumentoPublico, terminosNetoAjusteDelDocumentoPublico, evidenciaNetoDelDocumentoPublico, infantesDeCotizacionProgramaPublico } from "@/lib/cotizacion/paqueteSnapshotDocumento";
import { cargarAgenciaDeCotizacion } from "@/lib/cotizacion/agenciaCotizacion";
import { logoParaDocumentoPorToken, type AdminLogo } from "@/lib/aliados/logoServidor";
import { abiertaConSalidaPasada, cotizacionVencida, hoyBogota, MENSAJE_SALIDA_PASADA } from "@/lib/cotizacion/vigencia";
import { SolicitudPendiente, type DatosSolicitudHotel } from "@/components/cotizacion/SolicitudPendiente";
import { estaPendienteTarifa } from "@/lib/reservar/solicitudHotel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const sb = createAdminClient();
  const { data } = await sb.from("cotizaciones").select("codigo, detalle").eq("share_token", token).maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = data?.detalle as any;
  const cliente = d?.venta?.cliente ?? d?.venta?.titular ?? null;
  return { title: { absolute: data ? tituloDocumento("Cotización", data.codigo, cliente) : "Cotización" } };
}

type Detalle = {
  venta: Venta;
  pasajeros: ContratoPasajero[];
  hoteles: ContratoHotel[];
  vuelos: ContratoVuelo[];
  items: ContratoItem[];
  // Snapshot Bernalo de la cotización (ver `crearCotizacionCarrito`) — mismo
  // shape que usa la ruta autenticada `app/cotizacion/[id]/page.tsx`. Ausente
  // en cotizaciones sin hoteles Bernalo.
  habitacionesBernalo?: HabitacionBernaloDocumento[];
  composicionBernalo?: ComposicionBernaloDocumento[];
  // #102: solo en una venta B2B asistida en NETO (ver `crearCotizacionCarrito`).
  b2bExterno?: { netoTotalExigible?: number };
  // #75: Incluye / No incluye congelado en el snapshot (p. ej. la opción elegida de una comparativa).
  incluye?: string | null;
  noIncluye?: string | null;
  tituloPaquete?: string | null;
  // Cobertura de cada adicional y su NETO, derivados al cotizar (sin comisión ni plan). Ausente en cotizaciones anteriores: sin él no se reparte por pasajero.
  paqueteSnapshot?: SnapshotPaquete | null;
  // #94/#52: resumen de precios congelado al cotizar (se valida contra el acuerdo dentro del documento).
  resumenPrecios?: unknown;
};

// Vista pública (sin login) de una cotización, por token imposible de adivinar.
// El cliente del tarifario la guarda/imprime y la muestra en la oficina.
//
// `createAdminClient()` es correcto aquí: no hay sesión (RLS no tiene con qué
// evaluar), así que el service-role es indispensable. La validación de acceso
// explícita que lo justifica es el propio `.eq("share_token", token)` — un
// UUID impredecible y de un solo uso por cotización (migración 058) — nunca
// se filtra por `id` ni se expone un listado: cada token solo abre SU
// cotización exacta.
export default async function CotizacionPublicaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // #35: una comparativa (enlace de SOLO lectura) se resuelve en su propio componente, también únicamente por
  // share_token. Para continuar con una opción hay que pasar por el checkout o enviar una solicitud: el token nunca escribe.
  const comparativa = await paginaPublicaComparativa(token);
  if (comparativa) return comparativa;

  const sb = createAdminClient();

  const { data: cot } = await sb
    .from("cotizaciones")
    .select("codigo, detalle, vigencia_hasta, tenant, estado, fecha_salida, tipo, numero_contrato")
    .eq("share_token", token)
    .maybeSingle();

  if (!cot || !cot.detalle) notFound();
  // #120: una solicitud pendiente de tarifa solo muestra su pedido, sin ningún importe.
  if (estaPendienteTarifa(cot.estado))
    return <SolicitudPendiente codigo={cot.codigo} datos={(cot.detalle as { solicitudHotel?: DatosSolicitudHotel }).solicitudHotel ?? null} />;
  const d = cot.detalle as unknown as Detalle;
  // #82: una cotización MANUAL (incluida la de un paquete dinámico) guarda ítems `{descripcion, cantidad, tarifa_unit, valor}`; `ContratoDocumento` espera los del
  // tarifario (`adultos`, `tarifa_adulto`…) y con ellos mostraba «$ NaN». Se distingue por la forma del snapshot (la consulta de arriba no cambia ni lee el payload).
  const itemsSnap = ((d as unknown as { items?: Record<string, unknown>[] }).items ?? []);
  const esManual = esSnapshotManual(itemsSnap);
  // #102: venta B2B asistida en NETO ⇒ el enlace público muestra solo el total exigible (nunca el PVP original ni la comisión). Sale de
  // `detalle.b2bExterno`, el único dato externo-seguro del plan; el `payload` (datos personales y términos internos) solo se relee en el servidor, abajo, para derivar el resumen de reparto; nunca llega al documento.
  const netoTotalExigible = netoTotalExigibleDeDetalle(d.b2bExterno);
  // Reparto por pasajero: el del detalle o, en cotizaciones anteriores, el derivado en el servidor del payload congelado (a la página solo llega el resumen).
  const paqueteSnapshot = await snapshotDelDocumentoPublico(sb, token, d);
  // (ronda dic-2026, 4ª vuelta): términos congelados del plan B2B, releídos del `payload` SOLO en el servidor
  // y únicamente por el mismo `share_token` (mismo criterio que `paqueteSnapshot`, arriba) — para trasladar el
  // efecto del ajuste de redondeo (#120) con la MISMA liquidación que calculó `netoTotalExigible`. El payload
  // nunca llega al documento; `ContratoDocumento` solo usa esto para calcular importes, nunca los imprime.
  const terminosNetoAjuste = await terminosNetoAjusteDelDocumentoPublico(sb, token);
  // #461: evidencia congelada del NETO de una cotización de Programa (tarifas por clase demostradas con lo guardado); null = total exacto.
  const evidenciaNetoPrograma = cot.tipo === "programa" && netoTotalExigible != null ? await evidenciaNetoDelDocumentoPublico(sb, token) : null;
  // #461 (corrección): infantes declarados al cotizar un Programa — la cotización todavía no tiene pasajeros reales que contar.
  const infantesProgramaCotizacion = cot.tipo === "programa" ? await infantesDeCotizacionProgramaPublico(sb, token) : null;
  // RNT, NIT y cuenta de pago de la agencia dueña de la cotización (el tenant sale de la fila hallada por el token, no de la URL).
  const agenciaRes = await cargarAgenciaDeCotizacion(sb, cot.tenant);
  // Falla explícita (no se imprime el RNT de otra agencia): error técnico, fila ausente o sin RNT en Minorista.
  if (!agenciaRes.ok) throw new Error(agenciaRes.mensaje);
  const agencia = agenciaRes.agencia;
  // #32: logo del aliado dueño de la cotización (solo si la cotización es de un aliado que TIENE logo). El emisor legal (`agencia`) no cambia.
  const logoAliado = await logoParaDocumentoPorToken(sb as unknown as AdminLogo, token);

  // R15-1: en una cotización de PROGRAMA el contenedor de pantalla (fondo gris, py-6 y min-h-screen) NO se imprime: ocupaba 2 × 24 px de franjas grises y, con min-h-screen (= alto útil de la hoja) más el relleno, garantizaba una 2.ª hoja.
  return (
    <div className={`min-h-screen bg-gray-100 py-6${cot.tipo === "programa" ? " print:min-h-0 print:bg-white print:py-0" : ""}`}>
      <div className="mx-auto mb-4 flex max-w-3xl items-center justify-end px-4 print:hidden">
        <PrintButton />
      </div>

      {abiertaConSalidaPasada(cot, hoyBogota()) && (
        <div className="mx-auto mb-4 max-w-3xl rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 print:hidden" data-testid="cot-salida-pasada">
          {MENSAJE_SALIDA_PASADA}
        </div>
      )}

      {cot.tipo === "programa" && cot.estado === "abierta" && !cot.numero_contrato && !abiertaConSalidaPasada(cot, hoyBogota()) && <InteresCotizacionPrograma token={token} />}
      <div className="mx-auto max-w-3xl px-4 print:max-w-none print:px-0">
        <div className="overflow-hidden rounded-xl shadow-sm print:rounded-none print:shadow-none">
          {esManual ? (
            <CotizacionManualDocumento
              codigo={cot.codigo ?? ""}
              venta={(d.venta ?? {}) as Parameters<typeof CotizacionManualDocumento>[0]["venta"]}
              items={itemsDeManual(itemsSnap)}
              cliente={{}}
              incluye={d.incluye ?? null}
              noIncluye={d.noIncluye ?? null}
              vigenciaHasta={cot.vigencia_hasta}
              fechaEmision={(d.venta as { fecha_emision?: string } | undefined)?.fecha_emision ?? null}
              agencia={agencia}
              logoAliado={logoAliado}
            />
          ) : (
          <ContratoDocumento
            venta={d.venta}
            pasajeros={d.pasajeros ?? []}
            hoteles={(d.hoteles ?? []).map((h) => ({ ...h, condiciones_tarifa: condicionesTarifaParaRender(h.condiciones_tarifa) }))}
            vuelos={d.vuelos ?? []}
            items={d.items ?? []}
            habitacionesBernalo={d.habitacionesBernalo ?? []}
            composicionBernalo={d.composicionBernalo ?? []}
            totalPagado={0}
            esCotizacion
            codigo={cot.codigo}
            vigenciaHasta={cot.vigencia_hasta}
            estadoCotizacion={cot.tipo === "programa" ? { estado: cot.numero_contrato || cot.estado === "convertida" ? "convertida" : cot.estado === "descartada" ? "descartada" : cotizacionVencida(cot.vigencia_hasta, hoyBogota()) ? "vencida" : "abierta", numeroContrato: cot.numero_contrato ?? null } : null}
            netoTotalExigible={netoTotalExigible}
            terminosNetoAjuste={terminosNetoAjuste}
            evidenciaNetoPrograma={evidenciaNetoPrograma}
            infantesProgramaCotizacion={infantesProgramaCotizacion}
            agencia={agencia}
            logoAliado={logoAliado}
            incluye={d.incluye ?? null}
            noIncluye={d.noIncluye ?? null}
            tituloPaquete={d.tituloPaquete ?? null}
            resumenPrecios={d.resumenPrecios ?? null}
            paqueteSnapshot={paqueteSnapshot}
          />
          )}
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
