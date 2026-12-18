"use client";

import { DateInput } from "@/components/ui/DateInput";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertTriangle } from "lucide-react";
import { ETIQUETA_FALTA_DESTINO, ETIQUETA_POR_CLASIFICAR, tieneDestinoFijo } from "@/lib/programas/destinoFijo";
import { CabeceraForm } from "../CabeceraForm";
import { ProgramaImagenes } from "./ProgramaImagenes";
import { HotelesVigenciaEditor } from "./HotelesVigenciaEditor";
import { estadoItinerario } from "@/lib/programas/estanciaHotel88";
import { ALCANCES_BLACKOUT, ETIQUETA_ALCANCE } from "@/lib/programas/blackouts409";
import { esModoHotel } from "@/lib/programas/estanciaHotel88";
import type { CatalogoHoteles88 } from "@/lib/programas/estanciaHotelDatos88";
import type { Database } from "@/types/database";
import {
  guardarCabecera,
  guardarCiudades,
  guardarDias,
  guardarMatriz,
  guardarInclusiones,
  guardarTours,
  guardarServiciosPrograma,
  guardarBlackouts,
  setPublicado,
  eliminarPrograma,
  importarDesdeTexto,
  guardarSalidas,
  type CabeceraInput,
  type CategoriaInput,
  type SalidaInput,
  type ReglaComisionableInput,
} from "../actions";
import { parsearPrograma } from "@/lib/programasImport";
import { pvpPrograma, type PvpOpciones } from "@/lib/programas";
import {
  calcularNetoPrograma,
  calcularPvpAcomodacionSalida,
  recalcularNetosPorTarifa,
  resolverValorReglaAcomodacion,
  validarReglaComisionable,
  validarTarifaModalidad,
  parseNumOrNull,
  esModalidadMkValida,
  type ModoBaseComisionable,
  type ModalidadMk,
} from "@/lib/calc/programaPrecio";
import { formatMoneda } from "@/lib/utils";
import { ComboCiudad } from "@/components/ComboCiudad";
import type { DestinoOpt } from "@/components/ComboDestino";
import { MAX_NOCHES_VIAJE } from "@/lib/reglas/duracionViaje";

type ProgramaRow = Database["public"]["Tables"]["programas"]["Row"];
type Ciudad = { id: number; nombre: string; codigo_iata: string | null; noches: number; alojamiento_previsto?: string | null };
type Dia = { dia: number; tipo_tramo?: "dia" | "traslado_previo" | "traslado_posterior"; titulo: string | null; desayuno: boolean; almuerzo: boolean; cena: boolean; descripcion: string | null };
type Categoria = { id: number; nombre: string | null; orden: number };
type HotelRow = { categoria_id: number; ciudad: string; hotel: string | null; orden: number };
type PrecioRow = { categoria_id: number; acomodacion: string; neto: number | null; bajo_solicitud: boolean; pvp_proveedor?: number | null };
type SalidaRow = {
  etiqueta: string | null; fecha_desde: string | null; fecha_hasta: string | null; noches: number | null; columna: string | null;
  neto_sencilla: number | null; neto_doble: number | null; neto_triple: number | null; neto_multiple: number | null; neto_nino: number | null; bajo_solicitud: boolean;
  // Tarifa ORIGINAL del proveedor por acomodación (migración 151) — dato de
  // origen del neto de arriba, se persiste aparte y nunca se reconstruye.
  tarifa_sencilla: number | null; tarifa_doble: number | null; tarifa_triple: number | null; tarifa_multiple: number | null;
  impuesto_sencilla: number | null; impuesto_doble: number | null; impuesto_triple: number | null; impuesto_multiple: number | null;
  // #461 (migración 364): precio de venta del proveedor por acomodación (solo con la modalidad «Precio de venta del proveedor»).
  pvp_proveedor_sencilla?: number | null; pvp_proveedor_doble?: number | null; pvp_proveedor_triple?: number | null; pvp_proveedor_multiple?: number | null; pvp_proveedor_nino?: number | null;
};
type Inclusion = { ciudad: string | null; tipo: string; texto: string };
type Tour = { ciudad: string | null; nombre: string; precio: number | null; min_pax: number; dias_operacion: string | null; descripcion: string | null };
type Blackout = { fecha_inicio: string | null; fecha_fin: string | null; motivo: string | null; ciudad: string | null; alcance?: string | null };

const ACOMS = ["sencilla", "doble", "triple", "cuadruple", "nino"];
const ACOM_LABEL: Record<string, string> = { sencilla: "Sencilla", doble: "Doble", triple: "Triple", cuadruple: "Cuádruple", nino: "Niño" };

const lbl = "mb-1 block text-xs font-medium text-gray-600";
const sel = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm";

const TABS = [
  { key: "general", label: "General" },
  { key: "importar", label: "Importar ✨" },
  { key: "ruta", label: "Ruta" },
  { key: "itinerario", label: "Itinerario" },
  { key: "matriz", label: "Hoteles y precios" },
  { key: "inclusiones", label: "Incluye / No incluye" },
  { key: "tours", label: "Tours opcionales" },
  { key: "servicios", label: "Servicios adicionales" },
  { key: "blackouts", label: "Blackouts" },
] as const;

