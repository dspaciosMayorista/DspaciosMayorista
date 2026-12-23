-- ROLLBACK · migración 376. SE NIEGA si alguna solicitud ya tiene un mensaje guardado (se perdería la única prueba de lo que el aliado escribió).
begin;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje')
     and exists (select 1 from public.cotizacion_solicitudes_contrato where mensaje is not null) then
    raise exception 'Rollback 376 rechazado: hay solicitudes con mensaje guardado.';
  end if;
end $$;
drop function if exists public.solicitar_contrato_cotizacion(bigint, uuid, text);
alter table public.cotizacion_solicitudes_contrato drop column if exists mensaje;
commit;
