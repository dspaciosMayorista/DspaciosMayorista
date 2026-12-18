-- 373 · COTIZACIONES DE PROGRAMA — recuperación del reclamo: distinguir TRABAJO ACTIVO de un contrato huérfano COMPLETO, y cercar a un titular vencido. PR #461. No edita la 372.
--
-- Hallazgo (auditoría): la 372 trataba un encabezado en `ventas` como «contrato terminado cuyo vínculo falló» ANTES de mirar el arrendamiento. Con la secuencia
--   A inserta el encabezado y se pausa antes de las hijas → B intenta convertir → A falla y revierte,
-- B marcaba la cotización «convertida» con el número de un contrato que A iba a borrar.
--
-- Esta migración (CREATE OR REPLACE de `cotizacion_programa_reclamar`; funciones/tabla/disparador nuevos):
--  1) ORDEN CORRECTO en `reclamar`: (a) mismo reclamo → se retoma; (b) el titular dejó constancia de que el contrato quedó COMPLETO (`completo_en`, ver `cotizacion_programa_completar`) y solo falta el vínculo
--     → se vincula YA (recuperación genuina; ya no hay trabajo activo que proteger); (c) arrendamiento VIGENTE de otro sin esa constancia → «en curso», haya o no encabezado (trabajo activo);
--     (d) arrendamiento VENCIDO: si existe el encabezado SIN constancia → no se adivina: se rechaza con «revisar el contrato X» (nunca se crea un segundo ni se vincula uno a medias);
--     si no existe encabezado → se toma el reclamo (el titular anterior queda DESPLAZADO).
--  2) `cotizacion_programa_completar(cotización, reclamo, número)`: el titular declara, DESPUÉS de crear todo el contrato, que está completo (exige que siga siendo el titular y que el contrato exista con su identidad).
--  3) CERCA contra un titular vencido: tabla `cotizacion_programa_contratos_reclamados` (historial de identidades reclamadas) + disparador BEFORE INSERT en `ventas`: una identidad reclamada solo puede
--     insertar su encabezado mientras sea LA identidad vigente del reclamo; si fue desplazada o liberada, el INSERT falla (no puede aparecer un segundo contrato).
do $$
begin
  if to_regclass('public.cotizacion_programa_conversiones') is null or to_regprocedure('public.cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer)') is null then
    raise exception '373 ABORTADA: falta la 372.';
  end if;
end $$;

alter table public.cotizacion_programa_conversiones add column if not exists completo_en timestamptz;

create table if not exists public.cotizacion_programa_contratos_reclamados (
  contrato_uid  uuid primary key,
  cotizacion_id bigint not null references public.cotizaciones(id) on delete cascade,
  claim_id      uuid not null,
  creado_en     timestamptz not null default now()
);
alter table public.cotizacion_programa_contratos_reclamados enable row level security;   -- sin políticas: solo service_role
revoke all on public.cotizacion_programa_contratos_reclamados from anon, authenticated, public;
grant select, insert, update, delete on public.cotizacion_programa_contratos_reclamados to service_role;
-- las identidades de reclamos ya existentes (372) entran al historial
insert into public.cotizacion_programa_contratos_reclamados (contrato_uid, cotizacion_id, claim_id)
select contrato_uid, cotizacion_id, claim_id from public.cotizacion_programa_conversiones on conflict do nothing;

create or replace function public.cotizacion_programa_reclamar(
  p_cotizacion_id bigint, p_actor uuid, p_programa_id bigint, p_tenant text, p_superadmin boolean, p_huella_oferta text, p_claim uuid, p_contrato_uid uuid, p_ttl_min integer default 15)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  c record; cv record; v_hoy date := (now() at time zone 'America/Bogota')::date; v_num text; v_cot jsonb;
