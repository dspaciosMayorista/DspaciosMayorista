-- FIXTURE SOLO DEL ARNÉS (real_461.sh, modo «asistencia») — NO es parte de la semilla del dueño y NO se corre en TEST. Requiere la semilla seed_461_comision_programa.sql (programa P1 = 46101).
-- Programa 46143 = copia de P1 (COP · salida · NETO histórico · tarifa 1.000.000 + impuesto 100.000 por persona · neto 910.000 · 10 % proveedor · participación 0,5 · MK 20 %, fee 0)
-- con ASISTENCIA POR DÍA DENTRO DEL PRECIO (asistencia_medica_dia = 10.000). Salida de 3 noches → 3 días de asistencia por persona que paga.
-- Importes calculados a mano ANTES de ejecutar (2 adultos en 1 habitación doble, sin niño):
--   asistencia por persona 10.000 × 3 = 30.000 · costo de asistencia que el precio cubre 2 × 30.000 = 60.000
--   PVP por persona (910.000 + 30.000) / 0,8 = 1.175.000 (ya es millar) → PVP 2.350.000
--   obligación con el proveedor del programa 2 × 910.000 = 1.820.000 (la asistencia por día NO tiene obligación aparte fuera del modo hotel)
--   comisión (agencia): base 2 × (1.000.000 − 100.000) = 1.800.000 × 10 % × 0,5 = 90.000 · NETO: el comprador paga 2.350.000 − 90.000 = 2.260.000
begin;
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, tipo_transporte, incluye_aereo)
select 46143, '[461] N1 · SALIDA COP NETO histórico con asistencia por día', subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, 10000,
       modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
       regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, tipo_transporte, incluye_aereo
  from public.programas where id = 46101;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select 46143, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion from public.programa_dias where programa_id = 46101;
insert into public.programa_salidas (programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, columna, bajo_solicitud, tarifa_doble, impuesto_doble, neto_doble)
values (46143, 1, 'Marzo 2027', date '2027-03-15', date '2027-03-15', 3, '[461] Hotel sintético', false, 1000000, 100000, 910000);
commit;
