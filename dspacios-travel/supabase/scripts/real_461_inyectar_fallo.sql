-- SOLO ARNÉS (real_461.sh con INYECTAR_FALLO_PASAJEROS=1): simula una falla de la escritura de pasajeros DESPUÉS de numerar el contrato y crear su comisión
-- (lo que la validación previa ya no deja pasar con datos inválidos, pero sí puede ocurrir por otra causa: red, restricción, concurrencia…).
-- NUNCA se aplica a una base real: solo a la copia desechable del arnés.
create or replace function public.t461_falla_pasajeros() returns trigger language plpgsql as $$
begin
  raise exception 'FALLO INYECTADO 461: escritura de pasajeros' using errcode = 'P0001';
end $$;
drop trigger if exists t461_falla_pasajeros on public.contrato_pasajeros;
create trigger t461_falla_pasajeros before insert on public.contrato_pasajeros for each row execute function public.t461_falla_pasajeros();
