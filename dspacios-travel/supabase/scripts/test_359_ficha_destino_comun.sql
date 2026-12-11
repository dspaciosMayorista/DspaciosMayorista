-- ─────────────────────────────────────────────────────────────────────────
-- BATERÍA SQL · 359 (ficha común de destino: guardado atómico + activación por página + candado de concurrencia).
-- SOLO bases desechables (CI o local); nunca una base remota. Corre en UNA transacción que termina en
-- ROLLBACK (no deja fixtures ni cambios en la base).
--
-- Uso:  psql -X -q -v ON_ERROR_STOP=1 -f test_359_ficha_destino_comun.sql   (base con 001-359)
-- Cierre esperado: "TEST 359 SQL: TODO OK".
--
-- ⚠️ Límite de PGlite (una sola conexión, ver supabase/scripts/pglite_cadena/README.md): no hay dos
-- sesiones realmente paralelas. La sección N1 reproduce la condición de carrera MANUALMENTE (fuera de
-- la función, con las mismas sentencias "leer → decidir → escribir" que harían dos sesiones sin
-- candado, intercaladas a mano) para demostrar POR QUÉ hace falta el candado. La N2 ejercita la
-- función REAL dos veces, en los DOS órdenes posibles en que un candado por fila podría serializar dos
-- llamadas de verdad simultáneas, y comprueba que en CUALQUIERA de los dos queda exactamente una fila
-- por bloque con el contenido ÍNTEGRO de una sola llamada completa — la garantía real que el candado
-- produce bajo concurrencia genuina, aunque esta batería no reproduce el paralelismo en sí (eso
-- requeriría dos conexiones reales — Docker/CI, no disponible en este equipo).
--
--   A  fixtures: estándar YA ACTIVA (359101, hero+plan+texto), en blanco SIN activar (359102, solo
--      hero), página destino SIN activar (359104, control de la sección C) y página no-destino (359103)
--   B  ACL: anon y el rol venta no ejecutan guardar_ficha_destino (falla por rol, antes de llegar al
--      candado/activación)
--   C  página tipo='destino' pero SIN activar (359104): guardar_ficha_destino la rechaza (mensaje de
--      activación, no de ficha incompleta) y no toca ninguna fila — ni siquiera intenta leer secciones
--   D  se activa 359102 (equivalente a activarFichaDestino desde "Ajustes de la página")
--   E  AHORA que está activa, una ficha incompleta (sin ítems en "incluye") se rechaza por ESE motivo
--      (no por falta de activación) y tampoco toca nada
--   F  359102: guardado completo (sin aviso) CREA hero/plan/texto (orden 0/1/2); hero.titulo sale de
--      web_paginas.titulo; hero.cta_texto/cta_url estandarizados; NO crea aviso
--   G  reapertura: los valores guardados en F se leen de vuelta exactamente iguales
--   H  editar la misma página (nuevo texto + CON aviso): actualiza hero/plan/texto (mismos id) y CREA
--      el aviso (orden 3)
--   I  reapertura tras H: el aviso se lee de vuelta con su texto exacto
--   J  quitar el aviso (guardar con aviso vacío): BORRA la fila; hero/plan/texto quedan intactos
--   K  ATOMICIDAD — fallo forzado REAL en el ÚLTIMO bloque (crear el aviso): la llamada completa
--      (que también cambia texto/incluye) falla COMPLETA — nada de esa llamada queda aplicado
--   L  inmediatamente después, la MISMA llamada sin forzar nada tiene éxito completo
--   M  página que no es tipo 'destino' (359103) se rechaza sin tocar nada
--   N1 CONCURRENCIA — vulnerabilidad: sin el candado (simulado a mano), dos "sesiones" que leen antes
--      de que la otra escriba terminan creando DOS filas tipo='aviso' para la misma página
--   N2 CONCURRENCIA — la función REAL, en los dos órdenes posibles de una serialización por candado:
--      siempre una sola fila por bloque, contenido íntegro de UNA llamada completa, nunca mezclado
--   Z  conclusión: las pruebas fueron concluyentes (conteos de las propias fixtures, no literales)
-- ─────────────────────────────────────────────────────────────────────────
begin;

create schema t359;
create table t359.res (nombre text, ok boolean, detalle text);

