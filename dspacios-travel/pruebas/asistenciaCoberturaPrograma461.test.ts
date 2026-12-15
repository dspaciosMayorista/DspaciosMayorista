// #461 (cierre ronda 9) — la cobertura de asistencia médica de una reserva de programa se PERSISTE al reservar en `ventas.asistencia_medica` y el documento lee solo ese dato:
//   asistencia agregada · asistencia incluida en el precio base · sin asistencia. Nunca se infiere de la modalidad de precio ni del catálogo de hoy, y no se reescribe ningún contrato histórico.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coberturaAsistencia, liquidarServiciosPrograma, type ConfigServicioPrograma, type ServicioCatalogo, type TarifasServicio } from "../lib/programas/serviciosAdicionales461.ts";

const vig = (precio: number) => ({ nombre: "Vig 2027", fecha_inicio: "2027-01-01", fecha_fin: "2027-12-31", compra_inicio: null, compra_fin: null, prioridad: 0, precio_persona: precio, precio_infante: null, recargo_individual: 0 });
const srv = (id: number, nombre: string, categoria: string): ServicioCatalogo => ({ id, nombre, categoria, moneda: "COP", liquidacion: "paquete", proveedorId: 5 });
const CAT = new Map<number, ServicioCatalogo>([[1, srv(1, "Asistencia", "asistencia")], [2, srv(2, "Tour", "tour_traslado")], [3, srv(3, "Asistencia incluida", "asistencia")], [4, srv(4, "Otro incluido", "otro")]]);
const TAR = new Map<number, TarifasServicio>([[1, { temporadas: [vig(10_000)], grupos: [] }], [2, { temporadas: [vig(80_000)], grupos: [] }], [3, { temporadas: [vig(10_000)], grupos: [] }], [4, { temporadas: [vig(1_000)], grupos: [] }]]);
const PVPP = { moneda: "COP", pct_mk: 0.2, pct_fee_tarjeta: 0, modo_precio_matriz: "pvp_proveedor", asistencia_medica_dia: 0 };
const cfg = (servicioId: number, origen: ConfigServicioPrograma["origen"]): ConfigServicioPrograma => ({ servicioId, origen, modo: "persona" });
const base = { catalogo: CAT, tarifas: TAR, fechaViaje: new Date("2027-03-15T00:00:00"), nochesViaje: 3, paxConSilla: 3, infantes: 0, hoy: "2026-12-15" };
const cobertura = (programa: typeof PVPP, configs: ConfigServicioPrograma[], seleccion: number[]) => {
  const r = liquidarServiciosPrograma({ ...base, programa, configs, seleccion });
  assert.equal(r.ok, true); if (!r.ok) throw new Error("liquidación");
  return coberturaAsistencia({ programa, lineas: r.lineas, incluidosEnBase: r.incluidosEnBase });
};

test("ASISTENCIA AGREGADA: una asistencia elegida (o una obligatoria) → cubierta", () => {
  assert.deepEqual(cobertura(PVPP, [cfg(1, "opcional")], [1]), { agregada: true, incluidaEnBase: false, cubierta: true });
  assert.deepEqual(cobertura(PVPP, [cfg(1, "obligatorio")], []), { agregada: true, incluidaEnBase: false, cubierta: true });
});

test("ASISTENCIA INCLUIDA EN EL PRECIO BASE: una fila «incluido_en_precio_base» de categoría asistencia → cubierta aunque no se cobre aparte", () => {
  assert.deepEqual(cobertura(PVPP, [cfg(3, "incluido_en_precio_base"), cfg(2, "opcional")], [2]), { agregada: false, incluidaEnBase: true, cubierta: true });
});

test("ASISTENCIA INCLUIDA EN LA MODALIDAD DE NETO: la asistencia por día del propio programa (ya dentro de su precio) → cubierta, aunque no haya ninguna fila de servicios", () => {
  const neto = { ...PVPP, modo_precio_matriz: "neto", asistencia_medica_dia: 10_000 };
  assert.deepEqual(coberturaAsistencia({ programa: neto, lineas: [], incluidosEnBase: [] }), { agregada: false, incluidaEnBase: true, cubierta: true });
});

test("SIN ASISTENCIA: un tour, un servicio «otro» incluido en la base o ninguna configuración → NO cubierta", () => {
  assert.equal(cobertura(PVPP, [cfg(2, "opcional")], [2]).cubierta, false);
  assert.equal(cobertura(PVPP, [cfg(4, "incluido_en_precio_base")], []).cubierta, false, "un servicio incluido que NO es asistencia no cuenta como asistencia");
  assert.equal(coberturaAsistencia({ programa: PVPP, lineas: [], incluidosEnBase: [] }).cubierta, false);
});

test("NADA se infiere de la modalidad: en «Precio de venta del proveedor» la asistencia por día del programa NO cuenta como cobertura (se configura como servicio)", () => {
  assert.equal(coberturaAsistencia({ programa: { ...PVPP, asistencia_medica_dia: 10_000 }, lineas: [], incluidosEnBase: [] }).cubierta, false);
});

// ── Cableado ──
const leer = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
test("la reserva de programa persiste la cobertura en `ventas.asistencia_medica` (insert de la venta) con la función pura; los contratos históricos no se reescriben", () => {
  const a = leer("app/(dashboard)/dashboard/reservar/actions.ts");
  const cuerpo = a.slice(a.indexOf("async function reservarProgramaInterno("));
  assert.match(cuerpo, /const coberturaAsis = coberturaAsistencia\(\{ programa: \{ modo_precio_matriz: prog\.modo_precio_matriz, asistencia_medica_dia: prog\.asistencia_medica_dia \}, lineas: lineasServicios, incluidosEnBase: incluidosEnBaseServicios \}\)/);
  assert.match(cuerpo, /\.\.\.\(coberturaAsis\.cubierta \? \{ asistencia_medica: true \} : \{\}\)/);
  // La venta B2B nace en la RPC atómica (sin esa columna): la cobertura se registra justo después, por numero_contrato, y un fallo revierte el contrato entero.
  assert.match(cuerpo, /if \(aliadoPrograma && coberturaAsis\.cubierta\) \{\s*const \{ error: errAsis \} = await createAdminClient\(idc\)\.from\("ventas"\)\.update\(\{ asistencia_medica: true \}\)\.eq\("numero_contrato", numero\);\s*if \(errAsis\) return await _errorHijas\("error_asistencia_medica_venta", errAsis\);/);
  assert.equal((cuerpo.match(/update\(\{ asistencia_medica/g) ?? []).length, 1, "una sola actualización, solo del contrato recién creado");
});

test("el documento lee SOLO lo persistido: el resumen sale de `venta.asistencia_medica`, sin consultar catálogo ni ítems", () => {
  const d = leer("components/contrato/ContratoDocumento.tsx");
  assert.match(d, /value=\{venta\.asistencia_medica \? "Sí" : "No"\}/);
  assert.doesNotMatch(d, /servicios_adicionales|armado_servicios|programa_servicios/);
});

test("«Condiciones de pago» del documento: sin ancho mínimo que esconda columnas en 390 px, monto sin partir y red de seguridad de desplazamiento", () => {
  const d = leer("components/contrato/ContratoDocumento.tsx");
  const ini = d.indexOf("Condiciones de pago\n            </h2>"); const sec = d.slice(ini, d.indexOf("condiciones.resumen && !confirmado", ini));
  assert.doesNotMatch(sec, /min-w-\[/);
  assert.match(sec, /overflow-x-auto/);
  assert.match(sec, /whitespace-nowrap border border-gray-200 px-2 py-1 font-medium/);
});
