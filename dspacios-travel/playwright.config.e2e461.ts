// #461 (corrección Codex, dic-2026 — ronda 4, item 3) — Verificación local REAL contra el entorno desechable `dspacios461disposable`
// (Docker, volúmenes preservados) ya migrado hasta la 376 y con cuentas sintéticas E2E (agencia.e2e461 / freelance.e2e461 / staff.e2e461).
// Usa Chrome del sistema (channel "chrome"), no el Chromium empaquetado. NUNCA se corre contra producción ni Preview del dueño.
//
// Credenciales: viven en `.env.e2e461` (gitignorado por `.env*`, NUNCA en este archivo revisable) — ver `pruebas-e2e461/credenciales461.ts`.
// Evidencia: cada corrida escribe en un directorio ÚNICO y EXTERNO al repo (fuera de Git), para que una corrida nunca sobreescriba
// la evidencia de la anterior. Por defecto usa `E2E461_EVIDENCIA_DIR` si está definido (lo fija el runner de la corrida); si no,
// genera uno nuevo con timestamp bajo el directorio temporal del sistema — nunca dentro del working tree.
import { defineConfig, devices } from "@playwright/test";
import { tmpdir } from "node:os";
import path from "node:path";

process.loadEnvFile(path.join(__dirname, ".env.e2e461"));
// `.env.local` ya existe (gitignorado) con NEXT_PUBLIC_SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY — reutilizado para la
// verificación de identidad por PostgREST real en `pruebas-e2e461/apiAuxiliar461.ts` (ronda 4, items 1/2).
process.loadEnvFile(path.join(__dirname, ".env.local"));

const marcaTiempo = () => new Date().toISOString().replace(/[:.]/g, "-");
const dirEvidencia = process.env.E2E461_EVIDENCIA_DIR ?? path.join(tmpdir(), "e2e461-evidencia", marcaTiempo());

export default defineConfig({
  testDir: "./pruebas-e2e461",
  timeout: 45_000,
  retries: 0,
  workers: 1,
  fullyParallel: false,
  outputDir: path.join(dirEvidencia, "resultados-playwright"),
  reporter: [["list"], ["json", { outputFile: path.join(dirEvidencia, "resultados.json") }]],
  use: {
    baseURL: "http://localhost:3100",
    channel: "chrome",
    screenshot: "on",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1280, height: 900 } } },
    { name: "intermedio", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 834, height: 1000 } } },
    { name: "movil", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 390, height: 844 } } },
  ],
});
