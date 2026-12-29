-- Rollback 354 (R5: las funciones se restauran con el cuerpo EXACTO de la 345/281 — mismo md5 que verifican preflight_354 y preflight_463_soporte_alcance — para que la 354 pueda volver a aplicarse después).
-- Rollback 354. Se niega si hay soportes aceptados (abono_id) o con una eliminación reservada sin cerrar
-- (eliminacion_iniciada_en): revertir perdería esa información real, no solo estructura. No borra evidencia.
-- Restaura soporte_rechazar/soporte_corregir a su forma de la 345 y soporte_retirar/soporte_reemplazar a su forma
-- de la 285, y soporte_rechazo_aviso_reclamar/_cerrar a su forma de la 345 (por soporte_id).

begin;

do $$
begin
  if exists (select 1 from public.contrato_soportes_pago where abono_id is not null) then
    raise exception 'ROLLBACK_354: hay soportes ACEPTADOS (abono_id). No se revierte sin decidir qué hacer con ese vínculo.';
  end if;
  if exists (select 1 from public.contrato_soportes_pago where eliminacion_iniciada_en is not null) then
    raise exception 'ROLLBACK_354: hay una eliminación RESERVADA sin cerrar. Resuélvela (cierra o abandona) antes de revertir.';
  end if;
end $$;

