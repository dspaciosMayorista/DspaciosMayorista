-- PREFLIGHT · migración 362 (avisos_tipo_check = unión de los tipos de cada función aplicada) — SOLO LECTURA.
-- UNA sola consulta: pégala completa en el editor SQL. Devuelve control · observado · esperado · veredicto y, al final, el VEREDICTO GLOBAL.
-- BLOQUEA = si falla, no apliques la 362. INFO = informa, no bloquea.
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
), filas as (
  select coalesce(string_agg(tipo || '=' || n, ', ' order by tipo), '(sin avisos)') as resumen,
         coalesce((select array_agg(distinct tipo) from public.avisos), '{}') as tipos
    from (select tipo, count(*) n from public.avisos group by tipo) x
), c(orden, control, observado, esperado, nivel, ok) as (
  select 1, 'existe public.avisos', coalesce(to_regclass('public.avisos')::text, 'ausente'), 'public.avisos', 'BLOQUEA', to_regclass('public.avisos') is not null
  union all select 2, 'existe avisos_tipo_check con una lista legible (ARRAY[...])', coalesce((select case when cardinality(a.t) > 0 then cardinality(a.t) || ' tipo(s) legibles' else 'ilegible' end from admitidos a), 'ausente'), '≥ 1 tipo legible', 'BLOQUEA',
         exists (select 1 from chk) and (select cardinality(t) from admitidos) > 0
  union all select 3, 'INFO · tipos admitidos hoy', coalesce((select array_to_string(t, ', ') from admitidos), '—'), 'cualquiera', 'INFO', true
  union all select 4, 'INFO · avisos existentes por tipo (no se borra ninguno)', (select resumen from filas), 'cualquiera', 'INFO', true
  union all select 5, 'tipos que exigen las funciones aplicadas aquí y hoy NO están admitidos',
         coalesce((select nullif(array_to_string(array(select unnest(e.t) except select unnest(a.t)), ', '), '') from exigidos e, admitidos a), 'ninguno'), 'ninguno (si hay alguno, la 362 es necesaria)', 'INFO',
         coalesce((select cardinality(array(select unnest(e.t) except select unnest(a.t))) = 0 from exigidos e, admitidos a), true)
  union all select 6, 'filas de avisos con un tipo que el CHECK no admite (solo posible con el CHECK NOT VALID)',
         coalesce((select array_to_string(array(select unnest(f.tipos) except select unnest(a.t)), ', ') from filas f, admitidos a), ''), 'ninguna', 'INFO',
         coalesce((select cardinality(array(select unnest(f.tipos) except select unnest(a.t))) = 0 from filas f, admitidos a), true)
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan', '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'NO APLICAR'
            when exists (select 1 from c where orden in (5, 6) and not ok) then 'APLICAR LA 362 (hay tipos exigidos sin admitir)'
            else 'NO NECESARIA (todos los tipos ya están admitidos)' end
order by 1;
