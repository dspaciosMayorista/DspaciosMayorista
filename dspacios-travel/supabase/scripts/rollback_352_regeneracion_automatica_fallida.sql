-- Rollback de la 352: quita el trigger de reseteo, revierte tarifario_publicacion_avanzar_i y tarifario_manifiesto_crear a su
-- cuerpo EXACTO de la 260 (sin v_auto/origen_automatico/el candado de la fase 'limpiando'), vuelve iniciar_generacion_tarifario
-- a su cuerpo EXACTO de la 181 (sin la observación "antes"/el detail adjunto), vuelve marcar_generacion_fallida a su
-- firma de 4 argumentos (181), quita marcar_fallo_inicio_automatico (nueva, 352, firma de 4 argumentos) y borra las dos
-- columnas nuevas (tarifario_fallo_automatico, tarifario_manifiesto.origen_automatico). No toca ninguna fila de
-- tarifario_resultado/tarifario_fila_oculta — esta migración nunca las tocó (ver su cabecera: delega el ocultamiento en lo
-- que ya existía antes de la 352). Idempotente.
begin;

drop trigger if exists tarifario_fallo_automatico_reset_trg on public.armado_paquetes;
drop function if exists public.tarifario_fallo_automatico_reset();

drop function if exists public.marcar_fallo_inicio_automatico(bigint, text, bigint, bigint);

drop function if exists public.marcar_generacion_fallida(bigint, bigint, bigint, text, boolean);

-- Vuelve iniciar_generacion_tarifario al cuerpo EXACTO de la 181 (sin la observación "antes" ni el detail adjunto a la excepción).
create or replace function public.iniciar_generacion_tarifario(p_paquete_id bigint)
returns table(generacion bigint, revision_capturada bigint)
language plpgsql
security invoker
as $$
begin
  if coalesce(public.mi_rol()::text, '') not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'iniciar_generacion_tarifario: rol sin permiso de escritura sobre armado_paquetes';
  end if;

  return query
  update public.armado_paquetes
    set tarifario_generacion = tarifario_generacion + 1,
        tarifario_estado = 'recalculando'
    where id = p_paquete_id
    returning tarifario_generacion, tarifario_revision_fuente;

  if not found then
    raise exception 'iniciar_generacion_tarifario: paquete % no encontrado o sin permiso de escritura', p_paquete_id;
  end if;
end;
$$;

comment on function public.iniciar_generacion_tarifario(bigint) is
  'Paso 1 de la publicación atómica del tarifario: incrementa tarifario_generacion y devuelve, en la MISMA fila, la generación nueva y la tarifario_revision_fuente VIGENTE en este instante (a capturar por el caller ANTES de calcular). SECURITY INVOKER, sujeta a la policy de escritura de armado_paquetes. Migración 181.';
revoke all on function public.iniciar_generacion_tarifario(bigint) from public, anon;
grant execute on function public.iniciar_generacion_tarifario(bigint) to authenticated;

create function public.marcar_generacion_fallida(
  p_paquete_id bigint,
  p_generacion bigint,
  p_revision_capturada bigint,
  p_error text
)
returns void
language plpgsql
security invoker
as $$
begin
  if coalesce(public.mi_rol()::text, '') not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'marcar_generacion_fallida: rol sin permiso de escritura sobre armado_paquetes';
  end if;

  update public.armado_paquetes
    set tarifario_estado = 'fallido',
        tarifario_error = left(coalesce(p_error, 'Error desconocido.'), 2000),
        tarifario_actualizado_en = now()
    where id = p_paquete_id
      and tarifario_generacion = p_generacion
      and tarifario_revision_fuente = p_revision_capturada;
end;
$$;

-- Vuelve tarifario_publicacion_avanzar_i al cuerpo EXACTO de la 260 (sin v_auto/origen_automatico).
create or replace function public.tarifario_publicacion_avanzar_i(p_paquete_id bigint, p_generacion bigint)
returns text language plpgsql security definer set search_path = public, pg_temp set statement_timeout = '30s' set lock_timeout = '8s' as $$
declare
  c public.tarifario_publicacion_cola; v_lote integer; v_txt text; v_r text; v_n integer; v_max constant integer := 6; v_msg text; v_vigente boolean; v_estado_sql text; v_fatal boolean;
