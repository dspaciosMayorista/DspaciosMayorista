// #461 — lectura (I/O) de los servicios adicionales de un programa: configuración guardada + catálogo + tarifas/vigencias. Cliente administrador (el margen guardado NO es de lectura pública).
// El cálculo vive en `serviciosAdicionales461.ts` (puro). Cualquier error de lectura FALLA CERRADO: nunca se asume «sin servicios».
import type { createAdminClient } from "@/lib/supabase/admin";
import { registrarErrorTecnico } from "@/lib/observabilidad/medicion";
import { leerTemporadasServicio, vigenciasConFranjas } from "@/lib/reservar/temporadasServicio";
import { trasladosPorAlcance } from "@/lib/servicios/alcanceContexto";
import type { ConfigServicioPrograma, OrigenServicioPrograma, ServicioCatalogo, TarifasServicio } from "./serviciosAdicionales461.ts";
import type { GrupoServicioFila, TemporadaServicioFila } from "../calc/servicioTarifa.ts";

type Admin = ReturnType<typeof createAdminClient>;

export type ProveedorServicio = { id: number; nombre: string | null; aplicaRetencion: boolean; pctRetencion: number };

export type DatosServiciosPrograma = {
  configs: ConfigServicioPrograma[];
  catalogo: Map<number, ServicioCatalogo>;
  tarifas: Map<number, TarifasServicio>;
  proveedores: Map<number, ProveedorServicio>;
};

const ORIGENES = new Set<string>(["opcional", "obligatorio", "incluido_en_precio_base"]);

export const MENSAJE_LECTURA_SERVICIOS = "No se pudo leer la configuración de servicios adicionales del programa. Por seguridad no se reserva sin ella: inténtalo de nuevo; si el problema continúa, avisa a soporte.";

/**
 * Diagnóstico TÉCNICO de un fallo de lectura (solo para los registros del servidor; el usuario sigue viendo `MENSAJE_LECTURA_SERVICIOS`). `etapa` es una etiqueta estable de la consulta que falló y `causa`
 * lleva únicamente el SQLSTATE/código de PostgREST (`code`): nunca el mensaje crudo, valores, claves ni datos de clientes (misma regla que `registrarErrorTecnico`).
 */
export type DiagnosticoLectura = {
  etapa: "programa_servicios" | "servicios_adicionales+proveedores" | "servicio_tarifa_pax" | "servicio_temporadas" | "traslados_alcance" | "catalogo_incompleto" | "origen_invalido";
  causa: { code?: string } | null;
};
const codigoDe = (e: { code?: string | null } | null | undefined): { code?: string } | null => (e?.code ? { code: String(e.code) } : null);

/** Registro técnico de un fallo de lectura: etapa + SQLSTATE (nunca mensaje ni datos). Lo usan la reserva/vista previa B2B y la cotización del formulario. */
export function registrarFalloLecturaServicios(flujo: string, flujoId: string, d: DiagnosticoLectura): void {
  registrarErrorTecnico(flujo, flujoId, "lectura_servicios", `error_lectura_servicios_adicionales_${d.etapa.replace(/[^a-z_]/g, "_")}`, d.causa);
}

export type LecturaServicios = { ok: true; datos: DatosServiciosPrograma } | { ok: false; error: string; diagnostico: DiagnosticoLectura };

