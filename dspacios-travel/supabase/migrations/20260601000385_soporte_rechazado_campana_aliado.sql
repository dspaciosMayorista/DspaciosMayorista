-- 385 · AVISO EN LA CAMPANA DEL PORTAL B2B CUANDO UN USUARIO INTERNO RECHAZA UN SOPORTE DE PAGO. PR #463 (corrección del dueño en Preview). ADITIVA e idempotente. No edita ninguna migración anterior.
--
-- QUÉ HACE. Cuando `soporte_rechazar` (345/354) registra el aviso durable del rechazo (`soporte_rechazo_aviso`), un disparador AFTER INSERT crea, EN LA MISMA TRANSACCIÓN, un aviso de campana
-- (`avisos`, tipo 'soporte_pago_rechazado') para cada cuenta de aliado DUEÑA del contrato. La campana del portal (la misma de siempre: sondeo, contador, no leído → leído al abrir) lo muestra tal cual.
--   · DESTINATARIOS = los mismos del correo de rechazo (`f354_destinatarios_rechazo`): cuentas activas de aliado (agencia/freelance) de la MISMA agencia (tenant), con la identidad ORIGINAL fijada al rechazar
--     (`subido_por`, `b2b_usuario_id`, `aliado_id`) y solo si el rechazo conserva la identidad ESTABLE del contrato (`contrato_uid`, 284). Nunca por nombre, nunca por el número del contrato HOY.
--     La única diferencia con el correo: aquí NO se exige que la cuenta tenga correo — la campana no depende del correo, ni de que esté habilitado, ni de que salga.
--   · SIN DUPLICADOS: índice único parcial (usuario_id, soporte_id) para el tipo nuevo + ON CONFLICT DO NOTHING. Un soporte se rechaza una sola vez (queda no vigente); reintentar el correo no toca `avisos`.
--   · NÚMERO REUTILIZADO: el aviso nace con el número del contrato AL RECHAZAR y sigue el mismo ciclo de vida que todos los avisos (281): si el contrato deja de existir el aviso se ARCHIVA y la campana ya no lo lista;
--     si se renumera, se traslada. Un contrato nuevo con el mismo número nunca hereda el aviso de uno viejo, ni se avisa a su dueño por un rechazo ajeno (los destinatarios salen del snapshot de ids del rechazo).
--   · SIN RETROACTIVO: solo filas NUEVAS de `soporte_rechazo_aviso` generan aviso de campana. No se reescribe ni se inserta nada por rechazos anteriores (un backfill requeriría autorización aparte).
--   · NO toca `soporte_rechazar`/`soporte_corregir`/aceptar/eliminar (siguen con el cuerpo verificado de la 354), ni abonos, ni saldos, ni el correo.
--   · `avisos_tipo_check` se reconstruye como UNIÓN que nunca encoge (los tipos que admite hoy + los de todas las filas + los de la aplicación + el nuevo), en un solo bloque con la tabla bloqueada — el mismo patrón de la 383,
--     sin objetos de otras líneas de trabajo. Sobre un esquema que ya tiene la 383 (cotizacion_publica, compra_por_vencer) los conserva.
-- Orden: preflight_385 → 385 → postcheck_385. Requiere la 354 (columnas durables de `soporte_rechazo_aviso`). Rollback: supabase/scripts/rollback_385_soporte_rechazado_campana.sql.
do $do385$
begin
  if to_regclass('public.avisos') is null then raise exception '385 ABORTADA: falta public.avisos (281).'; end if;
  if to_regclass('public.soporte_rechazo_aviso') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso' and column_name = 'contrato_uid')
     or to_regprocedure('public.f354_destinatarios_rechazo(bigint)') is null then
    raise exception '385 ABORTADA: falta la 354 (soporte_rechazo_aviso con contrato_uid y f354_destinatarios_rechazo).';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'avisos' and column_name = 'soporte_id') then
    raise exception '385 ABORTADA: falta avisos.soporte_id (281).';
  end if;
end $do385$;

-- ── 1) avisos_tipo_check = UNIÓN (un solo bloque, tabla bloqueada) ───────────────────────────────────────────────────────────────────────────
do $do385$
declare
  v_def text; v_lista text; v_actual text[]; v_final text[]; v_faltan text[];
  c_aplicacion constant text[] := array['soporte_pago_nuevo', 'soporte_pago_reemplazado', 'solicitud_contrato', 'programa_comision_sin_configurar', 'interes_cotizacion_programa', 'soporte_pago_rechazado'];
