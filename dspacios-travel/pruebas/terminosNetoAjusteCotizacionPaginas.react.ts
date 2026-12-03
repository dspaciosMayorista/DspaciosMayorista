// (ronda dic-2026, 4ª vuelta, instrucción del dueño) — el efecto NETO del ajuste de redondeo (#120) debe
// conectarse a las páginas REALES de cotización (interna `/cotizacion/[id]` y compartida `/cot/[token]`),
// usando los términos congelados de la venta B2B EN EL SERVIDOR (`payload.b2bAsistido`, releído por
// `terminosNetoAjusteDelDocumento(Publico)` — ver lib/cotizacion/paqueteSnapshotDocumento.ts). Estas pruebas
// llaman el export por defecto de cada página (mismo patrón que pruebas/cotizacionAsistidaB2B102.rutas.react.ts)
// con un cliente Supabase falso, para probar el cableado de punta a punta — no solo la función pura.
//
// Caso: 2 adultos a USD 90 PVP (180), BNC USD 101, comisión 20 %, modalidad NETO. Con ajuste +USD 2 (PVP 182):
// tarifa $82, total $166. Con ajuste −USD 2 (PVP 178): tarifa $82, total $163 (asimetría correcta del redondeo
// de la comisión — ver pruebas/efectoAjusteRedondeoNeto.test.ts).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import nodeModule from "node:module";
import { AGENCIA_PRUEBA } from "./support/agenciaPrueba.ts";

type ResolveHook = (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
const datos = (src: string) => `data:text/javascript,${encodeURIComponent(src)}`;
const MINIMOS: Record<string, string> = {
  "next/navigation": 'export function notFound() { throw new Error("NOT_FOUND"); }',
  "next/link": "export default function Link(p) { return p.children ?? null; }",
  "server-only": "export {}",
  "next/cache": "export function revalidatePath() {} export function revalidateTag() {}",
  // Solo el export de TIPO (no de valor) que ambas páginas importan; no se invoca en este escenario
  // (`cot.modo !== "comparativa"` y nuestro token no es un UUID), pero IMPORTARLO arrastra módulos pesados
  // (server actions con "next/cache"/"server-only") que no hace falta cargar en esta prueba.
  "@/lib/cotizacion/comparativaDocumento": "export const PaginaImprimibleComparativa = () => null; export const paginaPublicaComparativa = async () => null;",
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
const base = { numero_contrato: "X", modo_precio: "por_persona", valor_total: null };

// Términos B2B congelados (`payload.b2bAsistido`, `PlanB2BCotizacion`): BNC 101, comisión 20 %, modalidad NETO.
const planB2B = (pvpConAjuste: number, totalExigible: number) => ({
  version: 1, aliado_id: 1, aliado_nombre: "Aliado Prueba", tipo_asesor: "agencia" as const, modo_compra: "neta" as const, moneda: "USD",
  pvp: pvpConAjuste, impuesto: 101, base: Math.max(0, pvpConAjuste - 101), pct: 0.2, pct_origen: "aliado" as const,
  comision: pvpConAjuste - totalExigible, comision_estado: "descontada" as const, total_exigible: totalExigible,
  lineas: [{ clave: "item-1", pvp: pvpConAjuste, impuesto: 101 }],
  asistido_por: { id: "u1", email: "a@x.test", rol: "venta" as const }, congelado_en: "2026-12-01T00:00:00.000Z",
});

function cotRow(ajuste: number, totalExigible: number) {
  const pvpConAjuste = 180 + ajuste;
  return {
    id: 1, codigo: "COT-1", vigencia_hasta: "2030-01-01", tipo: "carrito", created_at: "2026-12-01", tenant: "mayorista", modo: null, estado: "abierta",
    payload: { b2bAsistido: planB2B(pvpConAjuste, totalExigible) },
    detalle: {
      venta: {
        numero_contrato: "", cliente: "Cliente Prueba", cliente_documento: "1", cliente_direccion: null, cliente_telefono: null,
        asesor: "Asesor", asesor_firma_nombre: "Asesor", asesor_firma_cargo: "Asesor/a", asesor_firma_cc: null, asesor_firma_tel: null,
        estado: "pendiente", fecha_emision: "2026-12-01", fecha_salida: "2027-06-10", pax: 2, plan_nombre: null, tours_traslados: null, asistencia_medica: null,
        moneda: "USD", tenant: "mayorista", tipo_asesor: "agencia", agencia_nombre: "Agencia Uno", freelance_nombre: null, precio_venta: pvpConAjuste,
      },
      pasajeros: [], hoteles: [], vuelos: [],
      items: [
        { ...base, id: 1, descripcion: "1 hab Doble (2 pax) · Estandar / PAM", adultos: 2, ninos: 0, tarifa_adulto: 90, tarifa_nino: 0, orden: 0 },
        { ...base, id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, ninos: 0, tarifa_adulto: ajuste, tarifa_nino: 0, orden: 202 },
      ],
      b2bExterno: { netoTotalExigible: totalExigible },
    },
  };
}

function fakeSb(row: ReturnType<typeof cotRow>) {
  return {
    from: (tabla: string) => {
      const b: Record<string, unknown> = {};
      Object.assign(b, {
        select: () => b, eq: () => b, order: () => b, limit: () => b,
        maybeSingle: async () => ({ data: tabla === "cotizaciones" ? row : null, error: null }),
        single: async () => ({ data: tabla === "cotizaciones" ? row : null, error: null }),
      });
      return b;
    },
  };
}

mock.module("@/lib/cotizacion/acceso", { namedExports: { contextoCotizacion: async () => ({ ok: true, superadmin: true, tenant: "mayorista" }), autorizaTenant: () => true } });
mock.module("@/lib/cotizacion/agenciaCotizacion", { namedExports: { cargarAgenciaDeCotizacion: async () => ({ ok: true, agencia: AGENCIA_PRUEBA }) } });
mock.module("@/lib/aliados/logoServidor", { namedExports: { logoParaDocumentoPorId: async () => null, logoParaDocumentoPorToken: async () => null } });
// `@/lib/cotizacion/comparativaDocumento` NO se mockea: `paginaPublicaComparativa` corta temprano con un token
// que no es UUID (nuestro `token` de prueba) sin tocar la base, y `PaginaImprimibleComparativa` solo se
// INVOCA si `cot.modo === "comparativa"` (nunca en este escenario) — importarlo no ejecuta nada.

let filaActual: ReturnType<typeof cotRow> = cotRow(0, 144);
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => fakeSb(filaActual) } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => fakeSb(filaActual) } });

