// Cableado REAL del asistente del Portal B2B (#56-portal-b2b) a las pantallas existentes de
// cotizaciones, soportes y a la bandeja del CRM. "server-only" a propósito: usa el cliente
// admin para la única función reservada al backend (`portal_asistente_responder_bot`).
//
// INVARIANTE: la identidad SIEMPRE sale de `resolverContextoPortal()` (nunca de un parámetro
// del navegador). Las operaciones de la SESIÓN del aliado (abrir/enviar/pedir asesor) se
// llaman con el cliente de SESIÓN (`createClient()`, respeta RLS, `auth.uid()` real) — el
// tenant y la elegibilidad los resuelve la propia función SQL, no este archivo. La respuesta
// del bot se escribe con el cliente ADMIN (la única vía: la función es `service_role`-only),
// pero solo DESPUÉS de leer la conversación con ese mismo cliente admin y comprobar que su
// `b2b_usuario_id` es el de ESTA sesión — la pertenencia se verifica aquí, en código, antes de
// invocar la función reservada al backend.
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolverContextoPortal, cargarCotizacionesPortal, type ContextoPortal } from "@/lib/portal/b2bPortalServidor";
import { contratosPropios, soportesVigentes } from "@/lib/soportes/servidor";
import { responderAsistente, type ServiciosAsistente } from "./router.ts";
import type { CotizacionResumen, EntradaAsistente, IdentidadPortal, MensajeBot, SoporteResumen } from "./contrato.ts";

type CtxOk = Extract<ContextoPortal, { estado: "ok" }>;

