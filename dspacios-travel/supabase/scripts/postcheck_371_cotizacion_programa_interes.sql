-- POSTCHECK · migración 371 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'tabla de intereses con RLS y UNIQUE por cotización', coalesce((select relrowsecurity::text from pg_class where oid = to_regclass('public.cotizacion_programa_intereses')), 'sin tabla'), 'true',
         coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.cotizacion_programa_intereses')), false) and exists (select 1 from pg_constraint where conrelid = to_regclass('public.cotizacion_programa_intereses') and contype = 'u')
  union all select 2, 'anon/authenticated sin permisos sobre la tabla', (has_table_privilege('anon','public.cotizacion_programa_intereses','select') or has_table_privilege('authenticated','public.cotizacion_programa_intereses','select'))::text, 'false',
         not (has_table_privilege('anon','public.cotizacion_programa_intereses','select') or has_table_privilege('authenticated','public.cotizacion_programa_intereses','select'))
  union all select 3, 'service_role escribe la tabla', has_table_privilege('service_role','public.cotizacion_programa_intereses','insert')::text, 'true', has_table_privilege('service_role','public.cotizacion_programa_intereses','insert')
  union all select 4, 'la función solo la ejecuta service_role', (has_function_privilege('service_role','public.cotizacion_programa_registrar_interes(bigint,text)','execute') and not has_function_privilege('authenticated','public.cotizacion_programa_registrar_interes(bigint,text)','execute') and not has_function_privilege('anon','public.cotizacion_programa_registrar_interes(bigint,text)','execute'))::text, 'true',
         has_function_privilege('service_role','public.cotizacion_programa_registrar_interes(bigint,text)','execute') and not has_function_privilege('authenticated','public.cotizacion_programa_registrar_interes(bigint,text)','execute') and not has_function_privilege('anon','public.cotizacion_programa_registrar_interes(bigint,text)','execute')
  union all select 5, 'avisos admite el tipo nuevo', (select pg_get_constraintdef(oid) like '%interes_cotizacion_programa%' from pg_constraint where conname = 'avisos_tipo_check' and conrelid = 'public.avisos'::regclass)::text, 'true',
         coalesce((select pg_get_constraintdef(oid) like '%interes_cotizacion_programa%' from pg_constraint where conname = 'avisos_tipo_check' and conrelid = 'public.avisos'::regclass), false)
  union all select 6, 'avisos conserva los tipos originales y los que ya existían', (select count(*) filter (where pg_get_constraintdef(k.oid) not like '%' || t || '%')::text from pg_constraint k, unnest(array['soporte_pago_nuevo','soporte_pago_reemplazado','solicitud_contrato','programa_comision_sin_configurar']) t where k.conrelid = 'public.avisos'::regclass and k.conname = 'avisos_tipo_check'), '0',
         not exists (select 1 from pg_constraint k, unnest(array['soporte_pago_nuevo','soporte_pago_reemplazado','solicitud_contrato','programa_comision_sin_configurar']) t where k.conrelid = 'public.avisos'::regclass and k.conname = 'avisos_tipo_check' and pg_get_constraintdef(k.oid) not like '%' || t || '%')
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then '371 CON FALLAS' else '371 CORRECTA' end
order by 1;