begin
  select * into c from public.tarifario_publicacion_cola where paquete_id = p_paquete_id for update skip locked;
  if not found then
    return case when exists (select 1 from public.tarifario_publicacion_cola where paquete_id = p_paquete_id) then 'ocupada' else 'sin_cola' end;
  end if;
  if c.generacion <> p_generacion then return 'otra_generacion'; end if;
  if c.estado = 'fallida' then return 'fallida'; end if;
  select (tarifario_generacion = c.generacion) into v_vigente from public.armado_paquetes where id = p_paquete_id;
  if c.estado = 'pendiente' and v_vigente is not true then delete from public.tarifario_publicacion_cola where paquete_id = p_paquete_id; return 'obsoleta'; end if;

  begin
    if c.estado = 'limpiando' then
      v_n := public.tarifario_lote_limpiar_i(p_paquete_id, 250);
      if v_n <= 0 then delete from public.tarifario_publicacion_cola where paquete_id = p_paquete_id; return 'listo'; end if;
      update public.tarifario_publicacion_cola set proximo_intento = now(), actualizado_en = now() where paquete_id = p_paquete_id;
      return 'limpieza:' || v_n;
    end if;

    select l.lote into v_lote from public.tarifario_manifiesto_lote l
     where l.paquete_id = p_paquete_id and l.generacion = c.generacion
       and not exists (select 1 from public.tarifario_lote_control k where k.paquete_id = l.paquete_id and k.generacion = l.generacion and k.lote = l.lote)
     order by l.lote limit 1;
    if v_lote is null then
      v_r := public.tarifario_lote_activar_i(p_paquete_id, c.generacion);
      if v_r = 'ok' then
        delete from public.tarifario_lote_espera where paquete_id = p_paquete_id and generacion = c.generacion;
        update public.tarifario_publicacion_cola set estado = 'limpiando', intentos = 0, proximo_intento = now(), ultimo_error = null, actualizado_en = now() where paquete_id = p_paquete_id;
        return 'activada';
      elsif v_r in ('obsoleta', 'fuente_cambio', 'modo_cambio') then
        delete from public.tarifario_publicacion_cola where paquete_id = p_paquete_id;
        return v_r;
      else
        v_msg := 'La activación se rechazó: ' || v_r;
        update public.tarifario_publicacion_cola set estado = 'fallida', ultimo_error = v_msg, actualizado_en = now() where paquete_id = p_paquete_id;
        update public.armado_paquetes set tarifario_estado = 'fallido', tarifario_error = 'La publicación en segundo plano no se pudo completar. Vuelve a pulsar «Generar tarifario».' where id = p_paquete_id and tarifario_generacion = c.generacion;
        return 'detenida:' || v_r;
      end if;
    end if;

    select e.texto into v_txt from public.tarifario_lote_espera e where e.paquete_id = p_paquete_id and e.generacion = c.generacion and e.lote = v_lote;
    if not found then
      v_msg := 'Falta en espera el lote ' || v_lote;
      update public.tarifario_publicacion_cola set estado = 'fallida', ultimo_error = v_msg, actualizado_en = now() where paquete_id = p_paquete_id;
      update public.armado_paquetes set tarifario_estado = 'fallido', tarifario_error = 'La publicación en segundo plano no se pudo completar. Vuelve a pulsar «Generar tarifario».' where id = p_paquete_id and tarifario_generacion = c.generacion;
      return 'detenida:sin_espera';
    end if;
    v_r := public.tarifario_lote_agregar_i(p_paquete_id, c.generacion, v_lote, v_txt);
    if v_r = 'ok' then
      delete from public.tarifario_lote_espera where paquete_id = p_paquete_id and generacion = c.generacion and lote = v_lote;
      update public.tarifario_publicacion_cola set intentos = 0, proximo_intento = now(), ultimo_error = null, actualizado_en = now() where paquete_id = p_paquete_id;
      return 'lote:' || v_lote;
    elsif v_r in ('obsoleta', 'fuente_cambio') then
      delete from public.tarifario_publicacion_cola where paquete_id = p_paquete_id;
      return v_r;
    else
      v_msg := 'El lote ' || v_lote || ' se rechazó: ' || v_r;
      update public.tarifario_publicacion_cola set estado = 'fallida', ultimo_error = v_msg, actualizado_en = now() where paquete_id = p_paquete_id;
      update public.armado_paquetes set tarifario_estado = 'fallido', tarifario_error = 'La publicación en segundo plano no se pudo completar. Vuelve a pulsar «Generar tarifario».' where id = p_paquete_id and tarifario_generacion = c.generacion;
      return 'detenida:' || v_r;
    end if;
  exception
    when query_canceled or others then
      get stacked diagnostics v_msg = message_text, v_estado_sql = returned_sqlstate;
      v_fatal := left(v_estado_sql, 2) in ('22', '23', '42') or v_estado_sql = 'P0001';
      update public.tarifario_publicacion_cola
         set intentos = intentos + 1, ultimo_error = left(v_estado_sql || ': ' || v_msg, 500), actualizado_en = now(),
             proximo_intento = now() + make_interval(secs => least(600, 10 * power(2, intentos))),
             estado = case when v_fatal or intentos + 1 >= v_max then 'fallida' else estado end
       where paquete_id = p_paquete_id;
      if v_fatal or c.intentos + 1 >= v_max then
        update public.armado_paquetes set tarifario_estado = 'fallido', tarifario_error = 'La publicación en segundo plano no se pudo completar. Vuelve a pulsar «Generar tarifario».' where id = p_paquete_id and tarifario_generacion = c.generacion;
      end if;
      if v_fatal then return 'detenida:' || v_estado_sql; end if;
      return 'error:' || left(v_msg, 200);
  end;
