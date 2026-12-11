-- ───────────────────────────────────────────────────────────────────────────
-- 356 · Nombres de cliente/pasajero en MAYÚSCULAS al convertir cotización → contrato
--
-- ALCANCE: solo nombres de CLIENTE y PASAJERO (nunca asesor/firma/agencia/freelance,
-- en ningún sitio). La normalización en el resto de la app vive en TypeScript
-- (lib/texto/mayusculas.ts, aplicada en cada punto de alta/edición ANTES de llegar
-- a la base — ver esa parte del cambio, sin migración porque no toca ninguna RPC).
--
-- POR QUÉ ESTA SÍ NECESITA MIGRACIÓN: `p75_priv.convertir_cotizacion_base`
-- (migración 288; cadena real de llamada: `convertir_cotizacion_manual_controlada`
-- (286) → `convertir_cotizacion_a_contrato` (288) → esta función) copia el titular
-- YA GUARDADO de `cotizaciones.payload`/`cotizaciones.cliente` — posiblemente de una
-- cotización vieja, anterior a este cambio, que NUNCA se reescribe — directo a
-- `ventas.cliente`, `abonos.cliente` y `contrato_pasajeros.nombre` dentro de SQL puro,
-- sin pasar por ningún helper de TypeScript. El `upper()` va aquí, en el INSERT de la
-- copia NUEVA (el contrato que se está creando ahora); la fila histórica de
-- `cotizaciones` NUNCA se toca ni se re-escribe por esta migración.
--
-- DEPENDENCIA: esta migración reemplaza (CREATE OR REPLACE) la función EXACTA
-- creada por la migración 288. Si esa función no existe, o su cuerpo no coincide
-- byte a byte (md5 sobre el texto entre los delimitadores $function$, sin CR) con
-- la versión esperada, esta migración ABORTA limpio en vez de pisar una versión
-- distinta a ciegas — mismo patrón que la 345 ya usa contra 281/339.
--
-- VERIFICACIÓN REAL (hecha sobre PGlite, cadena real 1→352 completa, sin stub):
-- (a) `p75_priv.convertir_cotizacion_base(bigint, uuid)` existe tras la cadena real y
--     NINGUNA migración posterior a la 288 la toca (grep confirmado en todo
--     supabase/migrations/) — es seguro reemplazarla aquí. (b) El cuerpo embebido abajo
--     es BYTE A BYTE el cuerpo real que queda vigente tras aplicar 1→352, salvo los 3
--     `upper()` que esta migración agrega — comparado línea por línea contra la base
--     embebida real, no asumido. El md5 esperado del guard (abajo) es el REAL
--     (`edc9975010746e53e4af6a75ad9763dc`), no un valor de muestra.
--     (c) `select upper('ñ'), upper('á é í ó ú')` en PGlite (build en proceso, sin
--     locale del sistema operativo) SÍ devuelve `Ñ`/`Á É Í Ó Ú` — mayusculiza tildes/Ñ
--     correctamente. Esto NO prueba el locale de la base real de Supabase (puede diferir
--     del build de PGlite); `preflight_356` control #4 hace la MISMA prueba viva
--     (`upper('ñ')='Ñ' and upper('á é í ó ú')='Á É Í Ó Ú'`) contra la base real y es la
--     comprobación DECISIVA — leerla antes de aplicar, no solo el locale (control #3,
--     informativo).
--
-- Orden: preflight_356 → 356 → postcheck_356. Aditiva, sin tocar `cotizaciones`,
-- `abonos`/`ventas`/`contrato_pasajeros` ya existentes (solo futuras conversiones).
-- Rollback: supabase/scripts/rollback_356_mayusculas_titular_conversion.sql
-- (CREATE OR REPLACE de vuelta a la versión exacta de la 288).
-- ───────────────────────────────────────────────────────────────────────────

