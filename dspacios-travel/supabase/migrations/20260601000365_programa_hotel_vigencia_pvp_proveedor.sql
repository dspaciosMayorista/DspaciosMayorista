-- 365 · «Precio de venta del proveedor» en la estructura HOTEL + VIGENCIA (estancia incluida y NOCHES ADICIONALES) — PR #461.
--
-- La 360 creó la modalidad para la matriz por categoría y la 364 la habilitó en SALIDAS (`programas.modo_precio_matriz` 'neto' | 'pvp_proveedor', default 'neto'). Esta
-- migración la habilita en la tercera estructura: `programa_hotel_precios` (precio base por persona de la estancia incluida, por hotel × vigencia de la fecha de ENTRADA ×
-- modalidad de servicios) y `programa_hotel_noches` (precio de noche adicional por UNIDAD —persona u habitación— y noche, por vigencia de la fecha de cada noche).
--   · columnas `pvp_proveedor_{sencilla,doble,triple,multiple,nino}` en ambas tablas: el precio de venta del proveedor (= precio al cliente, sin markup/fee/asistencia).
--   · `programa_hotel_noches_alguno_check` admite una fila con SOLO precios de venta (hoy exigía algún neto).
--   · `guardar_programa_hoteles(bigint, jsonb)` (misma firma, cuerpo de la 252) además guarda esas columnas (claves `pvp_proveedor_*` en `base[]` y `noches[]`; ausentes = null).
--   · `programa_guardar_hoteles_precio_proveedor(bigint, jsonb, jsonb)` (NUEVA, atómica): guarda la modalidad del programa y, en 'pvp_proveedor', la regla comisionable (base:
--     'pct' | 'impuesto' | 'ninguno', valor, % de comisión OBLIGATORIO — 0 explícito si no paga), y llama a `guardar_programa_hoteles` en la MISMA transacción. En 'pvp_proveedor' deja
--     neto_* en null y en 'neto' deja pvp_proveedor_* en null (nunca conviven en una misma fila).
-- Los programas existentes (modo_precio_matriz = 'neto') quedan EXACTAMENTE como están. Las reglas de negocio de las noches (qué comisión aplica a la noche de OTRO proveedor, qué
-- significa «tarifa − monto fijo» por noche) NO se inventan aquí: el motor de reserva no calcula base para esos casos y bloquea una venta B2B con % > 0 (ver docs/tecnico).
--
-- ORDEN: aditiva; la 252 y la 360 deben estar aplicadas. En TEST: preflight_365 → 365 → postcheck_365 → recién después el código. ROLLBACK: reaplicar el cuerpo de la 252 y volver
-- `modo_precio_matriz` a 'neto' en los programas de hotel que ya hayan usado la modalidad.
begin;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz') then
    raise exception '365: falta programas.modo_precio_matriz (migración 360). Aplicarla antes.';
  end if;
  if to_regprocedure('public.guardar_programa_hoteles(bigint,jsonb)') is null then
    raise exception '365: falta public.guardar_programa_hoteles(bigint,jsonb) (migraciones 244/252).';
  end if;
end $$;

alter table public.programa_hotel_precios
  add column if not exists pvp_proveedor_sencilla numeric(15,2), add column if not exists pvp_proveedor_doble numeric(15,2),
  add column if not exists pvp_proveedor_triple numeric(15,2), add column if not exists pvp_proveedor_multiple numeric(15,2), add column if not exists pvp_proveedor_nino numeric(15,2);
alter table public.programa_hotel_noches
  add column if not exists pvp_proveedor_sencilla numeric(15,2), add column if not exists pvp_proveedor_doble numeric(15,2),
  add column if not exists pvp_proveedor_triple numeric(15,2), add column if not exists pvp_proveedor_multiple numeric(15,2), add column if not exists pvp_proveedor_nino numeric(15,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'programa_hotel_precios_pvp_proveedor_check') then
    alter table public.programa_hotel_precios add constraint programa_hotel_precios_pvp_proveedor_check check (
      (pvp_proveedor_sencilla is null or (pvp_proveedor_sencilla >= 0 and pvp_proveedor_sencilla < 1e13))
      and (pvp_proveedor_doble is null or (pvp_proveedor_doble >= 0 and pvp_proveedor_doble < 1e13))
      and (pvp_proveedor_triple is null or (pvp_proveedor_triple >= 0 and pvp_proveedor_triple < 1e13))
      and (pvp_proveedor_multiple is null or (pvp_proveedor_multiple >= 0 and pvp_proveedor_multiple < 1e13))
      and (pvp_proveedor_nino is null or (pvp_proveedor_nino >= 0 and pvp_proveedor_nino < 1e13)));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'programa_hotel_noches_pvp_proveedor_check') then
    alter table public.programa_hotel_noches add constraint programa_hotel_noches_pvp_proveedor_check check (
      (pvp_proveedor_sencilla is null or (pvp_proveedor_sencilla >= 0 and pvp_proveedor_sencilla < 1e13))
      and (pvp_proveedor_doble is null or (pvp_proveedor_doble >= 0 and pvp_proveedor_doble < 1e13))
      and (pvp_proveedor_triple is null or (pvp_proveedor_triple >= 0 and pvp_proveedor_triple < 1e13))
      and (pvp_proveedor_multiple is null or (pvp_proveedor_multiple >= 0 and pvp_proveedor_multiple < 1e13))
      and (pvp_proveedor_nino is null or (pvp_proveedor_nino >= 0 and pvp_proveedor_nino < 1e13)));
  end if;