create function t359.afirma(p_nombre text, p_ok boolean, p_detalle text default null) returns void
language plpgsql as $$
begin
  insert into t359.res values (p_nombre, coalesce(p_ok, false), p_detalle);
  if coalesce(p_ok, false) then raise notice 'OK    %', p_nombre;
  else raise notice 'FALLO % -- %', p_nombre, coalesce(p_detalle, ''); end if;
end $$;

create function t359.u(p_k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-000000359' || case p_k
    when 'admin' then '001' when 'vent' then '002' else '999' end)::uuid
$$;

-- Ejecuta UNA consulta como el usuario `p_k` (NULL = sin sesión) con el rol de Postgres `p_rol`. Devuelve el texto
-- o 'ERR <sqlstate>'. `set local role` es imprescindible: un superusuario SE SALTA la RLS/los checks de `mi_rol()`.
create function t359.q(p_sql text, p_k text, p_rol text default 'authenticated') returns text
language plpgsql as $$
declare v_res text;
begin
  begin
    perform set_config('request.jwt.claims', case when p_k is null then '' else json_build_object('sub', t359.u(p_k), 'role', p_rol)::text end, true);
    perform set_config('request.jwt.claim.sub', coalesce(t359.u(p_k)::text, ''), true);
    execute format('set local role %I', p_rol);
    execute p_sql into v_res;
  exception when others then
    v_res := 'ERR ' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return v_res;
end $$;

-- ── Usuarios de prueba ──────────────────────────────────────────────────────
insert into auth.users (id, email)
select t359.u(k), 'c359-' || k || '@x.test' from unnest(array['admin','vent']) k
on conflict (id) do nothing;
insert into public.usuarios (id, email, nombre, rol, activo, tenant)
select t359.u('admin'), 'c359-admin@x.test', 'Superadmin 359', 'superadmin'::rol_usuario, true, 'mayorista'
union all select t359.u('vent'), 'c359-vent@x.test', 'Venta 359', 'venta'::rol_usuario, true, 'mayorista'
on conflict (id) do update set rol = excluded.rol, activo = true;

-- El resto de la batería corre como 'admin' (superadmin) salvo B (ACL), que cambia de rol con t359.q() y
-- restaura los claims al salir — por eso se vuelve a fijar el claim de 'admin' justo después de ese bloque.
select set_config('request.jwt.claims', json_build_object('sub', t359.u('admin'), 'role', 'authenticated')::text, false);
select set_config('request.jwt.claim.sub', t359.u('admin')::text, false);

-- ═ A · fixtures ══════════════════════════════════════════════════════════════════════════════════
insert into public.web_paginas (id, slug, titulo, tipo, orden, ficha_destino_activa) values
  (359101, 'cartagena-359', 'Cartagena 359', 'destino', 0, true),
  (359102, 'europa-359', 'Europa 359', 'destino', 1, false),
  (359103, 'nosotros-359', 'Nosotros 359', 'nosotros', 2, false),
  (359104, 'sin-activar-359', 'Sin activar 359', 'destino', 3, false)
on conflict (id) do update set titulo = excluded.titulo, tipo = excluded.tipo, ficha_destino_activa = excluded.ficha_destino_activa;

delete from public.web_secciones where pagina_id in (359101, 359102, 359103, 359104);
insert into public.web_secciones (pagina_id, tipo, orden, datos) values
  (359101, 'hero', 0, jsonb_build_object('titulo', 'Cartagena 359', 'subtitulo', '', 'imagen', 'https://cdn/cartagena.webp', 'cta_texto', 'Cotizar', 'cta_url', '/tarifario')),
  (359101, 'plan', 1, jsonb_build_object('incluye_titulo', 'EL PLAN INCLUYE:', 'incluye', jsonb_build_array('Tiquetes aéreos.'), 'no_incluye_titulo', 'EL PLAN NO INCLUYE:', 'no_incluye', jsonb_build_array('Gastos personales.'))),
  (359101, 'texto', 2, jsonb_build_object('titulo', 'Actividades Imperdibles en Cartagena 359:', 'cuerpo', 'Texto original de actividades.')),
  (359102, 'hero', 0, jsonb_build_object('titulo', 'Europa 359', 'subtitulo', '', 'imagen', '', 'cta_texto', 'Cotizar', 'cta_url', '/tarifario')),
  (359104, 'hero', 0, jsonb_build_object('titulo', 'Sin activar 359', 'subtitulo', '', 'imagen', 'https://cdn/sin-activar.webp', 'cta_texto', 'Cotizar', 'cta_url', '/tarifario'));

