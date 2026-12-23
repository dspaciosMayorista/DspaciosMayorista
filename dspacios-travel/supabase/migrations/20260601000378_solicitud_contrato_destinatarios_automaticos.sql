-- 378 · #461 (corrección Codex, dic-2026 — ronda 7) — Regla EXPLÍCITA del dueño: los destinatarios del aviso
-- `solicitud_contrato` (323/372/376/377) se resuelven de forma AUTOMÁTICA, nunca por configuración manual:
--   · TODO usuario activo con rol = 'venta' DEL MISMO TENANT que la cotización (aislamiento de tenant preservado).
--   · TODO usuario activo con rol = 'superadmin' (sin restricción de tenant — superadmin ve todas las agencias).
--   · Ya NO se usa `config_solicitudes.emails` ni los roles gerencia/administración/operaciones para ESTE aviso.
--
-- ⚠️ Punto de partida real (no asumido — verificado contra el entorno desechable antes de escribir este archivo):
-- el overload de 2 argumentos NO estaba todavía en el estado original de la 323 (que sí dependía de
-- `config_solicitudes`) — la migración **372** ya lo había reemplazado por un conjunto más amplio de roles
-- (`superadmin, gerencia, administracion, operaciones, venta`, sin `config_solicitudes`). El overload de 3
-- argumentos (376/377), en cambio, SÍ seguía con la lógica original de la 323 (gated por `config_solicitudes`)
-- porque se escribió copiando el cuerpo de la 323 antes de que existiera la 372 — de ahí la inconsistencia entre
-- ambos overloads que esta migración cierra. Ni la 323, ni la 372, ni la 376, ni la 377 se editan: este archivo
-- es nuevo y aditivo, y REEMPLAZA el bloque de destinatarios de AMBOS overloads al mismo conjunto final (venta +
-- superadmin), sin importar cuál de los dos estados previos tuviera cada uno.
--
-- Aplica con `CREATE OR REPLACE` (misma firma/tipos de argumento en ambos casos — a diferencia de la 377, aquí NO
-- se toca ningún DEFAULT, solo el cuerpo, así que no hace falta DROP primero).
--
-- Todo lo demás es IDÉNTICO a la versión anterior de cada overload: validación de propiedad/actor, bloqueo de la
-- cotización (`for update`), vigencia, idempotencia por huella, y persistencia del mensaje en el overload de 3
-- argumentos. Únicamente cambia el `where` del INSERT a `avisos`.
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2) then
    raise exception '378 ABORTADA: falta solicitar_contrato_cotizacion(bigint, uuid) de la 323/372.';
  end if;
  if not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3) then
    raise exception '378 ABORTADA: falta solicitar_contrato_cotizacion(bigint, uuid, text) de la 376/377.';
  end if;
  -- "Ya aplicada" se detecta por la firma EXACTA de la regla final (venta scoped por tenant, sin 'gerencia' en la
  -- cláusula) — ni 'config_solicitudes' ni 'gerencia' solos bastan como señal, porque el overload de 2 argumentos
  -- pudo llegar aquí desde el estado de la 372 (sin config_solicitudes, pero CON 'gerencia').
  if (
    select count(*) from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs in (2, 3)
      and prosrc like '%r.rol = ''venta'' and r.tenant = c.tenant%' and prosrc not like '%gerencia%'
  ) = 2 then
    raise exception '378: ya aplicada (ambos overloads ya usan la regla final venta+superadmin).';
  end if;
end $$;

-- Overload de 2 argumentos (323) — destinatarios automáticos.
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

  -- 378: destinatarios AUTOMÁTICOS — venta del mismo tenant + superadmin global. Sin config_solicitudes.
  insert into public.avisos (usuario_id, tipo, numero_contrato, cotizacion_id)
  select r.id, 'solicitud_contrato', c.codigo, c.id
    from public.usuarios r
   where r.activo is true
     and ((r.rol = 'superadmin') or (r.rol = 'venta' and r.tenant = c.tenant));
  get diagnostics v_n = row_count;
  update public.cotizacion_solicitudes_contrato set notificados = v_n where id = v_id;
  return jsonb_build_object('estado', case when v_reemplazo then 'reemplazada' else 'solicitada' end, 'id', v_id, 'notificados', v_n);
end $$;
revoke all on function public.solicitar_contrato_cotizacion(bigint, uuid) from public, anon, authenticated;
grant execute on function public.solicitar_contrato_cotizacion(bigint, uuid) to service_role;
comment on function public.solicitar_contrato_cotizacion(bigint, uuid) is '378: igual que 323, pero los destinatarios del aviso se resuelven automáticamente (venta del tenant + superadmin global), sin depender de config_solicitudes.emails.';

-- Overload de 3 argumentos (376/377, p_mensaje SIN default desde la 377) — misma regla de destinatarios.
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

  -- 378: destinatarios AUTOMÁTICOS — venta del mismo tenant + superadmin global. Sin config_solicitudes.
  insert into public.avisos (usuario_id, tipo, numero_contrato, cotizacion_id)
  select r.id, 'solicitud_contrato', c.codigo, c.id
    from public.usuarios r
   where r.activo is true
     and ((r.rol = 'superadmin') or (r.rol = 'venta' and r.tenant = c.tenant));
  get diagnostics v_n = row_count;
  update public.cotizacion_solicitudes_contrato set notificados = v_n where id = v_id;
  return jsonb_build_object('estado', case when v_reemplazo then 'reemplazada' else 'solicitada' end, 'id', v_id, 'notificados', v_n);
end $$;
revoke all on function public.solicitar_contrato_cotizacion(bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.solicitar_contrato_cotizacion(bigint, uuid, text) to service_role;
comment on function public.solicitar_contrato_cotizacion(bigint, uuid, text) is '378: igual que 376/377, pero los destinatarios del aviso se resuelven automáticamente (venta del tenant + superadmin global), sin depender de config_solicitudes.emails.';
