import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { filtrarTarifarioVencidas, depurarPreciosResumen, type ResultadoVigencia } from "./vigencia.ts";
import type { ProcedenciaTemporadaJSON } from "./procedenciaTarifario.ts";
import { hoyISO } from "../calc/paquetes.ts";
import { empaquetadoVigente, hoyBogota } from "../reservar/origen.ts";
import { evaluarSalidaDinamica, COLUMNAS_VIGENCIA_SALIDA, type SalidaParaVigencia } from "../reservar/salidaDinamicaVigente.ts";
import { filtrarFilasPorOrigenAereo } from "../paquetes/destinosAereos67.ts";
import { finVigenciaInstante, menorInstante } from "../fechaNegocio.ts";

// Los 5 filtros "post-carga" que `cargarDatosTarifario()` (lib/tarifario/
// datos.ts) siempre aplicó DESPUÉS de traer las filas crudas, y que la carga
// en dos niveles (lib/tarifario/resumen.ts, app/tarifario/detalle-actions.ts)
// también debe aplicar — tanto al resumen (Tier 1) como al detalle bajo
// demanda (Tier 2) — para que ninguno de los dos publique una tarifa que el
// otro ya sabría inválida:
//   1. Vigencia de COMPRA por hotel+categoría+régimen (`filtrarTarifarioVencidas`).
//   2. Salidas de bloqueo/dinámico cuya fecha de ida YA PASÓ.
//   3. Empaquetados desactivados o fuera de vigencia de compra.
//   4. Salidas dinámicas (`salida_id`) desactivadas, fuera de su ventana de
//      compra, de un viaje pasado o eliminadas DESPUÉS de generar el tarifario
//      (#62) — la fila publicada en `tarifario_resultado` es una caché; la
//      regla vive en lib/reservar/salidaDinamicaVigente.ts, la misma que usan
//      generarTarifario() y computarReserva().
//   5. Vuelos de Bloqueo/Sistema cuyo destino de llegada ya no está entre los
//      destinos aéreos permitidos del paquete (#67): país o destino cambiado
//      después de generar el tarifario. Regla en lib/paquetes/destinosAereos67.ts.
// Factorizado UNA sola vez (antes vivía repetido dentro de
// `cargarDatosTarifario`); ahora lo comparten los 3 caminos que leen
// `tarifario_resultado`/`tarifario_resumen`, para que una futura regla nueva
// de vigencia no tenga que actualizarse en 3 lugares por separado.

type FilaFiltrable = {
  modulo: string;
  hotel_id?: number | null;
  categoria?: string | null;
  regimen?: string | null;
  // Acomodación EXACTA de la fila (toda fila real de `tarifario_resultado` la
  // trae) — permite que la vigencia se verifique sobre su propia columna en
  // vez de la de cualquier otra acomodación del mismo combo. Ausente = fila
  // de resumen (agrupada, ver `opts.resumen` abajo) o caller que no la conoce.
  acomodacion?: string | null;
  // #1 (identidad de vigencia): procedencia EXACTA de esta fila/acomodación
  // (`hotel_temporadas.id` que la generaron) — ausente/vacía/sin `temporada_id`
  // en algún elemento = no verificable, se oculta (lib/tarifario/vigencia.ts).
  procedencia_temporadas?: ProcedenciaTemporadaJSON[] | null;
  fecha_ida?: string | null;
  fecha_regreso?: string | null;
  noches?: number | null;
  desde_entrada?: string | null;
  desde_entrada_doble?: string | null;
  empaquetado_id?: number | null;
  salida_id?: number | null;
  paquete_id?: number | null;
  bloqueo_id?: number | null;
  // Resumen (Tier 1, `tarifario_resumen`): precios agrupados por acomodación +
  // el "desde" ya resuelto. Solo se leen/recalculan cuando `opts.resumen` es
  // `true` (`depurarPreciosResumen`) — el resto de callers (filas por
  // acomodación de Tier 2 / dashboard / exploración) nunca los traen.
  precio_sencilla?: number | null; precio_doble?: number | null; precio_triple?: number | null; precio_multiple?: number | null;
  precio_nino?: number | null; precio_nino2?: number | null; precio_infante?: number | null;
  desde_adulto?: number | null; desde_general?: number | null;
  /** Cuarta ronda — "vencimiento efectivo" DE ESTA FILA (ver la nota de `FilaConVigencia` en vigencia.ts). */
  vigente_hasta?: number | null;
};

