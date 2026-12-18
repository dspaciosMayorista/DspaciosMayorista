-- FIXTURE SOLO DEL ARNÉS (real_461.sh) — NO es parte de la semilla del dueño y NO se corre en TEST.
-- Programas sintéticos de la ronda 6: «Precio de venta del proveedor» en SALIDAS y en HOTEL + VIGENCIA (estancia incluida y noches adicionales), más sus regresiones de neto.
--   46120 SALIDA  COP  precio de venta doble 1.000.000 / niño 500.000, tarifa − 20 %, 10 % proveedor, 50 % B2B
--   46121 SALIDA  COP  NETO histórico (casilla «tarifa comisionable»): tarifa doble 1.000.000, neto doble 920.000, neto niño 400.000, tarifa − 20 %, 10 % proveedor
--   46122 HOTEL   COP  precio de venta: base doble 1.000.000 / niño 500.000; noches por PERSONA doble 100.000 / niño 50.000; tarifa − 20 %, 10 %, 50 %
--   46123 HOTEL   COP  precio de venta: igual base; noches por HABITACIÓN doble 300.000 (el menor va incluido)
--   46124 HOTEL   COP  NETO (como siempre): base doble 600.000 / niño 300.000; noches por persona doble 100.000 / niño 50.000; markup 20 %
--   46126 CATEGORÍA COP NETO (matriz de siempre, con ruta y categoría) — para EDITAR en el navegador
--   46125 HOTEL   USD  precio de venta: base doble 1.000 / niño 500; noches por persona doble 100 / niño 50; tarifa − 20 %, 10 %, 50 %
-- Ids 46120-46125 (rango [461] de la semilla) y el proveedor sintético 46101 ya creado por ella. Itinerario 1..4 días; vigencia de entrada 2027-03-01..2027-03-31.
begin;
create temp table _e (id bigint, nombre text, moneda text, modo text, matriz text, regla boolean, mk numeric) on commit drop;
insert into _e values
  (46120, '[461] E1 · SALIDA COP precio de venta del proveedor', 'COP', 'salida', 'pvp_proveedor', false, 0.20),
  (46121, '[461] E2 · SALIDA COP neto histórico con tarifa comisionable', 'COP', 'salida', 'neto', true, 0.20),
  (46122, '[461] E3 · HOTEL COP precio de venta, noches por persona', 'COP', 'hotel', 'pvp_proveedor', false, 0.20),
  (46123, '[461] E4 · HOTEL COP precio de venta, noches por habitación', 'COP', 'hotel', 'pvp_proveedor', false, 0.20),
  (46124, '[461] E5 · HOTEL COP neto (como siempre)', 'COP', 'hotel', 'neto', false, 0.20),
  (46125, '[461] E6 · HOTEL USD precio de venta, noches por persona', 'USD', 'hotel', 'pvp_proveedor', false, 0.20),
  (46126, '[461] E7 · CATEGORÍA COP neto (para editar)', 'COP', 'categoria', 'neto', false, 0.20);
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max)
select id, nombre, 'Destino sintético 461', 4, 3, moneda, date '2027-01-01', date '2027-12-31', mk, 0, 0,
       modo, matriz, regla, 'pct', case when matriz = 'pvp_proveedor' or regla then 20 end, case when matriz = 'pvp_proveedor' or regla then 10 end,
       'historica', 0.5, true, false, 46101, 'ninguno', false, 3, 11, 2
  from _e;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select p.id, d.n, 'Día ' || d.n || ' · actividad sintética', 'dia', true, false, false, 'Itinerario sintético 461.'
  from _e p cross join generate_series(1, 4) d(n);

-- SALIDAS
insert into public.programa_salidas (programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, bajo_solicitud, pvp_proveedor_doble, pvp_proveedor_nino)
values (46120, 0, 'Salida marzo 461', date '2027-03-15', date '2027-03-31', 3, false, 1000000, 500000);
insert into public.programa_salidas (programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, bajo_solicitud, tarifa_doble, neto_doble, neto_nino)
values (46121, 0, 'Salida marzo 461', date '2027-03-15', date '2027-03-31', 3, false, 1000000, 920000, 400000);

-- CATEGORÍA (ruta + categoría + precios neto)
insert into public.programa_ciudades (programa_id, orden, nombre, noches) values (46126, 0, 'Cartagena', 3);
insert into public.programa_categorias (id, programa_id, orden, nombre) values (46126, 46126, 1, '[461] Estándar');
insert into public.programa_categoria_hoteles (categoria_id, ciudad, hotel, orden) values (46126, 'Cartagena', 'Hotel Cat 461', 0);
insert into public.programa_precios (categoria_id, acomodacion, neto, bajo_solicitud) values (46126, 'doble', 800000, false), (46126, 'nino', 400000, false);

