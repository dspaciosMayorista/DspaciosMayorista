// #461 (365) — Cableado de «Precio de venta del proveedor» en hotel + vigencia (acción de guardado, loader, motor y migración).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const acciones = leer("app/(dashboard)/dashboard/producto/programas/actions.ts");
const loader = leer("lib/programas/estanciaHotelDatos88.ts");
const migracion = leer("supabase/migrations/20260601000365_programa_hotel_vigencia_pvp_proveedor.sql");

test("guardarHoteles: neto → RPC de siempre; precio de venta (o volver a neto desde precio de venta) → envoltura atómica con la regla", () => {
  assert.match(acciones, /export async function guardarHoteles\(programaId: number, hoteles: HotelVigenciaInput\[\], opciones\?: OpcionesPrecioHoteles\)/);
  assert.match(acciones, /usarEnvoltura = actual\?\.modo_precio_matriz === "pvp_proveedor"/, "volver a neto desde pvp pasa por la envoltura (limpia la modalidad)");
  assert.match(acciones, /sb\.rpc\("programa_guardar_hoteles_precio_proveedor"/);
  assert.match(acciones, /sb\.rpc\("guardar_programa_hoteles", \{ p_programa_id: programaId, p_hoteles: payload \}\)/, "la RPC de siempre se llama con el mismo contrato");
  assert.match(acciones, /pvp_proveedor_doble: b\.pvp\.doble/, "los precios de venta viajan siempre como pvp_proveedor_* (366)");
  assert.match(acciones, /neto_doble: b\.neto\.doble/, "y los netos también: los dos juegos se conservan");
  assert.doesNotMatch(acciones, /\.\.\.\(esPvp\s*\?\s*\{ pvp_proveedor_sencilla/, "ya no se envía solo uno de los dos juegos según la modalidad");
});

test("la vista previa usa la modalidad y la regla del BORRADOR y valida el % explícito", () => {
  assert.match(acciones, /errorReglaPvpHoteles\(opciones\)/);
  assert.match(acciones, /Indica el % de comisión del proveedor \(0 si no paga comisión\)/);
  assert.match(acciones, /modo_precio_matriz: "pvp_proveedor", regla_comisionable_modo: opciones!\.modo/);
});

test("el cargador lee los precios de venta de la base y de las noches, y el «Desde» del listado conoce modalidad, regla y proveedor", () => {
  assert.equal((loader.match(/pvp_proveedor_sencilla, pvp_proveedor_doble, pvp_proveedor_triple, pvp_proveedor_multiple, pvp_proveedor_nino/g) ?? []).length, 2);
  assert.match(loader, /modo_precio_matriz, proveedor_id, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision/);
});

test("la migración 365 es aditiva, deja la RPC de siempre intacta en firma y exige el % explícito", () => {
  assert.match(migracion, /create or replace function public\.guardar_programa_hoteles\(p_programa_id bigint, p_hoteles jsonb\)/);
  assert.match(migracion, /programa_guardar_hoteles_precio_proveedor\(p_programa_id bigint, p_hoteles jsonb, p_regla jsonb\)/);
  assert.match(migracion, /Indica el porcentaje de comision del proveedor/);
  assert.doesNotMatch(migracion, /drop (table|column)|truncate/i, "no borra tablas ni columnas (el delete de la RPC es el reemplazo por hotel de siempre)");
});
