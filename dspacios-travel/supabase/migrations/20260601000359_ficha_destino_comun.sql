-- ─────────────────────────────────────────────────────────────────────────────
-- 359 · Ficha común de destino: guardado atómico + activación por página (piloto)
-- ─────────────────────────────────────────────────────────────────────────────
-- Completa el trabajo de la ficha común de destino (formulario único en el CMS +
-- plantilla pública fija, código ya en la rama): hasta ahora la Server Action
-- `guardarFichaDestino` (app/cms/actions.ts) guardaba hero/plan/texto/aviso con
-- varias llamadas PostgREST SEPARADAS (un UPDATE/INSERT por sección) — si la
-- última (el aviso) fallaba, las anteriores ya habían quedado confirmadas: no
-- era atómico. Esta migración mueve ESE guardado a una sola función de la base
-- (una llamada = una transacción Postgres de verdad), y agrega el interruptor
-- por página para activar la plantilla nueva de a una ("piloto"), sin tocar las
-- páginas que aún no se hayan adaptado (siguen con el lienzo libre de siempre).
--
-- Qué agrega (aditiva; no cambia ninguna tabla/política existente):
--   1) `web_paginas.ficha_destino_activa` (boolean, default false): true = esta
--      página (tipo 'destino') usa la plantilla fija (DestinoTemplate) en lo
--      público y el formulario común (DestinoForm) en el CMS; false = sigue
--      exactamente como estaba (lienzo libre, LienzoVivo) — esto es lo que deja
--      "conservar la página actual" para los destinos aún no adaptados.
--   2) `guardar_ficha_destino(...)` (nueva): guarda hero/plan/texto/aviso de una
--      página 'destino' Y ACTIVADA en UNA sola operación SQL — si cualquier
--      bloque falla (incluido el del aviso, el último), Postgres revierte TODO
--      lo que esta llamada haya tocado; nunca deja hero/plan/texto a medio
--      guardar. Mismas reglas de obligatorio que ya vive en
--      lib/sitio/destinoFicha.ts (validarFichaDestino) — duplicadas aquí a
--      propósito: la Server Action sigue validando también, pero la base nunca
--      debe confiar solo en el cliente. SECURITY INVOKER: sin RLS propia que
--      esquivar, la política "web_secciones: superadmin" de la migración 079
--      ya exige superadmin para cada INSERT/UPDATE/DELETE dentro de la función
--      — el check explícito de abajo solo da un mensaje de error más claro que
--      la violación de RLS cruda.
--      ⚠️ Candado de concurrencia: la fila de `web_paginas` se bloquea con
--      `for update` ANTES de leer ningún dato de `web_secciones`, y el check de
--      tipo/activación se hace recién CON ese candado tomado. Dos llamadas
--      simultáneas para la MISMA página quedan serializadas por esa fila: la
--      segunda espera a que la primera confirme (o revierta) antes de poder
--      leer el estado de las secciones, así que su propio SELECT de
--      hero/plan/texto/aviso YA ve lo que la primera dejó escrito — nunca
--      puede decidir "no existe todavía" sobre una fila que la otra llamada ya
--      insertó, lo que evita el duplicado clásico de un patrón
--      "verificar-y-luego-insertar" sin bloqueo. Sin esto, dos guardados que
--      llegaran de verdad al mismo tiempo sobre un destino sin aviso previo
--      podrían crear DOS filas tipo='aviso' para la misma página.
-- Requiere: 079 (web_paginas/web_secciones), 005/140 (mi_rol()).
-- Preflight: supabase/scripts/preflight_359_ficha_destino_comun.sql
-- Postcheck: supabase/scripts/postcheck_359_ficha_destino_comun.sql
-- Rollback:  supabase/scripts/rollback_359_ficha_destino_comun.sql
-- ─────────────────────────────────────────────────────────────────────────────
begin;

do $$
begin
  if to_regclass('public.web_paginas') is null or to_regclass('public.web_secciones') is null then
    raise exception '359 ABORTADA: requiere web_paginas/web_secciones (migración 079).';
  end if;
  if to_regprocedure('public.mi_rol()') is null then
    raise exception '359 ABORTADA: requiere mi_rol() (migración 005).';
  end if;
end $$;