do $$ begin
  perform t359.afirma('A1 fixture estándar (activa) tiene 3 secciones', (select count(*) from public.web_secciones where pagina_id = 359101) = 3);
  perform t359.afirma('A2 fixture en blanco (sin activar) tiene solo 1 (hero)', (select count(*) from public.web_secciones where pagina_id = 359102) = 1);
  perform t359.afirma('A3 ninguna de las fixtures de control (359102/359103/359104) arrancó activa', not exists (select 1 from public.web_paginas where id in (359102,359103,359104) and ficha_destino_activa));
end $$;

-- ═ B · ACL: solo superadmin (falla por rol, antes de llegar al candado/activación) ══════════════════
do $$
declare v_res text;
begin
  v_res := t359.q('select public.guardar_ficha_destino(359102, '''', ''https://cdn/x.webp'', array[''A''], array[''B''], ''T'', ''C'', '''')::text', null, 'anon');
  perform t359.afirma('B1 anon no ejecuta guardar_ficha_destino', v_res like 'ERR%', coalesce(v_res, '<null>'));
  v_res := t359.q('select public.guardar_ficha_destino(359102, '''', ''https://cdn/x.webp'', array[''A''], array[''B''], ''T'', ''C'', '''')::text', 'vent');
  perform t359.afirma('B2 el rol venta (autenticado pero no superadmin) no ejecuta guardar_ficha_destino', v_res like 'ERR%', coalesce(v_res, '<null>'));
  perform t359.afirma('B3 ninguno de los dos intentos tocó la página en blanco', (select count(*) from public.web_secciones where pagina_id = 359102) = 1);
end $$;
-- t359.q() limpia los claims de sesión al salir — se vuelve a fijar el de 'admin' antes de seguir.
select set_config('request.jwt.claim.sub', t359.u('admin')::text, false);

-- ═ C · página destino SIN activar: rechazada por activación (no por ficha incompleta), nada tocado ═
do $$
declare v_mensaje text;
begin
  begin
    -- Ficha COMPLETA y válida a propósito: si la rechaza, debe ser por falta de activación, no por datos.
    perform public.guardar_ficha_destino(359104, '', 'https://cdn/sin-activar.webp', array['Incluye.'], array['No incluye.'], 'Título', 'Cuerpo', '');
    v_mensaje := null;
  exception when others then
    v_mensaje := sqlerrm;
  end;
  perform t359.afirma('C1 rechaza por falta de activación (mensaje de "activada", no de campos)', v_mensaje like '%activada%', coalesce(v_mensaje, '<no lanzó nada>'));
  perform t359.afirma('C2 no es el mensaje de ficha incompleta (serían mensajes distintos)', v_mensaje not like '%obligatorio%' and v_mensaje not like '%incluye»%');
  perform t359.afirma('C3 la página sin activar sigue con 1 sola sección (nada se tocó, ni siquiera se llegó a leer secciones)', (select count(*) from public.web_secciones where pagina_id = 359104) = 1);
end $$;

-- ═ D · se activa 359102 (equivalente a activarFichaDestino) ═════════════════════════════════════════
update public.web_paginas set ficha_destino_activa = true where id = 359102;
do $$ begin
  perform t359.afirma('D1 359102 queda activa', (select ficha_destino_activa from public.web_paginas where id = 359102) = true);
end $$;

-- ═ E · AHORA que está activa, una ficha incompleta se rechaza por ESE motivo (no por activación) ════
do $$
declare v_mensaje text;
begin
  begin
    perform public.guardar_ficha_destino(359102, '', 'https://cdn/x.webp', array[]::text[], array['No incluye'], 'Título', 'Cuerpo', '');
    v_mensaje := null;
  exception when others then
    v_mensaje := sqlerrm;
  end;
  perform t359.afirma('E1 rechaza sin ítems en "incluye" (ahora SÍ es el motivo: ya está activa)', v_mensaje like '%incluye%', coalesce(v_mensaje, '<no lanzó nada>'));
  perform t359.afirma('E2 la página en blanco SIGUE con 1 sola sección (nada se tocó)', (select count(*) from public.web_secciones where pagina_id = 359102) = 1);
end $$;

