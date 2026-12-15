import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ProgramaEditor } from "./ProgramaEditor";
import { cargarCatalogoHoteles88 } from "@/lib/programas/estanciaHotelDatos88";
import { esModoHotel } from "@/lib/programas/estanciaHotel88";

export const dynamic = "force-dynamic";

export default async function ProgramaDetallePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id)) notFound();

  const sb = await createClient();
  const [
    { data: programa },
    { data: proveedores },
    { data: ciudades },
    { data: dias },
    { data: categorias },
    { data: hoteles },
    { data: precios },
    { data: salidas },
    { data: inclusiones },
    { data: tours },
    { data: blackouts },
    { data: destinos },
    { data: destinosFijos },
    { data: serviciosConfig, error: errServiciosConfig },
    { data: serviciosCatalogo, error: errServiciosCatalogo },
  ] = await Promise.all([
    sb.from("programas").select("*").eq("id", id).maybeSingle(),
    sb.from("proveedores").select("id, nombre").order("nombre"),
    sb.from("programa_ciudades").select("*").eq("programa_id", id).order("orden"),
    sb.from("programa_dias").select("*").eq("programa_id", id).order("dia"),
    sb.from("programa_categorias").select("*").eq("programa_id", id).order("orden"),
    sb.from("programa_categoria_hoteles").select("*, programa_categorias!inner(programa_id)").eq("programa_categorias.programa_id", id),
    sb.from("programa_precios").select("*, programa_categorias!inner(programa_id)").eq("programa_categorias.programa_id", id),
    sb.from("programa_salidas").select("*").eq("programa_id", id).order("orden"),
    sb.from("programa_inclusiones").select("*").eq("programa_id", id).order("orden"),
    sb.from("programa_tours").select("*").eq("programa_id", id).order("orden"),
    sb.from("programa_blackouts").select("*").eq("programa_id", id).order("fecha_inicio"),
    sb.from("destinos").select("id, nombre, codigo_iata").order("nombre"),
    sb.from("programa_destinos_fijos").select("id, nombre, es_provisional").order("nombre"),
    // #461 (migraciones 367/368): cualquier error de lectura (incluida una tabla inexistente) se MUESTRA y bloquea el guardado de la pestaña: una lista vacía por un error se guardaría encima de la configuración real.
    sb.from("programa_servicios").select("servicio_id, origen, modo, pct_mk").eq("programa_id", id).order("orden"),
    sb.from("servicios_adicionales").select("id, nombre, categoria, moneda, proveedores(nombre)").eq("activo", true).order("nombre"),
  ]);

  if (!programa) notFound();

  // #88: el catálogo de hoteles/vigencias/noches (con netos) solo se carga para quien edita el programa.
  let catalogoHoteles;
  if (esModoHotel(programa.modo_precio)) {
    const r = await cargarCatalogoHoteles88(sb, id);
    if (!r.ok) throw new Error("No se pudo leer el catálogo de hoteles del programa.");
    catalogoHoteles = r.catalogo;
  }

  return (
    <div className="mx-auto max-w-5xl p-4 md:p-8">
      <Link href="/dashboard/producto/programas" className="text-sm text-gray-400 hover:text-gray-700">
        ← Programas
      </Link>
      <ProgramaEditor
        programa={programa}
        proveedores={proveedores ?? []}
        ciudades={ciudades ?? []}
        dias={dias ?? []}
        categorias={categorias ?? []}
        hoteles={(hoteles ?? []) as never[]}
        precios={(precios ?? []) as never[]}
        salidas={salidas ?? []}
        inclusiones={inclusiones ?? []}
        tours={tours ?? []}
        blackouts={blackouts ?? []}
        serviciosConfig={serviciosConfig ?? []}
        serviciosError={!!(errServiciosConfig || errServiciosCatalogo)}
        serviciosCatalogo={(serviciosCatalogo ?? []).map((c) => ({ id: c.id, nombre: c.nombre, categoria: c.categoria, moneda: c.moneda, proveedor: (c.proveedores as unknown as { nombre: string } | null)?.nombre ?? null }))}
        destinos={destinos ?? []}
        destinosFijos={destinosFijos ?? []}
        catalogoHoteles={catalogoHoteles}
      />
    </div>
  );
}
