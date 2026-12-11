"use client";

// Widget «¿Necesitas ayuda?» del Portal B2B (#56-portal-b2b): texto libre + accesos rápidos
// (preguntas frecuentes, mis cotizaciones, mis soportes, hablar con un asesor), montado dentro
// de PortalShell igual que la Campana de avisos (mismo patrón de toggle + clic afuera + Escape).
//
// La identidad SIEMPRE la resuelve el servidor (lib/portal/asistente/servidor.ts) en cada
// llamada; este componente nunca decide ni declara quién es el aliado — solo manda texto.
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { MessageCircleQuestion, Send, X } from "lucide-react";
import { enviarMensajeAsistente, obtenerConversacionAsistente, obtenerFaqAsistente } from "./acciones";

type Mensaje = { id: number; remitente: "cliente" | "bot" | "asesor"; cuerpo: string; creadoEn: string };
type Faq = { id: number; pregunta: string };

const ACTUALIZAR_MS = 20000; // mientras el panel está abierto, para notar la respuesta del asesor sin tener que cerrar y reabrir

const ETIQUETA_REMITENTE: Record<Mensaje["remitente"], string> = { cliente: "Tú", bot: "Asistente", asesor: "Tu asesor" };

function fecha(v: string) {
  return new Intl.DateTimeFormat("es-CO", { dateStyle: "short", timeStyle: "short" }).format(new Date(v));
}

