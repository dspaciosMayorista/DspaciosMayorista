-- PREFLIGHT · migración 374 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'existe public.aliados_b2b', (to_regclass('public.aliados_b2b') is not null)::text, 'true', to_regclass('public.aliados_b2b') is not null
  union all select 2, 'la 374 NO está aplicada todavía (la columna evidencia_clases no existe)', (not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'evidencia_clases'))::text, 'true',
         not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'evidencia_clases')
  union all select 3, 'filas de comisión existentes hoy (informativo: quedan con evidencia_clases NULL, sin tocarse)', (select count(*)::text from public.aliados_b2b), 'cualquiera', true
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then 'NO APLICAR 374' else 'LISTA PARA APLICAR 374' end
order by 1;
