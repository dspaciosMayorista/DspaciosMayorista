-- ROLLBACK · migración 364 — SOLO si NINGÚN programa por salida usa ya «Precio de venta del proveedor». Restaura guardar_programa_salidas de la 163 (reaplicando su archivo) y quita las columnas.
-- PASO MANUAL tras este script: volver a ejecutar el cuerpo de supabase/migrations/20260601000163_*.sql para recuperar la función de la 163 (esta migración la redefinió con la misma firma).
begin;
do $$
begin
  if exists (select 1 from public.programas where modo_precio = 'salida' and modo_precio_matriz = 'pvp_proveedor')
     or exists (select 1 from public.programa_salidas where pvp_proveedor_sencilla is not null or pvp_proveedor_doble is not null or pvp_proveedor_triple is not null or pvp_proveedor_multiple is not null or pvp_proveedor_nino is not null) then
    raise exception 'ROLLBACK 364 ABORTADO: hay programas o salidas con precio de venta del proveedor. Vuelve a neto y reingresa los netos antes.';
  end if;
end $$;
alter table public.programa_salidas drop constraint if exists programa_salidas_pvp_proveedor_no_negativos_check;
alter table public.programa_salidas drop column if exists pvp_proveedor_sencilla, drop column if exists pvp_proveedor_doble, drop column if exists pvp_proveedor_triple, drop column if exists pvp_proveedor_multiple, drop column if exists pvp_proveedor_nino;
commit;