export function AsistenteAyuda({ className = "" }: { className?: string }) {
  const [abierto, setAbierto] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [estado, setEstado] = useState<"bot" | "con_asesor" | "cerrada" | null | undefined>(undefined);
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [faqs, setFaqs] = useState<Faq[] | null>(null);
  const [mostrarFaq, setMostrarFaq] = useState(false);
  const [texto, setTexto] = useState("");
  const [isPending, startTransition] = useTransition();
  const raiz = useRef<HTMLDivElement>(null);
  const listaRef = useRef<HTMLDivElement>(null);

  const refrescar = useCallback(async () => {
    const r = await obtenerConversacionAsistente();
    if (r.ok) { setEstado(r.estado); setMensajes(r.mensajes); } else { setError(r.error); }
  }, []);

  // La carga inicial se dispara desde el CLIC que abre el panel (un evento, no una
  // sincronización con un sistema externo) — evita el render en cascada que marca
  // react-hooks/set-state-in-effect. El efecto solo administra la suscripción al
  // temporizador de actualización periódica, el uso legítimo de useEffect aquí.
  useEffect(() => {
    if (!abierto) return;
    const t = setInterval(() => void refrescar(), ACTUALIZAR_MS);
    return () => clearInterval(t);
  }, [abierto, refrescar]);

  function alternar() {
    const abriendo = !abierto;
    setAbierto(abriendo);
    if (abriendo) {
      setCargando(true);
      setError(null);
      void refrescar().finally(() => setCargando(false));
      void obtenerFaqAsistente().then(setFaqs);
    }
  }

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (raiz.current && !raiz.current.contains(e.target as Node)) setAbierto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", esc); };
  }, [abierto]);

  useEffect(() => {
    listaRef.current?.scrollTo({ top: listaRef.current.scrollHeight });
  }, [mensajes]);

  function enviar(contenido: string) {
    const t = contenido.trim();
    if (!t) return;
    setError(null);
    setMostrarFaq(false);
    startTransition(async () => {
      const r = await enviarMensajeAsistente(t);
      if (!r.ok) { setError(r.error); return; }
      setTexto("");
      await refrescar();
    });
  }

  function alEnviarFormulario(e: React.FormEvent) {
    e.preventDefault();
    enviar(texto);
  }

  const conAsesor = estado === "con_asesor";
  const cerrada = estado === "cerrada";

  return (
    <div ref={raiz} className={`relative ${className}`}>
      <button
        type="button"
        onClick={alternar}
        aria-expanded={abierto}
        aria-haspopup="true"
        aria-label="¿Necesitas ayuda?"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white/80 px-3 text-sm font-medium text-gray-600 hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#26BBD9]"
      >
        <MessageCircleQuestion size={18} aria-hidden /> ¿Necesitas ayuda?
      </button>

      {abierto && (
        <div role="dialog" aria-label="Asistente del Portal B2B" className="absolute right-0 z-50 mt-2 flex w-96 max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-gray-200 bg-white p-3 text-left shadow-lg">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-gray-700">¿Necesitas ayuda?</p>
            <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar" className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600">
              <X size={16} />
            </button>
          </div>

          <div ref={listaRef} className="mb-2 max-h-72 space-y-2 overflow-y-auto rounded-lg bg-gray-50 p-2">
            {cargando && mensajes.length === 0 && <p className="py-4 text-center text-xs text-gray-500">Cargando tu conversación…</p>}
            {!cargando && mensajes.length === 0 && (
              <p className="py-4 text-center text-xs text-gray-500">Escribe tu pregunta o usa un acceso rápido abajo.</p>
            )}
            {mensajes.map((m) => (
              <div key={m.id} className={`flex ${m.remitente === "cliente" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-lg px-2.5 py-1.5 text-xs ${
                    m.remitente === "cliente" ? "bg-[#1D7C9A] text-white" : m.remitente === "asesor" ? "bg-emerald-100 text-emerald-900" : "bg-white text-gray-700"
                  }`}
                >
                  <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide opacity-70">{ETIQUETA_REMITENTE[m.remitente]}</p>
                  <p className="whitespace-pre-wrap">{m.cuerpo}</p>
                  <p className="mt-0.5 text-[10px] opacity-60">{fecha(m.creadoEn)}</p>
                </div>
              </div>
            ))}
          </div>

          {conAsesor && (
            <p role="status" className="mb-2 rounded-md bg-emerald-50 px-2 py-1.5 text-[11px] text-emerald-800">
              Tu conversación está con un asesor. Puedes escribir aquí si quieres agregar algo más — te responderá en este mismo hilo.
            </p>
          )}
          {cerrada && (
            <p role="status" className="mb-2 rounded-md bg-gray-100 px-2 py-1.5 text-[11px] text-gray-600">
              Esta conversación se cerró. Lo de arriba sigue aquí para que lo leas; si escribes algo, se abre un hilo nuevo con el asistente.
            </p>
          )}

          {!conAsesor && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setMostrarFaq((v) => !v)} className="rounded-full border border-gray-200 px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50">
                Preguntas frecuentes
              </button>
              <button type="button" disabled={isPending} onClick={() => enviar("Quiero consultar mis cotizaciones")} className="rounded-full border border-gray-200 px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                Mis cotizaciones
              </button>
              <button type="button" disabled={isPending} onClick={() => enviar("Quiero consultar mis soportes de pago")} className="rounded-full border border-gray-200 px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                Mis soportes
              </button>
              <button type="button" disabled={isPending} onClick={() => enviar("Quiero hablar con un asesor")} className="rounded-full border border-gray-200 px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                Hablar con un asesor
              </button>
            </div>
          )}

          {!conAsesor && mostrarFaq && (
            <div className="mb-2 max-h-28 space-y-1 overflow-y-auto rounded-lg border border-gray-100 p-1.5">
              {faqs === null && <p className="px-1 text-[11px] text-gray-500">Cargando…</p>}
              {faqs !== null && faqs.length === 0 && <p className="px-1 text-[11px] text-gray-500">No hay preguntas frecuentes disponibles por ahora.</p>}
              {faqs?.map((f) => (
                <button key={f.id} type="button" disabled={isPending} onClick={() => enviar(f.pregunta)} className="block w-full rounded-md px-2 py-1 text-left text-[11px] text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                  {f.pregunta}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={alEnviarFormulario} className="flex gap-1.5">
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Escribe tu pregunta…"
              disabled={isPending}
              className="min-w-0 flex-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#26BBD9]"
            />
            <button type="submit" disabled={isPending || !texto.trim()} aria-label="Enviar" className="inline-flex items-center justify-center rounded-lg bg-[#1D7C9A] px-2.5 text-white disabled:opacity-50">
              <Send size={14} />
            </button>
          </form>
          {error && <p role="status" className="mt-1.5 text-[11px] text-red-600">{error}</p>}
        </div>
      )}
    </div>
  );
}