-- ═ F · página activa en blanco: guardado completo SIN aviso ═════════════════════════════════════════
do $$ begin
  perform public.guardar_ficha_destino(359102, '  ', 'https://cdn/europa.webp', array['Tiquetes.', '  ', 'Traslados.'], array['Gastos.'], 'Actividades en Europa 359:', 'Cuerpo de actividades.', '');
end $$;
do $$
declare v_hero jsonb; v_plan jsonb; v_texto jsonb;
begin
  select datos into v_hero from public.web_secciones where pagina_id = 359102 and tipo = 'hero';
  select datos into v_plan from public.web_secciones where pagina_id = 359102 and tipo = 'plan';
  select datos into v_texto from public.web_secciones where pagina_id = 359102 and tipo = 'texto';
  perform t359.afirma('F1 ahora tiene exactamente hero+plan+texto, sin aviso', (select count(*) from public.web_secciones where pagina_id = 359102) = 3);
  perform t359.afirma('F2 hero.titulo sale de web_paginas.titulo, no de un parámetro propio', v_hero->>'titulo' = 'Europa 359', coalesce(v_hero->>'titulo', '<null>'));
  perform t359.afirma('F3 hero.cta_texto/cta_url quedan estandarizados', v_hero->>'cta_texto' = 'Cotizar' and v_hero->>'cta_url' = '/tarifario');
  perform t359.afirma('F4 plan.incluye descarta los ítems en blanco (quedan 2, no 3)', jsonb_array_length(v_plan->'incluye') = 2, (v_plan->'incluye')::text);
  perform t359.afirma('F5 plan.incluye_titulo/no_incluye_titulo estandarizados', v_plan->>'incluye_titulo' = 'EL PLAN INCLUYE:' and v_plan->>'no_incluye_titulo' = 'EL PLAN NO INCLUYE:');
  perform t359.afirma('F6 texto.titulo/cuerpo guardados tal cual', v_texto->>'titulo' = 'Actividades en Europa 359:' and v_texto->>'cuerpo' = 'Cuerpo de actividades.');
  perform t359.afirma('F7 orden queda 0/1/2 para hero/plan/texto',
    (select orden from public.web_secciones where pagina_id = 359102 and tipo = 'hero') = 0
    and (select orden from public.web_secciones where pagina_id = 359102 and tipo = 'plan') = 1
    and (select orden from public.web_secciones where pagina_id = 359102 and tipo = 'texto') = 2);
end $$;

-- ═ G · reapertura: los valores de F se leen de vuelta exactamente iguales ════════════════════════════
do $$
declare v_incluye text[];
begin
  select array(select jsonb_array_elements_text(datos->'incluye')) into v_incluye from public.web_secciones where pagina_id = 359102 and tipo = 'plan';
  perform t359.afirma('G1 incluye se relee en el mismo orden', v_incluye = array['Tiquetes.', 'Traslados.'], array_to_string(v_incluye, '|'));
end $$;

-- ═ H · editar la misma página: cambia hero/plan/texto (MISMOS id) y AGREGA el aviso ══════════════════
create temp table t359_ids_antes as select id, tipo from public.web_secciones where pagina_id = 359102;
do $$ begin
  perform public.guardar_ficha_destino(359102, 'Subtítulo nuevo', 'https://cdn/europa-v2.webp', array['Nuevo incluye.'], array['Nuevo no incluye.'], 'Actividades en Europa 359 (v2):', 'Cuerpo v2.', 'Aviso: requiere visa Schengen.');
end $$;
do $$
declare v_hero jsonb; v_aviso jsonb;
begin
  select datos into v_hero from public.web_secciones where pagina_id = 359102 and tipo = 'hero';
  select datos into v_aviso from public.web_secciones where pagina_id = 359102 and tipo = 'aviso';
  perform t359.afirma('H1 hero/plan/texto conservan el MISMO id (UPDATE, nunca una fila nueva)',
    (select count(*) from public.web_secciones s join t359_ids_antes a on a.id = s.id and a.tipo = s.tipo where s.pagina_id = 359102 and s.tipo in ('hero','plan','texto')) = 3);
  perform t359.afirma('H2 hero.subtitulo/imagen quedaron actualizados', v_hero->>'subtitulo' = 'Subtítulo nuevo' and v_hero->>'imagen' = 'https://cdn/europa-v2.webp');
  perform t359.afirma('H3 el aviso se CREÓ (orden 3), no existía antes', v_aviso is not null and (select orden from public.web_secciones where pagina_id = 359102 and tipo = 'aviso') = 3);
  perform t359.afirma('H4 ahora son exactamente 4 secciones', (select count(*) from public.web_secciones where pagina_id = 359102) = 4);
