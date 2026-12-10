import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  liquidarHotelNoches, liquidarHotelNochesConTemporadas, liquidarHotelMasBarato, liquidarHotelMasBaratoConTemporada,
  resolverNocheDetallado, temporadaCubreFecha, toTemporadaRango,
  type TemporadaRango,
} from "../lib/calc/paquetes.ts";
import { resolverTemporadaEstadia } from "../lib/calc/resolverTemporadaEstadia.ts";
import { validarDiasSemana, eleccionDesdeGuardado } from "../lib/hoteles/diasVigencia.ts";
import { desdeEstadiaReal, hotelConDiasRestringidos } from "../lib/calc/desdeEstadia.ts";

// ───────────────────────────────────────────────────────────────────────────
// Vigencia normal de tarifa restringida a días de la semana (migración 353).
// Prueba de aceptación del dueño: dos vigencias con el MISMO rango de viaje,
// una lunes-jueves a 100.000/noche y otra viernes-domingo a 150.000/noche; una
// estadía de jueves a domingo debe liquidar jue=100.000, vie=150.000,
// sáb=150.000 → 400.000 antes de extras.
// ───────────────────────────────────────────────────────────────────────────

const HOY = "2026-01-01";
const LUN_JUE = [1, 2, 3, 4];
const VIE_DOM = [5, 6, 7];

function temporada(overrides: Partial<Parameters<typeof toTemporadaRango>[0]>): TemporadaRango {
  return toTemporadaRango({
    nombre: "LUN_JUE", fecha_inicio: "2026-01-01", fecha_fin: "2026-12-31",
    prioridad: 1, compra_inicio: null, compra_fin: null, tipo: "tarifa", descuento_valor: null,
    rangos: [], blackouts: [], min_noches: 1, regimen_restringido: null,
    ...overrides,
  });
}

describe("Prueba de aceptación — dos vigencias, mismo rango de viaje, días distintos", () => {
  const lunJue = temporada({ nombre: "LUN_JUE", dias_semana: LUN_JUE });
  const vieDom = temporada({ nombre: "VIE_DOM", dias_semana: VIE_DOM });
  const temporadas = [lunJue, vieDom];
  const netoPorTemporada = { LUN_JUE: 100_000, VIE_DOM: 150_000 };

  test("jueves (2026-09-03) a domingo (2026-09-06): 100.000 + 150.000 + 150.000 = 400.000", () => {
    // fechaIda inclusiva, fechaRegreso exclusiva: 3 noches (jue, vie, sáb) — el domingo es el checkout, no se cobra.
    const total = liquidarHotelNoches({ fechaIda: "2026-09-03", numNoches: 3, temporadas, netoPorTemporada, hoy: HOY });
    assert.equal(total, 400_000);
  });

  test("cada noche resuelve la vigencia de su propio día (jueves → LUN_JUE, viernes/sábado → VIE_DOM)", () => {
    const jueves = new Date("2026-09-03T00:00:00").getTime();
    const viernes = new Date("2026-09-04T00:00:00").getTime();
    const sabado = new Date("2026-09-05T00:00:00").getTime();
    const rJueves = resolverNocheDetallado(jueves, temporadas, HOY);
    const rViernes = resolverNocheDetallado(viernes, temporadas, HOY);
    const rSabado = resolverNocheDetallado(sabado, temporadas, HOY);
    assert.ok(rJueves.ok && rJueves.temporada.nombre === "LUN_JUE");
    assert.ok(rViernes.ok && rViernes.temporada.nombre === "VIE_DOM");
    assert.ok(rSabado.ok && rSabado.temporada.nombre === "VIE_DOM");
  });

  test("una vigencia restringida a días NO cubre los días fuera de su selección (temporadaCubreFecha)", () => {
    const viernes = new Date("2026-09-04T00:00:00").getTime();
    assert.equal(temporadaCubreFecha(lunJue, viernes), false);
    assert.equal(temporadaCubreFecha(vieDom, viernes), true);
  });
});

