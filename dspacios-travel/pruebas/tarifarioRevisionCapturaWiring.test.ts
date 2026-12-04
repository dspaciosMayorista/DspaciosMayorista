import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// ─────────────────────────────────────────────────────────────────────────
// Migración 181 (publicación atómica del tarifario) — rondas 2 y 3 de
// auditoría.
//
// Ronda 2, hallazgo P1 "la revisión se captura demasiado tarde":
// `generarTarifario` leía armado_paquetes, armado_vuelos, armado_empaquetados,
// armado_hoteles, armado_servicios y servicio_tarifa_pax ANTES de llamar
// `iniciar_generacion_tarifario` — un cambio concurrente entre esa lectura y
// la captura de la revisión podía dejar el cálculo usando datos viejos bajo
// una revisión NUEVA, que `publicar_tarifario_resultado` acepta por coincidir.
//
// Ronda 3, hallazgo P1 "carrera entre moneda preliminar y autoritativa": la
// corrección de la ronda 2 introdujo una fase "preliminar" que leía y
// escribía `armado_paquetes.moneda` ANTES del token, precisamente para poder
// escribirla sin invalidar el snapshot que se iba a publicar. Pero esa
// escritura preliminar podía quedar desactualizada si una fuente cambiaba
// justo entre esa lectura y la captura del token (la revisión ya reflejaría
// el cambio, así que la publicación no se rechazaba, pero la CACHÉ de moneda
// seguía con el valor viejo). La corrección final: moneda es un dato
// DERIVADO del mismo cálculo que produce `filas` — se resuelve UNA sola vez
// con las lecturas autoritativas y se persiste DENTRO de
// `publicar_tarifario_resultado` (mismo commit que las filas). Ya no hace
// falta ninguna fase preliminar: el token se captura como la PRIMERA
// operación de toda la función, sin ninguna lectura antes.
//
// Se verifica por inspección del código FUENTE real (mismo criterio que
// `pruebas/bernaloIntegracionGuardWiring.test.ts`: `computo.ts`/
// `paquetes/actions.ts` requieren Supabase real, "use server", next/headers).
// ─────────────────────────────────────────────────────────────────────────

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const paqueteActions = readFileSync(join(raiz, "app/(dashboard)/dashboard/paquetes/actions.ts"), "utf8");

// Mismo extractor de cuerpo balanceando llaves que el resto del wiring de
// este proyecto.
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

