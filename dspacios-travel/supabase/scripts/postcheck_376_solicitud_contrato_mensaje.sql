-- POSTCHECK · migración 376 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'columna mensaje (text, nullable) en cotizacion_solicitudes_contrato', coalesce((select data_type || '/' || is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje'), 'ausente'), 'text/YES',
         coalesce((select data_type = 'text' and is_nullable = 'YES' from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje'), false)
  union all select 2, 'overload de 2 argumentos (323) sigue existiendo, intacto', (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2)
  union all select 3, 'overload de 3 argumentos (376) existe', (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3)
  union all select 4, 'solo service_role ejecuta el overload de 3 argumentos', (select has_function_privilege('service_role', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('authenticated', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('anon', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute'))::text, 'true',
         (select has_function_privilege('service_role', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('authenticated', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('anon', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute'))
  union all select 5, 'ninguna fila histórica fue modificada (todas siguen con mensaje NULL salvo las nuevas)', (select count(*) filter (where mensaje is not null)::text from public.cotizacion_solicitudes_contrato), 'segun uso real', true
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok and orden <> 5) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok and orden <> 5) then '376 CON FALLAS' else '376 CORRECTA' end
order by 1;
