// #461 — Evidencia GUARDADA para repartir el NETO de un contrato de PROGRAMA por clase (ver `netoPrograma.ts`). SOLO SERVIDOR (lee la comisión con la clave de servicio, solo para
// derivar la presentación; nada de esto se muestra tal cual). Devuelve null si el contrato no es de programa en NETO o si falta cualquier dato: sin evidencia no hay tarifas NETO por
// persona (el documento muestra el total exigible, que es exacto por construcción).
import { createAdminClient } from "@/lib/supabase/admin";
import { esVentaNetoDescontada } from "@/lib/finanzas/netoB2B";
import type { EvidenciaNetoPrograma } from "@/lib/contrato/netoPrograma";
import { evidenciaClasesDeJson } from "@/lib/programas/evidenciaClases461";

const MODOS = ["pct", "impuesto", "ninguno"] as const;

export async function cargarEvidenciaNetoPrograma(numero: string): Promise<EvidenciaNetoPrograma | null> {
  const sb = createAdminClient();
  // La venta se lee aquí (clave de servicio): la página del contrato puede venir de `ventas_basica`, que no trae la comisión por diseño.
  const { data: venta, error: ev } = await sb.from("ventas").select("comision_estado, comision_b2b, tipo_paquete").eq("numero_contrato", numero).maybeSingle();
  if (ev || !venta || venta.tipo_paquete !== "programa" || !esVentaNetoDescontada(venta)) return null;
  const { data: filas, error } = await sb
    .from("aliados_b2b")
    .select("base_comision, pct_comision, comision_valor, comision_programa, comision_servicios, comision_servicios_infante, evidencia_clases, programa_id")
    .eq("numero_contrato", numero)
    .not("programa_id", "is", null);
  // Una sola comisión de programa por contrato; cualquier otra cosa (ninguna, varias, error de lectura) = sin evidencia.
  if (error || !filas || filas.length !== 1) return null;
  const f = filas[0];
  const { data: prog, error: ep } = await sb.from("programas").select("modo_precio_matriz, regla_comisionable_modo, regla_comisionable_valor").eq("id", f.programa_id as number).maybeSingle();
  if (ep || !prog) return null;
  const base = Math.round(Number(f.base_comision) * 100);
  const comisionTotal = Math.round(Number(f.comision_valor) * 100);
  // Migración 369: con servicios adicionales `comision_valor` es el TOTAL (programa + participación en la ganancia de los servicios, OTRA base). El reparto por clase del documento solo usa la comisión del PROGRAMA.
  const comision = f.comision_programa == null ? comisionTotal : Math.round(Number(f.comision_programa) * 100);
  const pct = Number(f.pct_comision);
  if (!Number.isSafeInteger(base) || !Number.isSafeInteger(comision) || !Number.isSafeInteger(comisionTotal) || !Number.isFinite(pct)) return null;
  // La comisión descontada del precio debe ser la guardada en la venta (dos fuentes que se confirman).
  if (Math.round(Number(venta.comision_b2b) * 100) !== comisionTotal) return null;
  const modo = MODOS.find((m) => m === prog.regla_comisionable_modo);
  // Solo con «Precio de venta del proveedor» la tarifa guardada de cada línea ES la tarifa del proveedor sobre la que opera la regla; en las modalidades históricas no se reconstruye.
  const regla = prog.modo_precio_matriz === "pvp_proveedor" && modo ? { modo, valor: Number(prog.regla_comisionable_valor) || 0 } : null;
  const comisionServiciosCentavos = f.comision_servicios == null ? 0 : Math.round(Number(f.comision_servicios) * 100);
  if (!Number.isSafeInteger(comisionServiciosCentavos) || comisionServiciosCentavos < 0 || Math.abs(comision + comisionServiciosCentavos - comisionTotal) > 1) return null; // la base de datos tolera un centavo entre el total y la suma de sus dos partes
  // Migración 375 (#461, corrección Codex dic-2026): parte de `comisionServiciosCentavos` SOLO del infante (su propia ganancia de servicios) — columna INDEPENDIENTE de `evidencia_clases`
  // (374), que exige una base de alojamiento congelada que no siempre existe. NULL = sin infantes o fila histórica: el documento no inventa ningún reparto para el infante en ese caso.
  // Mal formada (negativa o mayor que el total de servicios) se descarta como si no existiera, nunca se usa un número fuera de rango.
  const comisionServiciosInfanteRaw = f.comision_servicios_infante == null ? null : Math.round(Number(f.comision_servicios_infante) * 100);
  const comisionServiciosInfanteCentavos = comisionServiciosInfanteRaw != null && Number.isSafeInteger(comisionServiciosInfanteRaw) && comisionServiciosInfanteRaw >= 0 && comisionServiciosInfanteRaw <= comisionServiciosCentavos
    ? comisionServiciosInfanteRaw : null;
  // Evidencia congelada por clase (migración 374, solo reservas nuevas): si existe y está bien formada manda; si no, nada se infiere (regla de hoy solo como antes, o el total exacto).
  const cong = evidenciaClasesDeJson(f.evidencia_clases);
  return {
    baseCentavos: base, comisionCentavos: comision, comisionServiciosCentavos, pctEfectivo: pct, regla,
    ...(comisionServiciosInfanteCentavos != null ? { comisionServiciosInfanteCentavos } : {}),
    ...(cong ? { clases: cong.clases, nochesBase: cong.nochesBase } : {}),
  };
}
