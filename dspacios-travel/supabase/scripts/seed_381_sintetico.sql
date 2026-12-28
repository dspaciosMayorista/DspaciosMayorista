-- SEMILLA SINTÉTICA 381 — SOLO PARA UNA BASE LOCAL DESECHABLE. Fabrica «historia» en MAYÚSCULAS/minúsculas mezcladas en todas las tablas del inventario de la 381, más señuelos que NO deben cambiar
-- (correos, teléfonos, documentos, NIT, bancos, direcciones, títulos de catálogo, notas) y los casos límite (cuenta de cobro firmada, oferta #63 aceptada, factura emitida, contrato de número
-- reutilizado, abono bloqueado por registro financiero pendiente, tablas congeladas con nombres). Todos los datos son inventados; ningún dato real.
-- Se ejecuta con session_replication_role = replica (sin disparadores ni llaves foráneas) para poder escribir estado histórico que hoy los disparadores impedirían. NUNCA en TEST/producción.

set session_replication_role = replica;

do $seed$
declare
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  al_ag bigint; al_fr bigint; al_fr2 bigint; al_tel bigint; pv1 bigint; pv2 bigint; ab_id bigint; ab_firmado bigint; cx_id bigint; bq bigint; cot1 bigint; cot2 bigint; cot3 bigint; cotm bigint;
  uid_reuso uuid := gen_random_uuid(); v_ok boolean;
