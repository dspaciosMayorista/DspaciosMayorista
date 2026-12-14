// Emparejador determinista de preguntas frecuentes APROBADAS (#56-portal-b2b, diseño). Puro:
// recibe las candidatas ya filtradas por el servidor (estado='aprobada', tenant propio o
// compartido — ver docs/futuro/portal-b2b-asistente.md) y decide cuál, si alguna, responde el
// mensaje. Nunca genera una respuesta que no venga de una fila aprobada: sin coincidencia
// suficiente, null — "sin_coincidencia" es una respuesta válida, no un fallo del sistema.
import type { FaqAprobada } from "./contrato.ts";

const normalizar = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/** Cuántas palabras clave de la fila aparecen en el texto del aliado. */
function puntaje(texto: string, palabrasClave: string[]): number {
  const t = normalizar(texto);
  return palabrasClave.filter((p) => p.trim() && t.includes(normalizar(p))).length;
}

/**
 * Elige la candidata con MÁS palabras clave encontradas, exigiendo al menos una coincidencia
 * (umbral mínimo = 1: una fila con palabras_clave vacías nunca puede emparejar — queda
 * "aprobada" pero inalcanzable, por diseño). Empate → la primera del arreglo (orden estable).
 */
export function emparejarFaq(texto: string, candidatas: FaqAprobada[]): FaqAprobada | null {
  let mejor: FaqAprobada | null = null;
  let mejorPuntaje = 0;
  for (const c of candidatas) {
    const p = puntaje(texto, c.palabrasClave);
    if (p > mejorPuntaje) {
      mejor = c;
      mejorPuntaje = p;
    }
  }
  return mejorPuntaje > 0 ? mejor : null;
}
