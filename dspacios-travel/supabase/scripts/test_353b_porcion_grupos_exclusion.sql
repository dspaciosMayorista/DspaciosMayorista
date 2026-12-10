-- ─────────────────────────────────────────────────────────────────────────
-- BATERÍA SQL · 353b (invalidación exacta de Porción terrestre + exclusión grupos/dias_semana). SOLO bases
-- desechables (CI o local); nunca una base remota. Corre en UNA transacción que termina en ROLLBACK.
--
-- Uso:  psql -X -q -v ON_ERROR_STOP=1 -f test_353b_porcion_grupos_exclusion.sql   (base con 001-353)
-- Cierre esperado: "TEST 353b SQL: TODO OK".
--
--   A  Porción terrestre, flujo REAL, publicación HABITUAL (lotes apagados — `iniciar_generacion_tarifario` +
--      `publicar_tarifario_resultado`, SIN insertar tarifario_resultado_neto a mano: el propio publicador ya
--      lo guarda leyendo `neto_hotel` del payload): dos ofertas «Desde» publicadas con su `desde_entrada` (la
--      entrada que justifica el precio) — OFERTA_VIE (viernes) y OFERTA_LUN (lunes), misma vigencia GENERAL
--      (dias_semana aún NULL, SIN grupos). Ambas visibles de entrada. Se le quita el viernes a GENERAL: ANTES
--      de activar ninguna generación nueva, OFERTA_VIE (perdió su noche) queda oculta y OFERTA_LUN (conserva
--      exactamente su estadía y su precio) sigue visible. Se fuerza un fallo de regeneración automática: el
--      estado no cambia (ninguna de las dos se ve afectada por el fallo en sí).
--   B  Exclusión grupos activos ↔ dias_semana: guardar `dias_semana` en una vigencia CON grupos activos se
--      rechaza; activar grupos en una vigencia CON `dias_semana` se rechaza. Las vigencias con grupos
--      existentes (edición de un campo ajeno) y las de «todos los días» (sin grupos, sin dias_semana) siguen
--      funcionando sin cambios.
--   C  Control — hoteles con GRUPOS ACTIVOS: vigencia con grupo LUNES a COP 100.000 y grupo VIERNES a COP
--      150.000 (mismo patrón que la entrega 6, #43/#60). Se publica su «Desde» (lunes, el más barato) con
--      `neto_hotel = NULL` — exactamente lo que sigue mandando la aplicación para un hotel con grupos activos
--      (Parte 6/#353: `desdeVerificable` exige la AUSENCIA de grupos) — y se confirma que, al tocar el hotel,
--      la oferta se oculta "por prudencia" igual que ANTES de toda esta entrega: esta mejora NO cambia cómo
--      se tratan los grupos existentes.
--   Z  conclusión (conteos de las propias fixtures, no literales).
-- ─────────────────────────────────────────────────────────────────────────
begin;

create schema t353b;
create table t353b.res (nombre text, ok boolean, detalle text);

create function t353b.afirma(p_nombre text, p_ok boolean, p_detalle text default null) returns void
language plpgsql as $$
begin
  insert into t353b.res values (p_nombre, coalesce(p_ok, false), p_detalle);
  if coalesce(p_ok, false) then raise notice 'OK    %', p_nombre;
  else raise notice 'FALLO % -- %', p_nombre, coalesce(p_detalle, ''); end if;
end $$;

-- Ejecuta `p_sql` y espera que tenga ÉXITO (regresión: "sigue funcionando").
create function t353b.pasa(p_sql text, p_nombre text) returns void
language plpgsql as $$
begin
  execute p_sql;
  perform t353b.afirma(p_nombre, true);
exception when others then
  perform t353b.afirma(p_nombre, false, sqlstate || ': ' || sqlerrm);
end $$;

-- Ejecuta `p_sql` y espera que SEA RECHAZADO con un mensaje que matchee `p_patron` (case-insensitive).
-- El bloque EXCEPTION de PL/pgSQL crea un savepoint implícito: si `p_sql` sí llegó a escribir algo antes
-- de fallar, queda deshecho — "nada cambió" es automático, no hace falta comprobarlo aparte.
create function t353b.rechaza(p_sql text, p_patron text, p_nombre text) returns void
language plpgsql as $$
declare v_msg text;
begin
  begin
    execute p_sql;
    perform t353b.afirma(p_nombre, false, 'se esperaba un rechazo pero la sentencia tuvo éxito');
    return;
  exception when others then
    get stacked diagnostics v_msg = message_text;
  end;
  perform t353b.afirma(p_nombre, v_msg ~* p_patron, v_msg);
end $$;

create function t353b.u(p_k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-000000353b' || case p_k when 'oper' then '01' else '99' end)::uuid
$$;
insert into auth.users (id, email) select t353b.u('oper'), 'c353b-oper@x.test' on conflict (id) do nothing;
insert into public.usuarios (id, email, nombre, rol, activo, tenant)
  select t353b.u('oper'), 'c353b-oper@x.test', 'Operaciones 353b', 'operaciones'::rol_usuario, true, 'mayorista'
  on conflict (id) do update set rol = excluded.rol, activo = true;
select set_config('request.jwt.claims', json_build_object('sub', t353b.u('oper'), 'role', 'authenticated')::text, false);
select set_config('request.jwt.claim.sub', t353b.u('oper')::text, false);

-- ═ A · Porción terrestre — flujo real, invalidación exacta con `desde_entrada` ═══════════════════════════
insert into public.destinos (id, nombre) values (353211, 'DESTINO 353B') on conflict (id) do nothing;
insert into public.proveedores (id, nombre) values (353211, 'Proveedor 353B') on conflict (id) do nothing;
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, activo) values (353211, 353211, 'Hotel 353B', 353211, 'COP', true) on conflict (id) do nothing;
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo) values (353211, 'Paquete 353B (porción)', 'porcion_terrestre', 1, 353211, 0.2, 'COP', true)
  on conflict (id) do update set activo = true;
insert into public.armado_hoteles (paquete_id, hotel_id, categorias, regimenes) values (353211, 353211, array['Estandar'], array['PAM'])
  on conflict (paquete_id, hotel_id) do update set categorias = excluded.categorias, regimenes = excluded.regimenes;
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden, dias_semana) values
  (353211, 353211, 'GENERAL', '2026-01-01', '2027-12-31', 'tarifa', 1, 1, null)
  on conflict (id) do update set fecha_inicio = excluded.fecha_inicio, fecha_fin = excluded.fecha_fin, dias_semana = excluded.dias_semana;
