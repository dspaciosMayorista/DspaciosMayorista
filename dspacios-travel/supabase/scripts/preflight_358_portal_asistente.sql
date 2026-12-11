-- ─────────────────────────────────────────────────────────────────────────────
-- PREFLIGHT 358 · Primer corte del asistente del Portal B2B. SOLO LECTURA, UNA sola consulta.
-- La numeración (que el 358 siga libre) se confirma con `ls supabase/migrations | sort | tail`
-- en la rama que se fusione. Pegar completo en el editor SQL de Supabase ANTES de correr la 358.
-- ─────────────────────────────────────────────────────────────────────────────
with controles as (
  select 1 as orden, 'tablas nuevas ya existentes' as control,
         (select count(*)::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r'
             and c.relname in ('portal_faq', 'portal_asistente_conversaciones', 'portal_asistente_mensajes')) as valor,
         '0' as esperado
  union all
  select 2, 'funcion mi_rol()/mi_tenant() existen',
         (select count(*)::text from pg_proc p join pg_namespace n on p.pronamespace = n.oid
            where n.nspname = 'public' and p.proname in ('mi_rol', 'mi_tenant')),
         '2'
  union all
  select 3, 'public.usuarios.id es uuid',
         coalesce((select data_type from information_schema.columns where table_schema = 'public' and table_name = 'usuarios' and column_name = 'id'), 'NO EXISTE'),
         'uuid'
),
evaluado as (
  select orden, control, valor, esperado, case when valor = esperado then 'OK' else 'REVISAR' end as estado from controles
)
select orden, control, valor, esperado, estado from evaluado
union all
select 99, 'RESUMEN', count(*) filter (where estado <> 'OK')::text || ' control(es) por revisar', '0',
       case when count(*) filter (where estado <> 'OK') = 0 then 'PREFLIGHT_OK' else 'PREFLIGHT_REVISAR' end
from evaluado
order by orden;
