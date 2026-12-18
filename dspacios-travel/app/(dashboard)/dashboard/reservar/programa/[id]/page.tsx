import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getProgramaDetalle } from "@/lib/programas";
import { cargarTablasPvp88 } from "@/lib/programas/estanciaHotelDatos88";
import { esModoHotel, estadoItinerario, nochesIncluidasPrograma } from "@/lib/programas/estanciaHotel88";
import { formatFecha } from "@/lib/utils";
import { listarAliadosParaAsistencia } from "@/lib/cotizacion/asistidaB2BServidor";
import { ProgramaReservaForm, type CategoriaReserva } from "./ProgramaReservaForm";
import { cargarPrecargaCotizacionPrograma } from "@/lib/programas/precargaCotizacion.server";

export const dynamic = "force-dynamic";

export default async function ReservarProgramaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ cotizacion?: string }> }) {
  const { id: idStr } = await params;
  const { cotizacion: cotStr } = await searchParams;
  const id = Number(idStr);
  if (!Number.isFinite(id)) notFound();

  const sb = await createClient();
  const det = await getProgramaDetalle(sb, id);
  if (!det) notFound();

  // #461 (migraciones 367/368): servicios adicionales configurados (solo qué son y su origen; los márgenes y costos nunca salen del servidor). FALLA CERRADO: si no se pueden leer, NO se muestra el
  // formulario (un servicio obligatorio no se puede ocultar en silencio); el servidor tampoco reserva sin leerlos.
  const { data: cfgServ, error: errCfgServ } = await sb.from("programa_servicios").select("servicio_id, origen").eq("programa_id", id).order("orden");
  const idsServ = (cfgServ ?? []).map((c) => c.servicio_id);
  const { data: srvRows, error: errSrvRows } = idsServ.length ? await sb.from("servicios_adicionales").select("id, nombre, categoria").in("id", idsServ) : { data: [] as { id: number; nombre: string; categoria: string | null }[], error: null };
  const errorServicios = !!(errCfgServ || errSrvRows) || (srvRows ?? []).length !== new Set(idsServ).size;
  const nombreServ = new Map((srvRows ?? []).map((x) => [x.id, x]));
  const serviciosPrograma = (cfgServ ?? []).map((c) => ({ servicioId: c.servicio_id, nombre: nombreServ.get(c.servicio_id)?.nombre ?? `Servicio #${c.servicio_id}`, categoria: nombreServ.get(c.servicio_id)?.categoria ?? "otro", origen: c.origen }));

  const { data: asesoresRows } = await sb.from("asesores").select("nombre, email").order("nombre");
  const asesores = (asesoresRows ?? [])
    .filter((a): a is { nombre: string; email: string } => !!a.email)
    .map((a) => ({ nombre: a.nombre, email: a.email }));

  // PR #409 — aliados activos del catálogo para vender B2B con PVP o NETO (mismo listado y mismos roles que la venta asistida del carrito).
  const listaAliados = await listarAliadosParaAsistencia(sb);
  const aliados = listaAliados.ok && listaAliados.puede ? listaAliados.aliados : [];

  // #461 — CONVERSIÓN de una cotización de programa: precarga lo cotizado y detecta si el precio de HOY cambió (el servidor recalcula con el mismo cuerpo de la reserva).
  const precarga = cotStr ? await cargarPrecargaCotizacionPrograma(sb, Number(cotStr), id) : null;
  const modoSalida = det.programa.modo_precio === "salida";
  // #88: programa por hotel y vigencia — tablas de PVP por hotel (nunca netos), calculadas en el servidor.
  const modoHotel = esModoHotel(det.programa.modo_precio);
  const estancia = modoHotel ? await cargarTablasPvp88(sb, id, det.programa) : null;
  const incluidas = nochesIncluidasPrograma(det.programa);
  const categorias: CategoriaReserva[] = modoHotel ? [] : modoSalida
    ? det.salidas.map((s) => ({
        id: s.id,
        // Nombre + fecha SIEMPRE concatenados (antes la etiqueta tapaba la
        // fecha real) — así el desplegable reemplaza al calendario aparte.
        nombre: [
          [s.etiqueta, s.fecha_desde ? formatFecha(s.fecha_desde) : null].filter(Boolean).join(" — ") || "Salida",
          s.columna,
          s.noches != null ? `${s.noches}N` : null,
        ]
          .filter(Boolean)
          .join(" · "),
        precios: s.precios.map((p) => ({ acomodacion: p.acomodacion, pvp: p.pvp, pvpPublico: p.pvpPublico, bajoSolicitud: s.bajo_solicitud })),
        noches: s.noches,
        fechaSugerida: s.fecha_desde,
      }))
    : det.categorias.map((c, i) => ({
        id: c.id,
        nombre: c.nombre ?? `Categoría ${i + 1}`,
        precios: c.precios.map((p) => ({ acomodacion: p.acomodacion, pvp: p.pvp, pvpPublico: p.pvpPublico, bajoSolicitud: p.bajo_solicitud })),
      }));

  return (
    <div className="mx-auto max-w-3xl p-4 md:p-8">
      <Link href={`/tarifario/programa/${id}`} className="text-sm text-gray-400 hover:text-gray-700">
        ← Ver programa
      </Link>
      <h1 className="mt-2 text-2xl font-semibold text-gray-900">Reservar · {det.programa.nombre}</h1>
      <p className="mb-6 text-sm text-gray-500">
        {det.programa.subtitulo ?? ""}
        {det.programa.dias ? ` · ${det.programa.dias} días / ${det.programa.noches ?? ""} noches` : ""} · {det.programa.moneda}
      </p>

      {errorServicios ? (
        <p role="alert" data-testid="error-lectura-servicios" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          No se pudo leer la configuración de servicios adicionales de este programa. Por seguridad no se puede reservar sin ella: recarga la página; si el problema continúa, avisa a soporte.
        </p>
      ) : modoHotel && !estancia?.ok ? (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          No se pudieron cargar los hoteles y precios del programa. Inténtalo de nuevo en unos minutos.
        </p>
      ) : modoHotel && estancia?.ok && !estancia.tablas.length ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Este programa aún no tiene hoteles ni precios cargados.
        </p>
      ) : !modoHotel && !categorias.length ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Este programa aún no tiene {modoSalida ? "salidas" : "categorías"}/precios cargados.
        </p>
      ) : (
        <ProgramaReservaForm
          programaId={id}
          moneda={det.programa.moneda}
          dias={det.programa.dias}
          vigenciaDesde={det.programa.vigencia_desde}
          vigenciaHasta={det.programa.vigencia_hasta}
          categorias={categorias}
          asesores={asesores}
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
          aliados={aliados}
          blackouts={det.blackouts}
          errorItinerarioPrograma={estadoItinerario(det.dias, det.programa.dias ?? null).mensaje}
          precarga={precarga ?? undefined}
        />
      )}
    </div>
  );
}
