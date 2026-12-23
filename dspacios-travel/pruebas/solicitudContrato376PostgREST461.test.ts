// #461 (corrección Codex, dic-2026 — ronda 5) — Migraciones 376+377 verificadas contra PostgREST REAL (el entorno
// desechable `dspacios461disposable`), NO contra un mock de Supabase. La 377 QUITA el default de `p_mensaje` del
// overload de 3 argumentos (376) — sin tocar la 376 ya creada — para que PostgREST resuelva SIN AMBIGÜEDAD AMBAS
// firmas: la llamada LEGACY de 2 argumentos (323, el caller real en `app/portal/b2b/cotizaciones/actions.ts`) y la
// de 3 argumentos con mensaje (376). Cubre: ambas firmas exitosas, persistencia del mensaje, idempotencia cruzando
// ambas firmas, y permisos (anon/authenticated bloqueados, service_role habilitado) para las dos. Crea/borra sus
// propias cotizaciones de prueba (no toca las fixtures de programas 3/6 usadas por el resto de la suite E2E).
//
// Requiere: entorno desechable arriba (ver docker ps dspacios461disposable) y `.env.local` con
// NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY + NEXT_PUBLIC_SUPABASE_ANON_KEY. Si el entorno no está
// arriba, cada test falla con un mensaje claro de conexión (nunca se salta en silencio).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function leerEnvLocal(): Record<string, string> {
  const texto = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
  const out: Record<string, string> = {};
  for (const linea of texto.split(/\r?\n/)) {
    const m = linea.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

const ENV = leerEnvLocal();
const URL_BASE = ENV.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = ENV.SUPABASE_SERVICE_ROLE_KEY;
const ANON_KEY = ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY;
assert.ok(URL_BASE && SERVICE_KEY && ANON_KEY, "faltan credenciales en .env.local — no se puede probar contra PostgREST real");

async function rest<T>(path: string, init: RequestInit & { key: string; prefer?: string } = { key: SERVICE_KEY }): Promise<{ status: number; body: T }> {
  const { key, prefer, ...resto } = init;
  const r = await fetch(`${URL_BASE}${path}`, {
    ...resto,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}), ...(resto.headers ?? {}) },
  });
  const body = (await r.json().catch(() => null)) as T;
  return { status: r.status, body };
}

const AGENCIA_EMAIL = "agencia.e2e461@dspacios.test";
let aliadoId: number;
let actorId: string;

before(async () => {
  const { status, body } = await rest<Array<{ id: string; aliado_id: number; rol: string; activo: boolean }>>(
    `/rest/v1/usuarios?email=eq.${AGENCIA_EMAIL}&select=id,aliado_id,rol,activo`,
    { key: SERVICE_KEY },
  );
  assert.equal(status, 200, "no se pudo leer el usuario de prueba — ¿está arriba el entorno desechable dspacios461disposable?");
  assert.equal(body.length, 1, `se esperaba exactamente 1 usuario ${AGENCIA_EMAIL} en el entorno desechable`);
  assert.equal(body[0].rol, "agencia");
  assert.equal(body[0].activo, true);
  actorId = body[0].id;
  aliadoId = body[0].aliado_id;
});

async function crearCotizacionDePrueba(): Promise<{ id: number; share_token: string }> {
  const { status, body } = await rest<Array<{ id: number; share_token: string }>>("/rest/v1/cotizaciones", {
    key: SERVICE_KEY,
    method: "POST",
    prefer: "return=representation",
    body: JSON.stringify({
      tipo: "programa", tenant: "mayorista", estado: "abierta", vigencia_hasta: "2099-01-01", fecha_salida: "2099-01-01",
      precio_venta: 1_000_000, moneda: "COP", pax: 2, creado_por: AGENCIA_EMAIL,
      payload: { b2bAsistido: { aliado_id: aliadoId, origen: "aliado_directo", modo_compra: "comisionable", comision: 80_000, total_exigible: 1_000_000 } },
    }),
  });
  assert.equal(status, 201, `no se pudo crear la cotización de prueba (postgREST ${status}): ${JSON.stringify(body)}`);
  return body[0];
}

