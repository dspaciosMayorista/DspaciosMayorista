// node --experimental-test-module-mocks --import ./pruebas/support/registrarProgramasRuta.mjs \
//      --experimental-loader ./pruebas/support/reactLoader.mjs --test pruebas/generarTarifarioFaseAutoritativaIndirecta.react.ts
//
// #352 — EJECUCIÓN REAL de generarTarifario() (reactLoader ya resuelve "@/lib/supabase/server" y "next/cache" a
// stubs configurables para este mismo archivo, ver reactLoader.mjs) contra un Supabase simulado, hasta la llamada
// real al RPC marcar_generacion_fallida: cubre las dos LECTURAS INDIRECTAS posteriores al token que pasan por un
// helper intermedio (nunca un `sb.from(...)` directo de este archivo) — servicios (cargarVigenciasServicios,
// lib/reservar/temporadasServicio.ts) y vuelos (resolverDestinosAereosPaquete, lib/paquetes/destinosAereos67.ts).
// Ambas, igual que las lecturas directas, ahora preservan el SQLSTATE de la lectura que falló hasta fallarTecnico()
// (ver el diff de esta tarea) — aquí se verifica el RECORRIDO COMPLETO, no solo la clasificación en aislado.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { __setClient, __resetClient } from "./support/stubs/supabaseServerStub.mjs";
import { __resetRevalidadas } from "./support/stubs/nextCacheStub.mjs";
import { generarTarifario } from "../app/(dashboard)/dashboard/paquetes/actions.ts";

type RespuestaLectura = { data?: unknown; error?: { message: string; code?: string } | null };
type RespuestaRpc = { data?: unknown; error?: { message: string; code?: string } | null };
type InfoLectura = { tabla: string; single: boolean };

/** Cliente Supabase simulado mínimo: solo lo que `generarTarifario` usa en los tramos ejercitados aquí (`from().select().eq()/in()[.single()]` y `rpc()`). */
function crearClienteMock(opts: { rpc: (nombre: string, args: Record<string, unknown>) => RespuestaRpc; leer: (info: InfoLectura) => RespuestaLectura }) {
  const rpcLlamadas: { nombre: string; args: Record<string, unknown> }[] = [];
  function from(tabla: string) {
    let single = false;
    async function ejecutar() {
      const r = opts.leer({ tabla, single });
      return { data: r.data ?? null, error: r.error ?? null };
    }
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.eq = () => b;
    b.in = () => b;
    b.single = () => { single = true; return ejecutar(); };
    b.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => ejecutar().then(ok, ko);
    return b;
  }
  async function rpc(nombre: string, args: Record<string, unknown>) {
    rpcLlamadas.push({ nombre, args });
    const r = opts.rpc(nombre, args);
    return { data: r.data ?? null, error: r.error ?? null };
  }
  return { cliente: { from, rpc }, rpcLlamadas };
}

const PAQUETE_ID = 9001;

afterEach(() => { __resetClient(); __resetRevalidadas(); });

// ── Lectura de SERVICIOS (cargarVigenciasServicios) — 55P03 con mensaje GENÉRICO ────────────────────────────────
function pqServicios() {
  return { id: PAQUETE_ID, tipo: "porcion_terrestre", pct_mk: 0, pvp_infante_fijo: null, nombre: "Paquete de prueba", activo: true, destino_id: null, destinos: null, modo_oferta: null };
}
function leerEscenarioServicios(info: InfoLectura): RespuestaLectura {
  if (info.tabla === "armado_paquetes" && info.single) return { data: pqServicios() };
  if (info.tabla === "armado_vuelos" || info.tabla === "armado_empaquetados" || info.tabla === "armado_hoteles") return { data: [] };
  if (info.tabla === "armado_servicios") return { data: [{ servicio_id: 701, modo: "persona", incluido: false, servicios_adicionales: { nombre: "Traslado" } }] };
  // `cargarVigenciasServicios` (lib/reservar/temporadasServicio.ts): un bloqueo temporal (55P03) con un mensaje que NO
  // menciona ningún SQLSTATE ni la palabra "lock" — solo `.code` permite clasificarlo; el texto por sí solo no basta.
  if (info.tabla === "servicio_temporadas") return { error: { message: "No se pudo completar la operación en este momento.", code: "55P03" } };
  if (info.tabla === "servicio_tarifa_pax") return { data: [] };
  throw new Error(`leerEscenarioServicios: tabla inesperada "${info.tabla}" (single=${info.single})`);
}
function rpcEscenarioServicios(nombre: string): RespuestaRpc {
  if (nombre === "iniciar_generacion_tarifario") return { data: [{ generacion: 10, revision_capturada: 5 }] };
  if (nombre === "marcar_generacion_fallida") return { data: null };
  throw new Error(`rpcEscenarioServicios: RPC inesperado "${nombre}"`);
}

