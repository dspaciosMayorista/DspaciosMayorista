-- POSTCHECK · migración 360 (matriz de Programas: modalidad "Precio de venta
-- del proveedor") — SOLO LECTURA. Correr justo DESPUÉS de aplicar la 360 y
-- ANTES de desplegar el código. Transacción READ ONLY + ROLLBACK. Cualquier
-- 'FALLA' = no desplegar el código.
begin;
set transaction read only;

with chequeos(orden, chequeo, ok) as (
  values
  (1, 'programas.modo_precio_matriz: text NOT NULL default ''neto'', CHECK en (neto, pvp_proveedor)',
      (select is_nullable = 'NO' and column_default = '''neto''::text' from information_schema.columns
        where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz')
      and exists (select 1 from pg_constraint where conname = 'programas_modo_precio_matriz_check')),
  (2, 'programa_precios.pvp_proveedor: numeric NULLABLE, CHECK no negativo',
      (select is_nullable = 'YES' and data_type = 'numeric' from information_schema.columns
        where table_schema = 'public' and table_name = 'programa_precios' and column_name = 'pvp_proveedor')
      and exists (select 1 from pg_constraint where conname = 'programa_precios_pvp_proveedor_no_negativo')),
  (3, 'ningún programa existente quedó en una modalidad distinta de ''neto'' (comportamiento histórico preservado)',
      (not exists (select 1 from public.programas where modo_precio_matriz is distinct from 'neto'))),
  (4, 'ninguna fila de programa_precios trae pvp_proveedor todavía (columna recién creada, nadie la ha llenado)',
      (not exists (select 1 from public.programa_precios where pvp_proveedor is not null))),
  (5, 'la 355 (programa_crear_venta_b2b_atomica / registrar_comision_b2b_programa) sigue intacta — esta migración no la toca',
      (select to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)') is not null)
      and (select to_regprocedure('public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)') is not null)
      and (select to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null)),
  (6, 'programa_guardar_matriz_atomica existe, es SECURITY DEFINER y solo authenticated puede ejecutarla (ni anon ni public)',
      (select p.prosecdef from pg_proc p where p.oid = to_regprocedure('public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)'))
      and has_function_privilege('authenticated', 'public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)', 'execute')
      and not has_function_privilege('anon', 'public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)', 'execute'))
)
select orden, chequeo, ok, case when ok then 'OK' else 'FALLA' end as estado
  from chequeos
 order by orden;

select case when (select bool_and(ok) from (values
         ((select is_nullable = 'NO' and column_default = '''neto''::text' from information_schema.columns
            where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz')
          and exists (select 1 from pg_constraint where conname = 'programas_modo_precio_matriz_check')),
         ((select is_nullable = 'YES' and data_type = 'numeric' from information_schema.columns
            where table_schema = 'public' and table_name = 'programa_precios' and column_name = 'pvp_proveedor')
          and exists (select 1 from pg_constraint where conname = 'programa_precios_pvp_proveedor_no_negativo')),
         ((not exists (select 1 from public.programas where modo_precio_matriz is distinct from 'neto'))),
         ((not exists (select 1 from public.programa_precios where pvp_proveedor is not null))),
         ((select to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)') is not null)
          and (select to_regprocedure('public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)') is not null)
          and (select to_regprocedure('public.registrar_comision_b2b_reserva(text,bigint)') is not null))
       ) as t(ok))
       then 'CORRECTA' else 'FALLA' end as veredicto;

rollback;
