-- ─────────────────────────────────────────────────────────────────────────
-- INICIALIZACIÓN SINTÉTICA · PR #461 · comisión B2B de Programas.   NO DESTRUCTIVA.
-- Para la base de REVISIÓN (TEST) o una base local desechable. Nunca producción. Nada viene de producción.
--
-- QUÉ HACE: INSERTA datos inventados (marcados "[461]", ids 46101-46109, correos @t461.test, contratos DTM-946101/DTM-946102)
--   y anota en `public.seed_461_registro` EXACTAMENTE las filas raíz que creó (prueba de propiedad para la limpieza).
-- Los programas [461] quedan SIN PUBLICAR (publicado = false): no aparecen en el tarifario público; se reservan desde Reservar → Programas con la cuenta interna.
-- QUÉ NO HACE: no borra, no actualiza y no sobrescribe NADA existente; no toca el catálogo (programas, proveedores, aliados),
--   las cuentas ni el avance de la revisión; no reinicia contraseñas ni borra usuarios de Auth.
-- COLISIONES: antes de escribir comprueba, de forma exacta, que ninguna llave ni nombre "[461]" exista ya. Si algo existe y no
--   está en el registro, se detiene con la lista y NO escribe nada (todo corre en una transacción).
-- YA INICIALIZADA: si el registro ya tiene la marca de esta semilla, se detiene con un aviso y no cambia nada.
-- CUENTAS: por defecto crea 3 cuentas sintéticas nuevas. Si ya tienes tus propias cuentas de revisión, cambia 'on' por 'off'
--   en la línea marcada (más abajo): se crean programas, aliados y contratos, pero ninguna cuenta; operas con la tuya.
--   Si un correo @t461.test ya existe, la semilla se detiene (no toca esa cuenta).
-- Requiere las migraciones 355, 360 y 361 aplicadas (la guía dice en qué orden y cómo comprobarlo con los preflight).
-- Integridad: verificar_seed_461.sql (UNA consulta, solo lectura). Limpieza (separada y explícitamente destructiva): limpiar_seed_461.sql.
--
-- CUENTAS (contraseña de revisión: Prueba461!)
--   operaciones.461@t461.test  · operaciones  · MAYORISTA · la cuenta de la guía del dueño
--   gerencia.461@t461.test     · gerencia     · MAYORISTA · recibe el aviso interno "configura la comisión del proveedor"
--   admin.min.461@t461.test    · administracion · MINORISTA · debe ser rechazada en programas de mayorista (aislamiento)
-- ALIADOS DEL CATÁLOGO (pct_comision en FRACCIÓN, como el resto del sistema; en Programas NO se usa)
--   46101 "[461] Agencia Aurora" agencia 0,12 · 46102 "[461] Freelance Brisa" freelance 0,11
-- PROGRAMAS (cada uno con 1 habitación doble = 2 pasajeros, salida 2027-03-15)
--   46101 COP salida, regla "impuesto": tarifa 1.000.000 + impuesto 100.000 por persona · 10 % proveedor · participación 0,5 · mk 20 %
--   46102 USD salida, regla "impuesto": 500 + 50 · 10 % · 0,5 · mk 20 %
--   46103 COP salida, 0 % EXPLÍCITO (tarifa 1.000.000)
--   46104 COP salida, proveedor SIN configurar (regla inactiva, % vacío)
--   46105 COP salida, 10 % SIN tarifa de proveedor en la doble (sin evidencia de base) → se rechaza
--   46106 COP matriz histórica de NETO sin % (excepción de matriz: comisión $0 con aviso interno)
--   46107 COP matriz histórica de NETO con 10 % (sin evidencia de base) → se rechaza
--   46108 COP matriz PVP DEL PROVEEDOR 1.000.000, regla "ninguno", 10 %, 0,5
--   46109 USD matriz PVP DEL PROVEEDOR 500, regla "ninguno", 10 %, 0,5
-- CONTRATOS PREEXISTENTES de referencia (no se tocan nunca): DTM-946101 (programa) y DTM-946102 (paquete, comisión general 12 %).
-- ─────────────────────────────────────────────────────────────────────────
begin;

