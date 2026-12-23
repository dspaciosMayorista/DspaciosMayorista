-- 376 · #461 (corrección Codex, dic-2026 — ronda 3, item 1) — Preservar el mensaje que un aliado escribe al pedir CONFIRMAR una cotización
-- B2B-directa desde `/cot/[token]` («Me interesa» → «Pedir confirmación», ver `registrarInteresCotizacionPrograma` en reservar/actions.ts).
--
-- Hasta ahora `solicitar_contrato_cotizacion(bigint, uuid)` (323) ignoraba cualquier mensaje: el aliado lo escribía en el mismo formulario que
-- el visitante anónimo (`InteresCotizacionPrograma.tsx`, campo compartido), pero solo `cotizacion_programa_registrar_interes` (371) lo guardaba.
-- El personal interno nunca veía lo que un aliado identificado había escrito al pedir confirmación.
--
-- Aditiva, SIN tocar la función de 2 argumentos (323) ni la tabla que crea: se agrega la columna `mensaje` a
-- `cotizacion_solicitudes_contrato` y un NUEVO overload de 3 argumentos (`p_mensaje` opcional, por defecto null) que hace EXACTAMENTE lo mismo
-- que la versión de 2 argumentos (misma identidad/propiedad/vigencia/idempotencia/aviso — una sola implementación, no una reescrita en paralelo)
-- y además guarda el mensaje en la fila nueva. La versión de 2 argumentos queda intacta para cualquier otro llamador existente.
do $$ begin
  if to_regclass('public.cotizacion_solicitudes_contrato') is null then raise exception '376 ABORTADA: falta la 323 (cotizacion_solicitudes_contrato).'; end if;
  if not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2) then
    raise exception '376 ABORTADA: falta solicitar_contrato_cotizacion(bigint, uuid) de la 323.';
  end if;
  if exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3) then
    raise exception '376: ya aplicada (ya existe el overload de 3 argumentos).';
  end if;
end $$;

alter table public.cotizacion_solicitudes_contrato add column if not exists mensaje text check (mensaje is null or char_length(mensaje) <= 500);
comment on column public.cotizacion_solicitudes_contrato.mensaje is '376: mensaje opcional que el aliado escribió al pedir confirmar (mismo límite de 500 caracteres que cotizacion_programa_intereses.mensaje, 371). Null si no escribió nada, o si la fila viene de la función de 2 argumentos (323) — NUNCA se completa después.';

create function public.solicitar_contrato_cotizacion(p_cotizacion_id bigint, p_actor uuid, p_mensaje text default null)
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
comment on function public.solicitar_contrato_cotizacion(bigint, uuid, text) is '376: igual que solicitar_contrato_cotizacion(bigint, uuid) de la 323 (misma identidad/propiedad/vigencia/idempotencia/aviso), y además guarda `p_mensaje` en cotizacion_solicitudes_contrato.mensaje. La versión de 2 argumentos (323) queda intacta para cualquier otro llamador.';
