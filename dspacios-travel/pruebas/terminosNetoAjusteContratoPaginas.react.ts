// (ronda dic-2026, 4ª y 5ª vuelta, instrucción del dueño) — el efecto NETO del ajuste de redondeo (#120) debe
// conectarse a las páginas REALES de contrato (interna `/contrato/[numero]` y compartida `/c/[token]`), usando
// los términos congelados de la venta EN EL SERVIDOR (`terminosNetoAjusteDeContrato` — ver
// lib/contrato/netoContrato.server.ts). Estas pruebas llaman el export por defecto de cada página con un
// cliente Supabase falso, para probar el cableado de punta a punta — no solo la función pura.
//
// Tres escenarios reales (5ª vuelta — el plan se resuelve por `contrato_uid`, nunca por `numero_contrato`, y
// sin plan vinculado la regla se INFIERE de la evidencia guardada, nunca se asume "actual" a ciegas):
//   · HISTÓRICO sin plan vinculado (nace directo en `aliados_b2b`, sin `comision_plan`): la evidencia
//     guardada (`ventas.comision_b2b`, `aliados_b2b.base_comision/pct_comision`) coincide con la regla VIEJA
//     (al dólar entero) y NO con la nueva (al centavo) — 2 adultos a USD 90 PVP (180), BNC USD 101, comisión
//     20 %. Con ajuste +USD 2 (PVP 182): tarifa $82, total $166. Con ajuste −USD 2 (PVP 178): tarifa $82,
//     total $163 (asimetría correcta del redondeo de la comisión al dólar entero).
//   · CONVERTIDO desde una cotización histórica: SÍ tiene plan vinculado por `contrato_uid`, con
//     `redondeo_regla = 'historica'` — mismos importes que el caso anterior (prueba que el plan, cuando
//     existe, manda sobre la evidencia).
//   · NUEVO en USD (sin plan, evidencia al centavo): la comisión guardada coincide con la regla NUEVA
//     (al centavo) — los valores esperados se calculan con las MISMAS funciones puras que usa el documento
//     (`efectosAjusteRedondeoNeto`/`valoresNetosDocumento`/`plegarAjusteRedondeoNetoValores`), para no
//     adivinar la aritmética a mano: si el servidor resolviera "historica" por error, no coincidiría.
//   · (6ª vuelta) EMPATE sin plan vinculado: 2 adultos, PVP 180,00 (178,00 de habitación + ajuste +2,00),
//     BNC 0, comisión 20 % — la comisión FINAL (con el ajuste ya incluido) es 36,00 EN AMBAS reglas (180×20 %
//     = 36 exacto, no hay fracción de centavo que distinguirlas) y el NETO final también empata en 144,00 —
//     la evidencia aritmética por sí sola no alcanza. Se distingue por la evidencia COMPLEMENTARIA
//     persistida: `cotizaciones.payload.b2bAsistido.regla_ordinaria` de la cotización de carrito que originó
//     el contrato (`ventas.cotizacion_origen_id`). Histórico (campo ausente): tarifa por adulto USD 71,00.
//     Nuevo (campo "actual"): tarifa por adulto USD 71,20. El TOTAL de la fila es el MISMO en ambos (144,00)
//     — solo la tarifa por adulto delata la regla, porque la comisión SIN el ajuste (178×20 % = 35,60) sí
//     difiere: histórica redondea a 36 (igual que con ajuste, sin filtrar nada hacia el total) y actual se
//     queda en 35,60 exacto.
//   · (7ª vuelta) EMPATE sin plan NI cotización de origen (contrato DIRECTO, reserva del tarifario sin
//     carrito detrás): mismos números que el EMPATE anterior (tarifa 71,00/71,20, total 144,00 en ambos),
//     pero sin ninguna evidencia de cotización — la única pista persistida es `ventas.created_at` contra el
//     corte `public.corte_regla_ordinaria.fijado_en` (fijado una sola vez al aplicar la 351). Anterior o
//     igual al corte ⇒ histórico; posterior ⇒ nuevo.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import nodeModule from "node:module";
import { AGENCIA_PRUEBA } from "./support/agenciaPrueba.ts";
import { efectosAjusteRedondeoNeto, plegarAjusteRedondeoNetoValores } from "../lib/contrato/plegarAjusteRedondeo.ts";
import { valoresNetosDocumento } from "../lib/contrato/valoresNetosDocumento.ts";
import type { TerminosLiquidacionNeto } from "../lib/contrato/efectoAjusteRedondeoNeto.ts";

