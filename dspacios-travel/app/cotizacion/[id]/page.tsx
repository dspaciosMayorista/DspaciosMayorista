import { createClient } from "@/lib/supabase/server";
import { contextoCotizacion, autorizaTenant } from "@/lib/cotizacion/acceso";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ContratoDocumento } from "@/components/contrato/ContratoDocumento";
import { CotizacionManualDocumento } from "@/components/contrato/CotizacionManualDocumento";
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
import { PaginaImprimibleComparativa } from "@/lib/cotizacion/comparativaDocumento";
import { hoyBogota, cotizacionVencida } from "@/lib/cotizacion/vigencia";
import { netoTotalExigibleDeDetalle } from "@/lib/cotizacion/asistidaB2B";
import type { SnapshotPaquete } from "@/lib/cotizacion/tarifaPaquete";
import { snapshotDelDocumento, terminosNetoAjusteDelDocumento, evidenciaNetoDelPayload, infantesDeCotizacionPrograma } from "@/lib/cotizacion/paqueteSnapshotDocumento";
import { cargarAgenciaDeCotizacion } from "@/lib/cotizacion/agenciaCotizacion";
import { logoParaDocumentoPorId, type AdminLogo } from "@/lib/aliados/logoServidor";
import { createAdminClient } from "@/lib/supabase/admin";
import { SolicitudPendiente, type DatosSolicitudHotel } from "@/components/cotizacion/SolicitudPendiente";
import { estaPendienteTarifa } from "@/lib/reservar/solicitudHotel";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const sb = await createClient();
  const { data: cot } = await sb.from("cotizaciones").select("codigo, detalle, payload, tenant").eq("id", Number(id)).maybeSingle();

  // ⚠️ generateMetadata NUNCA debe filtrar título/código/cliente de una
  // cotización a la que el visitante no tiene acceso: el <title> se renderiza
  // aparte del cuerpo de la página, así que un chequeo solo en el componente
  // no alcanza a protegerlo. Se repite aquí el mismo chequeo de tenant.
  const ctx = await contextoCotizacion();
  if (!cot || !autorizaTenant(ctx, cot.tenant)) {
    return { title: { absolute: "Cotización" } };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = cot?.detalle as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const payload = cot?.payload as any;
  const cliente = d?.venta?.cliente ?? d?.venta?.titular ?? payload?.cliente?.nombre ?? null;
  return { title: { absolute: tituloDocumento("Cotización", cot?.codigo ?? id, cliente) } };
}

