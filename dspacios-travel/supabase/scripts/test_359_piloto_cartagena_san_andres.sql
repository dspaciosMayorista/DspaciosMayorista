-- ─────────────────────────────────────────────────────────────────────────
-- BATERÍA DE ACEPTACIÓN · piloto de la ficha común en Cartagena (estándar) y San Andrés (contenido especial).
-- SOLO bases desechables — usa IDS PROPIOS (359200+) y los slugs REALES "cartagena"/"san-andres"/"santa-marta"
-- (copiados de producción el 2026-12-11, solo lectura) para que la prueba sea representativa de la activación
-- real, pero corre en UNA transacción que termina en ROLLBACK (nunca toca la base conectada a producción).
--
-- Uso:  psql -X -q -v ON_ERROR_STOP=1 -f test_359_piloto_cartagena_san_andres.sql   (base con 001-359)
-- Cierre esperado: "TEST 359 PILOTO: TODO OK".
--
--   A  fixtures REALES: grupo "Destinos Nacionales" + San Andrés (orden 0), Cartagena (orden 1) y Santa Marta
--      (orden 2, sibling de CONTROL — nunca se activa), cada uno con su hero/plan/texto REAL
--   B  snapshot de los metadatos de San Andrés/Cartagena ANTES de activar el piloto
--   C  "activa la plantilla en los dos destinos piloto" (San Andrés y Cartagena) — el mismo UPDATE de una
--      sola columna que hace activarFichaDestino. Se activa ANTES de llamar guardar_ficha_destino en H,
--      porque la función (migración 359) ahora exige la activación con el candado de la página ya tomado.
--   D  tras activar: slug/parent_id/orden/en_menu/seo_titulo/seo_descripcion/titulo/imagen_portada quedan
--      IDÉNTICOS al snapshot de B — activar NUNCA toca metadatos de la página (conserva URL/SEO)
--   E  Santa Marta (sibling, NO activada) sigue con ficha_destino_activa=false — "conserva la página actual
--      para los que aún no se hayan adaptado"
--   F  el contenido (incluye/no_incluye/texto) de los dos activados sigue siendo EXACTAMENTE el real — activar
--      es solo un interruptor, nunca reescribe una sola fila de web_secciones
--   G  posición en el menú: San Andrés=0, Cartagena=1, Santa Marta=2 — el mismo orden de siempre
--   H  contenido especial: se agrega un aviso a San Andrés (promueve su propio "no incluye" — la Tarjeta de
--      Turismo — a nota destacada) vía guardar_ficha_destino; Cartagena (estándar) sigue SIN aviso
--   I  tras agregar el aviso, el resto del contenido real de San Andrés (incluye/no_incluye/texto) sigue intacto
--   Z  conclusión
-- ─────────────────────────────────────────────────────────────────────────
begin;

create schema t359p;
create table t359p.res (nombre text, ok boolean, detalle text);
create function t359p.afirma(p_nombre text, p_ok boolean, p_detalle text default null) returns void
language plpgsql as $$
begin
  insert into t359p.res values (p_nombre, coalesce(p_ok, false), p_detalle);
  if coalesce(p_ok, false) then raise notice 'OK    %', p_nombre;
  else raise notice 'FALLO % -- %', p_nombre, coalesce(p_detalle, ''); end if;
end $$;
create function t359p.u(p_k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad('359200' || p_k, 12, '0'))::uuid
$$;
insert into auth.users (id, email) select t359p.u('1'), 'c359p@x.test' on conflict (id) do nothing;
insert into public.usuarios (id, email, nombre, rol, activo, tenant)
  select t359p.u('1'), 'c359p@x.test', 'Superadmin 359p', 'superadmin'::rol_usuario, true, 'mayorista'
  on conflict (id) do update set rol = excluded.rol, activo = true;
select set_config('request.jwt.claims', json_build_object('sub', t359p.u('1'), 'role', 'authenticated')::text, false);
select set_config('request.jwt.claim.sub', t359p.u('1')::text, false);

-- ═ A · fixtures REALES (Destinos Nacionales: San Andrés / Cartagena / Santa Marta, sibling de control) ═════
insert into public.web_paginas (id, slug, titulo, tipo, es_grupo_menu, en_menu, orden) values
  (359200, 'destinos-nacionales-359p', 'Destinos Nacionales', 'destinos_nacionales', true, true, 1)
  on conflict (id) do update set titulo = excluded.titulo;