export async function cargarServiciosPrograma(admin: Admin, programaId: number): Promise<LecturaServicios> {
  const vacio: DatosServiciosPrograma = { configs: [], catalogo: new Map(), tarifas: new Map(), proveedores: new Map() };
  const { data: filas, error } = await admin.from("programa_servicios").select("servicio_id, origen, modo").eq("programa_id", programaId).order("orden");
  // FALLA CERRADO ante CUALQUIER error de lectura. «Tabla inexistente» (42P01, PGRST200, PGRST205) NO prueba que el programa no tenga servicios: puede ser una caché de esquema desfasada, una
  // base a medio migrar o un error de configuración, y tratarlo como «sin servicios» omitiría en silencio los servicios OBLIGATORIOS (se venderían sin cobro ni obligación). El orden de despliegue
  // (migraciones 367 y 368 ANTES del código) hace innecesaria una compatibilidad previa a la 367; si algún día hiciera falta, debe apoyarse en una evidencia de capacidad explícita y confiable
  // (p. ej. un registro de migraciones aplicadas), nunca en la forma del error.
  if (error) return { ok: false, error: MENSAJE_LECTURA_SERVICIOS, diagnostico: { etapa: "programa_servicios", causa: codigoDe(error) } };
  if (!filas?.length) return { ok: true, datos: vacio };
  const configs: ConfigServicioPrograma[] = [];
  for (const f of filas) {
    if (!ORIGENES.has(f.origen)) return { ok: false, error: "La configuración de servicios adicionales del programa tiene un origen no válido.", diagnostico: { etapa: "origen_invalido", causa: null } };
    configs.push({ servicioId: Number(f.servicio_id), origen: f.origen as OrigenServicioPrograma, modo: f.modo === "grupo" ? "grupo" : "persona" });
  }
  const ids = configs.map((c) => c.servicioId);
  const [srv, grp, temps, tras] = await Promise.all([
    admin.from("servicios_adicionales").select("id, nombre, categoria, moneda, liquidacion, proveedor_id, proveedores(id, nombre, aplica_retencion, pct_retencion)").in("id", ids),
    admin.from("servicio_tarifa_pax").select("servicio_id, pax_desde, pax_hasta, precio, temporada").in("servicio_id", ids),
    leerTemporadasServicio(admin, ids),
    trasladosPorAlcance(admin, ids),
  ]);
  // Cada consulta que falla se identifica (etapa + código) para el registro técnico; el mensaje al usuario es el mismo y la lectura sigue FALLANDO CERRADO.
  if (srv.error) return { ok: false, error: MENSAJE_LECTURA_SERVICIOS, diagnostico: { etapa: "servicios_adicionales+proveedores", causa: codigoDe(srv.error) } };
  if (grp.error) return { ok: false, error: MENSAJE_LECTURA_SERVICIOS, diagnostico: { etapa: "servicio_tarifa_pax", causa: codigoDe(grp.error) } };
  if (temps.error) return { ok: false, error: MENSAJE_LECTURA_SERVICIOS, diagnostico: { etapa: "servicio_temporadas", causa: codigoDe(temps.error) } };
  if (!tras.ok) return { ok: false, error: MENSAJE_LECTURA_SERVICIOS, diagnostico: { etapa: "traslados_alcance", causa: null } };
  // Un servicio configurado que NO aparece en el catálogo leído es una configuración inconsistente: no se asume que «no existe» (se rechaza).
  if ((srv.data ?? []).length !== new Set(ids).size) return { ok: false, error: MENSAJE_LECTURA_SERVICIOS, diagnostico: { etapa: "catalogo_incompleto", causa: null } };
  const franjas = vigenciasConFranjas(temps.data);
  const conFranjas = new Set([...franjas].map((k) => Number(k.split("|")[0])));
  const catalogo = new Map<number, ServicioCatalogo>();
  const proveedores = new Map<number, ProveedorServicio>();
  for (const s of srv.data ?? []) {
    const p = s.proveedores as unknown as { id: number; nombre: string | null; aplica_retencion: boolean | null; pct_retencion: number | null } | null;
    catalogo.set(Number(s.id), {
      id: Number(s.id), nombre: s.nombre, categoria: s.categoria, moneda: s.moneda, liquidacion: s.liquidacion as string | null, proveedorId: s.proveedor_id ?? null,
      soloCarrito: tras.ids.includes(Number(s.id)) || conFranjas.has(Number(s.id)),
    });
    if (p) proveedores.set(Number(p.id), { id: Number(p.id), nombre: p.nombre, aplicaRetencion: p.aplica_retencion ?? false, pctRetencion: Number(p.pct_retencion) || 0 });
  }
  const tarifas = new Map<number, TarifasServicio>();
  for (const id of ids) tarifas.set(id, { temporadas: [], grupos: [] });
  for (const t of temps.data) tarifas.get(Number(t.servicio_id))?.temporadas.push(t as unknown as TemporadaServicioFila);
  for (const g of grp.data ?? []) tarifas.get(Number(g.servicio_id))?.grupos.push({ pax_desde: g.pax_desde, pax_hasta: g.pax_hasta, precio: Number(g.precio), temporada: g.temporada ?? "GENERAL" } as GrupoServicioFila);
  return { ok: true, datos: { configs, catalogo, tarifas, proveedores } };
}
