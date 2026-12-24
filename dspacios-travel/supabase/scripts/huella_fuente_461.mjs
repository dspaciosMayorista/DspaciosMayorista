// Huella SHA-256 de las ENTRADAS de la compilación (sin depender de git ni de commits): app/, lib/, components/, types/, styles/, public/ + configuración.
// Uso: node supabase/scripts/huella_fuente_461.mjs   → imprime "<sha256> <n archivos>". Se compara con la registrada junto al build (.next/BUILD_ID).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
const RAIZ = process.cwd();
const DIRS = ["app", "lib", "components", "types", "styles", "public", "hooks", "utils"];
const ARCH = ["proxy.ts", "next.config.ts", "package.json", "pnpm-lock.yaml", "tsconfig.json", "postcss.config.mjs", "components.json", "instrumentation.ts"];
const archivos = [];
const recorrer = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== ".next") recorrer(p); } else archivos.push(p); } };
for (const d of DIRS) if (existsSync(join(RAIZ, d)) && statSync(join(RAIZ, d)).isDirectory()) recorrer(join(RAIZ, d));
for (const f of ARCH) if (existsSync(join(RAIZ, f))) archivos.push(join(RAIZ, f));
const h = createHash("sha256");
for (const f of archivos.map((p) => relative(RAIZ, p).split(sep).join("/")).sort()) {
  const contenido = readFileSync(join(RAIZ, f)).toString("utf8").replace(/\r\n/g, "\n"); // CRLF/LF no cambian la huella
  h.update(f + "\0" + createHash("sha256").update(contenido).digest("hex") + "\n");
}
console.log(`${h.digest("hex")} ${archivos.length}`);
