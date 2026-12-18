-- FIXTURE SOLO DEL ARNÉS (real_461.sh) — NO es parte de la semilla del dueño y NO se corre en TEST. Requiere real_461_estructuras.sql y real_461_servicios.sql (y la migración 369).
-- Política CONFIRMADA por el dueño: ganancia del servicio = venta REDONDEADA − costo del proveedor − fee bancario (venta × fee del programa); el excedente del redondeo ES ganancia; el aliado recibe el 50 %.
-- Dos programas con FEE BANCARIO NO CERO (5 %), copias de los programas ya probados con fee 0 (el precio base del proveedor y su comisión NO deben cambiar):
--   46140  SALIDA COP precio de venta (copia de 46120) · MK 20 % · fee 5 %
--   46141  HOTEL + VIGENCIA USD precio de venta (copia de 46125) · MK 20 % · fee 5 %
-- Servicio nuevo: 46137 «Servicio USD centavos» · USD · por GRUPO, por paquete · 1–4 pax 17,65 (costo con centavos).
begin;
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max)
select o.nuevo, o.nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, 0.05, asistencia_medica_dia,
       modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
       regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max
  from public.programas p
  join (values (46120::bigint, 46140::bigint, '[461] F1 · SALIDA COP precio de venta con fee bancario 5 %'),
               (46125::bigint, 46141::bigint, '[461] F2 · HOTEL USD precio de venta con fee bancario 5 %')) o(origen, nuevo, nombre) on o.origen = p.id;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select 46140, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion from public.programa_dias where programa_id = 46120;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select 46141, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion from public.programa_dias where programa_id = 46125;
insert into public.programa_salidas (programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, bajo_solicitud, pvp_proveedor_doble, pvp_proveedor_nino)
values (46140, 0, 'Salida marzo 461', date '2027-03-15', date '2027-03-31', 3, false, 1000000, 500000);
insert into public.programa_hoteles (id, programa_id, orden, nombre, zona, tipo_habitacion, max_pax_habitacion, max_menores_habitacion, proveedor_id)
select 46141, 46141, orden, nombre, zona, tipo_habitacion, max_pax_habitacion, max_menores_habitacion, proveedor_id from public.programa_hoteles where id = 46125;
insert into public.programa_hotel_precios (hotel_id, desde, hasta, modalidad_servicios, bajo_solicitud, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino)
select 46141, desde, hasta, modalidad_servicios, bajo_solicitud, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino from public.programa_hotel_precios where hotel_id = 46125;
insert into public.programa_hotel_noches (hotel_id, desde, hasta, unidad_cobro, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino)
select 46141, desde, hasta, unidad_cobro, neto_doble, neto_nino, pvp_proveedor_doble, pvp_proveedor_nino from public.programa_hotel_noches where hotel_id = 46125;

insert into public.servicios_adicionales (id, nombre, proveedor_id, categoria, liquidacion, moneda, tipo_tarifa, precio_persona, precio_infante, activo) values
  (46137, '[461] Servicio USD centavos', 46103, 'otro', 'paquete', 'USD', 'grupo', null, null, true);
insert into public.servicio_temporadas (servicio_id, nombre, fecha_inicio, fecha_fin, prioridad, precio_persona, precio_infante) values
  (46137, 'Vig 2027', date '2027-01-01', date '2027-12-31', 1, null, null);
insert into public.servicio_tarifa_pax (servicio_id, pax_desde, pax_hasta, precio, temporada) values (46137, 1, 4, 17.65, 'Vig 2027');
insert into public.programa_servicios (programa_id, servicio_id, origen, modo, orden) values
  (46140, 46131, 'opcional', 'persona', 0), (46140, 46132, 'opcional', 'persona', 1), (46140, 46136, 'opcional', 'grupo', 2),
  (46141, 46135, 'opcional', 'persona', 0), (46141, 46137, 'opcional', 'grupo', 1);
commit;
