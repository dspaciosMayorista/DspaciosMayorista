"use client";

import { useEffect, useState } from "react";
import DestinoTemplate from "@/components/sitio/secciones/DestinoTemplate";
import {
  MSG_PREVIEW_LISTO,
  esMensajePreviewDatos,
  mensajeAutorizado,
  fichaVacia,
  type FichaDestino,
} from "@/lib/sitio/destinoFicha";

// Cliente puro: NUNCA importa `@/lib/supabase/*` ni ninguna Server Action —
// solo puede pintar lo que llega por `postMessage` desde la ventana que lo
// embebe (DestinoForm). Por construcción, no hay ningún camino para que esta
// página muestre contenido PUBLICADO: si alguien la abre directo, sin un
// padre que le hable, se queda esperando para siempre (ver `pruebas/
// vistaPreviaDestinoSinEscritura.wiring.test.ts`, que falla si esto cambia).
//
// Solo acepta mensajes de SU PROPIO `window.parent` (origen Y ventana exacta,
// `mensajeAutorizado`): otra pestaña/ventana del mismo origen (ej. otra
// pestaña abierta en /cms) NO puede hacerle creer que es el formulario que la
// embebe ni cambiarle lo que muestra.
export function VistaPreviaDestinoClient() {
  const [datos, setDatos] = useState<{ titulo: string; ficha: FichaDestino; config: unknown } | null>(null);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (!mensajeAutorizado(e.origin, window.location.origin, e.source, window.parent)) return;
      if (esMensajePreviewDatos(e.data)) {
        setDatos({ titulo: e.data.titulo, ficha: e.data.ficha, config: e.data.config });
      }
    }
    window.addEventListener("message", onMessage);
    // Avisa que ya puede recibir — el padre responde enviando el borrador
    // actual (al montar y cada vez que algo cambia).
    window.parent.postMessage({ tipo: MSG_PREVIEW_LISTO }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  if (!datos) {
    return (
      <p className="p-8 text-center text-sm text-gray-400">
        Esperando los cambios del formulario…
      </p>
    );
  }

  return (
    <DestinoTemplate
      pagina={{ titulo: datos.titulo }}
      ficha={datos.ficha ?? fichaVacia()}
      config={datos.config}
    />
  );
}
