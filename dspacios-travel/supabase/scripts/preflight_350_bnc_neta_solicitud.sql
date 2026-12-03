-- PREFLIGHT 350 (#120/términos B2B) · SOLO LECTURA · UNA consulta integral: n · control · observado · esperado · estado. Pegar COMPLETA en el editor SQL (sin begin/rollback).
-- Última fila (n = 99) = VEREDICTO GLOBAL: «LISTA PARA APLICAR» solo si ninguna fila es FALLA. REVISAR = decisión humana.
-- Verifica el ESTADO DE PARTIDA de la firma de cargar_neta_solicitud (debe ser la de 15 argumentos de la 271,
-- ninguna otra) y que no haya ya datos bajo payload.terminosB2B que una corrida anterior fallida pudiera haber dejado.
with
f as (
  select
    (to_regprocedure('public.cargar_neta_solicitud(bigint,text,numeric,text,numeric,numeric,jsonb,date,text,integer,integer,integer,numeric,numeric,numeric)') is not null) as rpc15,
    (to_regprocedure('public.cargar_neta_solicitud(bigint,text,numeric,text,numeric,numeric,jsonb,date,text,integer,integer,integer,numeric,numeric,numeric,jsonb)') is not null) as rpc16,
    (to_regprocedure('public.cargar_neta_solicitud(bigint,text,numeric,text,numeric,numeric,jsonb,date,text,integer,integer,integer,numeric,numeric,numeric,numeric)') is not null) as rpc16_vieja
),
c as (
  select (to_regclass('public.cotizacion_tarifa_solicitud') is not null) as tabla
),
filas as (
  select 1 as n, '270/271 aplicadas: cotizacion_tarifa_solicitud presente' as control, tabla::text as observado, 'true' as esperado, tabla as ok, null::text as nivel from c
  union all select 2, 'RPC cargar_neta_solicitud de 15 argumentos presente (firma de partida, migración 271)', rpc15::text, 'true', rpc15, null from f
  union all select 3, 'RPC cargar_neta_solicitud de 16 argumentos (jsonb) AÚN NO existe (primera vez) — o ya existe de una corrida anterior (reaplicación idempotente)',
    'rpc16=' || rpc16::text, 'false (primera vez) o true (reaplicación, revisar)', true, case when rpc16 then 'REVISAR' else null end from f
  union all select 4, 'coherencia: exactamente UNA firma vigente (15 xor 16), nunca las dos ni ninguna', 'rpc15=' || rpc15::text || ' · rpc16=' || rpc16::text, 'rpc15 xor rpc16', (rpc15 <> rpc16), null from f
  union all select 5, 'ninguna firma vieja de 16 argumentos con el tipo anterior (numeric) rondando — habría dos versiones candidatas a confundirse', rpc16_vieja::text, 'false', not rpc16_vieja, null from f
  union all select 6, 'ninguna cotización trae ya payload.terminosB2B (esta migración es la primera en escribirlo desde el RPC; si hay filas, vienen del camino TypeScript normal, informativo)',
    (select count(*) from public.cotizaciones where payload ? 'terminosB2B')::text, 'cualquiera', true, 'REVISAR'
  union all select 7, 'transacciones abiertas sin actividad > 1 min (retendrían el candado del DROP/CREATE FUNCTION)',
    (select count(*) from pg_stat_activity where state = 'idle in transaction' and now() - state_change > interval '1 minute')::text, '0',
    (select count(*) from pg_stat_activity where state = 'idle in transaction' and now() - state_change > interval '1 minute') = 0, 'REVISAR'
)
select n, control, observado, esperado, case when ok then 'OK' else coalesce(nivel, 'FALLA') end as estado from filas
union all
select 99, 'VEREDICTO GLOBAL', case when count(*) filter (where not ok and nivel is null) = 0 then 'LISTA PARA APLICAR' else 'NO APLICAR' end, 'LISTA PARA APLICAR',
       case when count(*) filter (where not ok and nivel is null) = 0 then 'OK' else 'FALLA' end from filas
order by n;