end $$;
revoke all on function public.tarifario_publicacion_avanzar_i(bigint, bigint) from public, anon, authenticated;

-- Vuelve tarifario_manifiesto_crear a su firma/cuerpo de 10 argumentos de la 260.
drop function if exists public.tarifario_manifiesto_crear(bigint, bigint, bigint, text, jsonb, jsonb, smallint, text, numeric, text, boolean);

create or replace function public.tarifario_manifiesto_crear(p_paquete_id bigint, p_generacion bigint, p_revision_capturada bigint, p_moneda text, p_lotes jsonb,
                                                            p_composicion jsonb default '[]'::jsonb, p_regla smallint default 1, p_modo text default null, p_trm numeric default null,
                                                            p_diagnostico text default null)
returns text language plpgsql security definer set search_path = public, pg_temp set statement_timeout = '30s' set lock_timeout = '8s' as $$
declare v_gen bigint; v_n integer; v_filas integer; v_huella text; v_modo text; v_trm numeric; v_mp text; e public.tarifario_manifiesto; v_diag text := nullif(left(coalesce(p_diagnostico, ''), 2000), '');
begin
  if coalesce(public.mi_rol()::text, '') not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'tarifario_manifiesto_crear: rol sin permiso de escritura sobre tarifario_resultado';
  end if;
  if p_paquete_id is null or p_generacion is null or p_revision_capturada is null or p_moneda is null or p_moneda not in ('COP', 'USD') or p_lotes is null or jsonb_typeof(p_lotes) <> 'array' then
    raise exception 'tarifario_manifiesto_crear: parámetros obligatorios (moneda COP o USD; p_lotes arreglo)';
  end if;
  if p_composicion is null or jsonb_typeof(p_composicion) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_composicion) c where jsonb_typeof(c) <> 'object' or coalesce(c->>'fecha_ida', '') !~ '^\d{4}-\d{2}-\d{2}$'
                                                                         or (c ? 'servicios_incluidos' and jsonb_typeof(c->'servicios_incluidos') <> 'array')) then
    raise exception 'tarifario_manifiesto_crear: p_composicion debe ser un arreglo de {fecha_ida, servicios_incluidos[]}';
  end if;
  if p_modo is not null and p_modo <> 'cop_trm_63' then raise exception 'tarifario_manifiesto_crear: p_modo debe ser cop_trm_63 o no enviarse'; end if;
  if p_trm is not null and (p_trm = 'NaN'::numeric or p_trm <= 0 or p_trm >= 100000000000) then raise exception 'tarifario_manifiesto_crear: la TRM debe ser positiva y finita'; end if;
  v_n := jsonb_array_length(p_lotes);
  if v_n = 0 then raise exception 'tarifario_manifiesto_crear: el manifiesto no puede estar vacío'; end if;
  if exists (select 1 from jsonb_array_elements(p_lotes) with ordinality x(v, ord)
              where jsonb_typeof(x.v) <> 'object' or (x.v->>'lote') is distinct from x.ord::text or coalesce((x.v->>'filas'), '') !~ '^[1-9][0-9]*$' or coalesce(x.v->>'huella', '') !~ '^[0-9a-f]{64}$') then
    raise exception 'tarifario_manifiesto_crear: cada lote debe ser {lote (1..N contiguo), filas >= 1, huella sha256 hex}';
  end if;
  select sum((x.v->>'filas')::int) into v_filas from jsonb_array_elements(p_lotes) x(v);
  select encode(sha256(convert_to(string_agg((x.v->>'lote') || ':' || (x.v->>'filas') || ':' || (x.v->>'huella'), E'\n' order by x.ord), 'UTF8')), 'hex') into v_huella
    from jsonb_array_elements(p_lotes) with ordinality x(v, ord);

  select tarifario_generacion, modo_oferta, trm_oferta, moneda_publicacion into v_gen, v_modo, v_trm, v_mp from public.armado_paquetes where id = p_paquete_id for key share;
  if not found then raise exception 'tarifario_manifiesto_crear: paquete % no encontrado', p_paquete_id; end if;
  if v_gen <> p_generacion then return 'obsoleta'; end if;
  if p_modo is not null and (v_modo is distinct from 'cop_trm_63' or v_trm is distinct from p_trm or coalesce(v_mp, 'COP') is distinct from p_moneda) then return 'modo_cambio'; end if;

  select * into e from public.tarifario_manifiesto where paquete_id = p_paquete_id and generacion = p_generacion;
  if found then
    return case when e.huella = v_huella and e.composicion = p_composicion and e.regla = p_regla and e.modo is not distinct from p_modo and e.trm is not distinct from p_trm
                     and e.moneda = p_moneda and e.diagnostico is not distinct from v_diag
                then 'ok' else 'conflicto' end;
  end if;
  insert into public.tarifario_manifiesto (paquete_id, generacion, revision_capturada, moneda, total_lotes, total_filas, huella, regla, composicion, modo, trm, diagnostico)
    values (p_paquete_id, p_generacion, p_revision_capturada, p_moneda, v_n, v_filas, v_huella, p_regla, p_composicion, p_modo, p_trm, v_diag);
  insert into public.tarifario_manifiesto_lote (paquete_id, generacion, lote, filas, huella)
    select p_paquete_id, p_generacion, (x.v->>'lote')::int, (x.v->>'filas')::int, x.v->>'huella' from jsonb_array_elements(p_lotes) x(v);
  return 'ok';
end $$;
revoke all on function public.tarifario_manifiesto_crear(bigint, bigint, bigint, text, jsonb, jsonb, smallint, text, numeric, text) from public, anon;
grant execute on function public.tarifario_manifiesto_crear(bigint, bigint, bigint, text, jsonb, jsonb, smallint, text, numeric, text) to authenticated;

alter table public.tarifario_manifiesto drop column if exists origen_automatico;
alter table public.armado_paquetes drop column if exists tarifario_fallo_automatico;

notify pgrst, 'reload schema';

commit;
