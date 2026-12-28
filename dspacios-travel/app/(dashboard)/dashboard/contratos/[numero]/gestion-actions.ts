"use server";

import { createClient } from "@/lib/supabase/server";
import { parseIdentidad, mensajeSiIdentidad, type IdentidadContrato } from "@/lib/contrato/identidad";
import { revalidatePath } from "next/cache";
import { asegurarCuentasPorPagar } from "@/lib/reservar/asegurarCuentasPorPagar";
import { autorizarCuentasPorPagarContrato, mensajeCxpDenegado } from "@/lib/contrato/accesoCuentasPorPagar";
import { postearAsientoCxP, eliminarAsientoCxP } from "@/lib/contabilidad/asientos";
import { fechaNegocio } from "@/lib/fechaNegocio";
import { ROLES_ALTA_COMISION, ROLES_GESTION_COMISION, autorizarComisionB2B, esComisionDescontada } from "@/lib/finanzas/comisionB2B";
import { aMayusculasNombre, aMayusculasONulo } from "@/lib/texto/mayusculas";

type Result = { ok: true } | { ok: false; error: string };

function rev(numero: string) {
  revalidatePath(`/dashboard/contratos/${numero}`);
}

// Completa las cuentas por pagar que falten (hotel/aéreo/servicios) a partir de
// los costos del contrato. Útil cuando al reservar solo se generó parte (p. ej.
// "solo el aéreo" porque el costo neto del hotel salió 0). No duplica.
//
// asegurarCuentasPorPagar escribe con service-role (se salta la RLS), así que
// la autorización va AQUÍ y antes: sesión activa, rol que la RLS de
// cuentas_por_pagar deja escribir, y el contrato visible para la sesión y de
// su agencia (ver lib/contrato/accesoCuentasPorPagar.ts). Todo con el cliente
// de sesión; service-role no se toca hasta que la decisión es "permitido".
export async function completarProveedores(
  numeroContrato: string,
  identidad: IdentidadContrato
): Promise<{ ok: boolean; creadas?: number; error?: string }> {
  const sb = await createClient(parseIdentidad(identidad));
  const { data: auth } = await sb.auth.getUser();
  const userId = auth?.user?.id ?? null;
  const { data: perfil } = userId
    ? await sb.from("usuarios").select("rol, activo, tenant").eq("id", userId).maybeSingle()
    : { data: null };
  const { data: contrato } = perfil
    ? await sb.from("ventas").select("tenant").eq("numero_contrato", numeroContrato).maybeSingle()
    : { data: null };
  const decision = autorizarCuentasPorPagarContrato(perfil ?? null, contrato ?? null);
  if (!decision.permitido) return { ok: false, error: mensajeCxpDenegado(decision.motivo) };

  const r = await asegurarCuentasPorPagar(numeroContrato, parseIdentidad(identidad));
  if (!r.ok) return { ok: false, error: r.error ?? "No se pudieron completar los proveedores." };
  rev(numeroContrato);
  return { ok: true, creadas: r.creadas };
}

const MSG_PROTEGIDO_63 =
  "Este contrato nació de una oferta con conversión por TRM: sus costos y obligaciones con proveedores (principal, moneda, proveedor, retención) salen de lo aceptado y no se editan. Para corregir, anula el contrato y vuelve a reservar.";

// ── Costos de la venta ───────────────────────────────────────────────────
export async function guardarCostos(
  numeroContrato: string,
  costos: {
    costo_hotel: number;
    costo_aereo: number;
    costo_receptivo: number;
    costo_asistencia: number;
    otros_costos: number;
  },
  identidad: IdentidadContrato
): Promise<Result> {
  const sb = await createClient(parseIdentidad(identidad));
  const { error } = await sb
    .from("ventas")
    .update({ ...costos, updated_at: new Date().toISOString() })
    .eq("numero_contrato", numeroContrato);
  // #63: los costos de un contrato de oferta aceptada salen del snapshot; la base los protege (p63_protegido) y aquí NO hay éxito ficticio.
  if (error && /p63_protegido/.test(error.message)) return { ok: false, error: MSG_PROTEGIDO_63 };
  if (error) return { ok: false, error: mensajeSiIdentidad(error) ?? error.message };
  rev(numeroContrato);
  return { ok: true };
}

