-- POSTCHECK · migración 367 — SOLO LECTURA. UNA sola consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'existe la tabla programa_servicios con sus 7 columnas', (select count(*)::text from information_schema.columns where table_schema = 'public' and table_name = 'programa_servicios'), '7',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'programa_servicios') = 7
  union all select 2, 'RLS activa', coalesce((select relrowsecurity::text from pg_class where oid = to_regclass('public.programa_servicios')), 'sin tabla'), 'true',
         coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.programa_servicios')), false)
  union all select 3, 'políticas: 2 (lectura y escritura interna) con la 367; 1 (solo lectura) si la 368 ya endureció la tabla', (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'programa_servicios'), '2 (o 1 con la 368)',
         (select count(*) from pg_policies where schemaname = 'public' and tablename = 'programa_servicios') = case when to_regprocedure('public.programa_guardar_servicios(bigint,jsonb)') is not null then 1 else 2 end
  union all select 4, 'anon NO tiene ningún permiso sobre la tabla', (select (has_table_privilege('anon', 'public.programa_servicios', 'select') or has_table_privilege('anon', 'public.programa_servicios', 'insert'))::text), 'false',
         not (has_table_privilege('anon', 'public.programa_servicios', 'select') or has_table_privilege('anon', 'public.programa_servicios', 'insert'))
  union all select 5, 'authenticated lee; escribe (la RLS decide por rol) solo mientras la 368 no esté aplicada', (has_table_privilege('authenticated', 'public.programa_servicios', 'select'))::text || '/' || has_table_privilege('authenticated', 'public.programa_servicios', 'insert')::text, 'true/true (o true/false con la 368)',
         has_table_privilege('authenticated', 'public.programa_servicios', 'select') and has_table_privilege('authenticated', 'public.programa_servicios', 'insert') = (to_regprocedure('public.programa_guardar_servicios(bigint,jsonb)') is null)
  union all select 6, 'los CHECK de origen, modo y margen existen', (select count(*)::text from pg_constraint where conrelid = to_regclass('public.programa_servicios') and contype = 'c'), '3',
         (select count(*) from pg_constraint where conrelid = to_regclass('public.programa_servicios') and contype = 'c') = 3
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then '367 CON FALLAS' else '367 CORRECTA' end
order by 1;
