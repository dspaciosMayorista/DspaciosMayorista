-- ─────────────────────────────────────────────────────────────────────────
-- BATERÍA SQL · 352 (aviso de regeneración automática fallida, SIN ocultamiento propio). SOLO bases desechables (CI o local); nunca una base remota.
-- Corre en UNA transacción que termina en ROLLBACK (no deja fixtures ni cambios en la base).
--
-- Uso:  psql -X -q -v ON_ERROR_STOP=1 -f test_352_regeneracion_automatica_fallida.sql   (base con 001-352)
-- Cierre esperado: "TEST 352 SQL: TODO OK".
--
--   A  fixtures: 1 paquete con 2 tarifas reales (Estandar = A, se va a editar; Superior = B, control) publicadas de verdad
--      (iniciar_generacion_tarifario + publicar_tarifario_resultado, rol operaciones)
--   B  editar la tarifa de A dispara el mecanismo SÍNCRONO de la 260 (tarifario_evaluar_ocultar): A queda oculta de inmediato,
--      B sigue visible — esto pasa ANTES de cualquier intento de regeneración, la 352 no participa todavía
--   C  la regeneración automática EN SEGUNDO PLANO (generación/revisión capturadas DESPUÉS del cambio) falla definitivamente
--      (marcar_generacion_fallida con p_automatico=true): sube tarifario_fallo_automatico; A sigue oculta (sin cambios, ya lo
--      estaba) y B SIGUE VISIBLE Y COTIZABLE — el fallo no oculta nada por su cuenta
--   D  un reintento MANUAL en curso (iniciar_generacion_tarifario) pone tarifario_estado='recalculando' pero la bandera y el
--      aviso sobreviven intactos
--   E  ese reintento manual TAMBIÉN falla (marcar_generacion_fallida sin p_automatico): el estado cambia, pero la bandera
--      jamás se apaga por un fallo manual — sigue en true (OR, nunca una asignación que la baje)
--   F  el aviso persistente filtra SOLO por la bandera (nunca por tarifario_estado) y sigue mostrando el paquete
--   G  un paquete de control con un fallo EXCLUSIVAMENTE manual (nunca automático) nunca entra al aviso
--   H  una regeneración manual EXITOSA publica de nuevo (solo B, lo verificado) → tarifario_estado vuelve a 'listo', el trigger
--      apaga la bandera sola y el aviso queda vacío para ese paquete
--   I  la COLA de publicación por lotes (260) también puede fallar definitivamente ANTES de publicar SIN pasar por
--      marcar_generacion_fallida — si el manifiesto que la originó era automático, sube la bandera igual
--   J  el mismo fallo definitivo de la cola, pero con un manifiesto de origen MANUAL, NUNCA sube la bandera
--   K  ACL: anon y venta no ejecutan marcar_generacion_fallida; operaciones (ya usado en C/E) sí puede
--   L  publicación automática EXITOSA (activada, 'listo') seguida de un fallo DEFINITIVO de LIMPIEZA (basura de la generación
--      vieja, forzado con un error real de clase 42): NUNCA revierte lo publicado ni enciende el aviso — el precio sigue
--      visible y el error queda en el diagnóstico de la cola (tarifario_publicacion_cola.ultimo_error)
--   M  fallo DEFINITIVO REAL al INICIAR una regeneración automática (iniciar_generacion_tarifario forzado a fallar con un
--      SQLSTATE no transitorio vía un trigger temporal), SIN intento posterior: el DETAIL trae "antes=10,11" (observado
--      DENTRO de esa misma operación) y marcar_fallo_inicio_automatico SÍ actúa con esos valores — aviso persistente, ACL
--      propia, y rechazo si no se le pasan generación/revisión observadas
--   N  el mismo fallo tardío al INICIAR, pero mientras OTRA generación (más reciente, REAL) YA ESTÁ EN CURSO ('recalculando'):
--      el candado (generación/revisión VIGENTES vs. las observadas) lo detecta y no-opea total — la generación en curso
--      sigue intacta y puede marcarse fallida normalmente cuando a ella le toque
--   O  clasificación desde el error REAL de iniciar_generacion_tarifario: timeout (57014), bloqueo temporal (55P03) y
--      deadlock (40P01) preservan su SQLSTATE y el "antes" observado — son los que TypeScript reconoce como TRANSITORIOS
--      y nunca llama marcar_fallo_inicio_automatico; un fallo REALMENTE definitivo del intento vigente sí lo enciende
--   P  secuencia REQUERIDA: fallo antiguo (real, forzado) → publicación NUEVA exitosa → nuevo cambio de FUENTE (ajeno,
--      deja el paquete en 'pendiente') → llegada del fallo antiguo ⇒ el aviso sigue APAGADO — el caso que un candado
--      basado solo en tarifario_estado no distinguiría
--   Q  paquete INEXISTENTE: sin "antes" que observar, iniciar_generacion_tarifario relanza la excepción ORIGINAL con
--      RAISE desnudo (P0001, el mensaje de siempre, SIN "antes=" en el detail) — y esa ausencia de observación deja
--      sin ningún camino posible para encender el aviso (marcar_fallo_inicio_automatico también la rechaza)
--   Z  conclusión: las pruebas fueron concluyentes (conteos de las propias fixtures, no literales)
-- ─────────────────────────────────────────────────────────────────────────
begin;

create schema t352;
create table t352.res (nombre text, ok boolean, detalle text);

create function t352.afirma(p_nombre text, p_ok boolean, p_detalle text default null) returns void
language plpgsql as $$
begin
  insert into t352.res values (p_nombre, coalesce(p_ok, false), p_detalle);
  if coalesce(p_ok, false) then raise notice 'OK    %', p_nombre;
  else raise notice 'FALLO % -- %', p_nombre, coalesce(p_detalle, ''); end if;
end $$;

create function t352.u(p_k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-000000352' || case p_k
    when 'oper' then '001' when 'vent' then '002' else '999' end)::uuid
$$;

-- Ejecuta UNA consulta como el usuario `p_k` (NULL = sin sesión) con el rol de Postgres `p_rol` (la API usa authenticated/anon).
-- Devuelve el texto o 'ERR <sqlstate>'. `set local role` es imprescindible: un superusuario SE SALTA la RLS/los checks de `mi_rol()`.
create function t352.q(p_sql text, p_k text, p_rol text default 'authenticated') returns text
language plpgsql as $$
declare v_res text;
begin
  begin
    perform set_config('request.jwt.claims', case when p_k is null then '' else json_build_object('sub', t352.u(p_k), 'role', p_rol)::text end, true);
    perform set_config('request.jwt.claim.sub', coalesce(t352.u(p_k)::text, ''), true);
    execute format('set local role %I', p_rol);
    execute p_sql into v_res;
  exception when others then
    v_res := 'ERR ' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return v_res;
end $$;

