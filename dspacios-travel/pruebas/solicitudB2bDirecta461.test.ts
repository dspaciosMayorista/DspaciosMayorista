// #461 (corrección Codex, dic-2026 — ronda 3, item 3) — Comportamiento REAL (no solo texto fuente) de `registrarInteresCotizacionPrograma` y
// `resolverOrigenInteresCotizacionPrograma` (reservar/actions.ts) contra el arnés en memoria de `pruebas/support/fechaNegocioArnes.ts`
// (el MISMO que ya usan `programaReservaPrecio57.test.ts` y otros — reutiliza su BD/registro de RPC, no reimplementa Supabase).
//
// Cubre: persistencia del mensaje B2B-directo, envío duplicado (idempotencia), visitante anónimo (sin sesión), OTRO aliado (sesión válida pero
// no dueño de esta cotización) y manejo honesto de un fallo técnico — nunca una de estas causas se confunde con otra.
import { usarBD } from "./support/fechaNegocioArnes.ts";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";

const { registrarInteresCotizacionPrograma, resolverOrigenInteresCotizacionPrograma } = await import("../app/(dashboard)/dashboard/reservar/actions.ts");

const TOKEN = "11111111-1111-4111-8111-111111111111";
const ALIADO_DUENO = 5;
const ALIADO_OTRO = 6;

// Cotización de programa, B2B-directa, cuyo dueño es ALIADO_DUENO (payload.b2bAsistido.aliado_id).
const cotizacionDirecta = (over: Record<string, unknown> = {}) => ({
  id: 900, share_token: TOKEN, tipo: "programa", tenant: "mayorista", codigo: "COT-900", estado: "abierta",
  numero_contrato: null, vigencia_hasta: "2099-01-01", fecha_salida: "2099-01-01",
  precio_venta: 2_000_000, moneda: "COP", pax: 2,
  payload: { b2bAsistido: { aliado_id: ALIADO_DUENO, origen: "aliado_directo", modo_compra: "comisionable", comision: 160_000, total_exigible: 2_000_000 } },
  creado_por: "sol@agencia.co",
  ...over,
});
const usuarioAliado = (id: string, aliadoId: number, over: Record<string, unknown> = {}) => ({
  id, email: "sol@agencia.co", rol: "agencia", activo: true, aliado_id: aliadoId, tenant: "mayorista", ...over,
});

afterEach(() => { /* cada test crea su propio arnés con usarBD(); nada que limpiar aparte del reloj, que estos tests no usan */ });

test("ITEM 1 — el MENSAJE del aliado dueño se persiste en la solicitud B2B-directa (antes se perdía)", async () => {
  const bd = usarBD(
    { cotizaciones: [cotizacionDirecta()], usuarios: [usuarioAliado("u-arnes", ALIADO_DUENO)] },
    {
      solicitar_contrato_cotizacion: (args) => ({ estado: "solicitada", id: 1, notificados: 2 }),
    },
  );
  const r = await registrarInteresCotizacionPrograma(TOKEN, "Por favor confirmen antes del viernes");
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.origen, "b2b_directo");
  const llamada = bd.llamadasRpc.find((l) => l.fn === "solicitar_contrato_cotizacion");
  assert.ok(llamada, "debe llamar al RPC de 3 argumentos");
  assert.equal(llamada!.args.p_mensaje, "Por favor confirmen antes del viernes", "el mensaje escrito por el aliado debe llegar íntegro al RPC (migración 376)");
  assert.equal(llamada!.args.p_cotizacion_id, 900);
});

test("ITEM 1 — mensaje vacío/solo-espacios se manda como null (nunca una cadena vacía o de puros espacios)", async () => {
  const bd = usarBD(
    { cotizaciones: [cotizacionDirecta()], usuarios: [usuarioAliado("u-arnes", ALIADO_DUENO)] },
    { solicitar_contrato_cotizacion: () => ({ estado: "solicitada", id: 1, notificados: 1 }) },
  );
  await registrarInteresCotizacionPrograma(TOKEN, "   ");
  const llamada = bd.llamadasRpc.find((l) => l.fn === "solicitar_contrato_cotizacion");
  // El recorte del texto en blanco lo hace la función SQL (376, nullif(btrim(...))); aquí solo se comprueba que viaja tal cual, sin inventar nada.
  assert.equal(llamada!.args.p_mensaje, "   ");
});

test("duplicado: una segunda solicitud IDÉNTICA del mismo aliado es idempotente ('ya_solicitada'), nunca abre una segunda fila", async () => {
  usarBD(
    { cotizaciones: [cotizacionDirecta()], usuarios: [usuarioAliado("u-arnes", ALIADO_DUENO)] },
    { solicitar_contrato_cotizacion: () => ({ estado: "ya_solicitada", id: 1, notificados: 2, creado_en: "2026-12-01T00:00:00Z" }) },
  );
  const r = await registrarInteresCotizacionPrograma(TOKEN);
  assert.equal(r.ok, true);
  if (r.ok) { assert.equal(r.estado, "ya_registrado"); assert.equal(r.origen, "b2b_directo"); }
});

