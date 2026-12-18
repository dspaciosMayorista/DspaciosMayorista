-- ROLLBACK · migración 373. SE NIEGA si hay reclamos registrados. Restaura `cotizacion_programa_reclamar` de la 372 (texto literal) y retira lo agregado por la 373.
begin;
do $$ begin
  if exists (select 1 from public.cotizacion_programa_conversiones) or exists (select 1 from public.cotizacion_programa_contratos_reclamados) then raise exception 'Rollback 373 rechazado: hay reclamos registrados.'; end if;
end $$;
drop trigger if exists trg_cotizacion_programa_cerca on public.ventas;
drop function if exists public.fn_cotizacion_programa_cerca();
drop function if exists public.cotizacion_programa_completar(bigint, uuid, text);
drop table if exists public.cotizacion_programa_contratos_reclamados;
alter table public.cotizacion_programa_conversiones drop column if exists completo_en;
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

  -- Lo COTIZADO (para que el servidor exija reconfirmación expresa si el precio o el total exigible de hoy son otros). Nada de costos ni márgenes.
  v_cot := jsonb_build_object('precio', coalesce((c.payload ->> 'precioCotizado')::numeric, -1), 'moneda', c.payload ->> 'moneda',
                              'exigible', coalesce((c.payload -> 'b2bAsistido' ->> 'total_exigible')::numeric, (c.payload ->> 'precioCotizado')::numeric, -1));
  select * into cv from public.cotizacion_programa_conversiones where cotizacion_id = c.id for update;
  if found then
    if cv.estado = 'convertida' then raise exception 'CONVERSION_YA_CONVERTIDA: esta cotización ya es el contrato %.', cv.numero_contrato using errcode = 'F4804'; end if;
    -- Si el contrato del reclamo YA existe (el vínculo final falló), se VINCULA ahora, sin esperar al vencimiento: ese contrato es la conversión.
    select numero_contrato into v_num from public.ventas where contrato_uid = cv.contrato_uid limit 1;
    if v_num is not null then
      update public.cotizaciones set estado = 'convertida', numero_contrato = v_num where id = c.id;
      update public.cotizacion_programa_conversiones set estado = 'convertida', numero_contrato = v_num, actualizado_en = now() where cotizacion_id = c.id;
      -- NO se lanza excepción: revertiría esta reparación. Se devuelve el estado y la acción de servidor rechaza la nueva conversión.
      return jsonb_build_object('estado', 'ya_convertida', 'numero', v_num);
    end if;
    if cv.claim_id = p_claim then
      update public.cotizacion_programa_conversiones set actualizado_en = now() where cotizacion_id = c.id;
      return jsonb_build_object('estado', 'reanudada', 'contrato_uid', cv.contrato_uid, 'cotizado', v_cot);
    end if;
    if cv.actualizado_en > now() - make_interval(mins => greatest(1, p_ttl_min)) then
      raise exception 'CONVERSION_EN_CURSO: otra sesión está convirtiendo esta cotización; espera un momento y recarga.' using errcode = 'F4808';
    end if;
    update public.cotizacion_programa_conversiones set claim_id = p_claim, actor_id = p_actor, contrato_uid = p_contrato_uid, estado = 'reclamada', actualizado_en = now() where cotizacion_id = c.id;
    return jsonb_build_object('estado', 'reemplazada', 'contrato_uid', p_contrato_uid, 'cotizado', v_cot);
  end if;
  insert into public.cotizacion_programa_conversiones (cotizacion_id, claim_id, actor_id, contrato_uid) values (c.id, p_claim, p_actor, p_contrato_uid);
  return jsonb_build_object('estado', 'reclamada', 'contrato_uid', p_contrato_uid, 'cotizado', v_cot);
end
$fn$;
revoke all on function public.cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer) to service_role;
commit;