-- HOTEL + VIGENCIA
insert into public.programa_hoteles (id, programa_id, orden, nombre, zona, tipo_habitacion, max_pax_habitacion, max_menores_habitacion, proveedor_id)
values (46122, 46122, 0, 'Hotel Sintético 461', 'Zona 461', 'Estándar', 4, 2, null), (46123, 46123, 0, 'Hotel Sintético 461', 'Zona 461', 'Estándar', 4, 2, null),
       (46124, 46124, 0, 'Hotel Sintético 461', 'Zona 461', 'Estándar', 4, 2, null), (46125, 46125, 0, 'Hotel Sintético 461', 'Zona 461', 'Estándar', 4, 2, null);
insert into public.programa_hotel_precios (hotel_id, desde, hasta, modalidad_servicios, bajo_solicitud, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino) values
  (46122, date '2027-03-01', date '2027-03-31', 'privado', false, null, null, 1000000, 500000),
  (46123, date '2027-03-01', date '2027-03-31', 'privado', false, null, null, 1000000, 500000),
  (46124, date '2027-03-01', date '2027-03-31', 'privado', false, 600000, 300000, null, null),
  (46125, date '2027-03-01', date '2027-03-31', 'privado', false, null, null, 1000, 500),
  -- segunda vigencia del hotel 46122 (abril): otro precio base y otra tarifa de noche, para cruzar vigencias con noches adicionales
  (46122, date '2027-04-01', date '2027-04-30', 'privado', false, null, null, 1100000, 550000);
insert into public.programa_hotel_noches (hotel_id, desde, hasta, unidad_cobro, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino) values
  (46122, date '2027-03-01', date '2027-03-31', 'persona',    null, null, 100000, 50000),
  (46123, date '2027-03-01', date '2027-03-31', 'habitacion', null, null, 300000, null),
  (46124, date '2027-03-01', date '2027-03-31', 'persona',    100000, 50000, null, null),
  (46125, date '2027-03-01', date '2027-03-31', 'persona',    null, null, 100, 50),
  (46122, date '2027-04-01', date '2027-04-30', 'persona',    null, null, 120000, 60000);
commit;

-- 46127 CATEGORÍA COP precio de venta con MONTO FIJO no comisionable (100.000 por persona): prueba que el NETO del documento NO se reparte en proporción al PVP.
--   2 adultos × 1.000.000 + niño 500.000 = 2.500.000 · base (1.000.000−100.000)×2 + (500.000−100.000) = 2.200.000 · comisión 10 % × 50 % = 110.000 · NETO 2.390.000
--   comisión por clase por su BASE: adultos 90.000 y niño 20.000 (en proporción al PVP serían 88.000 y 22.000).
begin;
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max)
values (46127, '[461] E8 · CATEGORÍA COP precio de venta con monto fijo no comisionable', 'Destino sintético 461', 4, 3, 'COP', date '2027-01-01', date '2027-12-31', 0.20, 0, 0,
        'categoria', 'pvp_proveedor', false, 'impuesto', 100000, 10, 'historica', 0.5, true, false, 46101, 'ninguno', false, 3, 11, 2);
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select 46127, d.n, 'Día ' || d.n || ' · actividad sintética', 'dia', true, false, false, 'Itinerario sintético 461.' from generate_series(1, 4) d(n);
insert into public.programa_categorias (id, programa_id, orden, nombre) values (46127, 46127, 1, '[461] Estándar');
insert into public.programa_precios (categoria_id, acomodacion, neto, pvp_proveedor, bajo_solicitud) values (46127, 'doble', null, 1000000, false), (46127, 'nino', null, 500000, false);
commit;

-- Identidad fiscal SINTÉTICA de la agencia mayorista (solo en la copia desechable): sin razón social, NIT y RNT el documento del cliente no se genera (#49).
update public.agencias set razon_social = coalesce(nullif(btrim(razon_social), ''), 'Agencia Sintética 461 S.A.S.'), nit = coalesce(nullif(btrim(nit), ''), '900461461'), rnt = coalesce(nullif(btrim(rnt), ''), '461461') where tenant = 'mayorista';

-- 46122: sencilla en la estancia (1.300.000) y en la noche por persona de marzo (130.000), para reservas con tarifas de adulto DISTINTAS + niño + noches adicionales.
update public.programa_hotel_precios set pvp_proveedor_sencilla = 1300000 where hotel_id = 46122 and desde = date '2027-03-01';
update public.programa_hotel_noches set pvp_proveedor_sencilla = 130000 where hotel_id = 46122 and desde = date '2027-03-01';