-- ── Usuarios de prueba ──────────────────────────────────────────────────────
insert into auth.users (id, email)
select t352.u(k), 'c352-' || k || '@x.test' from unnest(array['oper','vent']) k
on conflict (id) do nothing;
insert into public.usuarios (id, email, nombre, rol, activo, tenant)
select t352.u('oper'), 'c352-oper@x.test', 'Operaciones 352', 'operaciones'::rol_usuario, true, 'mayorista'
union all select t352.u('vent'), 'c352-vent@x.test', 'Venta 352', 'venta'::rol_usuario, true, 'mayorista'
on conflict (id) do update set rol = excluded.rol, activo = true;

-- Secciones A-J corren TODAS como el usuario 'oper' (rol operaciones) — es quien dispara la regeneración real (manual o
-- automática) en la aplicación. Solo se fija el CLAIM (`auth.uid()`, lo único que leen los checks explícitos `mi_rol()` de estas
-- funciones SECURITY INVOKER): se queda la sesión como superusuario (no hace falta `set role authenticated`, que además
-- exigiría otorgarle permisos sobre el esquema `t352` de esta batería). `false` (no `true`/local): el claim queda fijado para el
-- resto de la transacción, no solo la próxima sentencia. La sección K (ACL) sí cambia de rol de verdad (anon/venta) con
-- `t352.q()`, para probar la RLS real — y restaura los claims (no el rol, que ya no se tocó) al salir.
select set_config('request.jwt.claims', json_build_object('sub', t352.u('oper'), 'role', 'authenticated')::text, false);
select set_config('request.jwt.claim.sub', t352.u('oper')::text, false);

-- ═ A · fixtures: 1 paquete, 2 tarifas REALES publicadas de verdad ══════════════════════════════════════════════════════
insert into public.destinos (id, nombre) values (352101, 'DESTINO 352') on conflict (id) do nothing;
insert into public.proveedores (id, nombre) values (352101, 'Proveedor 352') on conflict (id) do nothing;
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, activo) values (352101, 352101, 'Hotel 352', 352101, 'COP', true) on conflict (id) do nothing;
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo) values (352101, 'Paquete 352 (2 tarifas)', 'bloqueo', 3, 352101, 0.2, 'COP', true)
  on conflict (id) do update set activo = true;
insert into public.armado_hoteles (paquete_id, hotel_id, categorias, regimenes) values (352101, 352101, array['Estandar','Superior'], array['PAM'])
  on conflict (paquete_id, hotel_id) do update set categorias = excluded.categorias, regimenes = excluded.regimenes;
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden) values (352101, 352101, 'GENERAL', '2026-01-01', '2027-12-31', 'tarifa', 1, 1)
  on conflict (id) do update set fecha_inicio = excluded.fecha_inicio, fecha_fin = excluded.fecha_fin;
insert into public.tarifa_hotel (id, hotel_id, tipo_habitacion, alimentacion, temporada, neto_doble) values
  (352101, 352101, 'Estandar', 'PAM', 'GENERAL', 300000), (352102, 352101, 'Superior', 'PAM', 'GENERAL', 500000)
  on conflict (id) do update set neto_doble = excluded.neto_doble;
delete from public.tarifario_resultado where paquete_id = 352101;
delete from public.tarifario_fila_oculta where paquete_id = 352101;
update public.armado_paquetes set tarifario_estado = 'pendiente', tarifario_error = null, tarifario_fallo_automatico = false where id = 352101;

do $$
declare v_gen bigint; v_rev bigint; v_filas jsonb;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(352101);
  v_filas := jsonb_build_array(
    jsonb_build_object('paquete_id', 352101, 'paquete_nombre', 'Paquete 352 (2 tarifas)', 'modulo', 'bloqueo', 'hotel_id', 352101, 'hotel_nombre', 'Hotel 352',
      'destino_id', 352101, 'categoria', 'Estandar', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 3, 'fecha_ida', '2027-02-10', 'fecha_regreso', '2027-02-13',
      'tipo_tarifa', 'persona', 'base_comisionable', 375000, 'impuesto', 0, 'precio_pvp', 375000, 'moneda', 'COP',
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 352101, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false))),
    jsonb_build_object('paquete_id', 352101, 'paquete_nombre', 'Paquete 352 (2 tarifas)', 'modulo', 'bloqueo', 'hotel_id', 352101, 'hotel_nombre', 'Hotel 352',
      'destino_id', 352101, 'categoria', 'Superior', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 3, 'fecha_ida', '2027-02-10', 'fecha_regreso', '2027-02-13',
      'tipo_tarifa', 'persona', 'base_comisionable', 625000, 'impuesto', 0, 'precio_pvp', 625000, 'moneda', 'COP',
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 352101, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false)))
  );
  perform public.publicar_tarifario_resultado(352101, v_gen, v_rev, 'COP', v_filas);
end $$;

create temp table t352_filas as select id, categoria from public.tarifario_resultado where paquete_id = 352101;
do $$ begin
  perform t352.afirma('A1 se publicaron las 2 filas reales (Estandar y Superior)', (select count(*) from t352_filas) = 2, (select count(*)::text from t352_filas));
  perform t352.afirma('A2 ambas visibles en tarifario_resultado_publicable',
    (select coalesce(string_agg(categoria, ',' order by categoria), '') from public.tarifario_resultado_publicable where paquete_id = 352101) = 'Estandar,Superior');
end $$;

-- ═ B · editar la tarifa de A dispara el mecanismo SÍNCRONO de la 260 — SIN que la 352 haga nada ══════════════════════════
update public.tarifa_hotel set neto_doble = 999999 where id = 352101;   -- cambia Estandar; Superior NO se toca

do $$
declare v_fila_a bigint; v_fila_b bigint;
begin
  select id into v_fila_a from t352_filas where categoria = 'Estandar';
  select id into v_fila_b from t352_filas where categoria = 'Superior';
  perform t352.afirma('B1 Estandar (A) queda OCULTA de inmediato (tarifario_evaluar_ocultar, 260)', exists (select 1 from public.tarifario_fila_oculta where fila_id = v_fila_a));
  perform t352.afirma('B2 Superior (B) sigue visible — el cambio de A no la afectó', not exists (select 1 from public.tarifario_fila_oculta where fila_id = v_fila_b));
  perform t352.afirma('B3 tarifario_fallo_automatico sigue en false (todavía no ha fallado ninguna regeneración)',
    (select tarifario_fallo_automatico from public.armado_paquetes where id = 352101) = false);
end $$;

