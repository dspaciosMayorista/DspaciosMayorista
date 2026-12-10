-- ─────────────────────────────────────────────────────────────────────────
-- BATERÍA SQL · 353c (ronda 4: publicación POR LOTES + control grupos Bloqueo/Dinamico + limpieza de netos
-- huérfanos). SOLO bases desechables (CI o local); nunca una base remota. Corre en UNA transacción que
-- termina en ROLLBACK.
--
-- Uso:  psql -X -q -v ON_ERROR_STOP=1 -f test_353c_lotes_bloqueo_dinamico_limpieza.sql   (base con 001-353)
-- Cierre esperado: "TEST 353c SQL: TODO OK".
--
--   A  Porción terrestre, publicación POR LOTES (tarifario_manifiesto_crear + tarifario_lote_agregar_i +
--      tarifario_lote_activar_i — la que test_353/test_353b NUNCA ejercitan, ambas llaman solo al
--      publicador HABITUAL): dos ofertas «Desde» con su `desde_entrada`, misma vigencia GENERAL (dias_semana
--      aún NULL, sin grupos). Se activa la generación 1 con éxito. Se le quita el viernes a GENERAL: OFERTA_VIE
--      queda oculta, OFERTA_LUN sigue visible. Se fuerza el fallo de una regeneración (generación 2): el
--      ocultamiento de OFERTA_VIE no depende de ese fallo, y OFERTA_LUN SIGUE VISIBLE.
--   B  Control — Bloqueo con GRUPOS ACTIVOS (lunes COP 100.000 / viernes COP 150.000, mismo patrón de #43/#60):
--      publicada por el publicador HABITUAL con `neto_hotel = NULL` (lo que manda la app hoy para un hotel con
--      grupos activos, también en Bloqueo desde esta ronda — `sinGruposActivos` en paquetes/actions.ts). Al
--      tocar el hotel se oculta "por prudencia", exactamente igual que ANTES de esta entrega.
--   C  Mismo control que B, para Dinamico (modulo = 'dinamico').
--   D  Publicar el MISMO paquete dos veces (publicador HABITUAL): solo quedan los `tarifario_resultado_neto`
--      de la generación VIGENTE — los de la generación anterior (huérfanos) desaparecen en la MISMA
--      transacción de la segunda publicación. Un paquete DISTINTO, publicado una sola vez, no se toca.
--   Z  conclusión (conteos de las propias fixtures, no literales).
-- ─────────────────────────────────────────────────────────────────────────
begin;

create schema t353c;
create table t353c.res (nombre text, ok boolean, detalle text);

create function t353c.afirma(p_nombre text, p_ok boolean, p_detalle text default null) returns void
language plpgsql as $$
begin
  insert into t353c.res values (p_nombre, coalesce(p_ok, false), p_detalle);
  if coalesce(p_ok, false) then raise notice 'OK    %', p_nombre;
  else raise notice 'FALLO % -- %', p_nombre, coalesce(p_detalle, ''); end if;
end $$;

create function t353c.u(p_k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-000000353c' || case p_k when 'oper' then '01' else '99' end)::uuid
$$;
insert into auth.users (id, email) select t353c.u('oper'), 'c353c-oper@x.test' on conflict (id) do nothing;
insert into public.usuarios (id, email, nombre, rol, activo, tenant)
  select t353c.u('oper'), 'c353c-oper@x.test', 'Operaciones 353c', 'operaciones'::rol_usuario, true, 'mayorista'
  on conflict (id) do update set rol = excluded.rol, activo = true;
select set_config('request.jwt.claims', json_build_object('sub', t353c.u('oper'), 'role', 'authenticated')::text, false);
select set_config('request.jwt.claim.sub', t353c.u('oper')::text, false);

-- ═ A · Porción terrestre por EL PUBLICADOR POR LOTES ════════════════════════════════════════════════════
insert into public.destinos (id, nombre) values (353301, 'DESTINO 353C-LOTES') on conflict (id) do nothing;
insert into public.proveedores (id, nombre) values (353301, 'Proveedor 353C-LOTES') on conflict (id) do nothing;
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, activo) values (353301, 353301, 'Hotel 353C-LOTES', 353301, 'COP', true) on conflict (id) do nothing;
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo) values (353301, 'Paquete 353C (lotes porción)', 'porcion_terrestre', 1, 353301, 0.2, 'COP', true)
  on conflict (id) do update set activo = true;
