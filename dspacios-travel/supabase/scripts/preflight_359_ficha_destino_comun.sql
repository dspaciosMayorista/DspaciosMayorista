-- Preflight 359 (solo lectura, UNA consulta; columna estado por control). Esperado: ningún REVISAR/FALLA antes de aplicar.
select n, control, actual, esperado,
       case when estado_sql then 'OK' else coalesce(fallo, 'FALLA') end as estado
from (
  select 1 as n, 'web_paginas/web_secciones presentes (079)' as control,
         (to_regclass('public.web_paginas') is not null and to_regclass('public.web_secciones') is not null)::text as actual,
         'true' as esperado,
         (to_regclass('public.web_paginas') is not null and to_regclass('public.web_secciones') is not null) as estado_sql, null::text as fallo
  union all select 2, 'mi_rol() presente (005/140)',
         (to_regprocedure('public.mi_rol()') is not null)::text, 'true',
         to_regprocedure('public.mi_rol()') is not null, null
  union all select 3, 'web_paginas.ficha_destino_activa NO existe todavía (0 = primera vez, 1 = reaplicación idempotente)',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'web_paginas' and column_name = 'ficha_destino_activa')::text, '0 o 1',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'web_paginas' and column_name = 'ficha_destino_activa') in (0, 1), null
  union all select 4, 'guardar_ficha_destino ya presente (0 = primera vez, 1 = reaplicación idempotente)',
         (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'guardar_ficha_destino')::text, '0 o 1',
         (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'guardar_ficha_destino') in (0, 1), null
  union all select 5, 'páginas tipo=''destino'' hoy (informativo; ninguna se toca)',
         (select count(*) from public.web_paginas where tipo = 'destino')::text, 'cualquiera', true, null
  union all select 6, 'de esas, cuántas tienen hero/plan/texto ya montados (informativo: candidatas naturales al piloto)',
         (select count(*) from (
            select pagina_id from public.web_secciones where tipo in ('hero','plan','texto') group by pagina_id having count(distinct tipo) = 3
          ) q)::text, 'cualquiera', true, null
  union all select 7, 'transacciones abiertas sin actividad > 1 min (retendrían el candado del ALTER TABLE/CREATE OR REPLACE FUNCTION)',
         (select count(*) from pg_stat_activity where state = 'idle in transaction' and now() - state_change > interval '1 minute')::text, '0',
         (select count(*) from pg_stat_activity where state = 'idle in transaction' and now() - state_change > interval '1 minute') = 0, 'REVISAR'
) q order by n;
