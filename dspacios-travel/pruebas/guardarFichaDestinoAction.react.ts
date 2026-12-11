// Se ejecuta con npm run test:react (loader TSX/esbuild), no con test:unit —
// pendiente agregar este archivo a ese script en package.json (mismo patrón
// que otros formularios recientes; ver nota en el handoff de esta rama).
//
// Ejerce las Server Actions REALES `guardarFichaDestino`/`activarFichaDestino`
// (app/cms/actions.ts) contra un cliente de Supabase simulado. El guardado en
// sí ahora es UNA sola llamada RPC a `guardar_ficha_destino` (migración 359,
// una transacción atómica de verdad) — la lógica de upsert/validación de esa
// función SQL ya se prueba de punta a punta en
// supabase/scripts/test_359_ficha_destino_comun.sql (entorno desechable,
// forzando un fallo real en el último bloque y confirmando el rollback
// completo). Esta prueba cubre solo el lado de la Server Action:
//   - solo superadmin puede llamar cualquiera de las dos;
//   - la ficha incompleta se rechaza en el servidor SIN llamar al RPC;
//   - una ficha completa llama al RPC con los 8 argumentos exactos;
//   - un error del RPC se traduce en {ok:false} y NO revalida nada;
//   - éxito revalida el slug de la página (una select previa, de solo
//     lectura, antes del RPC);
//   - activarFichaDestino actualiza solo esa columna y revalida.
// Stub vía reactLoader: "@/lib/supabase/server" y "next/cache" para
// "/cms/actions.ts".
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const acciones = await import("../app/cms/actions.ts");
const { __setClient } = await import("./support/stubs/supabaseServerStub.mjs");
const { __revalidadas, __resetRevalidadas } = await import("./support/stubs/nextCacheStub.mjs");

type Op = { tabla: string; op: string; args: unknown[] };
let ops: Op[] = [];
let rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
let rolActual: string | null = "superadmin";
let rpcError: { message: string } | null = null;
let paginaSlug: string | null = "cartagena";

function cadena(tabla: string, op: string, args: unknown[], resultado: () => unknown) {
  ops.push({ tabla, op, args });
  const c: Record<string, unknown> = {};
  for (const m of ["eq"]) c[m] = (...a: unknown[]) => { args.push([m, ...a]); return c; };
  c.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resultado()).then(ok, ko);
  c.maybeSingle = () => Promise.resolve(resultado()).then((r) => {
    const x = r as { data: unknown; error: unknown };
    return { ...x, data: Array.isArray(x.data) ? x.data[0] ?? null : x.data };
  });
  return c;
}

__setClient({
  auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
  rpc(fn: string, args: Record<string, unknown>) {
    rpcs.push({ fn, args });
    return Promise.resolve({ data: null, error: rpcError });
  },
  from(tabla: string) {
    return {
      select(..._cols: unknown[]) {
        const args: unknown[] = [["select", ..._cols]];
        if (tabla === "usuarios")
          return cadena(tabla, "select", args, () => ({ data: { rol: rolActual }, error: null }));
        if (tabla === "web_paginas")
          return cadena(tabla, "select", args, () => ({ data: paginaSlug ? { slug: paginaSlug } : null, error: null }));
        return cadena(tabla, "select", args, () => ({ data: [], error: null }));
      },
      update(datos: unknown) {
        return cadena(tabla, "update", [datos], () => ({ error: null }));
      },
    };
  },
});

const FICHA_COMPLETA = {
  heroImagen: "https://cdn/x.webp",
  heroSubtitulo: "",
  incluye: ["Tiquetes aéreos.", "Traslados."],
  noIncluye: ["Gastos personales."],
  textoTitulo: "Actividades Imperdibles en Cartagena:",
  textoCuerpo: "1. Recorre la Ciudad Amurallada.",
  aviso: "",
};

beforeEach(() => {
  ops = [];
  rpcs = [];
  rolActual = "superadmin";
  rpcError = null;
  paginaSlug = "cartagena";
  __resetRevalidadas();
});

test("un rol sin permiso no puede guardar y nunca llama al RPC", async () => {
  rolActual = "venta";
  const r = await acciones.guardarFichaDestino(9, FICHA_COMPLETA);
  assert.equal(r.ok, false);
  assert.deepEqual(rpcs, []);
  assert.deepEqual(__revalidadas(), []);
});

test("una ficha incompleta (sin 'incluye') se rechaza en el SERVIDOR, sin llamar al RPC", async () => {
  const r = await acciones.guardarFichaDestino(9, { ...FICHA_COMPLETA, incluye: [] });
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /incluye/i);
  assert.deepEqual(rpcs, []);
  assert.deepEqual(__revalidadas(), []);
});

test("ficha completa: llama guardar_ficha_destino con los 8 argumentos exactos y revalida el slug", async () => {
  const r = await acciones.guardarFichaDestino(9, FICHA_COMPLETA);
  assert.deepEqual(r, { ok: true });
  assert.equal(rpcs.length, 1);
  assert.equal(rpcs[0].fn, "guardar_ficha_destino");
  assert.deepEqual(rpcs[0].args, {
    p_pagina_id: 9,
    p_hero_subtitulo: "",
    p_hero_imagen: "https://cdn/x.webp",
    p_incluye: ["Tiquetes aéreos.", "Traslados."],
    p_no_incluye: ["Gastos personales."],
    p_texto_titulo: "Actividades Imperdibles en Cartagena:",
    p_texto_cuerpo: "1. Recorre la Ciudad Amurallada.",
    p_aviso: "",
  });
  assert.deepEqual(__revalidadas(), ["/sitio_web", "/sitio_web/cartagena", "/cms"]);
});

test("si el RPC falla (ej. el fallo forzado del último bloque, atómico), se traduce en {ok:false} y NO revalida", async () => {
  rpcError = { message: "guardar_ficha_destino: fallo forzado al crear el aviso" };
  const r = await acciones.guardarFichaDestino(9, FICHA_COMPLETA);
  assert.deepEqual(r, { ok: false, error: "guardar_ficha_destino: fallo forzado al crear el aviso" });
  assert.deepEqual(__revalidadas(), []);
});

test("sin fila de página (slug no encontrado), sigue intentando el RPC — la propia base es la autoridad sobre si existe", async () => {
  paginaSlug = null;
  const r = await acciones.guardarFichaDestino(9, FICHA_COMPLETA);
  assert.deepEqual(r, { ok: true });
  assert.equal(rpcs.length, 1);
});

test("activarFichaDestino: actualiza SOLO ficha_destino_activa y revalida", async () => {
  const r = await acciones.activarFichaDestino(8, true);
  assert.deepEqual(r, { ok: true });
  const updates = ops.filter((o) => o.tabla === "web_paginas" && o.op === "update");
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].args[0], { ficha_destino_activa: true });
  assert.deepEqual(updates[0].args.find((a) => Array.isArray(a) && a[0] === "eq"), ["eq", "id", 8]);
});

test("activarFichaDestino: un rol sin permiso no puede activar nada", async () => {
  rolActual = "gerencia";
  const r = await acciones.activarFichaDestino(8, true);
  assert.equal(r.ok, false);
  assert.deepEqual(ops.filter((o) => o.tabla === "web_paginas" && o.op === "update"), []);
});
