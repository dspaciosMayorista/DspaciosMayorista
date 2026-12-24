// POLÍTICA UNIVERSAL DE NOMBRES (regla del dueño, PR #462): todo nombre de persona, empresa o entidad se GUARDA en mayúsculas — clientes, pasajeros, prospectos/leads,
// contactos CRM de cualquier categoría, aliados B2B (agencias, freelancers, empresas) incluidos nombres legales/fiscales y sus copias («snapshots»), proveedores
// y personal interno (perfil, asesores, firmas). Preserva tildes/Ñ/guiones/apóstrofes (toLocaleUpperCase los maneja de forma nativa).
// NO se aplica a: correo, teléfono, documentos/NIT/ids, URLs, mensajes, notas, descripciones, credenciales ni claves técnicas; tampoco al catálogo de producto
// (hoteles, destinos, programas, paquetes, servicios, categorías) por decisión del dueño. Solo escrituras NUEVAS o ediciones explícitas: el histórico no se reescribe.
// No usar para comparación/deduplicación (ver lib/portal/perfilEdicion.ts::normalizarNombre y lib/finanzas/comisionB2B.ts::normalizarNombreAliado: comparan sin mayúsculas ni tildes).
export function aMayusculasNombre(texto: string | null | undefined): string {
  return (texto ?? "").trim().toLocaleUpperCase("es-CO");
}

/**
 * Persona (cliente o pasajero) con `nombres`/`apellidos` en mayúsculas; el resto de campos (documento, email, teléfono, ids) queda intacto.
 * Un campo ausente o que no es texto se deja como vino: no se inventa una cadena vacía donde no había nada.
 */
export function personaEnMayusculas<T extends { nombres?: unknown; apellidos?: unknown }>(p: T): T {
  const r = { ...p };
  if (typeof r.nombres === "string") r.nombres = aMayusculasNombre(r.nombres);
  if (typeof r.apellidos === "string") r.apellidos = aMayusculasNombre(r.apellidos);
  return r;
}

/** Igual que `aMayusculasNombre` pero vacío → null (columnas opcionales de nombre). */
export function aMayusculasONulo(texto: string | null | undefined): string | null {
  return aMayusculasNombre(texto) || null;
}

/**
 * Edición explícita de un nombre ya guardado: si no vino o es el mismo texto que ya está guardado NO se toca (no se reescribe el histórico por un guardado que no cambió el nombre);
 * si el usuario escribió otro, se guarda en mayúsculas.
 */
export function nombreSiCambia(actual: string | null | undefined, nuevo: string | null | undefined): string {
  const act = (actual ?? "").trim();
  if (nuevo === undefined || nuevo === null) return act;
  return nuevo.trim() === act ? act : aMayusculasNombre(nuevo);
}

/**
 * Campo «contacto» (aliados, proveedores, solicitudes B2B): en la práctica guarda a veces el NOMBRE de la persona de contacto y a veces un teléfono o un correo.
 * Un nombre va en mayúsculas; un valor que se lee como correo, URL o teléfono (arroba, esquema de URL o 7+ dígitos) se deja tal cual. Vacío → null.
 * shortcut: heurística de lectura, no un validador — si el dueño separa «nombre de contacto» de «teléfono/correo» en columnas propias, esta función sobra.
 */
export function contactoEnMayusculas(texto: string | null | undefined): string | null {
  const t = (texto ?? "").trim();
  if (!t) return null;
  if (/@|:\/\/|^www\./i.test(t) || (t.match(/\d/g) ?? []).length >= 7) return t;
  return aMayusculasNombre(t);
}

/**
 * Entrada de una cotización (manual, comparativa, dinámica): titular persona, asesor interno y nombres de agencia/freelance en mayúsculas. Lo demás (documento, correo,
 * teléfono, observaciones, incluye/no incluye, ids) no se toca. Un campo ausente o que no es texto se deja como vino.
 */
export function entradaCotizacionEnMayusculas<T extends { cliente?: { nombres?: unknown; apellidos?: unknown } | null; asesorInterno?: unknown; agenciaNombre?: unknown; freelanceNombre?: unknown }>(i: T): T {
  const r = { ...i } as Record<string, unknown>;
  if (i.cliente && typeof i.cliente === "object") r.cliente = personaEnMayusculas(i.cliente);
  for (const k of ["asesorInterno", "agenciaNombre", "freelanceNombre"] as const) if (typeof r[k] === "string") r[k] = aMayusculasNombre(r[k] as string);
  return r as T;
}
