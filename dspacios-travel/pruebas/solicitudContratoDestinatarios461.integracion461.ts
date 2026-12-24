// #461 (corrección Codex, dic-2026 — ronda 7, re-clasificado en R23-1) — Regla EXPLÍCITA del dueño: los
// destinatarios del aviso `solicitud_contrato` se resuelven AUTOMÁTICAMENTE (migración 378), SIN depender
// de `config_solicitudes`: todo usuario activo con rol 'venta' del MISMO tenant de la cotización + todo
// usuario activo con rol 'superadmin' (global). Verificado contra PostgREST REAL (el entorno desechable
// dspacios461disposable), con los fixtures reales venta1/venta2/superadmin/venta.inactivo/venta.minorista
// (ver .env.e2e461 — mismo patrón que agencia/freelance/staff). Cubre AMBOS overloads de
// `solicitar_contrato_cotizacion`.
//
// R23-1 (auditoría de seguridad de pruebas): renombrado de `.test.ts` a `.integracion461.ts` para que
// `npm run test:unit` (glob `pruebas/**/*.test.ts`, SIN credenciales/entorno real) NUNCA lo descubra — este
// archivo escribe filas reales contra PostgREST. Se corre EXCLUSIVAMENTE con `npm run test:integracion:461`
// (ver package.json), y su destino YA NO viene de `.env.local` sino de `obtenerDestinoE2E461()` (lista de
// permitidos exacta `http://127.0.0.1:54321` + verificación de identidad en vivo) — nunca owner TEST/producción.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { obtenerDestinoE2E461 } from "./support/destinoE2E461.mjs";

let URL_BASE: string;
let SERVICE_KEY: string;

async function rest<T>(path: string, init: RequestInit & { prefer?: string } = {}): Promise<{ status: number; body: T }> {
  const { prefer, ...resto } = init;
  const r = await fetch(`${URL_BASE}${path}`, {
    ...resto,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}), ...(resto.headers ?? {}) },
  });
  const body = (await r.json().catch(() => null)) as T;
  return { status: r.status, body };
}

const AGENCIA_EMAIL = "agencia.e2e461@dspacios.test";
let aliadoId: number;
let actorId: string;
const idDe: Record<string, string> = {};

before(async () => {
  const destino = await obtenerDestinoE2E461();
  URL_BASE = destino.url;
  SERVICE_KEY = destino.serviceKey;

  const { body: agencia } = await rest<Array<{ id: string; aliado_id: number }>>(`/rest/v1/usuarios?email=eq.${AGENCIA_EMAIL}&select=id,aliado_id`);
  assert.equal(agencia.length, 1);
  actorId = agencia[0].id;
  aliadoId = agencia[0].aliado_id;

  const emails = ["venta1.e2e461@dspacios.test", "venta2.e2e461@dspacios.test", "superadmin.e2e461@dspacios.test", "venta.inactivo.e2e461@dspacios.test", "venta.minorista.e2e461@dspacios.test", "freelance.e2e461@dspacios.test", "staff.e2e461@dspacios.test"];
  for (const email of emails) {
    const { body } = await rest<Array<{ id: string; rol: string; tenant: string; activo: boolean }>>(`/rest/v1/usuarios?email=eq.${email}&select=id,rol,tenant,activo`);
    assert.equal(body.length, 1, `fixture faltante: ${email} — correr el script de preparación de fixtures de la ronda 7 primero`);
    idDe[email] = body[0].id;
  }
});

async function crearCotizacionDePrueba(): Promise<{ id: number; share_token: string }> {
  const { status, body } = await rest<Array<{ id: number; share_token: string }>>("/rest/v1/cotizaciones", {
    method: "POST",
    prefer: "return=representation",
    body: JSON.stringify({
      tipo: "programa", tenant: "mayorista", estado: "abierta", vigencia_hasta: "2099-01-01", fecha_salida: "2099-01-01",
      precio_venta: 1_000_000, moneda: "COP", pax: 2, creado_por: AGENCIA_EMAIL,
      payload: { b2bAsistido: { aliado_id: aliadoId, origen: "aliado_directo", modo_compra: "comisionable", comision: 80_000, total_exigible: 1_000_000 } },
    }),
  });
  assert.equal(status, 201, `no se pudo crear la cotización de prueba: ${JSON.stringify(body)}`);
  return body[0];
}

