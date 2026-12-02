// #30 — ¿El contrato está vendido en NETO? Lo necesita el documento imprimible
// para no mostrar ni cobrar el PVP completo (ver lib/contrato/presentacionValores.ts).
//
// Frontera service-role, igual que `habitacionesBernaloDeContrato`: el rol
// `venta` lee el contrato por `ventas_basica`, que (a propósito, migración 144)
// no trae `comision_estado`/`comision_b2b`. Esta función:
//   · se llama SOLO después de que la página ya autorizó el acceso a ese número
//     de contrato con el cliente de la sesión (RLS);
//   · devuelve únicamente el total exigible (`precio_venta`, que quien abre el
//     documento ya ve) o null — nunca la comisión ni el PVP original.
// Solo servidor: usa la llave service-role y no se importa desde un componente
// cliente.
import { createAdminClient } from "@/lib/supabase/admin";
import { esVentaNetoDescontada } from "@/lib/finanzas/netoB2B";
import { inferirReglaOrdinariaDeLiquidacion } from "@/lib/reservar/comisionReserva";
import type { TerminosLiquidacionNeto } from "@/lib/contrato/efectoAjusteRedondeoNeto";

type ClienteLectura = Pick<ReturnType<typeof createAdminClient>, "from">;

/** `cliente` solo se inyecta en pruebas; en la app siempre es service-role. */
export async function netoTotalExigibleDeContrato(
  numeroContrato: string,
  cliente?: ClienteLectura,
): Promise<number | null> {
  const admin = cliente ?? createAdminClient();
  const { data, error } = await admin
    .from("ventas")
    .select("precio_venta, comision_estado")
    .eq("numero_contrato", numeroContrato)
    .maybeSingle();
  // Sin respuesta no se adivina: caer a "no es NETO" volvería a imprimir el PVP
  // completo como total a pagar. Mejor que la página falle.
  if (error) throw new Error(`No se pudo determinar la modalidad del contrato ${numeroContrato}.`);
  if (!data || !esVentaNetoDescontada(data)) return null;
  return Math.max(0, Number(data.precio_venta) || 0);
}

type VentaTerminosNeto = {
  impuesto?: number | string | null;
  modo_compra?: string | null;
  comision_estado?: string | null;
  recobro_total?: number | string | null;
  recobro_aliado?: number | string | null;
  /** Decide el redondeo de la comisión ORDINARIA (USD al centavo, el resto al peso — ronda dic-2026). Ausente = COP. */
  moneda?: string | null;
  /** Identidad ESTABLE del contrato (nunca cambia con una renumeración — `fn_renumerar_contrato`). */
  contrato_uid?: string | null;
  /** Comisión total ya descontada y escrita — evidencia para inferir la regla cuando no hay plan vinculado. */
  comision_b2b?: number | string | null;
  /** Cotización de carrito B2B asistido que originó este contrato (238, inmutable) — null = reserva directa. */
  cotizacion_origen_id?: number | string | null;
  /** Último recurso para un contrato USD DIRECTO (sin plan ni cotización) con comisión empatada. */
  created_at?: string | null;
};

/**
 * (ronda dic-2026, 4ª vuelta, instrucción del dueño) — términos congelados de la venta que liquidó el
 * exigible real del contrato, para trasladar el efecto del ajuste de redondeo (#120) con la MISMA
 * liquidación B2B del flujo (nunca la razón NETO/PVP aproximada) — ver `efectoAjusteRedondeoNeto.ts`.
 * BNC y modalidad vienen de `ventas` (frozen al crear el contrato); el % de comisión NO se guarda ahí — sale
 * de la fila `aliados_b2b` que escribe el trigger `registrar_comision_b2b_reserva` (migración 205) justo
 * después, igual criterio que `lib/finanzas/comisionResolver.ts`. Sin esa fila, o si la venta no es NETO
 * descontada, devuelve `null`: el llamador cae a la razón aproximada de siempre.
 *
 * `ventaConocida` evita una segunda consulta a `ventas` cuando el llamador YA tiene la fila completa a mano
 * (p. ej. el enlace público, que lee `ventas` directo por `share_token`).
 */
