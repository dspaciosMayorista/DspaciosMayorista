-- FIXTURE SOLO DEL ARNÉS (real_461.sh, modos «publica», «avisos» y los casos «O» de «pvpasist») — NO es parte de la semilla del dueño y NO se corre en TEST. Requiere real_461_pvp_asistencia.sql (proveedor de asistencia 46104).
-- Ronda 16: los ejemplos del dueño con importes limpios (MK 20 %, fee 0, asistencia 1.000 COP / 2 USD por persona y día, 4 días) para comprobar la tarifa PÚBLICA completa en las tres estructuras:
--   46170 CATEGORÍA COP  · precio del proveedor doble 1.000.000 / niño 500.000 · asistencia 4.000 → 5.000 por persona → doble 1.005.000, niño 505.000
--   46171 SALIDA    COP  · salida de 3 noches (la asistencia usa las noches de la salida: 3.000 → 3.750 → 4.000) → doble 1.004.000, niño 504.000
--   46172 HOTEL     COP  · estancia de 3 noches incluidas, base doble 1.000.000 / niño 500.000, noche adicional por PERSONA 100.000 / 50.000 → doble 1.005.000, niño 505.000 (cada noche adicional suma un día de asistencia)
--   46173 CATEGORÍA USD  · precio del proveedor doble 200 / niño 100 · asistencia USD 2 → 8 → 10 por persona → doble 210, niño 110
-- En todos: regla «tarifa − 20 %», comisión del proveedor 10 %, participación B2B 50 %, proveedor del programa 46101, proveedor de asistencia 46104.
begin;
create temp table _p (id int, nombre text, moneda text, modo text, asis numeric, dias int, noches int) on commit drop;
insert into _p values
  (46170, '[461] O1 · CATEGORÍA COP precio 1.000.000 · asistencia 1.000/día', 'COP', 'categoria', 1000, 4, 3),
  (46171, '[461] O2 · SALIDA COP precio 1.000.000 · asistencia 1.000/día', 'COP', 'salida', 1000, 4, 3),
  (46172, '[461] O3 · HOTEL COP precio 1.000.000 · asistencia 1.000/día', 'COP', 'hotel', 1000, 4, 3),
  (46173, '[461] O4 · CATEGORÍA USD precio 200 · asistencia USD 2/día', 'USD', 'categoria', 2, 4, 3);
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, proveedor_asistencia_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max)
select id, nombre, 'Destino sintético 461', dias, noches, moneda, date '2027-01-01', date '2027-12-31', 0.20, 0, asis,
       modo, 'pvp_proveedor', false, 'pct', 20, 10, 'historica', 0.5, true, false, 46101, 46104, 'ninguno', false, 3, 11, 2
  from _p;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select p.id, d.n, 'Día ' || d.n || ' · actividad sintética', 'dia', true, false, false, 'Itinerario sintético 461.'
  from _p p cross join generate_series(1, 4) d(n) where d.n <= p.dias;

-- 46170 / 46173 · CATEGORÍA
insert into public.programa_ciudades (programa_id, orden, nombre, noches) values (46170, 0, 'Cartagena', 3), (46173, 0, 'Cartagena', 3);
insert into public.programa_categorias (id, programa_id, orden, nombre) values (46170, 46170, 1, '[461] Estándar'), (46173, 46173, 1, '[461] Estándar');
insert into public.programa_categoria_hoteles (categoria_id, ciudad, hotel, orden) values (46170, 'Cartagena', 'Hotel Cat 461', 0), (46173, 'Cartagena', 'Hotel Cat 461', 0);
insert into public.programa_precios (categoria_id, acomodacion, neto, pvp_proveedor, bajo_solicitud) values
  (46170, 'doble', 800000, 1000000, false), (46170, 'nino', 400000, 500000, false),
  (46173, 'doble', 160, 200, false), (46173, 'nino', 80, 100, false);

-- 46171 · SALIDA (noches de la salida = 3)
insert into public.programa_salidas (programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, bajo_solicitud, pvp_proveedor_doble, pvp_proveedor_nino) values
  (46171, 0, 'Salida marzo 461', date '2027-03-15', date '2027-03-31', 3, false, 1000000, 500000);

-- 46172 · HOTEL + VIGENCIA
insert into public.programa_hoteles (id, programa_id, orden, nombre, zona, tipo_habitacion, max_pax_habitacion, max_menores_habitacion, proveedor_id) values
  (46172, 46172, 0, 'Hotel Sintético 461 O3', 'Zona 461', 'Estándar', 4, 2, null);
