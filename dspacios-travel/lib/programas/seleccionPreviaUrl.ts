// #461 (corrección Codex, dic-2026 — ronda 2/3, item 2) — "preserve selection when continuing to quotation". Pura, sin React ni Supabase: así se
// puede probar con `pruebas/**/*.test.ts` (test:unit) sin arrastrar el cargador de JSX.
//
// `hrefCotizarConSeleccion` (la codificación, en `ProgramaReservaForm.tsx`) arma la URL del enlace "Cotizar este programa para un cliente" de la
// vista previa de comisión (`soloPreview`) con la selección ACTUAL (categoría/salida/hotel+vigencia/habitaciones/niños/infantes/servicios/
// modalidad de compra) — NUNCA un importe. `seleccionDesdeSearchParams` es la decodificación correspondiente, usada por `PaginaCotizarPrograma`
// para sembrar el estado INICIAL del formulario real; el servidor revalida/recalcula todo igual que con cualquier otra selección manual.
import type { ModalidadServicios } from "@/lib/programas/estanciaHotel88";
import type { ModoCompra } from "@/lib/reservar/comisionReserva";

export type SeleccionPreviaUrl = {
  categoriaId?: number;
  habs?: Record<string, number>;
  ninos?: number;
  infantes?: number;
  fechaIda?: string;
  serviciosSel?: number[];
  estancia?: { hotelId: number; modalidad: ModalidadServicios; nochesAdicionales: number };
  modoCompra?: ModoCompra;
};

export function seleccionDesdeSearchParams(sp: Record<string, string | string[] | undefined> | undefined): SeleccionPreviaUrl | undefined {
  if (!sp) return undefined;
  const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const num = (v: string | string[] | undefined) => { const n = Number(uno(v)); return Number.isFinite(n) && n > 0 ? n : undefined; };
  const categoriaId = num(sp.salida) ?? num(sp.categoria);
  const habs: Record<string, number> = {};
  for (const [k, v] of Object.entries(sp)) {
    if (!k.startsWith("hab_")) continue;
    const n = num(v);
    if (n != null) habs[k.slice(4)] = n;
  }
  const hotelId = num(sp.hotel);
  const modalidadParam = uno(sp.modalidad);
  const modoParam = uno(sp.modo);
  const serv = uno(sp.serv);
  const seleccion: SeleccionPreviaUrl = {
    ...(categoriaId != null ? { categoriaId } : {}),
    ...(Object.keys(habs).length ? { habs } : {}),
    ...(num(sp.ninos) != null ? { ninos: num(sp.ninos) } : {}),
    ...(num(sp.infantes) != null ? { infantes: num(sp.infantes) } : {}),
    ...(uno(sp.fecha) ? { fechaIda: String(uno(sp.fecha)) } : {}),
    ...(serv ? { serviciosSel: serv.split(",").map(Number).filter((n) => Number.isFinite(n) && n > 0) } : {}),
    ...(hotelId != null ? { estancia: { hotelId, modalidad: (modalidadParam === "regular" ? "regular" : "privado") as ModalidadServicios, nochesAdicionales: num(sp.adicionales) ?? 0 } } : {}),
    ...(modoParam === "comisionable" || modoParam === "neta" ? { modoCompra: modoParam as ModoCompra } : {}),
  };
  return Object.keys(seleccion).length ? seleccion : undefined;
}

/**
 * Codificación inversa — usada por `ProgramaReservaForm.hrefCotizarConSeleccion` (y por la batería de pruebas, para un round-trip exacto). Solo
 * incluye un parámetro cuando el valor correspondiente aplica — nunca un `0`/cadena vacía que luego se interprete como "elegido a propósito".
 */
export function queryStringDeSeleccion(input: {
  modoSalida: boolean; modoHotel: boolean; categoriaId: number; hotelId?: number; modalidad?: ModalidadServicios; adicionales?: number;
  fechaIda?: string; ninos?: number; infantes?: number; habs: Record<string, number>; serviciosSel: number[]; modoCompra?: ModoCompra | "";
}): string {
  const qs = new URLSearchParams();
  if (input.modoSalida) qs.set("salida", String(input.categoriaId));
  else if (input.modoHotel) {
    if (input.hotelId) qs.set("hotel", String(input.hotelId));
    qs.set("modalidad", input.modalidad ?? "privado");
    if (input.adicionales) qs.set("adicionales", String(input.adicionales));
  } else if (input.categoriaId) qs.set("categoria", String(input.categoriaId));
  if (input.fechaIda) qs.set("fecha", input.fechaIda);
  if (Number(input.ninos) > 0) qs.set("ninos", String(input.ninos));
  if (Number(input.infantes) > 0) qs.set("infantes", String(input.infantes));
  for (const [acom, n] of Object.entries(input.habs)) if (Number(n) > 0) qs.set(`hab_${acom}`, String(n));
  if (input.serviciosSel.length) qs.set("serv", input.serviciosSel.join(","));
  if (input.modoCompra) qs.set("modo", input.modoCompra);
  return qs.toString();
}
