-- POSTCHECK · migración 378 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'overload de 2 argumentos usa la regla final (venta acotado por tenant, sin gerencia/administracion/operaciones)',
         (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2
            and prosrc like '%r.rol = ''venta'' and r.tenant = c.tenant%' and prosrc not like '%gerencia%'))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2
            and prosrc like '%r.rol = ''venta'' and r.tenant = c.tenant%' and prosrc not like '%gerencia%')
  union all select 2, 'overload de 3 argumentos usa la regla final (venta acotado por tenant, sin gerencia/administracion/operaciones)',
         (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3
            and prosrc like '%r.rol = ''venta'' and r.tenant = c.tenant%' and prosrc not like '%gerencia%'))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3
            and prosrc like '%r.rol = ''venta'' and r.tenant = c.tenant%' and prosrc not like '%gerencia%')
  union all select 3, 'ambos overloads mencionan superadmin SIN restricción de tenant',
         (select count(*) from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs in (2,3)
            and prosrc like '%(r.rol = ''superadmin'') or (r.rol = ''venta''%')::text, '2',
         (select count(*) from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs in (2,3)
            and prosrc like '%(r.rol = ''superadmin'') or (r.rol = ''venta''%') = 2
  union all select 4, 'solo service_role ejecuta el overload de 2 argumentos (permisos preservados)',
         (select has_function_privilege('service_role', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute')
         and not has_function_privilege('authenticated', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute')
         and not has_function_privilege('anon', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute'))::text, 'true',
         (select has_function_privilege('service_role', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute')
         and not has_function_privilege('authenticated', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute')
         and not has_function_privilege('anon', 'public.solicitar_contrato_cotizacion(bigint, uuid)', 'execute'))
  union all select 5, 'solo service_role ejecuta el overload de 3 argumentos (permisos preservados)',
         (select has_function_privilege('service_role', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('authenticated', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('anon', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute'))::text, 'true',
         (select has_function_privilege('service_role', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('authenticated', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute')
         and not has_function_privilege('anon', 'public.solicitar_contrato_cotizacion(bigint, uuid, text)', 'execute'))
  union all select 6, 'el overload de 3 argumentos sigue SIN default en p_mensaje (377 intacta)',
         (not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3 and proargdefaults is not null))::text, 'true',
         not exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3 and proargdefaults is not null)
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then '378 CON FALLAS' else '378 CORRECTA' end
order by 1;
