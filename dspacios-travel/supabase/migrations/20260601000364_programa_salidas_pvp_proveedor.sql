-- 364 · «Precio de venta del proveedor» en la estructura de SALIDAS (precio por fecha de salida) — PR #461.
--
-- La migración 360 creó la modalidad para la matriz por categoría (`programas.modo_precio_matriz` 'neto' | 'pvp_proveedor', default 'neto'). El dueño exige la MISMA
-- modalidad en las tres estructuras (categoría, salidas, hotel + vigencia). Esta migración la habilita en SALIDAS:
--   · `programa_salidas.pvp_proveedor_{sencilla,doble,triple,multiple,nino}`: el precio de venta que da el proveedor por acomodación (y niño). Con la modalidad en
--     'pvp_proveedor' el precio ingresado ES el precio al cliente (sin markup, fee ni asistencia) y de él salen la base comisionable, la comisión del proveedor,
--     la obligación con el proveedor (precio − comisión) y la participación B2B (la misma lógica de la categoría).
--   · `guardar_programa_salidas(bigint, jsonb, jsonb)` (misma firma): `p_regla->>'modoPrecioProveedor'` ('neto' | 'pvp_proveedor'; ausente = 'neto' = comportamiento de
--     siempre, byte a byte). En 'pvp_proveedor' la regla comisionable es la del programa (sin tarifa/impuesto por acomodación): se guardan modo/valor/% de comisión y
--     SOLO los precios de venta; neto_*, tarifa_* e impuesto_* quedan en null.
--
-- NO confundir con la casilla histórica «El proveedor da tarifa comisionable» (`regla_comisionable` = true, `tarifa_*`/`impuesto_*`, modalidad de markup 161/163):
-- su semántica NO cambia y los programas existentes quedan EXACTAMENTE como están (modo_precio_matriz = 'neto'). Las dos modalidades son EXCLUYENTES: al guardar en
-- 'pvp_proveedor' `regla_comisionable` queda en false (esa casilla no aplica) y al volver a 'neto' se guarda lo que el editor mande (casilla incluida).
--
-- ORDEN: aditiva; la 360 y la 163 deben estar aplicadas. Orden en TEST: preflight_364 → 364 → postcheck_364 → recién después el código. El código viejo (no manda
-- `modoPrecioProveedor`) sigue funcionando: se trata como 'neto'.
-- ROLLBACK: reaplicar el cuerpo de la 163 y, si ya hay programas en 'pvp_proveedor' de salidas, volver su `modo_precio_matriz` a 'neto' (los precios de venta quedan sin leer).
begin;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'modo_precio_matriz') then
    raise exception '364: falta programas.modo_precio_matriz (migración 360). Aplicarla antes.';
  end if;
  if to_regprocedure('public.guardar_programa_salidas(bigint,jsonb,jsonb)') is null then
    raise exception '364: falta public.guardar_programa_salidas(bigint,jsonb,jsonb) (migraciones 151/161/163).';
  end if;
end $$;

alter table public.programa_salidas
  add column if not exists pvp_proveedor_sencilla numeric(15,2),
  add column if not exists pvp_proveedor_doble     numeric(15,2),
  add column if not exists pvp_proveedor_triple    numeric(15,2),
  add column if not exists pvp_proveedor_multiple  numeric(15,2),
  add column if not exists pvp_proveedor_nino      numeric(15,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'programa_salidas_pvp_proveedor_no_negativos_check') then
    alter table public.programa_salidas
      add constraint programa_salidas_pvp_proveedor_no_negativos_check
      check (
        coalesce(pvp_proveedor_sencilla, 0) >= 0 and coalesce(pvp_proveedor_doble, 0) >= 0 and coalesce(pvp_proveedor_triple, 0) >= 0
        and coalesce(pvp_proveedor_multiple, 0) >= 0 and coalesce(pvp_proveedor_nino, 0) >= 0
      );
  end if;
end $$;