begin
  select id, codigo, tipo, estado, tenant, payload, numero_contrato, vigencia_hasta, fecha_salida into c from public.cotizaciones where id = p_cotizacion_id for update;
  if not found or c.tipo <> 'programa' or not (coalesce(p_superadmin, false) or c.tenant = p_tenant) then
    raise exception 'CONVERSION_NO_ENCONTRADA: la cotización no existe o no se puede convertir.' using errcode = 'F4801';   -- misma respuesta para «no existe», otro tenant u otro tipo
  end if;
  if c.numero_contrato is not null or c.estado = 'convertida' then raise exception 'CONVERSION_YA_CONVERTIDA: esta cotización ya es el contrato %.', c.numero_contrato using errcode = 'F4804'; end if;
  if c.estado <> 'abierta' then raise exception 'CONVERSION_NO_ABIERTA: la cotización no está abierta.' using errcode = 'F4803'; end if;
  if coalesce((c.payload -> 'programaCotizacion' ->> 'programaId')::bigint, -1) <> p_programa_id then
    raise exception 'CONVERSION_PROGRAMA: la cotización no corresponde a este programa.' using errcode = 'F4805';
  end if;
  if p_huella_oferta is null or (c.payload ->> 'huellaOferta') is distinct from p_huella_oferta then
    raise exception 'CONVERSION_OFERTA: la oferta de la reserva no coincide con la cotización guardada.' using errcode = 'F4809';
  end if;
  if c.vigencia_hasta is not null and c.vigencia_hasta < v_hoy then raise exception 'CONVERSION_VENCIDA: la cotización venció; genera una nueva.' using errcode = 'F4806'; end if;
  if c.fecha_salida is not null and c.fecha_salida < v_hoy then raise exception 'CONVERSION_SALIDA_PASADA: la fecha de salida ya pasó; genera una nueva.' using errcode = 'F4807'; end if;

  v_cot := jsonb_build_object('precio', coalesce((c.payload ->> 'precioCotizado')::numeric, -1), 'moneda', c.payload ->> 'moneda',
                              'exigible', coalesce((c.payload -> 'b2bAsistido' ->> 'total_exigible')::numeric, (c.payload ->> 'precioCotizado')::numeric, -1));
  select * into cv from public.cotizacion_programa_conversiones where cotizacion_id = c.id for update;
  if found then
    if cv.estado = 'convertida' then raise exception 'CONVERSION_YA_CONVERTIDA: esta cotización ya es el contrato %.', cv.numero_contrato using errcode = 'F4804'; end if;
    -- (a) la MISMA sesión retoma su reclamo
    if cv.claim_id = p_claim then
      update public.cotizacion_programa_conversiones set actualizado_en = now() where cotizacion_id = c.id;
      return jsonb_build_object('estado', 'reanudada', 'contrato_uid', cv.contrato_uid, 'cotizado', v_cot);
    end if;
    select numero_contrato into v_num from public.ventas where contrato_uid = cv.contrato_uid limit 1;
    -- (b) el titular declaró el contrato COMPLETO y solo falta el vínculo: no queda trabajo activo; se vincula ese contrato (recuperación genuina). Es idempotente con el cierre del propio titular.
    if v_num is not null and cv.completo_en is not null then
      update public.cotizaciones set estado = 'convertida', numero_contrato = v_num where id = c.id;
      update public.cotizacion_programa_conversiones set estado = 'convertida', numero_contrato = v_num, actualizado_en = now() where cotizacion_id = c.id;
      return jsonb_build_object('estado', 'ya_convertida', 'numero', v_num);   -- sin excepción: revertiría esta reparación
    end if;
    -- (c) TRABAJO ACTIVO de otra sesión (arrendamiento vigente): se espera, exista ya el encabezado o no. Nunca se vincula ni se reemplaza algo que otra sesión está escribiendo.
    if cv.actualizado_en > now() - make_interval(mins => greatest(1, p_ttl_min)) then
      raise exception 'CONVERSION_EN_CURSO: otra sesión está convirtiendo esta cotización; espera un momento y recarga.' using errcode = 'F4808';
    end if;
    -- (d) arrendamiento VENCIDO
    if v_num is not null then
      raise exception 'CONVERSION_REVISAR: existe el contrato % de un intento anterior que no se confirmó como completo; revísalo (o revíértelo) antes de reintentar. No se creó ningún contrato nuevo.', v_num using errcode = 'F4812';
    end if;
    -- sin encabezado: se toma el reclamo; el titular anterior queda DESPLAZADO (el disparador de ventas le impedirá insertar su encabezado)
    update public.cotizacion_programa_conversiones set claim_id = p_claim, actor_id = p_actor, contrato_uid = p_contrato_uid, estado = 'reclamada', completo_en = null, actualizado_en = now() where cotizacion_id = c.id;
    insert into public.cotizacion_programa_contratos_reclamados (contrato_uid, cotizacion_id, claim_id) values (p_contrato_uid, c.id, p_claim) on conflict do nothing;
    return jsonb_build_object('estado', 'reemplazada', 'contrato_uid', p_contrato_uid, 'cotizado', v_cot);
  end if;
  insert into public.cotizacion_programa_conversiones (cotizacion_id, claim_id, actor_id, contrato_uid) values (c.id, p_claim, p_actor, p_contrato_uid);
  insert into public.cotizacion_programa_contratos_reclamados (contrato_uid, cotizacion_id, claim_id) values (p_contrato_uid, c.id, p_claim) on conflict do nothing;
  return jsonb_build_object('estado', 'reclamada', 'contrato_uid', p_contrato_uid, 'cotizado', v_cot);
