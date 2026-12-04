import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// ─────────────────────────────────────────────────────────────────────────
// Migración 352 — aviso persistente «Regeneración automática fallida» (listado de Paquetes), SIN ocultar nada por su cuenta: el
// ocultamiento preciso (solo la tarifa afectada, nunca otra tarifa válida del mismo paquete) ya lo deciden, al momento del CAMBIO,
// `tarifario_evaluar_ocultar`/`tarifario_invalidar` (260/181) — ver la cabecera de la migración SQL para el detalle completo. El
// candado de negocio ("¿esto fue automático o manual?") vive en el código TypeScript: `opciones.segundoPlano` YA era la señal
// exacta de "nadie en pantalla pidió esto" (ver `enSegundoPlano()`); esta migración le da un destino persistente — una bandera que
// SOLO SUBE (con OR, nunca una asignación que la baje) y que solo un trigger de éxito apaga. Verificado end-to-end contra la
// cadena completa de migraciones con PGlite (incluye el escenario de un paquete con dos tarifas, una afectada y una válida) y por
// la batería SQL `supabase/scripts/test_352_regeneracion_automatica_fallida.sql`. Aquí se verifica por inspección del código
// FUENTE real (mismo criterio que `tarifarioRevisionCapturaWiring.test.ts`: `paquetes/actions.ts` requiere Supabase real, "use
// server", next/headers) que:
//   1) CADA llamada "en segundo plano" (hotel/bloqueo/servicio/vuelo/salida editados) pasa `p_automatico: true` al RPC de fallo, y
//      `automatico: true` al controlador de publicación por lotes (para que la COLA también pueda marcar el origen si falla sola).
//   2) El click MANUAL de «Generar tarifario» y su reanudación (`continuarPublicacionTarifario`) NUNCA pasan `segundoPlano` — así
//      que ambos reciben el default (false): un fallo manual nunca sube la bandera (pero tampoco la baja si ya estaba en true).
//   3) El listado (`paquetesConRegeneracionAutomaticaFallida`) filtra por `activo=true` Y `tarifario_fallo_automatico=true` —
//      nunca por `tarifario_estado` (un reintento, manual o automático, EN CURSO pone el estado en 'recalculando', no en
//      'fallido', y el aviso debe sobrevivir a eso).
//   4) La página del listado solo muestra el aviso cuando hay paquetes, y cada ítem enlaza a `/dashboard/paquetes/{id}`
//      (la pantalla con el botón «Generar tarifario»).
// ─────────────────────────────────────────────────────────────────────────

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const paqueteActions = readFileSync(join(raiz, "app/(dashboard)/dashboard/paquetes/actions.ts"), "utf8");
const armadoClient = readFileSync(join(raiz, "app/(dashboard)/dashboard/paquetes/[id]/ArmadoClient.tsx"), "utf8");
const serviciosActions = readFileSync(join(raiz, "app/(dashboard)/dashboard/producto/servicios/actions.ts"), "utf8");
const vuelosActions = readFileSync(join(raiz, "app/(dashboard)/dashboard/vuelos/actions.ts"), "utf8");
const pageTsx = readFileSync(join(raiz, "app/(dashboard)/dashboard/paquetes/page.tsx"), "utf8");

// Mismo extractor de cuerpo balanceando llaves que el resto del wiring de este proyecto.
function cuerpoFuncion(fuenteCompleta: string, firmaOAncla: string): string {
  const idx = fuenteCompleta.indexOf(firmaOAncla);
  assert.ok(idx > -1, `no se encontró "${firmaOAncla}" en el archivo`);
  let profundidadParen = 0;
  let profundidadAngulo = 0;
  let idxLlaveInicial = -1;
  for (let i = idx; i < fuenteCompleta.length; i++) {
    const ch = fuenteCompleta[i];
    if (ch === "(") profundidadParen++;
    else if (ch === ")") profundidadParen--;
    else if (ch === "<") profundidadAngulo++;
    else if (ch === ">") profundidadAngulo--;
    else if (ch === "{" && profundidadParen === 0 && profundidadAngulo === 0) { idxLlaveInicial = i; break; }
  }
  assert.ok(idxLlaveInicial > -1, `no se encontró el "{" real del cuerpo tras "${firmaOAncla}"`);
  let profundidad = 0;
  for (let i = idxLlaveInicial; i < fuenteCompleta.length; i++) {
    if (fuenteCompleta[i] === "{") profundidad++;
    else if (fuenteCompleta[i] === "}") {
      profundidad--;
      if (profundidad === 0) return fuenteCompleta.slice(idx, i + 1);
    }
  }
  throw new Error(`no se encontró el cierre del cuerpo de "${firmaOAncla}"`);
}

