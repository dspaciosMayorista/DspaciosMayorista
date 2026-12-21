// Vista previa de la comisión B2B de un programa en el portal (#355,
// /portal/b2b/programas/[id]) — pedido del dueño: una vista AUTENTICADA a la
// que agencia y freelance SÍ puedan entrar antes de comprar (a diferencia de
// /dashboard/reservar/programa/[id], gateado a ROLES_INTERNOS en proxy.ts).
// Ejercita el código REAL (`resolverContextoPortal` + `cargarComisionProgramaPortal`),
// no una reimplementación — el único mock es el cliente de Supabase (mismo
// patrón que pruebas/auditoria90H.test.ts).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import nodeModule from "node:module";

// "server-only"/"next/cache" no resuelven fuera del bundler de Next — mismo
// stub mínimo que pruebas/auditoria90H.test.ts (b2bPortalServidor.ts arrastra
// una cadena larga de imports transitivos que los usan).
type ResolveHook = (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: ResolveHook }) => void };
const MODULOS_MINIMOS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath() {} export function revalidateTag() {}",
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    const src = MODULOS_MINIMOS[specifier];
    if (src != null) return { url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://dummy.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "dummy-anon";
process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy-service";

type Fila = Record<string, unknown>;
const db: Record<string, Fila[]> = {
  usuarios: [
    { id: "u-agencia", rol: "agencia", activo: true, nombre: "Agencia Activa", agencia_id: null, pct_comision: null, tenant: "mayorista", aliado_id: 1, acceso_legacy_nombre: null },
    { id: "u-freelance", rol: "freelance", activo: true, nombre: "Freelance Activo", agencia_id: null, pct_comision: null, tenant: "mayorista", aliado_id: 2, acceso_legacy_nombre: null },
    { id: "u-cliente", rol: "cliente_final", activo: true, nombre: "Cliente Final", agencia_id: null, pct_comision: null, tenant: "mayorista", aliado_id: null, acceso_legacy_nombre: null },
    // "Otro aliado" sin aprobar (activo=false) — el mismo gate que ya protege
    // todo el portal (migración 140, resolverContextoPortal: `estado:"pendiente"`)
    // es la única restricción real que existe hoy para un agencia/freelance.
    { id: "u-aliado-pendiente", rol: "agencia", activo: false, nombre: "Aliado Pendiente", agencia_id: null, pct_comision: null, tenant: "mayorista", aliado_id: 3, acceso_legacy_nombre: null },
  ],
  programas: [
    {
      id: 1, nombre: "Circuito Prueba", moneda: "COP", modo_precio: "salida", pct_mk: 0, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, dias: 3,
      regla_comisionable: true, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0,
      regla_comisionable_pct_comision: 10, regla_comisionable_impuesto_por_acomodacion: false, pct_participacion_b2b: 0.5, publicado: true,
    },
  ],
  // neto_doble = tarifa − comisión = 1000 − (1000 × 10%) = 900 (modo "ninguno": base = tarifa tal cual).
  programa_salidas: [{ id: 10, programa_id: 1, etiqueta: "Salida única", orden: 1, noches: 3, bajo_solicitud: false, tarifa_doble: 1000, neto_doble: 900 }],
};

let usuario: { id: string; email: string } | null = null;
// Tabla cuya lectura debe fallar TÉCNICAMENTE en la próxima llamada (item 4, Codex): simula un error real
// de Supabase (red/permiso) — nunca "fila ausente" — para probar que no se trata como si el dato no existiera.
let fallarTabla: string | null = null;

function cliente() {
  const from = (tabla: string) => {
    const filtros: [string, unknown][] = [];
    const coincide = (f: Fila) => filtros.every(([k, v]) => f[k] === v);
    const leer = () => (db[tabla] ?? []).filter(coincide);
    const falla = () => fallarTabla === tabla;
    const b: Record<string, unknown> = {};
    Object.assign(b, {
      select: () => b,
      eq: (k: string, v: unknown) => { filtros.push([k, v]); return b; },
      order: () => b,
      maybeSingle: async () => (falla() ? { data: null, error: { message: "fallo técnico simulado" } } : { data: leer()[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve(falla() ? { data: null, error: { message: "fallo técnico simulado" } } : { data: leer(), error: null }).then(ok, ko),
    });
    return b;
  };
  return { from, auth: { getUser: async () => ({ data: { user: usuario }, error: null }) } };
}

mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => cliente() } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => cliente() } });