// ── Cuentas por pagar (proveedores) ──────────────────────────────────────
export async function crearCuentaPorPagar(input: {
  numeroContrato: string;
  proveedor: string;
  tipoProveedor: string;
  servicio: string;
  valorTotal: number;
  fechaVencimiento: string;
  aplicaRetencion: boolean;
  pctRetencion: number;
  ivaDescontable?: number; // IVA de la factura del proveedor (manual)
}, identidad: IdentidadContrato): Promise<Result> {
  const sb = await createClient(parseIdentidad(identidad));
  const iva = Math.max(0, Number(input.ivaDescontable) || 0);
  // Costo (base) = valor total de la factura − IVA descontable.
  const base = Math.max(0, input.valorTotal - iva);
  // El tenant se toma del contrato mismo (no de la cookie de sesión activa) --
  // mismo criterio que crearComisionB2B, para que quede correcto incluso si un
  // superadmin agrega el proveedor mientras tiene otra agencia activa. Si queda
  // mal (default 'mayorista'), la CxP existe pero desaparece de
  // /dashboard/pagos en la agencia real (aunque el contrato la muestre bien,
  // esa consulta no filtra por tenant).
  const { data: venta } = await sb.from("ventas").select("tenant, estado").eq("numero_contrato", input.numeroContrato).maybeSingle();
  // 288 (#75, D1): un contrato PENDIENTE no admite CxP reales (los costos previstos sí se preparan en el contrato); las obligaciones nacen al confirmar.
  if ((venta as { estado?: string } | null)?.estado === "pendiente") {
    return { ok: false, error: "Este contrato está pendiente: las cuentas por pagar se crean al confirmarlo. Prepara los costos previstos y confirma el contrato." };
  }
  const { data: nueva, error } = await sb.from("cuentas_por_pagar").insert({
    numero_contrato: input.numeroContrato,
    tenant: venta?.tenant ?? "mayorista",
    proveedor: aMayusculasONulo(input.proveedor),
    tipo_proveedor: input.tipoProveedor || null,
    servicio: input.servicio || null,
    valor_total: input.valorTotal,
    base_gravable: iva > 0 ? base : null,
    iva_proveedor: iva > 0 ? iva : null,
    fecha_vencimiento: input.fechaVencimiento || null,
    aplica_retencion: input.aplicaRetencion,
    pct_retencion: input.pctRetencion,
  }).select("id").single();
  if (error) return { ok: false, error: mensajeSiIdentidad(error) ?? error.message };
  if (nueva) {
    await postearAsientoCxP({
      cuentaId: nueva.id, numeroContrato: input.numeroContrato, tipoProveedor: input.tipoProveedor, proveedor: aMayusculasONulo(input.proveedor),
      servicio: input.servicio, valorTotal: input.valorTotal, fecha: fechaNegocio(),
    });
  }
  rev(input.numeroContrato);
  revalidatePath("/dashboard/contabilidad/libro-diario");
  return { ok: true };
}

export async function actualizarCuentaPorPagar(input: {
  id: number;
  numeroContrato: string;
  proveedor: string;
  servicio: string;
  valorTotal: number;
  fechaVencimiento: string;
  ivaDescontable?: number;
}, identidad: IdentidadContrato): Promise<Result> {
  const sb = await createClient(parseIdentidad(identidad));
  const iva = Math.max(0, Number(input.ivaDescontable) || 0);
  const base = Math.max(0, input.valorTotal - iva);
  // #63: una obligación del modo COP con TRM lleva su equivalente en COP congelado (`valor_cop_63`). Cambiar su valor lo dejaría
  // distinto del importe contable ya devengado; el valor/moneda del principal no se corrige aquí (anular y volver a reservar).
  // Proveedor, servicio, vencimiento e IVA siguen editándose, y los pagos ya registrados no se tocan.
  const { data: previa, error: errPrevia } = await sb.from("cuentas_por_pagar").select("valor_total, proveedor, servicio, aceptacion_63_id, valor_cop_costo").eq("id", input.id).maybeSingle();
  if (errPrevia) return { ok: false, error: "No se pudo verificar la cuenta por pagar. Inténtalo de nuevo." };
  const previaAc = (previa as { valor_total?: number | null; proveedor?: string | null; servicio?: string | null; aceptacion_63_id?: number | null; valor_cop_costo?: number | null } | null);
  // #90 I (236): una CxP en USD del carrito lleva su equivalente en COP congelado a la TRM de costos (la base lo exige coherente con valor_total y no deja
  // cambiarlo). Cambiar su valor lo dejaría distinto del importe ya devengado: se rechaza aquí con un mensaje claro en vez del error de la base.
  if (previaAc?.valor_cop_costo != null && Number(previaAc.valor_total) !== Number(input.valorTotal)) {
    return { ok: false, error: "Esta obligación en USD tiene su equivalente en pesos congelado a la TRM de costos del contrato; su valor no se corrige aquí (anula y vuelve a convertir). Proveedor, servicio, vencimiento e IVA sí se pueden editar." };
  }
  // La obligación ACEPTADA protege principal, moneda, proveedor, servicio y retención (la base lo hace cumplir). Vencimiento e IVA siguen editables.
  if (previaAc?.aceptacion_63_id != null && (
    Number(previaAc.valor_total) !== Number(input.valorTotal) || (previaAc.proveedor ?? null) !== (input.proveedor || null) || (previaAc.servicio ?? null) !== (input.servicio || null)
  )) {
    return { ok: false, error: MSG_PROTEGIDO_63 };
  }
  const { data: actualizada, error } = await sb
    .from("cuentas_por_pagar")
    .update({
      proveedor: input.proveedor || null,
      servicio: input.servicio || null,
      valor_total: input.valorTotal,
      base_gravable: iva > 0 ? base : null,
      iva_proveedor: iva > 0 ? iva : null,
      fecha_vencimiento: input.fechaVencimiento || null,
    })
    .eq("id", input.id)
    .select("tipo_proveedor")
    .single();
  if (error) return { ok: false, error: mensajeSiIdentidad(error) ?? error.message };
  await postearAsientoCxP({
    cuentaId: input.id, numeroContrato: input.numeroContrato, tipoProveedor: actualizada?.tipo_proveedor ?? null, proveedor: input.proveedor,
    servicio: input.servicio, valorTotal: input.valorTotal, fecha: fechaNegocio(),
  });
  rev(input.numeroContrato);
  revalidatePath("/dashboard/contabilidad/libro-diario");
  return { ok: true };
}

