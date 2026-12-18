-- FIXTURE SOLO DEL ARNÉS (real_461.sh, modo «servicios») — NO es parte de la semilla del dueño y NO se corre en TEST. Requiere real_461_estructuras.sql y la migración 367.
-- Servicios adicionales sintéticos de OTROS proveedores + su configuración por programa. Todo con ids altos (46130+) y nombres «[461]».
--   Proveedores: 46102 Aseguradora Sintética (asistencia) · 46103 Operador de Tours Sintético (tour y transporte).
--   Servicios (vigencia 2027-01-01..2027-12-31, «Vig 2027»):
--     46131 Asistencia médica        COP · por persona y por DÍA (noches + 1) · adulto 10.000 · infante 5.000
--     46132 Tour a las islas         COP · por persona, por paquete · 80.000
--     46133 Transporte privado       COP · por GRUPO, por paquete · 1–2 pax 200.000 · 3–4 pax 300.000
--     46134 Asistencia incluida      COP · (solo para marcarla «incluida en el precio base»)
--     46135 Asistencia médica USD    USD · por persona y por día · 5
--     46136 Servicio del ejemplo del dueño  COP · por GRUPO, por paquete · 1–4 pax 100.000 (costo fijo)
--   Ítems esperados con 1 doble + 1 niño (3 pax) y 3 noches (4 días) y el MK del PROGRAMA (20 %, reglas confirmadas por el dueño; ya no hay margen por servicio):
--     asistencia 120.000 → venta 150.000 (ganancia 30.000) · tour 240.000 → 300.000 (60.000) · transporte por grupo 300.000 → 375.000 (75.000) · ejemplo del dueño 100.000 → 125.000 (25.000 → aliado 12.500).
--   La columna programa_servicios.pct_mk de la 367 trae VALORES PROVISIONALES (0,20 / 0,25) a propósito: la 369 los conserva y NO los usa.
begin;
insert into public.proveedores (id, nombre, tipo, aplica_retencion, pct_retencion) values
  (46102, '[461] Aseguradora Sintética', 'asistencia', false, 0),
  (46103, '[461] Operador de Tours Sintético', 'receptivo', false, 0);
insert into public.servicios_adicionales (id, nombre, proveedor_id, categoria, liquidacion, moneda, tipo_tarifa, precio_persona, precio_infante, activo) values
  (46131, '[461] Asistencia médica', 46102, 'asistencia', 'dia', 'COP', 'persona', 10000, 5000, true),
  (46132, '[461] Tour a las islas', 46103, 'tour_traslado', 'paquete', 'COP', 'persona', 80000, null, true),
  (46133, '[461] Transporte privado', 46103, 'otro', 'paquete', 'COP', 'grupo', null, null, true),
  (46134, '[461] Asistencia incluida', 46102, 'asistencia', 'dia', 'COP', 'persona', 10000, null, true),
  (46135, '[461] Asistencia médica USD', 46102, 'asistencia', 'dia', 'USD', 'persona', 5, null, true),
  (46136, '[461] Servicio ejemplo del dueño', 46103, 'otro', 'paquete', 'COP', 'grupo', null, null, true);
insert into public.servicio_temporadas (servicio_id, nombre, fecha_inicio, fecha_fin, prioridad, precio_persona, precio_infante) values
  (46131, 'Vig 2027', date '2027-01-01', date '2027-12-31', 1, 10000, 5000),
  (46132, 'Vig 2027', date '2027-01-01', date '2027-12-31', 1, 80000, null),
  (46133, 'Vig 2027', date '2027-01-01', date '2027-12-31', 1, null, null),
  (46134, 'Vig 2027', date '2027-01-01', date '2027-12-31', 1, 10000, null),
  (46135, 'Vig 2027', date '2027-01-01', date '2027-12-31', 1, 5, null),
  (46136, 'Vig 2027', date '2027-01-01', date '2027-12-31', 1, null, null);
insert into public.servicio_tarifa_pax (servicio_id, pax_desde, pax_hasta, precio, temporada) values
  (46133, 1, 2, 200000, 'Vig 2027'), (46133, 3, 4, 300000, 'Vig 2027'), (46136, 1, 4, 100000, 'Vig 2027');

-- Programa 46128: copia de la salida COP «precio de venta» (46120) con el tour OBLIGATORIO (se agrega solo).
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max)
select 46128, '[461] S9 · SALIDA COP precio de venta con servicio obligatorio', subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
       modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
       regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, tipo_transporte, incluye_aereo, edad_nino_min, edad_nino_max, edad_infante_max
  from public.programas where id = 46120;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select 46128, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion from public.programa_dias where programa_id = 46120;
insert into public.programa_salidas (programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, bajo_solicitud, pvp_proveedor_doble, pvp_proveedor_nino)
values (46128, 0, 'Salida marzo 461', date '2027-03-15', date '2027-03-31', 3, false, 1000000, 500000);

-- Configuración por programa (origen explícito; margen propio del servicio en ese programa).
insert into public.programa_servicios (programa_id, servicio_id, origen, modo, pct_mk, orden) values
  (46120, 46131, 'opcional', 'persona', 0.20, 0), (46120, 46132, 'opcional', 'persona', 0.20, 1), (46120, 46133, 'opcional', 'grupo', 0.25, 2), (46120, 46136, 'opcional', 'grupo', null, 3),
  (46121, 46131, 'opcional', 'persona', 0.20, 0),
  (46122, 46131, 'opcional', 'persona', 0.20, 0), (46122, 46132, 'opcional', 'persona', 0.20, 1),
  (46125, 46135, 'opcional', 'persona', 0.20, 0), (46125, 46131, 'opcional', 'persona', 0.20, 1),   -- la 46131 está en COP: en un programa en USD se rechaza (no hay TRM de venta definida)
  (46126, 46131, 'opcional', 'persona', 0.20, 0),
  (46127, 46134, 'incluido_en_precio_base', 'persona', null, 0), (46127, 46132, 'opcional', 'persona', 0.20, 1), (46127, 46131, 'opcional', 'persona', 0.20, 2),  -- 46131 choca con la asistencia ya incluida
  (46128, 46132, 'obligatorio', 'persona', 0.20, 0);
commit;
