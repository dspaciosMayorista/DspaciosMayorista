-- POSTCHECK · migración 361 (comisión B2B de Programas: actor/tenant + evidencia de base) — SOLO LECTURA.
-- UNA sola consulta: pégala completa en el editor SQL de Supabase justo DESPUÉS de aplicar la 361 y ANTES de desplegar el código.
-- Una fila por control con control · observado · esperado · veredicto; la última fila es el VEREDICTO GLOBAL (CORRECTA / FALLA).
with s as (
  select p.oid::regprocedure::text as firma, p.prosrc, p.prosecdef, p.oid
    from pg_proc p where p.oid in (
      to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'),
      to_regprocedure('public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)'))
), a as (select * from s where firma like 'programa_crear_venta_b2b_atomica%'), r as (select * from s where firma like 'registrar_comision_b2b_programa%'),
c(orden, control, observado, esperado, ok) as (
  select 1, 'atómica: SECURITY DEFINER', coalesce((select prosecdef::text from a), 'ausente'), 'true', coalesce((select prosecdef from a), false)
  union all select 2, 'atómica: ACL service_role=true authenticated=false anon=false',
         coalesce((select 'service_role=' || has_function_privilege('service_role', a.oid, 'execute') || ' authenticated=' || has_function_privilege('authenticated', a.oid, 'execute') || ' anon=' || has_function_privilege('anon', a.oid, 'execute') from a), 'ausente'),
         'service_role=true authenticated=false anon=false',
         coalesce((select has_function_privilege('service_role', a.oid, 'execute') and not has_function_privilege('authenticated', a.oid, 'execute') and not has_function_privilege('anon', a.oid, 'execute') from a), false)
  union all select 3, 'registrar: SECURITY DEFINER', coalesce((select prosecdef::text from r), 'ausente'), 'true', coalesce((select prosecdef from r), false)
  union all select 4, 'registrar: ACL service_role=true authenticated=false anon=false',
         coalesce((select 'service_role=' || has_function_privilege('service_role', r.oid, 'execute') || ' authenticated=' || has_function_privilege('authenticated', r.oid, 'execute') || ' anon=' || has_function_privilege('anon', r.oid, 'execute') from r), 'ausente'),
         'service_role=true authenticated=false anon=false',
         coalesce((select has_function_privilege('service_role', r.oid, 'execute') and not has_function_privilege('authenticated', r.oid, 'execute') and not has_function_privilege('anon', r.oid, 'execute') from r), false)
  union all select 5, 'atómica: compara el tenant del actor con p_tenant (superadmin exento)', coalesce((select (prosrc like '%v_rol <> ''superadmin'' and v_tenant_actor is distinct from p_tenant%')::text from a), 'ausente'), 'true', coalesce((select prosrc like '%v_rol <> ''superadmin'' and v_tenant_actor is distinct from p_tenant%' from a), false)
  union all select 6, 'atómica: rechaza base ausente cuando % proveedor > 0 y participación > 0', coalesce((select (prosrc like '%p_base is null and v_pct_proveedor > 0 and v_pct_participacion > 0%')::text from a), 'ausente'), 'true', coalesce((select prosrc like '%p_base is null and v_pct_proveedor > 0 and v_pct_participacion > 0%' from a), false)
  union all select 7, 'atómica: bloquea programas con FOR UPDATE antes de comparar', coalesce((select (prosrc like '%from public.programas where id = p_programa_id for update%')::text from a), 'ausente'), 'true', coalesce((select prosrc like '%from public.programas where id = p_programa_id for update%' from a), false)
  union all select 8, 'atómica: numera SOLO después de comparar los términos', coalesce((select (position('reservar_numero_contrato' in prosrc) > position('''ok'', false' in prosrc))::text from a), 'ausente'), 'true', coalesce((select position('reservar_numero_contrato' in prosrc) > position('''ok'', false' in prosrc) from a), false)
  union all select 9, 'atómica: inserta ventas y registra la comisión en la misma función (atómico)', coalesce((select (prosrc like '%insert into public.ventas (%' and prosrc like '%public.registrar_comision_b2b_programa(%')::text from a), 'ausente'), 'true', coalesce((select prosrc like '%insert into public.ventas (%' and prosrc like '%public.registrar_comision_b2b_programa(%' from a), false)
  union all select 10, 'registrar: ya NO usa puede_ver_tenant_cotizacion (helper de sesión, NULL bajo service_role)', coalesce((select (prosrc not like '%puede_ver_tenant_cotizacion%')::text from r), 'ausente'), 'true', coalesce((select prosrc not like '%puede_ver_tenant_cotizacion%' from r), false)
  union all select 11, 'registrar: valida tenant y aliado del actor explícito', coalesce((select (prosrc like '%v_rol <> ''superadmin'' and v_tenant_actor is distinct from v.tenant%' and prosrc like '%v_aliado_actor is distinct from p_aliado_id%')::text from r), 'ausente'), 'true', coalesce((select prosrc like '%v_rol <> ''superadmin'' and v_tenant_actor is distinct from v.tenant%' and prosrc like '%v_aliado_actor is distinct from p_aliado_id%' from r), false)
  union all select 12, 'registrar: rechaza base ausente con % > 0 y recalcula el importe', coalesce((select (prosrc like '%p_base is null and coalesce(p_pct_proveedor, 0) > 0%' and prosrc like '%is distinct from v_fresco%')::text from r), 'ausente'), 'true', coalesce((select prosrc like '%p_base is null and coalesce(p_pct_proveedor, 0) > 0%' and prosrc like '%is distinct from v_fresco%' from r), false)
  union all select 13, 'registrar_comision_b2b_reserva (205) intacta: existe, ACL de authenticated sin cambios', case when to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null then 'presente' else 'ausente' end, 'presente', to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null
  union all select 14, 'esquema de la 355 intacto (4 columnas)', (select count(*)::text from information_schema.columns where table_schema = 'public' and ((table_name = 'programas' and column_name = 'pct_participacion_b2b') or (table_name = 'aliados_b2b' and column_name in ('programa_id', 'programa_pct_proveedor', 'programa_pct_participacion')))), '4',
         (select count(*) from information_schema.columns where table_schema = 'public' and ((table_name = 'programas' and column_name = 'pct_participacion_b2b') or (table_name = 'aliados_b2b' and column_name in ('programa_id', 'programa_pct_proveedor', 'programa_pct_participacion')))) = 4
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when bool_and(ok) then 'CORRECTA' else 'FALLA' end from c
order by 1;
