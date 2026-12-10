-- ─────────────────────────────────────────────────────────────────────────
-- BATERÍA SQL · 353 (vigencia normal de tarifa restringida a días de la semana). SOLO bases desechables (CI o local); nunca una base remota.
-- Corre en UNA transacción que termina en ROLLBACK (no deja fixtures ni cambios en la base).
--
-- Uso:  psql -X -q -v ON_ERROR_STOP=1 -f test_353_vigencia_dias_semana.sql   (base con 001-353)
-- Cierre esperado: "TEST 353 SQL: TODO OK".
--
--   A  fixtures: 1 paquete con 3 ofertas REALES publicadas por la publicación HABITUAL (lotes apagados —
--        iniciar_generacion_tarifario + publicar_tarifario_resultado, SIN insertar tarifario_resultado_neto a mano: el
--        propio publicador ya lo guarda, leyendo `neto_hotel` del payload, igual que la publicación por lotes):
--        OFERTA_VIE (viernes 2027-01-08, vigencia GENERAL), OFERTA_LUN (lunes 2027-01-04, MISMA vigencia GENERAL),
--        OFERTA_HIST (miércoles 2027-01-06, vigencia HISTORICA aparte, dias_semana NULL, nunca se toca — el control)
--      las tres visibles de entrada (GENERAL todavía con dias_semana = NULL = todos los días)
--   B  `tarifario_vigencia_aplica` en vivo (SELECT directo, sin publicar nada): con dias_semana = NULL aplica CUALQUIER día;
--      con dias_semana restringido solo los días elegidos — réplica exacta de `coberturaTemporada` (lib/calc/paquetes.ts)
--   C  se edita la vigencia GENERAL: se le quita el viernes (dias_semana := {1,2,3,4,6,7}) — dispara el mecanismo SÍNCRONO
--      de la 260 (`tarifario_evaluar_ocultar`, ahora con la 353): OFERTA_VIE queda oculta de inmediato (su única noche,
--      viernes, deja de estar cubierta por CUALQUIER vigencia); OFERTA_LUN sigue visible (lunes sigue cubierto); esto pasa
--      ANTES de cualquier intento de regeneración — ningún job asíncrono ha corrido todavía
--   D  la regeneración automática (en segundo plano) de ese mismo paquete falla definitivamente: el ocultamiento de C NO
--      depende de que esto pase ni de que tenga éxito — OFERTA_VIE sigue oculta (sin cambios, ya lo estaba) y OFERTA_LUN
--      SIGUE VISIBLE Y COTIZABLE, exactamente igual que antes del fallo
--   E  control de vigencia histórica de todos los días: OFERTA_HIST (vigencia HISTORICA, dias_semana NULL, nunca editada)
--      sigue visible sin cambios durante TODO el proceso — confirma que NULL sigue significando «todos los días» también
--      para el mecanismo SQL, y que editar GENERAL no afecta a otra vigencia
--   F  conclusión: las pruebas fueron concluyentes (conteos de las propias fixtures, no literales)
-- ─────────────────────────────────────────────────────────────────────────
begin;

create schema t353;
create table t353.res (nombre text, ok boolean, detalle text);

create function t353.afirma(p_nombre text, p_ok boolean, p_detalle text default null) returns void
language plpgsql as $$
begin
  insert into t353.res values (p_nombre, coalesce(p_ok, false), p_detalle);
  if coalesce(p_ok, false) then raise notice 'OK    %', p_nombre;
  else raise notice 'FALLO % -- %', p_nombre, coalesce(p_detalle, ''); end if;
end $$;

