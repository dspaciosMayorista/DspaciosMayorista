"use server";

// Soportes de pago del aliado (#86). Subir un soporte NO registra ni aprueba un pago: solo guarda evidencia.
// En CADA operación: sesión de aliado activo → el contrato (leído de la base, nunca del navegador) debe ser PROPIO → validación del contenido real →
// función de base (límite, tenant y sustitución los impone la base). Los archivos anteriores no se borran jamás.
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseIdentidad, uidDeclarado, MENSAJE_IDENTIDAD, type IdentidadContrato } from "@/lib/contrato/identidad";
import { aliadoActual, contratosPropios, contarAbonos, contarVigentes, confirmarRuta, soporteVigenteConHash, sucesorDe, correccionDe, BUCKET_SOPORTES } from "@/lib/soportes/servidor";
import { cabeUnoNuevo, maxBytesSoporte, nombreSeguro, rutaSoporte, validarArchivo } from "@/lib/soportes/archivo";
import { mensajeDeBase, precomprobarIdentidad, subirYVincular, type Validado } from "@/lib/soportes/operaciones";
import { eliminarSoporteRechazado as eliminarOrquestado } from "@/lib/soportes/eliminar";
import { clasificarVerificacion, type FilaVerificacion, type ResultadoVerificacion } from "@/lib/soportes/verificar";

export type ResultadoSoporte = { ok: true } | { ok: false; error: string };
const SIN_ACCESO = { ok: false, error: "No tienes acceso a ese contrato." } as const;
const RUTA = "/portal/b2b/cartera";
// 463: si la RESPUESTA de un cierre exitoso se pierde, el reintento ya no encuentra la fila. Se responde con el mismo texto que para un soporte ajeno (no revela si existe) y se refresca la vista:
// si la eliminación sí se completó, el soporte ya no aparece; si no era tuyo, nada cambia.
const SOPORTE_YA_NO_DISPONIBLE = "Ese soporte ya no está disponible. Si acabas de eliminarlo, la eliminación ya quedó completa: actualiza la página.";

type Fila = { numero_contrato: string; vigente: boolean; path: string; sha256: string };
/** Un soporte ARCHIVADO pertenecía a un contrato que ya no existe (su número pudo reutilizarse): para cualquier aliado es como si no existiera. */

/** Lee el soporte por id y comprueba que su contrato sea PROPIO del aliado de la sesión. Nunca confía en el contrato que mande el navegador. */
async function soporteDelAliado(id: unknown, identidad: IdentidadContrato): Promise<{ ok: true; fila: Fila; actor: string } | { ok: false; error: string }> {
  const ctx = await aliadoActual();
  if (!ctx) return { ok: false, error: "Inicia sesión para continuar." };
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return SIN_ACCESO;
  const { data } = await createAdminClient().from("contrato_soportes_pago") /* identidad:n/a — solo lectura */.select("numero_contrato, vigente, path, sha256, archivado_en").eq("id", n).maybeSingle();
  if (!data || data.archivado_en) return SIN_ACCESO;
  const propios = await contratosPropios(ctx);
  if (!propios.has(data.numero_contrato)) return SIN_ACCESO;
  // La pantalla debe haber declarado el MISMO contrato vigente que hoy tiene ese número (no el que reemplazó a uno anterior).
  const uid = propios.get(data.numero_contrato);
  if (uid && uidDeclarado(identidad, data.numero_contrato) !== uid) return { ok: false, error: MENSAJE_IDENTIDAD };
  return { ok: true, fila: data as Fila, actor: ctx.userId };
}

async function leerArchivo(fd: FormData): Promise<{ ok: true; archivo: Validado; bytes: Uint8Array; nombre: string } | { ok: false; error: string }> {
  const f = fd.get("archivo");
  if (!(f instanceof File)) return { ok: false, error: "Elige un archivo." };
  const max = maxBytesSoporte(process.env.SOPORTES_MAX_BYTES);
  if (f.size > max) return { ok: false, error: "El archivo supera el máximo permitido." }; // antes de leerlo a memoria
  const bytes = new Uint8Array(await f.arrayBuffer());
  const v = validarArchivo(bytes, max); // tamaño y tipo REALES; hash de ESTOS mismos bytes
  if (!v.ok) return { ok: false, error: v.error };
  return { ok: true, archivo: v, bytes, nombre: nombreSeguro(f.name) };
}

