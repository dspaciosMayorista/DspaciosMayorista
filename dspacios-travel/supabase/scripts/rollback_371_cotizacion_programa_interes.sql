-- ROLLBACK · migración 371. SE NIEGA si ya hay intereses o avisos del tipo nuevo (se perderían): elimínelos a propósito antes.
-- El CHECK de avisos.tipo se RECONSTRUYE desde su definición vigente QUITANDO solo 'interes_cotizacion_programa' (conserva cualquier otro tipo, p. ej. cotizacion_publica y compra_por_vencer).
begin;
do $$
declare v_def text; v_lista text;
begin
  if exists (select 1 from public.cotizacion_programa_intereses) or exists (select 1 from public.avisos where tipo = 'interes_cotizacion_programa') then
    raise exception 'Rollback 371 rechazado: hay intereses o avisos de interés registrados.';
  end if;
  select pg_get_constraintdef(oid) into v_def from pg_constraint where conrelid = 'public.avisos'::regclass and conname = 'avisos_tipo_check';
  v_lista := substring(v_def from 'ARRAY\[(.*)\]');
  if v_lista is null then raise exception 'Rollback 371: no se pudo leer avisos_tipo_check: %', v_def; end if;
  v_lista := regexp_replace(regexp_replace(v_lista, ',\s*''interes_cotizacion_programa''(::text)?', '', 'g'), '''interes_cotizacion_programa''(::text)?\s*,\s*', '', 'g');
  alter table public.avisos drop constraint avisos_tipo_check;
  execute format('alter table public.avisos add constraint avisos_tipo_check check (tipo = any (array[%s]))', v_lista);
end $$;
drop function if exists public.cotizacion_programa_registrar_interes(bigint, text);
drop table if exists public.cotizacion_programa_intereses;
commit;
