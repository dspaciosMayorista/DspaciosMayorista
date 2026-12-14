-- POSTCHECK · migración 363 — SOLO LECTURA. UNA sola consulta; la última fila es el veredicto.
with p as (
  select pr.oid, pr.prosrc, pr.prosecdef, pr.proconfig, pr.proacl, pg_get_function_result(pr.oid) as resultado
    from pg_proc pr join pg_namespace n on n.oid = pr.pronamespace and n.nspname = 'public'
   where pr.oid = to_regprocedure('public.revertir_contrato_incompleto(text,text)')
), c(orden, control, observado, esperado, ok) as (
  select 1, 'la función existe, devuelve jsonb y es SECURITY DEFINER', coalesce((select resultado || ' / secdef=' || prosecdef::text from p), 'ausente'), 'jsonb / secdef=true',
         coalesce((select resultado = 'jsonb' and prosecdef from p), false)
  union all select 2, 'search_path fijo (public, pg_temp)', coalesce((select proconfig::text from p), 'ausente'), '{"search_path=public, pg_temp"}',
         coalesce((select proconfig::text = '{"search_path=public, pg_temp"}' from p), false)
  union all select 3, 'la 363 está aplicada (borra explícitamente las hijas con ON DELETE CASCADE)', case when (select prosrc from p) like '%v_fk%' then 'aplicada' else 'no aplicada' end, 'aplicada',
         coalesce((select prosrc like '%v_fk%' from p), false)
  union all select 4, 'conserva los rechazos de la 210 (abonos, pagos/retenciones a proveedor) y las respuestas revertido/no_existe/ya_completo',
         case when (select prosrc from p) like '%ya tiene abonos%' and (select prosrc from p) like '%pagos/retenciones a proveedor%' and (select prosrc from p) like '%no_existe%' and (select prosrc from p) like '%ya_completo%' and (select prosrc from p) like '%revertido%' then 'conserva' else 'falta alguno' end, 'conserva',
         coalesce((select prosrc like '%ya tiene abonos%' and prosrc like '%pagos/retenciones a proveedor%' and prosrc like '%no_existe%' and prosrc like '%ya_completo%' and prosrc like '%revertido%' from p), false)
  union all select 5, 'permisos: solo service_role ejecuta (anon y authenticated no)',
         (select 'service_role=' || has_function_privilege('service_role', p.oid, 'execute')::text || ' anon=' || has_function_privilege('anon', p.oid, 'execute')::text || ' authenticated=' || has_function_privilege('authenticated', p.oid, 'execute')::text from p),
         'service_role=true anon=false authenticated=false',
         coalesce((select has_function_privilege('service_role', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute') from p), false)
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0',
       case when exists (select 1 from c where not ok) then '363 CON FALLAS' else '363 CORRECTA' end
order by 1;