create function t353.u(p_k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-000000353' || case p_k when 'oper' then '001' else '999' end)::uuid
$$;

-- ── Usuario de prueba (rol operaciones: dispara la generación real) ────────────────────────────────────────────────────
insert into auth.users (id, email) select t353.u('oper'), 'c353-oper@x.test' on conflict (id) do nothing;
insert into public.usuarios (id, email, nombre, rol, activo, tenant)
  select t353.u('oper'), 'c353-oper@x.test', 'Operaciones 353', 'operaciones'::rol_usuario, true, 'mayorista'
  on conflict (id) do update set rol = excluded.rol, activo = true;
select set_config('request.jwt.claims', json_build_object('sub', t353.u('oper'), 'role', 'authenticated')::text, false);
select set_config('request.jwt.claim.sub', t353.u('oper')::text, false);

-- ═ A · fixtures: 1 paquete, 2 vigencias (GENERAL se edita; HISTORICA es el control), 3 ofertas REALES publicadas ════════
insert into public.destinos (id, nombre) values (353101, 'DESTINO 353') on conflict (id) do nothing;
insert into public.proveedores (id, nombre) values (353101, 'Proveedor 353') on conflict (id) do nothing;
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, activo) values (353101, 353101, 'Hotel 353', 353101, 'COP', true) on conflict (id) do nothing;
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo) values (353101, 'Paquete 353 (dias_semana)', 'bloqueo', 1, 353101, 0.2, 'COP', true)
  on conflict (id) do update set activo = true;
insert into public.armado_hoteles (paquete_id, hotel_id, categorias, regimenes) values (353101, 353101, array['Estandar','Historica'], array['PAM'])
  on conflict (paquete_id, hotel_id) do update set categorias = excluded.categorias, regimenes = excluded.regimenes;
-- GENERAL: todos los días por ahora (se edita en C). HISTORICA: dias_semana NULL explícito, nunca se toca — el control de E.
-- Categoría PROPIA ('Historica', no 'Estandar'): si compartiera categoría con GENERAL, el desempate por `orden` (menor
-- gana) haría que GENERAL ganara TAMBIÉN la noche de OFERTA_HIST con la MISMA prioridad — un defecto del fixture, no de
-- la función — así HISTORICA es la única candidata posible para su categoría y es un control de verdad aislado.
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden, dias_semana) values
  (353101, 353101, 'GENERAL', '2026-01-01', '2027-12-31', 'tarifa', 1, 1, null),
  (353102, 353101, 'HISTORICA', '2026-01-01', '2027-12-31', 'tarifa', 1, 2, null)
  on conflict (id) do update set fecha_inicio = excluded.fecha_inicio, fecha_fin = excluded.fecha_fin, dias_semana = excluded.dias_semana;
insert into public.tarifa_hotel (id, hotel_id, tipo_habitacion, alimentacion, temporada, neto_doble) values
  (353101, 353101, 'Estandar', 'PAM', 'GENERAL', 300000), (353102, 353101, 'Historica', 'PAM', 'HISTORICA', 300000)
  on conflict (id) do update set neto_doble = excluded.neto_doble;
delete from public.tarifario_resultado where paquete_id = 353101;
delete from public.tarifario_fila_oculta where paquete_id = 353101;
update public.armado_paquetes set tarifario_estado = 'pendiente', tarifario_error = null, tarifario_fallo_automatico = false where id = 353101;