end $$;

-- Una tarifa de noche debe traer ALGÚN valor: un neto (modalidad de siempre) o un precio de venta (modalidad nueva).
alter table public.programa_hotel_noches drop constraint if exists programa_hotel_noches_alguno_check;
alter table public.programa_hotel_noches add constraint programa_hotel_noches_alguno_check check (
  neto_sencilla is not null or neto_doble is not null or neto_triple is not null or neto_multiple is not null or neto_nino is not null
  or pvp_proveedor_sencilla is not null or pvp_proveedor_doble is not null or pvp_proveedor_triple is not null or pvp_proveedor_multiple is not null or pvp_proveedor_nino is not null
);

comment on column public.programa_hotel_precios.pvp_proveedor_doble is '365: precio de venta del proveedor por persona (estancia incluida); solo se lee con programas.modo_precio_matriz = ''pvp_proveedor''.';
comment on column public.programa_hotel_noches.pvp_proveedor_doble is '365: precio de venta del proveedor por UNIDAD (persona u habitación) y noche; solo se lee con programas.modo_precio_matriz = ''pvp_proveedor''.';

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
        neto_sencilla, neto_doble, neto_triple, neto_multiple, neto_nino, pvp_proveedor_sencilla, pvp_proveedor_doble, pvp_proveedor_triple, pvp_proveedor_multiple, pvp_proveedor_nino)
      values (v_id, (x->>'desde')::date, (x->>'hasta')::date, x->>'modalidad_servicios',
        coalesce((x->>'bajo_solicitud')::boolean, false),
        nullif(x->>'neto_sencilla', '')::numeric, nullif(x->>'neto_doble', '')::numeric,
        nullif(x->>'neto_triple', '')::numeric, nullif(x->>'neto_multiple', '')::numeric,
        nullif(x->>'neto_nino', '')::numeric, nullif(x->>'pvp_proveedor_sencilla', '')::numeric, nullif(x->>'pvp_proveedor_doble', '')::numeric, nullif(x->>'pvp_proveedor_triple', '')::numeric, nullif(x->>'pvp_proveedor_multiple', '')::numeric, nullif(x->>'pvp_proveedor_nino', '')::numeric);
    end loop;

    for x in select value from jsonb_array_elements(coalesce(h->'noches', '[]'::jsonb)) loop
      insert into public.programa_hotel_noches (hotel_id, desde, hasta, unidad_cobro,
        neto_sencilla, neto_doble, neto_triple, neto_multiple, neto_nino, pvp_proveedor_sencilla, pvp_proveedor_doble, pvp_proveedor_triple, pvp_proveedor_multiple, pvp_proveedor_nino)
      values (v_id, (x->>'desde')::date, (x->>'hasta')::date, x->>'unidad_cobro',
        nullif(x->>'neto_sencilla', '')::numeric, nullif(x->>'neto_doble', '')::numeric,
        nullif(x->>'neto_triple', '')::numeric, nullif(x->>'neto_multiple', '')::numeric,
        nullif(x->>'neto_nino', '')::numeric, nullif(x->>'pvp_proveedor_sencilla', '')::numeric, nullif(x->>'pvp_proveedor_doble', '')::numeric, nullif(x->>'pvp_proveedor_triple', '')::numeric, nullif(x->>'pvp_proveedor_multiple', '')::numeric, nullif(x->>'pvp_proveedor_nino', '')::numeric);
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

