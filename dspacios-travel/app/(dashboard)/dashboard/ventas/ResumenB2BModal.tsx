"use client";

// Botón "Resumen B2B" (Dashboard → Ventas, junto al ranking de asesores
// internos). Carga TODOS los contratos B2B elegibles del tenant una vez al
// abrir el modal (obtenerResumenB2B, servidor) y hace filtro/orden/paginación
// en el cliente con las funciones puras de lib/finanzas/resumenB2B.ts — mismo
// criterio que VentasTable.tsx (sin ida y vuelta al servidor por cada filtro).
// Facturación y Comisión son dos conjuntos de filas independientes (una
// atribuye por contrato, la otra por beneficiario — ver resumenB2B.ts) que
// comparten los mismos filtros.
import { useEffect, useMemo, useState, useTransition } from "react";
import { BarChart3, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatMonedaDocumento } from "@/lib/utils";
import {
  agruparComisionB2B,
  agruparFacturacionB2B,
  aniosDisponibles,
  aplicarFiltrosComunes,
  ordenarRanking,
  paginar,
  type AtribucionComision,
  type FacturacionContrato,
  type Moneda,
  type Modalidad,
  type OrdenRanking,
  type TipoAliado,
} from "@/lib/finanzas/resumenB2B";
import { obtenerResumenB2B } from "./resumenB2BActions";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const ORDEN_OPCIONES: { value: OrdenRanking; label: string }[] = [
  { value: "importe_desc", label: "Mayor a menor" },
  { value: "importe_asc", label: "Menor a mayor" },
  { value: "nombre_asc", label: "Nombre A–Z" },
  { value: "nombre_desc", label: "Nombre Z–A" },
];
const TIPO_LABEL: Record<TipoAliado, string> = { agencia: "Agencia", freelance: "Freelance" };

const inp = "rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm";

type Datos = { facturacion: FacturacionContrato[]; comision: AtribucionComision[] };
type Estado = { estado: "inicial" } | { estado: "error"; error: string } | ({ estado: "listo" } & Datos);

export function ResumenB2BModal() {
  const [open, setOpen] = useState(false);
  const [datos, setDatos] = useState<Estado>({ estado: "inicial" });
  const [pending, start] = useTransition();

  // "inicial" dispara la carga (al abrir, o al reintentar tras un error); el
  // spinner se muestra mientras `pending` esté activo y aún no haya resultado.
  // La Server Action puede RECHAZAR la promesa (red, sesión caída, error no
  // controlado) y no solo devolver `{ok:false}` — sin este try/catch esa
  // excepción quedaría sin manejar dentro de la transición y el modal se
  // quedaría cargando para siempre, sin ofrecer "Reintentar".
  useEffect(() => {
    if (!open || datos.estado !== "inicial") return;
    start(async () => {
      try {
        const r = await obtenerResumenB2B();
        setDatos(r.ok ? { estado: "listo", facturacion: r.facturacion, comision: r.comision } : { estado: "error", error: r.error });
      } catch {
        setDatos({ estado: "error", error: "No se pudo cargar el resumen B2B. Intenta de nuevo." });
      }
    });
  }, [open, datos.estado]);

  function recargar() {
    setDatos({ estado: "inicial" });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
      >
        <BarChart3 size={14} aria-hidden /> Resumen B2B
      </button>
      <DialogContent className="max-h-[88vh] w-full max-w-4xl overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Resumen B2B</DialogTitle>
          <DialogDescription>Facturación y comisión por aliado (agencias y freelance), agrupadas por su ficha del catálogo.</DialogDescription>
        </DialogHeader>

        {datos.estado === "inicial" && (
          <p className="flex items-center gap-2 py-10 text-sm text-gray-500">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Cargando resumen…
          </p>
        )}
        {datos.estado === "error" && (
          <div className="py-6 text-center">
            <p className="text-sm text-red-600">{datos.error}</p>
            <button type="button" onClick={recargar} disabled={pending} className="mt-2 text-xs font-medium text-[var(--brand-accent)] hover:underline disabled:opacity-60">
              Reintentar
            </button>
          </div>
        )}
        {datos.estado === "listo" && <ResumenB2BContenido facturacion={datos.facturacion} comision={datos.comision} />}
      </DialogContent>
    </Dialog>
  );
}

type Filtros = { anio: number | ""; mes: number | ""; tipoAliado: TipoAliado | ""; moneda: Moneda; modalidad: Modalidad | ""; q: string };
const FILTROS_INICIALES: Filtros = { anio: "", mes: "", tipoAliado: "", moneda: "COP", modalidad: "", q: "" };

