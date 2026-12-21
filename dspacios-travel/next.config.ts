import type { NextConfig } from "next";
import fs from "node:fs";
import path from "node:path";

// #461 (corrección Codex, dic-2026, item 5): en un git worktree de este repo, `node_modules` es un
// symlink COMPARTIDO que apunta al checkout principal, fuera de este directorio — con `root` fijo en
// `__dirname`, Turbopack rechaza ese symlink por "apuntar fuera de la raíz del sistema de archivos"
// (`FATAL: Symlink [project]/node_modules is invalid, it points out of the filesystem root`). Esto es
// un problema de DÓNDE se fija `root`, no una limitación real de los worktrees de Git: se amplía al
// ancestro común (por carpeta completa, nunca a mitad de un nombre) entre este directorio y el destino
// REAL de `node_modules`. En el checkout principal (sin symlink) no cambia nada: el real path de
// `node_modules` ya está dentro de `__dirname`, así que el ancestro común sigue siendo `__dirname`.
function raizTurbopack(): string {
  try {
    const real = fs.realpathSync(path.join(__dirname, "node_modules"));
    const aquí = path.resolve(__dirname).split(path.sep);
    const destino = path.resolve(real).split(path.sep);
    const comunes: string[] = [];
    for (let i = 0; i < Math.min(aquí.length, destino.length) && aquí[i] === destino[i]; i++) comunes.push(aquí[i]);
    // Nunca más arriba que la unidad/raíz sola (1 segmento) — eso sí sería una ampliación sin sentido.
    return comunes.length > 1 ? comunes.join(path.sep) : __dirname;
  } catch {
    return __dirname;
  }
}

const nextConfig: NextConfig = {
  // Fija la raíz del proyecto (había un package-lock.json suelto en C:\Users\Asus
  // que hacía que Next infiriera mal el workspace root).
  turbopack: {
    root: raizTurbopack(),
  },
  // Las subidas de archivos del CMS (subirArchivoWeb) viajan como FormData a
  // través de un Server Action — el límite por defecto de Next (1 MB) las
  // rompía antes de llegar a nuestra propia validación de 15 MB en upload.ts.
  experimental: {
    serverActions: {
      bodySizeLimit: "16mb",
    },
  },
};

export default nextConfig;
