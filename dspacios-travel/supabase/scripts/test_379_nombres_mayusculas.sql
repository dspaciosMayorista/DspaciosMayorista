-- 379 · PRUEBA FUNCIONAL (solo base DESECHABLE; datos 100 % sintéticos). Define `_t379.escenario(...)`: crea una cotización MANUAL
-- (titular y asesor/aliado en la forma en que la guarda la app: mixto/minúsculas), la congela con un pago previo, la CONVIERTE con la cadena real
-- (convertir_cotizacion_a_contrato → … → p75_priv.convertir_cotizacion_base) y devuelve, como jsonb, lo que quedó PERSISTIDO.
-- No afirma nada por sí sola: la corrida (ciclo379_docker.mjs) compara el resultado ANTES de la 356, DESPUÉS, tras el rollback y tras re-aplicar.
create schema if not exists _t379;
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-000000000001','adm@t') on conflict (id) do nothing;
insert into public.usuarios (id, email, nombre, rol, activo, tenant) values ('aaaaaaaa-0000-0000-0000-000000000001','adm@t','ADM','superadmin',true,'mayorista')
  on conflict (id) do update set rol = excluded.rol, activo = excluded.activo, tenant = excluded.tenant;

create or replace function _t379.escenario(p_clave text, p_nombres text, p_apellidos text, p_tipo_asesor text, p_agencia text, p_freelance text)
returns jsonb language plpgsql as $$
declare
  v_cot bigint; v_num text; v_replay text;
  v_aereo numeric := 700000; v_hotel numeric := 700000;
begin
  insert into public.cotizaciones (tenant, estado, tipo, cliente, cliente_documento, destino, fecha_salida, fecha_regreso, pax, precio_venta, moneda, asesor, payload, detalle)
  values ('mayorista', 'abierta', 'manual', btrim(p_nombres || ' ' || p_apellidos), 'CC 1010', 'CARTAGENA', '2027-10-01', '2027-10-04', 2, 2000000, 'COP', 'Asesor d''Ávila',
    jsonb_build_object('cliente', jsonb_build_object('nombres', p_nombres, 'apellidos', p_apellidos, 'tipoDoc', 'CC', 'numeroDoc', '1010' || p_clave, 'nacimiento', '1990-01-01', 'telefono', '3001234567'),
      'tipoAsesor', p_tipo_asesor, 'agenciaNombre', p_agencia, 'freelanceNombre', p_freelance, 'ninos', 0, 'tarifaNino', 0, 'recobro', case when p_tipo_asesor = 'interno' then 0 else 100000 end, 'recobroAliado', case when p_tipo_asesor = 'interno' then 0 else 50000 end, 'observaciones', 't356-' || p_clave),
    '{}'::jsonb)
  returning id into v_cot;
  insert into public.cotizacion_servicios (cotizacion_id, orden, tipo_servicio, plataforma, nombre_servicio, proveedor, costo_neto) values (v_cot, 0, 'aereo', 'Avianca', 'VUELO BOG-CTG', null, v_aereo);
  insert into public.cotizacion_servicios (cotizacion_id, orden, tipo_servicio, plataforma, nombre_servicio, proveedor, costo_neto) values (v_cot, 1, 'hotel', null, 'Hotel Test', 'Proveedor Sintético d''Ávila', v_hotel);
  perform public.registrar_pago_previo(v_cot, 1000000, 'COP', 1, 'Transferencia', 'REF-' || p_clave, '2027-09-01', 'aaaaaaaa-0000-0000-0000-000000000001', 'key-' || p_clave,
    jsonb_build_array(
      jsonb_build_object('orden', 0, 'tipo_componente', 'aereo_empaquetado', 'referencia_externa', 'Vuelo', 'valor_componente', v_aereo, 'condicion_pago_tipo', 'sin_condicion', 'monto_exigido', 0, 'restriccion_comercial', 'normal'),
      jsonb_build_object('orden', 1, 'tipo_componente', 'hotel', 'referencia_externa', 'Hotel Test', 'valor_componente', v_hotel, 'condicion_pago_tipo', 'anticipo_saldo', 'condicion_pago_pct_aplicable', 0.5, 'condicion_pago_dias_saldo', 30, 'monto_exigido', 1000000, 'restriccion_comercial', 'normal')),
    1000000, 50.0);
  v_num := public.convertir_cotizacion_a_contrato(v_cot, 'aaaaaaaa-0000-0000-0000-000000000001');
  v_replay := public.convertir_cotizacion_a_contrato(v_cot, 'aaaaaaaa-0000-0000-0000-000000000001');
  return jsonb_build_object(
    'numero', v_num, 'replay_mismo_numero', v_replay = v_num,
    'ventas_cliente', (select cliente from public.ventas where numero_contrato = v_num),
    'abonos_cliente', (select coalesce(jsonb_agg(cliente order by id), '[]') from public.abonos where numero_contrato = v_num),
    'pasajeros', (select coalesce(jsonb_agg(nombre order by id), '[]') from public.contrato_pasajeros where numero_contrato = v_num),
    'aliados_b2b', (select coalesce(jsonb_agg(aliado order by id), '[]') from public.aliados_b2b where numero_contrato = v_num),
    'cotizacion_cliente', (select cliente from public.cotizaciones where id = v_cot),
    'cotizacion_payload', (select payload->'cliente'->>'nombres' || '|' || (payload->'cliente'->>'apellidos') from public.cotizaciones where id = v_cot),
    'ventas_asesor', (select asesor from public.ventas where numero_contrato = v_num),
    'cxp_proveedor', (select coalesce(jsonb_agg(proveedor order by id), '[]') from public.cuentas_por_pagar where numero_contrato = v_num),
    'ventas_firma', (select asesor_firma_nombre from public.ventas where numero_contrato = v_num),
    'ventas_agencia', (select agencia_nombre from public.ventas where numero_contrato = v_num),
    'ventas_freelance', (select freelance_nombre from public.ventas where numero_contrato = v_num),
    'ventas_documento', (select cliente_documento from public.ventas where numero_contrato = v_num),
    'ventas_telefono', (select cliente_telefono from public.ventas where numero_contrato = v_num));
end $$;

-- Fichas del catálogo de aliados (267: el recobro B2B exige acreditar un beneficiario identificable).
insert into public.aliados (nombre, tipo, activo) select 'Viajes d''Ávila S.A.S.', 'agencia', true where not exists (select 1 from public.aliados where nombre = 'Viajes d''Ávila S.A.S.');
insert into public.aliados (nombre, tipo, activo) select 'José Núñez-Peña', 'freelance', true where not exists (select 1 from public.aliados where nombre = 'José Núñez-Peña');