function depsStorage() {
  const bucket = createAdminClient().storage /* identidad:n/a — Storage, sin tablas de contrato */.from(BUCKET_SOPORTES);
  return {
    subir: (path: string, bytes: Uint8Array, mime: string) => bucket.upload(path, bytes, { contentType: mime, upsert: false }),
    borrar: (path: string) => bucket.remove([path]),
    confirmar: confirmarRuta,
    alertarHuerfano: (path: string, motivo: string) => console.error(`[soportes] objeto sin vínculo que no se pudo limpiar: ${path} (${motivo})`),
    alertarConciliacion: (path: string, motivo: string) => console.error(`[soportes] CONCILIAR: objeto conservado sin vínculo confirmado: ${path} (${motivo})`),
  };
}

/** Precomprobación ANTES de subir: la base confirma que la identidad declarada es la del contrato vigente. Si no, no se sube nada. */
async function precomprobar(numero: string, id: IdentidadContrato): Promise<{ ok: false; error: string } | null> {
  const error = await precomprobarIdentidad(() => createAdminClient(id).rpc("soporte_verificar_identidad", { p_numero: numero }));
  return error ? { ok: false, error } : null;
}

export async function subirSoporte(fd: FormData, identidad: IdentidadContrato): Promise<ResultadoSoporte> {
  const ctx = await aliadoActual();
  if (!ctx) return { ok: false, error: "Inicia sesión para continuar." };
  const id = parseIdentidad(identidad);
  const numero = String(fd.get("numero") ?? "");
  const propios = await contratosPropios(ctx);
  if (!numero || !propios.has(numero)) return SIN_ACCESO;
  const previa = await precomprobar(numero, id);
  if (previa) return previa;

  const l = await leerArchivo(fd);
  if (!l.ok) return l;

  // Reintento tras una respuesta perdida: el mismo contenido ya vigente en este contrato no se sube ni se avisa dos veces.
  if ((await soporteVigenteConHash(numero, l.archivo.sha256)) === true) { revalidatePath(RUTA); return { ok: true }; }

  // Aviso temprano (no autoritativo): evita subir un archivo que la base rechazaría. La base decide.
  const [abonos, vigentes] = await Promise.all([contarAbonos(numero), contarVigentes(numero)]);
  if (abonos !== null && vigentes !== null && !cabeUnoNuevo(vigentes, abonos)) return { ok: false, error: mensajeDeBase({ message: "SOPORTE_LIMITE" }) };

  const admin = createAdminClient(id);
  const path = rutaSoporte(numero, randomUUID(), l.archivo.ext);
  const r = await subirYVincular(
    {
      ...depsStorage(),
      registrar: async (p) => admin.rpc("soporte_registrar", { p_numero: numero, p_actor: ctx.userId, p_path: p, p_nombre: l.nombre, p_mime: l.archivo.mime, p_size: l.archivo.size, p_sha: l.archivo.sha256 }),
    },
    { path, archivo: l.archivo, bytes: l.bytes }
  );
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(RUTA);
  return { ok: true };
}

export async function reemplazarSoporte(fd: FormData, identidad: IdentidadContrato): Promise<ResultadoSoporte> {
  const s = await soporteDelAliado(fd.get("id"), identidad);
  if (!s.ok) return s;
  const l = await leerArchivo(fd);
  if (!l.ok) return l;
  const idSoporte = Number(fd.get("id"));
  const id = parseIdentidad(identidad);
  if (s.fila.vigente) {
    // Mismo contenido que el soporte SELECCIONADO: no hay nada que cambiar. Si coincide con OTRO soporte del contrato NO se omite: el reemplazo pedido se ejecuta.
    if (s.fila.sha256 === l.archivo.sha256) { revalidatePath(RUTA); return { ok: true }; }
  } else {
    // El seleccionado ya no está vigente. Solo es un reintento tras respuesta perdida si su SUCESOR (reemplaza_id) trae este mismo contenido;
    // un soporte retirado, o reemplazado por otro archivo, no produce un éxito falso aunque exista otro archivo idéntico en el contrato.
    const suc = await sucesorDe(idSoporte);
    if (suc.estado === "error") return { ok: false, error: "No se pudo comprobar el estado del soporte. Inténtalo de nuevo." };
    if (suc.estado === "existe" && suc.sha256 === l.archivo.sha256) { revalidatePath(RUTA); return { ok: true }; }
    return { ok: false, error: mensajeDeBase({ message: "SOPORTE_NO_VIGENTE" }) };
  }

  const previa = await precomprobar(s.fila.numero_contrato, id);
  if (previa) return previa;
  const admin = createAdminClient(id);
  const path = rutaSoporte(s.fila.numero_contrato, randomUUID(), l.archivo.ext);
  const r = await subirYVincular(
    {
      ...depsStorage(),
      registrar: async (p) => admin.rpc("soporte_reemplazar", { p_id: idSoporte, p_actor: s.actor, p_path: p, p_nombre: l.nombre, p_mime: l.archivo.mime, p_size: l.archivo.size, p_sha: l.archivo.sha256 }),
    },
    { path, archivo: l.archivo, bytes: l.bytes }
  );
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(RUTA);
  return { ok: true };
}

