// Reparte `total` (en centavos, puede ser negativo) entre los pesos dados, proporcional a cada peso, de forma que
// la suma de las partes sea EXACTAMENTE `total` (el residuo de redondeo va a los pesos con la fracción más alta,
// orden estable). A diferencia de `lib/cotizacion/tarifaPaquete.ts`'s `repartirProporcional`, admite `total`
// negativo (el ajuste de redondeo puede ir a favor del cliente).

export function repartoProporcionalConSigno(total: number, pesos: readonly number[]): number[] {
  if (!pesos.length) return [];
  const suma = pesos.reduce((s, p) => s + Math.max(0, p), 0);
  if (!(suma > 0)) {
    // Sin pesos positivos (no debería ocurrir con filas de habitación real): todo al primero, para no perderlo.
    return pesos.map((_, i) => (i === 0 ? total : 0));
  }
  const signo = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const exacto = pesos.map((p) => (abs * Math.max(0, p)) / suma);
  const piso = exacto.map(Math.floor);
  let faltan = abs - piso.reduce((s, p) => s + p, 0);
  const orden = exacto
    .map((e, i) => ({ i, f: e - Math.floor(e) }))
    .filter((x) => pesos[x.i] > 0)
    .sort((a, b) => b.f - a.f || a.i - b.i);
  for (let j = 0; faltan > 0 && orden.length; j++, faltan--) piso[orden[j % orden.length].i]++;
  return piso.map((p) => p * signo);
}