do $$
declare v_gen bigint; v_rev bigint; v_filas jsonb;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(353101);
  v_filas := jsonb_build_array(
    -- OFERTA_VIE: 2027-01-08 es VIERNES (isodow 5) — única noche, vigencia GENERAL.
    jsonb_build_object('paquete_id', 353101, 'paquete_nombre', 'Paquete 353 (dias_semana)', 'modulo', 'bloqueo', 'hotel_id', 353101, 'hotel_nombre', 'Hotel 353',
      'destino_id', 353101, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-08', 'fecha_regreso', '2027-01-09',
      'tipo_tarifa', 'persona', 'base_comisionable', 300000, 'impuesto', 0, 'precio_pvp', 300000, 'moneda', 'COP', 'neto_hotel', 300000,
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353101, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false))),
    -- OFERTA_LUN: 2027-01-04 es LUNES (isodow 1) — única noche, MISMA vigencia GENERAL.
    jsonb_build_object('paquete_id', 353101, 'paquete_nombre', 'Paquete 353 (dias_semana)', 'modulo', 'bloqueo', 'hotel_id', 353101, 'hotel_nombre', 'Hotel 353',
      'destino_id', 353101, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-04', 'fecha_regreso', '2027-01-05',
      'tipo_tarifa', 'persona', 'base_comisionable', 300000, 'impuesto', 0, 'precio_pvp', 300000, 'moneda', 'COP', 'neto_hotel', 300000,
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353101, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false))),
    -- OFERTA_HIST: 2027-01-06 es MIÉRCOLES (isodow 3) — vigencia HISTORICA aparte (dias_semana NULL), nunca se edita.
    jsonb_build_object('paquete_id', 353101, 'paquete_nombre', 'Paquete 353 (dias_semana)', 'modulo', 'bloqueo', 'hotel_id', 353101, 'hotel_nombre', 'Hotel 353',
      'destino_id', 353101, 'categoria', 'Historica', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 1, 'fecha_ida', '2027-01-06', 'fecha_regreso', '2027-01-07',
      'tipo_tarifa', 'persona', 'base_comisionable', 300000, 'impuesto', 0, 'precio_pvp', 300000, 'moneda', 'COP', 'neto_hotel', 300000,
      'temporada_ganadora', 'HISTORICA', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 353102, 'temporada', 'HISTORICA', 'es_promocion', false, 'precio_final_autoritativo', false)))
  );
  perform public.publicar_tarifario_resultado(353101, v_gen, v_rev, 'COP', v_filas);
end $$;

create temp table t353_filas as select id, fecha_ida from public.tarifario_resultado where paquete_id = 353101;
-- 353 (ronda 3): `publicar_tarifario_resultado` (la publicación HABITUAL, lotes apagados — el mismo publicador de
-- test_352) ya guarda `tarifario_resultado_neto.neto_hotel` por sí sola, leyendo la clave `neto_hotel` del propio
-- payload (igual que `tarifario_lote_agregar_i`) — nada que insertar a mano aquí.
do $$ begin
  perform t353.afirma('A0 el publicador habitual YA guardó neto_hotel para las 3 (sin insertarlo a mano)',
    (select count(*) from public.tarifario_resultado_neto n join t353_filas f on f.id = n.fila_id) = 3);
end $$;
do $$ begin
  perform t353.afirma('A1 se publicaron las 3 ofertas', (select count(*) from t353_filas) = 3, (select count(*)::text from t353_filas));
  perform t353.afirma('A2 2027-01-08 es viernes (isodow 5) — verificación del propio fixture', extract(isodow from date '2027-01-08') = 5);
  perform t353.afirma('A3 2027-01-04 es lunes (isodow 1) — verificación del propio fixture', extract(isodow from date '2027-01-04') = 1);
  perform t353.afirma('A4 las tres visibles de entrada (GENERAL todavía dias_semana = NULL)',
    (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353101) = 3);
end $$;

-- ═ B · tarifario_vigencia_aplica EN VIVO — réplica exacta de coberturaTemporada (sin publicar nada) ════════════════════
do $$
declare v_general public.hotel_temporadas; v_hoy date := (now() at time zone 'America/Bogota')::date;
begin
  select * into v_general from public.hotel_temporadas where id = 353101;
  perform t353.afirma('B1 dias_semana NULL: aplica el viernes 2027-01-08', public.tarifario_vigencia_aplica(v_general, '2027-01-08', v_hoy, 'PAM'));
  perform t353.afirma('B2 dias_semana NULL: aplica el lunes 2027-01-04', public.tarifario_vigencia_aplica(v_general, '2027-01-04', v_hoy, 'PAM'));
  v_general.dias_semana := array[1,2,3,4,6,7]::smallint[];   -- sin viernes (5)
  perform t353.afirma('B3 dias_semana sin viernes: NO aplica el viernes 2027-01-08', not public.tarifario_vigencia_aplica(v_general, '2027-01-08', v_hoy, 'PAM'));
  perform t353.afirma('B4 dias_semana sin viernes: SIGUE aplicando el lunes 2027-01-04', public.tarifario_vigencia_aplica(v_general, '2027-01-04', v_hoy, 'PAM'));
end $$;

