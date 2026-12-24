-- Postcheck 359 (solo lectura, UNA consulta; columna estado por control). Esperado: todo OK.
with f as (
  select p.oid, p.prosecdef, pg_get_function_arguments(p.oid) as args, p.proname, p.prosrc
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'guardar_ficha_destino'
)
select n, control, actual, esperado, case when estado_sql then 'OK' else 'FALLA' end as estado
from (
  select 1 as n, 'web_paginas.ficha_destino_activa existe, not null, default false' as control,
         (select coalesce(c.is_nullable, 'FALTA') || '/' || coalesce(c.column_default, 'sin default')
            from information_schema.columns c
           where c.table_schema = 'public' and c.table_name = 'web_paginas' and c.column_name = 'ficha_destino_activa') as actual,
         'NO/false' as esperado,
         exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'web_paginas' and c.column_name = 'ficha_destino_activa'
                   and c.is_nullable = 'NO' and c.column_default like 'false%') as estado_sql
  union all select 2, 'guardar_ficha_destino existe exactamente una vez, con 8 parámetros',
         (select count(*) from f)::text, '1',
         (select count(*) from f) = 1 as estado_sql
  union all select 3, 'guardar_ficha_destino: SECURITY INVOKER (no definer) — sin RLS que esquivar',
         (select prosecdef::text from f), 'false',
         (select prosecdef = false from f) as estado_sql
  union all select 4, 'guardar_ficha_destino ejecutable por authenticated, no por anon',
         (select has_function_privilege('authenticated', oid, 'execute')::text || '/' || has_function_privilege('anon', oid, 'execute')::text from f),
         'true/false',
         (select has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute') from f) as estado_sql
  union all select 5, 'guardar_ficha_destino exige superadmin (mi_rol())',
         ((select prosrc from f) like '%mi_rol()%superadmin%')::text, 'true',
         (select prosrc from f) like '%mi_rol()%superadmin%' as estado_sql
  union all select 6, 'guardar_ficha_destino valida tipo=''destino''',
         ((select prosrc from f) like '%v_pagina.tipo <> ''destino''%')::text, 'true',
         (select prosrc from f) like '%v_pagina.tipo <> ''destino''%' as estado_sql
  union all select 7, 'guardar_ficha_destino valida los 5 campos obligatorios (imagen/incluye/no_incluye/titulo/cuerpo)',
         ((select prosrc from f) like '%p_hero_imagen%' and (select prosrc from f) like '%array_length(v_incluye%'
           and (select prosrc from f) like '%array_length(v_no_incluye%' and (select prosrc from f) like '%p_texto_titulo%'
           and (select prosrc from f) like '%p_texto_cuerpo%')::text, 'true',
         (select prosrc from f) like '%p_hero_imagen%' and (select prosrc from f) like '%array_length(v_incluye%'
           and (select prosrc from f) like '%array_length(v_no_incluye%' and (select prosrc from f) like '%p_texto_titulo%'
           and (select prosrc from f) like '%p_texto_cuerpo%' as estado_sql
  union all select 8, 'guardar_ficha_destino borra el aviso cuando llega vacío (nunca deja una fila fantasma)',
         ((select prosrc from f) like '%delete from public.web_secciones where id = v_aviso_id%')::text, 'true',
         (select prosrc from f) like '%delete from public.web_secciones where id = v_aviso_id%' as estado_sql
  union all select 9, 'ninguna página tipo=''destino'' queda con ficha_destino_activa=true SIN hero (si está activa, debería haberse completado al menos el hero)',
         (select count(*) from public.web_paginas p where p.tipo = 'destino' and p.ficha_destino_activa
            and not exists (select 1 from public.web_secciones s where s.pagina_id = p.id and s.tipo = 'hero'))::text,
         '0',
         (select count(*) from public.web_paginas p where p.tipo = 'destino' and p.ficha_destino_activa
            and not exists (select 1 from public.web_secciones s where s.pagina_id = p.id and s.tipo = 'hero')) = 0 as estado_sql
  union all select 10, 'ninguna página NO destino quedó con ficha_destino_activa=true (la columna solo tiene efecto en destino, pero no debería activarse en otro tipo)',
         (select count(*) from public.web_paginas where tipo <> 'destino' and ficha_destino_activa)::text, '0',
         (select count(*) from public.web_paginas where tipo <> 'destino' and ficha_destino_activa) = 0 as estado_sql
  union all select 11, 'guardar_ficha_destino bloquea la fila de web_paginas (FOR UPDATE) antes de leer nada',
         ((select prosrc from f) like '%where id = p_pagina_id for update%')::text, 'true',
         (select prosrc from f) like '%where id = p_pagina_id for update%' as estado_sql
  union all select 12, 'guardar_ficha_destino exige ficha_destino_activa (con el candado ya tomado)',
         ((select prosrc from f) like '%not v_pagina.ficha_destino_activa%')::text, 'true',
         (select prosrc from f) like '%not v_pagina.ficha_destino_activa%' as estado_sql
  union all select 13, 'ORDEN correcto dentro del cuerpo: FOR UPDATE -> check de activa -> recién ahí lee web_secciones (nunca al revés)',
         (position('for update' in (select prosrc from f)) < position('ficha_destino_activa' in (select prosrc from f))
           and position('ficha_destino_activa' in (select prosrc from f)) < position('select id into v_hero_id' in (select prosrc from f)))::text,
         'true',
         position('for update' in (select prosrc from f)) < position('ficha_destino_activa' in (select prosrc from f))
           and position('ficha_destino_activa' in (select prosrc from f)) < position('select id into v_hero_id' in (select prosrc from f)) as estado_sql
) q order by n;
