"use client";

// #88 / PR #409 — Catálogo de un programa terrestre por hotel y vigencia.
//   · Cada hotel guardado es una TARJETA COMPACTA (nombre, zona, habitación, ocupación, resumen de vigencias).
//   · «Editar», «Clonar» y «Agregar hotel» abren un DIÁLOGO con el formulario; guardar o cancelar lo cierra y devuelve el foco.
//     Los errores del servidor se muestran dentro del diálogo y el borrador se conserva.
//   · «Clonar» crea un BORRADOR (identidad nueva, nombre único) y abre el diálogo; no se guarda hasta confirmar.
//   · La vista previa de solo lectura usa el catálogo en pantalla y el motor de la reserva.
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, Pencil, Plus, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseNumOrNull, type ModoBaseComisionable } from "@/lib/calc/programaPrecio";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { guardarHoteles, leerCatalogoHoteles, type OpcionesPrecioHoteles } from "../actions";
import type { ProgramaPrecioCabecera } from "@/lib/programas/precioReserva57";
import type { DiaItinerario } from "@/lib/programas/estanciaHotel88";
import type { CatalogoHoteles88 } from "@/lib/programas/estanciaHotelDatos88";
import { HotelFormulario } from "./HotelFormulario";
import { VistaPreviaEstancia } from "./VistaPreviaEstancia";
import {
  aPayload, clonarHotel, conflictosDe, copiarHotel, desdeCatalogo, hotelNuevo, nombreRepetido, ocupacionTexto, resumenVigencias,
  type HotelState,
} from "./hotelEstado";

/** #461 (365): modalidad de precio del proveedor y regla comisionable del programa (estado compartido con ProgramaEditor, igual que en categoría y salidas). */
export type PrecioProveedorHotel = {
  modo: "neto" | "pvp_proveedor";
  setModo: (v: "neto" | "pvp_proveedor") => void;
  reglaModo: ModoBaseComisionable;
  setReglaModo: (v: ModoBaseComisionable) => void;
  valor: string;
  setValor: (v: string) => void;
  pctComision: string;
  setPctComision: (v: string) => void;
};

const lblP = "mb-1 block text-xs font-medium text-gray-600";
const selP = "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm";

type Edicion = { indice: number | null; borrador: HotelState; origen: "existente" | "nuevo" | "clon"; foco: string };

