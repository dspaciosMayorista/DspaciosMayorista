// Avisos internos (#86): textos y reglas PURAS de presentación. Sin red ni next/*.
// Un aviso lleva tipo + número de contrato y nada más: ni cliente, ni montos, ni nombre de archivo.

export type TipoAviso = "soporte_pago_nuevo" | "soporte_pago_reemplazado" | "solicitud_contrato" | "programa_comision_sin_configurar" | "interes_cotizacion_programa" | "soporte_pago_rechazado";

/** Avisos cuyo destino es una COTIZACIÓN (no un contrato): el servidor hidrata su `cotizacion_id` para calcular el enlace. */
export const TIPOS_AVISO_DE_COTIZACION: readonly string[] = ["solicitud_contrato", "interes_cotizacion_programa"];

export type AvisoVista = {
  id: number;
  tipo: TipoAviso;
  numero_contrato: string;
  creado_en: string;
  leido: boolean;
  /** Destino al abrirlo, calculado en el servidor según quién mira (portal del aliado o ficha interna). */
  href: string;
};

export type RespuestaSondeo = {
  /** Reclamados por ESTA llamada para notificar (solo si el cliente pidió reclamar). Cada aviso sale una sola vez. */
  nuevos: AvisoVista[];
  noLeidos: number;
  recientes: AvisoVista[];
};

export const SONDEO_VACIO: RespuestaSondeo = { nuevos: [], noLeidos: 0, recientes: [] };

/**
 * Sondeo cada 30 s. NO se pausa con la pestaña oculta (el usuario trabaja en otra): el navegador puede ralentizar los temporizadores
 * en segundo plano —latencia de hasta aproximadamente un minuto o más, sin plazo garantizado—, y por eso además se sondea al volver
 * a la pestaña (`visibilitychange`/`focus`). Con el navegador cerrado no hay avisos.
 */
export const INTERVALO_SONDEO_MS = 30_000;

export function textoAviso(tipo: TipoAviso, numeroVisible: string): string {
  // 385: aviso al ALIADO cuando el equipo rechaza uno de sus soportes (la campana del portal). El motivo se ve al abrirlo, en la tarjeta del contrato.
  if (tipo === "soporte_pago_rechazado") return `Rechazaron tu soporte de pago del contrato ${numeroVisible}. Abre para ver el motivo y subir el comprobante correcto`;
  if (tipo === "interes_cotizacion_programa") return `Un visitante mostró interés en la cotización ${numeroVisible}`;
  if (tipo === "solicitud_contrato") return `Solicitud de contrato de un aliado: cotización ${numeroVisible}`;
  if (tipo === "programa_comision_sin_configurar") return `Configura la comisión del proveedor para este programa (contrato ${numeroVisible})`;
  return tipo === "soporte_pago_reemplazado"
    ? `Se reemplazó un soporte de pago en el contrato ${numeroVisible}`
    : `Nuevo soporte de pago en el contrato ${numeroVisible}`;
}

/** Título de la pestaña con el contador de no leídos; sin no leídos devuelve el título original. */
export function tituloPestana(base: string, noLeidos: number): string {
  const limpio = base.replace(/^\(\d+\+?\)\s+/, "");
  if (!(noLeidos > 0)) return limpio;
  return `(${noLeidos > 99 ? "99+" : noLeidos}) ${limpio}`;
}

/** ¿Debe esta pestaña pedir el reclamo? Solo con el permiso concedido Y activado por la persona en este navegador. */
export function debeReclamar(permiso: NotificationPermission | "no-soportado", activado: boolean): boolean {
  return permiso === "granted" && activado;
}
