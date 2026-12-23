// Fixture sintético — reproduce el contraejemplo EXACTO del seguimiento R23-1 (Codex): un escritor
// directo con `await fetch(url, {method:"POST", body:"{}"})`. Usado por
// `pruebas/e2e461TransportGuardsGuardia.test.ts` para probar, en un proceso hijo aislado, que la barrera
// de red real (`guardiaRedPruebasUnitarias.cjs`) lo bloquea tanto si el código vive en el archivo de
// prueba mismo (cliente directo) como si vive en un módulo importado (cliente TRANSITIVO).
export async function escribirDirecto(url) {
  return fetch(url, { method: "POST", body: "{}" });
}