insert into public.tarifa_hotel (id, hotel_id, tipo_habitacion, alimentacion, temporada, neto_doble) values
  (353211, 353211, 'Estandar', 'PAM', 'GENERAL', 300000)
  on conflict (id) do update set neto_doble = excluded.neto_doble;
delete from public.tarifario_resultado where paquete_id = 353211;
delete from public.tarifario_fila_oculta where paquete_id = 353211;
update public.armado_paquetes set tarifario_estado = 'pendiente', tarifario_error = null, tarifario_fallo_automatico = false where id = 353211;

do $$
declare v_gen bigint; v_rev bigint; v_filas jsonb;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(353211);
  v_filas := jsonb_build_array(
    -- OFERTA_VIE: «Desde» cuya entrada ganadora es el VIERNES 2027-01-08 (isodow 5), 1 noche.
    jsonb_build_object('paquete_id', 353211, 'paquete_nombre', 'Paquete 353B (porción)', 'modulo', 'porcion_terrestre', 'hotel_id', 353211, 'hotel_nombre', 'Hotel 353B',
      'destino_id', 353211, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-04', 'fecha_regreso', '2027-01-11',
      'desde_entrada', '2027-01-08', 'tipo_tarifa', 'persona', 'base_comisionable', 300000, 'impuesto', 0, 'precio_pvp', 300000, 'moneda', 'COP', 'neto_hotel', 300000,
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353211, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false))),
    -- OFERTA_LUN: «Desde» cuya entrada ganadora es el LUNES 2027-01-04 (isodow 1), 1 noche.
    jsonb_build_object('paquete_id', 353211, 'paquete_nombre', 'Paquete 353B (porción)', 'modulo', 'porcion_terrestre', 'hotel_id', 353211, 'hotel_nombre', 'Hotel 353B',
      'destino_id', 353211, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-04', 'fecha_regreso', '2027-01-11',
      'desde_entrada', '2027-01-04', 'tipo_tarifa', 'persona', 'base_comisionable', 300000, 'impuesto', 0, 'precio_pvp', 300000, 'moneda', 'COP', 'neto_hotel', 300000,
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353211, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false)))
  );
  perform public.publicar_tarifario_resultado(353211, v_gen, v_rev, 'COP', v_filas);
