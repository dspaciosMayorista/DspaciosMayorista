-- FIXTURE SOLO DEL ARNÉS (real_461.sh) — NO es parte de la semilla del dueño y NO se corre en TEST.
-- Programas sintéticos para el defecto «base comisionable sin el niño» (matriz «Precio de venta del proveedor»):
--   46110 COP  doble 1.000.000 / niño 500.000, base = tarifa − 20 %, 10 % proveedor, 50 % participación
--   46111 USD  doble 1.000 / niño 500, mismas reglas
--   46112 COP  igual que 46110 pero 0 % EXPLÍCITO del proveedor
--   46113 COP  matriz histórica de NETO (sin tarifa de proveedor) con 10 % y precio de niño → sin base verificable: se rechaza
--   46114 COP  doble 1.000.000 / sencilla 1.300.000 / niño 500.000 (tarifas de adulto realmente distintas)
-- Usa solo ids 46110-46114 (dentro del rango [461] de la semilla) y el proveedor sintético 46101 ya creado por ella.
begin;
create temp table _n (id bigint, nombre text, moneda text, matriz text, regla boolean, pct numeric) on commit drop;
insert into _n values
  (46110, '[461] N1 · COP matriz PVP proveedor, base = tarifa − 20 %, con niño', 'COP', 'pvp_proveedor', true,  10),
  (46111, '[461] N2 · USD matriz PVP proveedor, base = tarifa − 20 %, con niño', 'USD', 'pvp_proveedor', true,  10),
  (46112, '[461] N3 · COP matriz PVP proveedor, 0 % explícito, con niño',        'COP', 'pvp_proveedor', true,  0),
  (46113, '[461] N4 · COP matriz de neto, 10 % sin evidencia, con niño',         'COP', 'neto',          false, 10),
  (46114, '[461] N5 · COP matriz PVP proveedor, doble y sencilla distintas, con niño', 'COP', 'pvp_proveedor', true,  10);
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max)
select id, nombre, 'Destino sintético 461', 4, 3, moneda, date '2027-01-01', date '2027-12-31', 0.20, 0, 0,
       'categoria', matriz, regla, case when regla then 'pct' else 'pct' end, case when regla then 20 end, pct,
       'historica', 0.5, true, false, 46101, 'ninguno', false, 3, 11, 2
  from _n;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select p.id, d.n, 'Día ' || d.n || ' · actividad sintética', 'dia', true, false, false, 'Itinerario sintético 461.'
  from _n p cross join generate_series(1, 4) d(n);
insert into public.programa_categorias (id, programa_id, orden, nombre) values
  (46110, 46110, 1, '[461] Estándar'), (46111, 46111, 1, '[461] Estándar'), (46112, 46112, 1, '[461] Estándar'), (46113, 46113, 1, '[461] Estándar'), (46114, 46114, 1, '[461] Estándar');
insert into public.programa_precios (categoria_id, acomodacion, neto, pvp_proveedor, bajo_solicitud) values
  (46110, 'doble', null, 1000000, false), (46110, 'nino', null, 500000, false),
  (46111, 'doble', null, 1000,    false), (46111, 'nino', null, 500,    false),
  (46112, 'doble', null, 1000000, false), (46112, 'nino', null, 500000, false),
  (46113, 'doble', 800000, null,  false), (46113, 'nino', 400000, null, false);
insert into public.programa_precios (categoria_id, acomodacion, neto, pvp_proveedor, bajo_solicitud) values
  (46114, 'doble', null, 1000000, false), (46114, 'sencilla', null, 1300000, false), (46114, 'nino', null, 500000, false);
commit;
