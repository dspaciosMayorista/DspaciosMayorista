-- ROLLBACK · migración 368 — quita las dos funciones y devuelve la tabla al estado de la 367 (política de escritura interna y permisos de escritura). No toca ninguna fila de datos.
-- Advertencia: la vía de guardado vuelve a depender de escrituras directas (no atómicas); úselo solo si hay que volver al comportamiento de la 367.
begin;
drop function if exists public.programa_guardar_servicios(bigint, jsonb);
drop function if exists public.programa_servicios_validar(bigint);
drop policy if exists "programa_servicios: escritura interna" on public.programa_servicios;
create policy "programa_servicios: escritura interna" on public.programa_servicios for all
  using (public.mi_rol() in ('superadmin','gerencia','administracion','operaciones'))
  with check (public.mi_rol() in ('superadmin','gerencia','administracion','operaciones'));
grant select, insert, update, delete on public.programa_servicios to authenticated;
commit;
