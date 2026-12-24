// Snapshot de reparto del paquete para el DOCUMENTO de una cotización (solo servidor).
// Las cotizaciones nuevas lo traen en `detalle.paqueteSnapshot`; las anteriores se reconstruyen desde su `payload` congelado (a cuántos pasajeros cubre cada adicional y, en NETO, su
// parte del plan). El payload no sale de aquí: el documento solo recibe el resumen derivado, sin comisión, impuesto ni plan. Si algo no cuadra, el documento lo descarta (compara
// textos, precios y totales con sus propias líneas) y muestra el total.
import { netoTotalExigibleDeDetalle, leerPlanB2BDePayload, terminosNetoAjusteDePlanB2B } from "@/lib/cotizacion/asistidaB2B";
import { snapshotPaqueteDePayload, type SnapshotPaquete } from "@/lib/cotizacion/tarifaPaquete";
import type { TerminosLiquidacionNeto } from "@/lib/contrato/efectoAjusteRedondeoNeto";
import type { EvidenciaNetoPrograma } from "@/lib/contrato/netoPrograma";
import { evidenciaClasesDeJson } from "@/lib/programas/evidenciaClases461";

type DetalleSnapshot = { paqueteSnapshot?: SnapshotPaquete | null; b2bExterno?: { netoTotalExigible?: number } };
// El cliente tipado de Supabase hace la inferencia infinita en un parámetro estructural: se tipa lo mínimo que se usa.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SelectPayload = { from: (t: "cotizaciones") => any };

/** `payload` ya leído (ficha interna). */
export function snapshotDelDocumento(d: DetalleSnapshot, payload: unknown): SnapshotPaquete | null {
  if (d.paqueteSnapshot) return d.paqueteSnapshot;
  return snapshotPaqueteDePayload(payload, netoTotalExigibleDeDetalle(d.b2bExterno));
}

/** Enlace público: solo lee el payload cuando el detalle no trae el snapshot, y únicamente por el mismo `share_token`. */
export async function snapshotDelDocumentoPublico(
  sb: SelectPayload,
  token: string,
  d: DetalleSnapshot,
): Promise<SnapshotPaquete | null> {
  if (d.paqueteSnapshot) return d.paqueteSnapshot;
  const { data } = (await sb.from("cotizaciones").select("payload").eq("share_token", token).maybeSingle()) as { data: { payload: unknown } | null };
  return snapshotDelDocumento(d, data?.payload ?? null);
}

/**
 * (ronda dic-2026, 4ª vuelta, instrucción del dueño) — términos B2B congelados (`payload.b2bAsistido`) para
 * trasladar el efecto del ajuste de redondeo (#120) con la MISMA liquidación real, nunca la razón NETO/PVP
 * aproximada. `payload` ya leído (ficha interna, `/cotizacion/[id]`): el `payload` entero NUNCA llega al
 * documento, solo los importes derivados que `ContratoDocumento` necesita.
 */
export function terminosNetoAjusteDelDocumento(payload: unknown): TerminosLiquidacionNeto | null {
  const r = leerPlanB2BDePayload(payload);
  if (!r.ok) return null;
  return terminosNetoAjusteDePlanB2B(r.plan);
}

/** Enlace público (`/cot/[token]`): mismo criterio que `snapshotDelDocumentoPublico` — relee el payload SOLO por el mismo `share_token`, nunca lo expone. */
export async function terminosNetoAjusteDelDocumentoPublico(sb: SelectPayload, token: string): Promise<TerminosLiquidacionNeto | null> {
  const { data } = (await sb.from("cotizaciones").select("payload").eq("share_token", token).maybeSingle()) as { data: { payload: unknown } | null };
  return terminosNetoAjusteDelDocumento(data?.payload ?? null);
}

/**
 * #461 (ronda 16) — evidencia congelada para repartir el NETO de una cotización de PROGRAMA por clase de pasajero (`payload.evidenciaNeto`, guardada por `guardarCotizacionPrograma` con lo que el servidor liquidó:
 * base comisionable y comisión del programa, participación en la ganancia de los servicios, % efectivo y regla del programa). Solo servidor; el documento recibe únicamente tarifas derivadas, nunca estos importes.
 * Cualquier forma inesperada → null (el documento muestra el total exacto, sin tarifas inventadas).
 */
