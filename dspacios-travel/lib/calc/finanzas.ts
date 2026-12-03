// ─────────────────────────────────────────────────────────────────────────
// Lógica financiera — funciones puras y testeables
// ─────────────────────────────────────────────────────────────────────────
// Portadas 1:1 del Apps Script "System V2" (calcB2B_, calcAsesor_,
// recalcularTodaRentabilidad). Parámetros fiscales en lib/constants.ts.
// ─────────────────────────────────────────────────────────────────────────

import { TRIBUTARIO } from "@/lib/constants";
import { redondearDecimalExacto } from "@/lib/calc/redondeoDecimalExacto";

/** Parámetros fiscales (con posibilidad de override desde la BD). */
export type ParamsFiscales = {
  ICA: number;
  BOMBERIL: number;
  FONTUR: number;
  RETENCION_RENTA: number;   // retención en la fuente (anticipo)
  IMPUESTO_RENTA: number;    // impuesto de renta sobre la renta líquida
  IVA: number;
  RETENCION_HONORARIOS: number;
};

export const FISCAL_DEFAULT: ParamsFiscales = { ...TRIBUTARIO };

/** Construye los parámetros fiscales desde las filas de parametros_tributarios. */
export function fiscalFromParams(
  rows: { parametro: string; valor: number }[]
): ParamsFiscales {
  const f: ParamsFiscales = { ...FISCAL_DEFAULT };
  for (const r of rows) {
    switch (r.parametro) {
      case "ICA": f.ICA = r.valor; break;
      case "BOMBERIL": f.BOMBERIL = r.valor; break;
      case "FONTUR": f.FONTUR = r.valor; break;
      case "RETENCION_RENTA": f.RETENCION_RENTA = r.valor; break;
      case "IMPUESTO_RENTA": f.IMPUESTO_RENTA = r.valor; break;
      case "IVA": f.IVA = r.valor; break;
      case "RETENCION_HONORARIOS": f.RETENCION_HONORARIOS = r.valor; break;
    }
  }
  return f;
}

// ── Comisión B2B (aliado) ────────────────────────────────────────────────
export type ComisionB2BInput = {
  precioVenta: number;
  // Base sobre la que se calcula la comisión (normalmente PVP − impuesto/BNC).
  // Lectura LEGADO (baseExplicita falso/ausente, filas anteriores a la 205):
  // si no viene o es 0, cae al precio de venta completo — se conserva tal cual.
  // Con baseExplicita (filas nuevas): 0 es base 0; null/ausente = sin base
  // definida y cae al PVP.
  baseComisionable?: number | null;
  baseExplicita?: boolean | null;
  // "Ingresar por valor" (migración 205): la comisión base escrita en pesos.
  // Si viene (≠ null), manda sobre base × % y se conserva al peso.
  comisionValor?: number | null;
  pctComision: number; // ej 0.10
  recobroTotal?: number;
  pctRecobroAliado?: number; // def 0.5
  aplicaRetencion?: boolean;
  pctRetencion?: number;
};
export type ComisionB2B = {
  baseUsada: number;      // la base que realmente se usó (transparencia)
  comisionBase: number;
  recobroAliado: number;
  totalComision: number;
  retencion: number;
  totalPagar: number;
};

// Base comisionable con la que NACE una comisión B2B nueva: PVP − impuesto/BNC
// del contrato, nunca negativa. 0 es un valor válido (todo el PVP es no
// comisionable) y se guarda tal cual: aquí no se reemplaza por el PVP.
// Para que esa base 0 se LEA como 0, la fila nace con base_explicita = true
// (migración 205); las filas antiguas (NULL) conservan la lectura legado.
export function baseComisionableB2B(precioVenta: number, impuesto: number | null | undefined): number {
  // (ronda dic-2026) Aritmética DECIMAL desde los importes de entrada: la resta en doble precisión binaria
  // puede quedar lejos del valor decimal exacto incluso con dos importes "limpios" a 2 decimales — ej.
  // 1.000,00 − 997,95 da 2,0499999999999545 en JS, no 2,05 — y ese ruido se arrastra a la comisión calculada
  // después (2,05 × 30 % = 0,615 exacto → 0,62; con el ruido sin limpiar, 0,61). Se limpia aquí, UNA sola vez,
  // para que tanto la base que se muestra/guarda como la que alimenta la comisión sean la misma, exacta.
  return redondearDecimalExacto(Math.max(0, (Number(precioVenta) || 0) - (Number(impuesto) || 0)), 2);
}

export function calcComisionB2B(i: ComisionB2BInput): ComisionB2B {
  const pvp = i.precioVenta || 0;
  const base = i.baseExplicita ? (i.baseComisionable ?? pvp) : (i.baseComisionable || pvp);
  const pct = i.pctComision || 0;
  const rec = i.recobroTotal || 0;
  const prec = i.pctRecobroAliado ?? 0.5;
  const pret = i.aplicaRetencion ? i.pctRetencion || 0 : 0;
  const comisionBase = i.comisionValor != null ? Number(i.comisionValor) : base * pct;
  const recobroAliado = rec * prec;
  const totalComision = comisionBase + recobroAliado;
  const retencion = totalComision * pret;
  const totalPagar = totalComision - retencion;
  return { baseUsada: base, comisionBase, recobroAliado, totalComision, retencion, totalPagar };
}

