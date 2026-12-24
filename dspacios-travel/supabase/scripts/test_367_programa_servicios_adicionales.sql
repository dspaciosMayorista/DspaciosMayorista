-- PRUEBA · migración 367 — servicios adicionales por programa: restricciones, unicidad, FK y RLS por rol. SOLO base desechable; transacción con ROLLBACK.
begin;
do $$
declare fallos int := 0; v_p bigint; v_s bigint; v_s2 bigint; n int; ok boolean;
begin
  insert into public.programas (nombre, moneda, modo_precio, dias, noches) values ('[T367] programa', 'COP', 'categoria', 4, 3) returning id into v_p;
  insert into public.servicios_adicionales (nombre, categoria, moneda) values ('[T367] asistencia', 'asistencia', 'COP') returning id into v_s;
  insert into public.servicios_adicionales (nombre, categoria, moneda) values ('[T367] tour', 'tour_traslado', 'COP') returning id into v_s2;

  insert into public.programa_servicios (programa_id, servicio_id, origen, modo, pct_mk) values (v_p, v_s, 'opcional', 'persona', 0.2);
  insert into public.programa_servicios (programa_id, servicio_id, origen) values (v_p, v_s2, 'incluido_en_precio_base');
  select count(*) into n from public.programa_servicios where programa_id = v_p;
  if n = 2 then raise notice 'OK    1: se guardan un opcional con margen y un incluido en el precio base (sin margen)'; else fallos := fallos + 1; raise notice 'FALLO 1: %', n; end if;

  begin insert into public.programa_servicios (programa_id, servicio_id, origen) values (v_p, v_s, 'opcional'); ok := false; exception when unique_violation then ok := true; end;
  if ok then raise notice 'OK    2: un servicio no se repite en el mismo programa'; else fallos := fallos + 1; raise notice 'FALLO 2'; end if;

  begin update public.programa_servicios set origen = 'gratis' where programa_id = v_p and servicio_id = v_s; ok := false; exception when check_violation then ok := true; end;
  if ok then raise notice 'OK    3: un origen fuera de la lista se rechaza'; else fallos := fallos + 1; raise notice 'FALLO 3'; end if;

  begin update public.programa_servicios set modo = 'mixto' where programa_id = v_p and servicio_id = v_s; ok := false; exception when check_violation then ok := true; end;
  if ok then raise notice 'OK    4: un modo de cobro fuera de la lista se rechaza'; else fallos := fallos + 1; raise notice 'FALLO 4'; end if;

  begin update public.programa_servicios set pct_mk = 1 where programa_id = v_p and servicio_id = v_s; ok := false; exception when check_violation then ok := true; end;
  if ok then raise notice 'OK    5: un margen de 100 %% (o negativo) se rechaza'; else fallos := fallos + 1; raise notice 'FALLO 5'; end if;

  begin delete from public.servicios_adicionales where id = v_s; ok := false; exception when foreign_key_violation then ok := true; end;
  if ok then raise notice 'OK    6: no se puede borrar del catálogo un servicio configurado en un programa'; else fallos := fallos + 1; raise notice 'FALLO 6'; end if;

  delete from public.programas where id = v_p;
  select count(*) into n from public.programa_servicios where programa_id = v_p;
  if n = 0 then raise notice 'OK    7: al borrar el programa se borra su configuración'; else fallos := fallos + 1; raise notice 'FALLO 7: %', n; end if;

  if fallos = 0 then raise notice 'TEST 367: TODO OK'; else raise notice 'TEST 367: % FALLO(S)', fallos; end if;
end $$;

-- RLS por rol (con el rol de BD `authenticated`, como la API). mi_rol() se redefine solo dentro de esta transacción.
do $$ begin
  create or replace function public.mi_rol() returns public.rol_usuario language sql as $f$ select nullif(current_setting('t367.rol', true), '')::public.rol_usuario $f$;
end $$;
do $$
declare fallos int := 0; v_p bigint; v_s bigint; n int; ok boolean;
begin
  perform set_config('t367.rol', 'superadmin', true);
  insert into public.programas (nombre, moneda, modo_precio, dias, noches) values ('[T367] rls', 'COP', 'categoria', 4, 3) returning id into v_p;
  insert into public.servicios_adicionales (nombre, categoria, moneda) values ('[T367] srv', 'otro', 'COP') returning id into v_s;
  insert into public.programa_servicios (programa_id, servicio_id, origen, pct_mk) values (v_p, v_s, 'opcional', 0.2);
  set local role authenticated;
  perform set_config('t367.rol', 'venta', true);
  select count(*) into n from public.programa_servicios where programa_id = v_p;
  if n = 1 then raise notice 'OK    8: el rol venta puede LEER la configuración'; else fallos := fallos + 1; raise notice 'FALLO 8: %', n; end if;
  begin insert into public.programa_servicios (programa_id, servicio_id, origen, pct_mk) values (v_p, v_s, 'opcional', 0.1); ok := false; exception when others then ok := true; end;
  if ok then raise notice 'OK    9: el rol venta NO puede escribir'; else fallos := fallos + 1; raise notice 'FALLO 9'; end if;
  perform set_config('t367.rol', 'agencia', true);
  select count(*) into n from public.programa_servicios where programa_id = v_p;
  if n = 0 then raise notice 'OK    10: un rol externo (agencia) NO lee márgenes'; else fallos := fallos + 1; raise notice 'FALLO 10: %', n; end if;
  perform set_config('t367.rol', 'operaciones', true);
  if to_regprocedure('public.programa_guardar_servicios(bigint,jsonb)') is null then
    update public.programa_servicios set pct_mk = 0.3 where programa_id = v_p;
    get diagnostics n = row_count;
    if n = 1 then raise notice 'OK    11: operaciones sí escribe (con la 367 sola)'; else fallos := fallos + 1; raise notice 'FALLO 11: %', n; end if;
  else  -- con la 368 la escritura directa ya NO se permite (la única vía es programa_guardar_servicios): se comprueba que se niega
    begin update public.programa_servicios set pct_mk = 0.3 where programa_id = v_p; ok := false; exception when insufficient_privilege then ok := true; end;
    if ok then raise notice 'OK    11: con la 368 la escritura directa se niega (solo la función guarda)'; else fallos := fallos + 1; raise notice 'FALLO 11'; end if;
  end if;
  reset role;
  if fallos = 0 then raise notice 'TEST 367 (RLS): TODO OK'; else raise notice 'TEST 367 (RLS): % FALLO(S)', fallos; end if;
end $$;
rollback;
