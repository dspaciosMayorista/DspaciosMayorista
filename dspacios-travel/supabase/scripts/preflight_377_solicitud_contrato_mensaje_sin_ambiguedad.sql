-- PREFLIGHT · migración 377 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'existe solicitar_contrato_cotizacion(bigint, uuid) de 2 argumentos (323)',
         (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2)
  union all select 2, 'existe solicitar_contrato_cotizacion(bigint, uuid, text) de 3 argumentos (376)',
         (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3)
  union all select 3, 'la 377 NO está aplicada todavía (el overload de 3 argumentos TODAVÍA tiene default en p_mensaje)',
         (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3 and proargdefaults is not null))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3 and proargdefaults is not null)
  union all select 4, 'existe cotizacion_solicitudes_contrato.mensaje (376, requisito lógico)',
         (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje'))::text, 'true',
         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje')
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then 'NO APLICAR 377' else 'LISTA PARA APLICAR 377' end
order by 1;