/**
 * Corregir un soporte RECHAZADO por el equipo (S339-02): sube el archivo correcto, ligado al rechazado. Cuenta como un soporte nuevo contra el tope (vigentes ≤ pagos + 1): rechazar liberó el
 * cupo del rechazado, así que la cadena rechazado → corregido ocupa uno solo. No registra ni aprueba ningún pago. Si el contrato ya llenó el cupo con otros soportes, la base responde SOPORTE_LIMITE
 * y el aliado puede reemplazar uno de ellos.
 */
export async function corregirSoporte(fd: FormData, identidad: IdentidadContrato): Promise<ResultadoSoporte> {
  const s = await soporteDelAliado(fd.get("id"), identidad);
  if (!s.ok) return s;
  const l = await leerArchivo(fd);
  if (!l.ok) return l;
  const idRechazado = Number(fd.get("id"));
  const id = parseIdentidad(identidad);
  if (s.fila.vigente) return { ok: false, error: mensajeDeBase({ message: "SOPORTE_CORRECCION" }) };
  // Reintento tras una respuesta perdida: si el rechazo ya tiene su corrección con ESTE contenido, no se duplica nada.
  const c = await correccionDe(idRechazado);
  if (c.estado === "error") return { ok: false, error: "No se pudo comprobar el estado del soporte. Inténtalo de nuevo." };
  if (c.estado === "existe") {
    if (c.sha256 === l.archivo.sha256) { revalidatePath(RUTA); return { ok: true }; }
    return { ok: false, error: mensajeDeBase({ message: "SOPORTE_YA_CORREGIDO" }) };
  }
  const previa = await precomprobar(s.fila.numero_contrato, id);
  if (previa) return previa;
  const [abonos, vigentes] = await Promise.all([contarAbonos(s.fila.numero_contrato), contarVigentes(s.fila.numero_contrato)]);
  if (abonos !== null && vigentes !== null && !cabeUnoNuevo(vigentes, abonos)) return { ok: false, error: mensajeDeBase({ message: "SOPORTE_LIMITE" }) };
  const admin = createAdminClient(id);
  const path = rutaSoporte(s.fila.numero_contrato, randomUUID(), l.archivo.ext);
  const r = await subirYVincular(
    {
      ...depsStorage(),
      registrar: async (p) => admin.rpc("soporte_corregir", { p_id: idRechazado, p_actor: s.actor, p_path: p, p_nombre: l.nombre, p_mime: l.archivo.mime, p_size: l.archivo.size, p_sha: l.archivo.sha256 }),
    },
    { path, archivo: l.archivo, bytes: l.bytes }
  );
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(RUTA);
  return { ok: true };
}

export async function retirarSoporte(id: number, nota: string | undefined, identidad: IdentidadContrato): Promise<ResultadoSoporte> {
  const s = await soporteDelAliado(id, identidad);
  if (!s.ok) return s;
  const ident = parseIdentidad(identidad);
  const { error } = await createAdminClient(ident).rpc("soporte_retirar", { p_id: Number(id), p_actor: s.actor, p_nota: (nota ?? "").slice(0, 500) || null });
  if (error) return { ok: false, error: mensajeDeBase(error) };
  revalidatePath(RUTA);
  return { ok: true };
}

/**
 * Eliminar un soporte RECHAZADO (354): borra el archivo de Storage y la fila. Solo el aliado dueño del contrato, solo
 * si está rechazado, sin corrección propia y sin estar aceptado (vinculado a un abono) — todo lo valida la base,
 * en dos pasos (reservar en base → Storage → confirmar) porque Storage no comparte transacción con Postgres.
 * Reintentable: si falla el borrado del archivo, la reserva queda puesta y el siguiente intento repite desde ahí.
 */
