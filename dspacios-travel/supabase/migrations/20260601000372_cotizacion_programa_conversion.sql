-- 372 · COTIZACIONES DE PROGRAMA — conversión SERIALIZADA e IDEMPOTENTE, pasajeros del aliado y destinatarios de «Solicitar contrato». PR #461. No edita ninguna migración entregada.
--
-- 1) CONVERSIÓN: una cotización de programa se convierte en contrato UNA sola vez y por UNA sola sesión a la vez. Antes de numerar, la acción de servidor reclama la cotización con `cotizacion_programa_reclamar`
--    (bloquea la fila, REVALIDA bajo el bloqueo: tipo, estado, número, tenant, programa, vigencia, salida y la huella de la oferta guardada) y crea un registro de reclamo único por cotización. Un reintento de la
--    MISMA sesión lo retoma; otra sesión es rechazada mientras el reclamo esté vigente (15 min); un reclamo vencido solo se reemplaza si NO existe ya un contrato con el `contrato_uid` reclamado (si existe, se VINCULA:
--    auto-reparación). Al terminar, `cotizacion_programa_cerrar` vincula contrato y cotización de forma idempotente (exige que el contrato exista). Si la creación del contrato falla, `cotizacion_programa_liberar` suelta el reclamo.
-- 2) PASAJEROS DEL ALIADO: `cotizacion_pasajeros_aliado_guardar` admite también cotizaciones tipo «programa» (la definición vigente se reutiliza; solo se amplía la lista de tipos).
-- 3) DESTINATARIOS DE «SOLICITAR CONTRATO»: `solicitar_contrato_cotizacion` avisa a los usuarios internos activos con permiso de gestionar ventas/cotizaciones (superadmin, gerencia, administración, operaciones y venta) del tenant de la cotización
--    (superadmin de cualquiera), igual que el interés anónimo; ya NO depende de la lista fija de correos de `config_solicitudes`. El resto de la función no cambia.
do $$
begin
  if to_regclass('public.cotizacion_programa_intereses') is null then raise exception '372 ABORTADA: falta la 371 (cotizacion_programa_intereses).'; end if;
  if to_regprocedure('public.solicitar_contrato_cotizacion(bigint, uuid)') is null or to_regprocedure('public.cotizacion_pasajeros_aliado_guardar(bigint, uuid, jsonb)') is null then
    raise exception '372 ABORTADA: faltan la 323 o la 325.';
  end if;
end $$;

create table if not exists public.cotizacion_programa_conversiones (
  cotizacion_id bigint primary key references public.cotizaciones(id) on delete cascade,
  claim_id      uuid not null,
  actor_id      uuid not null,
  contrato_uid  uuid not null,
  estado        text not null default 'reclamada' check (estado in ('reclamada', 'convertida')),
  numero_contrato text,
  creado_en     timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check (estado <> 'convertida' or numero_contrato is not null)
);
alter table public.cotizacion_programa_conversiones enable row level security;   -- sin políticas: solo service_role
revoke all on public.cotizacion_programa_conversiones from anon, authenticated, public;
grant select, insert, update, delete on public.cotizacion_programa_conversiones to service_role;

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

create or replace function public.cotizacion_programa_cerrar(p_cotizacion_id bigint, p_claim uuid, p_numero text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare cv record; v_ok boolean;
begin
  select * into cv from public.cotizacion_programa_conversiones where cotizacion_id = p_cotizacion_id for update;
  if not found or cv.claim_id <> p_claim then raise exception 'CERRAR_SIN_RECLAMO: esta sesión no tiene el reclamo de la cotización.' using errcode = 'F4810'; end if;
  if cv.estado = 'convertida' then return jsonb_build_object('estado', 'ya_vinculada', 'numero', cv.numero_contrato); end if;
  select exists (select 1 from public.ventas where numero_contrato = p_numero and contrato_uid = cv.contrato_uid) into v_ok;
  if not v_ok then raise exception 'CERRAR_SIN_CONTRATO: el contrato % no existe con la identidad reclamada.', p_numero using errcode = 'F4811'; end if;
  update public.cotizaciones set estado = 'convertida', numero_contrato = p_numero where id = p_cotizacion_id and tipo = 'programa' and numero_contrato is null;
  update public.cotizacion_programa_conversiones set estado = 'convertida', numero_contrato = p_numero, actualizado_en = now() where cotizacion_id = p_cotizacion_id;
  return jsonb_build_object('estado', 'vinculada', 'numero', p_numero);
end
$fn$;

create or replace function public.cotizacion_programa_liberar(p_cotizacion_id bigint, p_claim uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare cv record;
begin
  select * into cv from public.cotizacion_programa_conversiones where cotizacion_id = p_cotizacion_id for update;
  if not found or cv.claim_id <> p_claim or cv.estado <> 'reclamada' then return jsonb_build_object('estado', 'nada_que_liberar'); end if;
  if exists (select 1 from public.ventas where contrato_uid = cv.contrato_uid) then return jsonb_build_object('estado', 'contrato_existente'); end if;   -- hay un contrato (quizá a medias): el reclamo se conserva
  delete from public.cotizacion_programa_conversiones where cotizacion_id = p_cotizacion_id;
  return jsonb_build_object('estado', 'liberado');
end
$fn$;

revoke all on function public.cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.cotizacion_programa_cerrar(bigint, uuid, text) from public, anon, authenticated;
revoke all on function public.cotizacion_programa_liberar(bigint, uuid) from public, anon, authenticated;
grant execute on function public.cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer) to service_role;
grant execute on function public.cotizacion_programa_cerrar(bigint, uuid, text) to service_role;
grant execute on function public.cotizacion_programa_liberar(bigint, uuid) to service_role;

-- 2) pasajeros del aliado también en cotizaciones de programa (se reutiliza la definición VIGENTE)
do $$
declare v_def text; v_nuevo text;
begin
  v_def := pg_get_functiondef('public.cotizacion_pasajeros_aliado_guardar(bigint, uuid, jsonb)'::regprocedure);
  if position('''programa''' in v_def) > 0 then return; end if;   -- ya admite programa (idempotente)
  v_nuevo := replace(v_def, '''carrito'', ''tarifario''', '''carrito'', ''tarifario'', ''programa''');
  if v_nuevo = v_def then raise exception '372 ABORTADA: no se encontró la lista de tipos de cotizacion_pasajeros_aliado_guardar.'; end if;
  execute v_nuevo;
end $$;

-- 3) destinatarios de «Solicitar contrato» por permiso (definición vigente de la 323, solo cambia el bloque de avisos)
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
   where r.activo is true
     and r.rol in ('superadmin', 'gerencia', 'administracion', 'operaciones', 'venta')
     and (r.rol = 'superadmin' or r.tenant = c.tenant);
  get diagnostics v_n = row_count;
  update public.cotizacion_solicitudes_contrato set notificados = v_n where id = v_id;
  return jsonb_build_object('estado', case when v_reemplazo then 'reemplazada' else 'solicitada' end, 'id', v_id, 'notificados', v_n);
end $f323$;
