// #461 (ronda 16b) — configuración de ASISTENCIA de cada programa para su TARIFA PÚBLICA (ver `asistenciaPublica461.ts`). SOLO SERVIDOR: `programa_servicios` es de lectura cerrada (service_role).
// FALLA CERRADO: cualquier fallo de lectura, fila de catálogo ausente o servicio obligatorio sin datos completos deja a ese programa en `no_disponible` (sin tarifa numérica); NUNCA se asume «sin
// servicios». El error crudo no sale de aquí: solo se registra su etapa y código (como el resto de lecturas de servicios) y el llamador recibe un estado.
import { createAdminClient } from "@/lib/supabase/admin";
import { registrarErrorTecnico } from "@/lib/observabilidad/medicion";
import { cargarServiciosPrograma } from "./serviciosAdicionalesDatos461.ts";
import { clasificarAsistenciaPublica, type ConfigAsistenciaPublica } from "./asistenciaPublica461.ts";

const NO_DISPONIBLE: ConfigAsistenciaPublica = { tipo: "no_disponible" };

export type ResultadoConfigAsistencia = { porPrograma: Map<number, ConfigAsistenciaPublica>; hayNoDisponibles: boolean };

export async function cargarConfigAsistenciaPublica(programaIds: readonly number[], flujo = "tarifa_publica"): Promise<ResultadoConfigAsistencia> {
  const porPrograma = new Map<number, ConfigAsistenciaPublica>();
  const ids = [...new Set(programaIds)];
  if (!ids.length) return { porPrograma, hayNoDisponibles: false };
  const todosNoDisponibles = (etapa: string, causa: { code?: string } | null): ResultadoConfigAsistencia => {
    registrarErrorTecnico(flujo, "publica", "lectura_configuracion_asistencia", `error_${etapa}`, causa);
    for (const id of ids) porPrograma.set(id, NO_DISPONIBLE);
    return { porPrograma, hayNoDisponibles: true };
  };
  let admin: ReturnType<typeof createAdminClient>;
  try { admin = createAdminClient(); } catch { return todosNoDisponibles("cliente_administrador", null); }
  try {
    const { data: filas, error } = await admin.from("programa_servicios").select("programa_id, servicio_id, origen").in("programa_id", ids);
    if (error) return todosNoDisponibles("programa_servicios", error.code ? { code: String(error.code) } : null);
    const conAsistenciaPosible = new Set<number>();
    for (const f of filas ?? []) {
      const origen = String(f.origen);
      // Solo importan las filas que la reserva usa para la asistencia (incluida / obligatoria); un origen desconocido es una configuración inválida → no se publica.
      if (origen !== "opcional") conAsistenciaPosible.add(Number(f.programa_id));
    }
    let hayNoDisponibles = false;
    for (const id of ids) {
      if (!conAsistenciaPosible.has(id)) { porPrograma.set(id, { tipo: "sin_configuracion" }); continue; }
      const r = await cargarServiciosPrograma(admin, id); // lectura que FALLA CERRADO (catálogo incompleto, origen inválido, error de cualquier consulta)
      if (!r.ok) {
        registrarErrorTecnico(flujo, "publica", "lectura_configuracion_asistencia", `error_${r.diagnostico.etapa}`, r.diagnostico.causa);
        porPrograma.set(id, NO_DISPONIBLE); hayNoDisponibles = true; continue;
      }
      const cfg = clasificarAsistenciaPublica({ configs: r.datos.configs, catalogo: r.datos.catalogo, tarifas: r.datos.tarifas });
      porPrograma.set(id, cfg);
      if (cfg.tipo === "no_disponible") hayNoDisponibles = true;
    }
    return { porPrograma, hayNoDisponibles };
  } catch {
    return todosNoDisponibles("excepcion_lectura", null);
  }
}
