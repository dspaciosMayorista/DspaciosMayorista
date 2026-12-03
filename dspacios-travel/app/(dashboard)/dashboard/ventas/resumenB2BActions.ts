"use server";

// Resumen B2B (botón "Resumen B2B" en Dashboard → Ventas, junto al ranking de
// asesores internos). Trae TODOS los contratos B2B elegibles del tenant
// activo (sin filtrar mes/año/moneda/tipo/modalidad/búsqueda todavía — eso lo
// hace el modal client-side con las funciones puras de
// lib/finanzas/resumenB2B.ts, igual criterio que VentasTable.tsx) y deja la
// autorización + el filtrado de tenant hechos ANTES de que cualquier dato
// salga del servidor.
//
// Paginación de servidor con orden ESTABLE: un `.select()` simple sobre
// `ventas`/`aliados_b2b`/`aliados` puede truncarse EN SILENCIO si el total
// supera el límite "Max rows" del proyecto (mismo incidente ya documentado
// para `tarifario_resultado` — ver lib/tarifario/paginacion.ts). Se reusa el
// MISMO motor ya probado (`ejecutarConsultaPaginada`, pruebas/
// paginacionResultadoRobusta.test.ts) en vez de un bucle propio: avanza por
// la cantidad REAL de filas recibidas y solo se detiene con una página
// vacía. El orden es por la PK de cada tabla (`numero_contrato`/`id`), total
// y sin empates, así que la paginación es determinística entre páginas.
import { createClient } from "@/lib/supabase/server";
import { getTenant } from "@/lib/tenant.server";
import { ejecutarConsultaPaginada } from "@/lib/tarifario/paginacion";
import {
  construirComisionB2B,
  construirFacturacionB2B,
  type AliadoCatalogoRaw,
  type AtribucionComision,
  type FacturacionContrato,
  type VentaB2BRaw,
} from "@/lib/finanzas/resumenB2B";
import { ROLES_GESTION_COMISION, type FilaComisionB2B } from "@/lib/finanzas/comisionB2B";

type Resultado =
  | { ok: true; facturacion: FacturacionContrato[]; comision: AtribucionComision[] }
  | { ok: false; error: string };

export async function obtenerResumenB2B(): Promise<Resultado> {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  const { data: perfil } = user
    ? await sb.from("usuarios").select("rol, activo").eq("id", user.id).maybeSingle()
    : { data: null };
  // Mismos roles que pueden abrir /dashboard/comisiones (comisiones/page.tsx) —
  // el Resumen B2B muestra exactamente esa información, agregada por aliado.
  if (!perfil || perfil.activo !== true || !(ROLES_GESTION_COMISION as readonly string[]).includes(perfil.rol ?? "")) {
    return { ok: false, error: "Tu rol no tiene permiso para ver el resumen B2B." };
  }

  const tenant = await getTenant();

  // Sin filtrar por `aliado_id` acá: un contrato asistido/legado puede no
  // tener aliado en la cabecera (`ventas.aliado_id` nulo) y aun así tener una
  // comisión PVP registrada a mano con su propio aliado en `aliados_b2b`
  // (construirComisionB2B la atribuye a ESE aliado_id). Facturación y NETO
  // siguen exigiendo `ventas.aliado_id` — ese filtro vive en las funciones
  // puras, no aquí, para no descartar antes de tiempo lo que Comisión sí
  // necesita. Mismo criterio que ya usa `/dashboard/ventas` (trae todas las
  // ventas del tenant sin acotar a B2B).
  const { data: ventas, error: eVentas } = await ejecutarConsultaPaginada<VentaB2BRaw>((from, hasta) =>
    sb
      .from("ventas")
      .select("numero_contrato, aliado_id, moneda, precio_venta, estado, fecha_venta, comision_estado, comision_b2b")
      .eq("tenant", tenant)
      .order("numero_contrato", { ascending: true })
      .range(from, hasta)
  );
  if (eVentas) return { ok: false, error: "No se pudo cargar el resumen B2B. Intenta de nuevo." };

  const { data: b2b, error: eB2B } = await ejecutarConsultaPaginada<FilaComisionB2B>((from, hasta) =>
    sb.from("aliados_b2b").select("*").eq("tenant", tenant).order("id", { ascending: true }).range(from, hasta)
  );
  if (eB2B) return { ok: false, error: "No se pudo cargar el resumen B2B. Intenta de nuevo." };

  const { data: aliados, error: eAliados } = await ejecutarConsultaPaginada<AliadoCatalogoRaw>((from, hasta) =>
    sb.from("aliados").select("id, nombre, tipo").order("id", { ascending: true }).range(from, hasta)
  );
  if (eAliados) return { ok: false, error: "No se pudo cargar el resumen B2B. Intenta de nuevo." };

  const aliadosB2BPorContrato = new Map<string, FilaComisionB2B[]>();
  for (const f of b2b ?? []) {
    const arr = aliadosB2BPorContrato.get(f.numero_contrato) ?? [];
    arr.push(f);
    aliadosB2BPorContrato.set(f.numero_contrato, arr);
  }
  const catalogoAliados = new Map<number, AliadoCatalogoRaw>((aliados ?? []).map((a) => [a.id, a]));
  const ventasRaw = ventas ?? [];

  return {
    ok: true,
    facturacion: construirFacturacionB2B(ventasRaw, catalogoAliados),
    comision: construirComisionB2B(ventasRaw, aliadosB2BPorContrato, catalogoAliados),
  };
}
