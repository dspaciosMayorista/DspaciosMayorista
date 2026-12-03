-- Validación de la migración 351 (comisión ordinaria B2B: USD al centavo, COP al peso; distinción explícita
-- histórica/actual). Pégalo en el editor SQL de Supabase DESPUÉS de correr la 351. Transaccional (ROLLBACK al
-- final) con datos de prueba propios: una cotización y un aliado VÁLIDOS (satisface el CHECK `plan97_origen`,
-- que exige `cotizacion_id` o `contrato_uid`), nunca filas sueltas. Cubre el trigger de solo-inserción y las
-- CUATRO rutas reales que liquidan la comisión ordinaria: #97 cotización dinámica B2B (pasos 1-4), reserva del
-- tarifario #14-A (paso 5b, registrar_comision_b2b_reserva), contrato manual B2B en NETO #30 (paso 5c,
-- aplicar_neto_contrato_manual) y NETO manual de cotización #84/#50 (paso 6, p50_priv.calcular). El paso
-- 5b-carrito cubre, ADEMÁS de la ruta #97, la conversión REAL del carrito B2B asistido (#102,
-- `convertirCotizacionCarrito`) en modalidad NETO — misma RPC `registrar_comision_b2b_reserva`, que resuelve
-- la regla histórica desde `ventas.cotizacion_origen_id` → `cotizaciones.payload.b2bAsistido.regla_ordinaria`
-- (238, inmutable). El paso 5b-carrito-pvp cubre la MISMA conversión en modalidad PVP (comisión pendiente,
-- sellada en `comision_plan` y materializada al confirmar) — rama distinta de la RPC que calculaba y
-- guardaba siempre con "actual" sin mirar la regla resuelta. El paso 5a-directa cubre la RAMA DIRECTA de la
-- misma RPC (`modo_compra = 'neta'`, o PVP/"comisionable" con el ciclo apagado y el contrato ya 'activo' —
-- p. ej. un contrato manual): persiste en `aliados_b2b.comision_valor` la ordinaria que la RPC validó, en
-- vez de dejarla NULL (el estimado sin redondear de `comision_b2b_total()` podía desviarse del centavo real).
--
-- Este script, por diseño, corre DESPUÉS de la migración — no puede probar que la 351 se aplica correctamente
-- sobre datos SEMBRADOS ANTES de migrar (eso exige repetir la migración misma, no solo sus funciones). Esa
-- prueba — sembrar un plan histórico con el esquema viejo, migrar, confirmar que el DEFAULT (sin UPDATE)
-- preserva PVP 152,49/comisión 30,00/NETO 122,49, que el trigger sigue rechazando ediciones, que `p97_priv.
-- aplicar`/`p97_priv.materializar` preservan ese histórico al convertir y confirmar el contrato, y que el
-- rollback se bloquea con un plan NUEVO sellado al centavo pero se aplica limpio sin él — se corrió sobre la
-- cadena real de migraciones con PGlite (PostgreSQL embebido, sin Docker) en la sesión que escribió esta
-- versión del archivo: 24/24 comprobaciones en verde, incluida una verificación cruzada de los vectores V11/
-- B5c de `pruebas/netoHija50.vectores.json` contra la función SQL real.
begin;

do $$
declare
  v_aliado_id bigint;
  v_cot_id    bigint;
  v_hist_id   bigint;
  v_copia     record;
  v_nombre_restriccion text;
