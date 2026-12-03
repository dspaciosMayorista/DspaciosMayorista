import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// #1 (vigencia exacta) — "Paquetes → Tarifario" (`/dashboard/paquetes/[id]`,
// pestaña "Tarifario resultado"): el contador, las agrupaciones por hotel y
// el "Doble desde" (lib/paquetes/armadoPestanas.ts::agruparPorHotel/
// precioDobleReferencia, ya puras y cubiertas por pruebas/armadoPestanas101.
// test.ts) deben calcularse SOLO con filas vigentes, igual que el tarifario
// público — una vigencia vencida no debe seguir contando ni apareciendo tras
// la medianoche, sin regenerar.
//
// `page.tsx` es un Server Component que lee de entrada ~9 tablas en paralelo
// más varias llamadas a Server Actions (resolverDestinosAereosPaquete,
// cargarFuentesMoneda90, evaluarPublicacion90…) antes de llegar a la sección
// de `tarifario_resultado` — mockear TODO eso para ejecutarlo de verdad no es
// proporcional al riesgo real (la verificación de vigencia en sí ya se
// ejecuta de verdad en pruebas/tarifarioVigencia*.test.ts). Se usa el mismo
// criterio que ya acepta este repo para Server Components de esta escala
// ("generarTarifario() — cableado verificado sobre el fuente", en
// pruebas/salidaDinamicaFlujos62.test.ts): se lee el cuerpo real de la
// función y se verifica el cableado exacto con regex contra el fuente.

const RUTA = "app/(dashboard)/dashboard/paquetes/[id]/page.tsx";
const src = readFileSync(RUTA, "utf8").replace(/\r\n/g, "\n");

describe("Paquetes → Tarifario (page.tsx) — cableado de la vigencia exacta sobre el fuente", () => {
  test("importa filtrarTarifarioVencidas, filtrarPublicacionActiva y createAdminClient", () => {
    assert.match(src, /import \{ filtrarTarifarioVencidas \} from "@\/lib\/tarifario\/vigencia"/);
    assert.match(src, /import \{ filtrarPublicacionActiva \} from "@\/lib\/paquetes\/publicacionActiva"/);
    assert.match(src, /import \{ createAdminClient \} from "@\/lib\/supabase\/admin"/);
  });

  test("lee tarifario_fila_oculta (service-role) y filtra por generación activa ANTES de la vigencia por identidad", () => {
    const posPaginador = src.indexOf('.from("tarifario_resultado")');
    const posOcultas = src.indexOf('.from("tarifario_fila_oculta")');
    const posActivas = src.indexOf("filtrarPublicacionActiva(");
    const posFiltro = src.indexOf("filtrarTarifarioVencidas(admin,");
    assert.ok(posPaginador > 0 && posOcultas > posPaginador, "tarifario_fila_oculta se lee DESPUÉS de leer el snapshot crudo");
    assert.ok(posActivas > posOcultas && posFiltro > posActivas, "el orden es: snapshot crudo -> ocultas -> publicación activa (generación + ocultas) -> vigencia por identidad");
    // El snapshot crudo (`resultado`) sigue siendo lo que se pagina — la
    // excepción deliberada de leer `tarifario_resultado` directo (no
    // `tarifario_resultado_publicable`, migración 182, diagnóstico de un
    // paquete bloqueado) NO cambia: solo se añaden la publicación activa y la
    // vigencia por identidad encima, nunca se reemplaza la fuente.
    assert.match(src, /filtrarTarifarioVencidas\(admin, activas as unknown as/);
  });

  test("un error de ocultas o de vigencia por identidad NO se trata como 'sin filas' — reemplaza resultadoError con un mensaje propio", () => {
    const cuerpo = src.slice(src.indexOf('.from("tarifario_fila_oculta")'), src.indexOf("const totalResultado ="));
    assert.match(cuerpo, /if \(errOcultas\)/);
    assert.match(cuerpo, /if \(rVig\.error\)/);
    const ocurrencias = cuerpo.match(/resultadoError = /g) ?? [];
    assert.equal(ocurrencias.length, 2, "ambos fallos (ocultas, identidad) deben reemplazar resultadoError con un mensaje propio");
  });

  test("el contador (totalResultado) sale de las filas VIGENTES, no del snapshot crudo ni de un COUNT separado", () => {
    assert.doesNotMatch(src, /count:\s*"exact",\s*head:\s*true/, "ya no debe quedar la cuenta separada sobre tarifario_resultado crudo");
    assert.match(src, /const totalResultado = resultadoVigente\.length;/);
  });

  test("ArmadoClient recibe resultadoVigente (depurado), nunca el `resultado` crudo", () => {
    assert.match(src, /resultado=\{resultadoVigente as unknown as/);
    assert.doesNotMatch(src, /resultado=\{resultado as unknown as/, "no debe quedar la prop apuntando al snapshot crudo sin depurar");
  });

  test("sin error de paginación, resultadoVigente arranca siendo el crudo (fallback explícito) y solo se reemplaza tras verificar", () => {
    assert.match(src, /let resultadoVigente = resultado;/);
  });
});
