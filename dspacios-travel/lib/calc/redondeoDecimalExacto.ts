// Redondeo DECIMAL-EXACTO, mitades hacia arriba en magnitud (igual que `round(numeric, s)` de PostgreSQL,
// que opera en decimal exacto, sin binario). JS calcula en doble precisión binaria: un producto tan simple
// como 1,13 × 0,50 = 0,565 matemático exacto se guarda como 0,56499999999999994671… — `Math.round(x*100)/100`
// redondearía ese caso HACIA ABAJO (0,56), divergiendo de PostgreSQL (0,57). La causa no es el cálculo en sí
// (1.13*0.5 ya da ese doble), sino CUALQUIER re-conversión a `Number` antes de la decisión de redondeo: hasta
// `Number((0.565).toFixed(10))` sigue dando el mismo doble, porque 0,565 no tiene representación binaria
// exacta sin importar el camino para llegar a él.
//
// La única forma robusta: decidir el redondeo sobre la REPRESENTACIÓN DECIMAL en texto (15 cifras
// significativas — el ruido de precisión de un doble vive recién después de eso, para los montos de dinero
// de este sistema) y combinar entero + decimales con BigInt, SIN volver a multiplicar por una potencia de 10
// como número flotante antes de la decisión final.
export function redondearDecimalExacto(num: number, decimales: number): number {
  if (!Number.isFinite(num)) return NaN;
  if (num === 0) return 0;
  const signo = num < 0 ? -1 : 1;
  const abs = Math.abs(num);
  const texto = abs.toPrecision(15);
  if (texto.includes("e") || texto.includes("E")) {
    // Magnitud fuera del rango de montos de dinero reales de este sistema (gigantesca o diminuta): no hay
    // ambigüedad de precisión relevante a esa escala para el redondeo que nos importa — se cae al cálculo
    // directo en vez de lanzar.
    const factor = 10 ** decimales;
    return (signo * Math.round(num * factor)) / factor;
  }
  const punto = texto.indexOf(".");
  const entero = punto === -1 ? texto : texto.slice(0, punto);
  const fraccion = punto === -1 ? "" : texto.slice(punto + 1);
  const fraccionCompleta = fraccion.padEnd(decimales + 1, "0");
  const retenida = fraccionCompleta.slice(0, decimales);
  const siguienteDigito = fraccionCompleta.charCodeAt(decimales) - 48; // dígito que decide el redondeo (código ASCII '0' = 48)
  let combinado = BigInt(entero + retenida);
  if (siguienteDigito >= 5) combinado += BigInt(1);
  return (signo * Number(combinado)) / 10 ** decimales;
}
