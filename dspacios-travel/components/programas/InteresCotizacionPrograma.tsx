"use client";
// #461 — «Me interesa»: el visitante (o quien tenga el enlace) pide que un asesor lo contacte. NO crea contrato, abono ni obligación; avisa a los usuarios internos con permiso de gestionar cotizaciones. Una sola vez por cotización.
import { useState, useTransition } from "react";
import { registrarInteresCotizacionPrograma } from "@/app/(dashboard)/dashboard/reservar/actions";

export function InteresCotizacionPrograma({ token }: { token: string }) {
  const [estado, setEstado] = useState<"idle" | "registrado" | "ya_registrado">("idle");
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState("");
  const [pending, start] = useTransition();
  const enviar = () => {
    setError(null);
    start(async () => {
      const r = await registrarInteresCotizacionPrograma(token, mensaje);
      if (!r.ok) return setError(r.error);
      setEstado(r.estado);
    });
  };
  return (
    <section className="mx-auto mb-4 max-w-3xl rounded-xl border border-gray-200 bg-white p-4 text-sm print:hidden" data-testid="interes-cotizacion">
      {estado === "idle" ? (
        <>
          <p className="font-semibold text-gray-800">¿Te interesa esta cotización?</p>
          <p className="mt-1 text-gray-600">Pide que un asesor de D&apos;spacios Travel te contacte. Esto no genera ninguna reserva ni cobro: es solo una solicitud de asesoría.</p>
          <textarea aria-label="Mensaje para el asesor (opcional)" value={mensaje} onChange={(e) => setMensaje(e.target.value.slice(0, 500))} rows={2} className="mt-2 w-full rounded-lg border border-gray-300 p-2 text-sm" placeholder="Mensaje para el asesor (opcional)" />
          <button type="button" onClick={enviar} disabled={pending} className="mt-2 rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
            {pending ? "Enviando…" : "Me interesa · quiero asesoría"}
          </button>
          {error && <p role="alert" className="mt-2 text-red-600" data-testid="interes-error">{error}</p>}
        </>
      ) : (
        <p role="status" className="font-medium text-green-700" data-testid="interes-confirmado">
          {estado === "registrado" ? "¡Listo! Avisamos a un asesor para que te contacte. Esta cotización no es una reserva." : "Ya habíamos registrado tu interés: un asesor te contactará. Esta cotización no es una reserva."}
        </p>
      )}
    </section>
  );
}