end $$;

-- ═ I · reapertura tras H: el aviso se lee de vuelta con su texto exacto ══════════════════════════════
do $$ begin
  perform t359.afirma('I1 aviso.texto exacto', (select datos->>'texto' from public.web_secciones where pagina_id = 359102 and tipo = 'aviso') = 'Aviso: requiere visa Schengen.');
end $$;

-- ═ J · quitar el aviso: BORRA la fila; hero/plan/texto quedan intactos ═══════════════════════════════
do $$ begin
  perform public.guardar_ficha_destino(359102, 'Subtítulo nuevo', 'https://cdn/europa-v2.webp', array['Nuevo incluye.'], array['Nuevo no incluye.'], 'Actividades en Europa 359 (v2):', 'Cuerpo v2.', '   ');
end $$;
do $$ begin
  perform t359.afirma('J1 el aviso desapareció (vuelve a ser 3 secciones)', (select count(*) from public.web_secciones where pagina_id = 359102) = 3);
  perform t359.afirma('J2 no quedó ninguna fila tipo=''aviso'' para esta página', not exists (select 1 from public.web_secciones where pagina_id = 359102 and tipo = 'aviso'));
  perform t359.afirma('J3 hero/plan/texto siguen con los valores de H (intactos)',
    (select datos->>'subtitulo' from public.web_secciones where pagina_id = 359102 and tipo = 'hero') = 'Subtítulo nuevo');
end $$;

-- ═ K · ATOMICIDAD — fallo forzado REAL en el ÚLTIMO bloque (crear el aviso) ══════════════════════════
create function t359.forzar_fallo_aviso() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('t359.forzar_fallo_aviso', true), '') = 'on'
     and new.pagina_id = 359102 and new.tipo = 'aviso' then
    raise exception 't359: fallo forzado al crear el aviso' using errcode = '22000';
  end if;
  return new;
end $$;
create trigger t359_forzar_fallo before insert on public.web_secciones
  for each row execute function t359.forzar_fallo_aviso();

create temp table t359_hero_antes as select datos from public.web_secciones where pagina_id = 359102 and tipo = 'hero';
create temp table t359_texto_antes as select datos from public.web_secciones where pagina_id = 359102 and tipo = 'texto';

do $$
declare v_mensaje text;
begin
  perform set_config('t359.forzar_fallo_aviso', 'on', false);
  begin
    perform public.guardar_ficha_destino(359102, 'NO DEBE QUEDAR', 'https://cdn/NO-DEBE-QUEDAR.webp', array['Incluye nuevo (no debe quedar).'], array['No incluye nuevo (no debe quedar).'], 'NO DEBE QUEDAR', 'NO DEBE QUEDAR', 'Este aviso fuerza el fallo.');
    v_mensaje := null;
  exception when others then
    v_mensaje := sqlerrm;
  end;
  perform set_config('t359.forzar_fallo_aviso', '', false);
  perform t359.afirma('K1 la llamada completa LANZÓ (fallo forzado en el aviso, el último bloque)', v_mensaje like '%fallo forzado%', coalesce(v_mensaje, '<no lanzó nada>'));
end $$;
do $$
declare v_hero_ahora jsonb; v_texto_ahora jsonb;
begin
  select datos into v_hero_ahora from public.web_secciones where pagina_id = 359102 and tipo = 'hero';
  select datos into v_texto_ahora from public.web_secciones where pagina_id = 359102 and tipo = 'texto';
  perform t359.afirma('K2 hero NO quedó con el valor nuevo (se revirtió junto con el aviso fallido)',
    v_hero_ahora = (select datos from t359_hero_antes), v_hero_ahora->>'imagen');
  perform t359.afirma('K3 texto NO quedó con el valor nuevo (misma transacción revertida completa)',
    v_texto_ahora = (select datos from t359_texto_antes), v_texto_ahora->>'titulo');
  perform t359.afirma('K4 el aviso NO se creó (la fila que debía fallar, de hecho, no existe)', not exists (select 1 from public.web_secciones where pagina_id = 359102 and tipo = 'aviso'));
  perform t359.afirma('K5 sigue habiendo exactamente 3 secciones (ni una de más ni de menos)', (select count(*) from public.web_secciones where pagina_id = 359102) = 3);
