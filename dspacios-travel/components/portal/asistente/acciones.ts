"use server";

// Punto de entrada de Server Actions para el widget «¿Necesitas ayuda?» del Portal B2B.
// Capa delgada: toda la lógica (identidad, RLS, el candado de service_role) vive en
// lib/portal/asistente/servidor.ts — aquí solo se re-exportan como acciones invocables
// desde un componente cliente.
import { turnoAsistente, cargarConversacionAsistente, faqDisponiblesAsistente, type ResultadoTurnoAsistente, type ResultadoConversacion } from "@/lib/portal/asistente/servidor";

export async function enviarMensajeAsistente(texto: string): Promise<ResultadoTurnoAsistente> {
  return turnoAsistente(texto);
}

export async function obtenerConversacionAsistente(): Promise<ResultadoConversacion> {
  return cargarConversacionAsistente();
}

export async function obtenerFaqAsistente() {
  return faqDisponiblesAsistente();
}