insert into public.armado_hoteles (paquete_id, hotel_id, categorias, regimenes) values (353301, 353301, array['Estandar'], array['PAM'])
  on conflict (paquete_id, hotel_id) do update set categorias = excluded.categorias, regimenes = excluded.regimenes;
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden, dias_semana) values
  (353301, 353301, 'GENERAL', '2026-01-01', '2027-12-31', 'tarifa', 1, 1, null)
  on conflict (id) do update set fecha_inicio = excluded.fecha_inicio, fecha_fin = excluded.fecha_fin, dias_semana = excluded.dias_semana;
insert into public.tarifa_hotel (id, hotel_id, tipo_habitacion, alimentacion, temporada, neto_doble) values
  (353301, 353301, 'Estandar', 'PAM', 'GENERAL', 300000)
  on conflict (id) do update set neto_doble = excluded.neto_doble;
delete from public.tarifario_resultado where paquete_id = 353301;
delete from public.tarifario_fila_oculta where paquete_id = 353301;
delete from public.tarifario_manifiesto where paquete_id = 353301;
update public.armado_paquetes set tarifario_estado = 'pendiente', tarifario_error = null, tarifario_fallo_automatico = false, tarifario_generacion_publicada = null where id = 353301;

do $$
declare v_gen bigint; v_rev bigint; v_filas jsonb; v_filas_txt text; v_huella text; v_res text;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(353301);
  v_filas := jsonb_build_array(
    -- OFERTA_VIE: «Desde» cuya entrada ganadora es el VIERNES 2027-01-08 (isodow 5), 1 noche.
    jsonb_build_object('paquete_id', 353301, 'paquete_nombre', 'Paquete 353C (lotes porción)', 'modulo', 'porcion_terrestre', 'hotel_id', 353301, 'hotel_nombre', 'Hotel 353C-LOTES',
      'destino_id', 353301, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-04', 'fecha_regreso', '2027-01-11',
      'desde_entrada', '2027-01-08', 'tipo_tarifa', 'persona', 'base_comisionable', 300000, 'impuesto', 0, 'precio_pvp', 300000, 'moneda', 'COP', 'neto_hotel', 300000,
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353301, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false))),
    -- OFERTA_LUN: «Desde» cuya entrada ganadora es el LUNES 2027-01-04 (isodow 1), 1 noche.
    jsonb_build_object('paquete_id', 353301, 'paquete_nombre', 'Paquete 353C (lotes porción)', 'modulo', 'porcion_terrestre', 'hotel_id', 353301, 'hotel_nombre', 'Hotel 353C-LOTES',
      'destino_id', 353301, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-04', 'fecha_regreso', '2027-01-11',
      'desde_entrada', '2027-01-04', 'tipo_tarifa', 'persona', 'base_comisionable', 300000, 'impuesto', 0, 'precio_pvp', 300000, 'moneda', 'COP', 'neto_hotel', 300000,
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353301, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false)))
  );
  v_filas_txt := v_filas::text;
  v_huella := encode(sha256(convert_to(v_filas_txt, 'UTF8')), 'hex');

  v_res := public.tarifario_manifiesto_crear(353301, v_gen, v_rev, 'COP', jsonb_build_array(jsonb_build_object('lote', 1, 'filas', 2, 'huella', v_huella)));
  perform t353c.afirma('A1 tarifario_manifiesto_crear devuelve ok', v_res = 'ok', v_res);

  v_res := public.tarifario_lote_agregar_i(353301, v_gen, 1, v_filas_txt);
  perform t353c.afirma('A2 tarifario_lote_agregar_i devuelve ok', v_res = 'ok', v_res);

  v_res := public.tarifario_lote_activar_i(353301, v_gen);
  perform t353c.afirma('A3 tarifario_lote_activar_i devuelve ok', v_res = 'ok', v_res);