async function borrarCotizacion(id: number) {
  await rest(`/rest/v1/cotizaciones?id=eq.${id}`, { method: "DELETE" });
}

async function avisosDe(cotId: number) {
  return rest<Array<{ usuario_id: string; tipo: string; cotizacion_id: number }>>(`/rest/v1/avisos?cotizacion_id=eq.${cotId}&tipo=eq.solicitud_contrato&select=usuario_id,tipo,cotizacion_id`);
}

for (const forma of ["2 argumentos", "3 argumentos (con mensaje)"] as const) {
  test(`DESTINATARIOS AUTOMÁTICOS (${forma}) — venta1+venta2+superadmin reciben EXACTAMENTE 1 aviso cada uno; inactivo/otro-tenant/externos NINGUNO`, async () => {
    const cot = await crearCotizacionDePrueba();
    try {
      const args: Record<string, unknown> = forma === "2 argumentos"
        ? { p_cotizacion_id: cot.id, p_actor: actorId }
        : { p_cotizacion_id: cot.id, p_actor: actorId, p_mensaje: "mensaje de prueba ronda 7" };
      const r = await rest<{ estado: string; notificados: number }>("/rest/v1/rpc/solicitar_contrato_cotizacion", { method: "POST", body: JSON.stringify(args) });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.estado, "solicitada");
      assert.equal(r.body.notificados, 3, "deben notificarse EXACTAMENTE 3: venta1 + venta2 + superadmin (ni más, ni menos)");

      const { body: avisos } = await avisosDe(cot.id);
      const destinatarios = new Set(avisos.map((a) => a.usuario_id));
      assert.equal(destinatarios.size, 3);
      assert.ok(destinatarios.has(idDe["venta1.e2e461@dspacios.test"]), "venta1 (activo, mismo tenant) debe recibir el aviso");
      assert.ok(destinatarios.has(idDe["venta2.e2e461@dspacios.test"]), "venta2 (activo, mismo tenant) debe recibir el aviso");
      assert.ok(destinatarios.has(idDe["superadmin.e2e461@dspacios.test"]), "superadmin (global, sin restricción de tenant) debe recibir el aviso");
      assert.ok(!destinatarios.has(idDe["venta.inactivo.e2e461@dspacios.test"]), "un venta INACTIVO nunca debe recibir el aviso");
      assert.ok(!destinatarios.has(idDe["venta.minorista.e2e461@dspacios.test"]), "un venta de OTRO tenant nunca debe recibir el aviso (aislamiento de tenant)");
      assert.ok(!destinatarios.has(idDe["freelance.e2e461@dspacios.test"]), "un aliado EXTERNO (freelance) nunca debe recibir este aviso interno");
      assert.ok(!destinatarios.has(idDe["staff.e2e461@dspacios.test"]), "un rol administracion (ya no incluido en la regla final) no debe recibir el aviso");
    } finally {
      await borrarCotizacion(cot.id);
    }
  });
}

test("REPETIR la solicitud (misma huella) NO crea avisos adicionales — idempotencia de destinatarios", async () => {
  const cot = await crearCotizacionDePrueba();
  try {
    const r1 = await rest<{ estado: string; notificados: number }>("/rest/v1/rpc/solicitar_contrato_cotizacion", { method: "POST", body: JSON.stringify({ p_cotizacion_id: cot.id, p_actor: actorId }) });
    assert.equal(r1.body.estado, "solicitada");
    assert.equal(r1.body.notificados, 3);

    const r2 = await rest<{ estado: string; notificados: number }>("/rest/v1/rpc/solicitar_contrato_cotizacion", { method: "POST", body: JSON.stringify({ p_cotizacion_id: cot.id, p_actor: actorId, p_mensaje: "repetida" }) });
    assert.equal(r2.body.estado, "ya_solicitada");

    const { body: avisos } = await avisosDe(cot.id);
    assert.equal(avisos.length, 3, "repetir la solicitud NO debe crear avisos adicionales — deben seguir siendo exactamente los 3 de la primera vez");
  } finally {
    await borrarCotizacion(cot.id);
  }
});
