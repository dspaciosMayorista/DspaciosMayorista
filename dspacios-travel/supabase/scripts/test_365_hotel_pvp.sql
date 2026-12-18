-- PRUEBA · migración 365 («Precio de venta del proveedor» en HOTEL + VIGENCIA, estancia incluida y noches adicionales). SOLO base desechable; todo dentro de una transacción con ROLLBACK.
begin;
do $$
declare
  v_id bigint; v_otro bigint; v_hotel bigint; fallos int := 0; r record; n int;
  hot_neto jsonb := '[{"nombre":"Hotel T365","zona":"Z","tipo_habitacion":"Estándar","base":[{"desde":"2027-03-01","hasta":"2027-03-31","modalidad_servicios":"privado","neto_doble":800000,"neto_nino":400000}],"noches":[{"desde":"2027-03-01","hasta":"2027-04-30","unidad_cobro":"persona","neto_doble":100000,"neto_nino":50000}]}]';
  hot_pvp jsonb := '[{"nombre":"Hotel T365","zona":"Z","tipo_habitacion":"Estándar","base":[{"desde":"2027-03-01","hasta":"2027-03-31","modalidad_servicios":"privado","neto_doble":1,"pvp_proveedor_doble":1000000,"pvp_proveedor_nino":500000}],"noches":[{"desde":"2027-03-01","hasta":"2027-04-30","unidad_cobro":"habitacion","neto_doble":2,"pvp_proveedor_doble":300000}]}]';
