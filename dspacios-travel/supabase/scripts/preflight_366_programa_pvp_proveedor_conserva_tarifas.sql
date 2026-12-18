-- PREFLIGHT · migración 366 (las dos modalidades conservan sus tarifas) — SOLO LECTURA. UNA sola consulta.
-- BLOQUEA = si falla, no apliques la 366. INFO = te informa, no bloquea.
with f as (
  select to_regprocedure('public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)') as c360,
         to_regprocedure('public.guardar_programa_salidas(bigint,jsonb,jsonb)') as s364,
         to_regprocedure('public.programa_guardar_hoteles_precio_proveedor(bigint,jsonb,jsonb)') as h365,
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'programa_salidas' and column_name like 'pvp_proveedor_%') as cols364
), src as (
  select (select prosrc from pg_proc where oid = f.s364) as s_src, (select prosrc from pg_proc where oid = f.h365) as h_src, (select prosrc from pg_proc where oid = f.c360) as c_src from f
), c(orden, control, observado, esperado, nivel, ok) as (
  select 1, 'la función de la matriz por categoría (360) existe', case when c360 is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', c360 is not null from f
  union all select 2, 'guardar_programa_salidas (364) existe y la 364 está aplicada (5 columnas pvp_proveedor_*)', case when s364 is not null and cols364 = 5 then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', s364 is not null and cols364 = 5 from f
  union all select 3, 'la envoltura de hotel (365) existe', case when h365 is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', h365 is not null from f
  union all select 4, 'HISTORIAL: ¿la 366 ya está aplicada?', case when coalesce(s_src, '') like '%366: AMBOS juegos%' and coalesce(h_src, '') like '%366: NINGUNA fila%' and coalesce(c_src, '') like '%366: AMBOS juegos%' then 'YA APLICADA' when coalesce(s_src, '') like '%366: AMBOS juegos%' or coalesce(h_src, '') like '%366: NINGUNA fila%' or coalesce(c_src, '') like '%366: AMBOS juegos%' then 'PARCIAL' else 'no aplicada' end, 'no aplicada', 'INFO',
         not (coalesce(s_src, '') like '%366: AMBOS juegos%' or coalesce(h_src, '') like '%366: NINGUNA fila%' or coalesce(c_src, '') like '%366: AMBOS juegos%') from src
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan', '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'NO APLICAR' when exists (select 1 from c where orden = 4 and not ok) then 'YA APLICADA (no repetir)' else 'LISTA PARA APLICAR' end
order by 1;
