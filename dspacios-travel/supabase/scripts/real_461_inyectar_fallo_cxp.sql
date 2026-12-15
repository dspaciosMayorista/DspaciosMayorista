-- SOLO ARNÉS (real_461.sh con INYECTAR_FALLO_CXP_SERVICIO=1): simula una falla al registrar la obligación (CxP o prevista) de un SERVICIO de asistencia, DESPUÉS de numerar el contrato.
-- NUNCA se aplica a una base real: solo a la copia desechable del arnés.
create or replace function public.t461_falla_cxp_servicio() returns trigger language plpgsql as $$
begin
  if coalesce(to_jsonb(new)->>'tipo_proveedor', to_jsonb(new)->'payload'->>'tipo_proveedor') = 'asistencia' then
    raise exception 'FALLO INYECTADO 461: obligación del servicio de asistencia' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists t461_falla_cxp_servicio on public.cuentas_por_pagar;
create trigger t461_falla_cxp_servicio before insert on public.cuentas_por_pagar for each row execute function public.t461_falla_cxp_servicio();
drop trigger if exists t461_falla_cxp_servicio on public.contrato_obligaciones_previstas;
create trigger t461_falla_cxp_servicio before insert on public.contrato_obligaciones_previstas for each row execute function public.t461_falla_cxp_servicio();
