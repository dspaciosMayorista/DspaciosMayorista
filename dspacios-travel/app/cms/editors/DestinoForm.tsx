"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Monitor, Smartphone, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PaginaConSecciones } from "../tipos";
import { guardarFichaDestino } from "../actions";
import { SubirArchivo } from "./SubirArchivo";
import {
  extraerFichaDestino,
  validarFichaDestino,
  construirMensajePreview,
  esMensajePreviewListo,
  mensajeAutorizado,
  type FichaDestino,
} from "@/lib/sitio/destinoFicha";

const lbl = "mb-1 block text-xs font-medium text-gray-600";
const ta = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm";

function arrATexto(a: string[]): string {
  return a.join("\n");
}
function textoAArr(s: string): string[] {
  return s
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

// Formulario COMÚN para toda página de tipo 'destino'. Sustituye al lienzo
// libre (LienzoVivo) solo para este tipo de página: en vez de bloques en
// cualquier orden/combinación, siempre los mismos campos — algunos
// obligatorios y otros opcionales (ver lib/sitio/destinoFicha.ts, única
// fuente de verdad de esas reglas) — que la plantilla pública
// (DestinoTemplate) publica siempre en el mismo orden.
//
// Slug, menú, SEO e imagen de portada (la miniatura en el listado de
// Destinos Nacionales/Internacionales) siguen editándose en "Ajustes de la
// página" (PaginaEditor, sin cambios) — son metadatos de la página, no
// contenido de la ficha.
const PREVIEW_SRC = "/vista-previa-destino";

export function DestinoForm({
  pagina,
  previewSrc,
  config,
  onChanged,
}: {
  pagina: PaginaConSecciones;
  previewSrc: string;
  config?: unknown;
  onChanged: () => void;
}) {
  const [ficha, setFicha] = useState<FichaDestino>(() =>
    extraerFichaDestino(pagina.secciones)
  );
  const [vista, setVista] = useState<"escritorio" | "movil">("escritorio");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [mostrarErrores, setMostrarErrores] = useState(false);
  const [pending, start] = useTransition();
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Re-sincroniza cuando se cambia de destino en el árbol.
  useEffect(() => {
    setFicha(extraerFichaDestino(pagina.secciones));
    setMsg("");
    setErr("");
    setMostrarErrores(false);
  }, [pagina]);

  // Vista previa EN VIVO (sin guardar): le manda a /vista-previa-destino el
  // borrador actual por postMessage cada vez que algo cambia, con la MISMA
  // plantilla pública (DestinoTemplate) que usa la página real — pero ese
  // iframe nunca lee la base, así que la URL pública sigue mostrando lo
  // publicado hasta que se pulse "Guardar". `enviar()` manda SIEMPRE al
  // iframe conocido por `ref` — nunca a una ventana arbitraria — tanto en la
  // primera carga como cada vez que algo cambia.
  const enviar = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(
      construirMensajePreview(pagina.titulo, ficha, config),
      window.location.origin
    );
  }, [ficha, pagina.titulo, config]);
  useEffect(() => {
    enviar();
  }, [enviar]);
  useEffect(() => {
    // Solo reenvía el borrador si el "listo" viene de NUESTRO propio iframe
    // (origen Y ventana exacta, `mensajeAutorizado`) — otra pestaña/ventana
    // del mismo origen (ej. otra pestaña abierta en /cms) NO puede hacerse
    // pasar por este iframe para que le mandemos el borrador sin guardar.
    function onMessage(e: MessageEvent) {
      if (!mensajeAutorizado(e.origin, window.location.origin, e.source, iframeRef.current?.contentWindow)) return;
      if (esMensajePreviewListo(e.data)) enviar();
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [enviar]);

  const errores = validarFichaDestino(ficha);

  function set<K extends keyof FichaDestino>(k: K, v: FichaDestino[K]) {
    setFicha((f) => ({ ...f, [k]: v }));
  }

  function guardar() {
    setMsg("");
    setErr("");
    if (Object.keys(errores).length > 0) {
      setMostrarErrores(true);
      setErr("Completa los campos obligatorios marcados en rojo.");
      return;
    }
    start(async () => {
      const r = await guardarFichaDestino(pagina.id, ficha);
      if (r.ok) {
        setMsg("Ficha del destino guardada.");
        onChanged();
      } else {
        setErr(r.error);
      }
    });
  }

  const v = (campo: keyof FichaDestino) => (mostrarErrores ? errores[campo as keyof typeof errores] : undefined);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <p className="mb-1 text-sm font-semibold text-gray-700">
          Ficha del destino — {pagina.titulo}
        </p>
        <p className="mb-4 text-xs text-gray-400">
          Mismo formulario para todos los destinos: la página pública siempre
          publica Hero → El plan incluye/no incluye → Actividades, en ese
          orden, y el aviso destacado solo si lo completas.
        </p>

        <div className="space-y-5">
          <fieldset className="space-y-3 border-t border-gray-100 pt-4">
            <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">
              Portada (hero)
            </legend>
            <Field label="Imagen de fondo *" error={v("heroImagen")}>
              <SubirArchivo
                value={ficha.heroImagen}
                onChange={(url) => set("heroImagen", url)}
                carpeta="img"
                accept="image/*"
              />
            </Field>
            <Field label="Subtítulo (opcional)">
              <textarea
                className={ta}
                rows={2}
                value={ficha.heroSubtitulo}
                onChange={(e) => set("heroSubtitulo", e.target.value)}
                placeholder="Frase corta debajo del título"
              />
            </Field>
          </fieldset>

          <fieldset className="space-y-3 border-t border-gray-100 pt-4">
            <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">
              El plan incluye / no incluye
            </legend>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Field label="Incluye * (un ítem por línea)" error={v("incluye")}>
                <textarea
                  className={ta}
                  rows={8}
                  value={arrATexto(ficha.incluye)}
                  onChange={(e) => set("incluye", textoAArr(e.target.value))}
                />
              </Field>
              <Field label="No incluye * (un ítem por línea)" error={v("noIncluye")}>
                <textarea
                  className={ta}
                  rows={8}
                  value={arrATexto(ficha.noIncluye)}
                  onChange={(e) => set("noIncluye", textoAArr(e.target.value))}
                />
              </Field>
            </div>
          </fieldset>

          <fieldset className="space-y-3 border-t border-gray-100 pt-4">
            <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">
              Actividades
            </legend>
            <Field label="Título *" error={v("textoTitulo")}>
              <Input
                value={ficha.textoTitulo}
                onChange={(e) => set("textoTitulo", e.target.value)}
                placeholder={`Actividades Imperdibles en ${pagina.titulo}:`}
              />
            </Field>
            <Field label="Cuerpo *" error={v("textoCuerpo")}>
              <textarea
                className={ta}
                rows={10}
                value={ficha.textoCuerpo}
                onChange={(e) => set("textoCuerpo", e.target.value)}
              />
            </Field>
          </fieldset>

          <fieldset className="space-y-2 border-t border-gray-100 pt-4">
            <legend className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-gray-400">
              <AlertTriangle size={13} /> Aviso destacado (opcional)
            </legend>
            <p className="text-xs text-gray-400">
              Se publica como una nota resaltada al final de la página solo si
              escribes algo aquí (ej. un costo aparte o un requisito
              especial). Déjalo vacío para que la página no muestre ningún
              aviso.
            </p>
            <textarea
              className={ta}
              rows={3}
              value={ficha.aviso}
              onChange={(e) => set("aviso", e.target.value)}
              placeholder="Ej.: La Tarjeta de Turismo de San Andrés (≈$153.000 COP) se paga aparte, al llegar al aeropuerto."
            />
          </fieldset>

          <div className="flex items-center gap-3 border-t border-gray-100 pt-4">
            <Button
              onClick={guardar}
              disabled={pending}
              style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
            >
              {pending ? "…" : "Guardar ficha del destino"}
            </Button>
            {msg && <span className="text-sm text-green-600">{msg}</span>}
            {err && <span className="text-sm text-red-600">{err}</span>}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2">
          <div>
            <p className="text-sm font-semibold text-gray-700">Vista previa en vivo</p>
            <p className="text-[11px] text-gray-400">
              Lo que estás escribiendo, SIN guardar — misma plantilla pública.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={previewSrc}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-[var(--brand-accent)] underline"
            >
              Ver versión publicada ↗
            </a>
            <div className="flex items-center rounded-lg border border-gray-200 p-0.5">
              <button
                type="button"
                onClick={() => setVista("escritorio")}
                title="Escritorio"
                className={`grid h-7 w-7 place-items-center rounded-md ${
                  vista === "escritorio" ? "bg-[var(--brand-primary)] text-white" : "text-gray-500"
                }`}
              >
                <Monitor size={15} />
              </button>
              <button
                type="button"
                onClick={() => setVista("movil")}
                title="Móvil"
                className={`grid h-7 w-7 place-items-center rounded-md ${
                  vista === "movil" ? "bg-[var(--brand-primary)] text-white" : "text-gray-500"
                }`}
              >
                <Smartphone size={15} />
              </button>
            </div>
          </div>
        </div>
        <div className="flex flex-col items-center gap-2 bg-gray-100 py-6">
          {/* UN solo iframe (nunca se recarga al cambiar de vista — solo cambia su
              tamaño CSS, igual que un dispositivo real): el mismo documento sigue
              vivo, así que alternar escritorio/móvil no reinicia la vista previa. */}
          <div
            className={
              vista === "movil"
                ? "overflow-hidden rounded-[2rem] border-8 border-gray-800 shadow-xl"
                : "w-full max-w-5xl overflow-hidden rounded-lg border border-gray-200"
            }
            style={vista === "movil" ? { width: 390 } : undefined}
          >
            <iframe
              ref={iframeRef}
              src={PREVIEW_SRC}
              title="Vista previa en vivo"
              className={vista === "movil" ? "h-[680px] w-[374px] bg-white" : "h-[680px] w-full bg-white"}
              onLoad={() => enviar()}
            />
          </div>
          <p className="text-[11px] text-gray-400">
            Cambia la portada o escribe un aviso arriba — se actualiza aquí al instante, en los dos tamaños.
          </p>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className={lbl}>{label}</label>
      {children}
      {error && <p className="mt-1 text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
