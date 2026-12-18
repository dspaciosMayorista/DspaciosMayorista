-- SOLO ARNÉS (real_461.sh con INYECTAR_FALLO_ASISTENCIA=1): hace fallar ESPECÍFICAMENTE la actualización que marca `ventas.asistencia_medica = true` (la que la reserva B2B de programa hace justo
-- después de crear el contrato con la RPC atómica). Solo dispara cuando la columna pasa de no-verdadera a verdadera: ninguna otra actualización de `ventas` se ve afectada.
-- NUNCA se aplica a una base real: solo a la copia desechable del arnés.
create or replace function public.t461_falla_asistencia() returns trigger language plpgsql as $$
begin
  if new.asistencia_medica is true and old.asistencia_medica is distinct from true then
    raise exception 'FALLO INYECTADO 461: actualización de ventas.asistencia_medica' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists t461_falla_asistencia on public.ventas;
create trigger t461_falla_asistencia before update on public.ventas for each row execute function public.t461_falla_asistencia();
