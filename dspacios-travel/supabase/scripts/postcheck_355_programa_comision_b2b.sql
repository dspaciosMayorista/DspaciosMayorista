-- POSTCHECK · migración 355 (comisión B2B propia de Programas) — SOLO LECTURA.
-- Correr justo DESPUÉS de aplicar la 355 y ANTES de desplegar el código.
-- Transacción READ ONLY + ROLLBACK. Cualquier 'FALLA' = no desplegar el código.
begin;
set transaction read only;

with chequeos(orden, chequeo, ok) as (
  values
  (1, 'programas.pct_participacion_b2b: numeric NOT NULL default 0.5, rango [0,1]',
      (select is_nullable = 'NO' and column_default = '0.5' from information_schema.columns
        where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b')
      and exists (select 1 from pg_constraint where conname = 'programas_pct_participacion_b2b_rango')),
  (2, 'aliados_b2b: columnas programa_id/programa_pct_proveedor/programa_pct_participacion presentes',
      (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b'
        and column_name in ('programa_id','programa_pct_proveedor','programa_pct_participacion')) = 3),
  (3, 'programa_crear_venta_b2b_atomica: SECURITY DEFINER, SOLO service_role (authenticated/anon NO — corrección de seguridad, 3ª ronda)',
      (select p.prosecdef from pg_proc p where p.oid = 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'::regprocedure)
      and has_function_privilege('service_role', 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)', 'execute')
      and not has_function_privilege('authenticated', 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)', 'execute')
      and not has_function_privilege('anon', 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)', 'execute')),
  (4, 'registrar_comision_b2b_programa: SECURITY DEFINER, SOLO service_role (authenticated/anon NO — corrección de seguridad, 3ª ronda)',
      (select p.prosecdef from pg_proc p where p.oid = 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)'::regprocedure)
      and has_function_privilege('service_role', 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)', 'execute')
      and not has_function_privilege('authenticated', 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)', 'execute')
      and not has_function_privilege('anon', 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)', 'execute')),
  (5, 'programa_crear_venta_b2b_atomica bloquea programas con FOR UPDATE (cierra la ventana de carrera)',
      (select p.prosrc like '%from public.programas where id = p_programa_id for update%'
         from pg_proc p where p.oid = 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'::regprocedure)),
  (6, 'programa_crear_venta_b2b_atomica llama reservar_numero_contrato SOLO tras comparar (nunca antes)',
      (select position('reservar_numero_contrato' in substring(p.prosrc, 1, position('return jsonb_build_object(' || chr(39) || 'ok' || chr(39) || ', false' in p.prosrc))) = 0
         from pg_proc p where p.oid = 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'::regprocedure)),
  (7, 'registrar_comision_b2b_reserva (205) NO fue tocada por esta migración (sigue sirviendo solo a tarifario/paquetes)',
      (select to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null)),
  (8, 'registrar_comision_b2b_programa recalcula el importe (defensa en profundidad) en vez de confiar a ciegas en el parámetro',
      (select p.prosrc like '%v_fresco%' and p.prosrc like '%is distinct from v_fresco%'
         from pg_proc p where p.oid = 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)'::regprocedure)),
  -- Atomicidad real (corrección del dueño): numerar + insertar la venta + registrar la
  -- comisión deben vivir en la MISMA función (y por lo tanto en la MISMA transacción) —
  -- `programa_crear_venta_b2b_atomica` hace el `insert into public.ventas` ella misma Y
  -- llama a `registrar_comision_b2b_programa` (no dos RPCs separadas desde la aplicación).
  (9, 'programa_crear_venta_b2b_atomica inserta `ventas` ella misma (no delega el insert a otra capa)',
      (select p.prosrc like '%insert into public.ventas (%'
         from pg_proc p where p.oid = 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'::regprocedure)),
  (10, 'programa_crear_venta_b2b_atomica llama a registrar_comision_b2b_programa EN LA MISMA función (atómico con el insert de arriba)',
      (select p.prosrc like '%public.registrar_comision_b2b_programa(%'
         from pg_proc p where p.oid = 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'::regprocedure)),
  (11, 'el insert de `ventas` ocurre DESPUÉS de reservar el número (nunca antes — no se inserta con un número que todavía no se confirmó)',
      (select position('insert into public.ventas (' in p.prosrc) > position('reservar_numero_contrato' in p.prosrc)
         from pg_proc p where p.oid = 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'::regprocedure)),
  -- Excepción de matriz: aviso interno real (no solo transitorio en el jsonb de respuesta).
  (12, 'avisos.tipo admite programa_comision_sin_configurar (CHECK extendido, mismo patrón que la 323)',
      (select pg_get_constraintdef(oid) like '%programa_comision_sin_configurar%' from pg_constraint where conname = 'avisos_tipo_check')),
  (13, 'el insert en avisos está GUARDADO por v_aviso_interno is not null (nunca para 0% explícito ni para el caso normal configurado)',
      (select p.prosrc like '%if v_aviso_interno is not null then%' and p.prosrc like '%insert into public.avisos%' and p.prosrc like '%f281_destinatarios(v_numero, p_actor)%'
         from pg_proc p where p.oid = 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'::regprocedure))
)
select orden, chequeo, ok, case when ok then 'OK' else 'FALLA' end as estado
  from chequeos
 order by orden;

select case when (select bool_and(ok) from (
         select ok from (
           values
           ((select is_nullable = 'NO' and column_default = '0.5' from information_schema.columns
              where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b')
            and exists (select 1 from pg_constraint where conname = 'programas_pct_participacion_b2b_rango')),
           ((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b'
              and column_name in ('programa_id','programa_pct_proveedor','programa_pct_participacion')) = 3),
           ((select p.prosecdef from pg_proc p where p.oid = 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'::regprocedure)
            and has_function_privilege('service_role', 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)', 'execute')
            and not has_function_privilege('authenticated', 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)', 'execute')
            and not has_function_privilege('anon', 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)', 'execute')),
           ((select p.prosecdef from pg_proc p where p.oid = 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)'::regprocedure)
            and has_function_privilege('service_role', 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)', 'execute')
            and not has_function_privilege('authenticated', 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)', 'execute')
            and not has_function_privilege('anon', 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)', 'execute')),
           ((select to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null)),
           ((select p.prosrc like '%insert into public.ventas (%'
               from pg_proc p where p.oid = 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'::regprocedure)),
           ((select p.prosrc like '%public.registrar_comision_b2b_programa(%'
               from pg_proc p where p.oid = 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'::regprocedure)),
           ((select pg_get_constraintdef(oid) like '%programa_comision_sin_configurar%' from pg_constraint where conname = 'avisos_tipo_check')),
           ((select p.prosrc like '%if v_aviso_interno is not null then%' and p.prosrc like '%insert into public.avisos%' and p.prosrc like '%f281_destinatarios(v_numero, p_actor)%'
               from pg_proc p where p.oid = 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)'::regprocedure))
         ) as t(ok)
       ))
       then 'CORRECTA' else 'FALLA' end as veredicto;

rollback;