do $$
declare v_body text; v_md5 text;
begin
  if to_regprocedure('p75_priv.convertir_cotizacion_base(bigint, uuid)') is null then
    raise exception '356: no existe p75_priv.convertir_cotizacion_base(bigint,uuid) — depende de la migración 288, que debe correr antes.';
  end if;
  select replace(p.prosrc, chr(13), '') into v_body
    from pg_proc p where p.oid = to_regprocedure('p75_priv.convertir_cotizacion_base(bigint, uuid)');
  v_md5 := md5(v_body);
  if v_md5 is distinct from 'edc9975010746e53e4af6a75ad9763dc' then
    raise exception '356: p75_priv.convertir_cotizacion_base no es la versión exacta de la migración 288 (md5 esperado edc9975010746e53e4af6a75ad9763dc; actual %). No se reemplaza una versión distinta sin revisar a mano.', v_md5;
  end if;
end $$;

begin;

CREATE OR REPLACE FUNCTION p75_priv.convertir_cotizacion_base(p_cotizacion_id bigint, p_usuario_id uuid)
 RETURNS text
 LANGUAGE plpgsql
AS $function$
declare
  -- actor
  v_rol            text;
  v_actor_tenant   text;
  v_actor_email    text;
  -- cotización (re-lectura bajo lock)
  v_tenant         text;
  v_estado         text;
  v_tipo           text;
  v_congelada      timestamptz;
  v_moneda_cong    text;
  v_trm_cong       numeric;
  v_precio_cong    numeric;
  v_exigido_cop    numeric;
  v_cliente        text;
  v_cliente_doc    text;
  v_destino        text;
  v_fsalida        date;
  v_fregreso       date;
  v_pax            int;
  v_precio         numeric;
  v_moneda         text;
  v_asesor         text;
  v_payload        jsonb;
  v_detalle        jsonb;
  -- idempotencia
  v_existente      text;
  -- derivados
  v_tipo_asesor    text;
  v_agencia_nombre text;
  v_freelance_nombre text;
  v_observ         text;
  v_nombre_cliente text;
  v_t_doc          text;
  v_t_numero       text;
  v_t_nacimiento   text;
  v_nNinos         int;
  v_valorNino      numeric;
  v_totalNinos     numeric;
  v_recN           numeric;
  v_recEmp         numeric;
  v_recAli         numeric;
  v_esB2B          boolean;
  v_plan_nombre    text;
  v_tours          text;
  v_asist_med      boolean;
  v_costo_aereo    numeric;
  v_costo_hotel    numeric;
  v_costo_recept   numeric;
  v_costo_asist    numeric;
  v_costo_otro     numeric;
  v_hotel_venta    text;
  -- mín / número / item
  v_pagado         numeric;
  v_numero         text;
  v_pax_ad         int;
  v_adultSubtotal  numeric;
  v_tarifaAd       numeric;
  v_item_desc      text;
  v_dest_u         text;
  v_aliado_nombre  text;
  -- bucles
  r_pago           record;
  r_serv           record;
  -- CxP / asiento
  v_cxp_id         bigint;
  v_tipo_prov      text;
  v_proveedor      text;
  v_etiqueta       text;
  v_servicio       text;
  v_ret_aplica     boolean;
  v_ret_pct        numeric;
  v_hoy            date;
  v_codigos        text[];
  v_cuenta_cost    bigint;
  v_cuenta_prov    bigint;
  v_num_asiento    bigint;
  -- pago→abono
  v_abono_id       bigint;
  v_anticipo_sin   bigint;
  v_anticipo_con   bigint;
