-- Postcheck 354 — solo lectura. Ejecutar DESPUÉS de aplicar la migración 354.

select 'soporte_rechazo_aviso.id es PK' as control,
  (select a.attname from pg_attribute a join pg_index i on i.indrelid = a.attrelid and a.attnum = i.indkey[0]
     where i.indrelid = 'public.soporte_rechazo_aviso'::regclass and i.indisprimary)::text as observado,
  'id' as esperado,
  case when (select a.attname from pg_attribute a join pg_index i on i.indrelid = a.attrelid and a.attnum = i.indkey[0]
             where i.indrelid = 'public.soporte_rechazo_aviso'::regclass and i.indisprimary) = 'id' then 'OK' else 'FALLÓ' end as estado
union all
select 'soporte_rechazo_aviso.soporte_id admite NULL',
  (select not a.attnotnull from pg_attribute a where a.attrelid = 'public.soporte_rechazo_aviso'::regclass and a.attname = 'soporte_id')::text,
  'true', case when (select not a.attnotnull from pg_attribute a where a.attrelid = 'public.soporte_rechazo_aviso'::regclass and a.attname = 'soporte_id') then 'OK' else 'FALLÓ' end
union all
select 'columnas desnormalizadas NOT NULL (tenant/numero_contrato_al_rechazar/nombre_original/motivo/subido_por — contrato_uid aparte, ver abajo)',
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso'
     and column_name in ('tenant', 'numero_contrato_al_rechazar', 'nombre_original', 'motivo', 'subido_por') and is_nullable = 'NO')::text,
  '5', case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso'
     and column_name in ('tenant', 'numero_contrato_al_rechazar', 'nombre_original', 'motivo', 'subido_por') and is_nullable = 'NO') = 5 then 'OK' else 'FALLÓ' end
union all
select 'soporte_rechazo_aviso.contrato_uid admite NULL (identidad histórica no demostrable → se conserva, nunca se muestra/reenvía)',
  (select is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso' and column_name = 'contrato_uid'),
  'YES', case when (select is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso' and column_name = 'contrato_uid') = 'YES' then 'OK' else 'FALLÓ' end
union all
select 'ningún aviso rechazado_al_rechazar quedó sin backfillar por error (tenant/nombre_original/motivo/subido_por siempre se pueden fijar por soporte_id)',
  (select count(*) from public.soporte_rechazo_aviso where tenant is null or numero_contrato_al_rechazar is null or nombre_original is null or motivo is null or subido_por is null)::text,
  '0', case when (select count(*) from public.soporte_rechazo_aviso where tenant is null or numero_contrato_al_rechazar is null or nombre_original is null or motivo is null or subido_por is null) = 0 then 'OK' else 'FALLÓ' end
union all
select 'f354_destinatarios_rechazo exige contrato_uid is not null en su cuerpo (gate anti-fuga por reuso de DTM)',
  (select (p.prosrc like '%contrato_uid is not null%')::text from pg_proc p where p.oid = to_regprocedure('public.f354_destinatarios_rechazo(bigint)')),
  'true', case when (select (p.prosrc like '%contrato_uid is not null%') from pg_proc p where p.oid = to_regprocedure('public.f354_destinatarios_rechazo(bigint)')) then 'OK' else 'FALLÓ' end
union all
select 'soporte_rechazo_aviso NO usa el nombre de columna "numero_contrato"/"contrato_numero" (no bloquea el reuso de DTM, #75/287)',
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso'
     and column_name in ('numero_contrato', 'contrato_numero'))::text,
  '0', case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso'
     and column_name in ('numero_contrato', 'contrato_numero')) = 0 then 'OK' else 'FALLÓ' end
union all
select 'soporte_rechazo_aviso.aliado_id/b2b_usuario_id existen (identidad original del aliado)',
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso'
     and column_name in ('aliado_id', 'b2b_usuario_id'))::text,
  '2', case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'soporte_rechazo_aviso'
     and column_name in ('aliado_id', 'b2b_usuario_id')) = 2 then 'OK' else 'FALLÓ' end