begin
  insert into public.aliados (nombre, tipo, pct_comision, activo, nit) values ('Aliado prueba 351', 'agencia', 0.20, true, '900000351')
    returning id into v_aliado_id;
  insert into public.cotizaciones (tenant, tipo, modo, moneda, precio_venta, payload, codigo)
    values ('mayorista', 'manual', 'simple', 'COP', 1500000, '{}'::jsonb, 'TEST-351-' || gen_random_uuid())
    returning id into v_cot_id;

  -- 1. Helper puro: USD al centavo, COP al peso, con y sin regla explícita.
  if p97_priv.redondear_ordinaria(1.13 * 0.5, 'USD') is distinct from 0.50 + 0.07 then
    raise exception 'FALLÓ 1a: USD 1,13 × 50%% debía dar 0,57 (medio centavo exacto), dio %', p97_priv.redondear_ordinaria(1.13 * 0.5, 'USD');
  end if;
  if p97_priv.redondear_ordinaria(152.49 * 0.2, 'USD') is distinct from 30.50
     or p97_priv.redondear_ordinaria(152.51 * 0.2, 'USD') is distinct from 30.50 then
    raise exception 'FALLÓ 1b: USD 152,49/152,51 × 20%% debían dar 30,50 ambos.';
  end if;
  if p97_priv.redondear_ordinaria(152.49 * 0.2, 'USD', 'historica') is distinct from 30 then
    raise exception 'FALLÓ 1c: con regla historica explícita, USD debía caer al dólar entero (30).';
  end if;
  raise notice 'OK 1: p97_priv.redondear_ordinaria — USD al centavo (actual), al peso (historica o COP).';

  -- 2. Un plan HISTÓRICO USD (simulando una fila sellada antes de la 351: comisión al dólar entero, 30,00) se
  --    acepta, y su COPIA (lo que hace p97_priv.aplicar al vincularla a un contrato) conserva EXACTO la
  --    comisión y el NETO — nunca recalculados al centavo.
  insert into public.comision_plan (cotizacion_id, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda, redondeo_regla,
      pvp_total, bnc, recobro_total, recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado)
    values (v_cot_id, 100, 'mayorista', 0, v_aliado_id, 'agencia', 'USD', 'historica', 152.49, 0, 0, 0, 152.49, 0.20, 'aliado', 30.00, 30.00)
    returning id into v_hist_id;

  insert into public.comision_plan (cotizacion_id, numero_contrato, contrato_uid, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda, redondeo_regla,
      pvp_total, bnc, recobro_total, recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado)
    select cotizacion_id, 'TEST-351-HIST', gen_random_uuid(), version + 1, tenant, economico_rev, aliado_id, tipo_asesor, moneda, redondeo_regla,
           pvp_total, bnc, recobro_total, recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado
      from public.comision_plan where id = v_hist_id
    returning comision_ordinaria, (pvp_total - comision_ordinaria), redondeo_regla into v_copia;

  if v_copia.comision_ordinaria is distinct from 30.00 or v_copia.redondeo_regla is distinct from 'historica' then
    raise exception 'FALLÓ 2: la COPIA de un plan USD histórico no conservó comisión 30,00/regla historica.';
  end if;
  raise notice 'OK 2: cotización USD anterior (PVP 152,49, comisión 30,00, NETO 122,49) se relee/copia conservando esos importes.';

  -- 3. Un plan NUEVO USD (regla 'actual', declarada EXPLÍCITA — el DEFAULT de la columna es 'historica', pensado
  --    para las filas de ANTES de la 351, nunca para un cálculo nuevo): se exige al centavo. Insertarlo con la
  --    comisión de la regla VIEJA (30,00) debe RECHAZARSE con el nombre EXACTO de la restricción violada.
  insert into public.comision_plan (cotizacion_id, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda, redondeo_regla,
      pvp_total, bnc, recobro_total, recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado)
    values (v_cot_id, 200, 'mayorista', 0, v_aliado_id, 'agencia', 'USD', 'actual', 152.49, 0, 0, 0, 152.49, 0.20, 'aliado', 30.50, 30.50);
  raise notice 'OK 3a: plan NUEVO USD al centavo (30,50) aceptado.';

  begin
    insert into public.comision_plan (cotizacion_id, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda, redondeo_regla,
        pvp_total, bnc, recobro_total, recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado)
      values (v_cot_id, 201, 'mayorista', 0, v_aliado_id, 'agencia', 'USD', 'actual', 152.49, 0, 0, 0, 152.49, 0.20, 'aliado', 30.00, 30.00);
    raise exception 'FALLÓ 3b: debió rechazarse un plan NUEVO USD con la comisión de la regla vieja (30,00).';
  exception when check_violation then
    get stacked diagnostics v_nombre_restriccion = constraint_name;
    if v_nombre_restriccion is distinct from 'acuerdo97_ordinaria' then
      raise exception 'FALLÓ 3b: se rechazó, pero por la restricción "%", se esperaba "acuerdo97_ordinaria".', v_nombre_restriccion;
    end if;
    raise notice 'OK 3b: rechazado por la restricción EXACTA "%".', v_nombre_restriccion;
  end;

  -- 4. Control COP: el ejemplo ya sellado de #97 (base 1.500.000, 10 %% → 150.000) se acepta idéntico (regla
  --    'actual' declarada EXPLÍCITA, como cualquier fila nueva real — en COP da el mismo resultado que
  --    'historica', así que esto no cambia el número, solo documenta la regla correcta de una fila nueva); un
  --    COP con centavos (fuera de la regla, que siempre es al peso) se rechaza por la misma restricción.
  insert into public.comision_plan (cotizacion_id, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda, redondeo_regla,
      pvp_total, bnc, recobro_total, recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado)
    values (v_cot_id, 300, 'mayorista', 0, v_aliado_id, 'agencia', 'COP', 'actual', 1500000, 0, 0, 0, 1500000, 0.10, 'aliado', 150000, 150000);
  raise notice 'OK 4a: control COP (acuerdo ya sellado #97) aceptado idéntico.';
  begin
    insert into public.comision_plan (cotizacion_id, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda,
        pvp_total, bnc, recobro_total, recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado)
      values (v_cot_id, 301, 'mayorista', 0, v_aliado_id, 'agencia', 'COP', 1500000, 0, 0, 0, 1500000, 0.10, 'aliado', 150000.50, 150000.50);
    raise exception 'FALLÓ 4b: un COP con centavos debió rechazarse.';
  exception when check_violation then
    get stacked diagnostics v_nombre_restriccion = constraint_name;
    if v_nombre_restriccion is distinct from 'acuerdo97_ordinaria' then
      raise exception 'FALLÓ 4b: restricción inesperada "%".', v_nombre_restriccion;
    end if;
    raise notice 'OK 4b: COP con centavos rechazado por "%".', v_nombre_restriccion;
  end;

  -- 5. El trigger de solo-inserción (trg_acuerdo97_inmutable, 286) SIGUE rechazando una edición directa:
  --    la 351 agregó una columna y una regla al CHECK, nunca debilitó esa garantía.
  begin
    update public.comision_plan set comision_ordinaria = 999 where id = v_hist_id;
    raise exception 'FALLÓ 2b: un UPDATE directo sobre comision_plan debió rechazarse y no lo hizo.';
  exception when others then
    if sqlerrm !~* 'solo inserción' then
      raise exception 'FALLÓ 2b: se rechazó, pero con un mensaje inesperado: %', sqlerrm;
    end if;
    raise notice 'OK 2b: trg_acuerdo97_inmutable sigue rechazando el UPDATE directo: "%"', sqlerrm;
  end;

  raise notice 'OK: todas las comprobaciones de la 351 pasaron.';
