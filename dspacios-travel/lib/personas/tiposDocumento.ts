// #40 E2 — Catálogo de tipos de documento que pueden devolver la RPC de personas (#32/214) y reglas de captura de un CLIENTE/TITULAR.
// Una sola lista para todos los formularios: lo que la búsqueda puede proponer siempre es representable en el <select> y aceptado al guardar.
import { TIPOS_DOC_PERSONA, type TipoDocPersona } from "@/lib/personas/identidad";

/** El valor guardado es el código; la etiqueta solo cambia donde el código no se entiende solo. */
export const ETIQUETA_TIPO_DOC: Record<TipoDocPersona, string> = {
  CC: "CC", CE: "CE", TI: "TI", RC: "RC", PAS: "Pasaporte", PPT: "PPT", NIT: "NIT",
};

/** Lo que la reserva acepta para un PASAJERO: la función atómica de pasajeros (migración 167) exige solo dígitos salvo PAS, así que PPT (alfanumérico) y NIT no se ofrecen. */
export const TIPOS_DOC_PASAJERO = ["CC", "CE", "TI", "RC", "PAS"] as const;

/** Al copiar el cliente a un pasajero: si su tipo no es admitido como pasajero, se copian solo los nombres y el documento queda por capturar (no se inventa uno). */
export function documentoPasajeroDesdeCliente(tipoDoc: string, numeroDoc: string): { tipoDoc: string; numeroDoc: string } {
  return (TIPOS_DOC_PASAJERO as readonly string[]).includes(tipoDoc) ? { tipoDoc, numeroDoc } : { tipoDoc: "CC", numeroDoc: "" };
}

const SOLO_DIGITOS: readonly string[] = ["CC", "CE", "TI", "RC", "NIT"];

/** Número de un CLIENTE/titular coherente con su tipo (misma gramática que la 214): PAS y PPT admiten letras, el resto solo dígitos. Vacío = aún sin número. */
export function documentoClienteAdmitido(tipo: string, numero: string): boolean {
  const n = numero.trim();
  return n === "" || !SOLO_DIGITOS.includes(tipo) || /^\d+$/.test(n);
}

/** Tipo del cliente a guardar: vacío o sin número ⇒ null (no se inventa un tipo); fuera del catálogo ⇒ error. */
export function tipoDocumentoCliente(tipo: unknown, numero: unknown): { ok: true; tipo: TipoDocPersona | null } | { ok: false; error: string } {
  const t = typeof tipo === "string" ? tipo.trim() : "";
  if (t === "") return { ok: true, tipo: null };
  if (!(TIPOS_DOC_PERSONA as readonly string[]).includes(t)) return { ok: false, error: "Elige un tipo de documento válido." };
  const n = typeof numero === "string" ? numero.trim() : "";
  return { ok: true, tipo: n === "" ? null : (t as TipoDocPersona) };
}

/**
 * Tipo a copiar a `ventas` al CONVERTIR una cotización/reserva ya capturada (no al teclear): tolerante, porque cotizaciones viejas traen etiquetas
 * fuera del catálogo («PASAPORTE») y el CHECK de la base las rechazaría, tumbando la conversión. Catálogo ⇒ el código; «PASAPORTE» ⇒ PAS; cualquier
 * otra cosa, o sin número ⇒ null (no se inventa un tipo).
 */
export function tipoDocumentoParaVenta(tipo: unknown, numero: unknown): TipoDocPersona | null {
  if (typeof numero !== "string" || numero.trim() === "") return null;
  const t = typeof tipo === "string" ? tipo.trim().toUpperCase() : "";
  const codigo = t === "PASAPORTE" ? "PAS" : t;
  return (TIPOS_DOC_PERSONA as readonly string[]).includes(codigo) ? (codigo as TipoDocPersona) : null;
}

/**
 * O-3: número de un PASAJERO tal como lo exige la función atómica de pasajeros (167/168): tipo del catálogo de pasajeros, solo dígitos salvo Pasaporte
 * (letras y números), hasta 30 caracteres. Es LA regla de la conversión: la usan también la captura del aliado y la conversión en pantalla para que
 * lo que se acepta al escribir sea lo que luego se acepta al convertir. Vacío = aún sin número (cada pantalla decide si lo exige).
 */
