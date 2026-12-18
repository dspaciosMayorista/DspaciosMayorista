-- PREFLIGHT · migración 364 («Precio de venta del proveedor» en SALIDAS) — SOLO LECTURA. UNA sola consulta: pégala completa en el editor SQL de Supabase.
-- BLOQUEA = si falla, no apliques la 364. INFO = te informa, no bloquea.
with f as (
  select to_regprocedure('public.guardar_programa_salidas(bigint,jsonb,jsonb)') as fn,
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz') as col360,
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'programa_salidas' and column_name like 'pvp_proveedor_%') as cols364
), c(orden, control, observado, esperado, nivel, ok) as (
  select 1, 'programas.modo_precio_matriz existe (migración 360)', case when col360 = 1 then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', col360 = 1 from f
  union all select 2, 'guardar_programa_salidas(bigint,jsonb,jsonb) existe (migración 163)', case when fn is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', fn is not null from f
  union all select 3, 'HISTORIAL: ¿la 364 ya está aplicada? (columnas pvp_proveedor_* en programa_salidas)', case when cols364 = 5 then 'YA APLICADA' when cols364 = 0 then 'no aplicada' else 'PARCIAL (' || cols364 || ' de 5)' end, 'no aplicada', 'INFO', cols364 = 0 from f
  union all select 4, 'INFO: programas por salida que ya usan la modalidad de precio de venta (deben ser 0 antes de la 364)', (select count(*)::text from public.programas where modo_precio = 'salida' and modo_precio_matriz = 'pvp_proveedor'), '0', 'INFO',
         not exists (select 1 from public.programas where modo_precio = 'salida' and modo_precio_matriz = 'pvp_proveedor')
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan', '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'NO APLICAR' when exists (select 1 from c where orden = 3 and not ok) then 'YA APLICADA (no repetir)' else 'LISTA PARA APLICAR' end
order by 1;
