-- #461 (corrección Codex, dic-2026 — ronda 5) — Verifica el ciclo de vida del rollback de la migración 377 SIN
-- aplicarlo de verdad: TODO corre dentro de UNA transacción que termina en ROLLBACK, nunca COMMIT. Usa el mismo
-- patrón de bloque PL/pgSQL anidado + excepción forzada que `test_376_rollback_lifecycle.sql`: las escrituras del
-- bloque anidado se deshacen automáticamente al propagar la excepción forzada, pero las variables locales
-- (calculadas ANTES de forzarla) sobreviven para dejar constancia del resultado en la tabla de veredictos.
begin;

create temporary table _v377 (check_id text, resultado text, detalle text) on commit drop;

do $$
declare
  v_r1 boolean; -- tras aplicar rollback_377 (restaurar el default), ¿el overload de 3 args vuelve a tener default?
begin
  begin
    -- Cuerpo EXACTO de supabase/scripts/rollback_377_solicitud_contrato_mensaje_sin_ambiguedad.sql (sin el BEGIN/COMMIT
    -- propios del script, que aquí los reemplaza esta transacción de prueba).
    drop function if exists public.solicitar_contrato_cotizacion(bigint, uuid, text);
    create function public.solicitar_contrato_cotizacion(p_cotizacion_id bigint, p_actor uuid, p_mensaje text default null)
    returns jsonb language plpgsql security definer set search_path = '' as $f$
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
    end $f$;
    revoke all on function public.solicitar_contrato_cotizacion(bigint, uuid, text) from public, anon, authenticated;
    grant execute on function public.solicitar_contrato_cotizacion(bigint, uuid, text) to service_role;

    v_r1 := exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3 and proargdefaults is not null);

    raise exception 'DESHACER_ROLLBACK_377_DE_PRUEBA'; -- fuerza deshacer TODO lo de este bloque anidado (DROP+CREATE+REVOKE+GRANT), nunca se persiste
  exception when others then
    if sqlerrm <> 'DESHACER_ROLLBACK_377_DE_PRUEBA' then raise; end if;
  end;

  insert into _v377 values ('R1_rollback_377_restaura_default', case when v_r1 then 'PASS' else 'FAIL' end,
    case when v_r1 then 'tras aplicar rollback_377 (verificado antes de deshacer), el overload de 3 argumentos vuelve a tener default — el script de rollback funciona' else 'el default NO se restauró — el script de rollback_377 no hace lo que dice' end);
end $$;

-- Confirma que, tras deshacer con la excepción forzada, seguimos exactamente en el estado REAL de la 377 (sin default) — nada se filtró.
do $$
begin
  if not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3 and proargdefaults is not null) then
    insert into _v377 values ('R2_estado_377_preservado_tras_deshacer', 'PASS', 'el overload de 3 argumentos SIGUE sin default — el estado real de la 377 no se perdió al probar su rollback');
  else
    insert into _v377 values ('R2_estado_377_preservado_tras_deshacer', 'FAIL', 'el overload de 3 argumentos quedó CON default — algo de la prueba se filtró fuera de su transacción');
  end if;
  if exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2) then
    insert into _v377 values ('R3_overload_2arg_jamas_tocado', 'PASS', 'el overload de 2 argumentos (323) nunca se tocó por esta prueba');
  else
    insert into _v377 values ('R3_overload_2arg_jamas_tocado', 'FAIL', 'el overload de 2 argumentos (323) desapareció — grave');
  end if;
end $$;

select check_id, resultado, detalle from _v377 order by check_id;
select case when bool_or(resultado = 'FAIL') then 'VEREDICTO GLOBAL: FALLA' else 'VEREDICTO GLOBAL: OK' end as veredicto from _v377;

rollback; -- NUNCA commit: todo lo de este script se deshace; el entorno queda exactamente en el estado real de la 377.