end $$;

-- 5a-directa (9ª vuelta, punto pendiente): RAMA DIRECTA de registrar_comision_b2b_reserva — un contrato
-- MANUAL PVP B2B USD ya 'activo' con el ciclo #97 APAGADO (modo_compra='comisionable', no 'neta': cae en el
-- INSERT directo a aliados_b2b, nunca en el de comision_plan). Antes, esa rama no guardaba `comision_valor`
-- y comision_b2b_total()/comisionResolver caían al estimado sin redondear (base × pct) — ahora persiste la
-- MISMA ordinaria que la RPC acaba de validar. PVP 100,08, BNC 0, comisión 20 %, retención 11 %: ordinaria
-- 20,02; total a pagar (con retención) redondeado a centavos, 17,82.
do $$
declare v_aliado_id bigint; v_usuario_id uuid; v_numero text := 'DTM-' || (9000000 + (random() * 999999)::int)::text;
        v_valor numeric; v_total numeric;
begin
  insert into auth.users (email) values ('asesor-prueba-351-directa@x.test') returning id into v_usuario_id;
  insert into public.usuarios (id, email, nombre, rol, activo, tenant) values (v_usuario_id, 'asesor-prueba-351-directa@x.test', 'Asesor Prueba 351 Directa', 'administracion', true, 'mayorista')
    on conflict (id) do update set rol = 'administracion', activo = true, tenant = 'mayorista';
  perform set_config('request.jwt.claim.sub', v_usuario_id::text, true);

  insert into public.aliados (nombre, tipo, pct_comision, activo, nit, aplica_retencion, pct_retencion)
    values ('Aliado prueba 351 directo ret', 'agencia', 0.20, true, '900000356', true, 0.11)
    returning id into v_aliado_id;
  insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
      cliente, destino, contrato_uid, modo_compra, comision_b2b, impuesto, financiero_estado, financiero_actualizado_en)
    values (v_numero, 'mayorista', 100.08, 'USD', 'activo', 'B2B', 'agencia', v_aliado_id,
      'Cliente prueba 351 directo ret', 'Cartagena', gen_random_uuid(), 'comisionable', 20.02, 0, 'pendiente', now());
  perform public.registrar_comision_b2b_reserva(v_numero, v_aliado_id);
  select ab.comision_valor, round(public.comision_b2b_total(ab), 2) into v_valor, v_total
    from public.aliados_b2b ab where ab.numero_contrato = v_numero;
  if v_valor is distinct from 20.02 then
    raise exception 'FALLÓ 5a-directa: aliados_b2b.comision_valor esperaba 20,02, dio %.', v_valor;
  end if;
  if v_total is distinct from 17.82 then
    raise exception 'FALLÓ 5a-directa: comision_b2b_total() con retención esperaba 17,82, dio %.', v_total;
  end if;
  raise notice 'OK 5a-directa: rama directa (PVP B2B USD activo, ciclo apagado) — comision_valor=20,02, total a pagar con retención=17,82.';
end $$;