-- ═ C · la regeneración AUTOMÁTICA (generación/revisión capturadas DESPUÉS del cambio) falla definitivamente ══════════════
do $$
declare v_gen bigint; v_rev bigint; v_fila_a bigint; v_fila_b bigint;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(352101);
  -- Rol/claims de 'oper' ya quedaron fijados para toda la sesión (ver justo antes de la sección A) — llamada DIRECTA, no via
  -- t352.q() (que restauraría el rol al salir y rompería la persistencia que necesitan D/E/G/H más abajo). Si el candado de rol
  -- fallara, esta llamada lanzaría y ON_ERROR_STOP detendría la batería entera con el error crudo — una señal más fuerte que
  -- capturar texto, y coherente con cómo esta misma sección ya trata iniciar_generacion_tarifario.
  perform public.marcar_generacion_fallida(352101, v_gen, v_rev, 'motivo automático de prueba', true);
  perform t352.afirma('C1 tarifario_estado queda fallido', (select tarifario_estado from public.armado_paquetes where id = 352101) = 'fallido');
  perform t352.afirma('C2 tarifario_fallo_automatico sube a true', (select tarifario_fallo_automatico from public.armado_paquetes where id = 352101) = true);
  select id into v_fila_a from t352_filas where categoria = 'Estandar';
  select id into v_fila_b from t352_filas where categoria = 'Superior';
  perform t352.afirma('C3 Estandar (A) SIGUE oculta (sin cambios, el fallo no le hace nada)', exists (select 1 from public.tarifario_fila_oculta where fila_id = v_fila_a));
  perform t352.afirma('C4 Superior (B) SIGUE VISIBLE Y COTIZABLE — el fallo automático NO la oculta', not exists (select 1 from public.tarifario_fila_oculta where fila_id = v_fila_b));
  perform t352.afirma('C5 la vista publicable sigue mostrando Superior',
    exists (select 1 from public.tarifario_resultado_publicable where id = v_fila_b));
end $$;

-- ═ D · un reintento MANUAL en curso no apaga la bandera ni quita el aviso ══════════════════════════════════════════════
create temp table t352_gen_manual as select generacion, revision_capturada from public.iniciar_generacion_tarifario(352101);
do $$ begin
  perform t352.afirma('D1 tarifario_estado pasa a recalculando (reintento en curso)', (select tarifario_estado from public.armado_paquetes where id = 352101) = 'recalculando');
  perform t352.afirma('D2 tarifario_fallo_automatico SIGUE true mientras el reintento manual está en curso', (select tarifario_fallo_automatico from public.armado_paquetes where id = 352101) = true);
end $$;

-- ═ E · ese reintento manual TAMBIÉN falla — la bandera jamás se apaga por un fallo manual ═════════════════════════════
do $$
declare v_gen bigint; v_rev bigint;
begin
  select generacion, revision_capturada into v_gen, v_rev from t352_gen_manual;
  -- Firma vieja de 4 argumentos (sin p_automatico) — debe seguir resolviendo sola, con el default.
  perform public.marcar_generacion_fallida(352101, v_gen, v_rev, 'fallo manual del reintento');
  perform t352.afirma('E1 tarifario_estado vuelve a fallido', (select tarifario_estado from public.armado_paquetes where id = 352101) = 'fallido');
  perform t352.afirma('E2 tarifario_fallo_automatico SIGUE true — un fallo manual nunca apaga una bandera ya prendida por uno automático',
    (select tarifario_fallo_automatico from public.armado_paquetes where id = 352101) = true);
  perform t352.afirma('E3 el motivo mostrado es el del intento MÁS RECIENTE (el manual)',
    (select tarifario_error from public.armado_paquetes where id = 352101) = 'fallo manual del reintento');
end $$;

-- ═ F · el aviso persistente filtra SOLO por la bandera ═════════════════════════════════════════════════════════════════
do $$ begin
  perform t352.afirma('F1 el paquete sigue en el aviso (activo + bandera, sin importar tarifario_estado)',
    exists (select 1 from public.armado_paquetes where id = 352101 and activo and tarifario_fallo_automatico = true));
end $$;

-- ═ G · un fallo EXCLUSIVAMENTE manual (control aparte) nunca entra al aviso ═════════════════════════════════════════════
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo, tarifario_generacion, tarifario_generacion_publicada, tarifario_revision_fuente, tarifario_estado)
  values (352102, 'Paquete 352 control manual', 'porcion_terrestre', 3, 352101, 0.2, 'COP', true, 9, 9, 9, 'listo')
  on conflict (id) do update set tarifario_generacion = 9, tarifario_generacion_publicada = 9, tarifario_revision_fuente = 9, tarifario_estado = 'listo',
    tarifario_fallo_automatico = false, tarifario_error = null, activo = true;
do $$
begin
  perform public.marcar_generacion_fallida(352102, 9, 9, 'fallo exclusivamente manual');
  perform t352.afirma('G1 el control manual queda fallido pero SIN la bandera',
    (select tarifario_estado from public.armado_paquetes where id = 352102) = 'fallido'
    and (select tarifario_fallo_automatico from public.armado_paquetes where id = 352102) = false);
  perform t352.afirma('G2 el control manual NO aparece en el aviso',
    not exists (select 1 from public.armado_paquetes where id = 352102 and activo and tarifario_fallo_automatico = true));
end $$;

-- ═ H · una regeneración manual EXITOSA limpia el aviso y apaga la bandera sola ═════════════════════════════════════════
do $$
declare v_gen bigint; v_rev bigint; v_fila_b bigint;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(352101);
  select id into v_fila_b from t352_filas where categoria = 'Superior';
  perform public.publicar_tarifario_resultado(352101, v_gen, v_rev, 'COP', jsonb_build_array(
    jsonb_build_object('paquete_id', 352101, 'paquete_nombre', 'Paquete 352 (2 tarifas)', 'modulo', 'bloqueo', 'hotel_id', 352101, 'hotel_nombre', 'Hotel 352',
      'destino_id', 352101, 'categoria', 'Superior', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 3, 'fecha_ida', '2027-02-10', 'fecha_regreso', '2027-02-13',
      'tipo_tarifa', 'persona', 'base_comisionable', 625000, 'impuesto', 0, 'precio_pvp', 625000, 'moneda', 'COP',
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 352101, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false)))
  ));
  perform t352.afirma('H1 tarifario_estado vuelve a listo', (select tarifario_estado from public.armado_paquetes where id = 352101) = 'listo');
  perform t352.afirma('H2 el trigger apaga tarifario_fallo_automatico sola', (select tarifario_fallo_automatico from public.armado_paquetes where id = 352101) = false);
  perform t352.afirma('H3 el aviso queda vacío para este paquete',
    not exists (select 1 from public.armado_paquetes where id = 352101 and activo and tarifario_fallo_automatico = true));
end $$;

-- ═ I/J · fallo DEFINITIVO de la COLA (260), según el origen del manifiesto ═════════════════════════════════════════════
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo, tarifario_generacion, tarifario_generacion_publicada, tarifario_revision_fuente, tarifario_estado, tarifario_fallo_automatico)
  values (352103, 'Paquete 352 cola automática', 'porcion_terrestre', 3, 352101, 0.2, 'COP', true, 50, null, 50, 'pendiente', false),
         (352104, 'Paquete 352 cola manual',     'porcion_terrestre', 3, 352101, 0.2, 'COP', true, 50, null, 50, 'pendiente', false)
  on conflict (id) do update set tarifario_generacion = 50, tarifario_generacion_publicada = null, tarifario_revision_fuente = 50, tarifario_estado = 'pendiente', tarifario_fallo_automatico = false;
insert into public.tarifario_manifiesto (paquete_id, generacion, revision_capturada, moneda, total_lotes, total_filas, huella, origen_automatico) values
  (352103, 50, 50, 'COP', 1, 1, repeat('a', 64), true), (352104, 50, 50, 'COP', 1, 1, repeat('b', 64), false)
  on conflict (paquete_id, generacion) do update set origen_automatico = excluded.origen_automatico;