export function documentoPasajeroAdmitido(tipo: string, numero: string): boolean {
  const n = numero.trim();
  if (n === "") return true;
  if (!(TIPOS_DOC_PASAJERO as readonly string[]).includes(tipo) || n.length > 30) return false;
  return tipo === "PAS" ? /^[A-Za-z0-9]+$/.test(n) : /^\d+$/.test(n);
}

/**
 * O-3: error del documento del TITULAR al capturarlo (checkout), con la misma gramática que se aplicará al convertir: CC/CE/TI/RC/NIT solo dígitos; PAS y PPT admiten letras.
 * Un número con letras SIN tipo elegido es ambiguo (en la conversión nacería como «CC» y se rechazaría): se pide el tipo en vez de adivinar. null = válido.
 */
export function errorDocumentoTitular(tipo: string, numero: string): string | null {
  const n = numero.trim();
  if (n === "") return null;
  if (n.length > 30) return "El número de documento es demasiado largo.";
  if (tipo.trim() === "") return /^\d+$/.test(n) ? null : "Elige el tipo de documento: un número con letras solo es válido como Pasaporte o PPT.";
  return documentoClienteAdmitido(tipo, n) ? null : "El número de documento debe ser solo números (excepto Pasaporte y PPT).";
}

/**
 * #461 — reglas de `_reemplazar_pasajeros_nucleo` (migración 167) que la reserva de Programas puede comprobar ANTES de numerar, para que un dato
 * inválido se rechace sin consumir número ni escribir nada (la base las repite al guardar: esto no sustituye su validación, solo la adelanta).
 * `edad` = años cumplidos a la fecha de salida (null si no hay fecha). Devuelve el mensaje accionable del primer problema, o null.
 */
export function errorPasajeroReserva(
  p: { nombres?: string | null; apellidos?: string | null; tipoDoc?: string | null; numeroDoc?: string | null; fechaNacimiento?: string | null },
  indice: number,
  edad: number | null,
): string | null {
  const n = indice + 1;
  if (!`${p.nombres ?? ""}${p.apellidos ?? ""}`.trim()) return `Pasajero ${n}: el nombre es obligatorio.`;
  const tipo = (p.tipoDoc ?? "").trim() || "CC"; // el servidor también asume CC si no llega tipo
  const numero = (p.numeroDoc ?? "").trim();
  if (!(TIPOS_DOC_PASAJERO as readonly string[]).includes(tipo)) return `Pasajero ${n}: el tipo de documento no es válido.`;
  if (numero === "") return `Pasajero ${n}: el número de documento es obligatorio.`;
  if (!documentoPasajeroAdmitido(tipo, numero)) return `Pasajero ${n}: el documento debe ser solo números (excepto Pasaporte) y de máximo 30 caracteres.`;
  if (!(p.fechaNacimiento ?? "").trim()) return `Pasajero ${n}: la fecha de nacimiento es obligatoria.`;
  if (edad != null && edad < 18 && tipo === "CC") return `Pasajero ${n}: un menor no puede tener CC (usa RC o TI).`;
  return null;
}

/** Primer error de la lista (cada pasajero + documento repetido, como la base) o null. */
export function errorPasajerosReserva(
  pasajeros: readonly { nombres?: string | null; apellidos?: string | null; tipoDoc?: string | null; numeroDoc?: string | null; fechaNacimiento?: string | null }[],
  edades: readonly (number | null)[],
): string | null {
  for (let i = 0; i < pasajeros.length; i++) {
    const e = errorPasajeroReserva(pasajeros[i], i, edades[i] ?? null);
    if (e) return e;
  }
  const vistos = new Set<string>();
  for (const p of pasajeros) {
    const clave = `${(p.tipoDoc ?? "").trim() || "CC"}|${(p.numeroDoc ?? "").trim()}`;
    if (vistos.has(clave)) return "Documento repetido en la lista de pasajeros.";
    vistos.add(clave);
  }
  return null;
}