type ResolveHook = (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
const datos = (src: string) => `data:text/javascript,${encodeURIComponent(src)}`;
const MINIMOS: Record<string, string> = {
  "next/navigation": 'export function notFound() { throw new Error("NOT_FOUND"); }',
  "next/link": "export default function Link(p) { return p.children ?? null; }",
  "server-only": "export {}",
  "next/cache": "export function revalidatePath() {} export function revalidateTag() {}",
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    const src = MINIMOS[specifier];
    if (src != null) return { url: datos(src), shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://dummy.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "dummy-anon";
process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy-service";

const DESCRIPCION_AJUSTE_REDONDEO = "Ajuste de redondeo del reparto del hotel";
const NUMERO = "DTM-0001";
const CONTRATO_UID = "c0ntrat0-uid-0001-0000-000000000001";

/** Comisión ordinaria al DÓLAR ENTERO (regla histórica) — espejo manual mínimo, solo para armar la evidencia de los fixtures. */
const ordinariaHistorica = (pvp: number, bnc: number, pct: number) => Math.round((pvp - bnc) * pct);
/** Comisión ordinaria al CENTAVO (regla actual, USD) — ídem, para la evidencia del caso NUEVO. */
const ordinariaActual = (pvp: number, bnc: number, pct: number) => Math.round((pvp - bnc) * pct * 100) / 100;

type Escenario = {
  nombre: string;
  /** `comision_plan` vinculado por `contrato_uid` (plan real) — null = sin plan, decide por evidencia. */
  plan: { redondeo_regla: string } | null;
  /** Evidencia guardada cuando NO hay plan: comisión ordinaria (sin participación, aquí siempre 0 recobro). */
  comisionOrdinariaGuardada: (pvpConAjuste: number) => number;
  baseComision: (pvpConAjuste: number) => number;
  /** Totales esperados por ajuste, o `null` para calcularlos con el oráculo puro (caso NUEVO). */
  esperado: Record<"166" | "163", { tarifa: number; total: number } | null>;
};

const BNC = 101;
const PCT = 0.2;
const PVP_BASE = 180; // 2 adultos × 90

const ESCENARIOS: Escenario[] = [
  {
    nombre: "HISTÓRICO sin plan vinculado (evidencia: comisión al dólar entero)",
    plan: null,
    comisionOrdinariaGuardada: (pvp) => ordinariaHistorica(pvp, BNC, PCT),
    baseComision: (pvp) => pvp - BNC,
    esperado: { "166": { tarifa: 82, total: 166 }, "163": { tarifa: 82, total: 163 } },
  },
  {
    // El contrato real se liquidó con la regla histórica (lo que de verdad cobró el aliado): mismo importe
    // exigible que el escenario 1. Lo que prueba este escenario es que, HABIENDO plan, la regla sale de ÉL
    // (nunca de la evidencia/inferencia) — por eso el plan vinculado basta para decidir, sin depender de que
    // la evidencia "coincida" con nada.
    nombre: "CONVERTIDO desde cotización histórica (plan vinculado por contrato_uid, redondeo_regla='historica')",
    plan: { redondeo_regla: "historica" },
    comisionOrdinariaGuardada: (pvp) => ordinariaHistorica(pvp, BNC, PCT),
    baseComision: (pvp) => pvp - BNC,
    esperado: { "166": { tarifa: 82, total: 166 }, "163": { tarifa: 82, total: 163 } },
  },
  {
    nombre: "NUEVO en USD (sin plan, evidencia: comisión al centavo)",
    plan: null,
    comisionOrdinariaGuardada: (pvp) => ordinariaActual(pvp, BNC, PCT),
    baseComision: (pvp) => pvp - BNC,
    esperado: { "166": null, "163": null }, // se calculan con el oráculo puro más abajo
  },
];

function ventaRow(
  totalExigible: number, comisionB2b: number, contratoUid: string | null,
  impuesto = BNC, cotizacionOrigenId: number | null = null, createdAt: string | null = null,
) {
  return {
    numero_contrato: NUMERO, cliente: "Cliente Prueba", cliente_documento: "1", cliente_direccion: null, cliente_telefono: null,
    asesor: "Asesor", asesor_firma_nombre: "Asesor", asesor_firma_cargo: "Asesor/a", asesor_firma_cc: null, asesor_firma_tel: null,
    estado: "confirmado", fecha_emision: "2026-12-01", fecha_salida: "2027-06-10", pax: 2, plan_nombre: null, tours_traslados: null, asistencia_medica: null,
    moneda: "USD", tenant: "mayorista", tipo_asesor: "agencia", agencia_nombre: "Agencia Uno", freelance_nombre: null,
    // `ventas.precio_venta`: el total exigible NETO (misma convención que escribe la conversión real); las
    // columnas que `ventas_basica` excluye (impuesto/modo_compra/comision_estado/recobro_*) van en la MISMA
    // fila: el cliente falso no proyecta columnas, solo filas, igual que los demás arneses de este repo.
    precio_venta: totalExigible, impuesto, modo_compra: "neta", comision_estado: "descontada", recobro_total: 0, recobro_aliado: 0,
    share_token: "tok-contrato-1", contrato_uid: contratoUid, comision_b2b: comisionB2b, cotizacion_origen_id: cotizacionOrigenId,
    created_at: createdAt,
  };
}

const itemsFixture = (ajuste: number) => [
  { id: 1, numero_contrato: NUMERO, modo_precio: "por_persona", valor_total: null, descripcion: "1 hab Doble (2 pax) · Estandar / PAM", adultos: 2, ninos: 0, tarifa_adulto: 90, tarifa_nino: 0, orden: 0 },
  { id: 202, numero_contrato: NUMERO, modo_precio: "por_persona", valor_total: null, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, ninos: 0, tarifa_adulto: ajuste, tarifa_nino: 0, orden: 202 },
];

function fakeSb(
  venta: ReturnType<typeof ventaRow>,
  items: ReturnType<typeof itemsFixture>,
  aliadoB2b: { pct_comision: number; base_comision: number },
  plan: { redondeo_regla: string } | null,
  cotizacion: { payload: { b2bAsistido?: { regla_ordinaria?: string } } } | null = null,
  corte: { fijado_en: string } | null = null,
) {
  const fila = (tabla: string): unknown => {
    if (tabla === "usuarios") return { rol: "administracion" };
    if (tabla === "ventas" || tabla === "ventas_basica") return venta;
    if (tabla === "aliados_b2b") return aliadoB2b;
    if (tabla === "comision_plan") return plan;
    if (tabla === "cotizaciones") return cotizacion;
    if (tabla === "corte_regla_ordinaria") return corte;
    return null;
  };
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
    rpc: async () => { throw new Error("rpc no debería llamarse: el rol administracion ya autoriza el contrato completo"); },
    from: (tabla: string) => {
      const b: Record<string, unknown> = {};
      Object.assign(b, {
        select: () => b, eq: () => b, order: () => b, limit: () => b,
        maybeSingle: async () => ({ data: fila(tabla), error: null }),
        single: async () => ({ data: fila(tabla), error: null }),
        then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
          Promise.resolve({ data: tabla === "contrato_items" ? items : [], error: null }).then(ok, ko),
      });
      return b;
    },
  };
}

mock.module("@/lib/reservar/alojamientoBernaloDocumento", { namedExports: { habitacionesBernaloDeContrato: async () => [] } });
mock.module("@/lib/contrato/resumenPreciosContrato", { namedExports: { leerResumenContrato: async () => null } });
mock.module("@/lib/contrato/acuerdoMinimo", { namedExports: { cargarAcuerdoMinimo: async () => ({ estado: "ninguno" }) } });
mock.module("@/lib/tenant.server", { namedExports: { agenciaDe: async () => AGENCIA_PRUEBA } });

let filaVenta: ReturnType<typeof ventaRow> = ventaRow(164, 16, null);
let filaItems: ReturnType<typeof itemsFixture> = itemsFixture(0);
let filaAliado = { pct_comision: PCT, base_comision: 79 };
let filaPlan: { redondeo_regla: string } | null = null;
let filaCotizacion: { payload: { b2bAsistido?: { regla_ordinaria?: string } } } | null = null;
let filaCorte: { fijado_en: string } | null = { fijado_en: "2026-12-01T00:00:00.000Z" };
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => fakeSb(filaVenta, filaItems, filaAliado, filaPlan, filaCotizacion, filaCorte) } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => fakeSb(filaVenta, filaItems, filaAliado, filaPlan, filaCotizacion, filaCorte) } });