end
$fn$;

-- El titular declara que TODO el contrato quedó creado (se llama antes de intentar el vínculo; si el vínculo falla, esta constancia permite recuperarlo).
create or replace function public.cotizacion_programa_completar(p_cotizacion_id bigint, p_claim uuid, p_numero text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare cv record;
begin
  select * into cv from public.cotizacion_programa_conversiones where cotizacion_id = p_cotizacion_id for update;
  if not found or cv.claim_id <> p_claim then raise exception 'COMPLETAR_SIN_RECLAMO: esta sesión ya no es la titular del reclamo (fue desplazada o liberado).' using errcode = 'F4810'; end if;
  if cv.estado = 'convertida' then return jsonb_build_object('estado', 'ya_vinculada', 'numero', cv.numero_contrato); end if;
  if not exists (select 1 from public.ventas where numero_contrato = p_numero and contrato_uid = cv.contrato_uid) then
    raise exception 'COMPLETAR_SIN_CONTRATO: el contrato % no existe con la identidad reclamada.', p_numero using errcode = 'F4811';
  end if;
  update public.cotizacion_programa_conversiones set completo_en = coalesce(completo_en, now()), actualizado_en = now() where cotizacion_id = p_cotizacion_id;
  return jsonb_build_object('estado', 'completa', 'numero', p_numero);
end
$fn$;

-- CERCA: una identidad reclamada solo inserta su encabezado mientras siga siendo la identidad VIGENTE del reclamo.
create or replace function public.fn_cotizacion_programa_cerca()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare v_vigente boolean;
begin
  if new.contrato_uid is not null and exists (select 1 from public.cotizacion_programa_contratos_reclamados h where h.contrato_uid = new.contrato_uid) then
    -- FOR SHARE: si otra sesión está tomando/liberando el reclamo (tiene la fila bloqueada), esta espera y reevalúa con el resultado COMMITEADO; y mientras este INSERT esté en curso, la toma del reclamo espera.
    select true into v_vigente from public.cotizacion_programa_conversiones c where c.contrato_uid = new.contrato_uid for share;
    if v_vigente is not true then
      raise exception 'CONVERSION_DESPLAZADA: esta sesión ya no es la titular del reclamo de la cotización; no se crea el contrato.' using errcode = 'F4813';
    end if;
  end if;
  return new;
end
$fn$;
drop trigger if exists trg_cotizacion_programa_cerca on public.ventas;
create trigger trg_cotizacion_programa_cerca before insert on public.ventas for each row execute function public.fn_cotizacion_programa_cerca();

revoke all on function public.cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.cotizacion_programa_completar(bigint, uuid, text) from public, anon, authenticated;
revoke all on function public.fn_cotizacion_programa_cerca() from public, anon, authenticated;
grant execute on function public.cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer) to service_role;
grant execute on function public.cotizacion_programa_completar(bigint, uuid, text) to service_role;
