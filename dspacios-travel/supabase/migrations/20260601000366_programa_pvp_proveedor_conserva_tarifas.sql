-- 366 · «Precio de venta del proveedor»: las dos modalidades CONSERVAN sus tarifas (PR #461, auditoría de la ronda 6).
--
-- Las migraciones 360 (categoría), 364 (salidas) y 365 (hotel + vigencia) borraban el OTRO juego de tarifas al guardar: en «precio de venta» dejaban los netos en null y en «neto» dejaban
-- los precios de venta en null. Cambiar de modalidad y guardar destruía tarifas ya cargadas. Esta migración NO modifica ninguna anterior (inmutables): redefine, con la misma firma,
-- las tres funciones de guardado para que AMBOS juegos se conserven de forma independiente y solo la modalidad elegida (programas.modo_precio_matriz) decida cuál se usa:
--   · programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)   (360) — categoría: la fila guarda neto Y pvp_proveedor; se conserva si alguno > 0 o «a solicitud».
--   · guardar_programa_salidas(bigint,jsonb,jsonb)                              (364) — salidas: neto/tarifa/impuesto Y pvp_proveedor_* tal como llegan.
--   · programa_guardar_hoteles_precio_proveedor(bigint,jsonb,jsonb)             (365) — hotel + vigencia: ya no anula netos ni precios de venta de la estancia ni de las noches.
-- Sin columnas nuevas, sin tocar datos existentes. Los programas que ya estaban en una modalidad no cambian de comportamiento. La casilla histórica «tarifa comisionable» sigue
-- apagándose en precio de venta (exclusión mutua visible, fail-closed); sus tarifas por fila NO se pierden. La regla comisionable (base / monto / %) es un dato del PROGRAMA compartido
-- por las dos modalidades (así es en la categoría desde la 360): al volver a «neto» el editor muestra lo guardado.
-- ORDEN: aditiva; requiere 360, 364 y 365. preflight_366 → 366 → postcheck_366 → recién después el código. ROLLBACK: rollback_366 (reaplica las funciones de 360/364/365).
begin;

do $$
begin
  if to_regprocedure('public.programa_guardar_matriz_atomica(bigint,text,text,numeric,numeric,jsonb)') is null then raise exception '366: falta la función de la 360.'; end if;
  if to_regprocedure('public.guardar_programa_salidas(bigint,jsonb,jsonb)') is null then raise exception '366: falta guardar_programa_salidas.'; end if;
  if to_regprocedure('public.programa_guardar_hoteles_precio_proveedor(bigint,jsonb,jsonb)') is null then raise exception '366: falta la envoltura de la 365.'; end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programa_salidas' and column_name = 'pvp_proveedor_doble') then raise exception '366: falta la 364.'; end if;
end $$;

