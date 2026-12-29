// PR #463 — compila la app (next build) para la pila local con un entorno mínimo y SOLO valores sintéticos locales (las NEXT_PUBLIC_* quedan fijadas en el build apuntando al gateway local).
// Uso: node compilar_app_463.mjs <cfg dir>      (corre desde dspacios-travel/; antes hay que detener cualquier `next start` que use .next)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync(`${process.argv[2]}/config.json`, "utf8"));
const env = {
  SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, TEMP: process.env.TEMP, TMP: process.env.TMP, NODE_OPTIONS: "--max-old-space-size=4096", NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${cfg.puertos.gateway}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: cfg.anonKey, NEXT_PUBLIC_SITE_URL: `http://localhost:${cfg.puertos.app}`,
  SUPABASE_SERVICE_ROLE_KEY: cfg.serviceKey, CRON_SECRET: "local-463-cron",
};
const r = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], { env, stdio: "inherit" });
process.exit(r.status ?? 1);
