"use client";
// #461 — «Me interesa» / «Pide confirmación»: el visitante (o quien tenga el enlace) pide que un asesor lo contacte, O —si es el aliado
// identificado, dueño de esta cotización B2B-directa— pide CONFIRMAR su compra. NO crea contrato, abono ni obligación por sí mismo; avisa a
// los usuarios internos con permiso de gestionar cotizaciones. Una sola vez por cotización (o solicitud, en el caso B2B-directo).
import { useCallback, useEffect, useState, useTransition } from "react";
import { registrarInteresCotizacionPrograma, resolverOrigenInteresCotizacionPrograma } from "@/app/(dashboard)/dashboard/reservar/actions";
import { textoResultado } from "@/lib/portal/solicitudContrato";

/** #461 (corrección Codex, dic-2026 — ronda 8): texto honesto para el visitante anónimo (origen !== "b2b_directo"), con la
 * MISMA regla de 3 casos que `textoResultado` (reutilizada tal cual para el aliado dueño, abajo): nuevo+destinatarios,
 * nuevo+cero destinatarios, y duplicado SIN afirmar un nuevo aviso ni una gestión activa. */
function textoInteresVisitante(estado: "registrado" | "ya_registrado", notificados: number): string {
  if (estado === "ya_registrado") return "Ya habíamos registrado tu interés anteriormente. Esta cotización no es una reserva.";
  return notificados > 0
    ? "¡Listo! Avisamos a un asesor para que te contacte. Esta cotización no es una reserva."
    : "Tu interés quedó registrado, pero en este momento no hay responsables configurados para recibir el aviso. Esta cotización no es una reserva.";
}

export function InteresCotizacionPrograma({ token }: { token: string }) {
  const [estado, setEstado] = useState<"idle" | "registrado" | "ya_registrado">("idle");
  const [notificados, setNotificados] = useState(0);
  // #461 (corrección Codex, dic-2026 — ronda 2/3, item 3/2): resuelto en el SERVIDOR (`resolverOrigenInteresCotizacionPrograma`, SOLO lectura) al
  // montar — compara la sesión actual contra `payload.b2bAsistido` ya guardado al cotizar, el MISMO criterio que decide a qué RPC delega
  // `registrarInteresCotizacionPrograma` al pulsar. `null` = todavía resolviendo; `"error"` = la lectura falló de VERDAD (nunca se clasifica un
  // fallo técnico como "visitante": eso le mostraría el copy equivocado a un aliado dueño). Ninguno de los dos muestra nada a medias.
  const [origen, setOrigen] = useState<"b2b_directo" | "visitante" | "error" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState("");
  const [pending, start] = useTransition();
  const resolver = useCallback(() => {
    let vigente = true;
    setOrigen(null);
    // #461 (corrección Codex, dic-2026 — ronda 3, item 2): la promesa original no tenía manejo de rechazo — un error de red (no solo un `error`
    // de Supabase, que ya captura el servidor) dejaba `origen` en `null` para siempre y el bloque entero invisible. `.catch` asegura un estado
    // visible (reintentable) incluso si la llamada misma nunca llega a resolver en el servidor.
    resolverOrigenInteresCotizacionPrograma(token)
      .then((o) => { if (vigente) setOrigen(o); })
      .catch(() => { if (vigente) setOrigen("error"); });
    return () => { vigente = false; };
  }, [token]);
  useEffect(() => resolver(), [resolver]);
  const enviar = () => {
    setError(null);
    start(async () => {
      // #461 (corrección Codex, dic-2026 — ronda 3, item 2): la identidad NO se confía al estado `origen` resuelto antes del clic — el servidor
      // vuelve a comprobarla aquí, de forma independiente, igual que si `origen` nunca se hubiera resuelto.
      const r = await registrarInteresCotizacionPrograma(token, mensaje);
      if (!r.ok) return setError(r.error);
      // La respuesta REAL del servidor manda sobre la estimación previa (`origen`, de antes de pulsar) — nunca al revés.
      setOrigen(r.origen);
      setEstado(r.estado);
      setNotificados(r.notificados);
    });
  };
  const directo = origen === "b2b_directo";
  if (origen === "error") {
    return (
      <section className="mx-auto mb-4 max-w-3xl rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm print:hidden" data-testid="interes-cotizacion">
        <p className="font-medium text-amber-800" role="alert" data-testid="interes-origen-error">No pudimos verificar esta cotización en este momento.</p>
        <button type="button" onClick={resolver} className="mt-2 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800" data-testid="interes-origen-reintentar">
          Reintentar
        </button>
      </section>
    );
  }
  if (origen == null && estado === "idle") return null; // resolviendo el origen: sin copy a medias ni parpadeo de texto equivocado.
  return (
    <section className="mx-auto mb-4 max-w-3xl rounded-xl border border-gray-200 bg-white p-4 text-sm print:hidden" data-testid="interes-cotizacion">
      {estado === "idle" ? (
        <>
          {directo ? (
            <>
              <p className="font-semibold text-gray-800">¿Confirmas esta cotización?</p>
              <p className="mt-1 text-gray-600">Pide que un asesor de D&apos;spacios Travel confirme y convierta tu cotización en contrato. Esto no genera ningún cobro todavía: solo avisa a un asesor para que la gestione.</p>
            </>
          ) : (
            <>
              <p className="font-semibold text-gray-800">¿Te interesa esta cotización?</p>
              <p className="mt-1 text-gray-600">Pide que un asesor de D&apos;spacios Travel te contacte. Esto no genera ninguna reserva ni cobro: es solo una solicitud de asesoría.</p>
            </>
          )}
          <textarea aria-label="Mensaje para el asesor (opcional)" value={mensaje} onChange={(e) => setMensaje(e.target.value.slice(0, 500))} rows={2} className="mt-2 w-full rounded-lg border border-gray-300 p-2 text-sm" placeholder="Mensaje para el asesor (opcional)" />
          <button type="button" onClick={enviar} disabled={pending} className="mt-2 rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
            {pending ? "Enviando…" : directo ? "Pedir confirmación" : "Me interesa · quiero asesoría"}
          </button>
          {error && <p role="alert" className="mt-2 text-red-600" data-testid="interes-error">{error}</p>}
        </>
      ) : (
        <p role="status" className="font-medium text-green-700" data-testid="interes-confirmado">
          {/* #461 (corrección Codex, dic-2026 — ronda 8): el texto ya NO afirma "avisamos"/"lo está gestionando" sin importar el
           * resultado real — el aliado dueño reutiliza EXACTAMENTE la misma regla que el portal interno (`textoResultado`,
           * `lib/portal/solicitudContrato.ts`: mismo RPC, mismos 3 casos honestos). El visitante anónimo usa la variante
           * paralela de arriba (mismo principio: nuevo+destinatarios / nuevo+cero destinatarios / duplicado sin sobre-prometer). */}
          {directo
            ? textoResultado({ estado: estado === "ya_registrado" ? "ya_solicitada" : "solicitada", notificados })
            : textoInteresVisitante(estado === "ya_registrado" ? "ya_registrado" : "registrado", notificados)}
        </p>
      )}
    </section>
  );
}
