-- Postcheck 354 — SOLO LECTURA, UNA sola consulta. Ejecutar DESPUÉS de aplicar la migración 354.
-- Cada fila es un control con su estado (OK / FALLÓ); el VEREDICTO agrega TODAS: «CORRECTA» solo si ninguna falló, y si alguna falla nombra cuáles y cuántas.
-- Los md5 de los 8 cuerpos son los «después» que la propia migración 354 lleva dentro (`pruebas/soportesPreflight463.test.ts` falla si dejan de coincidir): comprueban que lo instalado
-- es EXACTAMENTE lo que la 354 dejó (no una versión distinta, anterior o editada a mano), y los permisos/disparadores/restricciones comprueban que los controles de integridad siguen puestos.
with
fn(funcion, firma, despues_md5) as (values
  ('soporte_rechazar',              'public.soporte_rechazar(bigint,uuid,text)',                         '277c76e9558c2c4964fb46a2af8b1d85'),
  ('soporte_corregir',              'public.soporte_corregir(bigint,uuid,text,text,text,bigint,text)',   '57840e47b4c86daa7c98a28e6012ac63'),
  ('soporte_retirar',               'public.soporte_retirar(bigint,uuid,text)',                          '1eb7d11f736dbc7117cc1c857a093a7b'),
  ('soporte_reemplazar',            'public.soporte_reemplazar(bigint,uuid,text,text,text,bigint,text)', '68f1a7b6e8062523e149720f546d93b2'),
  ('soporte_rechazo_aviso_reclamar','public.soporte_rechazo_aviso_reclamar(bigint)',                     'c189227ee1168cc66a826d5da0450533'),
  ('soporte_rechazo_aviso_cerrar',  'public.soporte_rechazo_aviso_cerrar(bigint,text,integer,text)',     'a9fc33a7e348c815fbba33886dd3c8c4'),
  ('f281_soportes_no_borrar',       'public.f281_soportes_no_borrar()',                                  '75a019bf911aac14ccae732f74cd27e3'),
  ('f281_soportes_update',          'public.f281_soportes_update()',                                     'd8d9cee40385510ad0e6280fee896f46')
),
-- Funciones que la 354 CREA (sin md5 propio): solo las llama service_role; `registrar_abono_con_soporte` NO es security definer a propósito (ver la 354).
nuevas(funcion, firma, definer) as (values
  ('soporte_eliminar_reclamar',  'public.soporte_eliminar_reclamar(bigint,uuid)', true),
  ('soporte_eliminar_cerrar',    'public.soporte_eliminar_cerrar(bigint,uuid)', true),
  ('registrar_abono_con_soporte','public.registrar_abono_con_soporte(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text,bigint)', false),
  ('f354_destinatarios_rechazo', 'public.f354_destinatarios_rechazo(bigint)', true)
),
cols(tabla, columna) as (values
  ('contrato_soportes_pago','abono_id'), ('contrato_soportes_pago','aceptado_en'), ('contrato_soportes_pago','aceptado_por'),
  ('contrato_soportes_pago','eliminacion_iniciada_en'), ('contrato_soportes_pago','eliminacion_por'),
  ('soporte_rechazo_aviso','id'), ('soporte_rechazo_aviso','tenant'), ('soporte_rechazo_aviso','numero_contrato_al_rechazar'), ('soporte_rechazo_aviso','contrato_uid'),
  ('soporte_rechazo_aviso','aliado_id'), ('soporte_rechazo_aviso','b2b_usuario_id'), ('soporte_rechazo_aviso','nombre_original'), ('soporte_rechazo_aviso','motivo'), ('soporte_rechazo_aviso','subido_por')
),
guardas as (
  select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'eliminacion_por') as soportes_354,
         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso' and column_name = 'subido_por') as aviso_354
),
pos(ord, control, observado, esperado, ok) as (
  select 100 + row_number() over (order by f.funcion), 'cuerpo de ' || f.funcion || ' = el que deja la 354',
         coalesce('md5 ' || md5(replace(p.prosrc, chr(13), '')), 'falta la función'), 'md5 ' || f.despues_md5,
         p.oid is not null and md5(replace(p.prosrc, chr(13), '')) = f.despues_md5
    from fn f left join pg_proc p on p.oid = to_regprocedure(f.firma)
  union all
  select 200 + row_number() over (order by n.funcion), 'función nueva ' || n.funcion || ': existe, security definer=' || n.definer || ', search_path vacío, solo service_role la ejecuta',
         case when p.oid is null then 'falta' else 'definer=' || p.prosecdef || ' · config=' || coalesce(array_to_string(p.proconfig, ','), '-')
              || ' · anon=' || has_function_privilege('anon', p.oid, 'EXECUTE') || ' · authenticated=' || has_function_privilege('authenticated', p.oid, 'EXECUTE')
              || ' · service_role=' || has_function_privilege('service_role', p.oid, 'EXECUTE') end,
         'definer=' || n.definer || ' · config=search_path="" · anon=false · authenticated=false · service_role=true',
         p.oid is not null and p.prosecdef = n.definer and coalesce(p.proconfig, '{}') @> array['search_path=""']
           and not has_function_privilege('anon', p.oid, 'EXECUTE') and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and has_function_privilege('service_role', p.oid, 'EXECUTE')
    from nuevas n left join pg_proc p on p.oid = to_regprocedure(n.firma)
  union all
  select 300 + row_number() over (order by f.funcion), 'permisos de ' || f.funcion || ': anon/authenticated sin EXECUTE, service_role con EXECUTE',
         case when p.oid is null then 'falta' else 'anon=' || has_function_privilege('anon', p.oid, 'EXECUTE') || ' · authenticated=' || has_function_privilege('authenticated', p.oid, 'EXECUTE') || ' · service_role=' || has_function_privilege('service_role', p.oid, 'EXECUTE') end,
         'anon=false · authenticated=false · service_role=true',
         p.oid is not null and not has_function_privilege('anon', p.oid, 'EXECUTE') and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and has_function_privilege('service_role', p.oid, 'EXECUTE')
    from fn f left join pg_proc p on p.oid = to_regprocedure(f.firma)
   where f.funcion not like 'f281_soportes_%'   -- las dos funciones de disparador no se invocan por RPC
  union all
  select 400 + row_number() over (order by c.tabla, c.columna), 'columna ' || c.tabla || '.' || c.columna,
         case when exists (select 1 from information_schema.columns i where i.table_schema = 'public' and i.table_name = c.tabla and i.column_name = c.columna) then 'existe' else 'falta' end, 'existe',
         exists (select 1 from information_schema.columns i where i.table_schema = 'public' and i.table_name = c.tabla and i.column_name = c.columna)
    from cols c
  union all
  select 500, 'soporte_rechazo_aviso: la clave primaria es id',
         coalesce((select a.attname from pg_attribute a join pg_index i on i.indrelid = a.attrelid and a.attnum = i.indkey[0] where i.indrelid = to_regclass('public.soporte_rechazo_aviso') and i.indisprimary)::text, 'sin PK'), 'id',
         coalesce((select a.attname from pg_attribute a join pg_index i on i.indrelid = a.attrelid and a.attnum = i.indkey[0] where i.indrelid = to_regclass('public.soporte_rechazo_aviso') and i.indisprimary), '') = 'id'
  union all
  select 501, 'soporte_rechazo_aviso.soporte_id admite NULL (el soporte puede borrarse)',
         coalesce((select (not a.attnotnull)::text from pg_attribute a where a.attrelid = to_regclass('public.soporte_rechazo_aviso') and a.attname = 'soporte_id' and not a.attisdropped), 'falta'), 'true',
         coalesce((select not a.attnotnull from pg_attribute a where a.attrelid = to_regclass('public.soporte_rechazo_aviso') and a.attname = 'soporte_id' and not a.attisdropped), false)
  union all
  select 502, 'soporte_rechazo_aviso: tenant, numero_contrato_al_rechazar, nombre_original, motivo y subido_por son NOT NULL',
         (select count(*) from pg_attribute a where a.attrelid = to_regclass('public.soporte_rechazo_aviso') and a.attname in ('tenant','numero_contrato_al_rechazar','nombre_original','motivo','subido_por') and a.attnotnull and not a.attisdropped)::text, '5',
         (select count(*) from pg_attribute a where a.attrelid = to_regclass('public.soporte_rechazo_aviso') and a.attname in ('tenant','numero_contrato_al_rechazar','nombre_original','motivo','subido_por') and a.attnotnull and not a.attisdropped) = 5
  union all
  select 503, 'soporte_rechazo_aviso.contrato_uid admite NULL (identidad histórica no demostrable: se conserva, nunca se muestra ni se reenvía)',
         coalesce((select (not a.attnotnull)::text from pg_attribute a where a.attrelid = to_regclass('public.soporte_rechazo_aviso') and a.attname = 'contrato_uid' and not a.attisdropped), 'falta'), 'true',
         coalesce((select not a.attnotnull from pg_attribute a where a.attrelid = to_regclass('public.soporte_rechazo_aviso') and a.attname = 'contrato_uid' and not a.attisdropped), false)
  union all
  select 504, 'soporte_rechazo_aviso NO usa las columnas numero_contrato / contrato_numero (no bloquea la reutilización de un DTM)',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso' and column_name in ('numero_contrato', 'contrato_numero'))::text, '0',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso' and column_name in ('numero_contrato', 'contrato_numero')) = 0
  union all
  select 510, 'FK soporte_rechazo_aviso.soporte_id → contrato_soportes_pago ON DELETE SET NULL, validada',
         coalesce((select 'confdeltype=' || c.confdeltype::text || ' · validada=' || c.convalidated from pg_constraint c where c.conname = 'soporte_rechazo_aviso_soporte_id_fkey' and c.conrelid = to_regclass('public.soporte_rechazo_aviso')), 'falta'),
         'confdeltype=n · validada=true',
         exists (select 1 from pg_constraint c where c.conname = 'soporte_rechazo_aviso_soporte_id_fkey' and c.conrelid = to_regclass('public.soporte_rechazo_aviso') and c.confdeltype = 'n' and c.convalidated)
  union all
  select 511 + row_number() over (order by k.nombre), 'restricción ' || k.nombre || ' presente y validada',
         case when exists (select 1 from pg_constraint c where c.conname = k.nombre and c.conrelid = to_regclass('public.contrato_soportes_pago') and c.convalidated) then 'presente' else 'falta o sin validar' end, 'presente',
         exists (select 1 from pg_constraint c where c.conname = k.nombre and c.conrelid = to_regclass('public.contrato_soportes_pago') and c.convalidated)
    from (values ('soportes_aceptado_coherente'), ('soportes_eliminacion_coherente')) k(nombre)
  union all
  select 520 + row_number() over (order by i.nombre), 'índice único ' || i.nombre,
         case when exists (select 1 from pg_indexes x where x.schemaname = 'public' and x.indexname = i.nombre and x.indexdef ilike 'create unique index%') then 'único' else 'falta o no es único' end, 'único',
         exists (select 1 from pg_indexes x where x.schemaname = 'public' and x.indexname = i.nombre and x.indexdef ilike 'create unique index%')
    from (values ('uq_soportes_abono'), ('uq_soporte_rechazo_aviso_soporte')) i(nombre)
  union all
  select 530 + row_number() over (order by t.nombre), 'disparador ' || t.nombre || ' presente y habilitado',
         coalesce((select 'tgenabled=' || g.tgenabled::text from pg_trigger g where g.tgname = t.nombre and g.tgrelid = to_regclass('public.contrato_soportes_pago') and not g.tgisinternal), 'falta'), 'tgenabled=O',
         exists (select 1 from pg_trigger g where g.tgname = t.nombre and g.tgrelid = to_regclass('public.contrato_soportes_pago') and not g.tgisinternal and g.tgenabled = 'O')
    from (values ('trg_f281_soportes_insert'), ('trg_f281_soportes_update'), ('trg_f281_soportes_delete'), ('trg_f281_soportes_truncate'), ('trg_f281_reemplazo_completo')) t(nombre)
  union all
  select 540 + row_number() over (order by t.nombre), 'RLS activa en ' || t.nombre,
         coalesce((select c.relrowsecurity::text from pg_class c where c.oid = to_regclass('public.' || t.nombre)), 'falta la tabla'), 'true',
         coalesce((select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.' || t.nombre)), false)
    from (values ('contrato_soportes_pago'), ('soporte_rechazo_aviso')) t(nombre)
  union all
  select 550, 'políticas de lectura interna presentes (soportes_pago y soporte_rechazo_aviso)',
         (select count(*) from pg_policies where (tablename = 'contrato_soportes_pago' and policyname = 'soportes_pago: lectura interna') or (tablename = 'soporte_rechazo_aviso' and policyname = 'soporte_rechazo_aviso: lectura interna'))::text, '2',
         (select count(*) from pg_policies where (tablename = 'contrato_soportes_pago' and policyname = 'soportes_pago: lectura interna') or (tablename = 'soporte_rechazo_aviso' and policyname = 'soporte_rechazo_aviso: lectura interna')) = 2
  union all
  select 551, 'authenticated/anon NO escriben ni leen directo contrato_soportes_pago fuera de la política (sin INSERT/UPDATE/DELETE)',
         'insert=' || has_table_privilege('authenticated', 'public.contrato_soportes_pago', 'INSERT') || '/' || has_table_privilege('anon', 'public.contrato_soportes_pago', 'INSERT')
           || ' update=' || has_table_privilege('authenticated', 'public.contrato_soportes_pago', 'UPDATE') || '/' || has_table_privilege('anon', 'public.contrato_soportes_pago', 'UPDATE')
           || ' delete=' || has_table_privilege('authenticated', 'public.contrato_soportes_pago', 'DELETE') || '/' || has_table_privilege('anon', 'public.contrato_soportes_pago', 'DELETE'),
         'insert=false/false update=false/false delete=false/false',
         not (has_table_privilege('authenticated', 'public.contrato_soportes_pago', 'INSERT') or has_table_privilege('anon', 'public.contrato_soportes_pago', 'INSERT')
           or has_table_privilege('authenticated', 'public.contrato_soportes_pago', 'UPDATE') or has_table_privilege('anon', 'public.contrato_soportes_pago', 'UPDATE')
           or has_table_privilege('authenticated', 'public.contrato_soportes_pago', 'DELETE') or has_table_privilege('anon', 'public.contrato_soportes_pago', 'DELETE'))
  union all
  select 552, 'service_role: UPDATE solo en abono_id/aceptado_en/aceptado_por (no en path, sha256, vigente…)',
         'abono_id=' || has_column_privilege('service_role', 'public.contrato_soportes_pago', 'abono_id', 'UPDATE') || ' aceptado_en=' || has_column_privilege('service_role', 'public.contrato_soportes_pago', 'aceptado_en', 'UPDATE')
           || ' aceptado_por=' || has_column_privilege('service_role', 'public.contrato_soportes_pago', 'aceptado_por', 'UPDATE') || ' · path=' || has_column_privilege('service_role', 'public.contrato_soportes_pago', 'path', 'UPDATE')
           || ' sha256=' || has_column_privilege('service_role', 'public.contrato_soportes_pago', 'sha256', 'UPDATE') || ' vigente=' || has_column_privilege('service_role', 'public.contrato_soportes_pago', 'vigente', 'UPDATE'),
         'abono_id=true aceptado_en=true aceptado_por=true · path=false sha256=false vigente=false',
         has_column_privilege('service_role', 'public.contrato_soportes_pago', 'abono_id', 'UPDATE') and has_column_privilege('service_role', 'public.contrato_soportes_pago', 'aceptado_en', 'UPDATE')
           and has_column_privilege('service_role', 'public.contrato_soportes_pago', 'aceptado_por', 'UPDATE') and not has_column_privilege('service_role', 'public.contrato_soportes_pago', 'path', 'UPDATE')
           and not has_column_privilege('service_role', 'public.contrato_soportes_pago', 'sha256', 'UPDATE') and not has_column_privilege('service_role', 'public.contrato_soportes_pago', 'vigente', 'UPDATE')
  union all
  select 600, 'datos: ningún soporte con abono_id/aceptado_en o eliminacion_iniciada_en/eliminacion_por a medias',
         case when (select soportes_354 from guardas) then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.contrato_soportes_pago where (abono_id is null) <> (aceptado_en is null) or (eliminacion_iniciada_en is null) <> (eliminacion_por is null)', false, true, '')))[1]::text else 'n/d: la 354 no está aplicada' end, '0',
         coalesce((select soportes_354 from guardas) and (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.contrato_soportes_pago where (abono_id is null) <> (aceptado_en is null) or (eliminacion_iniciada_en is null) <> (eliminacion_por is null)', false, true, '')))[1]::text = '0', false)
  union all
  select 601, 'datos: ningún soporte aceptado a un abono de OTRO contrato',
         case when (select soportes_354 from guardas) then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.contrato_soportes_pago s join public.abonos a on a.id = s.abono_id where a.numero_contrato <> s.numero_contrato', false, true, '')))[1]::text else 'n/d: la 354 no está aplicada' end, '0',
         coalesce((select soportes_354 from guardas) and (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.contrato_soportes_pago s join public.abonos a on a.id = s.abono_id where a.numero_contrato <> s.numero_contrato', false, true, '')))[1]::text = '0', false)
  union all
  select 602, 'datos: ningún soporte ACEPTADO que a la vez esté rechazado o con eliminación reservada',
         case when (select soportes_354 from guardas) then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.contrato_soportes_pago where abono_id is not null and (motivo_retiro = ''rechazo'' or eliminacion_iniciada_en is not null)', false, true, '')))[1]::text else 'n/d: la 354 no está aplicada' end, '0',
         coalesce((select soportes_354 from guardas) and (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.contrato_soportes_pago where abono_id is not null and (motivo_retiro = ''rechazo'' or eliminacion_iniciada_en is not null)', false, true, '')))[1]::text = '0', false)
  union all
  select 603, 'datos: ningún aviso de rechazo con columnas desnormalizadas vacías',
         case when (select aviso_354 from guardas) then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.soporte_rechazo_aviso where tenant is null or numero_contrato_al_rechazar is null or nombre_original is null or motivo is null or subido_por is null', false, true, '')))[1]::text else 'n/d: la 354 no está aplicada' end, '0',
         coalesce((select aviso_354 from guardas) and (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.soporte_rechazo_aviso where tenant is null or numero_contrato_al_rechazar is null or nombre_original is null or motivo is null or subido_por is null', false, true, '')))[1]::text = '0', false)
),
resumen as (
  select count(*) filter (where not coalesce(ok, false)) as n_fallan, count(*) as n_total, string_agg(control, ' · ' order by ord) filter (where not coalesce(ok, false)) as cuales from pos
)
select ord, control, observado, esperado, case when coalesce(ok, false) then 'OK' else 'FALLÓ' end as estado from pos
union all
select 9999, 'VEREDICTO', '', '',
  case when r.n_fallan = 0 then 'CORRECTA — los ' || r.n_total || ' controles pasan'
       else 'REVISAR — ' || r.n_fallan || ' de ' || r.n_total || ' control(es) fallan: ' || r.cuales end
  from resumen r
order by 1;