end $$;

create temp table t353c_filas as select id, desde_entrada from public.tarifario_resultado where paquete_id = 353301;
do $$ begin
  perform t353c.afirma('A4 se publicaron las 2 ofertas por lotes', (select count(*) from t353c_filas) = 2, (select count(*)::text from t353c_filas));
  perform t353c.afirma('A5 el publicador POR LOTES guardó neto_hotel para las 2 (tarifario_lote_agregar_i, igual que el habitual)',
    (select count(*) from public.tarifario_resultado_neto n join t353c_filas f on f.id = n.fila_id) = 2);
  perform t353c.afirma('A6 ambas visibles tras activar', (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353301) = 2);
end $$;

-- Se le quita el viernes a GENERAL — dispara el mecanismo SÍNCRONO de la 260/353 sobre la generación YA ACTIVADA.
update public.hotel_temporadas set dias_semana = array[1,2,3,4,6,7]::smallint[] where id = 353301;

do $$
declare v_vie bigint; v_lun bigint;
begin
  select id into v_vie from t353c_filas where desde_entrada = '2027-01-08';
  select id into v_lun from t353c_filas where desde_entrada = '2027-01-04';
  perform t353c.afirma('A7 OFERTA_VIE queda OCULTA de inmediato (perdió su única noche)', exists (select 1 from public.tarifario_fila_oculta where fila_id = v_vie));
  perform t353c.afirma('A8 OFERTA_LUN sigue visible (conserva exactamente su estadía y su precio)', not exists (select 1 from public.tarifario_fila_oculta where fila_id = v_lun));
  perform t353c.afirma('A9 la vista publicable: solo OFERTA_LUN (1 de las 2)', (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353301) = 1);
end $$;

-- Se fuerza el fallo de una regeneración AUTOMÁTICA (generación 2) — el estado de A7/A8 no depende de esto.
do $$
declare v_gen2 bigint; v_rev2 bigint; v_vie bigint; v_lun bigint;
begin
  select generacion, revision_capturada into v_gen2, v_rev2 from public.iniciar_generacion_tarifario(353301);
  perform public.marcar_generacion_fallida(353301, v_gen2, v_rev2, 'motivo automático de prueba (353c, lotes)', true);
  select id into v_vie from t353c_filas where desde_entrada = '2027-01-08';
  select id into v_lun from t353c_filas where desde_entrada = '2027-01-04';
  perform t353c.afirma('A10 tarifario_fallo_automatico sube a true', (select tarifario_fallo_automatico from public.armado_paquetes where id = 353301) = true);
  perform t353c.afirma('A11 OFERTA_VIE SIGUE oculta (sin cambios: ya lo estaba antes de que esta regeneración fallara)', exists (select 1 from public.tarifario_fila_oculta where fila_id = v_vie));
  perform t353c.afirma('A12 OFERTA_LUN SIGUE VISIBLE Y COTIZABLE — publicada por LOTES, el fallo de la regeneración no la afecta', not exists (select 1 from public.tarifario_fila_oculta where fila_id = v_lun));
  perform t353c.afirma('A13 la vista publicable: sigue siendo la MISMA 1 oferta que en A9', (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353301) = 1);
end $$;