describe("Sin cobertura cuando ninguna vigencia cubre la noche", () => {
  test("solo existe LUN_JUE: una noche de viernes no resuelve ninguna tarifa (null)", () => {
    const temporadas = [temporada({ nombre: "LUN_JUE", dias_semana: LUN_JUE })];
    const netoPorTemporada = { LUN_JUE: 100_000 };
    // 2026-09-04 es viernes: fuera de LUN_JUE, y no hay otra vigencia que la cubra.
    const total = liquidarHotelNoches({ fechaIda: "2026-09-04", numNoches: 1, temporadas, netoPorTemporada, hoy: HOY });
    assert.equal(total, null);
  });

  test("resolverTemporadaEstadia: estadía completa jueves→domingo con SOLO LUN_JUE queda bloqueada (temporada_no_resuelta)", () => {
    const temporadas = [temporada({ nombre: "LUN_JUE", dias_semana: LUN_JUE })];
    const r = resolverTemporadaEstadia(temporadas, "2026-09-03", "2026-09-06", HOY);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.codigo, "temporada_no_resuelta");
  });

  test("si otra vigencia SÍ cubre el día, la estadía se resuelve con ella (no se bloquea por la primera)", () => {
    const temporadas = [
      temporada({ nombre: "LUN_JUE", dias_semana: LUN_JUE, prioridad: 5 }), // prioridad alta, pero no cubre el viernes
      temporada({ nombre: "VIE_DOM", dias_semana: VIE_DOM, prioridad: 1 }),
    ];
    const netoPorTemporada = { LUN_JUE: 100_000, VIE_DOM: 150_000 };
    const total = liquidarHotelNoches({ fechaIda: "2026-09-04", numNoches: 1, temporadas, netoPorTemporada, hoy: HOY });
    assert.equal(total, 150_000);
  });
});

describe("Compatibilidad — vigencia de siempre (todos los días), sin cambios", () => {
  test("una vigencia sin dias_semana (null) cubre CUALQUIER día de la semana, igual que antes", () => {
    const siempre = temporada({ nombre: "SIEMPRE" }); // sin dias_semana: todos los días
    const netoPorTemporada = { SIEMPRE: 90_000 };
    for (const fecha of ["2026-09-03", "2026-09-04", "2026-09-05", "2026-09-06", "2026-09-07", "2026-09-08", "2026-09-09"]) {
      const total = liquidarHotelNoches({ fechaIda: fecha, numNoches: 1, temporadas: [siempre], netoPorTemporada, hoy: HOY });
      assert.equal(total, 90_000, `día ${fecha} debería cubrirse igual`);
    }
  });

  test("toTemporadaRango sin dias_semana en la fila cruda no agrega la propiedad (dato histórico intacto)", () => {
    const t = toTemporadaRango({
      nombre: "HISTORICA", fecha_inicio: "2026-01-01", fecha_fin: "2026-12-31", prioridad: 1,
      compra_inicio: null, compra_fin: null, tipo: "tarifa", descuento_valor: null,
      rangos: [], blackouts: [], min_noches: 1, regimen_restringido: null,
    });
    assert.equal(t.dias_semana, undefined);
  });
});