-- ► ¿Crear las 3 cuentas sintéticas? 'on' (por defecto) o 'off' (usas tus propias cuentas de revisión).
select set_config('seed461.crear_cuentas', 'on', true);

-- Registro de propiedad (se crea una sola vez; solo lo lee/escribe quien administra la base).
create table if not exists public.seed_461_registro (
  tabla     text not null,
  pk        text not null,
  creado_en timestamptz not null default now(),
  primary key (tabla, pk)
);
alter table public.seed_461_registro enable row level security;
revoke all on public.seed_461_registro from public, anon, authenticated;
comment on table public.seed_461_registro is 'PR #461: filas raíz creadas por seed_461_comision_programa.sql. limpiar_seed_461.sql solo borra lo que figura aquí.';

-- ── 1) Requisitos y colisiones: si algo falla, no se escribe NADA ─────────────
do $$
declare
  v_choques text[] := '{}';
  v_cuentas boolean := current_setting('seed461.crear_cuentas', true) = 'on';
  n bigint;
begin
  if exists (select 1 from public.seed_461_registro where tabla = 'semilla' and pk = 'completa') then
    raise exception 'SEMILLA 461 YA INICIALIZADA (ver public.seed_461_registro). No se cambió nada. Para repetirla: limpiar_seed_461.sql (destructivo, solo lo registrado) y luego esta.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz')
     or to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)') is null then
    raise exception 'Faltan las migraciones 355/360 (columnas de comisión y de matriz). Aplícalas con sus preflight antes de esta semilla.';
  end if;

  select count(*) into n from public.aliados where id in (46101, 46102) or nombre like '[461]%';
  if n > 0 then v_choques := v_choques || format('aliados: %s fila(s) con id 46101/46102 o nombre [461]', n); end if;
  select count(*) into n from public.proveedores where id = 46101 or nombre like '[461]%';
  if n > 0 then v_choques := v_choques || format('proveedores: %s fila(s) con id 46101 o nombre [461]', n); end if;
  select count(*) into n from public.programas where id in (46101, 46102, 46103, 46104, 46105, 46106, 46107, 46108, 46109) or nombre like '[461]%';
  if n > 0 then v_choques := v_choques || format('programas: %s fila(s) con id 46101-46109 o nombre [461]', n); end if;
  select count(*) into n from public.programa_categorias where id in (46106, 46107, 46108, 46109);
  if n > 0 then v_choques := v_choques || format('programa_categorias: %s fila(s) con id 46106-46109', n); end if;
  select count(*) into n from public.ventas where numero_contrato in ('DTM-946101', 'DTM-946102') or cliente like '[461]%';
  if n > 0 then v_choques := v_choques || format('ventas: %s fila(s) con número DTM-946101/946102 o cliente [461]', n); end if;
  select count(*) into n from public.aliados_b2b where numero_contrato in ('DTM-946101', 'DTM-946102');
  if n > 0 then v_choques := v_choques || format('aliados_b2b: %s fila(s) de DTM-946101/946102', n); end if;
  if v_cuentas then
    select count(*) into n from auth.users where email like '%@t461.test' or id in ('46100000-0000-4000-8000-000000000001', '46100000-0000-4000-8000-000000000002', '46100000-0000-4000-8000-000000000003');
    if n > 0 then v_choques := v_choques || format('auth.users: %s cuenta(s) @t461.test o con los ids sintéticos (no se toca ninguna)', n); end if;
    select count(*) into n from public.usuarios where email like '%@t461.test';
    if n > 0 then v_choques := v_choques || format('usuarios: %s fila(s) @t461.test', n); end if;
  end if;
  if cardinality(v_choques) > 0 then
    raise exception E'COLISIONES: la semilla 461 NO se aplicó y no escribió nada.\n  - %\nSi son restos de una semilla anterior, revísalos y límpialos a mano (la limpieza solo borra lo registrado). Para no crear cuentas usa seed461.crear_cuentas = off.', array_to_string(v_choques, E'\n  - ');
  end if;