export async function eliminarCuentaPorPagar(
  id: number,
  numeroContrato: string,
  identidad: IdentidadContrato
): Promise<Result> {
  const sb = await createClient(parseIdentidad(identidad));
  const { error } = await sb.from("cuentas_por_pagar").delete().eq("id", id);
  if (error && /p63_cxp_protegida/.test(error.message)) return { ok: false, error: MSG_PROTEGIDO_63 };
  if (error) return { ok: false, error: mensajeSiIdentidad(error) ?? error.message };
  await eliminarAsientoCxP(id);
  rev(numeroContrato);
  revalidatePath("/dashboard/contabilidad/libro-diario");
  return { ok: true };
}

// ── Comisiones B2B (aliados) ─────────────────────────────────────────────
async function perfilSesion(sb: Awaited<ReturnType<typeof createClient>>) {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data } = await sb.from("usuarios").select("rol, activo, tenant").eq("id", user.id).maybeSingle();
  return data ?? null;
}

const fraccion = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;

export async function crearComisionB2B(input: {
  numeroContrato: string;
  aliado: string;
  nit: string;
  tipoAliado?: string; // "freelance" | "agencia" — decide si genera cuenta de cobro (solo freelance)
  aliadoId?: number | null; // FK al catálogo (elegido del desplegable) — trae datos de pago a la cuenta de cobro
  pctComision: number;
  recobroTotal: number;
  pctRecobroAliado: number;
  aplicaRetencion: boolean;
  pctRetencion: number;
}, identidad: IdentidadContrato): Promise<Result> {
  // % 0 es legítimo (comisión solo de recobro); lo que no vale es un número roto.
  if (!fraccion(input.pctComision)) return { ok: false, error: "El % de comisión debe estar entre 0 y 100." };
  if (!(Number.isFinite(input.recobroTotal) && input.recobroTotal >= 0)) return { ok: false, error: "El recobro total debe ser un número ≥ 0." };
  if (!fraccion(input.pctRecobroAliado)) return { ok: false, error: "El % del recobro para el aliado debe estar entre 0 y 100." };
  if (input.aplicaRetencion && !fraccion(input.pctRetencion)) return { ok: false, error: "El % de retención debe estar entre 0 y 100." };
  const sb = await createClient(parseIdentidad(identidad));
  const perfil = await perfilSesion(sb);
  if (!perfil || perfil.activo !== true) return { ok: false, error: "Tu sesión no es válida. Vuelve a iniciar sesión." };
  // Gestión operativa, o el asesor `venta` (la base exige que sea SU contrato).
  if (!(ROLES_ALTA_COMISION as readonly string[]).includes(perfil.rol ?? "") && perfil.rol !== "venta") {
    return { ok: false, error: "Tu rol no tiene permiso para registrar comisiones B2B." };
  }
  // Toda la validación de contrato/tenant/propiedad/NETO y el cálculo de la
  // base (PVP − impuesto de la venta guardada, nunca del navegador) los hace
  // registrar_comision_b2b_manual (migración 205). Un `venta` no lee `ventas`
  // (144): por eso esta acción ya no lee la venta con su sesión.
  let error: { message: string } | null = null;
  try {
    ({ error } = await sb.rpc("registrar_comision_b2b_manual", {
    p_numero: input.numeroContrato,
    p_aliado: aMayusculasNombre(input.aliado),
    p_nit: input.nit,
    p_tipo_aliado: input.tipoAliado ?? "",
    p_aliado_id: input.aliadoId ?? null,
    p_pct: input.pctComision,
    p_recobro: input.recobroTotal,
    p_pct_recobro: input.pctRecobroAliado,
    p_aplica_retencion: input.aplicaRetencion,
    p_pct_retencion: input.aplicaRetencion ? input.pctRetencion : 0,
    }));
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo registrar la comisión." };
  }
  if (error) return { ok: false, error: mensajeSiIdentidad(error) ?? error.message };
  rev(input.numeroContrato);
  return { ok: true };
}