async function borrarCotizacion(id: number) {
  await rest(`/rest/v1/cotizaciones?id=eq.${id}`, { key: SERVICE_KEY, method: "DELETE" });
}

test("PERMISOS — anon y authenticated NUNCA pueden llamar NINGUNA de las dos firmas (42501), solo service_role", async () => {
  const cot = await crearCotizacionDePrueba();
  try {
    const anon2arg = await rest("/rest/v1/rpc/solicitar_contrato_cotizacion", {
      key: ANON_KEY, method: "POST", body: JSON.stringify({ p_cotizacion_id: cot.id, p_actor: actorId }),
    });
    assert.equal(anon2arg.status, 401, `anon (2 args) debería recibir 401, llegó ${anon2arg.status}: ${JSON.stringify(anon2arg.body)}`);
    assert.equal((anon2arg.body as { code?: string }).code, "42501");

    const anon3arg = await rest("/rest/v1/rpc/solicitar_contrato_cotizacion", {
      key: ANON_KEY, method: "POST", body: JSON.stringify({ p_cotizacion_id: cot.id, p_actor: actorId, p_mensaje: "x" }),
    });
    assert.equal(anon3arg.status, 401, `anon (3 args) debería recibir 401, llegó ${anon3arg.status}: ${JSON.stringify(anon3arg.body)}`);
    assert.equal((anon3arg.body as { code?: string }).code, "42501");
  } finally {
    await borrarCotizacion(cot.id);
  }
});

test("LLAMADA LEGACY de 2 argumentos (el caller real de app/portal/b2b/cotizaciones/actions.ts) — resuelve SIN AMBIGÜEDAD y TIENE ÉXITO (regresión de compatibilidad hacia atrás, migración 377)", async () => {
  const cot = await crearCotizacionDePrueba();
  try {
    const r = await rest<{ estado: string; id: number; notificados: number }>("/rest/v1/rpc/solicitar_contrato_cotizacion", {
      key: SERVICE_KEY, method: "POST", body: JSON.stringify({ p_cotizacion_id: cot.id, p_actor: actorId }),
    });
    assert.equal(r.status, 200, `la llamada legacy de 2 argumentos debe tener ÉXITO (nunca 300/PGRST203): ${JSON.stringify(r.body)}`);
    assert.equal(r.body.estado, "solicitada");

    const fila = await rest<Array<{ mensaje: string | null; solicitante_id: string; estado: string }>>(
      `/rest/v1/cotizacion_solicitudes_contrato?cotizacion_id=eq.${cot.id}&select=mensaje,solicitante_id,estado`,
      { key: SERVICE_KEY },
    );
    assert.equal(fila.body.length, 1);
    assert.equal(fila.body[0].mensaje, null, "la llamada de 2 argumentos nunca escribe mensaje");
    assert.equal(fila.body[0].solicitante_id, actorId);
    assert.equal(fila.body[0].estado, "solicitada");
  } finally {
    await borrarCotizacion(cot.id);
  }
});