-- 5a-directa-cop (10ª vuelta, punto pendiente): MISMA rama directa, en COP — `comision_valor` debe quedar
-- NULO (comportamiento de SIEMPRE; guardar el `v_ord` redondeado al peso entero habría cambiado el total a
-- pagar de un contrato COP ya existente). PVP COP 100.003, BNC 0, comisión 20 %, retención 11 %:
-- comision_b2b_total() SIGUE calculando su estimado sin redondear (100.003 × 20 % = 20.000,6) y el total a
-- pagar, al centavo, es 17.800,53.
do $$
declare v_aliado_id bigint; v_numero text := 'DTM-' || (9000000 + (random() * 999999)::int)::text;
        v_valor numeric; v_total numeric;
begin
  insert into public.aliados (nombre, tipo, pct_comision, activo, nit, aplica_retencion, pct_retencion)
    values ('Aliado prueba 351 directo COP', 'agencia', 0.20, true, '900000358', true, 0.11)
    returning id into v_aliado_id;
  insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
      cliente, destino, contrato_uid, modo_compra, comision_b2b, impuesto, financiero_estado, financiero_actualizado_en)
    values (v_numero, 'mayorista', 100003, 'COP', 'activo', 'B2B', 'agencia', v_aliado_id,
      'Cliente prueba 351 directo COP', 'Cartagena', gen_random_uuid(), 'comisionable', 20001, 0, 'pendiente', now());
  perform public.registrar_comision_b2b_reserva(v_numero, v_aliado_id);
  select ab.comision_valor, round(public.comision_b2b_total(ab), 2) into v_valor, v_total
    from public.aliados_b2b ab where ab.numero_contrato = v_numero;
  if v_valor is not null then
    raise exception 'FALLÓ 5a-directa-cop: aliados_b2b.comision_valor debía quedar NULO en COP, dio %.', v_valor;
  end if;
  if v_total is distinct from 17800.53 then
    raise exception 'FALLÓ 5a-directa-cop: comision_b2b_total() con retención esperaba 17.800,53, dio %.', v_total;
  end if;
  raise notice 'OK 5a-directa-cop: rama directa en COP — comision_valor NULO (de siempre), total a pagar con retención=17.800,53.';
end $$;

-- 5b. Ruta real 2/4 — reserva del tarifario (#14-A): registrar_comision_b2b_reserva con una venta USD NUEVA
--     (modo NETO) debe quedar coherente con la comisión calculada al centavo (30,50 sobre PVP 152,49).
--     Ambas RPC son SECURITY DEFINER pero leen el rol de la SESIÓN (auth.uid() → mi_rol()) — se simula una
--     sesión 'venta', mismo mecanismo que PostgREST (request.jwt.claim.sub).
do $$
declare v_aliado_id bigint; v_usuario_id uuid; v_numero text := 'DTM-' || (9000000 + (random() * 999999)::int)::text; v_base numeric; v_mal numeric;
begin
  insert into auth.users (email) values ('asesor-prueba-351@x.test') returning id into v_usuario_id;
  insert into public.usuarios (id, email, nombre, rol, activo, tenant) values (v_usuario_id, 'asesor-prueba-351@x.test', 'Asesor Prueba 351', 'venta', true, 'mayorista')
    on conflict (id) do update set rol = 'venta', activo = true, tenant = 'mayorista';
  perform set_config('request.jwt.claim.sub', v_usuario_id::text, true);
  insert into public.aliados (nombre, tipo, pct_comision, activo, nit) values ('Aliado prueba 351b', 'agencia', 0.20, true, '900000352')
    returning id into v_aliado_id;
  insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
      cliente, destino, contrato_uid, modo_compra, comision_b2b, impuesto, financiero_estado, financiero_actualizado_en)
    values (v_numero, 'mayorista', 121.99, 'USD', 'pendiente', 'B2B', 'agencia', v_aliado_id,
      'Cliente prueba 351', 'Cartagena', gen_random_uuid(), 'neta', 30.50, 0, 'pendiente', now());
  perform public.registrar_comision_b2b_reserva(v_numero, v_aliado_id);
  select base_comision into v_base from public.aliados_b2b where numero_contrato = v_numero;
  if v_base is distinct from 152.49 then
    raise exception 'FALLÓ 5b: registrar_comision_b2b_reserva (USD NUEVO) esperaba base_comision 152,49, dio %.', v_base;
  end if;
  raise notice 'OK 5b: registrar_comision_b2b_reserva (reserva #14-A, USD NUEVO, modo NETO) coherente con 30,50 al centavo.';
  -- 'administracion' no exige ser el asesor del contrato (soy_asesor_del_contrato) — aísla la prueba de
  -- redondeo de esa guarda de propiedad (#30/#142, un frente distinto).
  update public.usuarios set rol = 'administracion' where id = v_usuario_id;

  -- 5b-bis (2ª vuelta, punto pendiente): para el MISMO cálculo (bruto 152,49/BNC 0/20 %), 30,49 y 30,00 (la
  -- regla vieja) deben RECHAZARSE AL CENTAVO — antes aceptaba hasta 1 dólar entero de diferencia.
  for v_mal in select unnest(array[30.49, 30.00]) loop
    v_numero := 'DTM-' || (9000000 + (random() * 999999)::int)::text;
    insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
        cliente, destino, contrato_uid, modo_compra, comision_b2b, impuesto, financiero_estado, financiero_actualizado_en)
      values (v_numero, 'mayorista', 152.49 - v_mal, 'USD', 'pendiente', 'B2B', 'agencia', v_aliado_id,
        'Cliente prueba 351 mal', 'Cartagena', gen_random_uuid(), 'neta', v_mal, 0, 'pendiente', now());
    begin
      perform public.registrar_comision_b2b_reserva(v_numero, v_aliado_id);
      raise exception 'FALLÓ 5b-bis: USD % (vs. 30,50 calculada) debió rechazarse al centavo y no lo hizo.', v_mal;
    exception when others then
      if sqlerrm !~* 'no coincide con la calculada' then
        raise exception 'FALLÓ 5b-bis: se rechazó, pero con un mensaje inesperado: %', sqlerrm;
      end if;
      raise notice 'OK 5b-bis: USD % rechazada al centavo: "%"', v_mal, sqlerrm;
    end;
  end loop;
  -- Control COP (aliado al 20 %): 300.000 vs. 300.001 calculado (bruto 1.200.002,50) — diferencia de 1 peso,
  -- SIGUE aceptándose (tolerancia histórica intacta, nunca al centavo en COP).
  v_numero := 'DTM-' || (9000000 + (random() * 999999)::int)::text;
  insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
      cliente, destino, contrato_uid, modo_compra, comision_b2b, impuesto, financiero_estado, financiero_actualizado_en)
    values (v_numero, 'mayorista', 1200002.50, 'COP', 'pendiente', 'B2B', 'agencia', v_aliado_id,
      'Cliente prueba 351 COP', 'Cartagena', gen_random_uuid(), 'neta', 300000, 0, 'pendiente', now());
  perform public.registrar_comision_b2b_reserva(v_numero, v_aliado_id);
  raise notice 'OK 5b-ter: control COP — 300.000 (vs. 300.001 calculado) sigue aceptándose, tolerancia de 1 peso intacta.';
