// #461 — DESGLOSE CONCILIADO del precio de un programa con «Precio de venta del proveedor»: precio del proveedor, fee bancario, redondeo, asistencia (costo + MK + fee + redondeo) y total.
// PURO. Cada fila es un importe a 2 decimales y la suma de las filas es EXACTAMENTE el total que se cobra (se verifica: `conciliado`). Los porcentajes son MARGEN (importe / (1 − %)).
// Los importes de este desglose incluyen costos y márgenes: solo se muestra a quien edita el producto (nunca al comprador).
import { redondearDecimalExacto } from "../calc/redondeoDecimalExacto.ts";

const r2 = (n: number) => redondearDecimalExacto(n, 2);

export type FilaDesgloseConciliado = {
  clave: "proveedor" | "fee_proveedor" | "redondeo_proveedor" | "asistencia_costo" | "asistencia_mk" | "asistencia_fee" | "asistencia_redondeo";
  etiqueta: string;
  importe: number;
};

export type DesgloseConciliado = {
  moneda: string;
  filas: FilaDesgloseConciliado[];
  /** Precio base de venta (estancia + noches, con fee y redondeo). */
  precioBase: number;
  /** Venta de la asistencia por día (0 si no se suma). */
  ventaAsistencia: number;
  total: number;
  /** Σ filas === total (a 2 decimales). Si es false hay un defecto: no se debe mostrar como válido. */
  conciliado: boolean;
};

export function desgloseConciliado(e: {
  moneda: string;
  pctMk: number;
  pctFee: number;
  /** Σ precio del proveedor (estancia + noches adicionales, ANTES del fee). */
  tarifaProveedor: number;
  /** Σ lo que paga el cliente por esa base (con fee y redondeo por persona). */
  precioBase: number;
  /** Asistencia por día: su costo y su venta ya calculada (null = no se suma). */
  asistencia: { costo: number; pvp: number } | null;
}): DesgloseConciliado {
  const fee = Number(e.pctFee) || 0;
  const mk = Number(e.pctMk) || 0;
  const filas: FilaDesgloseConciliado[] = [];
  const tarifa = r2(e.tarifaProveedor);
  const conFee = r2(fee > 0 ? tarifa / (1 - fee) : tarifa);
  filas.push({ clave: "proveedor", etiqueta: "Precio de venta del proveedor (estancia y noches)", importe: tarifa });
  filas.push({ clave: "fee_proveedor", etiqueta: `Fee bancario sobre el precio del proveedor (${r2(fee * 100)}%)`, importe: r2(conFee - tarifa) });
  filas.push({ clave: "redondeo_proveedor", etiqueta: "Redondeo del precio con fee", importe: r2(e.precioBase - conFee) });
  let venta = 0;
  if (e.asistencia && e.asistencia.pvp > 0) {
    const costo = r2(e.asistencia.costo);
    const conMk = r2(mk > 0 ? costo / (1 - mk) : costo);
    const conMkFee = r2(fee > 0 ? costo / (1 - mk) / (1 - fee) : conMk);
    venta = r2(e.asistencia.pvp);
    filas.push({ clave: "asistencia_costo", etiqueta: "Asistencia médica: costo (personas × días × valor por día)", importe: costo });
    filas.push({ clave: "asistencia_mk", etiqueta: `Asistencia médica: margen del programa (MK ${r2(mk * 100)}%)`, importe: r2(conMk - costo) });
    filas.push({ clave: "asistencia_fee", etiqueta: `Asistencia médica: fee bancario (${r2(fee * 100)}%)`, importe: r2(conMkFee - conMk) });
    filas.push({ clave: "asistencia_redondeo", etiqueta: "Asistencia médica: redondeo", importe: r2(venta - conMkFee) });
  }
  const total = r2(e.precioBase + venta);
  const suma = r2(filas.reduce((s, f) => s + f.importe, 0));
  return { moneda: e.moneda, filas, precioBase: r2(e.precioBase), ventaAsistencia: venta, total, conciliado: suma === total };
}
