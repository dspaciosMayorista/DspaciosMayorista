-- Preflight 352 (solo lectura, UNA consulta; columna estado por control). Esperado: ningún REVISAR/FALLA antes de aplicar.
select n, control, actual, esperado,
       case when estado_sql then 'OK' else coalesce(fallo, 'FALLA') end as estado
from (
  select 1 as n, 'marcar_generacion_fallida (181), con o sin p_automatico' as control,
         (to_regprocedure('public.marcar_generacion_fallida(bigint,bigint,bigint,text)') is not null
           or to_regprocedure('public.marcar_generacion_fallida(bigint,bigint,bigint,text,boolean)') is not null)::text as actual,
         'true' as esperado,
         (to_regprocedure('public.marcar_generacion_fallida(bigint,bigint,bigint,text)') is not null
           or to_regprocedure('public.marcar_generacion_fallida(bigint,bigint,bigint,text,boolean)') is not null) as estado_sql, null::text as fallo
  union all select 12, 'iniciar_generacion_tarifario (181) presente — esta migración la redefine completa para observar antes/revision dentro de su propia operación',
         (to_regprocedure('public.iniciar_generacion_tarifario(bigint)') is not null)::text, 'true',
         to_regprocedure('public.iniciar_generacion_tarifario(bigint)') is not null, null
  union all select 2, 'tarifario_manifiesto/tarifario_publicacion_avanzar_i presentes (260)',
         (to_regclass('public.tarifario_manifiesto') is not null and to_regprocedure('public.tarifario_publicacion_avanzar_i(bigint,bigint)') is not null)::text, 'true',
         (to_regclass('public.tarifario_manifiesto') is not null and to_regprocedure('public.tarifario_publicacion_avanzar_i(bigint,bigint)') is not null), null
  union all select 3, 'tarifario_manifiesto_crear (260), con o sin p_automatico',
         (to_regprocedure('public.tarifario_manifiesto_crear(bigint,bigint,bigint,text,jsonb,jsonb,smallint,text,numeric,text)') is not null
           or to_regprocedure('public.tarifario_manifiesto_crear(bigint,bigint,bigint,text,jsonb,jsonb,smallint,text,numeric,text,boolean)') is not null)::text, 'true',
         (to_regprocedure('public.tarifario_manifiesto_crear(bigint,bigint,bigint,text,jsonb,jsonb,smallint,text,numeric,text)') is not null
           or to_regprocedure('public.tarifario_manifiesto_crear(bigint,bigint,bigint,text,jsonb,jsonb,smallint,text,numeric,text,boolean)') is not null), null
  union all select 4, 'armado_paquetes.tarifario_fallo_automatico NO existe todavía (0 = primera vez, 1 = reaplicación idempotente)',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'armado_paquetes' and column_name = 'tarifario_fallo_automatico')::text, '0 o 1',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'armado_paquetes' and column_name = 'tarifario_fallo_automatico') in (0, 1), null
  union all select 5, 'tarifario_manifiesto.origen_automatico (0 = primera vez, 1 = reaplicación idempotente)',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'tarifario_manifiesto' and column_name = 'origen_automatico')::text, '0 o 1',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'tarifario_manifiesto' and column_name = 'origen_automatico') in (0, 1), null
  union all select 6, 'trigger tarifario_fallo_automatico_reset_trg ya presente (0 = primera vez, 1 = reaplicación idempotente)',
         (select count(*) from pg_trigger where not tgisinternal and tgname = 'tarifario_fallo_automatico_reset_trg')::text, '0 o 1',
         (select count(*) from pg_trigger where not tgisinternal and tgname = 'tarifario_fallo_automatico_reset_trg') in (0, 1), null
  union all select 7, 'paquetes hoy en tarifario_estado=''fallido'' (informativo; no se tocan)',
         (select count(*) from public.armado_paquetes where tarifario_estado = 'fallido')::text, 'cualquiera', true, null
  union all select 8, 'publicaciones encoladas hoy (informativo: la 352 redefine tarifario_publicacion_avanzar_i — no cambia su lógica salvo la bandera nueva y el candado de la fase ''limpiando'', pero conviene saber si hay cola viva)',
         (select count(*) from public.tarifario_publicacion_cola)::text, 'cualquiera', true, null
  union all select 9, 'de esas, cuántas están en fase ''limpiando'' (informativo: un fallo ahí ya NO tocará armado_paquetes tras aplicar)',
         (select count(*) from public.tarifario_publicacion_cola where estado = 'limpiando')::text, 'cualquiera', true, null
  union all select 10, 'marcar_fallo_inicio_automatico ya presente (0 = primera vez, 1 = reaplicación idempotente)',
         (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'marcar_fallo_inicio_automatico')::text, '0 o 1',
         (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'marcar_fallo_inicio_automatico') in (0, 1), null
  union all select 11, 'transacciones abiertas sin actividad > 1 min (retendrían el candado del ALTER TABLE/CREATE OR REPLACE FUNCTION)',
         (select count(*) from pg_stat_activity where state = 'idle in transaction' and now() - state_change > interval '1 minute')::text, '0',
         (select count(*) from pg_stat_activity where state = 'idle in transaction' and now() - state_change > interval '1 minute') = 0, 'REVISAR'
) q order by n;