export type ResultadoFiltrosPostCarga<T> = {
  filas: T[];
  errorVigencia: unknown;
  errorEmpaquetado: unknown;
  /**
   * Error TÉCNICO al verificar la vigencia de las salidas dinámicas (consulta
   * fallida, o sin cliente de servicio habiendo filas con `salida_id`). Se
   * expone aparte de `errorEmpaquetado`/`errorVigencia` para que cada
   * llamador lo trate como error técnico — nunca como "sin disponibilidad".
   * Las filas con `salida_id` ya vienen ocultas (fallo cerrado).
   */
  errorSalida: unknown;
  /**
   * Error TÉCNICO al verificar el destino aéreo de los vuelos de Bloqueo (#67):
   * consulta fallida o sin cliente de servicio. Aparte de los demás errores para
   * que cada llamador lo trate como error técnico y no como "sin disponibilidad".
   * Una fuente cuyo destino ya no está permitido NO es un error: la fila se
   * oculta sin más. Las filas de Bloqueo con fuente ya vienen ocultas (fallo cerrado).
   */
  errorOrigenAereo: unknown;
  /**
   * "Vencimiento efectivo" combinado de LAS TRES fuentes de vigencia con
   * fecha límite conocida (hotel_temporadas vía `filtrarTarifarioVencidas`/
   * `depurarPreciosResumen`, empaquetados y salidas dinámicas) — el MENOR
   * instante (ms epoch) entre todas, contando SOLO las que sostienen una
   * fila que sobrevivió hasta el final de `filas`. `null` = ninguna de las
   * fuentes presentes tiene una fecha límite conocida (reutilizar en caché
   * queda acotado solo por el TTL plano, nunca por esto). El caller lo usa
   * EXCLUSIVAMENTE para decidir cuánto tiempo puede reutilizar la respuesta
   * sin volver a verificar — nunca para decidir qué filas mostrar.
   */
  vigenteHasta: number | null;
};

