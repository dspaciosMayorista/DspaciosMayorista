// #461 — obligaciones y costos que nacen de los servicios adicionales de un programa. PURO. Cada servicio es SU obligación con SU proveedor (nunca se mezcla con la del programa base):
// el costo de cada servicio va a la misma columna de `ventas` que su CxP (asistencia → costo_asistencia; tour/traslado y «otro» → costo_receptivo).
import { costosServicioPorColumna } from "../reservar/serviciosPaquete.ts";
import type { LineaServicioPrograma } from "./serviciosAdicionales461.ts";

export type ProveedorObligacion = { nombre: string | null; aplicaRetencion: boolean; pctRetencion: number };
export type FilaCxpServicio = {
  proveedor: string | null; tipo_proveedor: string; servicio: string; valor_total: number; fecha_obligacion: string;
  aplica_retencion: boolean; pct_retencion: number; observaciones: string; servicio_id: number | null; moneda: string;
  valor_cop_costo?: number; trm_costo?: number;
};

export function cxpDeServicios(
  lineas: readonly LineaServicioPrograma[],
  proveedores: ReadonlyMap<number, ProveedorObligacion>,
  o: { fecha: string; programaNombre: string; trmCosto: number | null; equivalenteCop: (valor: number, trm: number) => number },
): { ok: true; filas: FilaCxpServicio[] } | { ok: false; error: string } {
  const filas: FilaCxpServicio[] = [];
  for (const l of lineas) {
    if (!(l.costo > 0)) continue; // un servicio de costo 0 no genera obligación
    const p = proveedores.get(l.proveedorId);
    if (!p) return { ok: false, error: `El proveedor del servicio «${l.nombre}» ya no existe en el catálogo: corrígelo antes de reservar.` };
    const usd = l.moneda === "USD";
    if (usd && o.trmCosto == null) return { ok: false, error: `El servicio «${l.nombre}» está en USD: falta la TRM de costos para registrar su obligación.` };
    filas.push({
      proveedor: p.nombre, tipo_proveedor: l.tipoCxp, servicio: `${l.nombre} · ${o.programaNombre}`, valor_total: l.costo, fecha_obligacion: o.fecha,
      aplica_retencion: p.aplicaRetencion, pct_retencion: p.pctRetencion, observaciones: l.diaria ? "Generado automáticamente desde el tarifario (programa · asistencia por día)" : "Generado automáticamente desde el tarifario (programa · servicio adicional)",
      servicio_id: l.servicioId, moneda: l.moneda,
      ...(usd ? { valor_cop_costo: o.equivalenteCop(l.costo, o.trmCosto as number), trm_costo: o.trmCosto as number } : {}),
    });
  }
  return { ok: true, filas };
}

/** Costos de servicio por columna de `ventas` (a 2 decimales). */
export function costosDeServicios(lineas: readonly LineaServicioPrograma[]): { costo_receptivo: number; costo_asistencia: number } {
  const c = costosServicioPorColumna(lineas.filter((l) => l.costo > 0).map((l) => ({ tipoCxp: l.tipoCxp, costo: l.costo })));
  return { costo_receptivo: Math.round(c.costo_receptivo * 100) / 100, costo_asistencia: Math.round(c.costo_asistencia * 100) / 100 };
}

/** Líneas de `contrato_items` de los servicios, con el MISMO formato que la reserva de paquetes: «Servicio · nombre · N pax», 1 unidad a su venta (el documento del cliente las describe como incluidas, sin precio propio). */
export function itemsDeServicios(lineas: readonly LineaServicioPrograma[]): { descripcion: string; pvp: number }[] {
  // Con fechas REALES de cobertura (asistencia): «Servicio · nombre · ida → regreso · N pax» (el formato que ya lee el documento del cliente). Sin fechas (tour, traslado…): como siempre; el documento dice «Por confirmar».
  return lineas.map((l) => ({ descripcion: `Servicio · ${l.nombre}${l.fechas ? ` · ${l.fechas.desde === l.fechas.hasta ? l.fechas.desde : `${l.fechas.desde} → ${l.fechas.hasta}`}` : ""} · ${l.paxConSilla + l.infantes} pax`, pvp: l.pvp }));
}