end $$;

-- ── 2) Cuentas sintéticas (solo si están activadas y no existen) ──────────────
do $$
declare
  c record;
  j jsonb; cols text;
  v_pwd text;
begin
  if current_setting('seed461.crear_cuentas', true) <> 'on' then
    raise notice 'Cuentas omitidas (seed461.crear_cuentas = off): se opera con tus cuentas de revisión.';
    return;
  end if;
  v_pwd := case when to_regprocedure('extensions.crypt(text,text)') is not null then extensions.crypt('Prueba461!', extensions.gen_salt('bf')) end;
  for c in select * from (values
      ('46100000-0000-4000-8000-000000000001'::uuid, 'operaciones.461@t461.test', '[461] Operaciones Mayorista',    'operaciones',    'mayorista'),
      ('46100000-0000-4000-8000-000000000002'::uuid, 'admin.min.461@t461.test',   '[461] Administración Minorista', 'administracion', 'minorista'),
      ('46100000-0000-4000-8000-000000000003'::uuid, 'gerencia.461@t461.test',   '[461] Gerencia Mayorista',       'gerencia',       'mayorista')
    ) v(id, email, nombre, rol, tenant)
  loop
    -- auth.users: solo las columnas que existen en ESTA base (Supabase real trae contraseña, confirmación y tokens; un stub local no).
    j := jsonb_build_object('id', c.id, 'email', c.email, 'instance_id', '00000000-0000-0000-0000-000000000000', 'aud', 'authenticated', 'role', 'authenticated',
         'encrypted_password', coalesce(v_pwd, ''), 'email_confirmed_at', now(), 'raw_app_meta_data', jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
         'raw_user_meta_data', jsonb_build_object('nombre', c.nombre), 'created_at', now(), 'updated_at', now(),
         'confirmation_token', '', 'recovery_token', '', 'email_change_token_new', '', 'email_change', '', 'email_change_token_current', '', 'reauthentication_token', '', 'phone_change', '', 'phone_change_token', '');
    select string_agg(quote_ident(column_name), ',') into cols
      from information_schema.columns
     where table_schema = 'auth' and table_name = 'users' and is_generated = 'NEVER' and column_name in (select jsonb_object_keys(j));
    execute format('insert into auth.users (%1$s) select %1$s from jsonb_populate_record(null::auth.users, $1)', cols) using j;
    if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'identities' and column_name = 'provider_id') then
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), c.id, c.id::text, jsonb_build_object('sub', c.id::text, 'email', c.email, 'email_verified', true, 'phone_verified', false), 'email', now(), now(), now());
    end if;
    -- El disparador de auth.users crea la fila de `usuarios` (inactiva y sin rol): se completa SOLO la fila recién creada.
    update public.usuarios set nombre = c.nombre, rol = c.rol::rol_usuario, tenant = c.tenant, activo = true where id = c.id;
    if not found then
      raise exception 'No se creó la fila de usuarios para % (el disparador de auth.users no corrió). Se aborta sin cambios.', c.email;
    end if;
    insert into public.seed_461_registro (tabla, pk) values ('auth.users', c.id::text), ('usuarios', c.id::text);
  end loop;
end $$;

-- ── 3) Catálogo sintético ────────────────────────────────────────────────────
insert into public.aliados (id, nombre, tipo, nit, pct_comision, aplica_retencion, pct_retencion) values
  (46101, '[461] Agencia Aurora',  'agencia',   '900461001',  0.12, false, 0),
  (46102, '[461] Freelance Brisa', 'freelance', '1046100002', 0.11, false, 0);
insert into public.proveedores (id, nombre, tipo) values (46101, '[461] Proveedor Sintético de Programas', 'programa');

