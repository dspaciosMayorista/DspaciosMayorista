// Resumen B2B — ejecuta la Server Action REAL (`obtenerResumenB2B`) contra un
// cliente de Supabase SIMULADO en memoria (crearClienteFalso, pruebas/
// support/fakeSupabase.ts): nunca toca una base real, pero recorre el código
// de producción tal cual (auth, rol, tenant, las tres consultas paginadas y
// las funciones puras de lib/finanzas/resumenB2B.ts).
//
// Caso central (pedido del dueño): un contrato CONFIRMADO sin aliado en la
// cabecera (`ventas.aliado_id = null`) con una comisión PVP registrada a
// mano para "Agencia Sol" (su propio `aliado_id` en `aliados_b2b`, COP
// 120.000) debe:
//   · aparecer UNA vez en Comisión, atribuida a Agencia Sol;
//   · quedar FUERA de Facturación (sin aliado en la cabecera, no hay a quién
//     atribuirle el contrato);
//   · poder filtrarse por su año (2024) aunque ese año solo exista en
//     Comisión — se prueba contra `aniosDisponibles` de los dos rankings que
//     la acción devuelve, igual cálculo que hace el modal.
// Se conservan además, en la MISMA llamada: dos beneficiarios PVP de un
// mismo contrato (20/10, cada uno a su aliado), un contrato NETO (una sola
// atribución), un contrato ANULADO con comisión registrada (debe excluirse
// de los dos rankings) y un contrato de OTRO tenant (debe quedar invisible
// por completo — aislamiento por tenant).
import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import { crearClienteFalso, type TablasFalsas } from "./support/fakeSupabase.ts";
import { aniosDisponibles } from "@/lib/finanzas/resumenB2B";

let clienteActual: ReturnType<typeof crearClienteFalso> | null = null;
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => clienteActual } });
mock.module("@/lib/tenant.server", { namedExports: { getTenant: async () => "mayorista" } });

const { obtenerResumenB2B } = await import("../app/(dashboard)/dashboard/ventas/resumenB2BActions.ts");

const ALIADOS = [
  { id: 201, nombre: "Agencia Sol", tipo: "agencia" },
  { id: 101, nombre: "Beneficiario A", tipo: "agencia" },
  { id: 102, nombre: "Beneficiario B", tipo: "freelance" },
  { id: 301, nombre: "Agencia Neta", tipo: "agencia" },
  { id: 401, nombre: "Agencia Otro Tenant", tipo: "agencia" },
];

const VENTAS = [
  // Sin aliado en la cabecera (ventas.aliado_id null) — el caso central.
  { numero_contrato: "00-0001", aliado_id: null, tenant: "mayorista", estado: "confirmado", moneda: "COP", precio_venta: 5_000_000, fecha_venta: "2024-07-15", comision_estado: null, comision_b2b: null },
  // Dos beneficiarios PVP de un mismo contrato.
  { numero_contrato: "00-0002", aliado_id: 101, tenant: "mayorista", estado: "confirmado", moneda: "COP", precio_venta: 2_000_000, fecha_venta: "2026-01-10", comision_estado: null, comision_b2b: null },
  // NETO.
  { numero_contrato: "00-0003", aliado_id: 301, tenant: "mayorista", estado: "confirmado", moneda: "COP", precio_venta: 3_000_000, fecha_venta: "2026-02-05", comision_estado: "descontada", comision_b2b: 300_000 },
  // Otro tenant — debe quedar invisible por completo.
  { numero_contrato: "00-0004", aliado_id: 401, tenant: "minorista", estado: "confirmado", moneda: "COP", precio_venta: 9_999_999, fecha_venta: "2026-03-01", comision_estado: null, comision_b2b: null },
  // Anulado, con comisión registrada — debe excluirse de los dos rankings.
  { numero_contrato: "00-0005", aliado_id: 201, tenant: "mayorista", estado: "anulada", moneda: "COP", precio_venta: 7_000_000, fecha_venta: "2026-01-01", comision_estado: null, comision_b2b: null },
];

const b2bFila = (id: number, numero_contrato: string, aliado_id: number, tenant: string, base_comision: number, pct_comision = 0.1) => ({
  id, numero_contrato, aliado_id, tenant, precio_venta: base_comision, base_comision, base_explicita: true,
  comision_valor: null, pct_comision, recobro_total: 0, pct_recobro_aliado: 0, aplica_retencion: false, pct_retencion: 0,
  estado: "pendiente", descontada_en_precio: false,
});

const ALIADOS_B2B = [
  b2bFila(1001, "00-0001", 201, "mayorista", 1_200_000), // 120.000 — sin ventas.aliado_id, con aliado_id PROPIO válido
  b2bFila(1002, "00-0002", 101, "mayorista", 200), // 20
  b2bFila(1003, "00-0002", 102, "mayorista", 100), // 10
  b2bFila(1004, "00-0004", 401, "minorista", 999_999), // decoy de otro tenant
  b2bFila(1005, "00-0005", 201, "mayorista", 700_000), // decoy de un contrato anulado
];

