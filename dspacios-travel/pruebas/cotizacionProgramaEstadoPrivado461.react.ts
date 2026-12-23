// #461 (corrección Codex, dic-2026) — defecto real: `app/cotizacion/[id]/page.tsx` (la ruta PRIVADA) nunca pasaba `estadoCotizacion` a
// `ContratoDocumento`, así que una cotización de Programa ya CONVERTIDA (o vencida/descartada) seguía mostrando "COTIZACIÓN VIGENTE" /
// "Vigente" ahí, mientras `app/cot/[token]/page.tsx` (la ruta COMPARTIDA) sí calculaba el estado real a partir de `cot.numero_contrato`/
// `cot.estado`/vigencia. La consulta privada tampoco seleccionaba `numero_contrato`.
//
// Esta prueba ejecuta las DOS rutas REALES (no renderiza `ContratoDocumento` con props armadas a mano) con un cliente Supabase falso,
// variando SOLO `estado`/`numero_contrato`/`vigencia_hasta` de la fila de `cotizaciones`, y compara el texto renderizado de ambas.
import { describe, test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import nodeModule from "node:module";

type ResolveHook = (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
const MINIMOS: Record<string, string> = {
  "next/navigation": 'export function notFound() { throw new Error("NOT_FOUND"); }',
  "next/link": "export default function Link(p) { return p.children ?? null; }",
  "@/lib/cotizacion/comparativaDocumento": "export const PaginaImprimibleComparativa = () => null; export const paginaPublicaComparativa = async () => null;",
  "@/lib/supabase/server": "export const createClient = async () => globalThis.__estadoCot461.fakeSb();",
  "@/lib/supabase/admin": "export const createAdminClient = () => globalThis.__estadoCot461.fakeSb();",
  "@/lib/cotizacion/acceso": "export const contextoCotizacion = async () => globalThis.__estadoCot461.contexto(); export const autorizaTenant = (ctx, t) => globalThis.__estadoCot461.autoriza(ctx, t);",
  // `InteresCotizacionPrograma` (renderizado por la ruta compartida cuando estado==='abierta') importa estáticamente el archivo GIGANTE de Server
  // Actions de reservar — fuera de alcance de esta prueba (no se ejercita el botón «Me interesa» en sí, ya cubierto en otra parte): se stubea solo
  // el export que necesita, para no arrastrar sus dependencias pesadas al harness.
  "@/app/(dashboard)/dashboard/reservar/actions": "export async function registrarInteresCotizacionPrograma() { return { ok: true, estado: 'registrado', origen: 'visitante' }; } export async function resolverOrigenInteresCotizacionPrograma() { return 'visitante'; }",
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    const src = MINIMOS[specifier];
    if (src != null) return { url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

type Fila = {
  codigo: string; detalle: unknown; vigencia_hasta: string | null; tipo: string; payload: Record<string, unknown>;
  created_at: string; tenant: string; modo: string | null; estado: string; numero_contrato: string | null; fecha_salida?: string;
};

const AGENCIA = { tenant: "mayorista", rnt: "RNT-777", razon_social: "Razón Social Prueba", nit: "NIT-1", correo: "a@x.test", banco: "Banco", tipo_cuenta: "Ahorros", numero_cuenta: "CTA-1" };

// Mismo venta/items para las 4 variantes de estado: solo cambia estado/numero_contrato/vigencia_hasta — así cualquier diferencia de
// render en el total/pax es una regresión real, no un efecto de la fila.
const DETALLE = {
  venta: { numero_contrato: "", cliente: "Cliente Prueba E461", cliente_documento: "123", cliente_telefono: "300", cliente_direccion: null, estado: "pendiente", tipo_paquete: "programa", fecha_emision: "2030-02-01", fecha_salida: "2030-03-01", pax: 2, plan_nombre: "Programa Prueba E461", moneda: "COP", tenant: "mayorista" },
  pasajeros: [], hoteles: [], vuelos: [],
  items: [{ id: 1, numero_contrato: "", descripcion: "Paquete Turístico Programa Prueba E461", adultos: 2, ninos: 0, tarifa_adulto: 1000000, tarifa_nino: 0, orden: 1, modo_precio: "pax", valor_total: 2000000 }],
};

function fila(over: Partial<Fila>): Fila {
  return { codigo: "C-9", detalle: DETALLE, vigencia_hasta: "2030-02-20", tipo: "programa", payload: {}, created_at: "2030-01-01", tenant: "mayorista", modo: null, estado: "abierta", numero_contrato: null, ...over };
}

const estado: { fila: Fila } = { fila: fila({}) };

function fakeSb() {
  return {
    from: (tabla: string) => {
      let filtro: string | null = null;
      const q = {
        select: () => q,
        order: () => q,
        eq: (_c: string, v: string) => { filtro = v; return q; },
        maybeSingle: async () => {
          if (tabla === "cotizaciones") return { data: estado.fila, error: null };
          if (tabla === "agencias") return { data: { ...AGENCIA, tenant: String(filtro) }, error: null };
          return { data: null, error: null };
        },
      };
      return q;
    },
    storage: { from: () => ({ download: async () => ({ data: null, error: { message: "no logo" } }) }) },
  };
}

const { autorizaTenant } = await import("../lib/cotizacion/accesoPuro.ts");
(globalThis as unknown as { __estadoCot461: unknown }).__estadoCot461 = {
  fakeSb,
  contexto: async () => ({ ok: true, superadmin: false, tenant: "mayorista" }),
  autoriza: autorizaTenant,
};

const privada = (await import("../app/cotizacion/[id]/page.tsx")).default as (a: { params: Promise<{ id: string }> }) => Promise<unknown>;
const compartida = (await import("../app/cot/[token]/page.tsx")).default as (a: { params: Promise<{ token: string }> }) => Promise<unknown>;
const { renderToStaticMarkup } = await import("react-dom/server");

const html = async (p: Promise<unknown>) => renderToStaticMarkup((await p) as never).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

beforeEach(() => { estado.fila = fila({}); });

describe("defecto real corregido: la ruta PRIVADA (/cotizacion/[id]) refleja el MISMO estado que la COMPARTIDA (/cot/[token])", () => {
  test("CONVERTIDA (numero_contrato vinculado): ambas rutas muestran 'Convertida' y el número del contrato — antes la privada mostraba 'Vigente'", async () => {
    estado.fila = fila({ estado: "convertida", numero_contrato: "DTM-9001" });
    const priv = await html(privada({ params: Promise.resolve({ id: "1" }) }));
    const compart = await html(compartida({ params: Promise.resolve({ token: "tok" }) }));
    for (const [nombre, texto] of [["privada", priv], ["compartida", compart]] as const) {
      assert.match(texto, /COTIZACIÓN CONVERTIDA/, `${nombre}: debe decir CONVERTIDA`);
      assert.match(texto, /DTM-9001/, `${nombre}: debe mostrar el número de contrato`);
      assert.match(texto, /Convertida en contrato/, `${nombre}: el Pill de estado debe decir 'Convertida en contrato'`);
      assert.doesNotMatch(texto, /COTIZACIÓN VIGENTE/, `${nombre}: NO debe decir VIGENTE`);
      // Cantidades/tarifa/total preservados pese al cambio de estado: 2 adultos, tarifa $1.000.000, total $2.000.000, en la fila del paquete Y en su tabla de detalle.
      assert.match(texto, /Paquete Turístico Adultos \(2\) · tarifa \$ 1\.000\.000/, `${nombre}: fila del paquete (pax/tarifa) preservada`);
      assert.match(texto, /Paquete Turístico 2 0 \$ 1\.000\.000 \$ 0 \$ 2\.000\.000/, `${nombre}: tabla de detalle (adultos/niños/tarifas/total) preservada`);
    }
  });

  test("CONVERTIDA por estado (sin numero_contrato explícito en esta fila): igual tratamiento que por número vinculado", async () => {
    estado.fila = fila({ estado: "convertida", numero_contrato: null });
    const priv = await html(privada({ params: Promise.resolve({ id: "1" }) }));
    const compart = await html(compartida({ params: Promise.resolve({ token: "tok" }) }));
    for (const texto of [priv, compart]) {
      assert.match(texto, /COTIZACIÓN CONVERTIDA/);
      assert.match(texto, /en contrato\./); // sin número: "...en contrato." (genérico, nunca inventado)
    }
  });

  test("DESCARTADA: ambas rutas coinciden, ninguna la muestra como vigente", async () => {
    estado.fila = fila({ estado: "descartada", numero_contrato: null });
    const priv = await html(privada({ params: Promise.resolve({ id: "1" }) }));
    const compart = await html(compartida({ params: Promise.resolve({ token: "tok" }) }));
    for (const texto of [priv, compart]) {
      assert.match(texto, /Descartada/);
      assert.doesNotMatch(texto, /COTIZACIÓN VIGENTE/);
      assert.doesNotMatch(texto, /COTIZACIÓN CONVERTIDA/);
    }
  });

  test("VENCIDA (vigencia_hasta en el pasado, estado sigue 'abierta'): ambas rutas la muestran vencida, no vigente", async () => {
    estado.fila = fila({ estado: "abierta", numero_contrato: null, vigencia_hasta: "2000-01-01" });
    const priv = await html(privada({ params: Promise.resolve({ id: "1" }) }));
    const compart = await html(compartida({ params: Promise.resolve({ token: "tok" }) }));
    for (const texto of [priv, compart]) {
      assert.match(texto, /Vencida/);
      assert.doesNotMatch(texto, /COTIZACIÓN VIGENTE/);
    }
  });

  test("control ABIERTA (genuinamente vigente): ambas rutas SÍ dicen Vigente/VIGENTE, y preservan cantidades/tarifa/total", async () => {
    estado.fila = fila({ estado: "abierta", numero_contrato: null, vigencia_hasta: "2030-02-20" });
    const priv = await html(privada({ params: Promise.resolve({ id: "1" }) }));
    const compart = await html(compartida({ params: Promise.resolve({ token: "tok" }) }));
    for (const texto of [priv, compart]) {
      assert.match(texto, /COTIZACIÓN VIGENTE/);
      assert.match(texto, /Paquete Turístico Adultos \(2\) · tarifa \$ 1\.000\.000/);
      assert.match(texto, /Paquete Turístico 2 0 \$ 1\.000\.000 \$ 0 \$ 2\.000\.000/);
    }
  });
});