begin
  insert into public.programas (nombre, moneda, modo_precio, dias, noches) values ('[T365] hotel', 'COP', 'hotel', 4, 3) returning id into v_id;
  insert into public.programas (nombre, moneda, modo_precio, dias, noches) values ('[T365] otro', 'COP', 'hotel', 4, 3) returning id into v_otro;

  -- 1) neto (modalidad de siempre): la función histórica y la envoltura guardan netos y NO precios de venta.
  perform public.guardar_programa_hoteles(v_id, hot_neto);
  select hotel_id into v_hotel from public.programa_hotel_precios where hotel_id in (select id from public.programa_hoteles where programa_id = v_id) limit 1;
  select * into r from public.programa_hotel_precios where hotel_id = v_hotel;
  if r.neto_doble = 800000 and r.neto_nino = 400000 and r.pvp_proveedor_doble is null then raise notice 'OK    1a: guardar_programa_hoteles (histórica) sigue guardando netos';
  else fallos := fallos + 1; raise notice 'FALLO 1a'; end if;
  perform public.programa_guardar_hoteles_precio_proveedor(v_id, hot_neto, '{"modoPrecioProveedor":"neto"}'::jsonb);
  if (select modo_precio_matriz from public.programas where id = v_id) = 'neto' and (select neto_doble from public.programa_hotel_noches where hotel_id in (select id from public.programa_hoteles where programa_id = v_id)) = 100000
     then raise notice 'OK    1b: envoltura en neto = comportamiento de siempre'; else fallos := fallos + 1; raise notice 'FALLO 1b'; end if;

  -- 2) pvp_proveedor: precios de venta en base y noches; neto en null; modalidad y regla del programa guardadas.
  perform public.programa_guardar_hoteles_precio_proveedor(v_id, hot_pvp, '{"modoPrecioProveedor":"pvp_proveedor","modo":"pct","valor":20,"pctComision":10}'::jsonb);
  select * into r from public.programa_hotel_precios where hotel_id in (select id from public.programa_hoteles where programa_id = v_id);
  select count(*) into n from public.programa_hotel_noches where hotel_id in (select id from public.programa_hoteles where programa_id = v_id) and pvp_proveedor_doble = 300000 and neto_doble = 2 and unidad_cobro = 'habitacion';
  if (select regla_comisionable from public.programas where id = v_id) = false and r.pvp_proveedor_doble = 1000000 and r.pvp_proveedor_nino = 500000 and r.neto_doble = 1 and n = 1
     and (select modo_precio_matriz from public.programas where id = v_id) = 'pvp_proveedor'
     and (select regla_comisionable_modo from public.programas where id = v_id) = 'pct' and (select regla_comisionable_valor from public.programas where id = v_id) = 20
     and (select regla_comisionable_pct_comision from public.programas where id = v_id) = 10
     then raise notice 'OK    2: pvp_proveedor guarda base y noches (precio de venta), CONSERVA los netos enviados (366) y guarda modalidad + regla + %% en el programa';
  else fallos := fallos + 1; raise notice 'FALLO 2: % / noches=%', to_jsonb(r), n; end if;

  -- 3) validaciones
  begin perform public.programa_guardar_hoteles_precio_proveedor(v_id, hot_pvp, '{"modoPrecioProveedor":"pvp_proveedor","modo":"pct","valor":20}'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO 3a: aceptó sin %% de comisión';
  exception when others then raise notice 'OK    3a: sin %% de comisión se rechaza'; end;
  begin perform public.programa_guardar_hoteles_precio_proveedor(v_id, hot_pvp, '{"modoPrecioProveedor":"pvp_proveedor","modo":"ninguno","pctComision":0}'::jsonb);
    if (select regla_comisionable_pct_comision from public.programas where id = v_id) = 0 then raise notice 'OK    3b: 0 %% EXPLÍCITO se acepta'; else fallos := fallos + 1; raise notice 'FALLO 3b'; end if;
  exception when others then fallos := fallos + 1; raise notice 'FALLO 3b: %', sqlerrm; end;
  begin perform public.programa_guardar_hoteles_precio_proveedor(v_id, hot_pvp, '{"modoPrecioProveedor":"pvp_proveedor","modo":"impuesto","valor":2000000,"pctComision":10}'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO 3c: aceptó monto no comisionable > precio';
  exception when others then raise notice 'OK    3c: monto no comisionable mayor que el precio base se rechaza'; end;
  begin perform public.programa_guardar_hoteles_precio_proveedor(v_id, hot_pvp, '{"modoPrecioProveedor":"otra"}'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO 3d';
  exception when others then raise notice 'OK    3d: modalidad inválida se rechaza'; end;
  begin perform public.guardar_programa_hoteles(v_id, '[{"nombre":"Hotel T365","noches":[{"desde":"2027-03-01","hasta":"2027-03-31","unidad_cobro":"persona"}]}]'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO 3e: aceptó una noche SIN ningún valor';
  exception when others then raise notice 'OK    3e: una tarifa de noche sin neto ni precio de venta se rechaza'; end;
  begin perform public.guardar_programa_hoteles(v_id, '[{"nombre":"Hotel T365","noches":[{"desde":"2027-03-01","hasta":"2027-03-31","unidad_cobro":"persona","pvp_proveedor_doble":-1}]}]'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO 3f: aceptó un precio negativo';
  exception when others then raise notice 'OK    3f: precio de venta negativo se rechaza'; end;

  -- 4) volver a neto
  perform public.programa_guardar_hoteles_precio_proveedor(v_id, hot_neto, '{"modoPrecioProveedor":"neto"}'::jsonb);
  select * into r from public.programa_hotel_precios where hotel_id in (select id from public.programa_hoteles where programa_id = v_id);
  if r.neto_doble = 800000 and r.pvp_proveedor_doble is null and (select modo_precio_matriz from public.programas where id = v_id) = 'neto' then raise notice 'OK    4: volver a neto restablece la modalidad (los precios de venta solo se conservan si el payload los trae: el editor envía ambos juegos)';
  else fallos := fallos + 1; raise notice 'FALLO 4'; end if;

  -- 5) el otro programa no se tocó
  if (select modo_precio_matriz from public.programas where id = v_otro) = 'neto' and not exists (select 1 from public.programa_hoteles where programa_id = v_otro) then raise notice 'OK    5: otro programa intacto';
  else fallos := fallos + 1; raise notice 'FALLO 5'; end if;

  raise notice 'TEST 365: %', case when fallos = 0 then 'TODO OK' else fallos || ' FALLO(S)' end;
end $$;
rollback;
