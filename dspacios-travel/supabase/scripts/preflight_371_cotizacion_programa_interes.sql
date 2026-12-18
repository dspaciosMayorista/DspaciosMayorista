-- PREFLIGHT · migración 371 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'existen public.cotizaciones y public.avisos', (to_regclass('public.cotizaciones') is not null and to_regclass('public.avisos') is not null)::text, 'true', to_regclass('public.cotizaciones') is not null and to_regclass('public.avisos') is not null
  union all select 2, 'la 371 NO está aplicada todavía (sin tabla de intereses)', (to_regclass('public.cotizacion_programa_intereses') is null)::text, 'true', to_regclass('public.cotizacion_programa_intereses') is null
  union all select 3, 'avisos_tipo_check existe con la forma esperada (la 371 la reconstruye CONSERVANDO todos sus tipos y los de las filas)', coalesce((select (pg_get_constraintdef(oid) ~ 'ARRAY\[')::text from pg_constraint where conrelid = 'public.avisos'::regclass and conname = 'avisos_tipo_check'), 'sin CHECK'), 'true',
         coalesce((select pg_get_constraintdef(oid) ~ 'ARRAY\[' from pg_constraint where conrelid = 'public.avisos'::regclass and conname = 'avisos_tipo_check'), false)
  union all select 4, 'no hay cotizaciones tipo programa previas', (select count(*)::text from public.cotizaciones where tipo = 'programa'), '0', (select count(*) from public.cotizaciones where tipo = 'programa') = 0
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then 'NO APLICAR 371' else 'LISTA PARA APLICAR 371' end
order by 1;