export async function eliminarSoporteRechazado(id: number, identidad: IdentidadContrato): Promise<ResultadoSoporte> {
  const s = await soporteDelAliado(id, identidad);
  if (!s.ok) {
    if (s.error !== SIN_ACCESO.error) return s;
    revalidatePath(RUTA);
    return { ok: false, error: SOPORTE_YA_NO_DISPONIBLE };
  }
  const admin = createAdminClient(parseIdentidad(identidad));
  const bucket = createAdminClient() /* identidad:n/a — Storage, sin tablas de contrato */.storage.from(BUCKET_SOPORTES);
  const r = await eliminarOrquestado(Number(id), s.actor, {
    reclamar: async (idSoporte, actor) => {
      const { data, error } = await admin.rpc("soporte_eliminar_reclamar", { p_id: idSoporte, p_actor: actor });
      return { data: (data as { id: number; numero_contrato: string; path: string } | null) ?? null, error: error ? { message: error.message } : null };
    },
    borrarStorage: async (path) => {
      const { error } = await bucket.remove([path]);
      // "No encontrado" = éxito: un intento anterior ya lo borró (reintento tras un fallo al confirmar).
      if (error && /not.?found/i.test(error.message)) return { error: null };
      return { error: error ? { message: error.message } : null };
    },
    cerrar: async (idSoporte, actor) => {
      const { error } = await admin.rpc("soporte_eliminar_cerrar", { p_id: idSoporte, p_actor: actor });
      return { error: error ? { message: error.message } : null };
    },
  });
  if (!r.ok) {
    if (r.reintentable) revalidatePath(RUTA);   // el estado real pudo cambiar (reserva hecha o fila ya borrada): la vista debe mostrarlo
    return { ok: false, error: r.error };
  }
  revalidatePath(RUTA);
  return { ok: true };
}

/**
 * 463: verificación AUTORITATIVA, de SOLO LECTURA y por id del resultado de «Eliminar soporte» (se usa cuando la respuesta de la acción se perdió).
 * Cualquier fallo de lectura/sesión es `ok: false` (resultado desconocido) — nunca se traduce a «eliminado» ni a «no eliminado». Fila ausente = eliminado (los soportes solo se borran
 * por el cierre autorizado de la 354); fila presente = su estado real. Sin efectos: no borra, no reintenta, no revalida.
 */
export async function verificarSoporteRechazado(id: number, identidad: IdentidadContrato): Promise<ResultadoVerificacion> {
  try {
    const ctx = await aliadoActual();
    if (!ctx) return { ok: false, error: "Inicia sesión para continuar." };
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0) return { ok: false, error: "Identificador de soporte no válido." };
    const admin = createAdminClient(); // identidad:n/a — solo lectura (verificación de estado por id)
    const { data: fila, error } = await admin.from("contrato_soportes_pago") /* identidad:n/a — solo lectura */.select("numero_contrato, vigente, motivo_retiro, abono_id, archivado_en").eq("id", n).maybeSingle();
    if (error) return { ok: false, error: "No se pudo comprobar el estado del soporte." };
    let tieneCorreccion = false, esPropio = false, eraSuyo = false;
    if (!fila) {
      // Sin fila: solo se afirma «eliminado» con prueba de que ese id era de ESTA cuenta (su aviso de campana por soporte_id, que no se borra con el soporte).
      const { data: mio, error: e3 } = await admin.from("avisos") /* identidad:n/a — solo lectura */.select("id").eq("usuario_id", ctx.userId).eq("tipo", "soporte_pago_rechazado").eq("soporte_id", n).limit(1);
      if (e3) return { ok: false, error: "No se pudo comprobar el estado del soporte." };
      eraSuyo = (mio ?? []).length > 0;
    } else {
      const { data: corr, error: e2 } = await admin.from("contrato_soportes_pago") /* identidad:n/a — solo lectura */.select("id").eq("corrige_id", n).limit(1);
      if (e2) return { ok: false, error: "No se pudo comprobar el estado del soporte." };
      tieneCorreccion = (corr ?? []).length > 0;
      const propios = await contratosPropios(ctx);
      esPropio = propios.has(fila.numero_contrato);
      const uid = propios.get(fila.numero_contrato);
      if (esPropio && uid && uidDeclarado(identidad, fila.numero_contrato) !== uid) return { ok: false, error: MENSAJE_IDENTIDAD };
    }
    return { ok: true, estado: clasificarVerificacion(fila as FilaVerificacion | null, tieneCorreccion, esPropio, eraSuyo) };
  } catch {
    return { ok: false, error: "No se pudo comprobar el estado del soporte." };
  }
}

/** URL firmada de 2 min para abrir un soporte VIGENTE de un contrato propio. */
export async function urlSoporteAliado(id: number, identidad: IdentidadContrato): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const s = await soporteDelAliado(id, identidad);
  if (!s.ok) return s;
  if (!s.fila.vigente) return { ok: false, error: mensajeDeBase({ message: "SOPORTE_NO_VIGENTE" }) };
  const { data, error } = await createAdminClient().storage.from(BUCKET_SOPORTES).createSignedUrl /* identidad:n/a — Storage, sin tablas de contrato */(s.fila.path, 120);
  if (error || !data) return { ok: false, error: "No se pudo abrir el archivo." };
  return { ok: true, url: data.signedUrl };
}