end $$;

-- ═ L · inmediatamente después, la MISMA llamada sin forzar nada tiene éxito completo ═════════════════
do $$ begin
  perform public.guardar_ficha_destino(359102, 'Subtítulo final', 'https://cdn/europa-final.webp', array['Incluye final.'], array['No incluye final.'], 'Título final', 'Cuerpo final', 'Aviso final.');
end $$;
do $$ begin
  perform t359.afirma('L1 tras el fallo forzado, un guardado normal SÍ tiene éxito (el sistema no queda atascado)',
    (select datos->>'imagen' from public.web_secciones where pagina_id = 359102 and tipo = 'hero') = 'https://cdn/europa-final.webp');
  perform t359.afirma('L2 el aviso final SÍ se creó esta vez', (select datos->>'texto' from public.web_secciones where pagina_id = 359102 and tipo = 'aviso') = 'Aviso final.');
  perform t359.afirma('L3 son 4 secciones (hero+plan+texto+aviso)', (select count(*) from public.web_secciones where pagina_id = 359102) = 4);
end $$;

drop trigger t359_forzar_fallo on public.web_secciones;
drop function t359.forzar_fallo_aviso();

-- ═ M · una página que NO es tipo 'destino' se rechaza sin tocar nada ═════════════════════════════════
do $$
declare v_mensaje text;
begin
  begin
    perform public.guardar_ficha_destino(359103, '', 'https://cdn/x.webp', array['A'], array['B'], 'T', 'C', '');
    v_mensaje := null;
  exception when others then
    v_mensaje := sqlerrm;
  end;
  perform t359.afirma('M1 rechaza una página tipo <> destino', v_mensaje like '%no es de tipo Destino%', coalesce(v_mensaje, '<no lanzó nada>'));
  perform t359.afirma('M2 la página 359103 sigue sin ninguna sección (nada se tocó)', not exists (select 1 from public.web_secciones where pagina_id = 359103));
end $$;

-- ═ N1 · CONCURRENCIA — vulnerabilidad SIN candado (simulada a mano): dos "sesiones" que leen antes de
--        que la otra escriba terminan creando DOS filas tipo='aviso' para la misma página ═══════════
-- Fixture propia: página activa con hero/plan/texto YA guardados (como quedaría tras un uso normal),
-- pero SIN ningún aviso todavía — exactamente el escenario "destino sin aviso previo" del pedido.
insert into public.web_paginas (id, slug, titulo, tipo, orden, ficha_destino_activa) values
  (359105, 'concurrencia-359', 'Concurrencia 359', 'destino', 4, true)
  on conflict (id) do update set ficha_destino_activa = true;
delete from public.web_secciones where pagina_id = 359105;
insert into public.web_secciones (pagina_id, tipo, orden, datos) values
  (359105, 'hero', 0, jsonb_build_object('titulo', 'Concurrencia 359', 'subtitulo', '', 'imagen', 'https://cdn/concurrencia.webp', 'cta_texto', 'Cotizar', 'cta_url', '/tarifario')),
  (359105, 'plan', 1, jsonb_build_object('incluye_titulo', 'EL PLAN INCLUYE:', 'incluye', jsonb_build_array('Base.'), 'no_incluye_titulo', 'EL PLAN NO INCLUYE:', 'no_incluye', jsonb_build_array('Base.'))),
  (359105, 'texto', 2, jsonb_build_object('titulo', 'Actividades base', 'cuerpo', 'Cuerpo base.'));

