-- PR #462 R2 — synthetic Programme for the LOCAL real stack (never run against a real project).
insert into public.proveedores (id, nombre, tipo) values (9, 'Proveedor sintético 462', 'otro') on conflict (id) do nothing;
insert into public.programas (id, nombre, moneda, pct_mk, pct_fee_tarjeta, asistencia_medica_dia, modo_precio, modo_precio_matriz, dias, noches, proveedor_id, publicado, activo, tipo_transporte)
  values (3, 'Programa sintético 462', 'COP', 0, 0, 0, 'salida', 'neto', 2, 1, 9, false, true, 'ninguno')
  on conflict (id) do nothing;
insert into public.programa_dias (programa_id, dia, titulo, descripcion)
  select 3, d, 'Día ' || d, 'Itinerario sintético' from generate_series(1, 2) d where not exists (select 1 from public.programa_dias where programa_id = 3);
insert into public.programa_salidas (id, programa_id, orden, fecha_desde, fecha_hasta, noches, bajo_solicitud, neto_doble)
  values (11, 3, 0, current_date + 90, current_date + 90, 1, false, 1000000) on conflict (id) do nothing;
insert into public.programa_destinos_fijos (id, nombre) values (462, 'DESTINO SINTÉTICO 462') on conflict (id) do nothing;
update public.programas set publicado = true, destino_fijo_id = 462, regla_comisionable_pct_comision = 0, regla_comisionable_valor = 0 where id = 3;
-- Synthetic allies need a general commission percentage (local database only).
update public.aliados set pct_comision = 0.10 where id in (501, 502);
select id, nombre, publicado from public.programas where id = 3;