// Tipos sueltos: ambos clientes de supabase-js comparten la forma mínima que usamos aquí (RPC
// + from().select()), sin atar este archivo al tipo generado completo.
type ClienteSupabase = {
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
  from(tabla: string): { select(cols: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
};

class ErrorFuenteNoVerificable extends Error {}

function identidadDesdeContexto(ctx: CtxOk): IdentidadPortal {
  return {
    userId: ctx.userId,
    email: ctx.email,
    // `usuarios.tenant` es NOT NULL desde la migración 107; el `?? "mayorista"` es solo una
    // defensa de tipos, nunca una decisión real (resolverContextoPortal ya exige que exista).
    tenant: (ctx.tenant as "mayorista" | "minorista") ?? "mayorista",
    aliadoId: ctx.aliadoId,
  };
}

function aCotizacionResumen(f: { id: number; codigo: string | null; estado: string; destino: string | null; vigencia_hasta: string | null; numero_contrato: string | null }): CotizacionResumen {
  return { id: f.id, codigo: f.codigo ?? String(f.id), estado: f.estado as CotizacionResumen["estado"], destino: f.destino, vigenciaHasta: f.vigencia_hasta, numeroContrato: f.numero_contrato };
}

function aSoporteResumen(f: { id: number; numero_contrato: string; subido_en: string }): SoporteResumen {
  return { id: f.id, numeroContrato: f.numero_contrato, vigente: true, subidoEn: f.subido_en };
}

/**
 * Las tres intenciones que se calculan con la sesión del aliado. `pedirAsesor` llama la RPC
 * `portal_asistente_pedir_asesor` con el cliente de SESIÓN (no el admin): esa función ya exige
 * `auth.uid()` elegible y resuelve el tenant ella misma — no hace falta nada más aquí.
 */
function serviciosReales(ctx: CtxOk, conversacionId: number, sesion: ClienteSupabase): ServiciosAsistente {
  return {
    faqAprobadas: async () => {
      // Cliente de SESIÓN: la policy "portal_faq: lectura aprobadas" ya filtra estado y tenant;
      // no se reimplementa ese filtro aquí.
      const { data, error } = await sesion.from("portal_faq").select("id, pregunta, respuesta, palabras_clave");
      if (error || !data) return [];
      return (data as { id: number; pregunta: string; respuesta: string; palabras_clave: string[] }[]).map((f) => ({ id: f.id, pregunta: f.pregunta, respuesta: f.respuesta, palabrasClave: f.palabras_clave ?? [] }));
    },
    cotizacionesPropias: async () => {
      const r = await cargarCotizacionesPortal(ctx);
      // `error: true` = la lectura no se pudo completar (falla cerrado): NO es "cero
      // cotizaciones", es "no se pudo verificar" — nunca se afirma lo uno por lo otro.
      if (r.error) throw new ErrorFuenteNoVerificable("cotizacionesPropias");
      return [...r.directas, ...r.asistidas].map(aCotizacionResumen);
    },
    soportesPropios: async () => {
      const propios = await contratosPropios(ctx);
      const r = await soportesVigentes([...propios.keys()]);
      if (!r.completa) throw new ErrorFuenteNoVerificable("soportesPropios");
      return r.filas.map(aSoporteResumen);
    },
    pedirAsesor: async () => {
      const { error } = await sesion.rpc("portal_asistente_pedir_asesor", { p_conversacion_id: conversacionId });
      if (error) throw new Error(`portal_asistente_pedir_asesor:${error.code ?? error.message ?? "?"}`);
    },
  };
}

// `null` = el mensaje quedó guardado para el equipo, pero el bot NO contestó encima de un
// asesor real (ver el chequeo de `estado` dentro de `turnoAsistente`).
export type ResultadoTurnoAsistente = { ok: true; mensaje: MensajeBot | null } | { ok: false; error: string };

/**
 * Orquesta UN turno completo: abre/continúa la conversación de esta sesión, guarda el mensaje
 * del cliente y, SOLO si la conversación todavía está en modo `bot` (nadie ha pedido un asesor
 * todavía), calcula la respuesta (router determinista + servicios reales) y la persiste como
 * mensaje del bot — SOLO después de comprobar, con el cliente admin, que la conversación sigue
 * siendo de esta misma identidad (pertenencia verificada en código, no solo confiada a que
 * `conversacionId` "ya venía" de aquí).
 *
 * Una vez que el hilo pasó a `con_asesor`, cualquier mensaje posterior del aliado (texto libre o
 * un acceso rápido) se guarda igual en el MISMO hilo para que el equipo lo vea, pero el bot ya
 * no vuelve a responder por encima de una persona real — evita "simular" una conversación con
 * un agente mientras un humano ya la está atendiendo.
 */
export async function turnoAsistente(texto: string): Promise<ResultadoTurnoAsistente> {
  const ctx = await resolverContextoPortal();
  if (ctx.estado !== "ok") return { ok: false, error: "Inicia sesión como aliado para usar el asistente." };

  const sesion = (await createClient()) as unknown as ClienteSupabase;

  const { data: conversacionId, error: eAbrir } = await sesion.rpc("portal_asistente_abrir", {});
  if (eAbrir || conversacionId == null) return { ok: false, error: "No se pudo abrir tu conversación." };

  const { error: eEnviar } = await sesion.rpc("portal_asistente_enviar_cliente", { p_conversacion_id: conversacionId, p_cuerpo: texto });
  if (eEnviar) return { ok: false, error: "No se pudo guardar tu mensaje." };

  const identidad = identidadDesdeContexto(ctx);

  // Pertenencia verificada EN CÓDIGO, con el cliente admin, ANTES de calcular o escribir nada
  // más — `portal_asistente_responder_bot` ya no puede comprobarlo por su cuenta (corre sin JWT
  // de usuario, como service_role). El `estado` leído aquí es el de ANTES de este mensaje: decide
  // si el bot debe contestar este turno o si el hilo ya está con un asesor.
  // `portal_asistente_conversaciones`/`portal_asistente_responder_bot` son de la migración 358:
  // todavía no están en los tipos generados (`types/database.ts`), igual que
  // `cotizacion_solicitudes_contrato` en `cargarSolicitudesContratoPortal` (b2bPortalServidor.ts) —
  // mismo cast mínimo que ese caso, no un tipo nuevo inventado para esta ocasión.
  const admin = createAdminClient() as unknown as ClienteSupabase;
  const { data: fila } = await admin
    .from("portal_asistente_conversaciones")
    .select("b2b_usuario_id, estado")
    .eq("id", conversacionId)
    .maybeSingle();
  if (!fila || fila.b2b_usuario_id !== identidad.userId || fila.estado === "cerrada") {
    return { ok: false, error: "No se pudo verificar tu conversación." };
  }
  if (fila.estado === "con_asesor") {
    return { ok: true, mensaje: null };
  }

  const entrada: EntradaAsistente = { texto };
  const servicios = serviciosReales(ctx, conversacionId as number, sesion);
  let respuesta;
  try {
    respuesta = await responderAsistente(identidad, entrada, servicios);
  } catch (e) {
    if (e instanceof ErrorFuenteNoVerificable) return { ok: false, error: "No se pudo verificar la información en este momento. Intenta de nuevo en un momento." };
    throw e;
  }

  const { data: idGuardado, error: eBot } = await admin.rpc("portal_asistente_responder_bot", {
    p_conversacion_id: conversacionId,
    p_cuerpo: respuesta.texto,
    p_intencion: respuesta.intencion,
    p_fuente: respuesta.fuente,
  });
  if (eBot) return { ok: false, error: "No se pudo registrar la respuesta." };
  // La propia escritura relee el estado bajo bloqueo: si para cuando llegó aquí la conversación
  // ya pasó a con_asesor (un traspaso pedido desde otra pestaña/sesión mientras se calculaba
  // esta respuesta), la función no insertó nada y devolvió NULL — una respuesta automática
  // TARDÍA nunca se guarda por encima de un asesor real. El mensaje del cliente ya quedó
  // guardado igual; esto no es un fallo que reportar.
  if (idGuardado == null) return { ok: true, mensaje: null };

  return { ok: true, mensaje: respuesta };
}

export type MensajeHilo = { id: number; remitente: "cliente" | "bot" | "asesor"; cuerpo: string; creadoEn: string };
export type ResultadoConversacion =
  // `estado: null` = esta sesión todavía no tiene ninguna conversación (nunca escribió nada).
  | { ok: true; estado: "bot" | "con_asesor" | "cerrada" | null; mensajes: MensajeHilo[] }
  | { ok: false; error: string };

/**
 * Trae la conversación MÁS RECIENTE de esta sesión (activa o ya cerrada) junto con su hilo
 * completo. A propósito NO llama a `portal_asistente_abrir()`: ver un hilo nunca debe CREAR uno
 * — si lo hiciera, reabrir el widget justo después de que un asesor cierre la conversación
 * mostraría de inmediato un hilo nuevo y vacío en vez de la última respuesta, que es exactamente
 * lo que el aliado debe poder seguir leyendo. Un hilo nuevo solo nace cuando el aliado de verdad
 * ENVÍA algo (`turnoAsistente`, que sí llama `abrir()`). Lee con el cliente de SESIÓN: la policy
 * de lectura ya exige `b2b_usuario_id = auth.uid()` y elegibilidad B2B, así que un tercero nunca
 * alcanza este hilo llamando esta misma función.
 */
export async function cargarConversacionAsistente(): Promise<ResultadoConversacion> {
  const ctx = await resolverContextoPortal();
  if (ctx.estado !== "ok") return { ok: false, error: "Inicia sesión como aliado para usar el asistente." };

  const sesion = (await createClient()) as unknown as ClienteSupabase;
  const { data: conv, error: eConv } = await sesion
    .from("portal_asistente_conversaciones")
    .select("id, estado")
    .eq("b2b_usuario_id", ctx.userId)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (eConv) return { ok: false, error: "No se pudo cargar tu conversación." };
  if (!conv) return { ok: true, estado: null, mensajes: [] };

  const { data: mensajes, error: eMsgs } = await sesion
    .from("portal_asistente_mensajes")
    .select("id, remitente, cuerpo, creado_en")
    .eq("conversacion_id", (conv as { id: number }).id)
    .order("id", { ascending: true });
  if (eMsgs) return { ok: false, error: "No se pudo cargar tu conversación." };

  return {
    ok: true,
    estado: (conv as { estado: "bot" | "con_asesor" | "cerrada" }).estado,
    mensajes: (mensajes as { id: number; remitente: "cliente" | "bot" | "asesor"; cuerpo: string; creado_en: string }[]).map((m) => ({
      id: m.id, remitente: m.remitente, cuerpo: m.cuerpo, creadoEn: m.creado_en,
    })),
  };
}

/** Lista corta de preguntas aprobadas para el acceso rápido «Preguntas frecuentes» del widget. */
export async function faqDisponiblesAsistente(): Promise<{ id: number; pregunta: string }[]> {
  const ctx = await resolverContextoPortal();
  if (ctx.estado !== "ok") return [];
  const sesion = (await createClient()) as unknown as ClienteSupabase;
  const { data, error } = await sesion.from("portal_faq").select("id, pregunta").order("id", { ascending: true });
  if (error || !data) return [];
  return (data as { id: number; pregunta: string }[]).slice(0, 8);
}
