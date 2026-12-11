-- ─────────────────────────────────────────────────────────────────────────────
-- POSTCHECK 358 · Primer corte del asistente del Portal B2B. SOLO LECTURA, UNA sola consulta.
-- Pegar completo en el editor SQL de Supabase DESPUÉS de correr la 358.
-- ─────────────────────────────────────────────────────────────────────────────
with t(tabla) as (values ('portal_faq'), ('portal_asistente_conversaciones'), ('portal_asistente_mensajes')),
-- Funciones que la sesión del aliado SÍ debe poder ejecutar (service_role NO las necesita).
fn_authenticated(nombre, firma) as (values
  ('portal_faq_revisar', 'bigint, boolean'),
  ('portal_asistente_elegible_b2b', ''),
  ('portal_asistente_mi_tenant_b2b', ''),
  ('portal_asistente_abrir', ''),
  ('portal_asistente_enviar_cliente', 'bigint, text'),
  ('portal_asistente_pedir_asesor', 'bigint'),
  ('portal_asistente_tomar', 'bigint'),
  ('portal_asistente_responder_asesor', 'bigint, text'),
  ('portal_asistente_cerrar', 'bigint')
),
-- La única función RESERVADA al backend: ninguna sesión humana la ejecuta.
fn_backend(nombre, firma) as (values
  ('portal_asistente_responder_bot', 'bigint, text, text, text')
),
fn_todas(nombre, firma) as (table fn_authenticated union all table fn_backend),
controles as (
  select 10 as orden, 'tabla existe: ' || t.tabla as control,
         (select count(*)::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname = t.tabla) as valor,
         '1' as esperado
  from t
  union all
  select 20, 'RLS activa: ' || t.tabla,
         coalesce((select c.relrowsecurity::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = t.tabla), 'NO EXISTE'),
         'true'
  from t
  union all
  -- anon jamás tiene privilegio de tabla sobre ninguna de las tres.
  select 30, 'privilegios de anon sobre ' || t.tabla,
         coalesce((select string_agg(p.priv, ', ') from unnest(array['SELECT','INSERT','UPDATE','DELETE']) p(priv)
                     where has_table_privilege('anon', 'public.' || t.tabla, p.priv)), 'ninguno'),
         'ninguno'
  from t
  union all
  -- authenticated SÍ lee las dos tablas directo (la policy decide qué filas) pero nunca escribe.
  select 25, 'privilegio SELECT de authenticated: conversaciones',
         has_table_privilege('authenticated', 'public.portal_asistente_conversaciones', 'SELECT')::text, 'true'
  union all
  select 26, 'privilegio SELECT de authenticated: mensajes',
         has_table_privilege('authenticated', 'public.portal_asistente_mensajes', 'SELECT')::text, 'true'
  union all
  -- authenticated NUNCA escribe conversaciones/mensajes directo (solo por RPC); SÍ puede
  -- select/insert en portal_faq (alta de pendientes) pero nunca update/delete.
  select 31, 'privilegios de escritura directa de authenticated: conversaciones',
         coalesce((select string_agg(p.priv, ', ') from unnest(array['INSERT','UPDATE','DELETE']) p(priv)
                     where has_table_privilege('authenticated', 'public.portal_asistente_conversaciones', p.priv)), 'ninguno'),
         'ninguno'
  union all
  select 32, 'privilegios de escritura directa de authenticated: mensajes',
         coalesce((select string_agg(p.priv, ', ') from unnest(array['INSERT','UPDATE','DELETE']) p(priv)
                     where has_table_privilege('authenticated', 'public.portal_asistente_mensajes', p.priv)), 'ninguno'),
         'ninguno'
  union all
  select 33, 'authenticated NO puede update/delete portal_faq',
         coalesce((select string_agg(p.priv, ', ') from unnest(array['UPDATE','DELETE']) p(priv)
                     where has_table_privilege('authenticated', 'public.portal_faq', p.priv)), 'ninguno'),
         'ninguno'
  union all
  -- `portal_asistente_conversaciones.crm_lead_id` existe y referencia a crm_leads(id).
  select 34, 'columna crm_lead_id existe',
         (select count(*)::text from information_schema.columns where table_schema = 'public' and table_name = 'portal_asistente_conversaciones' and column_name = 'crm_lead_id'),
         '1'
  union all
  select 35, 'FK crm_lead_id -> crm_leads(id)',
         (select count(*)::text from pg_constraint k
            join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
           where k.conrelid = to_regclass('public.portal_asistente_conversaciones') and k.contype = 'f'
             and k.confrelid = to_regclass('public.crm_leads') and a.attname = 'crm_lead_id'),
         '1'
  union all
  -- Todas las funciones (backend incluida) existen y son SECURITY DEFINER.
  select 40, 'funcion existe: ' || fn.nombre,
         (select count(*)::text from pg_proc p join pg_namespace n on p.pronamespace = n.oid where n.nspname = 'public' and p.proname = fn.nombre),
         '1'
  from fn_todas fn
  union all
  select 41, 'SECURITY DEFINER: ' || fn.nombre,
         coalesce((select bool_and(p.prosecdef) from pg_proc p join pg_namespace n on p.pronamespace = n.oid where n.nspname = 'public' and p.proname = fn.nombre)::text, 'NO EXISTE'),
         'true'
  from fn_todas fn
  union all
  -- anon NUNCA ejecuta ninguna (ni las de la sesión del aliado ni la del backend).
  select 43, 'EXECUTE de anon (debe ser ninguno): ' || fn.nombre,
         has_function_privilege('anon', 'public.' || fn.nombre || '(' || fn.firma || ')', 'EXECUTE')::text,
         'false'
  from fn_todas fn
  union all
  -- authenticated SÍ ejecuta las de la sesión del aliado.
  select 42, 'EXECUTE de authenticated: ' || fn.nombre,
         has_function_privilege('authenticated', 'public.' || fn.nombre || '(' || fn.firma || ')', 'EXECUTE')::text,
         'true'
  from fn_authenticated fn
  union all
  -- authenticated NUNCA ejecuta la reservada al backend (la corrección de esta ronda).
  select 44, 'EXECUTE de authenticated sobre la reservada al backend (debe ser ninguno): ' || fn.nombre,
         has_function_privilege('authenticated', 'public.' || fn.nombre || '(' || fn.firma || ')', 'EXECUTE')::text,
         'false'
  from fn_backend fn
  union all
  -- service_role SÍ ejecuta la reservada al backend.
  select 45, 'EXECUTE de service_role sobre la reservada al backend: ' || fn.nombre,
         has_function_privilege('service_role', 'public.' || fn.nombre || '(' || fn.firma || ')', 'EXECUTE')::text,
         'true'
  from fn_backend fn
  union all
  -- Índice de unicidad: una sola conversación activa por usuario.
  select 50, 'indice de conversacion activa unica',
         (select count(*)::text from pg_indexes where schemaname = 'public' and indexname = 'uq_portal_asistente_conv_activa'),
         '1'
  union all
  -- Ninguna policy abre portal_asistente_* a un usuario sin relación con la fila (comprobación
  -- estructural: cuenta de policies de select, deben ser exactamente las esperadas, ni más ni menos).
  select 60, 'policies de select: portal_asistente_conversaciones',
         (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'portal_asistente_conversaciones' and cmd = 'SELECT'),
         '1'
  union all
  select 61, 'policies de select: portal_asistente_mensajes',
         (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'portal_asistente_mensajes' and cmd = 'SELECT'),
         '1'
),
evaluado as (
  select orden, control, valor, esperado, case when valor = esperado then 'OK' else 'REVISAR' end as estado from controles
)
select orden, control, valor, esperado, estado from evaluado
union all
select 999, 'RESUMEN', count(*) filter (where estado <> 'OK')::text || ' control(es) por revisar', '0',
       case when count(*) filter (where estado <> 'OK') = 0 then 'VERIFICACION_OK' else 'VERIFICACION_REVISAR' end
from evaluado
order by orden, control;
