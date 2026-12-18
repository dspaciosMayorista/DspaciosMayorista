// #461 (ronda 16b) — EVIDENCIA CONGELADA por clase de pasajero para repartir el NETO en el documento. Lógica PURA, sin I/O.
// Con «Precio de venta del proveedor» y fee bancario ≠ 0 cada línea guardada lleva el fee, así que la base comisionable por clase no se puede reconstruir después. Para reservas y cotizaciones NUEVAS se congela aquí
// tal como se liquidó: por línea de pasajeros, su tarifa guardada (la que lleva el contrato), las personas y su base comisionable (centavos); y la base de las noches adicionales por clase. Solo se guarda si TODA
// la base es verificable y suma EXACTAMENTE la base comisionable guardada (`baseComisionableProveedor`); de lo contrario `null` (no se guarda nada y el documento sigue mostrando el total exacto).
// Nunca se infiere nada de contratos históricos.
import { baseComisionableProveedor, type LiquidacionPrograma } from "./precioReserva57.ts";

export type ClaseEvidencia = { tipo: "adulto" | "nino"; tarifaCentavos: number; personas: number; baseCentavos: number };
export type EvidenciaClasesGuardada = { v: 1; clases: ClaseEvidencia[]; noches: { adulto: number; nino: number } | null };

const c = (n: number) => Math.round(n * 100);

export function construirEvidenciaClases(liq: Extract<LiquidacionPrograma, { ok: true }>): EvidenciaClasesGuardada | null {
  const baseTotal = baseComisionableProveedor(liq);
  if (baseTotal == null) return null;
  const clases: ClaseEvidencia[] = [];
  for (const l of liq.lineas) {
    if (l.baseComisionableUnit == null || !(l.pax > 0)) return null;
    clases.push({ tipo: "adulto", tarifaCentavos: c(l.pvpUnit), personas: l.pax, baseCentavos: c(l.baseComisionableUnit) * l.pax });
  }
  if (liq.nino) {
    if (liq.nino.baseComisionableUnit == null) return null;
    clases.push({ tipo: "nino", tarifaCentavos: c(liq.nino.pvpUnit), personas: liq.nino.cantidad, baseCentavos: c(liq.nino.baseComisionableUnit) * liq.nino.cantidad });
  }
  if (!clases.length) return null;
  let noches: EvidenciaClasesGuardada["noches"] = null;
  if (liq.estancia && liq.estancia.nochesAdicionales > 0) {
    const acum = { adulto: 0, nino: 0 };
    for (const n of liq.estancia.noches) for (const l of n.lineas) {
      if (l.baseUnit == null) return null;
      acum[l.acomodacion === "nino" ? "nino" : "adulto"] += c(l.baseUnit) * l.cantidad;
    }
    if (acum.adulto + acum.nino !== c(liq.estancia.baseNoches ?? NaN)) return null;
    noches = acum;
  }
  const suma = clases.reduce((s, x) => s + x.baseCentavos, 0) + (noches ? noches.adulto + noches.nino : 0);
  return suma === c(baseTotal) ? { v: 1, clases, noches } : null;
}

/** Valida la forma guardada (columna `aliados_b2b.evidencia_clases` o `payload.evidenciaNeto`); cualquier cosa inesperada → null. */
export function evidenciaClasesDeJson(v: unknown): { clases: ClaseEvidencia[]; nochesBase: { adulto: number; nino: number } | null } | null {
  const o = v as { v?: unknown; clases?: unknown; noches?: unknown } | null;
  if (!o || typeof o !== "object" || o.v !== 1 || !Array.isArray(o.clases) || o.clases.length < 1 || o.clases.length > 12) return null;
  const ent = (x: unknown) => (Number.isSafeInteger(x) && (x as number) >= 0 ? (x as number) : null);
  const clases: ClaseEvidencia[] = [];
  for (const x of o.clases as Record<string, unknown>[]) {
    const tarifa = ent(x?.tarifaCentavos ?? x?.tarifa_centavos), personas = ent(x?.personas), base = ent(x?.baseCentavos ?? x?.base_centavos);
    if ((x?.tipo !== "adulto" && x?.tipo !== "nino") || tarifa == null || personas == null || personas < 1 || base == null) return null;
    clases.push({ tipo: x.tipo, tarifaCentavos: tarifa, personas, baseCentavos: base });
  }
  let nochesBase: { adulto: number; nino: number } | null = null;
  if (o.noches != null) {
    const n = o.noches as Record<string, unknown>;
    const a = ent(n.adulto), k = ent(n.nino);
    if (a == null || k == null) return null;
    nochesBase = { adulto: a, nino: k };
  }
  return { clases, nochesBase };
}

/** Forma que se guarda en la columna (llaves en snake_case, como documenta la migración 374). */
export function evidenciaClasesParaColumna(ev: EvidenciaClasesGuardada): Record<string, unknown> {
  return { v: 1, clases: ev.clases.map((x) => ({ tipo: x.tipo, tarifa_centavos: x.tarifaCentavos, personas: x.personas, base_centavos: x.baseCentavos })), noches: ev.noches };
}