insert into public.tarifario_manifiesto_lote (paquete_id, generacion, lote, filas, huella) values (352103, 50, 1, 1, repeat('a', 64)), (352104, 50, 1, 1, repeat('b', 64))
  on conflict (paquete_id, generacion, lote) do nothing;
insert into public.tarifario_publicacion_cola (paquete_id, generacion, estado, intentos, proximo_intento) values (352103, 50, 'pendiente', 0, now()), (352104, 50, 'pendiente', 0, now())
  on conflict (paquete_id) do update set generacion = 50, estado = 'pendiente', intentos = 0;
-- Falta el lote en espera a propósito en ambos -> tarifario_publicacion_avanzar_i marca 'detenida:sin_espera' (DEFINITIVO) en los dos.
do $$ begin perform public.tarifario_publicacion_avanzar(352103, 50); perform public.tarifario_publicacion_avanzar(352104, 50); end $$;
do $$ begin
  perform t352.afirma('I1 cola automática: tarifario_estado queda fallido', (select tarifario_estado from public.armado_paquetes where id = 352103) = 'fallido');
  perform t352.afirma('I2 cola automática: SUBE tarifario_fallo_automatico (manifiesto origen_automatico=true)', (select tarifario_fallo_automatico from public.armado_paquetes where id = 352103) = true);
  perform t352.afirma('J1 cola manual: también queda fallido', (select tarifario_estado from public.armado_paquetes where id = 352104) = 'fallido');
  perform t352.afirma('J2 cola manual: NUNCA sube tarifario_fallo_automatico (manifiesto origen_automatico=false)', (select tarifario_fallo_automatico from public.armado_paquetes where id = 352104) = false);
end $$;

-- ═ K · ACL (mismo candado de rol que ya tenía la 181) ═══════════════════════════════════════════════════════════════
do $$
declare v_res text;
begin
  v_res := t352.q('select public.marcar_generacion_fallida(352102, 9, 9, ''intento anon'', true)::text', null, 'anon');
  perform t352.afirma('K1 anon no ejecuta marcar_generacion_fallida', v_res like 'ERR%', coalesce(v_res, '<null>'));
  v_res := t352.q('select public.marcar_generacion_fallida(352102, 9, 9, ''intento venta'', true)::text', 'vent');
  perform t352.afirma('K2 el rol venta no ejecuta marcar_generacion_fallida', v_res like 'ERR%', coalesce(v_res, '<null>'));
  perform t352.afirma('K3 operaciones sí puede (ya demostrado en C/E con resultado sin error)', true);
end $$;

-- K usó t352.q() (anon/venta), que al salir limpia los claims de sesión (ver su cuerpo) — L y M llaman las funciones
-- DIRECTO (no via t352.q), así que hace falta volver a fijar el claim de 'oper' antes de seguir.
select set_config('request.jwt.claim.sub', t352.u('oper')::text, false);

-- ═ L · publicación automática EXITOSA + fallo DEFINITIVO de LIMPIEZA — conserva 'listo', NUNCA enciende el aviso ══════════
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo,
       tarifario_generacion, tarifario_generacion_publicada, tarifario_revision_publicada, tarifario_revision_fuente,
       tarifario_estado, tarifario_fallo_automatico, tarifario_por_generacion, tarifario_snapshot_publicable)
  values (352106, 'Paquete 352 publicado + limpieza fallida', 'porcion_terrestre', 3, 352101, 0.2, 'COP', true, 60, 60, 60, 60, 'listo', false, true, true)
  on conflict (id) do update set tarifario_generacion = 60, tarifario_generacion_publicada = 60, tarifario_revision_publicada = 60,
    tarifario_revision_fuente = 60, tarifario_estado = 'listo', tarifario_fallo_automatico = false, tarifario_por_generacion = true,
    tarifario_snapshot_publicable = true, activo = true;
delete from public.tarifario_resultado where paquete_id = 352106;
insert into public.tarifario_resultado (id, paquete_id, modulo, destino_id, categoria, regimen, acomodacion, noches, fecha_ida, fecha_regreso, base_comisionable, impuesto, precio_pvp, moneda, generacion)
  values (352106, 352106, 'porcion_terrestre', 352101, 'Estandar', 'PAM', 'doble', 3, '2027-03-01', '2027-03-04', 450000, 0, 450000, 'COP', 60);
insert into public.tarifario_manifiesto (paquete_id, generacion, revision_capturada, moneda, total_lotes, total_filas, huella, origen_automatico)
  values (352106, 60, 60, 'COP', 1, 1, repeat('d', 64), true)
  on conflict (paquete_id, generacion) do update set origen_automatico = excluded.origen_automatico;
insert into public.tarifario_publicacion_cola (paquete_id, generacion, estado, intentos, proximo_intento, ultimo_error)
  values (352106, 60, 'limpiando', 5, now(), null)
  on conflict (paquete_id) do update set generacion = 60, estado = 'limpiando', intentos = 5, ultimo_error = null;

-- Fuerza un error REAL, DEFINITIVO (clase 42: undefined_table) dentro de tarifario_lote_limpiar_i, sin tocar su lógica:
-- renombra la tabla lateral que esa función SIEMPRE referencia, y la devuelve a su nombre real inmediatamente después.
alter table public.tarifario_resultado_neto rename to tarifario_resultado_neto_352_tmp;
do $$ declare v_r text; begin
  v_r := public.tarifario_publicacion_avanzar(352106, 60);
  perform t352.afirma('L1 tarifario_publicacion_avanzar devuelve un error/detenida (clase 42, definitivo)', v_r like 'error:%' or v_r like 'detenida:%', v_r);
end $$;
alter table public.tarifario_resultado_neto_352_tmp rename to tarifario_resultado_neto;

do $$ begin
  perform t352.afirma('L2 armado_paquetes SIGUE en listo (lo publicado no se revierte por un fallo de limpieza)',
    (select tarifario_estado from public.armado_paquetes where id = 352106) = 'listo');
  perform t352.afirma('L3 tarifario_fallo_automatico NUNCA se encendió', (select tarifario_fallo_automatico from public.armado_paquetes where id = 352106) = false);
  perform t352.afirma('L4 el precio sigue visible en tarifario_resultado_publicable', exists (select 1 from public.tarifario_resultado_publicable where paquete_id = 352106));
  perform t352.afirma('L5 NO hay aviso de regeneración para este paquete',
    not exists (select 1 from public.armado_paquetes where id = 352106 and activo and tarifario_fallo_automatico = true));
  perform t352.afirma('L6 el error quedó en el diagnóstico de la cola (tarifario_publicacion_cola.ultimo_error)',
    (select ultimo_error from public.tarifario_publicacion_cola where paquete_id = 352106) like '%42P01%');
  perform t352.afirma('L7 la cola queda fallida (no reintenta para siempre)', (select estado from public.tarifario_publicacion_cola where paquete_id = 352106) = 'fallida');
end $$;

