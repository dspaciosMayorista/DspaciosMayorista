-- PREFLIGHT · migración 365 («Precio de venta del proveedor» en HOTEL + VIGENCIA, estancia incluida y noches adicionales) — SOLO LECTURA. UNA sola consulta.
-- BLOQUEA = si falla, no apliques la 365. INFO = te informa, no bloquea.
with f as (
  select to_regprocedure('public.guardar_programa_hoteles(bigint,jsonb)') as fn,
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz') as col360,
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name in ('programa_hotel_precios', 'programa_hotel_noches') and column_name like 'pvp_proveedor_%') as cols365,
         to_regprocedure('public.programa_guardar_hoteles_precio_proveedor(bigint,jsonb,jsonb)') as envoltura
), c(orden, control, observado, esperado, nivel, ok) as (
  select 1, 'programas.modo_precio_matriz existe (migración 360)', case when col360 = 1 then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', col360 = 1 from f
  union all select 2, 'guardar_programa_hoteles(bigint,jsonb) existe (migraciones 244/252)', case when fn is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', fn is not null from f
  union all select 3, 'las tablas de hotel y de noches existen', (select count(*)::text from information_schema.tables where table_schema = 'public' and table_name in ('programa_hotel_precios', 'programa_hotel_noches')), '2', 'BLOQUEA',
         (select count(*) = 2 from information_schema.tables where table_schema = 'public' and table_name in ('programa_hotel_precios', 'programa_hotel_noches'))
  union all select 4, 'HISTORIAL: ¿la 365 ya está aplicada?', case when cols365 = 10 and envoltura is not null then 'YA APLICADA' when cols365 = 0 and envoltura is null then 'no aplicada' else 'PARCIAL' end, 'no aplicada', 'INFO', cols365 = 0 and envoltura is null from f
  union all select 5, 'INFO: programas por hotel que ya usan la modalidad de precio de venta (deben ser 0 antes de la 365)', (select count(*)::text from public.programas where modo_precio = 'hotel' and modo_precio_matriz = 'pvp_proveedor'), '0', 'INFO',
         not exists (select 1 from public.programas where modo_precio = 'hotel' and modo_precio_matriz = 'pvp_proveedor')
  union all select 6, 'INFO: noches adicionales guardadas con TODOS sus netos en null (la 365 relaja el CHECK; hoy deben ser 0)', (select count(*)::text from public.programa_hotel_noches where neto_sencilla is null and neto_doble is null and neto_triple is null and neto_multiple is null and neto_nino is null), '0', 'INFO',
         not exists (select 1 from public.programa_hotel_noches where neto_sencilla is null and neto_doble is null and neto_triple is null and neto_multiple is null and neto_nino is null)
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan', '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'NO APLICAR' when exists (select 1 from c where orden = 4 and not ok) then 'YA APLICADA (no repetir)' else 'LISTA PARA APLICAR' end
order by 1;
