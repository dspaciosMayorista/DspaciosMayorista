-- PREFLIGHT 382 · TRUNCATE sobre public.cuenta_cobro_aceptaciones para anon/authenticated — UNA consulta integral, SOLO LECTURA (no escribe, no toma candados de escritura).
-- Pegar COMPLETA en el editor SQL del entorno (TEST o producción) y ejecutar ANTES de la migración 382. Columnas: orden · seccion · control · observado · esperado · veredicto.
-- Veredictos: OK (cumple) · CORREGIR (hoy hay TRUNCATE efectivo: es lo que la 382 quita) · INFO (dato) · REVISAR (mirar, no bloquea) · BLOQUEA (la 382 no puede quedar bien o abortaría: resolver antes).
-- Última fila: YA CORRECTO · NADA QUE APLICAR (el entorno ya está como debe: p. ej. TEST tras el REVOKE manual del dueño; correr la 382 igual es inocuo) / APTO PARA APLICAR / NO APTO.
-- No devuelve datos de negocio ni nombres: solo roles, privilegios y conteos.

with
t as (select to_regclass('public.cuenta_cobro_aceptaciones') as acc, to_regprocedure('public.tg_cuenta_cobro_aceptaciones_inmutable()') as f_inm),
c as (select c.oid, c.relowner, c.relrowsecurity as rls, coalesce(c.relacl, acldefault('r', c.relowner)) as acl from pg_class c, t where c.oid = t.acc),
roles as (select r.oid, r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated')),
privs (priv) as (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')),
efec as (select r.rolname, has_table_privilege(r.oid, c.oid, 'TRUNCATE') as trunc from roles r, c),
causa as (
  select r.rolname,
         has_table_privilege(r.oid, c.oid, 'TRUNCATE') as efectivo,
         exists (select 1 from aclexplode(c.acl) a where a.grantee = 0 and a.privilege_type = 'TRUNCATE') as via_public,
         (select string_agg(m.rolname, ', ' order by m.rolname) from pg_roles m, aclexplode(c.acl) a
           where a.grantee = m.oid and a.privilege_type = 'TRUNCATE' and m.rolname <> r.rolname and pg_has_role(r.oid, m.oid, 'USAGE')) as via_miembro,
         exists (select 1 from aclexplode(c.acl) a where a.grantee = r.oid and a.privilege_type = 'TRUNCATE' and a.grantor <> c.relowner) as via_otorgante
  from roles r, c
),
residual as (   -- vías que un REVOKE del dueño NO quita (la 382 abortaría con M382_TRUNCATE_PERSISTE)
  select string_agg(rolname || ': ' || concat_ws(' + ', case when via_public then 'PUBLIC' end, case when via_miembro is not null then 'membresía de ' || via_miembro end,
                                                 case when via_otorgante then 'otro otorgante' end), ' | ' order by rolname) as detalle
  from causa where efectivo and (via_public or via_miembro is not null or via_otorgante)
),
otras as (   -- SELECT/INSERT/UPDATE/DELETE efectivos para anon/authenticated + concedidos a PUBLIC (la 382 no los toca; deben ser 0)
  select (select count(*) from roles r, c, privs p where has_table_privilege(r.oid, c.oid, p.priv))
       + (select count(*) from c, privs p where exists (select 1 from aclexplode(c.acl) a where a.grantee = 0 and a.privilege_type = p.priv)) as n
),
svc as (select coalesce((select string_agg(p.priv, ',' order by p.priv) from c, (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(priv) where has_table_privilege('service_role', c.oid, p.priv)), 'ninguno') as lista),
inm as (select tg.tgenabled from pg_trigger tg, t where tg.tgrelid = t.acc and tg.tgname = 'trg_cuenta_cobro_aceptaciones_inmutable' and not tg.tgisinternal),
mig as (
  select case when to_regclass('supabase_migrations.schema_migrations') is null then null
              else (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from supabase_migrations.schema_migrations where version = '20260601000382'$q$, false, true, '')))[1]::text end as v382
),
filas as (
  select 1 as orden, 'A. Prerrequisitos' as seccion, 'Existe public.cuenta_cobro_aceptaciones (migración 318)' as control,
         coalesce((select acc::text from t), 'no existe') as observado, 'existe' as esperado, case when (select acc from t) is not null then 'OK' else 'BLOQUEA' end as veredicto
  union all select 2, 'A. Prerrequisitos', 'Existen los roles anon y authenticated', (select count(*)::text from roles), '2', case when (select count(*) from roles) = 2 then 'OK' else 'BLOQUEA' end
  union all select 3, 'A. Prerrequisitos', 'El usuario actual es superusuario o miembro del rol dueño de la tabla (si no, un REVOKE no quita nada que otro otorgó y solo avisa)',
         current_user || ' · dueño=' || coalesce((select pg_get_userbyid(relowner) from c), 'n/d'),
         'superusuario o miembro del dueño',
         case when exists (select 1 from pg_roles where rolname = current_user and rolsuper) or coalesce((select pg_has_role(current_user, relowner, 'member') from c), false) then 'OK' else 'BLOQUEA' end
  union all select 4, 'A. Prerrequisitos', 'Inmutabilidad de la 318 presente y activa (la 382 no la toca; se muestra para comparar con el postcheck)',
         coalesce((select 'enabled=' || tgenabled::text from inm), 'no existe'), 'enabled=O', case when exists (select 1 from inm where tgenabled = 'O') then 'OK' else 'REVISAR' end
  union all select 10, 'B. Estado actual', 'anon: TRUNCATE efectivo sobre cuenta_cobro_aceptaciones (propio, de PUBLIC o heredado)',
         coalesce((select trunc::text from efec where rolname = 'anon'), 'n/d'), 'false', case when exists (select 1 from efec where rolname = 'anon' and trunc) then 'CORREGIR' else 'OK' end
  union all select 11, 'B. Estado actual', 'authenticated: TRUNCATE efectivo sobre cuenta_cobro_aceptaciones (propio, de PUBLIC o heredado)',
         coalesce((select trunc::text from efec where rolname = 'authenticated'), 'n/d'), 'false', case when exists (select 1 from efec where rolname = 'authenticated' and trunc) then 'CORREGIR' else 'OK' end
  union all select 12, 'B. Estado actual', 'TRUNCATE que llega por una vía que el REVOKE de la 382 NO quita (PUBLIC, membresía de otro rol, otro otorgante): la 382 abortaría con M382_TRUNCATE_PERSISTE',
         coalesce((select detalle from residual), 'ninguna'), 'ninguna', case when (select detalle from residual) is null then 'OK' else 'BLOQUEA' end
  union all select 13, 'B. Estado actual', 'SELECT/INSERT/UPDATE/DELETE efectivos para anon/authenticated o concedidos a PUBLIC (la 382 no los toca)',
         (select n::text from otras), '0', case when (select n from otras) = 0 then 'OK' else 'REVISAR' end
  union all select 14, 'B. Estado actual', 'RLS activa en la tabla (la 382 no la cambia)', coalesce((select rls::text from c), 'n/d'), 'true', case when (select rls from c) is true then 'OK' else 'REVISAR' end
  union all select 15, 'B. Estado actual', 'Privilegios de service_role sobre la tabla (la 382 NO los toca; UPDATE/DELETE los frena el disparador de inmutabilidad; TRUNCATE de service_role no lo frena ningún disparador por fila)',
         (select lista from svc), 'informativo', 'INFO'
  union all select 16, 'B. Estado actual', 'Aceptaciones existentes (la 382 no toca datos)',
         case when (select acc from t) is null then 'n/d' else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.cuenta_cobro_aceptaciones', false, true, '')))[1]::text end, 'igual en el postcheck', 'INFO'
  union all select 17, 'B. Estado actual', 'Registro de migraciones de Supabase (si existe): versión 20260601000382 ya registrada',
         case when (select v382 from mig) is null then 'registro no disponible en esta base' else (select v382 from mig) end, '0 antes de aplicar con el CLI; sin registro si se pegó en el editor SQL', 'INFO'
)
select orden, seccion, control, observado, esperado, veredicto from filas
union all
select 9999, 'Z. Resumen', 'Resultado del preflight',
       (select count(*) from filas where veredicto = 'BLOQUEA')::text || ' bloqueos · ' || (select count(*) from filas where veredicto = 'CORREGIR')::text || ' por corregir · ' || (select count(*) from filas where veredicto = 'REVISAR')::text || ' por revisar',
       '0 bloqueos',
       case when (select count(*) from filas where veredicto = 'BLOQUEA') > 0 then 'NO APTO'
            when (select count(*) from filas where veredicto = 'CORREGIR') = 0 then 'YA CORRECTO · NADA QUE APLICAR'
            else 'APTO PARA APLICAR' end
order by orden;