export function HotelesVigenciaEditor({
  programaId, programa, proveedores, catalogo, dias, precio,
}: {
  /** Modalidad de precio del proveedor (neto | precio de venta) y su regla; sin esto el editor se comporta como siempre (neto). */
  precio?: PrecioProveedorHotel;
  programaId: number;
  programa: ProgramaPrecioCabecera;
  proveedores: { id: number; nombre: string }[];
  catalogo: CatalogoHoteles88;
  /** Itinerario guardado, para la vista previa. */
  dias?: DiaItinerario[];
}) {
  const router = useRouter();
  const [hoteles, setHoteles] = useState<HotelState[]>(() => desdeCatalogo(catalogo));
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quitando, setQuitando] = useState(false);
  const [pending, start] = useTransition();
  // Tras un guardado cuyos ids no se pudieron confirmar el catálogo se recarga de la base: mientras tanto (o si la recarga falla) no se permite otro guardado.
  const [recarga, setRecarga] = useState<"no" | "cargando" | "fallo">("no");
  const bloqueado = recarga !== "no";
  const raiz = useRef<HTMLDivElement>(null);
  const esPvp = precio?.modo === "pvp_proveedor";
  const valorNum = parseNumOrNull(precio?.valor ?? "");
  const pctNum = parseNumOrNull(precio?.pctComision ?? "");
  // Misma validación que la RPC 365: % de comisión explícito (0 si no paga), y el valor de la regla según su base.
  const errorRegla = !esPvp || !precio ? null
    : pctNum == null || pctNum < 0 || pctNum > 100 ? "Indica el % de comisión del proveedor (0 si no paga comisión), entre 0 y 100."
    : precio.reglaModo === "pct" && (valorNum == null || valorNum < 0 || valorNum > 100) ? "El % a restar debe estar entre 0 y 100."
    : precio.reglaModo === "impuesto" && (valorNum == null || valorNum < 0) ? "El monto no comisionable debe ser un número mayor o igual a 0."
    : null;
  const opciones: OpcionesPrecioHoteles | undefined = !precio ? undefined : esPvp
    ? { modoPrecioProveedor: "pvp_proveedor", modo: precio.reglaModo, valor: precio.reglaModo === "ninguno" ? 0 : valorNum, pctComision: pctNum }
    : { modoPrecioProveedor: "neto" };
  // La vista previa y el formulario usan la regla del BORRADOR (no la guardada).
  const programaVista: ProgramaPrecioCabecera = esPvp && precio
    ? { ...programa, modo_precio_matriz: "pvp_proveedor", regla_comisionable_modo: precio.reglaModo, regla_comisionable_valor: precio.reglaModo === "ninguno" ? 0 : valorNum ?? 0, regla_comisionable_pct_comision: pctNum }
    // En «Neto del proveedor» la modalidad guardada en la base (que puede ser pvp_proveedor hasta que se guarde el cambio) NO manda: el borrador sí.
    : precio ? { ...programa, modo_precio_matriz: "neto" } : programa;

  const devolverFoco = (id: string) => requestAnimationFrame(() => raiz.current?.querySelector<HTMLElement>(`[data-foco="${id}"]`)?.focus());

  function abrir(e: Edicion) {
    if (bloqueado) return;
    setError(null);
    setQuitando(false);
    setEdicion(e);
  }
  function cerrar() {
    const foco = edicion?.foco;
    setEdicion(null);
    setError(null);
    setQuitando(false);
    if (foco) devolverFoco(foco);
  }

  const editar = (i: number) => abrir({ indice: i, borrador: copiarHotel(hoteles[i]), origen: "existente", foco: `editar-${i}` });
  const clonar = (i: number) => abrir({ indice: null, borrador: clonarHotel(hoteles[i], hoteles.map((h) => h.nombre)), origen: "clon", foco: `clonar-${i}` });
  const nuevo = () => abrir({ indice: null, borrador: hotelNuevo(), origen: "nuevo", foco: "agregar-hotel" });

  const otrosNombres = (e: Edicion) => hoteles.filter((_, i) => i !== e.indice).map((h) => h.nombre);

  function persistir(lista: HotelState[], alExito: () => void) {
    setError(null);
    start(async () => {
      const r = await guardarHoteles(programaId, lista.map(aPayload), opciones);
      if (!r.ok) { setError(r.error); return; }
      alExito();
      router.refresh();
      const ids = r.ids;
      if (ids) {
        // Los hoteles recién creados toman su id real: si siguieran sin id, el próximo guardado los reenviaría como NUEVOS y chocarían con ellos mismos.
        setHoteles(lista.map((h, i) => ({ ...h, id: ids[i] ?? h.id })));
        return;
      }
      // Se guardó, pero no se pudieron confirmar los ids. router.refresh() no reinicializa este estado: se lee el catálogo guardado y se reemplaza la lista; hasta entonces
      // los hoteles nuevos siguen sin id, así que no se permite otro guardado (y nunca se pide repetir uno que ya ocurrió).
      setHoteles(lista);
      setRecarga("cargando");
      const c = await leerCatalogoHoteles(programaId);
      if (c.ok) { setHoteles(desdeCatalogo(c.catalogo)); setRecarga("no"); } else setRecarga("fallo");
    });
  }

  function guardarEdicion() {
    if (!edicion) return;
    const lista = edicion.indice == null ? [...hoteles, edicion.borrador] : hoteles.map((h, i) => (i === edicion.indice ? edicion.borrador : h));
    persistir(lista, cerrar);
  }

  function quitarHotel() {
    if (!edicion || edicion.indice == null) return;
    persistir(hoteles.filter((_, i) => i !== edicion.indice), () => {
      setEdicion(null);
      setQuitando(false);
      devolverFoco("agregar-hotel");
    });
  }

  const conflictos = edicion ? conflictosDe(edicion.borrador, esPvp) : [];
  const repetido = edicion ? nombreRepetido(edicion.borrador.nombre, otrosNombres(edicion)) : false;
  const sinNombre = edicion ? !edicion.borrador.nombre.trim() : false;
  const puedeGuardar = !!edicion && !pending && conflictos.length === 0 && !repetido && !sinNombre && !errorRegla;
  const titulo = !edicion ? "" : edicion.origen === "existente" ? `Editar ${hoteles[edicion.indice!]?.nombre || "hotel"}` : edicion.origen === "clon" ? "Clonar hotel (borrador sin guardar)" : "Agregar hotel";

  return (
    <div ref={raiz} className="space-y-6">
      <p className="rounded-lg border border-gray-100 bg-gray-50 p-3 text-xs text-gray-600">
        Cada hotel tiene su <strong>precio base</strong> (neto por persona para toda la estancia incluida, por vigencia de la fecha de <em>entrada</em> y
        servicios privados o regulares) y su <strong>tarifa de noche adicional</strong>, ligada a una de esas vigencias (cada noche usa la tarifa de su propia fecha).
        Elige siempre si el proveedor cobra la noche por persona o por habitación. Por habitación, los menores ocupantes van incluidos (solo pagan su asistencia);
        por persona, cada menor exige su tarifa. El PVP se calcula con las reglas vigentes del programa ({programa.moneda}).
      </p>

      {precio && (
        <div className="space-y-3 rounded-lg border border-gray-100 bg-gray-50 p-3" data-testid="precio-proveedor-hotel">
          <div>
            <label className={lblP} htmlFor="precio-proveedor-hotel">Precio que da el proveedor</label>
            <select id="precio-proveedor-hotel" aria-label="Precio que da el proveedor" value={precio.modo} onChange={(e) => precio.setModo(e.target.value as "neto" | "pvp_proveedor")} className={selP + " w-72"} disabled={bloqueado || pending}>
              <option value="neto">Neto del proveedor (como siempre)</option>
              <option value="pvp_proveedor">Precio de venta del proveedor</option>
            </select>
            {esPvp
              ? <p className="mt-1 text-xs text-gray-500">El precio que ingresas (estancia incluida y noches adicionales) es el precio de venta del PROVEEDOR: no lleva markup. Al cliente se le cobra con el fee bancario del programa como margen (precio / (1 − fee)); la asistencia por día de General se suma aparte (con MK y fee). De tu precio original salen la base comisionable, la comisión del proveedor y lo que se le paga. Se guarda al guardar un hotel. Los netos y los precios de venta se conservan por separado: cambiar de modalidad no borra ninguno, y solo se usa el de la modalidad elegida.</p>
              : <p className="mt-1 text-xs text-gray-500">Neto del proveedor: el PVP se arma con markup, fee y asistencia, como siempre.</p>}
          </div>
          {esPvp && (
            <div className="flex flex-wrap items-end gap-3" data-testid="regla-pvp-hotel">
              <div>
                <label className={lblP} htmlFor="regla-pvp-hotel-base">Base comisionable</label>
                <select id="regla-pvp-hotel-base" aria-label="Base comisionable" value={precio.reglaModo} onChange={(e) => precio.setReglaModo(e.target.value as ModoBaseComisionable)} className={selP + " w-56"}>
                  <option value="pct">Tarifa − %</option>
                  <option value="impuesto">Tarifa − monto no comisionable</option>
                  <option value="ninguno">Tarifa completa</option>
                </select>
              </div>
              {precio.reglaModo !== "ninguno" && (
                <div>
                  <label className={lblP} htmlFor="regla-pvp-hotel-valor">{precio.reglaModo === "pct" ? "% a restar" : `Monto no comisionable (${programa.moneda})`}</label>
                  <Input id="regla-pvp-hotel-valor" aria-label="Valor de la regla" type="number" value={precio.valor} onChange={(e) => precio.setValor(e.target.value)} className="w-32" />
                </div>
              )}
              <div>
                <label className={lblP} htmlFor="regla-pvp-hotel-pct">% comisión del proveedor</label>
                <Input id="regla-pvp-hotel-pct" aria-label="% comisión del proveedor" type="number" value={precio.pctComision} onChange={(e) => precio.setPctComision(e.target.value)} className="w-28" />
              </div>
              <p className="w-full text-xs text-gray-500">
                La regla aplica igual a la estancia incluida y a las noches adicionales (por persona o por habitación). «Tarifa − monto no comisionable» tiene un monto por persona de la estancia incluida:
                no existe un monto por noche, así que con noches adicionales no hay base verificable y la reserva B2B con % &gt; 0 se bloquea. Las noches de un hotel con <em>otro proveedor</em> tampoco se comisionan (no hay un % guardado para ese proveedor).
              </p>
              {errorRegla && <p role="alert" className="w-full text-xs font-medium text-red-600">{errorRegla} No se puede guardar hasta corregirlo.</p>}
            </div>
          )}
        </div>
      )}

      {recarga === "cargando" && (
        <p role="status" data-testid="recargando-hoteles" className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800">Los cambios se guardaron. Actualizando la lista de hoteles…</p>
      )}
      {recarga === "fallo" && (
        <div role="alert" data-testid="recarga-fallida-hoteles" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <span>Los cambios se guardaron, pero no se pudo actualizar la lista de hoteles. Recarga la página para seguir editando.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => window.location.reload()}>Recargar página</Button>
        </div>
      )}
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2" aria-label="Hoteles del programa">
        {hoteles.map((h, i) => {
          const r = resumenVigencias(h, esPvp);
          const conflicto = conflictosDe(h, esPvp).length > 0;
          return (
            <li key={h.id ?? `n-${i}`} className="flex flex-col justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4" aria-label={`Hotel ${h.nombre || i + 1}`}>
              <div className="min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="truncate font-semibold text-gray-900">{h.nombre || "Hotel sin nombre"}</h3>
                  {conflicto && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                      <TriangleAlert size={12} aria-hidden="true" /> Revisar
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-gray-500">{[h.zona, h.tipoHabitacion].filter(Boolean).join(" · ") || "Sin zona ni tipo de habitación"}</p>
                <p className="mt-1 text-xs text-gray-500">{ocupacionTexto(h)}</p>
                <p className="mt-1 text-xs text-gray-600">{r.base}</p>
                <p className="text-xs text-gray-600">{r.noches}</p>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" disabled={bloqueado} data-foco={`editar-${i}`} onClick={() => editar(i)} aria-label={`Editar ${h.nombre || `hotel ${i + 1}`}`}>
                  <Pencil size={14} aria-hidden="true" /> Editar
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={bloqueado} data-foco={`clonar-${i}`} onClick={() => clonar(i)} aria-label={`Clonar ${h.nombre || `hotel ${i + 1}`}`}>
                  <Copy size={14} aria-hidden="true" /> Clonar
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {!hoteles.length && <p className="text-sm text-gray-500">Este programa aún no tiene hoteles.</p>}

      <Button type="button" variant="outline" disabled={bloqueado} data-foco="agregar-hotel" onClick={nuevo}>
        <Plus size={14} aria-hidden="true" /> Agregar hotel
      </Button>

      <VistaPreviaEstancia programaId={programaId} hoteles={hoteles} dias={dias} moneda={programa.moneda} opciones={opciones} />

      <Dialog open={!!edicion} onOpenChange={(o) => { if (!o && !pending) cerrar(); }} disablePointerDismissal>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl" aria-label={titulo}>
          {edicion && (
            <>
              <DialogHeader>
                <DialogTitle>{titulo}</DialogTitle>
                <DialogDescription>
                  {edicion.origen === "clon"
                    ? "Copia con identidad nueva: el original no cambia. No se guarda hasta que confirmes."
                    : "Los cambios se guardan al confirmar; si cancelas, no se modifica nada."}
                </DialogDescription>
              </DialogHeader>

              <HotelFormulario
                h={edicion.borrador}
                onChange={(b) => setEdicion((p) => (p ? { ...p, borrador: b } : p))}
                programa={programaVista}
                proveedores={proveedores}
                nombreRepetido={repetido}
                modoPvp={esPvp}
              />

                <VistaPreviaEstancia
                  programaId={programaId}
                  hoteles={edicion.indice == null ? [...hoteles, edicion.borrador] : hoteles.map((h, i) => (i === edicion.indice ? edicion.borrador : h))}
                  hotelInicial={edicion.indice ?? hoteles.length}
                  dias={dias}
                  moneda={programa.moneda}
                  opciones={opciones}
                />


              {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

              <DialogFooter className="sticky -bottom-4 z-10 flex-row flex-wrap items-center justify-between bg-gray-50">
                {edicion.origen === "existente" ? (
                  quitando ? (
                    <span className="flex items-center gap-2 text-sm">
                      ¿Quitar este hotel?
                      <Button type="button" variant="destructive" size="sm" disabled={pending} onClick={quitarHotel}>Sí, quitar</Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setQuitando(false)}>No</Button>
                    </span>
                  ) : (
                    <Button type="button" variant="ghost" size="sm" className="text-red-600" onClick={() => setQuitando(true)} aria-label={`Quitar el hotel ${edicion.borrador.nombre || ""}`}>
                      Quitar hotel
                    </Button>
                  )
                ) : <span />}
                <span className="ml-auto flex gap-2">
                  <Button type="button" variant="outline" disabled={pending} onClick={cerrar}>Cancelar</Button>
                  <Button type="button" disabled={!puedeGuardar} onClick={guardarEdicion} style={{ backgroundColor: "var(--brand-primary)" }}>
                    {pending ? "Guardando…" : edicion.origen === "clon" ? "Crear copia" : "Guardar"}
                  </Button>
                </span>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
