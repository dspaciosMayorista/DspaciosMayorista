-- Postcheck PR #463 (alcance «soportes de pago») — SOLO LECTURA, UNA sola consulta. Ejecutar DESPUÉS de aplicar 339/345/354 (o en una base que ya los traía). Empareja con preflight_463_soporte_alcance.sql.
-- «CORRECTA» solo si TODOS los controles pasan: (1) las 13 funciones y 5 objetos de soportes coinciden con la etapa FINAL (la de la 354); (2) las 9 funciones base de main (281/284) siguen intactas;
-- (3) ninguna función de soporte es ejecutable por anon/authenticated y las RPC de la aplicación sí por service_role; (4) RLS activa en las dos tablas, triggers habilitados, índices únicos y CHECK de motivo;
-- (5) el vínculo soporte↔abono es coherente (cada soporte aceptado apunta a un abono real del MISMO contrato, uno por abono) y no hay avisos de rechazo sin sus columnas duraderas.
-- El detalle de 56 controles de la 354 sigue disponible en postcheck_354_soportes_eliminar_aceptar.sql (opcional: este postcheck ya cubre sus invariantes de seguridad y estado).
with
-- cuerpo de cada función de soporte: md5 (sin CR) o '-' si no existe
obs(clave, v) as (
  select k.clave, coalesce((select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = to_regprocedure('public.' || k.clave)), '-')
    from (values
      ('f281_soportes_insert()'), ('f281_soportes_update()'), ('f281_soportes_no_borrar()'),
      ('soporte_retirar(bigint,uuid,text)'), ('soporte_reemplazar(bigint,uuid,text,text,text,bigint,text)'),
      ('soporte_rechazar(bigint,uuid,text)'), ('soporte_corregir(bigint,uuid,text,text,text,bigint,text)'),
      ('soporte_rechazo_aviso_reclamar(bigint)'), ('soporte_rechazo_aviso_cerrar(bigint,text,integer,text)'),
      ('f354_destinatarios_rechazo(bigint)'), ('soporte_eliminar_reclamar(bigint,uuid)'), ('soporte_eliminar_cerrar(bigint,uuid)'),
      ('registrar_abono_con_soporte(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text,bigint)')
    ) k(clave)
  union all
  -- objetos de esquema (valor 'x' = existe, '-' = no existe)
  select 'col:corrige_id', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'corrige_id') then 'x' else '-' end
  union all select 'col:abono_id', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'abono_id') then 'x' else '-' end
  union all select 'col:eliminacion_iniciada_en', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'eliminacion_iniciada_en') then 'x' else '-' end
  union all select 'tabla:soporte_rechazo_aviso', case when to_regclass('public.soporte_rechazo_aviso') is not null then 'x' else '-' end
  union all select 'col:soporte_rechazo_aviso.contrato_uid', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso' and column_name = 'contrato_uid') then 'x' else '-' end
),
-- lo esperado en cada etapa: m0..m3 (md5 o '-' / 'x')
esp(clave, m0, m1, m2, m3) as (values
  ('f281_soportes_insert()',        'b0ca477d9cd9917c888a93ff0cb208a4', '9f00935a6536eabed5bdff9c496c45a8', 'fb2584f6f98101659e4e70c1dfe9542f', 'fb2584f6f98101659e4e70c1dfe9542f'),
  ('f281_soportes_update()',        '02d2cb65affe2219efd794fe22d362c7', '02d2cb65affe2219efd794fe22d362c7', '89b9ca09d12272dd4040d2cb3c037961', 'd8d9cee40385510ad0e6280fee896f46'),
  ('f281_soportes_no_borrar()',     'e08bd1a127637dec0653e384f1dca399', 'e08bd1a127637dec0653e384f1dca399', 'e08bd1a127637dec0653e384f1dca399', '75a019bf911aac14ccae732f74cd27e3'),
  ('soporte_retirar(bigint,uuid,text)', '6c2ae7e0a675c5edd275537977f247f6', '6c2ae7e0a675c5edd275537977f247f6', '6c2ae7e0a675c5edd275537977f247f6', '1eb7d11f736dbc7117cc1c857a093a7b'),
  ('soporte_reemplazar(bigint,uuid,text,text,text,bigint,text)', '9bbca598c56ea9affd60ef17dcb16b6d', '9bbca598c56ea9affd60ef17dcb16b6d', '9bbca598c56ea9affd60ef17dcb16b6d', '68f1a7b6e8062523e149720f546d93b2'),
  ('soporte_rechazar(bigint,uuid,text)', '-', '-', '5d19f96aa882f3014df3122396570c99', '277c76e9558c2c4964fb46a2af8b1d85'),
  ('soporte_corregir(bigint,uuid,text,text,text,bigint,text)', '-', '-', 'bf608cc85a2202428d9f66d168ff766d', '57840e47b4c86daa7c98a28e6012ac63'),
  ('soporte_rechazo_aviso_reclamar(bigint)', '-', '-', '28c3a8b1f42945acd4f6f5e1dc5f45d5', 'c189227ee1168cc66a826d5da0450533'),
  ('soporte_rechazo_aviso_cerrar(bigint,text,integer,text)', '-', '-', '119dd8562bdb742e8e2a57fec71f5de0', 'a9fc33a7e348c815fbba33886dd3c8c4'),
  ('f354_destinatarios_rechazo(bigint)', '-', '-', '-', '08f6faf0a8a329b052caa7b9cad7c52f'),
  ('soporte_eliminar_reclamar(bigint,uuid)', '-', '-', '-', 'c5b6c541a75ea0751bd0f46700ad8af9'),
  ('soporte_eliminar_cerrar(bigint,uuid)', '-', '-', '-', '2d250d1469367fbb80309e475a0b2580'),
  ('registrar_abono_con_soporte(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text,bigint)', '-', '-', '-', '18e5ab9ea589b268b80cc3e3904a5ba9'),
  ('col:corrige_id', '-', '-', 'x', 'x'),
  ('col:abono_id', '-', '-', '-', 'x'),
  ('col:eliminacion_iniciada_en', '-', '-', '-', 'x'),
  ('tabla:soporte_rechazo_aviso', '-', '-', 'x', 'x'),
  ('col:soporte_rechazo_aviso.contrato_uid', '-', '-', '-', 'x')
),
cmp as (
  select o.clave, o.v, e.m0, e.m1, e.m2, e.m3,
         (o.v = e.m0) as e0, (o.v = e.m1) as e1, (o.v = e.m2) as e2, (o.v = e.m3) as e3
    from obs o join esp e using (clave)
),
-- funciones de main que ninguna etapa toca: deben existir con el cuerpo de la 281/284 (si no, el soporte de main no es el que esta cadena supone)
base_fn(clave, md5) as (values
  ('f281_archivar_evidencia()', 'fe8469bcbec57cb4e95f3bdd1a04f1ac'), ('f281_bloquear_contrato_del_soporte(bigint)', '119fa9868ae300f5ad9f79b475912ae7'),
  ('f281_bloquear_venta(text)', 'a9509e885dcc893355ea245f5eec6b96'), ('f281_destinatarios(text,uuid)', '4f89050f953141340546ee46588e73a9'),
  ('f281_exigir_actor(uuid)', 'a3612ba1b4515df83ed1203df3b6224e'), ('f281_reemplazo_completo()', '0ee0249ab722d26189c68e74a4715ab8'),
  ('f281_trasladar_evidencia(text,text)', 'b7779b30d115c7c004fdce10f1adf44b'),
  ('soporte_registrar(text,uuid,text,text,text,bigint,text)', '436e5fdacd3218e9b2c8a234327ed4ac'), ('soporte_verificar_identidad(text)', 'eafee77f4152522f5669e6e9fb05f7cb')
),
base_obs as (
  select b.clave, b.md5 as esperado, coalesce((select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = to_regprocedure('public.' || b.clave)), '-') as v from base_fn b
),

