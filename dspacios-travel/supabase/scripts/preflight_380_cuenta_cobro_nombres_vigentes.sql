-- PREFLIGHT 380 · guarda de nombres vigentes en la aceptación de cuenta de cobro — UNA consulta integral, SOLO LECTURA (no escribe, no toma candados de escritura).
-- Pegar COMPLETA en el editor SQL de TEST y ejecutar ANTES de la 380. Devuelve una fila por control: orden · sección · control · observado · esperado · veredicto.
-- Veredictos: OK (cumple) · INFO (dato) · REVISAR (no bloquea, pero hay que mirarlo antes de aplicar) · BLOQUEA (NO aplicar la 380 hasta resolverlo).
-- La última fila resume: APTO PARA APLICAR / NO APTO. Orden del dueño: preflight_380 → 380 → postcheck_380 → preflight_381 → 381 → postcheck_381 (la 381 exige este guarda).
-- No contiene ni devuelve nombres de personas: solo conteos y nombres de objetos.

with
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
  select r.tabla || '.' || r.col || ' (' || r.tipos[1] || ')' as que
  from req r
  left join information_schema.columns c on c.table_schema = 'public' and c.table_name = r.tabla and c.column_name = r.col
  where c.column_name is null or not (c.data_type = any (r.tipos) or (r.tipos[1] = 'text' and c.data_type = 'character varying'))
),
t as (
  select to_regclass('public.cuenta_cobro_aceptaciones') as acc,
         to_regprocedure('public.aceptar_cuenta_cobro(text,bigint,jsonb,text,uuid)') as f_aceptar,
         to_regprocedure('public.tg_cuenta_cobro_nombres_vigentes()') as f_guarda,
         to_regprocedure('public.fn_auditoria()') as f_aud,
         (select count(*) from pg_roles where rolname in ('anon', 'authenticated', 'service_role'))::int as roles,
         to_regnamespace('p381_priv') as esq381
),
inm as (   -- inmutabilidad de la 318 (disparador BEFORE UPDATE/DELETE por fila)
  select tg.tgenabled, tg.tgtype from pg_trigger tg, t where tg.tgrelid = t.acc and tg.tgname = 'trg_cuenta_cobro_aceptaciones_inmutable' and not tg.tgisinternal
),
gtr as (   -- el guarda, si ya existe (reaplicación) y dónde
  select tg.tgrelid::regclass::text as tabla, tg.tgenabled from pg_trigger tg where tg.tgname = 'trg_cuenta_cobro_nombres_vigentes' and not tg.tgisinternal
),
otros as (   -- otros disparadores BEFORE INSERT por fila (podrían alterar NEW antes o después del guarda)
  select tg.tgname from pg_trigger tg, t where tg.tgrelid = t.acc and not tg.tgisinternal and tg.tgname <> 'trg_cuenta_cobro_nombres_vigentes' and (tg.tgtype & 2) <> 0 and (tg.tgtype & 1) <> 0 and (tg.tgtype & 4) <> 0
),
priv as (   -- línea base de privilegios de la tabla (el postcheck vuelve a medirla)
  select
    (select count(*) from pg_roles r, t where r.rolname in ('anon', 'authenticated') and t.acc is not null
        and (has_table_privilege(r.rolname, t.acc, 'insert') or has_table_privilege(r.rolname, t.acc, 'update') or has_table_privilege(r.rolname, t.acc, 'delete') or has_table_privilege(r.rolname, t.acc, 'truncate')))::int as con_escritura,
    (select count(*) from pg_roles r, t where r.rolname in ('anon', 'authenticated') and t.acc is not null and has_table_privilege(r.rolname, t.acc, 'select'))::int as con_lectura,
    (select relrowsecurity from pg_class c, t where c.oid = t.acc) as rls
),
mig as (
  select case when to_regclass('supabase_migrations.schema_migrations') is null then null
              else (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from supabase_migrations.schema_migrations where version = '20260601000380'$q$, false, true, '')))[1]::text end as v380,
         case when to_regclass('supabase_migrations.schema_migrations') is null then null
              else (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from supabase_migrations.schema_migrations where version = '20260601000381'$q$, false, true, '')))[1]::text end as v381
),
filas as (
  select 1 as orden, 'A. Prerrequisitos' as seccion, 'Existe public.cuenta_cobro_aceptaciones (migración 318 aplicada)' as control,
         coalesce((select acc::text from t), 'no existe') as observado, 'public.cuenta_cobro_aceptaciones' as esperado,
         case when (select acc from t) is not null then 'OK' else 'BLOQUEA' end as veredicto
  union all select 2, 'A. Prerrequisitos', 'Columnas que lee el guarda (y su tipo) — faltantes o de otro tipo',
         coalesce((select string_agg(que, ', ' order by que) from faltan), 'ninguna'), 'ninguna', case when not exists (select 1 from faltan) then 'OK' else 'BLOQUEA' end
  union all select 3, 'A. Prerrequisitos', 'Existe aceptar_cuenta_cobro(text,bigint,jsonb,text,uuid) y es SECURITY DEFINER (es la ruta de INSERT que el guarda vigila)',
         coalesce((select f_aceptar::text || ' · secdef=' || (select prosecdef::text from pg_proc where oid = f_aceptar) from t where f_aceptar is not null), 'no existe'), 'existe · secdef=true',
         case when exists (select 1 from t join pg_proc p on p.oid = t.f_aceptar where p.prosecdef) then 'OK' else 'BLOQUEA' end
  union all select 4, 'A. Prerrequisitos', 'Inmutabilidad de la 318: trg_cuenta_cobro_aceptaciones_inmutable activo y BEFORE UPDATE/DELETE por fila',
         coalesce((select 'enabled=' || tgenabled::text || ' · ' || case when (tgtype & 2) <> 0 then 'BEFORE' else 'otro momento' end || ' ' || case when (tgtype & 1) <> 0 then 'ROW' else 'STATEMENT' end
                          || ' ' || concat_ws('/', case when (tgtype & 16) <> 0 then 'UPDATE' end, case when (tgtype & 8) <> 0 then 'DELETE' end, case when (tgtype & 4) <> 0 then 'INSERT' end) from inm), 'no existe'),
         'enabled=O · BEFORE ROW UPDATE/DELETE',
         case when exists (select 1 from inm where tgenabled = 'O' and (tgtype & 2) <> 0 and (tgtype & 1) <> 0 and (tgtype & 16) <> 0 and (tgtype & 8) <> 0 and (tgtype & 4) = 0) then 'OK' else 'BLOQUEA' end
  union all select 5, 'A. Prerrequisitos', 'Existen los roles anon, authenticated y service_role (el guarda se instala sin permisos para ellos)', (select roles::text from t), '3', case when (select roles from t) = 3 then 'OK' else 'BLOQUEA' end
  union all select 6, 'A. Prerrequisitos', 'Existe fn_auditoria() (la tabla ya la usa; el guarda no la toca)', coalesce((select f_aud::text from t), 'no existe'), 'fn_auditoria()', case when (select f_aud from t) is not null then 'OK' else 'REVISAR' end
  union all select 7, 'A. Prerrequisitos', 'El usuario actual puede crear funciones en public y es dueño (o miembro del rol dueño) de la tabla — necesario para CREATE TRIGGER',
         current_user || ' · crear en public=' || has_schema_privilege(current_user, 'public', 'create')::text || ' · dueño=' || coalesce((select pg_has_role(current_user, c.relowner, 'member')::text from pg_class c, t where c.oid = t.acc), 'n/d'),
         'crear en public=true · dueño=true',
         case when has_schema_privilege(current_user, 'public', 'create') and coalesce((select pg_has_role(current_user, c.relowner, 'member') from pg_class c, t where c.oid = t.acc), false) then 'OK' else 'BLOQUEA' end
  union all select 10, 'B. Colisiones', 'public.tg_cuenta_cobro_nombres_vigentes() — no existe, o ya es ESTE guarda (reaplicar es idempotente); otra función con ese nombre bloquea',
         case when (select f_guarda from t) is null then 'no existe'
              when exists (select 1 from t join pg_proc p on p.oid = t.f_guarda where p.prosrc like '%CUENTA_COBRO_DESFASADA%') then 'existe: es el guarda (ya instalado)' else 'existe: OTRA función con ese nombre' end,
         'no existe',
         case when (select f_guarda from t) is null then 'OK'
              when exists (select 1 from t join pg_proc p on p.oid = t.f_guarda where p.prosrc like '%CUENTA_COBRO_DESFASADA%') then 'INFO' else 'BLOQUEA' end
  union all select 11, 'B. Colisiones', 'Disparador trg_cuenta_cobro_nombres_vigentes — no existe en ninguna tabla distinta de cuenta_cobro_aceptaciones',
         coalesce((select string_agg(tabla || ' (enabled=' || tgenabled::text || ')', ', ') from gtr), 'no existe'), 'no existe',
         case when not exists (select 1 from gtr) then 'OK' when not exists (select 1 from gtr where tabla <> 'cuenta_cobro_aceptaciones' and tabla <> 'public.cuenta_cobro_aceptaciones') then 'INFO' else 'BLOQUEA' end
  union all select 12, 'B. Colisiones', 'Otros disparadores BEFORE INSERT por fila sobre cuenta_cobro_aceptaciones (podrían alterar NEW antes/después del guarda)',
         coalesce((select string_agg(tgname, ', ' order by tgname) from otros), 'ninguno'), 'ninguno', case when not exists (select 1 from otros) then 'OK' else 'REVISAR' end
  union all select 13, 'B. Colisiones', 'Orden de migraciones: la conversión histórica 381 NO está aplicada sin este guarda (p381_priv solo puede existir si el guarda ya está)',
         case when (select esq381 from t) is null then 'p381_priv no existe (381 no aplicada)' else 'p381_priv existe · guarda ' || case when exists (select 1 from gtr) then 'instalado' else 'AUSENTE' end end,
         'p381_priv no existe, o el guarda ya está instalado',
         case when (select esq381 from t) is null or exists (select 1 from gtr) then 'OK' else 'BLOQUEA' end
  union all select 14, 'B. Colisiones', 'Registro de migraciones de Supabase (si existe): versiones 20260601000380 / 20260601000381 ya registradas',
         case when (select v380 from mig) is null then 'registro no disponible en esta base' else (select v380 from mig) || ' / ' || (select v381 from mig) end, '0 / 0 (antes de aplicar)',
         case when (select v380 from mig) is null then 'INFO' when (select v380 from mig) = '0' and (select v381 from mig) = '0' then 'OK' else 'REVISAR' end
  union all select 20, 'C. Carga y bloqueos', 'Transacciones abiertas hace más de 2 minutos (CREATE TRIGGER pide SHARE ROW EXCLUSIVE sobre la tabla; la migración usa lock_timeout 15 s)',
         (select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and xact_start < now() - interval '2 minutes' and state <> 'idle')::text, '0',
         case when (select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and xact_start < now() - interval '2 minutes' and state <> 'idle') = 0 then 'OK' else 'REVISAR' end
  union all select 21, 'C. Carga y bloqueos', 'Sesiones ajenas con algún candado sobre cuenta_cobro_aceptaciones ahora mismo',
         (select count(distinct l.pid) from pg_locks l, t where l.relation = t.acc and l.pid <> pg_backend_pid())::text, 'informativo', 'INFO'
  union all select 22, 'C. Carga y bloqueos', 'Aceptaciones ya registradas (no se modifican; el guarda solo mira inserciones nuevas)',
         case when (select acc from t) is null then 'n/d' else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.cuenta_cobro_aceptaciones', false, true, '')))[1]::text end, 'informativo', 'INFO'
  union all select 30, 'D. Línea base para el postcheck', 'anon/authenticated con INSERT/UPDATE/DELETE/TRUNCATE directo sobre la tabla (service_role los hereda de los privilegios por defecto de Supabase y el disparador de inmutabilidad frena UPDATE/DELETE)',
         (select con_escritura::text from priv), '0', case when (select con_escritura from priv) = 0 then 'OK' else 'REVISAR' end
  union all select 31, 'D. Línea base para el postcheck', 'anon/authenticated con SELECT sobre la tabla y RLS activa',
         (select con_lectura::text || ' · rls=' || coalesce(rls::text, 'n/d') from priv), '0 · rls=true', case when (select con_lectura from priv) = 0 and (select rls from priv) is true then 'OK' else 'REVISAR' end
)
select orden, seccion, control, observado, esperado, veredicto from filas
union all
select 9999, 'Z. Resumen', 'Resultado del preflight',
       (select count(*) from filas where veredicto = 'BLOQUEA')::text || ' bloqueos · ' || (select count(*) from filas where veredicto = 'REVISAR')::text || ' por revisar',
       '0 bloqueos', case when (select count(*) from filas where veredicto = 'BLOQUEA') = 0 then 'APTO PARA APLICAR' else 'NO APTO' end
order by orden;