function montarCliente() {
  const tablas: TablasFalsas = {
    usuarios: [{ id: "u1", rol: "superadmin", activo: true }],
    ventas: VENTAS,
    aliados_b2b: ALIADOS_B2B,
    aliados: ALIADOS,
  };
  clienteActual = crearClienteFalso(tablas, { usuarioAutenticado: { id: "u1" } });
}

describe("obtenerResumenB2B() — acción real contra Supabase simulado", () => {
  test("el PVP sin aliado en la cabecera aparece una vez en Comisión, bajo Agencia Sol, con COP 120.000, y queda fuera de Facturación", async () => {
    montarCliente();
    const r = await obtenerResumenB2B();
    assert.equal(r.ok, true, r.ok ? "" : r.error);
    if (!r.ok) return;

    const agenciaSol = r.comision.filter((a) => a.aliadoNombre === "Agencia Sol");
    assert.equal(agenciaSol.length, 1, "aparece UNA sola vez en Comisión");
    assert.equal(agenciaSol[0].comision, 120_000);
    assert.equal(agenciaSol[0].numeroContrato, "00-0001");
    assert.equal(agenciaSol[0].modalidad, "pvp");
    assert.equal(agenciaSol[0].fechaVenta, "2024-07-15");

    assert.ok(!r.facturacion.some((f) => f.numeroContrato === "00-0001"), "00-0001 no tiene aliado en la cabecera: no entra a Facturación");
  });

  test("el año 2024 (solo del contrato sin cabecera) existe en Comisión pero no en Facturación — la unión de los dos rankings lo conserva", async () => {
    montarCliente();
    const r = await obtenerResumenB2B();
    assert.equal(r.ok, true);
    if (!r.ok) return;

    assert.ok(!aniosDisponibles(r.facturacion).includes(2024), "2024 no existe en Facturación");
    assert.ok(aniosDisponibles(r.comision).includes(2024), "2024 SÍ existe en Comisión");
    assert.ok(aniosDisponibles([...r.facturacion, ...r.comision]).includes(2024), "el filtro de año (unión de los dos rankings) debe poder aislar 2024");
  });

  test("conserva dos beneficiarios PVP (20 y 10) y NETO sin duplicación, en la misma llamada", async () => {
    montarCliente();
    const r = await obtenerResumenB2B();
    assert.equal(r.ok, true);
    if (!r.ok) return;

    const a = r.comision.find((x) => x.aliadoNombre === "Beneficiario A");
    const b = r.comision.find((x) => x.aliadoNombre === "Beneficiario B");
    assert.equal(a?.comision, 20);
    assert.equal(b?.comision, 10);
    assert.equal(a?.numeroContrato, "00-0002");
    assert.equal(b?.numeroContrato, "00-0002");

    const neta = r.comision.filter((x) => x.aliadoNombre === "Agencia Neta");
    assert.equal(neta.length, 1, "NETO se cuenta una sola vez");
    assert.equal(neta[0].comision, 300_000);
    assert.equal(neta[0].modalidad, "neto");
    const facturacionNeta = r.facturacion.find((f) => f.numeroContrato === "00-0003");
    assert.equal(facturacionNeta?.totalExigible, 3_000_000, "Facturación de NETO sigue atribuida al aliado de la venta, con el total exigible");
  });

  test("aislamiento por tenant: el contrato de 'minorista' no aparece en ningún ranking", async () => {
    montarCliente();
    const r = await obtenerResumenB2B();
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.ok(!r.facturacion.some((f) => f.numeroContrato === "00-0004"));
    assert.ok(!r.comision.some((a) => a.numeroContrato === "00-0004"));
    assert.ok(!r.comision.some((a) => a.aliadoNombre === "Agencia Otro Tenant"));
  });

  test("exclusión de anulados: el contrato '00-0005' (anulada), con comisión registrada, no aparece en ningún ranking", async () => {
    montarCliente();
    const r = await obtenerResumenB2B();
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.ok(!r.facturacion.some((f) => f.numeroContrato === "00-0005"));
    assert.ok(!r.comision.some((a) => a.numeroContrato === "00-0005"));
  });

  test("sin rol autorizado: la acción rechaza antes de tocar Supabase de verdad", async () => {
    clienteActual = crearClienteFalso(
      { usuarios: [{ id: "u2", rol: "venta", activo: true }], ventas: [], aliados_b2b: [], aliados: [] },
      { usuarioAutenticado: { id: "u2" } },
    );
    const r = await obtenerResumenB2B();
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.match(r.error, /permiso/i);
  });
});
