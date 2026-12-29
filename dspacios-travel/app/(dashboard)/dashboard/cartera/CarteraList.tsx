"use client";

import { DateInput } from "@/components/ui/DateInput";
import { CamposPagoUsd, valorCopDelPago } from "@/components/contrato/PagoUsdCampos";
import { trmNormalizada, type ModoPagoUsd } from "@/lib/finanzas/pagoUsd";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoneda, formatFechaLarga } from "@/lib/utils";
import { fechaNegocio } from "@/lib/fechaNegocio";
import type { IdentidadContrato } from "@/lib/contrato/identidad";
import { registrarAbonoCartera, actualizarAbonoCartera, anularAbonoCartera } from "./actions";
import { AnularAbonoBoton } from "@/components/contrato/AnularAbonoBoton";
import { ConfirmarExcedenteAbono } from "@/components/contrato/ConfirmarExcedenteAbono";
import { useRegistroAbono } from "@/components/contrato/useRegistroAbono";
import { ConfirmacionPendienteAbono } from "@/components/contrato/ConfirmacionPendienteAbono";
import { SelectorSoporteAbono } from "@/components/contrato/SelectorSoporteAbono";
import type { SoporteAceptable } from "@/lib/soportes/aceptar";
import { ResponsiveTableShell } from "@/components/ui/ResponsiveTableShell";

export type CarteraRow = {
  numero_contrato: string;
  /** Identidad del contrato tal como la leyó la página (misma consulta de `ventas`); se reenvía a cada acción. */
  identidad: IdentidadContrato;
  cliente: string | null;
  destino: string | null;
  precio_venta: number;
  estado: string | null;
  fecha_salida: string | null;
  moneda: string;
  pagado: number;
  saldo: number;
  /** 354: soportes VIGENTES del aliado aún sin abono, que se pueden aceptar como evidencia del abono que se registre (la base vuelve a validar). */
  soportesAceptables?: SoporteAceptable[];
  abonos: {
    id: number;
    fecha_abono: string;
    valor_abono: number;
    forma_pago: string | null;
    referencia: string | null;
    trm: number | null;
    monto_cop: number | null;
  }[];
};

type Filtro = "con_saldo" | "pagados" | "todos";

