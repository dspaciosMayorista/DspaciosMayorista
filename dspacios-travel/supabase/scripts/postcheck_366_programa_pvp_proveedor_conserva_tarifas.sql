-- POSTCHECK · migración 366 — SOLO LECTURA. UNA sola consulta; la última fila es el veredicto.
with c360 as (select pr.oid, pr.prosrc from pg_proc pr where pr.oid = to_regprocedure('public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)')),
     s364 as (select pr.oid, pr.prosrc from pg_proc pr where pr.oid = to_regprocedure('public.guardar_programa_salidas(bigint,jsonb,jsonb)')),
     h365 as (select pr.oid, pr.prosrc from pg_proc pr where pr.oid = to_regprocedure('public.programa_guardar_hoteles_precio_proveedor(bigint,jsonb,jsonb)')),
c(orden, control, observado, esperado, ok) as (
  select 1, 'categoría: la función conserva ambos juegos (marca 366 y ya no anula neto/pvp según la modalidad)',
         case when (select prosrc from c360) like '%366: AMBOS juegos%' and (select prosrc from c360) not like '%p_modo_matriz <> ''neto'' then null%' then 'sí' else 'no' end, 'sí',
         coalesce((select prosrc like '%366: AMBOS juegos%' and prosrc not like '%p_modo_matriz <> ''neto'' then null%' from c360), false)
  union all select 2, 'salidas: la función conserva ambos juegos (marca 366 y ya no anula neto/tarifa/impuesto con v_pvp)',
         case when (select prosrc from s364) like '%366: AMBOS juegos%' and (select prosrc from s364) not like '%case when v_pvp then null else x.neto_doble end%' then 'sí' else 'no' end, 'sí',
         coalesce((select prosrc like '%366: AMBOS juegos%' and prosrc not like '%case when v_pvp then null else x.neto_doble end%' from s364), false)
  union all select 3, 'hotel: la envoltura ya no anula netos ni precios de venta de la estancia y las noches',
         case when (select prosrc from h365) like '%366: NINGUNA fila%' and (select prosrc from h365) not like '%update public.programa_hotel_precios set neto_sencilla = null%' and (select prosrc from h365) not like '%update public.programa_hotel_noches set pvp_proveedor_sencilla = null%' then 'sí' else 'no' end, 'sí',
         coalesce((select prosrc like '%366: NINGUNA fila%' and prosrc not like '%update public.programa_hotel_precios set neto_sencilla = null%' and prosrc not like '%update public.programa_hotel_noches set pvp_proveedor_sencilla = null%' from h365), false)
  union all select 4, 'permisos: authenticated ejecuta las tres; anon no',
         (select 'authenticated=' || (has_function_privilege('authenticated', a.oid, 'execute') and has_function_privilege('authenticated', b.oid, 'execute') and has_function_privilege('authenticated', d.oid, 'execute'))::text
                 || ' anon=' || (has_function_privilege('anon', a.oid, 'execute') or has_function_privilege('anon', b.oid, 'execute') or has_function_privilege('anon', d.oid, 'execute'))::text from c360 a, s364 b, h365 d), 'authenticated=true anon=false',
         coalesce((select has_function_privilege('authenticated', a.oid, 'execute') and has_function_privilege('authenticated', b.oid, 'execute') and has_function_privilege('authenticated', d.oid, 'execute')
                          and not has_function_privilege('anon', a.oid, 'execute') and not has_function_privilege('anon', b.oid, 'execute') and not has_function_privilege('anon', d.oid, 'execute') from c360 a, s364 b, h365 d), false)
  union all select 5, 'INFO: filas que hoy guardan AMBOS juegos (por diseño tras la 366; no es un fallo)',
         ((select count(*) from public.programa_hotel_precios where (neto_doble is not null or neto_nino is not null) and (pvp_proveedor_doble is not null or pvp_proveedor_nino is not null))
          + (select count(*) from public.programa_salidas where (neto_doble is not null or neto_nino is not null) and (pvp_proveedor_doble is not null or pvp_proveedor_nino is not null))
          + (select count(*) from public.programa_precios where neto is not null and pvp_proveedor is not null))::text, 'cualquiera', true
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then '366 CON FALLAS' else '366 CORRECTA' end
order by 1;