const { default: ContratoImprimiblePage } = await import("../app/contrato/[numero]/page.tsx");
const { default: ContratoPublicoPage } = await import("../app/c/[token]/page.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");

const NBSP = new RegExp(String.fromCharCode(160), "g");
const limpiar = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(NBSP, " ").replace(/\s+/g, " ");
const numUSD = (s: string) => Number(s.replace(/[^0-9.]/g, ""));
const filasTabla = (html: string) => {
  const tabla = html.split("<table").find((x) => x.includes("Tarifa Adulto")) ?? "";
  return [...tabla.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((m) => [...m[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => limpiar(c[1]).trim())).filter((f) => f.length > 0);
};

/** Oráculo puro: mismas funciones que el documento, para no adivinar a mano el fold cuando no divide exacto. */
function esperadoOraculo(ajuste: number, regla: "historica" | "actual"): { tarifa: number; total: number } {
  const pvpConAjuste = PVP_BASE + ajuste;
  const terminos: TerminosLiquidacionNeto = { impuesto: BNC, pct: PCT, modoCompra: "neta", moneda: "USD", regla };
  const items = itemsFixture(ajuste);
  const efectos = efectosAjusteRedondeoNeto(items, 1, PVP_BASE, terminos);
  const ordinariaSinAjuste = regla === "historica" ? ordinariaHistorica(PVP_BASE, BNC, PCT) : ordinariaActual(PVP_BASE, BNC, PCT);
  const netoSinAjuste = PVP_BASE - ordinariaSinAjuste;
  const valores = valoresNetosDocumento([items[0]], netoSinAjuste);
  if (!valores) throw new Error("oráculo: valoresNetosDocumento devolvió null");
  const plegados = plegarAjusteRedondeoNetoValores(items, valores, efectos);
  const v = plegados.get(1);
  if (!v) throw new Error("oráculo: sin fila plegada para la habitación");
  void pvpConAjuste;
  // Redondea a centavo: el documento muestra/parsea texto ya redondeado, y los pasos intermedios (resta de
  // dos redondeos exactos) pueden dejar ruido binario (ej. 165,79999999999998 en vez de 165,80 exacto).
  const centavos = (n: number) => Math.round(n * 100) / 100;
  return { tarifa: centavos(v.tarifaAdulto), total: centavos(v.total) };
}

const RUTAS: [string, (ajuste: number, totalExigible: number, comisionB2b: number, contratoUid: string | null, aliado: typeof filaAliado, plan: typeof filaPlan) => Promise<unknown>][] = [
  ["interna (/contrato/[numero])", async (ajuste, totalExigible, comisionB2b, contratoUid, aliado, plan) => {
    filaVenta = ventaRow(totalExigible, comisionB2b, contratoUid);
    filaItems = itemsFixture(ajuste);
    filaAliado = aliado;
    filaPlan = plan;
    return ContratoImprimiblePage({ params: Promise.resolve({ numero: NUMERO }) });
  }],
  ["compartida (/c/[token])", async (ajuste, totalExigible, comisionB2b, contratoUid, aliado, plan) => {
    filaVenta = ventaRow(totalExigible, comisionB2b, contratoUid);
    filaItems = itemsFixture(ajuste);
    filaAliado = aliado;
    filaPlan = plan;
    return ContratoPublicoPage({ params: Promise.resolve({ token: "tok-contrato-1" }) });
  }],
];

for (const [nombreRuta, render] of RUTAS) {
  for (const escenario of ESCENARIOS) {
    for (const [signo, ajuste, clave] of [["positivo", 2, "166"], ["negativo", -2, "163"]] as const) {
      test(`página de contrato ${nombreRuta} — ${escenario.nombre}, ajuste ${signo}`, async () => {
        const pvpConAjuste = PVP_BASE + ajuste;
        const comisionGuardada = escenario.comisionOrdinariaGuardada(pvpConAjuste);
        const totalExigible = pvpConAjuste - comisionGuardada;
        const contratoUid = escenario.plan ? CONTRATO_UID : null;
        const aliado = { pct_comision: PCT, base_comision: escenario.baseComision(pvpConAjuste) };
        const esperado = escenario.esperado[clave] ?? esperadoOraculo(ajuste, "actual");

        const html = renderToStaticMarkup((await render(ajuste, totalExigible, comisionGuardada, contratoUid, aliado, escenario.plan)) as never);
        const t = limpiar(html);
        const filas = filasTabla(html);
        assert.equal(filas.length, 1, `una sola fila (obtenidas ${JSON.stringify(filas)})`);
        const [, adultos, ninos, tarifaAdulto, , totalFila] = filas[0];
        assert.deepEqual([adultos, ninos], ["2", "0"]);
        assert.equal(numUSD(tarifaAdulto), esperado.tarifa, `tarifa por adulto (${escenario.nombre}, ${nombreRuta})`);
        assert.equal(numUSD(totalFila), esperado.total, `total de la fila (${escenario.nombre}, ${nombreRuta})`);
        assert.ok(t.includes(`Total del contrato USD $${esperado.total.toFixed(2).replace(/\.00$/, "")}`) || t.includes(`Total del contrato USD $${esperado.total}`),
          `total general coincide (${escenario.nombre}, ${nombreRuta})`);
      });
    }
  }
}

// ═══ (6ª vuelta) EMPATE en la comisión final: sin plan vinculado, decide la evidencia de la cotización ═══
// 2 adultos, PVP 178,00 de habitación + ajuste +2,00 (PVP con ajuste 180,00), BNC 0, comisión 20 %. La
// comisión CON el ajuste (36,00) y el NETO (144,00) son IDÉNTICOS en ambas reglas — la evidencia aritmética
// (`aliados_b2b`/`ventas.comision_b2b`) por sí sola empata. Se distingue por `cotizaciones.payload.
// b2bAsistido.regla_ordinaria`, vía `ventas.cotizacion_origen_id`.
const PVP_SIN_AJUSTE_EMPATE = 178;
const AJUSTE_EMPATE = 2;
const BNC_EMPATE = 0;
const COTIZACION_ID_EMPATE = 9102;

const itemsEmpateFixture = () => [
  { id: 1, numero_contrato: NUMERO, modo_precio: "por_persona", valor_total: null, descripcion: "1 hab Doble (2 pax) · Estandar / PAM", adultos: 2, ninos: 0, tarifa_adulto: PVP_SIN_AJUSTE_EMPATE / 2, tarifa_nino: 0, orden: 0 },
  { id: 202, numero_contrato: NUMERO, modo_precio: "por_persona", valor_total: null, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, ninos: 0, tarifa_adulto: AJUSTE_EMPATE, tarifa_nino: 0, orden: 202 },
];

const ESCENARIOS_EMPATE: { nombre: string; reglaOrdinaria: string | undefined; tarifaEsperada: number }[] = [
  { nombre: "EMPATE histórico (cotización sin regla_ordinaria ⇒ historica)", reglaOrdinaria: undefined, tarifaEsperada: 71 },
  { nombre: "EMPATE nuevo (cotización con regla_ordinaria='actual')", reglaOrdinaria: "actual", tarifaEsperada: 71.2 },
];

const RUTAS_EMPATE: [string, () => Promise<unknown>][] = [
  ["interna (/contrato/[numero])", async () => ContratoImprimiblePage({ params: Promise.resolve({ numero: NUMERO }) })],
  ["compartida (/c/[token])", async () => ContratoPublicoPage({ params: Promise.resolve({ token: "tok-contrato-1" }) })],
];

for (const [nombreRuta, render] of RUTAS_EMPATE) {
  for (const escenario of ESCENARIOS_EMPATE) {
    test(`página de contrato ${nombreRuta} — ${escenario.nombre}: tarifa USD ${escenario.tarifaEsperada.toFixed(2)}, total USD 144,00`, async () => {
      filaVenta = ventaRow(144, 36, null, BNC_EMPATE, COTIZACION_ID_EMPATE);
      filaItems = itemsEmpateFixture();
      filaAliado = { pct_comision: PCT, base_comision: PVP_SIN_AJUSTE_EMPATE + AJUSTE_EMPATE - BNC_EMPATE };
      filaPlan = null; // sin plan vinculado: la regla sale de la evidencia + la cotización, nunca de un plan.
      filaCotizacion = { payload: { b2bAsistido: escenario.reglaOrdinaria ? { regla_ordinaria: escenario.reglaOrdinaria } : {} } };

      const html = renderToStaticMarkup((await render()) as never);
      const t = limpiar(html);
      const filas = filasTabla(html);
      assert.equal(filas.length, 1, `una sola fila (obtenidas ${JSON.stringify(filas)})`);
      const [, adultos, ninos, tarifaAdulto, , totalFila] = filas[0];
      assert.deepEqual([adultos, ninos], ["2", "0"]);
      assert.equal(numUSD(tarifaAdulto), escenario.tarifaEsperada, `tarifa por adulto (${escenario.nombre}, ${nombreRuta})`);
      assert.equal(numUSD(totalFila), 144, `total de la fila — el MISMO en ambas reglas (${escenario.nombre}, ${nombreRuta})`);
      assert.ok(t.includes("Total del contrato USD $144"), `total general coincide (${escenario.nombre}, ${nombreRuta})`);
    });
  }
}

// ═══ (7ª vuelta) EMPATE sin plan NI cotización de origen (contrato DIRECTO): decide el corte persistido ═══
// MISMOS números que el empate anterior (2 adultos, PVP 178,00 + ajuste +2,00 = 180,00, BNC 0, comisión
// 20 % ⇒ 36,00/NETO 144,00 en ambas reglas) pero SIN `cotizacion_origen_id` — una reserva directa del
// tarifario, sin carrito ni cotización detrás. La única evidencia persistida es `ventas.created_at` contra
// `public.corte_regla_ordinaria.fijado_en` (fijado al aplicar la 351, acá simulado en 2026-12-01).
const CORTE_FIJADO_EN = "2026-12-01T00:00:00.000Z";

const ESCENARIOS_EMPATE_DIRECTO: { nombre: string; creadoEn: string; tarifaEsperada: number }[] = [
  { nombre: "DIRECTO histórico (creado ANTES del corte, sin plan ni cotización)", creadoEn: "2026-11-15T00:00:00.000Z", tarifaEsperada: 71 },
  { nombre: "DIRECTO nuevo (creado DESPUÉS del corte, sin plan ni cotización)", creadoEn: "2026-12-10T00:00:00.000Z", tarifaEsperada: 71.2 },
];

for (const [nombreRuta, render] of RUTAS_EMPATE) {
  for (const escenario of ESCENARIOS_EMPATE_DIRECTO) {
    test(`página de contrato ${nombreRuta} — ${escenario.nombre}: tarifa única USD ${escenario.tarifaEsperada.toFixed(2)}, total USD 144,00`, async () => {
      filaVenta = ventaRow(144, 36, null, BNC_EMPATE, null, escenario.creadoEn);
      filaItems = itemsEmpateFixture();
      filaAliado = { pct_comision: PCT, base_comision: PVP_SIN_AJUSTE_EMPATE + AJUSTE_EMPATE - BNC_EMPATE };
      filaPlan = null; // sin plan vinculado.
      filaCotizacion = null; // sin cotización de carrito — contrato DIRECTO.
      filaCorte = { fijado_en: CORTE_FIJADO_EN };

      const html = renderToStaticMarkup((await render()) as never);
      const t = limpiar(html);
      const filas = filasTabla(html);
      assert.equal(filas.length, 1, `una sola fila (obtenidas ${JSON.stringify(filas)}) — el ajuste se refleja SOLO en el total de la fila, nunca como fila propia`);
      const [, adultos, ninos, tarifaAdulto, , totalFila] = filas[0];
      assert.deepEqual([adultos, ninos], ["2", "0"]);
      assert.equal(numUSD(tarifaAdulto), escenario.tarifaEsperada, `tarifa ÚNICA por adulto (${escenario.nombre}, ${nombreRuta})`);
      assert.equal(numUSD(totalFila), 144, `total de la fila — el MISMO en ambas reglas (${escenario.nombre}, ${nombreRuta})`);
      assert.ok(t.includes("Total del contrato USD $144"), `total general coincide (${escenario.nombre}, ${nombreRuta})`);
    });
  }
}
