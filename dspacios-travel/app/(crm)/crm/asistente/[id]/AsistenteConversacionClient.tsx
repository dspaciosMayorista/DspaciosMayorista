"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Check, Hand, Lock } from "lucide-react";
import { tomarConversacionAsistente, responderConversacionAsistente, cerrarConversacionAsistente } from "../actions";

export type ConversacionDetalle = {
  id: number;
  tenant: string;
  estado: "bot" | "con_asesor" | "cerrada";
  asesorId: string | null;
  asesorNombre: string | null;
  crmLeadId: number | null;
  aliadoNombre: string;
};

export type MensajeHiloRow = {
  id: number;
  remitente: "cliente" | "bot" | "asesor";
  cuerpo: string;
  creado_en: string;
};

const ETIQUETA_REMITENTE: Record<MensajeHiloRow["remitente"], string> = { cliente: "Aliado", bot: "Asistente", asesor: "Asesor" };

function fecha(v: string) {
  return new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short" }).format(new Date(v));
}

export function AsistenteConversacionClient({ conversacion, mensajes }: { conversacion: ConversacionDetalle; mensajes: MensajeHiloRow[] }) {
  const [estado, setEstado] = useState<{ ok: boolean; texto: string } | null>(null);
  const [respuesta, setRespuesta] = useState("");
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function tomar() {
    startTransition(async () => {
      const r = await tomarConversacionAsistente(conversacion.id);
      setEstado({ ok: r.ok, texto: r.ok ? "Conversación tomada." : r.error });
      if (r.ok) router.refresh();
    });
  }

  function responder() {
    const texto = respuesta.trim();
    if (!texto) { setEstado({ ok: false, texto: "Escribe una respuesta." }); return; }
    startTransition(async () => {
      const r = await responderConversacionAsistente(conversacion.id, texto);
      setEstado({ ok: r.ok, texto: r.ok ? "Respuesta enviada. El aliado la verá en este mismo hilo al reabrirlo." : r.error });
      if (r.ok) { setRespuesta(""); router.refresh(); }
    });
  }

  function cerrar() {
    startTransition(async () => {
      const r = await cerrarConversacionAsistente(conversacion.id);
      setEstado({ ok: r.ok, texto: r.ok ? "Conversación cerrada. El aliado sigue leyendo lo de aquí; su próxima consulta abre un hilo nuevo con el asistente." : r.error });
      if (r.ok) router.refresh();
    });
  }

  const cerrada = conversacion.estado === "cerrada";

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <section className="space-y-4">
        <div className="rounded-lg border border-white/70 bg-white/85 p-4">
          <h2 className="mb-3 font-semibold text-gray-900">Hilo</h2>
          <div className="space-y-2">
            {mensajes.map((m) => (
              <article key={m.id} className={`rounded-md border p-3 text-sm ${m.remitente === "cliente" ? "border-gray-100 bg-gray-50" : m.remitente === "asesor" ? "border-emerald-100 bg-emerald-50" : "border-cyan-100 bg-cyan-50"}`}>
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                  <span className="font-semibold uppercase text-gray-700">{ETIQUETA_REMITENTE[m.remitente]}</span>
                  <span>{fecha(m.creado_en)}</span>
                </div>
                <p className="whitespace-pre-wrap text-gray-800">{m.cuerpo}</p>
              </article>
            ))}
            {mensajes.length === 0 && <p className="text-sm text-gray-500">Todavía no hay mensajes.</p>}
          </div>
        </div>
      </section>

      <aside className="space-y-4">
        <div className="rounded-lg border border-white/70 bg-white/85 p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-gray-100 px-2 py-1 text-xs font-medium text-gray-700">{conversacion.tenant}</span>
            <span className="rounded-md bg-cyan-50 px-2 py-1 text-xs font-medium text-cyan-800">
              {conversacion.estado === "cerrada" ? "Cerrada" : "Con un asesor"}
            </span>
          </div>
          <p className="mb-3 text-xs text-gray-500">
            Responsable: {conversacion.asesorNombre ?? "Sin tomar"}
          </p>
          {!cerrada && !conversacion.asesorId && (
            <button
              type="button"
              onClick={tomar}
              disabled={isPending}
              className="mb-3 inline-flex items-center gap-1.5 rounded-md bg-cyan-50 px-3 py-1.5 text-sm font-medium text-cyan-800 disabled:opacity-60"
            >
              <Hand size={14} /> Tomar conversación
            </button>
          )}
          {conversacion.crmLeadId && (
            <p className="mb-3 text-xs text-gray-500">
              Enlazada al lead del CRM{" "}
              <Link href={`/crm/leads/${conversacion.crmLeadId}`} className="font-medium text-[var(--brand-primary)]">#{conversacion.crmLeadId}</Link>.
            </p>
          )}

          {cerrada ? (
            <p className="rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-500">
              Esta conversación está cerrada. El aliado sigue leyendo el hilo de arriba; si vuelve a escribir, se abre uno nuevo, atendido por el asistente.
            </p>
          ) : (
            <>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500">Responder</label>
              <textarea
                value={respuesta}
                onChange={(e) => setRespuesta(e.target.value)}
                rows={4}
                placeholder="Tu respuesta queda en este mismo hilo, dentro de la plataforma."
                className="mb-2 w-full rounded-md border border-gray-200 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={responder}
                disabled={isPending || !respuesta.trim()}
                className="mb-2 inline-flex w-full items-center justify-center gap-2 rounded-md bg-[var(--brand-primary)] px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                <Check size={16} /> Enviar respuesta
              </button>
              {conversacion.asesorId && (
                <button
                  type="button"
                  onClick={cerrar}
                  disabled={isPending}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-60"
                >
                  <Lock size={14} /> Cerrar conversación
                </button>
              )}
            </>
          )}
        </div>

        {estado && (
          <p role="status" className={`rounded-md px-3 py-2 text-sm ${estado.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
            {estado.texto}
          </p>
        )}
      </aside>
    </div>
  );
}