const { resolverContextoPortal } = await import("../lib/portal/b2bPortalServidor.ts");
const { cargarComisionProgramaPortal: cargarComisionProgramaPortalCrudo } = await import("../lib/portal/comisionProgramaPortal.ts");

// #461 (corrección Codex, dic-2026, item 4): `cargarComisionProgramaPortal` ahora devuelve un resultado discriminado
// (`{estado:"ok", info}` | "no_disponible" | "estructura_no_soportada" | "error_lectura"), ya no `info | null`. Este
// helper desenvuelve a `info | null` para no reescribir cada aserción de las pruebas ya existentes (que validan la
// composición de `info`, no el discriminado en sí — ese aspecto nuevo se prueba aparte, ver abajo).
async function cargarComisionProgramaPortal(...args: Parameters<typeof cargarComisionProgramaPortalCrudo>) {
  const r = await cargarComisionProgramaPortalCrudo(...args);
  return r.estado === "ok" ? r.info : null;
}

async function sesion(userId: string | null) {
  usuario = userId ? { id: userId, email: `${userId}@x.test` } : null;
  const ctx = await resolverContextoPortal();
  if (ctx.estado !== "ok") return { ctx, info: null };
  const info = await cargarComisionProgramaPortal(cliente() as never, 1);
  return { ctx, info };
}

// Default sin selección explícita: 1 habitación Doble (2 pax) de la primera
// acomodación disponible. $1.000/persona × 10% × 50% = $50/persona × 2 pax = $100 total.
test("agencia y freelance activos ven la MISMA comisión TOTAL ($100, 1 Doble = 2 pax) con la misma configuración", async () => {
  const a = await sesion("u-agencia");
  const f = await sesion("u-freelance");
  assert.equal(a.ctx.estado, "ok");
  assert.equal(f.ctx.estado, "ok");
  assert.equal(a.info?.totalPax, 2);
  assert.equal(a.info?.comision?.importe, 100);
  assert.equal(f.info?.comision?.importe, 100);
  assert.equal(a.info?.comision?.importe, f.info?.comision?.importe);
  assert.equal(a.info?.comisionPorPersona?.importe, 50); // desglose "por persona" (única acomodación)
});

test("un visitante sin sesión no recibe nada (ni siquiera llega a calcularse)", async () => {
  const v = await sesion(null);
  assert.notEqual(v.ctx.estado, "ok");
  assert.equal(v.info, null);
});

test("un cliente_final (rol no-aliado) no recibe la comisión", async () => {
  const c = await sesion("u-cliente");
  assert.equal(c.ctx.estado, "interno"); // resolverContextoPortal: rol que no es agencia/freelance
  assert.equal(c.info, null);
});

test("otro aliado sin aprobar (activo=false) no recibe la comisión", async () => {
  const p = await sesion("u-aliado-pendiente");
  assert.equal(p.ctx.estado, "pendiente");
  assert.equal(p.info, null);
});

test("cambiar la participación del 50% al 60% sube lo que ven agencia y freelance a $120 total (vista en vivo, sin snapshot)", async () => {
  (db.programas[0] as Fila).pct_participacion_b2b = 0.6;
  const a = await sesion("u-agencia");
  const f = await sesion("u-freelance");
  assert.equal(a.info?.comision?.importe, 120); // $60/persona × 2 pax
  assert.equal(f.info?.comision?.importe, 120);
  (db.programas[0] as Fila).pct_participacion_b2b = 0.5; // restaura para no afectar otras pruebas si se reordenan
});