create or replace function public.programa_guardar_hoteles_precio_proveedor(p_programa_id bigint, p_hoteles jsonb, p_regla jsonb)
returns void
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_modo text := coalesce(nullif(p_regla->>'modoPrecioProveedor', ''), 'neto');
  v_base text := coalesce(p_regla->>'modo', 'pct');
  v_valor numeric := nullif(p_regla->>'valor', '')::numeric;
  v_pct numeric := nullif(p_regla->>'pctComision', '')::numeric;
  x jsonb; h jsonb; k text; v numeric;
begin
  if v_modo not in ('neto', 'pvp_proveedor') then
    raise exception 'La modalidad de precio del proveedor debe ser "neto" o "pvp_proveedor".';
  end if;
  if v_modo = 'pvp_proveedor' then
    if v_base not in ('pct', 'impuesto', 'ninguno') then
      raise exception 'La base comisionable debe ser "pct", "impuesto" o "ninguno".';
    end if;
    if v_pct is null or v_pct < 0 or v_pct > 100 then
      raise exception 'Indica el porcentaje de comision del proveedor (0 si el proveedor no paga comision); debe estar entre 0 y 100.';
    end if;
    if v_base = 'pct' and (v_valor is null or v_valor < 0 or v_valor > 100) then
      raise exception 'El porcentaje a restar debe ser un numero entre 0 y 100.';
    elsif v_base = 'impuesto' and (v_valor is null or v_valor < 0) then
      raise exception 'El monto no comisionable debe ser un numero mayor o igual a 0.';
    elsif v_base = 'ninguno' then
      v_valor := coalesce(v_valor, 0);
    end if;
    -- El monto fijo no puede superar un precio base (por persona) con valor: la base comisionable no puede ser negativa.
    if v_base = 'impuesto' then
      for h in select value from jsonb_array_elements(coalesce(p_hoteles, '[]'::jsonb)) loop
        for x in select value from jsonb_array_elements(coalesce(h->'base', '[]'::jsonb)) loop
          foreach k in array array['sencilla','doble','triple','multiple','nino'] loop
            v := nullif(x->>('pvp_proveedor_' || k), '')::numeric;
            if v is not null and v > 0 and v_valor > v then
              raise exception 'El monto no comisionable (%) supera el precio de venta % (%) de una vigencia.', v_valor, k, v;
            end if;
          end loop;
        end loop;
      end loop;
    end if;
  end if;

  perform public.guardar_programa_hoteles(p_programa_id, p_hoteles);

  if v_modo = 'pvp_proveedor' then
    update public.programa_hotel_precios set neto_sencilla = null, neto_doble = null, neto_triple = null, neto_multiple = null, neto_nino = null
     where hotel_id in (select id from public.programa_hoteles where programa_id = p_programa_id);
    update public.programa_hotel_noches set neto_sencilla = null, neto_doble = null, neto_triple = null, neto_multiple = null, neto_nino = null
     where hotel_id in (select id from public.programa_hoteles where programa_id = p_programa_id);
    update public.programas
       set modo_precio_matriz = 'pvp_proveedor', regla_comisionable = false, regla_comisionable_impuesto_por_acomodacion = false, regla_comisionable_modo = v_base, regla_comisionable_valor = v_valor,
           regla_comisionable_pct_comision = v_pct, updated_at = now()
     where id = p_programa_id;
  else
    update public.programa_hotel_precios set pvp_proveedor_sencilla = null, pvp_proveedor_doble = null, pvp_proveedor_triple = null, pvp_proveedor_multiple = null, pvp_proveedor_nino = null
     where hotel_id in (select id from public.programa_hoteles where programa_id = p_programa_id);
    update public.programa_hotel_noches set pvp_proveedor_sencilla = null, pvp_proveedor_doble = null, pvp_proveedor_triple = null, pvp_proveedor_multiple = null, pvp_proveedor_nino = null
     where hotel_id in (select id from public.programa_hoteles where programa_id = p_programa_id);
    update public.programas set modo_precio_matriz = 'neto', updated_at = now() where id = p_programa_id;
  end if;
end;
$fn$;

comment on function public.programa_guardar_hoteles_precio_proveedor(bigint, jsonb, jsonb) is
  '365: guarda atomicamente la modalidad de precio del proveedor del programa (neto | pvp_proveedor + regla comisionable) y sus hoteles, vigencias y noches adicionales.';

revoke all on function public.programa_guardar_hoteles_precio_proveedor(bigint, jsonb, jsonb) from public;
revoke all on function public.programa_guardar_hoteles_precio_proveedor(bigint, jsonb, jsonb) from anon;
grant execute on function public.programa_guardar_hoteles_precio_proveedor(bigint, jsonb, jsonb) to authenticated;

commit;