test("lectura de SERVICIOS (cargarVigenciasServicios): 55P03 con mensaje genérico es transitorio — marcar_generacion_fallida llega con p_automatico=false, aunque sea en segundo plano", async () => {
  const { cliente, rpcLlamadas } = crearClienteMock({ rpc: rpcEscenarioServicios, leer: leerEscenarioServicios });
  __setClient(cliente);
  const r = await generarTarifario(PAQUETE_ID, { segundoPlano: true });
  assert.equal(r.ok, false);
  const marcar = rpcLlamadas.filter((x) => x.nombre === "marcar_generacion_fallida");
  assert.equal(marcar.length, 1, "debe marcar el fallo exactamente una vez (el comportamiento OPERATIVO del intento no cambia)");
  assert.equal(marcar[0].args.p_automatico, false, "55P03 es transitorio: NUNCA activa el aviso, ni en segundo plano");
  assert.equal(marcar[0].args.p_generacion, 10);
  assert.equal(marcar[0].args.p_revision_capturada, 5);
});

// ── Lectura de VUELOS (resolverDestinosAereosPaquete) — fallo DEFINITIVO ────────────────────────────────────────
function pqBloqueo() {
  return { id: PAQUETE_ID, tipo: "bloqueo", pct_mk: 0, pvp_infante_fijo: null, nombre: "Paquete de bloqueo", activo: true, destino_id: 55, destinos: { nombre: "Cartagena" }, modo_oferta: null };
}
function leerEscenarioVuelos(info: InfoLectura): RespuestaLectura {
  if (info.tabla === "armado_paquetes" && info.single) return { data: pqBloqueo() };
  // `resolverDestinosAereosPaquete` → `resolverEfectivosPorPaquetes` relee `armado_paquetes`, esta vez SIN `.single()`
  // (filtra por `.in("id", ...)`) — es la lectura INDIRECTA que esta tarea debe clasificar por su SQLSTATE real.
  if (info.tabla === "armado_paquetes" && !info.single) return { error: { message: "No se pudo completar la operación en este momento.", code: "42501" } };
  if (info.tabla === "armado_vuelos") {
    return { data: [{ bloqueo_id: 501, aplica_mk: true, ta: 0, bloqueos_vuelo: { id: 501, record: "ABC123", ruta: "BOG-CTG", fecha_ida: "2026-12-10", fecha_regreso: "2026-12-13", tarifa_para_empaquetar: 100000, fee_infante: 0, moneda: "COP" } }] };
  }
  if (info.tabla === "armado_empaquetados" || info.tabla === "armado_hoteles" || info.tabla === "armado_servicios") return { data: [] };
  throw new Error(`leerEscenarioVuelos: tabla inesperada "${info.tabla}" (single=${info.single})`);
}
function rpcEscenarioVuelos(nombre: string): RespuestaRpc {
  if (nombre === "iniciar_generacion_tarifario") return { data: [{ generacion: 20, revision_capturada: 7 }] };
  if (nombre === "marcar_generacion_fallida") return { data: null };
  throw new Error(`rpcEscenarioVuelos: RPC inesperado "${nombre}"`);
}

test("lectura de VUELOS (resolverDestinosAereosPaquete): un fallo DEFINITIVO (42501) en SEGUNDO PLANO sí activa el aviso — p_automatico=true", async () => {
  const { cliente, rpcLlamadas } = crearClienteMock({ rpc: rpcEscenarioVuelos, leer: leerEscenarioVuelos });
  __setClient(cliente);
  const r = await generarTarifario(PAQUETE_ID, { segundoPlano: true });
  assert.equal(r.ok, false);
  const marcar = rpcLlamadas.filter((x) => x.nombre === "marcar_generacion_fallida");
  assert.equal(marcar.length, 1);
  assert.equal(marcar[0].args.p_automatico, true, "un fallo DEFINITIVO de una regeneración en segundo plano debe activar el aviso");
  assert.equal(marcar[0].args.p_generacion, 20);
  assert.equal(marcar[0].args.p_revision_capturada, 7);
});

test("lectura de VUELOS: el MISMO fallo definitivo, pero MANUAL (sin segundoPlano), nunca activa el aviso — p_automatico=false", async () => {
  const { cliente, rpcLlamadas } = crearClienteMock({ rpc: rpcEscenarioVuelos, leer: leerEscenarioVuelos });
  __setClient(cliente);
  const r = await generarTarifario(PAQUETE_ID, {});
  assert.equal(r.ok, false);
  const marcar = rpcLlamadas.filter((x) => x.nombre === "marcar_generacion_fallida");
  assert.equal(marcar.length, 1);
  assert.equal(marcar[0].args.p_automatico, false, "sin segundoPlano (click manual) nunca activa el aviso, aun con el mismo fallo definitivo");
});