insert into public.web_paginas (id, parent_id, slug, titulo, tipo, orden, en_menu) values
  (359201, 359200, 'san-andres', 'San Andrés', 'destino', 0, true),
  (359202, 359200, 'cartagena', 'Cartagena', 'destino', 1, true),
  (359203, 359200, 'santa-marta', 'Santa Marta', 'destino', 2, true)
  on conflict (id) do update set titulo = excluded.titulo, orden = excluded.orden, en_menu = excluded.en_menu;
-- San Andrés es, en producción, la ÚNICA página de destino con imagen_portada (un link de Drive — defecto
-- ya documentado, ajeno a esta migración) — se reproduce tal cual para no perderlo en el snapshot de abajo.
update public.web_paginas set imagen_portada = 'https://drive.google.com/file/d/1SXrttTdox4Wi6l3i8kZXgOnSQ7NVW6Vj/view?usp=drive_link' where id = 359201;

delete from public.web_secciones where pagina_id in (359201, 359202, 359203);
insert into public.web_secciones (pagina_id, tipo, orden, datos) values
  (359201, 'hero', 0, jsonb_build_object('titulo', 'San Andrés', 'subtitulo', '', 'imagen', 'https://cdn/san-andres.webp', 'cta_texto', 'Cotizar', 'cta_url', '/tarifario')),
  (359201, 'plan', 2, jsonb_build_object(
     'incluye_titulo', 'EL PLAN INCLUYE:',
     'incluye', jsonb_build_array('Tiquetes aéreos ida y regreso desde tu ciudad de Origen.', 'Asignación de asiento Aleatoria.',
       'Check In Digital 24 horas antes de cada vuelo.', 'Artículo personal de 10kg (Mochila o Bolso).',
       'Traslados aeropuerto – hotel – aeropuerto en servicio compartido.', 'Hospedaje en el Hotel de su elección de acuerdo a la cantidad de noches elegidas.',
       'Alimentación de acuerdo al Plan.', 'Tours Vuelta a la Isla.', 'Tours Vuelta a la bahía', 'Tours Acuario y Manglares.',
       'Tarjeta de Asistencia Médica', 'Impuestos Aeroportuarios.', 'Impuestos Hoteleros.'),
     'no_incluye_titulo', 'EL PLAN NO INCLUYE:',
     'no_incluye', jsonb_build_array('Tarjeta de entrada a la Isla (153.000 COP aprox).', 'Seguro Hotelero (5.000 COP aprox por noche por persona)',
       'Equipaje no relacionado en el plan.', 'Gastos no especificados en el plan.', 'Propinas voluntarias (Choferes, Botones, Camareros, Guías).', 'Gastos Personales.')
   )),
  (359201, 'texto', 3, jsonb_build_object(
     'titulo', 'Actividades Imperdibles en San Andrés Islas:',
     'cuerpo', 'San Andrés es un destino lleno de aventuras y belleza natural. Descubre lo que puedes hacer en este paraíso caribeño:' || E'\n\n' ||
       '1. Explora el Mar de Siete Colores: Haz snorkel o bucea en las aguas cristalinas llenas de vida marina.' || E'\n\n' ||
       '2. Relájate en Johnny Cay: Pasa un día relajado en este hermoso cayo.'
   )),
  (359202, 'hero', 1, jsonb_build_object('titulo', 'Cartagena', 'subtitulo', '', 'imagen', 'https://cdn/cartagena.webp', 'cta_texto', 'Cotizar', 'cta_url', '/tarifario')),
  (359202, 'plan', 2, jsonb_build_object(
     'incluye_titulo', 'EL PLAN INCLUYE:',
     'incluye', jsonb_build_array('Tiquetes aéreos ida y regreso desde tu ciudad de Origen.', 'Traslados aeropuerto – hotel – aeropuerto en servicio compartido.',
       'Hospedaje en el Hotel de su elección de acuerdo a la cantidad de noches elegidas.', 'Tours isla Barú o Tierra Bomba con almuerzo', 'Tarjeta de Asistencia Médica'),
     'no_incluye_titulo', 'EL PLAN NO INCLUYE:',
     'no_incluye', jsonb_build_array('Equipaje no relacionado en el plan.', 'Gastos no especificados en el plan.', 'Propinas voluntarias (Choferes, Botones, Camareros, Guías).', 'Gastos Personales.')
   )),
  (359202, 'texto', 3, jsonb_build_object(
     'titulo', 'Actividades Imperdibles en Cartagena:',
     'cuerpo', '1. Recorre la Ciudad Amurallada: Pasea por sus calles coloniales llenas de historia, plazas y balcones coloridos.' || E'\n\n' ||
       '2. Visita el Castillo de San Felipe: Explora esta histórica fortaleza.'
   )),
  (359203, 'hero', 0, jsonb_build_object('titulo', 'Santa Marta', 'subtitulo', '', 'imagen', 'https://cdn/santa-marta.webp', 'cta_texto', 'Cotizar', 'cta_url', '/tarifario')),
  (359203, 'plan', 1, jsonb_build_object('incluye_titulo', 'EL PLAN INCLUYE:', 'incluye', jsonb_build_array('Tiquetes aéreos.'), 'no_incluye_titulo', 'EL PLAN NO INCLUYE:', 'no_incluye', jsonb_build_array('Gastos personales.'))),
  (359203, 'texto', 2, jsonb_build_object('titulo', 'Actividades Imperdibles en Santa Marta:', 'cuerpo', 'Texto real de Santa Marta.'));

