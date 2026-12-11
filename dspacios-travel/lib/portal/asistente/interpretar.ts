// Clasificación determinista de intención (#56-portal-b2b, diseño). Sin LLM: listas de
// palabras ancladas, igual criterio que `lib/salesbot/conversacion/interpretar.ts`. Puro.
import type { Intencion } from "./contrato.ts";

const normalizar = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, ""); // quita tildes

const PALABRAS: Record<Exclude<Intencion, "desconocida">, string[]> = {
  cotizaciones: ["cotizacion", "cotizaciones", "cotizo", "presupuesto"],
  soportes: ["soporte", "soportes", "comprobante", "comprobantes", "pago subido", "voucher de pago"],
  asesor: ["asesor", "asesora", "hablar con alguien", "persona", "humano", "representante"],
  faq: ["como", "cuando", "donde", "que es", "politica", "requisito", "requisitos"],
};

/**
 * Clasifica por la PRIMERA intención cuyas palabras aparecen en el texto, en un orden fijo
 * (asesor y soportes/cotizaciones primero: son más específicas que una pregunta genérica tipo
 * FAQ). Si ninguna aparece, "desconocida" — el router la trata igual que un FAQ sin coincidencia:
 * nunca inventa una respuesta.
 */
export function clasificarIntencion(texto: string): Intencion {
  const t = normalizar(texto);
  const orden: (keyof typeof PALABRAS)[] = ["asesor", "cotizaciones", "soportes", "faq"];
  for (const intencion of orden) {
    if (PALABRAS[intencion].some((p) => t.includes(normalizar(p)))) return intencion;
  }
  return "desconocida";
}

/**
 * Un número/código que el aliado escribió (ej. "mi cotización 1234"). Es SOLO un parámetro de
 * búsqueda dentro de lo que YA está autorizado — nunca una llave de acceso por sí sola (ver
 * contrato.ts). Devuelve null si no hay ninguno.
 */
export function extraerNumero(texto: string): string | null {
  const m = texto.match(/\b\d{2,}\b/);
  return m ? m[0] : null;
}