-- Columnas comunes: 4 días / 3 noches, vigentes todo 2027, markup 20 % (margen), sin fee ni asistencia.
create temp table _p (id bigint, nombre text, moneda text, modo_precio text, matriz text, regla boolean, regla_modo text, regla_valor numeric, pct numeric, part numeric) on commit drop;
insert into _p values
  (46101, '[461] P1 · COP salida, 10 % proveedor',                 'COP', 'salida',    'neto',          true,  'impuesto', 100000, 10,   0.5),
  (46102, '[461] P2 · USD salida, 10 % proveedor',                 'USD', 'salida',    'neto',          true,  'impuesto', 50,     10,   0.5),
  (46103, '[461] P3 · COP salida, 0 % explícito',                  'COP', 'salida',    'neto',          true,  'ninguno',  0,      0,    0.5),
  (46104, '[461] P4 · COP salida, proveedor SIN configurar',       'COP', 'salida',    'neto',          false, 'pct',      0,      null, 0.5),
  (46105, '[461] P5 · COP salida, 10 % SIN tarifa de proveedor',   'COP', 'salida',    'neto',          true,  'impuesto', 100000, 10,   0.5),
  (46106, '[461] P6 · COP matriz de neto, sin % (excepción)',      'COP', 'categoria', 'neto',          false, 'pct',      0,      null, 0.5),
  (46107, '[461] P7 · COP matriz de neto, 10 % sin evidencia',     'COP', 'categoria', 'neto',          false, 'pct',      0,      10,   0.5),
  (46108, '[461] P8 · COP matriz PVP del proveedor, 10 %',         'COP', 'categoria', 'pvp_proveedor', true,  'ninguno',  0,      10,   0.5),
  (46109, '[461] P9 · USD matriz PVP del proveedor, 10 %',         'USD', 'categoria', 'pvp_proveedor', true,  'ninguno',  0,      10,   0.5);
insert into public.programas (id, nombre, subtitulo, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, pct_fee_tarjeta, asistencia_medica_dia,
    modo_precio, modo_precio_matriz, regla_comisionable, regla_comisionable_modo, regla_comisionable_valor, regla_comisionable_pct_comision,
    regla_comisionable_modalidad_mk, pct_participacion_b2b, activo, publicado, proveedor_id, tipo_transporte, incluye_aereo)
select id, nombre, 'Destino sintético 461', 4, 3, moneda, date '2027-01-01', date '2027-12-31', 0.20, 0, 0,
       modo_precio, matriz, regla, regla_modo, case when regla then regla_valor end, pct,
       'historica', part, true, false, 46101, 'ninguno', false
  from _p;
insert into public.programa_dias (programa_id, dia, titulo, tipo_tramo, desayuno, almuerzo, cena, descripcion)
select p.id, d.n, 'Día ' || d.n || ' · actividad sintética', 'dia', true, false, false, 'Itinerario sintético 461.'
  from _p p cross join generate_series(1, 4) d(n);

-- Salidas (modo salida): tarifa del proveedor + impuesto + neto persistido = tarifa − 10 % de la base comisionable.
--   P1 COP: tarifa 1.000.000, impuesto 100.000 → base 900.000 → comisión proveedor 90.000 → neto 910.000 (PVP/persona 1.138.000)
--   P2 USD: tarifa 500, impuesto 50 → base 450 → comisión 45 → neto 455 (PVP/persona 569)
--   P3 COP 0 %: tarifa 1.000.000 → neto 1.000.000 (PVP/persona 1.250.000)
--   P4: sin regla ni tarifa de proveedor: neto 800.000 (PVP/persona 1.000.000)
--   P5: 10 % pero la doble NO trae tarifa de proveedor (solo neto 910.000): sin evidencia de base
insert into public.programa_salidas (programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, columna, bajo_solicitud, tarifa_doble, impuesto_doble, neto_doble) values
  (46101, 1, 'Marzo 2027', date '2027-03-15', date '2027-03-15', 3, '[461] Hotel sintético', false, 1000000, 100000, 910000),
  (46102, 1, 'Marzo 2027', date '2027-03-15', date '2027-03-15', 3, '[461] Hotel sintético', false, 500,     50,     455),
  (46103, 1, 'Marzo 2027', date '2027-03-15', date '2027-03-15', 3, '[461] Hotel sintético', false, 1000000, null,   1000000),
  (46104, 1, 'Marzo 2027', date '2027-03-15', date '2027-03-15', 3, '[461] Hotel sintético', false, null,    null,   800000),
  (46105, 1, 'Marzo 2027', date '2027-03-15', date '2027-03-15', 3, '[461] Hotel sintético', false, null,    null,   910000);

