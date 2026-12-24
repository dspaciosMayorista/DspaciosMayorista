// #461 — Página (servidor) de COTIZACIÓN personalizada de un Programa. La comparten el visitante anónimo (`/tarifario/programa/[id]/cotizar`) y el aliado B2B (`/portal/b2b/programas/[id]/cotizar`).
// Carga los MISMOS datos de precio que la reserva interna (solo PVP; jamás netos) y los entrega al MISMO formulario en modo «cotización»; el servidor recalcula todo al guardar.
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProgramaDetalle } from "@/lib/programas";
import { cargarTablasPvp88 } from "@/lib/programas/estanciaHotelDatos88";
import { esModoHotel, estadoItinerario, nochesIncluidasPrograma } from "@/lib/programas/estanciaHotel88";
import { programaVisibleEnPublico } from "@/lib/programas/destinoFijo";
import { formatFecha } from "@/lib/utils";
import { ProgramaReservaForm, type CategoriaReserva } from "@/app/(dashboard)/dashboard/reservar/programa/[id]/ProgramaReservaForm";
import { seleccionDesdeSearchParams } from "@/lib/programas/seleccionPreviaUrl";

export async function PaginaCotizarPrograma({
  id,
  contexto,
  soloPreview = false,
  searchParams,
}: {
  id: number;
  contexto: "publico" | "aliado";
  /** #461 (corrección Codex, dic-2026 — ronda 2, item 2): vista previa de comisión de un aliado — mismo formulario completo, sin cliente ni guardar. */
  soloPreview?: boolean;
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  if (!Number.isInteger(id) || id <= 0) notFound();
  const sb = await createClient();
  const det = await getProgramaDetalle(sb, id);
  // Fuera del panel interno solo se cotiza un programa PUBLICADO con destino (la misma regla de la ficha pública).
  if (!det || !programaVisibleEnPublico(det.programa)) notFound();

  // Servicios configurados: SOLO qué son y su origen (nombre/categoría); la lectura de la configuración usa la clave de servicio porque la tabla es interna. Falla cerrado.
  const admin = createAdminClient();
  const { data: cfgServ, error: errCfg } = await admin.from("programa_servicios").select("servicio_id, origen").eq("programa_id", id).order("orden");
  const idsServ = (cfgServ ?? []).map((c) => c.servicio_id);
  const { data: srvRows, error: errSrv } = idsServ.length ? await admin.from("servicios_adicionales").select("id, nombre, categoria").in("id", idsServ) : { data: [] as { id: number; nombre: string; categoria: string | null }[], error: null };
  const errorServicios = !!(errCfg || errSrv) || (srvRows ?? []).length !== new Set(idsServ).size;
  const nombreServ = new Map((srvRows ?? []).map((x) => [x.id, x]));
  const serviciosPrograma = (cfgServ ?? []).map((c) => ({ servicioId: c.servicio_id, nombre: nombreServ.get(c.servicio_id)?.nombre ?? `Servicio #${c.servicio_id}`, categoria: nombreServ.get(c.servicio_id)?.categoria ?? "otro", origen: c.origen }));

  const modoSalida = det.programa.modo_precio === "salida";
  const modoHotel = esModoHotel(det.programa.modo_precio);
  const estancia = modoHotel ? await cargarTablasPvp88(sb, id, det.programa) : null;
  const incluidas = nochesIncluidasPrograma(det.programa);
  const categorias: CategoriaReserva[] = modoHotel ? [] : modoSalida
    ? det.salidas.map((s) => ({
        id: s.id,
        nombre: [[s.etiqueta, s.fecha_desde ? formatFecha(s.fecha_desde) : null].filter(Boolean).join(" — ") || "Salida", s.columna, s.noches != null ? `${s.noches}N` : null].filter(Boolean).join(" · "),
        precios: s.precios.map((p) => ({ acomodacion: p.acomodacion, pvp: p.pvp, pvpPublico: p.pvpPublico, bajoSolicitud: s.bajo_solicitud })),
        noches: s.noches,
        fechaSugerida: s.fecha_desde,
      }))
    : det.categorias.map((c, i) => ({ id: c.id, nombre: c.nombre ?? `Categoría ${i + 1}`, precios: c.precios.map((p) => ({ acomodacion: p.acomodacion, pvp: p.pvp, pvpPublico: p.pvpPublico, bajoSolicitud: p.bajo_solicitud })) }));

  return (
    <div className="mx-auto max-w-3xl p-4 md:p-8" data-testid="pagina-cotizar-programa">
      {/* #461 (corrección): la ficha real del programa es la pública (`/tarifario/programa/[id]`), igual para el aliado — ahí ya está el botón "Cotizar" que trae aquí. Antes el aliado
          volvía a la vista previa de comisión (`/portal/b2b/programas/[id]`, cubre solo 2 de 3 estructuras de precio y confunde "sin configurar" con "no soportada"), no a la ficha. */}
      <Link href={`/tarifario/programa/${id}`} className="text-sm text-gray-400 hover:text-gray-700">← Ver programa</Link>
      <h1 className="mt-2 text-2xl font-semibold text-gray-900">{soloPreview ? "Comisión de" : "Cotizar ·"} {det.programa.nombre}</h1>
      <p className="mb-6 text-sm text-gray-500">
        {det.programa.subtitulo ?? ""}{det.programa.dias ? ` · ${det.programa.dias} días / ${det.programa.noches ?? ""} noches` : ""} · {det.programa.moneda}
      </p>
      {errorServicios ? (
        <p role="alert" data-testid="error-lectura-servicios" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          No fue posible cargar esta cotización en este momento. Recarga la página; si el problema continúa, contacta a tu asesor.
        </p>
      ) : modoHotel && !estancia?.ok ? (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">No se pudieron cargar los hoteles y precios del programa. Inténtalo de nuevo en unos minutos.</p>
      ) : (modoHotel && estancia?.ok && !estancia.tablas.length) || (!modoHotel && !categorias.length) ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Este programa aún no tiene precios cargados.</p>
      ) : (
        <ProgramaReservaForm
          modo="cotizacion"
          contextoCotizacion={contexto}
          programaId={id}
          moneda={det.programa.moneda}
          dias={det.programa.dias}
          vigenciaDesde={det.programa.vigencia_desde}
          vigenciaHasta={det.programa.vigencia_hasta}
          categorias={categorias}
          asesores={[]}
          modoSalida={modoSalida}
          edadNinoMin={det.programa.edad_nino_min ?? 2}
          edadNinoMax={det.programa.edad_nino_max ?? 11}
          edadInfanteMax={det.programa.edad_infante_max ?? 1}
          hoteles={modoHotel && estancia?.ok ? estancia.tablas : undefined}
          nochesIncluidas={modoHotel && incluidas.ok ? incluidas.noches : null}
          errorPrograma={modoHotel && !incluidas.ok ? incluidas.error : null}
          itinerario={det.dias}
          serviciosPrograma={serviciosPrograma}
          asistenciaDiariaPvp={det.programa.modo_precio_matriz === "pvp_proveedor" && (Number(det.programa.asistencia_medica_dia) || 0) > 0}
          aliados={[]}
          blackouts={det.blackouts}
          errorItinerarioPrograma={estadoItinerario(det.dias, det.programa.dias ?? null).mensaje}
          soloPreview={soloPreview}
          seleccionInicial={seleccionDesdeSearchParams(searchParams)}
        />
      )}
    </div>
  );
}
