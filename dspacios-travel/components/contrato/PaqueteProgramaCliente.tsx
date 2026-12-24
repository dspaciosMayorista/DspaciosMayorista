import { formatoExacto } from "@/lib/contrato/repartoTarifa";
import type { FilaPaquetePrograma, PresentacionPrograma, TarifaPersonas } from "@/lib/contrato/paqueteProgramaDocumento";

// #461 — «Paquete Turístico …» de una reserva de Programa para el CLIENTE: la misma estructura de «Valores y Pagos» de siempre (Ítem · Adultos · Niños · Tarifa Adulto · Tarifa Niño ·
// Valor total), SIEMPRE como UN solo ítem. Solo dibuja la presentación ya decidida por `presentarPaquetePrograma` (que conserva el total guardado exacto); no calcula nada ni muestra
// habitaciones, categorías, noches adicionales ni importes por servicio. Con varias tarifas, el desglose va DENTRO del ítem («2 × $…» + «1 × $…» son partes de los adultos ya contados,
// no filas ni pasajeros adicionales). Una fila «de total» (sin tarifas por persona) muestra «—» y explica por qué en una nota. Si los datos guardados no son válidos se muestra un aviso
// accionable en lugar del ítem: nunca filas técnicas ni servicios con precio propio. Teléfono: una tarjeta (seis columnas no caben en 390 px). Desde sm y al imprimir: la tabla de siempre.
export function PaqueteProgramaCliente({ presentacion, titulo, moneda, esNeto }: { presentacion: PresentacionPrograma; titulo: string; moneda: string; esNeto: boolean }) {
  if (presentacion.tipo === "error") {
    return (
      <div className="mb-3 break-inside-avoid rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900" role="alert" data-testid="paquete-error">
        <p className="font-semibold">{titulo}</p>
        <p className="mt-1">{presentacion.mensaje}</p>
      </div>
    );
  }
  const { fila, nota } = presentacion;
  const sufijo = esNeto ? " NETO" : "";
  const dinero = (unidades: number) => formatoExacto(unidades, moneda);
  const desglose = (ts: readonly TarifaPersonas[], hay: boolean) => {
    if (!fila.detalladas) return "—";
    if (!hay) return dinero(0);
    if (ts.length === 1) return dinero(ts[0].tarifa);
    return (
      <ul className="space-y-0.5" data-testid="desglose-tarifas">
        {ts.map((t, i) => <li key={i} className="whitespace-nowrap tabular-nums">{t.personas} × {dinero(t.tarifa)}</li>)}
      </ul>
    );
  };
  const hayA = fila.adultos > 0, hayN = fila.ninos > 0, hayI = fila.infantes > 0;
  const lineaMovil = (etiqueta: string, cuantos: number, ts: readonly TarifaPersonas[]) => (
    <div className="space-y-0.5">
      <div className="flex items-baseline justify-between gap-3"><dd className="text-gray-600">{etiqueta} ({cuantos}){fila.detalladas ? ` · tarifa${sufijo}` : ""}</dd>
        {fila.detalladas && ts.length === 1 && <dd className="shrink-0 whitespace-nowrap tabular-nums">{dinero(ts[0].tarifa)}</dd>}</div>
      {fila.detalladas && ts.length > 1 && ts.map((t, i) => (
        <div key={i} className="flex items-baseline justify-between gap-3 pl-3"><dd className="text-gray-500">{t.personas} × tarifa</dd><dd className="shrink-0 whitespace-nowrap tabular-nums">{dinero(t.tarifa)}</dd></div>
      ))}
    </div>
  );
  return (
    <div className="mb-3" data-testid="paquete-programa">
      <div className="space-y-2 sm:hidden print:hidden" data-testid="paquete-movil">
        <dl className="space-y-1 rounded-lg border border-gray-200 p-3 text-xs">
          <dt className="font-semibold text-gray-800">{titulo}</dt>
          {hayA && lineaMovil("Adultos", fila.adultos, fila.tarifasAdulto)}
          {hayN && lineaMovil("Niños", fila.ninos, fila.tarifasNino)}
          {hayI && lineaMovil("Infantes", fila.infantes, fila.tarifasInfante)}
          <div className="flex items-baseline justify-between gap-3 border-t border-gray-100 pt-1 font-medium"><dd>Valor total{sufijo}</dd><dd className="shrink-0 whitespace-nowrap tabular-nums">{dinero(fila.totalCentavos / 100)}</dd></div>
        </dl>
      </div>
      <div className="hidden overflow-x-auto sm:block print:block">
        <table className="w-full border-collapse text-xs">
          <thead className="break-inside-avoid break-after-avoid">
            <tr className="bg-gray-50 text-left text-gray-500">
              <th className="border border-gray-200 px-2 py-1">Ítem</th>
              <th className="border border-gray-200 px-2 py-1">Adultos</th>
              <th className="border border-gray-200 px-2 py-1">Niños</th>
              {hayI && <th className="border border-gray-200 px-2 py-1">Infantes</th>}
              <th className="border border-gray-200 px-2 py-1">Tarifa Adulto{sufijo}</th>
              <th className="border border-gray-200 px-2 py-1">Tarifa Niño{sufijo}</th>
              {hayI && <th className="border border-gray-200 px-2 py-1">Tarifa Infante{sufijo}</th>}
              <th className="border border-gray-200 px-2 py-1">Valor total{sufijo}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="break-inside-avoid" data-testid="fila-paquete-turistico">
              <td className="border border-gray-200 px-2 py-1">{titulo}</td>
              <td className="border border-gray-200 px-2 py-1">{fila.adultos}</td>
              <td className="border border-gray-200 px-2 py-1">{fila.ninos}</td>
              {hayI && <td className="border border-gray-200 px-2 py-1" data-testid="paquete-infantes-cantidad">{fila.infantes}</td>}
              <td className="border border-gray-200 px-2 py-1">{desglose(fila.tarifasAdulto, hayA)}</td>
              <td className="border border-gray-200 px-2 py-1">{desglose(fila.tarifasNino, hayN)}</td>
              {hayI && <td className="border border-gray-200 px-2 py-1" data-testid="paquete-infantes-tarifa">{desglose(fila.tarifasInfante, hayI)}</td>}
              <td className="border border-gray-200 px-2 py-1 font-medium">{dinero(fila.totalCentavos / 100)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {nota && <p className="mt-1 text-[11px] text-gray-500" data-testid="nota-paquete-total">{nota}</p>}
    </div>
  );
}

export type { FilaPaquetePrograma };
