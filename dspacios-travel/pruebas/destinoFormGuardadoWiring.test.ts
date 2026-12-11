import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// ─────────────────────────────────────────────────────────────────────────
// Garantiza por CONSTRUCCIÓN que editar la ficha de un destino (escribir en
// cualquier campo del formulario) nunca, por sí solo, escribe en la base: la
// ÚNICA llamada a `guardarFichaDestino` debe vivir dentro del manejador del
// botón "Guardar" (`guardar()`), nunca dentro de un `useEffect` (que
// correría solo con los re-renders/cambios de estado, sin que nadie haya
// pulsado nada). Esto es lo que hace cierto que "la URL pública conserva la
// versión anterior hasta guardar": si esta prueba sigue en verde, no hay
// ningún camino de código que escriba antes de ese clic.
// ─────────────────────────────────────────────────────────────────────────

const archivo = readFileSync(
  join(import.meta.dirname, "..", "app/cms/editors/DestinoForm.tsx"),
  "utf8"
);

describe("DestinoForm — guardarFichaDestino SOLO dentro de guardar(), nunca en un useEffect", () => {
  test("aparece exactamente una vez en todo el archivo", () => {
    const ocurrencias = archivo.match(/guardarFichaDestino\(/g) ?? [];
    assert.equal(ocurrencias.length, 1, `se esperaba 1 llamada, se encontraron ${ocurrencias.length}`);
  });

  test("esa única llamada vive dentro de function guardar()", () => {
    const m = archivo.match(/function guardar\(\)\s*\{[\s\S]*?\n  \}/);
    assert.ok(m, "no se encontró el cuerpo de function guardar()");
    assert.match(m[0], /guardarFichaDestino\(/);
  });

  test("ningún useEffect del archivo llama guardarFichaDestino", () => {
    const efectos = archivo.match(/useEffect\(\s*\(\)\s*=>\s*\{[\s\S]*?\n {2}\}, \[[^\]]*\]\);/g) ?? [];
    assert.ok(efectos.length >= 2, `se esperaban al menos 2 useEffect (resync + preview), se encontraron ${efectos.length}`);
    for (const cuerpo of efectos) {
      assert.doesNotMatch(cuerpo, /guardarFichaDestino\(/);
    }
  });

  test("la vista previa en vivo postea el borrador por postMessage, nunca lo guarda", () => {
    assert.match(archivo, /construirMensajePreview/);
    assert.match(archivo, /\.postMessage\(/);
  });

  test("el 'listo' del iframe se autoriza por origen Y ventana exacta antes de reenviarle el borrador (mensajeAutorizado)", () => {
    assert.match(archivo, /mensajeAutorizado\(\s*e\.origin,\s*window\.location\.origin,\s*e\.source,\s*iframeRef\.current\?\.contentWindow\s*\)/);
  });

  test("enviar() nunca postea a una ventana arbitraria recibida por parámetro — siempre al iframe conocido por ref", () => {
    assert.doesNotMatch(archivo, /const enviar = useCallback\(\s*\(destino/);
  });
});