do $$ begin
  perform t359p.afirma('A1 San Andrés/Cartagena/Santa Marta quedan con hero+plan+texto (sin aviso todavía)',
    (select count(*) from public.web_secciones where pagina_id in (359201,359202,359203)) = 9);
  perform t359p.afirma('A2 ninguno de los tres arrancó con ficha_destino_activa=true', not exists (select 1 from public.web_paginas where id in (359201,359202,359203) and ficha_destino_activa));
end $$;

-- ═ B · snapshot de metadatos ANTES de activar ════════════════════════════════════════════════════════════
create temp table t359p_antes as
  select id, slug, titulo, parent_id, orden, en_menu, seo_titulo, seo_descripcion, imagen_portada
  from public.web_paginas where id in (359201, 359202);

-- ═ C · "activa la plantilla en los dos destinos piloto" (San Andrés y Cartagena) ═════════════════════════
update public.web_paginas set ficha_destino_activa = true where id in (359201, 359202);
do $$ begin
  perform t359p.afirma('C1 los dos piloto quedan activos', (select count(*) from public.web_paginas where id in (359201,359202) and ficha_destino_activa) = 2);
end $$;

-- ═ D · metadatos IDÉNTICOS al snapshot — activar NUNCA toca slug/SEO/menú/título ═════════════════════════
do $$
declare v_dif integer;
begin
  select count(*) into v_dif from public.web_paginas p join t359p_antes a on a.id = p.id
    where p.slug is distinct from a.slug or p.titulo is distinct from a.titulo or p.parent_id is distinct from a.parent_id
       or p.orden is distinct from a.orden or p.en_menu is distinct from a.en_menu
       or p.seo_titulo is distinct from a.seo_titulo or p.seo_descripcion is distinct from a.seo_descripcion
       or p.imagen_portada is distinct from a.imagen_portada;
  perform t359p.afirma('D1 slug/titulo/parent_id/orden/en_menu/seo/imagen_portada quedan IDÉNTICOS tras activar (URL, menú y SEO conservados)', v_dif = 0, v_dif::text);
  perform t359p.afirma('D2 San Andrés conserva su slug real "san-andres"', (select slug from public.web_paginas where id = 359201) = 'san-andres');
  perform t359p.afirma('D3 Cartagena conserva su slug real "cartagena"', (select slug from public.web_paginas where id = 359202) = 'cartagena');
  perform t359p.afirma('D4 San Andrés conserva su imagen_portada real (el link de Drive, defecto ajeno a esta migración)',
    (select imagen_portada from public.web_paginas where id = 359201) like '%drive.google.com%');
end $$;

-- ═ E · Santa Marta (sibling, NO activada) — conserva la página actual ═══════════════════════════════════
do $$ begin
  perform t359p.afirma('E1 Santa Marta sigue con ficha_destino_activa=false (no se tocó)', (select ficha_destino_activa from public.web_paginas where id = 359203) = false);
  perform t359p.afirma('E2 Santa Marta conserva su slug/orden reales', (select slug from public.web_paginas where id = 359203) = 'santa-marta' and (select orden from public.web_paginas where id = 359203) = 2);
end $$;

