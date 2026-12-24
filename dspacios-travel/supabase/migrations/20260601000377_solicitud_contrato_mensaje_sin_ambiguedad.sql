-- 377 · #461 (corrección Codex, dic-2026 — ronda 5) — Cierra una incompatibilidad REAL reproducida contra PostgREST real
-- (no SQL directo, no mock): el overload de 3 argumentos de la 376 (`p_mensaje text default null`) hace que una llamada
-- REST con solo los 2 argumentos compartidos (`p_cotizacion_id`, `p_actor`) sea AMBIGUA para PostgREST — responde
-- 300/PGRST203 "Could not choose the best candidate function" entre `(bigint, uuid)` (323) y `(bigint, uuid, text)` (376),
-- aunque la misma llamada funcione sin problema en SQL directo (el default sí desambigua ahí). Esto rompía de verdad
-- `app/portal/b2b/cotizaciones/actions.ts`, que llamaba al RPC con exactamente esos 2 argumentos.
--
-- Corrección: se QUITA el DEFAULT de `p_mensaje` en el overload de 3 argumentos (CREATE OR REPLACE, misma firma
-- `(bigint, uuid, text)` — no es una función nueva, solo cambia su valor por defecto, que no es parte de la identidad
-- del overload). Sin default, PostgREST exige que `p_mensaje` esté presente para que ese overload califique: una
-- llamada con solo 2 argumentos deja de calzar con el overload de 3 y resuelve SIN AMBIGÜEDAD al overload original de
-- 2 argumentos (323); una llamada con los 3 argumentos (incluido `p_mensaje: null`) resuelve SIN AMBIGÜEDAD al de 3.
-- Ambas firmas quedan 100% funcionales por REST, cada una con su propia resolución exacta.
--
-- NO se edita la migración 376 (ya creada): esto es aditivo/correctivo en un archivo nuevo, mismo patrón que cualquier
-- otra corrección posterior en este repo. El cuerpo de la función es IDÉNTICO al de la 376 — ni la lógica de negocio,
-- ni los permisos, ni la verificación de propiedad/actor, ni la idempotencia cambian; solo el DEFAULT del parámetro.
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3) then
    raise exception '377 ABORTADA: falta el overload de 3 argumentos de la 376 — aplicar 376 primero.';
  end if;
  if not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2) then
    raise exception '377 ABORTADA: falta solicitar_contrato_cotizacion(bigint, uuid) de la 323.';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.proname = 'solicitar_contrato_cotizacion' and n.nspname = 'public' and p.pronargs = 3
       and p.proargdefaults is null -- ya sin default: 377 ya aplicada
  ) then
    raise exception '377: ya aplicada (el overload de 3 argumentos ya no tiene default en p_mensaje).';
  end if;
end $$;

-- Postgres NO permite quitar un DEFAULT vía CREATE OR REPLACE ("cannot remove parameter defaults from existing
-- function") — hay que DROP + CREATE. Mismo OID lógico (nombre+tipos de argumento), los grants se reafirman abajo
-- por si el DROP los limpiara (en Postgres los privilegios de una función SÍ se pierden al hacer DROP; por eso el
-- REVOKE/GRANT explícito de siempre, no opcional aquí).
drop function public.solicitar_contrato_cotizacion(bigint, uuid, text);

create function public.solicitar_contrato_cotizacion(p_cotizacion_id bigint, p_actor uuid, p_mensaje text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u record; c record; prev record; v_huella text; v_id bigint; v_n integer; v_reemplazo boolean; v_mensaje text;
begin
  v_mensaje := nullif(btrim(p_mensaje), '');
  select id, email, rol, activo, aliado_id into u from public.usuarios where id = p_actor;
  if not found or u.activo is not true or u.rol not in ('agencia', 'freelance') then
    raise exception 'SOLICITUD_ACTOR: solo un aliado B2B activo puede solicitar un contrato.' using errcode = 'F4601';
  end if;
  -- El bloqueo de la cotización serializa solicitudes simultáneas de la MISMA cotización.
  select * into c from public.cotizaciones where id = p_cotizacion_id for update;
  -- Propiedad como en el portal: la generó el aliado (correo de su sesión) o es una asistida con SU ficha congelada. Otra cosa responde igual que «no existe».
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
  -- Pedido IDÉNTICO (misma huella): idempotente, no abre una segunda fila — el mensaje de ESTE clic (si trae uno) se pierde a propósito, igual
  -- que la de 2 argumentos ya trataba un reenvío idéntico: la solicitud "ya registrada" es la misma, no una nueva con un mensaje distinto.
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