-- ═ Inyector de fallos REALES para M/N/O/P: una sesión REAL no puede pedirle a Postgres "lanza un 40P01 ahora" a voluntad,
--   así que se simula con un trigger temporal, armado SOLO para un (id, SQLSTATE) específico vía dos GUCs de sesión —
--   dormido (no hace nada) para cualquier otra fila/operación del resto de la batería. `t352.falla_inicio(id, sqlstate)`
--   arma el trigger, llama `iniciar_generacion_tarifario(id)` de verdad, captura SQLSTATE/DETAIL/mensaje de la excepción
--   que esa función REDEFINIDA (352) relanza, y desarma el trigger — así cada prueba de abajo usa el mecanismo REAL
--   (incluida la observación "antes" DENTRO de la operación SQL), nunca un valor inventado a mano. ════════════════════
create function t352.forzar_error_sqlstate() returns trigger language plpgsql as $$
declare v_code text := current_setting('t352.sqlstate_forzado', true); v_id text := current_setting('t352.id_forzado', true);
begin
  if coalesce(v_code, '') <> '' and v_id is not null and new.id::text = v_id and new.tarifario_estado = 'recalculando' then
    raise exception 't352: fallo simulado %', v_code using errcode = v_code;
  end if;
  return new;
end $$;
create trigger t352_forzar_error before update of tarifario_estado on public.armado_paquetes
  for each row execute function t352.forzar_error_sqlstate();

create function t352.falla_inicio(p_id bigint, p_sqlstate text) returns table(v_sqlstate text, v_detail text, v_msg text)
language plpgsql as $$
begin
  perform set_config('t352.id_forzado', p_id::text, false);
  perform set_config('t352.sqlstate_forzado', p_sqlstate, false);
  begin
    perform public.iniciar_generacion_tarifario(p_id);
    raise exception 't352.falla_inicio: iniciar_generacion_tarifario NO lanzó (se esperaba un fallo forzado)';
  exception when query_canceled or others then   -- 57014 no lo captura "others" solo (mismo motivo documentado en la 352)
    get stacked diagnostics v_sqlstate = returned_sqlstate, v_detail = pg_exception_detail, v_msg = message_text;
  end;
  perform set_config('t352.sqlstate_forzado', '', false);
  perform set_config('t352.id_forzado', '', false);
  return query select v_sqlstate, v_detail, v_msg;
end $$;

-- ═ M · fallo DEFINITIVO al INICIAR una regeneración automática (iniciar_generacion_tarifario REAL, forzado a fallar con
--       un SQLSTATE no transitorio) para un paquete identificado, SIN intento posterior: lo observado DENTRO de esa misma
--       operación ('antes=10,11') sigue vigente, así que marcar_fallo_inicio_automatico SÍ actúa ═══════════════════════
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo, tarifario_generacion, tarifario_generacion_publicada, tarifario_revision_fuente, tarifario_estado, tarifario_fallo_automatico)
  values (352107, 'Paquete 352 fallo al iniciar', 'porcion_terrestre', 3, 352101, 0.2, 'COP', true, 10, null, 11, 'pendiente', false)
  on conflict (id) do update set tarifario_generacion = 10, tarifario_generacion_publicada = null, tarifario_revision_fuente = 11, tarifario_estado = 'pendiente', tarifario_fallo_automatico = false, tarifario_error = null;
do $$
declare v_sqlstate text; v_detail text; v_msg text;
begin
  -- 22000 (data_exception): cualquier SQLSTATE que NO sea de los tres transitorios sirve para representar un fallo
  -- DEFINITIVO real del intento (p. ej. un error inesperado durante el UPDATE).
  select f.v_sqlstate, f.v_detail, f.v_msg into v_sqlstate, v_detail, v_msg from t352.falla_inicio(352107, '22000') f;
  perform t352.afirma('M0 el fallo forzado conserva su SQLSTATE (22000, NO transitorio)', v_sqlstate = '22000', v_sqlstate);
  perform t352.afirma('M0b el DETAIL trae "antes=10,11" (observado DENTRO de iniciar_generacion_tarifario, antes del UPDATE)', v_detail = 'antes=10,11', coalesce(v_detail, '<null>'));
  perform t352.afirma('M0c tarifario_estado NO cambió (el UPDATE forzado-fallido se revirtió solo; sigue pendiente)', (select tarifario_estado from public.armado_paquetes where id = 352107) = 'pendiente');

  perform public.marcar_fallo_inicio_automatico(352107, 'no se pudo iniciar la generación', 10, 11);
  perform t352.afirma('M1 queda tarifario_estado=fallido', (select tarifario_estado from public.armado_paquetes where id = 352107) = 'fallido');
  perform t352.afirma('M2 sube tarifario_fallo_automatico', (select tarifario_fallo_automatico from public.armado_paquetes where id = 352107) = true);
  perform t352.afirma('M3 guarda el motivo', (select tarifario_error from public.armado_paquetes where id = 352107) = 'no se pudo iniciar la generación');
  perform t352.afirma('M4 el aviso persistente lo lista', exists (select 1 from public.armado_paquetes where id = 352107 and activo and tarifario_fallo_automatico = true));
end $$;

-- M-clobber: NUNCA pisa una publicación exitosa más reciente — "antes" (19,19, lo vigente ANTES de llegar a 20/'listo') ya
-- quedó desactualizado cuando llega la marca tardía.
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo, tarifario_generacion, tarifario_generacion_publicada, tarifario_revision_fuente, tarifario_estado, tarifario_fallo_automatico, tarifario_error)
  values (352108, 'Paquete 352 ya resuelto', 'porcion_terrestre', 3, 352101, 0.2, 'COP', true, 20, 20, 20, 'listo', false, null)
  on conflict (id) do update set tarifario_generacion = 20, tarifario_generacion_publicada = 20, tarifario_revision_fuente = 20, tarifario_estado = 'listo', tarifario_fallo_automatico = false, tarifario_error = null;
do $$ begin
  perform public.marcar_fallo_inicio_automatico(352108, 'marca tardía de un intento ya superado', 19, 19);
  perform t352.afirma('M5 tarifario_estado SIGUE listo (no se pisa una publicación más reciente)', (select tarifario_estado from public.armado_paquetes where id = 352108) = 'listo');
  perform t352.afirma('M6 tarifario_fallo_automatico SIGUE false', (select tarifario_fallo_automatico from public.armado_paquetes where id = 352108) = false);
  perform t352.afirma('M7 tarifario_error no cambia (sigue null)', (select tarifario_error from public.armado_paquetes where id = 352108) is null);
  perform t352.afirma('M8 este paquete NO entra al aviso', not exists (select 1 from public.armado_paquetes where id = 352108 and activo and tarifario_fallo_automatico = true));
end $$;

-- M-ACL (mismo candado de rol que marcar_generacion_fallida).
do $$
declare v_res text;
begin
  v_res := t352.q('select public.marcar_fallo_inicio_automatico(352107, ''intento anon'', 10, 11)::text', null, 'anon');
  perform t352.afirma('M9 anon no ejecuta marcar_fallo_inicio_automatico', v_res like 'ERR%', coalesce(v_res, '<null>'));
  v_res := t352.q('select public.marcar_fallo_inicio_automatico(352107, ''intento venta'', 10, 11)::text', 'vent');
  perform t352.afirma('M10 el rol venta no ejecuta marcar_fallo_inicio_automatico', v_res like 'ERR%', coalesce(v_res, '<null>'));
