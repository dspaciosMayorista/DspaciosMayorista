-- PREFLIGHT · migración 372 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'la 371 está aplicada (tabla de intereses)', (to_regclass('public.cotizacion_programa_intereses') is not null)::text, 'true', to_regclass('public.cotizacion_programa_intereses') is not null
  union all select 2, 'existen la 323 y la 325 (solicitar contrato y pasajeros del aliado)', (to_regprocedure('public.solicitar_contrato_cotizacion(bigint, uuid)') is not null and to_regprocedure('public.cotizacion_pasajeros_aliado_guardar(bigint, uuid, jsonb)') is not null)::text, 'true',
         to_regprocedure('public.solicitar_contrato_cotizacion(bigint, uuid)') is not null and to_regprocedure('public.cotizacion_pasajeros_aliado_guardar(bigint, uuid, jsonb)') is not null
  union all select 3, 'la 372 NO está aplicada todavía (sin tabla de reclamos)', (to_regclass('public.cotizacion_programa_conversiones') is null)::text, 'true', to_regclass('public.cotizacion_programa_conversiones') is null
  union all select 4, 'cotizaciones de programa abiertas hoy (informativo: sin huella de oferta no se podrán convertir; deben volver a cotizarse)', (select count(*)::text from public.cotizaciones where tipo = 'programa' and estado = 'abierta' and (payload ->> 'huellaOferta') is null), '0', (select count(*) from public.cotizaciones where tipo = 'programa' and estado = 'abierta' and (payload ->> 'huellaOferta') is null) = 0
  union all select 5, 'la 323 vigente avisa por la lista de correos (se reemplaza por permiso)', (pg_get_functiondef('public.solicitar_contrato_cotizacion(bigint, uuid)'::regprocedure) like '%config_solicitudes%')::text, 'true', pg_get_functiondef('public.solicitar_contrato_cotizacion(bigint, uuid)'::regprocedure) like '%config_solicitudes%'
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then 'NO APLICAR 372' else 'LISTA PARA APLICAR 372' end
order by 1;
