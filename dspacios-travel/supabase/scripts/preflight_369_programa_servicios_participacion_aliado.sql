-- PREFLIGHT · migración 369 (reglas confirmadas de servicios adicionales y participación del aliado) — SOLO LECTURA. UNA sola consulta.
with c(orden, control, observado, esperado, nivel, ok) as (
  select 1, 'la 368 está aplicada (programa_guardar_servicios)', case when to_regprocedure('public.programa_guardar_servicios(bigint,jsonb)') is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', to_regprocedure('public.programa_guardar_servicios(bigint,jsonb)') is not null
  union all select 2, 'la 361 está aplicada (programa_crear_venta_b2b_atomica de 11 parámetros y registrar_comision_b2b_programa de 8)', case when to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)') is not null and to_regprocedure('public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)') is not null then 'presentes' else 'ausentes' end, 'presentes', 'BLOQUEA',
         to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)') is not null and to_regprocedure('public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)') is not null
  union all select 3, 'existe public.aliados_b2b', case when to_regclass('public.aliados_b2b') is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', to_regclass('public.aliados_b2b') is not null
  union all select 4, 'HISTORIAL: ¿la 369 ya está aplicada? (sobrecarga de 13 parámetros)', case when to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb,numeric,numeric)') is not null then 'YA APLICADA' else 'no aplicada' end, 'no aplicada', 'INFO', to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb,numeric,numeric)') is null
  union all select 5, 'INFO: configuraciones de servicios con margen provisional (se CONSERVAN sin cambios; quedan en desuso)', coalesce((select count(*)::text from public.programa_servicios where pct_mk is not null), 'sin tabla'), 'cualquiera', 'INFO', true
  union all select 6, 'INFO: comisiones B2B ya registradas (la 369 no toca ninguna fila)', (select count(*)::text from public.aliados_b2b), 'cualquiera', 'INFO', true
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan', '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'NO APLICAR' when exists (select 1 from c where orden = 4 and not ok) then 'YA APLICADA (no repetir)' else 'LISTA PARA APLICAR' end
order by 1;
