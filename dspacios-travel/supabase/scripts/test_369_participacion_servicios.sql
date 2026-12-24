-- PRUEBA · migración 369 — participación del aliado en la ganancia de los servicios adicionales (reglas confirmadas por el dueño). Requiere la semilla 461 y los fixtures del arnés (programa 46120, 46125, aliados 46101/46102).
-- Transacción con ROLLBACK. Los importes esperados se calcularon a mano:
--   EJEMPLO DEL DUEÑO: costo del servicio 100.000, margen del programa 20 % → venta 125.000 → ganancia 25.000 → aliado 12.500 (agencia 12.500).
--   Programa 46120: base comisionable 2.000.000 × 10 % × 0,5 = 100.000 (comisión del programa) → total 112.500. PVP base 2.500.000 + 125.000 = 2.625.000.
--   NETO: 2.625.000 − 112.500 = 2.512.500 · PVP: se cobra 2.625.000 y los 112.500 quedan pendientes.
begin;
do $$
declare
  fallos int := 0; r jsonb; v record; a record; n0 int; n1 int; ok boolean; num text;
  actor uuid := '46100000-0000-4000-8000-000000000001';
  venta jsonb := jsonb_build_object('contrato_uid', gen_random_uuid()::text, 'cliente', 'Cliente T369', 'cliente_documento', '1', 'cliente_tipo_documento', 'CC', 'destino', 'Destino T369',
     'fecha_salida', '2027-03-15', 'fecha_regreso', '2027-03-18', 'pax', '3', 'hotel', 'H', 'canal', 'B2B', 'tipo_asesor', 'agencia', 'agencia_nombre', '[461] Agencia Aurora',
     'asesor_firma_nombre', 'Asesora', 'plan_nombre', 'Plan');