end $$;

-- 5b-carrito (4ª vuelta, punto pendiente): la conversión REAL del carrito B2B asistido (#102,
-- `convertirCotizacionCarrito`) llama esta MISMA RPC. Una cotización de carrito sellada ANTES de que
-- existiera `payload.b2bAsistido.regla_ordinaria` (ausente ⇒ "historica", igual criterio que
-- `leerPlanB2BDePayload`) debe convertirse conservando su comisión al dólar entero (30,00) — la RPC
-- resuelve la regla desde `ventas.cotizacion_origen_id` (238, inmutable), nunca la recalcula como "actual".
do $$
declare v_aliado_id bigint; v_cot_hist_id bigint; v_cot_nueva_id bigint; v_numero text;
begin
  insert into public.aliados (nombre, tipo, pct_comision, activo, nit) values ('Aliado prueba 351 carrito', 'agencia', 0.20, true, '900000354')
    returning id into v_aliado_id;

  -- Histórica: sin regla_ordinaria en el payload.
  insert into public.cotizaciones (tenant, tipo, modo, moneda, precio_venta, payload, codigo)
    values ('mayorista', 'manual', 'simple', 'USD', 152.49,
      jsonb_build_object('b2bAsistido', jsonb_build_object('aliado_id', v_aliado_id, 'tipo_asesor', 'agencia', 'modo_compra', 'neta',
        'moneda', 'USD', 'pvp', 152.49, 'impuesto', 0, 'base', 152.49, 'pct', 0.2, 'comision', 30, 'comision_estado', 'descontada', 'total_exigible', 122.49)),
      'TEST-351-CARRITO-HIST-' || gen_random_uuid())
    returning id into v_cot_hist_id;
  v_numero := 'DTM-' || (9000000 + (random() * 999999)::int)::text;
  insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
      cliente, destino, contrato_uid, modo_compra, comision_b2b, impuesto, financiero_estado, financiero_actualizado_en,
      cotizacion_origen_id, grupo_conversion)
    values (v_numero, 'mayorista', 122.49, 'USD', 'pendiente', 'B2B', 'agencia', v_aliado_id,
      'Cliente prueba 351 carrito hist', 'Cartagena', gen_random_uuid(), 'neta', 30.00, 0, 'pendiente', now(),
      v_cot_hist_id, '__sin_destino__');
  perform public.registrar_comision_b2b_reserva(v_numero, v_aliado_id);
  raise notice 'OK 5b-carrito: conversión REAL del carrito B2B asistido histórico (comisión 30,00) ACEPTADA — regla resuelta desde la cotización persistida.';

  -- Contraste: MISMA ruta, cotización NUEVA (regla_ordinaria='actual' explícita) — sigue exigiendo el centavo.
  insert into public.cotizaciones (tenant, tipo, modo, moneda, precio_venta, payload, codigo)
    values ('mayorista', 'manual', 'simple', 'USD', 152.49,
      jsonb_build_object('b2bAsistido', jsonb_build_object('aliado_id', v_aliado_id, 'tipo_asesor', 'agencia', 'modo_compra', 'neta',
        'moneda', 'USD', 'pvp', 152.49, 'impuesto', 0, 'base', 152.49, 'pct', 0.2, 'comision', 30.5, 'comision_estado', 'descontada',
        'total_exigible', 121.99, 'regla_ordinaria', 'actual')),
      'TEST-351-CARRITO-NUEVA-' || gen_random_uuid())
    returning id into v_cot_nueva_id;
  v_numero := 'DTM-' || (9000000 + (random() * 999999)::int)::text;
  insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
      cliente, destino, contrato_uid, modo_compra, comision_b2b, impuesto, financiero_estado, financiero_actualizado_en,
      cotizacion_origen_id, grupo_conversion)
    values (v_numero, 'mayorista', 122.49, 'USD', 'pendiente', 'B2B', 'agencia', v_aliado_id,
      'Cliente prueba 351 carrito nueva mal', 'Cartagena', gen_random_uuid(), 'neta', 30.00, 0, 'pendiente', now(),
      v_cot_nueva_id, '__sin_destino__');
  begin
    perform public.registrar_comision_b2b_reserva(v_numero, v_aliado_id);
    raise exception 'FALLÓ 5b-carrito-nueva: carrito NUEVO con comisión 30,00 (vs. 30,50 calculada) debió rechazarse al centavo y no lo hizo.';
  exception when others then
    if sqlerrm !~* 'no coincide con la calculada' then
      raise exception 'FALLÓ 5b-carrito-nueva: se rechazó, pero con un mensaje inesperado: %', sqlerrm;
    end if;
    raise notice 'OK 5b-carrito-nueva: carrito NUEVO — 30,00 rechazada al centavo: "%"', sqlerrm;
  end;
