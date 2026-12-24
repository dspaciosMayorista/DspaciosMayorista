-- PREFLIGHT · migración 376 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'existe public.cotizacion_solicitudes_contrato (323, requisito de la 376)', (to_regclass('public.cotizacion_solicitudes_contrato') is not null)::text, 'true', to_regclass('public.cotizacion_solicitudes_contrato') is not null
  union all select 2, 'existe solicitar_contrato_cotizacion(bigint, uuid) de 2 argumentos (323)', (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2)
  union all select 3, 'la 376 NO está aplicada todavía (no existe el overload de 3 argumentos)', (not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3))::text, 'true',
         not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3)
  union all select 4, 'la columna mensaje NO existe todavía en cotizacion_solicitudes_contrato', (not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje'))::text, 'true',
         not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje')
  union all select 5, 'solicitudes existentes hoy (informativo: quedan con mensaje NULL, sin tocarse)', (select count(*)::text from public.cotizacion_solicitudes_contrato), 'cualquiera', true
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then 'NO APLICAR 376' else 'LISTA PARA APLICAR 376' end
order by 1;
