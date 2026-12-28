-- POSTCHECK 380 · guarda de nombres vigentes en la aceptación de cuenta de cobro — UNA consulta integral, SOLO LECTURA (no escribe, no toma candados de escritura).
-- Pegar COMPLETA en el editor SQL de TEST y ejecutar DESPUÉS de la 380. Devuelve una fila por control: orden · sección · control · observado · esperado · veredicto.
-- Veredictos: OK (cumple) · INFO (dato) · REVISAR (mirar, no necesariamente un error) · FALLA (la 380 no quedó como debe: no continuar con la 381).
-- La última fila resume: GUARDA CORRECTO / HAY FALLAS. Compara contra la línea base del preflight_380 (privilegios, disparadores de la tabla).
-- Es estructural (catálogo). La prueba de comportamiento (rechazo con CUENTA_COBRO_DESFASADA, reintento, nada persistido) está en rollback381_proteccion_docker.mjs y en test_318_concurrencia.sh.
-- No contiene ni devuelve nombres de personas: solo conteos y nombres de objetos.

with
t as (
  select to_regclass('public.cuenta_cobro_aceptaciones') as acc,
         to_regprocedure('public.tg_cuenta_cobro_nombres_vigentes()') as f_guarda,
         to_regprocedure('public.tg_cuenta_cobro_aceptaciones_inmutable()') as f_inm,
         to_regprocedure('public.aceptar_cuenta_cobro(text,bigint,jsonb,text,uuid)') as f_aceptar,
         to_regnamespace('p381_priv') as esq381
),
gfn as (select p.* from pg_proc p, t where p.oid = t.f_guarda),
trg as (   -- todos los disparadores no internos de la tabla, con su evento decodificado
  select tg.tgname, tg.tgenabled, tg.tgtype, tg.tgfoid, tg.tgqual is null as sin_when, tg.tgnargs, tg.tgattr::text as columnas, tg.tgdeferrable,
         case when (tg.tgtype & 64) <> 0 then 'INSTEAD OF' when (tg.tgtype & 2) <> 0 then 'BEFORE' else 'AFTER' end
           || case when (tg.tgtype & 1) <> 0 then ' ROW ' else ' STATEMENT ' end
           || concat_ws(' OR ', case when (tg.tgtype & 4) <> 0 then 'INSERT' end, case when (tg.tgtype & 8) <> 0 then 'DELETE' end, case when (tg.tgtype & 16) <> 0 then 'UPDATE' end, case when (tg.tgtype & 32) <> 0 then 'TRUNCATE' end) as evento
  from pg_trigger tg, t where tg.tgrelid = t.acc and not tg.tgisinternal
),
g as (select * from trg where tgname = 'trg_cuenta_cobro_nombres_vigentes'),
i as (select * from trg where tgname = 'trg_cuenta_cobro_aceptaciones_inmutable'),
req (tabla, col, tipos) as (
  values
  ('cuenta_cobro_aceptaciones', 'clave', array['text']), ('cuenta_cobro_aceptaciones', 'aliado_id', array['bigint']), ('cuenta_cobro_aceptaciones', 'snapshot', array['jsonb']),
  ('ventas', 'numero_contrato', array['text']), ('ventas', 'cliente', array['text']), ('ventas', 'tenant', array['text']), ('ventas', 'contrato_uid', array['uuid']),
  ('ventas', 'freelance_nombre', array['text']), ('ventas', 'agencia_nombre', array['text']),
  ('aliados', 'id', array['bigint']), ('aliados', 'nombre', array['text']),
  ('aliados_b2b', 'id', array['bigint']), ('aliados_b2b', 'aliado', array['text']),
  ('agencias', 'tenant', array['text']), ('agencias', 'nombre_comercial', array['text']), ('agencias', 'razon_social', array['text'])
),
faltan as (
  select r.tabla || '.' || r.col as que
  from req r left join information_schema.columns c on c.table_schema = 'public' and c.table_name = r.tabla and c.column_name = r.col
  where c.column_name is null or not (c.data_type = any (r.tipos) or (r.tipos[1] = 'text' and c.data_type = 'character varying'))
),
roles as (select r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role')),
acl_fn as (   -- ACL efectiva de la función (null = valores por defecto = PUBLIC puede ejecutar)
  select coalesce(p.proacl, acldefault('f', p.proowner)) as acl from gfn p
),
acl_fn2 as (select coalesce(p.proacl, acldefault('f', p.proowner)) as acl from pg_proc p, t where p.oid = t.f_aceptar),
acl_tab as (select coalesce(c.relacl, acldefault('r', c.relowner)) as acl from pg_class c, t where c.oid = t.acc),
priv as (
  select
    (select count(*) from roles r, t where has_function_privilege(r.rolname, t.f_guarda, 'execute'))::int
      + (select count(*) from acl_fn a, aclexplode(a.acl) x where x.grantee = 0 and x.privilege_type = 'EXECUTE')::int as ejecutan_guarda,
    (select count(*) from roles r, t where r.rolname in ('anon', 'authenticated') and has_function_privilege(r.rolname, t.f_aceptar, 'execute'))::int
      + (select count(*) from acl_fn2 a2, aclexplode(a2.acl) x where x.grantee = 0 and x.privilege_type = 'EXECUTE')::int as publico_aceptar,
    (select has_function_privilege('service_role', t.f_aceptar, 'execute') from t) as service_aceptar,
    (select count(*) from roles r, t where r.rolname in ('anon', 'authenticated') and (has_table_privilege(r.rolname, t.acc, 'insert') or has_table_privilege(r.rolname, t.acc, 'update') or has_table_privilege(r.rolname, t.acc, 'delete') or has_table_privilege(r.rolname, t.acc, 'truncate')))::int
      + (select count(*) from acl_tab a, aclexplode(a.acl) x where x.grantee = 0 and x.privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'))::int as escritura_directa,
    (select count(*) from roles r, t where r.rolname in ('anon', 'authenticated') and has_table_privilege(r.rolname, t.acc, 'select'))::int
      + (select count(*) from acl_tab a, aclexplode(a.acl) x where x.grantee = 0 and x.privilege_type = 'SELECT')::int as lectura_publica,
    (select has_table_privilege('service_role', t.acc, 'select') from t) as service_select,
    (select has_table_privilege('service_role', t.acc, 'update') or has_table_privilege('service_role', t.acc, 'delete') from t) as service_muta
),
mig as (
  select case when to_regclass('supabase_migrations.schema_migrations') is null then null
              else (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from supabase_migrations.schema_migrations where version = '20260601000380'$q$, false, true, '')))[1]::text end as v380
),
filas as (
  select 1 as orden, 'A. Instalación' as seccion, 'Existe public.tg_cuenta_cobro_nombres_vigentes(): plpgsql, SECURITY DEFINER, devuelve trigger, contiene la marca CUENTA_COBRO_DESFASADA y SQLSTATE 40001' as control,
         coalesce((select (select l.lanname from pg_language l where l.oid = prolang) || ' · secdef=' || prosecdef::text || ' · ' || format_type(prorettype, null)
                          || ' · marca=' || (prosrc like '%CUENTA_COBRO_DESFASADA%')::text || ' · 40001=' || (prosrc like '%40001%')::text from gfn), 'no existe') as observado,
         'plpgsql · secdef=true · trigger · marca=true · 40001=true' as esperado,
         case when exists (select 1 from gfn where prolang = (select oid from pg_language where lanname = 'plpgsql') and prosecdef and prorettype = 'trigger'::regtype and prosrc like '%CUENTA_COBRO_DESFASADA%' and prosrc like '%40001%') then 'OK' else 'FALLA' end as veredicto
  union all select 2, 'A. Instalación', 'Existe exactamente UN disparador trg_cuenta_cobro_nombres_vigentes en cuenta_cobro_aceptaciones, activo (enabled=O: no deshabilitado ni solo-réplica)',
         (select count(*)::text from g) || ' · enabled=' || coalesce((select tgenabled::text from g), 'n/d'), '1 · enabled=O',
         case when (select count(*) from g) = 1 and exists (select 1 from g where tgenabled = 'O') then 'OK' else 'FALLA' end
  union all select 3, 'A. Instalación', 'Evento del disparador: exactamente BEFORE INSERT por fila (no UPDATE/DELETE/TRUNCATE, no STATEMENT)',
         coalesce((select evento from g), 'n/d'), 'BEFORE ROW INSERT', case when exists (select 1 from g where evento = 'BEFORE ROW INSERT') then 'OK' else 'FALLA' end
  union all select 4, 'A. Instalación', 'Sin condición WHEN, sin lista de columnas, sin argumentos y no diferible (el guarda corre siempre en cada INSERT)',
         coalesce((select 'when=' || (not sin_when)::text || ' · columnas=' || (columnas <> '') ::text || ' · args=' || tgnargs::text || ' · diferible=' || tgdeferrable::text from g), 'n/d'), 'when=false · columnas=false · args=0 · diferible=false',
         case when exists (select 1 from g where sin_when and columnas = '' and tgnargs = 0 and not tgdeferrable) then 'OK' else 'FALLA' end
  union all select 5, 'A. Instalación', 'El disparador ejecuta public.tg_cuenta_cobro_nombres_vigentes()',
         coalesce((select tgfoid::regprocedure::text from g), 'n/d'), 'public.tg_cuenta_cobro_nombres_vigentes()', case when exists (select 1 from g, t where g.tgfoid = t.f_guarda) then 'OK' else 'FALLA' end
  union all select 10, 'B. search_path y permisos', 'search_path fijado en la función (evita secuestro por esquemas del llamante en un SECURITY DEFINER)',
         coalesce((select array_to_string(proconfig, ' ; ') from gfn), 'sin configuración'), 'search_path=public, pg_temp',
         case when exists (select 1 from gfn where proconfig is not null and exists (select 1 from unnest(proconfig) c where c = 'search_path=public, pg_temp')) then 'OK' else 'FALLA' end
  union all select 11, 'B. search_path y permisos', 'Quién puede EJECUTAR la función del guarda: PUBLIC, anon, authenticated, service_role (debe ser nadie; solo la dispara el motor como disparador)',
         (select ejecutan_guarda::text from priv), '0', case when (select ejecutan_guarda from priv) = 0 then 'OK' else 'FALLA' end
  union all select 12, 'B. search_path y permisos', 'La función del guarda tiene el mismo dueño que la tabla de aceptaciones (o un superusuario)',
         coalesce((select pg_get_userbyid(p.proowner) || ' / ' || pg_get_userbyid(c.relowner) from gfn p, pg_class c, t where c.oid = t.acc), 'n/d'), 'mismo dueño',
         case when exists (select 1 from gfn p, pg_class c, t where c.oid = t.acc and (p.proowner = c.relowner or exists (select 1 from pg_roles r where r.oid = p.proowner and r.rolsuper))) then 'OK' else 'REVISAR' end
  union all select 20, 'C. Inmutabilidad de la 318 preservada', 'trg_cuenta_cobro_aceptaciones_inmutable sigue presente, activo y es BEFORE ROW UPDATE OR DELETE (sin INSERT/TRUNCATE)',
         coalesce((select 'enabled=' || tgenabled::text || ' · ' || evento from i), 'no existe'), 'enabled=O · BEFORE ROW DELETE OR UPDATE',
         case when exists (select 1 from i where tgenabled = 'O' and evento = 'BEFORE ROW DELETE OR UPDATE') then 'OK' else 'FALLA' end
  union all select 21, 'C. Inmutabilidad de la 318 preservada', 'La función de inmutabilidad sigue rechazando (su cuerpo conserva el mensaje «no se modifica ni se borra») y no fue reemplazada',
         coalesce((select (p.prosrc like '%no se modifica ni se borra%')::text || ' · ' || p.oid::regprocedure::text from t join pg_proc p on p.oid = t.f_inm), 'no existe'), 'true · public.tg_cuenta_cobro_aceptaciones_inmutable()',
         case when exists (select 1 from t join pg_proc p on p.oid = t.f_inm where p.prosrc like '%no se modifica ni se borra%') then 'OK' else 'FALLA' end
  union all select 22, 'C. Inmutabilidad de la 318 preservada', 'Conjunto de disparadores de la tabla: solo la auditoría, la inmutabilidad y el guarda, todos activos',
         coalesce((select string_agg(tgname || '=' || tgenabled::text, ', ' order by tgname) from trg), 'ninguno'),
         'trg_auditoria=O, trg_cuenta_cobro_aceptaciones_inmutable=O, trg_cuenta_cobro_nombres_vigentes=O',
         case when (select string_agg(tgname || '=' || tgenabled::text, ', ' order by tgname) from trg) = 'trg_auditoria=O, trg_cuenta_cobro_aceptaciones_inmutable=O, trg_cuenta_cobro_nombres_vigentes=O' then 'OK' else 'FALLA' end
  union all select 23, 'C. Inmutabilidad de la 318 preservada', 'Privilegios de la tabla sin cambios: PUBLIC/anon/authenticated sin ninguno (ni escritura ni lectura) y service_role puede leer (sus privilegios de escritura vienen de los privilegios por defecto de Supabase; UPDATE/DELETE los bloquea el disparador de inmutabilidad aun para service_role)',
         'anon/authenticated/PUBLIC con escritura=' || (select escritura_directa::text from priv) || ' · con lectura=' || (select lectura_publica::text from priv) || ' · service_role select=' || (select service_select::text from priv) || ' · service_role puede UPDATE/DELETE (frenado por el disparador)=' || (select service_muta::text from priv),
         'escritura=0 · lectura=0 · service_role select=true · (último dato informativo)',
         case when (select escritura_directa from priv) = 0 and (select lectura_publica from priv) = 0 and (select service_select from priv) then 'OK' else 'FALLA' end
  union all select 24, 'C. Inmutabilidad de la 318 preservada', 'RLS activa en la tabla',
         coalesce((select relrowsecurity::text from pg_class c, t where c.oid = t.acc), 'n/d'), 'true', case when exists (select 1 from pg_class c, t where c.oid = t.acc and c.relrowsecurity) then 'OK' else 'FALLA' end
  union all select 25, 'C. Inmutabilidad de la 318 preservada', 'aceptar_cuenta_cobro(...) intacta: SECURITY DEFINER, search_path fijo, ejecutable solo por service_role',
         coalesce((select 'secdef=' || p.prosecdef::text || ' · search_path=' || coalesce((select c from unnest(p.proconfig) c where c like 'search_path=%'), 'no fijado') || ' · service_role=' || (select service_aceptar from priv)::text || ' · anon/auth/PUBLIC=' || (select publico_aceptar from priv)::text
                    from t join pg_proc p on p.oid = t.f_aceptar), 'no existe'),
         'secdef=true · search_path=public, pg_temp · service_role=true · anon/auth/PUBLIC=0',
         case when exists (select 1 from t join pg_proc p on p.oid = t.f_aceptar where p.prosecdef and 'search_path=public, pg_temp' = any (p.proconfig)) and (select service_aceptar from priv) and (select publico_aceptar from priv) = 0 then 'OK' else 'FALLA' end
  union all select 26, 'C. Inmutabilidad de la 318 preservada', 'Restricciones únicas de la 318 intactas (clave+versión, clave+hash): sostienen el historial por versión',
         (select count(*) from pg_constraint where conrelid = (select acc from t) and contype = 'u' and conname in ('cuenta_cobro_aceptaciones_version_uk', 'cuenta_cobro_aceptaciones_hash_uk'))::text, '2',
         case when (select count(*) from pg_constraint where conrelid = (select acc from t) and contype = 'u' and conname in ('cuenta_cobro_aceptaciones_version_uk', 'cuenta_cobro_aceptaciones_hash_uk')) = 2 then 'OK' else 'FALLA' end
  union all select 30, 'D. Coherencia', 'Columnas/tablas que lee el guarda siguen existiendo con el tipo esperado — faltantes',
         coalesce((select string_agg(que, ', ' order by que) from faltan), 'ninguna'), 'ninguna', case when not exists (select 1 from faltan) then 'OK' else 'FALLA' end
  union all select 31, 'D. Coherencia', 'Orden con la 381: si la conversión histórica (p381_priv) existe, el guarda está activo',
         case when (select esq381 from t) is null then 'p381_priv no existe (381 aún no aplicada)' else 'p381_priv existe · guarda ' || case when exists (select 1 from g where tgenabled = 'O') then 'activo' else 'AUSENTE' end end,
         'guarda activo antes o junto con la 381',
         case when (select esq381 from t) is null then 'INFO' when exists (select 1 from g where tgenabled = 'O') then 'OK' else 'FALLA' end
  union all select 32, 'D. Coherencia', 'Registro de migraciones de Supabase (si existe): versión 20260601000380 registrada',
         case when (select v380 from mig) is null then 'registro no disponible en esta base' else (select v380 from mig) end, '1 si se aplicó con el CLI; sin registro si se pegó en el editor SQL', 'INFO'
  union all select 33, 'D. Coherencia', 'Aceptaciones existentes (el guarda no las modifica; la tabla sigue inmutable)',
         case when (select acc from t) is null then 'n/d' else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.cuenta_cobro_aceptaciones', false, true, '')))[1]::text end, 'igual que en el preflight', 'INFO'
)
select orden, seccion, control, observado, esperado, veredicto from filas
union all
select 9999, 'Z. Resumen', 'Resultado del postcheck',
       (select count(*) from filas where veredicto = 'FALLA')::text || ' fallas · ' || (select count(*) from filas where veredicto = 'REVISAR')::text || ' por revisar', '0 fallas',
       case when (select count(*) from filas where veredicto = 'FALLA') = 0 then 'GUARDA CORRECTO' else 'HAY FALLAS' end
order by orden;
