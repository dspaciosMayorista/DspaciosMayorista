-- FIXTURE SOLO DEL ARNÉS (real_461.sh, modo «pvpasist») — NO es parte de la semilla del dueño y NO se corre en TEST. Requiere real_461_estructuras.sql y la migración 367.
-- «Precio de venta del proveedor» con FEE BANCARIO sobre el precio del proveedor y ASISTENCIA POR DÍA (General). Proveedor de asistencia: 46104 «[461] ASSISTI».
--   46160 SALIDA  USD  precio del proveedor 200 (niño 100) · fee 5 % · MK 20 % · SIN asistencia      → base sola
--   46162 SALIDA  USD  precio del proveedor 200 (niño 100) · fee 3 % · MK 20 % · asistencia USD 2/día → base + asistencia (3 días de la salida)
--   46161 HOTEL   USD  base doble 200 / niño 100; noches por PERSONA doble 40 / niño 20 · fee 3 % · MK 20 % · asistencia USD 2/día · 3 días (2 noches incluidas)
--   46163 HOTEL   COP  base doble 1.000.000 / niño 500.000; noches por HABITACIÓN doble 300.000 · fee 3 % · MK 20 % · asistencia COP 10.000/día · 3 días
--   En todos: regla «tarifa − 20 %», comisión del proveedor 10 %, participación B2B 50 % (como el resto de la semilla 461).
begin;
insert into public.proveedores (id, nombre, tipo, aplica_retencion, pct_retencion) values (46104, '[461] ASSISTI', 'asistencia', false, 0);

create temp table _p (id int, nombre text, moneda text, modo text, fee numeric, asis numeric, dias int, noches int) on commit drop;
insert into _p values
  (46160, '[461] P1 · SALIDA USD precio 200 · fee 5 %', 'USD', 'salida', 0.05, 0, 4, 3),
  (46162, '[461] P2 · SALIDA USD precio 200 · fee 3 % + asistencia USD 2/día', 'USD', 'salida', 0.03, 2, 4, 3),
  (46161, '[461] P3 · HOTEL USD noches por persona · fee 3 % + asistencia USD 2/día', 'USD', 'hotel', 0.03, 2, 3, 2),
  (46163, '[461] P4 · HOTEL COP noches por habitación · fee 3 % + asistencia COP 10.000/día', 'COP', 'hotel', 0.03, 10000, 3, 2);
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, proveedor_asistencia_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max)
select id, nombre, 'Destino sintético 461', dias, noches, moneda, date '2027-01-01', date '2027-12-31', 0.20, fee, asis,
       modo, 'pvp_proveedor', false, 'pct', 20, 10, 'historica', 0.5, true, false, 46101, 46104, 'ninguno', false, 3, 11, 2
  from _p;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select p.id, d.n, 'Día ' || d.n || ' · actividad sintética', 'dia', true, false, false, 'Itinerario sintético 461.'
  from _p p cross join generate_series(1, 4) d(n) where d.n <= p.dias;

insert into public.programa_salidas (programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, bajo_solicitud, pvp_proveedor_doble, pvp_proveedor_nino) values
  (46160, 0, 'Salida marzo 461', date '2027-03-15', date '2027-03-31', 3, false, 200, 100),
  (46162, 0, 'Salida marzo 461', date '2027-03-15', date '2027-03-31', 3, false, 200, 100);

insert into public.programa_hoteles (id, programa_id, orden, nombre, zona, tipo_habitacion, max_pax_habitacion, max_menores_habitacion, proveedor_id) values
  (46161, 46161, 0, 'Hotel Sintético 461', 'Zona 461', 'Estándar', 4, 2, null), (46163, 46163, 0, 'Hotel Sintético 461', 'Zona 461', 'Estándar', 4, 2, null);
insert into public.programa_hotel_precios (hotel_id, desde, hasta, modalidad_servicios, bajo_solicitud, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino) values
  (46161, date '2027-03-01', date '2027-03-31', 'privado', false, null, null, 200, 100),
  (46163, date '2027-03-01', date '2027-03-31', 'privado', false, null, null, 1000000, 500000);
insert into public.programa_hotel_noches (hotel_id, desde, hasta, unidad_cobro, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino) values
  (46161, date '2027-03-01', date '2027-03-31', 'persona',    null, null, 40, 20),
  (46163, date '2027-03-01', date '2027-03-31', 'habitacion', null, null, 300000, null);
commit;

-- 46164 «P8» CATEGORÍA COP · precio de venta del proveedor 1.000.000 (niño 500.000; conserva además sus NETOS de siempre 800.000 / 400.000, como un programa que cambió de modalidad) ·
--        General: asistencia COP 1.000/día, 4 días, MK 20 %, fee 3 %, proveedor de asistencia ASSISTI · regla «tarifa − 20 %», comisión 10 %, participación 50 %.
begin;
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, proveedor_asistencia_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max)
values (46164, '[461] P8 · CATEGORÍA COP precio 1.000.000 · fee 3 % + asistencia COP 1.000/día', 'Destino sintético 461', 4, 3, 'COP', date '2027-01-01', date '2027-12-31', 0.20, 0.03, 1000,
        'categoria', 'pvp_proveedor', false, 'pct', 20, 10, 'historica', 0.5, true, false, 46101, 46104, 'ninguno', false, 3, 11, 2);
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select 46164, d.n, 'Día ' || d.n || ' · actividad sintética', 'dia', true, false, false, 'Itinerario sintético 461.' from generate_series(1, 4) d(n);
insert into public.programa_ciudades (programa_id, orden, nombre, noches) values (46164, 0, 'Cartagena', 3);
insert into public.programa_categorias (id, programa_id, orden, nombre) values (46164, 46164, 1, '[461] Estándar');
insert into public.programa_categoria_hoteles (categoria_id, ciudad, hotel, orden) values (46164, 'Cartagena', 'Hotel Cat 461', 0);
insert into public.programa_precios (categoria_id, acomodacion, neto, pvp_proveedor, bajo_solicitud) values (46164, 'doble', 800000, 1000000, false), (46164, 'nino', 400000, 500000, false);
commit;
