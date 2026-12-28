-- PREFLIGHT 381 · conversión histórica de nombres a mayúsculas — UNA consulta integral, SOLO LECTURA (no escribe nada, no toma candados de escritura).
-- Pegar COMPLETA en el editor SQL de TEST y ejecutar. Devuelve una fila por control: orden · sección · control · observado · esperado · veredicto.
-- Veredictos: OK (cumple) · INFO (dato para decidir/medir) · REVISAR (no bloquea, pero el dueño debe mirarlo antes de aplicar) · BLOQUEA (NO aplicar la 381 hasta resolverlo).
-- La última fila resume: APTO PARA APLICAR / NO APTO. Los conteos «por convertir» son exactamente las celdas que la 381 respaldará y cambiará (se comparan con el postcheck).
-- No contiene ni devuelve nombres de personas: solo conteos y nombres de tablas/columnas.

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
-- SQL de conteo por celda (se ejecuta con query_to_xml: solo SELECT count(*), de lectura)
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
    case when c.existe and c.tabla_ok then (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I t', c.tabla), false, true, '')))[1]::text::bigint end as total,
    case when c.existe and c.tabla_ok then (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I t where %s', c.tabla, c.cambia), false, true, '')))[1]::text::bigint end as por_cambiar,
    case when c.existe and c.tabla_ok and c.excl is not null then (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I t where (%s) and (%s)', c.tabla, c.cambia, c.excl), false, true, '')))[1]::text::bigint end as excluidas
  from cond c
),
-- Colisiones lógicas: nombres distintos hoy que serían idénticos mayúsculas (no hay índices únicos sobre estas columnas; son duplicados que el dueño querrá conocer)
dup as (
  select x.tabla, x.col, (xpath('/row/c/text()', query_to_xml(format(
    'select count(*) as c from (select upper(btrim(%1$I)) g from public.%2$I where %1$I is not null and btrim(%1$I) <> '''' group by 1 having count(*) > 1 and bool_or(%1$I is distinct from upper(btrim(%1$I)))) q', x.col, x.tabla), false, true, '')))[1]::text::bigint as grupos
  from (values ('aliados','nombre'),('proveedores','nombre'),('usuarios','nombre'),('asesores','nombre'),('aliado_clientes','nombre'),('crm_contactos','nombre')) x(tabla, col)
),
uniq as (
  select s.tabla, s.columna, count(distinct ix.indexrelid) as n
  from (select distinct tabla, columna from inv where ruta is null) s
  join pg_class t on t.relname = s.tabla and t.relnamespace = 'public'::regnamespace
  join pg_index ix on ix.indrelid = t.oid and ix.indisunique and not ix.indisprimary
   and exists (select 1 from generate_series(1, ix.indnatts) k where pg_get_indexdef(ix.indexrelid, k, true) ~ ('\m' || s.columna || '\M'))
  group by 1, 2
),
resumen as (
  select
    (select coalesce(sum(por_cambiar), 0) from cnt where ruta is null or ruta is not null) as celdas_totales,
    (select coalesce(sum(por_cambiar - coalesce(excluidas, 0)), 0) from cnt) as celdas_aplicables,
    (select coalesce(sum(coalesce(excluidas, 0)), 0) from cnt) as celdas_excluidas
),
filas (orden, seccion, control, observado, esperado, veredicto) as (
  select 1, 'A. Prerrequisitos', 'La conversión de mayúsculas respeta Ñ, tildes y ü en esta base (upper del servidor)',
         upper('ñáéíóúü ç'), 'ÑÁÉÍÓÚÜ Ç', case when upper('ñáéíóúü ç') = 'ÑÁÉÍÓÚÜ Ç' then 'OK' else 'BLOQUEA' end
  union all select 2, 'A. Prerrequisitos', 'El usuario actual puede crear el esquema privado y es dueño de las tablas del inventario',
         (has_schema_privilege(current_user, 'public', 'CREATE') and pg_has_role(current_user, (select relowner::regrole::text from pg_class where oid = 'public.ventas'::regclass), 'USAGE'))::text, 'true',
         case when has_schema_privilege(current_user, 'public', 'CREATE') and pg_has_role(current_user, (select relowner::regrole::text from pg_class where oid = 'public.ventas'::regclass), 'USAGE') then 'OK' else 'BLOQUEA' end
  union all select 3, 'A. Prerrequisitos', 'Celdas del inventario cuya tabla o columna NO existe en esta base',
         (select count(*) from cnt where not existe or not tabla_ok)::text, '0', case when (select count(*) from cnt where not existe or not tabla_ok) = 0 then 'OK' else 'BLOQUEA' end
  union all select 4, 'A. Prerrequisitos', 'Columnas JSON del inventario que no son jsonb',
         (select count(*) from inv i join information_schema.columns c on c.table_schema = 'public' and c.table_name = i.tabla and c.column_name = i.columna where i.ruta is not null and c.data_type <> 'jsonb')::text, '0',
         case when (select count(*) from inv i join information_schema.columns c on c.table_schema = 'public' and c.table_name = i.tabla and c.column_name = i.columna where i.ruta is not null and c.data_type <> 'jsonb') = 0 then 'OK' else 'BLOQUEA' end
  union all select 5, 'A. Prerrequisitos', 'Tablas del inventario sin llave primaria (la 381 identifica cada celda por su llave)',
         (select count(*) from (select distinct tabla from inv) x where to_regclass('public.' || quote_ident(x.tabla)) is not null and not exists (select 1 from pg_index ix where ix.indrelid = to_regclass('public.' || quote_ident(x.tabla)) and ix.indisprimary))::text, '0',
         case when (select count(*) from (select distinct tabla from inv) x where to_regclass('public.' || quote_ident(x.tabla)) is not null and not exists (select 1 from pg_index ix where ix.indrelid = to_regclass('public.' || quote_ident(x.tabla)) and ix.indisprimary)) = 0 then 'OK' else 'BLOQUEA' end
  union all select 6, 'A. Prerrequisitos', 'Índices únicos (no PK) que incluyen una columna de nombre a convertir (si hay, habría que analizar colisiones antes)',
         coalesce((select sum(n) from uniq), 0)::text, '0', case when coalesce((select sum(n) from uniq), 0) = 0 then 'OK' else 'BLOQUEA' end
  union all select 0, 'A. Prerrequisitos', 'Migración 380 (guarda: una aceptación de cuenta de cobro solo se registra con los nombres vivos) instalada y activa — OBLIGATORIA: sin ella una firma preparada antes podría registrarse con nombres anteriores durante la 381 o su rollback',
         exists (select 1 from pg_trigger where tgrelid = to_regclass('public.cuenta_cobro_aceptaciones') and tgname = 'trg_cuenta_cobro_nombres_vigentes' and tgenabled = 'O' and not tgisinternal)::text, 'true', case when exists (select 1 from pg_trigger where tgrelid = to_regclass('public.cuenta_cobro_aceptaciones') and tgname = 'trg_cuenta_cobro_nombres_vigentes' and tgenabled = 'O' and not tgisinternal) then 'OK' else 'BLOQUEA' end
  union all select 7, 'A. Prerrequisitos', 'Migración 379 (disparadores para registros NUEVOS) aplicada — recomendada, no obligatoria',
         (to_regprocedure('public.tg_nombres_mayusculas()') is not null)::text, 'true', case when to_regprocedure('public.tg_nombres_mayusculas()') is not null then 'OK' else 'REVISAR' end
  union all select 8, 'A. Prerrequisitos', 'Disparador trg_p63_costos_proveedores presente (la 381 lo desactiva solo durante la transacción)',
         (select count(*) from pg_trigger where tgname = 'trg_p63_costos_proveedores' and not tgisinternal)::text, '1', 'INFO'
  union all select 9, 'A. Prerrequisitos', '381 ya aplicada antes (celdas respaldadas vigentes en p381_priv.respaldo)',
         case when to_regclass('p381_priv.respaldo') is null then 'no existe' else (xpath('/row/c/text()', query_to_xml('select count(*) as c from p381_priv.respaldo where restaurado_en is null', false, true, '')))[1]::text end,
         '0 en la primera aplicación; repetir es seguro', 'INFO'
  union all select 10, 'B. Concurrencia y bloqueo', 'Sesiones de clientes activas ahora (la 381 bloquea ESCRITURAS en las tablas del inventario mientras corre)',
         (select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend' and state <> 'idle')::text, '0 (ventana tranquila)',
         case when (select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend' and state <> 'idle') = 0 then 'OK' else 'REVISAR' end
  union all select 11, 'B. Concurrencia y bloqueo', 'Transacciones abiertas hace más de 2 minutos (pueden retener candados y abortar la 381 por lock_timeout 15 s)',
         (select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and xact_start < now() - interval '2 minutes' and state <> 'idle')::text, '0',
         case when (select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and xact_start < now() - interval '2 minutes' and state <> 'idle') = 0 then 'OK' else 'REVISAR' end
  union all select 12, 'B. Concurrencia y bloqueo', 'Tamaño total de las tablas que se leen/bloquean (MB)',
         (select round(sum(pg_total_relation_size(to_regclass('public.' || quote_ident(t))))::numeric / 1048576, 1) from (select distinct tabla t from inv) x where to_regclass('public.' || quote_ident(t)) is not null)::text, 'informativo', 'INFO'
  union all select 13, 'B. Concurrencia y bloqueo', 'Contratos nacidos de un número reutilizado (la 381 declara su identidad para poder escribir sus tablas hijas)',
         (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.ventas where nacio_de_reuso is true', false, true, '')))[1]::text, 'informativo', 'INFO'
  union all select 14, 'C. Alcance', 'Celdas que la 381 convertiría (aplicables) — cada una queda respaldada con su valor original',
         (select celdas_aplicables from resumen)::text, 'informativo (comparar con el postcheck)', 'INFO'
  union all select 15, 'C. Alcance', 'Filas de auditoría que se generarán (una por fila cambiada; cota superior = celdas aplicables)',
         (select celdas_aplicables from resumen)::text, 'informativo', 'INFO'
  union all select 16, 'C. Alcance', 'Celdas que SE OMITEN por límites explícitos (firma, oferta #63 aceptada, factura emitida) — quedan registradas en p381_priv.omitido',
         (select celdas_excluidas from resumen)::text, '0, o una lista que el dueño acepte', case when (select celdas_excluidas from resumen) = 0 then 'OK' else 'REVISAR' end
  union all select 17, 'C. Alcance', 'Cuentas de cobro con aceptación firmada (inmutables; su hash incluye nombres)',
         (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.cuenta_cobro_aceptaciones', false, true, '')))[1]::text, 'informativo', 'INFO'
  union all select 18, 'C. Alcance', 'Obligaciones de proveedor de oferta #63 aceptada (proveedor protegido por p63_cxp_protegida)',
         (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.cuentas_por_pagar where aceptacion_63_id is not null', false, true, '')))[1]::text, 'informativo', 'INFO'
  union all select 19, 'D. Condiciones que harían fallar filas', 'Abonos por convertir de contratos con registro financiero pendiente (el disparador los rechaza: quedarían omitidos con error_regla_base)',
         (xpath('/row/c/text()', query_to_xml($b$select count(*) as c from public.abonos t join public.ventas v on v.numero_contrato = t.numero_contrato where v.financiero_estado = 'pendiente' and (t.cliente is distinct from upper(btrim(t.cliente)) or t.recibido_por is distinct from upper(btrim(t.recibido_por)))$b$, false, true, '')))[1]::text, '0',
         case when (xpath('/row/c/text()', query_to_xml($b$select count(*) as c from public.abonos t join public.ventas v on v.numero_contrato = t.numero_contrato where v.financiero_estado = 'pendiente' and (t.cliente is distinct from upper(btrim(t.cliente)) or t.recibido_por is distinct from upper(btrim(t.recibido_por)))$b$, false, true, '')))[1]::text::bigint = 0 then 'OK' else 'REVISAR' end
  union all
  select 100 + c.orden, 'E. Celdas por convertir', c.tabla || '.' || c.columna || coalesce(' ' || c.ruta::text, ''),
         coalesce(c.por_cambiar::text, 'n/d') || ' de ' || coalesce(c.total::text, 'n/d') || ' filas', 'informativo',
         case when not c.existe or not c.tabla_ok then 'BLOQUEA' else 'INFO' end
  from cnt c
  union all
  select 200 + c.orden, 'F. Omitidas por límite', c.tabla || '.' || c.columna || ' — ' || c.motivo, c.excluidas::text, '0, o aceptado por el dueño', case when c.excluidas > 0 then 'REVISAR' else 'OK' end
  from cnt c where c.motivo is not null
  union all
  select 300 + row_number() over (order by d.tabla), 'G. Duplicados lógicos', d.tabla || '.' || d.col || ' — grupos de nombres que pasarían a ser idénticos', d.grupos::text, '0', case when d.grupos = 0 then 'OK' else 'REVISAR' end
  from dup d
)
select orden, seccion, control, observado, esperado, veredicto from filas
union all
select 9999, 'Z. Resumen', 'Resultado del preflight',
       (select count(*) from filas where veredicto = 'BLOQUEA')::text || ' bloqueos · ' || (select count(*) from filas where veredicto = 'REVISAR')::text || ' por revisar',
       '0 bloqueos', case when (select count(*) from filas where veredicto = 'BLOQUEA') = 0 then 'APTO PARA APLICAR' else 'NO APTO' end
order by orden;