describe("marcar_generacion_fallida — p_automatico viaja EXACTAMENTE con lo que cada caller decide (segundoPlano puro para negocio; segundoPlano Y no-transitorio para técnico)", () => {
  const cuerpo = cuerpoFuncion(paqueteActions, "export async function generarTarifario(paqueteId: number, opciones: OpcionesGenerar = {}): Promise<Result> {");

  test("marcarFallo(mensaje, automatico) pasa automatico TAL CUAL a p_automatico (nunca recalcula ni usa un literal fijo)", () => {
    const idxMarcarFallo = cuerpo.indexOf("const marcarFallo = async");
    assert.notEqual(idxMarcarFallo, -1, "no se encontró marcarFallo()");
    const cuerpoMarcarFallo = cuerpo.slice(idxMarcarFallo, cuerpo.indexOf("};", idxMarcarFallo) + 2);
    assert.match(cuerpoMarcarFallo, /const marcarFallo = async \(mensajePersistido: string, automatico: boolean\)/, "marcarFallo debe recibir `automatico` como parámetro — el candado (segundoPlano, y si aplica, no-transitorio) ya se decidió en el caller");
    assert.match(cuerpoMarcarFallo, /sb\.rpc\("marcar_generacion_fallida"/, "marcarFallo debe llamar marcar_generacion_fallida");
    assert.match(cuerpoMarcarFallo, /p_automatico:\s*automatico,/, "p_automatico debe ser el parámetro recibido tal cual, nunca recalculado aquí dentro");
  });

  test("fallar() (error de NEGOCIO) pasa automatico: !!opciones.segundoPlano — sin noción de transitorio (nunca hubo una escritura ambigua en la base)", () => {
    const idxFallar = cuerpo.indexOf("const fallar = async (mensaje: string)");
    assert.notEqual(idxFallar, -1, "no se encontró fallar()");
    const cuerpoFallar = cuerpo.slice(idxFallar, cuerpo.indexOf("};", idxFallar) + 2);
    assert.match(cuerpoFallar, /marcarFallo\(mensaje,\s*!!opciones\.segundoPlano\)/, "fallar() debe pasar automatico: !!opciones.segundoPlano, la misma señal que ya decide si un fallo por falta de presupuesto se marca sin pantalla que lo reintente");
  });

  test("#352: fallarTecnico() (error TÉCNICO, fase autoritativa DESPUÉS del token) pasa automatico: debeMarcarAutomatico({segundoPlano, esTransitorio}) — un timeout/bloqueo/deadlock (57014/55P03/40P01) en esta fase NUNCA debe armar el aviso, aunque sea en segundo plano", () => {
    const idxFallarTecnico = cuerpo.indexOf("const fallarTecnico = async (error: unknown, contexto?: string)");
    assert.notEqual(idxFallarTecnico, -1, "no se encontró fallarTecnico() — ¿sigue con la firma vieja (solo string)?");
    const cuerpoFallarTecnico = cuerpo.slice(idxFallarTecnico, cuerpo.indexOf("};", idxFallarTecnico) + 2);
    assert.match(
      cuerpoFallarTecnico,
      /marcarFallo\(MENSAJE_ERROR_TECNICO_TARIFARIO,\s*debeMarcarAutomatico\(\s*\{\s*segundoPlano:\s*!!opciones\.segundoPlano,\s*esTransitorio\s*\}\s*\)\)/,
      "fallarTecnico() debe pasar automatico: debeMarcarAutomatico({segundoPlano: !!opciones.segundoPlano, esTransitorio}) — nunca !!opciones.segundoPlano a secas, que armaría el aviso incluso para un timeout/bloqueo/deadlock"
    );
  });
});

describe("marcar_fallo_inicio_automatico — cubre el fallo de iniciar_generacion_tarifario MISMO, solo en el camino automático, nunca para un fallo transitorio, y solo con lo observado DENTRO de esa misma operación SQL", () => {
  const cuerpo = cuerpoFuncion(paqueteActions, "export async function generarTarifario(paqueteId: number, opciones: OpcionesGenerar = {}): Promise<Result> {");

  test("existe exactamente UNA llamada sb.rpc(\"marcar_fallo_inicio_automatico\"...), dentro del bloque if (eGen || !genRows || !genRows.length), y gateada por debeMarcarFalloInicioAutomatico(...)", () => {
    const ocurrencias = [...cuerpo.matchAll(/sb\.rpc\("marcar_fallo_inicio_automatico"/g)];
    assert.equal(ocurrencias.length, 1, "debe haber exactamente una llamada; duplicarla arriesgaría marcar el aviso dos veces o en un lugar equivocado");
    const idxBloqueEGen = cuerpo.indexOf("if (eGen || !genRows || !genRows.length) {");
    assert.notEqual(idxBloqueEGen, -1, "no se encontró el bloque de fallo de iniciar_generacion_tarifario");
    const idxLlamada = ocurrencias[0].index;
    const idxCierreBloque = cuerpo.indexOf("return { ok: false, error: MENSAJE_ERROR_TECNICO_TARIFARIO };", idxBloqueEGen);
    assert.ok(idxBloqueEGen < idxLlamada && idxLlamada < idxCierreBloque, "la llamada debe vivir DENTRO del bloque de fallo de iniciar_generacion_tarifario, antes de devolver el error");
    const idxIfGate = cuerpo.lastIndexOf("if (debeMarcarFalloInicioAutomatico(", idxLlamada);
    assert.ok(idxIfGate > idxBloqueEGen && idxIfGate < idxLlamada, "la llamada debe estar gateada por debeMarcarFalloInicioAutomatico(...) — la función PURA que decide automático + no transitorio + observación disponible, nunca un `if (opciones.segundoPlano)` inline que se olvidaría de lo demás");
  });

  test("parsea lo observado del MISMO error de iniciar_generacion_tarifario (eGen?.details) — nunca una lectura aparte de armado_paquetes dentro de este bloque (eso violaría la invariante de 'ninguna lectura antes del token', ronda 3)", () => {
    assert.match(cuerpo, /const antesIniciar = parseAntesIniciarGeneracion\(eGen\?\.details\);/, "debe parsear eGen?.details con parseAntesIniciarGeneracion — el MISMO error que iniciar_generacion_tarifario ya devolvió, nunca una consulta aparte");
    const idxBloqueEGen = cuerpo.indexOf("if (eGen || !genRows || !genRows.length) {");
    const idxAntes = cuerpo.indexOf("const antesIniciar = parseAntesIniciarGeneracion(");
    const idxCierreBloque = cuerpo.indexOf("return { ok: false, error: MENSAJE_ERROR_TECNICO_TARIFARIO };", idxBloqueEGen);
    assert.ok(idxBloqueEGen < idxAntes && idxAntes < idxCierreBloque, "el parseo debe vivir DENTRO del bloque de fallo de iniciar_generacion_tarifario");
    const bloqueFalloInicio = cuerpo.slice(idxBloqueEGen, idxCierreBloque);
    assert.doesNotMatch(bloqueFalloInicio, /\.from\(/, "dentro de este bloque específico no debe aparecer ninguna consulta .from(...) — ni de armado_paquetes ni de ninguna otra tabla");
  });

  test("el candado llama a la función PURA con segundoPlano, esTransitorio (derivado de esTimeoutPostgres(eGen)) y antes (lo parseado)", () => {
    const idxIfGate = cuerpo.indexOf("if (debeMarcarFalloInicioAutomatico(");
    assert.notEqual(idxIfGate, -1);
    const bloque = cuerpo.slice(idxIfGate, idxIfGate + 200);
    assert.match(bloque, /segundoPlano:\s*!!opciones\.segundoPlano/);
    assert.match(bloque, /esTransitorio/, "debe pasar la misma variable que decide 'timeout' vs 'fallo_tecnico' en medir() — un fallo transitorio nunca debe encender el aviso");
    assert.match(bloque, /antes:\s*antesIniciar/, "debe pasar lo parseado del MISMO error — nunca un valor leído aparte");
  });

  test("esTransitorio se deriva de esTimeoutPostgres(eGen), ANTES de llamar a medir() — y generarTarifario sigue sin leer NINGUNA fuente antes de capturar el token (ver tarifarioRevisionCapturaWiring.test.ts)", () => {
    assert.match(cuerpo, /const esTransitorio = esTimeoutPostgres\(eGen\);/, "debe existir una variable esTransitorio derivada de esTimeoutPostgres(eGen) — reutilizada tanto por medir() como por el candado del aviso");
  });

  test("nunca se llama desde la rama de reanudación (opciones.reanudar)", () => {
    const idxReanudar = cuerpo.indexOf("if (opciones.reanudar) {");
    const idxElse = cuerpo.indexOf("} else {", idxReanudar);
    const bloqueReanudar = cuerpo.slice(idxReanudar, idxElse);
    assert.doesNotMatch(bloqueReanudar, /marcar_fallo_inicio_automatico/, "la reanudación manual nunca debe poder disparar este aviso");
  });

  test("pasa p_paquete_id, el mensaje fijo de módulo (nunca un .message crudo) y lo OBSERVADO (antesIniciar.generacion/.revision) — nunca un literal", () => {
    const idx = cuerpo.indexOf('sb.rpc("marcar_fallo_inicio_automatico"');
    assert.notEqual(idx, -1);
    const bloque = cuerpo.slice(idx, idx + 350);
    assert.match(bloque, /p_paquete_id:\s*paqueteId/);
    assert.match(bloque, /p_error:\s*MENSAJE_ERROR_TECNICO_TARIFARIO/, "nunca debe persistirse el .message crudo de eGen — mismo criterio que el resto de fallarTecnico()");
    assert.match(bloque, /p_generacion_observada:\s*antesIniciar!\.generacion/);
    assert.match(bloque, /p_revision_observada:\s*antesIniciar!\.revision/);
  });
});

describe("parseAntesIniciarGeneracion (lib/tarifario/regeneracionHotel.ts) — parser PURO del DETAIL \"antes=<gen>,<rev>\"", () => {
  test("parsea el formato exacto", async () => {
    const { parseAntesIniciarGeneracion } = await import("../lib/tarifario/regeneracionHotel.ts");
    assert.deepEqual(parseAntesIniciarGeneracion("antes=10,11"), { generacion: 10, revision: 11 });
    assert.deepEqual(parseAntesIniciarGeneracion("  antes=0,7  "), { generacion: 0, revision: 7 });
  });

  test("null para cualquier cosa que no sea exactamente ese formato — nunca adivina un valor parcial", async () => {
    const { parseAntesIniciarGeneracion } = await import("../lib/tarifario/regeneracionHotel.ts");
    for (const entrada of [undefined, null, "", "antes=10", "antes=10,", "antes=,11", "gen=10,rev=11", "antes=10,11,12", "ANTES=10,11", 123, {}]) {
      assert.equal(parseAntesIniciarGeneracion(entrada), null, `entrada: ${JSON.stringify(entrada)}`);
    }
  });
});

describe("debeMarcarFalloInicioAutomatico (lib/tarifario/regeneracionHotel.ts) — candado PURO del aviso al INICIAR, con pruebas de comportamiento real (no solo de cableado)", () => {
  const ANTES = { generacion: 10, revision: 11 };

  test("fallo DEFINITIVO, automático, con lo observado disponible → true", async () => {
    const { debeMarcarFalloInicioAutomatico } = await import("../lib/tarifario/regeneracionHotel.ts");
    assert.equal(debeMarcarFalloInicioAutomatico({ segundoPlano: true, esTransitorio: false, antes: ANTES }), true);
  });

  test("fallo TRANSITORIO (aunque sea automático y con lo observado) → false — nunca enciende el aviso sobre algo ambiguo", async () => {
    const { debeMarcarFalloInicioAutomatico } = await import("../lib/tarifario/regeneracionHotel.ts");
    assert.equal(debeMarcarFalloInicioAutomatico({ segundoPlano: true, esTransitorio: true, antes: ANTES }), false);
  });

  test("camino MANUAL (segundoPlano false), aunque el fallo sea definitivo y haya observación → false", async () => {
    const { debeMarcarFalloInicioAutomatico } = await import("../lib/tarifario/regeneracionHotel.ts");
    assert.equal(debeMarcarFalloInicioAutomatico({ segundoPlano: false, esTransitorio: false, antes: ANTES }), false);
  });

  test("sin lo observado (antes=null) → false, incluso automático y definitivo — nunca marca a ciegas", async () => {
    const { debeMarcarFalloInicioAutomatico } = await import("../lib/tarifario/regeneracionHotel.ts");
    assert.equal(debeMarcarFalloInicioAutomatico({ segundoPlano: true, esTransitorio: false, antes: null }), false);
  });

  test("manual Y transitorio Y sin observación → false (ninguna de las tres condiciones por sí sola basta)", async () => {
    const { debeMarcarFalloInicioAutomatico } = await import("../lib/tarifario/regeneracionHotel.ts");
    assert.equal(debeMarcarFalloInicioAutomatico({ segundoPlano: false, esTransitorio: true, antes: null }), false);
  });
});

describe("esTimeoutPostgres (lib/tarifario/cronometroGeneracion.ts) — clasificación desde el error REAL: timeout, bloqueo temporal y deadlock son TRANSITORIOS", () => {
  test("SQLSTATE 57014 (timeout/query_canceled), 55P03 (bloqueo temporal) y 40P01 (deadlock) → true", async () => {
    const { esTimeoutPostgres } = await import("../lib/tarifario/cronometroGeneracion.ts");
    assert.equal(esTimeoutPostgres({ code: "57014", message: "canceling statement due to statement timeout" }), true);
    assert.equal(esTimeoutPostgres({ code: "55P03", message: "could not obtain lock on row" }), true);
    assert.equal(esTimeoutPostgres({ code: "40P01", message: "deadlock detected" }), true);
  });

  test("el mismo texto, sin el campo code (solo message) → también true para las tres", async () => {
    const { esTimeoutPostgres } = await import("../lib/tarifario/cronometroGeneracion.ts");
    assert.equal(esTimeoutPostgres({ message: "canceling statement due to statement timeout" }), true);
    assert.equal(esTimeoutPostgres({ message: "canceling statement due to lock timeout" }), true);
    assert.equal(esTimeoutPostgres({ message: "deadlock detected" }), true);
  });

  test("un fallo REALMENTE definitivo (otro SQLSTATE, p. ej. P0001 de un raise exception propio, o 22000) → false", async () => {
    const { esTimeoutPostgres } = await import("../lib/tarifario/cronometroGeneracion.ts");
    assert.equal(esTimeoutPostgres({ code: "P0001", message: "iniciar_generacion_tarifario: paquete 1 no encontrado o sin permiso de escritura" }), false);
    assert.equal(esTimeoutPostgres({ code: "22000", message: "fallo simulado 22000" }), false);
  });
});

describe("regeneración EN SEGUNDO PLANO (hotel/bloqueo/servicio/vuelo/salida editados) — todas pasan segundoPlano: true", () => {
  test("enSegundoPlano() siempre fija segundoPlano: true", () => {
    const idx = paqueteActions.indexOf("const enSegundoPlano = ");
    assert.notEqual(idx, -1);
    const linea = paqueteActions.slice(idx, paqueteActions.indexOf("\n", idx));
    assert.match(linea, /segundoPlano:\s*true/);
  });

  test("regenerarTarifariosDeHotel, regenerarTarifariosDeHotelAcotado, regenerarTarifariosDeBloqueo y regenerarTarifariosDeServicio llaman generarTarifario con enSegundoPlano(...)", () => {
    for (const fn of [
      "export async function regenerarTarifariosDeHotel(",
      "export async function regenerarTarifariosDeHotelAcotado(",
      "export async function regenerarTarifariosDeBloqueo(",
      "export async function regenerarTarifariosDeServicio(",
    ]) {
      const cuerpo = cuerpoFuncion(paqueteActions, fn);
      assert.match(cuerpo, /generarTarifario\(id,\s*enSegundoPlano\(inicioMs\)\)/, `${fn} debe regenerar con enSegundoPlano(), nunca con un llamado "pelado" (eso perdería la marca de automático)`);
    }
  });

  test("las regeneraciones tras editar/eliminar servicios (producto/servicios/actions.ts) y vuelos (dashboard/vuelos/actions.ts) también pasan segundoPlano: true", () => {
    for (const fuente of [serviciosActions, vuelosActions]) {
      const ocurrencias = [...fuente.matchAll(/generarTarifario\(pid,\s*\{([^}]*)\}\)/g)];
      assert.ok(ocurrencias.length > 0, "se esperaba al menos una llamada a generarTarifario(pid, {...})");
      for (const m of ocurrencias) assert.match(m[1], /segundoPlano:\s*true/, "cada regeneración disparada por una edición de servicio/vuelo debe marcarse segundoPlano: true");
    }
  });
});

describe("el click MANUAL de «Generar tarifario» y su reanudación NUNCA pasan segundoPlano (así el RPC recibe el default automático=false)", () => {
  test("el botón «Generar tarifario» del paquete (ArmadoClient) llama generarTarifario SIN segundoPlano", () => {
    const idx = armadoClient.indexOf("function generar()");
    assert.notEqual(idx, -1, "no se encontró el handler del botón «Generar tarifario»");
    const linea = armadoClient.slice(idx, armadoClient.indexOf("\n", idx));
    assert.match(linea, /generarTarifario\(props\.paqueteId,\s*\{\s*porLotes:\s*true\s*\}\)/, "el click manual debe llamar generarTarifario SOLO con porLotes, nunca con segundoPlano");
    assert.doesNotMatch(linea, /segundoPlano/);
  });

  test("continuarPublicacionTarifario (reanudación tras reabrir el navegador) llama generarTarifario SIN segundoPlano", () => {
    const cuerpo = cuerpoFuncion(paqueteActions, "export async function continuarPublicacionTarifario(paqueteId: number): Promise<Result> {");
    assert.match(cuerpo, /generarTarifario\(paqueteId,\s*\{\s*reanudar:\s*true\s*\}\)/);
    assert.doesNotMatch(cuerpo, /segundoPlano/);
  });
});

describe("publicarPorLotes recibe automatico: !!opciones.segundoPlano (así la COLA puede marcar el origen si falla sola, fuera de esta petición)", () => {
  test("la llamada a publicarPorLotes dentro de generarTarifario pasa automatico: !!opciones.segundoPlano", () => {
    const cuerpo = cuerpoFuncion(paqueteActions, "export async function generarTarifario(paqueteId: number, opciones: OpcionesGenerar = {}): Promise<Result> {");
    const idx = cuerpo.indexOf("await publicarPorLotes(");
    assert.notEqual(idx, -1, "no se encontró la llamada a publicarPorLotes");
    const bloque = cuerpo.slice(idx, idx + 700);
    assert.match(bloque, /automatico:\s*!!opciones\.segundoPlano/, "publicarPorLotes debe recibir la misma señal que marcarFallo — la cola necesita saber el origen del manifiesto para marcar tarifario_fallo_automatico si falla sola, sin esta petición ni el navegador");
  });
});

describe("paquetesConRegeneracionAutomaticaFallida — filtro exacto del aviso persistente", () => {
  const cuerpo = cuerpoFuncion(paqueteActions, "export async function paquetesConRegeneracionAutomaticaFallida(): Promise<");

  test("filtra por activo=true y tarifario_fallo_automatico=true — NUNCA por tarifario_estado", () => {
    assert.match(cuerpo, /\.eq\("activo",\s*true\)/, "el paquete debe seguir activo");
    assert.match(cuerpo, /\.eq\("tarifario_fallo_automatico",\s*true\)/, "un fallo MANUAL (bandera en false) nunca debe aparecer");
    // Un reintento (manual o automático) EN CURSO pone tarifario_estado en 'recalculando' (181, iniciar_generacion_tarifario),
    // no en 'fallido' — si esta consulta exigiera 'fallido' el aviso desaparecería mientras ese reintento corre, exactamente lo
    // que el dueño pidió evitar ("mantén el aviso... aunque un reintento manual esté en curso o falle").
    assert.doesNotMatch(cuerpo, /\.eq\("tarifario_estado"/, "el filtro del aviso NUNCA debe exigir tarifario_estado — solo la bandera decide, para sobrevivir a un reintento 'recalculando' en curso");
  });

  test("nunca afirma 'sin fallos' cuando la consulta falla (mismo criterio que paquetesConTarifarioAnteriorAInfante)", () => {
    assert.match(cuerpo, /if \(error\) return \{ ok: false \};/);
  });
});

describe("page.tsx — el aviso solo se pinta con paquetes, y cada ítem enlaza a la pantalla de «Generar tarifario»", () => {
  test("usa paquetesConRegeneracionAutomaticaFallida y solo renderiza el bloque cuando hay paquetes", () => {
    assert.match(pageTsx, /paquetesConRegeneracionAutomaticaFallida/);
    assert.match(pageTsx, /regeneracionFallida\.ok && regeneracionFallida\.paquetes\.length > 0/);
  });

  test("el texto del aviso dice exactamente qué hacer y qué pasa con las tarifas (nunca afirma que TODO el paquete queda sin reservar — eso lo decide, fila por fila, el ocultamiento preciso que ya existía)", () => {
    const idxAviso = pageTsx.indexOf("regeneracionFallida.ok && regeneracionFallida.paquetes.length > 0");
    assert.notEqual(idxAviso, -1, "no se encontró el bloque del aviso");
    const bloqueAviso = pageTsx.slice(idxAviso, pageTsx.indexOf("pendientesInfante.ok", idxAviso));
    assert.match(bloqueAviso, /Revisa el motivo y vuelve a pulsar\{" "\}/, "debe decir 'Revisa el motivo y vuelve a pulsar Generar tarifario'");
    assert.match(bloqueAviso, /Las tarifas afectadas se retiran y las que siguen vigentes permanecen disponibles\./, "debe aclarar que solo las tarifas AFECTADAS se retiran, y las vigentes SIGUEN disponibles — nunca 'no se puede reservar' sobre el paquete completo");
    assert.doesNotMatch(bloqueAviso, /no se puede reservar/, "no debe quedar, DENTRO de este aviso, la afirmación vieja de que el paquete completo no se puede reservar (el aviso de infante, otro bloque, sí usa esa frase por un motivo distinto y no debe tocarse)");
  });

  test("cada ítem del aviso enlaza a /dashboard/paquetes/{id} (la pantalla con el botón «Generar tarifario»), con el id y el motivo visibles", () => {
    const idx = pageTsx.indexOf("regeneracionFallida.paquetes.map(");
    assert.notEqual(idx, -1);
    const bloque = pageTsx.slice(idx, idx + 400);
    assert.match(bloque, /href=\{`\/dashboard\/paquetes\/\$\{p\.id\}`\}/);
    assert.match(bloque, /#\{p\.id\}/);
    assert.match(bloque, /p\.motivo/);
  });
});
