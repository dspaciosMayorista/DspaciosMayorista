-- ROLLBACK · migración 372. SE NIEGA si hay conversiones registradas (se perdería el vínculo cotización↔contrato). Restaura los destinatarios por lista de correos de la 323 y quita «programa» de los pasajeros del aliado.
begin;
do $$ begin
  if exists (select 1 from public.cotizacion_programa_conversiones) then raise exception 'Rollback 372 rechazado: hay conversiones registradas.'; end if;
end $$;
drop function if exists public.cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer);
drop function if exists public.cotizacion_programa_cerrar(bigint, uuid, text);
drop function if exists public.cotizacion_programa_liberar(bigint, uuid);
drop table if exists public.cotizacion_programa_conversiones;
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.cotizacion_pasajeros_aliado_guardar(bigint, uuid, jsonb)'::regprocedure);
  execute replace(v_def, '''carrito'', ''tarifario'', ''programa''', '''carrito'', ''tarifario''');
end $$;
CREATE OR REPLACE FUNCTION public.solicitar_contrato_cotizacion(p_cotizacion_id bigint, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $f323$
declare
  u record; c record; prev record; v_huella text; v_id bigint; v_n integer; v_reemplazo boolean;
begin
  select id, email, rol, activo, aliado_id into u from public.usuarios where id = p_actor;
  if not found or u.activo is not true or u.rol not in ('agencia', 'freelance') then
    raise exception 'SOLICITUD_ACTOR: solo un aliado B2B activo puede solicitar un contrato.' using errcode = 'F4601';
  end if;
  -- El bloqueo de la cotización serializa solicitudes simultáneas de la MISMA cotización.
  select * into c from public.cotizaciones where id = p_cotizacion_id for update;
  -- Propiedad como en el portal: la generó el aliado (correo de su sesión) o es una asistida con SU ficha congelada. Otra cosa responde igual que «no existe».
  -- Cada lado se fuerza a booleano NO nulo: un NULL (p. ej. cotización sin b2bAsistido en el payload) hacía que NOT(...) fuera NULL y el IF no rechazara (hallado al ejecutar test_323 E1/E6).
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
    join public.config_solicitudes cfg on cfg.id = 1
   where r.activo is true
     and r.rol in ('superadmin', 'gerencia', 'administracion', 'operaciones')
     and (r.rol = 'superadmin' or r.tenant = c.tenant)
     and lower(r.email) in (select lower(btrim(x)) from regexp_split_to_table(coalesce(cfg.emails, ''), '[,;[:space:]]+') x where btrim(x) <> '');
  get diagnostics v_n = row_count;
  update public.cotizacion_solicitudes_contrato set notificados = v_n where id = v_id;
  return jsonb_build_object('estado', case when v_reemplazo then 'reemplazada' else 'solicitada' end, 'id', v_id, 'notificados', v_n);
end $f323$;
commit;
