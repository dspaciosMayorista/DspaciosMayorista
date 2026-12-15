-- ROLLBACK · migración 367. SE NIEGA a correr si algún programa ya tiene servicios adicionales configurados (se perdería la configuración de inclusión y margen).
begin;
do $$
begin
  if to_regclass('public.programa_servicios') is not null and exists (select 1 from public.programa_servicios) then
    raise exception 'Rollback 367 rechazado: hay % configuración(es) de servicios adicionales de programa; elimínelas a propósito antes.', (select count(*) from public.programa_servicios);
  end if;
end $$;
drop table if exists public.programa_servicios;
commit;
