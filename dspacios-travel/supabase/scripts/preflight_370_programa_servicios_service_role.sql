-- Read-only TEST diagnostic and preflight. Never reads business rows or credentials.
with prerequisites as (
  select to_regclass('public.programa_servicios') as tabla,
         exists (select 1 from pg_roles where rolname = 'service_role') as rol,
         to_regprocedure('public.programa_guardar_servicios(bigint,jsonb)') as guardar
), controls(orden, control, observado, esperado, bloquea, ok) as (
  select 1, 'programa_servicios existe (367)', coalesce(tabla::text, 'ausente'), 'presente', true, tabla is not null from prerequisites
  union all select 2, 'service_role existe', rol::text, 'true', true, rol from prerequisites
  union all select 3, 'guardado atomico existe (368/369)', coalesce(guardar::text, 'ausente'), 'presente', true, guardar is not null from prerequisites
  union all select 4, 'SELECT efectivo de service_role sobre programa_servicios',
    case when tabla is not null and rol then has_table_privilege('service_role', tabla, 'SELECT')::text else 'no evaluable' end,
    'true; false identifica un permiso ausente que corrige 370', false,
    case when tabla is not null and rol then has_table_privilege('service_role', tabla, 'SELECT') else false end from prerequisites
  union all select 5, 'USAGE de service_role sobre public',
    case when rol then has_schema_privilege('service_role', 'public', 'USAGE')::text else 'no evaluable' end,
    'true; 370 solo concede SELECT en la tabla', true,
    case when rol then has_schema_privilege('service_role', 'public', 'USAGE') else false end from prerequisites
)
select orden, control, observado, esperado,
       case when ok then 'OK' when bloquea then 'FALLA' else 'REVISAR' end as veredicto from controls
union all
select 99, 'VEREDICTO GLOBAL', count(*) filter (where bloquea and not ok)::text || ' control(es) bloqueante(s) fallan', '0',
       case when bool_or(bloquea and not ok) then 'NO APLICAR'
            when bool_and(ok) then 'PERMISO YA PRESENTE; no demuestra la causa del error del Preview'
            else 'LISTA PARA APLICAR: falta SELECT de service_role' end
  from controls
order by 1;