describe("validarDiasSemana (formulario — Hoteles → Vigencias)", () => {
  test("«todos» y null/undefined son equivalentes: ok, dias null", () => {
    assert.deepEqual(validarDiasSemana("todos"), { ok: true, dias: null });
    assert.deepEqual(validarDiasSemana(null), { ok: true, dias: null });
    assert.deepEqual(validarDiasSemana(undefined), { ok: true, dias: null });
  });

  test("elegir los 7 días equivale a «todos los días» (se guarda como null)", () => {
    const r = validarDiasSemana([1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(r, { ok: true, dias: null });
  });

  test("una selección parcial se ordena y deduplica", () => {
    const r = validarDiasSemana([4, 1, 1, 2]);
    assert.deepEqual(r, { ok: true, dias: [1, 2, 4] });
  });

  test("«Elegir días» sin ningún día marcado es un error", () => {
    const r = validarDiasSemana([]);
    assert.equal(r.ok, false);
  });

  test("un día fuera de 1–7 es un error (no se ignora en silencio)", () => {
    const r = validarDiasSemana([1, 8]);
    assert.equal(r.ok, false);
  });
});

describe("eleccionDesdeGuardado — reabrir una vigencia guardada (editar)", () => {
  test("NULL/vacío guardado se reabre como «todos»", () => {
    assert.equal(eleccionDesdeGuardado(null), "todos");
    assert.equal(eleccionDesdeGuardado(undefined), "todos");
    assert.equal(eleccionDesdeGuardado([]), "todos");
  });

  test("una selección guardada se reabre exactamente igual", () => {
    assert.deepEqual(eleccionDesdeGuardado([5, 6, 7]), [5, 6, 7]);
  });
});

// ───────────────────────────────────────────────────────────────────────────
// «Desde» de Porción terrestre (estadía completa) reutilizado para vigencias
// normales con `dias_semana` — mismo mecanismo que #43/#60 ya usa para hoteles
// CON GRUPOS (ver pruebas/desdeEstadia43.test.ts, «U.2 — ejemplo aprobado»),
// ahora también cuando la restricción es genérica (`dias_semana`, sin grupos).
// Antes de este cambio, `liquidarHotelMasBarato`/`ConTemporada` («noche más
// barata × noches») NO bailaba para una vigencia dias_semana-restringida —
// podía publicar un «desde» que no corresponde a ninguna estadía real vendible.
// ───────────────────────────────────────────────────────────────────────────
describe("«Desde» de estadía completa (porción terrestre) con vigencias dias_semana — pedido del dueño", () => {
  const LUN_JUE_TEMP = temporada({ nombre: "LUN_JUE", dias_semana: LUN_JUE });
  const VIE_DOM_TEMP = temporada({ nombre: "VIE_DOM", dias_semana: VIE_DOM });
  const temporadas = [LUN_JUE_TEMP, VIE_DOM_TEMP];
  const netoPorTemporada = { LUN_JUE: 100_000, VIE_DOM: 150_000 };

  test("ventana EXACTA jueves→domingo (una sola entrada posible): «desde» = 400.000, entrada 2026-09-03", () => {
    const r = desdeEstadiaReal({ desde: "2026-09-03", hasta: "2026-09-06", numNoches: 3, temporadas, netoPorTemporada, hoy: HOY });
    assert.equal(r.medicion.candidatas, 1);
    assert.equal(r.desde?.total, 400_000);
    assert.deepEqual(r.desde?.justificacion, { entrada: "2026-09-03", salida: "2026-09-06", noches: 3 });
  });

  test("la tarjeta («desde») y la cotización (liquidación real de esa misma estadía) coinciden en 400.000 antes de extras", () => {
    const desde = desdeEstadiaReal({ desde: "2026-09-03", hasta: "2026-09-06", numNoches: 3, temporadas, netoPorTemporada, hoy: HOY });
    const j = desde.desde!.justificacion;
    const cotizacion = liquidarHotelNochesConTemporadas({ fechaIda: j.entrada, numNoches: j.noches, temporadas, netoPorTemporada, hoy: HOY });
    assert.equal(desde.desde!.total, 400_000);
    assert.equal(cotizacion?.total, 400_000);
    assert.equal(desde.desde!.total, cotizacion?.total);
  });

  test("si ninguna entrada cubre TODAS las noches de la ventana, no se publica «desde» (falla cerrado)", () => {
    // Solo LUN_JUE: una ventana jueves→domingo no tiene ninguna entrada cuyas 3 noches
    // queden completas (viernes/sábado no los cubre nadie) — nunca un precio parcial.
    const r = desdeEstadiaReal({ desde: "2026-09-03", hasta: "2026-09-06", numNoches: 3, temporadas: [LUN_JUE_TEMP], netoPorTemporada, hoy: HOY });
    assert.equal(r.desde, null);
    assert.equal(r.medicion.resultado, "sin_estadia");
  });

  test("ventana más amplia (varias entradas posibles): sigue coincidiendo con la liquidación real noche por noche", () => {
    // Ventana lunes→domingo siguiente (7 entradas posibles de 3 noches); la más barata
    // real es la que arranca lunes (3 noches, todas LUN_JUE a 100.000 = 300.000).
    const r = desdeEstadiaReal({ desde: "2026-08-31", hasta: "2026-09-06", numNoches: 3, temporadas, netoPorTemporada, hoy: HOY });
    assert.equal(r.desde?.total, 300_000);
    assert.equal(r.desde?.justificacion.entrada, "2026-08-31"); // lunes
    const real = liquidarHotelNochesConTemporadas({ fechaIda: r.desde!.justificacion.entrada, numNoches: 3, temporadas, netoPorTemporada, hoy: HOY });
    assert.equal(real?.total, r.desde?.total);
  });

  test("hotelConDiasRestringidos: true solo con vigencias «tarifa» con dias_semana; false si todas son «todos los días»", () => {
    assert.equal(hotelConDiasRestringidos(temporadas), true);
    assert.equal(hotelConDiasRestringidos([temporada({ nombre: "SIEMPRE" })]), false);
    assert.equal(hotelConDiasRestringidos([]), false);
  });

  test("«noche más barata × noches» (el camino viejo) falla cerrado para una vigencia dias_semana-restringida — nunca un «desde» aproximado", () => {
    // Antes de esta corrección esto habría dado un número (p.ej. 300.000 = 100.000×3, ignorando el
    // viernes/sábado a 150.000) — ahora bailea a null, igual que ya hacía para hoteles con grupos.
    assert.equal(liquidarHotelMasBarato({ desde: "2026-09-03", hasta: "2026-09-06", numNoches: 3, temporadas, netoPorTemporada, hoy: HOY }), null);
    assert.equal(liquidarHotelMasBaratoConTemporada({ desde: "2026-09-03", hasta: "2026-09-06", numNoches: 3, temporadas, netoPorTemporada, hoy: HOY }), null);
  });

  test("sin dias_semana en ninguna vigencia, «noche más barata × noches» sigue funcionando igual que siempre", () => {
    const siempre = temporada({ nombre: "SIEMPRE" });
    const r = liquidarHotelMasBarato({ desde: "2026-09-01", hasta: "2026-09-10", numNoches: 3, temporadas: [siempre], netoPorTemporada: { SIEMPRE: 90_000 }, hoy: HOY });
    assert.equal(r, 270_000);
  });
});