type Detalle = {
  venta: Venta;
  pasajeros: ContratoPasajero[];
  hoteles: ContratoHotel[];
  vuelos: ContratoVuelo[];
  items: ContratoItem[];
  // Snapshot del detalle por habitación de los hoteles Bernalo del carrito
  // (ver `crearCotizacionCarrito`) — mismo shape que
  // `habitacionesBernaloDeContrato`, pero tomado del snapshot de la
  // cotización (todavía no existe fila real en `contrato_alojamiento_bernalo`
  // porque no se ha convertido a contrato). Ausente en cotizaciones sin
  // hoteles Bernalo.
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

const PRINT_STYLES = `
  .contrato-doc, .contrato-doc * {
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  @page { size: A4; margin: 12mm; }
  @media print {
    html, body { background: #fff !important; }
    .contrato-doc { box-shadow: none !important; }
  }
`;

export default async function CotizacionImprimiblePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const sb = await createClient();

  const { data: cot } = await sb
    .from("cotizaciones")
    .select("codigo, detalle, vigencia_hasta, tipo, payload, created_at, tenant, modo, estado, numero_contrato")
    .eq("id", Number(id))
    .maybeSingle();

  if (!cot || !cot.detalle) notFound();

  // Cierra la vía enumerable entre agencias (V2): ya no basta con conocer el
  // id — hace falta acceso al tenant de la cotización. Misma respuesta (404)
  // sin importar si el id no existe o si pertenece a la otra agencia. El
  // acceso público de verdad sigue siendo /cot/[token] (share_token
  // impredecible), que no pasa por aquí.
  const ctx = await contextoCotizacion();
  if (!autorizaTenant(ctx, cot.tenant)) notFound();

  // #120: una solicitud pendiente de tarifa se imprime sin ningún importe.
  if (estaPendienteTarifa(cot.estado))
    return <SolicitudPendiente codigo={cot.codigo} datos={(cot.detalle as { solicitudHotel?: DatosSolicitudHotel }).solicitudHotel ?? null} />;

  // #35: la comparativa se imprime con importes POR OPCIÓN, sin total global.
  if (cot.modo === "comparativa") {
    const { data: madre } = await sb.from("cotizaciones").select("*").eq("id", Number(id)).maybeSingle();
    if (!madre) notFound();
    return <PaginaImprimibleComparativa madre={madre} hoy={hoyBogota()} />;
  }

  // RNT, NIT y cuenta de pago: los de la agencia dueña de la cotización (Mayorista ≠ Minorista), igual que en el contrato.
  const agenciaRes = await cargarAgenciaDeCotizacion(sb, cot.tenant);
  // Falla explícita (no se imprime el RNT de otra agencia): error técnico, fila ausente o sin RNT en Minorista.
  if (!agenciaRes.ok) throw new Error(agenciaRes.mensaje);
  const agencia = agenciaRes.agencia;
  // #32: logo del aliado dueño de la cotización (la lectura va por service-role; el acceso a esta página ya se autorizó arriba). El emisor legal no cambia.
  const logoAliado = await logoParaDocumentoPorId(createAdminClient() as unknown as AdminLogo, Number(id), `/cotizacion/${id}`);

  const volverLink = (
    <div className="mx-auto mb-4 flex max-w-3xl items-center justify-between px-4 print:hidden">
      <Link href={`/dashboard/cotizaciones/${id}`} className="text-sm text-gray-500 hover:text-gray-800">
        ← Volver a la cotización
      </Link>
      <PrintButton />
    </div>
  );

  // ── Cotización MANUAL: usa su propio componente ───────────────────────────
  if (cot.tipo === "manual") {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d = cot.detalle as any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const payload = (cot.payload ?? {}) as any;
    const ventaSnap = (d?.venta ?? {}) as Record<string, unknown>;
    const items: { descripcion: string; cantidad?: number; tarifa_unit?: number; valor: number }[] = (d?.items ?? []).map(
      (it: Record<string, unknown>) => ({
        descripcion: String(it.descripcion ?? ""),
        cantidad: it.cantidad != null ? Number(it.cantidad) : undefined,
        tarifa_unit: it.tarifa_unit != null ? Number(it.tarifa_unit) : undefined,
        // Compat: cotizaciones viejas guardaban el valor en tarifa_adulto.
        valor: Number(it.valor ?? it.tarifa_adulto ?? 0),
      })
    );

    return (
      <div className="min-h-screen bg-gray-100 py-6">
        {volverLink}
        <div className="mx-auto max-w-3xl px-4 print:max-w-none print:px-0">
          <div className="overflow-hidden rounded-xl shadow-sm print:rounded-none print:shadow-none">
            <CotizacionManualDocumento
              codigo={cot.codigo ?? ""}
              venta={ventaSnap as Parameters<typeof CotizacionManualDocumento>[0]["venta"]}
              items={items}
              cliente={payload?.cliente ?? {}}
              incluye={d?.incluye ?? null}
              noIncluye={d?.noIncluye ?? null}
              vigenciaHasta={cot.vigencia_hasta}
              fechaEmision={cot.created_at ? String(cot.created_at).slice(0, 10) : null}
              agencia={agencia}
              logoAliado={logoAliado}
            />
          </div>
        </div>
        <style dangerouslySetInnerHTML={{ __html: PRINT_STYLES }} />
      </div>
    );
  }

  // ── Cotización del TARIFARIO: flujo original ──────────────────────────────
  const d = cot.detalle as unknown as Detalle;
  // #102: en una venta B2B asistida en NETO el documento del comprador muestra SOLO el total exigible (PVP − comisión) y los valores por ítem
  // prorrateados a NETO; nunca el PVP original ni la comisión (esos viven en la ficha interna). En PVP con comisión el documento es el de siempre.
  const netoTotalExigible = netoTotalExigibleDeDetalle(d.b2bExterno);
  // (ronda dic-2026, 4ª vuelta): términos congelados del plan B2B (`cot.payload.b2bAsistido`, ya leído arriba
  // para esta misma página) — para trasladar el efecto del ajuste de redondeo (#120) con la MISMA liquidación
  // que calculó `netoTotalExigible`, nunca una razón aproximada.
  const terminosNetoAjuste = terminosNetoAjusteDelDocumento(cot.payload);
  const evidenciaNetoPrograma = cot.tipo === "programa" && netoTotalExigible != null ? evidenciaNetoDelPayload(cot.payload) : null;
  // #461 (corrección): infantes declarados al cotizar un Programa — la cotización todavía no tiene pasajeros reales que contar.
  const infantesProgramaCotizacion = cot.tipo === "programa" ? infantesDeCotizacionPrograma(cot.payload) : null;
  // #461 (corrección Codex, dic-2026): esta ruta PRIVADA nunca pasaba `estadoCotizacion` — `ContratoDocumento` caía a su default interno ("abierta"),
  // así que una cotización de Programa ya CONVERTIDA (o vencida/descartada) seguía mostrando "COTIZACIÓN VIGENTE" aquí, mientras la ruta COMPARTIDA
  // (`/cot/[token]`) sí calculaba el estado real. MISMA derivación que esa ruta (nunca otra regla): un número de contrato vinculado o
  // `estado = 'convertida'` manda sobre cualquier otra cosa (si ya es un contrato, no puede "vencer" ni "descartarse" después).
  const estadoCotizacion = cot.tipo === "programa"
    ? {
        estado: (cot.numero_contrato || cot.estado === "convertida"
          ? "convertida"
          : cot.estado === "descartada"
            ? "descartada"
            : cotizacionVencida(cot.vigencia_hasta, hoyBogota())
              ? "vencida"
              : "abierta") as "convertida" | "descartada" | "vencida" | "abierta",
        numeroContrato: cot.numero_contrato ?? null,
      }
    : null;

  return (
    <div className="min-h-screen bg-gray-100 py-6">
      {volverLink}
      <div className="mx-auto max-w-3xl px-4 print:max-w-none print:px-0">
        <div className="overflow-hidden rounded-xl shadow-sm print:rounded-none print:shadow-none">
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
            estadoCotizacion={estadoCotizacion}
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
            paqueteSnapshot={snapshotDelDocumento(d, cot.payload)}
          />
        </div>
      </div>
      <style dangerouslySetInnerHTML={{ __html: PRINT_STYLES }} />
    </div>
  );
}
