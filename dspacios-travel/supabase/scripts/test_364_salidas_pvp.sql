-- PRUEBA · migración 364 («Precio de venta del proveedor» en SALIDAS). SOLO base desechable (crea y revierte sus datos: todo dentro de una transacción con ROLLBACK).
-- Uso: psql -d <base con 360 y 364> -f test_364_salidas_pvp.sql → líneas «OK/FALLO» y «TEST 364: TODO OK».
begin;
do $$
declare
  v_id bigint; r record; fallos int := 0; v_msg text;
  procedure_dummy int;
begin
  insert into public.programas (nombre, moneda, modo_precio, dias, noches) values ('[T364] salidas', 'COP', 'salida', 4, 3) returning id into v_id;

  -- 1) CLIENTE ANTERIOR (sin la clave): comportamiento de la 163 — neto y tarifa comisionable se guardan; modo_precio_matriz queda 'neto'.
  perform public.guardar_programa_salidas(v_id,
    '{"activa":true,"modo":"impuesto","valor":100000,"pctComision":10,"modalidadMk":"historica","impuestoPorAcomodacion":false}'::jsonb,
    '[{"orden":0,"etiqueta":"Mar","fecha_desde":"2027-03-15","fecha_hasta":"2027-03-15","noches":3,"columna":"H","neto_doble":910000,"tarifa_doble":1000000,"impuesto_doble":100000}]'::jsonb);
  select * into r from public.programa_salidas where programa_id = v_id;
  if r.neto_doble = 910000 and r.tarifa_doble = 1000000 and r.pvp_proveedor_doble is null and (select modo_precio_matriz from public.programas where id = v_id) = 'neto'
     and (select regla_comisionable from public.programas where id = v_id) then raise notice 'OK    1: sin la clave = comportamiento de siempre (neto, tarifa comisionable activa, modo_precio_matriz=neto)';
  else fallos := fallos + 1; raise notice 'FALLO 1'; end if;

  -- 2) pvp_proveedor: caso del dueño. La casilla histórica queda apagada; neto/tarifa/impuesto se CONSERVAN (366); se guardan los precios de venta.
  perform public.guardar_programa_salidas(v_id,
    '{"activa":true,"modo":"pct","valor":20,"pctComision":10,"modoPrecioProveedor":"pvp_proveedor","impuestoPorAcomodacion":true}'::jsonb,
    '[{"orden":0,"etiqueta":"Mar","fecha_desde":"2027-03-15","fecha_hasta":"2027-03-15","noches":3,"columna":"H","neto_doble":1,"tarifa_doble":2,"impuesto_doble":3,"pvp_proveedor_doble":1000000,"pvp_proveedor_nino":500000}]'::jsonb);
  select * into r from public.programa_salidas where programa_id = v_id;
  if r.pvp_proveedor_doble = 1000000 and r.pvp_proveedor_nino = 500000 and r.neto_doble = 1 and r.tarifa_doble = 2 and r.impuesto_doble = 3
     and (select modo_precio_matriz from public.programas where id = v_id) = 'pvp_proveedor'
     and not (select regla_comisionable from public.programas where id = v_id)
     and not (select regla_comisionable_impuesto_por_acomodacion from public.programas where id = v_id)
     and (select regla_comisionable_pct_comision from public.programas where id = v_id) = 10
     and (select regla_comisionable_valor from public.programas where id = v_id) = 20 then raise notice 'OK    2: pvp_proveedor guarda precios de venta (niño incluido), CONSERVA neto/tarifa/impuesto, apaga la casilla histórica y guarda regla y %%';
  else fallos := fallos + 1; raise notice 'FALLO 2: %', to_jsonb(r); end if;

  -- 3) validaciones de la modalidad nueva
  begin
    perform public.guardar_programa_salidas(v_id, '{"modo":"pct","valor":20,"modoPrecioProveedor":"pvp_proveedor"}'::jsonb, '[{"orden":0,"pvp_proveedor_doble":1000000}]'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO 3a: aceptó SIN %% de comisión';
  exception when others then raise notice 'OK    3a: sin %% de comisión se rechaza (%)', sqlerrm; end;
  begin
    perform public.guardar_programa_salidas(v_id, '{"modo":"ninguno","pctComision":0,"modoPrecioProveedor":"pvp_proveedor"}'::jsonb, '[{"orden":0,"pvp_proveedor_doble":1000000}]'::jsonb);
    if (select regla_comisionable_pct_comision from public.programas where id = v_id) = 0 then raise notice 'OK    3b: 0 %% EXPLÍCITO se acepta y se guarda';
    else fallos := fallos + 1; raise notice 'FALLO 3b'; end if;
  exception when others then fallos := fallos + 1; raise notice 'FALLO 3b: %', sqlerrm; end;
  begin
    perform public.guardar_programa_salidas(v_id, '{"modo":"impuesto","valor":2000000,"pctComision":10,"modoPrecioProveedor":"pvp_proveedor"}'::jsonb, '[{"orden":0,"pvp_proveedor_doble":1000000}]'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO 3c: aceptó un monto no comisionable mayor que el precio';
  exception when others then raise notice 'OK    3c: monto no comisionable > precio de venta se rechaza'; end;
  begin
    perform public.guardar_programa_salidas(v_id, '{"modo":"pct","valor":150,"pctComision":10,"modoPrecioProveedor":"pvp_proveedor"}'::jsonb, '[]'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO 3d: aceptó %% a restar > 100';
  exception when others then raise notice 'OK    3d: %% a restar fuera de rango se rechaza'; end;
  begin
    perform public.guardar_programa_salidas(v_id, '{"modo":"pct","valor":20,"pctComision":10,"modoPrecioProveedor":"pvp_proveedor"}'::jsonb, '[{"orden":0,"pvp_proveedor_doble":-5}]'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO 3e: aceptó un precio negativo';
  exception when others then raise notice 'OK    3e: precio de venta negativo se rechaza'; end;
  begin
    perform public.guardar_programa_salidas(v_id, '{"modoPrecioProveedor":"otra"}'::jsonb, '[]'::jsonb);
    fallos := fallos + 1; raise notice 'FALLO 3f: aceptó una modalidad inválida';
  exception when others then raise notice 'OK    3f: modalidad inválida se rechaza'; end;

  -- 4) volver a 'neto': modo_precio_matriz='neto' y los precios de venta que llegan se CONSERVAN (366)
  perform public.guardar_programa_salidas(v_id,
    '{"activa":false,"modo":"pct","valor":3,"pctComision":10,"modalidadMk":"historica","impuestoPorAcomodacion":false,"modoPrecioProveedor":"neto"}'::jsonb,
    '[{"orden":0,"etiqueta":"Mar","noches":3,"neto_doble":800000,"pvp_proveedor_doble":999}]'::jsonb);
  select * into r from public.programa_salidas where programa_id = v_id;
  if r.neto_doble = 800000 and r.pvp_proveedor_doble = 999 and (select modo_precio_matriz from public.programas where id = v_id) = 'neto' then raise notice 'OK    4: volver a neto restablece el modo y conserva los precios de venta enviados';
  else fallos := fallos + 1; raise notice 'FALLO 4'; end if;

  -- 5) OTROS programas no se tocan: la modalidad es por programa
  if (select count(*) from public.programas where modo_precio_matriz <> 'neto' and id <> v_id) = 0 then raise notice 'OK    5: ningún otro programa cambió de modalidad';
  else fallos := fallos + 1; raise notice 'FALLO 5'; end if;

  raise notice 'TEST 364: %', case when fallos = 0 then 'TODO OK' else fallos || ' FALLO(S)' end;
end $$;
rollback;
