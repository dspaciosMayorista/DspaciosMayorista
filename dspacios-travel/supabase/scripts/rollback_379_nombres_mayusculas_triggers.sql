-- 379 · ROLLBACK: quita los 12 disparadores y las 2 funciones. NO toca filas (las ya guardadas en mayúsculas se quedan así; no se «des-mayusculiza» nada).
-- Seguro de repetir. Después de esto, las copias hechas dentro de la base (conversión, abonos, pasajeros por RPC) vuelven a heredar la grafía de origen.
begin;
drop trigger if exists zz_nombres_mayusculas on public.ventas;
drop trigger if exists zz_nombres_mayusculas on public.contrato_pasajeros;
drop trigger if exists zz_nombres_mayusculas on public.abonos;
drop trigger if exists zz_nombres_mayusculas on public.cuentas_por_pagar;
drop trigger if exists zz_nombres_mayusculas on public.aliados_b2b;
drop trigger if exists zz_nombres_mayusculas on public.usuarios;
drop trigger if exists zz_nombres_mayusculas on public.aliados;
drop trigger if exists zz_nombres_mayusculas on public.proveedores;
drop trigger if exists zz_nombres_mayusculas on public.asesores;
drop trigger if exists zz_nombres_mayusculas on public.crm_contactos;
drop trigger if exists zz_nombres_mayusculas on public.crm_leads;
drop trigger if exists zz_nombres_mayusculas on public.b2b_solicitudes;
drop function if exists public.tg_nombres_mayusculas();
drop function if exists public.nombre_en_mayusculas(text);
commit;
