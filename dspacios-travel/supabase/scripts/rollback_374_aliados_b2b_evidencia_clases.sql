-- ROLLBACK · migración 374. SE NIEGA si alguna fila ya tiene evidencia congelada (se perdería la única prueba por clase de reservas hechas con la 374).
begin;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'evidencia_clases')
     and exists (select 1 from public.aliados_b2b where evidencia_clases is not null) then
    raise exception 'Rollback 374 rechazado: hay filas con evidencia congelada por clase.';
  end if;
end $$;
alter table public.aliados_b2b drop constraint if exists aliados_b2b_evidencia_clases_forma;
alter table public.aliados_b2b drop column if exists evidencia_clases;
commit;
