-- ROLLBACK · migración 378. Restaura cada overload a su estado REAL anterior a la 378 (verificado, no asumido):
--   · overload de 2 argumentos → el estado dejado por la 372 (roles superadmin/gerencia/administracion/
--     operaciones/venta, SIN config_solicitudes — la 372 ya había quitado esa dependencia por su cuenta).
--   · overload de 3 argumentos → el estado dejado por la 376/377 (SÍ depende de config_solicitudes).
-- Restaurar el 2-arg al original de LA 323 (con config_solicitudes) sería un rollback INCORRECTO: desharía
-- también el cambio de la 372, que esta migración nunca tocó. No borra ningún aviso ya creado (los `avisos`
-- enviados con la regla automática quedan como están). Seguro en cualquier momento.
begin;

create or replace function public.solicitar_contrato_cotizacion(p_cotizacion_id bigint, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u record; c record; prev record; v_huella text; v_id bigint; v_n integer; v_reemplazo boolean;
begin
  select id, email, rol, activo, aliado_id into u from public.usuarios where id = p_actor;
  if not found or u.activo is not true or u.rol not in ('agencia', 'freelance') then
    raise exception 'SOLICITUD_ACTOR: solo un aliado B2B activo puede solicitar un contrato.' using errcode = 'F4601';
  end if;
  select * into c from public.cotizaciones where id = p_cotizacion_id for update;
  if not found
     or not (coalesce(c.creado_por is not null and lower(c.creado_por) = lower(u.email), false)
             or coalesce(u.aliado_id is not null and (c.payload -> 'b2bAsistido' ->> 'aliado_id') = u.aliado_id::text, false)) then
    raise exception 'SOLICITUD_NO_ENCONTRADA: la cotización no existe o no es tuya.' using errcode = 'F4602';
  end if;
  if c.numero_contrato is not null then raise exception 'SOLICITUD_YA_CONVERTIDA: esta cotización ya es el contrato %.', c.numero_contrato using errcode = 'F4603'; end if;
  if c.estado = 'descartada' or c.modo = 'comparativa' then raise exception 'SOLICITUD_NO_APLICA: esta cotización no admite solicitar contrato.' using errcode = 'F4604'; end if;
  if c.vigencia_hasta is not null and c.vigencia_hasta < (now() at time zone 'America/Bogota')::date then
    raise exception 'SOLICITUD_VENCIDA: la cotización venció; genera una nueva.' using errcode = 'F4605';
  end if;
  if c.fecha_salida is not null and c.fecha_salida < (now() at time zone 'America/Bogota')::date then
    raise exception 'SOLICITUD_SALIDA_PASADA: la fecha de salida ya pasó; genera una nueva.' using errcode = 'F4606';
  end if;
  v_huella := md5(concat_ws('|', c.precio_venta, c.moneda, c.fecha_salida, c.fecha_regreso, c.pax, c.estado, c.payload -> 'b2bAsistido' ->> 'total_exigible'));
  select * into prev from public.cotizacion_solicitudes_contrato where cotizacion_id = c.id and estado = 'solicitada';
  v_reemplazo := found;
  if v_reemplazo and prev.huella = v_huella then
    return jsonb_build_object('estado', 'ya_solicitada', 'id', prev.id, 'creado_en', prev.creado_en, 'notificados', prev.notificados);
  end if;
  if v_reemplazo then update public.cotizacion_solicitudes_contrato set estado = 'reemplazada' where id = prev.id; end if;
  insert into public.cotizacion_solicitudes_contrato (cotizacion_id, solicitante_id, aliado_id, huella)
  values (c.id, u.id, u.aliado_id, v_huella) returning id into v_id;
  insert into public.avisos (usuario_id, tipo, numero_contrato, cotizacion_id)
  select r.id, 'solicitud_contrato', c.codigo, c.id
    from public.usuarios r
   where r.activo is true
     and r.rol in ('superadmin', 'gerencia', 'administracion', 'operaciones', 'venta')
     and (r.rol = 'superadmin' or r.tenant = c.tenant);
  get diagnostics v_n = row_count;
  update public.cotizacion_solicitudes_contrato set notificados = v_n where id = v_id;
  return jsonb_build_object('estado', case when v_reemplazo then 'reemplazada' else 'solicitada' end, 'id', v_id, 'notificados', v_n);
end $$;
revoke all on function public.solicitar_contrato_cotizacion(bigint, uuid) from public, anon, authenticated;
grant execute on function public.solicitar_contrato_cotizacion(bigint, uuid) to service_role;

create or replace function public.solicitar_contrato_cotizacion(p_cotizacion_id bigint, p_actor uuid, p_mensaje text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u record; c record; prev record; v_huella text; v_id bigint; v_n integer; v_reemplazo boolean; v_mensaje text;
begin
  v_mensaje := nullif(btrim(p_mensaje), '');
  select id, email, rol, activo, aliado_id into u from public.usuarios where id = p_actor;
  if not found or u.activo is not true or u.rol not in ('agencia', 'freelance') then
    raise exception 'SOLICITUD_ACTOR: solo un aliado B2B activo puede solicitar un contrato.' using errcode = 'F4601';
  end if;
  select * into c from public.cotizaciones where id = p_cotizacion_id for update;
  if not found
     or not (coalesce(c.creado_por is not null and lower(c.creado_por) = lower(u.email), false)
             or coalesce(u.aliado_id is not null and (c.payload -> 'b2bAsistido' ->> 'aliado_id') = u.aliado_id::text, false)) then
    raise exception 'SOLICITUD_NO_ENCONTRADA: la cotización no existe o no es tuya.' using errcode = 'F4602';
  end if;
  if c.numero_contrato is not null then raise exception 'SOLICITUD_YA_CONVERTIDA: esta cotización ya es el contrato %.', c.numero_contrato using errcode = 'F4603'; end if;
  if c.estado = 'descartada' or c.modo = 'comparativa' then raise exception 'SOLICITUD_NO_APLICA: esta cotización no admite solicitar contrato.' using errcode = 'F4604'; end if;
  if c.vigencia_hasta is not null and c.vigencia_hasta < (now() at time zone 'America/Bogota')::date then
    raise exception 'SOLICITUD_VENCIDA: la cotización venció; genera una nueva.' using errcode = 'F4605';
  end if;
  if c.fecha_salida is not null and c.fecha_salida < (now() at time zone 'America/Bogota')::date then
    raise exception 'SOLICITUD_SALIDA_PASADA: la fecha de salida ya pasó; genera una nueva.' using errcode = 'F4606';
  end if;
  v_huella := md5(concat_ws('|', c.precio_venta, c.moneda, c.fecha_salida, c.fecha_regreso, c.pax, c.estado, c.payload -> 'b2bAsistido' ->> 'total_exigible'));
  select * into prev from public.cotizacion_solicitudes_contrato where cotizacion_id = c.id and estado = 'solicitada';
  v_reemplazo := found;
  if v_reemplazo and prev.huella = v_huella then
    return jsonb_build_object('estado', 'ya_solicitada', 'id', prev.id, 'creado_en', prev.creado_en, 'notificados', prev.notificados);
  end if;
  if v_reemplazo then update public.cotizacion_solicitudes_contrato set estado = 'reemplazada' where id = prev.id; end if;
  insert into public.cotizacion_solicitudes_contrato (cotizacion_id, solicitante_id, aliado_id, huella, mensaje)
  values (c.id, u.id, u.aliado_id, v_huella, v_mensaje) returning id into v_id;
  insert into public.avisos (usuario_id, tipo, numero_contrato, cotizacion_id)
  select r.id, 'solicitud_contrato', c.codigo, c.id
    from public.usuarios r
    join public.config_solicitudes cfg on cfg.id = 1
   where r.activo is true
     and r.rol in ('superadmin', 'gerencia', 'administracion', 'operaciones')
     and (r.rol = 'superadmin' or r.tenant = c.tenant)
     and lower(r.email) in (select lower(btrim(x)) from regexp_split_to_table(coalesce(cfg.emails, ''), '[,;[:space:]]+') x where btrim(x) <> '');
  get diagnostics v_n = row_count;
  update public.cotizacion_solicitudes_contrato set notificados = v_n where id = v_id;
  return jsonb_build_object('estado', case when v_reemplazo then 'reemplazada' else 'solicitada' end, 'id', v_id, 'notificados', v_n);
end $$;
revoke all on function public.solicitar_contrato_cotizacion(bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.solicitar_contrato_cotizacion(bigint, uuid, text) to service_role;
comment on function public.solicitar_contrato_cotizacion(bigint, uuid, text) is '377: igual que la versión de la 376 (misma lógica/propiedad/vigencia/idempotencia/aviso/permisos), pero `p_mensaje` YA NO tiene DEFAULT — así PostgREST resuelve sin ambigüedad: 2 argumentos → overload de la 323; 3 argumentos → este. La versión de 2 argumentos (323) sigue intacta.';
commit;
