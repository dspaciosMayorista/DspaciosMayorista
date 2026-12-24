-- POSTCHECK · migración 375 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'columna comision_servicios_infante (numeric(15,2), nullable)', coalesce((select data_type || '/' || is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'comision_servicios_infante'), 'ausente'), 'numeric/YES',
         coalesce((select data_type = 'numeric' and is_nullable = 'YES' from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'comision_servicios_infante'), false)
  union all select 2, 'CHECK de coherencia presente y validado', coalesce((select convalidated::text from pg_constraint where conname = 'aliados_b2b_comision_servicios_infante_chk' and conrelid = 'public.aliados_b2b'::regclass), 'ausente'), 'true',
         coalesce((select convalidated from pg_constraint where conname = 'aliados_b2b_comision_servicios_infante_chk' and conrelid = 'public.aliados_b2b'::regclass), false)
  union all select 3, 'ninguna fila histórica fue modificada (todas siguen NULL hasta que la aplicación reserve)', (select count(*) filter (where comision_servicios_infante is not null)::text from public.aliados_b2b), '0', (select count(*) filter (where comision_servicios_infante is not null) from public.aliados_b2b) = 0
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then '375 CON FALLAS' else '375 CORRECTA' end
order by 1;