// Caso EXACTO pedido por el dueño: dos salidas con tarifa de proveedor
// distinta, y un PVP que NO coincide con la base del proveedor (markup del
// programa). Prueba que la vista previa usa la base de la SALIDA elegida
// (precioUnitarioSalida, la misma función de la reserva real) — nunca el PVP
// ni un número "de referencia" ajeno a la salida. La tarifa es POR PERSONA,
// y la selección es 1 habitación Doble = 2 adultos, así que el TOTAL dobla
// la base por persona (ronda de corrección: "deja que el aliado indique
// cuántas habitaciones quiere y muestra la comisión TOTAL para esa selección").
test("dos salidas con tarifas distintas (por persona) y PVP≠base: 1 Doble (2 adultos), $1.000/persona/$1.200 PVP/10%/50% → total $100, la otra salida da otro número", async () => {
  db.programas.push({
    id: 3, nombre: "Dos salidas", moneda: "USD", modo_precio: "salida", pct_mk: 0.25, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, dias: 3,
    regla_comisionable: true, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0,
    regla_comisionable_pct_comision: 10, regla_comisionable_impuesto_por_acomodacion: false, pct_participacion_b2b: 0.5, publicado: true,
  });
  // Salida A: tarifa 1000 POR PERSONA → base 1000/persona (modo "ninguno") → neto 900/persona → PVP = 900/(1-0.25) = 1200/persona exacto.
  db.programa_salidas.push({ id: 30, programa_id: 3, etiqueta: "Salida A", orden: 1, noches: 3, bajo_solicitud: false, tarifa_doble: 1000, neto_doble: 900 });
  // Salida B: tarifa de proveedor DISTINTA (2000/persona) → base total distinta (400, no 200).
  db.programa_salidas.push({ id: 31, programa_id: 3, etiqueta: "Salida B", orden: 2, noches: 3, bajo_solicitud: false, tarifa_doble: 2000, neto_doble: 1800 });
  usuario = { id: "u-agencia", email: "a@x.test" };

  // Caso EXACTO del dueño: 1 habitación Doble = 2 adultos, base $1.000/persona, proveedor 10%, participación 50% → total $100 (no $50 por persona).
  const salidaA = await cargarComisionProgramaPortal(cliente() as never, 3, { salidaId: 30, habitaciones: { doble: 1 } });
  assert.equal(salidaA?.totalPax, 2);
  assert.equal(salidaA?.comision?.importe, 100);
  // "Por persona" solo aparece con una sola acomodación en la selección, y debe decir exactamente eso.
  assert.equal(salidaA?.comisionPorPersona?.importe, 50);

  const salidaB = await cargarComisionProgramaPortal(cliente() as never, 3, { salidaId: 31, habitaciones: { doble: 1 } });
  assert.equal(salidaB?.comision?.importe, 200);
  assert.notEqual(salidaA?.comision?.importe, salidaB?.comision?.importe);
});

// Selección con DOS acomodaciones distintas a la vez (1 Doble + 1 Triple):
// el total debe sumar ambas líneas con la MISMA agregación que la reserva
// real (`liquidarSeleccion`/`baseComisionableProveedor`), y el desglose "por
// persona" se omite (sería ambiguo con dos tipos de habitación mezclados).
test("selección con dos acomodaciones distintas a la vez: el total suma ambas líneas (igual que la reserva real)", async () => {
  db.programas.push({
    id: 4, nombre: "Multi-acomodación", moneda: "USD", modo_precio: "salida", pct_mk: 0, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, dias: 3,
    regla_comisionable: true, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0,
    regla_comisionable_pct_comision: 10, regla_comisionable_impuesto_por_acomodacion: false, pct_participacion_b2b: 0.5, publicado: true,
  });
  // Doble: $1.000/persona × 2 pax = $2.000. Triple: $800/persona × 3 pax = $2.400. Total base = $4.400 → comisión = 4.400 × 10% × 50% = $220.
  db.programa_salidas.push({ id: 40, programa_id: 4, etiqueta: "Salida única", orden: 1, noches: 3, bajo_solicitud: false, tarifa_doble: 1000, neto_doble: 1000, tarifa_triple: 800, neto_triple: 800 });
  usuario = { id: "u-agencia", email: "a@x.test" };

  const info = await cargarComisionProgramaPortal(cliente() as never, 4, { salidaId: 40, habitaciones: { doble: 1, triple: 1 } });
  assert.equal(info?.totalPax, 5);
  assert.equal(info?.comision?.importe, 220);
  assert.equal(info?.comisionPorPersona, null); // ambiguo con 2 acomodaciones: se omite, no se inventa un número
});