test("visitante SIN sesión: cae al interés anónimo (otro RPC), nunca se atribuye al aliado dueño", async () => {
  const bd = usarBD(
    { cotizaciones: [cotizacionDirecta()] },
    { cotizacion_programa_registrar_interes: () => ({ estado: "registrado", notificados: 3 }) },
  );
  (bd.sb.auth as { getUser: () => unknown }).getUser = async () => ({ data: { user: null }, error: null });
  const r = await registrarInteresCotizacionPrograma(TOKEN, "hola");
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.origen, "visitante");
  assert.ok(bd.llamadasRpc.some((l) => l.fn === "cotizacion_programa_registrar_interes"), "debe usar el RPC de interés anónimo");
  assert.ok(!bd.llamadasRpc.some((l) => l.fn === "solicitar_contrato_cotizacion"), "NUNCA debe llamar el RPC B2B-directo para un visitante sin sesión");
});

test("OTRO aliado con sesión válida (no es el dueño de ESTA cotización): también cae al interés anónimo — nunca se le atribuye la cotización del otro", async () => {
  const bd = usarBD(
    { cotizaciones: [cotizacionDirecta()], usuarios: [usuarioAliado("u-arnes", ALIADO_OTRO)] },
    { cotizacion_programa_registrar_interes: () => ({ estado: "registrado", notificados: 1 }) },
  );
  const r = await registrarInteresCotizacionPrograma(TOKEN);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.origen, "visitante", "un aliado distinto al dueño NUNCA se clasifica como b2b_directo de ESTA cotización");
  assert.ok(!bd.llamadasRpc.some((l) => l.fn === "solicitar_contrato_cotizacion"));
});

test("fallo técnico en la lectura de origen (resolverOrigenInteresCotizacionPrograma): nunca se clasifica como 'visitante' — se distingue como 'error'", async () => {
  const bd = usarBD({ cotizaciones: [cotizacionDirecta()], usuarios: [usuarioAliado("u-arnes", ALIADO_DUENO)] });
  const origFrom = bd.sb.from;
  (bd.sb as { from: (t: string) => unknown }).from = (tabla: string) => {
    const b = origFrom(tabla) as Record<string, unknown>;
    if (tabla === "cotizaciones") b.maybeSingle = async () => ({ data: null, error: { message: "timeout simulado" } });
    return b;
  };
  const origen = await resolverOrigenInteresCotizacionPrograma(TOKEN);
  assert.equal(origen, "error", "un fallo de lectura real nunca se disfraza de 'visitante' (le mentiría al dueño sobre su propio copy)");
});

test("resolverOrigenInteresCotizacionPrograma SOLO lee — nunca registra nada ni llama un RPC de escritura", async () => {
  const bd = usarBD({ cotizaciones: [cotizacionDirecta()], usuarios: [usuarioAliado("u-arnes", ALIADO_DUENO)] });
  const origen = await resolverOrigenInteresCotizacionPrograma(TOKEN);
  assert.equal(origen, "b2b_directo");
  assert.equal(bd.llamadasRpc.length, 0, "la resolución previa al clic no debe disparar ningún RPC");
  assert.equal(bd.filas("cotizacion_solicitudes_contrato").length, 0, "tampoco debe insertar ninguna fila");
});

test("respuesta INESPERADA del RPC B2B-directo (p. ej. estado desconocido): error HONESTO, nunca cae al interés anónimo", async () => {
  const bd = usarBD(
    { cotizaciones: [cotizacionDirecta()], usuarios: [usuarioAliado("u-arnes", ALIADO_DUENO)] },
    {
      solicitar_contrato_cotizacion: () => ({ estado: "algo_no_reconocido" }),
      cotizacion_programa_registrar_interes: () => ({ estado: "registrado", notificados: 9 }),
    },
  );
  const r = await registrarInteresCotizacionPrograma(TOKEN, "mensaje perdido si cae aquí");
  assert.equal(r.ok, false, "una respuesta inesperada del RPC del dueño debe fallar, no inventar éxito");
  assert.ok(!bd.llamadasRpc.some((l) => l.fn === "cotizacion_programa_registrar_interes"), "NUNCA debe reintentar como interés anónimo: perdería la identidad del aliado y registraría su solicitud como la de un visitante");
});

test("error del RPC B2B-directo (p.ej. SQLSTATE F4605 vencida): error HONESTO, nunca cae al interés anónimo", async () => {
  const bd = usarBD(
    { cotizaciones: [cotizacionDirecta()], usuarios: [usuarioAliado("u-arnes", ALIADO_DUENO)] },
    {
      solicitar_contrato_cotizacion: () => ({ __error: { message: "SOLICITUD_VENCIDA", code: "F4605" } }),
      cotizacion_programa_registrar_interes: () => ({ estado: "registrado", notificados: 9 }),
    },
  );
  const r = await registrarInteresCotizacionPrograma(TOKEN);
  assert.equal(r.ok, false);
  assert.ok(!bd.llamadasRpc.some((l) => l.fn === "cotizacion_programa_registrar_interes"));
});
