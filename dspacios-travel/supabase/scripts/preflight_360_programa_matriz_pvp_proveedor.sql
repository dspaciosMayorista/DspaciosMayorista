-- PREFLIGHT · migración 360 (matriz de Programas: modalidad "Precio de venta del proveedor") — SOLO LECTURA, UNA consulta
-- (control · observado · esperado · veredicto). Pégala completa ANTES de aplicar la 360. También informa si la 360 YA está aplicada (historial).
with c(orden, control, observado, esperado, nivel, ok) as (
  select 1, 'existen programas y programa_precios', case when to_regclass('public.programas') is not null and to_regclass('public.programa_precios') is not null then 'presentes' else 'ausentes' end, 'presentes', 'BLOQUEA', to_regclass('public.programas') is not null and to_regclass('public.programa_precios') is not null
  union all select 2, '355 aplicada: regla_comisionable_pct_comision, pct_participacion_b2b, regla_comisionable_modo y _valor existen en programas',
         (select count(*)::text from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name in ('regla_comisionable_pct_comision', 'pct_participacion_b2b', 'regla_comisionable_modo', 'regla_comisionable_valor')), '4', 'BLOQUEA',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name in ('regla_comisionable_pct_comision', 'pct_participacion_b2b', 'regla_comisionable_modo', 'regla_comisionable_valor')) = 4
  union all select 3, 'HISTORIAL: ¿la 360 ya está aplicada? (programas.modo_precio_matriz / programa_precios.pvp_proveedor)',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz')
                   or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programa_precios' and column_name = 'pvp_proveedor') then 'YA APLICADA (objetos presentes)' else 'no aplicada' end,
         'no aplicada', 'INFO',
         not (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz')
           or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programa_precios' and column_name = 'pvp_proveedor'))
)
select orden, control, observado, esperado, case when ok then 'OK' when nivel = 'BLOQUEA' then 'FALLA' else 'REVISAR' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where nivel = 'BLOQUEA' and not ok) from c)::text || ' control(es) bloqueante(s) fallan', '0',
       case when exists (select 1 from c where nivel = 'BLOQUEA' and not ok) then 'NO APLICAR'
            when exists (select 1 from c where orden = 3 and not ok) then 'YA APLICADA (no repetir)'
            else 'LISTA PARA APLICAR' end
order by 1;
