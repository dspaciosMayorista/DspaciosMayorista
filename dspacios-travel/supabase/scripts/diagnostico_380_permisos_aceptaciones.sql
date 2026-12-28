-- Read-only follow-up to TEST preflight380 control 30. No names or business data returned.
-- Identify effective permissions; this does not change grants or execute any write.
with objetivo as (
  select oid, coalesce(relacl, acldefault('r', relowner)) as acl
  from pg_class where oid = to_regclass('public.cuenta_cobro_aceptaciones')
), permisos as (
  select row_number() over (order by r.rolname, p.privilegio)::int as orden,
         r.rolname::text as rol, p.privilegio,
         has_table_privilege(r.oid, o.oid, p.privilegio) as permitido
  from objetivo o
  cross join pg_roles r
  cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(privilegio)
  where r.rolname in ('anon', 'authenticated')
  union all
  select 20 + row_number() over (order by p.privilegio)::int,
         'PUBLIC', p.privilegio,
         exists (select 1 from aclexplode(o.acl) a where a.grantee = 0 and a.privilege_type = p.privilegio)
  from objetivo o
  cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(privilegio)
), filas as (
  select orden, rol || ': ' || privilegio || ' sobre cuenta_cobro_aceptaciones' as control,
         permitido::text as observado, 'false'::text as esperado,
         case when permitido then 'REVISAR' else 'OK' end as veredicto
  from permisos
  union all
  select 0, 'La tabla existe', exists(select 1 from objetivo)::text, 'true',
         case when exists(select 1 from objetivo) then 'OK' else 'REVISAR' end
)
select orden, control, observado, esperado, veredicto from filas
union all
select 9999, 'RESUMEN', count(*) filter (where veredicto = 'REVISAR')::text || ' control(es) por revisar',
       '0', case when bool_and(veredicto = 'OK') then 'PERMISOS ESPERADOS' else 'REVISAR ANTES DE CONTINUAR' end
from filas
order by orden;