-- ═ B · Control — Bloqueo con GRUPOS ACTIVOS: esta entrega NO cambia cómo se tratan (ronda 4: la exclusión de
-- grupos se generalizó de Porción a Bloqueo/Dinamico — `sinGruposActivos` en paquetes/actions.ts) ══════════
insert into public.destinos (id, nombre) values (353311, 'DESTINO 353C-BLOQUEO') on conflict (id) do nothing;
insert into public.proveedores (id, nombre) values (353311, 'Proveedor 353C-BLOQUEO') on conflict (id) do nothing;
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, activo) values (353311, 353311, 'Hotel 353C-BLOQUEO', 353311, 'COP', true) on conflict (id) do nothing;
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo) values (353311, 'Paquete 353C (grupos control bloqueo)', 'bloqueo', 1, 353311, 0.2, 'COP', true)
  on conflict (id) do update set activo = true;
insert into public.armado_hoteles (paquete_id, hotel_id, categorias, regimenes) values (353311, 353311, array['Estandar'], array['PAM'])
  on conflict (paquete_id, hotel_id) do update set categorias = excluded.categorias, regimenes = excluded.regimenes;
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden, dias_semana) values
  (353311, 353311, 'GRUPOS_CTRL_B', '2026-01-01', '2027-12-31', 'tarifa', 1, 1, null)
  on conflict (id) do update set dias_semana = excluded.dias_semana;
insert into public.hotel_temporada_grupos (id, temporada_id, nombre, dias, activo) values
  ('00000000-0000-4000-8000-0000000c3111'::uuid, 353311, 'LUNES', array[1]::smallint[], false),
  ('00000000-0000-4000-8000-0000000c3112'::uuid, 353311, 'VIERNES', array[5]::smallint[], false)
  on conflict (id) do update set activo = false;
select set_config('app.grupos_43_rpc', 'on', true);
update public.hotel_temporada_grupos set activo = true where temporada_id = 353311;
insert into public.tarifa_hotel (id, hotel_id, tipo_habitacion, alimentacion, temporada, grupo_id, neto_doble) values
  (353311, 353311, 'Estandar', 'PAM', 'GRUPOS_CTRL_B', '00000000-0000-4000-8000-0000000c3111'::uuid, 100000),
  (353312, 353311, 'Estandar', 'PAM', 'GRUPOS_CTRL_B', '00000000-0000-4000-8000-0000000c3112'::uuid, 150000)
  on conflict (id) do update set neto_doble = excluded.neto_doble;
delete from public.tarifario_resultado where paquete_id = 353311;
delete from public.tarifario_fila_oculta where paquete_id = 353311;
update public.armado_paquetes set tarifario_estado = 'pendiente', tarifario_error = null, tarifario_fallo_automatico = false where id = 353311;

do $$
declare v_gen bigint; v_rev bigint; v_filas jsonb;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(353311);
  -- 2027-01-04 es lunes (isodow 1), la entrada más barata (100.000) — publicada con neto_hotel AUSENTE (NULL),
  -- exactamente lo que manda la app hoy para Bloqueo con grupos activos (ronda 4: `sinGruposActivos`).
  v_filas := jsonb_build_array(
    jsonb_build_object('paquete_id', 353311, 'paquete_nombre', 'Paquete 353C (grupos control bloqueo)', 'modulo', 'bloqueo', 'hotel_id', 353311, 'hotel_nombre', 'Hotel 353C-BLOQUEO',
      'destino_id', 353311, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-04', 'fecha_regreso', '2027-01-05',
      'tipo_tarifa', 'persona', 'base_comisionable', 100000, 'impuesto', 0, 'precio_pvp', 100000, 'moneda', 'COP',
      'temporada_ganadora', 'GRUPOS_CTRL_B', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353311, 'temporada', 'GRUPOS_CTRL_B', 'es_promocion', false, 'precio_final_autoritativo', false)))
  );
  perform public.publicar_tarifario_resultado(353311, v_gen, v_rev, 'COP', v_filas);
end $$;

