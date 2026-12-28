-- POSTCHECK 382 · TRUNCATE sobre public.cuenta_cobro_aceptaciones para anon/authenticated — UNA consulta integral, SOLO LECTURA (no escribe, no toma candados de escritura).
-- Pegar COMPLETA en el editor SQL del entorno y ejecutar DESPUÉS de la 382 (o después del REVOKE manual, para confirmarlo). Columnas: orden · seccion · control · observado · esperado · veredicto.
-- Veredictos: OK · INFO (dato para comparar con el preflight) · REVISAR (mirar, no necesariamente un error) · FALLA (los permisos no quedaron como deben).
-- Última fila: PERMISOS CORRECTOS / HAY FALLAS. Compara contra el preflight_382: las filas 14-17 (resto de privilegios, RLS, disparadores, filas) deben ser idénticas antes y después.
-- Es estructural (catálogo). El comportamiento (anon/authenticated reciben 42501 al intentar TRUNCATE; la inmutabilidad y el guarda de nombres siguen actuando) lo prueba truncate382_docker.mjs.
-- No devuelve datos de negocio ni nombres: solo roles, privilegios y conteos.

with
t as (select to_regclass('public.cuenta_cobro_aceptaciones') as acc, to_regprocedure('public.aceptar_cuenta_cobro(text,bigint,jsonb,text,uuid)') as f_aceptar),
c as (select c.oid, c.relowner, c.relrowsecurity as rls, c.relacl is null as acl_default, coalesce(c.relacl, acldefault('r', c.relowner)) as acl from pg_class c, t where c.oid = t.acc),
roles as (select r.oid, r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated')),
privs (priv) as (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')),
efec as (select r.rolname, has_table_privilege(r.oid, c.oid, 'TRUNCATE') as trunc from roles r, c),
publico_trunc as (select exists (select 1 from c, aclexplode(c.acl) a where a.grantee = 0 and a.privilege_type = 'TRUNCATE') as v),
entradas as (   -- cualquier entrada de la ACL a nombre de anon/authenticated (con cualquier privilegio)
  select r.rolname, string_agg(a.privilege_type, ',' order by a.privilege_type) as lista
  from roles r, c, aclexplode(c.acl) a where a.grantee = r.oid group by r.rolname
),
otras as (
  select (select count(*) from roles r, c, privs p where has_table_privilege(r.oid, c.oid, p.priv))
       + (select count(*) from c, privs p where exists (select 1 from aclexplode(c.acl) a where a.grantee = 0 and a.privilege_type = p.priv)) as n
),
svc as (select coalesce((select string_agg(p.priv, ',' order by p.priv) from c, (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(priv) where has_table_privilege('service_role', c.oid, p.priv)), 'ninguno') as lista),
trg as (select tg.tgname, tg.tgenabled from pg_trigger tg, t where tg.tgrelid = t.acc and not tg.tgisinternal),
fx as (
  select coalesce((select has_function_privilege('service_role', f_aceptar, 'execute') from t), false) as svc_ok,
         (select count(*) from roles r, t where has_function_privilege(r.oid, t.f_aceptar, 'execute'))
           + (select count(*) from t, pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = t.f_aceptar and a.grantee = 0 and a.privilege_type = 'EXECUTE') as otros
),
mig as (
  select case when to_regclass('supabase_migrations.schema_migrations') is null then null
              else (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from supabase_migrations.schema_migrations where version = '20260601000382'$q$, false, true, '')))[1]::text end as v382
),
filas as (
  select 1 as orden, 'A. Instalación' as seccion, 'Existe public.cuenta_cobro_aceptaciones' as control,
         coalesce((select acc::text from t), 'no existe') as observado, 'existe' as esperado, case when (select acc from t) is not null then 'OK' else 'FALLA' end as veredicto
  union all select 10, 'B. TRUNCATE', 'anon: TRUNCATE efectivo (propio, de PUBLIC o heredado)', coalesce((select trunc::text from efec where rolname = 'anon'), 'n/d'), 'false',
         case when exists (select 1 from efec where rolname = 'anon' and not trunc) then 'OK' else 'FALLA' end
  union all select 11, 'B. TRUNCATE', 'authenticated: TRUNCATE efectivo (propio, de PUBLIC o heredado)', coalesce((select trunc::text from efec where rolname = 'authenticated'), 'n/d'), 'false',
         case when exists (select 1 from efec where rolname = 'authenticated' and not trunc) then 'OK' else 'FALLA' end
  union all select 12, 'B. TRUNCATE', 'PUBLIC tiene TRUNCATE sobre la tabla', (select v::text from publico_trunc), 'false', case when not (select v from publico_trunc) then 'OK' else 'FALLA' end
  union all select 13, 'B. TRUNCATE', 'Entradas de la ACL a nombre de anon/authenticated (tras la 318 + 382 no debe quedar ninguna)',
         coalesce((select string_agg(rolname || '=' || lista, ' · ' order by rolname) from entradas), 'ninguna'), 'ninguna', case when not exists (select 1 from entradas) then 'OK' else 'REVISAR' end
  union all select 14, 'C. Resto sin cambios', 'SELECT/INSERT/UPDATE/DELETE efectivos para anon/authenticated o concedidos a PUBLIC (siguen denegados)', (select n::text from otras), '0', case when (select n from otras) = 0 then 'OK' else 'FALLA' end
  union all select 15, 'C. Resto sin cambios', 'RLS activa en la tabla', coalesce((select rls::text from c), 'n/d'), 'true', case when (select rls from c) is true then 'OK' else 'FALLA' end
  union all select 16, 'C. Resto sin cambios', 'Disparadores de la tabla (la 382 no los toca): auditoría, inmutabilidad de la 318 y, si la 380 está aplicada, el guarda de nombres',
         coalesce((select string_agg(tgname || '=' || tgenabled::text, ', ' order by tgname) from trg), 'ninguno'),
         'trg_auditoria=O, trg_cuenta_cobro_aceptaciones_inmutable=O [, trg_cuenta_cobro_nombres_vigentes=O]',
         case when exists (select 1 from trg where tgname = 'trg_cuenta_cobro_aceptaciones_inmutable' and tgenabled = 'O') and exists (select 1 from trg where tgname = 'trg_auditoria' and tgenabled = 'O')
               and not exists (select 1 from trg where tgenabled <> 'O') and (select count(*) from trg) in (2, 3) then 'OK' else 'FALLA' end
  union all select 17, 'C. Resto sin cambios', 'Privilegios de service_role sobre la tabla (no se tocan; deben ser los mismos del preflight)', (select lista from svc), 'igual que en el preflight', 'INFO'
  union all select 18, 'C. Resto sin cambios', 'aceptar_cuenta_cobro(...) sigue ejecutable solo por service_role (anon/authenticated/PUBLIC no)',
         'service_role=' || (select svc_ok::text from fx) || ' · anon/auth/PUBLIC=' || (select otros::text from fx), 'service_role=true · anon/auth/PUBLIC=0',
         case when (select svc_ok from fx) and (select otros from fx) = 0 then 'OK' else 'FALLA' end
  union all select 19, 'C. Resto sin cambios', 'Aceptaciones existentes (la 382 no toca datos; deben ser las del preflight)',
         case when (select acc from t) is null then 'n/d' else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.cuenta_cobro_aceptaciones', false, true, '')))[1]::text end, 'igual que en el preflight', 'INFO'
  union all select 20, 'D. Registro', 'Registro de migraciones de Supabase (si existe): versión 20260601000382',
         case when (select v382 from mig) is null then 'registro no disponible en esta base' else (select v382 from mig) end, '1 si se aplicó con el CLI; sin registro si se pegó en el editor SQL o se corrigió a mano', 'INFO'
)
select orden, seccion, control, observado, esperado, veredicto from filas
union all
select 9999, 'Z. Resumen', 'Resultado del postcheck',
       (select count(*) from filas where veredicto = 'FALLA')::text || ' fallas · ' || (select count(*) from filas where veredicto = 'REVISAR')::text || ' por revisar', '0 fallas',
       case when (select count(*) from filas where veredicto = 'FALLA') = 0 then 'PERMISOS CORRECTOS' else 'HAY FALLAS' end
order by orden;