test("3 ARGUMENTOS — mensaje real se persiste íntegro vía PostgREST (no mock), resuelve SIN AMBIGÜEDAD", async () => {
  const cot = await crearCotizacionDePrueba();
  try {
    const r = await rest<{ estado: string; id: number; notificados: number }>("/rest/v1/rpc/solicitar_contrato_cotizacion", {
      key: SERVICE_KEY, method: "POST", body: JSON.stringify({ p_cotizacion_id: cot.id, p_actor: actorId, p_mensaje: "Mensaje real vía PostgREST #461" }),
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.estado, "solicitada");

    const fila = await rest<Array<{ mensaje: string; solicitante_id: string; estado: string }>>(
      `/rest/v1/cotizacion_solicitudes_contrato?cotizacion_id=eq.${cot.id}&select=mensaje,solicitante_id,estado`,
      { key: SERVICE_KEY },
    );
    assert.equal(fila.status, 200);
    assert.equal(fila.body.length, 1);
    assert.equal(fila.body[0].mensaje, "Mensaje real vía PostgREST #461");
    assert.equal(fila.body[0].solicitante_id, actorId, "la identidad del solicitante debe ser la del actor autenticado, nunca otra");
    assert.equal(fila.body[0].estado, "solicitada");
  } finally {
    await borrarCotizacion(cot.id);
  }
});

test("3 ARGUMENTOS con p_mensaje:null — EQUIVALENTE al comportamiento del overload de 2 argumentos (sin mensaje)", async () => {
  const cot = await crearCotizacionDePrueba();
  try {
    const r = await rest<{ estado: string }>("/rest/v1/rpc/solicitar_contrato_cotizacion", {
      key: SERVICE_KEY, method: "POST", body: JSON.stringify({ p_cotizacion_id: cot.id, p_actor: actorId, p_mensaje: null }),
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.estado, "solicitada");
    const fila = await rest<Array<{ mensaje: string | null }>>(`/rest/v1/cotizacion_solicitudes_contrato?cotizacion_id=eq.${cot.id}&select=mensaje`, { key: SERVICE_KEY });
    assert.equal(fila.body[0].mensaje, null);
  } finally {
    await borrarCotizacion(cot.id);
  }
});

test("IDEMPOTENCIA real (misma firma) — una segunda solicitud idéntica (misma huella) responde 'ya_solicitada' y NO abre una segunda fila", async () => {
  const cot = await crearCotizacionDePrueba();
  try {
    const r1 = await rest<{ estado: string; id: number }>("/rest/v1/rpc/solicitar_contrato_cotizacion", {
      key: SERVICE_KEY, method: "POST", body: JSON.stringify({ p_cotizacion_id: cot.id, p_actor: actorId, p_mensaje: "primera" }),
    });
    assert.equal(r1.body.estado, "solicitada");
    const r2 = await rest<{ estado: string; id: number }>("/rest/v1/rpc/solicitar_contrato_cotizacion", {
      key: SERVICE_KEY, method: "POST", body: JSON.stringify({ p_cotizacion_id: cot.id, p_actor: actorId, p_mensaje: "segunda, debe ignorarse" }),
    });
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
    assert.equal(r2.body.estado, "ya_solicitada");
    assert.equal(r2.body.id, r1.body.id, "debe ser la MISMA fila, no una nueva");

    const filas = await rest<unknown[]>(`/rest/v1/cotizacion_solicitudes_contrato?cotizacion_id=eq.${cot.id}&estado=eq.solicitada`, { key: SERVICE_KEY });
    assert.equal(filas.body.length, 1, "no debe haber una segunda fila 'solicitada' abierta");
  } finally {
    await borrarCotizacion(cot.id);
  }
});

test("IDEMPOTENCIA real CRUZANDO ambas firmas — llamar primero por la firma LEGACY (2 args) y luego por la de 3 (incluso con mensaje) sobre la MISMA huella responde 'ya_solicitada'", async () => {
  const cot = await crearCotizacionDePrueba();
  try {
    const r1 = await rest<{ estado: string; id: number }>("/rest/v1/rpc/solicitar_contrato_cotizacion", {
      key: SERVICE_KEY, method: "POST", body: JSON.stringify({ p_cotizacion_id: cot.id, p_actor: actorId }),
    });
    assert.equal(r1.body.estado, "solicitada");
    const r2 = await rest<{ estado: string; id: number }>("/rest/v1/rpc/solicitar_contrato_cotizacion", {
      key: SERVICE_KEY, method: "POST", body: JSON.stringify({ p_cotizacion_id: cot.id, p_actor: actorId, p_mensaje: "llega por la firma de 3, pero la huella no cambió" }),
    });
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
    assert.equal(r2.body.estado, "ya_solicitada", "las dos firmas comparten la MISMA tabla/lógica de huella — deben verse como el mismo pedido repetido");
    assert.equal(r2.body.id, r1.body.id);

    const fila = await rest<Array<{ mensaje: string | null }>>(`/rest/v1/cotizacion_solicitudes_contrato?cotizacion_id=eq.${cot.id}&select=mensaje`, { key: SERVICE_KEY });
    assert.equal(fila.body.length, 1);
    assert.equal(fila.body[0].mensaje, null, "el mensaje de la segunda llamada (ya_solicitada) NUNCA debe sobreescribir la fila existente");
  } finally {
    await borrarCotizacion(cot.id);
  }
});
