-- Preflight 385 — SOLO LECTURA, UNA sola consulta. Ejecutar ANTES de la migración 385 (aviso de campana del aliado por un soporte rechazado). PR #463.
-- Control · observado · esperado · estado (OK · INFO · BLOQUEA) + un VEREDICTO que agrega TODAS las filas: LISTA PARA APLICAR / SIN CAMBIOS / NO APLICAR.
-- La 385 requiere la cadena de soportes completa (354). No aplica retroactivamente: los rechazos anteriores NO reciben aviso de campana (se informa cuántos hay).
with
tipos as (
  select coalesce(array_agg(distinct m[1] order by m[1]), '{}') as lista
    from regexp_matches(coalesce((select substring(pg_get_constraintdef(oid) from 'ARRAY\[(.*)\]') from pg_constraint where conrelid = to_regclass('public.avisos') and conname = 'avisos_tipo_check'), ''), '''([^'']+)''', 'g') as m
),
md5s as (
  select 'f385_destinatarios_campana(bigint)' as f, 'e10123cd41b22709b1daba9771342f61' as esperado, (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = to_regprocedure('public.f385_destinatarios_campana(bigint)')) as v
  union all select 'f385_aviso_campana_rechazo()', 'cda6314c76671eade1777814b218d3f7', (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = to_regprocedure('public.f385_aviso_campana_rechazo()'))
),
ctl(ord, control, observado, esperado, estado) as (
  select 10, '281: tabla avisos con soporte_id y CHECK avisos_tipo_check legible',
         case when to_regclass('public.avisos') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'avisos' and column_name = 'soporte_id') and cardinality((select lista from tipos)) > 0 then 'presente' else 'falta o ilegible' end, 'presente',
         case when to_regclass('public.avisos') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'avisos' and column_name = 'soporte_id') and cardinality((select lista from tipos)) > 0 then 'OK' else 'BLOQUEA' end
  union all select 11, '354: soporte_rechazo_aviso con contrato_uid y f354_destinatarios_rechazo (aplica antes la cadena de soportes)',
         case when to_regclass('public.soporte_rechazo_aviso') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso' and column_name = 'contrato_uid') and to_regprocedure('public.f354_destinatarios_rechazo(bigint)') is not null then 'presente' else 'FALTA' end, 'presente',
         case when to_regclass('public.soporte_rechazo_aviso') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso' and column_name = 'contrato_uid') and to_regprocedure('public.f354_destinatarios_rechazo(bigint)') is not null then 'OK' else 'BLOQUEA' end
  union all select 20, 'tipos que el CHECK admite hoy (se conservan todos)', coalesce(array_to_string((select lista from tipos), ', '), ''), '(informativo)', 'INFO'
  union all select 21, 'tipos presentes en filas de avisos que el CHECK NO admite (la unión de la 385 los incluiría)', coalesce((select string_agg(distinct a.tipo, ', ') from public.avisos a where a.tipo <> all ((select lista from tipos)::text[])), '(ninguno)'), '(ninguno)', 'INFO'
  union all select 30, 'el CHECK ya admite soporte_pago_rechazado', case when 'soporte_pago_rechazado' = any ((select lista from tipos)::text[]) then 'sí' else 'no (la 385 lo añade)' end, 'sí tras la 385', 'INFO'
  union all select 31, 'índice único uq_avisos_soporte_rechazado', case when exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'uq_avisos_soporte_rechazado' and indexdef ilike 'create unique index%') then 'presente' else 'ausente' end, 'presente tras la 385', 'INFO'
  union all select 32, 'disparador trg_f385_aviso_campana_rechazo habilitado en soporte_rechazo_aviso',
         coalesce((select 'tgenabled=' || t.tgenabled::text from pg_trigger t where t.tgrelid = to_regclass('public.soporte_rechazo_aviso') and t.tgname = 'trg_f385_aviso_campana_rechazo' and not t.tgisinternal), 'ausente'), 'tgenabled=O tras la 385',
         case when exists (select 1 from pg_trigger t where t.tgrelid = to_regclass('public.soporte_rechazo_aviso') and t.tgname = 'trg_f385_aviso_campana_rechazo' and not t.tgisinternal and t.tgenabled <> 'O') then 'BLOQUEA' else 'INFO' end
  union all select 40 + row_number() over (order by m.f), 'función ' || m.f, coalesce('md5 ' || left(m.v, 8), 'ausente'), 'ausente o md5 ' || left(m.esperado, 8),
         case when m.v is null or m.v = m.esperado then 'OK' else 'BLOQUEA' end from md5s m
  union all select 50, 'avisos de campana de rechazo ya creados', (select count(*) from public.avisos where tipo = 'soporte_pago_rechazado')::text, '(informativo)', 'INFO'
  union all select 51, 'rechazos anteriores a la 385 (NO reciben aviso de campana: no hay retroactivo)', case when to_regclass('public.soporte_rechazo_aviso') is null then 'n/a (la 354 no está aplicada)' else (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.soporte_rechazo_aviso a where not exists (select 1 from public.avisos x where x.tipo = ''soporte_pago_rechazado'' and x.soporte_id = a.soporte_id)', false, true, '')))[1]::text end, '(informativo)', 'INFO'
),
res as (
  select count(*) filter (where estado = 'BLOQUEA') as n_bloquea, string_agg(control, ' · ' order by ord) filter (where estado = 'BLOQUEA') as cuales,
         ('soporte_pago_rechazado' = any ((select lista from tipos)::text[]) and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'uq_avisos_soporte_rechazado')
          and exists (select 1 from md5s where f like 'f385_destinatarios%' and v = esperado) and exists (select 1 from md5s where f like 'f385_aviso%' and v = esperado)
          and exists (select 1 from pg_trigger t where t.tgrelid = to_regclass('public.soporte_rechazo_aviso') and t.tgname = 'trg_f385_aviso_campana_rechazo' and not t.tgisinternal and t.tgenabled = 'O')) as completa
    from ctl
)
select ord, control, observado, esperado, estado from ctl
union all
select 9999, 'VEREDICTO', '', '',
  case when r.n_bloquea > 0 then 'NO APLICAR — ' || r.n_bloquea || ' control(es) bloquean: ' || r.cuales
       when r.completa then 'SIN CAMBIOS — la 385 ya está aplicada por completo (puede repetirse; es idempotente): corre postcheck_385'
       else 'LISTA PARA APLICAR — la 385 crea el aviso de campana del aliado por rechazos NUEVOS (sin retroactivo); el correo no interviene' end
  from res r
order by 1;