export function CarteraList({ rows, formasPago }: { rows: CarteraRow[]; formasPago: string[] }) {
  const [filtro, setFiltro] = useState<Filtro>("con_saldo");
  const [q, setQ] = useState("");
  const [abierto, setAbierto] = useState<string | null>(null);

  const visibles = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (filtro === "con_saldo" && r.saldo <= 0) return false;
      if (filtro === "pagados" && r.saldo > 0) return false;
      if (term) {
        const hay = `${r.numero_contrato} ${r.cliente ?? ""} ${r.destino ?? ""}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [rows, filtro, q]);

  const totales = useMemo(() => {
    const m = new Map<string, { venta: number; recaudado: number; saldo: number }>();
    for (const r of rows) {
      const t = m.get(r.moneda) ?? { venta: 0, recaudado: 0, saldo: 0 };
      t.venta += r.precio_venta;
      t.recaudado += r.pagado;
      t.saldo += r.saldo;
      m.set(r.moneda, t);
    }
    return [...m.entries()];
  }, [rows]);

  return (
    <div>
      {/* Resumen (por moneda) */}
      <div className="mb-5 space-y-3">
        {totales.map(([moneda, t]) => (
          <div key={moneda}>
            {totales.length > 1 && <div className="mb-1 text-xs font-medium text-gray-400">{moneda}</div>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Tarjeta titulo="Total vendido" valor={t.venta} moneda={moneda} />
              <Tarjeta titulo="Recaudado" valor={t.recaudado} moneda={moneda} tono="success" />
              <Tarjeta titulo="Por cobrar" valor={t.saldo} moneda={moneda} tono="primary" />
            </div>
          </div>
        ))}
      </div>

      {/* Controles */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm">
          {(["con_saldo", "pagados", "todos"] as Filtro[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFiltro(f)}
              className="rounded-md px-3 py-1.5"
              style={
                filtro === f
                  ? { backgroundColor: "var(--brand-primary)", color: "white", fontWeight: 600 }
                  : { color: "#4b5563" }
              }
            >
              {f === "con_saldo" ? "Con saldo" : f === "pagados" ? "Pagados" : "Todos"}
            </button>
          ))}
        </div>
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar contrato, cliente o destino…"
          className="w-72 max-w-full"
        />
        <span className="ml-auto text-sm text-gray-500">{visibles.length} contrato(s)</span>
      </div>

      {/* Tabla */}
      <ResponsiveTableShell minWidth={760} className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-400">
              <th className="px-4 py-3">Contrato</th>
              <th className="px-4 py-3">Cliente</th>
              <th className="px-4 py-3">Salida</th>
              <th className="px-4 py-3 text-right">Valor</th>
              <th className="px-4 py-3 text-right">Abonado</th>
              <th className="px-4 py-3 text-right">Saldo</th>
              <th className="px-4 py-3">Detalle</th>
            </tr>
          </thead>
          <tbody>
            {visibles.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-gray-400">
                  No hay contratos en este filtro.
                </td>
              </tr>
            )}
            {visibles.map((r) => (
              <FilaCartera
                key={r.numero_contrato}
                row={r}
                abierto={abierto === r.numero_contrato}
                onToggle={() =>
                  setAbierto(abierto === r.numero_contrato ? null : r.numero_contrato)
                }
                formasPago={formasPago}
              />
            ))}
          </tbody>
        </table>
      </ResponsiveTableShell>
    </div>
  );
}

function FilaCartera({
  row,
  abierto,
  onToggle,
  formasPago,
}: {
  row: CarteraRow;
  abierto: boolean;
  onToggle: () => void;
  formasPago: string[];
}) {
  const pagadoTotal = row.saldo <= 0;
  return (
    <>
      <tr
        className="cursor-pointer border-b border-gray-50 hover:bg-gray-50"
        onClick={onToggle}
      >
        <td className="px-4 py-3 font-mono font-medium text-gray-800" data-label="Contrato">{row.numero_contrato}</td>
        <td className="px-4 py-3 text-gray-700" data-label="Cliente">{row.cliente ?? "—"}</td>
        <td className="px-4 py-3 text-gray-500" data-label="Salida">{formatFechaLarga(row.fecha_salida)}</td>
        <td className="px-4 py-3 text-right tabular-nums text-gray-700" data-label="Valor">
          {formatMoneda(row.precio_venta, row.moneda)}
        </td>
        <td className="px-4 py-3 text-right tabular-nums text-gray-600" data-label="Abonado">
          {formatMoneda(row.pagado, row.moneda)}
        </td>
        <td
          className="px-4 py-3 text-right font-semibold tabular-nums"
          style={{ color: pagadoTotal ? "var(--brand-success)" : "var(--brand-primary)" }}
          data-label="Saldo"
        >
          {pagadoTotal ? "Pagado" : formatMoneda(row.saldo, row.moneda)}
        </td>
        <td className="px-4 py-3 text-right text-gray-400" data-label="">{abierto ? "▾ Ocultar" : "▸ Ver detalle"}</td>
      </tr>
      {abierto && (
        <tr className="bg-gray-50/60">
          {/* colSpan → el CSS de ResponsiveTable la deja en bloque de ancho
              completo, sin partirla en etiqueta+valor (ver su comentario). */}
          <td colSpan={7} className="px-4 py-4">
            <EstadoCuenta row={row} formasPago={formasPago} />
          </td>
        </tr>
      )}
    </>
  );
}

function EstadoCuenta({ row, formasPago }: { row: CarteraRow; formasPago: string[] }) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {/* Estado de cuenta */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-700">Estado de cuenta</h3>
          <div className="flex items-center gap-3">
            <Link
              href={`/estado-cuenta/${encodeURIComponent(row.numero_contrato)}`}
              target="_blank"
              className="text-xs font-medium text-[#1D7C9A] hover:underline"
            >
              Descargar estado de cuenta ↗
            </Link>
            <Link
              href={`/dashboard/contratos/${encodeURIComponent(row.numero_contrato)}`}
              className="text-xs font-medium text-gray-500 hover:underline"
            >
              Ver contrato →
            </Link>
          </div>
        </div>
        {row.abonos.length === 0 ? (
          <p className="text-sm text-gray-400">Sin abonos registrados.</p>
        ) : (
          // Esta tabla vive dentro de una columna de un grid a 2 columnas —
          // ResponsiveTableShell mide el ancho REAL de esa columna (no el
          // viewport) y apila en tarjetas cuando no alcanza el min-width.
          <ResponsiveTableShell minWidth={600} className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            <table className="w-full min-w-[600px] text-sm">
              <thead>
                <tr className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-400">
                  <th className="px-3 py-2">Fecha</th>
                  <th className="px-3 py-2">Forma</th>
                  <th className="px-3 py-2">Referencia</th>
                  <th className="px-3 py-2 text-right">Valor</th>
                  <th className="px-3 py-2 text-right">Recibo</th>
                  <th className="px-3 py-2">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {row.abonos.map((a) => (
                  <FilaAbonoCartera key={a.id} a={a} identidad={row.identidad} numeroContrato={row.numero_contrato} moneda={row.moneda} formasPago={formasPago} />
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-gray-200 bg-gray-50 font-semibold">
                  <td className="px-3 py-2 text-gray-600" colSpan={3}>
                    Saldo por cobrar
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums" style={{ color: "var(--brand-primary)" }} data-label="Saldo por cobrar">
                    {formatMoneda(row.saldo, row.moneda)}
                  </td>
                  <td className="px-3 py-2" data-label=""></td>
                </tr>
              </tfoot>
            </table>
          </ResponsiveTableShell>
        )}
      </div>

      {/* Registrar abono */}
      <div>
        <h3 className="mb-2 text-sm font-semibold text-gray-700">Registrar abono</h3>
        {row.saldo <= 0 ? (
          <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
            Este contrato está totalmente pagado.
          </p>
        ) : (
          <AbonoInline identidad={row.identidad} numeroContrato={row.numero_contrato} formasPago={formasPago} saldo={row.saldo} moneda={row.moneda} soportesAceptables={row.soportesAceptables} />
        )}
      </div>
    </div>
  );
}

// Fila de abono con edición inline (corregir un error de digitación sin tener
// que registrar un segundo abono para "cuadrar" el saldo) y eliminar.
function FilaAbonoCartera({
  a, numeroContrato, moneda, formasPago, identidad,
}: {
  identidad: IdentidadContrato;
  a: CarteraRow["abonos"][number]; numeroContrato: string; moneda: string; formasPago: string[];
}) {
  const [editar, setEditar] = useState(false);
  const esUSD = (moneda ?? "COP").toUpperCase() === "USD";
  // El campo "Valor" edita lo PAGADO EN COP (mismo criterio de registrarAbono/
  // actualizarAbono); en USD eso es monto_cop, NO valor_abono (que está en USD).
  const [valor, setValor] = useState(String(esUSD ? (a.monto_cop ?? a.valor_abono) : a.valor_abono));
  const [fecha, setFecha] = useState(a.fecha_abono);
  const [forma, setForma] = useState(a.forma_pago ?? "");
  const [ref, setRef] = useState(a.referencia ?? "");
  const [trm, setTrm] = useState(a.trm ? String(a.trm) : "");
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");

  function guardar() {
    setErr("");
    start(async () => {
      const r = await actualizarAbonoCartera(a.id, numeroContrato, {
        valor: Number(valor) || 0, fecha, formaPago: forma, referencia: ref,
        trmInput: esUSD ? trmNormalizada(trm) ?? 0 : undefined,
      }, identidad);
      if (r.ok) setEditar(false); else setErr(r.error ?? "Error");
    });
  }


  if (editar) {
    return (
      <tr className="border-t border-gray-100 bg-gray-50/60">
        <td className="px-3 py-2" colSpan={6}>
          <div className="flex flex-wrap items-end gap-2">
            <div><label className="block text-[11px] text-gray-500">Valor{esUSD ? " pagado (COP)" : ""}</label><Input type="number" value={valor} onChange={(e) => setValor(e.target.value)} className="w-32" /></div>
            {esUSD && <div><label className="block text-[11px] text-gray-500">TRM</label><Input type="number" value={trm} onChange={(e) => setTrm(e.target.value)} className="w-28" /></div>}
            <div><label className="block text-[11px] text-gray-500">Fecha</label><DateInput aria-label="Fecha" type="date" value={fecha} onValueChange={(dateValue) => setFecha(dateValue)} className="w-40" /></div>
            <div>
              <label className="block text-[11px] text-gray-500">Forma</label>
              <select value={forma} onChange={(e) => setForma(e.target.value)} className="h-8 rounded-lg border border-gray-300 bg-white px-2 text-sm">
                <option value="">—</option>
                {formasPago.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </div>
            <div><label className="block text-[11px] text-gray-500">Referencia</label><Input value={ref} onChange={(e) => setRef(e.target.value)} className="w-44" /></div>
            <Button onClick={guardar} disabled={pending} className="h-9" style={{ backgroundColor: "var(--brand-primary)" }}>{pending ? "…" : "Guardar"}</Button>
            <button type="button" onClick={() => setEditar(false)} className="pb-2 text-xs text-gray-400 hover:text-gray-700">Cancelar</button>
            {err && <span className="pb-2 text-xs text-red-600">{err}</span>}
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-t border-gray-50">
      <td className="px-3 py-2 text-gray-600" data-label="Fecha">{formatFechaLarga(a.fecha_abono)}</td>
      <td className="px-3 py-2 text-gray-600" data-label="Forma">{a.forma_pago ?? "—"}</td>
      <td className="px-3 py-2 text-gray-500" data-label="Referencia">{a.referencia ?? "—"}</td>
      <td className="px-3 py-2 text-right tabular-nums text-gray-700" data-label="Valor">{formatMoneda(a.valor_abono, moneda)}</td>
      <td className="px-3 py-2 text-right" data-label="Recibo">
        <Link href={`/recibo/${a.id}`} target="_blank" className="text-xs font-medium text-[#1D7C9A] hover:underline">Recibo ↗</Link>
      </td>
      <td className="px-3 py-2 text-right whitespace-nowrap" data-label="Acciones">
        <button type="button" onClick={() => setEditar(true)} className="mr-3 text-xs font-medium hover:underline" style={{ color: "var(--brand-accent)" }}>Editar</button>
        <AnularAbonoBoton resumen={`${formatMoneda(a.valor_abono, moneda)} del ${formatFechaLarga(a.fecha_abono)}`} onAnular={(motivo) => anularAbonoCartera(a.id, numeroContrato, motivo, identidad)} />
      </td>
    </tr>
  );
}

function AbonoInline({
  identidad,
  numeroContrato,
  formasPago,
  saldo,
  moneda,
  soportesAceptables = [],
}: {
  identidad: IdentidadContrato;
  numeroContrato: string;
  formasPago: string[];
  saldo: number;
  moneda: string;
  soportesAceptables?: SoporteAceptable[];
}) {
  const [valor, setValor] = useState("");
  const [forma, setForma] = useState("");
  const [ref, setRef] = useState("");
  const [trm, setTrm] = useState("");
  const [fecha, setFecha] = useState(() => fechaNegocio());
  const [soporteId, setSoporteId] = useState<number | undefined>(undefined);
  const esUSD = (moneda ?? "COP").toUpperCase() === "USD";
  const [modo, setModo] = useState<ModoPagoUsd>("cop");
  const valorEnviado = esUSD ? valorCopDelPago(modo, valor, trm) : valor;
  const reg = useRegistroAbono({
    campos: { valor: valorEnviado, forma, ref, trm, fecha, soporteId, monedaPago: esUSD ? (modo === "usd" ? "USD" : "COP") : undefined },
    esUSD,
    registrar: (e, confirmar) => registrarAbonoCartera(numeroContrato, e.valor, e.forma, e.ref, e.trm, e.fecha, confirmar, e.operacion, identidad, e.monedaPago, e.soporteId),
    reiniciar: () => { setValor(""); setForma(""); setRef(""); setTrm(""); setFecha(fechaNegocio()); setSoporteId(undefined); },
  });
  const { pending, error } = reg;

  return (
    <form onSubmit={(e) => { e.preventDefault(); reg.enviar(); }} className="space-y-3 rounded-lg border border-gray-200 bg-white p-4">
      <ConfirmarExcedenteAbono datos={reg.excedente} onCancelar={reg.cancelar} onConfirmar={reg.confirmar} />
      <ConfirmacionPendienteAbono mensaje={reg.confirmacionPendiente} pending={pending} onReintentar={reg.reintentarConfirmacion} />
      <div className="flex flex-wrap items-end gap-3">
        {esUSD ? (
          <CamposPagoUsd modo={modo} onModo={setModo} valor={valor} onValor={setValor} trm={trm} onTrm={setTrm} saldo={saldo} />
        ) : (
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-600">Valor</label>
            <Input type="number" min={0} value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0" className="w-36" />
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Forma de pago</label>
          <select
            value={forma}
            onChange={(e) => setForma(e.target.value)}
            className="w-44 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">Selecciona…</option>
            {formasPago.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Referencia</label>
          <Input
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            placeholder="Comprobante / nota"
            className="w-44"
          />
        </div>
        <SelectorSoporteAbono opciones={soportesAceptables} valor={soporteId} onCambio={setSoporteId} />
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Fecha del abono</label>
          <DateInput aria-label="Fecha del abono" type="date" value={fecha} onValueChange={(dateValue) => setFecha(dateValue)} className="w-40" />
        </div>
        <Button type="submit" disabled={pending || !!reg.confirmacionPendiente} style={{ backgroundColor: "var(--brand-primary)" }}>
          {pending ? "Guardando…" : "Registrar abono"}
        </Button>
        <button
          type="button"
          onClick={() => setValor(String(saldo))}
          className="text-xs font-medium text-[#1D7C9A] hover:underline"
        >
          Saldo total ({formatMoneda(saldo, moneda)})
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  );
}

function Tarjeta({
  titulo,
  valor,
  moneda,
  tono,
}: {
  titulo: string;
  valor: number;
  moneda: string;
  tono?: "primary" | "success";
}) {
  const color =
    tono === "primary" ? "var(--brand-primary)" : tono === "success" ? "var(--brand-success)" : "#111827";
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-gray-400">{titulo}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums" style={{ color }}>
        {formatMoneda(valor, moneda)}
      </div>
    </div>
  );
}