end $$;

create temp table t353b_filas as select id, desde_entrada from public.tarifario_resultado where paquete_id = 353211;
-- 353 (ronda 3): la publicación HABITUAL (lotes apagados) ya guarda `tarifario_resultado_neto.neto_hotel` leyendo la
-- clave `neto_hotel` del propio payload — nada que insertar a mano.
do $$ begin
  perform t353b.afirma('A0b el publicador habitual YA guardó neto_hotel para las 2 ofertas de porción (sin insertarlo a mano)',
    (select count(*) from public.tarifario_resultado_neto n join t353b_filas f on f.id = n.fila_id) = 2);
end $$;

do $$ begin
  perform t353b.afirma('A1 se publicaron las 2 ofertas de porción', (select count(*) from t353b_filas) = 2, (select count(*)::text from t353b_filas));
  perform t353b.afirma('A2 2027-01-08 es viernes (isodow 5) — verificación del propio fixture', extract(isodow from date '2027-01-08') = 5);
  perform t353b.afirma('A3 2027-01-04 es lunes (isodow 1) — verificación del propio fixture', extract(isodow from date '2027-01-04') = 1);
  perform t353b.afirma('A4 ambas visibles de entrada (GENERAL todavía dias_semana = NULL)',
    (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353211) = 2);
end $$;

-- Se le quita el viernes a GENERAL — dispara el mecanismo SÍNCRONO de la 260/353, ANTES de cualquier regeneración.
update public.hotel_temporadas set dias_semana = array[1,2,3,4,6,7]::smallint[] where id = 353211;

do $$
declare v_vie bigint; v_lun bigint;
begin
  select id into v_vie from t353b_filas where desde_entrada = '2027-01-08';
  select id into v_lun from t353b_filas where desde_entrada = '2027-01-04';
  perform t353b.afirma('A5 OFERTA_VIE queda OCULTA de inmediato (perdió su única noche)', exists (select 1 from public.tarifario_fila_oculta where fila_id = v_vie));
  perform t353b.afirma('A6 OFERTA_LUN sigue visible (conserva exactamente su estadía y su precio)', not exists (select 1 from public.tarifario_fila_oculta where fila_id = v_lun));
  perform t353b.afirma('A7 tarifario_fallo_automatico sigue en false (todavía no ha fallado ninguna regeneración)',
    (select tarifario_fallo_automatico from public.armado_paquetes where id = 353211) = false);
  perform t353b.afirma('A8 la vista publicable: solo OFERTA_LUN (1 de las 2)',
    (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353211) = 1);
end $$;

-- Se fuerza un fallo de regeneración AUTOMÁTICA — el estado de A5/A6 no depende de que esto pase ni de que tenga éxito.
do $$
declare v_gen bigint; v_rev bigint; v_vie bigint; v_lun bigint;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(353211);
  perform public.marcar_generacion_fallida(353211, v_gen, v_rev, 'motivo automático de prueba (353b)', true);
  select id into v_vie from t353b_filas where desde_entrada = '2027-01-08';
  select id into v_lun from t353b_filas where desde_entrada = '2027-01-04';
  perform t353b.afirma('A9 tarifario_fallo_automatico sube a true', (select tarifario_fallo_automatico from public.armado_paquetes where id = 353211) = true);
  perform t353b.afirma('A10 OFERTA_VIE SIGUE oculta (sin cambios: ya lo estaba antes de que esta regeneración fallara)', exists (select 1 from public.tarifario_fila_oculta where fila_id = v_vie));
  perform t353b.afirma('A11 OFERTA_LUN SIGUE VISIBLE Y COTIZABLE — el fallo automático NO la afecta', not exists (select 1 from public.tarifario_fila_oculta where fila_id = v_lun));
  perform t353b.afirma('A12 la vista publicable: sigue siendo la MISMA 1 oferta que en A8', (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353211) = 1);
