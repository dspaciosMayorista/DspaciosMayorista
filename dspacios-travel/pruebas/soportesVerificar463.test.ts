// PR463 · R463-UI1 — clasificación PURA de la verificación por id de «Eliminar soporte» y garantías ESTÁTICAS de la acción de verificación (solo lectura, errores = desconocido).
// El comportamiento real contra la base está en soportesVerificar463.pg.ts; lo que la persona ve, en soportesEliminarTarjeta463.react.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clasificarVerificacion, type FilaVerificacion } from "../lib/soportes/verificar.ts";

const rechazo: FilaVerificacion = { vigente: false, motivo_retiro: "rechazo", abono_id: null, archivado_en: null };
test("fila ausente: «eliminado» SOLO con prueba de propiedad; sin ella «no-disponible» (un id ajeno o inexistente no se distingue)", () => {
  assert.equal(clasificarVerificacion(null, false, false, true), "eliminado");
  assert.equal(clasificarVerificacion(null, false, false, false), "no-disponible");
  assert.equal(clasificarVerificacion(null, false, false), "no-disponible");
});
test("fila presente: pendiente / corregido / no-disponible (ajeno, archivado, aceptado, vigente, retirado por otra causa); la corrección gana sobre «pendiente» y NUNCA es «eliminado»", () => {
  assert.equal(clasificarVerificacion(rechazo, false, true), "pendiente");
  assert.equal(clasificarVerificacion(rechazo, true, true), "corregido");
  assert.equal(clasificarVerificacion(rechazo, false, false), "no-disponible");
  assert.equal(clasificarVerificacion({ ...rechazo, archivado_en: "2026-12-01" }, false, true), "no-disponible");
  assert.equal(clasificarVerificacion({ ...rechazo, abono_id: 7 }, false, true), "no-disponible");
  assert.equal(clasificarVerificacion({ ...rechazo, vigente: true }, false, true), "no-disponible");
  assert.equal(clasificarVerificacion({ ...rechazo, motivo_retiro: "retiro" }, false, true), "no-disponible");
  for (const f of [rechazo, { ...rechazo, abono_id: 7 }]) for (const corr of [true, false]) for (const propio of [true, false]) assert.notEqual(clasificarVerificacion(f, corr, propio, true), "eliminado", "con fila presente jamás se dice «eliminado»");
});
test("la acción verificarSoporteRechazado: solo lectura (sin rpc/insert/update/delete/remove/revalidate), cualquier error de lectura o de sesión = {ok:false}, y la prueba de propiedad usa avisos.soporte_id de LA CUENTA", () => {
  const src = readFileSync(new URL("../app/portal/b2b/cartera/soportes-actions.ts", import.meta.url), "utf8");
  const i = src.indexOf("export async function verificarSoporteRechazado"); const j = src.indexOf("export async function urlSoporteAliado");
  assert.ok(i > 0 && j > i);
  const cuerpo = src.slice(i, j);
  assert.doesNotMatch(cuerpo, /\.rpc\(|\.insert\(|\.update\(|\.delete\(|\.remove\(|revalidatePath/);
  assert.equal((cuerpo.match(/if \(error\)|if \(e2\)|if \(e3\)/g) ?? []).length, 3, "los tres errores de lectura se devuelven como desconocidos");
  assert.match(cuerpo, /\} catch \{\s*return \{ ok: false/);
  assert.match(cuerpo, /\.eq\("usuario_id", ctx\.userId\)\.eq\("tipo", "soporte_pago_rechazado"\)\.eq\("soporte_id", n\)/);
});
