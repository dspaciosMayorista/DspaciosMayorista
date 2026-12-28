-- Synthetic VOLUME seed for the 381 scale/lock assessment. LOCAL DISPOSABLE DATABASE ONLY. Mixed-case synthetic names (no real data); run after seed_381_sintetico.sql.
-- Volumes (psql variable :n scales everything): ventas = n, contrato_pasajeros = 3n, abonos = 2n, crm_contactos = 3n, cuentas_por_pagar = 2n.
set session_replication_role = replica;
insert into public.ventas (numero_contrato, cliente, titular_nombre, titular_documento, titular_email, titular_telefono, asesor, destino, hotel, precio_venta, pax)
select 'DTM-' || (100000 + g), 'Cliente ñandú ' || g || ' d''Ávila-Peña', 'titular ñandú ' || g, (2000000 + g)::text, 'c' || g || '@Example.test', '300' || lpad(g::text, 7, '0'),
       'Asesor interno ñandú', 'Cartagena de Indias', 'Hotel Sol Cartagena', 1000000 + g, 2
from generate_series(1, :n) g;
insert into public.contrato_pasajeros (numero_contrato, nombre, nombres, apellidos, tipo_id, identificacion, fecha_nacimiento, es_infante, orden)
select 'DTM-' || (100000 + (g % :n) + 1), 'pasajero ' || g || ' ñúñez', 'pasajero ' || g, 'ñúñez o''brien', 'CC', (3000000 + g)::text, '1990-01-01', false, g
from generate_series(1, 3 * :n) g;
insert into public.abonos (numero_contrato, cliente, valor_abono, fecha_abono, forma_pago, referencia, recibido_por)
select 'DTM-' || (100000 + (g % :n) + 1), 'Cliente ñandú ' || ((g % :n) + 1), 100000 + g, current_date, 'transferencia', 'Ref-' || g, 'carla ñúñez'
from generate_series(1, 2 * :n) g;
insert into public.crm_contactos (categoria, nombre, documento, email, telefono, ciudad)
select 'cliente_final', 'contacto ñandú ' || g || ' d''ávila', (5000000 + g)::text, 'k' || g || '@Example.test', '320' || lpad(g::text, 7, '0'), 'Medellín'
from generate_series(1, 3 * :n) g;
insert into public.cuentas_por_pagar (numero_contrato, proveedor, tipo_proveedor, servicio, valor_total, moneda)
select 'DTM-' || (100000 + (g % :n) + 1), 'proveedor ñandú ' || (g % 200), 'hotel', 'Hotel', 500000 + g, 'COP'
from generate_series(1, 2 * :n) g;
analyze;