end $$;

-- ═ B · Exclusión: grupos activos ↔ dias_semana en la MISMA vigencia ═════════════════════════════════════
insert into public.destinos (id, nombre) values (353221, 'DESTINO 353B-GRUPOS') on conflict (id) do nothing;
insert into public.proveedores (id, nombre) values (353221, 'Proveedor 353B-GRUPOS') on conflict (id) do nothing;
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, activo) values (353221, 353221, 'Hotel 353B-GRUPOS', 353221, 'COP', true) on conflict (id) do nothing;

-- B.1 — CON_GRUPOS: dias_semana aún NULL, se activan sus grupos (bypass de "quién escribe" — se prueba la
-- RPC real en test_299_grupos_dias_activacion.sql; aquí solo hace falta el ESTADO "grupos activos").
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden, dias_semana) values
  (353221, 353221, 'CON_GRUPOS', '2026-01-01', '2027-12-31', 'tarifa', 1, 1, null)
  on conflict (id) do update set dias_semana = excluded.dias_semana;
insert into public.hotel_temporada_grupos (id, temporada_id, nombre, dias, activo) values
  ('00000000-0000-4000-8000-0000000b2101'::uuid, 353221, 'TODOS', array[1,2,3,4,5,6,7]::smallint[], false)
  on conflict (id) do update set activo = false;
select set_config('app.grupos_43_rpc', 'on', true);
update public.hotel_temporada_grupos set activo = true where temporada_id = 353221;
do $$ begin
  perform t353b.afirma('B1 CON_GRUPOS queda con grupos ACTIVOS (precondición del escenario)',
    exists (select 1 from public.hotel_temporada_grupos where temporada_id = 353221 and activo));
end $$;

-- B2: guardar dias_semana (no nulo) en CON_GRUPOS se rechaza.
select t353b.rechaza(
  'update public.hotel_temporadas set dias_semana = array[1,2,3,4]::smallint[] where id = 353221',
  'grupos de días.*no se le puede restringir|no se puede vender por grupos',
  'B2 guardar dias_semana en una vigencia CON grupos activos se rechaza');
do $$ begin
  perform t353b.afirma('B3 CON_GRUPOS sigue con dias_semana NULL (el rechazo no dejó nada a medias)',
    (select dias_semana from public.hotel_temporadas where id = 353221) is null);
end $$;

-- B4 (regresión): editar un campo AJENO de CON_GRUPOS (sin tocar dias_semana) sigue funcionando.
select t353b.pasa('update public.hotel_temporadas set prioridad = 2 where id = 353221', 'B4 CON_GRUPOS: editar un campo ajeno (prioridad) sigue funcionando');
do $$ begin
  perform t353b.afirma('B5 CON_GRUPOS: la prioridad sí cambió', (select prioridad from public.hotel_temporadas where id = 353221) = 2);
  perform t353b.afirma('B6 CON_GRUPOS: sus grupos siguen activos (sin efectos secundarios)',
    exists (select 1 from public.hotel_temporada_grupos where temporada_id = 353221 and activo));
end $$;

-- B.2 — CON_DIAS: dias_semana restringido ANTES de tener grupos (se permite — sin grupos activos no hay nada que excluir).
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden, dias_semana) values
  (353222, 353221, 'CON_DIAS', '2026-01-01', '2027-12-31', 'tarifa', 1, 2, array[1,2,3,4,6,7]::smallint[])
  on conflict (id) do update set dias_semana = excluded.dias_semana;
do $$ begin
  perform t353b.afirma('B7 CON_DIAS se crea con dias_semana restringido (sin grupos, nada que excluir)',
    (select dias_semana from public.hotel_temporadas where id = 353222) = array[1,2,3,4,6,7]::smallint[]);
end $$;
insert into public.hotel_temporada_grupos (id, temporada_id, nombre, dias, activo) values
  ('00000000-0000-4000-8000-0000000b2102'::uuid, 353222, 'TODOS', array[1,2,3,4,5,6,7]::smallint[], false)
  on conflict (id) do update set activo = false;

