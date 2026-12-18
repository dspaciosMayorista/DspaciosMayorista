-- POSTCHECK · migración 362 — SOLO LECTURA, UNA consulta (control · observado · esperado · veredicto + VEREDICTO GLOBAL).
with chk as (
  select pg_get_constraintdef(oid) as def, convalidated from pg_constraint where conrelid = to_regclass('public.avisos') and conname = 'avisos_tipo_check'
), admitidos as (
  select coalesce(array_agg(m[1] order by m[1]), '{}') as t from chk, regexp_matches(chk.def, '''([^'']+)''::text', 'g') as m
), exigidos as (
  select array_remove(array[
    case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b') then 'programa_comision_sin_configurar' end,
    case when to_regprocedure('public.avisar_cotizacion_publica(bigint)') is not null then 'cotizacion_publica' end,
    case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'avisos' and column_name = 'compra_fin') then 'compra_por_vencer' end
  ], null) as t
), c(orden, control, observado, esperado, ok) as (
  select 1, 'avisos_tipo_check existe y está VALIDADO', coalesce((select case when convalidated then 'validado' else 'sin validar' end from chk), 'ausente'), 'validado', coalesce((select convalidated from chk), false)
  union all select 2, 'todo tipo exigido por una función aplicada está admitido', coalesce((select nullif(array_to_string(array(select unnest(e.t) except select unnest(a.t)), ', '), '') from exigidos e, admitidos a), 'ninguno falta'), 'ninguno falta',
         coalesce((select cardinality(array(select unnest(e.t) except select unnest(a.t))) = 0 from exigidos e, admitidos a), false)
  union all select 3, 'los tres tipos base (323) siguen admitidos', (select array_to_string(array(select unnest(array['soporte_pago_nuevo', 'soporte_pago_reemplazado', 'solicitud_contrato']) except select unnest(t) from admitidos), ', ') from admitidos), '(vacío)',
         (select cardinality(array(select unnest(array['soporte_pago_nuevo', 'soporte_pago_reemplazado', 'solicitud_contrato']) except select unnest(t) from admitidos)) = 0 from admitidos)
  union all select 4, 'ningún aviso existente quedó fuera de la lista admitida', (select count(*)::text from public.avisos a where not exists (select 1 from admitidos d where a.tipo = any (d.t))), '0',
         (select count(*) from public.avisos a where not exists (select 1 from admitidos d where a.tipo = any (d.t))) = 0
  union all select 5, 'INFO · avisos por tipo', coalesce((select string_agg(tipo || '=' || n, ', ' order by tipo) from (select tipo, count(*) n from public.avisos group by tipo) x), '(sin avisos)'), 'cualquiera', true
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when bool_and(ok) then '362 CORRECTA' else '362 CON PROBLEMAS' end from c
order by 1;