export async function aplicarFiltrosPostCarga<T extends FilaFiltrable>(
  admin: SupabaseClient<Database> | null,
  filasIniciales: T[],
  // `resumen: true` — caller de Tier 1 (`lib/tarifario/resumen.ts`): las filas
  // son de `tarifario_resumen` (agrupan hasta 7 acomodaciones por combo) y se
  // depuran COLUMNA por COLUMNA (`depurarPreciosResumen`), no fila por fila.
  // Default (Tier 2 / dashboard / exploración): filas con una acomodación
  // exacta cada una → `filtrarTarifarioVencidas`.
  opts?: { resumen?: boolean }
): Promise<ResultadoFiltrosPostCarga<T>> {
  let filas = filasIniciales;
  let resVigencia: ResultadoVigencia<T> | null = null;
  // "Vencimiento efectivo" (ronda de reutilización en caché): el MENOR
  // instante entre las tres fuentes de vigencia con fecha límite conocida,
  // contando SOLO la de filas que de verdad sobreviven hasta el final de
  // esta función — ver la nota de `ResultadoFiltrosPostCarga`.
  let vigenteHasta: number | null = null;

  if (admin) {
    resVigencia = opts?.resumen ? await depurarPreciosResumen(admin, filas) : await filtrarTarifarioVencidas(admin, filas);
    filas = resVigencia.filas;
    vigenteHasta = resVigencia.vigenteHasta;
  }

  const hoyTarifa = hoyISO();
  filas = filas.filter((f) => (f.modulo !== "bloqueo" && f.modulo !== "dinamico") || !f.fecha_ida || f.fecha_ida >= hoyTarifa);

  const empaquetadoIds = [...new Set(
    filas.filter((f) => f.empaquetado_id != null).map((f) => f.empaquetado_id as number)
  )];
  let errorEmpaquetado: unknown = null;
  if (empaquetadoIds.length) {
    if (!admin) {
      filas = filas.filter((f) => f.empaquetado_id == null);
    } else {
      const { data: emps, error: empsError } = await admin
        .from("empaquetados")
        .select("id, activo, compra_inicio, compra_fin")
        .in("id", empaquetadoIds);
      errorEmpaquetado = empsError;
      const hoyEmp = hoyBogota(new Date());
      const vigentes = empsError
        ? new Set<number>()
        : new Set(
            (emps ?? [])
              .filter((e) => e.activo && empaquetadoVigente(e.compra_inicio, e.compra_fin, hoyEmp))
              .map((e) => e.id)
          );
      filas = filas.filter((f) => f.empaquetado_id == null || vigentes.has(f.empaquetado_id));
      // Tope de cada empaquetado VIGENTE que todavía sostiene alguna fila
      // (si la fila no sobrevivió, su `compra_fin` no acota nada que se
      // vaya a mostrar) — se combina TANTO en el agregado del módulo como,
      // ronda 4, en el `vigente_hasta` de CADA fila que ese empaquetado
      // sostiene ("retira de inmediato esa oferta", nunca el módulo entero).
      const vigenteHastaPorEmpaquetado = new Map<number, number | null>();
      for (const e of emps ?? []) {
        if (!vigentes.has(e.id)) continue;
        vigenteHastaPorEmpaquetado.set(e.id, finVigenciaInstante(e.compra_fin ?? null));
      }
      filas = filas.map((f) => {
        if (f.empaquetado_id == null) return f;
        const instante = vigenteHastaPorEmpaquetado.get(f.empaquetado_id) ?? null;
        vigenteHasta = menorInstante(vigenteHasta, instante);
        return { ...f, vigente_hasta: menorInstante(f.vigente_hasta ?? null, instante) };
      });
    }
  }

  // Salidas dinámicas (#62). FALLA CERRADA: sin cliente de servicio o con
  // error de consulta se ocultan TODAS las filas con `salida_id` y se reporta
  // `errorSalida`; las filas sin `salida_id` no se tocan.
  const salidaIds = [...new Set(
    filas.filter((f) => f.salida_id != null).map((f) => f.salida_id as number)
  )];
  let errorSalida: unknown = null;
  if (salidaIds.length) {
    if (!admin) {
      errorSalida = new Error("Sin cliente de servicio: no se puede verificar la vigencia de las salidas dinámicas.");
      filas = filas.filter((f) => f.salida_id == null);
    } else {
      // ⚠️ lib/reservar/salidaDinamicaVigente.ts es de otro frente en curso
      // (#62/#63) y queda intencionalmente INTACTO (ver pruebas/
      // salidaVinculada63Wiring.test.ts, huella de archivo) — este archivo
      // solo IMPORTA sus funciones/constantes YA exportadas, nunca le agrega
      // ni le cambia una. Quinta ronda ("deriva elegibilidad y vencimiento
      // de la misma lectura y reutiliza la regla existente de vigencia de
      // salida"): una SOLA consulta (antes eran dos — `salidasDinamicasVigentes()`
      // para elegibilidad y una segunda, propia de este archivo, solo para
      // `compra_fin`/`fecha_ida`) con las mismas columnas que ya exporta el
      // archivo protegido (`COLUMNAS_VIGENCIA_SALIDA`), evaluada con su MISMA
      // regla pura (`evaluarSalidaDinamica`) para decidir, de cada fila leída,
      // tanto si sigue vigente como hasta cuándo.
      const { data: salidas, error: errorLectura } = await admin
        .from("salidas_dinamicas")
        .select(COLUMNAS_VIGENCIA_SALIDA)
        .in("id", salidaIds);
      if (errorLectura) {
        errorSalida = errorLectura;
        filas = filas.filter((f) => f.salida_id == null);
      } else {
        const hoy = hoyBogota(new Date());
        const vigentes = new Set<number>();
        const vigenteHastaPorSalida = new Map<number, number | null>();
        for (const s of (salidas ?? []) as SalidaParaVigencia[]) {
          if (s.id == null || !evaluarSalidaDinamica(s, hoy).ok) continue;
          vigentes.add(s.id);
          vigenteHastaPorSalida.set(s.id, menorInstante(finVigenciaInstante(s.compra_fin ?? null), finVigenciaInstante(s.fecha_ida ?? null)));
        }
        filas = filas.filter((f) => f.salida_id == null || vigentes.has(f.salida_id));
        filas = filas.map((f) => {
          if (f.salida_id == null) return f;
          const instante = vigenteHastaPorSalida.get(f.salida_id) ?? null;
          vigenteHasta = menorInstante(vigenteHasta, instante);
          return { ...f, vigente_hasta: menorInstante(f.vigente_hasta ?? null, instante) };
        });
      }
    }
  }

  // Destino aéreo de la fuente de cada fila de Bloqueo (#67). FALLA CERRADA.
  const rOrigen = await filtrarFilasPorOrigenAereo(admin, filas);
  filas = rOrigen.filas;

  return { filas, errorVigencia: resVigencia?.error ?? null, errorEmpaquetado, errorSalida, errorOrigenAereo: rOrigen.errorOrigenAereo, vigenteHasta };
}
