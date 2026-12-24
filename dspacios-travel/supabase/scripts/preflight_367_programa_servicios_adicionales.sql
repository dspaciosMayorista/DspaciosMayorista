-- PREFLIGHT · migración 367 (servicios adicionales por programa) — SOLO LECTURA. UNA sola consulta.
with c(orden, control, observado, esperado, nivel, ok) as (
  select 1, 'existe public.programas', case when to_regclass('public.programas') is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', to_regclass('public.programas') is not null
  union all select 2, 'existe public.servicios_adicionales', case when to_regclass('public.servicios_adicionales') is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', to_regclass('public.servicios_adicionales') is not null
  union all select 3, 'existe public.mi_rol() (las políticas la usan)', case when to_regprocedure('public.mi_rol()') is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', to_regprocedure('public.mi_rol()') is not null
  union all select 4, 'HISTORIAL: ¿la 367 ya está aplicada? (tabla programa_servicios)', case when to_regclass('public.programa_servicios') is not null then 'YA APLICADA' else 'no aplicada' end, 'no aplicada', 'INFO', to_regclass('public.programa_servicios') is null
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan', '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'NO APLICAR' when exists (select 1 from c where orden = 4 and not ok) then 'YA APLICADA (no repetir)' else 'LISTA PARA APLICAR' end
order by 1;
