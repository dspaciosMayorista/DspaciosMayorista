// #461 (corrección Codex, dic-2026 — ronda 2, item 1): respuesta ALLOWLIST para un aliado B2B-directo. `TerminosVisibles`
// (components/cotizacion/TerminosB2BAsistido.tsx) es una vista INTERNA — trae `base` (la tarifa del proveedor, equivalente al
// costo), `pct_origen`/`etiqueta_impuesto` (conceptos de configuración interna) y, con servicios adicionales,
// `servicios.ganancia` (la BOLSA de ganancia total ANTES de repartir entre aliado y agencia — un margen interno, no un monto
// de venta). Enviar ese objeto completo al navegador de un aliado (para reutilizar el mismo componente) filtra esos datos.
// Esta función construye, a partir del MISMO objeto ya calculado por el servidor (nunca un segundo cálculo), SOLO lo que un
// aliado puede ver de sus propios términos: montos de venta AUTORIZADOS (pvp, venta de servicios), SUS componentes de
// comisión (comisión del programa + su participación en la ganancia de los servicios — el monto que le corresponde, nunca la
// bolsa total), la liquidación (modo de compra + total exigible) y el origen YA VALIDADO en el servidor ("aliado_directo").
import type { TerminosVisibles } from "@/components/cotizacion/TerminosB2BAsistido";

export type TerminosAliadoServicios = {
  /** Monto de venta de los servicios adicionales (autorizado: es parte del PVP, no un costo). */
  venta: number;
  /** Comisión del programa (uno de los DOS componentes de la comisión del aliado). */
  comision_programa: number;
  /** Participación del aliado en la ganancia de los servicios — SU parte, nunca la bolsa total (`ganancia`, que no viaja aquí). */
  participacion: number;
  /** % de esa participación (el porcentaje acordado, no revela el monto de costo/margen subyacente). */
  pct: number;
};

export type TerminosAliadoB2B = {
  aliado_nombre: string;
  tipo_asesor: TerminosVisibles["tipo_asesor"];
  modo_compra: TerminosVisibles["modo_compra"];
  moneda: string;
  /** Precio total de venta (PVP) — monto autorizado, no un costo. */
  pvp: number;
  /** Lo que el cliente paga según la modalidad (PVP completo, o PVP − comisión en NETO). */
  total_exigible: number;
  /** Comisión TOTAL del aliado (programa + participación en servicios, si aplica). */
  comision: number;
  /** Origen validado en el servidor — nunca un dato que el navegador pueda fijar. */
  origen: "aliado_directo";
  servicios?: TerminosAliadoServicios;
};

/** Reduce el objeto COMPLETO (ya calculado por el servidor, nunca un segundo cálculo) a la respuesta allowlist de un aliado B2B-directo. */
export function terminosAliadoDirectoDe(t: TerminosVisibles): TerminosAliadoB2B {
  return {
    aliado_nombre: t.aliado_nombre,
    tipo_asesor: t.tipo_asesor,
    modo_compra: t.modo_compra,
    moneda: t.moneda,
    pvp: t.pvp,
    total_exigible: t.total_exigible,
    comision: t.comision,
    origen: "aliado_directo",
    ...(t.servicios
      ? { servicios: { venta: t.servicios.venta, comision_programa: t.servicios.comision_programa, participacion: t.servicios.participacion, pct: t.servicios.pct } }
      : {}),
  };
}