insert into public.programa_hotel_precios (hotel_id, desde, hasta, modalidad_servicios, bajo_solicitud, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino) values
  (46172, date '2027-03-01', date '2027-03-31', 'privado', false, null, null, 1000000, 500000);
insert into public.programa_hotel_noches (hotel_id, desde, hasta, unidad_cobro, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino) values
  (46172, date '2027-03-01', date '2027-04-30', 'persona', null, null, 100000, 50000);
commit;

-- RONDA 16b · asistencia ADICIONAL OBLIGATORIA vs INCLUIDA en el precio base (la tarifa pública debe sumar lo que la reserva cobra) y catálogo incompleto (falla cerrado).
--   46174 SALIDA COP (3 noches) · servicio 46131 «[461] Asistencia médica» OBLIGATORIO (por día: 10.000 × 4 = 40.000 por persona → /0,8 = 50.000): la reserva NO suma la asistencia por día → doble 1.050.000 · 2 adultos 2.100.000
--   46175 SALIDA COP · servicio 46134 «[461] Asistencia incluida» INCLUIDO en el precio base: no se suma nada → doble 1.000.000 · 2 adultos 2.000.000
--   46176 SALIDA COP · servicio 46178 obligatorio, cuya fila de catálogo el arnés borra para simular una lectura incompleta
begin;
create temp table _q (id int, nombre text) on commit drop;
insert into _q values (46174, '[461] R1 · SALIDA COP asistencia OBLIGATORIA'), (46175, '[461] R2 · SALIDA COP asistencia INCLUIDA'), (46176, '[461] R3 · SALIDA COP catálogo incompleto');
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, proveedor_asistencia_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max)
select id, nombre, 'Destino sintético 461', 4, 3, 'COP', date '2027-01-01', date '2027-12-31', 0.20, 0, 1000,
       'salida', 'pvp_proveedor', false, 'pct', 20, 10, 'historica', 0.5, true, false, 46101, 46104, 'ninguno', false, 3, 11, 2
  from _q;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select p.id, d.n, 'Día ' || d.n || ' · actividad sintética', 'dia', true, false, false, 'Itinerario sintético 461.' from _q p cross join generate_series(1, 4) d(n);
insert into public.programa_salidas (programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, bajo_solicitud, pvp_proveedor_doble, pvp_proveedor_nino)
select id, 0, 'Salida marzo 461', date '2027-03-15', date '2027-03-31', 3, false, 1000000, 500000 from _q;
insert into public.servicios_adicionales (id, nombre, proveedor_id, categoria, liquidacion, moneda, tipo_tarifa, precio_persona, precio_infante, activo) values
  (46178, '[461] Asistencia catálogo incompleto', 46102, 'asistencia', 'dia', 'COP', 'persona', 10000, null, true);
insert into public.servicio_temporadas (servicio_id, nombre, fecha_inicio, fecha_fin, prioridad, precio_persona, precio_infante) values (46178, 'Vig 2027', date '2027-01-01', date '2027-12-31', 1, 10000, null);
insert into public.programa_servicios (programa_id, servicio_id, origen, modo, pct_mk, orden) values
  (46174, 46131, 'obligatorio', 'persona', null, 0), (46175, 46134, 'incluido_en_precio_base', 'persona', null, 0), (46176, 46178, 'obligatorio', 'persona', null, 0);
commit;

