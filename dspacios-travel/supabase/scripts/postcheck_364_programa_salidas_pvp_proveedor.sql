-- POSTCHECK · migración 364 — SOLO LECTURA. UNA sola consulta; la última fila es el veredicto.
with p as (
  select pr.oid, pr.prosrc, pr.proconfig from pg_proc pr where pr.oid = to_regprocedure('public.guardar_programa_salidas(bigint,jsonb,jsonb)')
), c(orden, control, observado, esperado, ok) as (
  select 1, 'las 5 columnas pvp_proveedor_* existen en programa_salidas (numeric(15,2))', (select count(*)::text from information_schema.columns where table_schema = 'public' and table_name = 'programa_salidas' and column_name like 'pvp_proveedor_%' and data_type = 'numeric' and numeric_precision = 15 and numeric_scale = 2), '5',
         (select count(*) = 5 from information_schema.columns where table_schema = 'public' and table_name = 'programa_salidas' and column_name like 'pvp_proveedor_%' and data_type = 'numeric' and numeric_precision = 15 and numeric_scale = 2)
  union all select 2, 'existe el CHECK de no negativos', case when exists (select 1 from pg_constraint where conname = 'programa_salidas_pvp_proveedor_no_negativos_check') then 'presente' else 'ausente' end, 'presente',
         exists (select 1 from pg_constraint where conname = 'programa_salidas_pvp_proveedor_no_negativos_check')
  union all select 3, 'la función conserva su firma y entiende modoPrecioProveedor', case when (select prosrc from p) like '%modoPrecioProveedor%' then 'sí' else 'no' end, 'sí', coalesce((select prosrc like '%modoPrecioProveedor%' from p), false)
  union all select 4, 'permisos: authenticated ejecuta; anon y public no', (select 'authenticated=' || has_function_privilege('authenticated', p.oid, 'execute')::text || ' anon=' || has_function_privilege('anon', p.oid, 'execute')::text from p), 'authenticated=true anon=false',
         coalesce((select has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute') from p), false)
  union all select 5, 'INFO: salidas en precio de venta que además conservan neto/tarifa (por diseño desde la 366; no es un fallo)', (select count(*)::text from public.programa_salidas s join public.programas g on g.id = s.programa_id where g.modo_precio_matriz = 'pvp_proveedor' and (s.neto_doble is not null or s.tarifa_doble is not null)), 'cualquiera', true
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then '364 CON FALLAS' else '364 CORRECTA' end
order by 1;
