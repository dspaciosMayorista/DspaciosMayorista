import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// ─────────────────────────────────────────────────────────────────────────
// La vista previa EN VIVO de un destino (/vista-previa-destino) solo puede
// mostrar el borrador en memoria que le llega por `postMessage` desde
// DestinoForm — NUNCA lo publicado en la base. Esta prueba fija esa garantía
// por CONSTRUCCIÓN (lectura del código fuente, no de su comportamiento en
// tiempo de ejecución): si alguien agrega una lectura a Supabase o una
// Server Action al cliente de la vista previa, esta prueba falla ANTES de
// que ese cambio llegue a producción y confunda "lo que estoy escribiendo"
// con "lo que ya está publicado".
// ─────────────────────────────────────────────────────────────────────────

const RAIZ = join(import.meta.dirname, "..");
const cliente = readFileSync(
  join(RAIZ, "app/vista-previa-destino/VistaPreviaDestinoClient.tsx"),
  "utf8"
);
const pagina = readFileSync(join(RAIZ, "app/vista-previa-destino/page.tsx"), "utf8");

describe("VistaPreviaDestinoClient — sin ningún camino de escritura ni lectura de la base", () => {
  test("no importa el cliente de Supabase (servidor ni navegador)", () => {
    assert.doesNotMatch(cliente, /from\s*["']@\/lib\/supabase\//);
  });

  test("no importa ninguna Server Action del CMS (actions.ts)", () => {
    assert.doesNotMatch(cliente, /from ["']\.\.?\/.*actions["']/);
  });

  test("todo su contenido sale de un mensaje recibido (useState + addEventListener('message'))", () => {
    assert.match(cliente, /addEventListener\(\s*["']message["']/);
    assert.match(cliente, /esMensajePreviewDatos/);
  });

  test("valida el origen Y la ventana emisora exacta antes de usar el mensaje (mensajeAutorizado) — nunca confía en cualquier postMessage", () => {
    assert.match(cliente, /mensajeAutorizado\(\s*e\.origin,\s*window\.location\.origin,\s*e\.source,\s*window\.parent\s*\)/);
  });

});

describe("page.tsx de /vista-previa-destino — solo exige sesión, nunca lee contenido", () => {
  test("no consulta web_paginas ni web_secciones", () => {
    assert.doesNotMatch(pagina, /\.from\(\s*["'](web_paginas|web_secciones)["']\s*\)/);
  });

  test("sin sesión, redirige a /login (mismo candado liviano que /cms)", () => {
    assert.match(pagina, /redirect\(["']\/login["']\)/);
  });
});