export function evidenciaNetoDelPayload(payload: unknown): EvidenciaNetoPrograma | null {
  const ev = (payload as { evidenciaNeto?: Record<string, unknown> } | null)?.evidenciaNeto;
  if (!ev || typeof ev !== "object") return null;
  const entero = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null);
  const base = entero(ev.baseCentavos), comision = entero(ev.comisionCentavos), serv = ev.comisionServiciosCentavos == null ? 0 : entero(ev.comisionServiciosCentavos);
  const pct = Number(ev.pctEfectivo);
  const r = ev.regla as { modo?: unknown; valor?: unknown } | null | undefined;
  const regla = r && (r.modo === "pct" || r.modo === "impuesto" || r.modo === "ninguno") && Number.isFinite(Number(r.valor)) ? { modo: r.modo as "pct" | "impuesto" | "ninguno", valor: Number(r.valor) } : null;
  if (base == null || comision == null || serv == null || !Number.isFinite(pct)) return null;
  // Corrección Codex (dic-2026): parte de `serv` atribuible SOLO al infante (su propia ganancia de servicios), guardada aparte por `guardarCotizacionPrograma` — ausente/mal formada
  // (negativa o mayor que `serv`) se descarta como si no existiera; el documento NO inventa ningún reparto para el infante en ese caso.
  const servInfanteRaw = entero(ev.comisionServiciosInfanteCentavos);
  const servInfante = servInfanteRaw != null && servInfanteRaw <= serv ? servInfanteRaw : null;
  // Evidencia congelada por clase (ronda 16b): solo se acepta completa y bien formada; si no, el documento usa lo de siempre (regla) o el total exacto.
  const cong = (ev as { clases?: unknown }).clases !== undefined ? evidenciaClasesDeJson({ v: 1, clases: (ev as { clases?: unknown }).clases, noches: (ev as { nochesBase?: unknown }).nochesBase ?? null }) : null;
  return {
    baseCentavos: base, comisionCentavos: comision, comisionServiciosCentavos: serv, pctEfectivo: pct, regla,
    ...(servInfante != null ? { comisionServiciosInfanteCentavos: servInfante } : {}),
    ...(cong ? { clases: cong.clases, nochesBase: cong.nochesBase } : {}),
  };
}

/** Enlace público (`/cot/[token]`): relee el payload SOLO por el mismo `share_token`, nunca lo expone. */
export async function evidenciaNetoDelDocumentoPublico(sb: SelectPayload, token: string): Promise<EvidenciaNetoPrograma | null> {
  const { data } = (await sb.from("cotizaciones").select("payload").eq("share_token", token).maybeSingle()) as { data: { payload: unknown } | null };
  return evidenciaNetoDelPayload(data?.payload ?? null);
}

/**
 * #461 (corrección, dic-2026): infantes declarados al COTIZAR un Programa (`payload.programaCotizacion.infantes`, guardado por `guardarCotizacionPrograma` — el `input` del formulario
 * conservado tal cual, salvo cliente/claveEnvio). Antes de convertir a contrato no existen pasajeros reales que contar; el documento de la cotización usa esto SOLO para esa etapa —
 * un contrato real siempre cuenta de `contrato_pasajeros` (`es_infante`), nunca de aquí. Ausente/inválido → 0 (nunca se inventa un conteo mayor que el declarado).
 */
export function infantesDeCotizacionPrograma(payload: unknown): number {
  const n = Number((payload as { programaCotizacion?: { infantes?: unknown } } | null)?.programaCotizacion?.infantes);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

/** Enlace público (`/cot/[token]`): relee el payload SOLO por el mismo `share_token`, nunca lo expone. */
export async function infantesDeCotizacionProgramaPublico(sb: SelectPayload, token: string): Promise<number> {
  const { data } = (await sb.from("cotizaciones").select("payload").eq("share_token", token).maybeSingle()) as { data: { payload: unknown } | null };
  return infantesDeCotizacionPrograma(data?.payload ?? null);
}
