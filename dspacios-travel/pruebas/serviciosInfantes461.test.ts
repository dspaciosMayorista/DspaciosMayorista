// #461 (ronda 19, R19-1) — redondeo POR PERSONA de todo servicio obligatorio por persona TAMBIÉN con infantes (decisión confirmada por el dueño para ventas NUEVAS).
// Antes: con infantes > 0 el servicio se redondeaba sobre el TOTAL de la línea, así que dos adultos (costo 10.000, MK 20 %) vendían 26.000 y al agregar un infante GRATIS bajaban a 25.000; un infante de 4.400 daba 31.000 en vez de 32.000.
// Ahora: adultos/niños que pagan e infantes se precian POR SEPARADO con su tarifa aplicable (misma duración), cada uno con el redondeo por persona del programa, y NUNCA se promedian sus costos.
// Tarifa de infante: explícita 0 = gratis · explícita > 0 = esa tarifa · AUSENTE (null) = la del adulto (semántica de siempre de `costoServicioContrato`). Opcionales y por grupo conservan su redondeo de línea.
import { test } from "node:test";
import assert from "node:assert/strict";
import { liquidarServiciosPrograma, type ServicioCatalogo, type TarifasServicio } from "../lib/programas/serviciosAdicionales461.ts";
import { pvpPrograma } from "../lib/calc/programaPrecio.ts";

type Over = { moneda?: string; fee?: number; categoria?: string; liquidacion?: string | null; precio?: number; infante?: number | null; origen?: "obligatorio" | "opcional"; modo?: "persona" | "grupo"; grupos?: { pax_desde: number; pax_hasta: number; precio: number; temporada: string }[] };
function liquidar(o: Over, adultos: number, infantes: number, noches = 3) {
  const moneda = o.moneda ?? "COP";
  const cat: ServicioCatalogo = { id: 1, nombre: "Servicio", categoria: o.categoria ?? "tour_traslado", moneda, liquidacion: o.liquidacion ?? null, proveedorId: 6 };
  const tarifas: TarifasServicio = { temporadas: [{ nombre: "GENERAL", fecha_inicio: "2027-01-01", fecha_fin: "2027-12-31", precio_persona: o.modo === "grupo" ? null : (o.precio ?? 10_000), precio_infante: o.infante === undefined ? null : o.infante, recargo_individual: 0 }] as never[], grupos: (o.grupos ?? []) as never[] };
  return liquidarServiciosPrograma({
    programa: { moneda, pct_mk: 0.2, pct_fee_tarjeta: o.fee ?? 0, modo_precio_matriz: "pvp_proveedor", asistencia_medica_dia: 0 },
    configs: [{ servicioId: 1, origen: o.origen ?? "obligatorio", modo: o.modo ?? "persona" }], seleccion: o.origen === "opcional" ? [1] : [],
    catalogo: new Map([[1, cat]]), tarifas: new Map([[1, tarifas]]), fechaViaje: new Date("2027-03-15T00:00:00"), nochesViaje: noches, paxConSilla: adultos, infantes, hoy: "2026-12-17",
  });
}
const unaPersona = (moneda: string, fee: number, costo: number) => pvpPrograma(costo, { pctMk: 0.2, pctFee: fee, asistenciaDia: 0, dias: 0, moneda });
const total = (r: ReturnType<typeof liquidar>) => { assert.ok(r.ok, r.ok ? "" : r.error); return r; };

test("REPRODUCCIÓN: dos adultos 26.000; con un infante GRATIS (tarifa explícita 0) siguen en 26.000 (antes bajaban a 25.000)", () => {
  assert.equal(total(liquidar({ infante: 0 }, 2, 0)).totalPvp, 26_000);
  const r = total(liquidar({ infante: 0 }, 2, 1));
  assert.equal(r.totalPvp, 26_000, "el infante gratis no cambia lo que pagan los adultos");
  assert.equal(r.totalCosto, 20_000, "costo con el proveedor: solo los dos adultos");
});

test("REPRODUCCIÓN: infante de 4.400 → 26.000 + 6.000 = 32.000 (antes 31.000); cada uno con su tarifa y su redondeo por persona", () => {
  const r = total(liquidar({ infante: 4_400 }, 2, 1));
  assert.equal(r.totalPvp, 32_000);
  assert.equal(r.totalCosto, 24_400, "20.000 de adultos + 4.400 del infante, sin promediar");
  assert.equal(r.lineas.length, 1);
  assert.equal(r.lineas[0].paxConSilla, 2); assert.equal(r.lineas[0].infantes, 1);
});