// ── Comisión del asesor SOBRE BASE COMISIONABLE (PVP − BNC) ───────────────
// Regla del negocio: la comisión se calcula sobre la base comisionable, que es
// el PVP menos el BNC (impuesto no comisionable del paquete). Si el contrato no
// tiene BNC, la base es el PVP completo.
//   base = max(0, precioVenta − impuesto) · bruta = base × % · neta = bruta − retención
export type ComisionAsesorBaseInput = {
  precioVenta: number;
  impuesto?: number; // BNC del contrato
  pctBase?: number; // def 0.08
  retHonorarios?: number; // def 0.11
};
export type ComisionAsesorBase = {
  pctComision: number;
  baseComisionable: number;
  comisionBruta: number;
  retencion: number;
  comisionNeta: number;
};

export function calcComisionAsesorBase(i: ComisionAsesorBaseInput): ComisionAsesorBase {
  const pct = i.pctBase ?? 0.08;
  const retH = i.retHonorarios ?? TRIBUTARIO.RETENCION_HONORARIOS;
  const base = Math.max(0, (i.precioVenta || 0) - (i.impuesto || 0));
  const comisionBruta = base * pct;
  const retencion = comisionBruta * retH;
  return {
    pctComision: pct,
    baseComisionable: base,
    comisionBruta,
    retencion,
    comisionNeta: comisionBruta - retencion,
  };
}

// ── Rentabilidad por contrato ────────────────────────────────────────────
// Modelo (estado de resultados):
//   Ingreso        = PVP (con IVA incluido)
//   Costo          = total proveedor (con IVA incluido)
//   Utilidad bruta = Ingreso − Costo
//   (−) Comisiones (B2B + asesor)  ← gasto operacional de venta
//   (−) Provisiones  ← base = Ingreso (ICA, Renta) / utilidad bruta (Fontur) / ICA (Bomberil)
//   (−) IVA por pagar = IVA generado − IVA descontable
//   = Utilidad neta
export type RentabilidadInput = {
  precioVenta: number;   // PVP (incluye IVA generado)
  costoDirecto: number;  // total proveedor (incluye IVA descontable)
  comB2B?: number;       // total a pagar comisiones B2B
  comAsesor?: number;    // comisión neta del asesor
  ivaGenerado?: number;
  ivaDescontable?: number;
  // Base para las provisiones de ingreso (ICA/Renta). Si el contrato tiene
  // facturación configurada, es el INGRESO PROPIO (PVP − IRT); si no, el PVP.
  baseProvisiones?: number;
  fiscal?: ParamsFiscales;
};
export type Rentabilidad = {
  precioVenta: number;
  ivaGenerado: number;
  ingreso: number;
  costoDirecto: number;
  ivaDescontable: number;
  costoNeto: number;
  utilBruta: number;
  comB2B: number;
  comAsesor: number;
  provIca: number;
  provBomberil: number;
  provFontur: number;
  provRenta: number;
  totalProvisiones: number;
  ivaPorPagar: number;
  utilNeta: number;
  margenNeto: number;
  clasificacion: "Alta" | "Media" | "Baja";
};

export function calcRentabilidad(i: RentabilidadInput): Rentabilidad {
  const f = i.fiscal ?? FISCAL_DEFAULT;
  const pvp = i.precioVenta || 0;
  const ivaGenerado = i.ivaGenerado || 0;
  const ivaDescontable = i.ivaDescontable || 0;
  const comB2B = i.comB2B || 0;
  const comAsesor = i.comAsesor || 0;

  const ingreso = pvp; // Ingreso = PVP (con IVA incluido)
  const costoDirecto = i.costoDirecto || 0;
  const costoNeto = costoDirecto; // Costo = total proveedor (con IVA incluido)
  const utilBruta = ingreso - costoNeto;

  // Provisiones de ingreso (ICA/Renta) sobre la base de ingreso: el INGRESO
  // PROPIO si hay facturación configurada, o el PVP por defecto.
  const baseProv = i.baseProvisiones != null ? i.baseProvisiones : ingreso;
  const provIca = baseProv * f.ICA;
  const provBomberil = provIca * f.BOMBERIL;            // % del ICA
  const provFontur = Math.max(0, utilBruta) * f.FONTUR; // sobre la utilidad bruta
  const provRenta = baseProv * f.RETENCION_RENTA;
  const totalProvisiones = provIca + provBomberil + provFontur + provRenta;

  const ivaPorPagar = ivaGenerado - ivaDescontable;

  const utilNeta = utilBruta - comB2B - comAsesor - totalProvisiones - ivaPorPagar;
  const margenNeto = ingreso > 0 ? utilNeta / ingreso : 0;
  const clasificacion =
    margenNeto >= 0.15 ? "Alta" : margenNeto >= 0.08 ? "Media" : "Baja";

  return {
    precioVenta: pvp,
    ivaGenerado,
    ingreso,
    costoDirecto,
    ivaDescontable,
    costoNeto,
    utilBruta,
    comB2B,
    comAsesor,
    provIca,
    provBomberil,
    provFontur,
    provRenta,
    totalProvisiones,
    ivaPorPagar,
    utilNeta,
    margenNeto,
    clasificacion,
  };
}
