// #461 — cableado de la asistencia por día (precio de venta del proveedor) y del diagnóstico de lectura. Pruebas de CÓDIGO FUENTE (la evidencia de comportamiento está en las pruebas puras y en el arnés real `pvpasist`).
// Cada prueba FALLA con el código anterior a esta corrección.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ACCIONES = leer("app/(dashboard)/dashboard/reservar/actions.ts");
const FORM = leer("app/(dashboard)/dashboard/reservar/programa/[id]/ProgramaReservaForm.tsx");
const CARGADOR = leer("lib/programas/serviciosAdicionalesDatos461.ts");

test("la reserva y la vista previa B2B liquidan la asistencia por día con el MISMO motor que los servicios (una sola ruta, sin doble cobro)", () => {
  assert.match(ACCIONES, /coberturaDiariaAsistencia\(liq\)/);
  // #461 (corrección, dic-2026): `asistenciaDiaria` ahora también lleva `infantes` (regla del dueño — la asistencia diaria cubre y cobra al infante al mismo valor por persona).
  assert.match(ACCIONES, /asistenciaDiaria: \{ pax: coberturaDiaria\.pax, dias: coberturaDiaria\.dias, infantes: numInfantes, proveedorId: prog\.proveedor_asistencia_id/);
  assert.match(ACCIONES, /dsv\.datos\.configs\.length \|\| serviciosSeleccion\.length \|\| diariaPvp/, "se liquida aunque no haya servicios configurados");
});

test("la cotización del formulario usa los días del servidor (salida elegida + noches adicionales), no los del navegador", () => {
  assert.match(ACCIONES, /diasAsistencia\(prog, nochesSalida\)/);
  assert.match(FORM, /salidaId: modoSalida \? categoriaId : undefined, nochesAdicionales: modoHotel \? adicionales : 0/);
});

test("DEFECTO real: sin servicios configurados el formulario sigue pidiendo la TRM de costos (USD) y mostrando el error de la cotización", () => {
  assert.match(FORM, /serviciosPrograma\.length === 0 && pideTrmCosto && !modoHotel/);
  assert.match(FORM, /serviciosPrograma\.length === 0 && errorServicios/);
  assert.match(FORM, /const hayServicios = asistenciaDiariaPvp \|\|/);
});

test("DIAGNÓSTICO: cada lectura que falla identifica su etapa y su código (solo SQLSTATE, nunca mensaje ni datos), y la reserva y la cotización lo registran", () => {
  for (const etapa of ["programa_servicios", "servicios_adicionales+proveedores", "servicio_tarifa_pax", "servicio_temporadas", "traslados_alcance", "catalogo_incompleto"]) assert.ok(CARGADOR.includes(`etapa: "${etapa}"`), etapa);
  assert.match(ACCIONES, /registrarFalloLecturaServicios\("reservar_programa", flujoId, dsv\.diagnostico\)/);
  assert.match(ACCIONES, /registrarFalloLecturaServicios\("cotizar_servicios_programa"/);
  assert.match(CARGADOR, /registrarErrorTecnico\(flujo, flujoId, "lectura_servicios", `error_lectura_servicios_adicionales_/);
  assert.ok(!/message/.test(CARGADOR.split("export async function cargarServiciosPrograma")[1] ?? ""), "el cargador no copia mensajes crudos al diagnóstico");
});

test("migración 370: solo SELECT para service_role sobre programa_servicios (la escritura sigue siendo la función)", () => {
  const m = leer("supabase/migrations/20260601000370_programa_servicios_service_role.sql");
  assert.match(m, /^grant select on public\.programa_servicios to service_role;$/m);
  assert.ok(!/grant (insert|update|delete|all)/i.test(m.replace(/--.*$/gm, "")));
});
