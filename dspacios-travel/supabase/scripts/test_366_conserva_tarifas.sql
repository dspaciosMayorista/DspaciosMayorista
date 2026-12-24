-- PRUEBA · migración 366 — las dos modalidades CONSERVAN sus tarifas al guardar (categoría 360, salidas 364, hotel + vigencia 365). SOLO base desechable; transacción con ROLLBACK.
-- Sin la 366 (solo 360+364+365) esta prueba FALLA: cada guardado borraba el otro juego de tarifas. Con la 366 pasa.
begin;
create or replace function public.mi_rol() returns public.rol_usuario language sql as $$ select 'superadmin'::public.rol_usuario $$;  -- solo dentro de esta transacción (rol para la función de la categoría)
do $$
declare
  fallos int := 0; v_h bigint; v_s bigint; v_c bigint; r record; hid bigint; n int;
  -- hotel: ambos juegos en estancia y en noche
  hot jsonb := '[{"nombre":"Hotel T366","base":[{"desde":"2027-03-01","hasta":"2027-03-31","modalidad_servicios":"privado","neto_doble":600000,"neto_nino":300000,"pvp_proveedor_doble":1000000,"pvp_proveedor_nino":500000}],"noches":[{"desde":"2027-03-01","hasta":"2027-03-31","unidad_cobro":"persona","neto_doble":100000,"neto_nino":50000,"pvp_proveedor_doble":120000,"pvp_proveedor_nino":60000}]}]';
  function_ok boolean;