export function ProgramaEditor(props: {
  programa: ProgramaRow;
  proveedores: { id: number; nombre: string }[];
  ciudades: Ciudad[];
  dias: Dia[];
  categorias: Categoria[];
  hoteles: HotelRow[];
  precios: PrecioRow[];
  salidas: SalidaRow[];
  inclusiones: Inclusion[];
  tours: Tour[];
  blackouts: Blackout[];
  /** #461: catálogo de servicios y configuración guardada del programa (servicios adicionales de otro proveedor). */
  serviciosCatalogo?: ServicioCatalogoEditor[];
  serviciosConfig?: ServicioConfigEditor[];
  /** #461: la lectura de la configuración/catálogo de servicios falló: la pestaña lo dice y NO permite guardar (nunca se guarda una lista vacía por un error de lectura). */
  serviciosError?: boolean;
  destinos?: DestinoOpt[];
  /** Lista fija "destino de programas" (migración 213). */
  destinosFijos?: { id: number; nombre: string; es_provisional?: boolean | null }[];
  /** Solo en programas por hotel y vigencia (#88). */
  catalogoHoteles?: CatalogoHoteles88;
}) {
  const { programa } = props;
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("general");
  const router = useRouter();
  const modoSalidaTabs = programa.modo_precio === "salida";
  const modoHotelTabs = esModoHotel(programa.modo_precio);
  const tabs = TABS.map((t) =>
    t.key === "matriz"
      ? { ...t, label: modoHotelTabs ? "Hoteles y vigencias" : modoSalidaTabs ? "Salidas y precios" : "Hoteles y precios" }
      : t
  );
  const [pubPending, startPub] = useTransition();
  const [errorPub, setErrorPub] = useState<string | null>(null);
  // PR #409: sin el itinerario 1..N completo no se publica (el servidor también lo exige; aquí se explica antes de pulsar).
  const itinerarioGuardado = estadoItinerario(props.dias, programa.dias);
  const publicacionBloqueada = !programa.publicado && !itinerarioGuardado.completo;

  // Regla comisionable de "Salidas y precios" (§ tarifa comisionable del proveedor):
  // vive aquí, no dentro de SalidasEditor, porque ese componente se desmonta al
  // cambiar de pestaña (o al guardar en otra pestaña) — si el toggle viviera ahí,
  // se perdía el check y había que volver a marcarlo cada vez que se volvía a
  // "Salidas y precios". Se inicializa desde `programas.regla_comisionable_*`
  // (migración 151): antes de esta migración nunca se guardaba, así que un
  // programa sin configurar cae en los mismos defaults de siempre.
  const [reglaOn, setReglaOnRaw] = useState(programa.regla_comisionable);
  const [cModo, setCModo] = useState<ModoBaseComisionable>(
    (programa.regla_comisionable_modo as ModoBaseComisionable) || "pct"
  );
  const [cValor, setCValor] = useState(
    programa.regla_comisionable_valor != null ? String(programa.regla_comisionable_valor) : "3"
  );
  const [cComision, setCComision] = useState(
    programa.regla_comisionable_pct_comision != null ? String(programa.regla_comisionable_pct_comision) : "10"
  );
  // Modalidad de MK (migración 161) — mismo criterio de "vive en ProgramaEditor,
  // no en SalidasEditor" que el resto de la regla, y mismo default de
  // seguridad que el CHECK de Postgres: si el valor guardado no es uno de los
  // 2 válidos (no debería pasar, pero nunca se confía ciegamente en lo que
  // vino de BD), cae en 'historica' — el comportamiento de SIEMPRE.
  const [modalidadMk, setModalidadMk] = useState<ModalidadMk>(
    esModalidadMkValida(programa.regla_comisionable_modalidad_mk) ? programa.regla_comisionable_modalidad_mk : "historica"
  );
  const [impuestoPorAcomodacion, setImpuestoPorAcomodacion] = useState(
    programa.regla_comisionable_impuesto_por_acomodacion === true
  );
  // #461 (migración 360) — modalidad de la matriz ('neto' default, histórica,
  // o 'pvp_proveedor'). Vive a nivel de programa, igual que `modo_precio`, y
  // SOLO tiene efecto cuando `modoSalidaTabs`/`modoHotelTabs` son false (la
  // pestaña "Hoteles y precios" es la única donde se edita). Se lifta aquí
  // por el MISMO motivo que `reglaOn`/`cModo`/`cValor`/`cComision`: reusa esos
  // mismos tres campos (modo/valor/%comisión) para la comisión del proveedor
  // en esta modalidad — un programa solo usa un `modo_precio` a la vez, así
  // que nunca hay conflicto entre lo que edita "Salidas y precios" y esto.
  const [modoMatriz, setModoMatriz] = useState<"neto" | "pvp_proveedor">(
    programa.modo_precio_matriz === "pvp_proveedor" ? "pvp_proveedor" : "neto"
  );

  // Al DESACTIVAR el check, se descarta cualquier borrador (válido o no) y se
  // vuelve a la última configuración YA GUARDADA en BD (`programa.regla_
  // comisionable_*`, mismos defaults que los `useState` de arriba). Sin esto,
  // un borrador inválido dejado a medio escribir (ej. comisión "150" con el
  // check todavía prendido) sobrevivía al desactivar — la Server Action no lo
  // rechaza por estar inactiva, pero el CHECK incondicional de `pct_comision`/
  // `valor` en BD sí, y como los controles quedan ocultos con el check apagado,
  // el usuario no tenía forma de corregirlo. Activar de nuevo el check sigue
  // funcionando igual: reabre con la última config guardada, no con "3"/"10".
  // Mismo criterio aplica a `modalidadMk` (§ requisito 7 — desactivar/reactivar
  // conserva la modalidad guardada, no un cambio a medio hacer).
  const setReglaOn = (v: boolean) => {
    if (!v) {
      setCModo((programa.regla_comisionable_modo as ModoBaseComisionable) || "pct");
      setCValor(programa.regla_comisionable_valor != null ? String(programa.regla_comisionable_valor) : "3");
      setCComision(programa.regla_comisionable_pct_comision != null ? String(programa.regla_comisionable_pct_comision) : "10");
      setModalidadMk(esModalidadMkValida(programa.regla_comisionable_modalidad_mk) ? programa.regla_comisionable_modalidad_mk : "historica");
      setImpuestoPorAcomodacion(programa.regla_comisionable_impuesto_por_acomodacion === true);
    }
    setReglaOnRaw(v);
  };

  const initialCab: Partial<CabeceraInput> = {
    nombre: programa.nombre,
    proveedorId: programa.proveedor_id,
    subtitulo: programa.subtitulo ?? "",
    dias: programa.dias,
    noches: programa.noches,
    moneda: programa.moneda,
    salidas: programa.salidas ?? "",
    vigenciaDesde: programa.vigencia_desde ?? "",
    vigenciaHasta: programa.vigencia_hasta ?? "",
    minPax: programa.min_pax,
    maxPax: programa.max_pax,
    pctMk: programa.pct_mk,
    pctFeeTarjeta: programa.pct_fee_tarjeta,
    pctParticipacionB2b: programa.pct_participacion_b2b ?? 0.5,
    ninoEdadMax: programa.nino_edad_max,
    ninoValorServicios: programa.nino_valor_servicios,
    edadNinoMin: programa.edad_nino_min,
    edadNinoMax: programa.edad_nino_max,
    edadInfanteMax: programa.edad_infante_max,
    textoCondiciones: programa.texto_condiciones ?? "",
    textoCancelacion: programa.texto_cancelacion ?? "",
    textoPagos: programa.texto_pagos ?? "",
    notas: programa.notas ?? "",
    highlights: (programa.highlights ?? []).join("\n"),
    desdePrecio: programa.desde_precio,
    tipoTransporte: (programa.tipo_transporte as "ninguno" | "aereo" | "terrestre" | undefined) ?? (programa.incluye_aereo ? "aereo" : "ninguno"),
    portadaUrl: programa.portada_url ?? "",
    asistenciaMedicaDia: programa.asistencia_medica_dia,
    modoPrecio: programa.modo_precio,
    videoUrl: programa.video_url ?? "",
    condicionPagoTipo: programa.condicion_pago_tipo ?? "normal",
    condicionPagoPctInicial: programa.condicion_pago_pct_inicial != null ? Math.round(Number(programa.condicion_pago_pct_inicial) * 100) : "",
    condicionPagoDiasSaldo: programa.condicion_pago_dias_saldo ?? "",
    restriccionComercial: programa.restriccion_comercial ?? "normal",
    destinoFijoId: programa.destino_fijo_id ?? null,
    proveedorAsistenciaId: programa.proveedor_asistencia_id ?? null,
  };

  return (
    <div className="mt-2">
      {(publicacionBloqueada || errorPub) && (
        <p id="motivo-publicacion" role="alert" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {errorPub ?? `No se puede publicar: ${itinerarioGuardado.mensaje}`}
        </p>
      )}
      {/* Cabecera */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">{programa.nombre}</h1>
          <p className="text-sm text-gray-500">
            {programa.subtitulo ?? "—"} · {programa.moneda}
            {programa.dias ? ` · ${programa.dias}d/${programa.noches ?? ""}n` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="rounded-full px-2 py-0.5 text-xs"
            style={
              programa.publicado
                ? { backgroundColor: "rgba(102,181,150,0.18)", color: "var(--brand-success)" }
                : { backgroundColor: "#f3f4f6", color: "#6b7280" }
            }
          >
            {programa.publicado ? "Publicado" : "Borrador"}
          </span>
          {tieneDestinoFijo({ destino_fijo_id: programa.destino_fijo_id }) &&
            props.destinosFijos?.find((d) => d.id === programa.destino_fijo_id)?.es_provisional === true && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800"
              title="Está en el destino provisional: se ve en el tarifario, pero falta asignarle su destino real en General."
            >
              {ETIQUETA_POR_CLASIFICAR}
            </span>
          )}
          {!tieneDestinoFijo({ destino_fijo_id: programa.destino_fijo_id }) && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800"
              title="Sin destino fijo el programa no aparece en el tarifario público, ni su ficha ni su PDF. Asígnalo en General."
            >
              <AlertTriangle size={12} aria-hidden="true" /> {ETIQUETA_FALTA_DESTINO}
            </span>
          )}
          <Button
            disabled={pubPending || publicacionBloqueada}
            aria-describedby={publicacionBloqueada ? "motivo-publicacion" : undefined}
            onClick={() => startPub(async () => {
              setErrorPub(null);
              const r = await setPublicado(programa.id, !programa.publicado);
              if (!r.ok) setErrorPub(r.error);
            })}
            style={{ backgroundColor: programa.publicado ? "#6b7280" : "var(--brand-success)" }}
          >
            {programa.publicado ? "Despublicar" : "Publicar"}
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="mb-5 flex flex-wrap gap-1 border-b border-gray-200">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className="rounded-t-lg px-3 py-2 text-sm"
            style={
              tab === t.key
                ? { color: "var(--brand-primary)", borderBottom: "2px solid var(--brand-primary)", fontWeight: 600 }
                : { color: "#6b7280" }
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "general" && (
        <>
          <ProgramaImagenes
            programaId={programa.id}
            valores={{
              portada_url: programa.portada_url ?? null,
              flyer_url: (programa as { flyer_url?: string | null }).flyer_url ?? null,
              historia_url: (programa as { historia_url?: string | null }).historia_url ?? null,
            }}
          />
          <CabeceraForm
            initial={initialCab}
            proveedores={props.proveedores}
            destinosFijos={props.destinosFijos ?? []}
            onSubmit={(input) => guardarCabecera(programa.id, input)}
            submitLabel="Guardar cabecera"
          />
        </>
      )}
      {tab === "importar" && <ImportarEditor programaId={programa.id} onDone={() => router.refresh()} />}
      {tab === "ruta" && <RutaEditor programaId={programa.id} ciudades={props.ciudades} destinos={props.destinos ?? []} />}
      {tab === "itinerario" && <ItinerarioEditor programaId={programa.id} dias={props.dias} totalDias={programa.dias} publicado={programa.publicado} />}
      {tab === "matriz" && modoHotelTabs && (
        <HotelesVigenciaEditor
          programaId={programa.id}
          programa={{
            moneda: programa.moneda,
            pct_mk: programa.pct_mk,
            pct_fee_tarjeta: programa.pct_fee_tarjeta,
            asistencia_medica_dia: programa.asistencia_medica_dia,
            dias: programa.dias,
            proveedor_id: programa.proveedor_id ?? null,
            modo_precio_matriz: programa.modo_precio_matriz ?? null,
          }}
          proveedores={props.proveedores}
          precio={{ modo: modoMatriz, setModo: setModoMatriz, reglaModo: cModo, setReglaModo: setCModo, valor: cValor, setValor: setCValor, pctComision: cComision, setPctComision: setCComision }}
          catalogo={props.catalogoHoteles ?? { hoteles: [], base: [], noches: [] }}
          dias={props.dias.map((d) => ({ dia: d.dia, tipo_tramo: d.tipo_tramo, titulo: d.titulo, desayuno: d.desayuno, almuerzo: d.almuerzo, cena: d.cena, descripcion: d.descripcion }))}
        />
      )}
      {tab === "matriz" && !modoHotelTabs &&
        (modoSalidaTabs ? (
          <SalidasEditor
            programaId={programa.id}
            salidas={props.salidas}
            moneda={programa.moneda}
            reglaOn={reglaOn} setReglaOn={setReglaOn}
            cModo={cModo} setCModo={setCModo}
            cValor={cValor} setCValor={setCValor}
            cComision={cComision} setCComision={setCComision}
            modalidadMk={modalidadMk} setModalidadMk={setModalidadMk}
            impuestoPorAcomodacion={impuestoPorAcomodacion} setImpuestoPorAcomodacion={setImpuestoPorAcomodacion}
            modoMatriz={modoMatriz} setModoMatriz={setModoMatriz}
            pvpOpt={{
              pctMk: programa.pct_mk,
              asistenciaDia: programa.asistencia_medica_dia,
              dias: programa.dias,
              pctFee: programa.pct_fee_tarjeta,
              moneda: programa.moneda,
            }}
          />
        ) : (
          <MatrizEditor
            programaId={programa.id}
            ciudades={props.ciudades}
            categorias={props.categorias}
            hoteles={props.hoteles}
            precios={props.precios}
            moneda={programa.moneda}
            pvpOpt={{
              pctMk: programa.pct_mk,
              asistenciaDia: programa.asistencia_medica_dia,
              dias: programa.dias,
              pctFee: programa.pct_fee_tarjeta,
              moneda: programa.moneda,
            }}
            modoMatriz={modoMatriz} setModoMatriz={setModoMatriz}
            cModo={cModo} setCModo={setCModo}
            cValor={cValor} setCValor={setCValor}
            cComision={cComision} setCComision={setCComision}
          />
        ))}
      {tab === "inclusiones" && <InclusionesEditor programaId={programa.id} ciudades={props.ciudades} inclusiones={props.inclusiones} />}
      {tab === "tours" && <ToursEditor programaId={programa.id} ciudades={props.ciudades} tours={props.tours} />}
      {tab === "servicios" && <ServiciosAdicionalesEditor programaId={programa.id} moneda={programa.moneda} catalogo={props.serviciosCatalogo ?? []} config={props.serviciosConfig ?? []} errorLectura={props.serviciosError === true} />}
      {tab === "blackouts" && <BlackoutsEditor programaId={programa.id} blackouts={props.blackouts} />}

      {/* Eliminar */}
      <div className="mt-10 border-t border-gray-100 pt-5">
        <button
          type="button"
          onClick={() => {
            if (confirm("¿Eliminar este programa y todo su contenido? Esta acción no se puede deshacer.")) {
              eliminarPrograma(programa.id).then((r) => {
                if (r.ok) router.push("/dashboard/producto/programas");
                else alert(r.error);
              });
            }
          }}
          className="text-sm font-medium text-red-500 hover:underline"
        >
          Eliminar programa
        </button>
      </div>
    </div>
  );
}

// ── Botón de guardado de sección ──────────────────────────────────────────────
function SaveBar({ onSave, disabled }: { onSave: () => Promise<{ ok: boolean; error?: string }>; disabled?: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  return (
    <div className="mt-4 flex items-center gap-3">
      <Button
        disabled={pending || disabled}
        onClick={() =>
          start(async () => {
            setError(null);
            setOk(false);
            const r = await onSave();
            if (r.ok) setOk(true);
            else setError(r.error ?? "Error al guardar");
          })
        }
        style={{ backgroundColor: "var(--brand-primary)" }}
      >
        {pending ? "Guardando…" : "Guardar"}
      </Button>
      {ok && <span className="text-sm text-green-600">Guardado ✓</span>}
      {error && <span className="text-sm text-red-600">{error}</span>}
    </div>
  );
}

function AddBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="text-sm font-medium text-[#1D7C9A] hover:underline">
      {children}
    </button>
  );
}

function DelBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="text-gray-400 hover:text-red-500" aria-label="Quitar">
      ✕
    </button>
  );
}

// ── Ruta (ciudades) ───────────────────────────────────────────────────────────
function RutaEditor({ programaId, ciudades, destinos }: { programaId: number; ciudades: Ciudad[]; destinos: DestinoOpt[] }) {
  const [rows, setRows] = useState(
    ciudades.map((c) => ({ nombre: c.nombre, codigoIata: c.codigo_iata ?? "", noches: c.noches as number | null, alojamientoPrevisto: c.alojamiento_previsto ?? "" }))
  );
  const upd = (i: number, k: string, v: unknown) => setRows((p) => p.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  // Al elegir un destino del catálogo, auto-rellena el IATA de esa fila (si el destino lo tiene).
  const setCiudad = (i: number, nombre: string) =>
    setRows((p) => p.map((r, j) => {
      if (j !== i) return r;
      const d = destinos.find((x) => x.nombre.toLowerCase() === nombre.toLowerCase());
      return { ...r, nombre, codigoIata: d?.codigo_iata ? d.codigo_iata : r.codigoIata };
    }));
  return (
    <div>
      <p className="mb-3 text-sm text-gray-500">Ciudades del circuito, en orden. Las noches suman el total del programa. El alojamiento previsto es un texto libre opcional (hotel, categoría o &ldquo;similar&rdquo;): se muestra al cliente como referencia, no se vincula al catálogo ni cambia precios.</p>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <span className="w-5 text-xs text-gray-400">{i + 1}</span>
            <div className="w-56"><ComboCiudad destinos={destinos} value={r.nombre} onChange={(v) => setCiudad(i, v)} modo="nombre" permitirLibre placeholder="Ciudad" /></div>
            <Input value={r.codigoIata} onChange={(e) => upd(i, "codigoIata", e.target.value)} placeholder="IATA" className="w-24" />
            <Input type="number" value={r.noches ?? ""} onChange={(e) => upd(i, "noches", e.target.value === "" ? null : Number(e.target.value))} placeholder="Noches" className="w-28" />
            <Input value={r.alojamientoPrevisto} onChange={(e) => upd(i, "alojamientoPrevisto", e.target.value)} maxLength={200} placeholder="Alojamiento previsto (opcional): hotel, categoría o similar" aria-label={`Alojamiento previsto de ${r.nombre || "la ciudad " + (i + 1)}`} className="w-80" />
            <DelBtn onClick={() => setRows((p) => p.filter((_, j) => j !== i))} />
          </div>
        ))}
      </div>
      <div className="mt-3">
        <AddBtn onClick={() => setRows((p) => [...p, { nombre: "", codigoIata: "", noches: null, alojamientoPrevisto: "" }])}>+ Agregar ciudad</AddBtn>
      </div>
      <SaveBar onSave={() => guardarCiudades(programaId, rows)} />
    </div>
  );
}