-- ═ C · editar GENERAL (quitarle el viernes) dispara el mecanismo SÍNCRONO de la 260 — ANTES de cualquier regeneración ═══
update public.hotel_temporadas set dias_semana = array[1,2,3,4,6,7]::smallint[] where id = 353101;   -- GENERAL ya no cubre el viernes

do $$
declare v_vie bigint; v_lun bigint; v_hist bigint;
begin
  select id into v_vie from t353_filas where fecha_ida = '2027-01-08';
  select id into v_lun from t353_filas where fecha_ida = '2027-01-04';
  select id into v_hist from t353_filas where fecha_ida = '2027-01-06';
  perform t353.afirma('C1 OFERTA_VIE queda OCULTA de inmediato (su única noche dejó de estar cubierta por nadie)', exists (select 1 from public.tarifario_fila_oculta where fila_id = v_vie));
  perform t353.afirma('C2 OFERTA_LUN sigue visible — el lunes sigue cubierto por GENERAL', not exists (select 1 from public.tarifario_fila_oculta where fila_id = v_lun));
  perform t353.afirma('C3 OFERTA_HIST (vigencia aparte, no tocada) sigue visible', not exists (select 1 from public.tarifario_fila_oculta where fila_id = v_hist));
  perform t353.afirma('C4 tarifario_fallo_automatico sigue en false (todavía no ha fallado ninguna regeneración)',
    (select tarifario_fallo_automatico from public.armado_paquetes where id = 353101) = false);
  perform t353.afirma('C5 la vista publicable: solo OFERTA_LUN y OFERTA_HIST (2 de las 3)',
    (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353101) = 2);
end $$;

-- ═ D · la regeneración AUTOMÁTICA (en segundo plano) falla definitivamente — el ocultamiento de C no depende de esto ═══
do $$
declare v_gen bigint; v_rev bigint; v_vie bigint; v_lun bigint; v_hist bigint;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(353101);
  perform public.marcar_generacion_fallida(353101, v_gen, v_rev, 'motivo automático de prueba (353)', true);
  perform t353.afirma('D1 tarifario_estado queda fallido', (select tarifario_estado from public.armado_paquetes where id = 353101) = 'fallido');
  perform t353.afirma('D2 tarifario_fallo_automatico sube a true', (select tarifario_fallo_automatico from public.armado_paquetes where id = 353101) = true);
  select id into v_vie from t353_filas where fecha_ida = '2027-01-08';
  select id into v_lun from t353_filas where fecha_ida = '2027-01-04';
  select id into v_hist from t353_filas where fecha_ida = '2027-01-06';
  perform t353.afirma('D3 OFERTA_VIE SIGUE oculta (sin cambios: ya lo estaba antes de que esta regeneración fallara)', exists (select 1 from public.tarifario_fila_oculta where fila_id = v_vie));
  perform t353.afirma('D4 OFERTA_LUN SIGUE VISIBLE Y COTIZABLE — el fallo automático NO oculta nada por su cuenta', not exists (select 1 from public.tarifario_fila_oculta where fila_id = v_lun));
  perform t353.afirma('D5 OFERTA_HIST (control) SIGUE VISIBLE', not exists (select 1 from public.tarifario_fila_oculta where fila_id = v_hist));
  perform t353.afirma('D6 la vista publicable: siguen siendo las MISMAS 2 ofertas que en C5 (nada cambió por el fallo)',
    (select count(*) from public.tarifario_resultado_publicable where paquete_id = 353101) = 2);
end $$;

-- ═ E · conclusión ════════════════════════════════════════════════════════════════════════════════════════════════════
do $$
declare v_total int; v_fallas int;
begin
  select count(*), count(*) filter (where not ok) into v_total, v_fallas from t353.res;
  if v_fallas > 0 then raise exception 'TEST 353 SQL: % de % aserciones FALLARON', v_fallas, v_total; end if;
  if v_total < 19 then raise exception 'TEST 353 SQL: batería incompleta (solo % aserciones, se esperaban >= 19)', v_total; end if;
  raise notice 'TEST 353 SQL: TODO OK (% aserciones)', v_total;
end $$;

rollback;