create temp table t353c_filas_b as select id from public.tarifario_resultado where paquete_id = 353311;
do $$ begin
  perform t353c.afirma('B1 se publicó la oferta de Bloqueo con grupos activos (lunes, la más barata)', (select count(*) from t353c_filas_b) = 1);
  perform t353c.afirma('B2 neto_hotel llega NULL (lo que manda la app hoy para Bloqueo con grupos activos, ronda 4)',
    not exists (select 1 from public.tarifario_resultado_neto n join t353c_filas_b f on f.id = n.fila_id));
  perform t353c.afirma('B3 visible de entrada', (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353311) = 1);
end $$;

update public.tarifa_hotel set neto_doble = 100000 where id = 353311;

do $$ begin
  perform t353c.afirma('B4 la oferta de Bloqueo con grupos queda OCULTA (neto_hotel NULL ⇒ "no verificable", IGUAL que antes de esta entrega)',
    exists (select 1 from public.tarifario_fila_oculta where fila_id = (select id from t353c_filas_b)));
  perform t353c.afirma('B5 esta entrega NO cambió el trato de los grupos existentes en Bloqueo', (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353311) = 0);
end $$;

-- ═ C · Mismo control que B, para Dinamico (modulo = 'dinamico') ═════════════════════════════════════════
insert into public.destinos (id, nombre) values (353321, 'DESTINO 353C-DINAMICO') on conflict (id) do nothing;
insert into public.proveedores (id, nombre) values (353321, 'Proveedor 353C-DINAMICO') on conflict (id) do nothing;
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, activo) values (353321, 353321, 'Hotel 353C-DINAMICO', 353321, 'COP', true) on conflict (id) do nothing;
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo) values (353321, 'Paquete 353C (grupos control dinamico)', 'dinamico', 1, 353321, 0.2, 'COP', true)
  on conflict (id) do update set activo = true;
insert into public.armado_hoteles (paquete_id, hotel_id, categorias, regimenes) values (353321, 353321, array['Estandar'], array['PAM'])
  on conflict (paquete_id, hotel_id) do update set categorias = excluded.categorias, regimenes = excluded.regimenes;
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden, dias_semana) values
  (353321, 353321, 'GRUPOS_CTRL_D', '2026-01-01', '2027-12-31', 'tarifa', 1, 1, null)
  on conflict (id) do update set dias_semana = excluded.dias_semana;
insert into public.hotel_temporada_grupos (id, temporada_id, nombre, dias, activo) values
  ('00000000-0000-4000-8000-0000000c3121'::uuid, 353321, 'LUNES', array[1]::smallint[], false),
  ('00000000-0000-4000-8000-0000000c3122'::uuid, 353321, 'VIERNES', array[5]::smallint[], false)
  on conflict (id) do update set activo = false;
-- `app.grupos_43_rpc` ya quedó en 'on' desde la Parte B (vale para el resto de esta misma transacción).
update public.hotel_temporada_grupos set activo = true where temporada_id = 353321;
insert into public.tarifa_hotel (id, hotel_id, tipo_habitacion, alimentacion, temporada, grupo_id, neto_doble) values
  (353321, 353321, 'Estandar', 'PAM', 'GRUPOS_CTRL_D', '00000000-0000-4000-8000-0000000c3121'::uuid, 100000),
  (353322, 353321, 'Estandar', 'PAM', 'GRUPOS_CTRL_D', '00000000-0000-4000-8000-0000000c3122'::uuid, 150000)
  on conflict (id) do update set neto_doble = excluded.neto_doble;
delete from public.tarifario_resultado where paquete_id = 353321;
delete from public.tarifario_fila_oculta where paquete_id = 353321;
update public.armado_paquetes set tarifario_estado = 'pendiente', tarifario_error = null, tarifario_fallo_automatico = false where id = 353321;