begin
  -- ═════════ HOTEL + VIGENCIA ═════════
  insert into public.programas (nombre, moneda, modo_precio, dias, noches) values ('[T366] hotel', 'COP', 'hotel', 4, 3) returning id into v_h;

  -- NETO → precio de venta → NETO (ida): los dos juegos viajan en el payload y NINGUNO se pierde.
  perform public.programa_guardar_hoteles_precio_proveedor(v_h, hot, '{"modoPrecioProveedor":"neto"}'::jsonb);
  perform public.programa_guardar_hoteles_precio_proveedor(v_h, hot, '{"modoPrecioProveedor":"pvp_proveedor","modo":"pct","valor":20,"pctComision":10}'::jsonb);
  select * into r from public.programa_hotel_precios where hotel_id in (select id from public.programa_hoteles where programa_id = v_h);
  select count(*) into n from public.programa_hotel_noches where hotel_id in (select id from public.programa_hoteles where programa_id = v_h)
     and neto_doble = 100000 and neto_nino = 50000 and pvp_proveedor_doble = 120000 and pvp_proveedor_nino = 60000;
  if r.neto_doble = 600000 and r.neto_nino = 300000 and r.pvp_proveedor_doble = 1000000 and r.pvp_proveedor_nino = 500000 and n = 1
     and (select modo_precio_matriz from public.programas where id = v_h) = 'pvp_proveedor'
     then raise notice 'OK    H1: guardar en precio de venta conserva los NETOS de la estancia y de la noche (y guarda los precios de venta)';
  else fallos := fallos + 1; raise notice 'FALLO H1: % / noches=%', to_jsonb(r), n; end if;

  perform public.programa_guardar_hoteles_precio_proveedor(v_h, hot, '{"modoPrecioProveedor":"neto"}'::jsonb);
  select * into r from public.programa_hotel_precios where hotel_id in (select id from public.programa_hoteles where programa_id = v_h);
  select count(*) into n from public.programa_hotel_noches where hotel_id in (select id from public.programa_hoteles where programa_id = v_h)
     and neto_doble = 100000 and pvp_proveedor_doble = 120000 and pvp_proveedor_nino = 60000;
  if r.neto_doble = 600000 and r.pvp_proveedor_doble = 1000000 and r.pvp_proveedor_nino = 500000 and n = 1 and (select modo_precio_matriz from public.programas where id = v_h) = 'neto'
     then raise notice 'OK    H2: volver a NETO conserva los PRECIOS DE VENTA de la estancia y de la noche (NETO → venta → NETO)';
  else fallos := fallos + 1; raise notice 'FALLO H2: %', to_jsonb(r); end if;

  -- precio de venta → NETO → precio de venta (reverso), partiendo de un programa que SOLO tenía precios de venta.
  insert into public.programas (nombre, moneda, modo_precio, dias, noches) values ('[T366] hotel pvp primero', 'COP', 'hotel', 4, 3) returning id into v_h;
  perform public.programa_guardar_hoteles_precio_proveedor(v_h,
    '[{"nombre":"Hotel T366b","base":[{"desde":"2027-03-01","hasta":"2027-03-31","modalidad_servicios":"privado","pvp_proveedor_doble":1000000,"pvp_proveedor_nino":500000}],"noches":[{"desde":"2027-03-01","hasta":"2027-03-31","unidad_cobro":"habitacion","pvp_proveedor_doble":300000}]}]'::jsonb,
    '{"modoPrecioProveedor":"pvp_proveedor","modo":"pct","valor":20,"pctComision":10}'::jsonb);
  perform public.programa_guardar_hoteles_precio_proveedor(v_h, hot::jsonb,  -- el editor agrega los netos y reenvía los precios de venta
    '{"modoPrecioProveedor":"neto"}'::jsonb);
  perform public.programa_guardar_hoteles_precio_proveedor(v_h,
    '[{"nombre":"Hotel T366","base":[{"desde":"2027-03-01","hasta":"2027-03-31","modalidad_servicios":"privado","neto_doble":600000,"pvp_proveedor_doble":1000000,"pvp_proveedor_nino":500000}],"noches":[{"desde":"2027-03-01","hasta":"2027-03-31","unidad_cobro":"habitacion","neto_doble":90000,"pvp_proveedor_doble":300000}]}]'::jsonb,
    '{"modoPrecioProveedor":"pvp_proveedor","modo":"pct","valor":20,"pctComision":10}'::jsonb);
  select count(*) into n from public.programa_hotel_precios p join public.programa_hoteles h on h.id = p.hotel_id where h.programa_id = v_h and p.neto_doble = 600000 and p.pvp_proveedor_doble = 1000000 and p.pvp_proveedor_nino = 500000;
  if n = 1 and (select count(*) from public.programa_hotel_noches x join public.programa_hoteles h on h.id = x.hotel_id where h.programa_id = v_h and x.neto_doble = 90000 and x.pvp_proveedor_doble = 300000 and x.unidad_cobro = 'habitacion') = 1
     then raise notice 'OK    H3: precio de venta → NETO → precio de venta conserva ambos juegos (estancia y noche por habitación)';
  else fallos := fallos + 1; raise notice 'FALLO H3'; end if;

  -- ═════════ SALIDAS ═════════
  insert into public.programas (nombre, moneda, modo_precio, dias, noches) values ('[T366] salida', 'COP', 'salida', 4, 3) returning id into v_s;
  -- NETO histórico con tarifa comisionable (neto, tarifa, impuesto) + precio de venta cargado a la vez.
  perform public.guardar_programa_salidas(v_s, '{"activa":true,"modo":"impuesto","valor":100000,"pctComision":10,"impuestoPorAcomodacion":true}'::jsonb,
    '[{"orden":0,"etiqueta":"S1","fecha_desde":"2027-03-15","fecha_hasta":"2027-03-31","noches":3,"neto_doble":920000,"neto_nino":400000,"tarifa_doble":1000000,"impuesto_doble":100000,"pvp_proveedor_doble":1000000,"pvp_proveedor_nino":500000}]'::jsonb);
  perform public.guardar_programa_salidas(v_s, '{"activa":false,"modo":"pct","valor":20,"pctComision":10,"modoPrecioProveedor":"pvp_proveedor"}'::jsonb,
    '[{"orden":0,"etiqueta":"S1","fecha_desde":"2027-03-15","fecha_hasta":"2027-03-31","noches":3,"neto_doble":920000,"neto_nino":400000,"tarifa_doble":1000000,"impuesto_doble":100000,"pvp_proveedor_doble":1000000,"pvp_proveedor_nino":500000}]'::jsonb);
  select * into r from public.programa_salidas where programa_id = v_s;
  if r.neto_doble = 920000 and r.neto_nino = 400000 and r.tarifa_doble = 1000000 and r.impuesto_doble = 100000 and r.pvp_proveedor_doble = 1000000 and r.pvp_proveedor_nino = 500000
     and (select modo_precio_matriz from public.programas where id = v_s) = 'pvp_proveedor' and (select regla_comisionable from public.programas where id = v_s) = false
     then raise notice 'OK    S1: guardar en precio de venta conserva neto, tarifa e impuesto de la salida (la casilla histórica queda apagada: exclusión mutua)';
  else fallos := fallos + 1; raise notice 'FALLO S1: %', to_jsonb(r); end if;
  perform public.guardar_programa_salidas(v_s, '{"activa":false,"modo":"pct","valor":3,"pctComision":10}'::jsonb,
    '[{"orden":0,"etiqueta":"S1","fecha_desde":"2027-03-15","fecha_hasta":"2027-03-31","noches":3,"neto_doble":920000,"neto_nino":400000,"tarifa_doble":1000000,"impuesto_doble":100000,"pvp_proveedor_doble":1000000,"pvp_proveedor_nino":500000}]'::jsonb);
  select * into r from public.programa_salidas where programa_id = v_s;
  if r.pvp_proveedor_doble = 1000000 and r.pvp_proveedor_nino = 500000 and r.neto_doble = 920000 and r.tarifa_doble = 1000000 and (select modo_precio_matriz from public.programas where id = v_s) = 'neto'
     then raise notice 'OK    S2: volver a NETO conserva los precios de venta de la salida (NETO → venta → NETO)';
  else fallos := fallos + 1; raise notice 'FALLO S2: %', to_jsonb(r); end if;

  -- ═════════ CATEGORÍA ═════════
  insert into public.programas (nombre, moneda, modo_precio, dias, noches) values ('[T366] categoria', 'COP', 'categoria', 4, 3) returning id into v_c;
  perform public.programa_guardar_matriz_atomica(v_c, 'pvp_proveedor', 'pct', 20, 10,
    '[{"nombre":"Est","hoteles":[],"precios":[{"acomodacion":"doble","neto":800000,"pvpProveedor":1000000,"bajoSolicitud":false},{"acomodacion":"nino","neto":400000,"pvpProveedor":500000,"bajoSolicitud":false}]}]'::jsonb);
  select count(*) into n from public.programa_precios p join public.programa_categorias c on c.id = p.categoria_id where c.programa_id = v_c and p.acomodacion = 'doble' and p.neto = 800000 and p.pvp_proveedor = 1000000;
  if n = 1 and (select modo_precio_matriz from public.programas where id = v_c) = 'pvp_proveedor' then raise notice 'OK    C1: guardar en precio de venta conserva el NETO de la categoría';
  else fallos := fallos + 1; raise notice 'FALLO C1'; end if;
  perform public.programa_guardar_matriz_atomica(v_c, 'neto', 'pct', 20, 10,
    '[{"nombre":"Est","hoteles":[],"precios":[{"acomodacion":"doble","neto":800000,"pvpProveedor":1000000,"bajoSolicitud":false},{"acomodacion":"nino","neto":400000,"pvpProveedor":500000,"bajoSolicitud":false}]}]'::jsonb);
  select count(*) into n from public.programa_precios p join public.programa_categorias c on c.id = p.categoria_id where c.programa_id = v_c and p.neto in (800000, 400000) and p.pvp_proveedor in (1000000, 500000);
  if n = 2 and (select modo_precio_matriz from public.programas where id = v_c) = 'neto' then raise notice 'OK    C2: volver a NETO conserva los precios de venta de la categoría';
  else fallos := fallos + 1; raise notice 'FALLO C2 (%)', n; end if;
  -- un valor solo en el juego inactivo también se conserva (fila con solo precio de venta en NETO)
  perform public.programa_guardar_matriz_atomica(v_c, 'neto', 'pct', 20, 10,
    '[{"nombre":"Est","hoteles":[],"precios":[{"acomodacion":"triple","neto":null,"pvpProveedor":900000,"bajoSolicitud":false}]}]'::jsonb);
  if (select count(*) from public.programa_precios p join public.programa_categorias c on c.id = p.categoria_id where c.programa_id = v_c and p.acomodacion = 'triple' and p.neto is null and p.pvp_proveedor = 900000) = 1
     then raise notice 'OK    C3: una celda con solo precio de venta se conserva aunque el programa esté en NETO';
  else fallos := fallos + 1; raise notice 'FALLO C3'; end if;

  -- ═════════ Validaciones que NO cambian ═════════
  begin perform public.programa_guardar_hoteles_precio_proveedor(v_h, hot, '{"modoPrecioProveedor":"pvp_proveedor","modo":"pct","valor":20}'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO V1: aceptó sin %% de comisión';
  exception when others then raise notice 'OK    V1: sin %% de comisión explícito se sigue rechazando'; end;
  begin perform public.guardar_programa_salidas(v_s, '{"activa":false,"modo":"pct","valor":20,"modoPrecioProveedor":"pvp_proveedor"}'::jsonb, '[]'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO V2: salidas aceptó sin %% de comisión';
  exception when others then raise notice 'OK    V2: salidas: sin %% de comisión explícito se sigue rechazando'; end;

  raise notice 'TEST 366: %', case when fallos = 0 then 'TODO OK' else fallos || ' FALLO(S)' end;
end $$;
rollback;
