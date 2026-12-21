-- ROLLBACK · migración 375. SE NIEGA si alguna fila ya tiene evidencia de participación del infante (se perdería la única prueba autoritativa del reparto de ese contrato).
begin;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'comision_servicios_infante')
     and exists (select 1 from public.aliados_b2b where comision_servicios_infante is not null) then
    raise exception 'Rollback 375 rechazado: hay filas con evidencia de participación de servicios del infante.';
  end if;
end $$;
alter table public.aliados_b2b drop constraint if exists aliados_b2b_comision_servicios_infante_chk;
alter table public.aliados_b2b drop column if exists comision_servicios_infante;
commit;