begin
  lock table public.avisos in access exclusive mode;
  select pg_get_constraintdef(oid) into v_def from pg_constraint where conrelid = 'public.avisos'::regclass and conname = 'avisos_tipo_check';
  if v_def is null then raise exception '385 ABORTADA: falta el CHECK avisos_tipo_check (281/323).'; end if;
  v_lista := substring(v_def from 'ARRAY\[(.*)\]');
  if v_lista is null then raise exception '385 ABORTADA: no se pudo leer la lista de tipos de avisos_tipo_check: %', v_def; end if;
  select coalesce(array_agg(distinct m[1]), '{}') into v_actual from regexp_matches(v_lista, '''([^'']+)''', 'g') as m;
  if cardinality(v_actual) = 0 then raise exception '385 ABORTADA: la lista de tipos del CHECK está vacía: %', v_def; end if;
  v_final := v_actual || c_aplicacion || coalesce((select array_agg(distinct tipo) from public.avisos), '{}');
  select coalesce(array_agg(distinct t order by t), '{}') into v_final from unnest(v_final) t where t is not null;
  select coalesce(array_agg(t order by t), '{}') into v_faltan from unnest(v_final) t where t <> all (v_actual);
  if cardinality(v_faltan) > 0 then
    alter table public.avisos drop constraint avisos_tipo_check;
    execute format('alter table public.avisos add constraint avisos_tipo_check check (tipo = any (array[%s]))', (select string_agg(quote_literal(t), ', ' order by t) from unnest(v_final) t));
    raise notice '385: avisos_tipo_check ahora admite % tipo(s) más: %', cardinality(v_faltan), array_to_string(v_faltan, ', ');
  else
    raise notice '385: avisos_tipo_check ya admite todos los tipos; sin cambios.';
  end if;
end $do385$;

-- ── 2) Un aviso de campana por (cuenta, soporte rechazado): la idempotencia la garantiza la base ───────────────────────────────────────────
create unique index if not exists uq_avisos_soporte_rechazado on public.avisos (usuario_id, soporte_id) where tipo = 'soporte_pago_rechazado' and soporte_id is not null;

-- ── 3) Destinatarios de la campana: los del correo, sin exigir correo ────────────────────────────────────────────────────────────────────
create or replace function public.f385_destinatarios_campana(p_aviso bigint) returns table (usuario_id uuid)
language sql stable security definer set search_path = '' as $$
  select distinct u.id
    from public.soporte_rechazo_aviso a
    join public.usuarios u on u.tenant = a.tenant
   where a.id = p_aviso and a.contrato_uid is not null and u.activo and u.rol::text in ('agencia', 'freelance')
     and (u.id = a.subido_por or (a.b2b_usuario_id is not null and u.id = a.b2b_usuario_id) or (a.aliado_id is not null and u.aliado_id = a.aliado_id))
   order by 1 limit 50
$$;
revoke all on function public.f385_destinatarios_campana(bigint) from public, anon, authenticated;
grant execute on function public.f385_destinatarios_campana(bigint) to service_role;

-- ── 4) El aviso nace con el rechazo, en la misma transacción ────────────────────────────────────────────────────────────────────────────
create or replace function public.f385_aviso_campana_rechazo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- El soporte es el id estable del rechazo; el número es el del contrato AL RECHAZAR (se archiva/traslada con el contrato, como todo aviso, 281).
  insert into public.avisos (usuario_id, tipo, numero_contrato, soporte_id)
  select d.usuario_id, 'soporte_pago_rechazado', new.numero_contrato_al_rechazar, new.soporte_id
    from public.f385_destinatarios_campana(new.id) d
   where new.soporte_id is not null and new.numero_contrato_al_rechazar is not null
  on conflict (usuario_id, soporte_id) where tipo = 'soporte_pago_rechazado' and soporte_id is not null do nothing;
  return null;
end $$;
revoke all on function public.f385_aviso_campana_rechazo() from public, anon, authenticated;

drop trigger if exists trg_f385_aviso_campana_rechazo on public.soporte_rechazo_aviso;
create trigger trg_f385_aviso_campana_rechazo after insert on public.soporte_rechazo_aviso
  for each row execute function public.f385_aviso_campana_rechazo();

comment on function public.f385_destinatarios_campana(bigint) is '385: cuentas de aliado dueñas del contrato de un rechazo (ids originales + contrato_uid), sin exigir correo. Solo service_role.';
comment on function public.f385_aviso_campana_rechazo() is '385: crea el aviso de campana del aliado al registrarse un rechazo de soporte (misma transacción; idempotente por (cuenta, soporte)).';
