"use server";

// ── Carga diferida por pestaña — primera pantalla de /tarifario (B2C) ─────
//
// `app/tarifario/page.tsx` solo espera la pestaña "Paquetes" (módulo
// `bloqueo`) antes de pintar el buscador y las primeras tarjetas. El resto
// (Porción terrestre, Receptivos, Programas, Dinámicos) se pide desde el
// CLIENTE, con estas Server Actions, exactamente cuando el visitante abre
// esa pestaña por primera vez en la visita (el caché/dedup vive en
// lib/tarifario/detalleCliente.ts::conCacheValor, llamado desde
// TarifarioPublic.tsx — nunca acá).
//
// Cada acción reutiliza, SIN reimplementar, el mismo loader autoritativo que
// ya usaba la carga eager de antes — misma vigencia, mismos cupos, mismo
// enriquecimiento. La única diferencia es CUÁNDO se invoca.

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cargarResumenTarifario, type DatosResumenTarifario } from "@/lib/tarifario/resumen";
import { cargarTextosCategoria, type TextosCategoriaPorHotel } from "@/lib/tarifario/textosCategoria";
import { getProgramasResumen, type ResultadoProgramasResumen } from "@/lib/programas";
import { completarDesdeHoteles88 } from "@/lib/programas/estanciaHotelDatos88";
import { cargarDinamicosPublicados } from "@/lib/paqueteDinamico/cargarPublico";
import type { ProgramaResumen } from "./TarifarioPublic";
import type { DinamicoPublico } from "@/lib/paqueteDinamico/publico";
import { generarFlujoId, registrarEtapa, registrarErrorTecnico, iniciarCronometro } from "@/lib/observabilidad/medicion";

/**
 * Grupo lógico de pestaña — nunca el nombre crudo de columna `modulo` de la
 * BD. "paquetes" (la pestaña "Paquetes", tanto en Vista Booking como el
 * selector inicial de la página pública) agrupa DOS módulos reales
 * (`bloqueo` + `dinamico`): las salidas dinámicas siempre vivieron DENTRO de
 * "Paquetes" (ver pruebas/dinamicoEnPaquetes.react.ts) — independiente de la
 * pestaña de nivel superior "Dinámicos" (`obtenerDinamicosDiferido`, otra
 * fuente por completo, `paquete_din*`, nunca `tarifario_resumen`).
 */
export type GrupoModuloDiferido = "paquetes" | "porcion_terrestre" | "servicios";

const MODULOS_POR_GRUPO: Record<GrupoModuloDiferido, ("bloqueo" | "dinamico" | "porcion_terrestre" | "servicios")[]> = {
  paquetes: ["bloqueo", "dinamico"],
  porcion_terrestre: ["porcion_terrestre"],
  servicios: ["servicios"],
};

export type ResultadoModuloDiferido =
  | { ok: true; datos: DatosResumenTarifario; textosCategoria: TextosCategoriaPorHotel }
  | { ok: false; error: string };

/**
 * Paquetes (bloqueo+dinamico) / Porción terrestre / Receptivos (módulo
 * `servicios`) — mismo `cargarResumenTarifario` de siempre, acotado al
 * grupo pedido. El filtro va EN LA CONSULTA a `tarifario_resumen`
 * (`soloModulos`, ver lib/tarifario/resumen.ts), así que también acota el
 * enriquecimiento auxiliar (fotos/info/condición/etc., derivado de los
 * `hotelId`/`paqueteId` de esas filas) — nunca toca lo ya cargado para otro
 * grupo. `textosCategoria` (#45/303, decorativo) se calcula acá, acotado a
 * los `hotelId` de ESTE grupo — TarifarioPublic.tsx lo fusiona con el de los
 * demás grupos y con el de Bernalo (que page.tsx sigue cargando eager, por
 * sus propios ids), el mismo criterio de fusión que el resto del
 * enriquecimiento. Un fallo acá es best-effort: nunca bloquea el módulo.
 */