// Borrar una comisión: solo superadmin/gerencia/administración de su agencia,
// nunca si tiene abonos (se perderían) ni si se descontó del precio (NETO: el
// precio guardado sigue neto de ella; se va solo con el contrato entero). La
// base también lo impide desde la 205; esto solo da un mensaje claro.
export async function eliminarComisionB2B(
  id: number,
  numeroContrato: string,
  identidad: IdentidadContrato
): Promise<Result> {
  const sb = await createClient(parseIdentidad(identidad));
  const { data: fila } = await sb.from("aliados_b2b").select("id, tenant, numero_contrato, estado, descontada_en_precio").eq("id", id).maybeSingle();
  const auth = autorizarComisionB2B(await perfilSesion(sb), fila?.tenant ?? null, ROLES_GESTION_COMISION);
  if (!auth.permitido) return { ok: false, error: auth.error };
  const { data: vComision } = await sb.from("ventas").select("comision_estado").eq("numero_contrato", fila?.numero_contrato ?? numeroContrato).maybeSingle();
  if (fila && esComisionDescontada(fila, (vComision as { comision_estado: string | null } | null)?.comision_estado ?? null)) {
    return { ok: false, error: "Esta comisión se descontó del precio de venta (modo neta): no se elimina suelta, solo con el contrato." };
  }
  const { data: unAbono } = await sb.from("comision_b2b_pagos").select("id").eq("aliado_b2b_id", id).limit(1);
  if ((unAbono ?? []).length > 0) {
    return { ok: false, error: "Esta comisión tiene abonos registrados: deshazlos en Comisiones antes de eliminarla." };
  }
  const { data, error } = await sb.from("aliados_b2b").delete().eq("id", id).select("id");
  if (error) return { ok: false, error: mensajeSiIdentidad(error) ?? error.message };
  if (!data || data.length === 0) return { ok: false, error: "No se pudo eliminar: comisión no encontrada o sin permiso." };
  rev(numeroContrato);
  return { ok: true };
}

// ── Facturación ──────────────────────────────────────────────────────────
export async function crearFactura(input: {
  numeroContrato: string;
  numeroFactura: string;
  fechaFactura: string;
  cliente: string;
  nitCliente: string;
  items: { descripcion: string; valor: number; gravable: boolean }[];
}, identidad: IdentidadContrato): Promise<Result> {
  const sb = await createClient(parseIdentidad(identidad));
  const items = (input.items ?? []).filter((it) => Number(it.valor) > 0);
  if (!items.length) return { ok: false, error: "Agrega al menos un ítem con valor." };

  const baseGravable = items.filter((i) => i.gravable).reduce((s, i) => s + Number(i.valor), 0);
  const baseNoGravable = items.filter((i) => !i.gravable).reduce((s, i) => s + Number(i.valor), 0);
  const descripcion = items.map((i) => i.descripcion).filter(Boolean).join(", ") || null;

  const { data: fact, error } = await sb
    .from("facturacion")
    .insert({
      numero_contrato: input.numeroContrato,
      numero_factura: input.numeroFactura || null,
      fecha_factura: input.fechaFactura || null,
      cliente: aMayusculasONulo(input.cliente), // razón social / nombre del cliente facturado (política universal de nombres)
      nit_cliente: input.nitCliente || null,
      descripcion,
      base_gravable: baseGravable,
      base_no_gravable: baseNoGravable,
      estado_dian: "borrador",
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: mensajeSiIdentidad(error) ?? error.message };

  const rows = items.map((it, i) => ({
    factura_id: fact.id,
    descripcion: it.descripcion || null,
    valor: Number(it.valor),
    gravable: it.gravable,
    orden: i,
  }));
  const { error: e2 } = await sb.from("factura_items").insert(rows);
  if (e2) return { ok: false, error: mensajeSiIdentidad(e2) ?? e2.message };

  rev(input.numeroContrato);
  return { ok: true };
}

export async function eliminarFactura(
  id: number,
  numeroContrato: string,
  identidad: IdentidadContrato
): Promise<Result> {
  const sb = await createClient(parseIdentidad(identidad));
  const { error } = await sb.from("facturacion").delete().eq("id", id);
  if (error) return { ok: false, error: mensajeSiIdentidad(error) ?? error.message };
  rev(numeroContrato);
  return { ok: true };
}