do $$
declare v_gen bigint; v_rev bigint; v_filas jsonb;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(353321);
  v_filas := jsonb_build_array(
    jsonb_build_object('paquete_id', 353321, 'paquete_nombre', 'Paquete 353C (grupos control dinamico)', 'modulo', 'dinamico', 'hotel_id', 353321, 'hotel_nombre', 'Hotel 353C-DINAMICO',
      'destino_id', 353321, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-04', 'fecha_regreso', '2027-01-05',
      'tipo_tarifa', 'persona', 'base_comisionable', 100000, 'impuesto', 0, 'precio_pvp', 100000, 'moneda', 'COP',
      'temporada_ganadora', 'GRUPOS_CTRL_D', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353321, 'temporada', 'GRUPOS_CTRL_D', 'es_promocion', false, 'precio_final_autoritativo', false)))
  );
  perform public.publicar_tarifario_resultado(353321, v_gen, v_rev, 'COP', v_filas);
end $$;

create temp table t353c_filas_d as select id from public.tarifario_resultado where paquete_id = 353321;
do $$ begin
  perform t353c.afirma('C1 se publicó la oferta de Dinamico con grupos activos (lunes, la más barata)', (select count(*) from t353c_filas_d) = 1);
  perform t353c.afirma('C2 neto_hotel llega NULL (lo que manda la app hoy para Dinamico con grupos activos, ronda 4)',
    not exists (select 1 from public.tarifario_resultado_neto n join t353c_filas_d f on f.id = n.fila_id));
  perform t353c.afirma('C3 visible de entrada', (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353321) = 1);
end $$;

update public.tarifa_hotel set neto_doble = 100000 where id = 353321;

do $$ begin
  perform t353c.afirma('C4 la oferta de Dinamico con grupos queda OCULTA (neto_hotel NULL ⇒ "no verificable", IGUAL que antes de esta entrega)',
    exists (select 1 from public.tarifario_fila_oculta where fila_id = (select id from t353c_filas_d)));
  perform t353c.afirma('C5 esta entrega NO cambió el trato de los grupos existentes en Dinamico', (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353321) = 0);
end $$;

-- ═ D · publicar el MISMO paquete dos veces: solo quedan los netos de la generación VIGENTE, otro paquete
-- NO se toca (publicador HABITUAL, ronda 4, Parte 6 cambio estructural #2) ══════════════════════════════
insert into public.destinos (id, nombre) values (353331, 'DESTINO 353C-LIMPIEZA-A') on conflict (id) do nothing;
insert into public.proveedores (id, nombre) values (353331, 'Proveedor 353C-LIMPIEZA-A') on conflict (id) do nothing;
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, activo) values (353331, 353331, 'Hotel 353C-LIMPIEZA-A', 353331, 'COP', true) on conflict (id) do nothing;
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo) values (353331, 'Paquete 353C (limpieza, republicado)', 'bloqueo', 1, 353331, 0.2, 'COP', true)
  on conflict (id) do update set activo = true;
insert into public.armado_hoteles (paquete_id, hotel_id, categorias, regimenes) values (353331, 353331, array['Estandar'], array['PAM'])
  on conflict (paquete_id, hotel_id) do update set categorias = excluded.categorias, regimenes = excluded.regimenes;
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden, dias_semana) values
  (353331, 353331, 'GENERAL', '2026-01-01', '2027-12-31', 'tarifa', 1, 1, null)
  on conflict (id) do update set dias_semana = excluded.dias_semana;
insert into public.tarifa_hotel (id, hotel_id, tipo_habitacion, alimentacion, temporada, neto_doble) values
  (353331, 353331, 'Estandar', 'PAM', 'GENERAL', 200000)
  on conflict (id) do update set neto_doble = excluded.neto_doble;
delete from public.tarifario_resultado where paquete_id = 353331;
delete from public.tarifario_fila_oculta where paquete_id = 353331;
update public.armado_paquetes set tarifario_estado = 'pendiente', tarifario_error = null, tarifario_fallo_automatico = false, tarifario_generacion_publicada = null where id = 353331;

