-- ─────────────────────────────────────────────────────────────────────────
-- 362 · avisos_tipo_check = UNIÓN de los tipos de aviso de cada función aplicada (#461).
-- ADITIVA y SIN PÉRDIDA: no borra avisos, no desactiva el CHECK y nunca quita un tipo ya admitido.
--
-- POR QUÉ: la 323, la 340 y (en su versión original) la 355 reemplazaban `avisos_tipo_check` por una lista FIJA. El resultado dependía
-- del orden de aplicación: 355 después de 340/343 borraba `cotizacion_publica`/`compra_por_vencer` (y fallaba si ya había filas de
-- ellos); 340 después de 355 borraba `programa_comision_sin_configurar`. Esta migración repara cualquiera de esos órdenes: reconstruye
-- la lista desde la definición VIGENTE y le suma el tipo de cada función que está aplicada en esta base:
--   · 355 (columna programas.pct_participacion_b2b)        → programa_comision_sin_configurar
--   · 340 (función avisar_cotizacion_publica)               → cotizacion_publica
--   · 343 (columna avisos.compra_fin)                       → compra_por_vencer
-- más cualquier tipo que ya exista en las filas de `avisos`. Si todo ya está admitido no hace nada (idempotente).
-- Si el CHECK no tiene la forma esperada, ABORTA sin cambios. La 355 corregida (no sobrescribe la lista) NO la necesita: es para las bases
-- donde la 355 ORIGINAL ya corrió o donde 340 corrió después de la 355.
-- Número 362: libre en todas las ramas y árboles de trabajo al 2026-12-12 (la 361 es de #461; 340-349 solo existen en la consolidada).
-- Orden: preflight_362 → 362 → postcheck_362. Se puede aplicar en cualquier momento posterior a la 323.
-- ─────────────────────────────────────────────────────────────────────────
begin;

do $$
declare
  v_def text; v_lista text; v_extra text[] := '{}'; v_tipo text; v_tipos text[];
begin
  if to_regclass('public.avisos') is null then raise exception '362 ABORTADA: falta public.avisos (281).'; end if;
  select pg_get_constraintdef(oid) into v_def from pg_constraint where conrelid = 'public.avisos'::regclass and conname = 'avisos_tipo_check';
  if v_def is null then raise exception '362 ABORTADA: falta el CHECK avisos_tipo_check (281/323).'; end if;
  v_lista := substring(v_def from 'ARRAY\[(.*)\]');
  if v_lista is null then raise exception '362 ABORTADA: no se pudo leer la lista de tipos de avisos_tipo_check: %', v_def; end if;

  -- tipos que exigen las funciones aplicadas en ESTA base
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b') then
    v_extra := v_extra || 'programa_comision_sin_configurar'::text;
  end if;
  if to_regprocedure('public.avisar_cotizacion_publica(bigint)') is not null then v_extra := v_extra || 'cotizacion_publica'::text; end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'avisos' and column_name = 'compra_fin') then
    v_extra := v_extra || 'compra_por_vencer'::text;
  end if;
  -- y los que ya existen en las filas (no se pierde ningún aviso)
  select coalesce(array_agg(distinct tipo), '{}') into v_tipos from public.avisos;
  v_extra := v_extra || v_tipos;

  v_tipos := '{}';
  foreach v_tipo in array v_extra loop
    if v_tipo is not null and position(quote_literal(v_tipo) in v_lista) = 0 and not (v_tipo = any (v_tipos)) then v_tipos := v_tipos || v_tipo; end if;
  end loop;

  if cardinality(v_tipos) > 0 then
    alter table public.avisos drop constraint avisos_tipo_check;
    execute format('alter table public.avisos add constraint avisos_tipo_check check (tipo = any (array[%s%s]))', v_lista,
                   (select coalesce(string_agg(format(', %L', t), ''), '') from unnest(v_tipos) t));
  end if;
end $$;

commit;