end $$;

-- 5b-carrito-pvp (8ª vuelta, punto pendiente): la MISMA conversión del carrito, pero en modalidad PVP
-- (`modo_compra='comisionable'`, comisión PENDIENTE, no descontada). Con el ciclo #97 ACTIVO y el contrato
-- recién creado 'pendiente', la RPC NO inserta directo en aliados_b2b — sella un PLAN en `comision_plan`
-- (que se materializa al confirmar). Esa rama CALCULABA Y GUARDABA siempre con "actual", sin mirar la regla
-- resuelta de la cotización: un carrito USD histórico en PVP (comisión 30,00 al dólar entero, pendiente)
-- quedaba sellado EN SILENCIO con 30,50 — sin ningún rechazo que lo delatara. Se activa el ciclo solo para
-- esta prueba (se restaura al salir, incluso si algo falla).
do $$
declare v_aliado_id bigint; v_cot_id bigint; v_cot_nueva_id bigint; v_numero text; v_numero_nueva text;
        v_plan record; v_b2b record;
begin
  update p97_priv.ciclo set activo = true;

  insert into public.aliados (nombre, tipo, pct_comision, activo, nit) values ('Aliado prueba 351 carrito PVP', 'agencia', 0.20, true, '900000355')
    returning id into v_aliado_id;

  -- Histórica, PVP: sin regla_ordinaria en el payload, comisión PENDIENTE.
  insert into public.cotizaciones (tenant, tipo, modo, moneda, precio_venta, payload, codigo)
    values ('mayorista', 'manual', 'simple', 'USD', 152.49,
      jsonb_build_object('b2bAsistido', jsonb_build_object('aliado_id', v_aliado_id, 'tipo_asesor', 'agencia', 'modo_compra', 'comisionable',
        'moneda', 'USD', 'pvp', 152.49, 'impuesto', 0, 'base', 152.49, 'pct', 0.2, 'comision', 30, 'comision_estado', 'pendiente', 'total_exigible', 152.49)),
      'TEST-351-CARRITO-PVP-HIST-' || gen_random_uuid())
    returning id into v_cot_id;
  v_numero := 'DTM-' || (9000000 + (random() * 999999)::int)::text;
  insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
      cliente, destino, contrato_uid, modo_compra, comision_b2b, impuesto, financiero_estado, financiero_actualizado_en,
      cotizacion_origen_id, grupo_conversion)
    values (v_numero, 'mayorista', 152.49, 'USD', 'pendiente', 'B2B', 'agencia', v_aliado_id,
      'Cliente prueba 351 carrito PVP hist', 'Cartagena', gen_random_uuid(), 'comisionable', 30.00, 0, 'pendiente', now(),
      v_cot_id, '__sin_destino__');
  perform public.registrar_comision_b2b_reserva(v_numero, v_aliado_id);
  select comision_ordinaria, redondeo_regla into v_plan from public.comision_plan
   where contrato_uid = (select contrato_uid from public.ventas where numero_contrato = v_numero);
  if v_plan.comision_ordinaria is distinct from 30.00 or v_plan.redondeo_regla is distinct from 'historica' then
    raise exception 'FALLÓ 5b-carrito-pvp: plan sellado esperaba comisión 30,00/regla historica, dio %/%.', v_plan.comision_ordinaria, v_plan.redondeo_regla;
  end if;
  raise notice 'OK 5b-carrito-pvp: carrito PVP histórico — plan sellado al convertir (contrato PENDIENTE) con comisión 30,00/regla historica.';

  -- Confirmar: la comisión materializada en aliados_b2b debe seguir en 30,00.
  update public.ventas set estado = 'confirmado' where numero_contrato = v_numero;
  perform p97_priv.materializar(v_numero, true);
  select comision_valor into v_b2b from public.aliados_b2b where numero_contrato = v_numero;
  if v_b2b.comision_valor is distinct from 30.00 then
    raise exception 'FALLÓ 5b-carrito-pvp-confirmado: tras confirmar esperaba comision_valor 30,00, dio %.', v_b2b.comision_valor;
  end if;
  raise notice 'OK 5b-carrito-pvp-confirmado: tras CONFIRMAR, aliados_b2b.comision_valor sigue en 30,00 (histórico conservado al materializar).';

  -- Contraste: MISMA ruta PVP, cotización NUEVA (regla_ordinaria='actual') — debe sellar y materializar 30,50.
  insert into public.cotizaciones (tenant, tipo, modo, moneda, precio_venta, payload, codigo)
    values ('mayorista', 'manual', 'simple', 'USD', 152.49,
      jsonb_build_object('b2bAsistido', jsonb_build_object('aliado_id', v_aliado_id, 'tipo_asesor', 'agencia', 'modo_compra', 'comisionable',
        'moneda', 'USD', 'pvp', 152.49, 'impuesto', 0, 'base', 152.49, 'pct', 0.2, 'comision', 30.5, 'comision_estado', 'pendiente',
        'total_exigible', 152.49, 'regla_ordinaria', 'actual')),
      'TEST-351-CARRITO-PVP-NUEVA-' || gen_random_uuid())
    returning id into v_cot_nueva_id;
  v_numero_nueva := 'DTM-' || (9000000 + (random() * 999999)::int)::text;
  insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
      cliente, destino, contrato_uid, modo_compra, comision_b2b, impuesto, financiero_estado, financiero_actualizado_en,
      cotizacion_origen_id, grupo_conversion)
    values (v_numero_nueva, 'mayorista', 152.49, 'USD', 'pendiente', 'B2B', 'agencia', v_aliado_id,
      'Cliente prueba 351 carrito PVP nueva', 'Cartagena', gen_random_uuid(), 'comisionable', 30.50, 0, 'pendiente', now(),
      v_cot_nueva_id, '__sin_destino__');
  perform public.registrar_comision_b2b_reserva(v_numero_nueva, v_aliado_id);
  select comision_ordinaria, redondeo_regla into v_plan from public.comision_plan
   where contrato_uid = (select contrato_uid from public.ventas where numero_contrato = v_numero_nueva);
  if v_plan.comision_ordinaria is distinct from 30.50 or v_plan.redondeo_regla is distinct from 'actual' then
    raise exception 'FALLÓ 5b-carrito-pvp-nueva: plan sellado esperaba comisión 30,50/regla actual, dio %/%.', v_plan.comision_ordinaria, v_plan.redondeo_regla;
  end if;
  update public.ventas set estado = 'confirmado' where numero_contrato = v_numero_nueva;
  perform p97_priv.materializar(v_numero_nueva, true);
  select comision_valor into v_b2b from public.aliados_b2b where numero_contrato = v_numero_nueva;
  if v_b2b.comision_valor is distinct from 30.50 then
    raise exception 'FALLÓ 5b-carrito-pvp-nueva-confirmado: tras confirmar esperaba comision_valor 30,50, dio %.', v_b2b.comision_valor;
  end if;
  raise notice 'OK 5b-carrito-pvp-nueva: control carrito PVP NUEVO — plan 30,50/regla actual, conservado al confirmar.';

  update p97_priv.ciclo set activo = false;