-- Paquete DISTINTO (B), publicado UNA sola vez — el control de "sin tocar otro paquete".
insert into public.destinos (id, nombre) values (353332, 'DESTINO 353C-LIMPIEZA-B') on conflict (id) do nothing;
insert into public.proveedores (id, nombre) values (353332, 'Proveedor 353C-LIMPIEZA-B') on conflict (id) do nothing;
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, activo) values (353332, 353332, 'Hotel 353C-LIMPIEZA-B', 353332, 'COP', true) on conflict (id) do nothing;
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo) values (353332, 'Paquete 353C (otro, no se toca)', 'bloqueo', 1, 353332, 0.2, 'COP', true)
  on conflict (id) do update set activo = true;
insert into public.armado_hoteles (paquete_id, hotel_id, categorias, regimenes) values (353332, 353332, array['Estandar'], array['PAM'])
  on conflict (paquete_id, hotel_id) do update set categorias = excluded.categorias, regimenes = excluded.regimenes;
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden, dias_semana) values
  (353332, 353332, 'GENERAL', '2026-01-01', '2027-12-31', 'tarifa', 1, 1, null)
  on conflict (id) do update set dias_semana = excluded.dias_semana;
insert into public.tarifa_hotel (id, hotel_id, tipo_habitacion, alimentacion, temporada, neto_doble) values
  (353332, 353332, 'Estandar', 'PAM', 'GENERAL', 200000)
  on conflict (id) do update set neto_doble = excluded.neto_doble;
delete from public.tarifario_resultado where paquete_id = 353332;
delete from public.tarifario_fila_oculta where paquete_id = 353332;
update public.armado_paquetes set tarifario_estado = 'pendiente', tarifario_error = null, tarifario_fallo_automatico = false, tarifario_generacion_publicada = null where id = 353332;

do $$
declare v_gen bigint; v_rev bigint; v_filas jsonb;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(353332);
  v_filas := jsonb_build_array(
    jsonb_build_object('paquete_id', 353332, 'paquete_nombre', 'Paquete 353C (otro, no se toca)', 'modulo', 'bloqueo', 'hotel_id', 353332, 'hotel_nombre', 'Hotel 353C-LIMPIEZA-B',
      'destino_id', 353332, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-02-01', 'fecha_regreso', '2027-02-02',
      'tipo_tarifa', 'persona', 'base_comisionable', 200000, 'impuesto', 0, 'precio_pvp', 200000, 'moneda', 'COP', 'neto_hotel', 200000,
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353332, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false)))
  );
  perform public.publicar_tarifario_resultado(353332, v_gen, v_rev, 'COP', v_filas);
end $$;

create temp table t353c_fila_b_otro as select id from public.tarifario_resultado where paquete_id = 353332;
do $$ begin
  perform t353c.afirma('D0 el paquete control (B) quedó publicado con su neto', (select count(*) from public.tarifario_resultado_neto n join t353c_fila_b_otro f on f.id = n.fila_id) = 1);
end $$;

-- Paquete A — PRIMERA publicación (generación 1).
do $$
declare v_gen bigint; v_rev bigint; v_filas jsonb;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(353331);
  v_filas := jsonb_build_array(
    jsonb_build_object('paquete_id', 353331, 'paquete_nombre', 'Paquete 353C (limpieza, republicado)', 'modulo', 'bloqueo', 'hotel_id', 353331, 'hotel_nombre', 'Hotel 353C-LIMPIEZA-A',
      'destino_id', 353331, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-04', 'fecha_regreso', '2027-01-05',
      'tipo_tarifa', 'persona', 'base_comisionable', 200000, 'impuesto', 0, 'precio_pvp', 200000, 'moneda', 'COP', 'neto_hotel', 200000,
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353331, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false)))
  );
  perform public.publicar_tarifario_resultado(353331, v_gen, v_rev, 'COP', v_filas);
end $$;