export async function terminosNetoAjusteDeContrato(
  numeroContrato: string,
  ventaConocida?: VentaTerminosNeto | null,
  cliente?: ClienteLectura,
): Promise<TerminosLiquidacionNeto | null> {
  const admin = cliente ?? createAdminClient();
  let v = ventaConocida ?? null;
  if (!v) {
    const { data, error } = await admin
      .from("ventas")
      .select("impuesto, modo_compra, comision_estado, recobro_total, recobro_aliado, moneda, contrato_uid, comision_b2b, cotizacion_origen_id, created_at")
      .eq("numero_contrato", numeroContrato)
      .maybeSingle();
    if (error || !data) return null;
    v = data;
  }
  if (!esVentaNetoDescontada(v) || v.modo_compra !== "neta") return null;
  const { data: ab } = await admin
    .from("aliados_b2b")
    .select("pct_comision, base_comision")
    .eq("numero_contrato", numeroContrato)
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();
  const pct = ab ? Number(ab.pct_comision) : NaN;
  if (!Number.isFinite(pct)) return null;
  const recobroTotal = Number(v.recobro_total) || 0;
  const participacion = Number(v.recobro_aliado) || 0;
  // (ronda dic-2026, 5ª vuelta) — la regla con la que REALMENTE se liquidó la comisión ordinaria: la del PLAN
  // (#97) vinculado a este contrato, si existe — incluso si el contrato se numeró DESPUÉS de esta ronda a
  // partir de una cotización histórica (el plan conserva su propia `redondeo_regla`, nunca la de hoy). Se
  // resuelve por `contrato_uid`, NUNCA por `numero_contrato`: `comision_plan` es de solo inserción, así que
  // una renumeración (`fn_renumerar_contrato`) deja su `numero_contrato` COPIADO desnatualizado (obsoleto) sin
  // poder corregirlo — `contrato_uid` es la identidad estable del contrato, nunca cambia.
  const planVinculado = v.contrato_uid
    ? (
        await admin
          .from("comision_plan")
          .select("redondeo_regla")
          .eq("contrato_uid", v.contrato_uid)
          .order("version", { ascending: false })
          .limit(1)
          .maybeSingle()
      ).data
    : null; // sin contrato_uid (venta anterior a la 284, #75) tampoco hay plan vinculable.
  // Sin plan vinculado no hay columna que diga la regla — se infiere de la EVIDENCIA de lo que de hecho
  // quedó escrito (nunca se asume "actual" a ciegas: eso reescribiría un contrato USD histórico con la regla
  // equivocada). `ventas.comision_b2b` ya incluye la participación del aliado en el recobro (que siempre
  // redondea al peso/dólar entero, sin importar la regla) — se resta antes de comparar.
  // (6ª vuelta) Si la comisión final EMPATA entre ambas reglas, la evidencia complementaria es la MISMA
  // cotización de carrito que originó el contrato (`ventas.cotizacion_origen_id`, 238, inmutable) — su
  // `payload.b2bAsistido.regla_ordinaria` (ausente = "historica", igual criterio que `leerPlanB2BDePayload`).
  // (7ª vuelta) Un contrato USD DIRECTO (sin plan NI cotización de carrito) no tiene ninguna de las dos — el
  // ÚLTIMO recurso, solo si además la aritmética empata, es el corte persistido (`public.
  // corte_regla_ordinaria.fijado_en`, fijado una vez al aplicar la 351) contra `ventas.created_at`.
  let regla: "historica" | "actual";
  if (planVinculado) {
    regla = planVinculado.redondeo_regla === "historica" ? "historica" : "actual";
  } else {
    let reglaCotizacion: "historica" | "actual" | null = null;
    if (v.cotizacion_origen_id) {
      const { data: cot } = await admin
        .from("cotizaciones")
        .select("payload")
        .eq("id", Number(v.cotizacion_origen_id))
        .maybeSingle();
      const b2bAsistido = (cot?.payload as { b2bAsistido?: { regla_ordinaria?: string } } | null)?.b2bAsistido;
      if (b2bAsistido) reglaCotizacion = b2bAsistido.regla_ordinaria === "actual" ? "actual" : "historica";
    }
    const { data: corte } = await admin
      .from("corte_regla_ordinaria")
      .select("fijado_en")
      .maybeSingle();
    regla = inferirReglaOrdinariaDeLiquidacion({
      moneda: v.moneda,
      baseComision: ab?.base_comision ?? null,
      pctComision: pct,
      ordinariaGuardada: v.comision_b2b != null ? Number(v.comision_b2b) - participacion : null,
      reglaCotizacion,
      creadoEn: v.created_at ?? null,
      corteFijadoEn: corte?.fijado_en ?? null,
    });
  }
  return {
    impuesto: Number(v.impuesto) || 0,
    pct,
    modoCompra: "neta",
    recobro: recobroTotal > 0 ? { total: recobroTotal, participacion: Number(v.recobro_aliado) || 0 } : null,
    // `ventas.moneda` decide USD-al-centavo vs. peso entero (ver cabecera).
    moneda: v.moneda ?? null,
    regla,
  };
}
