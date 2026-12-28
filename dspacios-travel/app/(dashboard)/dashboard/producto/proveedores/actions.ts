"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { exigirEscrituraCatalogoGlobal } from "@/lib/auth/contextoAgencia";
import { aMayusculasNombre, aMayusculasONulo, contactoEnMayusculas } from "@/lib/texto/mayusculas";

type Result = { ok: true } | { ok: false; error: string };
const oNull = (s: string) => (s && s.trim() !== "" ? s.trim() : null);

export type TipoProveedor = "hotelero" | "aereo" | "servicios" | "programa";

export type ProveedorInput = {
  tipo: TipoProveedor;
  nombre: string;
  razonSocial: string;
  nit: string;
  ciudad: string;
  contacto: string;
  banco: string;
  tipoCuenta: string;
  numeroCuenta: string;
  politicaReservas: string;
  voucherContacto: string;
  aplicaRetencion: boolean;
  pctRetencion: number;
  clasificacion: "costo" | "irt";  // costo = ingreso propio (descuenta IVA); irt = para tercero
};

function toRow(input: ProveedorInput) {
  return {
    tipo: input.tipo,
    nombre: aMayusculasNombre(input.nombre),
    razon_social: aMayusculasONulo(input.razonSocial),
    nit: oNull(input.nit),
    ciudad: oNull(input.ciudad),
    contacto: contactoEnMayusculas(input.contacto),
    banco: oNull(input.banco),
    tipo_cuenta: oNull(input.tipoCuenta),
    numero_cuenta: oNull(input.numeroCuenta),
    politica_reservas: oNull(input.politicaReservas),
    voucher_contacto: oNull(input.voucherContacto),
    aplica_retencion: input.aplicaRetencion,
    pct_retencion: input.pctRetencion,
    clasificacion: input.clasificacion === "irt" ? "irt" : "costo",
  };
}

export async function crearProveedor(input: ProveedorInput): Promise<Result> {
  // D8/D9: los catálogos globales solo se escriben desde Mayorista (la RLS lo exige igual).
  const catalogo = await exigirEscrituraCatalogoGlobal();
  if (!catalogo.ok) return catalogo;
  const sb = await createClient();
  if (!input.nombre.trim()) return { ok: false, error: "El nombre es obligatorio." };
  const { error } = await sb.rpc("guardar_proveedor", { p_proveedor: toRow(input) });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/dashboard/producto/proveedores");
  return { ok: true };
}

export async function actualizarProveedor(id: number, input: ProveedorInput): Promise<Result> {
  // D8/D9: los catálogos globales solo se escriben desde Mayorista (la RLS lo exige igual).
  const catalogo = await exigirEscrituraCatalogoGlobal();
  if (!catalogo.ok) return catalogo;
  const sb = await createClient();
  if (!input.nombre.trim()) return { ok: false, error: "El nombre es obligatorio." };
  const { error } = await sb.rpc("guardar_proveedor", { p_proveedor: toRow(input), p_id: id });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/dashboard/producto/proveedores");
  return { ok: true };
}

export async function eliminarProveedor(id: number): Promise<Result> {
  // D8/D9: los catálogos globales solo se escriben desde Mayorista (la RLS lo exige igual).
  const catalogo = await exigirEscrituraCatalogoGlobal();
  if (!catalogo.ok) return catalogo;
  const sb = await createClient();
  const { error } = await sb.from("proveedores").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/dashboard/producto/proveedores");
  return { ok: true };
}

// ── Carga masiva (CSV) ─────────────────────────────────────────────────────
const TIPOS_VALIDOS = ["hotelero", "aereo", "servicios", "programa"];
const toBool = (s?: string) => /^(s[ií]|si|true|1|x)$/i.test((s || "").trim());

function normTipo(s?: string): TipoProveedor | null {
  const v = (s || "").trim().toLowerCase();
  if (TIPOS_VALIDOS.includes(v)) return v as TipoProveedor;
  if (v.startsWith("hotel")) return "hotelero";
  if (v.includes("aere") || v.includes("aére") || v.includes("vuelo") || v.includes("aéreo")) return "aereo";
  if (v.includes("serv")) return "servicios";
  if (v.startsWith("program") || v.includes("circuito")) return "programa";
  return null;
}

export async function cargarProveedoresMasivo(
  rows: Record<string, string>[]
): Promise<{ ok: boolean; insertados: number; errores: string[] }> {
  const sb = await createClient();
  const errores: string[] = [];
  let insertados = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const linea = i + 2;
    const nombre = aMayusculasNombre(r.nombre);
    if (!nombre) { errores.push(`Fila ${linea}: falta nombre.`); continue; }
    const tipo = normTipo(r.tipo);
    if (!tipo) { errores.push(`Fila ${linea} (${nombre}): tipo "${r.tipo ?? ""}" inválido (hotelero/aereo/servicios/programa).`); continue; }
    const pct = Number((r.pct_retencion || "").replace(",", ".").replace(/[^\d.]/g, "")) || 0;
    const aplicaRet = toBool(r.aplica_retencion) || pct > 0;
    const { error } = await sb.rpc("guardar_proveedor", { p_proveedor: {
      tipo,
      nombre,
      razon_social: aMayusculasONulo(r.razon_social),
      nit: oNull(r.nit || ""),
      ciudad: oNull(r.ciudad || ""),
      contacto: contactoEnMayusculas(r.contacto),
      banco: oNull(r.banco || ""),
      tipo_cuenta: oNull(r.tipo_cuenta || ""),
      numero_cuenta: oNull(r.numero_cuenta || ""),
      politica_reservas: oNull(r.politica_reservas || ""),
      aplica_retencion: aplicaRet,
      pct_retencion: pct / 100,
    } });
    if (error) { errores.push(`Fila ${linea} (${nombre}): ${error.message}`); continue; }
    insertados++;
  }
  revalidatePath("/dashboard/producto/proveedores");
  return { ok: errores.length === 0, insertados, errores };
}
