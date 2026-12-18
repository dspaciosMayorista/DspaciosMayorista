-- POSTCHECK · migración 360 (matriz de Programas: modalidad "Precio de venta del proveedor") — SOLO LECTURA, UNA consulta
-- (control · observado · esperado · veredicto). Pégala completa justo DESPUÉS de aplicar la 360 y ANTES de desplegar el código.
-- Los controles 3 y 4 describen el estado INMEDIATO a la migración; si ya hay programas en 'pvp_proveedor' salen REVISAR, no FALLA (es uso legítimo).
with c(orden, control, observado, esperado, nivel, ok) as (
  select 1, 'programas.modo_precio_matriz: NOT NULL, default ''neto'', CHECK (neto, pvp_proveedor)',
         case when coalesce((select is_nullable = 'NO' and column_default = '''neto''::text' from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz'), false) and exists (select 1 from pg_constraint where conname = 'programas_modo_precio_matriz_check') then 'cumple' else 'NO cumple' end,
         'cumple', 'BLOQUEA', coalesce((select is_nullable = 'NO' and column_default = '''neto''::text' from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz'), false) and exists (select 1 from pg_constraint where conname = 'programas_modo_precio_matriz_check')
  union all select 2, 'programa_precios.pvp_proveedor: numeric NULLABLE con CHECK no negativo',
         case when coalesce((select is_nullable = 'YES' and data_type = 'numeric' from information_schema.columns where table_schema = 'public' and table_name = 'programa_precios' and column_name = 'pvp_proveedor'), false) and exists (select 1 from pg_constraint where conname = 'programa_precios_pvp_proveedor_no_negativo') then 'cumple' else 'NO cumple' end,
         'cumple', 'BLOQUEA', coalesce((select is_nullable = 'YES' and data_type = 'numeric' from information_schema.columns where table_schema = 'public' and table_name = 'programa_precios' and column_name = 'pvp_proveedor'), false) and exists (select 1 from pg_constraint where conname = 'programa_precios_pvp_proveedor_no_negativo')
  union all select 3, 'programas fuera de la modalidad histórica ''neto'' (0 justo tras la migración)',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz') then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.programas where modo_precio_matriz is distinct from ''neto''', false, true, '')))[1]::text else 'n/a' end,
         '0', 'INFO', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz') then ((xpath('/row/n/text()', query_to_xml('select count(*) as n from public.programas where modo_precio_matriz is distinct from ''neto''', false, true, '')))[1]::text) = '0' else false end
  union all select 4, 'filas de programa_precios con pvp_proveedor ya cargado (0 justo tras la migración)',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programa_precios' and column_name = 'pvp_proveedor') then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.programa_precios where pvp_proveedor is not null', false, true, '')))[1]::text else 'n/a' end,
         '0', 'INFO', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programa_precios' and column_name = 'pvp_proveedor') then ((xpath('/row/n/text()', query_to_xml('select count(*) as n from public.programa_precios where pvp_proveedor is not null', false, true, '')))[1]::text) = '0' else false end
  union all select 5, 'la 355 sigue presente (atómica y registrar de programa) y registrar_comision_b2b_reserva (205) intacta',
         case when to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)') is not null and to_regprocedure('public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)') is not null and to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null then 'presentes' else 'ausentes' end,
         'presentes', 'BLOQUEA', to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)') is not null and to_regprocedure('public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)') is not null and to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null
  union all select 6, 'programa_guardar_matriz_atomica: SECURITY DEFINER; ejecutan authenticated y no anon',
         case when coalesce((select prosecdef from pg_proc where oid = to_regprocedure('public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)')), false)
                and coalesce(has_function_privilege('authenticated', to_regprocedure('public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)'), 'execute'), false)
                and not coalesce(has_function_privilege('anon', to_regprocedure('public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)'), 'execute'), true) then 'cumple' else 'NO cumple' end,
         'cumple', 'BLOQUEA',
         coalesce((select prosecdef from pg_proc where oid = to_regprocedure('public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)')), false)
                and coalesce(has_function_privilege('authenticated', to_regprocedure('public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)'), 'execute'), false)
                and not coalesce(has_function_privilege('anon', to_regprocedure('public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)'), 'execute'), true)
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan', '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'FALLA' else 'CORRECTA' end
order by 1;