comment on column public.programa_salidas.pvp_proveedor_doble is
  '364: precio de venta del proveedor (por persona) de la acomodación; solo se lee con programas.modo_precio_matriz = ''pvp_proveedor''. Mismo significado en sencilla/triple/multiple/nino.';

create or replace function public.guardar_programa_salidas(
  p_programa_id bigint,
  p_regla jsonb,
  p_salidas jsonb
)
returns void
language plpgsql
as $$
declare
  v_activa boolean;
  v_modo text;
  v_valor numeric;
  v_pct_comision numeric;
  v_modalidad_mk text;
  v_impuesto_por_acomodacion boolean;
  v_modo_precio_prov text;
  v_pvp boolean;
  v_programa record;
  r record;
  v_tarifa numeric;
  v_impuesto numeric;
  v_nombre text;
  v_base numeric;
  v_base_neta numeric;
begin
  select * into v_programa
    from public.programas
   where id = p_programa_id
   for update;
  if not found then
    raise exception 'El programa % no existe.', p_programa_id;
  end if;

  -- 364: modalidad de precio del proveedor. Ausente = 'neto' (clientes anteriores a la 364).
  v_modo_precio_prov := coalesce(nullif(p_regla->>'modoPrecioProveedor', ''), 'neto');
  if v_modo_precio_prov not in ('neto', 'pvp_proveedor') then
    raise exception 'La modalidad de precio del proveedor debe ser "neto" o "pvp_proveedor".';
  end if;
  v_pvp := v_modo_precio_prov = 'pvp_proveedor';

  v_activa := coalesce((p_regla->>'activa')::boolean, false);
  v_modo := coalesce(p_regla->>'modo', 'pct');
  v_valor := nullif(p_regla->>'valor', '')::numeric;
  v_pct_comision := nullif(p_regla->>'pctComision', '')::numeric;

  if p_regla ? 'modalidadMk' then
    v_modalidad_mk := p_regla->>'modalidadMk';
  else
    v_modalidad_mk := v_programa.regla_comisionable_modalidad_mk;
  end if;
  if v_modalidad_mk is null or v_modalidad_mk not in ('historica', 'base_neta_impuestos_al_final') then
    raise exception 'La modalidad de MK debe ser "historica" o "base_neta_impuestos_al_final".';
  end if;

  if p_regla ? 'impuestoPorAcomodacion' then
    if jsonb_typeof(p_regla->'impuestoPorAcomodacion') is distinct from 'boolean' then
      raise exception 'impuestoPorAcomodacion debe ser booleano.';
    end if;
    v_impuesto_por_acomodacion := (p_regla->>'impuestoPorAcomodacion')::boolean;
  else
    v_impuesto_por_acomodacion := v_programa.regla_comisionable_impuesto_por_acomodacion;
  end if;

  if v_pvp then
    -- «Precio de venta del proveedor»: la regla es la del PROGRAMA (tarifa completa, tarifa − %, o tarifa − monto fijo), igual que la categoría. Sin tarifa/impuesto por
    -- acomodación y sin la casilla histórica. El % de comisión es OBLIGATORIO (0 explícito si el proveedor no paga comisión): nunca se inventa una base ni un porcentaje.
    v_activa := false;
    v_impuesto_por_acomodacion := false;
    if v_modo not in ('pct', 'impuesto', 'ninguno') then
      raise exception 'La base comisionable debe ser "pct", "impuesto" o "ninguno".';
    end if;
    if v_pct_comision is null or v_pct_comision < 0 or v_pct_comision > 100 then
      raise exception 'Indica el porcentaje de comision del proveedor (0 si el proveedor no paga comision); debe estar entre 0 y 100.';
    end if;
    if v_modo = 'pct' and (v_valor is null or v_valor < 0 or v_valor > 100) then
      raise exception 'El porcentaje a restar debe ser un numero entre 0 y 100.';
    elsif v_modo = 'impuesto' and (v_valor is null or v_valor < 0) then
      raise exception 'El monto no comisionable debe ser un numero mayor o igual a 0.';
    elsif v_modo = 'ninguno' then
      v_valor := coalesce(v_valor, 0);
    end if;
  else
    if v_impuesto_por_acomodacion and v_modo <> 'impuesto' then
      raise exception 'El impuesto por acomodacion solo se puede usar con el modo "impuesto".';
    end if;

    if v_activa then
      if v_pct_comision is null or v_pct_comision < 0 or v_pct_comision > 100 then
        raise exception 'El porcentaje de comision debe ser un numero entre 0 y 100.';
      end if;
      if v_modo = 'pct' and (v_valor is null or v_valor < 0 or v_valor > 100) then
        raise exception 'El porcentaje a restar debe ser un numero entre 0 y 100.';
      elsif v_modo = 'impuesto' and (v_valor is null or v_valor < 0) then
        raise exception 'El impuesto debe ser un numero mayor o igual a 0.';
      end if;
    end if;
  end if;

  for r in
    select *
      from jsonb_to_recordset(coalesce(p_salidas, '[]'::jsonb)) as x(
        orden int,
        tarifa_sencilla numeric, tarifa_doble numeric, tarifa_triple numeric, tarifa_multiple numeric,
        impuesto_sencilla numeric, impuesto_doble numeric, impuesto_triple numeric, impuesto_multiple numeric,
        pvp_proveedor_sencilla numeric, pvp_proveedor_doble numeric, pvp_proveedor_triple numeric, pvp_proveedor_multiple numeric, pvp_proveedor_nino numeric
      )
  loop
    if v_pvp then
      -- Cada precio de venta cargado debe dejar una base comisionable no negativa con la regla guardada.
      for v_tarifa, v_nombre in
        select * from (values
          (r.pvp_proveedor_sencilla, 'sencilla'::text), (r.pvp_proveedor_doble, 'doble'::text), (r.pvp_proveedor_triple, 'triple'::text),
          (r.pvp_proveedor_multiple, 'multiple'::text), (r.pvp_proveedor_nino, 'nino'::text)
        ) as valores(tarifa, nombre)
      loop
        if v_tarifa is not null and v_tarifa < 0 then
          raise exception 'El precio de venta % de la salida orden % no puede ser negativo.', v_nombre, r.orden;
        end if;
        if v_tarifa is not null and v_tarifa > 0 and v_modo = 'impuesto' and v_valor > v_tarifa then
          raise exception 'El monto no comisionable (%) supera el precio de venta % (%) de la salida orden %.', v_valor, v_nombre, v_tarifa, r.orden;
        end if;
      end loop;
      continue;
    end if;

    if coalesce(r.impuesto_sencilla, 0) < 0 or coalesce(r.impuesto_doble, 0) < 0
       or coalesce(r.impuesto_triple, 0) < 0 or coalesce(r.impuesto_multiple, 0) < 0 then
      raise exception 'Los impuestos por acomodacion no pueden ser negativos (salida orden %).', r.orden;
    end if;

    for v_tarifa, v_impuesto, v_nombre in
      select * from (values
        (r.tarifa_sencilla, r.impuesto_sencilla, 'sencilla'::text),
        (r.tarifa_doble, r.impuesto_doble, 'doble'::text),
        (r.tarifa_triple, r.impuesto_triple, 'triple'::text),
        (r.tarifa_multiple, r.impuesto_multiple, 'multiple'::text)
      ) as valores(tarifa, impuesto, nombre)
    loop
      if v_activa and v_impuesto_por_acomodacion and v_tarifa is not null and v_tarifa > 0 and v_impuesto is null then
        raise exception 'Falta el impuesto de la acomodacion % en la salida orden %.', v_nombre, r.orden;
      end if;
      if v_activa and v_modalidad_mk = 'base_neta_impuestos_al_final'
         and v_tarifa is not null and v_tarifa > 0 then
        v_base := case v_modo
          when 'pct' then v_tarifa * (1 - v_valor / 100)
          when 'impuesto' then v_tarifa - case when v_impuesto_por_acomodacion then v_impuesto else v_valor end
          else v_tarifa
        end;
        v_base_neta := v_base * (1 - v_pct_comision / 100);
        if v_base_neta < 0 then
          raise exception 'La tarifa % (%) de la salida orden % produce una base neta negativa.', v_nombre, v_tarifa, r.orden;
        end if;
      end if;
    end loop;
  end loop;

  update public.programas
     set regla_comisionable = v_activa,
         regla_comisionable_modo = v_modo,
         regla_comisionable_valor = v_valor,
         regla_comisionable_pct_comision = v_pct_comision,
         regla_comisionable_modalidad_mk = v_modalidad_mk,
         regla_comisionable_impuesto_por_acomodacion = v_impuesto_por_acomodacion,
         modo_precio_matriz = v_modo_precio_prov,
         updated_at = now()
   where id = p_programa_id;

  delete from public.programa_salidas where programa_id = p_programa_id;

  insert into public.programa_salidas (
    programa_id, orden, etiqueta, fecha_desde, fecha_hasta, noches, columna,
    neto_sencilla, neto_doble, neto_triple, neto_multiple, neto_nino, bajo_solicitud,
    tarifa_sencilla, tarifa_doble, tarifa_triple, tarifa_multiple,
    impuesto_sencilla, impuesto_doble, impuesto_triple, impuesto_multiple,
    pvp_proveedor_sencilla, pvp_proveedor_doble, pvp_proveedor_triple, pvp_proveedor_multiple, pvp_proveedor_nino
  )
  select
    p_programa_id, x.orden, x.etiqueta, x.fecha_desde, x.fecha_hasta, x.noches, x.columna,
    case when v_pvp then null else x.neto_sencilla end, case when v_pvp then null else x.neto_doble end,
    case when v_pvp then null else x.neto_triple end, case when v_pvp then null else x.neto_multiple end,
    case when v_pvp then null else x.neto_nino end,
    coalesce(x.bajo_solicitud, false),
    case when v_pvp then null else x.tarifa_sencilla end, case when v_pvp then null else x.tarifa_doble end,
    case when v_pvp then null else x.tarifa_triple end, case when v_pvp then null else x.tarifa_multiple end,
    case when v_pvp then null else x.impuesto_sencilla end, case when v_pvp then null else x.impuesto_doble end,
    case when v_pvp then null else x.impuesto_triple end, case when v_pvp then null else x.impuesto_multiple end,
    case when v_pvp then x.pvp_proveedor_sencilla end, case when v_pvp then x.pvp_proveedor_doble end,
    case when v_pvp then x.pvp_proveedor_triple end, case when v_pvp then x.pvp_proveedor_multiple end,
    case when v_pvp then x.pvp_proveedor_nino end
  from jsonb_to_recordset(coalesce(p_salidas, '[]'::jsonb)) as x(
    orden int, etiqueta text, fecha_desde date, fecha_hasta date, noches int, columna text,
    neto_sencilla numeric, neto_doble numeric, neto_triple numeric, neto_multiple numeric,
    neto_nino numeric, bajo_solicitud boolean,
    tarifa_sencilla numeric, tarifa_doble numeric, tarifa_triple numeric, tarifa_multiple numeric,
    impuesto_sencilla numeric, impuesto_doble numeric, impuesto_triple numeric, impuesto_multiple numeric,
    pvp_proveedor_sencilla numeric, pvp_proveedor_doble numeric, pvp_proveedor_triple numeric, pvp_proveedor_multiple numeric, pvp_proveedor_nino numeric
  );
end;
$$;

comment on function public.guardar_programa_salidas(bigint, jsonb, jsonb) is
  'Guarda atomicamente regla y salidas. 364: admite modoPrecioProveedor ("neto" por defecto | "pvp_proveedor", excluyente con la casilla historica de tarifa comisionable) y los cinco precios de venta del proveedor por salida; sin la clave el comportamiento es el de la 163.';

revoke all on function public.guardar_programa_salidas(bigint, jsonb, jsonb) from public;
revoke all on function public.guardar_programa_salidas(bigint, jsonb, jsonb) from anon;
grant execute on function public.guardar_programa_salidas(bigint, jsonb, jsonb) to authenticated;

commit;
