-- Preflight PR #463 (alcance «soportes de pago») — SOLO LECTURA, UNA sola consulta. Ejecutar ANTES de aplicar cualquier migración de este PR (339, 345, 354). Reemplaza el recorrido manual 339 → preflight_345 → 345 → preflight_354 → 354.
-- Cada fila es un control: control · observado · esperado · estado (OK = bien · INFO = dato · BLOQUEA = no aplicar). El VEREDICTO agrega TODAS las filas y dice QUÉ aplicar (o nada).
--
-- Qué hace: identifica en qué ETAPA de la cadena de soportes está esta base comparando los cuerpos (md5) de las funciones de soporte y la presencia de sus objetos con las cuatro etapas conocidas:
--   etapa 0 = solo main (281, con el cupo «uno por abono»)            → falta 339, 345 y 354
--   etapa 1 = + 339 (soporte adicional por contrato)                   → falta 345 y 354
--   etapa 2 = + 339 + 345 (rechazo y corrección)                       → falta SOLO la 354
--   etapa 3 = + 339 + 345 + 354 (eliminar rechazado y aceptar con abono) → no falta nada
-- Una base solo es «compatible» si TODAS las funciones/objetos corresponden a UNA misma etapa. Una definición desconocida (otra edición manual, otra rama) o una mezcla de etapas BLOQUEA: no se reemplaza ninguna función que no se reconozca.
-- NO recorre migraciones ajenas: los objetos heredados de otras líneas de trabajo que ya existan en la base (calendarios, solicitudes a proveedor, guardas de conversión…) se listan como INFO y NUNCA se tocan ni se exigen.
-- Una migración YA aplicada no se repite: si la base está en la etapa 2 se aplica únicamente la 354; si está en la 1, la 345 y luego la 354.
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
prer(ord, control, ok, observado) as (
  select 10, '281: tabla contrato_soportes_pago, abonos, ventas, usuarios y avisos existen', to_regclass('public.contrato_soportes_pago') is not null and to_regclass('public.abonos') is not null and to_regclass('public.ventas') is not null and to_regclass('public.usuarios') is not null and to_regclass('public.avisos') is not null, ''
  union all select 11, '281: trigger trg_f281_soportes_insert sobre contrato_soportes_pago', exists (select 1 from pg_trigger where tgrelid = to_regclass('public.contrato_soportes_pago') and tgname = 'trg_f281_soportes_insert' and not tgisinternal), ''
  union all select 12, '281: bucket privado soportes-pago', coalesce((select not public from storage.buckets where id = 'soportes-pago'), false), ''
  union all select 13, '313: registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text) EXACTA existe, service_role la ejecuta y anon/authenticated no (contrato de la 313; la 354 la envuelve y la app la llama)', coalesce(to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)') is not null and has_function_privilege('service_role', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE') and not has_function_privilege('anon', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE') and not has_function_privilege('authenticated', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE'), false), case when to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)') is null then 'FALTA la firma exacta' || coalesce(' (hay otra sobrecarga: ' || (select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public' where p.proname = 'registrar_abono_moneda') || ')', '') else 'existe · service_role=' || has_function_privilege('service_role', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE') || ' · anon=' || has_function_privilege('anon', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE') || ' · authenticated=' || has_function_privilege('authenticated', to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)'), 'EXECUTE') end
  union all select 14, '284/285: identidad del contrato (soporte_verificar_identidad, ventas.contrato_uid)', to_regprocedure('public.soporte_verificar_identidad(text)') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ventas' and column_name = 'contrato_uid'), ''
),
resumen as (
  select
    (select count(*) from cmp where e0) as c0, (select count(*) from cmp where e1) as c1, (select count(*) from cmp where e2) as c2, (select count(*) from cmp where e3) as c3,
    (select count(*) from cmp) as total,
    (select count(*) from prer where not ok) as n_prer,
    (select string_agg(control, ' · ' order by ord) from prer where not ok) as cuales_prer,
    (select count(*) from base_obs where v is distinct from esperado) as n_base,
    (select string_agg(clave, ', ' order by clave) from base_obs where v is distinct from esperado) as cuales_base,
    (select count(*) from cmp where not (e0 or e1 or e2 or e3)) as n_desconocidas,
    (select string_agg(clave, ', ' order by clave) from cmp where not (e0 or e1 or e2 or e3)) as cuales_desconocidas
),
etapa as (
  select r.*, case when r.c3 = r.total then 3 when r.c2 = r.total then 2 when r.c1 = r.total then 1 when r.c0 = r.total then 0 end as hip,
         -- etapa más cercana (solo informativa cuando no coincide ninguna)
         case greatest(r.c0, r.c1, r.c2, r.c3) when r.c3 then 3 when r.c2 then 2 when r.c1 then 1 else 0 end as cercana
    from resumen r
),
filas as (
  select 100 + row_number() over (order by c.clave) as ord, 'función/objeto ' || c.clave as control,
         case when c.v = '-' then 'no existe' when c.v = 'x' then 'existe' else 'md5 ' || left(c.v, 8) end as observado,
         'etapa0=' || case when c.m0 in ('-', 'x') then c.m0 else left(c.m0, 6) end || ' · etapa1=' || case when c.m1 in ('-', 'x') then c.m1 else left(c.m1, 6) end
           || ' · etapa2=' || case when c.m2 in ('-', 'x') then c.m2 else left(c.m2, 6) end || ' · etapa3=' || case when c.m3 in ('-', 'x') then c.m3 else left(c.m3, 6) end as esperado,
         case when c.e0 or c.e1 or c.e2 or c.e3 then 'OK' else 'BLOQUEA' end as estado
    from cmp c
  union all
  select 10 + row_number() over (order by ord), control, case when ok then 'presente' else coalesce(nullif(observado, ''), 'FALTA') end, 'presente', case when ok then 'OK' else 'BLOQUEA' end from prer
  union all
  select 50 + row_number() over (order by b.clave), 'función de main intacta ' || b.clave, case when b.v = '-' then 'no existe' else 'md5 ' || left(b.v, 8) end, 'md5 ' || left(b.esperado, 8), case when b.v = b.esperado then 'OK' else 'BLOQUEA' end from base_obs b
  union all
  select 300, 'objetos heredados de OTRAS líneas de trabajo ya presentes (no se exigen ni se tocan)',
         coalesce((select string_agg(t.n, ', ' order by t.n) from (values ('solicitudes_proveedor'), ('conjuntos_fechas'), ('cotizacion_programa_conversiones'), ('contrato_trm_costo_historial'), ('hotel_codigos_promocion')) t(n) where to_regclass('public.' || t.n) is not null), '(ninguno)'), '(informativo)', 'INFO'
  union all
  select 310, 'etapa de la cadena de soportes detectada', (select case when hip is null then 'ninguna coincide por completo (la más cercana: etapa ' || cercana || ')' else 'etapa ' || hip end from etapa), '0, 1, 2 o 3',
         (select case when hip is null then 'BLOQUEA' else 'OK' end from etapa)
)
select ord, control, observado, esperado, estado from filas
union all
select 9999, 'VEREDICTO', '', '',
  case
    when e.n_prer > 0 then 'NO APLICAR — falta una dependencia de main: ' || e.cuales_prer
    when e.n_base > 0 then 'NO APLICAR — una función base de soportes (281/284) no tiene el cuerpo esperado: ' || e.cuales_base || '. No se reemplaza una versión desconocida; revisa qué cambió.'
    when e.hip is null then 'NO APLICAR — definiciones incompatibles o mezcla de etapas; la etapa más cercana es la ' || e.cercana || ' (' || greatest(e.c0, e.c1, e.c2, e.c3) || ' de ' || e.total || ' coinciden). Divergen: ' || coalesce((select string_agg(clave, ', ' order by clave) from cmp where not (case e.cercana when 0 then e0 when 1 then e1 when 2 then e2 else e3 end)), '?') || '. No apliques nada hasta entender la diferencia.'
    when e.hip = 0 then 'LISTA PARA APLICAR — etapa 0 (solo main): aplicar 339 → 345 → 354 en ese orden, y correr postcheck_463_soporte_alcance al final'
    when e.hip = 1 then 'LISTA PARA APLICAR — etapa 1 (la 339 YA está): aplicar 345 → 354; NO repetir la 339; luego postcheck_463_soporte_alcance'
    when e.hip = 2 then 'LISTA PARA APLICAR — etapa 2 (339 y 345 YA están): aplicar SOLO la 354; NO repetir 339 ni 345; luego postcheck_463_soporte_alcance'
    else 'SIN CAMBIOS — la cadena de soportes (339, 345, 354) ya está aplicada por completo: corre postcheck_463_soporte_alcance (no se aplica nada)'
  end
  from etapa e
order by 1;