// ── Itinerario (días) ──────────────────────────────────────────────────────────
type DiaRow = { dia: number; tipo_tramo: "dia" | "traslado_previo" | "traslado_posterior"; titulo: string; desayuno: boolean; almuerzo: boolean; cena: boolean; descripcion: string };
const diaCompleto = (r: DiaRow) => r.titulo.trim() !== "" && r.descripcion.trim() !== "";
const resumenNota = (t: string) => { const x = t.replace(/\s+/g, " ").trim(); return x.length > 90 ? `${x.slice(0, 90)}…` : x; };

export function ItinerarioEditor({ programaId, dias, totalDias, publicado = false }: { programaId: number; dias: Dia[]; totalDias: number | null; publicado?: boolean }) {
  const inicial: DiaRow[] = dias.map((d) => ({ dia: d.dia, tipo_tramo: d.tipo_tramo ?? "dia", titulo: d.titulo ?? "", desayuno: d.desayuno, almuerzo: d.almuerzo, cena: d.cena, descripcion: d.descripcion ?? "" }));
  const [rows, setRows] = useState<DiaRow[]>(inicial);
  // Los días ya completados al cargar se ven en una sola fila; los nuevos o incompletos, abiertos. «Editar» reabre sin perder contenido.
  const [abiertos, setAbiertos] = useState<Set<number>>(() => new Set(inicial.map((r, i) => (diaCompleto(r) ? -1 : i)).filter((i) => i >= 0)));
  const abrir = (i: number) => setAbiertos((p) => new Set(p).add(i));
  const cerrar = (i: number) => setAbiertos((p) => { const n = new Set(p); n.delete(i); return n; });
  const upd = (i: number, k: string, v: unknown) => setRows((p) => p.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const quitar = (i: number) => {
    setRows((p) => p.filter((_, j) => j !== i));
    setAbiertos((p) => new Set([...p].filter((x) => x !== i).map((x) => (x > i ? x - 1 : x))));
  };
  const generar = () => {
    const n = totalDias ?? 0;
    if (!n) return;
    const previos = rows.filter((r) => r.tipo_tramo === "traslado_previo");
    const posteriores = rows.filter((r) => r.tipo_tramo === "traslado_posterior").map((r) => ({ ...r, dia: n + 1 }));
    setRows([...previos, ...Array.from({ length: n }, (_, i): DiaRow => ({ dia: i + 1, tipo_tramo: "dia", titulo: "", desayuno: false, almuerzo: false, cena: false, descripcion: "" })), ...posteriores]);
    setAbiertos(new Set(Array.from({ length: n }, (_, i) => previos.length + i)));
  };
  // PR #409: el itinerario debe traer los días 1..N, sin faltantes ni repetidos. Un borrador incompleto SÍ se puede guardar, pero no se calcula, publica ni reserva.
  const estadoIt = estadoItinerario(rows, totalDias);
  return (
    <div>
      {!estadoIt.completo && (
        <div role="status" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="itinerario-incompleto">
          <p className="font-medium">Itinerario incompleto</p>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {estadoIt.faltantes.length > 0 && <li>Faltan los días: {estadoIt.faltantes.join(", ")}.</li>}
            {estadoIt.repetidos.length > 0 && <li>Se repiten los días: {estadoIt.repetidos.join(", ")}.</li>}
            {estadoIt.fuera.length > 0 && <li>Hay días fuera de 1–{totalDias}: {estadoIt.fuera.join(", ")}.</li>}
            {estadoIt.mensaje?.includes("traslados deben") && <li>El traslado debe estar antes del día 1 o después del último día, una vez por extremo.</li>}
            {totalDias == null && <li>El programa no tiene configurados sus días (pestaña General).</li>}
          </ul>
          {publicado ? (
            <p className="mt-1 text-xs font-medium" data-testid="itinerario-publicado-bloqueado">
              Este programa está publicado: no puede quedar con el itinerario incompleto. Complétalo, o despublícalo primero para guardar un borrador incompleto.
            </p>
          ) : (
            <p className="mt-1 text-xs">Puedes guardar este borrador, pero el programa no se podrá calcular, publicar ni reservar hasta completarlo.</p>
          )}
        </div>
      )}
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm text-gray-500">Los traslados de salida o regreso se muestran aparte y no suman días turísticos ni noches de hotel.</p>
        {totalDias ? <AddBtn onClick={generar}>Generar {totalDias} días en blanco</AddBtn> : null}
      </div>
      <div className="space-y-2">
        {rows.map((r, i) =>
          abiertos.has(i) ? (
            <div key={i} className="rounded-lg border border-gray-200 bg-white p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <select aria-label="Tipo de tramo" value={r.tipo_tramo} onChange={(e) => {
                  const tipo = e.target.value as DiaRow["tipo_tramo"];
                  setRows((p) => p.map((fila, j) => j === i ? { ...fila, tipo_tramo: tipo, dia: tipo === "traslado_previo" ? 0 : tipo === "traslado_posterior" ? (totalDias ?? 0) + 1 : Math.max(1, fila.dia) } : fila));
                }} className={sel}>
                  <option value="dia">Día turístico</option>
                  <option value="traslado_previo">Traslado antes del día 1</option>
                  <option value="traslado_posterior">Traslado después del último día</option>
                </select>
                {r.tipo_tramo === "dia" && <Input type="number" min={1} value={r.dia} onChange={(e) => upd(i, "dia", Number(e.target.value))} aria-label="Número de día turístico" className="w-20" />}
                <Input value={r.titulo} onChange={(e) => upd(i, "titulo", e.target.value)} placeholder="Título (ej. RIO DE JANEIRO)" className="w-full sm:w-72" />
                <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={r.desayuno} onChange={(e) => upd(i, "desayuno", e.target.checked)} /> Des</label>
                <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={r.almuerzo} onChange={(e) => upd(i, "almuerzo", e.target.checked)} /> Alm</label>
                <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={r.cena} onChange={(e) => upd(i, "cena", e.target.checked)} /> Cena</label>
                <DelBtn onClick={() => quitar(i)} />
              </div>
              <textarea value={r.descripcion} onChange={(e) => upd(i, "descripcion", e.target.value)} rows={3} className={sel} placeholder="Descripción del día…" />
              <div className="mt-2 flex justify-end">
                <button type="button" disabled={!diaCompleto(r)} onClick={() => cerrar(i)} className="rounded-lg border border-gray-300 px-3 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:text-gray-300">
                  Listo
                </button>
              </div>
            </div>
          ) : (
            <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-gray-200 bg-white px-3 py-2" aria-label={r.tipo_tramo === "dia" ? `Día ${r.dia} completado` : "Traslado completado"}>
              <span className="min-w-16 shrink-0 text-xs font-medium text-gray-400">{r.tipo_tramo === "dia" ? `Día ${r.dia}` : r.tipo_tramo === "traslado_previo" ? "Traslado previo" : "Traslado posterior"}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-800">{r.titulo}</span>
              <span className="flex gap-1 text-[11px] text-gray-500" aria-label="Alimentación incluida">
                {[r.desayuno && "Des", r.almuerzo && "Alm", r.cena && "Cena"].filter(Boolean).map((c) => <span key={String(c)} className="rounded-full bg-gray-100 px-2 py-0.5">{c}</span>)}
                {!r.desayuno && !r.almuerzo && !r.cena && <span className="text-gray-300">sin comidas</span>}
              </span>
              <span className="basis-full truncate text-xs text-gray-500 sm:basis-auto sm:max-w-[40%]">{resumenNota(r.descripcion)}</span>
              <button type="button" onClick={() => abrir(i)} className="text-xs font-medium text-[#1D7C9A] hover:underline" aria-label={r.tipo_tramo === "dia" ? `Editar día ${r.dia}` : "Editar traslado"}>Editar</button>
            </div>
          ),
        )}
      </div>
      <div className="mt-3">
        <div className="flex flex-wrap gap-2">
          <AddBtn onClick={() => { const i = rows.filter((r) => r.tipo_tramo !== "traslado_posterior").length; setRows((p) => { const n = p.filter((r) => r.tipo_tramo === "dia").length + 1; return [...p.slice(0, i), { dia: n, tipo_tramo: "dia", titulo: "", desayuno: false, almuerzo: false, cena: false, descripcion: "" }, ...p.slice(i)]; }); setAbiertos((p) => new Set([...p].map((x) => x >= i ? x + 1 : x).concat(i))); }}>+ Agregar día</AddBtn>
          {!rows.some((r) => r.tipo_tramo === "traslado_previo") && <AddBtn onClick={() => { setRows((p) => [{ dia: 0, tipo_tramo: "traslado_previo", titulo: "", desayuno: false, almuerzo: false, cena: false, descripcion: "" }, ...p]); setAbiertos((p) => new Set([...p].map((i) => i + 1)).add(0)); }}>+ Traslado previo</AddBtn>}
          {!rows.some((r) => r.tipo_tramo === "traslado_posterior") && <AddBtn onClick={() => { setRows((p) => [...p, { dia: (totalDias ?? 0) + 1, tipo_tramo: "traslado_posterior", titulo: "", desayuno: false, almuerzo: false, cena: false, descripcion: "" }]); setAbiertos((p) => new Set(p).add(rows.length)); }}>+ Traslado posterior</AddBtn>}
        </div>
      </div>
      <SaveBar onSave={() => guardarDias(programaId, rows)} disabled={publicado && !estadoIt.completo} />
    </div>
  );
}

// ── Matriz: categorías × (hoteles por ciudad + precios) ────────────────────────
// #461 (migración 360): `precios[acom]` guarda SIEMPRE las dos celdas (`neto`
// y `pvp`) aunque solo una se edite según `modoMatriz` — así cambiar de
// modalidad y volver no pierde lo ya cargado en la otra.
type CatState = { nombre: string; hoteles: Record<string, string>; precios: Record<string, { neto: string; pvp: string; bs: boolean }> };

