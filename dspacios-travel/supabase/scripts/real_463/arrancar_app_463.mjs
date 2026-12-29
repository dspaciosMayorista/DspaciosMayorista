// PR #463 — arranca la app COMPILADA (next start) contra la pila local, con un entorno mínimo y SOLO valores sintéticos locales (correo → Mailpit local, nunca SMTP real).
// Uso: node arrancar_app_463.mjs <cfg dir>   (el proceso queda en primer plano; detenerlo por su puerto)
import { spawn } from "node:child_process";
import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync(`${process.argv[2]}/config.json`, "utf8"));
const env = {
  SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, TEMP: process.env.TEMP, TMP: process.env.TMP, NODE_OPTIONS: "--max-old-space-size=2048", NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${cfg.puertos.gateway}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: cfg.anonKey, NEXT_PUBLIC_SITE_URL: `http://localhost:${cfg.puertos.app}`,
  SUPABASE_SERVICE_ROLE_KEY: cfg.serviceKey, CRON_SECRET: "local-463-cron",
  // correo: transporte de CAPTURA hacia Mailpit local (el mismo contrato HTTP), nunca un proveedor real
  ...(process.env.SIN_CORREO === "1" ? {} : { SOLICITUD_PROVEEDOR_EMAIL: "captura", SOLICITUD_PROVEEDOR_CAPTURA_URL: `http://127.0.0.1:${cfg.puertos.correo}` }),   // SIN_CORREO=1: correo deshabilitado (sin configuración)
};
const p = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(cfg.puertos.app), "-H", "127.0.0.1"], { env, stdio: "inherit" });
p.on("exit", (c) => process.exit(c ?? 0));