describe("generarTarifario — NINGUNA lectura ocurre antes de capturar el token de generación (ronda 3: ni siquiera la moneda)", () => {
  const cuerpo = cuerpoFuncion(paqueteActions, "export async function generarTarifario(paqueteId: number, opciones: OpcionesGenerar = {}): Promise<Result> {");
  const idxIniciar = cuerpo.indexOf('sb.rpc("iniciar_generacion_tarifario"');

  test('existe exactamente UNA llamada a iniciar_generacion_tarifario dentro de generarTarifario', () => {
    assert.notEqual(idxIniciar, -1, "no se encontró la llamada a iniciar_generacion_tarifario");
    const ultima = cuerpo.lastIndexOf('sb.rpc("iniciar_generacion_tarifario"');
    assert.equal(idxIniciar, ultima, "debe haber una sola llamada a iniciar_generacion_tarifario en toda la función");
  });

  test("iniciar_generacion_tarifario es la PRIMERA operación de Supabase — cero lecturas de cualquier fuente antes (ronda 3: ni siquiera la moneda preliminar)", () => {
    const antesDelToken = cuerpo.slice(0, idxIniciar);
    // Ninguna tabla fuente del cálculo debe aparecer ANTES del token — ni
    // siquiera acotada a columnas de moneda (eso era la fase preliminar de
    // la ronda 2, retirada en la ronda 3).
    for (const tabla of [
      "armado_paquetes", "armado_vuelos", "armado_empaquetados", "armado_hoteles",
      "armado_servicios", "servicio_tarifa_pax", "hotel_temporadas", "tarifa_hotel", "hotel_tarifas_unidad",
    ]) {
      assert.doesNotMatch(antesDelToken, new RegExp(`\\.from\\("${tabla}"\\)`), `${tabla} no debe leerse antes de capturar el token de generación`);
    }
    // Sin identificadores de código de la fase preliminar de moneda (ronda 2,
    // retirada en la ronda 3) — busca los NOMBRES DE VARIABLE exactos, no la
    // palabra "preliminar" en prosa (que sí puede aparecer en comentarios
    // explicando por qué ya no existe esa fase).
    for (const identificador of ["paqueteMonedaPrelim", "hotelesMonedaPrelim", "serviciosMonedaPrelim", "monedaDePrelim"]) {
      assert.doesNotMatch(antesDelToken, new RegExp(`\\b${identificador}\\b`), `no debe quedar el identificador "${identificador}" de la fase preliminar retirada`);
    }
  });

  test("la lectura completa de armado_paquetes (pq, con destinos) ocurre DESPUÉS de iniciar_generacion_tarifario", () => {
    const idxPq = cuerpo.indexOf('.select("*, destinos(nombre)")');
    assert.notEqual(idxPq, -1, "no se encontró la lectura completa de armado_paquetes");
    assert.ok(idxIniciar < idxPq, "la lectura autoritativa de armado_paquetes debe ocurrir DESPUÉS de capturar el token");
  });

  test("las lecturas de armado_vuelos, armado_empaquetados, armado_hoteles y armado_servicios (el Promise.all autoritativo) ocurren DESPUÉS de iniciar_generacion_tarifario, y cada tabla se lee UNA sola vez", () => {
    for (const tabla of ["armado_vuelos", "armado_empaquetados", "armado_hoteles", "armado_servicios"]) {
      const ocurrencias = [...cuerpo.matchAll(new RegExp(`\\.from\\("${tabla}"\\)`, "g"))];
      assert.equal(ocurrencias.length, 1, `${tabla} debe leerse EXACTAMENTE una vez en toda la función (ya no hay fase preliminar) — se encontraron ${ocurrencias.length}`);
      assert.ok(idxIniciar < ocurrencias[0].index!, `la lectura de ${tabla} debe ocurrir DESPUÉS de capturar el token`);
    }
  });

  test("la lectura de las vigencias de los servicios (cargarVigenciasServicios, sin GENERAL) ocurre DESPUÉS de iniciar_generacion_tarifario", () => {
    const idxGrupos = cuerpo.indexOf("cargarVigenciasServicios(");
    assert.notEqual(idxGrupos, -1, "no se encontró la lectura de las vigencias de los servicios");
    assert.ok(idxIniciar < idxGrupos, "la lectura de vigencias debe ocurrir DESPUÉS de capturar el token");
  });

  test("la validación de consistencia de moneda (evaluarPublicacion90: moneda de publicación, mezcla de monedas y TRM) ocurre DESPUÉS de iniciar_generacion_tarifario — usa los datos autoritativos", () => {
    const idxValidacion = cuerpo.indexOf("evaluarPublicacion90({");
    assert.notEqual(idxValidacion, -1);
    assert.ok(idxIniciar < idxValidacion, "la validación estricta de moneda debe ejecutarse sobre datos autoritativos, después del token");
    assert.match(cuerpo.slice(idxValidacion), /if \(!ev\.ok \|\| !ev\.monedaPublicacion\) return await fallar\(mensajeEvaluacion90\(ev\)\)/, "un resultado negativo de la evaluación debe detener la publicación");
  });

  test("la guardia de dinámico 100% unidad (hotelIds.length === 0 && hotelesBernaloFilas.length > 0) ocurre DESPUÉS de iniciar_generacion_tarifario — usa hotelIds derivado de la lectura autoritativa", () => {
    const idxGuardia = cuerpo.indexOf('if (tipo === "dinamico" && hotelIds.length === 0 && hotelesBernaloFilas.length > 0) {');
    assert.notEqual(idxGuardia, -1);
    assert.ok(idxIniciar < idxGuardia, "la guardia dinámico/Bernalo debe evaluarse sobre hotelIds autoritativo, después del token");
  });
});

