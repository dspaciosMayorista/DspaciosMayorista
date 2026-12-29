"use server";

import { type IdentidadContrato } from "@/lib/contrato/identidad";
import { revalidatePath } from "next/cache";
import { registrarAbono, actualizarAbono, anularAbono, type ResultadoAbono } from "../contratos/actions";

// Registra un abono del cliente desde el módulo de Cartera (listado central).
// Reutiliza la regla de negocio canónica de `registrarAbono` (un abono confirma
// la venta pendiente y sus sillas) y refresca el listado de cartera.
export async function registrarAbonoCartera(
  numeroContrato: string,
  valor: number,
  formaPago: string,
  referencia: string,
  trm: number | undefined,   // TRM del día (contratos en USD)
  fecha: string | undefined, // fecha del abono (por defecto hoy)
  confirmarExcedente: boolean | undefined, // pago adicional intencional sobre un contrato ya cubierto
  operacionId: string | undefined,         // idempotencia del registro (una por intento de formulario)
  identidad: IdentidadContrato,
  monedaPago?: "COP" | "USD",              // #126: moneda en que llegó el dinero (solo contratos cobrados en USD); opcional, después de la identidad
  soporteId?: number,                      // 354: soporte del aliado aceptado como evidencia de ESTE abono (misma transacción); opcional y al final
): Promise<ResultadoAbono> {
  if (!(valor > 0)) return { ok: false, error: "El valor debe ser mayor a 0" };
  const r = await registrarAbono(numeroContrato, valor, formaPago, referencia, trm, fecha, confirmarExcedente, operacionId, identidad, monedaPago, soporteId);
  if (!r.ok) return r;
  revalidatePath("/dashboard/cartera");
  return { ok: true };
}

// Corrige un abono ya registrado desde Cartera (mismo motivo: evitar tener que
// registrar un segundo abono para "cuadrar" un error de digitación).
export async function actualizarAbonoCartera(
  id: number,
  numeroContrato: string,
  input: { valor: number; fecha: string; formaPago: string; referencia: string; trmInput?: number },
  identidad: IdentidadContrato
): Promise<{ ok: boolean; error?: string }> {
  const r = await actualizarAbono(id, numeroContrato, input, identidad);
  if (!r.ok) return r;
  revalidatePath("/dashboard/cartera");
  return { ok: true };
}

export async function anularAbonoCartera(id: number, numeroContrato: string, motivo: string, identidad: IdentidadContrato): Promise<{ ok: boolean; error?: string }> {
  const r = await anularAbono(id, numeroContrato, motivo, identidad);
  if (!r.ok) return r;
  revalidatePath("/dashboard/cartera");
  return { ok: true };
}