-- RONDA 18 · R18-1 · servicios OBLIGATORIOS que no son asistencia dentro de la tarifa PÚBLICA, en las TRES estructuras (MK 20 %, fee 0, asistencia por día 1.000, base doble 1.000.000 / niño 500.000):
--   tour obligatorio 46132 «[461] Tour a las islas»: 80.000 / 0,8 = 100.000 por persona · asistencia obligatoria 46131: 10.000 × 4 días = 40.000 → 50.000 por persona · «Transporte privado» 46133: por GRUPO (1-2 pax 200.000, 3-4 pax 300.000) → sin importe por persona
--   X0 tour SOLO (la asistencia por día sigue sumando): salida 3 noches 1.000.000 + 4.000 + 100.000 = 1.104.000 · categoría / hotel de 4 días 1.000.000 + 5.000 + 100.000 = 1.105.000
--   X1 tour + asistencia obligatoria (sin asistencia por día): 1.000.000 + 50.000 + 100.000 = 1.150.000
--   X2 servicio obligatorio por grupo: SIN importe público («Consultar»)
--   46180/81/82 SALIDA · 46183/84/85 CATEGORÍA · 46186/87/88 HOTEL + VIGENCIA
begin;
create temp table _r (id int, nombre text, modo text, dias int, noches int) on commit drop;
insert into _r values
  (46180, '[461] X0S · SALIDA COP tour obligatorio solo', 'salida', 4, 3), (46181, '[461] X1S · SALIDA COP tour + asistencia obligatorios', 'salida', 4, 3), (46182, '[461] X2S · SALIDA COP servicio obligatorio por grupo', 'salida', 4, 3),
  (46183, '[461] X0C · CATEGORÍA COP tour obligatorio solo', 'categoria', 4, 3), (46184, '[461] X1C · CATEGORÍA COP tour + asistencia obligatorios', 'categoria', 4, 3), (46185, '[461] X2C · CATEGORÍA COP servicio obligatorio por grupo', 'categoria', 4, 3),
  (46186, '[461] X0H · HOTEL COP tour obligatorio solo', 'hotel', 4, 3), (46187, '[461] X1H · HOTEL COP tour + asistencia obligatorios', 'hotel', 4, 3), (46188, '[461] X2H · HOTEL COP servicio obligatorio por grupo', 'hotel', 4, 3);
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, proveedor_asistencia_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max)
select id, nombre, 'Destino sintético 461', dias, noches, 'COP', date '2027-01-01', date '2027-12-31', 0.20, 0, 1000,
       modo, 'pvp_proveedor', false, 'pct', 20, 10, 'historica', 0.5, true, false, 46101, 46104, 'ninguno', false, 3, 11, 2
  from _r;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select p.id, d.n, 'Día ' || d.n || ' · actividad sintética', 'dia', true, false, false, 'Itinerario sintético 461.' from _r p cross join generate_series(1, 4) d(n);
-- SALIDA
insert into public.programa_salidas (programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, bajo_solicitud, pvp_proveedor_doble, pvp_proveedor_nino)
select id, 0, 'Salida marzo 461', date '2027-03-15', date '2027-03-31', 3, false, 1000000, 500000 from _r where modo = 'salida';
-- CATEGORÍA
insert into public.programa_ciudades (programa_id, orden, nombre, noches) select id, 0, 'Cartagena', 3 from _r where modo = 'categoria';
insert into public.programa_categorias (id, programa_id, orden, nombre) select id, id, 1, '[461] Estándar' from _r where modo = 'categoria';
insert into public.programa_categoria_hoteles (categoria_id, ciudad, hotel, orden) select id, 'Cartagena', 'Hotel Cat 461', 0 from _r where modo = 'categoria';
insert into public.programa_precios (categoria_id, acomodacion, neto, pvp_proveedor, bajo_solicitud)
select id, a.acom, a.neto, a.pvp, false from _r cross join (values ('doble', 800000, 1000000), ('nino', 400000, 500000)) a(acom, neto, pvp) where modo = 'categoria';
-- HOTEL + VIGENCIA
insert into public.programa_hoteles (id, programa_id, orden, nombre, zona, tipo_habitacion, max_pax_habitacion, max_menores_habitacion, proveedor_id)
select id, id, 0, 'Hotel Sintético 461 ' || id, 'Zona 461', 'Estándar', 4, 2, null from _r where modo = 'hotel';
insert into public.programa_hotel_precios (hotel_id, desde, hasta, modalidad_servicios, bajo_solicitud, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino)
select id, date '2027-03-01', date '2027-03-31', 'privado', false, null, null, 1000000, 500000 from _r where modo = 'hotel';
insert into public.programa_hotel_noches (hotel_id, desde, hasta, unidad_cobro, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino)
select id, date '2027-03-01', date '2027-04-30', 'persona', null, null, 100000, 50000 from _r where modo = 'hotel';
-- Servicios obligatorios
insert into public.programa_servicios (programa_id, servicio_id, origen, modo, pct_mk, orden) values
  (46180, 46132, 'obligatorio', 'persona', null, 0), (46181, 46132, 'obligatorio', 'persona', null, 0), (46181, 46131, 'obligatorio', 'persona', null, 1), (46182, 46133, 'obligatorio', 'grupo', null, 0),
  (46183, 46132, 'obligatorio', 'persona', null, 0), (46184, 46132, 'obligatorio', 'persona', null, 0), (46184, 46131, 'obligatorio', 'persona', null, 1), (46185, 46133, 'obligatorio', 'grupo', null, 0),
  (46186, 46132, 'obligatorio', 'persona', null, 0), (46187, 46132, 'obligatorio', 'persona', null, 0), (46187, 46131, 'obligatorio', 'persona', null, 1), (46188, 46133, 'obligatorio', 'grupo', null, 0);
