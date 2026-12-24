-- POSTCHECK · migración 365 — SOLO LECTURA. UNA sola consulta; la última fila es el veredicto.
with e as (select pr.oid, pr.prosrc, pr.prosecdef from pg_proc pr where pr.oid = to_regprocedure('public.programa_guardar_hoteles_precio_proveedor(bigint,jsonb,jsonb)')),
     g as (select pr.oid, pr.prosrc from pg_proc pr where pr.oid = to_regprocedure('public.guardar_programa_hoteles(bigint,jsonb)')),
c(orden, control, observado, esperado, ok) as (
  select 1, 'las 5 columnas pvp_proveedor_* existen en CADA tabla (hotel y noches), numeric(15,2)', (select count(*)::text from information_schema.columns where table_schema = 'public' and table_name in ('programa_hotel_precios', 'programa_hotel_noches') and column_name like 'pvp_proveedor_%' and numeric_precision = 15 and numeric_scale = 2), '10',
         (select count(*) = 10 from information_schema.columns where table_schema = 'public' and table_name in ('programa_hotel_precios', 'programa_hotel_noches') and column_name like 'pvp_proveedor_%' and numeric_precision = 15 and numeric_scale = 2)
  union all select 2, 'existen los CHECK de no negativos de ambas tablas', (select count(*)::text from pg_constraint where conname in ('programa_hotel_precios_pvp_proveedor_check', 'programa_hotel_noches_pvp_proveedor_check')), '2',
         (select count(*) = 2 from pg_constraint where conname in ('programa_hotel_precios_pvp_proveedor_check', 'programa_hotel_noches_pvp_proveedor_check'))
  union all select 3, 'el CHECK de noches admite precio de venta (alguno de los 10 valores)', case when (select pg_get_constraintdef(oid) from pg_constraint where conname = 'programa_hotel_noches_alguno_check') like '%pvp_proveedor_doble%' then 'sí' else 'no' end, 'sí',
         coalesce((select pg_get_constraintdef(oid) like '%pvp_proveedor_doble%' from pg_constraint where conname = 'programa_hotel_noches_alguno_check'), false)
  union all select 4, 'guardar_programa_hoteles conserva su firma y guarda pvp_proveedor_*', case when (select prosrc from g) like '%pvp_proveedor_doble%' then 'sí' else 'no' end, 'sí', coalesce((select prosrc like '%pvp_proveedor_doble%' from g), false)
  union all select 5, 'existe la envoltura atómica con la regla (% explícito obligatorio)', case when (select prosrc from e) like '%Indica el porcentaje de comision%' then 'sí' else 'no' end, 'sí', coalesce((select prosrc like '%Indica el porcentaje de comision%' from e), false)
  union all select 6, 'permisos: authenticated ejecuta ambas; anon no', (select 'authenticated=' || (has_function_privilege('authenticated', e.oid, 'execute') and has_function_privilege('authenticated', g.oid, 'execute'))::text || ' anon=' || (has_function_privilege('anon', e.oid, 'execute') or has_function_privilege('anon', g.oid, 'execute'))::text from e, g), 'authenticated=true anon=false',
         coalesce((select has_function_privilege('authenticated', e.oid, 'execute') and has_function_privilege('authenticated', g.oid, 'execute') and not has_function_privilege('anon', e.oid, 'execute') and not has_function_privilege('anon', g.oid, 'execute') from e, g), false)
  union all select 7, 'INFO: filas que conservan AMBOS juegos (por diseño desde la 366; no es un fallo)', (select ((select count(*) from public.programa_hotel_precios where (neto_doble is not null or neto_nino is not null) and (pvp_proveedor_doble is not null or pvp_proveedor_nino is not null)) + (select count(*) from public.programa_hotel_noches where (neto_doble is not null or neto_nino is not null) and (pvp_proveedor_doble is not null or pvp_proveedor_nino is not null)))::text), 'cualquiera', true
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then '365 CON FALLAS' else '365 CORRECTA' end
order by 1;