-- B8: activar grupos en CON_DIAS (que ya tiene dias_semana) se rechaza. `app.grupos_43_rpc` ya quedó en
-- 'on' desde B1 (vale para el resto de esta misma transacción) — el rechazo de todas formas corre ANTES de
-- consultar esa marca (ver 5.b en la migración 353): es una regla de datos, no de "quién puede escribir esto".
select t353b.rechaza(
  format('update public.hotel_temporada_grupos set activo = true where id = %L', '00000000-0000-4000-8000-0000000b2102'::uuid),
  'días de la vigencia.*restringido|no se puede vender por grupos',
  'B8 activar grupos en una vigencia CON dias_semana se rechaza');
do $$ begin
  perform t353b.afirma('B9 CON_DIAS: el grupo sigue INACTIVO (el rechazo no dejó nada a medias)',
    not exists (select 1 from public.hotel_temporada_grupos where id = '00000000-0000-4000-8000-0000000b2102'::uuid and activo));
end $$;

-- B.3 — TODOS_LOS_DIAS: sin grupos, sin dias_semana — sigue funcionando sin ningún cambio de comportamiento.
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden, dias_semana) values
  (353223, 353221, 'TODOS_LOS_DIAS', '2026-01-01', '2027-12-31', 'tarifa', 1, 3, null)
  on conflict (id) do update set dias_semana = excluded.dias_semana;
select t353b.pasa('update public.hotel_temporadas set prioridad = 3 where id = 353223', 'B10 TODOS_LOS_DIAS: editar (sin grupos, sin dias_semana) sigue funcionando');
select t353b.pasa('update public.hotel_temporadas set dias_semana = array[2,4]::smallint[] where id = 353223', 'B11 TODOS_LOS_DIAS: restringirla a días (sin grupos) sigue funcionando');
select t353b.pasa('update public.hotel_temporadas set dias_semana = null where id = 353223', 'B12 TODOS_LOS_DIAS: volver a «todos los días» sigue funcionando');

-- ═ C · Control — hoteles con GRUPOS ACTIVOS: esta entrega NO cambia cómo se tratan ═══════════════════════
-- Mismo patrón que la entrega 6 (#43/#60, ver pruebas/desdeEstadia43.test.ts «U.2»): grupo LUNES a COP 100.000,
-- grupo VIERNES a COP 150.000, misma vigencia GRUPOS_CTRL. El «Desde» real de lunes (el más barato) se publica
-- con `neto_hotel = NULL` — exactamente lo que manda hoy la aplicación para un hotel con grupos activos
-- (`desdeVerificable` exige la AUSENCIA de grupos, ver paquetes/actions.ts) — así que debe seguir ocultándose
-- "por prudencia" ante cualquier cambio, igual que ANTES de toda esta entrega.
insert into public.destinos (id, nombre) values (353231, 'DESTINO 353B-CTRL') on conflict (id) do nothing;
insert into public.proveedores (id, nombre) values (353231, 'Proveedor 353B-CTRL') on conflict (id) do nothing;
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, activo) values (353231, 353231, 'Hotel 353B-CTRL', 353231, 'COP', true) on conflict (id) do nothing;
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo) values (353231, 'Paquete 353B (grupos control)', 'porcion_terrestre', 1, 353231, 0.2, 'COP', true)
  on conflict (id) do update set activo = true;
insert into public.armado_hoteles (paquete_id, hotel_id, categorias, regimenes) values (353231, 353231, array['Estandar'], array['PAM'])
  on conflict (paquete_id, hotel_id) do update set categorias = excluded.categorias, regimenes = excluded.regimenes;
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden, dias_semana) values
  (353231, 353231, 'GRUPOS_CTRL', '2026-01-01', '2027-12-31', 'tarifa', 1, 1, null)
  on conflict (id) do update set dias_semana = excluded.dias_semana;
insert into public.hotel_temporada_grupos (id, temporada_id, nombre, dias, activo) values
  ('00000000-0000-4000-8000-0000000c3101'::uuid, 353231, 'LUNES', array[1]::smallint[], false),
  ('00000000-0000-4000-8000-0000000c3102'::uuid, 353231, 'VIERNES', array[5]::smallint[], false)
  on conflict (id) do update set activo = false;