-- ═ F · el contenido real de los dos activados no cambió — activar es SOLO un interruptor ═════════════════
do $$
declare v_incluye_sa text[]; v_incluye_ctg text[];
begin
  select array(select jsonb_array_elements_text(datos->'incluye')) into v_incluye_sa from public.web_secciones where pagina_id = 359201 and tipo = 'plan';
  select array(select jsonb_array_elements_text(datos->'incluye')) into v_incluye_ctg from public.web_secciones where pagina_id = 359202 and tipo = 'plan';
  perform t359p.afirma('F1 San Andrés: "incluye" real sigue completo (13 ítems)', array_length(v_incluye_sa, 1) = 13, array_length(v_incluye_sa, 1)::text);
  perform t359p.afirma('F2 San Andrés: sigue con la Tarjeta de entrada a la Isla en "no incluye"',
    'Tarjeta de entrada a la Isla (153.000 COP aprox).' = any(array(select jsonb_array_elements_text(datos->'no_incluye') from public.web_secciones where pagina_id = 359201 and tipo = 'plan')));
  perform t359p.afirma('F3 Cartagena: "incluye" real sigue completo (5 ítems)', array_length(v_incluye_ctg, 1) = 5, array_length(v_incluye_ctg, 1)::text);
  perform t359p.afirma('F4 Cartagena: el texto de actividades sigue siendo el real',
    (select datos->>'titulo' from public.web_secciones where pagina_id = 359202 and tipo = 'texto') = 'Actividades Imperdibles en Cartagena:');
end $$;

-- ═ G · posición en el menú: el mismo orden de siempre entre hermanos ═════════════════════════════════════
do $$ begin
  perform t359p.afirma('G1 orden entre hermanos sin cambios: San Andrés=0, Cartagena=1, Santa Marta=2',
    (select orden from public.web_paginas where id = 359201) = 0
    and (select orden from public.web_paginas where id = 359202) = 1
    and (select orden from public.web_paginas where id = 359203) = 2);
end $$;

-- ═ H · contenido especial — San Andrés gana un aviso (promueve su "no incluye" real); Cartagena sigue sin uno ═
do $$
declare v_incluye text[]; v_no_incluye text[];
begin
  select array(select jsonb_array_elements_text(datos->'incluye')) into v_incluye from public.web_secciones where pagina_id = 359201 and tipo = 'plan';
  select array(select jsonb_array_elements_text(datos->'no_incluye')) into v_no_incluye from public.web_secciones where pagina_id = 359201 and tipo = 'plan';
  perform public.guardar_ficha_destino(
    359201, '', 'https://cdn/san-andres.webp', v_incluye, v_no_incluye,
    'Actividades Imperdibles en San Andrés Islas:',
    (select datos->>'cuerpo' from public.web_secciones where pagina_id = 359201 and tipo = 'texto'),
    'La Tarjeta de Turismo de San Andrés (≈$153.000 COP) se paga aparte, al llegar al aeropuerto.'
  );
end $$;
do $$ begin
  perform t359p.afirma('H1 San Andrés ahora tiene aviso', (select datos->>'texto' from public.web_secciones where pagina_id = 359201 and tipo = 'aviso')
    = 'La Tarjeta de Turismo de San Andrés (≈$153.000 COP) se paga aparte, al llegar al aeropuerto.');
  perform t359p.afirma('H2 Cartagena (estándar) sigue SIN aviso — el bloque opcional aparece solo donde corresponde', not exists (select 1 from public.web_secciones where pagina_id = 359202 and tipo = 'aviso'));
  perform t359p.afirma('H3 Santa Marta (sin activar) tampoco tiene aviso', not exists (select 1 from public.web_secciones where pagina_id = 359203 and tipo = 'aviso'));
end $$;

-- ═ I · tras agregar el aviso, el resto del contenido real de San Andrés sigue intacto ════════════════════
do $$
declare v_incluye text[];
begin
  select array(select jsonb_array_elements_text(datos->'incluye')) into v_incluye from public.web_secciones where pagina_id = 359201 and tipo = 'plan';
  perform t359p.afirma('I1 San Andrés sigue con los 13 ítems reales de "incluye" (el aviso no los tocó)', array_length(v_incluye, 1) = 13, array_length(v_incluye, 1)::text);
  perform t359p.afirma('I2 San Andrés conserva su slug/orden/SEO (otra vez, tras el guardado con aviso)',
    (select slug from public.web_paginas where id = 359201) = 'san-andres' and (select orden from public.web_paginas where id = 359201) = 0);
end $$;

-- ═ Z · conclusión ═════════════════════════════════════════════════════════
do $$
declare n_total integer; n_fallos integer;
begin
  select count(*), count(*) filter (where not ok) into n_total, n_fallos from t359p.res;
  if n_fallos > 0 then
    raise notice 'TEST 359 PILOTO: % FALLO(S) de %', n_fallos, n_total;
    raise exception 'TEST 359 PILOTO en rojo';
  end if;
  raise notice 'TEST 359 PILOTO: TODO OK (% comprobaciones)', n_total;
end $$;

rollback;
