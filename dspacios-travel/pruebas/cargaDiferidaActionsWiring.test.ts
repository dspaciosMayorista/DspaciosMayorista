import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// Wiring de TEXTO (app/tarifario/cargaDiferidaActions.ts es "use server" ->
// next/headers, no se puede montar con `node --test` plano). Lo que esta
// ronda pide verificar en concreto es "los módulos pedidos a Supabase": que
// el grupo de pestaña "paquetes" pida EXACTAMENTE los módulos bloqueo+dinamico
// (las salidas dinámicas viven DENTRO de Paquetes, independiente de la
// pestaña superior "Dinámicos" — ver pruebas/dinamicoEnPaquetes.react.ts) y
// que porcion_terrestre/servicios pidan solo el suyo — nunca el catálogo
// completo. El filtro en sí, A NIVEL DE CONSULTA (`.in("modulo", ...)` antes
// de paginar), se prueba con ejecución real en pruebas/tarifarioResumen.test.ts.
const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(raiz, "app/tarifario/cargaDiferidaActions.ts"), "utf8");

describe("app/tarifario/cargaDiferidaActions.ts — MODULOS_POR_GRUPO: el mapeo UI → módulos reales de tarifario_resumen", () => {
  test('"paquetes" agrupa EXACTAMENTE ["bloqueo", "dinamico"] — las salidas dinámicas se piden junto con Paquetes, nunca solas', () => {
    assert.match(src, /paquetes:\s*\["bloqueo",\s*"dinamico"\],/);
  });

  test('"porcion_terrestre" y "servicios" (Receptivos) piden SOLO su propio módulo — nunca arrastran bloqueo/dinamico', () => {
    assert.match(src, /porcion_terrestre:\s*\["porcion_terrestre"\],/);
    assert.match(src, /servicios:\s*\["servicios"\],/);
  });

  test("obtenerModuloTarifarioDiferido pasa soloModulos: MODULOS_POR_GRUPO[grupo] a cargarResumenTarifario — el filtro por módulo se decide ACÁ, antes de la consulta, nunca después", () => {
    assert.match(src, /cargarResumenTarifario\(sb, FLUJO, flujoId, admin, \{ soloModulos: MODULOS_POR_GRUPO\[grupo\] \}\)/);
  });

  test("GrupoModuloDiferido solo admite 'paquetes' | 'porcion_terrestre' | 'servicios' — Programas y Dinámicos (nivel superior) son funciones separadas, nunca un cuarto grupo de este mapeo", () => {
    assert.match(src, /export type GrupoModuloDiferido = "paquetes" \| "porcion_terrestre" \| "servicios";/);
  });
});
