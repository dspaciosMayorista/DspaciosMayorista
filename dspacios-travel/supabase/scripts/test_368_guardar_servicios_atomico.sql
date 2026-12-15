-- PRUEBA · migración 368 — guardado ATÓMICO, autorizado y validado de los servicios adicionales de un programa. SOLO base desechable; transacción con ROLLBACK.
-- Sin la 368 la función no existe (la prueba falla); con ella pasa. Incluye la FALLA INYECTADA entre la escritura y el borrado: la configuración anterior queda IDÉNTICA byte a byte (hash del texto JSON de TODAS las filas).
begin;
create or replace function public.mi_rol() returns public.rol_usuario language sql as $f$ select nullif(current_setting('t368.rol', true), '')::public.rol_usuario $f$;
create or replace function public.t368_hash() returns text language sql as $f$
  select md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.id), '')) from public.programa_servicios t $f$;
do $$
declare
  fallos int := 0; v_p bigint; v_neto bigint; v_usd bigint; v_a bigint; v_t bigint; v_a2 bigint; v_sp bigint; v_sm bigint; v_in bigint; v_tr bigint; v_fr bigint; v_ext bigint;
  h0 text; h1 text; n int; ok boolean; msg text; id_antes bigint; id_desp bigint; v_vig bigint;
  fila jsonb;