-- Matrices (modo categoría): una categoría por programa. P6/P7 = matriz histórica de NETO. P8/P9 = celda = precio de venta del proveedor.
insert into public.programa_categorias (id, programa_id, orden, nombre) values
  (46106, 46106, 1, '[461] Estándar'), (46107, 46107, 1, '[461] Estándar'), (46108, 46108, 1, '[461] Estándar'), (46109, 46109, 1, '[461] Estándar');
insert into public.programa_precios (categoria_id, acomodacion, neto, pvp_proveedor, bajo_solicitud) values
  (46106, 'doble', 800000, null, false),
  (46107, 'doble', 800000, null, false),
  (46108, 'doble', null, 1000000, false),
  (46109, 'doble', null, 500, false);

-- ── 4) Contratos de referencia (los que ninguna prueba debe alterar) ─────────
insert into public.ventas (numero_contrato, cliente, tenant, tipo_asesor, aliado_id, moneda, precio_venta, financiero_estado, estado, canal, modo_compra, tipo_paquete, plan_nombre, comision_b2b, comision_estado)
values
  ('DTM-946101', '[461] Cliente preexistente de programa', 'mayorista', 'agencia', 46101, 'COP', 2276000, 'pendiente', 'pendiente', 'B2B', 'comisionable', 'programa', '[461] preexistente', 90000, 'pendiente'),
  ('DTM-946102', '[461] Cliente preexistente de paquete',  'mayorista', 'freelance', 46102, 'COP', 3000000, 'pendiente', 'pendiente', 'B2B', 'comisionable', 'bloqueo',  '[461] preexistente paquete', 360000, 'pendiente');
update public.ventas set financiero_actualizado_en = now() - interval '2 days' where numero_contrato in ('DTM-946101', 'DTM-946102');
insert into public.aliados_b2b (numero_contrato, tenant, aliado, nit, tipo_aliado, aliado_id, precio_venta, base_comision, base_explicita, pct_comision, comision_valor,
    programa_id, programa_pct_proveedor, programa_pct_participacion, recobro_total, pct_recobro_aliado, aplica_retencion, pct_retencion, estado, descontada_en_precio)
values
  ('DTM-946101', 'mayorista', '[461] Agencia Aurora',  '900461001',  'agencia',   46101, 2276000, 1800000, true,  0.05, 90000, 46101, 10, 0.5, 0, 0, false, 0, 'pendiente', false),
  -- comisión de PAQUETE (tarifario): % general del aliado sobre la base (3.000.000 × 12 %), sin columnas de programa
  ('DTM-946102', 'mayorista', '[461] Freelance Brisa', '1046100002', 'freelance', 46102, 3000000, 3000000, false, 0.12, 360000, null, null, null, 0, 0, false, 0, 'pendiente', false);

-- ── 5) Registro de propiedad: solo las filas RAÍZ recién creadas (listas exactas, sin rangos) ─
insert into public.seed_461_registro (tabla, pk) values
  ('aliados', '46101'), ('aliados', '46102'), ('proveedores', '46101'),
  ('programas', '46101'), ('programas', '46102'), ('programas', '46103'), ('programas', '46104'), ('programas', '46105'),
  ('programas', '46106'), ('programas', '46107'), ('programas', '46108'), ('programas', '46109'),
  ('ventas', 'DTM-946101'), ('ventas', 'DTM-946102'),
  ('semilla', 'completa');

commit;
select 'SEMILLA 461 inicializada (sin borrar nada): ' || (select count(*) from public.seed_461_registro where tabla <> 'semilla') || ' filas raíz registradas. Siguiente paso: verificar_seed_461.sql' as resultado;