const { default: CotizacionImprimiblePage } = await import("../app/cotizacion/[id]/page.tsx");
const { default: CotizacionPublicaPage } = await import("../app/cot/[token]/page.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");

const NBSP = new RegExp(String.fromCharCode(160), "g");
const limpiar = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(NBSP, " ").replace(/\s+/g, " ");
const numUSD = (s: string) => Number(s.replace(/[^0-9.]/g, ""));
const filasTabla = (html: string) => {
  const tabla = html.split("<table").find((x) => x.includes("Tarifa Adulto")) ?? "";
  return [...tabla.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((m) => [...m[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => limpiar(c[1]).trim())).filter((f) => f.length > 0);
};

const RUTAS: [string, (ajuste: number, totalExigible: number) => Promise<unknown>][] = [
  ["interna (/cotizacion/[id])", async (ajuste, totalExigible) => {
    filaActual = cotRow(ajuste, totalExigible);
    return CotizacionImprimiblePage({ params: Promise.resolve({ id: "1" }) });
  }],
  ["compartida (/cot/[token])", async (ajuste, totalExigible) => {
    filaActual = cotRow(ajuste, totalExigible);
    return CotizacionPublicaPage({ params: Promise.resolve({ token: "tok-1" }) });
  }],
];

for (const [nombre, render] of RUTAS) {
  for (const [signo, ajuste, totalEsperado] of [["positivo", 2, 166], ["negativo", -2, 163]] as const) {
    test(`página de cotización ${nombre}: BNC USD 101, comisión 20 %, ajuste ${signo} — tarifa NETO $82, total $${totalEsperado}`, async () => {
      const html = renderToStaticMarkup((await render(ajuste, totalEsperado)) as never);
      const t = limpiar(html);
      const filas = filasTabla(html);
      assert.equal(filas.length, 1, `una sola fila (obtenidas ${JSON.stringify(filas)})`);
      const [, adultos, ninos, tarifaAdulto, , totalFila] = filas[0];
      assert.deepEqual([adultos, ninos], ["2", "0"]);
      assert.equal(numUSD(tarifaAdulto), 82, `tarifa por adulto exacta $82 (${nombre})`);
      assert.equal(numUSD(totalFila), totalEsperado, `total de la fila con el efecto REAL de la liquidación B2B (${nombre})`);
      assert.ok(t.includes(`Total del contrato USD $${totalEsperado}`), `total general coincide (${nombre})`);
    });
  }
}
