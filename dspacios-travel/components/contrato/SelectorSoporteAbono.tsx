"use client";

// 354 — el PERSONAL INTERNO elige, al registrar un abono, el soporte del aliado que queda ACEPTADO como evidencia de ese abono (se vincula en la misma
// transacción que el abono). Opcional: sin selección el abono se registra como siempre. Solo se ofrecen soportes vigentes y sin abono; la base vuelve a validar.
import type { SoporteAceptable } from "@/lib/soportes/aceptar";
import { soporteIdDeSeleccion } from "@/lib/soportes/aceptar";

export function SelectorSoporteAbono({ opciones, valor, onCambio, className = "w-56" }: {
  opciones: SoporteAceptable[]; valor: number | undefined; onCambio: (id: number | undefined) => void; className?: string;
}) {
  if (opciones.length === 0) return null;
  return (
    <div>
      <label htmlFor="soporte-abono" className="mb-1 block text-xs font-medium text-gray-600">Soporte del aliado (opcional)</label>
      <select
        id="soporte-abono" name="soporte_id" value={valor ?? ""} onChange={(e) => onCambio(soporteIdDeSeleccion(e.target.value))}
        className={`${className} rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm`}
      >
        <option value="">Sin soporte</option>
        {opciones.map((s) => (
          <option key={s.id} value={s.id}>{s.nombre_original} · {new Date(s.subido_en).toLocaleDateString("es-CO", { dateStyle: "medium" })}</option>
        ))}
      </select>
    </div>
  );
}
