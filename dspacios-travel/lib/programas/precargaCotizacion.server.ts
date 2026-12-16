// #461 — Precarga de la reserva interna con una COTIZACIÓN de programa guardada, y detección del cambio de precio. Solo lectura: no escribe nada.
// El acceso replica el de la ficha interna de cotizaciones (mismo tenant); el precio de HOY se recalcula con el MISMO cuerpo de la reserva (calcularCotizacionPrograma).
import type { createClient } from "@/lib/supabase/server";
import { contextoCotizacion, autorizaTenant } from "@/lib/cotizacion/acceso";
import { calcularCotizacionPrograma, type CotizacionProgramaInput } from "@/app/(dashboard)/dashboard/reservar/actions";

type Sb = Awaited<ReturnType<typeof createClient>>;

export type PrecargaCotizacionPrograma = {
  cotizacionId: number; categoriaId: number; paxPorAcom: Record<string, number>; ninos: number; infantes: number; fechaIda: string;
  estancia?: { hotelId: number; modalidad: "privado" | "regular"; nochesAdicionales: number }; serviciosAdicionales: number[];
  cliente: { nombres: string; apellidos: string; telefono: string; email: string };
  b2b?: { tipoAsesor: "agencia" | "freelance"; aliadoId: number; modoCompra: "comisionable" | "neta" };
  precioCotizado: number; cambio: { anterior: number; actual: number } | null;
  /** Pasajeros ADICIONALES que el aliado dejó preparados (el titular es el cliente): se precargan en la reserva, el personal los revisa. */
  pasajeros: { nombres: string; apellidos: string; tipoDoc: string; numeroDoc: string; fechaNacimiento: string; nacionalidad: string }[];
};

export async function cargarPrecargaCotizacionPrograma(sb: Sb, cotizacionId: number, programaId: number): Promise<PrecargaCotizacionPrograma | null> {
  if (!Number.isInteger(cotizacionId) || cotizacionId <= 0) return null;
  const { data: c } = await sb.from("cotizaciones").select("id, tipo, estado, tenant, payload, numero_contrato").eq("id", cotizacionId).maybeSingle();
  if (!c || c.tipo !== "programa" || c.estado !== "abierta" || c.numero_contrato) return null;
  if (!autorizaTenant(await contextoCotizacion(), c.tenant)) return null;
  const p = (c.payload ?? {}) as { programaCotizacion?: Record<string, unknown>; cliente?: Record<string, string>; precioCotizado?: number; b2bAsistido?: { aliado_id?: number; modo_compra?: string; asistido_por?: { rol?: string } } };
  const q = p.programaCotizacion;
  if (!q || Number(q.programaId) !== programaId) return null;
  const cliente = { nombres: p.cliente?.nombres ?? "", apellidos: p.cliente?.apellidos ?? "", telefono: p.cliente?.telefono ?? "", email: p.cliente?.email ?? "" };
  const entrada = { ...(q as unknown as CotizacionProgramaInput), cliente, claveEnvio: "" } as CotizacionProgramaInput;
  const b = p.b2bAsistido;
  const b2b = b && (b.asistido_por?.rol === "agencia" || b.asistido_por?.rol === "freelance") && Number(b.aliado_id) > 0 && (b.modo_compra === "comisionable" || b.modo_compra === "neta")
    ? { tipoAsesor: b.asistido_por.rol as "agencia" | "freelance", aliadoId: Number(b.aliado_id), modoCompra: b.modo_compra as "comisionable" | "neta" } : undefined;
  // Lista que preparó el aliado (migración 325; la RLS decide quién la ve). Si no se puede leer, la conversión sigue sin ella: el personal captura los pasajeros como siempre.
  let pasajeros: PrecargaCotizacionPrograma["pasajeros"] = [];
  try {
    const { data: pa } = await (sb as unknown as { from: (t: string) => { select: (c: string) => { eq: (a: string, b: number) => { maybeSingle: () => PromiseLike<{ data: { pasajeros?: PrecargaCotizacionPrograma["pasajeros"] } | null }> } } } }).from("cotizacion_pasajeros_aliado").select("pasajeros").eq("cotizacion_id", cotizacionId).maybeSingle();
    if (Array.isArray(pa?.pasajeros)) pasajeros = pa.pasajeros.slice(0, 30);
  } catch { /* sin lista previa */ }
  const hoy = await calcularCotizacionPrograma(entrada);
  const anterior = Number(p.precioCotizado) || 0;
  // Si no se puede recalcular hoy NO se afirma que el precio no cambió: se pide reconfirmar (actual = 0 se muestra como «no disponible» por la reserva, que recalcula igual).
  const actual = hoy.ok ? hoy.vista.total : Number.NaN;
  const cambio = !hoy.ok || Math.round(actual * 100) !== Math.round(anterior * 100) ? { anterior, actual: Number.isFinite(actual) ? actual : 0 } : null;
  return {
    cotizacionId, categoriaId: Number(q.categoriaId) || 0, paxPorAcom: (q.paxPorAcom as Record<string, number>) ?? {}, ninos: Number(q.ninos) || 0, infantes: Number(q.infantes) || 0, fechaIda: String(q.fechaIda ?? ""),
    ...(q.estancia ? { estancia: q.estancia as PrecargaCotizacionPrograma["estancia"] } : {}), serviciosAdicionales: Array.isArray(q.serviciosAdicionales) ? (q.serviciosAdicionales as number[]) : [],
    cliente, ...(b2b ? { b2b } : {}), precioCotizado: anterior, cambio, pasajeros,
  };
}