begin
  -- ── Catálogos y personal ──────────────────────────────────────────────────────────────────────────
  insert into public.usuarios (id, email, nombre, rol, activo, tenant) values
    (u1, 'asesor.interno381@Example.test', 'Asesor Interno ñandú', 'venta', true, 'mayorista'),
    (u2, 'ops.381@Example.test', 'Laura Gómez-Peña', 'operaciones', true, 'mayorista'),
    (u3, 'AGENCIA381@Example.test', 'Viajes d''Ávila S.A.S. (usuario)', 'agencia', true, 'mayorista');
  insert into public.aliados (nombre, tipo, nit, tipo_documento, contacto, email, telefono, direccion, banco, tipo_cuenta, numero_cuenta, pct_comision)
    values ('Viajes d''Ávila & Cía S.A.S.', 'agencia', '900777888-1', 'NIT', 'Marta Ruiz', 'Ventas@Aliado.test', '3105550101', 'Calle 9 # 8-7', 'Banco Prueba', 'Ahorros', '000123456', 10) returning id into al_ag;
  insert into public.aliados (nombre, tipo, nit, tipo_documento, contacto, email, telefono, banco)
    values ('José Núñez-Peña', 'freelance', '1020304099', 'CC', '3105550102', 'jose@Freelance.test', '3105550102', 'Banco Prueba') returning id into al_fr;   -- contacto = teléfono: se conserva
  insert into public.aliados (nombre, tipo, nit, tipo_documento, contacto, email)
    values ('Agencia Mixta Ñandú Ltda', 'agencia', '900111222-3', 'NIT', 'Contacto@Mixta.test', 'info@mixta.test') returning id into al_fr2;                   -- contacto = correo: se conserva
  insert into public.aliados (nombre, tipo) values ('Agencia Dup Ñ', 'agencia'), ('AGENCIA DUP Ñ', 'agencia');
  insert into public.proveedores (nombre, tipo, ciudad, contacto) values ('Operador Sol d''Ávila', 'receptivo', 'Cartagena', 'luis núñez') returning id into pv1;
  insert into public.proveedores (nombre, tipo, ciudad, contacto) values ('Hotel Proveedor Mixto Ltda', 'hotel', 'Santa Marta', 'Cels 320-500.88.48') returning id into pv2;
  insert into public.proveedores_datos_sensibles (proveedor_id, tenant, razon_social, nit, banco, voucher_contacto)
    values (pv1, 'mayorista', 'Operador Sol d''Ávila s.a.s.', '900555111-2', 'Banco Prueba', 'Angie Mendoza · Cels 320-500.88.48'),
           (pv2, 'mayorista', 'Hotel Proveedor Mixto Ltda.', '800222333-4', 'Banco Prueba', null);
  insert into public.asesores (nombre, email, rol) values ('Carla Ñúñez', 'carla381@Example.test', 'venta'), ('Asesor Interno ñandú', 'asesor.interno381@Example.test', 'venta');
  insert into public.crm_contactos (categoria, nombre, documento, email, telefono, ciudad, notas) values
    ('cliente_final', 'María-José Ñúñez d''Ávila', '77100', 'Maria.Jose@Example.test', '3205550201', 'Medellín', 'Nota libre con Nombre Propio'),
    ('agencia', 'Agencia Lunamar Ltda', '77200', 'Lunamar@Example.test', '3205550202', 'Cali', null),
    ('freelance', 'freelance pedro gómez', '77300', 'pedro@Example.test', '3205550203', 'Bogotá', null),
    ('empresa', 'Empresa Ñ S.A.S.', '77400', 'Empresa@Example.test', '3205550204', 'Cali', null),
    ('pasajero', 'luis-ñandú o''brien núñez', '77500', 'Luis@Example.test', '3205550205', 'Cali', null),
    ('cliente_final', 'YA ESTÁ EN MAYÚSCULAS', '77600', 'ya@Example.test', '3205550206', 'Cali', null);
  insert into public.crm_leads (canal, nombre, telefono, email, notas) values ('otro', 'Lead Ana-María Ñúñez', '3205550301', 'Lead.Uno@Example.test', 'nota'), ('instagram', 'lead pedro peña', '3205550302', null, null),
    ('whatsapp', 'LEAD YA MAYÚSCULAS', '3205550303', null, null);
  insert into public.b2b_solicitudes (nombre, email, contacto, tipo, nit, notas) values ('Agencia Solicitante Ñ S.A.S.', 'Solicitud@Example.test', 'Contacto Persona', 'agencia', '900999888-7', 'nota libre'),
    ('freelance solicitante peña', 'otro@Example.test', '3105550199', 'freelance', '1010101010', null);
  insert into public.aliado_clientes (aliado_id, nombre, clave, tipo_documento, documento, email, telefono, autorizacion_datos) values
    (al_ag, 'Cliente Libreta Ñandú', 'cliente libreta nandu', 'CC', '1099', 'libreta@Example.test', '3105550401', true);
  insert into public.pe_empleados (nombre, tipo, tenant) values ('Empleado Peña Núñez', 'fijo', 'mayorista'), ('EMPLEADA YA MAYÚSCULAS', 'fijo', 'mayorista');
  insert into public.web_testimonios (nombre, ubicacion, rating, comentario, activo) values ('Cliente Testimonio Ñandú', 'Medellín, Antioquia', 5, 'Excelente servicio. Contacto: maria@example.test 3001234567', true);
  insert into public.crm_email_config (id, proveedor, remitente_email, remitente_nombre, responder_a, api_key, firma_html, activo)
    values (1, 'resend', 'Ventas@DspaciosTravel.com', 'd''spacios travel · equipo ñandú', 'Reply.To@Example.test', 're_AbC123_xYz', '<p style="color:#1D7C9A">Saludos, María — <a href="https://Ejemplo.test/Contacto">sitio</a> 3001234567</p>', false)
    on conflict (id) do update set remitente_nombre = excluded.remitente_nombre, remitente_email = excluded.remitente_email, responder_a = excluded.responder_a, api_key = excluded.api_key, firma_html = excluded.firma_html;

  -- ── Contratos ─────────────────────────────────────────────────────────────────────────────────────
  insert into public.ventas (numero_contrato, cliente, titular_nombre, titular_documento, titular_email, titular_telefono, cliente_documento, cliente_email, cliente_telefono, cliente_direccion,
                             asesor, asesor_firma_nombre, destino, hotel, precio_venta, pax, observaciones) values
    ('DTM-9001', 'Ana-María Muñoz d''Ávila', 'ana-maría muñoz d''ávila', '1005001462', 'Ana.Maria@Example.test', '3001234567', '1005001462', 'Ana.Maria@Example.test', '3001234567', 'Calle 1 # 2-3', 'Asesor Interno ñandú', 'asesor interno ñandú', 'Cartagena de Indias', 'Hotel Sol Cartagena', 2500000, 2, 'Observación libre con Nombre Propio'),
    ('DTM-9002', 'Cliente B2B Peña', null, '2002', 'b2b@Example.test', '3001230002', '2002', 'b2b@Example.test', '3001230002', null, 'Asesor Interno ñandú', 'Asesor Interno ñandú', 'San Andrés', 'Hotel Mar Azul', 1800000, 1, null),
    ('DTM-9003', 'Pedro Gómez (contrato con cuenta de cobro firmada)', null, '3003', 'pg@Example.test', '3001230003', '3003', 'pg@Example.test', '3001230003', null, 'Asesor Interno ñandú', 'Asesor Interno ñandú', 'Cartagena de Indias', 'Hotel Sol Cartagena', 3200000, 2, null),
    ('DTM-9004', 'Cliente de Número Reutilizado Ñ', null, '4004', 'r@Example.test', '3001230004', '4004', 'r@Example.test', '3001230004', null, 'Asesor Interno ñandú', 'Asesor Interno ñandú', 'Santa Marta', 'Hotel Rodadero', 900000, 1, null),
    ('DTM-9005', 'Cliente Financiero Pendiente', null, '5005', 'f@Example.test', '3001230005', '5005', 'f@Example.test', '3001230005', null, 'Asesor Interno ñandú', 'Asesor Interno ñandú', 'Santa Marta', 'Hotel Rodadero', 700000, 1, null),
    ('DTM-9006', 'Cliente Oferta Aceptada Ñ', null, '6006', 'o@Example.test', '3001230006', '6006', 'o@Example.test', '3001230006', null, 'Asesor Interno ñandú', 'Asesor Interno ñandú', 'Cartagena de Indias', 'Hotel Sol Cartagena', 1500000, 1, null);
  update public.ventas set agencia_nombre = 'Viajes d''Ávila & Cía S.A.S.', agencia_asesor = 'marta ruiz', tipo_asesor = 'agencia', canal = 'B2B', aliado_id = al_ag where numero_contrato = 'DTM-9002';
  update public.ventas set freelance_nombre = 'José Núñez-Peña', tipo_asesor = 'freelance', canal = 'B2B', aliado_id = al_fr where numero_contrato = 'DTM-9003';
  update public.ventas set contrato_uid = uid_reuso, nacio_de_reuso = true where numero_contrato = 'DTM-9004';
  update public.ventas set financiero_estado = 'pendiente' where numero_contrato = 'DTM-9005';
  insert into public.contrato_pasajeros (numero_contrato, nombre, nombres, apellidos, tipo_id, identificacion, fecha_nacimiento, es_infante, orden) values
    ('DTM-9001', 'Ana-María Muñoz d''Ávila', 'Ana-María', 'Muñoz d''Ávila', 'CC', '1005001462', '1990-01-01', false, 0),
    ('DTM-9001', 'Luis-Ñandú O''Brien Núñez', 'luis-ñandú', 'o''brien núñez', 'CC', '1005001463', '1988-05-05', false, 1),
    ('DTM-9002', 'cliente b2b peña', null, null, 'CC', '2002', '1980-01-01', false, 0),
    ('DTM-9004', 'Pasajero Reuso Ñ', 'Pasajero', 'Reuso Ñ', 'CC', '4004', '1980-01-01', false, 0),
    ('DTM-9001', 'YA EN MAYÚSCULAS', 'YA', 'EN MAYÚSCULAS', 'CC', '9999', '1980-01-01', false, 2);
  insert into public.abonos (numero_contrato, cliente, valor_abono, fecha_abono, forma_pago, referencia, recibido_por) values
    ('DTM-9001', 'Ana-María Muñoz d''Ávila', 1000000, current_date, 'transferencia', 'Ref-Abc-123', 'carla ñúñez'),
    ('DTM-9005', 'Cliente Financiero Pendiente', 300000, current_date, 'efectivo', 'Ref-Pendiente', 'Carla Ñúñez');
  insert into public.cuentas_por_pagar (numero_contrato, proveedor, tipo_proveedor, servicio, valor_total, moneda) values
    ('DTM-9001', 'Operador Sol d''Ávila', 'receptivo', 'Tour Islas del Rosario', 400000, 'COP'),
    ('DTM-9001', 'Sin especificar', 'otros', 'Otros', 50000, 'COP'),
    ('DTM-9006', 'hotel proveedor mixto ltda', 'hotel', 'Hotel Sol Cartagena', 900000, 'COP');
  insert into public.contrato_hoteles (numero_contrato, nombre, proveedor, categoria, alimentacion) values ('DTM-9001', 'Hotel Sol Cartagena', 'Hotel Proveedor Mixto Ltda', 'Estándar', 'PAM');
  insert into public.contrato_servicios (numero_contrato, descripcion, proveedor) values ('DTM-9001', 'Tour Islas del Rosario', 'Operador Sol d''Ávila');
  insert into public.vouchers (numero_contrato, tipo, proveedor, contenido) values
    ('DTM-9001', 'hotel', 'Hotel Proveedor Mixto Ltda', jsonb_build_object('titular', 'Ana-María Muñoz d''Ávila', 'vendedor', 'asesor interno ñandú', 'elaboradoPor', 'Carla Ñúñez', 'proveedor', 'Hotel Proveedor Mixto Ltda',
      'contactoEmpresa', 'Angie Mendoza · Cels 320-500.88.48', 'hotel', 'Hotel Sol Cartagena', 'destino', 'Cartagena de Indias', 'incluye', jsonb_build_array('Desayuno', 'Traslados'), 'infoImportante', 'Presentar documento. Nombre Propio en texto libre.'));
  -- aliados_b2b: una fila normal (agencia) y una del contrato con cuenta de cobro firmada
  insert into public.aliados_b2b (numero_contrato, aliado, nit, tipo_aliado, contacto, aliado_id, precio_venta) values
    ('DTM-9002', 'Viajes d''Ávila & Cía S.A.S.', '900777888-1', 'agencia', 'marta ruiz', al_ag, 1800000) returning id into ab_id;
  insert into public.aliados_b2b (numero_contrato, aliado, nit, tipo_aliado, contacto, aliado_id, precio_venta) values
    ('DTM-9003', 'José Núñez-Peña', '1020304099', 'freelance', '3105550102', al_fr, 3200000) returning id into ab_firmado;
  insert into public.facturacion (numero_contrato, numero_factura, cliente, nit_cliente, estado_dian) values
    ('DTM-9001', 'FE-381-0001', 'Ana-María Muñoz d''Ávila', '1005001462', 'aceptada'),
    ('DTM-9002', null, 'Cliente B2B Peña', '2002', null);
  insert into public.liquidacion_comisiones (numero_contrato, asesor, mes_liquidacion) values ('DTM-9001', 'Asesor Interno ñandú', '2026-12');
  insert into public.rentabilidad (numero_contrato, asesor, destino) values ('DTM-9001', 'asesor interno ñandú', 'Cartagena de Indias');
  insert into public.bloqueos_vuelo (record) values ('S381AA') returning id into bq;
  insert into public.sillas (bloqueo_id, numero_silla, estado, numero_contrato, pasajero_nombres, pasajero_apellidos, tipo_doc, numero_doc, asesor, agencia, inf_nombres, inf_apellidos, responsable_menor)
    values (bq, 1, 'confirmada', 'DTM-9001', 'ana-maría', 'muñoz d''ávila', 'CC', '1005001462', 'Asesor Interno ñandú', 'Viajes d''Ávila & Cía S.A.S.', 'Bebé', 'Muñoz d''Ávila', 'Luis-Ñandú O''Brien'),
           (bq, 2, 'disponible', null, null, null, null, null, null, null, null, null, null);

  -- ── Cotizaciones (clientes mixtos; asesor/agencia dentro de payload y detalle: NO se tocan) ──────────
  insert into public.cotizaciones (tenant, tipo, estado, cliente, asesor, precio_venta, pax, destino, economico_rev, payload, detalle) values
    ('mayorista', 'manual', 'abierta', 'Ana-María Muñoz d''Ávila', 'asesor interno ñandú', 2500000, 2, 'Cartagena de Indias', 3,
     jsonb_build_object('cliente', jsonb_build_object('nombres', 'Ana-María', 'apellidos', 'Muñoz d''Ávila', 'telefono', '3001234567', 'email', 'Ana.Maria@Example.test', 'numeroDoc', '1005001462'),
                        'agenciaNombre', 'Viajes d''Ávila & Cía S.A.S.', 'asesorInterno', 'asesor interno ñandú', 'freelanceNombre', 'José Núñez-Peña',
                        'manuales', jsonb_build_array(jsonb_build_object('proveedor', 'Operador Sol d''Ávila', 'tipo', 'traslado')),
                        'b2bAsistido', jsonb_build_object('aliado_id', al_ag, 'aliado_nombre', 'Viajes d''Ávila & Cía S.A.S.', 'modo_compra', 'pvp'),
                        'incluye', jsonb_build_array('Hotel Sol Cartagena')),
     jsonb_build_object('venta', jsonb_build_object('cliente', 'Ana-María Muñoz d''Ávila', 'asesor', 'asesor interno ñandú', 'agencia_nombre', 'Viajes d''Ávila & Cía S.A.S.'), 'items', jsonb_build_array(jsonb_build_object('descripcion', 'Paquete turístico a Cartagena')))
    ) returning id into cot1;
  insert into public.cotizaciones (tenant, tipo, estado, cliente, asesor, precio_venta, pax, destino, economico_rev, payload, detalle) values
    ('mayorista', 'manual', 'convertida', 'luis-ñandú o''brien núñez', 'Asesor Interno ñandú', 900000, 1, 'Santa Marta', 5,
     jsonb_build_object('cliente', jsonb_build_object('nombres', 'luis-ñandú', 'apellidos', 'o''brien núñez', 'telefono', '3001230009', 'email', 'Luis@Example.test')), jsonb_build_object('venta', jsonb_build_object('cliente', 'luis-ñandú o''brien núñez'))) returning id into cot2;
  insert into public.cotizaciones (tenant, tipo, estado, cliente, asesor, precio_venta, pax, destino, economico_rev, payload, detalle, modo, vigencia_hasta) values
    ('mayorista', 'comparativa_manual', 'abierta', 'Cliente Comparativa Peña', 'Asesor Interno ñandú', null, 2, 'San Andrés', 1,
     jsonb_build_object('cliente', jsonb_build_object('nombres', 'Cliente', 'apellidos', 'Comparativa Peña', 'email', 'comp@Example.test')), jsonb_build_object('venta', jsonb_build_object('cliente', 'Cliente Comparativa Peña')), 'comparativa', now() + interval '30 days') returning id into cotm;
  insert into public.cotizacion_opciones (cotizacion_id, tenant, opcion_ref, acomodacion_ref, orden, etiqueta, moneda, total, resumen_publico, plantilla_hija)
    values (cotm, 'mayorista', 'A', 'doble', 1, 'Opción 1', 'COP', 1000000, '{}'::jsonb, jsonb_build_object('cliente', 'Cliente Comparativa Peña', 'payload', jsonb_build_object('cliente', jsonb_build_object('nombres', 'Cliente', 'apellidos', 'Comparativa Peña'))));
  insert into public.cotizacion_servicios (cotizacion_id, tipo_servicio, nombre_servicio, proveedor) values (cot1, 'traslado', 'Traslado aeropuerto', 'Operador Sol d''Ávila');
  insert into public.cotizacion_pasajeros_aliado (cotizacion_id, tenant, pasajeros, actualizado_por) values
    (cot1, 'mayorista', jsonb_build_array(jsonb_build_object('nombres', 'ana-maría', 'apellidos', 'muñoz d''ávila', 'tipoDoc', 'CC', 'numeroDoc', '1005001462', 'nacionalidad', 'Colombiana'),
                                          jsonb_build_object('nombres', 'LUIS', 'apellidos', 'YA MAYÚSCULAS', 'tipoDoc', 'CC', 'numeroDoc', '1005001463')), u3);
  insert into public.cotizacion_comparativa_solicitudes (cotizacion_id, tenant, opcion_ref, acomodacion_ref, version, contacto_nombre, contacto_telefono, contacto_email, contacto_huella_tel, contacto_huella_mail, clave)
    values (cotm, 'mayorista', 'A', 'doble', 1, 'visitante peña núñez', '3001230010', 'Visitante@Example.test', 'h381tel', 'h381mail', 'clave-381-1');

  -- ── Congelados / firmados (deben quedar IDÉNTICOS) ───────────────────────────────────────────────
  insert into public.aliado_firmas (aliado_id, storage_path, sha256, mime, bytes) values (al_fr, 'firmas/381.png', repeat('a', 64), 'image/png', 100) returning id into cx_id;
  insert into public.cuenta_cobro_aceptaciones (clave, aliado_id, version, snapshot, snapshot_hash, firma_id, firma_sha256, aceptada_por)
    values ('ab:' || ab_firmado, al_fr, 1, jsonb_build_object('v', 1, 'clave', 'ab:' || ab_firmado, 'numeroContrato', 'DTM-9003', 'concepto', 'Comisión por venta — Contrato DTM-9003 — Cliente Pedro Gómez',
            'aliado', jsonb_build_object('id', al_fr, 'nombre', 'José Núñez-Peña', 'titularCuenta', 'José Núñez-Peña'), 'compania', jsonb_build_object('nombre', 'Compañía Sintética S.A.S.')), repeat('b', 64), cx_id, repeat('a', 64), u3);
  insert into public.contrato_condiciones (numero_contrato, tipo_componente, referencia_externa) values ('DTM-9001', 'hotel', 'Hotel Proveedor Mixto Ltda');
  insert into public.cotizacion_versiones (cotizacion_id, tenant, version, motivo, precio_venta, moneda, documento, lineas)
    values (cot1, 'mayorista', 1, 'inicial', 2500000, 'COP', jsonb_build_object('cliente', 'Ana-María Muñoz d''Ávila'), '[]'::jsonb);
  insert into public.p63_oferta (id, cotizacion_id, tenant, paquete_id, rev_fuente, rev_costos, huella, huella_financiera, snapshot) overriding system value
    values (380001, cot1, 'mayorista', 1, 1, 1, repeat('c', 32), repeat('d', 32), jsonb_build_object('proveedorHotel63', 'Hotel Proveedor Mixto Ltda'));
  insert into public.p63_aceptacion (id, oferta_id, cotizacion_id, tenant, numero_contrato, fecha_negocio, snapshot) overriding system value
    values (380001, 380001, cot1, 'mayorista', 'DTM-9006', current_date, jsonb_build_object('proveedor', 'Hotel Proveedor Mixto Ltda'));
  update public.cuentas_por_pagar set aceptacion_63_id = 380001, obligacion_63 = 'hotel', valor_cop_63 = 900000 where numero_contrato = 'DTM-9006' and aceptacion_63_id is null;
  insert into public.contrato_obligaciones_previstas (numero_contrato, clase, clave, payload) values ('DTM-9004', 'cxp', 'k381', jsonb_build_object('proveedor', 'Operador Sol d''Ávila'));
  insert into public.armado_paquetes (nombre) values ('Paquete de catálogo Cartagena Mixto');
end $seed$;

set session_replication_role = origin;
