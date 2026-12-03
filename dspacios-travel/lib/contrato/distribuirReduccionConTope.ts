import { repartoProporcionalConSigno } from "@/lib/contrato/repartoProporcionalConSigno";

// Reparte una REDUCCIÓN (`magnitud` ≥ 0, cuánto hay que QUITAR en total, en centavos) proporcional por `pesos`,
// sin que ningún índice pierda más que su propio `tope` (0 = sin margen, no se le quita nada) — complemento de
// `repartoProporcionalConSigno`, que no conoce límites por índice. Usado por `plegarAjusteRedondeo.ts` para
// tomar importe de una unidad con ajuste y dárselo a otra, sin que la donante pierda su propio signo.
//
// Iterativo (agua que se derrama): en cada vuelta se reparte proporcional el `faltante` actual entre los
// índices que AÚN tienen margen; el que se satura (su parte de esta vuelta superaría su margen RESTANTE, no
// el tope original — un índice puede acercarse a su tope en varias vueltas) se fija exactamente en su margen
// y se retira; el excedente que no le cupo se reparte de nuevo, proporcional, entre los que quedan. Termina
// cuando no queda nada por quitar o ya ninguno tiene margen (`restante` > 0 ⇒ los topes combinados no
// alcanzan para absorber toda la reducción — límite real, no del algoritmo).
export function distribuirReduccionConTope(
  magnitud: number,
  pesos: readonly number[],
  topes: readonly number[],
): { partes: number[]; restante: number } {
  const n = pesos.length;
  const partes = new Array<number>(n).fill(0);
  if (!(magnitud > 0) || n === 0) return { partes, restante: Math.max(magnitud, 0) };
  const margen = topes.map((t) => Math.max(t, 0));
  let activos = pesos.map((_, i) => i).filter((i) => pesos[i] > 0 && margen[i] > 0);
  let faltante = magnitud;
  while (faltante > 0 && activos.length > 0) {
    const pesosActivos = activos.map((i) => pesos[i]);
    const sub = repartoProporcionalConSigno(-faltante, pesosActivos); // negativo: lo que se querría quitar a cada activo
    let saturoAlguno = false;
    let faltanteSiguiente = 0;
    const siguientes: number[] = [];
    activos.forEach((idx, k) => {
      const quitarProp = -sub[k];
      if (quitarProp >= margen[idx]) {
        partes[idx] -= margen[idx];
        faltanteSiguiente += quitarProp - margen[idx];
        margen[idx] = 0;
        saturoAlguno = true;
      } else {
        partes[idx] -= quitarProp;
        margen[idx] -= quitarProp;
        siguientes.push(idx);
      }
    });
    if (!saturoAlguno) { faltante = 0; break; } // nadie se saturó esta vuelta: el reparto de esta vuelta es el final
    activos = siguientes;
    faltante = faltanteSiguiente;
  }
  return { partes, restante: Math.max(faltante, 0) };
}
