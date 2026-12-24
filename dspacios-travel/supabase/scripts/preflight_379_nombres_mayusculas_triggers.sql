-- 379 · PREFLIGHT (solo lectura, UNA consulta): ¿se puede aplicar la 379? control · observado · esperado · estado.
with req(t, c) as (values
  ('ventas','cliente'),('ventas','titular_nombre'),('ventas','asesor'),('ventas','asesor_firma_nombre'),('ventas','agencia_nombre'),('ventas','agencia_asesor'),('ventas','freelance_nombre'),
  ('contrato_pasajeros','nombre'),('contrato_pasajeros','nombres'),('contrato_pasajeros','apellidos'),
  ('abonos','cliente'),('abonos','recibido_por'),('cuentas_por_pagar','proveedor'),('aliados_b2b','aliado'),
  ('usuarios','nombre'),('aliados','nombre'),('proveedores','nombre'),('asesores','nombre'),('crm_contactos','nombre'),('crm_leads','nombre'),('b2b_solicitudes','nombre')
), c(orden, control, observado, esperado) as (
  select 1, 'las 21 columnas de nombre existen (12 tablas)',
    (select count(*)::text from req join information_schema.columns k on k.table_schema = 'public' and k.table_name = req.t and k.column_name = req.c), '21'
  union all select 2, 'no hay ya un disparador zz_nombres_mayusculas (la 379 aún no se aplicó; re-aplicarla es seguro, solo informa)',
    (select count(*)::text from pg_trigger where tgname = 'zz_nombres_mayusculas' and not tgisinternal), '0'
  union all select 3, 'no existe otra función con el nombre tg_nombres_mayusculas / nombre_en_mayusculas que la 379 pisaría',
    (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('tg_nombres_mayusculas', 'nombre_en_mayusculas')), '0'
  union all select 4, 'locale de la base (informativo; el control decisivo es el 5)', coalesce(current_setting('lc_ctype', true), 'no disponible en este motor'), '(revisar)'
  union all select 5, 'prueba viva (DECISIVA): upper() mayusculiza tildes/Ñ en esta base',
    (upper('ñ') = 'Ñ' and upper('á é í ó ú') = 'Á É Í Ó Ú')::text, 'true'
)
select orden, control, observado, esperado,
  case when orden = 4 then 'INFO' when orden = 2 and observado <> esperado then 'INFO' when observado = esperado then 'OK' else 'FALTA/REVISAR' end as estado
from c order by orden;
-- VEREDICTO: filas 1, 3 y 5 en OK ⇒ la 379 es APLICABLE (la 2 en INFO solo avisa que ya estaba aplicada).