begin
  -- 1) Autorización (rol interno + activo) y datos del actor.
  v_rol := public._autorizado_pago_previo(p_usuario_id);
  select tenant, email into v_actor_tenant, v_actor_email
  from public.usuarios where id = p_usuario_id;

  -- 2) Lock de la cotización + RE-lectura (serializa pagos/conversiones).
  select tenant, estado, tipo, condicion_pago_congelada_en, moneda_congelada,
         trm_autoritativa, precio_total_congelado, monto_exigido_total_cop,
         cliente, cliente_documento, destino, fecha_salida, fecha_regreso,
         pax, precio_venta, moneda, asesor, payload, detalle
    into v_tenant, v_estado, v_tipo, v_congelada, v_moneda_cong,
         v_trm_cong, v_precio_cong, v_exigido_cop,
         v_cliente, v_cliente_doc, v_destino, v_fsalida, v_fregreso,
         v_pax, v_precio, v_moneda, v_asesor, v_payload, v_detalle
  from public.cotizaciones where id = p_cotizacion_id for update;
  if v_tenant is null then
    raise exception 'La cotización % no existe.', p_cotizacion_id;
  end if;
  v_payload := coalesce(v_payload, '{}'::jsonb);
  v_detalle := coalesce(v_detalle, '{}'::jsonb);

  -- 2bis) Tenant AUTORITATIVO, ANTES de la idempotencia y de escribir.
  -- superadmin = excepción global documentada (puede_ver_tenant lo incluye).
  if v_rol <> 'superadmin' and v_actor_tenant is distinct from v_tenant then
    raise exception 'No tienes acceso a la agencia (tenant %) de esta cotización.', v_tenant;
  end if;

  -- 3) Idempotencia: si ya se convirtió a UN contrato, devolverlo (replay / ya
  --    convertida). Ocurre bajo el lock y tras el cheque de tenant, así que un
  --    replay desde tenant ajeno se rechaza antes de tocar la venta existente.
  select numero_contrato into v_existente
  from public.ventas where cotizacion_id = p_cotizacion_id;
  if v_existente is not null then
    return v_existente;
  end if;

  -- 4) Frontera reutilizable: solo manual (raise si no).
  perform public._tipo_cotizacion_convertible(v_tipo);

  -- 5) Estado admitido + congelado OBLIGATORIO (fail-closed). El mínimo de abajo
  --    se mide contra el monto exigido CONGELADO en COP.
  if v_estado <> 'abierta' then
    raise exception 'La cotización % no está abierta (estado: %) — no se puede convertir.', p_cotizacion_id, v_estado;
  end if;
  if v_congelada is null or v_moneda_cong is null or v_trm_cong is null
     or v_precio_cong is null or v_exigido_cop is null then
    raise exception 'La cotización % no está congelada (falta snapshot/moneda/TRM/precio o monto exigido). Registra el pago previo que congela la condición antes de convertir.', p_cotizacion_id;
  end if;

  -- 5bis) Titular OBLIGATORIO (va como pasajero del contrato).
  v_nombre_cliente := upper(btrim(coalesce(v_payload#>>'{cliente,nombres}','') || ' ' || coalesce(v_payload#>>'{cliente,apellidos}','')));  -- 356: mayúsculas (clientes/pasajeros)
  v_t_doc        := btrim(coalesce(v_payload#>>'{cliente,tipoDoc}',''));
  v_t_numero     := btrim(coalesce(v_payload#>>'{cliente,numeroDoc}',''));
  v_t_nacimiento := btrim(coalesce(v_payload#>>'{cliente,nacimiento}',''));
  if v_nombre_cliente = '' or v_t_doc = '' or v_t_numero = '' or v_t_nacimiento = '' then
    raise exception 'Completa los datos del titular antes de generar el contrato: nombre, tipo de documento, número de documento y fecha de nacimiento.';
  end if;

  -- 6) Mínimo: Σ monto_cop de pagos válidos ≥ exigido congelado (anulados NO).
  --    Bloqueamos las filas de pago CONTADAS para serializar con un anular
  --    concurrente (anular_pago_previo bloquea el pago, no la cotización).
  for r_pago in
    select id from public.cotizacion_pagos_previos
    where cotizacion_id = p_cotizacion_id and estado in ('activo','aplicado')
    order by id for update
  loop
    null; -- lock adquirido
  end loop;
  v_pagado := public._monto_cop_pagado(p_cotizacion_id);
  if v_pagado < v_exigido_cop then
    raise exception 'La cotización % no alcanza el mínimo exigido: pagado % COP < exigido % COP (los pagos anulados no cuentan).',
      p_cotizacion_id, v_pagado, v_exigido_cop;
  end if;

  -- 7) Número UNA sola vez (función real con nextval), tras la idempotencia.
  v_numero := public.siguiente_numero_contrato_para_tenant(v_tenant);

  -- Derivados equivalentes al builder manual.
  v_tipo_asesor      := coalesce(v_payload->>'tipoAsesor', 'interno');
  v_agencia_nombre   := v_payload->>'agenciaNombre';
  v_freelance_nombre := v_payload->>'freelanceNombre';
  v_observ           := nullif(v_payload->>'observaciones', '');
  v_pax              := coalesce(v_pax, 0);
  v_precio           := coalesce(v_precio, 0);
  v_moneda           := coalesce(v_moneda, 'COP');

  -- Niños y recobro (mismo cálculo que crear/editar; el recobro va oculto en la
  -- tarifa de adulto). totalNinos = cantidad × tarifa; recobro repartido B2B.
  v_nNinos     := greatest(floor(coalesce((v_payload->>'ninos')::numeric, 0)), 0)::int;
  v_valorNino  := greatest(coalesce((v_payload->>'tarifaNino')::numeric, 0), 0);
  v_totalNinos := v_nNinos * v_valorNino;
  v_recN       := greatest(coalesce((v_payload->>'recobro')::numeric, 0), 0);
  v_esB2B      := v_tipo_asesor <> 'interno';
  v_recAli     := case when v_esB2B then least(greatest(coalesce((v_payload->>'recobroAliado')::numeric, 0), 0), v_recN) else 0 end;
  v_recEmp     := v_recN - v_recAli;

  -- Cajas "Hoteles y Servicios" + costos netos por tipo (cotizacion_servicios).
  select coalesce(string_agg(btrim(coalesce(s.nombre_servicio,'')), ', ' order by s.orden), null)
    into v_plan_nombre
  from public.cotizacion_servicios s
  where s.cotizacion_id = p_cotizacion_id and s.tipo_servicio = 'hotel'
    and btrim(coalesce(s.nombre_servicio,'')) <> '';
  select coalesce(string_agg(btrim(coalesce(s.nombre_servicio,'')), ', ' order by s.orden), null)
    into v_tours
  from public.cotizacion_servicios s
  where s.cotizacion_id = p_cotizacion_id and s.tipo_servicio = 'traslado'
    and btrim(coalesce(s.nombre_servicio,'')) <> '';
  select exists(select 1 from public.cotizacion_servicios s
                where s.cotizacion_id = p_cotizacion_id and s.tipo_servicio = 'asistencia')
    into v_asist_med;
  select
      coalesce(sum(s.costo_neto) filter (where s.tipo_servicio='aereo'), 0),
      coalesce(sum(s.costo_neto) filter (where s.tipo_servicio='hotel'), 0),
      coalesce(sum(s.costo_neto) filter (where s.tipo_servicio='traslado'), 0),
      coalesce(sum(s.costo_neto) filter (where s.tipo_servicio='asistencia'), 0),
      coalesce(sum(s.costo_neto) filter (where s.tipo_servicio='otro'), 0)
    into v_costo_aereo, v_costo_hotel, v_costo_recept, v_costo_asist, v_costo_otro
  from public.cotizacion_servicios s where s.cotizacion_id = p_cotizacion_id;

  -- Hotel/Aerolínea del snapshot (igual que el builder: plan_nombre manda sobre
  -- detalle.venta.hotel; aerolinea solo desde detalle.venta).
  v_hotel_venta := coalesce(nullif(v_plan_nombre,''), nullif(v_detalle->'venta'->>'hotel',''));

  -- 8) Crear la VENTA (reproducción fiel del builder manual + cotizacion_id).
  insert into public.ventas (
    numero_contrato, tenant, cliente, cliente_documento, cliente_telefono, destino,
    tipo_paquete, fecha_salida, fecha_regreso, pax, precio_venta, moneda, asesor,
    canal, tipo_cliente, hotel, aerolinea, plan_nombre, tours_traslados,
    asistencia_medica, costo_aereo, costo_hotel, costo_receptivo, costo_asistencia,
    otros_costos, recobro_total, recobro_empresa, recobro_aliado, comision_b2b,
    comision_estado, estado, observaciones, cotizacion_id
  ) values (
    v_numero, v_tenant, coalesce(upper(v_cliente),''), nullif(v_cliente_doc,''),
    nullif(v_payload#>>'{cliente,telefono}',''), nullif(v_destino,''),
    'dinamico', v_fsalida, v_fregreso, nullif(v_pax,0), nullif(v_precio,0), v_moneda,
    nullif(v_asesor,''),
    case when v_tipo_asesor = 'interno' then 'B2C' else 'B2B' end,
    nullif(v_tipo_asesor,''), nullif(v_hotel_venta,''),
    nullif(v_detalle->'venta'->>'aerolinea',''), nullif(v_plan_nombre,''),
    nullif(v_tours,''), coalesce(v_asist_med,false),
    v_costo_aereo, v_costo_hotel, v_costo_recept, v_costo_asist, v_costo_otro,
    v_recN, v_recEmp, v_recAli,
    case when v_recAli > 0 then v_recAli else null end,
    case when v_recAli > 0 then 'pendiente' else null end,
    'pendiente', v_observ, p_cotizacion_id
  );

  -- 9) Ítem del paquete: adultos + niños. tarifa_adulto incluye el recobro (oculto).
  v_pax_ad        := greatest(v_pax, 1);
  v_adultSubtotal := v_precio - v_totalNinos;
  v_tarifaAd      := round(v_adultSubtotal / v_pax_ad);
  v_dest_u        := upper(btrim(coalesce(v_destino,'')));
  v_dest_u        := case when v_dest_u = '' then 'DESTINO' else v_dest_u end;
  v_item_desc     := 'PAQUETE TURÍSTICO A ' || v_dest_u || ' DEL '
                     || coalesce(to_char(v_fsalida,'DD/MM/YYYY'),'—') || ' AL '
                     || coalesce(to_char(v_fregreso,'DD/MM/YYYY'),'—');
  insert into public.contrato_items
    (numero_contrato, descripcion, adultos, ninos, tarifa_adulto, tarifa_nino, orden)
  values
    (v_numero, v_item_desc, v_pax_ad, v_nNinos, v_tarifaAd, v_valorNino, 0);

  -- Titular como pasajero del contrato.
  insert into public.contrato_pasajeros
    (numero_contrato, nombre, tipo_id, identificacion, fecha_nacimiento, es_infante, orden)
  values
    (v_numero, v_nombre_cliente, coalesce(nullif(v_t_doc,''),'CC'), nullif(v_t_numero,''),
     nullif(v_t_nacimiento,'')::date, false, 0);

  -- Comisión del aliado B2B por el recobro (entra al módulo de comisiones).
  if v_esB2B and v_recAli > 0 then
    v_aliado_nombre := coalesce(nullif(case when v_tipo_asesor='agencia' then v_agencia_nombre else v_freelance_nombre end,''),
                                nullif(coalesce(v_asesor,''),''), 'Aliado');
    insert into public.aliados_b2b
      (numero_contrato, tenant, aliado, tipo_aliado, precio_venta, base_comision,
       recobro_total, pct_recobro_aliado, estado)
    values
      (v_numero, v_tenant, v_aliado_nombre, v_tipo_asesor, v_precio, v_recAli,
       v_recN, case when v_recN > 0 then v_recAli / v_recN else 0 end, 'pendiente');
  end if;

  -- 10) Copiar condiciones congeladas → contrato_condiciones (snapshot por fila).
  insert into public.contrato_condiciones (
    numero_contrato, tipo_componente, referencia_externa, orden, valor_componente,
    condicion_pago_tipo, condicion_pago_pct_aplicable, condicion_pago_dias_saldo,
    condicion_pago_fecha_limite, monto_exigido, restriccion_comercial, moneda, trm
  )
  select v_numero, c.tipo_componente, c.referencia_externa, c.orden, c.valor_componente,
         c.condicion_pago_tipo, c.condicion_pago_pct_aplicable, c.condicion_pago_dias_saldo,
         c.condicion_pago_fecha_limite, c.monto_exigido, c.restriccion_comercial,
         v_moneda_cong, v_trm_cong
  from public.cotizacion_condiciones c
  where c.cotizacion_id = p_cotizacion_id;

  -- 11) Transferir pagos ACTIVOS → ABONOS + reclasificar 280510→280505 + marcar.
  v_anticipo_sin := public._puc_id(v_tenant, '280510');
  v_anticipo_con := public._puc_id(v_tenant, '280505');
  for r_pago in
    select * from public.cotizacion_pagos_previos
    where cotizacion_id = p_cotizacion_id and estado = 'activo'
    order by id for update
  loop
    insert into public.abonos
      (numero_contrato, cliente, fecha_abono, valor_abono, forma_pago, referencia,
       recibido_por, trm, monto_cop, tenant)
    values
      (v_numero, coalesce(upper(v_cliente),''), r_pago.fecha_pago, r_pago.monto_cop,
       r_pago.forma_pago, r_pago.referencia, v_actor_email, r_pago.trm,
       r_pago.monto_cop, v_tenant)
    returning id into v_abono_id;

    v_num_asiento := public._siguiente_numero_asiento(v_tenant);
    insert into public.asientos_contables (tenant, numero, fecha, descripcion, origen, referencia, usuario_email)
    values (v_tenant, v_num_asiento, public.fecha_negocio(),
      'Aplicación pago previo a contrato ' || v_numero,
      'pago_previo_aplicacion', 'pago_previo:' || r_pago.id || ':abono:' || v_abono_id, v_actor_email);
    insert into public.asiento_lineas (tenant, asiento_id, cuenta_id, tercero, descripcion, debe, haber)
    values
      (v_tenant, (select max(id) from public.asientos_contables where tenant=v_tenant and numero=v_num_asiento),
       v_anticipo_sin, v_numero, 'Anticipo sin identificar aplicado', coalesce(r_pago.monto_cop,0), 0),
      (v_tenant, (select max(id) from public.asientos_contables where tenant=v_tenant and numero=v_num_asiento),
       v_anticipo_con, v_numero, 'Anticipo de cliente del contrato', 0, coalesce(r_pago.monto_cop,0));

    update public.cotizacion_pagos_previos
    set estado = 'aplicado', abono_id = v_abono_id
    where id = r_pago.id;
  end loop;

  -- 12) CxP de proveedor + asientos Debe Costo / Haber Proveedores. Equivalencia
  --     de postearAsientoCxP. FALLO ATÓMICO (sin try/catch): cualquier cuenta
  --     ausente revierte toda la conversión. Proveedor = (proveedor o plataforma);
  --     retención por match de nombre en el catálogo (que NO lleva tenant).
  v_hoy := public.fecha_negocio();
  for r_serv in
    select * from public.cotizacion_servicios
    where cotizacion_id = p_cotizacion_id and (coalesce(costo_neto,0)) > 0
    order by orden
  loop
    v_tipo_prov := public._tipo_proveedor_cxp(r_serv.tipo_servicio);
    v_proveedor := coalesce(nullif(btrim(coalesce(r_serv.proveedor,'')), ''),
                            nullif(btrim(coalesce(r_serv.plataforma,'')), ''));
    v_etiqueta  := case coalesce(r_serv.tipo_servicio,'')
      when 'aereo' then 'Aéreo'
      when 'hotel' then 'Hotel'
      when 'traslado' then 'Traslado'
      when 'asistencia' then 'Asistencia médica'
      when 'otro' then 'Otro'
      else 'Servicio' end;
    v_servicio  := btrim(coalesce(v_etiqueta,'') || case when btrim(coalesce(r_serv.nombre_servicio,'')) <> '' then ' ' || btrim(r_serv.nombre_servicio) else '' end);

    -- Retención del catálogo por nombre (coincidencia exacta trim+lower).
    v_ret_aplica := false;
    v_ret_pct    := 0;
    if v_proveedor is not null then
      select coalesce(p.aplica_retencion,false), coalesce(p.pct_retencion,0)
        into v_ret_aplica, v_ret_pct
      from public.proveedores p
      where lower(btrim(p.nombre)) = lower(btrim(v_proveedor))
      order by p.id limit 1;
    end if;

    insert into public.cuentas_por_pagar
      (numero_contrato, tenant, proveedor, tipo_proveedor, servicio, valor_total,
       moneda, fecha_obligacion, fecha_vencimiento, aplica_retencion, pct_retencion,
       observaciones)
    values
      (v_numero, v_tenant, v_proveedor, v_tipo_prov, v_servicio,
       greatest(0, coalesce(r_serv.costo_neto,0)), v_moneda, v_hoy, v_fsalida,
       v_ret_aplica, v_ret_pct, 'Generado automáticamente desde cotización dinámica')
    returning id into v_cxp_id;

    -- Asiento de la CxP (reemplazar es no-op en una conversión fresca, se deja
    -- por fidelidad a postearAsientoCxP): Debe Costo / Haber Proveedores.
    v_codigos     := public._cuentas_cxp(v_tipo_prov);  -- [1]=Proveedores, [2]=Costo
    v_cuenta_prov := public._puc_id(v_tenant, v_codigos[1]);
    v_cuenta_cost := public._puc_id(v_tenant, v_codigos[2]);
    v_num_asiento := public._siguiente_numero_asiento(v_tenant);
    delete from public.asientos_contables
    where tenant = v_tenant and origen = 'cxp' and referencia = 'cxp:' || v_cxp_id;
    insert into public.asientos_contables (tenant, numero, fecha, descripcion, origen, referencia, usuario_email)
    values (v_tenant, v_num_asiento, v_hoy,
      coalesce(nullif(v_servicio,''),'Costo') || ' — ' || coalesce(v_proveedor,'Sin especificar') || ' (' || v_numero || ')',
      'cxp', 'cxp:' || v_cxp_id, v_actor_email);
    insert into public.asiento_lineas (tenant, asiento_id, cuenta_id, tercero, descripcion, debe, haber)
    values
      (v_tenant, (select max(id) from public.asientos_contables where tenant=v_tenant and numero=v_num_asiento),
       v_cuenta_cost, v_numero, v_servicio, greatest(0, coalesce(r_serv.costo_neto,0)), 0),
      (v_tenant, (select max(id) from public.asientos_contables where tenant=v_tenant and numero=v_num_asiento),
       v_cuenta_prov, v_proveedor, v_servicio, 0, greatest(0, coalesce(r_serv.costo_neto,0)));
  end loop;

  -- 13) Enlazar + estado + número en el detalle (snapshot del documento).
  v_detalle := jsonb_set(v_detalle, '{venta,numero_contrato}', to_jsonb(v_numero));
  update public.cotizaciones
  set estado = 'convertida',
      numero_contrato = v_numero,
      condicion_pago_congelada_en = coalesce(v_congelada, now()),
      detalle = v_detalle
  where id = p_cotizacion_id;

  return v_numero;
end;
$function$
;

notify pgrst, 'reload schema';
commit;
