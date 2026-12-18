-- PREFLIGHT · migración 363 (la reversión automática de un contrato a medias deja de chocar con la guarda de identidad de la 284) — SOLO LECTURA.
-- UNA sola consulta: pégala completa en el editor SQL de Supabase. Devuelve una fila por control con
-- control · observado · esperado · veredicto, y al final el VEREDICTO GLOBAL.
-- BLOQUEA = si falla, no apliques la 363. INFO = te informa, no bloquea.
with f as (
  select to_regprocedure('public.revertir_contrato_incompleto(text,text)') as rev,
         to_regclass('public.contrato_condiciones') as cond,
         to_regprocedure('public.contrato_verificar_identidad(text,boolean)') as guarda
), src as (
  select (select prosrc from pg_proc where oid = f.rev) as rev_src from f
), hijas as (  -- tablas con FK ON DELETE CASCADE hacia ventas: las que la reversión de la 210 NO borra explícitamente y que caen en cascada
  select c.relname::text as tabla
    from pg_constraint k
    join pg_class c on c.oid = k.conrelid
    join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
   where k.contype = 'f' and k.confrelid = 'public.ventas'::regclass and k.confdeltype = 'c' and cardinality(k.conkey) = 1
     and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'trg_contrato_guarda' and not t.tgisinternal)
), c(orden, control, observado, esperado, nivel, ok) as (
  select 1, 'revertir_contrato_incompleto(text,text) existe (migraciones 172/210)', case when f.rev is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', f.rev is not null from f
  union all select 2, 'contrato_condiciones existe (migración 164)', case when f.cond is not null then 'presente' else 'ausente' end, 'presente', 'BLOQUEA', f.cond is not null from f
  union all select 3, 'INFO: guarda de identidad (284) instalada',
         case when f.guarda is not null then 'instalada' else 'no instalada (la 363 igual es segura)' end, 'instalada', 'INFO', f.guarda is not null from f
  union all select 4, 'INFO: hijas con guarda que caen en cascada al borrar la venta (las que hoy abortan la reversión)',
         coalesce((select count(*)::text || ' (' || string_agg(tabla, ', ' order by tabla) || ')' from hijas), '0'), 'cualquiera', 'INFO', true
  union all select 5, 'HISTORIAL: ¿la 363 ya está aplicada? (la función borra las hijas en cascada de forma explícita)',
         case when s.rev_src like '%v_fk%' then 'YA APLICADA' else 'no aplicada' end, 'no aplicada', 'INFO',
         coalesce(s.rev_src, '') not like '%v_fk%' from src s
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto
  from c
union all
select 99, 'VEREDICTO GLOBAL',
       (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan',
       '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'NO APLICAR'
            when exists (select 1 from c where orden = 5 and not ok) then 'YA APLICADA (no repetir)'
            else 'LISTA PARA APLICAR' end
order by 1;
