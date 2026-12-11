-- Preflight 354 — solo lectura. Calcula los md5 REALES de las funciones que la 354 va a reemplazar (para pegarlos en
-- la migración, en vez de los placeholders "PENDIENTE_PREFLIGHT_354_*") y confirma que la 345/313 están aplicadas.
-- Ejecutar ANTES de aplicar la 354. No escribe nada.

with funciones as (
  select 'soporte_rechazar' as funcion, to_regprocedure('public.soporte_rechazar(bigint,uuid,text)') as oid
  union all select 'soporte_corregir', to_regprocedure('public.soporte_corregir(bigint,uuid,text,text,text,bigint,text)')
  union all select 'soporte_retirar', to_regprocedure('public.soporte_retirar(bigint,uuid,text)')
  union all select 'soporte_reemplazar', to_regprocedure('public.soporte_reemplazar(bigint,uuid,text,text,text,bigint,text)')
  union all select 'soporte_rechazo_aviso_reclamar', to_regprocedure('public.soporte_rechazo_aviso_reclamar(bigint)')
  union all select 'soporte_rechazo_aviso_cerrar', to_regprocedure('public.soporte_rechazo_aviso_cerrar(bigint,text,integer,text)')
  union all select 'f281_soportes_no_borrar', to_regprocedure('public.f281_soportes_no_borrar()')
  union all select 'f281_soportes_update', to_regprocedure('public.f281_soportes_update()')
)
select
  f.funcion as control,
  coalesce(md5(replace(p.prosrc, chr(13), '')), '<falta la función>') as observado,
  'pegar este valor como ''PENDIENTE_PREFLIGHT_354_' || f.funcion || '''' as esperado,
  case when p.oid is null then 'FALTA — 345 no está aplicada' else 'OK — copiar a la migración 354' end as estado
from funciones f
left join pg_proc p on p.oid = f.oid
union all
select
  'prerrequisitos',
  case
    when to_regclass('public.contrato_soportes_pago') is null then 'falta contrato_soportes_pago'
    when to_regclass('public.soporte_rechazo_aviso') is null then 'falta soporte_rechazo_aviso'
    when not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'corrige_id') then 'falta corrige_id (345)'
    when to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)') is null then 'falta registrar_abono_moneda (313)'
    when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'abono_id') then 'ya aplicada'
    else 'ok'
  end,
  'ok / ya aplicada',
  case
    when to_regclass('public.contrato_soportes_pago') is null or to_regclass('public.soporte_rechazo_aviso') is null
      or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'corrige_id')
      or to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)') is null
    then 'NO APLICAR — falta 345 o 313'
    when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'abono_id') then 'YA APLICADA — no re-aplicar'
    else 'APLICABLE'
  end
union all
select 'VEREDICTO', '', '',
  case
    when to_regclass('public.contrato_soportes_pago') is null or to_regclass('public.soporte_rechazo_aviso') is null
      or to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)') is null
    then 'NO APLICAR: falta la 345 o la 313.'
    when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'abono_id')
    then 'YA APLICADA: no re-aplicar la 354.'
    else 'LISTA PARA APLICAR: copia los 6 md5 de arriba en la migración 354 (reemplazando los placeholders PENDIENTE_PREFLIGHT_354_*) antes de ejecutarla.'
  end;
