-- PR #462 — second synthetic hotel in the 14A package (needed for a cart comparative: two hotels, same trip). Run AFTER humo_14a_semilla_real.sql. LOCAL disposable database only.
insert into public.hoteles (id, destino_id, nombre, proveedor_id, moneda, edad_infante_min, edad_infante_max, edad_nino_min, edad_nino_max, pax_min, pax_max, activo)
  values (9103, 9101, 'Hotel Dos 462', 9101, 'COP', 0, 5, 6, 12, 1, 6, true) on conflict do nothing;
insert into public.hotel_acomodaciones (hotel_id, acomodacion, pax_tarifa, pax_max, adt_min, adt_max, chd_min, chd_max, inf_min, inf_max)
  values (9103, 'doble', 2, 4, 2, 2, 0, 2, 0, 2) on conflict do nothing;
insert into public.hotel_temporadas (hotel_id, nombre, fecha_inicio, fecha_fin, prioridad, tipo) values (9103, 'ALTA', '2030-01-01', '2030-12-31', 1, 'tarifa');
insert into public.tarifa_hotel (hotel_id, tipo_habitacion, alimentacion, temporada, neto_sencilla, neto_doble, neto_nino, neto_nino2, neto_infante)
  values (9103, 'Estandar', 'Desayuno', 'ALTA', 180000, 120000, 60000, 40000, 40000);
insert into public.armado_hoteles (paquete_id, hotel_id, categorias, regimenes) values (9101, 9103, array['Estandar'], array['Desayuno']);
-- The supplier admin page refuses to open when a supplier lacks its sensitive-data row (normally written by guardar_proveedor); synthetic suppliers are inserted directly.
insert into public.proveedores_datos_sensibles (proveedor_id, tenant) select id, 'mayorista' from public.proveedores p where not exists (select 1 from public.proveedores_datos_sensibles s where s.proveedor_id = p.id);