test("tarifa de infante IGUAL a la del adulto (explícita) y AUSENTE (null): el infante paga como adulto → 13.000 por persona", () => {
  assert.equal(total(liquidar({ infante: 10_000 }, 2, 1)).totalPvp, 39_000, "explícita = adulto");
  assert.equal(total(liquidar({ infante: null }, 2, 1)).totalPvp, 39_000, "ausente = la del adulto (semántica histórica)");
  assert.equal(total(liquidar({ infante: null }, 2, 1)).totalCosto, 30_000);
});

test("varios infantes y niños que pagan: adultos+niños por un lado, infantes por otro (3 pagan + 2 infantes de 4.400 → 3×13.000 + 2×6.000 = 51.000)", () => {
  const r = total(liquidar({ infante: 4_400 }, 3, 2));
  assert.equal(r.totalPvp, 51_000);
  assert.equal(r.totalCosto, 30_000 + 8_800);
});

test("sin infantes: igual que antes (2 adultos 26.000; 3 adultos 39.000)", () => {
  assert.equal(total(liquidar({ infante: 4_400 }, 2, 0)).totalPvp, 26_000);
  assert.equal(total(liquidar({ infante: 4_400 }, 3, 0)).totalPvp, 39_000);
});

test("COP y USD con fee distinto de 0: cada persona con pvpPrograma de SU costo (redondeo del programa), multiplicado por quienes pagan", () => {
  for (const [moneda, fee, adulto, infante] of [["COP", 0.03, 10_000, 4_400], ["USD", 0, 10, 4.4], ["USD", 0.05, 10, 4.4]] as const) {
    const r = total(liquidar({ moneda, fee, precio: adulto, infante }, 2, 1));
    const esperado = 2 * unaPersona(moneda, fee, adulto) + unaPersona(moneda, fee, infante);
    assert.equal(r.totalPvp, Math.round(esperado * 100) / 100, `${moneda} fee ${fee}`);
    assert.equal(r.totalCosto, 2 * adulto + infante);
    assert.ok(Math.abs(r.lineas[0].feeBancario - Math.round(r.totalPvp * fee * 100) / 100) < 0.011);
  }
  assert.equal(total(liquidar({ moneda: "USD", precio: 10, infante: 4.4 }, 2, 1)).totalPvp, 32, "USD 13 + 13 + 6 (al dólar entero hacia arriba)");
});

test("asistencia OBLIGATORIA por día con tarifa de infante: 3 noches → 4 días; adulto 40.000 → 50.000, infante 5.000×4 → 25.000", () => {
  const r = total(liquidar({ categoria: "asistencia", liquidacion: "dia", precio: 10_000, infante: 5_000 }, 2, 1, 3));
  assert.equal(r.totalPvp, 100_000 + 25_000);
  assert.equal(r.totalCosto, 80_000 + 20_000);
});

test("noches adicionales: servicio por noche con 5 noches (3 + 2 adicionales): factor 5 para adultos e infantes por igual", () => {
  const r = total(liquidar({ liquidacion: "noche", precio: 10_000, infante: 4_400 }, 2, 1, 5));
  assert.equal(r.totalPvp, 2 * 63_000 + 28_000, "adulto 10.000×5 = 50.000 → 62.500 → 63.000; infante 4.400×5 = 22.000 → 27.500 → 28.000 (al millar hacia arriba)");
  assert.equal(r.totalCosto, 100_000 + 22_000);
});

test("OPCIONAL y POR GRUPO conservan su redondeo de siempre (sobre el total de la línea), con infantes o sin ellos", () => {
  assert.equal(total(liquidar({ origen: "opcional", infante: 0 }, 2, 1)).totalPvp, 25_000, "opcional: 20.000 / 0,8 = 25.000 sobre el total");
  const g = total(liquidar({ modo: "grupo", grupos: [{ pax_desde: 1, pax_hasta: 9, precio: 50_000, temporada: "GENERAL" }] }, 2, 1));
  assert.equal(g.totalCosto, 50_000);
  assert.equal(g.totalPvp, 63_000, "50.000 / 0,8 = 62.500 → 63.000: un solo precio por el grupo");
});

test("ganancia y participación del aliado se calculan sobre la venta nueva: ganancia = venta − costo − fee (por línea), sin tocar la obligación con el proveedor", () => {
  const r = total(liquidar({ infante: 4_400, fee: 0.03 }, 2, 1));
  const l = r.lineas[0];
  assert.equal(l.costo, 24_400);
  assert.equal(l.ganancia, Math.round((l.pvp - l.costo - l.feeBancario) * 100) / 100);
  assert.equal(r.totalGanancia, l.ganancia);
});
