-- POSTCHECK 381 · conversión histórica de nombres a mayúsculas — UNA consulta integral, SOLO LECTURA. Ejecutar COMPLETA después de la 381 en el mismo ambiente (TEST).
-- REQUIERE la 381 aplicada (si no, falla con «no existe el esquema p381_priv»: eso ya es la respuesta). Devuelve una fila por control: orden · sección · control · observado · esperado · veredicto (OK / INFO / REVISAR / FALLA). La última fila es el veredicto global.
-- Verifica: (A) la migración quedó aplicada y su inventario es el mismo que el del preflight; (B) cada celda del inventario quedó normalizada o está en la lista de omitidas con su motivo
-- (cobertura = 0 celdas pendientes sin motivo); (C) el respaldo es íntegro y coincide con lo cambiado; (D) los datos que NO son nombre y las tablas congeladas no cambiaron
-- (huellas antes/después grabadas por la propia migración dentro de su transacción); (E) control de acceso del respaldo; (F) disparadores restaurados. No devuelve nombres de personas.

with
plant as (
  select
    $t$case when %1$s is null then null when btrim(%1$s) = '' then %1$s when lower(btrim(%1$s)) = 'sin especificar' then %1$s else upper(btrim(%1$s)) end$t$ as n_t,
    $t$case when %1$s is null then null when btrim(%1$s) = '' then %1$s when lower(btrim(%1$s)) = 'sin especificar' then %1$s when %1$s ~ '@|://' or %1$s ~* '^\s*www\.' or length(regexp_replace(%1$s, '\D', '', 'g')) >= 7 then %1$s else upper(btrim(%1$s)) end$t$ as c_t
),
inv (orden, tabla, columna, ruta, modo, excl, motivo) as (
  values
-- BEGIN INVENTARIO 381
(1,'ventas','cliente',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a where a.snapshot->>'numeroContrato' = t.numero_contrato)$q$,'cuenta_cobro_firmada'),
(2,'ventas','titular_nombre',null::text[],'n',null::text,null::text),
(3,'ventas','asesor',null::text[],'n',null::text,null::text),
(4,'ventas','asesor_firma_nombre',null::text[],'n',null::text,null::text),
(5,'ventas','agencia_nombre',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a where a.snapshot->>'numeroContrato' = t.numero_contrato)$q$,'cuenta_cobro_firmada'),
(6,'ventas','agencia_asesor',null::text[],'n',null::text,null::text),
(7,'ventas','freelance_nombre',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a where a.snapshot->>'numeroContrato' = t.numero_contrato)$q$,'cuenta_cobro_firmada'),
(8,'contrato_pasajeros','nombre',null::text[],'n',null::text,null::text),
(9,'contrato_pasajeros','nombres',null::text[],'n',null::text,null::text),
(10,'contrato_pasajeros','apellidos',null::text[],'n',null::text,null::text),
(11,'abonos','cliente',null::text[],'n',null::text,null::text),
(12,'abonos','recibido_por',null::text[],'n',null::text,null::text),
(13,'cuentas_por_pagar','proveedor',null::text[],'n',$q$t.aceptacion_63_id is not null$q$,'oferta_63_aceptada'),
(14,'contrato_hoteles','proveedor',null::text[],'n',null::text,null::text),
(15,'contrato_servicios','proveedor',null::text[],'n',null::text,null::text),
(16,'vouchers','proveedor',null::text[],'n',null::text,null::text),
(17,'aliados_b2b','aliado',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a where a.clave = 'ab:' || t.id or a.snapshot->>'numeroContrato' = t.numero_contrato)$q$,'cuenta_cobro_firmada'),
(18,'aliados_b2b','contacto',null::text[],'c',null::text,null::text),
(19,'facturacion','cliente',null::text[],'n',$q$nullif(btrim(t.numero_factura), '') is not null or nullif(btrim(t.estado_dian), '') is not null$q$,'factura_emitida'),
(20,'liquidacion_comisiones','asesor',null::text[],'n',null::text,null::text),
(21,'rentabilidad','asesor',null::text[],'n',null::text,null::text),
(22,'sillas','asesor',null::text[],'n',null::text,null::text),
(23,'sillas','agencia',null::text[],'n',null::text,null::text),
(24,'sillas','pasajero_nombres',null::text[],'n',null::text,null::text),
(25,'sillas','pasajero_apellidos',null::text[],'n',null::text,null::text),
(26,'sillas','inf_nombres',null::text[],'n',null::text,null::text),
(27,'sillas','inf_apellidos',null::text[],'n',null::text,null::text),
(28,'sillas','responsable_menor',null::text[],'n',null::text,null::text),
(29,'usuarios','nombre',null::text[],'n',null::text,null::text),
(30,'aliados','nombre',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a where a.aliado_id = t.id)$q$,'cuenta_cobro_firmada'),
(31,'aliados','contacto',null::text[],'c',null::text,null::text),
(32,'proveedores','nombre',null::text[],'n',null::text,null::text),
(33,'proveedores','contacto',null::text[],'c',null::text,null::text),
(34,'asesores','nombre',null::text[],'n',null::text,null::text),
(35,'crm_contactos','nombre',null::text[],'n',null::text,null::text),
(36,'crm_leads','nombre',null::text[],'n',null::text,null::text),
(37,'b2b_solicitudes','nombre',null::text[],'n',null::text,null::text),
(38,'b2b_solicitudes','contacto',null::text[],'c',null::text,null::text),
(39,'aliado_clientes','nombre',null::text[],'n',null::text,null::text),
(40,'pe_empleados','nombre',null::text[],'n',null::text,null::text),
(41,'web_testimonios','nombre',null::text[],'n',null::text,null::text),
(42,'crm_email_config','remitente_nombre',null::text[],'n',null::text,null::text),
(43,'agencias','razon_social',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a join public.ventas v on v.numero_contrato = a.snapshot->>'numeroContrato' where v.tenant = t.tenant)$q$,'cuenta_cobro_firmada'),
(44,'agencias','nombre_comercial',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a join public.ventas v on v.numero_contrato = a.snapshot->>'numeroContrato' where v.tenant = t.tenant)$q$,'cuenta_cobro_firmada'),
(45,'agencias','representante_legal',null::text[],'n',null::text,null::text),
(46,'proveedores_datos_sensibles','razon_social',null::text[],'n',null::text,null::text),
(47,'cotizaciones','cliente',null::text[],'n',null::text,null::text),
(48,'cotizaciones','payload','{cliente,nombres}'::text[],'n',null::text,null::text),
(49,'cotizaciones','payload','{cliente,apellidos}'::text[],'n',null::text,null::text),
(50,'cotizaciones','detalle','{venta,cliente}'::text[],'n',null::text,null::text),
(51,'cotizacion_pasajeros_aliado','pasajeros','{*,nombres}'::text[],'n',null::text,null::text),
(52,'cotizacion_pasajeros_aliado','pasajeros','{*,apellidos}'::text[],'n',null::text,null::text),
(53,'vouchers','contenido','{titular}'::text[],'n',null::text,null::text),
(54,'vouchers','contenido','{vendedor}'::text[],'n',null::text,null::text),
(55,'vouchers','contenido','{elaboradoPor}'::text[],'n',null::text,null::text),
(56,'vouchers','contenido','{proveedor}'::text[],'n',null::text,null::text)
-- END INVENTARIO 381
),
slot as (
  select i.*, (c.table_name is not null) as existe, (to_regclass('public.' || quote_ident(i.tabla)) is not null) as tabla_ok,
         case
           when i.ruta is null then format('t.%I', i.columna)
           when i.ruta[1] = '*' then format('(e->>%L)', i.ruta[2])
           else format('(t.%I #>> %L::text[])', i.columna, i.ruta)
         end as v
  from inv i left join information_schema.columns c on c.table_schema = 'public' and c.table_name = i.tabla and c.column_name = i.columna
),
cond as (
  select s.*,
    case when s.modo = 'c' then format((select c_t from plant), s.v) else format((select n_t from plant), s.v) end as f,
    case
      when s.ruta is null then format('t.%I is distinct from (%s)', s.columna, case when s.modo = 'c' then format((select c_t from plant), s.v) else format((select n_t from plant), s.v) end)
      when s.ruta[1] = '*' then format('exists (select 1 from jsonb_array_elements(case when jsonb_typeof(t.%1$I) = ''array'' then t.%1$I else ''[]''::jsonb end) e where jsonb_typeof(e->%2$L) = ''string'' and (e->>%2$L) is distinct from (%3$s))', s.columna, s.ruta[2], case when s.modo = 'c' then format((select c_t from plant), s.v) else format((select n_t from plant), s.v) end)
      else format('jsonb_typeof(t.%1$I #> %2$L::text[]) = ''string'' and %3$s is distinct from (%4$s)', s.columna, s.ruta, s.v, case when s.modo = 'c' then format((select c_t from plant), s.v) else format((select n_t from plant), s.v) end)
    end as cambia
  from slot s
),
cnt as (
  select c.orden, c.tabla, c.columna, c.ruta, c.modo, c.motivo, c.existe, c.tabla_ok,
    case when c.existe and c.tabla_ok then (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I t where %s', c.tabla, c.cambia), false, true, '')))[1]::text::bigint end as pendientes,
    case when c.existe and c.tabla_ok and c.excl is not null then (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I t where (%s) and (%s)', c.tabla, c.cambia, c.excl), false, true, '')))[1]::text::bigint end as excluidas,
    case when c.existe and c.tabla_ok and to_regclass('p381_priv.omitido') is not null then (xpath('/row/c/text()', query_to_xml(format($e$select count(*) as c from public.%1$I t where (%2$s) and exists (select 1 from p381_priv.omitido o where o.tabla = %1$L and o.motivo = 'error_regla_base' and o.pk = jsonb_build_object(%3$s))$e$,
      c.tabla, c.cambia, (select string_agg(format('%L, t.%I', a.attname::text, a.attname), ', ' order by k.ord) from pg_index ix cross join lateral unnest(ix.indkey::smallint[]) with ordinality k(attnum, ord) join pg_attribute a on a.attrelid = ix.indrelid and a.attnum = k.attnum where ix.indrelid = to_regclass('public.' || quote_ident(c.tabla)) and ix.indisprimary)), false, true, '')))[1]::text::bigint end as con_error,
    case when to_regclass('p381_priv.respaldo') is not null then (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from p381_priv.respaldo where tabla = %L and columna = %L and (ruta is not distinct from %3$L::text[] or ((%3$L::text[])[1] = ''*'' and ruta[2:] is not distinct from (%3$L::text[])[2:] and ruta[1] ~ ''^[0-9]+$'')) and restaurado_en is null', c.tabla, c.columna, c.ruta), false, true, '')))[1]::text::bigint end as respaldadas,
    case when to_regclass('p381_priv.respaldo') is not null and c.existe and c.tabla_ok then (xpath('/row/c/text()', query_to_xml(format(
      $e$select count(*) as c from p381_priv.respaldo r join public.%1$I t on %2$s where r.tabla = %1$L and r.columna = %3$L and (r.ruta is not distinct from %4$L::text[] or ((%4$L::text[])[1] = '*' and r.ruta[2:] is not distinct from (%4$L::text[])[2:] and r.ruta[1] ~ '^[0-9]+$')) and r.restaurado_en is null and ((to_jsonb(t) -> %3$L) #>> coalesce(r.ruta, '{}'::text[])) is distinct from r.valor_nuevo$e$,
      c.tabla, (select string_agg(format('t.%I = (r.pk->>%L)::%s', a.attname, a.attname::text, format_type(a.atttypid, a.atttypmod)), ' and ') from pg_index ix cross join lateral unnest(ix.indkey::smallint[]) k(attnum) join pg_attribute a on a.attrelid = ix.indrelid and a.attnum = k.attnum where ix.indrelid = to_regclass('public.' || quote_ident(c.tabla)) and ix.indisprimary), c.columna, c.ruta), false, true, '')))[1]::text::bigint end as editadas_despues
  from cond c
),
roles as (select r from unnest(array['anon', 'authenticated', 'service_role']) r where exists (select 1 from pg_roles where rolname = r)),
filas (orden, seccion, control, observado, esperado, veredicto) as (
  select 1, 'A. Aplicación', 'El esquema privado p381_priv y sus 3 almacenes existen',
         (select count(*) from (values (to_regclass('p381_priv.respaldo')), (to_regclass('p381_priv.omitido')), (to_regclass('p381_priv.verificacion'))) v(x) where x is not null)::text, '3',
         case when to_regclass('p381_priv.respaldo') is not null and to_regclass('p381_priv.omitido') is not null and to_regclass('p381_priv.verificacion') is not null then 'OK' else 'FALLA' end
  union all select 2, 'A. Aplicación', 'El inventario de este postcheck es idéntico al que aplicó la migración (diferencias en ambos sentidos)',
         (select count(*) from ((select orden, tabla, columna, ruta, modo, excl, motivo from p381_priv.inventario() except select orden, tabla, columna, ruta, modo, excl, motivo from inv) union all (select orden, tabla, columna, ruta, modo, excl, motivo from inv except select orden, tabla, columna, ruta, modo, excl, motivo from p381_priv.inventario())) d)::text, '0',
         case when (select count(*) from ((select orden, tabla, columna, ruta, modo, excl, motivo from p381_priv.inventario() except select orden, tabla, columna, ruta, modo, excl, motivo from inv) union all (select orden, tabla, columna, ruta, modo, excl, motivo from inv except select orden, tabla, columna, ruta, modo, excl, motivo from p381_priv.inventario())) d) = 0 then 'OK' else 'FALLA' end
  union all select 3, 'A. Aplicación', 'Corridas de la migración registradas (verificaciones grabadas)',
         case when to_regclass('p381_priv.verificacion') is null then '0' else (select count(distinct aplicado_en) from p381_priv.verificacion)::text end, '≥ 1',
         case when to_regclass('p381_priv.verificacion') is not null and exists (select 1 from p381_priv.verificacion) then 'OK' else 'FALLA' end
  union all select 10, 'B. Cobertura', 'Celdas que siguen necesitando conversión y NO tienen un límite explícito (debe ser 0: así una segunda aplicación no cambiaría nada)',
         (select coalesce(sum(pendientes - coalesce(excluidas, 0) - coalesce(con_error, 0)), 0) from cnt)::text, '0',
         case when (select coalesce(sum(pendientes - coalesce(excluidas, 0) - coalesce(con_error, 0)), 0) from cnt) = 0 then 'OK' else 'FALLA' end
  union all select 11, 'B. Cobertura', 'Celdas que quedan SIN convertir por un límite explícito (firma, oferta #63 aceptada, factura emitida)',
         (select coalesce(sum(excluidas), 0) from cnt)::text, '0, o la lista que aceptó el dueño', case when (select coalesce(sum(excluidas), 0) from cnt) = 0 then 'OK' else 'REVISAR' end
  union all select 12, 'B. Cobertura', 'Filas rechazadas por una regla de la base (error_regla_base) — quedaron sin convertir y sin tocar',
         case when to_regclass('p381_priv.omitido') is null then 'n/d' else (select count(*) from p381_priv.omitido where motivo = 'error_regla_base')::text end, '0',
         case when to_regclass('p381_priv.omitido') is not null and not exists (select 1 from p381_priv.omitido where motivo = 'error_regla_base') then 'OK' else 'REVISAR' end
  union all select 13, 'B. Cobertura', 'Celdas que siguen sin convertir por esas filas rechazadas (error_regla_base): no se tocaron',
         (select coalesce(sum(con_error), 0) from cnt)::text, '0', case when (select coalesce(sum(con_error), 0) from cnt) = 0 then 'OK' else 'REVISAR' end
  union all select 20, 'C. Respaldo', 'Celdas respaldadas vigentes (valor original guardado, aún no restauradas)',
         case when to_regclass('p381_priv.respaldo') is null then 'n/d' else (select count(*) from p381_priv.respaldo where restaurado_en is null)::text end, 'igual a las celdas aplicables del preflight', 'INFO'
  union all select 21, 'C. Respaldo', 'Respaldos cuyo valor nuevo NO es exactamente la regla aplicada al original (debe ser 0)',
         case when to_regclass('p381_priv.respaldo') is null then 'n/d' else (select count(*) from p381_priv.respaldo r join inv i on i.tabla = r.tabla and i.columna = r.columna and (i.ruta is not distinct from r.ruta or (i.ruta[1] = '*' and r.ruta[2:] is not distinct from i.ruta[2:] and r.ruta[1] ~ '^[0-9]+$')) where r.valor_nuevo is distinct from p381_priv.mayus(r.valor_original, i.modo))::text end, '0',
         case when to_regclass('p381_priv.respaldo') is not null and not exists (select 1 from p381_priv.respaldo r join inv i on i.tabla = r.tabla and i.columna = r.columna and (i.ruta is not distinct from r.ruta or (i.ruta[1] = '*' and r.ruta[2:] is not distinct from i.ruta[2:] and r.ruta[1] ~ '^[0-9]+$')) where r.valor_nuevo is distinct from p381_priv.mayus(r.valor_original, i.modo)) then 'OK' else 'FALLA' end
  union all select 22, 'C. Respaldo', 'Respaldos vigentes que no corresponden a ninguna celda del inventario (debe ser 0)',
         case when to_regclass('p381_priv.respaldo') is null then 'n/d' else (select count(*) from p381_priv.respaldo r where not exists (select 1 from inv i where i.tabla = r.tabla and i.columna = r.columna and (i.ruta is not distinct from r.ruta or (i.ruta[1] = '*' and r.ruta[2:] is not distinct from i.ruta[2:] and r.ruta[1] ~ '^[0-9]+$'))))::text end, '0',
         case when to_regclass('p381_priv.respaldo') is not null and not exists (select 1 from p381_priv.respaldo r where not exists (select 1 from inv i where i.tabla = r.tabla and i.columna = r.columna and (i.ruta is not distinct from r.ruta or (i.ruta[1] = '*' and r.ruta[2:] is not distinct from i.ruta[2:] and r.ruta[1] ~ '^[0-9]+$')))) then 'OK' else 'FALLA' end
  union all select 23, 'C. Respaldo', 'Celdas respaldadas que se editaron DESPUÉS de la migración (el rollback no las pisará)',
         (select coalesce(sum(editadas_despues), 0) from cnt)::text, 'informativo (0 justo después de aplicar)', 'INFO'
  union all select 30, 'D. Datos que no son nombre', 'Huellas «todo menos los nombres» antes = después (grabadas por la migración; incluye importes, correos, teléfonos, documentos y relaciones)',
         case when to_regclass('p381_priv.verificacion') is null then 'n/d' else (select count(*) filter (where not ok) from p381_priv.verificacion where tipo = 'no_nombres')::text || ' tablas distintas de ' || (select count(*) from p381_priv.verificacion where tipo = 'no_nombres' and aplicado_en = (select max(aplicado_en) from p381_priv.verificacion))::text || ' de la última corrida' end, '0 distintas',
         case when to_regclass('p381_priv.verificacion') is not null and not exists (select 1 from p381_priv.verificacion where tipo = 'no_nombres' and not ok) then 'OK' else 'FALLA' end
  union all select 31, 'D. Datos que no son nombre', 'Tablas congeladas (condiciones, opciones, versiones, aceptaciones firmadas, ofertas #63, planes, libros) idénticas antes y después',
         case when to_regclass('p381_priv.verificacion') is null then 'n/d' else (select count(*) filter (where not ok) from p381_priv.verificacion where tipo = 'congelada')::text || ' tablas distintas' end, '0 distintas',
         case when to_regclass('p381_priv.verificacion') is not null and not exists (select 1 from p381_priv.verificacion where tipo = 'congelada' and not ok) then 'OK' else 'FALLA' end
  union all select 32, 'D. Datos que no son nombre', 'Filas de auditoría generadas por la migración (una por fila cambiada, hechas por el disparador de auditoría)',
         (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.auditoria where creado_en >= coalesce((select min(aplicado_en) from p381_priv.respaldo), now())', false, true, '')))[1]::text, 'informativo', 'INFO'
  union all select 40, 'E. Acceso al respaldo', 'Roles de la aplicación (anon, authenticated, service_role) con algún privilegio sobre las tablas del respaldo',
         (select count(*) from roles r cross join (values ('p381_priv.respaldo'), ('p381_priv.omitido'), ('p381_priv.verificacion')) t(n) where to_regclass(t.n) is not null and (has_table_privilege(r.r, t.n, 'select') or has_table_privilege(r.r, t.n, 'insert') or has_table_privilege(r.r, t.n, 'update') or has_table_privilege(r.r, t.n, 'delete')))::text, '0',
         case when not exists (select 1 from roles r cross join (values ('p381_priv.respaldo'), ('p381_priv.omitido'), ('p381_priv.verificacion')) t(n) where to_regclass(t.n) is not null and (has_table_privilege(r.r, t.n, 'select') or has_table_privilege(r.r, t.n, 'insert') or has_table_privilege(r.r, t.n, 'update') or has_table_privilege(r.r, t.n, 'delete'))) then 'OK' else 'FALLA' end
  union all select 41, 'E. Acceso al respaldo', 'Roles de la aplicación con uso del esquema p381_priv o ejecución de sus funciones',
         (select count(*) from roles r where has_schema_privilege(r.r, 'p381_priv', 'usage') or has_function_privilege(r.r, 'p381_priv.aplicar()', 'execute') or has_function_privilege(r.r, 'p381_priv.mayus(text, text)', 'execute'))::text, '0',
         case when to_regnamespace('p381_priv') is not null and not exists (select 1 from roles r where has_schema_privilege(r.r, 'p381_priv', 'usage') or has_function_privilege(r.r, 'p381_priv.aplicar()', 'execute') or has_function_privilege(r.r, 'p381_priv.mayus(text, text)', 'execute')) then 'OK' else 'FALLA' end
  union all select 42, 'E. Acceso al respaldo', 'Tablas del respaldo con RLS activa y forzada',
         (select count(*) from pg_class where oid in (select to_regclass(n) from (values ('p381_priv.respaldo'), ('p381_priv.omitido'), ('p381_priv.verificacion')) t(n) where to_regclass(n) is not null) and relrowsecurity and relforcerowsecurity)::text, '3',
         case when (select count(*) from pg_class where oid in (select to_regclass(n) from (values ('p381_priv.respaldo'), ('p381_priv.omitido'), ('p381_priv.verificacion')) t(n) where to_regclass(n) is not null) and relrowsecurity and relforcerowsecurity) = 3 then 'OK' else 'FALLA' end
  union all select 0, 'F. Disparadores', 'Guarda 380 (aceptación de cuenta de cobro con nombres vigentes) instalado y activo',
         exists (select 1 from pg_trigger where tgrelid = to_regclass('public.cuenta_cobro_aceptaciones') and tgname = 'trg_cuenta_cobro_nombres_vigentes' and tgenabled = 'O' and not tgisinternal)::text, 'true', case when exists (select 1 from pg_trigger where tgrelid = to_regclass('public.cuenta_cobro_aceptaciones') and tgname = 'trg_cuenta_cobro_nombres_vigentes' and tgenabled = 'O' and not tgisinternal) then 'OK' else 'FALLA' end
  union all select 50, 'F. Disparadores', 'trg_p63_costos_proveedores quedó ACTIVO (la migración lo desactiva solo dentro de su transacción)',
         coalesce((select tgenabled::text from pg_trigger where tgname = 'trg_p63_costos_proveedores' and tgrelid = 'public.proveedores'::regclass), 'no existe'), 'O',
         case when exists (select 1 from pg_trigger where tgname = 'trg_p63_costos_proveedores' and tgrelid = 'public.proveedores'::regclass and tgenabled = 'O') then 'OK' else 'FALLA' end
  union all select 51, 'F. Disparadores', 'Disparadores de la 379 para registros nuevos presentes',
         (select count(*) from pg_trigger where tgname = 'zz_nombres_mayusculas' and not tgisinternal)::text, '12', case when (select count(*) from pg_trigger where tgname = 'zz_nombres_mayusculas' and not tgisinternal) = 12 then 'OK' else 'REVISAR' end
  union all
  select 100 + c.orden, 'G. Detalle por celda', c.tabla || '.' || c.columna || coalesce(' ' || c.ruta::text, '') || coalesce(' — omitidas: ' || c.motivo, ''),
         'pendientes ' || coalesce(c.pendientes::text, 'n/d') || ' · omitidas por límite ' || coalesce(c.excluidas::text, '0') || ' · rechazadas por regla ' || coalesce(c.con_error::text, '0') || ' · respaldadas ' || coalesce(c.respaldadas::text, 'n/d'),
         'pendientes = omitidas + rechazadas',
         case when not c.existe or not c.tabla_ok then 'FALLA' when c.pendientes is distinct from coalesce(c.excluidas, 0) + coalesce(c.con_error, 0) then 'FALLA' else 'OK' end
  from cnt c
)
select orden, seccion, control, observado, esperado, veredicto from filas
union all
select 9999, 'Z. Resumen', 'Resultado del postcheck',
       (select count(*) from filas where veredicto = 'FALLA')::text || ' fallas · ' || (select count(*) from filas where veredicto = 'REVISAR')::text || ' por revisar', '0 fallas',
       case when (select count(*) from filas where veredicto = 'FALLA') > 0 then 'FALLA' when (select count(*) from filas where veredicto = 'REVISAR') > 0 then 'OK CON REVISIONES' else 'OK' end
order by orden;
