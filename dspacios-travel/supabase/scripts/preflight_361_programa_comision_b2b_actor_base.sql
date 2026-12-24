-- PREFLIGHT · migración 361 (comisión B2B de Programas: actor/tenant + evidencia de base) — SOLO LECTURA.
-- UNA sola consulta: pégala completa en el editor SQL de Supabase. Devuelve una fila por control con
-- control · observado · esperado · veredicto, y al final el VEREDICTO GLOBAL.
-- BLOQUEA = si falla, no apliques la 361. INFO = te informa el historial, no bloquea.
with f as (
  select to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)') as atomica,
         to_regprocedure('public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)') as registrar
), src as (
  select (select prosrc from pg_proc where oid = f.atomica) as atomica_src from f
), cols as (
  select count(*) as n from information_schema.columns
   where table_schema = 'public'
     and ((table_name = 'programas' and column_name = 'pct_participacion_b2b')
       or (table_name = 'aliados_b2b' and column_name in ('programa_id', 'programa_pct_proveedor', 'programa_pct_participacion')))
), c(orden, control, observado, esperado, nivel, ok) as (
  select 1, '355 aplicada: programa_crear_venta_b2b_atomica existe', case when f.atomica is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', f.atomica is not null from f
  union all select 2, '355 aplicada: registrar_comision_b2b_programa existe', case when f.registrar is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', f.registrar is not null from f
  union all select 3, '355 aplicada: 4 columnas (programas.pct_participacion_b2b, aliados_b2b.programa_id/_pct_proveedor/_pct_participacion)', cols.n::text, '4', 'BLOQUEA', cols.n = 4 from cols
  union all select 4, '355 aplicada: avisos admite programa_comision_sin_configurar',
         coalesce((select case when pg_get_constraintdef(oid) like '%programa_comision_sin_configurar%' then 'admite' else 'no admite' end from pg_constraint where conname = 'avisos_tipo_check'), 'sin constraint'), 'admite', 'BLOQUEA',
         coalesce((select pg_get_constraintdef(oid) like '%programa_comision_sin_configurar%' from pg_constraint where conname = 'avisos_tipo_check'), false)
  union all select 5, 'registrar_comision_b2b_reserva (205, tarifario/paquetes) existe y la 361 no la toca', case when to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null
  union all select 6, 'HISTORIAL: ¿la 361 ya está aplicada? (la atómica ya compara el tenant del actor)',
         case when s.atomica_src like '%v_tenant_actor is distinct from p_tenant%' then 'YA APLICADA' else 'no aplicada' end, 'no aplicada', 'INFO',
         coalesce(s.atomica_src, '') not like '%v_tenant_actor is distinct from p_tenant%' from src s
  union all select 7, 'HISTORIAL: ¿la 360 (matriz con precio de venta del proveedor) está aplicada? (la 361 no depende de ella)',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz') then 'aplicada' else 'no aplicada' end, 'cualquiera', 'INFO', true
  union all select 8, 'DATOS: comisiones de Programa en $0 con % del proveedor > 0 (posible aprobación silenciosa de la 355)',
         case when (select n from cols) = 4
              then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.aliados_b2b where programa_id is not null and comision_valor = 0 and coalesce(programa_pct_proveedor,0) > 0 and coalesce(programa_pct_participacion,0) > 0', false, true, '')))[1]::text
              else 'n/a (355 no aplicada)' end,
         '0', 'INFO',
         case when (select n from cols) = 4
              then ((xpath('/row/n/text()', query_to_xml('select count(*) as n from public.aliados_b2b where programa_id is not null and comision_valor = 0 and coalesce(programa_pct_proveedor,0) > 0 and coalesce(programa_pct_participacion,0) > 0', false, true, '')))[1]::text) = '0'
              else true end
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto
  from c
union all
select 99, 'VEREDICTO GLOBAL',
       (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan',
       '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'NO APLICAR'
            when exists (select 1 from c where orden = 6 and not ok) then 'YA APLICADA (no repetir)'
            else 'LISTA PARA APLICAR' end
order by 1;