create temp table t353c_fila_a_gen1 as select id from public.tarifario_resultado where paquete_id = 353331;
do $$ begin
  perform t353c.afirma('D1 paquete A, primera publicación: 1 fila con su neto', (select count(*) from public.tarifario_resultado_neto n join t353c_fila_a_gen1 f on f.id = n.fila_id) = 1);
end $$;

-- Paquete A — SEGUNDA publicación (generación 2, MISMO paquete): debe reemplazar la fila y su neto, sin huérfanos.
do $$
declare v_gen bigint; v_rev bigint; v_filas jsonb;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(353331);
  v_filas := jsonb_build_array(
    jsonb_build_object('paquete_id', 353331, 'paquete_nombre', 'Paquete 353C (limpieza, republicado)', 'modulo', 'bloqueo', 'hotel_id', 353331, 'hotel_nombre', 'Hotel 353C-LIMPIEZA-A',
      'destino_id', 353331, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-11', 'fecha_regreso', '2027-01-12',
      'tipo_tarifa', 'persona', 'base_comisionable', 200000, 'impuesto', 0, 'precio_pvp', 200000, 'moneda', 'COP', 'neto_hotel', 200000,
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353331, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false)))
  );
  perform public.publicar_tarifario_resultado(353331, v_gen, v_rev, 'COP', v_filas);
end $$;

create temp table t353c_fila_a_gen2 as select id from public.tarifario_resultado where paquete_id = 353331;
do $$
declare v_id_gen1 bigint; v_id_gen2 bigint;
begin
  select id into v_id_gen1 from t353c_fila_a_gen1;
  select id into v_id_gen2 from t353c_fila_a_gen2;
  perform t353c.afirma('D2 la fila de la generación 2 es una fila NUEVA (id distinto a la de la generación 1)', v_id_gen1 is distinct from v_id_gen2);
  perform t353c.afirma('D3 la fila VIEJA (generación 1) ya no existe en tarifario_resultado', not exists (select 1 from public.tarifario_resultado where id = v_id_gen1));
  perform t353c.afirma('D4 el neto de la fila VIEJA quedó borrado (sin huérfano, misma transacción de la segunda publicación)',
    not exists (select 1 from public.tarifario_resultado_neto where fila_id = v_id_gen1));
  perform t353c.afirma('D5 la fila NUEVA (generación 2) tiene su neto', exists (select 1 from public.tarifario_resultado_neto where fila_id = v_id_gen2));
  perform t353c.afirma('D6 el paquete A tiene EXACTAMENTE 1 fila de resultado (solo la generación vigente)',
    (select count(*) from public.tarifario_resultado where paquete_id = 353331) = 1);
  perform t353c.afirma('D7 el paquete A tiene EXACTAMENTE 1 neto (solo el de la generación vigente, el de la 1 no quedó como huérfano)',
    (select count(*) from public.tarifario_resultado_neto n join public.tarifario_resultado r on r.id = n.fila_id where r.paquete_id = 353331) = 1);
  perform t353c.afirma('D8 el paquete B (control, publicado una sola vez) SIGUE con su fila y su neto intactos, sin tocar',
    exists (select 1 from public.tarifario_resultado_neto n join t353c_fila_b_otro f on f.id = n.fila_id));
  perform t353c.afirma('D9 el paquete B conserva exactamente 1 fila (la republicación del paquete A no le afectó ni una)',
    (select count(*) from public.tarifario_resultado where paquete_id = 353332) = 1);
end $$;

-- ═ Z · conclusión ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare v_total int; v_fallas int;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_fallas from t353c.res;
  if v_fallas > 0 then raise exception 'TEST 353c SQL: % de % aserciones FALLARON', v_fallas, v_total; end if;
  if v_total < 30 then raise exception 'TEST 353c SQL: batería incompleta (solo % aserciones, se esperaban >= 30)', v_total; end if;
  raise notice 'TEST 353c SQL: TODO OK (% aserciones)', v_total;
end $$;

rollback;