describe("generarTarifario — moneda es un dato DERIVADO, persistido DENTRO de publicar_tarifario_resultado (auditoría de Fase 1, ronda 3)", () => {
  const cuerpo = cuerpoFuncion(paqueteActions, "export async function generarTarifario(paqueteId: number, opciones: OpcionesGenerar = {}): Promise<Result> {");

  test("no existe ninguna escritura directa de armado_paquetes.moneda desde generarTarifario — la única vía es p_moneda del RPC de publicación", () => {
    assert.doesNotMatch(cuerpo, /\.from\("armado_paquetes"\)\.update\(\{\s*moneda/, "no debe haber un UPDATE directo de moneda — ahora se persiste dentro del RPC de publicación");
  });

  test("publicar_tarifario_resultado recibe p_moneda: paqueteMoneda (el valor autoritativo)", () => {
    const idxPublicar = cuerpo.indexOf('sb.rpc("publicar_tarifario_resultado"');
    assert.notEqual(idxPublicar, -1);
    const bloque = cuerpo.slice(idxPublicar, idxPublicar + 400);
    assert.match(bloque, /p_moneda: paqueteMoneda,/, "el RPC de publicación debe recibir la moneda autoritativa calculada en esta misma función");
  });
});

describe("generarTarifario — mensajes técnicos NUNCA se persisten crudos en tarifario_error (auditoría de Fase 1, hallazgos P2 de las rondas 2 y 3)", () => {
  const cuerpo = cuerpoFuncion(paqueteActions, "export async function generarTarifario(paqueteId: number, opciones: OpcionesGenerar = {}): Promise<Result> {");

  test("existe un mensaje FIJO de módulo para errores técnicos (ronda 3: compartido también por el fallo de iniciar_generacion_tarifario, ANTES de que exista token)", () => {
    // Ronda 3: MENSAJE_ERROR_TECNICO_TARIFARIO se movió a nivel de MÓDULO
    // (fuera de la función) para poder usarse también en el fallo de
    // `iniciar_generacion_tarifario`, que ocurre antes de que exista
    // `generacion`/`fallarTecnico`. Por eso se busca en el archivo COMPLETO,
    // no solo en `cuerpo` (el cuerpo de la función ya no lo declara).
    assert.match(paqueteActions, /^const MENSAJE_ERROR_TECNICO_TARIFARIO =/m);
    // Y NO debe quedar una segunda declaración local (duplicada) dentro de
    // la función — una sola fuente de verdad para el mensaje.
    assert.doesNotMatch(cuerpo, /const MENSAJE_ERROR_TECNICO_TARIFARIO =/);
  });

  test("fallarTecnico() usa el mensaje de módulo tanto para persistir como para devolver — nunca el detalle crudo", () => {
    const idxFallarTecnico = cuerpo.indexOf("const fallarTecnico = async (error: unknown, contexto?: string)");
    assert.notEqual(idxFallarTecnico, -1, "no se encontró fallarTecnico() — ¿sigue recibiendo solo un string en vez del error completo?");
    const cuerpoFallarTecnico = cuerpo.slice(idxFallarTecnico, cuerpo.indexOf("};", idxFallarTecnico) + 2);
    assert.match(cuerpoFallarTecnico, /console\.error\(/, "el detalle crudo debe registrarse server-side");
    assert.match(cuerpoFallarTecnico, /marcarFallo\(MENSAJE_ERROR_TECNICO_TARIFARIO,/, "debe persistir el mensaje FIJO, nunca el detalle crudo");
    assert.match(cuerpoFallarTecnico, /return \{ ok: false, error: MENSAJE_ERROR_TECNICO_TARIFARIO \}/, "debe devolver el mensaje FIJO, nunca el detalle crudo");
    assert.doesNotMatch(cuerpoFallarTecnico, /marcarFallo\(detalleCrudo/, "fallarTecnico NUNCA debe pasar el detalle crudo a marcarFallo");
  });

  test("#352: fallarTecnico() recibe el error COMPLETO (unknown) — nunca solo .message — para poder clasificarlo por SQLSTATE real, y calcula esTransitorio ANTES de marcarFallo", () => {
    const idxFallarTecnico = cuerpo.indexOf("const fallarTecnico = async (error: unknown, contexto?: string)");
    assert.notEqual(idxFallarTecnico, -1);
    const cuerpoFallarTecnico = cuerpo.slice(idxFallarTecnico, cuerpo.indexOf("};", idxFallarTecnico) + 2);
    assert.match(cuerpoFallarTecnico, /const esTransitorio = esTimeoutPostgres\(error\);/, "debe clasificar con esTimeoutPostgres(error) — el error COMPLETO, no un string ya extraído");
    assert.match(cuerpoFallarTecnico, /debeMarcarAutomatico\(\s*\{\s*segundoPlano:\s*!!opciones\.segundoPlano,\s*esTransitorio\s*\}\s*\)/, "el candado automático de esta fase debe usar la función PURA debeMarcarAutomatico, con la MISMA esTransitorio recién calculada");
  });

  test("ningún .message crudo de los errores de Supabase/Postgres (ePq, eTarifasBernalo, ePublicar, y los 4 de la lectura autoritativa) se pasa a fallar() ni a fallarTecnico() — el error COMPLETO va a fallarTecnico(), nunca solo su .message (perdería el SQLSTATE)", () => {
    for (const variable of ["ePq", "eTarifasBernalo", "ePublicar", "eVuelosSel", "eEmpaquetadosSel", "eHotelesSel", "eServiciosSel"]) {
      const patronCrudo = new RegExp(`return await fallar\\(${variable}\\.message\\)`);
      assert.doesNotMatch(cuerpo, patronCrudo, `${variable}.message no debe pasarse a fallar() directo — debe ir por fallarTecnico()`);
      const patronMensajeAFallarTecnico = new RegExp(`return await fallarTecnico\\(${variable}\\.message\\)`);
      assert.doesNotMatch(cuerpo, patronMensajeAFallarTecnico, `${variable}.message NUNCA debe pasarse a fallarTecnico() — perdería el .code; debe pasarse el error completo`);
      const patronCompleto = new RegExp(`return await fallarTecnico\\(${variable}\\)`);
      assert.match(cuerpo, patronCompleto, `${variable} (el error COMPLETO, sin .message) debe pasarse a fallarTecnico()`);
    }
  });

  test("ronda 3: el fallo de iniciar_generacion_tarifario (eGen) nunca expone .message ni intenta marcar la generación como fallida — todavía no existe ningún token que marcar", () => {
    const idxIniciar = cuerpo.indexOf('sb.rpc("iniciar_generacion_tarifario"');
    const idxSiguienteConst = cuerpo.indexOf("generacion = genRows[0].generacion", idxIniciar);   // con la reanudación (publicación por lotes) la generación se asigna en la rama «nueva» del if
    assert.notEqual(idxSiguienteConst, -1);
    const bloqueFalloInicio = cuerpo.slice(idxIniciar, idxSiguienteConst);
    assert.doesNotMatch(bloqueFalloInicio, /return \{ ok: false, error: eGen/, "eGen.message no debe devolverse directo");
    assert.doesNotMatch(bloqueFalloInicio, /marcarFallo\(/, "no puede llamarse marcarFallo() antes de que exista generacion/revisionCapturada");
    assert.match(bloqueFalloInicio, /return \{ ok: false, error: MENSAJE_ERROR_TECNICO_TARIFARIO \};/, "debe devolver el mensaje fijo de módulo");
    assert.match(bloqueFalloInicio, /console\.error\(/, "el detalle de eGen debe registrarse server-side");
  });
});

describe("#352 — clasificación transitorio/definitivo de un error FORZADO en una lectura POSTERIOR al token (fase autoritativa)", () => {
  // No es viable invocar generarTarifario() de verdad en este entorno de pruebas (mismo motivo documentado en
  // regenerarTarifariosDeHotel.test.ts: next/cache no resuelve bajo node --test). Se fuerza el error construyendo
  // exactamente la forma que Supabase-js entrega (PostgrestError: {code, message}) y corriéndolo por la MISMA cadena
  // de clasificación que usa fallarTecnico() de verdad (esTimeoutPostgres → debeMarcarAutomatico) — no una simulación
  // aparte. El cableado de que fallarTecnico() llama exactamente esa cadena ya quedó probado arriba por inspección de
  // fuente; esto prueba el RESULTADO de esa cadena para los casos concretos que pide el requisito.
  test("timeout FORZADO (57014) en una lectura posterior al token: transitorio → NUNCA activa un aviso nuevo, aunque sea automático", async () => {
    const { esTimeoutPostgres } = await import("../lib/tarifario/cronometroGeneracion.ts");
    const { debeMarcarAutomatico } = await import("../lib/tarifario/regeneracionHotel.ts");
    const timeoutForzado = { code: "57014", message: "canceling statement due to statement timeout" };
    const esTransitorio = esTimeoutPostgres(timeoutForzado);
    assert.equal(esTransitorio, true, "57014 debe clasificar como transitorio");
    assert.equal(debeMarcarAutomatico({ segundoPlano: true, esTransitorio }), false, "un timeout en la fase autoritativa NUNCA debe activar el aviso, ni siendo automático");
  });

  test("bloqueo temporal FORZADO (55P03) y deadlock FORZADO (40P01) en una lectura posterior al token: ambos transitorios → NUNCA activan un aviso nuevo", async () => {
    const { esTimeoutPostgres } = await import("../lib/tarifario/cronometroGeneracion.ts");
    const { debeMarcarAutomatico } = await import("../lib/tarifario/regeneracionHotel.ts");
    for (const forzado of [{ code: "55P03", message: "could not obtain lock on row" }, { code: "40P01", message: "deadlock detected" }]) {
      const esTransitorio = esTimeoutPostgres(forzado);
      assert.equal(esTransitorio, true, `${forzado.code} debe clasificar como transitorio`);
      assert.equal(debeMarcarAutomatico({ segundoPlano: true, esTransitorio }), false, `${forzado.code} en la fase autoritativa NUNCA debe activar el aviso`);
    }
  });

  test("fallo DEFINITIVO forzado (otro SQLSTATE, p. ej. 23503 FK o 42501 permiso) en una lectura posterior al token: SÍ activa el aviso cuando es en segundo plano", async () => {
    const { esTimeoutPostgres } = await import("../lib/tarifario/cronometroGeneracion.ts");
    const { debeMarcarAutomatico } = await import("../lib/tarifario/regeneracionHotel.ts");
    for (const forzado of [{ code: "23503", message: "violates foreign key constraint" }, { code: "42501", message: "permission denied for table armado_paquetes" }]) {
      const esTransitorio = esTimeoutPostgres(forzado);
      assert.equal(esTransitorio, false, `${forzado.code} NO debe clasificar como transitorio`);
      assert.equal(debeMarcarAutomatico({ segundoPlano: true, esTransitorio }), true, `${forzado.code} en segundo plano SÍ debe activar el aviso — es un fallo DEFINITIVO del intento vigente`);
    }
  });

  test("el mismo fallo DEFINITIVO, pero del camino MANUAL (segundoPlano=false): nunca activa el aviso", async () => {
    const { esTimeoutPostgres } = await import("../lib/tarifario/cronometroGeneracion.ts");
    const { debeMarcarAutomatico } = await import("../lib/tarifario/regeneracionHotel.ts");
    const definitivo = { code: "23503", message: "violates foreign key constraint" };
    assert.equal(debeMarcarAutomatico({ segundoPlano: false, esTransitorio: esTimeoutPostgres(definitivo) }), false);
  });

  test("el comportamiento OPERATIVO del intento no depende de esta clasificación: fallarTecnico() siempre marca 'fallido' y devuelve el mismo mensaje fijo, sea transitorio o definitivo", () => {
    const cuerpo = cuerpoFuncion(paqueteActions, "export async function generarTarifario(paqueteId: number, opciones: OpcionesGenerar = {}): Promise<Result> {");
    const idxFallarTecnico = cuerpo.indexOf("const fallarTecnico = async (error: unknown, contexto?: string)");
    const cuerpoFallarTecnico = cuerpo.slice(idxFallarTecnico, cuerpo.indexOf("};", idxFallarTecnico) + 2);
    // marcarFallo() se llama SIEMPRE (una sola vez, sin ramas condicionadas por esTransitorio) — lo único que varía con
    // esTransitorio es el segundo argumento (automatico), nunca si se llama o qué mensaje/estado persiste.
    assert.equal([...cuerpoFallarTecnico.matchAll(/marcarFallo\(/g)].length, 1, "marcarFallo debe llamarse exactamente una vez, sin bifurcar por esTransitorio");
    assert.doesNotMatch(cuerpoFallarTecnico, /if\s*\(\s*esTransitorio\s*\)[\s\S]*return/, "no debe existir un 'return' condicionado por esTransitorio — el comportamiento operativo (marcar fallido, devolver el mensaje fijo) es el MISMO en los dos casos");
  });
});
