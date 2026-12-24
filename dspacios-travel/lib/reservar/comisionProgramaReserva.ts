// Comisión B2B propia de Programas (separada de comisionReserva.ts, que
// sigue sirviendo solo a tarifario/paquetes — "Programas ≠ Paquetes", regla
// ya vigente del proyecto). Ver migración 355 para el diseño completo.
import type { createClient } from "@/lib/supabase/server";

type Sb = Awaited<ReturnType<typeof createClient>>;

export type CrearVentaB2BProgramaResultado =
  | {
      ok: true;
      numero: string;
      token: string | null;
      comisionId: number;
      pctProveedor: number;
      pctParticipacion: number;
      /** TOTAL: comisión del programa + participación en los servicios. */
      importe: number;
      importePrograma: number;
      importeServicios: number;
      precioVenta: number;
      /** No null solo con la excepción de matriz (355: 0% sin configurar, modo_precio='categoria') — nunca se le muestra al aliado, solo a personal interno. */
      avisoInterno: string | null;
    }
  | { ok: false; error: string; mismatch?: { pctProveedor: number; pctParticipacion: number; importe: number }; avisoInterno?: string | null };

/** Participación del aliado en la ganancia de los servicios adicionales (confirmada por el dueño: 50 %): se envía explícita y la base de datos valida 0–1. */
export const PCT_PARTICIPACION_SERVICIOS_B2B = 0.5;

type RpcResultado = {
  ok: boolean;
  numero?: string;
  token?: string | null;
  comision_id?: number;
  pct_proveedor: number;
  pct_participacion: number;
  importe: number;
  importe_programa?: number;
  importe_servicios?: number;
  precio_venta?: number;
  aviso_interno?: string | null;
};

/**
 * Valida los términos B2B contra la configuración VIGENTE del programa y,
 * solo si coinciden, numera + crea la venta + registra su comisión — las
 * CUATRO cosas en una sola transacción (`programa_crear_venta_b2b_atomica`,
 * migración 355: bloquea `programas` con `for update` antes de comparar, así
 * que un cambio concurrente de `pct_participacion_b2b` queda serializado y
 * nunca numera/crea nada con términos obsoletos). Si no coinciden, no se
 * numera, no se crea la venta y no se registra comisión — nada queda a
 * medias.
 *
 * ⚠️ `sb` DEBE ser un cliente `service_role` (`createAdminClient()`) — la RPC
 * está bloqueada a `authenticated` (corrección de seguridad, 3ª ronda: antes
 * cualquier sesión podía llamarla directo contra PostgREST con cualquier
 * `aliadoId`/`base`). `args.actorId` es el `auth.uid()` YA resuelto por el
 * caller con su cliente de sesión, ANTES de pasar al admin client — la
 * función lo usa para resolver rol/aliado del actor por sí misma (no puede
 * leer `auth.uid()` de un JWT que no está presente en esta llamada).
 */
export async function crearVentaB2BProgramaAtomica(
  sb: Sb,
  args: {
    tenant: string;
    actorId: string;
    programaId: number;
    aliadoId: number;
    base: number | null;
    moneda: string | null | undefined;
    importeConfirmado: number | null;
    /**
     * Moneda que el aliado tenía confirmada (lo que vio en la vista previa),
     * NO necesariamente la moneda vigente del programa en este instante — si
     * el programa cambió de moneda mientras el aliado llenaba el formulario,
     * `moneda` (arriba, leído fresco por el caller justo antes de esta
     * llamada) ya refleja el valor NUEVO y por eso nunca detectaría el
     * cambio por sí solo. Esta es la pieza que faltaba para la prueba
     * "COP 50 → USD 50": el RPC compara ESTE valor contra la moneda real
     * del programa bajo el `lock`, no contra `p_moneda`.
     */
    monedaConfirmada: string | null;
    modoCompra: "comisionable" | "neta";
    /** PVP TOTAL: precio base del programa + venta de los servicios adicionales. */
    precioVentaPvp: number;
    venta: Record<string, unknown>;
    /** Ganancia de los servicios adicionales ANTES de la participación (0 sin servicios) y la participación del aliado en ella. */
    gananciaServicios: number;
    pctParticipacionServicios: number;
  },
): Promise<CrearVentaB2BProgramaResultado> {
  const { data, error } = await sb.rpc("programa_crear_venta_b2b_atomica", {
    p_tenant: args.tenant,
    p_actor: args.actorId,
    p_programa_id: args.programaId,
    p_aliado_id: args.aliadoId,
    p_base: args.base,
    p_moneda: args.moneda ?? null,
    p_moneda_confirmada: args.monedaConfirmada,
    p_importe_confirmado: args.importeConfirmado,
    p_modo_compra: args.modoCompra,
    p_precio_venta_pvp: args.precioVentaPvp,
    p_venta: args.venta,
    p_ganancia_servicios: args.gananciaServicios,
    p_pct_participacion_servicios: args.pctParticipacionServicios,
  });
  if (error) return { ok: false, error: `No se pudo crear la reserva B2B del programa: ${error.message}` };
  const d = data as RpcResultado | null;
  if (!d) return { ok: false, error: "No se pudo crear la reserva B2B del programa (sin respuesta de la base)." };
  if (!d.ok) {
    return {
      ok: false,
      error: "La comisión B2B del programa cambió. Revisa el nuevo importe y acéptalo para continuar; no se creó ningún contrato ni se consumió un número.",
      mismatch: { pctProveedor: d.pct_proveedor, pctParticipacion: d.pct_participacion, importe: d.importe },
      avisoInterno: d.aviso_interno ?? null,
    };
  }
  if (!d.numero || d.comision_id == null || d.precio_venta == null) {
    return { ok: false, error: "No se pudo crear la reserva B2B del programa (respuesta incompleta de la base)." };
  }
  return {
    ok: true,
    numero: d.numero,
    token: d.token ?? null,
    comisionId: d.comision_id,
    pctProveedor: d.pct_proveedor,
    pctParticipacion: d.pct_participacion,
    importe: d.importe,
    importePrograma: d.importe_programa ?? d.importe,
    importeServicios: d.importe_servicios ?? 0,
    precioVenta: d.precio_venta,
    avisoInterno: d.aviso_interno ?? null,
  };
}
