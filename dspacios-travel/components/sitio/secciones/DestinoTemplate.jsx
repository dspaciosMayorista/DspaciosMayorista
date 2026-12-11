import React from 'react';
import Hero from '@/components/sitio/secciones/Hero';
import Plan from '@/components/sitio/secciones/Plan';
import Texto from '@/components/sitio/secciones/Texto';
import Aviso from '@/components/sitio/secciones/Aviso';
import {
  extraerFichaDestino,
  INCLUYE_TITULO,
  NO_INCLUYE_TITULO,
  HERO_CTA_TEXTO,
  HERO_CTA_URL,
} from '@/lib/sitio/destinoFicha';

// Plantilla pública ÚNICA para toda página de tipo 'destino'.
//
// Reemplaza el lienzo libre (bloques en cualquier orden/combinación) por una
// composición fija: Hero → Plan (incluye/no incluye) → Actividades → Aviso
// (opcional). Lee el contenido con `extraerFichaDestino`, la MISMA función
// que usa el formulario del CMS (DestinoForm) y la Server Action que guarda
// (guardarFichaDestino) — un solo lugar decide qué significa cada campo.
//
// Sigue reutilizando los componentes de sección reales (Hero/Plan/Texto),
// así que un destino ya migrado se ve IDÉNTICO a como se veía con el lienzo
// libre; lo que cambia es que el orden y la composición quedan garantizados
// por la plantilla, no por lo que alguien haya arrastrado en el editor.
//
// Páginas de destino sin Plan/Texto todavía (ej. los destinos
// internacionales que solo tienen un Hero en blanco) siguen abriendo bien:
// esas secciones simplemente no se muestran.
//
// `ficha` (opcional) permite saltarse `extraerFichaDestino` y renderizar
// directo desde un borrador EN MEMORIA — así la vista previa del CMS
// (app/cms/preview-destino) usa esta MISMA función con los cambios SIN
// GUARDAR del formulario, nunca con lo que haya en la base. La ruta pública
// real (`PaginaRenderer`) nunca pasa `ficha`: siempre lee `pagina.secciones`.
export default function DestinoTemplate({ pagina, ficha: fichaDirecta, config }) {
  const ficha = fichaDirecta ?? extraerFichaDestino(pagina.secciones || []);

  const heroDatos = {
    titulo: pagina.titulo,
    subtitulo: ficha.heroSubtitulo,
    imagen: ficha.heroImagen,
    cta_texto: HERO_CTA_TEXTO,
    cta_url: HERO_CTA_URL,
  };

  const tienePlan = ficha.incluye.length > 0 || ficha.noIncluye.length > 0;
  const tieneTexto = !!(ficha.textoTitulo.trim() || ficha.textoCuerpo.trim());

  return (
    <>
      <Hero datos={heroDatos} config={config} />
      {tienePlan && (
        <Plan
          datos={{
            incluye_titulo: INCLUYE_TITULO,
            incluye: ficha.incluye,
            no_incluye_titulo: NO_INCLUYE_TITULO,
            no_incluye: ficha.noIncluye,
          }}
        />
      )}
      {tieneTexto && (
        <Texto datos={{ titulo: ficha.textoTitulo, cuerpo: ficha.textoCuerpo }} />
      )}
      <Aviso datos={{ texto: ficha.aviso }} />
    </>
  );
}