end $$;

-- M-ACL usó t352.q() (anon/venta), que al salir limpia los claims de sesión — hace falta volver a fijar el de 'oper'
-- ANTES de la llamada DIRECTA de M-sin-observación (si no, fallaría por rol, no por el candado que se quiere probar).
select set_config('request.jwt.claim.sub', t352.u('oper')::text, false);

-- M-sin-observación: sin generación/revisión observadas (NULL), la función RECHAZA la llamada — nunca marca a ciegas.
do $$
declare v_mensaje text;
begin
  begin
    perform public.marcar_fallo_inicio_automatico(352107, 'sin observación', null, null);
    v_mensaje := null;
  exception when others then
    v_mensaje := sqlerrm;
  end;
  perform t352.afirma('M11 sin p_generacion_observada/p_revision_observada, la función RECHAZA la llamada con SU PROPIO mensaje',
    v_mensaje like '%p_generacion_observada%', coalesce(v_mensaje, '<no lanzó nada>'));
end $$;

-- ═ N · fallo tardío al INICIAR mientras OTRA generación (más reciente) YA ESTÁ EN CURSO ('recalculando') ═════════════════
-- El "fallo antiguo" (forzado, real) observa 30/30 DENTRO de su propia operación. ANTES de que esa marca se procese, otro
-- intento REAL (disparado por otro cambio, o el mismo request repetido por el cliente tras un timeout ambiguo cuyo UPDATE
-- sí comprometió en el servidor) SÍ logra iniciar una generación nueva (31, 'recalculando'). La marca tardía del primer
-- intento, con 30/30, debe ser un no-op total — nunca debe tocar el intento que sigue en curso, ni su futuro resultado.
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo, tarifario_generacion, tarifario_generacion_publicada, tarifario_revision_fuente, tarifario_estado, tarifario_fallo_automatico)
  values (352109, 'Paquete 352 carrera con generación en curso', 'porcion_terrestre', 3, 352101, 0.2, 'COP', true, 30, null, 30, 'pendiente', false)
  on conflict (id) do update set tarifario_generacion = 30, tarifario_generacion_publicada = null, tarifario_revision_fuente = 30, tarifario_estado = 'pendiente', tarifario_fallo_automatico = false, tarifario_error = null;
do $$
declare v_sqlstate text; v_detail text; v_msg text;
begin
  -- "fallo antiguo": antes=30,30 observado DENTRO del intento forzado a fallar (deadlock — cualquiera de los tres sirve
  -- para la fixture, la clasificación transitorio/definitivo es asunto de TypeScript, no de este candado SQL).
  select f.v_sqlstate, f.v_detail, f.v_msg into v_sqlstate, v_detail, v_msg from t352.falla_inicio(352109, '40P01') f;
  perform t352.afirma('N0 antes=30,30 observado en el fallo antiguo', v_detail = 'antes=30,30', coalesce(v_detail, '<null>'));
end $$;
do $$ begin perform public.iniciar_generacion_tarifario(352109); end $$;   -- la generación "más reciente", REAL: ahora 31, 'recalculando'
do $$ begin
  perform t352.afirma('N1 fixture: la generación en curso ya avanzó a recalculando', (select tarifario_estado from public.armado_paquetes where id = 352109) = 'recalculando');
  -- "llegada del fallo antiguo": con antes=30,30 (ya desactualizado: la vigente es 31).
  perform public.marcar_fallo_inicio_automatico(352109, 'fallo tardío de un intento ya superado por otro en curso', 30, 30);
  perform t352.afirma('N2 tarifario_estado SIGUE recalculando (la marca tardía no lo pisa)', (select tarifario_estado from public.armado_paquetes where id = 352109) = 'recalculando');
  perform t352.afirma('N3 tarifario_fallo_automatico SIGUE false (nadie lo subió todavía)', (select tarifario_fallo_automatico from public.armado_paquetes where id = 352109) = false);
  perform t352.afirma('N4 tarifario_error no cambia (sigue null)', (select tarifario_error from public.armado_paquetes where id = 352109) is null);
  perform t352.afirma('N5 este paquete NO entra al aviso', not exists (select 1 from public.armado_paquetes where id = 352109 and activo and tarifario_fallo_automatico = true));
end $$;
-- Y la generación en curso, cuando de verdad termine (aquí: falla ella misma), sigue intacta — el candado no le dejó nada pisado encima.
do $$ begin
  perform public.marcar_generacion_fallida(352109, 31, 30, 'esta sí es la generación vigente, y falla', true);
  perform t352.afirma('N6 la generación REALMENTE vigente (31) sí puede marcarse fallida y SÍ sube la bandera', (select tarifario_estado from public.armado_paquetes where id = 352109) = 'fallido'
    and (select tarifario_fallo_automatico from public.armado_paquetes where id = 352109) = true);
end $$;

-- ═ O · clasificación desde el error REAL de iniciar_generacion_tarifario: timeout (57014), bloqueo temporal (55P03) y
--       deadlock (40P01) se preservan tal cual (SQLSTATE intacto + "antes" observado) — es lo que TypeScript lee para
--       clasificarlos como TRANSITORIOS y NUNCA llamar marcar_fallo_inicio_automatico (ver esTimeoutPostgres/
--       debeMarcarFalloInicioAutomatico en pruebas/regeneracionAutomaticaFallidaWiring.test.ts). Un fallo REALMENTE
--       definitivo del intento VIGENTE, en cambio, sí debe poder encender el aviso cuando TypeScript decide llamarlo. ═══
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo, tarifario_generacion, tarifario_generacion_publicada, tarifario_revision_fuente, tarifario_estado, tarifario_fallo_automatico)
  values (352110, 'Paquete 352 clasificacion inicio', 'porcion_terrestre', 3, 352101, 0.2, 'COP', true, 40, null, 41, 'pendiente', false)
  on conflict (id) do update set tarifario_generacion = 40, tarifario_generacion_publicada = null, tarifario_revision_fuente = 41, tarifario_estado = 'pendiente', tarifario_fallo_automatico = false, tarifario_error = null;