create or replace function public.programa_guardar_matriz_atomica(
  p_programa_id bigint,
  p_modo_matriz text,
  p_regla_modo text,
  p_regla_valor numeric,
  p_regla_pct_comision numeric,
  p_categorias jsonb
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_rol text;
  v_cat jsonb;
  v_hotel jsonb;
  v_precio jsonb;
  v_cat_id bigint;
  v_orden_cat int := 0;
  v_orden_hotel int;
  v_acom text;
  v_bajo_solicitud boolean;
  v_neto numeric;
  v_pvp numeric;
begin
  -- `v_rol is null or v_rol not in (...)`, NUNCA solo `not in (...)`: con
  -- `mi_rol()` devolviendo NULL (sesión sin fila en `usuarios`, o con
  -- `activo = false` — migración 140) la comparación `null not in (lista)`
  -- es NULL, no TRUE, y PL/pgSQL trata un `if null then` como FALSO — el
  -- `raise exception` de abajo NUNCA se habría ejecutado y la función
  -- (SECURITY DEFINER, ya bypasseando RLS) habría seguido de largo sin
  -- autorización real. Mismo motivo por el que `mi_rol()` se evalúa UNA sola
  -- vez en una variable: volver a invocarla no cambia el resultado dentro de
  -- esta misma llamada, pero deja el `if` más claro y evita evaluarla dos veces.
  v_rol := public.mi_rol();
  if v_rol is null or v_rol not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'No autorizado para editar la matriz del programa.' using errcode = '42501';
  end if;
  if p_modo_matriz not in ('neto', 'pvp_proveedor') then
    raise exception 'Modalidad de matriz inválida.' using errcode = 'P0001';
  end if;
  if p_regla_modo not in ('pct', 'impuesto', 'ninguno') then
    raise exception 'La base comisionable de la matriz no es válida.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.programas where id = p_programa_id) then
    raise exception 'El programa % no existe.', p_programa_id using errcode = 'P0001';
  end if;

  update public.programas
     set modo_precio_matriz = p_modo_matriz,
         regla_comisionable_modo = p_regla_modo,
         regla_comisionable_valor = p_regla_valor,
         regla_comisionable_pct_comision = p_regla_pct_comision
   where id = p_programa_id;

  -- Cascada limpia hoteles y precios (FK on delete cascade, migración 031) —
  -- mismo efecto que el `delete` suelto de la Server Action vieja, pero
  -- ahora en la MISMA transacción que las inserciones de abajo: si algo más
  -- adelante falla, este borrado también se revierte.
  delete from public.programa_categorias where programa_id = p_programa_id;

  for v_cat in select * from jsonb_array_elements(coalesce(p_categorias, '[]'::jsonb))
  loop
    insert into public.programa_categorias (programa_id, orden, nombre)
      values (p_programa_id, v_orden_cat, v_cat->>'nombre')
      returning id into v_cat_id;

    v_orden_hotel := 0;
    for v_hotel in select * from jsonb_array_elements(coalesce(v_cat->'hoteles', '[]'::jsonb))
    loop
      if coalesce(trim(v_hotel->>'ciudad'), '') <> '' then
        insert into public.programa_categoria_hoteles (categoria_id, ciudad, hotel, orden)
          values (v_cat_id, trim(v_hotel->>'ciudad'), nullif(trim(coalesce(v_hotel->>'hotel', '')), ''), v_orden_hotel);
        v_orden_hotel := v_orden_hotel + 1;
      end if;
    end loop;

    -- Mismo filtro que la Server Action vieja: solo se guarda una tarifa con
    -- algo (neto o PVP proveedor, según la modalidad) > 0, o "a solicitud".
    -- El cast a numeric ES la validación: un valor no numérico levanta aquí
    -- mismo y la excepción revierte TODA la llamada (incluida esta categoría
    -- y las anteriores del loop, y el `delete` de arriba).
    for v_precio in select * from jsonb_array_elements(coalesce(v_cat->'precios', '[]'::jsonb))
    loop
      v_acom := trim(coalesce(v_precio->>'acomodacion', ''));
      v_bajo_solicitud := coalesce((v_precio->>'bajoSolicitud')::boolean, false);
      v_neto := case when nullif(v_precio->>'neto', '') is null then null else (v_precio->>'neto')::numeric end;
      v_pvp := case when nullif(v_precio->>'pvpProveedor', '') is null then null else (v_precio->>'pvpProveedor')::numeric end;
      -- 366: AMBOS juegos de tarifas se conservan; la modalidad elegida decide cuál se usa. Se guarda la fila si ALGUNO de los dos trae un valor > 0 (o «a solicitud»).
      if v_acom <> '' and ((v_neto is not null and v_neto > 0) or (v_pvp is not null and v_pvp > 0) or v_bajo_solicitud) then
        insert into public.programa_precios (categoria_id, acomodacion, neto, pvp_proveedor, bajo_solicitud)
          values (
            v_cat_id,
            v_acom,
            case when v_bajo_solicitud then null when v_neto is not null and v_neto > 0 then v_neto else null end,
            case when v_bajo_solicitud then null when v_pvp is not null and v_pvp > 0 then v_pvp else null end,
            v_bajo_solicitud
          );
      end if;
    end loop;

    v_orden_cat := v_orden_cat + 1;
  end loop;
end;
$fn$;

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
    -- 366: AMBOS juegos se conservan tal como llegan (neto / tarifa del proveedor / impuesto Y precio de venta); la modalidad elegida decide cuál se usa.
    x.neto_sencilla, x.neto_doble, x.neto_triple, x.neto_multiple, x.neto_nino,
    coalesce(x.bajo_solicitud, false),
    x.tarifa_sencilla, x.tarifa_doble, x.tarifa_triple, x.tarifa_multiple,
    x.impuesto_sencilla, x.impuesto_doble, x.impuesto_triple, x.impuesto_multiple,
    x.pvp_proveedor_sencilla, x.pvp_proveedor_doble, x.pvp_proveedor_triple, x.pvp_proveedor_multiple, x.pvp_proveedor_nino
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

  -- 366: NINGUNA fila pierde su otro juego de tarifas. La modalidad elegida (y la regla, solo en precio de venta) se guarda en el programa; los precios de venta y los netos de
  -- cada hotel/vigencia/noche quedan como llegaron en el payload (el editor envía ambos juegos).
  if v_modo = 'pvp_proveedor' then
    update public.programas
       set modo_precio_matriz = 'pvp_proveedor', regla_comisionable = false, regla_comisionable_impuesto_por_acomodacion = false, regla_comisionable_modo = v_base, regla_comisionable_valor = v_valor,
           regla_comisionable_pct_comision = v_pct, updated_at = now()
     where id = p_programa_id;
  else
    update public.programas set modo_precio_matriz = 'neto', updated_at = now() where id = p_programa_id;
  end if;
end;
$fn$;

revoke execute on function public.programa_guardar_matriz_atomica(bigint, text, text, numeric, numeric, jsonb) from public, anon;
grant execute on function public.programa_guardar_matriz_atomica(bigint, text, text, numeric, numeric, jsonb) to authenticated;
revoke all on function public.guardar_programa_salidas(bigint, jsonb, jsonb) from public;
revoke all on function public.guardar_programa_salidas(bigint, jsonb, jsonb) from anon;
grant execute on function public.guardar_programa_salidas(bigint, jsonb, jsonb) to authenticated;
revoke all on function public.programa_guardar_hoteles_precio_proveedor(bigint, jsonb, jsonb) from public;
revoke all on function public.programa_guardar_hoteles_precio_proveedor(bigint, jsonb, jsonb) from anon;
grant execute on function public.programa_guardar_hoteles_precio_proveedor(bigint, jsonb, jsonb) to authenticated;

commit;
