// #461 (ronda 16) — el aviso «interes_cotizacion_programa» (un visitante anónimo expresó interés en una cotización de Programa) debe ser un tipo de aviso COMPLETO: texto propio en la campana y en la notificación del
// navegador, enlace calculado EN EL SERVIDOR a la cotización real (nunca a un contrato inexistente → 404), y `cotizacion_id` hidratado tanto en lo reciente como en lo recién reclamado.
// Los avisos de soporte de pago y de solicitud de contrato de un aliado no cambian.
// Se ejecuta con npm run test:react (el loader resuelve los imports sin extensión de lib/avisos).
import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

type Fila = { id: number; tipo: string; numero_contrato: string; creado_en: string; leido_en: string | null; cotizacion_id: number | null };
let rol = "venta";
let recientes: Fila[] = [];
let reclamados: Omit<Fila, "leido_en" | "cotizacion_id">[] = [];
const consultas: string[] = [];

mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u-staff" } } }) } }) } });
mock.module("@/lib/supabase/admin", {
  namedExports: {
    createAdminClient: () => ({
      rpc: async (fn: string) => { consultas.push("rpc:" + fn); return { data: reclamados, error: null }; },
      from: (t: string) => {
        if (t === "usuarios") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { rol, activo: true } }) }) }) };
        const api: Record<string, unknown> = {
          select: (cols: string) => { consultas.push("avisos.select:" + cols); return api; },
          eq: () => api, is: () => api, in: (_c: string, ids: number[]) => ({ eq: async () => ({ data: recientes.filter((r) => ids.includes(r.id)).map((r) => ({ id: r.id, cotizacion_id: r.cotizacion_id })) }) }),
          order: () => api, limit: async () => ({ data: recientes }),
          then: (ok: (v: unknown) => unknown) => Promise.resolve({ count: recientes.length }).then(ok),
        };
        return api;
      },
    }),
  },
});

const { sondearAvisos } = await import("../lib/avisos/actions.ts");
const { textoAviso } = await import("../lib/avisos/presentacion.ts");
const interes = (id: number, cot: number | null): Fila => ({ id, tipo: "interes_cotizacion_programa", numero_contrato: "COT-0007", creado_en: "2026-12-16T10:00:00Z", leido_en: null, cotizacion_id: cot });

beforeEach(() => { rol = "venta"; recientes = []; reclamados = []; consultas.length = 0; });

test("texto propio: ni «soporte de pago» ni «contrato» — dice que un visitante mostró interés en la cotización", () => {
  const t = textoAviso("interes_cotizacion_programa", "COT-0007");
  assert.match(t, /interés/i);
  assert.match(t, /cotización COT-0007/);
  assert.doesNotMatch(t, /soporte|pago|contrato/i);
  assert.match(textoAviso("soporte_pago_nuevo", "00-0451"), /Nuevo soporte de pago en el contrato 00-0451/, "sin regresión: soporte de pago");
  assert.match(textoAviso("solicitud_contrato", "C-0042"), /Solicitud de contrato de un aliado: cotización C-0042/, "sin regresión: solicitud de contrato");
});

test("la lista reciente enlaza a la COTIZACIÓN real (no a /dashboard/contratos/<código> que daría 404)", async () => {
  recientes = [interes(9, 77)];
  const r = await sondearAvisos(false);
  assert.equal(r.recientes[0].href, "/dashboard/cotizaciones/77");
  assert.equal(r.recientes[0].tipo, "interes_cotizacion_programa");
});

test("lo reclamado para notificar también enlaza a la cotización: la RPC de reclamo no trae cotizacion_id, se hidrata con UNA consulta acotada a los avisos de cotización reclamados", async () => {
  recientes = [interes(9, 77)];
  reclamados = [{ id: 9, tipo: "interes_cotizacion_programa", numero_contrato: "COT-0007", creado_en: "2026-12-16T10:00:00Z" }];
  const r = await sondearAvisos(true);
  assert.equal(r.nuevos[0].href, "/dashboard/cotizaciones/77");
  assert.equal(consultas.filter((c) => c.startsWith("avisos.select:id, cotizacion_id")).length, 1);
});

test("interés y solicitud de contrato reclamados juntos: UNA sola consulta de hidratación para ambos", async () => {
  recientes = [interes(9, 77), { id: 10, tipo: "solicitud_contrato", numero_contrato: "C-0042", creado_en: "2026-12-16T10:05:00Z", leido_en: null, cotizacion_id: 42 }];
  reclamados = [
    { id: 9, tipo: "interes_cotizacion_programa", numero_contrato: "COT-0007", creado_en: "2026-12-16T10:00:00Z" },
    { id: 10, tipo: "solicitud_contrato", numero_contrato: "C-0042", creado_en: "2026-12-16T10:05:00Z" },
  ];
  const r = await sondearAvisos(true);
  assert.deepEqual(r.nuevos.map((n) => n.href), ["/dashboard/cotizaciones/77", "/dashboard/cotizaciones/42"]);
  assert.equal(consultas.filter((c) => c.startsWith("avisos.select:id, cotizacion_id")).length, 1);
});

test("sin cotizacion_id (dato incompleto) cae al listado de cotizaciones, nunca a un contrato inexistente", async () => {
  recientes = [interes(11, null)];
  const r = await sondearAvisos(false);
  assert.equal(r.recientes[0].href, "/dashboard/cotizaciones");
});

test("soporte de pago: sigue apuntando al contrato, y sin avisos de cotización reclamados no hay consulta extra", async () => {
  recientes = [];
  reclamados = [{ id: 4, tipo: "soporte_pago_nuevo", numero_contrato: "00-0451", creado_en: "2026-12-16T09:00:00Z" }];
  const r = await sondearAvisos(true);
  assert.equal(r.nuevos[0].href, "/dashboard/contratos/00-0451");
  assert.equal(consultas.filter((c) => c.startsWith("avisos.select:id, cotizacion_id")).length, 0);
});