do $$
declare v_sqlstate text; v_detail text; v_msg text;
begin
  select f.v_sqlstate, f.v_detail, f.v_msg into v_sqlstate, v_detail, v_msg from t352.falla_inicio(352110, '57014') f;
  perform t352.afirma('O1 timeout: SQLSTATE 57014 preservado', v_sqlstate = '57014', v_sqlstate);
  perform t352.afirma('O1b timeout: "antes=40,41" observado', v_detail = 'antes=40,41', coalesce(v_detail, '<null>'));
  perform t352.afirma('O1c timeout: tarifario_estado no cambió (sigue pendiente)', (select tarifario_estado from public.armado_paquetes where id = 352110) = 'pendiente');

  select f.v_sqlstate, f.v_detail, f.v_msg into v_sqlstate, v_detail, v_msg from t352.falla_inicio(352110, '55P03') f;
  perform t352.afirma('O2 bloqueo temporal: SQLSTATE 55P03 preservado', v_sqlstate = '55P03', v_sqlstate);
  perform t352.afirma('O2b bloqueo temporal: "antes=40,41" observado', v_detail = 'antes=40,41', coalesce(v_detail, '<null>'));

  select f.v_sqlstate, f.v_detail, f.v_msg into v_sqlstate, v_detail, v_msg from t352.falla_inicio(352110, '40P01') f;
  perform t352.afirma('O3 deadlock: SQLSTATE 40P01 preservado', v_sqlstate = '40P01', v_sqlstate);
  perform t352.afirma('O3b deadlock: "antes=40,41" observado', v_detail = 'antes=40,41', coalesce(v_detail, '<null>'));

  perform t352.afirma('O4 ninguno de los tres forzados tocó tarifario_fallo_automatico (nadie llamó marcar_fallo_inicio_automatico — esa decisión es de TypeScript, no de este candado SQL)',
    (select tarifario_fallo_automatico from public.armado_paquetes where id = 352110) = false);
end $$;
do $$ begin
  -- Un fallo REALMENTE definitivo del intento VIGENTE (nada más cambió desde la fixture: 40/41) SÍ enciende el aviso.
  perform public.marcar_fallo_inicio_automatico(352110, 'fallo definitivo real del intento vigente', 40, 41);
  perform t352.afirma('O5 fallo DEFINITIVO del intento vigente SÍ enciende el aviso', (select tarifario_estado from public.armado_paquetes where id = 352110) = 'fallido'
    and (select tarifario_fallo_automatico from public.armado_paquetes where id = 352110) = true);
end $$;

-- ═ P · secuencia REQUERIDA: fallo antiguo → publicación NUEVA exitosa → nuevo cambio de FUENTE → llegada del fallo
--       antiguo ⇒ el aviso debe seguir APAGADO. A diferencia de N (una generación más reciente EN CURSO), aquí lo que
--       pisa la observación vieja es un cambio de fuente COMPLETAMENTE AJENO (otra edición de tarifa_hotel, sin relación
--       con el intento viejo) que deja el paquete de nuevo en 'pendiente' — ni 'recalculando' ni 'listo' — el caso exacto
--       que un candado basado solo en tarifario_estado no alcanzaría a distinguir. ══════════════════════════════════════
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, activo) values (352111, 352101, 'Hotel 352 P', 352101, 'COP', true) on conflict (id) do nothing;
insert into public.hotel_temporadas (id, hotel_id, nombre, fecha_inicio, fecha_fin, tipo, prioridad, orden) values (352111, 352111, 'GENERAL', '2026-01-01', '2027-12-31', 'tarifa', 1, 1)
  on conflict (id) do update set fecha_inicio = excluded.fecha_inicio, fecha_fin = excluded.fecha_fin;
insert into public.tarifa_hotel (id, hotel_id, tipo_habitacion, alimentacion, temporada, neto_doble) values (352111, 352111, 'EstandarP', 'PAM', 'GENERAL', 200000)
  on conflict (id) do update set neto_doble = excluded.neto_doble;
insert into public.armado_paquetes (id, nombre, tipo, noches, destino_id, pct_mk, moneda, activo, tarifario_generacion, tarifario_generacion_publicada, tarifario_revision_fuente, tarifario_estado, tarifario_fallo_automatico, tarifario_error)
  values (352111, 'Paquete 352 secuencia P', 'bloqueo', 3, 352101, 0.2, 'COP', true, 50, null, 50, 'pendiente', false, null)
  on conflict (id) do update set tarifario_generacion = 50, tarifario_generacion_publicada = null, tarifario_revision_fuente = 50, tarifario_estado = 'pendiente', tarifario_fallo_automatico = false, tarifario_error = null;
insert into public.armado_hoteles (paquete_id, hotel_id, categorias, regimenes) values (352111, 352111, array['EstandarP'], array['PAM'])
  on conflict (paquete_id, hotel_id) do update set categorias = excluded.categorias, regimenes = excluded.regimenes;
delete from public.tarifario_resultado where paquete_id = 352111;
delete from public.tarifario_fila_oculta where paquete_id = 352111;
-- El INSERT de armado_hoteles arriba ya disparó su propia invalidación síncrona (sube tarifario_revision_fuente) — se
-- fija la línea base a mano, DESPUÉS de montar todo el fixture, para que "antes=50,50" sea un valor conocido y no un
-- efecto colateral de armar la fixture.
update public.armado_paquetes set tarifario_generacion = 50, tarifario_generacion_publicada = null, tarifario_revision_fuente = 50, tarifario_estado = 'pendiente', tarifario_fallo_automatico = false, tarifario_error = null where id = 352111;

-- P1: "fallo antiguo" — antes=50,50 observado DENTRO del intento forzado a fallar.
do $$
declare v_sqlstate text; v_detail text; v_msg text;
begin
  select f.v_sqlstate, f.v_detail, f.v_msg into v_sqlstate, v_detail, v_msg from t352.falla_inicio(352111, '40P01') f;
  perform t352.afirma('P1 antes=50,50 observado en el fallo antiguo', v_detail = 'antes=50,50', coalesce(v_detail, '<null>'));
end $$;

-- P2: "publicación NUEVA exitosa" — un intento REAL (sin forzar nada) sí logra iniciar y publicar: generación avanza, 'listo'.
do $$
declare v_gen bigint; v_rev bigint;
begin
  select generacion, revision_capturada into v_gen, v_rev from public.iniciar_generacion_tarifario(352111);
  perform public.publicar_tarifario_resultado(352111, v_gen, v_rev, 'COP', jsonb_build_array(
    jsonb_build_object('paquete_id', 352111, 'paquete_nombre', 'Paquete 352 secuencia P', 'modulo', 'bloqueo', 'hotel_id', 352111, 'hotel_nombre', 'Hotel 352 P',
      'destino_id', 352101, 'categoria', 'EstandarP', 'regimen', 'PAM', 'acomodacion', 'doble', 'noches', 3, 'fecha_ida', '2027-02-10', 'fecha_regreso', '2027-02-13',
      'tipo_tarifa', 'persona', 'base_comisionable', 250000, 'impuesto', 0, 'precio_pvp', 250000, 'moneda', 'COP',
      'temporada_ganadora', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false,
      'procedencia_temporadas', jsonb_build_array(jsonb_build_object('temporada_id', 352111, 'temporada', 'GENERAL', 'es_promocion', false, 'precio_final_autoritativo', false)))
  ));
  perform t352.afirma('P2 publicación nueva: tarifario_estado queda listo', (select tarifario_estado from public.armado_paquetes where id = 352111) = 'listo');
  perform t352.afirma('P2b publicación nueva: la generación avanzó más allá de la observada por el fallo antiguo (50)', (select tarifario_generacion from public.armado_paquetes where id = 352111) > 50);
end $$;

