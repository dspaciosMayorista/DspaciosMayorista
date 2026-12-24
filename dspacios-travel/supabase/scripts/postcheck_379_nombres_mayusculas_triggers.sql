-- 379 · POSTCHECK (solo lectura, UNA consulta): ¿quedó bien aplicada la 379? control · observado · esperado · estado.
with c(orden, control, observado, esperado) as (
  select 1, 'existen las dos funciones (nombre_en_mayusculas, tg_nombres_mayusculas)',
    (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('tg_nombres_mayusculas', 'nombre_en_mayusculas')), '2'
  union all select 2, 'hay exactamente 12 disparadores zz_nombres_mayusculas, todos BEFORE INSERT por fila y habilitados',
    (select count(*)::text from pg_trigger t where t.tgname = 'zz_nombres_mayusculas' and not t.tgisinternal
       and (t.tgtype & 1) = 1 and (t.tgtype & 2) = 2 and (t.tgtype & 4) = 4 and (t.tgtype & 16) = 0 and (t.tgtype & 8) = 0 and t.tgenabled = 'O'), '12'
  union all select 3, 'están en las 12 tablas esperadas',
    (select string_agg(c.relname, ',' order by c.relname) from pg_trigger t join pg_class c on c.oid = t.tgrelid where t.tgname = 'zz_nombres_mayusculas' and not t.tgisinternal),
    'abonos,aliados,aliados_b2b,asesores,b2b_solicitudes,contrato_pasajeros,crm_contactos,crm_leads,cuentas_por_pagar,proveedores,usuarios,ventas'
  union all select 4, 'la función mayusculiza tildes, Ñ, guion y apóstrofe y recorta bordes',
    (public.nombre_en_mayusculas('  ana-maría muñoz d''ávila ') = 'ANA-MARÍA MUÑOZ D''ÁVILA')::text, 'true'
  union all select 5, 'la 379 no reescribe datos: es DDL de funciones y disparadores (sin UPDATE); ningún disparador es AFTER ni de UPDATE',
    (select count(*)::text from pg_trigger t where t.tgname = 'zz_nombres_mayusculas' and not t.tgisinternal and ((t.tgtype & 16) = 16 or (t.tgtype & 2) = 0)), '0'
)
select orden, control, observado, esperado, case when observado = esperado then 'CORRECTA' else 'REVISAR' end as estado from c order by orden;
-- VEREDICTO: todas CORRECTA ⇒ 379 aplicada bien. La validación funcional (conversión de una cotización con asesor/aliado/proveedor en minúsculas) la hace ciclo379_docker.mjs.