do $$
declare v_a bigint; v_b bigint;
begin
  perform t359.afirma('N1-0 fixture: sin ningún aviso previo', not exists (select 1 from public.web_secciones where pagina_id = 359105 and tipo = 'aviso'));
  -- "Sesión A" lee: no hay fila de aviso todavía.
  select id into v_a from public.web_secciones where pagina_id = 359105 and tipo = 'aviso' limit 1;
  -- "Sesión B" lee ANTES de que A haya escrito nada (la interleaving que un candado evitaría): también ve NULL.
  select id into v_b from public.web_secciones where pagina_id = 359105 and tipo = 'aviso' limit 1;
  perform t359.afirma('N1-1 ambas lecturas, sin candado, ven NULL (ninguna sabe de la otra)', v_a is null and v_b is null);
  -- "Sesión A" escribe, SIN saber de B (v_a era null -> decide INSERT).
  insert into public.web_secciones (pagina_id, tipo, orden, datos) values (359105, 'aviso', 3, jsonb_build_object('texto', 'Aviso de A (sin candado)'));
  -- "Sesión B" escribe, SIN saber de A (v_b TAMBIÉN era null -> también decide INSERT): el bug.
  insert into public.web_secciones (pagina_id, tipo, orden, datos) values (359105, 'aviso', 3, jsonb_build_object('texto', 'Aviso de B (sin candado)'));
  perform t359.afirma('N1-2 BUG reproducido: sin candado quedan DOS filas tipo=''aviso'' para la misma página',
    (select count(*) from public.web_secciones where pagina_id = 359105 and tipo = 'aviso') = 2,
    (select count(*)::text from public.web_secciones where pagina_id = 359105 and tipo = 'aviso'));
end $$;
-- Limpia el estado del bug simulado antes de pasar a N2 (deja solo hero/plan/texto, sin aviso, de nuevo).
delete from public.web_secciones where pagina_id = 359105 and tipo = 'aviso';

-- ═ N2 · CONCURRENCIA — la función REAL (con el candado FOR UPDATE), en los DOS órdenes posibles de
--        una serialización por candado: SIEMPRE una sola fila por bloque, contenido ÍNTEGRO de UNA
--        sola llamada completa, nunca mezclado. Bajo concurrencia genuina, un candado por fila fuerza
--        exactamente una de estas dos secuencias totales — nunca un intercalado parcial. ═════════════
do $$ begin
  perform t359.afirma('N2-0 fixture: sigue sin aviso antes de empezar', not exists (select 1 from public.web_secciones where pagina_id = 359105 and tipo = 'aviso'));
end $$;

-- Orden 1: "A" entra primero, "B" entra después (B es quien termina ganando el estado final).
do $$ begin
  perform public.guardar_ficha_destino(359105, 'Subtítulo A', 'https://cdn/orden1-A.webp', array['Incluye A.'], array['No incluye A.'], 'Título A', 'Cuerpo A', 'Aviso de A');
  perform public.guardar_ficha_destino(359105, 'Subtítulo B', 'https://cdn/orden1-B.webp', array['Incluye B.'], array['No incluye B.'], 'Título B', 'Cuerpo B', 'Aviso de B');
end $$;
do $$
declare v_hero jsonb; v_plan jsonb; v_texto jsonb; v_aviso jsonb;
begin
  select datos into v_hero from public.web_secciones where pagina_id = 359105 and tipo = 'hero';
  select datos into v_plan from public.web_secciones where pagina_id = 359105 and tipo = 'plan';
  select datos into v_texto from public.web_secciones where pagina_id = 359105 and tipo = 'texto';
  select datos into v_aviso from public.web_secciones where pagina_id = 359105 and tipo = 'aviso';
  perform t359.afirma('N2-1 orden A→B: exactamente una fila por bloque (nunca dos)',
    (select count(*) from public.web_secciones where pagina_id = 359105) = 4,
    (select count(*)::text from public.web_secciones where pagina_id = 359105));
  perform t359.afirma('N2-2 orden A→B: el resultado final es ÍNTEGRAMENTE el de B (quien terminó último) — nunca una mezcla',
    v_hero->>'imagen' = 'https://cdn/orden1-B.webp' and v_hero->>'subtitulo' = 'Subtítulo B'
    and v_texto->>'titulo' = 'Título B' and v_texto->>'cuerpo' = 'Cuerpo B'
    and v_aviso->>'texto' = 'Aviso de B'
    and (v_plan->'incluye')::text = '["Incluye B."]');
end $$;

-- Orden 2 (el otro posible bajo un candado real): se reinicia la fixture y se invierte el orden.
delete from public.web_secciones where pagina_id = 359105 and tipo in ('plan','texto','aviso');
update public.web_secciones set datos = jsonb_build_object('titulo', 'Concurrencia 359', 'subtitulo', '', 'imagen', 'https://cdn/concurrencia.webp', 'cta_texto', 'Cotizar', 'cta_url', '/tarifario') where pagina_id = 359105 and tipo = 'hero';
insert into public.web_secciones (pagina_id, tipo, orden, datos) values
  (359105, 'plan', 1, jsonb_build_object('incluye_titulo', 'EL PLAN INCLUYE:', 'incluye', jsonb_build_array('Base.'), 'no_incluye_titulo', 'EL PLAN NO INCLUYE:', 'no_incluye', jsonb_build_array('Base.'))),
  (359105, 'texto', 2, jsonb_build_object('titulo', 'Actividades base', 'cuerpo', 'Cuerpo base.'));

