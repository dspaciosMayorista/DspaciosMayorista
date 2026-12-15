-- 370 · PROGRAMAS — la clave de servicio (service_role) puede LEER programa_servicios. PR #461. Aditiva y mínima: un GRANT de solo lectura.
--
-- Por qué: la 367 creó programa_servicios con `revoke all … from anon, public` y `grant … to authenticated`, pero NO le concedió nada a `service_role`. Toda la reserva (y la vista previa de términos B2B) lee esa tabla con el
-- cliente de servicio (`createAdminClient`, para que el margen/costo no dependa del rol de quien reserva y para fallar cerrado con una sola lectura confiable). El resto de las tablas nuevas del proyecto (300, 301, 304, 316, 318,
-- 319, 322, 324, 325…) concede a `service_role` de forma EXPLÍCITA y no depende de los privilegios por defecto del esquema; en una base donde `service_role` no los recibe por defecto, la lectura devuelve 42501
-- («permission denied for table programa_servicios») y la reserva se detiene con «No se pudo leer la configuración de servicios adicionales del programa…» (falla cerrado, como debe).
-- Solo SELECT: la escritura sigue siendo ÚNICAMENTE la función `programa_guardar_servicios` (368/369, SECURITY DEFINER); `service_role` no necesita insertar ni borrar aquí.
-- No modifica ninguna fila ni ninguna función. Idempotente (re-conceder es inocuo). Rollback: supabase/scripts/rollback_370_programa_servicios_service_role.sql.
do $$
begin
  if to_regclass('public.programa_servicios') is null then
    raise exception 'La migración 370 requiere public.programa_servicios (migración 367)';
  end if;
end $$;

grant select on public.programa_servicios to service_role;
