-- POSTCHECK 350 (#120/términos B2B) · SOLO LECTURA · UNA consulta integral: n · control · observado · esperado · estado. Pegar COMPLETA en el editor SQL (sin begin/rollback).
-- Última fila (n = 99) = VEREDICTO GLOBAL: «350 CORRECTA» solo si ninguna fila es FALLA. Verifica el ESTADO FINAL:
-- la RPC de 16 argumentos (jsonb) es la ÚNICA firma vigente, con los mismos permisos/seguridad que la 271, y que
-- los términos B2B ya escritos (si hay) solo aparecen en cotizaciones bajo solicitud, nunca duplicados.
with
fnn as (select to_regprocedure('public.cargar_neta_solicitud(bigint,text,numeric,text,numeric,numeric,jsonb,date,text,integer,integer,integer,numeric,numeric,numeric,jsonb)') as oid),
fi as (
  select p.oid, p.prosecdef, coalesce(array_to_string(p.proconfig, ','), '') as cfg,
         has_function_privilege('anon', p.oid, 'execute') as anon_x, has_function_privilege('authenticated', p.oid, 'execute') as auth_x,
         (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')) as public_x
    from fnn join pg_proc p on p.oid = fnn.oid
),
filas as (
  select 1 as n, 'RPC de 16 argumentos (jsonb) presente, SECURITY DEFINER con search_path fijo' as control,
    coalesce((select (prosecdef and cfg like '%search_path%')::text from fi), 'AUSENTE') as observado, 'true' as esperado,
    coalesce((select prosecdef and cfg like '%search_path%' from fi), false) as ok, null::text as nivel
  union all select 2, 'la RPC de 15 argumentos de la 271 ya NO existe (dos firmas permitirían saltarse el candado de términos B2B)',
    (to_regprocedure('public.cargar_neta_solicitud(bigint,text,numeric,text,numeric,numeric,jsonb,date,text,integer,integer,integer,numeric,numeric,numeric)') is not null)::text, 'false',
    to_regprocedure('public.cargar_neta_solicitud(bigint,text,numeric,text,numeric,numeric,jsonb,date,text,integer,integer,integer,numeric,numeric,numeric)') is null, null
  union all select 3, 'ninguna otra firma de 16 argumentos (p.ej. con el último parámetro numeric) coexiste',
    (to_regprocedure('public.cargar_neta_solicitud(bigint,text,numeric,text,numeric,numeric,jsonb,date,text,integer,integer,integer,numeric,numeric,numeric,numeric)') is not null)::text, 'false',
    to_regprocedure('public.cargar_neta_solicitud(bigint,text,numeric,text,numeric,numeric,jsonb,date,text,integer,integer,integer,numeric,numeric,numeric,numeric)') is null, null
  union all select 4, 'permisos de la RPC: authenticated sí; anon y PUBLIC no',
    coalesce((select 'auth=' || auth_x::text || ' · anon=' || anon_x::text || ' · public=' || public_x::text from fi), 'AUSENTE'), 'auth=true · anon=false · public=false',
    coalesce((select auth_x and not anon_x and not public_x from fi), false), null
  union all select 5, 'cada cotización bajo solicitud (fila en cotizacion_tarifa_solicitud) con terminosB2B en payload lo tiene como objeto jsonb completo, no un número suelto',
    (select count(*) from public.cotizaciones c join public.cotizacion_tarifa_solicitud t on t.cotizacion_id = c.id
       where c.payload ? 'terminosB2B' and jsonb_typeof(c.payload -> 'terminosB2B') <> 'object')::text, '0',
    (select count(*) from public.cotizaciones c join public.cotizacion_tarifa_solicitud t on t.cotizacion_id = c.id
       where c.payload ? 'terminosB2B' and jsonb_typeof(c.payload -> 'terminosB2B') <> 'object') = 0, null
  union all select 6, 'la 270/271 siguen íntegras: anon sin permisos sobre cotizacion_tarifa_solicitud y authenticated solo lectura',
    'anon=' || (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'cotizacion_tarifa_solicitud' and grantee = 'anon')::text
      || ' · escritura=' || (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'cotizacion_tarifa_solicitud' and grantee = 'authenticated' and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'))::text,
    'anon=0 · escritura=0',
    (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'cotizacion_tarifa_solicitud' and grantee = 'anon') = 0
      and (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'cotizacion_tarifa_solicitud' and grantee = 'authenticated' and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')) = 0, null
  union all select 7, 'ninguna cotización SIN fila en cotizacion_tarifa_solicitud quedó con terminosB2B escrito por este RPC (ese camino solo lo escribe TypeScript; informativo, no bloquea)',
    (select count(*) from public.cotizaciones c where c.payload ? 'terminosB2B'
       and not exists (select 1 from public.cotizacion_tarifa_solicitud t where t.cotizacion_id = c.id))::text, 'cualquiera', true, null
)
select n, control, observado, esperado, case when ok then 'OK' else coalesce(nivel, 'FALLA') end as estado from filas
union all
select 99, 'VEREDICTO GLOBAL', case when count(*) filter (where not ok and nivel is null) = 0 then '350 CORRECTA' else '350 CON FALLAS' end, '350 CORRECTA',
       case when count(*) filter (where not ok and nivel is null) = 0 then 'OK' else 'FALLA' end from filas
order by n;