function ResumenB2BContenido({ facturacion, comision }: Datos) {
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_INICIALES);
  const [ordenFact, setOrdenFact] = useState<OrdenRanking>("importe_desc");
  const [ordenCom, setOrdenCom] = useState<OrdenRanking>("importe_desc");
  const [paginaFact, setPaginaFact] = useState(1);
  const [paginaCom, setPaginaCom] = useState(1);

  // Años de AMBOS rankings: un contrato sin aliado en la cabecera no entra a
  // Facturación, pero su comisión PVP sí puede vivir solo en Comisión — su
  // año debe poder elegirse igual, o ese filtro nunca lo deja ver.
  const anios = useMemo(() => aniosDisponibles([...facturacion, ...comision]), [facturacion, comision]);

  // Cualquier cambio de filtro vuelve las dos pestañas a la página 1 — en el
  // mismo evento que lo cambia, nunca en un efecto aparte.
  function actualizarFiltro<K extends keyof Filtros>(clave: K, valor: Filtros[K]) {
    setFiltros((f) => ({ ...f, [clave]: valor }));
    setPaginaFact(1);
    setPaginaCom(1);
  }

  const filtrosEfectivos = useMemo(
    () => ({
      anio: filtros.anio === "" ? null : filtros.anio,
      mes: filtros.mes === "" ? null : filtros.mes,
      tipoAliado: filtros.tipoAliado === "" ? null : filtros.tipoAliado,
      moneda: filtros.moneda,
      modalidad: filtros.modalidad === "" ? null : filtros.modalidad,
      busqueda: filtros.q,
    }),
    [filtros],
  );

  const facturacionFiltrada = useMemo(() => aplicarFiltrosComunes(facturacion, filtrosEfectivos), [facturacion, filtrosEfectivos]);
  const comisionFiltrada = useMemo(() => aplicarFiltrosComunes(comision, filtrosEfectivos), [comision, filtrosEfectivos]);

  const rankingFacturacion = useMemo(
    () => ordenarRanking(agruparFacturacionB2B(facturacionFiltrada), ordenFact, (r) => r.total, (r) => r.aliadoNombre),
    [facturacionFiltrada, ordenFact],
  );
  const rankingComision = useMemo(
    () => ordenarRanking(agruparComisionB2B(comisionFiltrada), ordenCom, (r) => r.totalComision, (r) => r.aliadoNombre),
    [comisionFiltrada, ordenCom],
  );
  const pagFact = useMemo(() => paginar(rankingFacturacion, paginaFact, 10), [rankingFacturacion, paginaFact]);
  const pagCom = useMemo(() => paginar(rankingComision, paginaCom, 10), [rankingComision, paginaCom]);

  return (
    <div>
      {/* Filtros compartidos por las dos pestañas */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input value={filtros.q} onChange={(e) => actualizarFiltro("q", e.target.value)} placeholder="Buscar aliado…" className={`${inp} min-w-[160px] flex-1`} />
        <select value={filtros.mes} onChange={(e) => actualizarFiltro("mes", e.target.value === "" ? "" : Number(e.target.value))} className={inp}>
          <option value="">Todos los meses</option>
          {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <select value={filtros.anio} onChange={(e) => actualizarFiltro("anio", e.target.value === "" ? "" : Number(e.target.value))} className={inp}>
          <option value="">Todos los años</option>
          {anios.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <select value={filtros.tipoAliado} onChange={(e) => actualizarFiltro("tipoAliado", e.target.value as TipoAliado | "")} className={inp}>
          <option value="">Agencia y freelance</option>
          <option value="agencia">Agencia</option>
          <option value="freelance">Freelance</option>
        </select>
        <select value={filtros.moneda} onChange={(e) => actualizarFiltro("moneda", e.target.value as Moneda)} className={inp}>
          <option value="COP">COP</option>
          <option value="USD">USD</option>
        </select>
        <select value={filtros.modalidad} onChange={(e) => actualizarFiltro("modalidad", e.target.value as Modalidad | "")} className={inp}>
          <option value="">PVP y NETO</option>
          <option value="pvp">PVP</option>
          <option value="neto">NETO</option>
        </select>
      </div>

      <Tabs defaultValue="facturacion">
        <TabsList>
          <TabsTrigger value="facturacion">Facturación</TabsTrigger>
          <TabsTrigger value="comision">Comisión</TabsTrigger>
        </TabsList>

        <TabsContent value="facturacion" className="mt-3">
          <p className="mb-2 text-xs text-gray-500">
            Facturación comercial del periodo: contratos y total exigible por aliado (no es la facturación DIAN).
          </p>
          <OrdenSelect orden={ordenFact} onChange={setOrdenFact} />
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-xs uppercase tracking-wide text-gray-400">
                <th className="py-2">Aliado</th>
                <th className="py-2">Tipo</th>
                <th className="py-2 text-right">Contratos</th>
                <th className="py-2 text-right">Total vendido</th>
              </tr>
            </thead>
            <tbody>
              {pagFact.filas.map((r) => (
                <tr key={r.aliadoId} className="border-b border-gray-50">
                  <td className="py-2 font-medium text-gray-800">{r.aliadoNombre}</td>
                  <td className="py-2 text-gray-500">{r.aliadoTipo ? TIPO_LABEL[r.aliadoTipo] : "—"}</td>
                  <td className="py-2 text-right tabular-nums text-gray-600">{r.contratos}</td>
                  <td className="py-2 text-right tabular-nums font-semibold text-gray-800">{formatMonedaDocumento(r.total, r.moneda)}</td>
                </tr>
              ))}
              {!pagFact.filas.length && (
                <tr><td colSpan={4} className="py-10 text-center text-gray-400">Sin contratos B2B con estos filtros.</td></tr>
              )}
            </tbody>
          </table>
          <Paginador pagina={pagFact.pagina} totalPaginas={pagFact.totalPaginas} total={pagFact.total} onChange={setPaginaFact} />
        </TabsContent>

        <TabsContent value="comision" className="mt-3">
          <p className="mb-2 text-xs text-gray-500">
            En PVP se atribuye a cada beneficiario su propia fila registrada; en NETO, el descuento sobre el precio (una sola vez). Antes de retención.
          </p>
          <OrdenSelect orden={ordenCom} onChange={setOrdenCom} />
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-xs uppercase tracking-wide text-gray-400">
                <th className="py-2">Aliado</th>
                <th className="py-2">Tipo</th>
                <th className="py-2 text-right">Comisión PVP</th>
                <th className="py-2 text-right">Comisión NETO</th>
                <th className="py-2 text-right">Total comisión</th>
              </tr>
            </thead>
            <tbody>
              {pagCom.filas.map((r) => (
                <tr key={r.aliadoId} className="border-b border-gray-50">
                  <td className="py-2 font-medium text-gray-800">{r.aliadoNombre}</td>
                  <td className="py-2 text-gray-500">{r.aliadoTipo ? TIPO_LABEL[r.aliadoTipo] : "—"}</td>
                  <td className="py-2 text-right tabular-nums text-gray-500">{r.comisionPvp > 0 ? formatMonedaDocumento(r.comisionPvp, r.moneda) : "—"}</td>
                  <td className="py-2 text-right tabular-nums text-gray-500">{r.comisionNeto > 0 ? formatMonedaDocumento(r.comisionNeto, r.moneda) : "—"}</td>
                  <td className="py-2 text-right tabular-nums font-semibold text-gray-800">{formatMonedaDocumento(r.totalComision, r.moneda)}</td>
                </tr>
              ))}
              {!pagCom.filas.length && (
                <tr><td colSpan={5} className="py-10 text-center text-gray-400">Sin comisiones B2B con estos filtros.</td></tr>
              )}
            </tbody>
          </table>
          <Paginador pagina={pagCom.pagina} totalPaginas={pagCom.totalPaginas} total={pagCom.total} onChange={setPaginaCom} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function OrdenSelect({ orden, onChange }: { orden: OrdenRanking; onChange: (v: OrdenRanking) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs text-gray-500">
      Ordenar por:
      <select value={orden} onChange={(e) => onChange(e.target.value as OrdenRanking)} className={inp}>
        {ORDEN_OPCIONES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

function Paginador({ pagina, totalPaginas, total, onChange }: { pagina: number; totalPaginas: number; total: number; onChange: (p: number) => void }) {
  if (total === 0) return null;
  return (
    <div className="mt-2 flex items-center justify-between text-xs text-gray-500">
      <span>{total} aliado(s)</span>
      {totalPaginas > 1 && (
        <div className="flex items-center gap-2">
          <button type="button" disabled={pagina <= 1} onClick={() => onChange(pagina - 1)} className="rounded border border-gray-300 px-2 py-1 disabled:opacity-40">
            ← Anterior
          </button>
          <span>Página {pagina} de {totalPaginas}</span>
          <button type="button" disabled={pagina >= totalPaginas} onClick={() => onChange(pagina + 1)} className="rounded border border-gray-300 px-2 py-1 disabled:opacity-40">
            Siguiente →
          </button>
        </div>
      )}
    </div>
  );
}
