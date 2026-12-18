-- ROLLBACK · migración 365 — SOLO si NINGÚN programa de hotel usa ya «Precio de venta del proveedor» (si lo usa, vuelve primero a «Neto del proveedor» en el editor y reingresa sus netos).
-- Restaura el cuerpo de guardar_programa_hoteles de la 252, quita la envoltura, devuelve el CHECK de noches a «algún neto» y elimina las columnas pvp_proveedor_*. Una transacción.
begin;
do $$
begin
  if exists (select 1 from public.programas where modo_precio = 'hotel' and modo_precio_matriz = 'pvp_proveedor')
     or exists (select 1 from public.programa_hotel_precios where pvp_proveedor_sencilla is not null or pvp_proveedor_doble is not null or pvp_proveedor_triple is not null or pvp_proveedor_multiple is not null or pvp_proveedor_nino is not null)
     or exists (select 1 from public.programa_hotel_noches where pvp_proveedor_sencilla is not null or pvp_proveedor_doble is not null or pvp_proveedor_triple is not null or pvp_proveedor_multiple is not null or pvp_proveedor_nino is not null) then
    raise exception 'ROLLBACK 365 ABORTADO: hay programas o filas con precio de venta del proveedor. Vuelve a neto y reingresa los netos antes.';
  end if;
end $$;

drop function if exists public.programa_guardar_hoteles_precio_proveedor(bigint, jsonb, jsonb);

create or replace function public.guardar_programa_hoteles(p_programa_id bigint, p_hoteles jsonb)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  h        jsonb;
  x        jsonb;
  v_id     bigint;
  v_ids    bigint[] := '{}';
  v_orden  integer := 0;
