// R23-1 follow-up (defectos pendientes, dic-2026) — `npm run test:integracion:461` corre con
// `node --test` DIRECTO: nunca pasa por el `globalSetup` de Playwright
// (`pruebas-e2e461/globalSetupE2E461.ts`), así que `guardiaRedE2E461.cjs` nunca se instalaba y las
// peticiones de `solicitudContrato376PostgREST461.integracion461.ts` /
// `solicitudContratoDestinatarios461.integracion461.ts` (incluida su propia limpieza `finally`)
// quedaban SIN la protección de lista de permitidos ni de rechazo de redirecciones — solo él
// `before()` de cada archivo validaba el destino UNA vez al principio, sin proteger nada después.
//
// Este bootstrap (precargado con `--import` en el script `test:integracion:461` de `package.json`, ANTES
// de que `node --test` cargue ningún archivo de prueba) hace EXACTAMENTE lo que el `globalSetup` de
// Playwright hace para la suite E2E461:
//   1) Valida el destino (lista de permitidos exacta + identidad de clave local + fixture en vivo) —
//      `obtenerDestinoE2E461()`, el mismo guard ya usado por ambos archivos de integración.
//   2) Instala `guardiaRedE2E461.cjs` sobre `fetch` ANTES de que corra cualquier prueba — así que TODA
//      petición posterior (incluida la limpieza `finally` de cada prueba) queda restringida al único
//      origen aprobado, y cualquier redirección (incluso dentro de la lista) se rechaza, nunca se sigue.
//
// `node --test` con varios archivos lanza un proceso NUEVO por archivo (aislamiento por archivo), así
// que este módulo se precarga una vez POR archivo — cada proceso revalida su propio destino antes de
// que su contenido corra ninguna prueba.
import { obtenerDestinoE2E461 } from "./destinoE2E461.mjs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const destino = await obtenerDestinoE2E461();
process.env.E2E461_ORIGENES_PERMITIDOS = new URL(destino.url).origin;

const requerir = createRequire(import.meta.url);
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
requerir(join(RAIZ, "pruebas-e2e461", "guardiaRedE2E461.cjs"));
