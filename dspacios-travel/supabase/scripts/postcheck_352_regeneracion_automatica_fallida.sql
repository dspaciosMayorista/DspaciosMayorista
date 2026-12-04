-- Postcheck 352 (solo lectura, UNA consulta; columna estado por control). Esperado: todo OK.
with f as (
  select p.oid, p.prosecdef, p.proconfig, pg_get_function_arguments(p.oid) as args, p.proname, p.prosrc
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('marcar_generacion_fallida','marcar_fallo_inicio_automatico','tarifario_fallo_automatico_reset','tarifario_manifiesto_crear','tarifario_publicacion_avanzar_i','iniciar_generacion_tarifario')
)
select n, control, actual, esperado, case when estado_sql then 'OK' else 'FALLA' end as estado
from (
  select 1 as n, 'armado_paquetes.tarifario_fallo_automatico existe, not null, default false' as control,
         (select coalesce(c.is_nullable, 'FALTA') || '/' || coalesce(c.column_default, 'sin default')
            from information_schema.columns c
           where c.table_schema = 'public' and c.table_name = 'armado_paquetes' and c.column_name = 'tarifario_fallo_automatico') as actual,
         'NO/false' as esperado,
         exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'armado_paquetes' and c.column_name = 'tarifario_fallo_automatico'
                   and c.is_nullable = 'NO' and c.column_default like 'false%') as estado_sql
  union all select 2, 'tarifario_manifiesto.origen_automatico existe, not null, default false',
         (select coalesce(c.is_nullable, 'FALTA') || '/' || coalesce(c.column_default, 'sin default')
            from information_schema.columns c
           where c.table_schema = 'public' and c.table_name = 'tarifario_manifiesto' and c.column_name = 'origen_automatico'),
         'NO/false',
         exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'tarifario_manifiesto' and c.column_name = 'origen_automatico'
                   and c.is_nullable = 'NO' and c.column_default like 'false%') as estado_sql
  union all select 3, 'una sola firma de marcar_generacion_fallida (la vieja de 4 args quedó reemplazada)',
         (select count(*) from f where proname = 'marcar_generacion_fallida')::text, '1',
         (select count(*) from f where proname = 'marcar_generacion_fallida') = 1 as estado_sql
  union all select 4, 'marcar_generacion_fallida tiene 5 parámetros, el 5º con default',
         ((select args from f where proname = 'marcar_generacion_fallida') like '%p_automatico boolean DEFAULT%')::text,
         'true',
         (select args from f where proname = 'marcar_generacion_fallida') like '%p_automatico boolean DEFAULT%' as estado_sql
  union all select 5, 'marcar_generacion_fallida ejecutable por authenticated, no por anon',
         (select has_function_privilege('authenticated', oid, 'execute')::text || '/' || has_function_privilege('anon', oid, 'execute')::text from f where proname = 'marcar_generacion_fallida'),
         'true/false',
         (select has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute') from f where proname = 'marcar_generacion_fallida') as estado_sql
  union all select 6, 'una sola firma de tarifario_manifiesto_crear (la de 10 args quedó reemplazada), con p_automatico',
         (select count(*) from f where proname = 'tarifario_manifiesto_crear')::text || '/' || (select (args like '%p_automatico boolean DEFAULT%')::text from f where proname = 'tarifario_manifiesto_crear'),
         '1/true',
         (select count(*) from f where proname = 'tarifario_manifiesto_crear') = 1
           and (select args like '%p_automatico boolean DEFAULT%' from f where proname = 'tarifario_manifiesto_crear') as estado_sql
  union all select 7, 'tarifario_manifiesto_crear ejecutable por authenticated, no por anon',
         (select has_function_privilege('authenticated', oid, 'execute')::text || '/' || has_function_privilege('anon', oid, 'execute')::text from f where proname = 'tarifario_manifiesto_crear'),
         'true/false',
         (select has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute') from f where proname = 'tarifario_manifiesto_crear') as estado_sql
  union all select 8, 'tarifario_publicacion_avanzar_i sigue existiendo (redefinida, misma firma) y no ejecutable por anon/authenticated (solo vía tarifario_publicacion_avanzar)',
         (select count(*) from f where proname = 'tarifario_publicacion_avanzar_i'
            and not (has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute')))::text,
         '1',
         (select count(*) from f where proname = 'tarifario_publicacion_avanzar_i'
            and not (has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute'))) = 1 as estado_sql
  union all select 9, 'tarifario_fallo_automatico_reset no ejecutable por public/anon/authenticated (solo vía trigger)',
         (select count(*) from f where proname = 'tarifario_fallo_automatico_reset'
            and (has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute')))::text,
         '0',
         (select count(*) from f where proname = 'tarifario_fallo_automatico_reset'
            and (has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute'))) = 0 as estado_sql
  union all select 10, 'trigger tarifario_fallo_automatico_reset_trg presente sobre armado_paquetes',
         (exists (select 1 from pg_trigger where not tgisinternal and tgname = 'tarifario_fallo_automatico_reset_trg' and tgrelid = 'public.armado_paquetes'::regclass))::text,
         'true',
         exists (select 1 from pg_trigger where not tgisinternal and tgname = 'tarifario_fallo_automatico_reset_trg' and tgrelid = 'public.armado_paquetes'::regclass) as estado_sql
  union all select 11, 'ningún paquete activo queda con tarifario_fallo_automatico=true SIN tarifario_error (el aviso siempre tiene motivo)',
         (select count(*) from public.armado_paquetes where activo and tarifario_fallo_automatico and coalesce(trim(tarifario_error), '') = '')::text,
         '0',
         (select count(*) from public.armado_paquetes where activo and tarifario_fallo_automatico and coalesce(trim(tarifario_error), '') = '') = 0 as estado_sql
  union all select 12, 'ningún paquete con tarifario_estado=''listo'' queda con tarifario_fallo_automatico=true (el trigger la apaga siempre junto con ''listo'')',
         (select count(*) from public.armado_paquetes where tarifario_estado = 'listo' and tarifario_fallo_automatico)::text,
         '0',
         (select count(*) from public.armado_paquetes where tarifario_estado = 'listo' and tarifario_fallo_automatico) = 0 as estado_sql
  union all select 13, 'marcar_fallo_inicio_automatico presente (4 argumentos: paquete, error, generación y revisión OBSERVADAS), ejecutable por authenticated, no por anon',
         (select count(*) from f where proname = 'marcar_fallo_inicio_automatico')::text || '/' ||
         (select (args like '%p_generacion_observada bigint%' and args like '%p_revision_observada bigint%')::text from f where proname = 'marcar_fallo_inicio_automatico') || '/' ||
         (select has_function_privilege('authenticated', oid, 'execute')::text || '/' || has_function_privilege('anon', oid, 'execute')::text from f where proname = 'marcar_fallo_inicio_automatico'),
         '1/true/true/false',
         (select count(*) from f where proname = 'marcar_fallo_inicio_automatico') = 1
           and (select args like '%p_generacion_observada bigint%' and args like '%p_revision_observada bigint%' from f where proname = 'marcar_fallo_inicio_automatico')
           and (select has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute') from f where proname = 'marcar_fallo_inicio_automatico') as estado_sql
  union all select 16, 'marcar_fallo_inicio_automatico solo actúa si la generación Y la revisión VIGENTES siguen siendo las observadas (nunca pisa una generación posterior: en curso, ya publicada, o invalidada por un cambio de fuente ajeno)',
         ((select prosrc from f where proname = 'marcar_fallo_inicio_automatico') like '%tarifario_generacion = p_generacion_observada%'
           and (select prosrc from f where proname = 'marcar_fallo_inicio_automatico') like '%tarifario_revision_fuente = p_revision_observada%')::text,
         'true',
         (select prosrc from f where proname = 'marcar_fallo_inicio_automatico') like '%tarifario_generacion = p_generacion_observada%'
           and (select prosrc from f where proname = 'marcar_fallo_inicio_automatico') like '%tarifario_revision_fuente = p_revision_observada%' as estado_sql
  union all select 14, 'tarifario_publicacion_avanzar_i trae el candado de la fase ''limpiando'' (un fallo de limpieza no debe tocar armado_paquetes)',
         ((select prosrc from f where proname = 'tarifario_publicacion_avanzar_i') like '%c.estado <> ''limpiando''%')::text,
         'true',
         (select prosrc from f where proname = 'tarifario_publicacion_avanzar_i') like '%c.estado <> ''limpiando''%' as estado_sql
  union all select 15, 'ningún paquete activo con un fallo de limpieza (cola en ''fallida'' tras estar ''limpiando'') quedó con tarifario_fallo_automatico=true por esa sola razón — informativo: cuenta colas fallidas que siguen apuntando a una generación YA publicada (tarifario_generacion_publicada no nulo), que es la firma de un fallo de limpieza posterior a una activación exitosa',
         (select count(*) from public.tarifario_publicacion_cola q join public.armado_paquetes ap on ap.id = q.paquete_id
            where q.estado = 'fallida' and ap.tarifario_generacion_publicada = q.generacion and ap.tarifario_fallo_automatico)::text,
         '0',
         (select count(*) from public.tarifario_publicacion_cola q join public.armado_paquetes ap on ap.id = q.paquete_id
            where q.estado = 'fallida' and ap.tarifario_generacion_publicada = q.generacion and ap.tarifario_fallo_automatico) = 0 as estado_sql
  union all select 17, 'iniciar_generacion_tarifario conserva su firma/returns de siempre (181) y sigue ejecutable solo por authenticated',
         (select count(*) from f where proname = 'iniciar_generacion_tarifario')::text || '/' ||
         (select has_function_privilege('authenticated', oid, 'execute')::text || '/' || has_function_privilege('anon', oid, 'execute')::text from f where proname = 'iniciar_generacion_tarifario'),
         '1/true/false',
         (select count(*) from f where proname = 'iniciar_generacion_tarifario') = 1
           and (select has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute') from f where proname = 'iniciar_generacion_tarifario') as estado_sql
  union all select 18, 'iniciar_generacion_tarifario observa generación/revisión DENTRO de su propia operación (antes del UPDATE) y adjunta "antes=" al detail si el intento falla, preservando SQLSTATE/mensaje originales',
         ((select prosrc from f where proname = 'iniciar_generacion_tarifario') like '%into v_gen_antes, v_rev_antes%'
           and (select prosrc from f where proname = 'iniciar_generacion_tarifario') like '%format(''antes=%,%''%'
           and (select prosrc from f where proname = 'iniciar_generacion_tarifario') like '%get stacked diagnostics v_sqlstate = returned_sqlstate%'
           and (select prosrc from f where proname = 'iniciar_generacion_tarifario') like '%errcode = v_sqlstate%')::text,
         'true',
         (select prosrc from f where proname = 'iniciar_generacion_tarifario') like '%into v_gen_antes, v_rev_antes%'
           and (select prosrc from f where proname = 'iniciar_generacion_tarifario') like '%format(''antes=%,%''%'
           and (select prosrc from f where proname = 'iniciar_generacion_tarifario') like '%get stacked diagnostics v_sqlstate = returned_sqlstate%'
           and (select prosrc from f where proname = 'iniciar_generacion_tarifario') like '%errcode = v_sqlstate%' as estado_sql
  union all select 19, 'iniciar_generacion_tarifario: sin "antes" observado (paquete no encontrado) relanza con RAISE desnudo — nunca reconstruye la excepción a mano',
         ((select prosrc from f where proname = 'iniciar_generacion_tarifario') like '%is null or v_rev_antes is null then%raise;%')::text,
         'true',
         (select prosrc from f where proname = 'iniciar_generacion_tarifario') like '%is null or v_rev_antes is null then%raise;%' as estado_sql
) q order by n;
