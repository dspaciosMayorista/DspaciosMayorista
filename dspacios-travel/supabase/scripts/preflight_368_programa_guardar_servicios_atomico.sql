-- PREFLIGHT · migración 368 (guardado atómico de servicios por programa) — SOLO LECTURA. UNA sola consulta.
with c(orden, control, observado, esperado, nivel, ok) as (
  select 1, 'la 367 está aplicada (tabla programa_servicios)', case when to_regclass('public.programa_servicios') is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', to_regclass('public.programa_servicios') is not null
  union all select 2, 'existe public.mi_rol()', case when to_regprocedure('public.mi_rol()') is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', to_regprocedure('public.mi_rol()') is not null
  union all select 3, 'existe public.servicios_adicionales', case when to_regclass('public.servicios_adicionales') is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', to_regclass('public.servicios_adicionales') is not null
  union all select 4, 'HISTORIAL: ¿la 368 ya está aplicada? (función programa_guardar_servicios)', case when to_regprocedure('public.programa_guardar_servicios(bigint,jsonb)') is not null then 'YA APLICADA' else 'no aplicada' end, 'no aplicada', 'INFO', to_regprocedure('public.programa_guardar_servicios(bigint,jsonb)') is null
  union all select 5, 'INFO: configuraciones ya guardadas (se conservan; la 368 no toca ninguna fila)', coalesce((select count(*)::text from public.programa_servicios), 'sin tabla'), 'cualquiera', 'INFO', true
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan', '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'NO APLICAR' when exists (select 1 from c where orden = 4 and not ok) then 'YA APLICADA (no repetir)' else 'LISTA PARA APLICAR' end
order by 1;