commit;

-- RONDA 19 · R19-1 · servicios OBLIGATORIOS por persona con INFANTES (2 adultos + 1 niño + 1 infante, salida de 3 noches, MK 20 %, sin asistencia por día):
--   adultos y niños que pagan se precian por persona con la tarifa de adulto; el infante POR SEPARADO con su tarifa (explícita 0 = gratis · explícita > 0 · ausente = la del adulto), cada uno con el redondeo por persona del programa.
--   46195 I1 tour 46190 (adulto 10.000, infante 0)            → 3 × 13.000 = 39.000            46196 I2 tour 46191 (adulto 10.000, infante 4.400) → 39.000 + 6.000 = 45.000
--   46197 I3 tour 46132 (adulto 80.000, infante AUSENTE)       → 3 × 100.000 + 100.000 = 400.000  46198 I4 asistencia obligatoria 46131 (10.000/día, infante 5.000) + tour 46191 → 150.000 + 25.000 + 45.000 = 220.000
--   46199 I5 fee 3 %, tour 46193 (adulto 70.000, infante 30.000) → 3 × 91.000 + 39.000 = 312.000
begin;
create temp table _i (id int, nombre text, fee numeric) on commit drop;
insert into _i values
  (46195, '[461] I1 · SALIDA COP tour obligatorio · infante GRATIS (tarifa explícita 0)', 0), (46196, '[461] I2 · SALIDA COP tour obligatorio · infante 4.400', 0),
  (46197, '[461] I3 · SALIDA COP tour obligatorio · infante SIN tarifa (= adulto)', 0), (46198, '[461] I4 · SALIDA COP asistencia + tour obligatorios · infantes', 0),
  (46199, '[461] I5 · SALIDA COP fee 3 % · tour obligatorio · infante 30.000', 0.03);
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, proveedor_asistencia_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max)
select id, nombre, 'Destino sintético 461', 4, 3, 'COP', date '2027-01-01', date '2027-12-31', 0.20, fee, 0,
       'salida', 'pvp_proveedor', false, 'pct', 20, 10, 'historica', 0.5, true, false, 46101, 46104, 'ninguno', false, 3, 11, 2
  from _i;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select p.id, d.n, 'Día ' || d.n || ' · actividad sintética', 'dia', true, false, false, 'Itinerario sintético 461.' from _i p cross join generate_series(1, 4) d(n);
insert into public.programa_salidas (programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, bajo_solicitud, pvp_proveedor_doble, pvp_proveedor_nino)
select id, 0, 'Salida marzo 461', date '2027-03-15', date '2027-03-31', 3, false, 1000000, 500000 from _i;
insert into public.servicios_adicionales (id, nombre, proveedor_id, categoria, liquidacion, moneda, tipo_tarifa, precio_persona, precio_infante, activo) values
  (46190, '[461] Tour infante gratis', 46103, 'tour_traslado', 'paquete', 'COP', 'persona', 10000, 0, true),
  (46191, '[461] Tour infante 4.400', 46103, 'tour_traslado', 'paquete', 'COP', 'persona', 10000, 4400, true),
  (46193, '[461] Tour fee infante 30.000', 46103, 'tour_traslado', 'paquete', 'COP', 'persona', 70000, 30000, true);
insert into public.servicio_temporadas (servicio_id, nombre, fecha_inicio, fecha_fin, prioridad, precio_persona, precio_infante) values
  (46190, 'Vig 2027', date '2027-01-01', date '2027-12-31', 1, 10000, 0), (46191, 'Vig 2027', date '2027-01-01', date '2027-12-31', 1, 10000, 4400), (46193, 'Vig 2027', date '2027-01-01', date '2027-12-31', 1, 70000, 30000);
insert into public.programa_servicios (programa_id, servicio_id, origen, modo, pct_mk, orden) values
  (46195, 46190, 'obligatorio', 'persona', null, 0), (46196, 46191, 'obligatorio', 'persona', null, 0), (46197, 46132, 'obligatorio', 'persona', null, 0),
  (46198, 46131, 'obligatorio', 'persona', null, 0), (46198, 46191, 'obligatorio', 'persona', null, 1), (46199, 46193, 'obligatorio', 'persona', null, 0);
commit;