test("un programa sin regla_comisionable activa no muestra comisión (no se inventa un $0)", async () => {
  db.programas.push({
    id: 2, nombre: "Sin regla", moneda: "COP", modo_precio: "salida", pct_mk: 0, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, dias: 3,
    regla_comisionable: false, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0,
    regla_comisionable_pct_comision: 10, regla_comisionable_impuesto_por_acomodacion: false, pct_participacion_b2b: 0.5, publicado: true,
  });
  db.programa_salidas.push({ id: 20, programa_id: 2, etiqueta: "Salida única", orden: 1, noches: 3, bajo_solicitud: false, tarifa_doble: 1000, neto_doble: 1000 });
  usuario = { id: "u-agencia", email: "a@x.test" };
  const info = await cargarComisionProgramaPortal(cliente() as never, 2);
  // La salida/acomodación SÍ se muestran (para elegir) — solo la comisión queda sin mostrar.
  assert.ok((info?.salidas.length ?? 0) > 0);
  assert.equal(info?.comision, null);
  assert.equal(info?.motivoSinComision, "sin_configurar");
});

// --- #461 (corrección Codex, dic-2026, item 4): el resultado discriminado en sí. Pruebas del VALOR devuelto por la función real
// (no una reimplementación), agencia y freelance por igual, cubriendo las 4 causas y la distinción "0% explícito" vs "sin configurar".

test("0% de proveedor EXPLÍCITO (el proveedor ya dio tarifa neta) se distingue de 'sin configurar': comisión null pero motivoSinComision='cero_explicito', para agencia y freelance", async () => {
  db.programas.push({
    id: 5, nombre: "Cero explícito", moneda: "COP", modo_precio: "salida", pct_mk: 0, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, dias: 3,
    regla_comisionable: true, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0,
    regla_comisionable_pct_comision: 0, regla_comisionable_impuesto_por_acomodacion: false, pct_participacion_b2b: 0.5, publicado: true,
  });
  db.programa_salidas.push({ id: 50, programa_id: 5, etiqueta: "Salida única", orden: 1, noches: 3, bajo_solicitud: false, tarifa_doble: 1000, neto_doble: 1000 });
  for (const id of ["u-agencia", "u-freelance"]) {
    usuario = { id, email: `${id}@x.test` };
    const info = await cargarComisionProgramaPortal(cliente() as never, 5, { habitaciones: { doble: 1 } });
    assert.equal(info?.comision, null);
    assert.equal(info?.motivoSinComision, "cero_explicito");
  }
});

test("programa inexistente y programa no publicado colapsan al MISMO estado 'no_disponible' (no se filtra cuál de los dos es)", async () => {
  usuario = { id: "u-agencia", email: "a@x.test" };
  db.programas.push({
    id: 6, nombre: "Borrador", moneda: "COP", modo_precio: "salida", pct_mk: 0, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, dias: 3,
    regla_comisionable: true, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0,
    regla_comisionable_pct_comision: 10, regla_comisionable_impuesto_por_acomodacion: false, pct_participacion_b2b: 0.5, publicado: false,
  });
  const inexistente = await cargarComisionProgramaPortalCrudo(cliente() as never, 999999);
  const noPublicado = await cargarComisionProgramaPortalCrudo(cliente() as never, 6);
  assert.equal(inexistente.estado, "no_disponible");
  assert.equal(noPublicado.estado, "no_disponible");
});

