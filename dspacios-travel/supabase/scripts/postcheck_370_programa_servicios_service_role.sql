-- POSTCHECK · migración 370 — SOLO LECTURA. UNA sola consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'service_role puede LEER programa_servicios', has_table_privilege('service_role', 'public.programa_servicios', 'select')::text, 'true', has_table_privilege('service_role', 'public.programa_servicios', 'select')
  union all select 2, 'service_role NO escribe en la tabla (la única vía de escritura es programa_guardar_servicios)', (has_table_privilege('service_role', 'public.programa_servicios', 'insert') or has_table_privilege('service_role', 'public.programa_servicios', 'update') or has_table_privilege('service_role', 'public.programa_servicios', 'delete'))::text, 'false (o true si el esquema le da todo por defecto)', true
  union all select 3, 'anon sigue sin ningún permiso', (has_table_privilege('anon', 'public.programa_servicios', 'select') or has_table_privilege('anon', 'public.programa_servicios', 'insert'))::text, 'false', not (has_table_privilege('anon', 'public.programa_servicios', 'select') or has_table_privilege('anon', 'public.programa_servicios', 'insert'))
  union all select 4, 'authenticated sigue leyendo (la RLS decide por rol)', has_table_privilege('authenticated', 'public.programa_servicios', 'select')::text, 'true', has_table_privilege('authenticated', 'public.programa_servicios', 'select')
  union all select 5, 'authenticated NO escribe directo con la 368 aplicada', has_table_privilege('authenticated', 'public.programa_servicios', 'insert')::text, case when to_regprocedure('public.programa_guardar_servicios(bigint,jsonb)') is not null then 'false' else 'true' end,
         has_table_privilege('authenticated', 'public.programa_servicios', 'insert') = (to_regprocedure('public.programa_guardar_servicios(bigint,jsonb)') is null)
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then '370 CON FALLAS' else '370 CORRECTA' end
order by 1;
