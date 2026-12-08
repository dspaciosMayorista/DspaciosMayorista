import { test, describe, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../types/database.ts";
import { filtrarTarifarioVencidas, depurarPreciosResumen } from "../lib/tarifario/vigencia.ts";
import { hoyISO } from "../lib/calc/paquetes.ts";
import { sumarDiasISO } from "../lib/tarifario/cierresHotel.ts";
import { finVigenciaInstante } from "../lib/fechaNegocio.ts";
import type { ProcedenciaTemporadaJSON } from "../lib/tarifario/procedenciaTarifario.ts";

// Reloj controlado para el caso de "vencimiento efectivo por acomodación"
// que fija dos `compra_fin` literales ("2026-12-04"/"2026-12-10") — mismo
// criterio y motivo que pruebas/filtrosPostCarga.test.ts (ver su nota).
const AHORA_CONTROLADA = new Date("2026-12-01T12:00:00-05:00");
afterEach(() => { mock.timers.reset(); });

// ─────────────────────────────────────────────────────────────────────────
// #1 — Corrección del hotfix anterior: la verificación de vigencia era por
// VALOR (re-liquidaba y aceptaba la fila si ALGÚN cómputo daba un precio,
// viniera o no de la misma vigencia que lo generó). Eso permitía "rescatar"
// una fila con una vigencia ALTERNATIVA — mismo importe o distinto — aunque
// la fuente ORIGINAL ya hubiera vencido. Ahora la verificación es por
// IDENTIDAD: cada fila trae en `procedencia_temporadas` el/los
// `hotel_temporadas.id` EXACTOS que la generaron (identificador estable, ver
// lib/tarifario/procedenciaTarifario.ts); se verifica que CADA uno siga
// existiendo y con vigencia de compra — una alternativa, exista o no, nunca
// participa. Publicaciones SIN esta procedencia (anteriores a esta ronda, o
// con algún elemento sin `temporada_id`) no son resolubles de forma
// inequívoca: se ocultan igual.
// ─────────────────────────────────────────────────────────────────────────

type Fila = {
  modulo: string; hotel_id?: number | null; categoria?: string | null; regimen?: string | null;
  acomodacion?: string | null; fecha_ida?: string | null; fecha_regreso?: string | null; noches?: number | null; id: number;
  procedencia_temporadas?: ProcedenciaTemporadaJSON[] | null; desde_entrada?: string | null;
};
type FilaResumen = Fila & {
  precio_sencilla?: number | null; precio_doble?: number | null; precio_triple?: number | null; precio_multiple?: number | null;
  precio_nino?: number | null; precio_nino2?: number | null; precio_infante?: number | null;
  desde_adulto?: number | null; desde_general?: number | null; moneda?: string | null; desde_entrada_doble?: string | null;
};

// Cliente falso: imita PostgREST para `hotel_temporadas` (filtrada por `id`,
// nunca por `hotel_id` — la identidad ya acota exactamente qué ids hacen
// falta), `tarifario_resultado_publicable` (filtrada por `hotel_id`, para la
// lectura de combos de `depurarPreciosResumen`) y `tarifario_resultado`
// (filtrada por `id`, solo para leer `generacion` — la vista la excluye a
// propósito). `hotel_blackouts` vacía por defecto: la mayoría de estas
// pruebas son de vigencia de COMPRA por identidad, no de cierres.
// `resultadoBase`: si NO se pasa explícito, se AUTO-DERIVA de `combos` (una
// fila base por cada combo, `generacion: null` — la fila BASE real existe,
// publicación monolítica) — en producción la fila base de la vista SIEMPRE
// existe salvo que se haya borrado entre lecturas; los tests de identidad
// FANTASMA (#1, ronda de "distingue generacion=null de un id borrado")
// pasan `resultadoBase` explícito (p. ej. omitiendo a propósito el id de la
// fila que se "borró") para simular justo esa excepción.
function clienteFalso(opts: { temporadas?: unknown[]; combos?: unknown[]; blackouts?: unknown[]; resultadoBase?: unknown[]; errorTemporadas?: unknown; errorCombos?: unknown; errorResultadoBase?: unknown }) {
  const combosFalsos = (opts.combos ?? []) as Record<string, unknown>[];
  const resultadoBaseFalso = (opts.resultadoBase ?? combosFalsos.map((c) => ({ id: c.id, generacion: null }))) as Record<string, unknown>[];
  const filasPorTabla: Record<string, Record<string, unknown>[]> = {
    hotel_temporadas: (opts.temporadas ?? []) as Record<string, unknown>[],
    tarifario_resultado_publicable: combosFalsos,
    tarifario_resultado: resultadoBaseFalso,
    hotel_blackouts: (opts.blackouts ?? []) as Record<string, unknown>[],
  };
  const erroresPorTabla: Record<string, unknown> = {
    hotel_temporadas: opts.errorTemporadas ?? null,
    tarifario_resultado_publicable: opts.errorCombos ?? null,
    tarifario_resultado: opts.errorResultadoBase ?? null,
    hotel_blackouts: null,
  };
  const sb = {
    from(tabla: string) {
      if (!(tabla in filasPorTabla)) throw new Error(`tabla inesperada: ${tabla}`);
      const filtros: { col: string; vals: unknown[] }[] = [];
      let rango: [number, number] | null = null;
      const construir = () => {
        const error = erroresPorTabla[tabla];
        if (error) return { data: null, error };
        const filtradas = filasPorTabla[tabla].filter((f) => filtros.every(({ col, vals }) => vals.includes(f[col])));
        const data = rango ? filtradas.slice(rango[0], rango[1] + 1) : filtradas;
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
  };
  return sb as unknown as SupabaseClient<Database>;
}

const HOTEL = 77;
const HOTEL_CONTROL = 88;
const CAT = "Standard";
const REG = "PC";
const FECHA_IDA = "2030-01-10";
const FECHA_REGRESO = "2030-01-13";
const NOCHES = 3;

/** `hotel_temporadas` mínima para la identidad: solo lo que lee `leerInsumosVigencia`. */
function temporada(id: number, hotelId: number, vigente: boolean) {
  return { id, hotel_id: hotelId, compra_inicio: null, compra_fin: vigente ? "2099-12-31" : "2020-06-30" };
}
function procedencia(...ids: number[]): ProcedenciaTemporadaJSON[] {
  return ids.map((id) => ({ temporada: `T${id}`, temporada_id: id, es_promocion: false, precio_final_autoritativo: false }));
}
// Cuarta ronda ("retira de inmediato esa oferta o acomodación") — toda fila
// SOBREVIVIENTE sale con su propio `vigente_hasta` (ver vigencia.ts). El
// helper `temporada(id, hotelId, vigente:true)` de arriba fija siempre
// `compra_fin: "2099-12-31"` — así que cualquier control de "la fila se
// conserva" cuyas vigencias SON todas ese valor fijo espera exactamente
// este instante (el MENOR cuando hay varias, pero al compartir el mismo
// `compra_fin` el mínimo es trivial).
const VIGENTE_HASTA_LEJANO = finVigenciaInstante("2099-12-31");
/** `f` con su `vigente_hasta` esperado — azúcar para los controles de abajo (nunca cambia nada más de la fila). */
function conVigencia<F extends object>(f: F, instante: number | null): F & { vigente_hasta: number | null } {
  return { ...f, vigente_hasta: instante };
}

function fila(modulo: string, overrides: Partial<Fila> & { id: number }): Fila {
  return {
    modulo, hotel_id: HOTEL, categoria: CAT, regimen: REG, acomodacion: "doble",
    fecha_ida: FECHA_IDA, fecha_regreso: FECHA_REGRESO, noches: NOCHES, ...overrides,
  };
}
/** `hotel_blackouts` mínimo para un cierre total que cubra `fecha`. */
function cierreQueCubre(fecha: string) {
  return { hotel_id: HOTEL, fecha_inicio: fecha, fecha_fin: fecha, total: true, acomodaciones: null, categorias: null };
}

// ─── #1: dos publicaciones en la MISMA ventana — la estadía anterior (testigo
// "abierta") vs. la nueva (testigo "cerrada", dentro de un `hotel_blackouts`).
// El precio nuevo debe ocultarse tanto en el resumen (`depurarPreciosResumen`,
// que ahora comprueba el cierre sobre el `desde_entrada` FRESCO de la fila
// real, nunca el `desde_entrada_doble` viejo del resumen) como en «Ver
// opciones» (`filtrarTarifarioVencidas`, que siempre lee la fila fresca).
describe("porción terrestre — #1: republicación en la MISMA ventana cuyo nuevo testigo cae en un cierre — oculto en resumen Y en «Ver opciones»", () => {
  const PROCEDENCIA_VIGENTE = procedencia(4001);

  test("«Ver opciones» (filtrarTarifarioVencidas): la fila nueva, con testigo cerrado, se oculta", async () => {
    const sb = clienteFalso({
      temporadas: [temporada(4001, HOTEL, true)],
      blackouts: [cierreQueCubre("2030-01-12")],
    });
    // La fila que YA llegó (la "nueva" publicación): su testigo (desde_entrada) cayó en el cierre.
    const f = fila("porcion_terrestre", { id: 1, procedencia_temporadas: PROCEDENCIA_VIGENTE, desde_entrada: "2030-01-12" });
    const r = await filtrarTarifarioVencidas(sb, [f]);
    assert.deepEqual(r.filas, [], "el testigo de la publicación nueva cae en un cierre total — se oculta, aunque la identidad siga vigente");
  });

  test("control «Ver opciones»: la publicación ANTERIOR (testigo abierto) no se habría ocultado", async () => {
    const sb = clienteFalso({
      temporadas: [temporada(4001, HOTEL, true)],
      blackouts: [cierreQueCubre("2030-01-12")],
    });
    const fAnterior = fila("porcion_terrestre", { id: 1, procedencia_temporadas: PROCEDENCIA_VIGENTE, desde_entrada: "2030-01-05" });
    const r = await filtrarTarifarioVencidas(sb, [fAnterior]);
    assert.deepEqual(r.filas, [conVigencia(fAnterior, VIGENTE_HASTA_LEJANO)], "la publicación anterior, con testigo fuera del cierre, se mostraba normal");
  });

  test("resumen (depurarPreciosResumen): la fila nueva se oculta usando el desde_entrada FRESCO de tarifario_resultado_publicable, nunca el viejo del resumen", async () => {
    const sb = clienteFalso({
      temporadas: [temporada(4001, HOTEL, true)],
      blackouts: [cierreQueCubre("2030-01-12")],
      // La fila REAL (fresca) ya es la republicación: su testigo cambió a la noche cerrada.
      combos: [{
        modulo: "porcion_terrestre", paquete_id: null, bloqueo_id: null, empaquetado_id: null, salida_id: null,
        hotel_id: HOTEL, categoria: CAT, regimen: REG, fecha_ida: FECHA_IDA, fecha_regreso: FECHA_REGRESO, noches: NOCHES,
        acomodacion: "doble", procedencia_temporadas: PROCEDENCIA_VIGENTE, precio_pvp: 150000, precio_pvp_menor2: null, moneda: "COP",
        desde_entrada: "2030-01-12",
      }],
    });
    // El resumen (leído ANTES, en su propia consulta separada) todavía trae el testigo VIEJO
    // ("2030-01-05", abierto) en `desde_entrada_doble` — si `depurarPreciosResumen` lo usara
    // para el chequeo de cierre, publicaría un precio cuyo testigo real ya está cerrado.
    const f = filaResumen(HOTEL, {
      id: 1, modulo: "porcion_terrestre", precio_doble: 150000, desde_adulto: 150000, desde_general: 150000,
      desde_entrada_doble: "2030-01-05",
    } as Partial<FilaResumen> & { id: number; desde_entrada_doble: string });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.deepEqual(r.filas, [], "el cierre debe evaluarse sobre el testigo FRESCO (2030-01-12, cerrado) de la fila real — nunca sobre el testigo viejo del resumen (2030-01-05, abierto)");
  });

  test("control resumen: sin republicar (mismo testigo abierto en ambas lecturas) — la fila se conserva", async () => {
    const sb = clienteFalso({
      temporadas: [temporada(4001, HOTEL, true)],
      blackouts: [cierreQueCubre("2030-01-12")],
      combos: [{
        modulo: "porcion_terrestre", paquete_id: null, bloqueo_id: null, empaquetado_id: null, salida_id: null,
        hotel_id: HOTEL, categoria: CAT, regimen: REG, fecha_ida: FECHA_IDA, fecha_regreso: FECHA_REGRESO, noches: NOCHES,
        acomodacion: "doble", procedencia_temporadas: PROCEDENCIA_VIGENTE, precio_pvp: 150000, precio_pvp_menor2: null, moneda: "COP",
        desde_entrada: "2030-01-05",
      }],
    });
    const f = filaResumen(HOTEL, {
      id: 1, modulo: "porcion_terrestre", precio_doble: 150000, desde_adulto: 150000, desde_general: 150000,
      desde_entrada_doble: "2030-01-05",
    } as Partial<FilaResumen> & { id: number; desde_entrada_doble: string });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.equal(r.filas.length, 1);
    assert.equal(r.filas[0].precio_doble, 150000);
  });
});

// #1 (identidad de vigencia) — `desde_entrada_doble` es el TESTIGO que
// acompaña el precio de doble en la tarjeta pública («desde $X, entrada el
// …») — debe salir de la MISMA fila fresca que el precio, nunca quedar
// desacoplado de él tras una republicación.
describe("porción terrestre — #1: desde_entrada_doble sigue al precio de doble (nunca queda desacoplado tras republicar)", () => {
  test("republicación: doble pasa a $95.000 con entrada el 15 de enero — la tarjeta muestra el PAR nuevo, nunca el precio nuevo con la entrada vieja", async () => {
    const sb = clienteFalso({
      temporadas: [temporada(4101, HOTEL, true)],
      combos: [{
        modulo: "porcion_terrestre", paquete_id: null, bloqueo_id: null, empaquetado_id: null, salida_id: null,
        hotel_id: HOTEL, categoria: CAT, regimen: REG, fecha_ida: FECHA_IDA, fecha_regreso: FECHA_REGRESO, noches: NOCHES,
        acomodacion: "doble", procedencia_temporadas: procedencia(4101), precio_pvp: 95000, precio_pvp_menor2: null, moneda: "COP",
        desde_entrada: "2030-01-15",
      }],
    });
    // El resumen (leído ANTES) todavía trae el precio Y la entrada VIEJOS — ninguno de los dos debe sobrevivir sueltos.
    const f = filaResumen(HOTEL, {
      id: 1, modulo: "porcion_terrestre", precio_doble: 120000, desde_adulto: 120000, desde_general: 120000,
      desde_entrada_doble: "2030-01-05",
    });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.equal(r.filas.length, 1);
    assert.equal(r.filas[0].precio_doble, 95000, "la tarjeta muestra el precio verificado de la republicación");
    assert.equal(r.filas[0].desde_entrada_doble, "2030-01-15", "…emparejado con SU PROPIA entrada, nunca la vieja (2030-01-05)");
  });

  test("la doble desaparece (fuente vencida): su testigo (desde_entrada_doble) se limpia con ella, no queda una entrada sin precio", async () => {
    const sb = clienteFalso({
      temporadas: [temporada(4102, HOTEL, false), temporada(4199, HOTEL, true)], // la de doble vencida; la de sencilla, vigente
      combos: [
        {
          modulo: "porcion_terrestre", paquete_id: null, bloqueo_id: null, empaquetado_id: null, salida_id: null,
          hotel_id: HOTEL, categoria: CAT, regimen: REG, fecha_ida: FECHA_IDA, fecha_regreso: FECHA_REGRESO, noches: NOCHES,
          acomodacion: "doble", procedencia_temporadas: procedencia(4102), precio_pvp: 95000, precio_pvp_menor2: null, moneda: "COP",
          desde_entrada: "2030-01-15",
        },
        {
          modulo: "porcion_terrestre", paquete_id: null, bloqueo_id: null, empaquetado_id: null, salida_id: null,
          hotel_id: HOTEL, categoria: CAT, regimen: REG, fecha_ida: FECHA_IDA, fecha_regreso: FECHA_REGRESO, noches: NOCHES,
          acomodacion: "sencilla", procedencia_temporadas: procedencia(4199), precio_pvp: 90000, precio_pvp_menor2: null, moneda: "COP",
          desde_entrada: "2030-01-05",
        },
      ],
    });
    const f = filaResumen(HOTEL, {
      id: 1, modulo: "porcion_terrestre", precio_doble: 120000, precio_sencilla: 90000, desde_adulto: 90000, desde_general: 90000,
      desde_entrada_doble: "2030-01-05",
    });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.equal(r.filas.length, 1, "sencilla no depende de esta vigencia, la fila sobrevive");
    assert.equal(r.filas[0].precio_doble, null);
    assert.equal(r.filas[0].desde_entrada_doble, null, "sin precio de doble, su testigo no debe quedar colgado apuntando a una fecha que ya no respalda nada");
  });

  test("la fila fresca de doble no trae su propio testigo (desde_entrada null): se limpia igual, nunca se conserva el viejo del resumen", async () => {
    const sb = clienteFalso({
      temporadas: [temporada(4103, HOTEL, true)],
      combos: [{
        modulo: "porcion_terrestre", paquete_id: null, bloqueo_id: null, empaquetado_id: null, salida_id: null,
        hotel_id: HOTEL, categoria: CAT, regimen: REG, fecha_ida: FECHA_IDA, fecha_regreso: FECHA_REGRESO, noches: NOCHES,
        acomodacion: "doble", procedencia_temporadas: procedencia(4103), precio_pvp: 95000, precio_pvp_menor2: null, moneda: "COP",
        desde_entrada: null,
      }],
    });
    const f = filaResumen(HOTEL, {
      id: 1, modulo: "porcion_terrestre", precio_doble: 120000, desde_adulto: 120000, desde_general: 120000,
      desde_entrada_doble: "2030-01-05",
    });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.equal(r.filas.length, 1);
    assert.equal(r.filas[0].precio_doble, 95000);
    assert.equal(r.filas[0].desde_entrada_doble, null, "la fila fresca no trae testigo propio — nunca se queda con el viejo (2030-01-05)");
  });

  test("control: sin republicar (mismo precio y misma entrada en ambas lecturas) — el par se conserva igual que siempre", async () => {
    const sb = clienteFalso({
      temporadas: [temporada(4104, HOTEL, true)],
      combos: [{
        modulo: "porcion_terrestre", paquete_id: null, bloqueo_id: null, empaquetado_id: null, salida_id: null,
        hotel_id: HOTEL, categoria: CAT, regimen: REG, fecha_ida: FECHA_IDA, fecha_regreso: FECHA_REGRESO, noches: NOCHES,
        acomodacion: "doble", procedencia_temporadas: procedencia(4104), precio_pvp: 120000, precio_pvp_menor2: null, moneda: "COP",
        desde_entrada: "2030-01-05",
      }],
    });
    const f = filaResumen(HOTEL, {
      id: 1, modulo: "porcion_terrestre", precio_doble: 120000, desde_adulto: 120000, desde_general: 120000,
      desde_entrada_doble: "2030-01-05",
    });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.equal(r.filas.length, 1);
    assert.equal(r.filas[0].precio_doble, 120000);
    assert.equal(r.filas[0].desde_entrada_doble, "2030-01-05");
  });
});

// ─── bloqueo / dinámico / porción terrestre — alternativa de igual Y de distinto importe ───
for (const modulo of ["bloqueo", "dinamico", "porcion_terrestre"] as const) {
  describe(`filtrarTarifarioVencidas() — ${modulo}: una vigencia alternativa NUNCA rescata la fila (igual o distinto importe)`, () => {
    test("alternativa de IGUAL fecha e IGUAL importe: la fila original igual desaparece al vencer, sin regenerar", async () => {
      // La alternativa (102) está vigente y cubre la MISMA fecha — si el
      // hotfix anterior (por valor) siguiera activo, "rescataría" la fila
      // calculando el MISMO importe que la original. La identidad guardada
      // en la fila (101, la original) es la única que cuenta.
      const sb = clienteFalso({ temporadas: [temporada(101, HOTEL, false), temporada(102, HOTEL, true)] });
      const f = fila(modulo, { id: 1, procedencia_temporadas: procedencia(101) });
      const r = await filtrarTarifarioVencidas(sb, [f]);
      assert.equal(r.error, null);
      assert.deepEqual(r.filas, [], "la fuente ORIGINAL (101) venció — una alternativa de igual importe no la rescata");
    });

    test("alternativa de fecha distinta y DISTINTO importe: la fila original igual desaparece", async () => {
      const sb = clienteFalso({ temporadas: [temporada(201, HOTEL, false), temporada(202, HOTEL, true)] });
      const f = fila(modulo, { id: 1, procedencia_temporadas: procedencia(201) });
      const r = await filtrarTarifarioVencidas(sb, [f]);
      assert.deepEqual(r.filas, [], "tampoco rescata una alternativa de distinto importe: la identidad original (201) es la que se verifica");
    });
  });
}

describe("filtrarTarifarioVencidas() — estadía MIXTA (varias vigencias): basta que UNA fuente venza", () => {
  test("bloqueo de 2 noches con 2 identidades (noche 1 vigente, noche 2 vencida): la fila se oculta aunque la otra fuente siga viva", async () => {
    const sb = clienteFalso({ temporadas: [temporada(301, HOTEL, true), temporada(302, HOTEL, false)] });
    const f = fila("bloqueo", { id: 1, noches: 2, procedencia_temporadas: procedencia(301, 302) });
    const r = await filtrarTarifarioVencidas(sb, [f]);
    assert.deepEqual(r.filas, [], "con UNA sola de las dos fuentes vencida, la estadía completa no es verificable");
  });

  test("control: las DOS identidades siguen vigentes — la fila se conserva", async () => {
    const sb = clienteFalso({ temporadas: [temporada(301, HOTEL, true), temporada(302, HOTEL, true)] });
    const f = fila("bloqueo", { id: 1, noches: 2, procedencia_temporadas: procedencia(301, 302) });
    const r = await filtrarTarifarioVencidas(sb, [f]);
    assert.deepEqual(r.filas, [conVigencia(f, VIGENTE_HASTA_LEJANO)]);
  });
});

describe("filtrarTarifarioVencidas() — #1: una PROMOCIÓN derivada (reglas) que sigue vigente NO rescata su precio si la BASE que leyó en vivo venció", () => {
  // `generarTarifario` ahora persiste, por cada noche de una promoción con
  // reglas, la identidad de LA BASE que aportó `base.neto` además de la de la
  // promoción (ver lib/calc/paquetes.ts, `baseGanadora`) — la procedencia de
  // esta fila ya refleja esa realidad: [promoción (102), base (101)].
  test("promoción vigente (102) + base VENCIDA (101): la fila desaparece — la promoción por sí sola no es suficiente", async () => {
    const sb = clienteFalso({ temporadas: [temporada(101, HOTEL, false), temporada(102, HOTEL, true)] });
    const f = fila("bloqueo", { id: 1, procedencia_temporadas: procedencia(102, 101) });
    const r = await filtrarTarifarioVencidas(sb, [f]);
    assert.equal(r.error, null);
    assert.deepEqual(r.filas, [], "la base (101) que generó el precio en vivo venció — la promoción (102) vigente no la rescata");
  });

  test("otra base DISTINTA del mismo hotel sigue vigente: tampoco rescata — la identidad exacta es la 101, no 'cualquier base vigente'", async () => {
    const sb = clienteFalso({ temporadas: [temporada(101, HOTEL, false), temporada(102, HOTEL, true), temporada(103, HOTEL, true)] });
    const f = fila("bloqueo", { id: 1, procedencia_temporadas: procedencia(102, 101) });
    const r = await filtrarTarifarioVencidas(sb, [f]);
    assert.deepEqual(r.filas, [], "existir OTRA base (103) vigente en el mismo hotel es irrelevante: la fila depende exactamente de 101");
  });

  test("control: con la base (101) también vigente, la fila se conserva", async () => {
    const sb = clienteFalso({ temporadas: [temporada(101, HOTEL, true), temporada(102, HOTEL, true)] });
    const f = fila("bloqueo", { id: 1, procedencia_temporadas: procedencia(102, 101) });
    const r = await filtrarTarifarioVencidas(sb, [f]);
    assert.deepEqual(r.filas, [conVigencia(f, VIGENTE_HASTA_LEJANO)]);
  });
});

describe("filtrarTarifarioVencidas() — #1: estadía con DOS vigencias del MISMO NOMBRE (ids distintos) aportando noches distintas — vence cualquiera, la fila desaparece y la tarjeta se rechaza", () => {
  // `deduplicarProcedencia` (lib/calc/paquetes.ts) ya no colapsa por nombre —
  // esta fila trae AMBOS ids (501, 502) aunque las dos vigencias se llamen
  // "ALTA" en la base de datos.
  const procedenciaMismoNombre = (...ids: number[]): ProcedenciaTemporadaJSON[] =>
    ids.map((id) => ({ temporada: "ALTA", temporada_id: id, es_promocion: false, precio_final_autoritativo: false }));

  test("vence la PRIMERA vigencia (501) de las dos 'ALTA': la fila desaparece aunque la segunda (502) siga vigente", async () => {
    const sb = clienteFalso({ temporadas: [temporada(501, HOTEL, false), temporada(502, HOTEL, true)] });
    const f = fila("bloqueo", { id: 1, noches: 2, procedencia_temporadas: procedenciaMismoNombre(501, 502) });
    const r = await filtrarTarifarioVencidas(sb, [f]);
    assert.deepEqual(r.filas, [], "501 venció — el mismo nombre que 502 no la rescata, cada id se verifica por separado");
  });

  test("vence la SEGUNDA vigencia (502): la fila desaparece igual, sin importar el orden", async () => {
    const sb = clienteFalso({ temporadas: [temporada(501, HOTEL, true), temporada(502, HOTEL, false)] });
    const f = fila("bloqueo", { id: 1, noches: 2, procedencia_temporadas: procedenciaMismoNombre(501, 502) });
    const r = await filtrarTarifarioVencidas(sb, [f]);
    assert.deepEqual(r.filas, [], "502 venció — basta con que UNA de las dos identidades (aunque compartan nombre) no esté vigente");
  });

  test("control: las DOS vigencias 'ALTA' (501 y 502) siguen vigentes — la fila se conserva", async () => {
    const sb = clienteFalso({ temporadas: [temporada(501, HOTEL, true), temporada(502, HOTEL, true)] });
    const f = fila("bloqueo", { id: 1, noches: 2, procedencia_temporadas: procedenciaMismoNombre(501, 502) });
    const r = await filtrarTarifarioVencidas(sb, [f]);
    assert.deepEqual(r.filas, [conVigencia(f, VIGENTE_HASTA_LEJANO)]);
  });
});

describe("filtrarTarifarioVencidas() — el hotel conserva OTRA fila publicada con su propia vigencia activa", () => {
  test("fila A (su fuente venció) se oculta; fila B del MISMO hotel, con su propia identidad vigente, sigue mostrándose", async () => {
    const sb = clienteFalso({ temporadas: [temporada(401, HOTEL, false), temporada(402, HOTEL, true)] });
    const filas = [
      fila("bloqueo", { id: 1, acomodacion: "sencilla", procedencia_temporadas: procedencia(401) }),
      fila("bloqueo", { id: 2, acomodacion: "doble", procedencia_temporadas: procedencia(402) }),
    ];
    const r = await filtrarTarifarioVencidas(sb, filas);
    assert.deepEqual(r.filas.map((f) => f.id), [2], "la fila B no se contamina por la expiración de la fila A — cada una verifica SU PROPIA identidad");
  });

  test("control: una oferta vigente de un hotel totalmente distinto no se ve afectada por nada del lote", async () => {
    const sb = clienteFalso({ temporadas: [temporada(401, HOTEL, false), temporada(501, HOTEL_CONTROL, true)] });
    const filas = [
      fila("bloqueo", { id: 1, procedencia_temporadas: procedencia(401) }),
      fila("bloqueo", { id: 2, hotel_id: HOTEL_CONTROL, procedencia_temporadas: procedencia(501) }),
    ];
    const r = await filtrarTarifarioVencidas(sb, filas);
    assert.deepEqual(r.filas.map((f) => f.id), [2]);
  });
});

describe("filtrarTarifarioVencidas() — publicaciones SIN procedencia verificable (anteriores a esta ronda)", () => {
  test("sin procedencia_temporadas (ausente): no resoluble, se oculta", async () => {
    const sb = clienteFalso({ temporadas: [temporada(601, HOTEL, true)] });
    const r = await filtrarTarifarioVencidas(sb, [fila("bloqueo", { id: 1 })]);
    assert.deepEqual(r.filas, []);
  });
  test("procedencia_temporadas vacía ([]): tampoco resoluble", async () => {
    const sb = clienteFalso({});
    const r = await filtrarTarifarioVencidas(sb, [fila("bloqueo", { id: 1, procedencia_temporadas: [] })]);
    assert.deepEqual(r.filas, []);
  });
  test("un elemento sin temporada_id (dato parcial/legado): toda la fila queda sin resolver, se oculta", async () => {
    const sb = clienteFalso({ temporadas: [temporada(701, HOTEL, true)] });
    const procedenciaParcial: ProcedenciaTemporadaJSON[] = [
      { temporada: "T701", temporada_id: 701, es_promocion: false, precio_final_autoritativo: false },
      { temporada: "LEGADO", temporada_id: null as unknown as number, es_promocion: false, precio_final_autoritativo: false },
    ];
    const r = await filtrarTarifarioVencidas(sb, [fila("bloqueo", { id: 1, procedencia_temporadas: procedenciaParcial })]);
    assert.deepEqual(r.filas, [], "un solo elemento sin id ya hace la procedencia completa no verificable");
  });
  test("control: con procedencia completa y vigente, la fila sí se conserva", async () => {
    const sb = clienteFalso({ temporadas: [temporada(801, HOTEL, true)] });
    const f = fila("bloqueo", { id: 1, procedencia_temporadas: procedencia(801) });
    const r = await filtrarTarifarioVencidas(sb, [f]);
    assert.deepEqual(r.filas, [conVigencia(f, VIGENTE_HASTA_LEJANO)]);
  });
});

describe("filtrarTarifarioVencidas() — identidad por id, pertenencia de hotel y errores", () => {
  test("el id existe pero pertenece a OTRO hotel: no cuenta como la misma vigencia", async () => {
    const sb = clienteFalso({ temporadas: [temporada(901, HOTEL_CONTROL, true)] }); // id 901 vive en el hotel de control, no en HOTEL
    const r = await filtrarTarifarioVencidas(sb, [fila("bloqueo", { id: 1, procedencia_temporadas: procedencia(901) })]);
    assert.deepEqual(r.filas, [], "el id 901 existe, pero no es una vigencia de ESTE hotel");
  });
  test("el id ya no existe (temporada eliminada): la fila se oculta", async () => {
    const sb = clienteFalso({ temporadas: [] });
    const r = await filtrarTarifarioVencidas(sb, [fila("bloqueo", { id: 1, procedencia_temporadas: procedencia(999) })]);
    assert.deepEqual(r.filas, []);
  });
  test("error técnico leyendo hotel_temporadas: fail-closed explícito, error != null, servicios no se tocan", async () => {
    const sb = clienteFalso({ errorTemporadas: { code: "42501" } });
    const r = await filtrarTarifarioVencidas(sb, [fila("bloqueo", { id: 1, procedencia_temporadas: procedencia(1) }), { modulo: "servicios", id: 99 } as Fila]);
    assert.ok(r.error != null);
    assert.deepEqual(r.filas, [{ modulo: "servicios", id: 99 }]);
  });
  test("sin filas de hotel en el lote: no consulta nada", async () => {
    const sb = clienteFalso({});
    const filas = [{ modulo: "servicios", id: 1 } as Fila];
    const r = await filtrarTarifarioVencidas(sb, filas);
    assert.equal(r.error, null);
    assert.deepEqual(r.filas, filas);
  });
});

describe("Cruzar medianoche SIN regenerar: la vigencia de compra se evalúa contra 'hoy' real en cada llamada", () => {
  test("compra que vence HOY todavía es identidad vigente; una que venció AYER ya no — sin ningún caché entre llamadas", async () => {
    const hoy = hoyISO();
    const ayer = sumarDiasISO(hoy, -1);
    const f = fila("bloqueo", { id: 1, procedencia_temporadas: procedencia(1001) });

    const sbVigente = clienteFalso({ temporadas: [{ id: 1001, hotel_id: HOTEL, compra_inicio: null, compra_fin: hoy }] });
    assert.deepEqual((await filtrarTarifarioVencidas(sbVigente, [f])).filas, [conVigencia(f, finVigenciaInstante(hoy))], "compra_fin=hoy todavía es comprable hoy");

    const sbVencida = clienteFalso({ temporadas: [{ id: 1001, hotel_id: HOTEL, compra_inicio: null, compra_fin: ayer }] });
    assert.deepEqual((await filtrarTarifarioVencidas(sbVencida, [f])).filas, [], "compra_fin=ayer ya no es comprable hoy — sin regenerar, solo con el paso del tiempo (medianoche de Bogotá)");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// `depurarPreciosResumen` — Tier 1 (`tarifario_resumen`): una fila agrupa
// hasta 7 acomodaciones (precio_sencilla..precio_infante). Lee aparte, desde
// `tarifario_resultado_publicable` (acotado a los hoteles del lote), la
// procedencia REAL de cada acomodación para verificarla por identidad — igual
// criterio que `filtrarTarifarioVencidas`, columna por columna.
// ─────────────────────────────────────────────────────────────────────────

function filaResumen(hotelId: number, overrides: Partial<FilaResumen> & { id: number }): FilaResumen {
  return { modulo: "bloqueo", hotel_id: hotelId, categoria: CAT, regimen: REG, fecha_ida: FECHA_IDA, fecha_regreso: FECHA_REGRESO, noches: NOCHES, ...overrides };
}
/** Fila real de `tarifario_resultado_publicable` que respalda UNA columna del resumen — misma
 * clave de combo. `precioPvp`/`moneda` = el importe/moneda de ESTA MISMA fila (ver #1 más abajo:
 * `depurarPreciosResumen` los publica juntos, nunca lo que trajo la lectura separada de
 * `tarifario_resumen`). `precioPvpMenor2` solo importa para `acomodacion: "infante"`. */
// Id ÚNICO por defecto para cada combo — real en producción (siempre hay un
// `id` de `tarifario_resultado`), necesario para que `clienteFalso` pueda
// AUTO-DERIVAR su fila base correspondiente (ver abajo) sin que dos combos
// de la misma prueba colisionen en la misma clave.
let comboIdAuto = 500000;
function comboReal(
  hotelId: number, acomodacion: string, procedenciaTemporadas: ProcedenciaTemporadaJSON[] | null,
  precioPvp: number | null = null,
  extra: { precioPvpMenor2?: number | null; moneda?: string | null; createdAt?: string; id?: number } = {}
) {
  return {
    id: extra.id ?? ++comboIdAuto, modulo: "bloqueo", paquete_id: null, bloqueo_id: null, empaquetado_id: null, salida_id: null,
    hotel_id: hotelId, categoria: CAT, regimen: REG, fecha_ida: FECHA_IDA, fecha_regreso: FECHA_REGRESO, noches: NOCHES,
    acomodacion, procedencia_temporadas: procedenciaTemporadas, precio_pvp: precioPvp,
    precio_pvp_menor2: extra.precioPvpMenor2 ?? null, moneda: extra.moneda ?? "COP",
    // #1 (identidad de vigencia): `created_at` es el RESPALDO de identidad de
    // publicación cuando no hay `generacion` resoluble (ver la nota de
    // cabecera en vigencia.ts) — por defecto todas las filas comparten una,
    // simulando UNA publicación monolítica.
    created_at: extra.createdAt ?? "2030-01-01T00:00:00Z",
  };
}
/** Fila de la tabla BASE `tarifario_resultado` — solo lo que `leerGeneracionesPorId` lee (`id`, `generacion`). Necesita el MISMO `id` que el `comboReal` correspondiente. */
function resultadoBase(id: number, generacion: number | null) {
  return { id, generacion };
}

describe("depurarPreciosResumen() — anula por COLUMNA (identidad), recalcula desde_adulto/desde_general con lo que sobrevive", () => {
  test("sencilla (fuente vencida) se anula; doble (fuente propia vigente) sobrevive — una alternativa de igual importe no rescata la sencilla", async () => {
    const sb = clienteFalso({
      temporadas: [temporada(1101, HOTEL, false), temporada(1102, HOTEL, true)],
      combos: [comboReal(HOTEL, "sencilla", procedencia(1101), 130000), comboReal(HOTEL, "doble", procedencia(1102), 120000)],
    });
    const f = filaResumen(HOTEL, { id: 1, precio_sencilla: 130000, precio_doble: 120000, desde_adulto: 120000, desde_general: 120000 });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.equal(r.error, null);
    assert.equal(r.filas.length, 1);
    assert.equal(r.filas[0].precio_sencilla, null, "sencilla: su fuente venció — se anula sin importar que doble (otra identidad) siga viva");
    assert.equal(r.filas[0].precio_doble, 120000);
    assert.equal(r.filas[0].desde_adulto, 120000, "'desde' recalculado solo con lo verificado");
    assert.equal(r.filas[0].desde_general, 120000);
  });

  test("ninguna acomodación del combo sobrevive por identidad: la fila se omite del resumen por completo", async () => {
    const sb = clienteFalso({
      temporadas: [temporada(1201, HOTEL, false)],
      combos: [comboReal(HOTEL, "sencilla", procedencia(1201), 130000), comboReal(HOTEL, "doble", procedencia(1201), 120000)],
    });
    const f = filaResumen(HOTEL, { id: 1, precio_sencilla: 130000, precio_doble: 120000, desde_adulto: 120000, desde_general: 120000 });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.deepEqual(r.filas, []);
  });

  test("dinámico con la fuente de hotel vencida: se omite del resumen; el hotel de control con su propia fuente vigente sigue mostrándose", async () => {
    const sb = clienteFalso({
      temporadas: [temporada(1301, HOTEL, false), temporada(1401, HOTEL_CONTROL, true)],
      combos: [
        comboReal(HOTEL, "sencilla", procedencia(1301), 130000),
        { ...comboReal(HOTEL_CONTROL, "sencilla", procedencia(1401), 150000), modulo: "dinamico" },
      ],
    });
    const filas = [
      { ...filaResumen(HOTEL, { id: 1, precio_sencilla: 130000, desde_adulto: 130000, desde_general: 130000 }), modulo: "dinamico" },
      { ...filaResumen(HOTEL_CONTROL, { id: 2, precio_sencilla: 150000, desde_adulto: 150000, desde_general: 150000 }), modulo: "dinamico" },
    ];
    const r = await depurarPreciosResumen(sb, filas);
    assert.deepEqual(r.filas.map((f) => f.hotel_id), [HOTEL_CONTROL]);
  });

  test("sin procedencia verificable (publicación anterior a esta ronda): la columna se anula igual que una vencida", async () => {
    const sb = clienteFalso({
      temporadas: [],
      combos: [comboReal(HOTEL, "doble", null, 120000)],
    });
    const f = filaResumen(HOTEL, { id: 1, precio_doble: 120000, desde_adulto: 120000, desde_general: 120000 });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.deepEqual(r.filas, [], "sin identidad que verificar, no hay nada que sobreviva");
  });

  test("error de lectura (combos de tarifario_resultado_publicable): fail-closed — filas de hotel excluidas, error != null", async () => {
    const sb = clienteFalso({ errorCombos: { code: "500" } });
    const f = filaResumen(HOTEL, { id: 1, precio_sencilla: 100000, desde_adulto: 100000, desde_general: 100000 });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.ok(r.error != null);
    assert.deepEqual(r.filas, []);
  });

  test("error de lectura (hotel_temporadas, tras resolver combos): mismo fail-closed", async () => {
    const sb = clienteFalso({
      errorTemporadas: { code: "500" },
      combos: [comboReal(HOTEL, "doble", procedencia(1), 120000)],
    });
    const f = filaResumen(HOTEL, { id: 1, precio_doble: 120000, desde_adulto: 120000, desde_general: 120000 });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.ok(r.error != null);
    assert.deepEqual(r.filas, []);
  });

  // Quinta ronda ("conserva el vencimiento por acomodación en las filas
  // agrupadas"): Doble y Triple del MISMO combo, cada uno sostenido por su
  // PROPIA vigencia con `compra_fin` distinto — `vigentePorAcom` debe traer
  // el tope de CADA columna por separado (nunca el mínimo compartido), y el
  // agregado de fila (`vigente_hasta`, que sigue existiendo para caché/TTL)
  // debe ser el MENOR de los dos — el mismo dato que usará el cliente para
  // retirar primero Doble y, más tarde, Triple, sin tocar el otro mientras
  // tanto.
  test("quinta ronda — Doble y Triple vencen en instantes DISTINTOS: vigentePorAcom trae cada tope por separado; vigente_hasta (agregado) es el MENOR", async () => {
    mock.timers.enable({ apis: ["Date"], now: AHORA_CONTROLADA });
    const tDoble = { id: 2101, hotel_id: HOTEL, compra_inicio: null, compra_fin: "2026-12-04" };
    const tTriple = { id: 2102, hotel_id: HOTEL, compra_inicio: null, compra_fin: "2026-12-10" };
    const sb = clienteFalso({
      temporadas: [tDoble, tTriple],
      combos: [
        comboReal(HOTEL, "doble", procedencia(2101), 800000),
        comboReal(HOTEL, "triple", procedencia(2102), 900000),
      ],
    });
    const f = filaResumen(HOTEL, { id: 1, precio_doble: 800000, precio_triple: 900000, desde_adulto: 800000, desde_general: 800000 });
    const r = await depurarPreciosResumen(sb, [f]);
    assert.equal(r.error, null);
    assert.equal(r.filas.length, 1);
    const out = r.filas[0] as unknown as { vigente_hasta?: number | null; vigentePorAcom?: Record<string, number | null> };
    assert.equal(out.vigentePorAcom?.doble, finVigenciaInstante("2026-12-04"));
    assert.equal(out.vigentePorAcom?.triple, finVigenciaInstante("2026-12-10"));
    assert.equal(out.vigente_hasta, finVigenciaInstante("2026-12-04"), "el agregado de la fila es el MENOR de las dos acomodaciones");
  });

  test("sin filas de hotel en el lote: pasa tal cual, sin consultar nada", async () => {
    const sb = clienteFalso({});
    const filas: FilaResumen[] = [{ modulo: "servicios", id: 1, precio_sencilla: null }];
    const r = await depurarPreciosResumen(sb, filas);
    assert.equal(r.error, null);
    assert.deepEqual(r.filas, filas);
  });

  // #1 (identidad de vigencia) — FILA BASE FANTASMA vs. generacion=null REAL:
  // `leerGeneracionesPorId` devuelve un `Map` que distingue, por diseño, DOS
  // casos que nunca deben tratarse igual — la fila base EXISTE con
  // `generacion` NULL (publicación monolítica real: `created_at` SÍ es su
  // identidad) de la fila base que YA NO EXISTE (se borró entre la lectura
  // de la vista y esta — republicación MONOLÍTICA, que sí borra antes de
  // insertar). Un simple `?? null` colapsaría ambos casos en el mismo valor
  // y "rescataría" un precio cuya fila real ya no existe con el `created_at`
  // viejo del snapshot — exactamente el defecto que esta ronda cierra.
  describe("fila BASE fantasma (borrada entre lecturas) vs. generacion=null real: nunca se confunden", () => {
    test("republicación MONOLÍTICA que borra la fila entre las dos lecturas: su precio desaparece, aunque la vigencia referenciada siga vigente", async () => {
      const sb = clienteFalso({
        temporadas: [temporada(5001, HOTEL, true)], // la vigencia en sí SIGUE vigente — el defecto no es de vigencia, es de identidad de la fila
        combos: [comboReal(HOTEL, "doble", procedencia(5001), 120000, { id: 8001 })],
        resultadoBase: [], // la fila base (id 8001) ya NO existe en tarifario_resultado: se borró entre esta lectura y la de la vista
      });
      const f = filaResumen(HOTEL, { id: 1, precio_doble: 120000, desde_adulto: 120000, desde_general: 120000 });
      const r = await depurarPreciosResumen(sb, [f]);
      assert.deepEqual(r.filas, [], "la fila base se borró entre lecturas — nunca cae al respaldo de created_at, su precio no puede sobrevivir");
    });

    test("control: la fila base SIGUE existiendo con generacion=null (publicación monolítica real) — el precio se conserva", async () => {
      const sb = clienteFalso({
        temporadas: [temporada(5002, HOTEL, true)],
        combos: [comboReal(HOTEL, "doble", procedencia(5002), 120000, { id: 8002 })],
        resultadoBase: [resultadoBase(8002, null)], // la fila base EXISTE; generacion es NULL de verdad (nunca se publicó por lotes)
      });
      const f = filaResumen(HOTEL, { id: 1, precio_doble: 120000, desde_adulto: 120000, desde_general: 120000 });
      const r = await depurarPreciosResumen(sb, [f]);
      assert.equal(r.filas.length, 1, "generacion=null real (fila base presente) sí debe caer al respaldo created_at, y aquí coincide — el precio sobrevive");
      assert.equal(r.filas[0].precio_doble, 120000);
    });
  });

  // #1 (identidad de vigencia) — defecto de REPUBLICACIÓN ENTRE LECTURAS:
  // `tarifario_resumen` (el precio que arma `f` abajo) se lee ANTES de llamar
  // a `depurarPreciosResumen`; esta función lee aparte, DESPUÉS,
  // `tarifario_resultado_publicable` para la procedencia. Si el paquete se
  // regenera justo en ese intervalo (misma estadía/combo, precio distinto:
  // $120.000 → $95.000), el precio viejo del resumen NUNCA debe validarse con
  // la procedencia nueva — eso sería "rescatar" un importe con una identidad
  // que nunca lo generó, el mismo defecto de origen de esta ronda.
  describe("republicación entre lecturas: mismos datos de estadía, precio $120.000 → $95.000", () => {
    test("la fila nunca muestra $120.000 verificado con la procedencia nueva — o enseña $95.000 (ya verificado) o desaparece", async () => {
      const sb = clienteFalso({
        // La procedencia NUEVA (2002) ya está vigente al momento de esta segunda lectura.
        temporadas: [temporada(2002, HOTEL, true)],
        // tarifario_resultado_publicable, leído AHORA: ya es la fila republicada ($95.000, procedencia 2002).
        combos: [comboReal(HOTEL, "doble", procedencia(2002), 95000)],
      });
      // tarifario_resumen, leído ANTES: todavía el precio viejo ($120.000, de una procedencia que esta función ni conoce).
      const f = filaResumen(HOTEL, { id: 1, precio_doble: 120000, desde_adulto: 120000, desde_general: 120000 });
      const r = await depurarPreciosResumen(sb, [f]);
      assert.equal(r.error, null);
      assert.ok(
        r.filas.length === 0 || r.filas[0].precio_doble === 95000,
        "nunca debe sobrevivir con 120000: o se omite la fila hasta recargar, o se publica el precio ya verificado (95000)"
      );
      if (r.filas.length) {
        assert.notEqual(r.filas[0].precio_doble, 120000, "el precio viejo del resumen jamás debe quedar validado por la procedencia nueva");
        assert.equal(r.filas[0].desde_adulto, 95000, "'desde' recalculado también con el precio verificado, nunca con el viejo");
      }
    });

    test("control: sin republicar (mismo precio, misma procedencia en ambas lecturas) — se conserva igual que siempre", async () => {
      const sb = clienteFalso({
        temporadas: [temporada(2003, HOTEL, true)],
        combos: [comboReal(HOTEL, "doble", procedencia(2003), 120000)],
      });
      const f = filaResumen(HOTEL, { id: 1, precio_doble: 120000, desde_adulto: 120000, desde_general: 120000 });
      const r = await depurarPreciosResumen(sb, [f]);
      assert.equal(r.filas.length, 1);
      assert.equal(r.filas[0].precio_doble, 120000);
    });

    // #1 (identidad de vigencia) — PUBLICACIÓN MEZCLADA: una fila de resumen
    // pivotea varias acomodaciones; si entre las dos lecturas una republicación
    // alcanzó a cambiar SOLO una columna (ej. doble sigue en la publicación
    // vieja, triple ya es de la nueva, en otra moneda), la fila terminaría
    // armada con pedazos de DOS publicaciones distintas — nunca debe mostrarse
    // así. Cada fila debe corresponder a UNA sola publicación (misma moneda
    // en todas sus columnas sobrevivientes) u omitirse hasta recargar.
    test("doble $120.000 COP (publicación vieja) + triple USD 95 (republicación ya en otra moneda): la fila se omite entera, nunca mezclada", async () => {
      const sb = clienteFalso({
        temporadas: [temporada(2201, HOTEL, true), temporada(2202, HOTEL, true)],
        combos: [
          comboReal(HOTEL, "doble", procedencia(2201), 120000, { moneda: "COP" }),
          comboReal(HOTEL, "triple", procedencia(2202), 95, { moneda: "USD" }),
        ],
      });
      const f = filaResumen(HOTEL, {
        id: 1, precio_doble: 120000, precio_triple: 95, desde_adulto: 95, desde_general: 95, moneda: "COP",
      });
      const r = await depurarPreciosResumen(sb, [f]);
      assert.deepEqual(r.filas, [], "doble y triple sobreviven cada una por su cuenta, pero con monedas distintas — la fila no corresponde a UNA publicación, se omite entera hasta recargar");
    });

    test("control: doble y triple de la MISMA publicación (misma moneda) — ambas sobreviven, la fila se conserva con esa moneda", async () => {
      const sb = clienteFalso({
        temporadas: [temporada(2203, HOTEL, true), temporada(2204, HOTEL, true)],
        combos: [
          comboReal(HOTEL, "doble", procedencia(2203), 120000, { moneda: "COP" }),
          comboReal(HOTEL, "triple", procedencia(2204), 160000, { moneda: "COP" }),
        ],
      });
      const f = filaResumen(HOTEL, {
        id: 1, precio_doble: 120000, precio_triple: 160000, desde_adulto: 120000, desde_general: 120000, moneda: "COP",
      });
      const r = await depurarPreciosResumen(sb, [f]);
      assert.equal(r.filas.length, 1);
      assert.equal(r.filas[0].precio_doble, 120000);
      assert.equal(r.filas[0].precio_triple, 160000);
      assert.equal(r.filas[0].moneda, "COP");
    });

    // #1 (identidad de vigencia) — REPUBLICACIÓN ENTRE PÁGINAS, MISMA MONEDA,
    // SIN publicación por lotes (`generacion` queda NULL en la fila — el
    // camino MONOLÍTICO): `leerProcedenciaPorCombo` pagina
    // (`ejecutarConsultaPaginada`, peticiones HTTP separadas) — si el paquete
    // se regenera justo entre dos páginas, la moneda puede no cambiar
    // (COP → COP) y por eso NUNCA delata la mezcla; sin `generacion`
    // resoluble, el respaldo es `created_at` (idéntico para TODAS las filas
    // de una publicación monolítica — ver la nota de cabecera) y distingue
    // igual la generación vieja de la nueva. Ver el describe siguiente para
    // el camino POR LOTES, donde `generacion` (no `created_at`) es la
    // identidad correcta.
    describe("republicación ENTRE PÁGINAS, misma moneda (COP), SIN lotes (generacion NULL, respaldo created_at): doble/triple $120.000/$160.000 → $95.000/$125.000", () => {
      const PUB_VIEJA = "2030-01-01T00:00:00Z";
      const PUB_NUEVA = "2030-01-01T00:05:00Z"; // la republicación que alcanzó a escribirse entre dos páginas de la misma lectura

      test("doble de la publicación VIEJA ($120.000) + triple de la NUEVA ($125.000): la fila se omite entera, nunca mezclada", async () => {
        const sb = clienteFalso({
          temporadas: [temporada(2301, HOTEL, true), temporada(2302, HOTEL, true)],
          combos: [
            comboReal(HOTEL, "doble", procedencia(2301), 120000, { moneda: "COP", createdAt: PUB_VIEJA }),
            comboReal(HOTEL, "triple", procedencia(2302), 125000, { moneda: "COP", createdAt: PUB_NUEVA }),
          ],
        });
        const f = filaResumen(HOTEL, {
          id: 1, precio_doble: 120000, precio_triple: 160000, desde_adulto: 120000, desde_general: 120000, moneda: "COP",
        });
        const r = await depurarPreciosResumen(sb, [f]);
        assert.deepEqual(r.filas, [], "COP en ambas no delata nada — doble (publicación vieja) y triple (publicación nueva) nunca deben mostrarse juntas; se omite la fila hasta recargar");
      });

      test("control: doble Y triple de la publicación VIEJA ($120.000/$160.000) — el par sobrevive intacto", async () => {
        const sb = clienteFalso({
          temporadas: [temporada(2303, HOTEL, true), temporada(2304, HOTEL, true)],
          combos: [
            comboReal(HOTEL, "doble", procedencia(2303), 120000, { moneda: "COP", createdAt: PUB_VIEJA }),
            comboReal(HOTEL, "triple", procedencia(2304), 160000, { moneda: "COP", createdAt: PUB_VIEJA }),
          ],
        });
        const f = filaResumen(HOTEL, {
          id: 1, precio_doble: 120000, precio_triple: 160000, desde_adulto: 120000, desde_general: 120000, moneda: "COP",
        });
        const r = await depurarPreciosResumen(sb, [f]);
        assert.equal(r.filas.length, 1);
        assert.equal(r.filas[0].precio_doble, 120000);
        assert.equal(r.filas[0].precio_triple, 160000);
      });

      test("control: doble Y triple de la publicación NUEVA ($95.000/$125.000) — el par sobrevive intacto, nunca mezclado con el viejo", async () => {
        const sb = clienteFalso({
          temporadas: [temporada(2305, HOTEL, true), temporada(2306, HOTEL, true)],
          combos: [
            comboReal(HOTEL, "doble", procedencia(2305), 95000, { moneda: "COP", createdAt: PUB_NUEVA }),
            comboReal(HOTEL, "triple", procedencia(2306), 125000, { moneda: "COP", createdAt: PUB_NUEVA }),
          ],
        });
        const f = filaResumen(HOTEL, {
          id: 1, precio_doble: 120000, precio_triple: 160000, desde_adulto: 120000, desde_general: 120000, moneda: "COP",
        });
        const r = await depurarPreciosResumen(sb, [f]);
        assert.equal(r.filas.length, 1);
        assert.equal(r.filas[0].precio_doble, 95000);
        assert.equal(r.filas[0].precio_triple, 125000);
      });
    });

    // #1 (identidad de vigencia) — PUBLICACIÓN POR LOTES (migración 260,
    // `armado_paquetes.tarifario_por_generacion = true`): cada lote es su
    // PROPIA transacción (su propio `insert`), así que dos lotes de la MISMA
    // generación pueden terminar con `created_at` DISTINTO — usar
    // `created_at` ahí daría un falso positivo de "mezcla" entre dos filas
    // que en realidad sí pertenecen a la misma publicación activa. La
    // identidad real es `generacion` (leída por `id` exacto de la tabla
    // base `tarifario_resultado` — la vista la excluye a propósito, ver
    // `leerGeneracionesPorId`).
    describe("publicación POR LOTES: misma generación, created_at DISTINTO por lote — ambas acomodaciones deben aparecer", () => {
      test("doble (lote 1, created_at T1) + triple (lote 2, created_at T2), AMBAS generación 10: el par se conserva completo", async () => {
        const sb = clienteFalso({
          temporadas: [temporada(2401, HOTEL, true), temporada(2402, HOTEL, true)],
          combos: [
            comboReal(HOTEL, "doble", procedencia(2401), 120000, { moneda: "COP", createdAt: "2030-01-01T00:00:00Z", id: 9001 }),
            comboReal(HOTEL, "triple", procedencia(2402), 160000, { moneda: "COP", createdAt: "2030-01-01T00:05:00Z", id: 9002 }),
          ],
          // Misma generación (10) para ambas filas — el lote de triple se escribió 5 minutos después, en su propia transacción.
          resultadoBase: [resultadoBase(9001, 10), resultadoBase(9002, 10)],
        });
        const f = filaResumen(HOTEL, {
          id: 1, precio_doble: 120000, precio_triple: 160000, desde_adulto: 120000, desde_general: 120000, moneda: "COP",
        });
        const r = await depurarPreciosResumen(sb, [f]);
        assert.equal(r.filas.length, 1, "misma generación real: created_at distinto por lote NUNCA debe tratarse como mezcla de publicaciones");
        assert.equal(r.filas[0].precio_doble, 120000);
        assert.equal(r.filas[0].precio_triple, 160000);
      });

      test("inversa: doble generación 10 + triple generación 11 (DISTINTAS, aunque ambas en COP): la fila se omite entera, nunca mezclada", async () => {
        const sb = clienteFalso({
          temporadas: [temporada(2403, HOTEL, true), temporada(2404, HOTEL, true)],
          combos: [
            comboReal(HOTEL, "doble", procedencia(2403), 120000, { moneda: "COP", createdAt: "2030-01-01T00:00:00Z", id: 9003 }),
            comboReal(HOTEL, "triple", procedencia(2404), 160000, { moneda: "COP", createdAt: "2030-01-01T00:00:00Z", id: 9004 }),
          ],
          // Mismo created_at (esto es justo lo que created_at NO puede delatar) pero generaciones REALES distintas.
          resultadoBase: [resultadoBase(9003, 10), resultadoBase(9004, 11)],
        });
        const f = filaResumen(HOTEL, {
          id: 1, precio_doble: 120000, precio_triple: 160000, desde_adulto: 120000, desde_general: 120000, moneda: "COP",
        });
        const r = await depurarPreciosResumen(sb, [f]);
        assert.deepEqual(r.filas, [], "generaciones reales distintas (10 vs 11) — ni el mismo created_at ni la misma moneda deben rescatar el par; se omite hasta recargar");
      });
    });

    // #1 (identidad de vigencia) — la republicación también puede cambiar la
    // MONEDA (ej. el hotel pasó de publicarse en COP a USD). Mostrar el
    // importe nuevo con la moneda vieja (o viceversa) es tan incorrecto como
    // mostrar el importe viejo: moneda e importe deben salir de la MISMA fila.
    test("republicación de $120.000 COP a USD 95: nunca USD 95 con moneda COP, ni $120.000 con moneda USD — o USD 95 correcto, o desaparece", async () => {
      const sb = clienteFalso({
        temporadas: [temporada(2102, HOTEL, true)],
        combos: [comboReal(HOTEL, "doble", procedencia(2102), 95, { moneda: "USD" })],
      });
      const f = filaResumen(HOTEL, { id: 1, precio_doble: 120000, desde_adulto: 120000, desde_general: 120000, moneda: "COP" });
      const r = await depurarPreciosResumen(sb, [f]);
      assert.equal(r.error, null);
      if (r.filas.length) {
        assert.equal(r.filas[0].precio_doble, 95, "nunca 120000 (el importe viejo) con la procedencia nueva");
        assert.equal(r.filas[0].moneda, "USD", "la moneda debe venir de la MISMA fila que el importe — nunca COP (la vieja) con el importe nuevo");
      }
    });
  });

  // #1 (identidad de vigencia) — INFANTE: el importe REALMENTE aplicable es
  // `precio_pvp_menor2` cuando existe (0 es un valor VÁLIDO — "gratis" — por
  // eso `??`, nunca `||`) y `precio_pvp` como respaldo (variante de adulto
  // del hotel) — mismo criterio que la vista `tarifario_resumen` (migración
  // 302: `coalesce(precio_pvp_menor2, precio_pvp)`).
  describe("infante: importe aplicable = precio_pvp_menor2 (si existe) con respaldo en precio_pvp", () => {
    test("con precio_pvp_menor2 ($130.500): se publica ESE importe, no el de adulto ($1.230.000)", async () => {
      const sb = clienteFalso({
        temporadas: [temporada(2201, HOTEL, true)],
        combos: [comboReal(HOTEL, "infante", procedencia(2201), 1230000, { precioPvpMenor2: 130500 })],
      });
      const f = filaResumen(HOTEL, { id: 1, precio_infante: 1230000 });
      const r = await depurarPreciosResumen(sb, [f]);
      assert.equal(r.filas.length, 1);
      assert.equal(r.filas[0].precio_infante, 130500, "con menor2 publicado, es el importe aplicable — nunca el de adulto");
    });

    test("SIN precio_pvp_menor2 (null): respaldo en precio_pvp ($1.230.000)", async () => {
      const sb = clienteFalso({
        temporadas: [temporada(2202, HOTEL, true)],
        combos: [comboReal(HOTEL, "infante", procedencia(2202), 1230000)],
      });
      const f = filaResumen(HOTEL, { id: 1, precio_infante: 1230000 });
      const r = await depurarPreciosResumen(sb, [f]);
      assert.equal(r.filas.length, 1);
      assert.equal(r.filas[0].precio_infante, 1230000, "sin menor2, el respaldo es precio_pvp");
    });

    test("precio_pvp_menor2 en $0 (gratis): sobrevive y publica 0 — nunca cae al respaldo por confundir 0 con 'ausente'", async () => {
      const sb = clienteFalso({
        temporadas: [temporada(2203, HOTEL, true)],
        combos: [comboReal(HOTEL, "infante", procedencia(2203), 1230000, { precioPvpMenor2: 0 })],
      });
      const f = filaResumen(HOTEL, { id: 1, precio_infante: 0 });
      const r = await depurarPreciosResumen(sb, [f]);
      assert.equal(r.filas.length, 1, "un precio en $0 sigue siendo una acomodación ofrecida, no debe omitirse la fila");
      assert.equal(r.filas[0].precio_infante, 0, "0 es gratis, un valor VÁLIDO — nunca se reemplaza por el respaldo de adulto");
    });
  });
});

// #1 (identidad de vigencia) — ACOTAR POR BYTES CODIFICADOS las CUATRO
// lecturas de `depurarPreciosResumen` cuyo universo de ids puede crecer sin
// límite con el catálogo: `leerGeneracionesPorId` (`tarifario_resultado`,
// por id de combo), `leerProcedenciaPorCombo` (`tarifario_resultado_
// publicable`, por `hotel_id`), `leerInsumosVigencia` tanto para
// `hotel_temporadas` (por id de vigencia) como, dentro de ella, para
// `cargarCierresHoteles` (`hotel_blackouts`, por `hotel_id`) — las cuatro
// comparten el mismo riesgo: PostgREST serializa el filtro `.in()` en la
// URL (`col=in.(v1,v2,…)`), así que un universo grande puede superar el
// límite de longitud de URL del servidor si no se divide por el PESO real
// de la lista, no por una cantidad fija de valores.
//
// En vez de simular el límite interceptando `.in()` a mano (medía solo el
// texto SIN codificar, no lo que de verdad viaja por la red), este cliente
// es el REAL `@supabase/supabase-js` con un `fetch` falso: deja que
// `postgrest-js` construya la URL REAL (con el percent-encoding real de
// `(` `)` `,` → `%28`/`%29`/`%2C`) para CUALQUIER tabla/consulta, mide sus
// bytes reales y lanza si supera el límite — como un servidor/proxy que
// rechaza una URL demasiado larga. Si el código de producción divide por
// bytes, el límite NUNCA se toca en ninguna de las cuatro lecturas.
describe("depurarPreciosResumen() — #1: las lecturas por lote se acotan por BYTES codificados de la URL REAL (cliente Supabase real, límite de 8 KiB en toda petición)", () => {
  type FilasPorTablaFalsas = {
    tarifario_resultado_publicable?: Record<string, unknown>[];
    tarifario_resultado?: Record<string, unknown>[];
    hotel_temporadas?: Record<string, unknown>[];
    hotel_blackouts?: Record<string, unknown>[];
  };

  /** ¿`valor` es el filtro `in.(v1,v2,…)` de PostgREST? Devuelve el Set de
   * valores (como texto) o `null` si no es ese operador. */
  function valoresDeFiltroIn(valor: string): Set<string> | null {
    const m = /^in\.\((.*)\)$/.exec(valor);
    if (!m) return null;
    return new Set(m[1].length ? m[1].split(",") : []);
  }
  /** ¿`valor` es el filtro `gte.…` de PostgREST? Devuelve el texto comparado o `null`. */
  function valorDeFiltroGte(valor: string): string | null {
    const m = /^gte\.(.*)$/.exec(valor);
    return m ? m[1] : null;
  }

  /** Aplica, sobre `filas`, exactamente los filtros/orden/paginación que las
   * cuatro lecturas de este módulo usan (`in`, `gte`, un solo `order`
   * ascendente, `offset`/`limit` de `.range()`) — no un parser de PostgREST
   * genérico, solo lo que `vigencia.ts`/`cierresHotel.ts` emiten de verdad. */
  function filtrarOrdenarYPaginar(filas: Record<string, unknown>[], url: URL): Record<string, unknown>[] {
    let out = filas;
    for (const [col, valor] of url.searchParams) {
      if (col === "select" || col === "order" || col === "offset" || col === "limit") continue;
      const in_ = valoresDeFiltroIn(valor);
      if (in_) { out = out.filter((f) => in_.has(String(f[col]))); continue; }
      const gte = valorDeFiltroGte(valor);
      if (gte != null) { out = out.filter((f) => String(f[col]) >= gte); continue; }
      throw new Error(`fetchFalso: operador de filtro no soportado en ${col}=${valor}`);
    }
    const orden = url.searchParams.get("order"); // ej. "id.asc" — las cuatro lecturas ordenan por una sola columna ascendente
    if (orden) {
      const col = orden.split(".")[0];
      out = [...out].sort((a, b) => ((a[col] as number) < (b[col] as number) ? -1 : (a[col] as number) > (b[col] as number) ? 1 : 0));
    }
    const offset = Number(url.searchParams.get("offset") ?? "0");
    const limit = Number(url.searchParams.get("limit") ?? String(out.length));
    return out.slice(offset, offset + limit);
  }

  /** Cliente REAL de `@supabase/supabase-js`: `postgrest-js` construye la
   * URL de verdad (percent-encoding incluido) para cada `.from(tabla)...`;
   * el `fetch` falso mide esos bytes REALES contra `limiteBytes` — si los
   * supera, lanza (igual que rechazaría un servidor/proxy real) — y si no,
   * responde con las filas de `filasPorTabla[tabla]` ya filtradas/paginadas. */
  function crearClienteRealConLimiteDeUrl(filasPorTabla: FilasPorTablaFalsas, limiteBytes: number): SupabaseClient<Database> {
    const fetchFalso: typeof fetch = async (input) => {
      const urlTexto = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
      const bytes = Buffer.byteLength(urlTexto, "utf8");
      if (bytes > limiteBytes) {
        throw new Error(`límite de URL simulado: la petición real pesa ${bytes} bytes, supera el máximo de ${limiteBytes} bytes — ${urlTexto}`);
      }
      const url = new URL(urlTexto);
      const tabla = url.pathname.replace(/^\/rest\/v1\//, "") as keyof FilasPorTablaFalsas;
      if (!(tabla in filasPorTabla)) throw new Error(`fetchFalso: tabla inesperada: ${tabla}`);
      const data = filtrarOrdenarYPaginar(filasPorTabla[tabla] ?? [], url);
      return new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });
    };
    return createClient<Database>("http://localhost:54321", "clave-anonima-de-prueba", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: fetchFalso },
    });
  }

  const LIMITE_URL_SIMULADO_BYTES = 8 * 1024; // 8 KiB — límite típico de longitud de URL/query string de un proxy o servidor; debe ser ≥ el peso real de un lote de producción para que el límite nunca se toque

  test("2.198 combos a verificar (todos la misma generación real), con ids REALISTAS de 7 cifras: cada lote pesa, en la URL REAL, menos de 8 KiB y las 2.198 filas sobreviven completas", async () => {
    const N = 2198;
    const ID_BASE = 9000000; // 7 cifras — ids reales de `tarifario_resultado` ya alcanzan esa magnitud; con pocas cifras esta prueba no mediría el caso real
    const HOTEL_BASE = 600000;
    const temporadas = Array.from({ length: N }, (_, i) => temporada(HOTEL_BASE + i, HOTEL_BASE + i, true));
    const combos = Array.from({ length: N }, (_, i) =>
      comboReal(HOTEL_BASE + i, "doble", procedencia(HOTEL_BASE + i), 100000 + i, { id: ID_BASE + i })
    );
    assert.equal(String(ID_BASE + N - 1).length, 7, "los ids de la prueba deben seguir teniendo 7 cifras — si deja de ser así, ya no mide un lote realista");
    const resultadoBaseList = combos.map((c) => resultadoBase(c.id as number, 77)); // misma generación REAL (77) para todas — ninguna debe omitirse por "mezcla"
    const sb = crearClienteRealConLimiteDeUrl(
      { tarifario_resultado_publicable: combos, tarifario_resultado: resultadoBaseList, hotel_temporadas: temporadas, hotel_blackouts: [] },
      LIMITE_URL_SIMULADO_BYTES
    );

    const filas = Array.from({ length: N }, (_, i) =>
      filaResumen(HOTEL_BASE + i, { id: i + 1, precio_doble: 100000 + i, desde_adulto: 100000 + i, desde_general: 100000 + i })
    );
    const r = await depurarPreciosResumen(sb, filas);
    assert.equal(r.error, null);
    assert.equal(r.filas.length, N, "ninguna de las 2.198 filas (todas tarifas válidas) debe perderse: el límite de URL real simulado de 8 KiB nunca debió tocarse (el código divide en lotes por bytes codificados)");
    for (let i = 0; i < N; i++) assert.equal(r.filas[i].precio_doble, 100000 + i, `fila ${i} debe conservar su propio precio`);
  });

  test("2.198 HOTELES distintos (filas publicables por hotel + cierres por hotel, la misma lista de ids): cada lote pesa menos de 8 KiB y las 2.198 tarifas sobreviven completas", async () => {
    const N = 2198;
    const HOTEL_BASE = 7000000; // 7 cifras — mismo criterio que arriba: ids/hotel_id reales ya alcanzan esa magnitud
    // Un hotel por iteración: `hIds` (tarifario_resultado_publicable) y `cIds`
    // (hotel_blackouts, vía `esFilaSujetaACierre` — el módulo "bloqueo" aplica a
    // ambos) terminan siendo EXACTAMENTE el mismo universo de 2.198 ids — la
    // misma protección se ejercita en las dos lecturas a la vez.
    assert.equal(String(HOTEL_BASE + N - 1).length, 7, "los hotel_id de la prueba deben seguir teniendo 7 cifras — si deja de ser así, ya no mide un lote realista");
    const temporadas = Array.from({ length: N }, (_, i) => temporada(HOTEL_BASE + i, HOTEL_BASE + i, true));
    const combos = Array.from({ length: N }, (_, i) => comboReal(HOTEL_BASE + i, "doble", procedencia(HOTEL_BASE + i), 100000 + i));
    const resultadoBaseList = combos.map((c) => resultadoBase(c.id as number, 77));
    const sb = crearClienteRealConLimiteDeUrl(
      { tarifario_resultado_publicable: combos, tarifario_resultado: resultadoBaseList, hotel_temporadas: temporadas, hotel_blackouts: [] },
      LIMITE_URL_SIMULADO_BYTES
    );

    const filas = Array.from({ length: N }, (_, i) =>
      filaResumen(HOTEL_BASE + i, { id: i + 1, precio_doble: 100000 + i, desde_adulto: 100000 + i, desde_general: 100000 + i })
    );
    const r = await depurarPreciosResumen(sb, filas);
    assert.equal(r.error, null);
    assert.equal(r.filas.length, N, "ninguna tarifa de los 2.198 hoteles debe perderse: el límite de URL real simulado de 8 KiB nunca debió tocarse en la lectura por hotel");
    for (let i = 0; i < N; i++) assert.equal(r.filas[i].precio_doble, 100000 + i, `fila ${i} (hotel ${HOTEL_BASE + i}) debe conservar su propio precio`);
  });

  test("2.198 VIGENCIAS distintas de un MISMO hotel (hotel_temporadas por id, hIds/cIds triviales): cada lote pesa menos de 8 KiB y las 2.198 tarifas sobreviven completas", async () => {
    const N = 2198;
    const TEMP_BASE = 8000000; // 7 cifras — mismo criterio que arriba
    const HOTEL_VIG = 77; // un solo hotel para TODAS las vigencias — hIds/cIds quedan triviales (1 id); lo que se acota a 2.198 es SOLO `hotel_temporadas.in("id", …)`
    assert.equal(String(TEMP_BASE + N - 1).length, 7, "los id de vigencia de la prueba deben seguir teniendo 7 cifras — si deja de ser así, ya no mide un lote realista");
    const temporadas = Array.from({ length: N }, (_, i) => temporada(TEMP_BASE + i, HOTEL_VIG, true));
    // `comboReal` no permite variar `categoria` (queda fija en `CAT`) — aquí SÍ
    // hace falta variarla: con el mismo `hotel_id` en las 2.198 filas, dos
    // combos con la MISMA categoria/régimen/fecha/noches/acomodación
    // producirían la MISMA `claveCombo` y se pisarían entre sí. Mismo criterio
    // de campos que `comboReal`, solo que armado a mano para poder variar la categoría.
    const combos = Array.from({ length: N }, (_, i) => ({
      id: 900000 + i, modulo: "bloqueo", paquete_id: null, bloqueo_id: null, empaquetado_id: null, salida_id: null,
      hotel_id: HOTEL_VIG, categoria: `CAT${i}`, regimen: REG, fecha_ida: FECHA_IDA, fecha_regreso: FECHA_REGRESO, noches: NOCHES,
      acomodacion: "doble", procedencia_temporadas: procedencia(TEMP_BASE + i), precio_pvp: 100000 + i, precio_pvp_menor2: null, moneda: "COP",
      created_at: "2030-01-01T00:00:00Z",
    }));
    const resultadoBaseList = combos.map((c) => resultadoBase(c.id, 77));
    const sb = crearClienteRealConLimiteDeUrl(
      { tarifario_resultado_publicable: combos, tarifario_resultado: resultadoBaseList, hotel_temporadas: temporadas, hotel_blackouts: [] },
      LIMITE_URL_SIMULADO_BYTES
    );

    const filas = Array.from({ length: N }, (_, i) =>
      filaResumen(HOTEL_VIG, { id: i + 1, categoria: `CAT${i}`, precio_doble: 100000 + i, desde_adulto: 100000 + i, desde_general: 100000 + i })
    );
    const r = await depurarPreciosResumen(sb, filas);
    assert.equal(r.error, null);
    assert.equal(r.filas.length, N, "ninguna de las 2.198 vigencias debe perderse: el límite de URL real simulado de 8 KiB nunca debió tocarse en la lectura de hotel_temporadas por id");
    for (let i = 0; i < N; i++) assert.equal(r.filas[i].precio_doble, 100000 + i, `fila ${i} (vigencia ${TEMP_BASE + i}) debe conservar su propio precio`);
  });
});
