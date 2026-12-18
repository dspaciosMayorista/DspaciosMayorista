import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { ProgramasLista, type ProgramaListado } from "./ProgramasLista";
import { precioUnitarioCategoria, pvpPublicoConAsistencia, type ProgramaPrecioCabecera } from "@/lib/programas/precioReserva57";
import { cargarConfigAsistenciaPublica } from "@/lib/programas/asistenciaCubierta461";
import { ventaAsistenciaPublicaPersona } from "@/lib/programas/asistenciaPublica461";

export const dynamic = "force-dynamic";

export default async function ProgramasPage() {
  const sb = await createClient();
  const { data: programas } = await sb
    .from("programas")
    .select("id, nombre, subtitulo, dias, noches, vigencia_desde, vigencia_hasta, moneda, pct_mk, pct_fee_tarjeta, asistencia_medica_dia, modo_precio_matriz, publicado, activo, destino_fijo_id, proveedores!programas_proveedor_id_fkey(nombre), programa_destinos_fijos(nombre, es_provisional)")
    .order("created_at", { ascending: false });

  // Precio "desde" por programa (mínimo neto publicado, informativo).
  const ids = (programas ?? []).map((p) => p.id);
  const desde = new Map<number, { valor: number; moneda: string; tipo: "neto" | "pvp"; asistenciaAparte: boolean }>();
  const programaPorId = new Map((programas ?? []).map((p) => [p.id, p] as const));
  // #461: el «desde» interno es la tarifa PÚBLICA (con la asistencia que cobra la reserva según la configuración de servicios). Sin configuración legible: sin «desde» (nunca un número adivinado).
  const { porPrograma: cfgAsis } = await cargarConfigAsistenciaPublica((programas ?? []).filter((p) => p.modo_precio_matriz === "pvp_proveedor").map((p) => p.id));
  const sinImporte = new Set<number>();
  const monedaPorPrograma = new Map((programas ?? []).map((p) => [p.id, p.moneda ?? "USD"] as const));
  if (ids.length) {
    const { data: precios } = await sb
      .from("programa_precios")
      .select("neto, pvp_proveedor, bajo_solicitud, programa_categorias(programa_id)")
      .eq("acomodacion", "doble"); // «Desde» (TASKS #92): solo la tarifa DOBLE
    for (const row of precios ?? []) {
      const pid = (row.programa_categorias as unknown as { programa_id: number } | null)?.programa_id;
      if (pid == null) continue;
      const prog = programaPorId.get(pid);
      const moneda = monedaPorPrograma.get(pid) ?? "USD";
      let valor = 0, tipo: "neto" | "pvp" = "neto";
      if (prog?.modo_precio_matriz === "pvp_proveedor") {
        // #461: con «Precio de venta del proveedor» el «desde» es el PVP al cliente con fee (la MISMA función que la ficha y la reserva), nunca el neto que el programa conserva de su modalidad anterior.
        const u = precioUnitarioCategoria({ moneda, pct_mk: Number(prog.pct_mk) || 0, pct_fee_tarjeta: Number(prog.pct_fee_tarjeta) || 0, asistencia_medica_dia: Number(prog.asistencia_medica_dia) || 0, dias: prog.dias, modo_precio_matriz: "pvp_proveedor" } as ProgramaPrecioCabecera, { acomodacion: "doble", neto: row.neto, pvp_proveedor: row.pvp_proveedor, bajo_solicitud: row.bajo_solicitud });
        if (!u) continue;
        const extra = ventaAsistenciaPublicaPersona(cfgAsis.get(pid) ?? { tipo: "no_disponible" }, { moneda, pct_mk: Number(prog.pct_mk) || 0, pct_fee_tarjeta: Number(prog.pct_fee_tarjeta) || 0, asistencia_medica_dia: Number(prog.asistencia_medica_dia) || 0, modo_precio_matriz: "pvp_proveedor" }, { desde: prog.vigencia_desde ?? null, hasta: prog.vigencia_hasta ?? null, dias: prog.dias, noches: prog.noches ?? null });
        const publico = pvpPublicoConAsistencia(u.pvp, extra);
        if (publico == null) { sinImporte.add(pid); continue; }
        valor = publico; tipo = "pvp";
      } else {
        valor = row.neto ?? 0;
        if (valor <= 0) continue;
      }
      const prev = desde.get(pid);
      if (!prev || valor < prev.valor) desde.set(pid, { valor, moneda, tipo, asistenciaAparte: false });
    }
  }

  const listado: ProgramaListado[] = (programas ?? []).map((p) => ({
    id: p.id,
    nombre: p.nombre,
    subtitulo: p.subtitulo,
    dias: p.dias,
    noches: p.noches,
    publicado: p.publicado,
    activo: p.activo,
    destino_fijo_id: p.destino_fijo_id,
    destino: (p.programa_destinos_fijos as unknown as { nombre: string } | null)?.nombre ?? null,
    destino_es_provisional: (p.programa_destinos_fijos as unknown as { es_provisional?: boolean | null } | null)?.es_provisional === true,
    proveedor: (p.proveedores as unknown as { nombre: string } | null)?.nombre ?? null,
    desde: sinImporte.has(p.id) ? null : (desde.get(p.id) ?? null),
  }));

  return (
    <div className="mx-auto max-w-5xl p-4 md:p-8">
      <Link href="/dashboard/producto" className="text-sm text-gray-400 hover:text-gray-700">
        ← Producto
      </Link>
      <div className="mt-2 mb-8 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Programas (circuitos)</h1>
          <p className="mt-1 text-sm text-gray-500">
            Circuitos completos de un proveedor (multi-ciudad, en USD). Monta el del proveedor,
            ajusta tu markup y publícalo al tarifario.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/dashboard/producto/programas/calculadora">
            <Button variant="secondary">🧮 Calculadora de precios</Button>
          </Link>
          <Link href="/dashboard/producto/programas/nuevo">
            <Button style={{ backgroundColor: "var(--brand-primary)" }}>+ Nuevo programa</Button>
          </Link>
        </div>
      </div>

      <ProgramasLista programas={listado} />
    </div>
  );
}
