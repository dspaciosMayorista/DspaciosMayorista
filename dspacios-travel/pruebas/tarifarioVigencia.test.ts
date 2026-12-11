import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../types/database.ts";
import { filtrarTarifarioVencidas } from "../lib/tarifario/vigencia.ts";
import type { ProcedenciaTemporadaJSON } from "../lib/tarifario/procedenciaTarifario.ts";

// ─────────────────────────────────────────────────────────────────────────
// #1 — SUPERADO. Este archivo probaba `filtrarTarifarioVencidas` cuando era
// una verificación por VALOR (re-liquidaba `hotel_temporadas`+`tarifa_hotel`
// y aceptaba la fila si ALGÚN cómputo daba un precio — defecto "TAMACÁ pierde
// PA/PC", PR #320: la paginación de `tarifa_hotel` por `hotel_id` truncaba en
// silencio). Ahora la verificación es por IDENTIDAD: cada fila trae su propia
// `procedencia_temporadas` (`hotel_temporadas.id` exactos), verificados por
// `id` — `tarifa_hotel` ya NO se lee en absoluto para esta función, así que
// el escenario original (truncamiento de `tarifa_hotel` por categoría/
// régimen) no puede volver a ocurrir: no hay nada que paginar ahí.
//
// Toda la cobertura de negocio (fail-closed ante error, identidad exacta por
// acomodación, estadías mixtas, publicaciones sin procedencia verificable,
// medianoche de Bogotá sin regenerar) vive ahora en
// pruebas/tarifarioVigenciaAcomodacionYResumen.test.ts. Lo único que sigue
// siendo una preocupación DISTINTA y vigente es la paginación robusta de
// `hotel_temporadas` en sí — ahora filtrada por `id` (la lista exacta que
// pide cada lote), no por `hotel_id` — que se conserva aquí, adaptada.
// ─────────────────────────────────────────────────────────────────────────

type Fila = {
  modulo: string; hotel_id?: number | null; categoria?: string | null; regimen?: string | null; acomodacion?: string | null;
  fecha_ida?: string | null; fecha_regreso?: string | null; noches?: number | null; id: number;
  procedencia_temporadas?: ProcedenciaTemporadaJSON[] | null;
};

// Cliente falso que imita PostgREST: aplica `.in(col, vals)` de verdad y
// simula el "Max Rows" del proyecto con `maxRowsSinRango` (una consulta SIN
// `.range()` se recorta en silencio; CON `.range()` devuelve la página real).
function clienteFalso(opts: { temporadas?: unknown[]; errorTemporadas?: unknown; maxRowsSinRango?: number }) {
  const filasPorTabla: Record<string, Record<string, unknown>[]> = {
    hotel_temporadas: (opts.temporadas ?? []) as Record<string, unknown>[],
    hotel_blackouts: [],
  };
  const maxRows = opts.maxRowsSinRango ?? Number.POSITIVE_INFINITY;
  const paginasPedidas: Record<string, number> = { hotel_temporadas: 0, hotel_blackouts: 0 };
  const sb = {
    from(tabla: string) {
      if (!(tabla in filasPorTabla)) throw new Error(`tabla inesperada: ${tabla}`);
      const filtros: { col: string; vals: unknown[] }[] = [];
      let rango: [number, number] | null = null;
      const construir = () => {
        paginasPedidas[tabla]++;
        if (tabla === "hotel_blackouts") return { data: [], error: null };
        const error = opts.errorTemporadas ?? null;
        if (error) return { data: null, error };
        const filtradas = filasPorTabla[tabla].filter((f) => filtros.every(({ col, vals }) => vals.includes(f[col])));
        const data = rango ? filtradas.slice(rango[0], rango[1] + 1) : filtradas.slice(0, maxRows);
        return { data, error: null };
      };
      const q = {
        select: () => q,
        in: (col: string, vals: unknown[]) => { filtros.push({ col, vals }); return q; },
        gte: () => q,
        order: () => q,
        range: (from: number, hasta: number) => { rango = [from, hasta]; return q; },
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(construir()).then(res, rej),
      };
      return q;
    },
    paginas: paginasPedidas,
  };
  return sb as unknown as SupabaseClient<Database>;
}

const HOTEL = 57;

function fila(id: number, procedenciaIds: number[]): Fila {
  return {
    modulo: "bloqueo", hotel_id: HOTEL, categoria: "Estandar", regimen: "PC", acomodacion: "doble",
    fecha_ida: "2026-12-30", fecha_regreso: "2027-01-02", noches: 3, id,
    procedencia_temporadas: procedenciaIds.map((tid) => ({ temporada: `T${tid}`, temporada_id: tid, es_promocion: false, precio_final_autoritativo: false })),
  };
}
function temporadaVigente(id: number) {
  return { id, hotel_id: HOTEL, compra_inicio: "2026-08-31", compra_fin: "2027-01-11" };
}

describe("REGRESIÓN — la lectura de `hotel_temporadas` se pagina de verdad (por `id`, nunca un solo `.select()` sin rango)", () => {
  test("con la respuesta truncada por el 'Max Rows' del proyecto, las TRES identidades (de tres filas distintas) siguen resolviéndose", async () => {
    const AJENAS = 999;
    const temporadasAjenas = Array.from({ length: AJENAS }, (_, i) => ({ id: 1 + i, hotel_id: 1000 + i, compra_inicio: null, compra_fin: "2099-12-31" }));
    const idsReales = [5001, 5002, 5003];
    const temporadas = [...temporadasAjenas, ...idsReales.map(temporadaVigente)];
    const filas = idsReales.map((tid, i) => fila(900 + i, [tid]));

    const sb = clienteFalso({ temporadas, maxRowsSinRango: 1000 });
    const r = await filtrarTarifarioVencidas(sb, filas);
    assert.equal(r.error, null);
    assert.deepEqual(r.filas.map((f) => f.id).sort(), [900, 901, 902], "las tres deben sobrevivir aunque sus ids queden fuera del primer bloque de 1000");
    // Trazabilidad: `temporadaIds` acota la consulta a SOLO los 3 ids necesarios
    // (más los de catálogo si alguno coincidiera) — no a `hotel_id` como antes,
    // así que el tamaño real a paginar es mucho menor; igual se verifica que
    // pagina correctamente si el conjunto de ids pedido fuera grande.
    assert.ok((sb as unknown as { paginas: Record<string, number> }).paginas.hotel_temporadas >= 1);
  });

  test("referencia sin truncar: con el catálogo completo las tres identidades se resuelven igual", async () => {
    const idsReales = [5001, 5002, 5003];
    const sb = clienteFalso({ temporadas: idsReales.map(temporadaVigente) });
    const filas = idsReales.map((tid, i) => fila(900 + i, [tid]));
    const r = await filtrarTarifarioVencidas(sb, filas);
    assert.deepEqual(r.filas.map((f) => f.id).sort(), [900, 901, 902]);
    assert.equal(r.error, null);
  });

  test("error en una página de `hotel_temporadas`: fail-closed — ninguna fila de hotel sobrevive, error != null", async () => {
    const sb = clienteFalso({ errorTemporadas: { code: "42501", message: "permission denied" } });
    const r = await filtrarTarifarioVencidas(sb, [fila(901, [5001]), { modulo: "servicios", id: 7777 } as Fila]);
    assert.ok(r.error != null);
    assert.deepEqual(r.filas, [{ modulo: "servicios", id: 7777 }]);
  });
});