do $$ begin
  -- Esta vez "B" entra primero y "A" entra después (A es quien termina ganando el estado final).
  perform public.guardar_ficha_destino(359105, 'Subtítulo B', 'https://cdn/orden2-B.webp', array['Incluye B.'], array['No incluye B.'], 'Título B', 'Cuerpo B', 'Aviso de B');
  perform public.guardar_ficha_destino(359105, 'Subtítulo A', 'https://cdn/orden2-A.webp', array['Incluye A.'], array['No incluye A.'], 'Título A', 'Cuerpo A', 'Aviso de A');
end $$;
do $$
declare v_hero jsonb; v_texto jsonb; v_aviso jsonb;
begin
  select datos into v_hero from public.web_secciones where pagina_id = 359105 and tipo = 'hero';
  select datos into v_texto from public.web_secciones where pagina_id = 359105 and tipo = 'texto';
  select datos into v_aviso from public.web_secciones where pagina_id = 359105 and tipo = 'aviso';
  perform t359.afirma('N2-3 orden B→A: exactamente una fila por bloque (nunca dos)', (select count(*) from public.web_secciones where pagina_id = 359105) = 4);
  perform t359.afirma('N2-4 orden B→A: el resultado final es ÍNTEGRAMENTE el de A (quien terminó último) — nunca una mezcla',
    v_hero->>'imagen' = 'https://cdn/orden2-A.webp' and v_texto->>'titulo' = 'Título A' and v_aviso->>'texto' = 'Aviso de A');
end $$;

-- ═ Z · conclusión ═════════════════════════════════════════════════════════════════════════
do $$
declare n_total integer; n_fallos integer; n_a integer; n_b integer; n_c integer; n_d integer; n_e integer; n_f integer; n_g integer; n_h integer; n_i integer; n_j integer; n_k integer; n_l integer; n_m integer; n_n1 integer; n_n2 integer;
begin
  select count(*), count(*) filter (where not ok),
         count(*) filter (where nombre like 'A%'), count(*) filter (where nombre like 'B%'), count(*) filter (where nombre like 'C%'),
         count(*) filter (where nombre like 'D%'), count(*) filter (where nombre like 'E%'), count(*) filter (where nombre like 'F%'),
         count(*) filter (where nombre like 'G%'), count(*) filter (where nombre like 'H%'), count(*) filter (where nombre like 'I%'),
         count(*) filter (where nombre like 'J%'), count(*) filter (where nombre like 'K%'), count(*) filter (where nombre like 'L%'),
         count(*) filter (where nombre like 'M%'), count(*) filter (where nombre like 'N1%'), count(*) filter (where nombre like 'N2%')
    into n_total, n_fallos, n_a, n_b, n_c, n_d, n_e, n_f, n_g, n_h, n_i, n_j, n_k, n_l, n_m, n_n1, n_n2 from t359.res;
  perform t359.afirma('Z conclusiva: cada bloque corrió sus comprobaciones (A-M, N1, N2, todos con al menos una)',
    least(n_a, n_b, n_c, n_d, n_e, n_f, n_g, n_h, n_i, n_j, n_k, n_l, n_m, n_n1, n_n2) >= 1,
    format('A=%s B=%s C=%s D=%s E=%s F=%s G=%s H=%s I=%s J=%s K=%s L=%s M=%s N1=%s N2=%s', n_a, n_b, n_c, n_d, n_e, n_f, n_g, n_h, n_i, n_j, n_k, n_l, n_m, n_n1, n_n2));
  select count(*), count(*) filter (where not ok) into n_total, n_fallos from t359.res;
  if n_fallos > 0 then
    raise notice 'TEST 359 SQL: % FALLO(S) de %', n_fallos, n_total;
    raise exception 'TEST 359 SQL en rojo';
  end if;
  raise notice 'TEST 359 SQL: TODO OK (% comprobaciones)', n_total;
end $$;

rollback;
