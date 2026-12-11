-- PREFLIGHT · migración 355 (comisión B2B propia de Programas) — SOLO LECTURA.
-- Correr ANTES de aplicar la 355. Transacción READ ONLY + ROLLBACK.
-- Cualquier 'NO APLICAR' = no correr la migración; revisar el motivo.
begin;
set transaction read only;

with chequeos(orden, chequeo, ok) as (
  values
  (1, 'existen programas/aliados_b2b',
      (select to_regclass('public.programas') is not null and to_regclass('public.aliados_b2b') is not null)),
  (2, 'existe reservar_numero_contrato(text) — 287, único punto real de numeración',
      (select to_regprocedure('public.reservar_numero_contrato(text)') is not null)),
  (3, 'programas.pct_participacion_b2b NO existe todavía (355 aditiva, no re-aplicar sobre sí misma sin revisar)',
      (not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b'))),
  (4, 'aliados_b2b.programa_id NO existe todavía',
      (not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'programa_id'))),
  (5, 'registrar_comision_b2b_reserva (205) existe y NO se toca por esta migración',
      (select to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null))
)
select orden, chequeo, ok, case when ok then 'OK' else 'FALLA' end as estado
  from chequeos
 order by orden;

select case when (select bool_and(ok) from (values
         ((select to_regclass('public.programas') is not null and to_regclass('public.aliados_b2b') is not null)),
         ((select to_regprocedure('public.reservar_numero_contrato(text)') is not null)),
         ((not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b'))),
         ((not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'programa_id'))),
         ((select to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null))
       ) as t(ok))
       then 'LISTA PARA APLICAR' else 'NO APLICAR' end as veredicto;

rollback;
