// R23-1 defectos pendientes (seguimiento, dic-2026) — Prueba del CAMINO REAL de comando standalone:
// se ejecuta con el MISMO flag `--import ./pruebas/support/bootstrapIntegracion461.mjs` que
// `npm run test:integracion:461` usa de verdad (ver package.json) — nunca reconstruida a mano dentro de
// otro test runner. El bootstrap corre primero (valida el destino real — contra el stack desechable
// LOCAL ya aprobado, nunca owner TEST/producción — y carga `guardiaRedE2E461.cjs`); este archivo prueba
// que, con la protección así instalada por el camino real, un destino de aspecto ALOJADO se rechaza sin
// contactarlo nunca (string sintético, jamás resuelto: "nunca contactar owner TEST/producción para
// probar el rechazo"), y que una redirección — incluso hacia un servidor SINTÉTICO levantado por este
// mismo proceso, nunca el stack real — también se rechaza. No repite ninguna verificación financiera ya
// completada (376–378): no toca `cotizaciones`/`solicitar_contrato_cotizacion`.
//
// R23-1 defectos pendientes (seguimiento, ronda 2) — la prueba "una redirección" de abajo apuntaba a un
// servidor sintético que NO está en `E2E461_ORIGENES_PERMITIDOS` (esa lista, fijada por el bootstrap
// real, solo trae el origen del destino ya validado) — así que el rechazo observado era por estar FUERA
// de la lista de permitidos, nunca por la lógica de redirección (`fetchOriginal` nunca llegaba a
// invocarse). Queda renombrada para reflejar exactamente lo que prueba. `guardiaRedE2E461.cjs` lee su
// lista de permitidos UNA sola vez al cargar el módulo (capturada en una variable de módulo, no releída
// desde `process.env` después) — por eso, una vez que el bootstrap real la instaló con el único origen
// aprobado de esta corrida, no hay forma de sumarle un origen sintético adicional sin tocar esa lista
// real (lo que el dueño pidió explícitamente NO hacer: "Do not broaden the normal allowlist or add a
// safety bypass"). La prueba de que una redirección se rechaza AUNQUE el origen de salida esté
// aprobado — y que el destino de la redirección recibe CERO peticiones — vive, con instrumentación
// explícita de conteo, en `pruebas/e2e461TransportGuardsGuardia.test.ts` ("bloquea una redirección...
// recibe CERO peticiones"), que ejercita el MISMO módulo `guardiaRedE2E461.cjs` con un origen
// aprobado real (no el camino de comando, pero la misma lógica de rechazo). No se repite aquí para no
// depender del mismo mecanismo dos veces con fixtures distintos.
//
// Invocar con: node --import ./pruebas/support/bootstrapIntegracion461.mjs --test --experimental-strip-types pruebas-e2e461/proofBootstrapIntegracion461.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

test("camino real de comando — el bootstrap fijó la lista de permitidos ANTES de que este archivo corriera", () => {
  assert.ok(process.env.E2E461_ORIGENES_PERMITIDOS, "bootstrapIntegracion461.mjs debía fijar E2E461_ORIGENES_PERMITIDOS antes de --test");
  assert.ok(process.env.E2E461_ORIGENES_PERMITIDOS.length > 0);
});

test("camino real de comando — un destino de aspecto ALOJADO se rechaza SIN contactarlo nunca (string sintético, nunca owner TEST/producción real)", async () => {
  await assert.rejects(
    () => fetch("https://owner-test-project.supabase.co/rest/v1/cotizaciones"),
    (e) => e.code === "EGUARDIA_RED_E2E461_BLOQUEADA",
  );
});

test("camino real de comando — un servidor SINTÉTICO local, fuera del allowlist que el bootstrap real instaló, se rechaza por lista (no una prueba de redirección: ver nota de cabecera)", async () => {
  const srv = createServer((_req, res) => { res.writeHead(302, { Location: "http://127.0.0.1:1/robo" }); res.end(); });
  await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const { port } = srv.address();
  try {
    // Este servidor NO está en `E2E461_ORIGENES_PERMITIDOS` (esa lista, fijada por el bootstrap real que
    // ya corrió vía --import, solo trae el origen del destino ya validado) — el rechazo es por estar
    // FUERA de la lista de permitidos; `fetchOriginal` nunca se invoca, así que esto NO ejercita la
    // lógica de redirección. La prueba de redirección con conteo de peticiones al destino vive en
    // pruebas/e2e461TransportGuardsGuardia.test.ts (ver nota de cabecera de este archivo).
    await assert.rejects(
      () => fetch(`http://127.0.0.1:${port}/algo`),
      (e) => e.code === "EGUARDIA_RED_E2E461_BLOQUEADA",
    );
  } finally {
    await new Promise((resolve) => srv.close(() => resolve()));
  }
});
