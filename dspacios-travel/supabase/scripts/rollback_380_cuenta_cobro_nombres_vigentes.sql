-- ROLLBACK 380 · retira el guarda de nombres vigentes de la aceptación de cuenta de cobro. No toca datos ni la tabla (sigue inmutable). Con el guarda retirado, la 381 y su rollback quedan sin la
-- protección contra aceptaciones preparadas con nombres anteriores: retira la 381 (rollback_381_*) ANTES o no la apliques. Repetible.
begin;
set local lock_timeout = '15s';
drop trigger if exists trg_cuenta_cobro_nombres_vigentes on public.cuenta_cobro_aceptaciones;
drop function if exists public.tg_cuenta_cobro_nombres_vigentes();
commit;
select not exists (select 1 from pg_trigger where tgname = 'trg_cuenta_cobro_nombres_vigentes') as guarda_retirado,
       exists (select 1 from pg_trigger where tgname = 'trg_cuenta_cobro_aceptaciones_inmutable') as inmutabilidad_318_intacta;