begin
  perform 1 from public.programas where id = p_programa_id for update;
  if not found then
    raise exception 'El programa % no existe.', p_programa_id;
  end if;
  if p_hoteles is null or jsonb_typeof(p_hoteles) <> 'array' then
    raise exception 'La lista de hoteles debe ser un arreglo.';
  end if;

  -- 252: el estado FINAL solicitado puede tener nombres únicos aunque el orden de las operaciones los choque (quitar un hotel y agregar otro con su nombre, intercambiar
  -- nombres, renombrar en cadena). Por eso, antes de escribir: (1) se validan los ids, (2) se borran los hoteles omitidos y (3) los que se conservan liberan su nombre con
  -- uno temporal propio (único por id); recién entonces se aplica la lista. Todo en esta misma transacción: si algo falla (incluido un nombre realmente repetido,
  -- que sigue rechazando uq_programa_hoteles_nombre) no queda ningún cambio.
  for h in select value from jsonb_array_elements(p_hoteles) loop
    v_id := nullif(h->>'id', '')::bigint;
    if v_id is not null then
      if not exists (select 1 from public.programa_hoteles where id = v_id and programa_id = p_programa_id) then
        raise exception 'El hotel % no pertenece al programa % (o no tienes acceso).', v_id, p_programa_id;
      end if;
      v_ids := v_ids || v_id;
    end if;
  end loop;

  delete from public.programa_hoteles where programa_id = p_programa_id and not (id = any (v_ids));
  update public.programa_hoteles set nombre = chr(1) || 'tmp-' || id where programa_id = p_programa_id and id = any (v_ids);

  for h in select value from jsonb_array_elements(p_hoteles) loop
    v_id := nullif(h->>'id', '')::bigint;
    if v_id is not null then
      update public.programa_hoteles
         set orden = v_orden,
             nombre = h->>'nombre',
             zona = nullif(btrim(coalesce(h->>'zona', '')), ''),
             tipo_habitacion = nullif(btrim(coalesce(h->>'tipo_habitacion', '')), ''),
             max_pax_habitacion = nullif(h->>'max_pax_habitacion', '')::integer,
             max_menores_habitacion = nullif(h->>'max_menores_habitacion', '')::integer,
             proveedor_id = nullif(h->>'proveedor_id', '')::bigint
       where id = v_id;
    else
      insert into public.programa_hoteles (programa_id, orden, nombre, zona, tipo_habitacion, max_pax_habitacion, max_menores_habitacion, proveedor_id)
      values (
        p_programa_id, v_orden, h->>'nombre',
        nullif(btrim(coalesce(h->>'zona', '')), ''),
        nullif(btrim(coalesce(h->>'tipo_habitacion', '')), ''),
        nullif(h->>'max_pax_habitacion', '')::integer,
        nullif(h->>'max_menores_habitacion', '')::integer,
        nullif(h->>'proveedor_id', '')::bigint
      ) returning id into v_id;
    end if;
    v_orden := v_orden + 1;

    delete from public.programa_hotel_precios where hotel_id = v_id;
    delete from public.programa_hotel_noches where hotel_id = v_id;

    for x in select value from jsonb_array_elements(coalesce(h->'base', '[]'::jsonb)) loop
      insert into public.programa_hotel_precios (hotel_id, desde, hasta, modalidad_servicios, bajo_solicitud,
        neto_sencilla, neto_doble, neto_triple, neto_multiple, neto_nino)
      values (v_id, (x->>'desde')::date, (x->>'hasta')::date, x->>'modalidad_servicios',
        coalesce((x->>'bajo_solicitud')::boolean, false),
        nullif(x->>'neto_sencilla', '')::numeric, nullif(x->>'neto_doble', '')::numeric,
        nullif(x->>'neto_triple', '')::numeric, nullif(x->>'neto_multiple', '')::numeric,
        nullif(x->>'neto_nino', '')::numeric);
    end loop;

    for x in select value from jsonb_array_elements(coalesce(h->'noches', '[]'::jsonb)) loop
      insert into public.programa_hotel_noches (hotel_id, desde, hasta, unidad_cobro,
        neto_sencilla, neto_doble, neto_triple, neto_multiple, neto_nino)
      values (v_id, (x->>'desde')::date, (x->>'hasta')::date, x->>'unidad_cobro',
        nullif(x->>'neto_sencilla', '')::numeric, nullif(x->>'neto_doble', '')::numeric,
        nullif(x->>'neto_triple', '')::numeric, nullif(x->>'neto_multiple', '')::numeric,
        nullif(x->>'neto_nino', '')::numeric);
    end loop;
  end loop;

  -- Vigencias solapadas: se rechazan AL GUARDAR (el motor de reserva las bloquea igual
  -- si llegaran por otra vía, pero lo correcto es no dejarlas entrar).
  if exists (
    select 1
      from public.programa_hotel_precios a
      join public.programa_hotel_precios b
        on b.hotel_id = a.hotel_id and b.modalidad_servicios = a.modalidad_servicios and b.id > a.id
       and a.desde <= b.hasta and b.desde <= a.hasta
      join public.programa_hoteles ph on ph.id = a.hotel_id
     where ph.programa_id = p_programa_id
  ) then
    raise exception 'Hay vigencias de precio base solapadas para un mismo hotel y modalidad de servicios.';
  end if;
  if exists (
    select 1
      from public.programa_hotel_noches a
      join public.programa_hotel_noches b
        on b.hotel_id = a.hotel_id and b.id > a.id and a.desde <= b.hasta and b.desde <= a.hasta
      join public.programa_hoteles ph on ph.id = a.hotel_id
     where ph.programa_id = p_programa_id
  ) then
    raise exception 'Hay vigencias de noche adicional solapadas para un mismo hotel.';
  end if;
end;
$$;
revoke all on function public.guardar_programa_hoteles(bigint, jsonb) from public;
revoke all on function public.guardar_programa_hoteles(bigint, jsonb) from anon;
grant execute on function public.guardar_programa_hoteles(bigint, jsonb) to authenticated;

alter table public.programa_hotel_noches drop constraint if exists programa_hotel_noches_alguno_check;
alter table public.programa_hotel_noches add constraint programa_hotel_noches_alguno_check check (neto_sencilla is not null or neto_doble is not null or neto_triple is not null or neto_multiple is not null or neto_nino is not null);
alter table public.programa_hotel_precios drop constraint if exists programa_hotel_precios_pvp_proveedor_check;
alter table public.programa_hotel_noches drop constraint if exists programa_hotel_noches_pvp_proveedor_check;
alter table public.programa_hotel_precios drop column if exists pvp_proveedor_sencilla, drop column if exists pvp_proveedor_doble, drop column if exists pvp_proveedor_triple, drop column if exists pvp_proveedor_multiple, drop column if exists pvp_proveedor_nino;
alter table public.programa_hotel_noches drop column if exists pvp_proveedor_sencilla, drop column if exists pvp_proveedor_doble, drop column if exists pvp_proveedor_triple, drop column if exists pvp_proveedor_multiple, drop column if exists pvp_proveedor_nino;
commit;
