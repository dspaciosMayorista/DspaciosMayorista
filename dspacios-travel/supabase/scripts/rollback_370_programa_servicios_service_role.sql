-- ROLLBACK · migración 370 — quita el SELECT explícito de service_role sobre programa_servicios (vuelve al estado de la 367).
-- OJO: en una base donde service_role NO recibe privilegios por defecto, la reserva de programas volverá a fallar cerrado al leer la configuración de servicios.
begin;
revoke select on public.programa_servicios from service_role;
commit;
