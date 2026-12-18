-- POSTCHECK · migración 355 (comisión B2B propia de Programas) — SOLO LECTURA, UNA consulta (control · observado · esperado · veredicto).
-- Pégala completa justo DESPUÉS de aplicar la 355 y ANTES de desplegar el código. Los controles de ACL/atomicidad siguen valiendo con la 361 aplicada;
-- las mejoras de la 361 (actor/tenant, base ausente) las verifica postcheck_361.
with a as (select prosrc, prosecdef, oid from pg_proc where oid = to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)')),
     r as (select prosrc, prosecdef, oid from pg_proc where oid = to_regprocedure('public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)')),
c(orden, control, ok) as (
  select 1, 'programas.pct_participacion_b2b: NOT NULL, default 0.5, rango [0,1]',
         coalesce((select is_nullable = 'NO' and column_default = '0.5' from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b'), false)
         and exists (select 1 from pg_constraint where conname = 'programas_pct_participacion_b2b_rango')
  union all select 2, 'aliados_b2b: programa_id / programa_pct_proveedor / programa_pct_participacion presentes',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name in ('programa_id','programa_pct_proveedor','programa_pct_participacion')) = 3
  union all select 3, 'atómica: SECURITY DEFINER y SOLO service_role ejecuta (authenticated/anon no)', coalesce((select prosecdef from a), false)
         and coalesce((select has_function_privilege('service_role', a.oid, 'execute') and not has_function_privilege('authenticated', a.oid, 'execute') and not has_function_privilege('anon', a.oid, 'execute') from a), false)
  union all select 4, 'registrar: SECURITY DEFINER y SOLO service_role ejecuta (authenticated/anon no)', coalesce((select prosecdef from r), false)
         and coalesce((select has_function_privilege('service_role', r.oid, 'execute') and not has_function_privilege('authenticated', r.oid, 'execute') and not has_function_privilege('anon', r.oid, 'execute') from r), false)
  union all select 5, 'atómica bloquea programas con FOR UPDATE (cierra la ventana de carrera)', coalesce((select prosrc like '%from public.programas where id = p_programa_id for update%' from a), false)
  union all select 6, 'atómica numera SOLO después de comparar (reservar_numero_contrato aparece después del retorno ok:false)', coalesce((select position('reservar_numero_contrato' in prosrc) > position('''ok'', false' in prosrc) from a), false)
  union all select 7, 'atómica inserta ventas y llama a registrar en la MISMA función (atómico), el insert después de numerar', coalesce((select prosrc like '%insert into public.ventas (%' and prosrc like '%public.registrar_comision_b2b_programa(%' and position('insert into public.ventas (' in prosrc) > position('reservar_numero_contrato' in prosrc) from a), false)
  union all select 8, 'registrar recalcula el importe (v_fresco) en vez de confiar en el parámetro', coalesce((select prosrc like '%v_fresco%' and prosrc like '%is distinct from v_fresco%' from r), false)
  union all select 9, 'avisos.tipo admite programa_comision_sin_configurar', coalesce((select pg_get_constraintdef(oid) like '%programa_comision_sin_configurar%' from pg_constraint where conname = 'avisos_tipo_check'), false)
  union all select 10, 'el aviso interno solo se inserta si v_aviso_interno no es nulo (nunca para 0 % explícito)', coalesce((select prosrc like '%if v_aviso_interno is not null then%' and prosrc like '%insert into public.avisos%' and prosrc like '%f281_destinatarios(v_numero, p_actor)%' from a), false)
  union all select 11, 'registrar_comision_b2b_reserva (205) intacta: existe', to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null
  union all select 12, 'avisos_tipo_check conserva los tipos de las funciones aplicadas (cotizacion_publica si 340, compra_por_vencer si 343) y de toda fila existente', coalesce((select (case when to_regprocedure('public.avisar_cotizacion_publica(bigint)') is not null then def like '%cotizacion_publica%' else true end) and (case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'avisos' and column_name = 'compra_fin') then def like '%compra_por_vencer%' else true end) and not exists (select 1 from public.avisos a where position(quote_literal(a.tipo) in def) = 0) from (select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'public.avisos'::regclass and conname = 'avisos_tipo_check') k), false)
)
select orden, control, case when ok then 'cumple' else 'NO cumple' end as observado, 'cumple' as esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when bool_and(ok) then 'CORRECTA' else 'FALLA' end from c
order by 1;
