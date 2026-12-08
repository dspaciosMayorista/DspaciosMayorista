import { test, describe, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../types/database.ts";
import { aplicarFiltrosPostCarga } from "../lib/tarifario/filtrosPostCarga.ts";
import { hoyISO } from "../lib/calc/paquetes.ts";
import { finVigenciaInstante } from "../lib/fechaNegocio.ts";

// Reloj controlado para los casos de "vencimiento efectivo" que fijan un
// `compra_fin` literal (ej. "2026-12-04"): sin esto, esos casos dependen de
// la fecha REAL del equipo en que corre la prueba — ya pasaron una vez
// (quedaron "vencidos" de verdad el día que el calendario real cruzó esa
// fecha) y volverían a fallar cada vez que el calendario avance más allá del
// siguiente literal. `AHORA_CONTROLADA` queda fija, antes de cualquiera de
// los literales que usan estos casos (2026-12-04/2026-12-10), para que
// "vigente"/"vencida"/"la que vence primero" sigan siendo exactamente lo que
// cada caso describe, sin importar cuándo se ejecute realmente la prueba ni
// tocar la fecha del sistema. `mock.timers.enable({ apis: ["Date"] })` hace
// que `new Date()`/`Date.now()` (y por lo tanto `hoyISO()`/`fechaNegocio()`,
// que llaman a `new Date()` sin argumento) devuelvan este instante — nunca
// afecta a `Date.parse(stringLiteral)` ni a los `new Date(stringLiteral)`
// con argumento explícito, que sigue siendo el parseo real de esa fecha.
const AHORA_CONTROLADA = new Date("2026-12-01T12:00:00-05:00");
afterEach(() => { mock.timers.reset(); });

// EJECUCIÓN REAL de aplicarFiltrosPostCarga() — factorización de los 3
// filtros que antes vivían solo dentro de cargarDatosTarifario() (vigencia
// por hotel+categoría+régimen, salidas de bloqueo/dinámico ya pasadas,
// empaquetados desactivados/vencidos), compartida ahora por
// lib/tarifario/resumen.ts (Tier 1) y app/tarifario/detalle-actions.ts
// (Tier 2). Debe comportarse EXACTAMENTE igual sin importar cuál de los dos
// la llame — estas pruebas verifican los 3 filtros por separado y combinados.

type Fila = { data: unknown[] | null; error: unknown };
function clienteFalso(tablas: Record<string, Fila>) {
  function builder(tabla: string) {
    // `order`/`range` existen porque `filtrarTarifarioVencidas` pagina
    // `hotel_temporadas`/`tarifa_hotel` (corrección del caso Tamacá), y el
    // `.range()` debe HONRARSE como en PostgREST: un doble que devuelve
    // siempre el fixture completo deja sin avanzar al bucle paginado.
    let rangeArgs: [number, number] | null = null;
    return {
      select() { return this; }, eq() { return this; }, in() { return this; }, gte() { return this; },
      order() { return this; },
      range(from: number, to: number) { rangeArgs = [from, to]; return this; },
      then(resolve: (v: { data: unknown; error: unknown }) => void) {
        const cfg = tablas[tabla] ?? { data: [], error: null };
        const [from, to] = rangeArgs ?? [0, Number.MAX_SAFE_INTEGER];
        const data = Array.isArray(cfg.data) ? cfg.data.slice(from, to + 1) : cfg.data;
        resolve({ data, error: cfg.error });
      },
    };
  }
  return { from: builder } as unknown as SupabaseClient<Database>;
}

function fechaEnBogota(offsetDias: number): string {
  const ms = Date.now() + offsetDias * 86400000;
  return new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
}
const AYER = fechaEnBogota(-1);
const MANIANA = fechaEnBogota(1);
void hoyISO;

type FilaTest = {
  modulo: string; hotel_id: number | null; categoria: string | null; regimen: string | null;
  fecha_ida: string | null; fecha_regreso: string | null; noches: number | null; empaquetado_id: number | null;
  salida_id?: number | null;
  procedencia_temporadas?: { temporada: string; temporada_id: number | null; es_promocion: boolean; precio_final_autoritativo: boolean }[] | null;
};
function filaBase(overrides: Partial<FilaTest>): FilaTest {
  return { modulo: "bloqueo", hotel_id: 1, categoria: null, regimen: null, fecha_ida: MANIANA, fecha_regreso: null, noches: 3, empaquetado_id: null, ...overrides };
}

describe("aplicarFiltrosPostCarga() — sin admin (service-role no configurado)", () => {
  test("sin admin: no aplica vigencia (pasa tal cual), pero SÍ oculta bloqueo/dinamico vencidos y filas con empaquetado_id (fallo cerrado)", async () => {
    const filas = [
      filaBase({ fecha_ida: AYER }),
      filaBase({ fecha_ida: MANIANA }),
      filaBase({ empaquetado_id: 99 }),
    ];
    const r = await aplicarFiltrosPostCarga(null, filas);
    assert.equal(r.filas.length, 1, "solo sobrevive la fila de bloqueo con fecha futura y sin empaquetado_id");
    assert.equal(r.filas[0].fecha_ida, MANIANA);
  });
});

describe("aplicarFiltrosPostCarga() — filtro de fecha ya pasada", () => {
  test("bloqueo con fecha_ida de ayer: se oculta", async () => {
    const r = await aplicarFiltrosPostCarga(null, [filaBase({ modulo: "bloqueo", fecha_ida: AYER })]);
    assert.equal(r.filas.length, 0);
  });
  test("dinamico con fecha_ida de ayer: se oculta (mismo criterio que bloqueo)", async () => {
    const r = await aplicarFiltrosPostCarga(null, [filaBase({ modulo: "dinamico", fecha_ida: AYER })]);
    assert.equal(r.filas.length, 0);
  });
  test("porcion_terrestre con fecha_ida de ayer: NO se oculta (solo aplica a bloqueo/dinamico)", async () => {
    const r = await aplicarFiltrosPostCarga(null, [filaBase({ modulo: "porcion_terrestre", fecha_ida: AYER })]);
    assert.equal(r.filas.length, 1);
  });
  test("servicios sin fecha_ida: nunca se oculta por este filtro", async () => {
    const r = await aplicarFiltrosPostCarga(null, [filaBase({ modulo: "servicios", fecha_ida: null })]);
    assert.equal(r.filas.length, 1);
  });
});

// `hotel_id: null` en las 3 pruebas de abajo A PROPÓSITO: una fila con
// modulo="bloqueo"+hotel_id sería "verificable" para `filtrarTarifarioVencidas`
// (ver esFilaHotelVerificable en vigencia.ts) y, sin hotel_temporadas/
// tarifa_hotel configuradas en este cliente falso, quedaría oculta por ESE
// filtro (fail-closed) — esto probaría accidentalmente el filtro de vigencia,
// no el de empaquetados. `hotel_id: null` aísla el filtro bajo prueba.
describe("aplicarFiltrosPostCarga() — empaquetados", () => {
  test("empaquetado activo y vigente: se conserva", async () => {
    const admin = clienteFalso({ empaquetados: { data: [{ id: 1, activo: true, compra_inicio: null, compra_fin: null }], error: null } });
    const r = await aplicarFiltrosPostCarga(admin, [filaBase({ hotel_id: null, empaquetado_id: 1 })]);
    assert.equal(r.filas.length, 1);
    assert.equal(r.errorEmpaquetado, null);
  });
  test("empaquetado inactivo: se oculta", async () => {
    const admin = clienteFalso({ empaquetados: { data: [{ id: 1, activo: false, compra_inicio: null, compra_fin: null }], error: null } });
    const r = await aplicarFiltrosPostCarga(admin, [filaBase({ hotel_id: null, empaquetado_id: 1 })]);
    assert.equal(r.filas.length, 0);
  });
  test("error técnico consultando empaquetados: fallo cerrado (oculta), y reporta errorEmpaquetado", async () => {
    const admin = clienteFalso({ empaquetados: { data: null, error: { message: "boom" } } });
    const r = await aplicarFiltrosPostCarga(admin, [filaBase({ hotel_id: null, empaquetado_id: 1 })]);
    assert.equal(r.filas.length, 0);
    assert.ok(r.errorEmpaquetado);
  });
});

describe("aplicarFiltrosPostCarga() — vigencia por hotel+categoría+régimen (reusa filtrarTarifarioVencidas)", () => {
  test("hotel_temporadas/tarifa_hotel vacías: no hay vigencia real → filas de hotel se ocultan (fail-closed, comportamiento heredado de filtrarTarifarioVencidas)", async () => {
    const admin = clienteFalso({});
    const r = await aplicarFiltrosPostCarga(admin, [filaBase({ modulo: "bloqueo", hotel_id: 10, categoria: "Estandar", regimen: "PC" })]);
    assert.equal(r.filas.length, 0);
    assert.equal(r.errorVigencia, null, "sin datos NO es un error técnico — es fail-closed de negocio, no debe reportarse como error");
  });
});

// Auditoría add-ons de un paquete EXCLUSIVAMENTE unidad (Bernalo): sin
// ninguna fila `bloqueo`/`porcion_terrestre` (hotel_id null en TODAS las
// filas), el filtro de vigencia (`filtrarTarifarioVencidas`) nunca llega a
// consultar `hotel_temporadas`/`tarifa_hotel` — `hIds` (los hotel_id
// VERIFICABLES) queda vacío y la función devuelve las filas intactas por la
// salida temprana (`if (!hIds.length) return { filas, error: null };`,
// lib/tarifario/vigencia.ts). Con un `admin` real pero SIN NINGÚN catálogo
// de vigencia cargado (mismo estado que tendría un tenant sin hoteles
// persona todavía), la fila de servicios de un paquete 100% unidad debe
// sobrevivir — nunca ocultarse por "vigencia no configurada" (ese fail-closed
// solo aplica a filas de HOTEL verificables).
describe("aplicarFiltrosPostCarga() — paquete EXCLUSIVAMENTE unidad (Bernalo): la fila de servicios sobrevive aunque el catálogo de vigencia esté vacío", () => {
  test("admin presente, hotel_temporadas/tarifa_hotel vacíos, filas SOLO de servicios (hotel_id null): sobreviven sin tocar hotel_temporadas/tarifa_hotel", async () => {
    const admin = clienteFalso({}); // catálogo de vigencia vacío a propósito
    const filas = [
      { modulo: "servicios", hotel_id: null, categoria: null, regimen: null, fecha_ida: null, fecha_regreso: null, noches: null, empaquetado_id: null },
    ];
    const r = await aplicarFiltrosPostCarga(admin, filas);
    assert.equal(r.filas.length, 1, "la fila de servicios de un paquete 100% unidad nunca debe caer por el fail-closed de vigencia de HOTEL");
    assert.equal(r.errorVigencia, null);
  });
});

describe("aplicarFiltrosPostCarga() — combinación de los 3 filtros a la vez", () => {
  test("una fila que sobrevive los 3 filtros llega intacta al final", async () => {
    const admin = clienteFalso({
      // #1 (identidad de vigencia): `tarifa_hotel` ya no se lee para esto —
      // `filtrarTarifarioVencidas` verifica por `id` de `hotel_temporadas`
      // contra la `procedencia_temporadas` de la fila (ver más abajo).
      hotel_temporadas: { data: [{ id: 1, hotel_id: 10, compra_inicio: null, compra_fin: null }], error: null },
      empaquetados: { data: [], error: null },
    });
    const filas = [filaBase({
      modulo: "bloqueo", hotel_id: 10, categoria: "Estandar", regimen: "PC", fecha_ida: MANIANA, empaquetado_id: null,
      procedencia_temporadas: [{ temporada: "ALTA", temporada_id: 1, es_promocion: false, precio_final_autoritativo: false }],
    })];
    const r = await aplicarFiltrosPostCarga(admin, filas);
    assert.equal(r.filas.length, 1, "vigente, fecha futura, sin empaquetado — debe sobrevivir los 3 filtros");
    assert.equal(r.errorSalida, null, "sin filas con salida_id no hay nada que verificar de salidas");
  });
});

// ─── #62 — salidas dinámicas (4º filtro) ───────────────────────────────────
// La fila publicada en tarifario_resultado es una CACHÉ: una salida
// desactivada, fuera de su ventana de compra, de un viaje pasado o eliminada
// DESPUÉS de generar el tarifario sigue teniendo filas. `hotel_id: null` aísla
// este filtro del de vigencia de hotel (mismo criterio que la sección de
// empaquetados). El cliente falso devuelve el fixture de `salidas_dinamicas`
// tal cual (como PostgREST tras `.in("id", ...)`).
const HOY = fechaEnBogota(0);
const EN_30 = fechaEnBogota(30);
type SalidaViva = { id: number; activo: boolean | null; compra_inicio: string | null; compra_fin: string | null; fecha_ida: string | null };
const salidaViva = (id: number, o: Partial<SalidaViva> = {}): SalidaViva => ({ id, activo: true, compra_inicio: null, compra_fin: null, fecha_ida: EN_30, ...o });
const conSalidas = (data: SalidaViva[]) => clienteFalso({ salidas_dinamicas: { data, error: null } });
const filaDin = (salida_id: number | null, o: Partial<FilaTest> = {}) =>
  filaBase({ modulo: "dinamico", hotel_id: null, fecha_ida: EN_30, salida_id, ...o });
const idsSalida = (filas: FilaTest[]) => filas.map((f) => f.salida_id);

describe("aplicarFiltrosPostCarga() — salidas dinámicas (#62)", () => {
  test("vigente (activa, sin ventana, viaje futuro): se conserva y errorSalida es null", async () => {
    const r = await aplicarFiltrosPostCarga(conSalidas([salidaViva(1)]), [filaDin(1)]);
    assert.deepEqual(idsSalida(r.filas), [1]);
    assert.equal(r.errorSalida, null);
  });
  test("límites INCLUSIVOS: compra_inicio = hoy, compra_fin = hoy, viaje hoy: se conserva", async () => {
    const r = await aplicarFiltrosPostCarga(
      conSalidas([salidaViva(1, { compra_inicio: HOY, compra_fin: HOY, fecha_ida: HOY })]),
      [filaDin(1, { fecha_ida: HOY })]
    );
    assert.deepEqual(idsSalida(r.filas), [1]);
  });
  test("inactiva (desactivada después de generar): se oculta, sin error técnico", async () => {
    const r = await aplicarFiltrosPostCarga(conSalidas([salidaViva(1, { activo: false })]), [filaDin(1)]);
    assert.equal(r.filas.length, 0);
    assert.equal(r.errorSalida, null, "una salida no elegible es un resultado de negocio, no un error técnico");
  });
  test("compra aún no iniciada (compra_inicio = mañana): se oculta", async () => {
    const r = await aplicarFiltrosPostCarga(conSalidas([salidaViva(1, { compra_inicio: MANIANA })]), [filaDin(1)]);
    assert.equal(r.filas.length, 0);
    assert.equal(r.errorSalida, null);
  });
  test("compra vencida (compra_fin = ayer): se oculta", async () => {
    const r = await aplicarFiltrosPostCarga(conSalidas([salidaViva(1, { compra_fin: AYER })]), [filaDin(1)]);
    assert.equal(r.filas.length, 0);
    assert.equal(r.errorSalida, null);
  });
  test("viaje pasado según la salida VIVA (la fila cacheada aún dice futuro): se oculta", async () => {
    const r = await aplicarFiltrosPostCarga(conSalidas([salidaViva(1, { fecha_ida: AYER })]), [filaDin(1, { fecha_ida: EN_30 })]);
    assert.equal(r.filas.length, 0);
    assert.equal(r.errorSalida, null);
  });
  test("eliminada o invisible (no viene en la respuesta): se oculta", async () => {
    const r = await aplicarFiltrosPostCarga(conSalidas([]), [filaDin(1)]);
    assert.equal(r.filas.length, 0);
    assert.equal(r.errorSalida, null);
  });
  test("ERROR de consulta: fallo cerrado — oculta TODAS las dinámicas, reporta errorSalida y no toca las demás filas", async () => {
    const admin = clienteFalso({ salidas_dinamicas: { data: null, error: { message: "boom" } } });
    const filas = [filaDin(1), filaDin(2), filaBase({ modulo: "servicios", hotel_id: null, fecha_ida: null })];
    const r = await aplicarFiltrosPostCarga(admin, filas);
    assert.ok(r.errorSalida, "debe exponer errorSalida por separado");
    assert.equal(r.errorVigencia, null);
    assert.equal(r.errorEmpaquetado, null, "errorSalida es independiente de errorEmpaquetado/errorVigencia");
    assert.deepEqual(r.filas.map((f) => f.modulo), ["servicios"]);
  });
  test("AUSENCIA de cliente (admin null) con filas con salida_id: fallo cerrado y errorSalida", async () => {
    const r = await aplicarFiltrosPostCarga(null, [filaDin(1), filaDin(2)]);
    assert.equal(r.filas.length, 0);
    assert.ok(r.errorSalida);
  });
  test("ausencia de cliente SIN filas con salida_id: no hay error (comportamiento previo intacto)", async () => {
    const r = await aplicarFiltrosPostCarga(null, [filaBase({ modulo: "bloqueo", hotel_id: null, fecha_ida: MANIANA })]);
    assert.equal(r.filas.length, 1);
    assert.equal(r.errorSalida, null);
  });
  test("MEZCLA: solo sobreviven las vigentes; las filas sin salida_id (bloqueo, porción, servicios) no se tocan", async () => {
    const admin = conSalidas([
      salidaViva(1),
      salidaViva(2, { activo: false }),
      salidaViva(3, { compra_fin: AYER }),
      salidaViva(4, { compra_inicio: MANIANA }),
      salidaViva(5, { fecha_ida: AYER }),
      salidaViva(6, { compra_inicio: HOY, compra_fin: HOY, fecha_ida: HOY }),
      // 7: eliminada → ausente
    ]);
    const filas = [
      filaDin(1), filaDin(2), filaDin(3), filaDin(4), filaDin(5), filaDin(6, { fecha_ida: HOY }), filaDin(7),
      filaBase({ modulo: "bloqueo", hotel_id: null, fecha_ida: MANIANA }),
      filaBase({ modulo: "porcion_terrestre", hotel_id: null, fecha_ida: AYER }),
      filaBase({ modulo: "servicios", hotel_id: null, fecha_ida: null }),
    ];
    const r = await aplicarFiltrosPostCarga(admin, filas);
    assert.equal(r.errorSalida, null);
    assert.deepEqual(
      r.filas.map((f) => (f.salida_id != null ? f.salida_id : f.modulo)),
      [1, 6, "bloqueo", "porcion_terrestre", "servicios"]
    );
  });
  test("sin filas con salida_id: NO consulta salidas_dinamicas", async () => {
    const consultadas: string[] = [];
    const base = clienteFalso({});
    const admin = { from(t: string) { consultadas.push(t); return (base as unknown as { from(t: string): unknown }).from(t); } } as unknown as SupabaseClient<Database>;
    const r = await aplicarFiltrosPostCarga(admin, [filaBase({ modulo: "porcion_terrestre", hotel_id: null })]);
    assert.equal(r.filas.length, 1);
    assert.ok(!consultadas.includes("salidas_dinamicas"));
  });
  test("convive con el filtro de empaquetados: un error de empaquetados NO se confunde con errorSalida", async () => {
    const admin = clienteFalso({
      empaquetados: { data: null, error: { message: "boom" } },
      salidas_dinamicas: { data: [salidaViva(1)], error: null },
    });
    const r = await aplicarFiltrosPostCarga(admin, [filaDin(1), filaBase({ hotel_id: null, empaquetado_id: 9 })]);
    assert.ok(r.errorEmpaquetado);
    assert.equal(r.errorSalida, null);
    assert.deepEqual(idsSalida(r.filas), [1], "la salida vigente se conserva; la fila del empaquetado fallido se oculta");
  });
});

// ─── Tercera ronda — "vencimiento efectivo" de las vigencias verificadas ───
// `aplicarFiltrosPostCarga` acumula, junto con `filas`, el MENOR instante
// (`vigenteHasta`) en que CUALQUIER vigencia que sostiene una fila
// SOBREVIVIENTE deja de cubrir "hoy" — ver lib/tarifario/vigencia.ts y la
// nota de `ResultadoFiltrosPostCarga`. Lo usa el cliente (carga diferida por
// pestaña) para acotar cuánto tiempo puede reutilizar la respuesta sin
// volver a verificar — nunca para decidir qué filas mostrar (eso ya está
// resuelto arriba).
describe("aplicarFiltrosPostCarga() — vigenteHasta (vencimiento efectivo, tercera ronda)", () => {
  test("una fila de hotel sobreviviente con compra_fin: vigenteHasta = finVigenciaInstante(compra_fin) de esa temporada", async () => {
    mock.timers.enable({ apis: ["Date"], now: AHORA_CONTROLADA });
    const admin = clienteFalso({
      hotel_temporadas: { data: [{ id: 1, hotel_id: 10, compra_inicio: null, compra_fin: "2026-12-04" }], error: null },
      empaquetados: { data: [], error: null },
    });
    const filas = [filaBase({
      modulo: "bloqueo", hotel_id: 10, categoria: "Estandar", regimen: "PC", fecha_ida: MANIANA,
      procedencia_temporadas: [{ temporada: "ALTA", temporada_id: 1, es_promocion: false, precio_final_autoritativo: false }],
    })];
    const r = await aplicarFiltrosPostCarga(admin, filas);
    assert.equal(r.filas.length, 1);
    assert.equal(r.vigenteHasta, finVigenciaInstante("2026-12-04"));
  });

  test("dos hoteles sobrevivientes con compra_fin distinto: vigenteHasta es el MENOR (el que vence primero)", async () => {
    mock.timers.enable({ apis: ["Date"], now: AHORA_CONTROLADA });
    const admin = clienteFalso({
      hotel_temporadas: {
        data: [
          { id: 1, hotel_id: 10, compra_inicio: null, compra_fin: "2026-12-10" },
          { id: 2, hotel_id: 20, compra_inicio: null, compra_fin: "2026-12-04" }, // vence primero
        ],
        error: null,
      },
      empaquetados: { data: [], error: null },
    });
    const filas = [
      filaBase({ modulo: "bloqueo", hotel_id: 10, fecha_ida: MANIANA, procedencia_temporadas: [{ temporada: "ALTA", temporada_id: 1, es_promocion: false, precio_final_autoritativo: false }] }),
      filaBase({ modulo: "bloqueo", hotel_id: 20, fecha_ida: MANIANA, procedencia_temporadas: [{ temporada: "ALTA", temporada_id: 2, es_promocion: false, precio_final_autoritativo: false }] }),
    ];
    const r = await aplicarFiltrosPostCarga(admin, filas);
    assert.equal(r.filas.length, 2);
    assert.equal(r.vigenteHasta, finVigenciaInstante("2026-12-04"), "manda el que vence ANTES, no el último evaluado");
  });

  test("hotel_temporadas sin compra_fin (null, sin tope) + otro CON compra_fin: vigenteHasta es el del que SÍ tiene tope (null nunca 'gana')", async () => {
    mock.timers.enable({ apis: ["Date"], now: AHORA_CONTROLADA });
    const admin = clienteFalso({
      hotel_temporadas: {
        data: [
          { id: 1, hotel_id: 10, compra_inicio: null, compra_fin: null },
          { id: 2, hotel_id: 20, compra_inicio: null, compra_fin: "2026-12-04" },
        ],
        error: null,
      },
      empaquetados: { data: [], error: null },
    });
    const filas = [
      filaBase({ modulo: "bloqueo", hotel_id: 10, fecha_ida: MANIANA, procedencia_temporadas: [{ temporada: "ALTA", temporada_id: 1, es_promocion: false, precio_final_autoritativo: false }] }),
      filaBase({ modulo: "bloqueo", hotel_id: 20, fecha_ida: MANIANA, procedencia_temporadas: [{ temporada: "ALTA", temporada_id: 2, es_promocion: false, precio_final_autoritativo: false }] }),
    ];
    const r = await aplicarFiltrosPostCarga(admin, filas);
    assert.equal(r.filas.length, 2);
    assert.equal(r.vigenteHasta, finVigenciaInstante("2026-12-04"));
  });

  test("ninguna fuente con fecha límite conocida: vigenteHasta es null (sin tope — la reutilización queda acotada solo por el TTL plano)", async () => {
    const admin = clienteFalso({
      hotel_temporadas: { data: [{ id: 1, hotel_id: 10, compra_inicio: null, compra_fin: null }], error: null },
      empaquetados: { data: [], error: null },
    });
    const filas = [filaBase({ modulo: "bloqueo", hotel_id: 10, fecha_ida: MANIANA, procedencia_temporadas: [{ temporada: "ALTA", temporada_id: 1, es_promocion: false, precio_final_autoritativo: false }] })];
    const r = await aplicarFiltrosPostCarga(admin, filas);
    assert.equal(r.filas.length, 1);
    assert.equal(r.vigenteHasta, null);
  });

  test("una fila DESCARTADA (identidad no verificable) no aporta tope — solo cuentan las vigencias de filas SOBREVIVIENTES", async () => {
    mock.timers.enable({ apis: ["Date"], now: AHORA_CONTROLADA });
    const admin = clienteFalso({
      // Hotel 10 referencia la temporada 99, que NO existe en el catálogo — se descarta (fail-closed).
      hotel_temporadas: { data: [{ id: 1, hotel_id: 20, compra_inicio: null, compra_fin: "2026-12-04" }], error: null },
      empaquetados: { data: [], error: null },
    });
    const filas = [
      filaBase({ modulo: "bloqueo", hotel_id: 10, fecha_ida: MANIANA, procedencia_temporadas: [{ temporada: "FANTASMA", temporada_id: 99, es_promocion: false, precio_final_autoritativo: false }] }),
      filaBase({ modulo: "bloqueo", hotel_id: 20, fecha_ida: MANIANA, procedencia_temporadas: [{ temporada: "ALTA", temporada_id: 1, es_promocion: false, precio_final_autoritativo: false }] }),
    ];
    const r = await aplicarFiltrosPostCarga(admin, filas);
    assert.deepEqual(r.filas.map((f) => f.hotel_id), [20], "solo sobrevive el hotel 20");
    assert.equal(r.vigenteHasta, finVigenciaInstante("2026-12-04"), "el tope viene SOLO del hotel que sobrevivió, nunca del descartado");
  });

  test("empaquetado vigente con compra_fin, referenciado por una fila sobreviviente: también aporta al vigenteHasta combinado", async () => {
    mock.timers.enable({ apis: ["Date"], now: AHORA_CONTROLADA });
    const admin = clienteFalso({
      empaquetados: { data: [{ id: 1, activo: true, compra_inicio: null, compra_fin: "2026-12-04" }], error: null },
    });
    const r = await aplicarFiltrosPostCarga(admin, [filaBase({ hotel_id: null, empaquetado_id: 1 })]);
    assert.equal(r.filas.length, 1);
    assert.equal(r.vigenteHasta, finVigenciaInstante("2026-12-04"));
  });

  test("empaquetado vigente SIN compra_fin: no aporta tope (null)", async () => {
    const admin = clienteFalso({
      empaquetados: { data: [{ id: 1, activo: true, compra_inicio: null, compra_fin: null }], error: null },
    });
    const r = await aplicarFiltrosPostCarga(admin, [filaBase({ hotel_id: null, empaquetado_id: 1 })]);
    assert.equal(r.filas.length, 1);
    assert.equal(r.vigenteHasta, null);
  });

  test("sin admin (service-role no configurado): vigenteHasta siempre null — no hay vigencia verificada que acotar", async () => {
    const r = await aplicarFiltrosPostCarga(null, [filaBase({ fecha_ida: MANIANA })]);
    assert.equal(r.vigenteHasta, null);
  });

  // Quinta ronda — "deriva elegibilidad y vencimiento de la misma lectura":
  // antes de esta ronda, la vigencia de una salida dinámica se decidía con
  // `salidasDinamicasVigentes()` (consulta #1, solo elegibilidad) y el tope
  // se resolvía con una SEGUNDA consulta propia de este archivo, acotada a
  // los ids ya vigentes. Ahora es UNA sola lectura (`COLUMNAS_VIGENCIA_SALIDA`)
  // evaluada con la MISMA regla pura (`evaluarSalidaDinamica`) para las dos
  // cosas — estas pruebas verifican que el tope sigue siendo correcto tras
  // la unificación, no solo la elegibilidad (ya cubierta arriba).
  test("quinta ronda — salida dinámica vigente CON compra_fin: aporta al vigenteHasta combinado, derivado de la misma lectura que decidió su elegibilidad", async () => {
    mock.timers.enable({ apis: ["Date"], now: AHORA_CONTROLADA });
    const r = await aplicarFiltrosPostCarga(
      conSalidas([salidaViva(1, { compra_fin: "2026-12-04" })]),
      [filaDin(1)]
    );
    assert.deepEqual(idsSalida(r.filas), [1]);
    assert.equal(r.vigenteHasta, finVigenciaInstante("2026-12-04"));
  });

  test("quinta ronda — salida dinámica vigente SIN compra_fin: el tope es el cruce de medianoche de su propia fecha_ida", async () => {
    const r = await aplicarFiltrosPostCarga(
      conSalidas([salidaViva(1, { fecha_ida: EN_30, compra_fin: null })]),
      [filaDin(1, { fecha_ida: EN_30 })]
    );
    assert.deepEqual(idsSalida(r.filas), [1]);
    assert.equal(r.vigenteHasta, finVigenciaInstante(EN_30));
  });
});