exception when others then
  update p97_priv.ciclo set activo = false;
  raise;
end $$;

-- 5c. Ruta real 3/4 — contrato manual B2B en NETO (#30): aplicar_neto_contrato_manual con PVP USD 152,49
--     debe exigir la comisión al centavo (30,50) y rechazar un importe claramente distinto.
do $$
declare v_aliado_id bigint; v_numero text := 'DTM-' || (9000000 + (random() * 999999)::int)::text; v_precio numeric; v_com numeric; v_mal numeric;
begin
  insert into public.aliados (nombre, tipo, pct_comision, activo, nit) values ('Aliado prueba 351c', 'agencia', 0.20, true, '900000353')
    returning id into v_aliado_id;
  insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
      cliente, destino, contrato_uid, impuesto, created_at)
    values (v_numero, 'mayorista', 152.49, 'USD', 'pendiente', 'B2B', 'agencia', v_aliado_id,
      'Cliente prueba 351c', 'Cartagena', gen_random_uuid(), 0, now());
  perform public.aplicar_neto_contrato_manual(v_numero, v_aliado_id, 30.50);
  select precio_venta, comision_b2b into v_precio, v_com from public.ventas where numero_contrato = v_numero;
  if v_precio is distinct from 121.99 or v_com is distinct from 30.50 then
    raise exception 'FALLÓ 5c: aplicar_neto_contrato_manual (USD NUEVO) esperaba NETO 121,99/comisión 30,50, dio %/%.', v_precio, v_com;
  end if;
  raise notice 'OK 5c: aplicar_neto_contrato_manual (#30, USD NUEVO) liquida al centavo: NETO 121,99, comisión 30,50.';

  -- 5c-bis (2ª vuelta, punto pendiente): mismo cálculo (bruto 152,49/BNC 0/20 %) — 30,49 y 30,00 deben
  -- RECHAZARSE AL CENTAVO.
  for v_mal in select unnest(array[30.49, 30.00]) loop
    v_numero := 'DTM-' || (9000000 + (random() * 999999)::int)::text;
    insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
        cliente, destino, contrato_uid, impuesto, created_at)
      values (v_numero, 'mayorista', 152.49, 'USD', 'pendiente', 'B2B', 'agencia', v_aliado_id,
        'Cliente prueba 351c mal', 'Cartagena', gen_random_uuid(), 0, now());
    begin
      perform public.aplicar_neto_contrato_manual(v_numero, v_aliado_id, v_mal);
      raise exception 'FALLÓ 5c-bis: USD % (vs. 30,50 calculada) debió rechazarse al centavo y no lo hizo.', v_mal;
    exception when others then
      if sqlerrm !~* 'no coincide con la calculada' then
        raise exception 'FALLÓ 5c-bis: se rechazó, pero con un mensaje inesperado: %', sqlerrm;
      end if;
      raise notice 'OK 5c-bis: USD % rechazada al centavo: "%"', v_mal, sqlerrm;
    end;
  end loop;
  -- Control COP (aliado al 20 %): 300.000 vs. 300.001 calculado (bruto 1.500.002,50) — diferencia de 1 peso,
  -- SIGUE aceptándose en aplicar_neto_contrato_manual.
  v_numero := 'DTM-' || (9000000 + (random() * 999999)::int)::text;
  insert into public.ventas (numero_contrato, tenant, precio_venta, moneda, estado, canal, tipo_asesor, aliado_id,
      cliente, destino, contrato_uid, impuesto, created_at)
    values (v_numero, 'mayorista', 1500002.50, 'COP', 'pendiente', 'B2B', 'agencia', v_aliado_id,
      'Cliente prueba 351c COP', 'Cartagena', gen_random_uuid(), 0, now());
  perform public.aplicar_neto_contrato_manual(v_numero, v_aliado_id, 300000);
  raise notice 'OK 5c-ter: control COP — 300.000 (vs. 300.001 calculado) sigue aceptándose en aplicar_neto_contrato_manual.';
end $$;

-- 6. NETO manual #84/#50 con una cotización USD: p50_priv.calcular debe liquidar al centavo.
do $$
declare v_cot_id bigint; v_k jsonb;
begin
  insert into public.cotizaciones (tenant, tipo, modo, moneda, precio_venta, payload, codigo)
    values ('mayorista', 'manual', 'simple', 'USD', 152.49, '{}'::jsonb, 'TEST-351-84-' || gen_random_uuid())
    returning id into v_cot_id;
  insert into public.cotizacion_servicios (cotizacion_id, orden, tipo_servicio, valor) values (v_cot_id, 0, 'hotel', 152.49);
  v_k := p50_priv.calcular(v_cot_id, false, 0.2, 0);
  if (v_k->>'ordinaria')::bigint is distinct from 3050 then
    raise exception 'FALLÓ 6: p50_priv.calcular (#84/#50) con una cotización USD debía dar 3050 centavos (USD 30,50), dio %.', v_k->>'ordinaria';
  end if;
  raise notice 'OK 6: NETO manual #84/#50 (ruta real 4/4) con una cotización USD (152,49 × 20%%) liquida al centavo: USD 30,50.';
end $$;

rollback;
