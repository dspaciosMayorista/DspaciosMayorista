// #57 — Guardas de cableado (texto del código): lo que NO puede volver a pasar
// aunque la lógica de precio esté bien probada por ejecución en
// programaPrecioParidad57.test.ts y programaReservaPrecio57.react.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) => readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");
const sinComentarios = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const ACCIONES = "app/(dashboard)/dashboard/reservar/actions.ts";
const FORM = "app/(dashboard)/dashboard/reservar/programa/[id]/ProgramaReservaForm.tsx";
const MODULO = "lib/programas/precioReserva57.ts";

function cuerpoReservarProgramaInterno(): string {
  const src = leer(ACCIONES);
  const ini = src.indexOf("async function reservarProgramaInterno");
  assert.notEqual(ini, -1, "no se encontró reservarProgramaInterno");
  return src.slice(ini);
}

test("reservarProgramaInterno ya no calcula el PVP por su cuenta: usa la regla única", () => {
  const fn = sinComentarios(cuerpoReservarProgramaInterno());
  assert.doesNotMatch(fn, /pvpPrograma\s*\(/, "volvió a llamar pvpPrograma suelto (sin regla 161 y con días distintos a la ficha)");
  assert.doesNotMatch(fn, /diasPvp/, "volvió el cálculo local de días de asistencia");
  assert.match(fn, /liquidarSeleccion\(\{/);
  assert.match(sinComentarios(leer(ACCIONES)), /from "@\/lib\/programas\/precioReserva57"/);
});

test("la consulta trae las columnas que decide la regla 161 (programa y salida)", () => {
  const fn = cuerpoReservarProgramaInterno();
  for (const col of [
    "regla_comisionable,", "regla_comisionable_modalidad_mk", "regla_comisionable_modo", "regla_comisionable_valor",
    "regla_comisionable_pct_comision", "regla_comisionable_impuesto_por_acomodacion",
    "tarifa_sencilla", "tarifa_doble", "tarifa_triple", "tarifa_multiple",
    "impuesto_sencilla", "impuesto_doble", "impuesto_triple", "impuesto_multiple",
  ]) assert.ok(fn.includes(col), `falta '${col}' en la consulta de reservarProgramaInterno`);
});

test("la confirmación del precio ocurre ANTES del número de contrato y de cualquier escritura", () => {
  const fn = cuerpoReservarProgramaInterno();
  const confirmar = fn.indexOf("evaluarPrecioConfirmado(");
  const numerar = fn.indexOf("siguienteNumeroContrato(");
  const insertarVenta = fn.indexOf('.from("ventas")');
  const rpcPasajeros = fn.indexOf("crear_pasajeros_contrato");
  assert.ok(confirmar > 0 && numerar > 0 && insertarVenta > 0, "faltan piezas");
  assert.ok(confirmar < numerar, "la confirmación debe ir antes de consumir el número de contrato");
  assert.ok(confirmar < insertarVenta && confirmar < rpcPasajeros, "la confirmación debe ir antes de escribir");
  assert.match(fn.slice(confirmar, confirmar + 400), /cambioPrecio/, "el rechazo debe devolver el nuevo importe");
});

test("ventas.impuesto solo con el impuesto verificable; nada se infiere de montoNoComisionable", () => {
  const modulo = sinComentarios(leer(MODULO));
  // `montoNoComisionable` (identificador EXACTO de la regla 161) nunca alimenta `ventas.impuesto`. #461 ronda 4 añadió `montoNoComisionablePrograma` (PVP − base,
  // otra magnitud) SOLO para la fila de la vista previa de la matriz «Precio de venta del proveedor»: el \b mantiene la guarda sobre el identificador original.
  assert.doesNotMatch(modulo, /\bmontoNoComisionable\b/, "montoNoComisionable no es sinónimo de impuesto en ningún modo");
  assert.doesNotMatch(sinComentarios(cuerpoReservarProgramaInterno()), /\bmontoNoComisionable\b/);
  const fn = cuerpoReservarProgramaInterno();
  // El valor de la vista previa (PVP − base) vive solo dentro del bloque `if (vistaPrevia)`: nunca llega al payload de la venta ni a `ventas.impuesto`.
  const iniPrevia = fn.indexOf("if (vistaPrevia) {");
  const finPrevia = fn.indexOf('error: "Vista previa de términos B2B', iniPrevia);
  const usosPantalla = [...fn.matchAll(/noComisionablePantalla/g)].map((m) => m.index!);
  assert.ok(iniPrevia > 0 && finPrevia > iniPrevia, "no se encontró el bloque de la vista previa");
  assert.ok(usosPantalla.length >= 2 && usosPantalla.every((i) => i > iniPrevia && i < finPrevia), "noComisionablePantalla solo dentro de la vista previa");
  assert.match(fn, /impuestoParaVenta\(liq, input\.tipoAsesor\)/);
  assert.match(fn, /\.\.\.\(impuestoVenta != null \? \{ impuesto: impuestoVenta \} : \{\}\)/, "solo escribe la columna cuando hay fuente");
});

test("el módulo de precio es puro y apto para el cliente: sin Supabase ni alias '@/'", () => {
  const modulo = sinComentarios(leer(MODULO));
  const imports = [...modulo.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  // #88: la estancia por hotel y vigencia vive en un módulo puro propio (mismo criterio: relativo, sin Supabase).
  assert.deepEqual(imports.sort(), ["../acomodaciones.ts", "../calc/programaPrecio.ts", "./asistenciaPublica461.ts", "./estanciaHotel88.ts"].sort());
});

test("el formulario usa la misma aritmética que el servidor y exige aceptación expresa del nuevo importe", () => {
  const form = sinComentarios(leer(FORM));
  assert.match(form, /totalDesdePrecios\(/);
  assert.doesNotMatch(form, /t \+= \(a\.pvp \?\? 0\) \* paxPorHab/, "volvió la suma local del total");
  assert.match(form, /precioConfirmado/);
  // Con un cambio de precio O de comisión B2B del programa (355) pendiente, el submit
  // normal no reenvía el valor viejo…
  assert.match(form, /if \(cambioVigente \|\| cambioComisionVigente\) return;/);
  // #461: además, un contrato que quedó a medias (la reversión automática falló) bloquea el reenvío: no se crea un segundo contrato.
  // #461 ronda 12: una cotización convertida cuyo precio cambió además exige la reconfirmación expresa (casilla) antes de generar.
  assert.match(form, /disabled=\{pending \|\| !!cambioVigente \|\| !!cambioComisionVigente \|\| !!contratoIncompleto( \|\| \(!!precarga\?\.cambio && !reconfirmado\))?\}/);
  assert.match(form, /if \(contratoIncompleto\) return setError\(/, "el bloqueo está en el envío, no solo en el botón (Enter, otra pestaña)");
  // …y el nuevo importe solo se envía desde su propio botón de aceptación.
  const envios = [...form.matchAll(/(?<!function )enviar\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(envios.sort(), ["cambioVigente.nuevo", "total", "total"].sort(), "submit normal (total), aceptar cambio de precio (cambioVigente.nuevo) y aceptar cambio de comisión del programa (total, con el nuevo importe ya en comisionConfirmada)");
  assert.match(form, /onClick=\{\(\) => enviar\(cambioVigente\.nuevo\)\}/);
  // El botón de aceptar el cambio de comisión del programa vive en su propio componente
  // (`BannerCambioComisionPrograma`, para poder probar su texto visible sin montar todo el
  // formulario) — aquí se verifica que SE LE PASE `enviar(total)` como `onAceptar`, no que el
  // JSX inline tenga un `onClick` propio.
  assert.match(form, /<BannerCambioComisionPrograma\b/, "debe usar el componente extraído del banner de cambio de comisión");
  assert.match(form, /onAceptar=\{\(\) => enviar\(total\)\}/, "botón de aceptar el cambio de comisión del programa (vía BannerCambioComisionPrograma)");
  // La aceptación vale solo para la selección en que se produjo.
  assert.match(form, /cambio\.clave === claveSeleccion/);
  assert.match(form, /cambioComision\.clave === claveSeleccion/);
});

test("el fee bancario no entra al costo atribuible y el control de neto vigente corre antes de confirmar el precio", () => {
  const modulo = sinComentarios(leer(MODULO));
  const ini = modulo.indexOf("export function evaluarCoberturaCosto");
  const fin = modulo.indexOf("export function liquidarSeleccion");
  assert.ok(ini > 0 && fin > ini, "no se encontró evaluarCoberturaCosto");
  const cobertura = modulo.slice(ini, fin);
  assert.doesNotMatch(cobertura, /fee/i, "el fee bancario no es costo");
  // La liquidación (que incluye neto vigente y cobertura) precede a la confirmación del precio.
  const fn = cuerpoReservarProgramaInterno();
  assert.ok(fn.indexOf("liquidarSeleccion({") < fn.indexOf("evaluarPrecioConfirmado("), "la liquidación debe ir antes de la confirmación");
  assert.match(modulo, /codigo: "neto_obsoleto"/);
  assert.match(modulo, /codigo: "precio_bajo_costo"/);
});
