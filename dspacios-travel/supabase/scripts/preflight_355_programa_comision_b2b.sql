-- PREFLIGHT · migración 355 (comisión B2B propia de Programas) — SOLO LECTURA, UNA consulta (control · observado · esperado · veredicto).
-- Pégala completa en el editor SQL ANTES de aplicar la 355. También dice si la 355 YA está aplicada y, sobre todo, CUÁL archivo usar:
--   · «LISTA PARA APLICAR: usar la 355 ORIGINAL»  → la base solo admite tipos de aviso que la 355 original conserva.
--   · «LISTA PARA APLICAR: USAR bootstrap_355_conserva_avisos.sql» → la base admite tipos de aviso (consolidación 340/343) que la lista FIJA de la 355
--     original borraría o que harían fallar su ADD CONSTRAINT por filas existentes. NO aplique la 355 original: use el bootstrap (mismos objetos, sin pérdida).
with fijos as (
  select array['soporte_pago_nuevo', 'soporte_pago_reemplazado', 'solicitud_contrato', 'programa_comision_sin_configurar']::text[] as t
), admitidos as (
  select coalesce(array_agg(m[1] order by m[1]), '{}'::text[]) as t
    from pg_constraint k, regexp_matches(pg_get_constraintdef(k.oid), '''([^'']+)''::text', 'g') as m
   where k.conrelid = to_regclass('public.avisos') and k.conname = 'avisos_tipo_check'
), fuera as (
  select coalesce(array(select unnest(a.t) except select unnest(f.t) order by 1), '{}'::text[]) as t from admitidos a, fijos f
), c(orden, control, observado, esperado, nivel, ok) as (
  select 1, 'existen programas y aliados_b2b', case when to_regclass('public.programas') is not null and to_regclass('public.aliados_b2b') is not null then 'presentes' else 'ausentes' end, 'presentes', 'BLOQUEA', to_regclass('public.programas') is not null and to_regclass('public.aliados_b2b') is not null
  union all select 2, 'reservar_numero_contrato(text) existe (287, único punto de numeración)', case when to_regprocedure('public.reservar_numero_contrato(text)') is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', to_regprocedure('public.reservar_numero_contrato(text)') is not null
  union all select 3, 'existen avisos y f281_destinatarios(text, uuid) (281/323)', case when to_regclass('public.avisos') is not null and to_regprocedure('public.f281_destinatarios(text, uuid)') is not null then 'presentes' else 'ausentes' end, 'presentes', 'BLOQUEA', to_regclass('public.avisos') is not null and to_regprocedure('public.f281_destinatarios(text, uuid)') is not null
  union all select 4, 'registrar_comision_b2b_reserva (205, tarifario/paquetes) existe y la 355 no la toca', case when to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null
  union all select 5, 'HISTORIAL: ¿la 355 ya está aplicada? (programas.pct_participacion_b2b y aliados_b2b.programa_id)',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b')
                   or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'programa_id') then 'YA APLICADA (objetos presentes)' else 'no aplicada' end,
         'no aplicada', 'INFO',
         not (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b')
           or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'programa_id'))
  -- #461 · COMPATIBILIDAD DE AVISOS con la 355 ORIGINAL (no se edita). Su lista fija borra los tipos admitidos que no son los 3 de la 323 + el suyo,
  -- y su ADD CONSTRAINT FALLA si ya hay filas de esos tipos. El bootstrap reconstruye la lista desde la definición vigente (conserva todo).
  union all select 6, 'avisos_tipo_check existe y su lista de tipos es legible (el bootstrap la reconstruye desde ahí)',
         coalesce((select cardinality(t) || ' tipo(s) legibles' from admitidos where cardinality(t) > 0), 'ilegible o ausente'), '≥ 1 tipo legible', 'BLOQUEA',
         coalesce((select cardinality(t) > 0 from admitidos), false)
  union all select 7, 'tipos admitidos que la 355 ORIGINAL borraría o cuyas filas la harían fallar (si hay alguno: USAR el bootstrap, no la original)',
         coalesce((select nullif(array_to_string(t, ', '), '') from fuera), 'ninguno'), 'ninguno', 'INFO',
         coalesce((select cardinality(t) = 0 from fuera), true)
  union all select 8, 'INFO · avisos existentes por tipo (ni la original ni el bootstrap borran ninguno)', coalesce((select string_agg(tipo || '=' || n, ', ' order by tipo) from (select tipo, count(*) n from public.avisos group by tipo) x), '(sin avisos)'), 'cualquiera', 'INFO', true
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan', '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'NO APLICAR'
            when exists (select 1 from c where orden = 5 and not ok) then 'YA APLICADA (no repetir; aplica 360/361 y revisa los avisos con preflight_362)'
            when exists (select 1 from c where orden = 7 and not ok) then 'LISTA PARA APLICAR: USAR bootstrap_355_conserva_avisos.sql (la 355 original NO es compatible con los avisos de esta base)'
            else 'LISTA PARA APLICAR: usar la 355 ORIGINAL' end
order by 1;