begin
  perform set_config('t368.rol', 'operaciones', true);
  insert into public.programas (nombre, moneda, modo_precio, modo_precio_matriz, dias, noches, asistencia_medica_dia) values ('[T368] cop pvp', 'COP', 'categoria', 'pvp_proveedor', 4, 3, 0) returning id into v_p;
  insert into public.programas (nombre, moneda, modo_precio, modo_precio_matriz, dias, noches, asistencia_medica_dia) values ('[T368] cop neto con asistencia', 'COP', 'categoria', 'neto', 4, 3, 8000) returning id into v_neto;
  insert into public.programas (nombre, moneda, modo_precio, modo_precio_matriz, dias, noches) values ('[T368] usd', 'USD', 'categoria', 'pvp_proveedor', 4, 3) returning id into v_usd;
  insert into public.proveedores (nombre, tipo) values ('[T368] proveedor', 'receptivo') returning id into v_sp;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T368] asistencia', 'asistencia', 'COP', v_sp, true) returning id into v_a;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T368] tour', 'tour_traslado', 'COP', v_sp, true) returning id into v_t;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T368] asistencia 2', 'asistencia', 'COP', v_sp, true) returning id into v_a2;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T368] sin proveedor', 'otro', 'COP', null, true) returning id into v_sm;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T368] asistencia incluida', 'asistencia', 'COP', v_sp, true) returning id into v_in;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T368] traslado', 'tour_traslado', 'COP', v_sp, true) returning id into v_tr;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T368] con franja', 'otro', 'COP', v_sp, true) returning id into v_fr;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T368] inactivo', 'otro', 'COP', v_sp, false) returning id into v_ext;
  update public.servicios_adicionales set tipo_receptivo = 'traslado' where id = v_tr;
  insert into public.servicio_temporadas (servicio_id, nombre, fecha_inicio, fecha_fin, precio_persona) values (v_fr, 'V', date '2027-01-01', date '2027-12-31', 1000) returning id into v_vig;
  insert into public.servicio_suplementos_franja (servicio_temporada_id, hora_desde, hora_hasta, tramo, tipo, valor, cobro) values (v_vig, '22:00', '23:59', 'llegada', 'monto', 100, 'persona');

  -- ═════ ÉXITO: guarda, conserva los ids al volver a guardar y borra lo que ya no está ═════
  perform public.programa_guardar_servicios(v_p, jsonb_build_array(
    jsonb_build_object('servicio_id', v_a, 'origen', 'opcional', 'modo', 'persona', 'pct_mk', 0.2), jsonb_build_object('servicio_id', v_t, 'origen', 'obligatorio', 'modo', 'persona', 'pct_mk', 0.25)));
  select count(*) into n from public.programa_servicios where programa_id = v_p;
  if n = 2 then raise notice 'OK    1: guarda la configuración (2 servicios)'; else fallos := fallos + 1; raise notice 'FALLO 1: %', n; end if;
  select id into id_antes from public.programa_servicios where programa_id = v_p and servicio_id = v_a;
  perform public.programa_guardar_servicios(v_p, jsonb_build_array(
    jsonb_build_object('servicio_id', v_a, 'origen', 'opcional', 'modo', 'persona', 'pct_mk', 0.3), jsonb_build_object('servicio_id', v_t, 'origen', 'obligatorio', 'modo', 'persona', 'pct_mk', 0.25)));
  select id into id_desp from public.programa_servicios where programa_id = v_p and servicio_id = v_a;
  if id_antes = id_desp and (select pct_mk from public.programa_servicios where id = id_desp) = 0.3 then raise notice 'OK    2: al volver a guardar cambia el margen y CONSERVA el id de la fila'; else fallos := fallos + 1; raise notice 'FALLO 2'; end if;
  perform public.programa_guardar_servicios(v_p, jsonb_build_array(jsonb_build_object('servicio_id', v_t, 'origen', 'obligatorio', 'modo', 'persona', 'pct_mk', 0.25)));
  select count(*) into n from public.programa_servicios where programa_id = v_p;
  if n = 1 and not exists (select 1 from public.programa_servicios where programa_id = v_p and servicio_id = v_a) then raise notice 'OK    3: lo que ya no está en la configuración se borra'; else fallos := fallos + 1; raise notice 'FALLO 3: %', n; end if;
  perform public.programa_guardar_servicios(v_p, '[]'::jsonb);
  select count(*) into n from public.programa_servicios where programa_id = v_p;
  if n = 0 then raise notice 'OK    4: una configuración vacía borra todo (explícito)'; else fallos := fallos + 1; raise notice 'FALLO 4: %', n; end if;

  -- Configuración base sobre la que se prueban los rechazos.
  perform public.programa_guardar_servicios(v_p, jsonb_build_array(
    jsonb_build_object('servicio_id', v_a, 'origen', 'opcional', 'modo', 'persona', 'pct_mk', 0.2), jsonb_build_object('servicio_id', v_t, 'origen', 'opcional', 'modo', 'persona', 'pct_mk', 0.25)));
  h0 := public.t368_hash();

  -- ═════ AUTORIZACIÓN ═════
  foreach msg in array array['venta', 'agencia', 'freelance', 'cliente_final'] loop
    perform set_config('t368.rol', msg, true);
    begin perform public.programa_guardar_servicios(v_p, '[]'::jsonb); ok := false; exception when insufficient_privilege then ok := true; end;
    if not ok or public.t368_hash() <> h0 then fallos := fallos + 1; raise notice 'FALLO 5: el rol % pudo guardar', msg; end if;
  end loop;
  perform set_config('t368.rol', '', true);
  begin perform public.programa_guardar_servicios(v_p, '[]'::jsonb); ok := false; exception when insufficient_privilege then ok := true; end;
  if ok and public.t368_hash() = h0 then raise notice 'OK    5: venta, agencia, freelance, cliente_final y sin sesión NO pueden guardar (configuración intacta)'; else fallos := fallos + 1; raise notice 'FALLO 5 (sin sesión)'; end if;
  perform set_config('t368.rol', 'operaciones', true);

  -- ═════ VALIDACIÓN DE LA CONFIGURACIÓN RESULTANTE: cada rechazo deshace TODO (hash idéntico) ═════
  foreach fila in array array[
    jsonb_build_array(jsonb_build_object('servicio_id', v_a, 'origen', 'opcional', 'pct_mk', null)),                                                   -- sin margen
    jsonb_build_array(jsonb_build_object('servicio_id', v_a, 'origen', 'opcional', 'pct_mk', 1)),                                                      -- margen 100 %
    jsonb_build_array(jsonb_build_object('servicio_id', v_sm, 'origen', 'opcional', 'pct_mk', 0.2)),                                                   -- sin proveedor
    jsonb_build_array(jsonb_build_object('servicio_id', v_ext, 'origen', 'opcional', 'pct_mk', 0.2)),                                                  -- inactivo
    jsonb_build_array(jsonb_build_object('servicio_id', v_a, 'origen', 'opcional', 'pct_mk', 0.2), jsonb_build_object('servicio_id', v_a2, 'origen', 'opcional', 'pct_mk', 0.2)), -- dos asistencias
    jsonb_build_array(jsonb_build_object('servicio_id', v_in, 'origen', 'incluido_en_precio_base'), jsonb_build_object('servicio_id', v_a, 'origen', 'opcional', 'pct_mk', 0.2)), -- asistencia ya incluida + otra
    jsonb_build_array(jsonb_build_object('servicio_id', v_tr, 'origen', 'opcional', 'pct_mk', 0.2)),                                                   -- traslado por alcance
    jsonb_build_array(jsonb_build_object('servicio_id', v_fr, 'origen', 'opcional', 'pct_mk', 0.2)),                                                   -- suplemento por horario
    jsonb_build_array(jsonb_build_object('servicio_id', -5, 'origen', 'opcional', 'pct_mk', 0.2)),                                                     -- no existe
    jsonb_build_array(jsonb_build_object('servicio_id', v_t, 'origen', 'opcional', 'pct_mk', 0.2), jsonb_build_object('servicio_id', v_t, 'origen', 'opcional', 'pct_mk', 0.2)), -- repetido
    jsonb_build_array(jsonb_build_object('servicio_id', v_t, 'origen', 'gratis', 'pct_mk', 0.2)),                                                      -- origen inválido (CHECK)
    jsonb_build_object('servicio_id', v_t)                                                                                                             -- no es un arreglo
  ] loop
    begin perform public.programa_guardar_servicios(v_p, fila); ok := false; exception when others then ok := true; msg := sqlerrm; end;
    if not ok or public.t368_hash() <> h0 then fallos := fallos + 1; raise notice 'FALLO 6: % → no se rechazó o cambió la configuración (%)', fila, ok; end if;
  end loop;
  -- moneda distinta y asistencia en un programa de neto con asistencia por día
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T368] asistencia USD', 'asistencia', 'USD', v_sp, true) returning id into id_antes;
  begin perform public.programa_guardar_servicios(v_p, jsonb_build_array(jsonb_build_object('servicio_id', id_antes, 'origen', 'opcional', 'pct_mk', 0.2))); ok := false; exception when others then ok := true; end;
  if not ok or public.t368_hash() <> h0 then fallos := fallos + 1; raise notice 'FALLO 7: moneda distinta'; end if;
  h1 := public.t368_hash();
  begin perform public.programa_guardar_servicios(v_neto, jsonb_build_array(jsonb_build_object('servicio_id', v_a, 'origen', 'opcional', 'pct_mk', 0.2))); ok := false; exception when others then ok := true; end;
  if not ok or public.t368_hash() <> h1 then fallos := fallos + 1; raise notice 'FALLO 7: asistencia en un programa de neto con asistencia por día'; end if;
  raise notice 'OK    6/7: 14 configuraciones inválidas (margen, proveedor, inactivo, 2 asistencias, asistencia incluida, traslado, horario, inexistente, repetido, origen, no-arreglo, moneda, neto con asistencia) se rechazan y la configuración queda IDÉNTICA';

  -- ═════ FALLA INYECTADA ENTRE LA ESCRITURA Y EL BORRADO: la configuración anterior queda idéntica byte a byte ═════
  create function public.t368_falla_borrado() returns trigger language plpgsql as $f$ begin raise exception 'FALLO INYECTADO 368: borrado' using errcode = 'P0001'; end $f$;
  create trigger t368_falla_borrado before delete on public.programa_servicios for each row execute function public.t368_falla_borrado();
  begin
    -- cambia el margen del tour (upsert) y QUITA la asistencia (borrado): el upsert ya se escribió cuando el borrado falla
    perform public.programa_guardar_servicios(v_p, jsonb_build_array(jsonb_build_object('servicio_id', v_t, 'origen', 'opcional', 'modo', 'persona', 'pct_mk', 0.9)));
    ok := false;
  exception when others then ok := (sqlerrm like '%FALLO INYECTADO 368%'); end;
  if ok and public.t368_hash() = h0 then raise notice 'OK    8: falla INYECTADA entre la escritura y el borrado → error y la configuración anterior (todas las filas, ids y márgenes) queda IDÉNTICA (hash %)', h0;
  else fallos := fallos + 1; raise notice 'FALLO 8: ok=% hash antes % / después %', ok, h0, public.t368_hash(); end if;
  drop trigger t368_falla_borrado on public.programa_servicios;
  -- falla en medio de la escritura (la segunda fila): también idéntica
  create function public.t368_falla_insert() returns trigger language plpgsql as $f$ begin if new.servicio_id = (select id from public.servicios_adicionales where nombre = '[T368] asistencia 2') then raise exception 'FALLO INYECTADO 368: insert' using errcode = 'P0001'; end if; return new; end $f$;
  create trigger t368_falla_insert before insert on public.programa_servicios for each row execute function public.t368_falla_insert();
  begin
    perform public.programa_guardar_servicios(v_p, jsonb_build_array(jsonb_build_object('servicio_id', v_a, 'origen', 'opcional', 'pct_mk', 0.5), jsonb_build_object('servicio_id', v_t, 'origen', 'opcional', 'pct_mk', 0.5), jsonb_build_object('servicio_id', v_a2, 'origen', 'opcional', 'pct_mk', 0.5)));
    ok := false;
  exception when others then ok := (sqlerrm like '%FALLO INYECTADO 368%'); end;
  if ok and public.t368_hash() = h0 then raise notice 'OK    9: falla INYECTADA en medio de la escritura → configuración IDÉNTICA'; else fallos := fallos + 1; raise notice 'FALLO 9'; end if;
  drop trigger t368_falla_insert on public.programa_servicios;

  -- Sin las fallas el guardado vuelve a funcionar y NO queda ningún rastro de los intentos fallidos.
  perform public.programa_guardar_servicios(v_p, jsonb_build_array(jsonb_build_object('servicio_id', v_t, 'origen', 'opcional', 'modo', 'persona', 'pct_mk', 0.9)));
  if (select count(*) from public.programa_servicios where programa_id = v_p) = 1 and (select pct_mk from public.programa_servicios where programa_id = v_p) = 0.9 then raise notice 'OK    10: sin fallas el guardado funciona y no quedó rastro de los intentos fallidos';
  else fallos := fallos + 1; raise notice 'FALLO 10'; end if;

  -- Otros programas no se tocan: la configuración de v_neto sigue vacía.
  if (select count(*) from public.programa_servicios where programa_id in (v_neto, v_usd)) = 0 then raise notice 'OK    11: la configuración de otros programas no se toca'; else fallos := fallos + 1; raise notice 'FALLO 11'; end if;

  if fallos = 0 then raise notice 'TEST 368: TODO OK'; else raise notice 'TEST 368: % FALLO(S)', fallos; end if;
end $$;
rollback;
