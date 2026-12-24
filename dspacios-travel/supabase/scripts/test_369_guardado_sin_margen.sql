-- PRUEBA · migración 369 — el guardado de servicios ya NO usa margen por servicio y CONSERVA el margen provisional de la 367/368 (sin pérdida de datos); sigue siendo atómico y validado. SOLO base desechable; ROLLBACK.
begin;
create or replace function public.mi_rol() returns public.rol_usuario language sql as $f$ select nullif(current_setting('t369.rol', true), '')::public.rol_usuario $f$;
create or replace function public.t369_hash() returns text language sql as $f$ select md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.id), '')) from public.programa_servicios t $f$;
do $$
declare
  fallos int := 0; v_p bigint; v_a bigint; v_t bigint; v_a2 bigint; v_in bigint; v_usd bigint; v_tr bigint; v_sm bigint; v_sp bigint; h0 text; ok boolean; id_antes bigint; fila jsonb;
begin
  perform set_config('t369.rol', 'operaciones', true);
  insert into public.programas (nombre, moneda, modo_precio, modo_precio_matriz, dias, noches, pct_mk) values ('[T369] P', 'COP', 'categoria', 'pvp_proveedor', 4, 3, 0.2) returning id into v_p;
  insert into public.proveedores (nombre, tipo) values ('[T369] prov', 'receptivo') returning id into v_sp;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T369] asistencia', 'asistencia', 'COP', v_sp, true) returning id into v_a;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T369] tour', 'tour_traslado', 'COP', v_sp, true) returning id into v_t;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T369] asistencia 2', 'asistencia', 'COP', v_sp, true) returning id into v_a2;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T369] incluida', 'asistencia', 'COP', v_sp, true) returning id into v_in;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T369] usd', 'otro', 'USD', v_sp, true) returning id into v_usd;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T369] sin proveedor', 'otro', 'COP', null, true) returning id into v_sm;
  insert into public.servicios_adicionales (nombre, categoria, moneda, proveedor_id, activo) values ('[T369] traslado', 'tour_traslado', 'COP', v_sp, true) returning id into v_tr;
  update public.servicios_adicionales set tipo_receptivo = 'traslado' where id = v_tr;

  -- Datos PROVISIONALES de la 367/368 (margen por servicio) ya guardados: se conservan.
  insert into public.programa_servicios (programa_id, servicio_id, origen, modo, pct_mk, orden) values (v_p, v_a, 'opcional', 'persona', 0.2, 0), (v_p, v_t, 'opcional', 'persona', 0.35, 1);

  -- 1) Se guarda SIN margen; origen y modo cambian; el margen provisional y los ids quedan INTACTOS
  select id into id_antes from public.programa_servicios where programa_id = v_p and servicio_id = v_t;
  perform public.programa_guardar_servicios(v_p, jsonb_build_array(jsonb_build_object('servicio_id', v_a, 'origen', 'obligatorio', 'modo', 'persona'), jsonb_build_object('servicio_id', v_t, 'origen', 'opcional', 'modo', 'grupo')));
  if (select pct_mk from public.programa_servicios where programa_id = v_p and servicio_id = v_a) = 0.2 and (select pct_mk from public.programa_servicios where programa_id = v_p and servicio_id = v_t) = 0.35
     and (select origen from public.programa_servicios where programa_id = v_p and servicio_id = v_a) = 'obligatorio' and (select modo from public.programa_servicios where programa_id = v_p and servicio_id = v_t) = 'grupo'
     and (select id from public.programa_servicios where programa_id = v_p and servicio_id = v_t) = id_antes
  then raise notice 'OK    1: se guarda sin margen por servicio; origen y modo cambian y el margen PROVISIONAL anterior (0,2 y 0,35) y los ids se CONSERVAN';
  else fallos := fallos + 1; raise notice 'FALLO 1'; end if;

  -- 2) Configuración válida sin margen; el servicio nuevo nace con pct_mk NULL (no se inventa un dato provisional)
  perform public.programa_guardar_servicios(v_p, jsonb_build_array(jsonb_build_object('servicio_id', v_t, 'origen', 'opcional'), jsonb_build_object('servicio_id', v_in, 'origen', 'incluido_en_precio_base')));
  if (select count(*) from public.programa_servicios where programa_id = v_p) = 2 and (select pct_mk from public.programa_servicios where programa_id = v_p and servicio_id = v_in) is null
     and (select pct_mk from public.programa_servicios where programa_id = v_p and servicio_id = v_t) = 0.35
  then raise notice 'OK    2: configuración válida sin margen (opcional + asistencia incluida); el servicio nuevo nace con pct_mk NULL y el provisional del tour sigue en 0,35';
  else fallos := fallos + 1; raise notice 'FALLO 2'; end if;
  h0 := public.t369_hash();

  -- 3) Las demás reglas siguen: cada rechazo deja la configuración IDÉNTICA
  foreach fila in array array[
    jsonb_build_array(jsonb_build_object('servicio_id', v_sm, 'origen', 'opcional')),                                                                                  -- sin proveedor
    jsonb_build_array(jsonb_build_object('servicio_id', v_usd, 'origen', 'opcional')),                                                                                 -- otra moneda
    jsonb_build_array(jsonb_build_object('servicio_id', v_tr, 'origen', 'opcional')),                                                                                  -- traslado por alcance
    jsonb_build_array(jsonb_build_object('servicio_id', v_in, 'origen', 'incluido_en_precio_base'), jsonb_build_object('servicio_id', v_a, 'origen', 'opcional')),      -- asistencia ya incluida + otra
    jsonb_build_array(jsonb_build_object('servicio_id', v_a, 'origen', 'opcional'), jsonb_build_object('servicio_id', v_a2, 'origen', 'opcional')),                    -- dos asistencias
    jsonb_build_array(jsonb_build_object('servicio_id', v_t, 'origen', 'opcional'), jsonb_build_object('servicio_id', v_t, 'origen', 'opcional')),                      -- repetido
    jsonb_build_array(jsonb_build_object('servicio_id', v_t, 'origen', 'gratis'))                                                                                      -- origen inválido
  ] loop
    begin perform public.programa_guardar_servicios(v_p, fila); ok := false; exception when others then ok := true; end;
    if not ok or public.t369_hash() <> h0 then fallos := fallos + 1; raise notice 'FALLO 3: % → no se rechazó o cambió la configuración', fila; end if;
  end loop;
  raise notice 'OK    3: 7 configuraciones inválidas (sin proveedor, otra moneda, traslado, asistencia incluida + otra, dos asistencias, repetido, origen) se rechazan y la configuración queda IDÉNTICA';

  -- 4) FALLA INYECTADA entre la escritura y el borrado con la función nueva: configuración IDÉNTICA byte a byte (incluidos los márgenes provisionales)
  create function public.t369_falla() returns trigger language plpgsql as $f$ begin raise exception 'FALLO INYECTADO 369: borrado' using errcode = 'P0001'; end $f$;
  create trigger t369_falla before delete on public.programa_servicios for each row execute function public.t369_falla();
  begin perform public.programa_guardar_servicios(v_p, jsonb_build_array(jsonb_build_object('servicio_id', v_a, 'origen', 'obligatorio'))); ok := false; exception when others then ok := sqlerrm like '%FALLO INYECTADO 369%'; end;
  if ok and public.t369_hash() = h0 then raise notice 'OK    4: falla INYECTADA entre la escritura y el borrado → configuración IDÉNTICA byte a byte (hash %)', h0; else fallos := fallos + 1; raise notice 'FALLO 4'; end if;
  drop trigger t369_falla on public.programa_servicios;

  -- 5) Autorización
  perform set_config('t369.rol', 'venta', true);
  begin perform public.programa_guardar_servicios(v_p, '[]'::jsonb); ok := false; exception when insufficient_privilege then ok := true; end;
  if ok and public.t369_hash() = h0 then raise notice 'OK    5: el rol venta NO puede guardar'; else fallos := fallos + 1; raise notice 'FALLO 5'; end if;

  if fallos = 0 then raise notice 'TEST 369 (guardado): TODO OK'; else raise notice 'TEST 369 (guardado): % FALLO(S)', fallos; end if;
end $$;
rollback;
