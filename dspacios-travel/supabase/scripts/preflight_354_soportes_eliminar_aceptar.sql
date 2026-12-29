-- Preflight 354 — SOLO LECTURA, UNA sola consulta. Ejecutar ANTES de aplicar la migración 354 (soportes de pago: eliminar un rechazado + aceptar vinculando a un abono).
-- No escribe nada y no hay nada que copiar ni editar: la migración 354 YA trae las listas de md5 verificados de las 8 funciones que reemplaza (`v_rechazar … v_update`); este
-- preflight compara el cuerpo REAL instalado en esta base contra esas MISMAS listas (un valor «antes» = el cuerpo de la 281/345, y un valor «después» = el de la propia 354).
-- Ninguna instrucción pide pegar hashes en la migración: una migración ya auditada o aplicada NO se reescribe. La prueba `pruebas/soportesPreflight463.test.ts` falla si los
-- md5 de abajo dejan de coincidir con los de la migración.
--
-- Estados por fila:  OK = lo que debe ser antes de aplicar · APLICADA = ya está como lo deja la 354 · BLOQUEA = no se puede aplicar tal cual (falta algo o está modificado).
-- VEREDICTO agrega TODAS las filas: basta una en BLOQUEA para que sea «NO APLICAR» (y nombra cuáles); una base a medio aplicar también bloquea.
with
fn(funcion, firma, antes_md5, despues_md5) as (values
  ('soporte_rechazar',              'public.soporte_rechazar(bigint,uuid,text)',                        '5d19f96aa882f3014df3122396570c99', '277c76e9558c2c4964fb46a2af8b1d85'),
  ('soporte_corregir',              'public.soporte_corregir(bigint,uuid,text,text,text,bigint,text)',  'bf608cc85a2202428d9f66d168ff766d', '57840e47b4c86daa7c98a28e6012ac63'),
  ('soporte_retirar',               'public.soporte_retirar(bigint,uuid,text)',                         '6c2ae7e0a675c5edd275537977f247f6', '1eb7d11f736dbc7117cc1c857a093a7b'),
  ('soporte_reemplazar',            'public.soporte_reemplazar(bigint,uuid,text,text,text,bigint,text)', '9bbca598c56ea9affd60ef17dcb16b6d', '68f1a7b6e8062523e149720f546d93b2'),
  ('soporte_rechazo_aviso_reclamar','public.soporte_rechazo_aviso_reclamar(bigint)',                    '28c3a8b1f42945acd4f6f5e1dc5f45d5', 'c189227ee1168cc66a826d5da0450533'),
  ('soporte_rechazo_aviso_cerrar',  'public.soporte_rechazo_aviso_cerrar(bigint,text,integer,text)',    '119dd8562bdb742e8e2a57fec71f5de0', 'a9fc33a7e348c815fbba33886dd3c8c4'),
  ('f281_soportes_no_borrar',       'public.f281_soportes_no_borrar()',                                 'e08bd1a127637dec0653e384f1dca399', '75a019bf911aac14ccae732f74cd27e3'),
  ('f281_soportes_update',          'public.f281_soportes_update()',                                    '89b9ca09d12272dd4040d2cb3c037961', 'd8d9cee40385510ad0e6280fee896f46')
),
est as (
  select f.funcion, f.antes_md5, f.despues_md5, to_regprocedure(f.firma) as oid, md5(replace(p.prosrc, chr(13), '')) as md5
    from fn f left join pg_proc p on p.oid = to_regprocedure(f.firma)
),
marca as (
  select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'abono_id') as aplicada
),
pre(ord, control, observado, esperado, estado) as (
  select 10, 'tabla public.contrato_soportes_pago (281)', coalesce(to_regclass('public.contrato_soportes_pago')::text, 'falta'), 'existe',
         case when to_regclass('public.contrato_soportes_pago') is not null then 'OK' else 'BLOQUEA' end
  union all
  select 11, 'tabla public.soporte_rechazo_aviso (345)', coalesce(to_regclass('public.soporte_rechazo_aviso')::text, 'falta'), 'existe',
         case when to_regclass('public.soporte_rechazo_aviso') is not null then 'OK' else 'BLOQUEA' end
  union all
  select 12, 'columna contrato_soportes_pago.corrige_id (345)',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'corrige_id') then 'existe' else 'falta' end, 'existe',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'corrige_id') then 'OK' else 'BLOQUEA' end
  union all
  select 13, 'función registrar_abono_moneda (313) — la que envuelve registrar_abono_con_soporte',
         coalesce(to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)')::text, 'falta'), 'existe',
         case when to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)') is not null then 'OK' else 'BLOQUEA' end
  union all
  select 14, 'función f281_exigir_actor(uuid) (281)', coalesce(to_regprocedure('public.f281_exigir_actor(uuid)')::text, 'falta'), 'existe',
         case when to_regprocedure('public.f281_exigir_actor(uuid)') is not null then 'OK' else 'BLOQUEA' end
  union all
  select 15, 'función f281_bloquear_contrato_del_soporte(bigint) (281)', coalesce(to_regprocedure('public.f281_bloquear_contrato_del_soporte(bigint)')::text, 'falta'), 'existe',
         case when to_regprocedure('public.f281_bloquear_contrato_del_soporte(bigint)') is not null then 'OK' else 'BLOQUEA' end
  union all
  select 16, 'función soporte_verificar_identidad(text) (284)', coalesce(to_regprocedure('public.soporte_verificar_identidad(text)')::text, 'falta'), 'existe',
         case when to_regprocedure('public.soporte_verificar_identidad(text)') is not null then 'OK' else 'BLOQUEA' end
  union all
  select 17, 'función f281_destinatarios(text,uuid) (281)', coalesce(to_regprocedure('public.f281_destinatarios(text,uuid)')::text, 'falta'), 'existe',
         case when to_regprocedure('public.f281_destinatarios(text,uuid)') is not null then 'OK' else 'BLOQUEA' end
  union all
  -- Los 8 cuerpos: «antes» (281/345) → listo; «después» (354) → ya aplicada; cualquier otra cosa → modificado o ausente: BLOQUEA.
  select 100 + row_number() over (order by funcion), 'cuerpo de ' || funcion,
         case when oid is null then 'falta la función'
              when md5 = antes_md5 then 'md5 ' || md5 || ' (antes de la 354)'
              when md5 = despues_md5 then 'md5 ' || md5 || ' (como la deja la 354)'
              else 'MODIFICADA: md5 ' || md5 end,
         'md5 ' || antes_md5 || ' (antes) o ' || despues_md5 || ' (después)',
         case when oid is null then 'BLOQUEA' when md5 = antes_md5 then 'OK' when md5 = despues_md5 then 'APLICADA' else 'BLOQUEA' end
    from est
  union all
  select 200, 'coherencia: la marca de aplicación (columna abono_id) y los 8 cuerpos cuentan lo mismo',
         case when (select aplicada from marca) and not exists (select 1 from est where md5 is distinct from despues_md5) then 'aplicada por completo'
              when not (select aplicada from marca) and not exists (select 1 from est where md5 = despues_md5) then 'sin aplicar'
              else 'MEZCLA: ' || case when (select aplicada from marca) then 'existe abono_id' else 'no existe abono_id' end
                   || ' pero ' || (select count(*) from est where md5 = despues_md5) || ' de 8 cuerpos ya son los de la 354' end,
         'aplicada por completo, o sin aplicar',
         case when (select aplicada from marca) and not exists (select 1 from est where md5 is distinct from despues_md5) then 'APLICADA'
              when not (select aplicada from marca) and not exists (select 1 from est where md5 = despues_md5) then 'OK'
              else 'BLOQUEA' end
  union all
  -- Datos: la 354 vuelve NOT NULL columnas que rellena desde el soporte de cada aviso; un aviso cuyo soporte ya no existe no se podría completar.
  select 210, 'avisos de rechazo cuyo soporte ya no existe (no se podrían completar)',
         case when to_regclass('public.soporte_rechazo_aviso') is null or to_regclass('public.contrato_soportes_pago') is null then 'n/d'
              when (select aplicada from marca) then 'n/d (ya aplicada)'
              else (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.soporte_rechazo_aviso a where not exists (select 1 from public.contrato_soportes_pago s where s.id = a.soporte_id)', false, true, '')))[1]::text end,
         '0',
         case when to_regclass('public.soporte_rechazo_aviso') is null or to_regclass('public.contrato_soportes_pago') is null then 'OK'
              when (select aplicada from marca) then 'OK'
              when (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.soporte_rechazo_aviso a where not exists (select 1 from public.contrato_soportes_pago s where s.id = a.soporte_id)', false, true, '')))[1]::text = '0' then 'OK'
              else 'BLOQUEA' end
),
resumen as (
  select count(*) filter (where estado = 'BLOQUEA') as n_bloquea,
         string_agg(control, ' · ' order by ord) filter (where estado = 'BLOQUEA') as cuales,
         (select aplicada from marca) as aplicada
    from pre
)
select ord, control, observado, esperado, estado from pre
union all
select 9999, 'VEREDICTO', '', '',
  case when r.n_bloquea > 0 then 'NO APLICAR — ' || r.n_bloquea || ' control(es) bloquean: ' || r.cuales
       when r.aplicada then 'YA APLICADA — no re-aplicar la 354; corre postcheck_354'
       else 'LISTA PARA APLICAR — prerrequisitos presentes y los 8 cuerpos coinciden con los md5 verificados dentro de la 354 (nada que copiar ni editar)' end
  from resumen r
order by 1;