test("estructura de precio no soportada (hotel + vigencia, ni salida ni categoría pvp_proveedor) se distingue de 'no disponible': el programa SÍ existe y está publicado", async () => {
  db.programas.push({
    id: 7, nombre: "Hotel y vigencia", moneda: "COP", modo_precio: "hotel_vigencia", pct_mk: 0, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, dias: 3,
    regla_comisionable: true, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0,
    regla_comisionable_pct_comision: 10, regla_comisionable_impuesto_por_acomodacion: false, pct_participacion_b2b: 0.5, publicado: true,
  });
  // Matriz de categoría en modalidad "neto" (no "pvp_proveedor"): tampoco tiene base comisionable del proveedor, igual que hotel_vigencia.
  db.programas.push({
    id: 8, nombre: "Matriz neta", moneda: "COP", modo_precio: "categoria", modo_precio_matriz: "neto", pct_mk: 0, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, dias: 3,
    regla_comisionable: true, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0,
    regla_comisionable_pct_comision: 10, regla_comisionable_impuesto_por_acomodacion: false, pct_participacion_b2b: 0.5, publicado: true,
  });
  for (const id of ["u-agencia", "u-freelance"]) {
    usuario = { id, email: `${id}@x.test` };
    const hotelVigencia = await cargarComisionProgramaPortalCrudo(cliente() as never, 7);
    const matrizNeta = await cargarComisionProgramaPortalCrudo(cliente() as never, 8);
    assert.equal(hotelVigencia.estado, "estructura_no_soportada");
    assert.equal(matrizNeta.estado, "estructura_no_soportada");
  }
});

test("un fallo TÉCNICO de lectura (programas) nunca se presenta como 'no disponible' ni como 'sin comisión' — estado propio 'error_lectura'", async () => {
  usuario = { id: "u-agencia", email: "a@x.test" };
  fallarTabla = "programas";
  try {
    const r = await cargarComisionProgramaPortalCrudo(cliente() as never, 1);
    assert.equal(r.estado, "error_lectura");
  } finally {
    fallarTabla = null;
  }
});

test("un fallo TÉCNICO de lectura de programa_salidas (modo salida) también da 'error_lectura', para agencia y freelance", async () => {
  fallarTabla = "programa_salidas";
  try {
    for (const id of ["u-agencia", "u-freelance"]) {
      usuario = { id, email: `${id}@x.test` };
      const r = await cargarComisionProgramaPortalCrudo(cliente() as never, 1);
      assert.equal(r.estado, "error_lectura");
    }
  } finally {
    fallarTabla = null;
  }
});

// --- Modo CATEGORÍA (matriz "pvp_proveedor", #461/migración 360): misma paridad agencia/freelance y los mismos 4 estados que en modo salida.

const PROGRAMA_CATEGORIA_ID = 9;
db.programas.push({
  id: PROGRAMA_CATEGORIA_ID, nombre: "Circuito por categoría", moneda: "COP", modo_precio: "categoria", modo_precio_matriz: "pvp_proveedor",
  pct_mk: 0, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, dias: 3, regla_comisionable: true, regla_comisionable_modalidad_mk: "historica",
  regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0, regla_comisionable_pct_comision: 10,
  regla_comisionable_impuesto_por_acomodacion: false, pct_participacion_b2b: 0.5, publicado: true,
});
db.programa_categorias = [{ id: 90, programa_id: PROGRAMA_CATEGORIA_ID, nombre: "Categoría única", orden: 1 }];
db.programa_precios = [{ acomodacion: "doble", categoria_id: 90, neto: 900, pvp_proveedor: 1000, bajo_solicitud: false }];

test("modo categoría: agencia y freelance ven la misma comisión total ($100, 1 Doble = 2 pax), igual criterio que modo salida", async () => {
  for (const id of ["u-agencia", "u-freelance"]) {
    usuario = { id, email: `${id}@x.test` };
    const info = await cargarComisionProgramaPortal(cliente() as never, PROGRAMA_CATEGORIA_ID, { categoriaId: 90, habitaciones: { doble: 1 } });
    assert.equal(info?.modo, "categoria");
    assert.equal(info?.totalPax, 2);
    assert.equal(info?.comision?.importe, 100);
  }
});

test("modo categoría: un fallo técnico leyendo programa_categorias o programa_precios también da 'error_lectura' (nunca 'no disponible')", async () => {
  usuario = { id: "u-agencia", email: "a@x.test" };
  fallarTabla = "programa_categorias";
  try {
    assert.equal((await cargarComisionProgramaPortalCrudo(cliente() as never, PROGRAMA_CATEGORIA_ID)).estado, "error_lectura");
  } finally {
    fallarTabla = null;
  }
  fallarTabla = "programa_precios";
  try {
    assert.equal((await cargarComisionProgramaPortalCrudo(cliente() as never, PROGRAMA_CATEGORIA_ID)).estado, "error_lectura");
  } finally {
    fallarTabla = null;
  }
});