export async function obtenerModuloTarifarioDiferido(grupo: GrupoModuloDiferido): Promise<ResultadoModuloDiferido> {
  const sb = await createClient();
  const admin = process.env.SUPABASE_SERVICE_ROLE_KEY ? createAdminClient() : null;
  const flujoId = generarFlujoId();
  const FLUJO = "tarifario_modulo_diferido";
  const _crono = iniciarCronometro();
  const res = await cargarResumenTarifario(sb, FLUJO, flujoId, admin, { soloModulos: MODULOS_POR_GRUPO[grupo] });
  registrarEtapa(FLUJO, flujoId, `modulo_${grupo}`, _crono(), res.ok ? "ok" : "error");
  if (!res.ok) return { ok: false, error: res.error };
  const hotelIds = Object.keys(res.datos.infoPorHotel).map(Number);
  const resTextos = await cargarTextosCategoria(hotelIds);
  if (resTextos.error) registrarErrorTecnico(FLUJO, flujoId, `modulo_${grupo}`, "error_textos_categoria_hotel", resTextos.error);
  return { ok: true, datos: res.datos, textosCategoria: resTextos.textos };
}

export type ResultadoProgramasDiferido = { ok: true; programas: ProgramaResumen[] } | { ok: false; error: string };

const MSG_ERROR_PROGRAMAS = "No fue posible cargar los programas en este momento. Intenta nuevamente en unos segundos.";

/** Pestaña "Programas" (nivel superior) — getProgramasResumen + el «Desde» de hoteles (#88), igual que la carga eager de antes. */
export async function obtenerProgramasDiferido(): Promise<ResultadoProgramasDiferido> {
  const sb = await createClient();
  const flujoId = generarFlujoId();
  const FLUJO = "tarifario_programas_diferido";
  const _crono = iniciarCronometro();
  let resumen: ResultadoProgramasResumen;
  try {
    resumen = await getProgramasResumen(sb, true);
  } catch (e) {
    registrarEtapa(FLUJO, flujoId, "programas_diferido", _crono(), "error");
    registrarErrorTecnico(FLUJO, flujoId, "programas_diferido", "excepcion_getProgramasResumen", e);
    return { ok: false, error: MSG_ERROR_PROGRAMAS };
  }
  if (resumen.error) {
    registrarEtapa(FLUJO, flujoId, "programas_diferido", _crono(), "error");
    registrarErrorTecnico(FLUJO, flujoId, "programas_diferido", "error_getProgramasResumen", resumen.error);
    return { ok: false, error: MSG_ERROR_PROGRAMAS };
  }
  // #88: «Desde» por hotel/vigencia — best-effort, un fallo deja ese «Desde» en «Consultar» (no bloquea, igual que en la carga eager de antes).
  const completo = await completarDesdeHoteles88(sb, resumen);
  registrarEtapa(FLUJO, flujoId, "programas_diferido", _crono(), "ok");
  return { ok: true, programas: completo.programas };
}

export type ResultadoDinamicosDiferido = { ok: true; dinamicos: DinamicoPublico[] } | { ok: false; error: string };

const MSG_ERROR_DINAMICOS = "No fue posible cargar las salidas dinámicas en este momento. Intenta nuevamente en unos segundos.";

/** Pestaña independiente "Dinámicos" (nivel superior) — mismo cargarDinamicosPublicados() de siempre (#82), ahora diferido. */
export async function obtenerDinamicosDiferido(): Promise<ResultadoDinamicosDiferido> {
  const flujoId = generarFlujoId();
  const FLUJO = "tarifario_dinamicos_diferido";
  const _crono = iniciarCronometro();
  try {
    const dinamicos = await cargarDinamicosPublicados();
    registrarEtapa(FLUJO, flujoId, "dinamicos_diferido", _crono(), "ok");
    return { ok: true, dinamicos };
  } catch (e) {
    registrarEtapa(FLUJO, flujoId, "dinamicos_diferido", _crono(), "error");
    registrarErrorTecnico(FLUJO, flujoId, "dinamicos_diferido", "excepcion_cargarDinamicosPublicados", e);
    return { ok: false, error: MSG_ERROR_DINAMICOS };
  }
}