union all
select 'contrato_soportes_pago: abono_id/aceptado_en/aceptado_por/eliminacion_iniciada_en/eliminacion_por',
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago'
     and column_name in ('abono_id', 'aceptado_en', 'aceptado_por', 'eliminacion_iniciada_en', 'eliminacion_por'))::text,
  '5', case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago'
     and column_name in ('abono_id', 'aceptado_en', 'aceptado_por', 'eliminacion_iniciada_en', 'eliminacion_por')) = 5 then 'OK' else 'FALLÓ' end
union all
select 'RPCs nuevas presentes (soporte_eliminar_reclamar/_cerrar, registrar_abono_con_soporte, f354_destinatarios_rechazo)',
  (
    (to_regprocedure('public.soporte_eliminar_reclamar(bigint,uuid)') is not null)::int +
    (to_regprocedure('public.soporte_eliminar_cerrar(bigint,uuid)') is not null)::int +
    (to_regprocedure('public.registrar_abono_con_soporte(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text,bigint)') is not null)::int +
    (to_regprocedure('public.f354_destinatarios_rechazo(bigint)') is not null)::int
  )::text,
  '4',
  case when (
    (to_regprocedure('public.soporte_eliminar_reclamar(bigint,uuid)') is not null)::int +
    (to_regprocedure('public.soporte_eliminar_cerrar(bigint,uuid)') is not null)::int +
    (to_regprocedure('public.registrar_abono_con_soporte(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text,bigint)') is not null)::int +
    (to_regprocedure('public.f354_destinatarios_rechazo(bigint)') is not null)::int
  ) = 4 then 'OK' else 'FALLÓ' end
union all
select 'sin soportes con abono_id/eliminacion_iniciada_en inconsistentes (chequeo de datos, no de esquema)',
  (select count(*) from public.contrato_soportes_pago where (abono_id is null) <> (aceptado_en is null) or (eliminacion_iniciada_en is null) <> (eliminacion_por is null))::text,
  '0',
  case when (select count(*) from public.contrato_soportes_pago where (abono_id is null) <> (aceptado_en is null) or (eliminacion_iniciada_en is null) <> (eliminacion_por is null)) = 0 then 'OK' else 'FALLÓ' end
union all
select 'f281_soportes_no_borrar endurecida (permite DELETE autorizado, TG_OP)',
  (select (p.prosrc like '%TG_OP%' and p.prosrc like '%eliminacion_iniciada_en%')::text from pg_proc p where p.oid = to_regprocedure('public.f281_soportes_no_borrar()')),
  'true',
  case when (select (p.prosrc like '%TG_OP%' and p.prosrc like '%eliminacion_iniciada_en%') from pg_proc p where p.oid = to_regprocedure('public.f281_soportes_no_borrar()')) then 'OK' else 'FALLÓ' end
union all
select 'f281_soportes_update permite las 2 transiciones nuevas (abono_id / eliminacion_iniciada_en)',
  (select (p.prosrc like '%aceptado_por%' and p.prosrc like '%eliminacion_iniciada_en%') from pg_proc p where p.oid = to_regprocedure('public.f281_soportes_update()'))::text,
  'true',
  case when (select (p.prosrc like '%aceptado_por%' and p.prosrc like '%eliminacion_iniciada_en%') from pg_proc p where p.oid = to_regprocedure('public.f281_soportes_update()')) then 'OK' else 'FALLÓ' end
union all
select 'VEREDICTO', '', '',
  case when
    (select a.attname from pg_attribute a join pg_index i on i.indrelid = a.attrelid and a.attnum = i.indkey[0] where i.indrelid = 'public.soporte_rechazo_aviso'::regclass and i.indisprimary) = 'id'
    and (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago'
         and column_name in ('abono_id', 'aceptado_en', 'aceptado_por', 'eliminacion_iniciada_en', 'eliminacion_por')) = 5
    and to_regprocedure('public.soporte_eliminar_reclamar(bigint,uuid)') is not null
    and to_regprocedure('public.registrar_abono_con_soporte(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text,bigint)') is not null
  then 'CORRECTA'
  else 'REVISAR — alguna comprobación de arriba falló'
  end;
