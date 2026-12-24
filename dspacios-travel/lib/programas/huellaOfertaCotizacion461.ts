// #461 — Huella de la OFERTA de una cotización de programa. Pura. Se guarda al cotizar y se vuelve a calcular al convertir: si la reserva no es la misma oferta
// (programa, categoría/salida/hotel, fechas, habitaciones, niños, estancia, servicios, aliado y modalidad), la base rechaza la conversión sin numerar.
import { createHash } from "node:crypto";

export type OfertaCotizacionPrograma = {
  programaId: number; categoriaId: number; salidaId?: number | null; fechaIda: string; paxPorAcom: Record<string, number>; ninos: number; infantes: number;
  estancia?: { hotelId: number; modalidad: string; nochesAdicionales: number } | null; serviciosAdicionales?: number[] | null;
  /** «interno» (visitante o personal) o «agencia»/«freelance». */
  tipoAsesor: string; aliadoId?: number | null; modoCompra?: string | null;
};

export function huellaOfertaCotizacionPrograma(o: OfertaCotizacionPrograma): string {
  const hab = Object.entries(o.paxPorAcom ?? {}).filter(([, n]) => Number(n) > 0).map(([k, n]) => [k, Number(n)] as const).sort((a, b) => a[0].localeCompare(b[0]));
  const forma = {
    p: Number(o.programaId), c: Number(o.categoriaId) || 0, s: o.salidaId ? Number(o.salidaId) : null, f: String(o.fechaIda), h: hab, n: Number(o.ninos) || 0, i: Number(o.infantes) || 0,
    e: o.estancia ? [Number(o.estancia.hotelId), String(o.estancia.modalidad), Number(o.estancia.nochesAdicionales) || 0] : null,
    v: [...new Set((o.serviciosAdicionales ?? []).map(Number))].sort((a, b) => a - b),
    t: o.tipoAsesor === "agencia" || o.tipoAsesor === "freelance" ? o.tipoAsesor : "interno",
    a: o.aliadoId ? Number(o.aliadoId) : null, m: o.modoCompra === "comisionable" || o.modoCompra === "neta" ? o.modoCompra : null,
  };
  return createHash("sha256").update(JSON.stringify(forma)).digest("hex");
}
