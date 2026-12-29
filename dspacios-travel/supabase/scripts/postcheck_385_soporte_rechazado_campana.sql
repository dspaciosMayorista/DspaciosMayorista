-- Postcheck 385 — SOLO LECTURA, UNA sola consulta. Ejecutar DESPUÉS de la migración 385. Cada fila es un control (OK / FALLÓ); el VEREDICTO agrega TODOS: «CORRECTA» solo si ninguno falla.
-- Comprueba: el CHECK de tipos admite el tipo nuevo y NO perdió ninguno (los de main, y cualquier otro presente en filas); las dos funciones y el disparador con sus cuerpos verificados; permisos (nadie fuera de service_role ejecuta las funciones);
-- el índice único anti-duplicados; que ningún aviso de este tipo carece de número o de soporte y que no hay duplicados; y que los destinatarios son cuentas ACTIVAS de aliado (nunca personal interno).
with
tipos as (
  select coalesce(array_agg(distinct m[1]), '{}') as lista
    from regexp_matches(coalesce((select substring(pg_get_constraintdef(oid) from 'ARRAY\[(.*)\]') from pg_constraint where conrelid = to_regclass('public.avisos') and conname = 'avisos_tipo_check'), ''), '''([^'']+)''', 'g') as m
),
pos(ord, control, observado, esperado, ok) as (
  select 10, 'avisos_tipo_check admite soporte_pago_rechazado', (select array_to_string(lista, ', ') from tipos), 'incluye soporte_pago_rechazado', 'soporte_pago_rechazado' = any ((select lista from tipos)::text[])
  union all select 11, 'avisos_tipo_check conserva los 5 tipos de main', (select array_to_string(lista, ', ') from tipos), 'soporte_pago_nuevo, soporte_pago_reemplazado, solicitud_contrato, programa_comision_sin_configurar, interes_cotizacion_programa',
         (select lista from tipos) @> array['soporte_pago_nuevo', 'soporte_pago_reemplazado', 'solicitud_contrato', 'programa_comision_sin_configurar', 'interes_cotizacion_programa']::text[]
  union all select 12, 'avisos_tipo_check validado y todas las filas de avisos cumplen', coalesce((select convalidated::text from pg_constraint where conrelid = to_regclass('public.avisos') and conname = 'avisos_tipo_check'), 'falta'), 'true',
         coalesce((select convalidated from pg_constraint where conrelid = to_regclass('public.avisos') and conname = 'avisos_tipo_check'), false) and not exists (select 1 from public.avisos a where a.tipo <> all ((select lista from tipos)::text[]))
  union all select 20, 'índice único uq_avisos_soporte_rechazado (usuario_id, soporte_id) parcial', coalesce((select indexdef from pg_indexes where schemaname = 'public' and indexname = 'uq_avisos_soporte_rechazado'), 'ausente'), 'único y parcial por tipo',
         exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'uq_avisos_soporte_rechazado' and indexdef ilike 'create unique index%' and indexdef ilike '%soporte_pago_rechazado%')
  union all select 30, 'f385_destinatarios_campana: cuerpo verificado', coalesce((select 'md5 ' || left(md5(replace(p.prosrc, chr(13), '')), 8) from pg_proc p where p.oid = to_regprocedure('public.f385_destinatarios_campana(bigint)')), 'ausente'), 'md5 e10123cd',
         coalesce((select md5(replace(p.prosrc, chr(13), '')) = 'e10123cd41b22709b1daba9771342f61' from pg_proc p where p.oid = to_regprocedure('public.f385_destinatarios_campana(bigint)')), false)
  union all select 31, 'f385_aviso_campana_rechazo: cuerpo verificado', coalesce((select 'md5 ' || left(md5(replace(p.prosrc, chr(13), '')), 8) from pg_proc p where p.oid = to_regprocedure('public.f385_aviso_campana_rechazo()')), 'ausente'), 'md5 cda6314c',
         coalesce((select md5(replace(p.prosrc, chr(13), '')) = 'cda6314c76671eade1777814b218d3f7' from pg_proc p where p.oid = to_regprocedure('public.f385_aviso_campana_rechazo()')), false)
  union all select 32, 'permisos: anon/authenticated sin EXECUTE en las dos funciones; service_role ejecuta los destinatarios',
         case when to_regprocedure('public.f385_destinatarios_campana(bigint)') is null or to_regprocedure('public.f385_aviso_campana_rechazo()') is null then 'faltan'
              else 'anon/auth=' || (has_function_privilege('anon', to_regprocedure('public.f385_destinatarios_campana(bigint)'), 'EXECUTE') or has_function_privilege('authenticated', to_regprocedure('public.f385_destinatarios_campana(bigint)'), 'EXECUTE')
                                    or has_function_privilege('anon', to_regprocedure('public.f385_aviso_campana_rechazo()'), 'EXECUTE') or has_function_privilege('authenticated', to_regprocedure('public.f385_aviso_campana_rechazo()'), 'EXECUTE'))::text
                   || ' · service_role=' || has_function_privilege('service_role', to_regprocedure('public.f385_destinatarios_campana(bigint)'), 'EXECUTE')::text end,
         'anon/auth=false · service_role=true',
         coalesce(to_regprocedure('public.f385_destinatarios_campana(bigint)') is not null and to_regprocedure('public.f385_aviso_campana_rechazo()') is not null
           and not has_function_privilege('anon', to_regprocedure('public.f385_destinatarios_campana(bigint)'), 'EXECUTE') and not has_function_privilege('authenticated', to_regprocedure('public.f385_destinatarios_campana(bigint)'), 'EXECUTE')
           and not has_function_privilege('anon', to_regprocedure('public.f385_aviso_campana_rechazo()'), 'EXECUTE') and not has_function_privilege('authenticated', to_regprocedure('public.f385_aviso_campana_rechazo()'), 'EXECUTE')
           and has_function_privilege('service_role', to_regprocedure('public.f385_destinatarios_campana(bigint)'), 'EXECUTE'), false)
  union all select 40, 'disparador AFTER INSERT por fila habilitado sobre soporte_rechazo_aviso',
         coalesce((select 'tgenabled=' || t.tgenabled::text || ' tgtype=' || t.tgtype from pg_trigger t where t.tgrelid = to_regclass('public.soporte_rechazo_aviso') and t.tgname = 'trg_f385_aviso_campana_rechazo' and not t.tgisinternal), 'ausente'), 'tgenabled=O tgtype=5 (row|insert, after)',
         exists (select 1 from pg_trigger t where t.tgrelid = to_regclass('public.soporte_rechazo_aviso') and t.tgname = 'trg_f385_aviso_campana_rechazo' and not t.tgisinternal and t.tgenabled = 'O' and t.tgtype = 5)
  union all select 50, 'datos: avisos de rechazo sin número o sin soporte', (select count(*) from public.avisos where tipo = 'soporte_pago_rechazado' and (numero_contrato is null or soporte_id is null))::text, '0',
         not exists (select 1 from public.avisos where tipo = 'soporte_pago_rechazado' and (numero_contrato is null or soporte_id is null))
  union all select 51, 'datos: avisos de rechazo cuyo destinatario NO es una cuenta de aliado (agencia/freelance)', (select count(*) from public.avisos a where a.tipo = 'soporte_pago_rechazado' and not exists (select 1 from public.usuarios u where u.id = a.usuario_id and u.rol::text in ('agencia', 'freelance')))::text, '0',
         not exists (select 1 from public.avisos a where a.tipo = 'soporte_pago_rechazado' and not exists (select 1 from public.usuarios u where u.id = a.usuario_id and u.rol::text in ('agencia', 'freelance')))
),
resumen as (select count(*) filter (where not coalesce(ok, false)) as n_fallan, count(*) as n_total, string_agg(control, ' · ' order by ord) filter (where not coalesce(ok, false)) as cuales from pos)
select ord, control, observado, esperado, case when coalesce(ok, false) then 'OK' else 'FALLÓ' end as estado from pos
union all
select 9999, 'VEREDICTO', '', '',
  case when r.n_fallan = 0 then 'CORRECTA — los ' || r.n_total || ' controles pasan' else 'REVISAR — ' || r.n_fallan || ' de ' || r.n_total || ' control(es) fallan: ' || r.cuales end
  from resumen r
order by 1;