begin
  -- 1) EJEMPLO DEL DUEÑO en NETO
  select count(*) into n0 from public.ventas;
  r := public.programa_crear_venta_b2b_atomica('mayorista', actor, 46120, 46101, 2000000, 'COP', 'COP', 112500, 'neta', 2625000, venta, 25000, 0.5);
  select * into v from public.ventas where numero_contrato = r->>'numero';
  select * into a from public.aliados_b2b where numero_contrato = r->>'numero';
  if (r->>'ok')::boolean and (r->>'importe')::numeric = 112500 and (r->>'importe_programa')::numeric = 100000 and (r->>'importe_servicios')::numeric = 12500
     and v.precio_venta = 2512500 and v.comision_b2b = 112500 and v.comision_estado = 'descontada'
     and a.comision_valor = 112500 and a.comision_programa = 100000 and a.base_servicios = 25000 and a.pct_participacion_servicios = 0.5 and a.comision_servicios = 12500
     and a.base_comision = 2000000 and a.estado = 'pagada' and a.descontada_en_precio
  then raise notice 'OK    1: ejemplo del dueño en NETO — comisión 100.000 (base 2.000.000) + 12.500 (ganancia 25.000) = 112.500; el comprador paga 2.625.000 − 112.500 = 2.512.500';
  else fallos := fallos + 1; raise notice 'FALLO 1: % / % / %', r, to_jsonb(v), to_jsonb(a); end if;

  -- 2) Lo confirmado es SOLO la comisión base (100.000): la participación en los servicios cambia el total → no numera ni crea nada
  select count(*) into n0 from public.ventas;
  r := public.programa_crear_venta_b2b_atomica('mayorista', actor, 46120, 46101, 2000000, 'COP', 'COP', 100000, 'neta', 2625000, venta || jsonb_build_object('contrato_uid', gen_random_uuid()::text), 25000, 0.5);
  select count(*) into n1 from public.ventas;
  if not (r->>'ok')::boolean and (r->>'importe')::numeric = 112500 and n0 = n1 then raise notice 'OK    2: si lo confirmado no incluye la participación en los servicios (100.000 ≠ 112.500) NO se crea nada y se devuelve el total vigente';
  else fallos := fallos + 1; raise notice 'FALLO 2: % %/%', r, n0, n1; end if;

  -- 3) PVP: se cobra el total y la comisión queda pendiente
  r := public.programa_crear_venta_b2b_atomica('mayorista', actor, 46120, 46102, 2000000, 'COP', 'COP', 112500, 'comisionable', 2625000, venta || jsonb_build_object('contrato_uid', gen_random_uuid()::text, 'tipo_asesor', 'freelance', 'agencia_nombre', null, 'freelance_nombre', '[461] Freelance Brisa'), 25000, 0.5);
  select * into v from public.ventas where numero_contrato = r->>'numero'; select * into a from public.aliados_b2b where numero_contrato = r->>'numero';
  if (r->>'ok')::boolean and v.precio_venta = 2625000 and v.comision_b2b = 112500 and v.comision_estado = 'pendiente' and a.estado = 'pendiente' and not a.descontada_en_precio and a.comision_servicios = 12500 and a.comision_programa = 100000
  then raise notice 'OK    3: PVP — se cobra 2.625.000 y 112.500 quedan pendientes (100.000 + 12.500)'; else fallos := fallos + 1; raise notice 'FALLO 3: % %', to_jsonb(v), to_jsonb(a); end if;

  -- 4) Sin servicios (ganancia 0) el resultado es EXACTAMENTE el de siempre
  r := public.programa_crear_venta_b2b_atomica('mayorista', actor, 46120, 46101, 2000000, 'COP', 'COP', 100000, 'neta', 2500000, venta || jsonb_build_object('contrato_uid', gen_random_uuid()::text), 0, 0.5);
  select * into v from public.ventas where numero_contrato = r->>'numero'; select * into a from public.aliados_b2b where numero_contrato = r->>'numero';
  if (r->>'ok')::boolean and v.precio_venta = 2400000 and v.comision_b2b = 100000 and a.comision_valor = 100000 and a.comision_servicios = 0 and a.base_servicios = 0 and a.comision_programa = 100000
  then raise notice 'OK    4: sin servicios: comisión 100.000 y NETO 2.400.000, como siempre (componente de servicios en 0)'; else fallos := fallos + 1; raise notice 'FALLO 4: %', to_jsonb(v); end if;

  -- 5) La función de 11 parámetros (código anterior) sigue funcionando igual
  r := public.programa_crear_venta_b2b_atomica('mayorista', actor, 46120, 46101, 2000000, 'COP', 'COP', 100000, 'neta', 2500000, venta || jsonb_build_object('contrato_uid', gen_random_uuid()::text));
  select * into a from public.aliados_b2b where numero_contrato = r->>'numero';
  if (r->>'ok')::boolean and a.comision_valor = 100000 and a.comision_programa is null and a.comision_servicios is null then raise notice 'OK    5: la función de la 361 (11 parámetros) sigue igual y no escribe componentes';
  else fallos := fallos + 1; raise notice 'FALLO 5: %', r; end if;

  -- 6) Datos inválidos: no escriben nada
  select count(*) into n0 from public.ventas;
  begin perform public.programa_crear_venta_b2b_atomica('mayorista', actor, 46120, 46101, 2000000, 'COP', 'COP', 112500, 'neta', 2625000, venta || jsonb_build_object('contrato_uid', gen_random_uuid()::text), -1, 0.5); ok := false; exception when others then ok := true; end;
  begin perform public.programa_crear_venta_b2b_atomica('mayorista', actor, 46120, 46101, 2000000, 'COP', 'COP', 112500, 'neta', 2625000, venta || jsonb_build_object('contrato_uid', gen_random_uuid()::text), 25000, 1.5); ok := ok and true; exception when others then ok := ok and true; end;
  select count(*) into n1 from public.ventas;
  if ok and n0 = n1 then raise notice 'OK    6: ganancia negativa o participación fuera de 0–1: se rechaza y no se escribe nada'; else fallos := fallos + 1; raise notice 'FALLO 6'; end if;

  -- 7) USD: la participación se redondea al centavo. Programa 46125 (USD): base 2.000, comisión 100; servicio venta 75, ganancia 15 → 7,50; total 107,50; NETO 2.575 − 107,50 = 2.467,50
  r := public.programa_crear_venta_b2b_atomica('mayorista', actor, 46125, 46101, 2000, 'USD', 'USD', 107.50, 'neta', 2575, venta || jsonb_build_object('contrato_uid', gen_random_uuid()::text), 15, 0.5);
  select * into v from public.ventas where numero_contrato = r->>'numero'; select * into a from public.aliados_b2b where numero_contrato = r->>'numero';
  if (r->>'ok')::boolean and v.precio_venta = 2467.50 and v.comision_b2b = 107.50 and a.comision_servicios = 7.50 and a.comision_programa = 100 then raise notice 'OK    7: USD — 100 + 7,50 = 107,50; el comprador paga 2.575 − 107,50 = 2.467,50';
  else fallos := fallos + 1; raise notice 'FALLO 7: % %', r, to_jsonb(a); end if;

  -- 8) La base de datos exige que los componentes SUMEN el total
  begin update public.aliados_b2b set comision_servicios = 1 where numero_contrato = (select numero_contrato from public.aliados_b2b order by id desc limit 1); ok := false; exception when check_violation then ok := true; end;
  if ok then raise notice 'OK    8: los componentes que no suman el total guardado se rechazan (CHECK)'; else fallos := fallos + 1; raise notice 'FALLO 8'; end if;

  if fallos = 0 then raise notice 'TEST 369: TODO OK'; else raise notice 'TEST 369: % FALLO(S)', fallos; end if;
end $$;
rollback;
