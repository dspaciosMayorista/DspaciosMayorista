-- PREFLIGHT · migración 360 (matriz de Programas: modalidad "Precio de venta
-- del proveedor") — SOLO LECTURA. Correr ANTES de aplicar la 360.
-- Transacción READ ONLY + ROLLBACK. Cualquier 'NO APLICAR' = no correr la
-- migración; revisar el motivo.
begin;
set transaction read only;

with chequeos(orden, chequeo, ok) as (
  values
  (1, 'existen programas/programa_precios',
      (select to_regclass('public.programas') is not null and to_regclass('public.programa_precios') is not null)),
  (2, 'programas.modo_precio_matriz NO existe todavía (360 aditiva, no re-aplicar sobre sí misma sin revisar)',
      (not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz'))),
  (3, 'programa_precios.pvp_proveedor NO existe todavía',
      (not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programa_precios' and column_name = 'pvp_proveedor'))),
  (4, 'migración 355 ya aplicada (regla_comisionable_pct_comision y pct_participacion_b2b existen — esta migración reutiliza esas columnas, no las crea)',
      (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'programas'
        and column_name in ('regla_comisionable_pct_comision', 'pct_participacion_b2b', 'regla_comisionable_modo', 'regla_comisionable_valor')) = 4)
)
select orden, chequeo, ok, case when ok then 'OK' else 'FALLA' end as estado
  from chequeos
 order by orden;

select case when (select bool_and(ok) from (values
         ((select to_regclass('public.programas') is not null and to_regclass('public.programa_precios') is not null)),
         ((not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz'))),
         ((not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programa_precios' and column_name = 'pvp_proveedor'))),
         ((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'programas'
            and column_name in ('regla_comisionable_pct_comision', 'pct_participacion_b2b', 'regla_comisionable_modo', 'regla_comisionable_valor')) = 4)
       ) as t(ok))
       then 'LISTA PARA APLICAR' else 'NO APLICAR' end as veredicto;

rollback;