-- P3: "nuevo cambio de FUENTE" — edición de tarifa_hotel totalmente AJENA al fallo antiguo; invalidación SÍNCRONA
-- (181/260, igual mecanismo que la sección B): revision_fuente sube y tarifario_estado vuelve a 'pendiente'.
update public.tarifa_hotel set neto_doble = 222222 where id = 352111;
do $$ begin
  perform t352.afirma('P3 el cambio de fuente deja tarifario_estado en pendiente (invalidación síncrona, ajena al fallo antiguo)', (select tarifario_estado from public.armado_paquetes where id = 352111) = 'pendiente');
  perform t352.afirma('P3b tarifario_fallo_automatico SIGUE false (el cambio de fuente no enciende nada por sí mismo)', (select tarifario_fallo_automatico from public.armado_paquetes where id = 352111) = false);
end $$;

-- P4: "llegada del fallo antiguo" — marca tardía con antes=50,50, YA desactualizado por DOS eventos (una publicación
-- exitosa y un cambio de fuente ajeno). El aviso debe seguir apagado.
do $$ begin
  perform public.marcar_fallo_inicio_automatico(352111, 'fallo tardío de un intento muy superado', 50, 50);
  perform t352.afirma('P5 tarifario_estado SIGUE pendiente (la marca tardía NO lo convierte en fallido)', (select tarifario_estado from public.armado_paquetes where id = 352111) = 'pendiente');
  perform t352.afirma('P6 el aviso SIGUE apagado (tarifario_fallo_automatico sigue false)', (select tarifario_fallo_automatico from public.armado_paquetes where id = 352111) = false);
  perform t352.afirma('P7 tarifario_error no cambia (sigue null — ningún vestigio del fallo antiguo)', (select tarifario_error from public.armado_paquetes where id = 352111) is null);
  perform t352.afirma('P8 este paquete NO entra al aviso', not exists (select 1 from public.armado_paquetes where id = 352111 and activo and tarifario_fallo_automatico = true));
end $$;

-- ═ Q · paquete INEXISTENTE: sin "antes" que observar (la SELECT previa tampoco encuentra nada), iniciar_generacion_
--       tarifario relanza la excepción ORIGINAL con RAISE desnudo — P0001, el mensaje de siempre, SIN "antes=" en el
--       detail — y esa ausencia de observación deja sin ningún camino posible para encender el aviso. ═══════════════
do $$
declare v_sqlstate text; v_detail text; v_msg text; v_mensaje_marca text;
begin
  begin
    perform public.iniciar_generacion_tarifario(352999);   -- 352999 nunca existió en esta batería
    perform t352.afirma('Q1 debía lanzar (paquete inexistente)', false);
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate, v_detail = pg_exception_detail, v_msg = message_text;
  end;
  perform t352.afirma('Q2 SQLSTATE P0001 (el de siempre, raise exception sin errcode propio)', v_sqlstate = 'P0001', coalesce(v_sqlstate, '<null>'));
  perform t352.afirma('Q3 mensaje ORIGINAL de "no encontrado" (relanzado tal cual, no reconstruido)',
    v_msg = 'iniciar_generacion_tarifario: paquete 352999 no encontrado o sin permiso de escritura', coalesce(v_msg, '<null>'));
  -- PG_EXCEPTION_DETAIL devuelve '' (no NULL) cuando la excepción no trae detail propio — RAISE desnudo no agrega ninguno.
  perform t352.afirma('Q4 el DETAIL queda vacío — SIN "antes=" (no había nada que observar)', coalesce(v_detail, '') = '', coalesce(v_detail, '<null>'));

  -- Sin "antes", generarTarifario (TypeScript) nunca llega a llamar marcar_fallo_inicio_automatico — pero si de todos
  -- modos se intentara con los valores nulos que parseAntesIniciarGeneracion habría devuelto, la función los RECHAZA
  -- (mismo candado que M11): ningún camino posible enciende el aviso para un paquete que ni siquiera existe.
  begin
    perform public.marcar_fallo_inicio_automatico(352999, 'intento sin observación (paquete inexistente)', null, null);
    v_mensaje_marca := null;
  exception when others then
    v_mensaje_marca := sqlerrm;
  end;
  perform t352.afirma('Q5 marcar_fallo_inicio_automatico RECHAZA sin generación/revisión observadas (ningún camino enciende el aviso)',
    v_mensaje_marca like '%p_generacion_observada%', coalesce(v_mensaje_marca, '<no lanzó nada>'));
  perform t352.afirma('Q6 no existe fila 352999 en armado_paquetes (nada que marcar, nada en el aviso)',
    not exists (select 1 from public.armado_paquetes where id = 352999));
end $$;

drop trigger t352_forzar_error on public.armado_paquetes;
drop function t352.forzar_error_sqlstate();
drop function t352.falla_inicio(bigint, text);

-- ═ Z · conclusión ═════════════════════════════════════════════════════════════════════════
do $$
declare n_total integer; n_fallos integer; n_a integer; n_b integer; n_c integer; n_d integer; n_e integer; n_f integer; n_g integer; n_h integer; n_i integer; n_j integer; n_k integer; n_l integer; n_m integer; n_n integer; n_o integer; n_p integer; n_q integer;
begin
  select count(*), count(*) filter (where not ok),
         count(*) filter (where nombre like 'A%'), count(*) filter (where nombre like 'B%'), count(*) filter (where nombre like 'C%'),
         count(*) filter (where nombre like 'D%'), count(*) filter (where nombre like 'E%'), count(*) filter (where nombre like 'F%'),
         count(*) filter (where nombre like 'G%'), count(*) filter (where nombre like 'H%'), count(*) filter (where nombre like 'I%'),
         count(*) filter (where nombre like 'J%'), count(*) filter (where nombre like 'K%'), count(*) filter (where nombre like 'L%'),
         count(*) filter (where nombre like 'M%'), count(*) filter (where nombre like 'N%'),
         count(*) filter (where nombre like 'O%'), count(*) filter (where nombre like 'P%'), count(*) filter (where nombre like 'Q%')
    into n_total, n_fallos, n_a, n_b, n_c, n_d, n_e, n_f, n_g, n_h, n_i, n_j, n_k, n_l, n_m, n_n, n_o, n_p, n_q from t352.res;
  perform t352.afirma('Z conclusiva: cada bloque corrió sus comprobaciones (A-Q todos con al menos una)',
    least(n_a, n_b, n_c, n_d, n_e, n_f, n_g, n_h, n_i, n_j, n_k, n_l, n_m, n_n, n_o, n_p, n_q) >= 1,
    format('A=%s B=%s C=%s D=%s E=%s F=%s G=%s H=%s I=%s J=%s K=%s L=%s M=%s N=%s O=%s P=%s Q=%s', n_a, n_b, n_c, n_d, n_e, n_f, n_g, n_h, n_i, n_j, n_k, n_l, n_m, n_n, n_o, n_p, n_q));
  select count(*), count(*) filter (where not ok) into n_total, n_fallos from t352.res;
  if n_fallos > 0 then
    raise notice 'TEST 352 SQL: % FALLO(S) de %', n_fallos, n_total;
    raise exception 'TEST 352 SQL en rojo';
  end if;
  raise notice 'TEST 352 SQL: TODO OK (% comprobaciones)', n_total;
end $$;

rollback;