-- `app.grupos_43_rpc` ya quedó en 'on' desde la Parte B (vale para el resto de esta misma transacción).
update public.hotel_temporada_grupos set activo = true where temporada_id = 353231;
insert into public.tarifa_hotel (id, hotel_id, tipo_habitacion, alimentacion, temporada, grupo_id, neto_doble) values
  (353231, 353231, 'Estandar', 'PAM', 'GRUPOS_CTRL', '00000000-0000-4000-8000-0000000c3101'::uuid, 100000),
  (353232, 353231, 'Estandar', 'PAM', 'GRUPOS_CTRL', '00000000-0000-4000-8000-0000000c3102'::uuid, 150000)
  on conflict (id) do update set neto_doble = excluded.neto_doble;
delete from public.tarifario_resultado where paquete_id = 353231;
delete from public.tarifario_fila_oculta where paquete_id = 353231;
update public.armado_paquetes set tarifario_estado = 'pendiente', tarifario_error = null, tarifario_fallo_automatico = false where id = 353231;

do $$
declare v_gen bigint; v_rev bigint; v_filas jsonb;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(353231);
  -- 2027-01-04 es lunes (isodow 1), la entrada más barata (100.000) — publicada con neto_hotel AUSENTE (NULL).
  v_filas := jsonb_build_array(
    jsonb_build_object('paquete_id', 353231, 'paquete_nombre', 'Paquete 353B (grupos control)', 'modulo', 'porcion_terrestre', 'hotel_id', 353231, 'hotel_nombre', 'Hotel 353B-CTRL',
      'destino_id', 353231, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-04', 'fecha_regreso', '2027-01-11',
      'desde_entrada', '2027-01-04', 'tipo_tarifa', 'persona', 'base_comisionable', 100000, 'impuesto', 0, 'precio_pvp', 100000, 'moneda', 'COP',
      'temporada_ganadora', 'GRUPOS_CTRL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353231, 'temporada', 'GRUPOS_CTRL', 'es_promocion', false, 'precio_final_autoritativo', false)))
  );
  perform public.publicar_tarifario_resultado(353231, v_gen, v_rev, 'COP', v_filas);
end $$;

create temp table t353b_filas_ctrl as select id from public.tarifario_resultado where paquete_id = 353231;
do $$ begin
  perform t353b.afirma('C1 se publicó la oferta «Desde» de GRUPOS_CTRL (lunes, la más barata)', (select count(*) from t353b_filas_ctrl) = 1);
  perform t353b.afirma('C2 neto_hotel llega NULL (lo que manda la app hoy para un hotel con grupos activos)',
    not exists (select 1 from public.tarifario_resultado_neto n join t353b_filas_ctrl f on f.id = n.fila_id));
  perform t353b.afirma('C3 visible de entrada', (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353231) = 1);
end $$;

-- Se toca el hotel (cualquier escritura de tarifa dispara tarifario_evaluar_ocultar para ese combo — el valor
-- puede ser el mismo, el trigger de la 260 es por SENTENCIA, no compara valores).
update public.tarifa_hotel set neto_doble = 100000 where id = 353231;

do $$ begin
  perform t353b.afirma('C4 la oferta de GRUPOS_CTRL queda OCULTA (neto_hotel NULL ⇒ "no verificable", IGUAL que siempre con grupos activos)',
    exists (select 1 from public.tarifario_fila_oculta where fila_id = (select id from t353b_filas_ctrl)));
  perform t353b.afirma('C5 esta entrega NO cambió el trato de los grupos existentes (comportamiento idéntico al anterior a la 353)',
    (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353231) = 0);
end $$;

-- ═ Z · conclusión ════════════════════════════════════════════════════════════════════════════════════════
do $$
declare v_total int; v_fallas int;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_fallas from t353b.res;
  if v_fallas > 0 then raise exception 'TEST 353b SQL: % de % aserciones FALLARON', v_fallas, v_total; end if;
  if v_total < 30 then raise exception 'TEST 353b SQL: batería incompleta (solo % aserciones, se esperaban >= 30)', v_total; end if;
  raise notice 'TEST 353b SQL: TODO OK (% aserciones)', v_total;
end $$;

rollback;