fn_rpc(clave) as (values
  ('soporte_rechazar(bigint,uuid,text)'), ('soporte_corregir(bigint,uuid,text,text,text,bigint,text)'), ('soporte_rechazo_aviso_reclamar(bigint)'), ('soporte_rechazo_aviso_cerrar(bigint,text,integer,text)'),
  ('soporte_eliminar_reclamar(bigint,uuid)'), ('soporte_eliminar_cerrar(bigint,uuid)'), ('registrar_abono_con_soporte(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text,bigint)'),
  ('soporte_registrar(text,uuid,text,text,text,bigint,text)'), ('soporte_retirar(bigint,uuid,text)'), ('soporte_reemplazar(bigint,uuid,text,text,text,bigint,text)')
),
pos(ord, control, observado, esperado, ok) as (
  select 100 + row_number() over (order by c.clave), 'etapa final (354): ' || c.clave, case when c.v in ('-', 'x') then case when c.v = '-' then 'no existe' else 'existe' end else 'md5 ' || left(c.v, 8) end,
         case when c.m3 in ('-', 'x') then c.m3 else 'md5 ' || left(c.m3, 8) end, c.e3 from cmp c
  union all
  select 300 + row_number() over (order by b.clave), 'función base de main intacta: ' || b.clave, case when b.v = '-' then 'no existe' else 'md5 ' || left(b.v, 8) end, 'md5 ' || left(b.esperado, 8), b.v = b.esperado from base_obs b
  union all
  select 400 + row_number() over (order by f.clave), 'permisos de ' || f.clave || ': anon/authenticated sin EXECUTE, service_role con EXECUTE',
         case when to_regprocedure('public.' || f.clave) is null then 'falta' else 'anon=' || has_function_privilege('anon', to_regprocedure('public.' || f.clave), 'EXECUTE') || ' · authenticated=' || has_function_privilege('authenticated', to_regprocedure('public.' || f.clave), 'EXECUTE') || ' · service_role=' || has_function_privilege('service_role', to_regprocedure('public.' || f.clave), 'EXECUTE') end,
         'anon=false · authenticated=false · service_role=true',
         to_regprocedure('public.' || f.clave) is not null and not has_function_privilege('anon', to_regprocedure('public.' || f.clave), 'EXECUTE') and not has_function_privilege('authenticated', to_regprocedure('public.' || f.clave), 'EXECUTE') and has_function_privilege('service_role', to_regprocedure('public.' || f.clave), 'EXECUTE')
    from fn_rpc f
  union all
  select 500 + row_number() over (order by t.n), 'RLS activa en ' || t.n, coalesce((select c.relrowsecurity::text from pg_class c where c.oid = to_regclass('public.' || t.n)), 'falta la tabla'), 'true', coalesce((select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.' || t.n)), false)
    from (values ('contrato_soportes_pago'), ('soporte_rechazo_aviso')) t(n)
  union all
  select 520 + row_number() over (order by t.n), 'trigger ' || t.n || ' habilitado en contrato_soportes_pago', coalesce((select 'tgenabled=' || g.tgenabled::text from pg_trigger g where g.tgname = t.n and g.tgrelid = to_regclass('public.contrato_soportes_pago') and not g.tgisinternal), 'falta'), 'tgenabled=O',
         exists (select 1 from pg_trigger g where g.tgname = t.n and g.tgrelid = to_regclass('public.contrato_soportes_pago') and not g.tgisinternal and g.tgenabled = 'O')
    from (values ('trg_f281_soportes_insert'), ('trg_f281_soportes_update'), ('trg_f281_soportes_delete'), ('trg_f281_soportes_truncate'), ('trg_f281_reemplazo_completo')) t(n)
  union all
  select 540 + row_number() over (order by i.n), 'índice único ' || i.n, case when exists (select 1 from pg_indexes x where x.schemaname = 'public' and x.indexname = i.n and x.indexdef ilike 'create unique index%') then 'único' else 'falta o no es único' end, 'único',
         exists (select 1 from pg_indexes x where x.schemaname = 'public' and x.indexname = i.n and x.indexdef ilike 'create unique index%')
    from (values ('uq_soportes_corrige'), ('uq_soportes_abono'), ('uq_soporte_rechazo_aviso_soporte')) i(n)
  union all
  select 570, '313: registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text) EXACTA existe, service_role la ejecuta y anon/authenticated no (la 354 la envuelve)', case when to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)') is null then 'FALTA la firma exacta' || coalesce(' (hay otra sobrecarga: ' || (select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public' where p.proname = 'registrar_abono_moneda') || ')', '') else 'existe · service_role=' || has_function_privilege('service_role', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE') || ' · anon=' || has_function_privilege('anon', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE') || ' · authenticated=' || has_function_privilege('authenticated', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE') end, 'existe · service_role=true · anon=false · authenticated=false', coalesce(to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)') is not null and has_function_privilege('service_role', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE') and not has_function_privilege('anon', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE') and not has_function_privilege('authenticated', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE'), false)
  union all
  select 560, 'CHECK motivo_retiro admite «rechazo»', coalesce((select (pg_get_constraintdef(oid) like '%rechazo%')::text from pg_constraint where conrelid = to_regclass('public.contrato_soportes_pago') and conname = 'contrato_soportes_pago_motivo_retiro_check'), 'falta'), 'true',
         coalesce((select pg_get_constraintdef(oid) like '%rechazo%' from pg_constraint where conrelid = to_regclass('public.contrato_soportes_pago') and conname = 'contrato_soportes_pago_motivo_retiro_check'), false)
  union all
  select 600, 'datos: soportes aceptados cuyo abono no existe o es de OTRO contrato', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'abono_id') then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.contrato_soportes_pago s where s.abono_id is not null and not exists (select 1 from public.abonos a where a.id = s.abono_id and a.numero_contrato = s.numero_contrato)', false, true, '')))[1]::text else 'n/a (la 354 no está aplicada)' end, '0', (case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'abono_id') then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.contrato_soportes_pago s where s.abono_id is not null and not exists (select 1 from public.abonos a where a.id = s.abono_id and a.numero_contrato = s.numero_contrato)', false, true, '')))[1]::text else 'n/a (la 354 no está aplicada)' end) = '0'
  union all
  select 601, 'datos: soportes aceptados archivados (un aceptado queda fijo)', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'abono_id') then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.contrato_soportes_pago s where s.abono_id is not null and s.archivado_en is not null', false, true, '')))[1]::text else 'n/a (la 354 no está aplicada)' end, '0', (case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'abono_id') then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.contrato_soportes_pago s where s.abono_id is not null and s.archivado_en is not null', false, true, '')))[1]::text else 'n/a (la 354 no está aplicada)' end) = '0'
  union all
  select 602, 'datos: avisos de rechazo con columnas duraderas vacías (tenant, número, nombre, motivo)', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso' and column_name = 'numero_contrato_al_rechazar') then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.soporte_rechazo_aviso where tenant is null or numero_contrato_al_rechazar is null or nombre_original is null or motivo is null', false, true, '')))[1]::text else 'n/a (la 354 no está aplicada)' end, '0', (case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso' and column_name = 'numero_contrato_al_rechazar') then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.soporte_rechazo_aviso where tenant is null or numero_contrato_al_rechazar is null or nombre_original is null or motivo is null', false, true, '')))[1]::text else 'n/a (la 354 no está aplicada)' end) = '0'
),
resumen as (select count(*) filter (where not coalesce(ok, false)) as n_fallan, count(*) as n_total, string_agg(control, ' · ' order by ord) filter (where not coalesce(ok, false)) as cuales from pos)
select ord, control, observado, esperado, case when coalesce(ok, false) then 'OK' else 'FALLÓ' end as estado from pos
union all
select 9999, 'VEREDICTO', '', '',
  case when r.n_fallan = 0 then 'CORRECTA — los ' || r.n_total || ' controles pasan' else 'REVISAR — ' || r.n_fallan || ' de ' || r.n_total || ' control(es) fallan: ' || r.cuales end
  from resumen r
order by 1;
