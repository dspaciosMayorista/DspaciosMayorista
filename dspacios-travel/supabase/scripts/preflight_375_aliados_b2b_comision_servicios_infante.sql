-- PREFLIGHT · migración 375 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'existe public.aliados_b2b', (to_regclass('public.aliados_b2b') is not null)::text, 'true', to_regclass('public.aliados_b2b') is not null
  union all select 2, 'existe la columna comision_servicios (migración 369, requisito de la 375)', (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'comision_servicios'))::text, 'true',
         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'comision_servicios')
  union all select 3, 'la 375 NO está aplicada todavía (la columna comision_servicios_infante no existe)', (not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'comision_servicios_infante'))::text, 'true',
         not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'comision_servicios_infante')
  union all select 4, 'filas de comisión existentes hoy (informativo: quedan con comision_servicios_infante NULL, sin tocarse)', (select count(*)::text from public.aliados_b2b), 'cualquiera', true
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then 'NO APLICAR 375' else 'LISTA PARA APLICAR 375' end
order by 1;