CREATE OR REPLACE FUNCTION public.soporte_rechazar(p_id bigint, p_actor uuid, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_num text; v_tenant text; o public.contrato_soportes_pago; v_rol text; v_tenant_actor text; v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  perform public.f281_exigir_actor(p_actor);
  select u.rol::text, u.tenant into v_rol, v_tenant_actor from public.usuarios u where u.id = p_actor and u.activo;
  if v_rol is null or v_rol not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'SOPORTE_ROL: tu rol no puede rechazar soportes de pago.' using errcode = 'F4523';
  end if;
  if v_motivo is null or length(v_motivo) > 500 then
    raise exception 'SOPORTE_MOTIVO: el motivo del rechazo es obligatorio (1 a 500 caracteres).' using errcode = 'F4522';
  end if;
  select b.o_numero, b.o_tenant into v_num, v_tenant from public.f281_bloquear_contrato_del_soporte(p_id) b;   -- venta primero (mismo orden que reemplazar/retirar)
  if v_rol <> 'superadmin' and v_tenant_actor is distinct from v_tenant then
    raise exception 'SOPORTE_ROL: el soporte es de otra agencia.' using errcode = 'F4523';
  end if;
  perform public.soporte_verificar_identidad(v_num);   -- #75
  select * into o from public.contrato_soportes_pago s where s.id = p_id for update;
  if o.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe.', p_id using errcode = 'F4520';
  end if;
  if not o.vigente then
    raise exception 'SOPORTE_NO_VIGENTE: el soporte % ya no está vigente (otro reemplazo, retiro o rechazo se adelantó).', p_id using errcode = 'F4513';
  end if;
  update public.contrato_soportes_pago
     set vigente = false, retirado_en = now(), retirado_por = p_actor, motivo_retiro = 'rechazo', nota_retiro = v_motivo
   where id = p_id;
  insert into public.soporte_rechazo_aviso (soporte_id) values (p_id);
  return jsonb_build_object('id', p_id, 'numero_contrato', v_num);
end $function$;

CREATE OR REPLACE FUNCTION public.soporte_corregir(p_id bigint, p_actor uuid, p_path text, p_nombre text, p_mime text, p_size bigint, p_sha text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_num text; v_tenant text; o public.contrato_soportes_pago; v_id bigint;
begin
  perform public.f281_exigir_actor(p_actor);
  select b.o_numero, b.o_tenant into v_num, v_tenant from public.f281_bloquear_contrato_del_soporte(p_id) b;
  perform public.soporte_verificar_identidad(v_num);
  select * into o from public.contrato_soportes_pago s where s.id = p_id for update;
  if o.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe.', p_id using errcode = 'F4520';
  end if;
  if o.vigente or o.motivo_retiro is distinct from 'rechazo' then
    raise exception 'SOPORTE_CORRECCION: el soporte % no está rechazado.', p_id using errcode = 'F4525';
  end if;
  if exists (select 1 from public.contrato_soportes_pago s where s.corrige_id = p_id) then
    raise exception 'SOPORTE_YA_CORREGIDO: ese rechazo ya tiene su corrección.' using errcode = 'F4526';
  end if;
  insert into public.contrato_soportes_pago (numero_contrato, tenant, path, nombre_original, mime, size_bytes, sha256, subido_por, corrige_id)
  values (v_num, v_tenant, p_path, p_nombre, p_mime, p_size, p_sha, p_actor, p_id) returning id into v_id;
  -- El equipo se entera por el mismo aviso interno de «soporte reemplazado» (no hay un tipo nuevo: la corrección sustituye al rechazado).
  insert into public.avisos (usuario_id, tipo, numero_contrato, soporte_id)
    select d.usuario_id, 'soporte_pago_reemplazado', v_num, v_id from public.f281_destinatarios(v_num, p_actor) d;
  return jsonb_build_object('id', v_id, 'numero_contrato', v_num, 'corrige_id', p_id);
end $function$;

CREATE OR REPLACE FUNCTION public.soporte_reemplazar(p_id bigint, p_actor uuid, p_path text, p_nombre text, p_mime text, p_size bigint, p_sha text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_num text; v_tenant text; o public.contrato_soportes_pago; v_id bigint;
begin
  perform public.f281_exigir_actor(p_actor);
  select b.o_numero, b.o_tenant into v_num, v_tenant from public.f281_bloquear_contrato_del_soporte(p_id) b;   -- venta primero (orden de anular_abono)
  perform public.soporte_verificar_identidad(v_num);   -- #75
  select * into o from public.contrato_soportes_pago s where s.id = p_id for update;
  if o.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe.', p_id using errcode = 'F4520';
  end if;
  if not o.vigente then
    raise exception 'SOPORTE_NO_VIGENTE: el soporte % ya no está vigente (otro reemplazo o retiro se adelantó).', p_id using errcode = 'F4513';
  end if;
  update public.contrato_soportes_pago
     set vigente = false, retirado_en = now(), retirado_por = p_actor, motivo_retiro = 'reemplazo'
   where id = p_id;
  insert into public.contrato_soportes_pago (numero_contrato, tenant, path, nombre_original, mime, size_bytes, sha256, subido_por, reemplaza_id)
  values (v_num, v_tenant, p_path, p_nombre, p_mime, p_size, p_sha, p_actor, p_id) returning id into v_id;
  insert into public.avisos (usuario_id, tipo, numero_contrato, soporte_id)
    select d.usuario_id, 'soporte_pago_reemplazado', v_num, v_id from public.f281_destinatarios(v_num, p_actor) d;
  return jsonb_build_object('id', v_id, 'numero_contrato', v_num, 'reemplaza_id', p_id);
end $function$;

CREATE OR REPLACE FUNCTION public.soporte_retirar(p_id bigint, p_actor uuid, p_nota text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_num text; o public.contrato_soportes_pago;
begin
  perform public.f281_exigir_actor(p_actor);
  select b.o_numero into v_num from public.f281_bloquear_contrato_del_soporte(p_id) b;
  perform public.soporte_verificar_identidad(v_num);   -- #75
  select * into o from public.contrato_soportes_pago s where s.id = p_id for update;
  if o.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe.', p_id using errcode = 'F4520';
  end if;
  if not o.vigente then
    raise exception 'SOPORTE_NO_VIGENTE: el soporte % ya no está vigente.', p_id using errcode = 'F4513';
  end if;
  update public.contrato_soportes_pago
     set vigente = false, retirado_en = now(), retirado_por = p_actor, motivo_retiro = 'retiro', nota_retiro = nullif(btrim(p_nota), '')
   where id = p_id;
  return jsonb_build_object('id', p_id, 'numero_contrato', v_num);
end $function$;

CREATE OR REPLACE FUNCTION public.soporte_rechazo_aviso_reclamar(p_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.soporte_rechazo_aviso; s public.contrato_soportes_pago; v_dest jsonb;
begin
  update public.soporte_rechazo_aviso x
     set estado = 'enviando', intentos = x.intentos + 1, ultimo_intento_en = now(), error = null
   where x.soporte_id = p_id and x.intentos < 5
     and (x.estado in ('pendiente', 'fallido') or (x.estado = 'enviando' and x.ultimo_intento_en < now() - interval '2 minutes'))
  returning * into a;
  if a.soporte_id is null then return null; end if;
  select * into s from public.contrato_soportes_pago where id = p_id;
  select coalesce(jsonb_agg(jsonb_build_object('email', d.email, 'nombre', d.nombre)), '[]'::jsonb) into v_dest from public.f345_destinatarios_rechazo(p_id) d;
  return jsonb_build_object('id', p_id, 'numero_contrato', s.numero_contrato, 'nombre_original', s.nombre_original, 'motivo', s.nota_retiro, 'intento', a.intentos, 'destinatarios', v_dest);
end $function$;

CREATE OR REPLACE FUNCTION public.soporte_rechazo_aviso_cerrar(p_id bigint, p_estado text, p_destinatarios integer, p_error text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_estado not in ('enviado', 'fallido', 'sin_destinatario') then
    raise exception 'SOPORTE_AVISO: estado de cierre no válido.' using errcode = 'F4527';
  end if;
  update public.soporte_rechazo_aviso
     set estado = p_estado, destinatarios = p_destinatarios, error = left(nullif(btrim(coalesce(p_error, '')), ''), 200),
         enviado_en = case when p_estado = 'enviado' then now() else enviado_en end
   where soporte_id = p_id and estado = 'enviando';
end $function$;

-- Restaura f281_soportes_no_borrar (281) a su forma original: bloquea SIEMPRE, sin la excepción de la 354.
CREATE OR REPLACE FUNCTION public.f281_soportes_no_borrar()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  raise exception 'SOPORTE_NO_SE_BORRA: los soportes se retiran, no se borran (evidencia).' using errcode = 'F4518';
end $function$;

-- Restaura f281_soportes_update (281/345) a su forma anterior a la 354: sin las 2 transiciones nuevas (abono_id, eliminacion_iniciada_en).
CREATE OR REPLACE FUNCTION public.f281_soportes_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if (new.tenant, new.path, new.nombre_original, new.mime, new.size_bytes, new.sha256, new.subido_por, new.subido_en, new.reemplaza_id, new.corrige_id)
     is distinct from
     (old.tenant, old.path, old.nombre_original, old.mime, old.size_bytes, old.sha256, old.subido_por, old.subido_en, old.reemplaza_id, old.corrige_id) then
    raise exception 'SOPORTE_INMUTABLE: la evidencia del soporte % no se modifica.', old.id using errcode = 'F4517';
  end if;
  if old.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe; está conservado y congelado.', old.id using errcode = 'F4520';
  end if;
  if new.numero_contrato is distinct from old.numero_contrato then
    -- Renumeración del contrato: SOLO dentro de f281_trasladar_evidencia (que ninguna aplicación puede ejecutar), con la marca local de transacción que ella fija
    -- Y la coherencia estructural (misma agencia y mismo created_at entre la venta vieja y la nueva). Ninguna de las dos basta por sí sola.
    if coalesce(pg_catalog.current_setting('app.f281_traslado', true), '') <> old.numero_contrato || '>' || new.numero_contrato
       or new.archivado_en is not null
       or (new.vigente, new.retirado_en, new.retirado_por, new.motivo_retiro, new.nota_retiro) is distinct from (old.vigente, old.retirado_en, old.retirado_por, old.motivo_retiro, old.nota_retiro)
       or not exists (select 1 from public.ventas a join public.ventas b on b.tenant = a.tenant and b.created_at = a.created_at
                       where a.numero_contrato = old.numero_contrato and b.numero_contrato = new.numero_contrato and a.tenant = old.tenant) then
      raise exception 'SOPORTE_INMUTABLE: el número del contrato del soporte % solo cambia en la renumeración del contrato.', old.id using errcode = 'F4517';
    end if;
    return new;
  end if;
  if new.archivado_en is distinct from old.archivado_en then
    -- Archivar: lo ÚNICO que puede cambiar es archivado_en (null → fecha).
    if (new.vigente, new.retirado_en, new.retirado_por, new.motivo_retiro, new.nota_retiro) is distinct from (old.vigente, old.retirado_en, old.retirado_por, old.motivo_retiro, old.nota_retiro) then
      raise exception 'SOPORTE_INMUTABLE: archivar el soporte % no cambia nada más.', old.id using errcode = 'F4517';
    end if;
    return new;
  end if;
  if not old.vigente or new.vigente then
    raise exception 'SOPORTE_INMUTABLE: el soporte % solo pasa de vigente a retirado, una vez.', old.id using errcode = 'F4517';
  end if;
  return new;
end $function$;

revoke update (abono_id, aceptado_en, aceptado_por) on public.contrato_soportes_pago from service_role;
drop function if exists public.registrar_abono_con_soporte(text, text, uuid, numeric, numeric, text, text, date, boolean, uuid, text, bigint);
drop function if exists public.soporte_eliminar_reclamar(bigint, uuid);
drop function if exists public.soporte_eliminar_cerrar(bigint, uuid);
drop function if exists public.f354_destinatarios_rechazo(bigint);

alter table public.contrato_soportes_pago drop constraint if exists soportes_aceptado_coherente;
alter table public.contrato_soportes_pago drop constraint if exists soportes_eliminacion_coherente;
drop index if exists public.uq_soportes_abono;
alter table public.contrato_soportes_pago drop column if exists abono_id;
alter table public.contrato_soportes_pago drop column if exists aceptado_en;
alter table public.contrato_soportes_pago drop column if exists aceptado_por;
alter table public.contrato_soportes_pago drop column if exists eliminacion_iniciada_en;
alter table public.contrato_soportes_pago drop column if exists eliminacion_por;

drop policy if exists "soporte_rechazo_aviso: lectura interna" on public.soporte_rechazo_aviso;
create policy "soporte_rechazo_aviso: lectura interna" on public.soporte_rechazo_aviso for select to authenticated
  using (
    public.mi_rol() = 'superadmin'
    or (public.mi_rol() in ('gerencia', 'administracion', 'operaciones')
        and exists (select 1 from public.contrato_soportes_pago s where s.id = soporte_id and s.archivado_en is null and s.tenant = public.mi_tenant()))
  );
drop index if exists public.uq_soporte_rechazo_aviso_soporte;
alter table public.soporte_rechazo_aviso drop constraint if exists soporte_rechazo_aviso_soporte_id_fkey;
alter table public.soporte_rechazo_aviso add constraint soporte_rechazo_aviso_soporte_id_fkey foreign key (soporte_id) references public.contrato_soportes_pago (id);
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'soporte_rechazo_aviso_pkey' and conrelid = 'public.soporte_rechazo_aviso'::regclass
             and (select a.attname from pg_attribute a where a.attrelid = conrelid and a.attnum = conkey[1]) = 'id') then
    alter table public.soporte_rechazo_aviso drop constraint soporte_rechazo_aviso_pkey;
    alter table public.soporte_rechazo_aviso add constraint soporte_rechazo_aviso_pkey primary key (soporte_id);
  end if;
end $$;
alter table public.soporte_rechazo_aviso alter column tenant drop not null;
alter table public.soporte_rechazo_aviso alter column numero_contrato_al_rechazar drop not null;
alter table public.soporte_rechazo_aviso alter column contrato_uid drop not null;
alter table public.soporte_rechazo_aviso alter column nombre_original drop not null;
alter table public.soporte_rechazo_aviso alter column motivo drop not null;
alter table public.soporte_rechazo_aviso alter column subido_por drop not null;
alter table public.soporte_rechazo_aviso drop column if exists id;
alter table public.soporte_rechazo_aviso drop column if exists tenant;
alter table public.soporte_rechazo_aviso drop column if exists numero_contrato_al_rechazar;
alter table public.soporte_rechazo_aviso drop column if exists contrato_uid;
alter table public.soporte_rechazo_aviso drop column if exists aliado_id;
alter table public.soporte_rechazo_aviso drop column if exists b2b_usuario_id;
alter table public.soporte_rechazo_aviso drop column if exists nombre_original;
alter table public.soporte_rechazo_aviso drop column if exists motivo;
alter table public.soporte_rechazo_aviso drop column if exists subido_por;

commit;