-- ── 1. Interruptor de activación por página (piloto) ──────────────────────────
alter table public.web_paginas add column if not exists ficha_destino_activa boolean not null default false;
comment on column public.web_paginas.ficha_destino_activa is
  '359: solo tiene efecto si tipo=''destino''. true = esta página usa la ficha común (DestinoTemplate/DestinoForm) — y es lo que guardar_ficha_destino exige para aceptar un guardado; false = sigue con el lienzo libre (LienzoVivo), sin cambios. Se activa de a una página ("piloto") desde "Ajustes de la página" en el CMS.';

-- ── 2. Guardado atómico de la ficha completa (con candado de concurrencia) ─────
create or replace function public.guardar_ficha_destino(
  p_pagina_id bigint,
  p_hero_subtitulo text,
  p_hero_imagen text,
  p_incluye text[],
  p_no_incluye text[],
  p_texto_titulo text,
  p_texto_cuerpo text,
  p_aviso text
)
returns void
language plpgsql
security invoker
as $$
declare
  v_pagina public.web_paginas;
  v_incluye text[];
  v_no_incluye text[];
  v_hero_id bigint;
  v_plan_id bigint;
  v_texto_id bigint;
  v_aviso_id bigint;
begin
  if coalesce(public.mi_rol()::text, '') <> 'superadmin' then
    raise exception 'guardar_ficha_destino: solo superadmin puede editar el sitio web';
  end if;

  -- Candado: bloquea la fila de LA PÁGINA antes de mirar nada de sus secciones.
  -- Dos llamadas concurrentes para el mismo p_pagina_id quedan serializadas
  -- aquí — la segunda no puede avanzar (ni siquiera a comprobar tipo/activa)
  -- hasta que la primera termine (commit o rollback), así que cuando por fin
  -- lee `web_secciones` más abajo, ya ve lo que la primera llamada escribió.
  select * into v_pagina from public.web_paginas where id = p_pagina_id for update;
  if not found then
    raise exception 'guardar_ficha_destino: página % no encontrada', p_pagina_id;
  end if;
  if v_pagina.tipo <> 'destino' then
    raise exception 'guardar_ficha_destino: la página % no es de tipo Destino', p_pagina_id;
  end if;
  -- Se comprueba CON el candado ya tomado (no antes): así ninguna llamada
  -- puede pasar la validación de "está activa" basada en un estado que otra
  -- transacción esté a punto de cambiar sin que esta la vea.
  if not v_pagina.ficha_destino_activa then
    raise exception 'guardar_ficha_destino: la página % todavía no tiene activada la ficha común — actívala primero desde «Ajustes de la página» en el CMS', p_pagina_id;
  end if;

  -- Mismas reglas de obligatorio que validarFichaDestino (lib/sitio/destinoFicha.ts):
  -- imagen del hero, al menos un ítem en incluye/no incluye (tras descartar blancos),
  -- título y cuerpo de actividades. El aviso NUNCA es obligatorio.
  select array_agg(x) into v_incluye from unnest(coalesce(p_incluye, array[]::text[])) x where trim(x) <> '';
  select array_agg(x) into v_no_incluye from unnest(coalesce(p_no_incluye, array[]::text[])) x where trim(x) <> '';
  if coalesce(trim(p_hero_imagen), '') = '' then
    raise exception 'guardar_ficha_destino: la imagen de fondo del hero es obligatoria';
  end if;
  if coalesce(array_length(v_incluye, 1), 0) = 0 then
    raise exception 'guardar_ficha_destino: agrega al menos un ítem en «El plan incluye»';
  end if;
  if coalesce(array_length(v_no_incluye, 1), 0) = 0 then
    raise exception 'guardar_ficha_destino: agrega al menos un ítem en «El plan no incluye»';
  end if;
  if coalesce(trim(p_texto_titulo), '') = '' then
    raise exception 'guardar_ficha_destino: el título de actividades es obligatorio';
  end if;
  if coalesce(trim(p_texto_cuerpo), '') = '' then
    raise exception 'guardar_ficha_destino: el cuerpo de actividades es obligatorio';
  end if;

  -- A partir de aquí, con la fila de la página ya bloqueada, esta lectura de
  -- `web_secciones` es segura frente a otra llamada concurrente para la misma
  -- página: cualquier otra ya habría tenido que esperar el candado de arriba.
  select id into v_hero_id from public.web_secciones where pagina_id = p_pagina_id and tipo = 'hero' limit 1;
  select id into v_plan_id from public.web_secciones where pagina_id = p_pagina_id and tipo = 'plan' limit 1;
  select id into v_texto_id from public.web_secciones where pagina_id = p_pagina_id and tipo = 'texto' limit 1;
  select id into v_aviso_id from public.web_secciones where pagina_id = p_pagina_id and tipo = 'aviso' limit 1;

  -- hero (orden 0) — título SIEMPRE el de la página (no es un campo propio del
  -- formulario) y CTA estandarizado ("Cotizar" → "/tarifario": 100% uniforme en
  -- los datos reales ya publicados).
  if v_hero_id is null then
    insert into public.web_secciones (pagina_id, tipo, orden, datos, visible)
      values (p_pagina_id, 'hero', 0, jsonb_build_object(
        'titulo', v_pagina.titulo, 'subtitulo', coalesce(trim(p_hero_subtitulo), ''),
        'imagen', trim(p_hero_imagen), 'cta_texto', 'Cotizar', 'cta_url', '/tarifario'
      ), true);
  else
    update public.web_secciones set datos = jsonb_build_object(
        'titulo', v_pagina.titulo, 'subtitulo', coalesce(trim(p_hero_subtitulo), ''),
        'imagen', trim(p_hero_imagen), 'cta_texto', 'Cotizar', 'cta_url', '/tarifario'
      ) where id = v_hero_id;
  end if;

  -- plan (orden 1) — títulos de sección estandarizados (100% uniformes en los datos reales).
  if v_plan_id is null then
    insert into public.web_secciones (pagina_id, tipo, orden, datos, visible)
      values (p_pagina_id, 'plan', 1, jsonb_build_object(
        'incluye_titulo', 'EL PLAN INCLUYE:', 'incluye', to_jsonb(v_incluye),
        'no_incluye_titulo', 'EL PLAN NO INCLUYE:', 'no_incluye', to_jsonb(v_no_incluye)
      ), true);
  else
    update public.web_secciones set datos = jsonb_build_object(
        'incluye_titulo', 'EL PLAN INCLUYE:', 'incluye', to_jsonb(v_incluye),
        'no_incluye_titulo', 'EL PLAN NO INCLUYE:', 'no_incluye', to_jsonb(v_no_incluye)
      ) where id = v_plan_id;
  end if;

  -- texto (orden 2, "Actividades Imperdibles en X").
  if v_texto_id is null then
    insert into public.web_secciones (pagina_id, tipo, orden, datos, visible)
      values (p_pagina_id, 'texto', 2, jsonb_build_object(
        'titulo', trim(p_texto_titulo), 'cuerpo', trim(p_texto_cuerpo)
      ), true);
  else
    update public.web_secciones set datos = jsonb_build_object(
        'titulo', trim(p_texto_titulo), 'cuerpo', trim(p_texto_cuerpo)
      ) where id = v_texto_id;
  end if;

  -- aviso (orden 3, opcional): vacío borra la fila si existía — nunca deja un
  -- aviso vacío que el formulario ya no tendría forma de mostrar de vuelta.
  if coalesce(trim(p_aviso), '') = '' then
    if v_aviso_id is not null then
      delete from public.web_secciones where id = v_aviso_id;
    end if;
  elsif v_aviso_id is null then
    insert into public.web_secciones (pagina_id, tipo, orden, datos, visible)
      values (p_pagina_id, 'aviso', 3, jsonb_build_object('texto', trim(p_aviso)), true);
  else
    update public.web_secciones set datos = jsonb_build_object('texto', trim(p_aviso)) where id = v_aviso_id;
  end if;
end;
$$;

comment on function public.guardar_ficha_destino(bigint, text, text, text[], text[], text, text, text) is
  '359: guarda hero/plan/texto/aviso de una página tipo ''destino'' Y ACTIVADA (ficha_destino_activa) en UNA transacción (atómico — un fallo en cualquier bloque, incluido el aviso, revierte todo). Bloquea la fila de web_paginas con FOR UPDATE antes de leer sus secciones, y recién con ese candado comprueba tipo/activación — serializa dos guardados concurrentes de la misma página, evitando filas duplicadas en web_secciones. SECURITY INVOKER, sujeta a la RLS de web_secciones (migración 079); el check de rol explícito solo da un mensaje más claro que la violación de RLS cruda.';
revoke all on function public.guardar_ficha_destino(bigint, text, text, text[], text[], text, text, text) from public, anon;
grant execute on function public.guardar_ficha_destino(bigint, text, text, text[], text[], text, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