function MatrizEditor({
  programaId,
  ciudades,
  categorias,
  hoteles,
  precios,
  moneda,
  pvpOpt,
  modoMatriz,
  setModoMatriz,
  cModo,
  setCModo,
  cValor,
  setCValor,
  cComision,
  setCComision,
}: {
  programaId: number;
  ciudades: Ciudad[];
  categorias: Categoria[];
  hoteles: HotelRow[];
  precios: PrecioRow[];
  moneda: string;
  pvpOpt: PvpOpciones;
  modoMatriz: "neto" | "pvp_proveedor";
  setModoMatriz: (v: "neto" | "pvp_proveedor") => void;
  cModo: ModoBaseComisionable;
  setCModo: (v: ModoBaseComisionable) => void;
  cValor: string;
  setCValor: (v: string) => void;
  cComision: string;
  setCComision: (v: string) => void;
}) {
  const ciudadNames = ciudades.map((c) => c.nombre);
  const initialCats: CatState[] = categorias.map((cat) => {
    const hot: Record<string, string> = {};
    for (const h of hoteles.filter((x) => x.categoria_id === cat.id)) hot[h.ciudad] = h.hotel ?? "";
    const pre: Record<string, { neto: string; pvp: string; bs: boolean }> = {};
    for (const p of precios.filter((x) => x.categoria_id === cat.id))
      pre[p.acomodacion] = { neto: p.neto != null ? String(p.neto) : "", pvp: p.pvp_proveedor != null ? String(p.pvp_proveedor) : "", bs: p.bajo_solicitud };
    return { nombre: cat.nombre ?? "", hoteles: hot, precios: pre };
  });
  const [cats, setCats] = useState<CatState[]>(initialCats);

  const updCat = (i: number, patch: Partial<CatState>) => setCats((p) => p.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const updHotel = (i: number, ciudad: string, v: string) => updCat(i, { hoteles: { ...cats[i].hoteles, [ciudad]: v } });
  const updPrecio = (i: number, acom: string, field: "neto" | "pvp" | "bs", v: string | boolean) =>
    updCat(i, { precios: { ...cats[i].precios, [acom]: { ...(cats[i].precios[acom] ?? { neto: "", pvp: "", bs: false }), [field]: v } } });

  const addCat = () => setCats((p) => [...p, { nombre: "", hoteles: {}, precios: {} }]);

  const payload: CategoriaInput[] = cats.map((c) => ({
    nombre: c.nombre,
    hoteles: ciudadNames.map((ciudad) => ({ ciudad, hotel: c.hoteles[ciudad] ?? "" })),
    precios: ACOMS.map((acom) => ({
      acomodacion: acom,
      neto: c.precios[acom]?.neto ? Number(c.precios[acom].neto) : null,
      pvpProveedor: c.precios[acom]?.pvp ? Number(c.precios[acom].pvp) : null,
      bajoSolicitud: !!c.precios[acom]?.bs,
    })),
  }));

  // Regla comisionable (misma de "Salidas y precios", § comentario de #461 en
  // ProgramaEditor): válida solo si modo/valor están completos; sin % de
  // comisión configurado (`cComision` vacío) sigue siendo una configuración
  // válida — es la "excepción de matriz" (355): se monta como neto completo,
  // con aviso interno, nunca bloquea.
  const reglaMatriz = (() => {
    const valorNum = parseNumOrNull(cValor);
    if (cModo !== "ninguno" && valorNum == null) return null;
    const pctNum = parseNumOrNull(cComision);
    return { modo: cModo, valor: valorNum ?? 0, pctComision: pctNum };
  })();
  const previsualizarPvpProveedor = (tarifaStr: string) => {
    const tarifa = Number(tarifaStr);
    if (!(tarifa > 0) || !reglaMatriz) return null;
    const calc = calcularNetoPrograma({ modo: reglaMatriz.modo, valor: reglaMatriz.valor, pctComision: reglaMatriz.pctComision ?? 0, tarifa });
    return { ...calc, configurado: reglaMatriz.pctComision != null };
  };

  const regla = "mb-5 rounded-xl border border-gray-200 bg-gray-50 p-3";

  const guardar = () => guardarMatriz(programaId, payload, modoMatriz, { modo: cModo, valor: parseNumOrNull(cValor), pctComision: parseNumOrNull(cComision) });

  if (!ciudadNames.length) {
    return <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Define primero la <b>Ruta</b> (ciudades). Las columnas de hoteles salen de ahí.</p>;
  }

  return (
    <div>
      <div className="mb-4">
        <div className={lbl}>Modalidad de matriz</div>
        <select value={modoMatriz} onChange={(e) => setModoMatriz(e.target.value as "neto" | "pvp_proveedor")} className={sel + " w-64"}>
          <option value="neto">Neto del proveedor</option>
          <option value="pvp_proveedor">Precio de venta del proveedor</option>
        </select>
      </div>

      {modoMatriz === "neto" ? (
        <>
          <p className="mb-1 text-sm text-gray-500">
            Cada categoría define qué hotel se usa en cada ciudad y su precio <b>neto</b> por acomodación (en {moneda}).
          </p>
          <p className="mb-3 text-xs text-gray-400">
            Precio de venta (PVP) = (neto
            {pvpOpt.asistenciaDia ? ` + asistencia ${formatMoneda(pvpOpt.asistenciaDia, moneda)}/día × ${pvpOpt.dias ?? 0} días` : ""}
            ) + markup {Math.round((pvpOpt.pctMk ?? 0) * 100)}%
            {pvpOpt.pctFee ? ` + fee bancario ${Math.round((pvpOpt.pctFee ?? 0) * 100)}%` : ""}. La asistencia es un costo más: entra
            antes del markup, así que también deja margen. Ajusta esos valores en la pestaña General.
          </p>
        </>
      ) : (
        <>
          <p className="mb-1 text-sm text-gray-500">
            Cada categoría define qué hotel se usa en cada ciudad y el <b>precio de venta (PVP)</b> por acomodación (en {moneda}) que carga el
            proveedor — se publica tal cual en la ficha pública, el portal y la cotización: <b>no se le suma markup</b>: al cliente se le cobra con el fee bancario del programa como margen (precio / (1 − fee)) y la asistencia por día de General se suma aparte, con MK y fee.
          </p>
          <div className={regla}>
            <div className={lbl}>Comisión del proveedor (lo que D&apos;spacios se queda de ese PVP)</div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <div className="mb-1 text-xs text-gray-500">Base comisionable</div>
                <select value={cModo} onChange={(e) => setCModo(e.target.value as ModoBaseComisionable)} className={sel + " w-48"}>
                  <option value="ninguno">Tarifa completa</option>
                  <option value="pct">Tarifa − % </option>
                  <option value="impuesto">Tarifa − impuesto</option>
                </select>
              </div>
              {cModo !== "ninguno" && (
                <div>
                  <div className="mb-1 text-xs text-gray-500">{cModo === "pct" ? "% a restar" : `Impuesto (${moneda})`}</div>
                  <Input type="number" value={cValor} onChange={(e) => setCValor(e.target.value)} className="w-28" />
                </div>
              )}
              <div>
                <div className="mb-1 text-xs text-gray-500">% de comisión sobre esa base</div>
                <Input type="number" value={cComision} onChange={(e) => setCComision(e.target.value)} placeholder="sin configurar" className="w-32" />
              </div>
            </div>
            {!reglaMatriz || reglaMatriz.pctComision == null ? (
              <p className="mt-2 text-xs text-amber-700">
                Sin % de comisión: cada celda se monta como neto completo (comisión $0) hasta que lo configures — el personal interno verá un aviso al reservar.
              </p>
            ) : (
              <p className="mt-2 text-xs text-gray-400">
                Por cada PVP cargado: comisión = base comisionable × {reglaMatriz.pctComision}%. Lo que queda (PVP − comisión) es el neto a pagar al proveedor (la cuenta por pagar).
              </p>
            )}
          </div>
        </>
      )}

      <div className="space-y-6">
        {cats.map((c, i) => (
          <div key={i} className="rounded-xl border border-gray-200 bg-white p-4">
            <div className="mb-3 flex items-center gap-2">
              <Input value={c.nombre} onChange={(e) => updCat(i, { nombre: e.target.value })} placeholder={`Categoría ${i + 1} (opcional)`} className="w-64" />
              <DelBtn onClick={() => setCats((p) => p.filter((_, j) => j !== i))} />
            </div>

            <div className="mb-3">
              <div className={lbl}>Hotel por ciudad</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ciudadNames.map((ciudad) => (
                  <div key={ciudad} className="flex items-center gap-2">
                    <span className="w-32 shrink-0 text-xs text-gray-500">{ciudad}</span>
                    <Input value={c.hoteles[ciudad] ?? ""} onChange={(e) => updHotel(i, ciudad, e.target.value)} placeholder="Hotel" className="flex-1" />
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className={lbl}>{modoMatriz === "neto" ? `Precio neto por acomodación (${moneda})` : `Precio de venta (PVP) por acomodación (${moneda})`}</div>
              {modoMatriz === "pvp_proveedor" && (Number(pvpOpt.asistenciaDia) || 0) > 0 && (
                <p className="mb-2 text-xs text-gray-500" data-testid="nota-asistencia-matriz">
                  El precio de venta del proveedor <b>no lleva</b> la asistencia por día de General; esta se suma a la tarifa pública: {formatMoneda(Number(pvpOpt.asistenciaDia), moneda)} por persona y día × {pvpOpt.dias ?? "?"} día(s) = costo de {formatMoneda((Number(pvpOpt.asistenciaDia) || 0) * (Number(pvpOpt.dias) || 0), moneda)} por persona que paga, con el MK y el fee del programa, una sola vez: {formatMoneda(pvpPrograma((Number(pvpOpt.asistenciaDia) || 0) * (Number(pvpOpt.dias) || 0), { ...pvpOpt, asistenciaDia: 0, dias: 0 }), moneda)} por persona en la tarifa pública y en la reserva (donde se detalla como una línea). Si en la pestaña Servicios hay una asistencia incluida en el precio base u obligatoria, la tarifa pública usa esa configuración en lugar de la asistencia por día (la ficha pública, el listado y el PDF la resuelven en el servidor).
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                {ACOMS.map((acom) => {
                  const previa = modoMatriz === "pvp_proveedor" ? previsualizarPvpProveedor(c.precios[acom]?.pvp ?? "") : null;
                  return (
                    <div key={acom} className="w-36">
                      <div className="mb-1 text-xs text-gray-500">{ACOM_LABEL[acom]}</div>
                      <Input
                        type="number"
                        value={modoMatriz === "neto" ? c.precios[acom]?.neto ?? "" : c.precios[acom]?.pvp ?? ""}
                        onChange={(e) => updPrecio(i, acom, modoMatriz === "neto" ? "neto" : "pvp", e.target.value)}
                        placeholder="0"
                        disabled={!!c.precios[acom]?.bs}
                      />
                      {modoMatriz === "neto" && !c.precios[acom]?.bs && Number(c.precios[acom]?.neto) > 0 && (
                        <div className="mt-1 text-xs font-medium" style={{ color: "var(--brand-primary)" }}>
                          PVP {formatMoneda(pvpPrograma(Number(c.precios[acom].neto), pvpOpt), moneda)}
                        </div>
                      )}
                      {modoMatriz === "pvp_proveedor" && !c.precios[acom]?.bs && previa && (
                        <div className="mt-1 text-xs" style={{ color: "var(--brand-primary)" }}>
                          <div>PVP al cliente (con fee, sin asistencia) {formatMoneda(pvpPrograma(Number(c.precios[acom].pvp), { ...pvpOpt, pctMk: 0, asistenciaDia: 0, dias: 0 }), moneda)}</div>
                          {(Number(pvpOpt.asistenciaDia) || 0) > 0 && <div data-testid="pvp-publico-matriz">Tarifa pública (con asistencia por día) {formatMoneda(pvpPrograma(Number(c.precios[acom].pvp), { ...pvpOpt, pctMk: 0, asistenciaDia: 0, dias: 0 }) + pvpPrograma((Number(pvpOpt.asistenciaDia) || 0) * (Number(pvpOpt.dias) || 0), { ...pvpOpt, asistenciaDia: 0, dias: 0 }), moneda)}</div>}
                          <div>Comisión {formatMoneda(previa.comision, moneda)}</div>
                          <div>CxP (neto a pagar) {formatMoneda(previa.neto, moneda)}</div>
                          {!previa.configurado && <div className="text-amber-700">sin % configurado</div>}
                        </div>
                      )}
                      <label className="mt-1 flex items-center gap-1 text-xs text-gray-500">
                        <input type="checkbox" checked={!!c.precios[acom]?.bs} onChange={(e) => updPrecio(i, acom, "bs", e.target.checked)} /> bajo solicitud
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3">
        <AddBtn onClick={addCat}>+ Agregar categoría</AddBtn>
      </div>
      <SaveBar onSave={guardar} />
    </div>
  );
}

// ── Salidas y precios (modo por fecha) ─────────────────────────────────────────
type SalidaState = {
  etiqueta: string; fechaDesde: string; fechaHasta: string; noches: string; columna: string;
  netoSencilla: string; netoDoble: string; netoTriple: string; netoMultiple: string; netoNino: string; bs: boolean;
  // Tarifa del proveedor por acomodación (§ "tarifa comisionable", migración
  // 151) — produce el neto de arriba y se persiste aparte, separada de él.
  tarifaSencilla: string; tarifaDoble: string; tarifaTriple: string; tarifaMultiple: string;
  impuestoSencilla: string; impuestoDoble: string; impuestoTriple: string; impuestoMultiple: string;
  // #461 (364): precio de venta del proveedor (modalidad «Precio de venta del proveedor»).
  pvpSencilla: string; pvpDoble: string; pvpTriple: string; pvpMultiple: string; pvpNino: string;
};

function SalidasEditor({
  programaId,
  salidas,
  moneda,
  pvpOpt,
  reglaOn, setReglaOn,
  cModo, setCModo,
  cValor, setCValor,
  cComision, setCComision,
  modalidadMk, setModalidadMk,
  impuestoPorAcomodacion, setImpuestoPorAcomodacion,
  modoMatriz, setModoMatriz,
}: {
  programaId: number;
  salidas: SalidaRow[];
  moneda: string;
  pvpOpt: PvpOpciones;
  // Regla comisionable: se recibe desde ProgramaEditor (ver comentario ahí) para
  // que el check sobreviva a cambios de pestaña/guardados en otras secciones.
  reglaOn: boolean; setReglaOn: (v: boolean) => void;
  cModo: ModoBaseComisionable; setCModo: (v: ModoBaseComisionable) => void;
  cValor: string; setCValor: (v: string) => void;
  cComision: string; setCComision: (v: string) => void;
  modalidadMk: ModalidadMk; setModalidadMk: (v: ModalidadMk) => void;
  impuestoPorAcomodacion: boolean; setImpuestoPorAcomodacion: (v: boolean) => void;
  // #461 (364): modalidad de precio del proveedor del programa ('neto' histórica | 'pvp_proveedor'); la misma que usa la matriz.
  modoMatriz: "neto" | "pvp_proveedor"; setModoMatriz: (v: "neto" | "pvp_proveedor") => void;
}) {
  const toState = (s: SalidaRow): SalidaState => ({
    etiqueta: s.etiqueta ?? "",
    fechaDesde: s.fecha_desde ?? "",
    fechaHasta: s.fecha_hasta ?? "",
    noches: s.noches != null ? String(s.noches) : "",
    columna: s.columna ?? "",
    netoSencilla: s.neto_sencilla != null ? String(s.neto_sencilla) : "",
    netoDoble: s.neto_doble != null ? String(s.neto_doble) : "",
    netoTriple: s.neto_triple != null ? String(s.neto_triple) : "",
    netoMultiple: s.neto_multiple != null ? String(s.neto_multiple) : "",
    netoNino: s.neto_nino != null ? String(s.neto_nino) : "",
    bs: s.bajo_solicitud,
    // Tarifa original del proveedor (migración 151) — se restaura tal cual
    // quedó guardada, sin importar si la regla está prendida o apagada.
    tarifaSencilla: s.tarifa_sencilla != null ? String(s.tarifa_sencilla) : "",
    tarifaDoble: s.tarifa_doble != null ? String(s.tarifa_doble) : "",
    tarifaTriple: s.tarifa_triple != null ? String(s.tarifa_triple) : "",
    tarifaMultiple: s.tarifa_multiple != null ? String(s.tarifa_multiple) : "",
    impuestoSencilla: s.impuesto_sencilla != null ? String(s.impuesto_sencilla) : "",
    impuestoDoble: s.impuesto_doble != null ? String(s.impuesto_doble) : "",
    impuestoTriple: s.impuesto_triple != null ? String(s.impuesto_triple) : "",
    impuestoMultiple: s.impuesto_multiple != null ? String(s.impuesto_multiple) : "",
    pvpSencilla: s.pvp_proveedor_sencilla != null ? String(s.pvp_proveedor_sencilla) : "",
    pvpDoble: s.pvp_proveedor_doble != null ? String(s.pvp_proveedor_doble) : "",
    pvpTriple: s.pvp_proveedor_triple != null ? String(s.pvp_proveedor_triple) : "",
    pvpMultiple: s.pvp_proveedor_multiple != null ? String(s.pvp_proveedor_multiple) : "",
    pvpNino: s.pvp_proveedor_nino != null ? String(s.pvp_proveedor_nino) : "",
  });
  const [rows, setRows] = useState<SalidaState[]>(salidas.map(toState));
  const upd = (i: number, k: keyof SalidaState, v: unknown) => setRows((p) => p.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const dup = (i: number) => setRows((p) => [...p.slice(0, i + 1), { ...p[i] }, ...p.slice(i + 1)]);
  const nOrNull = (v: string) => (v === "" ? null : Number(v));

  // Regla comisionable: convierte, POR ACOMODACIÓN, la TARIFA del proveedor en
  // el NETO a montar. `reglaOn`/`cModo`/`cValor`/`cComision` llegan por props
  // (ver ProgramaEditor) para que el check no se pierda al cambiar de pestaña.
  //
  // La regla ACTUAL (closure sobre cModo/cValor/cComision, válida en render —
  // no sirve dentro de un onChange, donde setCValor/setCComision todavía no
  // se reflejó: para eso están los parámetros explícitos de `intentarRecalcular`).
  // Si valor/% comisión están vacíos o fuera de rango, devuelve `null`: antes
  // `Number(cValor) || 0` convertía un campo vacío en CERO y recalculaba con
  // eso en silencio — el neto en pantalla quedaba mal aunque nunca se hubiera
  // guardado nada inválido (el payload sí mandaba `null`, así que lo mostrado
  // y lo guardado divergían).
  const reglaActualValida = (): { modo: ModoBaseComisionable; valor: number; pctComision: number } | null => {
    const valorNum = parseNumOrNull(cValor);
    const pctNum = parseNumOrNull(cComision);
    if (!validarReglaComisionable({ activa: true, modo: cModo, valor: valorNum, pctComision: pctNum, modalidadMk }).ok) return null;
    return { modo: cModo, valor: valorNum ?? 0, pctComision: pctNum ?? 0 };
  };

  const reglaParaAcomodacion = (impuestoStr: string) => {
    const regla = reglaActualValida();
    if (!regla) return null;
    const impuesto = parseNumOrNull(impuestoStr);
    if (cModo === "impuesto" && impuestoPorAcomodacion && impuesto == null) return null;
    const valor = resolverValorReglaAcomodacion({
      modo: regla.modo,
      valorGeneral: regla.valor,
      impuestoPorAcomodacion,
      impuestoAcomodacion: impuesto,
    });
    if (valor == null) return null;
    return {
      ...regla,
      valor,
    };
  };
  const desgloseTarifa = (tarifaStr: string, impuestoStr = "") => {
    const tarifa = Number(tarifaStr);
    if (tarifaStr === "" || !Number.isFinite(tarifa) || tarifa <= 0) return null;
    const regla = reglaParaAcomodacion(impuestoStr);
    if (!regla) return null;
    return calcularNetoPrograma({ tarifa, ...regla });
  };
  // Escribe SOLO el neto de esa acomodación puntual (nunca cruza sencilla/doble/triple/múltiple).
  // Si la regla está incompleta/inválida, `desgloseTarifa` devuelve null y el
  // neto queda en blanco — nunca en un número calculado con 0.
  const aplicarTarifaAcom = (i: number, tarifaKey: keyof SalidaState, netoKey: keyof SalidaState, impuestoKey: keyof SalidaState, tarifaStr: string) => {
    const d = desgloseTarifa(tarifaStr, rows[i][impuestoKey] as string);
    setRows((p) => p.map((r, j) => (j === i ? { ...r, [tarifaKey]: tarifaStr, [netoKey]: d ? String(d.neto) : "" } : r)));
  };
  const aplicarImpuestoAcom = (i: number, impuestoKey: keyof SalidaState, tarifaKey: keyof SalidaState, netoKey: keyof SalidaState, impuestoStr: string) => {
    const d = desgloseTarifa(rows[i][tarifaKey] as string, impuestoStr);
    setRows((p) => p.map((r, j) => (j === i ? { ...r, [impuestoKey]: impuestoStr, [netoKey]: d ? String(d.neto) : "" } : r)));
  };

  // Si cambia la REGLA (modo/valor/% comisión) en vez de una tarifa puntual,
  // recalcula el neto de TODAS las acomodaciones que ya tengan una tarifa del
  // proveedor cargada — si no, quedarían mostrando/guardando un neto sacado
  // con la regla vieja. Por acomodación, nunca cruza sencilla/doble/triple/
  // múltiple entre sí (`recalcularNetosPorTarifa`, lib/calc/programaPrecio.ts).
  // Se dispara desde los propios `onChange` de modo/valor/% comisión (más
  // abajo), no desde un efecto: los tres controles solo se muestran con la
  // regla prendida, así que no hace falta guardar aparte "por qué cambié".
  const aplicarReglaATodasLasFilas = (regla: { modo: ModoBaseComisionable; valor: number; pctComision: number }) => {
    setRows((prev) =>
      prev.map((r) => {
        const netos = recalcularNetosPorTarifa(
          {
            sencilla: r.tarifaSencilla === "" ? null : Number(r.tarifaSencilla),
            doble: r.tarifaDoble === "" ? null : Number(r.tarifaDoble),
            triple: r.tarifaTriple === "" ? null : Number(r.tarifaTriple),
            multiple: r.tarifaMultiple === "" ? null : Number(r.tarifaMultiple),
          },
          regla,
          {
            impuestoPorAcomodacion,
            impuestos: {
              sencilla: parseNumOrNull(r.impuestoSencilla),
              doble: parseNumOrNull(r.impuestoDoble),
              triple: parseNumOrNull(r.impuestoTriple),
              multiple: parseNumOrNull(r.impuestoMultiple),
            },
          }
        );
        return {
          ...r,
          netoSencilla: netos.sencilla != null ? String(netos.sencilla) : r.netoSencilla,
          netoDoble: netos.doble != null ? String(netos.doble) : r.netoDoble,
          netoTriple: netos.triple != null ? String(netos.triple) : r.netoTriple,
          netoMultiple: netos.multiple != null ? String(netos.multiple) : r.netoMultiple,
        };
      })
    );
  };
  // Recibe el modo/valor/% comisión EXPLÍCITOS (no de `cModo`/`cValor`/
  // `cComision` del closure): dentro de un `onChange`, `setCValor`/etc. todavía
  // no se reflejó en el próximo render, así que leer el estado da el valor
  // VIEJO. Si la combinación no es válida, no recalcula nada — deja los netos
  // como estaban en vez de escribir un número sacado con un 0 inventado.
  const intentarRecalcular = (modo: ModoBaseComisionable, valorStr: string, pctStr: string) => {
    const valorNum = parseNumOrNull(valorStr);
    const pctNum = parseNumOrNull(pctStr);
    if (!validarReglaComisionable({ activa: true, modo, valor: valorNum, pctComision: pctNum, modalidadMk }).ok) return;
    aplicarReglaATodasLasFilas({ modo, valor: valorNum ?? 0, pctComision: pctNum ?? 0 });
  };
  const onCModoChange = (v: ModoBaseComisionable) => {
    setCModo(v);
    if (v !== "impuesto") setImpuestoPorAcomodacion(false);
    intentarRecalcular(v, cValor, cComision);
  };
  const onCValorChange = (v: string) => {
    setCValor(v);
    intentarRecalcular(cModo, v, cComision);
  };
  const onCComisionChange = (v: string) => {
    setCComision(v);
    intentarRecalcular(cModo, cValor, v);
  };
  const onImpuestoPorAcomodacionChange = (activo: boolean) => {
    setImpuestoPorAcomodacion(activo);
    if (!activo) {
      intentarRecalcular(cModo, cValor, cComision);
      return;
    }
    setRows((prev) => prev.map((r) => {
      const impuestoGeneral = parseNumOrNull(cValor);
      const impuestos = {
        sencilla: parseNumOrNull(r.impuestoSencilla) ?? impuestoGeneral,
        doble: parseNumOrNull(r.impuestoDoble) ?? impuestoGeneral,
        triple: parseNumOrNull(r.impuestoTriple) ?? impuestoGeneral,
        multiple: parseNumOrNull(r.impuestoMultiple) ?? impuestoGeneral,
      };
      const regla = reglaActualValida();
      if (!regla) return r;
      const netos = recalcularNetosPorTarifa(
        {
          sencilla: parseNumOrNull(r.tarifaSencilla),
          doble: parseNumOrNull(r.tarifaDoble),
          triple: parseNumOrNull(r.tarifaTriple),
          multiple: parseNumOrNull(r.tarifaMultiple),
        },
        regla,
        { impuestoPorAcomodacion: true, impuestos }
      );
      return {
        ...r,
        impuestoSencilla: impuestos.sencilla != null ? String(impuestos.sencilla) : "",
        impuestoDoble: impuestos.doble != null ? String(impuestos.doble) : "",
        impuestoTriple: impuestos.triple != null ? String(impuestos.triple) : "",
        impuestoMultiple: impuestos.multiple != null ? String(impuestos.multiple) : "",
        netoSencilla: netos.sencilla != null ? String(netos.sencilla) : r.netoSencilla,
        netoDoble: netos.doble != null ? String(netos.doble) : r.netoDoble,
        netoTriple: netos.triple != null ? String(netos.triple) : r.netoTriple,
        netoMultiple: netos.multiple != null ? String(netos.multiple) : r.netoMultiple,
      };
    }));
  };

  // PVP en vivo: usa las noches de la salida para la asistencia médica.
  //
  // Modalidad 'base_neta_impuestos_al_final' (migración 161): el neto guardado
  // en pantalla (`r[k]`) SIGUE siendo el histórico (tarifa − comisión, calculado
  // por `desgloseTarifa`/`aplicarTarifaAcom` de arriba — eso no cambia, es el
  // "costo real" y se guarda igual sin importar la modalidad de MK). Lo que
  // cambia es CÓMO se reparte ese costo entre "se marca con MK" y "se suma
  // después" — decidido por `calcularPvpAcomodacionSalida` (lib/calc/
  // programaPrecio.ts), la MISMA función pura que usan `getProgramasResumen`
  // y `getProgramaDetalle`/`pvpDeSalida` (revisión PR #277, ronda 2 — antes
  // esta decisión estaba reescrita a mano en los 3 lugares). `tarifaKey` es
  // null para Niño (no tiene concepto de tarifa comisionable) → la función
  // compartida siempre usa el camino histórico para esa acomodación.
  //
  // `reglaActiva` que se le pasa NO es `reglaOn` a secas: solo cuenta como
  // "activa" si además la regla actual (modo/valor/%comisión) es VÁLIDA
  // (`reglaActualValida()`) — mientras el usuario escribe un valor a medio
  // corregir, se muestra el último PVP histórico en vez de calcular con
  // datos incompletos (mismo comportamiento de siempre, ahora expresado como
  // el flag `reglaActiva` que entiende la función compartida).
  const pvpDe = (r: SalidaState, neto: string, tarifaKey: (keyof SalidaState) | null, impuestoKey: (keyof SalidaState) | null) => {
    if (r.bs) return null;
    const dias = r.noches !== "" ? Number(r.noches) : pvpOpt.dias;
    const regla = reglaOn ? reglaParaAcomodacion(impuestoKey ? (r[impuestoKey] as string) : "") : null;
    return calcularPvpAcomodacionSalida({
      neto: neto === "" ? null : Number(neto),
      tarifa: tarifaKey ? (r[tarifaKey] === "" ? null : Number(r[tarifaKey] as string)) : null,
      reglaActiva: regla != null,
      reglaModo: regla?.modo ?? "pct",
      reglaValor: regla?.valor ?? 0,
      reglaPctComision: regla?.pctComision ?? 0,
      modalidadMk,
      opt: { ...pvpOpt, dias },
    });
  };

  const payload: SalidaInput[] = rows.map((r) => ({
    etiqueta: r.etiqueta,
    fechaDesde: r.fechaDesde,
    fechaHasta: r.fechaHasta,
    noches: nOrNull(r.noches),
    columna: r.columna,
    netoSencilla: nOrNull(r.netoSencilla),
    netoDoble: nOrNull(r.netoDoble),
    netoTriple: nOrNull(r.netoTriple),
    netoMultiple: nOrNull(r.netoMultiple),
    netoNino: nOrNull(r.netoNino),
    bajoSolicitud: r.bs,
    tarifaSencilla: nOrNull(r.tarifaSencilla),
    tarifaDoble: nOrNull(r.tarifaDoble),
    tarifaTriple: nOrNull(r.tarifaTriple),
    tarifaMultiple: nOrNull(r.tarifaMultiple),
    impuestoSencilla: nOrNull(r.impuestoSencilla),
    impuestoDoble: nOrNull(r.impuestoDoble),
    impuestoTriple: nOrNull(r.impuestoTriple),
    impuestoMultiple: nOrNull(r.impuestoMultiple),
    pvpProveedorSencilla: nOrNull(r.pvpSencilla),
    pvpProveedorDoble: nOrNull(r.pvpDoble),
    pvpProveedorTriple: nOrNull(r.pvpTriple),
    pvpProveedorMultiple: nOrNull(r.pvpMultiple),
    pvpProveedorNino: nOrNull(r.pvpNino),
  }));

  // Se guarda SIEMPRE con la configuración actual, esté prendida o no: apagar
  // el check no debe borrar modo/valor/% comisión — al volver a marcarlo debe
  // verse exactamente lo que había (§ punto 6/7 del pedido original).
  // `parseNumOrNull` (no `Number(x) || 0`): un campo vacío o con texto no
  // numérico manda `null`, nunca `0` — mismo criterio que usa la validación.
  const esPvp = modoMatriz === "pvp_proveedor";
  const reglaPayload: ReglaComisionableInput = {
    // #461 (364): con «Precio de venta del proveedor» la casilla histórica no aplica (excluyentes): se guarda apagada.
    activa: esPvp ? false : reglaOn,
    modo: cModo,
    valor: parseNumOrNull(cValor),
    pctComision: parseNumOrNull(cComision),
    modalidadMk,
    impuestoPorAcomodacion: !esPvp && cModo === "impuesto" && impuestoPorAcomodacion,
    modoPrecioProveedor: modoMatriz,
  };
  // #461: en «Precio de venta del proveedor» el % de comisión es OBLIGATORIO (0 explícito) y el monto no comisionable debe ser válido: se corta ANTES de guardar.
  const pvpInvalidoError = esPvp
    ? (() => {
        const pct = parseNumOrNull(cComision), valor = parseNumOrNull(cValor);
        if (pct == null || pct < 0 || pct > 100) return "Indica el % de comisión del proveedor (0 si no paga comisión), entre 0 y 100.";
        if (cModo === "pct" && (valor == null || valor < 0 || valor > 100)) return "El % a restar debe estar entre 0 y 100.";
        if (cModo === "impuesto" && (valor == null || valor < 0)) return "El monto no comisionable debe ser mayor o igual a 0.";
        for (const r of rows) for (const [k, nombre] of [["pvpSencilla", "sencilla"], ["pvpDoble", "doble"], ["pvpTriple", "triple"], ["pvpMultiple", "múltiple"], ["pvpNino", "niño"]] as const) {
          const v = parseNumOrNull(r[k]);
          if (v != null && v < 0) return `El precio de venta ${nombre} no puede ser negativo.`;
          if (v != null && v > 0 && cModo === "impuesto" && valor != null && valor > v) return `El monto no comisionable (${valor}) supera el precio de venta ${nombre} (${v}).`;
        }
        return null;
      })()
    : null;
  // Con la regla PRENDIDA, no se permite guardar una configuración inválida
  // (campo vacío, fuera de rango, etc.) — se corta ANTES de llamar al
  // servidor, que igual repite esta misma validación (no depende del navegador).
  const reglaInvalidaError = reglaOn && !esPvp
    ? (() => {
        const v = validarReglaComisionable({ activa: true, modo: cModo, valor: reglaPayload.valor, pctComision: reglaPayload.pctComision, modalidadMk: reglaPayload.modalidadMk });
        return v.ok ? null : v.error;
      })()
    : null;

  // (Revisión PR #277, defecto 3) Con la regla activa y la modalidad NUEVA,
  // cada tarifa cargada (de CUALQUIER fila/acomodación) debe producir una
  // base neta >= 0 — `validarTarifaModalidad` es un no-op en modalidad
  // histórica o con la regla apagada, así que esto nunca bloquea datos
  // preexistentes. Solo corre si `reglaInvalidaError` ya pasó (una regla
  // inválida se corrige primero, antes de poder evaluar tarifas puntuales).
  const tarifaInvalidaError =
    reglaOn && !esPvp && !reglaInvalidaError
      ? (() => {
          const regla = reglaActualValida();
          if (!regla) return null;
          for (const r of rows) {
            const pares = [
              ["tarifaSencilla", "impuestoSencilla", "sencilla"],
              ["tarifaDoble", "impuestoDoble", "doble"],
              ["tarifaTriple", "impuestoTriple", "triple"],
              ["tarifaMultiple", "impuestoMultiple", "multiple"],
            ] as const;
            for (const [tarifaKey, impuestoKey, nombre] of pares) {
              const tarifaStr = r[tarifaKey];
              if (tarifaStr === "") continue;
              const tarifa = Number(tarifaStr);
              if (!Number.isFinite(tarifa) || tarifa <= 0) continue;
              const impuesto = parseNumOrNull(r[impuestoKey]);
              if (impuestoPorAcomodacion && cModo === "impuesto" && impuesto == null) return `Falta el impuesto de la acomodacion ${nombre}.`;
              const valor = resolverValorReglaAcomodacion({ modo: regla.modo, valorGeneral: regla.valor, impuestoPorAcomodacion, impuestoAcomodacion: impuesto });
              if (valor == null) return `El impuesto de la acomodacion ${nombre} no es valido.`;
              const v = validarTarifaModalidad(tarifa, { ...regla, valor }, modalidadMk);
              if (!v.ok) return v.error;
            }
          }
          return null;
        })()
      : null;

  // Tercer elemento = campo de tarifa comisionable de esa acomodación (null = no aplica, ej. Niño).
  const COLS: [keyof SalidaState, string, (keyof SalidaState) | null, (keyof SalidaState) | null][] = [
    ["netoSencilla", "Sencilla", "tarifaSencilla", "impuestoSencilla"],
    ["netoDoble", "Doble", "tarifaDoble", "impuestoDoble"],
    ["netoTriple", "Triple", "tarifaTriple", "impuestoTriple"],
    ["netoMultiple", "Múltiple", "tarifaMultiple", "impuestoMultiple"],
    ["netoNino", "Niño", null, null],
  ];

  return (
    <div>
      <p className="mb-1 text-sm text-gray-500">
        Una fila por <b>salida</b> (rango de fecha). Las <b>noches</b> pueden variar por salida. El precio es el <b>neto</b> por acomodación (en {moneda}); el PVP se calcula igual que en categorías.
      </p>
      <p className="mb-3 text-xs text-gray-400">
        Usa <b>Columna</b> si el proveedor da varias columnas de precio por fecha (ej. distintos hoteles: Zuruma / Siami / Waira) → crea una fila por columna con la misma etiqueta de fecha.
      </p>

      {/* #461 (364): modalidad de precio del proveedor, la misma de la matriz y de hotel + vigencia. El neto histórico no cambia. */}
      <div className="mb-3">
        <div className={lbl}>Precio que da el proveedor</div>
        <select aria-label="Precio que da el proveedor" value={modoMatriz} onChange={(e) => setModoMatriz(e.target.value as "neto" | "pvp_proveedor")} className={sel + " w-72"}>
          <option value="neto">Neto del proveedor (como siempre)</option>
          <option value="pvp_proveedor">Precio de venta del proveedor</option>
        </select>
        {esPvp && <p className="mt-1 text-xs text-gray-500">El precio que ingresas es el precio de venta del proveedor (sin markup; al cliente se le suma el fee bancario como margen y la asistencia por día aparte). De ese precio original salen la base comisionable, la comisión del proveedor, lo que se le paga al proveedor y la comisión B2B. No se combina con «tarifa comisionable».</p>}
      </div>

      {!esPvp && (
      <div className="mb-4 rounded-lg border border-gray-100 bg-gray-50 p-3">
        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <input type="checkbox" checked={reglaOn} onChange={(e) => setReglaOn(e.target.checked)} />
          El proveedor da <b>tarifa comisionable</b> (no el neto)
        </label>
        {reglaOn && (
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div>
              <div className={lbl}>Base comisionable</div>
              <select value={cModo} onChange={(e) => onCModoChange(e.target.value as ModoBaseComisionable)} className={sel + " w-48"}>
                <option value="pct">Tarifa − %</option>
                <option value="impuesto">Tarifa − impuesto</option>
                <option value="ninguno">Tarifa (nada)</option>
              </select>
            </div>
            {cModo !== "ninguno" && !(cModo === "impuesto" && impuestoPorAcomodacion) && (
              <div>
                <div className={lbl}>{cModo === "pct" ? "% a restar" : `Impuesto (${moneda})`}</div>
                <Input type="number" value={cValor} onChange={(e) => onCValorChange(e.target.value)} className="w-28" />
              </div>
            )}
            {cModo === "impuesto" && (
              <label className="flex items-center gap-2 rounded border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={impuestoPorAcomodacion}
                  onChange={(e) => onImpuestoPorAcomodacionChange(e.target.checked)}
                />
                Impuesto distinto por acomodacion
              </label>
            )}
            <div>
              <div className={lbl}>% comisión</div>
              <Input type="number" value={cComision} onChange={(e) => onCComisionChange(e.target.value)} className="w-24" />
            </div>
            <div>
              <div className={lbl}>Modalidad de MK</div>
              <select
                value={modalidadMk}
                onChange={(e) => setModalidadMk(e.target.value as ModalidadMk)}
                className={sel + " w-72"}
              >
                <option value="historica">Histórica: MK sobre el neto completo (incl. impuestos)</option>
                <option value="base_neta_impuestos_al_final">MK sobre base neta; impuestos al final</option>
              </select>
            </div>
            <p className="w-full text-xs text-gray-400">Abajo aparece un campo de <b>tarifa del proveedor</b> junto a Sencilla/Doble/Triple/Múltiple — cada una calcula su propio neto por separado. Niño se ajusta directo.</p>
            {reglaInvalidaError && (
              <p className="w-full text-xs font-medium text-red-600">{reglaInvalidaError} No se recalcula ni se puede guardar hasta corregirlo.</p>
            )}
            {tarifaInvalidaError && (
              <p className="w-full text-xs font-medium text-red-600">{tarifaInvalidaError} No se puede guardar hasta corregirlo.</p>
            )}
          </div>
        )}
      </div>
      )}
      {esPvp && (
        <div className="mb-4 rounded-lg border border-gray-100 bg-gray-50 p-3" data-testid="regla-pvp-salidas">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <div className={lbl}>Base comisionable</div>
              <select aria-label="Base comisionable" value={cModo} onChange={(e) => setCModo(e.target.value as ModoBaseComisionable)} className={sel + " w-56"}>
                <option value="pct">Tarifa − %</option>
                <option value="impuesto">Tarifa − monto no comisionable</option>
                <option value="ninguno">Tarifa completa</option>
              </select>
            </div>
            {cModo !== "ninguno" && (
              <div>
                <div className={lbl}>{cModo === "pct" ? "% a restar" : `Monto no comisionable (${moneda})`}</div>
                <Input aria-label="Valor de la regla" type="number" value={cValor} onChange={(e) => setCValor(e.target.value)} className="w-32" />
              </div>
            )}
            <div>
              <div className={lbl}>% comisión del proveedor</div>
              <Input aria-label="% comisión del proveedor" type="number" value={cComision} onChange={(e) => setCComision(e.target.value)} className="w-28" />
            </div>
            {pvpInvalidoError && <p className="w-full text-xs font-medium text-red-600">{pvpInvalidoError} No se puede guardar hasta corregirlo.</p>}
          </div>
        </div>
      )}

      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i} className="rounded-lg border border-gray-200 bg-white p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Input value={r.etiqueta} onChange={(e) => upd(i, "etiqueta", e.target.value)} placeholder="Etiqueta (ej. MAY 29 AL 01 JUN)" className="w-56" />
              <DateInput aria-label="Fecha desde" type="date" value={r.fechaDesde} onValueChange={(dateValue) => upd(i, "fechaDesde", dateValue)} className="w-40" title="Fecha desde" />
              <span className="text-gray-300">→</span>
              <DateInput aria-label="Fecha hasta" type="date" value={r.fechaHasta} onValueChange={(dateValue) => upd(i, "fechaHasta", dateValue)} className="w-40" title="Fecha hasta" />
              <Input type="number" max={MAX_NOCHES_VIAJE} value={r.noches} onChange={(e) => upd(i, "noches", e.target.value)} placeholder="Noches" className="w-24" aria-invalid={Number(r.noches) > MAX_NOCHES_VIAJE} title={Number(r.noches) > MAX_NOCHES_VIAJE ? `La estadía máxima es de ${MAX_NOCHES_VIAJE} noches.` : undefined} />
              <Input value={r.columna} onChange={(e) => upd(i, "columna", e.target.value)} placeholder="Columna/hotel (opcional)" className="w-48" />
              <button type="button" onClick={() => dup(i)} className="text-xs font-medium text-[#1D7C9A] hover:underline" title="Duplica esta salida con los mismos precios; cambia solo el hotel">
                ⧉ Duplicar
              </button>
              <DelBtn onClick={() => setRows((p) => p.filter((_, j) => j !== i))} />
            </div>
            <div className="flex flex-wrap gap-3">
              {COLS.map(([k, label, tarifaKey, impuestoKey]) => {
                if (esPvp) {
                  // #461 (364): UN precio de venta por acomodación (el niño incluido) + el desglose que sale de la regla guardada.
                  const kp = ({ netoSencilla: "pvpSencilla", netoDoble: "pvpDoble", netoTriple: "pvpTriple", netoMultiple: "pvpMultiple", netoNino: "pvpNino" } as const)[k as "netoSencilla"];
                  const t = parseNumOrNull(r[kp]);
                  const des = t != null && t > 0 && pvpInvalidoError == null ? calcularNetoPrograma({ tarifa: t, modo: cModo, valor: parseNumOrNull(cValor) ?? 0, pctComision: parseNumOrNull(cComision) ?? 0 }) : null;
                  return (
                    <div key={k} className="w-36">
                      <div className="mb-1 text-xs text-gray-500">{label}</div>
                      <Input aria-label={`Precio de venta ${label}`} type="number" value={r[kp]} onChange={(e) => upd(i, kp, e.target.value)} placeholder="precio de venta" disabled={r.bs} className="border-[#1D7C9A]/40" />
                      {des && t != null && (
                        <div className="mt-1 text-[10px] leading-tight text-gray-500" data-testid="desglose-pvp-salida">
                          No comisionable {formatMoneda(t - des.baseComisionable, moneda)} · Base {formatMoneda(des.baseComisionable, moneda)} · Com. proveedor {formatMoneda(des.comision, moneda)} · A pagar {formatMoneda(des.neto, moneda)}
                        </div>
                      )}
                    </div>
                  );
                }
                const d = reglaOn && tarifaKey ? desgloseTarifa(r[tarifaKey] as string, impuestoKey ? (r[impuestoKey] as string) : "") : null;
                return (
                  <div key={k} className="w-32">
                    <div className="mb-1 text-xs text-gray-500">{label}</div>
                    {reglaOn && tarifaKey && (
                      <>
                        <Input
                          type="number"
                          value={r[tarifaKey] as string}
                          onChange={(e) => aplicarTarifaAcom(i, tarifaKey, k, impuestoKey!, e.target.value)}
                          placeholder="tarifa prov."
                          disabled={r.bs}
                          className="mb-1 border-[#1D7C9A]/40"
                        />
                        {impuestoPorAcomodacion && cModo === "impuesto" && impuestoKey && (
                          <Input
                            type="number"
                            value={r[impuestoKey] as string}
                            onChange={(e) => aplicarImpuestoAcom(i, impuestoKey, tarifaKey, k, e.target.value)}
                            placeholder={`impuesto ${moneda}`}
                            disabled={r.bs}
                            className="mb-1 border-amber-400/60"
                          />
                        )}
                        {d && (
                          <div className="mb-1 text-[10px] leading-tight text-gray-400">
                            Base {formatMoneda(d.baseComisionable, moneda)} · Com {formatMoneda(d.comision, moneda)}
                          </div>
                        )}
                      </>
                    )}
                    <Input type="number" value={r[k] as string} onChange={(e) => upd(i, k, e.target.value)} placeholder="neto" disabled={r.bs} />
                    {pvpDe(r, r[k] as string, tarifaKey, impuestoKey) != null && (
                      <div className="mt-1 text-xs font-medium" style={{ color: "var(--brand-primary)" }}>
                        PVP {formatMoneda(pvpDe(r, r[k] as string, tarifaKey, impuestoKey)!, moneda)}
                      </div>
                    )}
                  </div>
                );
              })}
              <label className="mt-5 flex items-center gap-1 text-xs text-gray-500">
                <input type="checkbox" checked={r.bs} onChange={(e) => upd(i, "bs", e.target.checked)} /> a solicitud
              </label>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3">
        <AddBtn
          onClick={() =>
            setRows((p) => [
              ...p,
              {
                etiqueta: "", fechaDesde: "", fechaHasta: "", noches: "", columna: "",
                netoSencilla: "", netoDoble: "", netoTriple: "", netoMultiple: "", netoNino: "", bs: false,
                tarifaSencilla: "", tarifaDoble: "", tarifaTriple: "", tarifaMultiple: "",
                impuestoSencilla: "", impuestoDoble: "", impuestoTriple: "", impuestoMultiple: "",
                pvpSencilla: "", pvpDoble: "", pvpTriple: "", pvpMultiple: "", pvpNino: "",
              },
            ])
          }
        >
          + Agregar salida
        </AddBtn>
      </div>
      <SaveBar
        onSave={() =>
          pvpInvalidoError
            ? Promise.resolve({ ok: false, error: pvpInvalidoError })
            : reglaInvalidaError
            ? Promise.resolve({ ok: false, error: reglaInvalidaError })
            : tarifaInvalidaError
              ? Promise.resolve({ ok: false, error: tarifaInvalidaError })
              : guardarSalidas(programaId, payload, reglaPayload)
        }
      />
    </div>
  );
}

// ── Incluye / No incluye ────────────────────────────────────────────────────────
function InclusionesEditor({ programaId, ciudades, inclusiones }: { programaId: number; ciudades: Ciudad[]; inclusiones: Inclusion[] }) {
  const [rows, setRows] = useState(
    inclusiones.map((x) => ({ ciudad: x.ciudad ?? "", tipo: x.tipo, texto: x.texto }))
  );
  const upd = (i: number, k: string, v: unknown) => setRows((p) => p.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div>
      <p className="mb-3 text-sm text-gray-500">Líneas de “incluye” y “no incluye”. Deja la ciudad en “General” si aplica a todo el programa.</p>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <select value={r.tipo} onChange={(e) => upd(i, "tipo", e.target.value)} className="w-36 rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm">
              <option value="incluye">Incluye</option>
              <option value="no_incluye">No incluye</option>
            </select>
            <select value={r.ciudad} onChange={(e) => upd(i, "ciudad", e.target.value)} className="w-44 rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm">
              <option value="">General</option>
              {ciudades.map((c) => <option key={c.id} value={c.nombre}>{c.nombre}</option>)}
            </select>
            <Input value={r.texto} onChange={(e) => upd(i, "texto", e.target.value)} placeholder="Texto" className="min-w-[16rem] flex-1" />
            <DelBtn onClick={() => setRows((p) => p.filter((_, j) => j !== i))} />
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-4">
        <AddBtn onClick={() => setRows((p) => [...p, { ciudad: "", tipo: "incluye", texto: "" }])}>+ Incluye</AddBtn>
        <AddBtn onClick={() => setRows((p) => [...p, { ciudad: "", tipo: "no_incluye", texto: "" }])}>+ No incluye</AddBtn>
      </div>
      <SaveBar onSave={() => guardarInclusiones(programaId, rows)} />
    </div>
  );
}

// ── Tours opcionales ────────────────────────────────────────────────────────────
function ToursEditor({ programaId, ciudades, tours }: { programaId: number; ciudades: Ciudad[]; tours: Tour[] }) {
  const [rows, setRows] = useState(
    tours.map((t) => ({
      ciudad: t.ciudad ?? "",
      nombre: t.nombre,
      precio: t.precio as number | null,
      minPax: t.min_pax as number | null,
      diasOperacion: t.dias_operacion ?? "",
      descripcion: t.descripcion ?? "",
    }))
  );
  const upd = (i: number, k: string, v: unknown) => setRows((p) => p.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div>
      <p className="mb-3 text-sm text-gray-500">Tours opcionales (por pax). Se muestran en el tarifario como add-on.</p>
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i} className="rounded-lg border border-gray-200 bg-white p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <select value={r.ciudad} onChange={(e) => upd(i, "ciudad", e.target.value)} className="w-44 rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm">
                <option value="">— Ciudad —</option>
                {ciudades.map((c) => <option key={c.id} value={c.nombre}>{c.nombre}</option>)}
              </select>
              <Input value={r.nombre} onChange={(e) => upd(i, "nombre", e.target.value)} placeholder="Nombre del tour" className="min-w-[14rem] flex-1" />
              <Input type="number" value={r.precio ?? ""} onChange={(e) => upd(i, "precio", e.target.value === "" ? null : Number(e.target.value))} placeholder="Precio" className="w-28" />
              <Input type="number" value={r.minPax ?? ""} onChange={(e) => upd(i, "minPax", e.target.value === "" ? null : Number(e.target.value))} placeholder="Mín pax" className="w-24" />
              <DelBtn onClick={() => setRows((p) => p.filter((_, j) => j !== i))} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Input value={r.diasOperacion} onChange={(e) => upd(i, "diasOperacion", e.target.value)} placeholder="Días de operación" className="w-56" />
              <Input value={r.descripcion} onChange={(e) => upd(i, "descripcion", e.target.value)} placeholder="Descripción" className="min-w-[14rem] flex-1" />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3">
        <AddBtn onClick={() => setRows((p) => [...p, { ciudad: "", nombre: "", precio: null, minPax: 2, diasOperacion: "", descripcion: "" }])}>+ Agregar tour</AddBtn>
      </div>
      <SaveBar onSave={() => guardarTours(programaId, rows)} />
    </div>
  );
}

// ── Servicios adicionales (#461): asistencia médica de otro proveedor y demás servicios del catálogo ─────────────────────────────
export type ServicioCatalogoEditor = { id: number; nombre: string; categoria: string | null; moneda: string | null; proveedor: string | null };
export type ServicioConfigEditor = { servicio_id: number; origen: string; modo: string; pct_mk: number | null };
const ORIGEN_ETIQUETA: Record<string, string> = { opcional: "Opcional (lo elige el comprador)", obligatorio: "Obligatorio (se agrega siempre)", incluido_en_precio_base: "Ya incluido en el precio base (no se cobra aparte)" };
function ServiciosAdicionalesEditor({ programaId, moneda, catalogo, config, errorLectura = false }: { programaId: number; moneda: string; catalogo: ServicioCatalogoEditor[]; config: ServicioConfigEditor[]; errorLectura?: boolean }) {
  if (errorLectura) {
    return (
      <div data-testid="servicios-adicionales" role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        No se pudo leer la configuración de servicios adicionales de este programa. Por seguridad no se muestra ni se puede guardar desde aquí (se podría borrar la configuración real). Recarga la página; si el problema continúa, avisa a soporte.
      </div>
    );
  }
  const [rows, setRows] = useState(config.map((c) => ({ servicioId: c.servicio_id as number | null, origen: c.origen, modo: c.modo, anterior: c.pct_mk })));
  const hayAnterior = config.some((c) => c.pct_mk != null);
  const upd = (i: number, k: string, v: unknown) => setRows((p) => p.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const porId = new Map(catalogo.map((c) => [c.id, c]));
  return (
    <div data-testid="servicios-adicionales">
      {hayAnterior && (
        <p className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="margen-provisional-anterior">
          Esta configuración trae un <b>margen provisional por servicio</b> de una versión anterior. Se conserva guardado (no se borra) pero <b>ya no se usa</b>: el precio de los servicios sale del MK del programa.
        </p>
      )}
      <p className="mb-2 text-sm text-gray-600">
        El «Precio de venta del proveedor» es el precio del <b>programa base</b>: no impide agregar asistencia médica u otros servicios de otro proveedor. Aquí elige cuáles pueden o deben acompañar a este programa.
      </p>
      <ul className="mb-3 list-disc space-y-1 pl-5 text-xs text-gray-500">
        <li>Precio, cobertura por pasajero (adultos y niños desde 2 años a la tarifa de persona; menores de 2 a su tarifa de infante), vigencias, moneda y proveedor salen del catálogo de servicios; no se vuelven a escribir aquí.</li>
        <li>La <b>venta</b> de cada servicio usa el <b>MK del programa</b> y su fee bancario (todo porcentaje es margen: venta = costo / (1 − MK) / (1 − fee)); no hay un margen por servicio. El precio base del programa no cambia: la venta del servicio se suma al PVP del paquete.</li>
        <li>El <b>aliado gana el 50 % de la ganancia</b> del servicio (venta − costo), además de la comisión base del programa. La obligación con el proveedor del servicio es su costo.</li>
        <li>La comisión del proveedor del programa <b>no</b> se aplica a estos servicios.</li>
        <li>«Ya incluido en el precio base» sirve para que no se cobre dos veces (p. ej. la asistencia que el proveedor del programa ya incluye): no se cobra ni genera obligación, y bloquea otra asistencia.</li>
        <li>Los servicios deben estar en {moneda} (la moneda del programa). Los traslados por alcance o con suplemento por horario solo se venden desde el carrito.</li>
      </ul>
      <div className="space-y-3">
        {rows.map((r, i) => {
          const s = r.servicioId != null ? porId.get(r.servicioId) : undefined;
          return (
            <div key={i} className="rounded-lg border border-gray-200 bg-white p-3" data-testid="fila-servicio-programa">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <select aria-label="Servicio" value={r.servicioId ?? ""} onChange={(e) => upd(i, "servicioId", e.target.value ? Number(e.target.value) : null)} className="min-w-[16rem] flex-1 rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm">
                  <option value="">— Servicio del catálogo —</option>
                  {catalogo.map((c) => <option key={c.id} value={c.id}>{c.nombre} · {c.categoria ?? "otro"} · {c.moneda ?? "COP"}</option>)}
                </select>
                <select aria-label="Origen de la inclusión" value={r.origen} onChange={(e) => upd(i, "origen", e.target.value)} className="w-72 rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm">
                  {Object.entries(ORIGEN_ETIQUETA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <select aria-label="Cobro del servicio" value={r.modo} onChange={(e) => upd(i, "modo", e.target.value)} disabled={r.origen === "incluido_en_precio_base"} className="w-36 rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm">
                  <option value="persona">Por persona</option>
                  <option value="grupo">Por grupo</option>
                </select>
                <DelBtn onClick={() => setRows((p) => p.filter((_, j) => j !== i))} />
              </div>
              {s && <p className="text-xs text-gray-500">Proveedor del servicio: {s.proveedor ?? "— (sin proveedor: no se podrá vender)"} · Moneda: {s.moneda ?? "COP"}</p>}
            </div>
          );
        })}
      </div>
      <div className="mt-3"><AddBtn onClick={() => setRows((p) => [...p, { servicioId: null, origen: "opcional", modo: "persona", anterior: null as number | null }])}>+ Agregar servicio</AddBtn></div>
      <SaveBar onSave={() => guardarServiciosPrograma(programaId, rows.filter((r) => r.servicioId != null).map((r) => ({ servicioId: r.servicioId as number, origen: r.origen, modo: r.modo })))} />
    </div>
  );
}

// ── Importar desde el texto del proveedor ─────────────────────────────────────
function ImportarEditor({ programaId, onDone }: { programaId: number; onDone: () => void }) {
  const [texto, setTexto] = useState("");
  const [opts, setOpts] = useState({ itinerario: true, ruta: true, inclusiones: true, diasNoches: true });
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  const preview = texto.trim() ? parsearPrograma(texto) : null;
  const optRow = (k: keyof typeof opts, label: string, count: number) => (
    <label className="flex items-center gap-2 text-sm text-gray-700">
      <input type="checkbox" checked={opts[k]} onChange={(e) => setOpts((p) => ({ ...p, [k]: e.target.checked }))} />
      {label} <span className="text-xs text-gray-400">({count})</span>
    </label>
  );

  return (
    <div>
      <div className="mb-3 rounded-lg border border-[var(--brand-accent)] bg-[rgba(38,187,217,0.06)] p-3 text-sm text-gray-600">
        Pega aquí el texto del programa <b>tal como lo envía el proveedor</b> (copiado del Word o PDF).
        El sistema reconoce solo el itinerario día por día, la ruta, los días/noches y el bloque de
        incluye / no incluye. Revisa la vista previa y luego importa — después puedes ajustar todo a mano.
      </div>
      <textarea
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        rows={12}
        className={sel}
        placeholder={"COLORES DE TURQUÍA 2026-27\n8 DÍAS / 7 NOCHES\nAnkara - Cappadocia – Estambul…\nITINERARIO\nDÍA 01 - ESTAMBUL Llegada en vuelo internacional…"}
      />

      {preview && (
        <div className="mt-4 rounded-xl border border-gray-200 bg-white p-4">
          <p className="mb-2 text-sm font-semibold text-gray-700">Vista previa de lo detectado</p>
          <p className="mb-3 text-xs text-gray-500">
            {preview.dias ?? "?"} días / {preview.noches ?? "?"} noches · {preview.ciudades.length} ciudades ·{" "}
            {preview.itinerario.length} días de itinerario · {preview.incluye.length} incluye / {preview.noIncluye.length} no incluye
          </p>
          <div className="mb-3 space-y-1.5">
            {optRow("diasNoches", "Días / noches", preview.dias ? 1 : 0)}
            {optRow("ruta", "Ruta (ciudades)", preview.ciudades.length)}
            {optRow("itinerario", "Itinerario día por día", preview.itinerario.length)}
            {optRow("inclusiones", "Incluye / No incluye", preview.incluye.length + preview.noIncluye.length)}
          </div>
          {preview.itinerario.length > 0 && (
            <details className="mb-2">
              <summary className="cursor-pointer text-xs font-medium text-[#1D7C9A]">Ver itinerario detectado</summary>
              <div className="mt-2 max-h-64 space-y-1 overflow-y-auto text-xs text-gray-600">
                {preview.itinerario.map((d) => (
                  <p key={d.dia}>
                    <b>Día {d.dia}{d.titulo ? `: ${d.titulo}` : ""}</b>
                    {(d.desayuno || d.almuerzo || d.cena) && (
                      <span className="text-gray-400">
                        {" "}({[d.desayuno && "Des", d.almuerzo && "Alm", d.cena && "Cena"].filter(Boolean).join(", ")})
                      </span>
                    )}
                    {d.descripcion ? ` — ${d.descripcion.slice(0, 120)}${d.descripcion.length > 120 ? "…" : ""}` : ""}
                  </p>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      <div className="mt-4 flex items-center gap-3">
        <Button
          disabled={pending || !preview}
          onClick={() =>
            start(async () => {
              setError(null);
              setOk(false);
              const r = await importarDesdeTexto(programaId, texto, opts);
              if (r.ok) {
                setOk(true);
                onDone();
              } else setError(r.error ?? "Error al importar");
            })
          }
          style={{ backgroundColor: "var(--brand-primary)" }}
        >
          {pending ? "Importando…" : "Importar lo seleccionado"}
        </Button>
        {ok && <span className="text-sm text-green-600">Importado ✓ — revisa las pestañas Itinerario / Ruta / Incluye.</span>}
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>
      <p className="mt-2 text-xs text-amber-700">
        Ojo: importar <b>reemplaza</b> el contenido de cada sección marcada (no agrega encima).
      </p>
    </div>
  );
}

// ── Blackouts ───────────────────────────────────────────────────────────────────
export function BlackoutsEditor({ programaId, blackouts }: { programaId: number; blackouts: Blackout[] }) {
  const [rows, setRows] = useState(
    blackouts.map((b) => ({ fechaInicio: b.fecha_inicio ?? "", fechaFin: b.fecha_fin ?? "", motivo: b.motivo ?? "", ciudad: b.ciudad ?? "", alcance: b.alcance === "viaje" ? "viaje" : "entrada" }))
  );
  const upd = (i: number, k: string, v: unknown) => setRows((p) => p.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div>
      <p className="mb-3 text-sm text-gray-500">
        Fechas bloqueadas. Cada una necesita fecha de inicio y de fin, y un alcance: <b>Solo fecha de entrada</b> (bloquea únicamente si la entrada cae en el rango; lo de siempre) o
        <b> Cualquier día del viaje</b> (bloquea si el viaje —de la entrada al regreso, con las noches adicionales— toca el rango).
      </p>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-2 items-center gap-2 rounded-lg border border-gray-100 p-3 sm:flex sm:flex-wrap sm:border-0 sm:p-0">
            <DateInput aria-label="Fecha de inicio" type="date" value={r.fechaInicio} onValueChange={(dateValue) => upd(i, "fechaInicio", dateValue)} className="w-full sm:w-44" />
            <span className="hidden text-gray-400 sm:inline">→</span>
            <DateInput aria-label="Fecha de fin" type="date" value={r.fechaFin} onValueChange={(dateValue) => upd(i, "fechaFin", dateValue)} className="w-full sm:w-44" />
            <select aria-label="Alcance del blackout" value={r.alcance} onChange={(e) => upd(i, "alcance", e.target.value)} className="col-span-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm sm:col-span-1">
              {ALCANCES_BLACKOUT.map((a) => <option key={a} value={a}>{ETIQUETA_ALCANCE[a]}</option>)}
            </select>
            <Input value={r.motivo} onChange={(e) => upd(i, "motivo", e.target.value)} placeholder="Motivo" className="col-span-2 min-w-[12rem] flex-1 sm:col-span-1" />
            <DelBtn onClick={() => setRows((p) => p.filter((_, j) => j !== i))} />
          </div>
        ))}
      </div>
      <div className="mt-3">
        <AddBtn onClick={() => setRows((p) => [...p, { fechaInicio: "", fechaFin: "", motivo: "", ciudad: "", alcance: "entrada" }])}>+ Agregar blackout</AddBtn>
      </div>
      <SaveBar onSave={() => guardarBlackouts(programaId, rows)} />
    </div>
  );
}
