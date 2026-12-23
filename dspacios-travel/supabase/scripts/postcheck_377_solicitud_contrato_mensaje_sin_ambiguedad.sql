-- POSTCHECK · migración 377 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'overload de 2 argumentos (323) sigue existiendo, intacto',
         (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2)
  union all select 2, 'overload de 3 argumentos existe (p_cotizacion_id,p_actor,p_mensaje)',
         (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3)
  union all select 3, 'el overload de 3 argumentos YA NO tiene default en p_mensaje (clave de la 377)',
         (not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3 and proargdefaults is not null))::text, 'true',
         not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3 and proargdefaults is not null)
  union all select 4, 'solo service_role ejecuta el overload de 3 argumentos (permisos preservados)',
         (select has_function_privilege('service_role', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('authenticated', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('anon', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute'))::text, 'true',
         (select has_function_privilege('service_role', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('authenticated', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('anon', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute'))
  union all select 5, 'solo service_role ejecuta el overload de 2 argumentos (permisos preservados, 323 intacta)',
         (select has_function_privilege('service_role', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute')
         and not has_function_privilege('authenticated', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute')
         and not has_function_privilege('anon', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute'))::text, 'true',
         (select has_function_privilege('service_role', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute')
         and not has_function_privilege('authenticated', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute')
         and not has_function_privilege('anon', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute'))
  union all select 6, 'columna mensaje (376) sin cambios', coalesce((select data_type || '/' || is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje'), 'ausente'), 'text/YES',
         coalesce((select data_type = 'text' and is_nullable = 'YES' from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje'), false)
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then '377 CON FALLAS' else '377 CORRECTA' end
order by 1;
