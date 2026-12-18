-- 368 · PROGRAMAS — guardado ATÓMICO, autorizado y serializado de la configuración de servicios adicionales (corrige el guardado en dos peticiones de la 367). PR #461.
--
-- Defecto corregido (auditoría de la ronda 8): `guardarServiciosPrograma` hacía el upsert y el borrado en peticiones separadas; un fallo entre ambas dejaba una configuración mezclada, y dos guardados
-- simultáneos podían entrelazarse. Ahora UNA función de la base hace todo en una transacción:
--   · autoriza por rol dentro de la propia función (superadmin, gerencia, administracion, operaciones);
--   · SERIALIZA por programa (candado asesor de transacción por programa + FOR SHARE de la fila del programa, para que su moneda/modalidad no cambien a mitad de la validación);
--   · escribe (upsert) y borra lo que ya no está, y VALIDA la configuración RESULTANTE (leída de la tabla, no del JSON recibido); si algo no cumple, lanza el error y la transacción completa se deshace:
--     la configuración anterior queda idéntica byte a byte.
-- La validación `programa_servicios_validar` es la MISMA regla que usa la reserva (margen, proveedor, moneda, asistencia sin doble cobro, traslados por alcance/franjas solo desde el carrito).
-- Endurecimiento: las escrituras directas a la tabla ya no están permitidas a `authenticated` (la única vía de escritura es la función); la lectura interna sigue igual.
-- Aditiva respecto de la 367 (que NO se edita: inmutable). Requiere la 367.
do $$
begin
  if to_regclass('public.programa_servicios') is null then
    raise exception 'La migración 368 requiere la 367 (public.programa_servicios)';
  end if;
end $$;

-- Validación de la configuración guardada de un programa. Devuelve el primer problema (texto para quien edita) o NULL si es válida. SOLO para uso interno de la base: no se concede a ningún rol.
create or replace function public.programa_servicios_validar(p_programa_id bigint)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  p record; r record; v_moneda text; v_sol boolean; v_activas int := 0; v_incluida boolean := false;
begin
  select moneda, modo_precio_matriz, asistencia_medica_dia into p from public.programas where id = p_programa_id;
  if not found then return 'Programa no encontrado.'; end if;
  v_moneda := upper(coalesce(p.moneda, 'COP'));
  for r in
    select ps.servicio_id, ps.origen, ps.pct_mk, s.id as sid, s.nombre, s.categoria, s.moneda as moneda_srv, s.proveedor_id, s.activo
      from public.programa_servicios ps left join public.servicios_adicionales s on s.id = ps.servicio_id
     where ps.programa_id = p_programa_id
     order by ps.orden, ps.id
  loop
    if r.sid is null then return format('El servicio #%s no existe en el catálogo.', r.servicio_id); end if;
    if r.activo is distinct from true then return format('«%s» está inactivo en el catálogo de servicios.', r.nombre); end if;
    if r.origen = 'incluido_en_precio_base' then
      if r.categoria = 'asistencia' then v_incluida := true; end if;
      continue;
    end if;
    if r.pct_mk is null or r.pct_mk < 0 or r.pct_mk >= 1 then return format('«%s» necesita un margen de venta entre 0 y 99,99 %%.', r.nombre); end if;
    if r.proveedor_id is null then return format('«%s» no tiene proveedor en el catálogo de servicios.', r.nombre); end if;
    if upper(coalesce(r.moneda_srv, 'COP')) <> v_moneda then
      return format('«%s» está en %s y el programa en %s: no hay una TRM de venta definida.', r.nombre, upper(coalesce(r.moneda_srv, 'COP')), v_moneda);
    end if;
    -- Traslado por alcance o suplemento por horario: solo desde el carrito. Las dos tablas/columnas llegan con las migraciones 255/262: sin ellas no hay nada que comprobar.
    if to_regclass('public.servicio_suplementos_franja') is not null then
      execute 'select exists (select 1 from public.servicio_suplementos_franja f join public.servicio_temporadas t on t.id = f.servicio_temporada_id where t.servicio_id = $1)' into v_sol using r.servicio_id;
      if coalesce(v_sol, false) then return format('«%s» se vende por alcance de traslado o con suplemento por horario: solo se puede cotizar desde el carrito.', r.nombre); end if;
    end if;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'servicios_adicionales' and column_name = 'tipo_receptivo') then
      execute 'select tipo_receptivo = ''traslado'' from public.servicios_adicionales where id = $1' into v_sol using r.servicio_id;
      if coalesce(v_sol, false) then return format('«%s» se vende por alcance de traslado o con suplemento por horario: solo se puede cotizar desde el carrito.', r.nombre); end if;
    end if;
    if r.categoria = 'asistencia' then v_activas := v_activas + 1; end if;
  end loop;
  if v_activas > 1 then return 'Solo puede haber una asistencia médica adicional por programa.'; end if;
  if v_activas = 1 then
    if v_incluida then return 'La asistencia médica ya está incluida en el precio base de este programa: no se cobra una segunda vez.'; end if;
    if p.modo_precio_matriz is distinct from 'pvp_proveedor' and coalesce(p.asistencia_medica_dia, 0) > 0 then
      return 'La asistencia por día de este programa ya va dentro de su precio (modalidad de neto): no se puede agregar otra asistencia adicional.';
    end if;
  end if;
  return null;
end
$fn$;
revoke all on function public.programa_servicios_validar(bigint) from public, anon, authenticated;

-- Guardado atómico. `p_filas` = arreglo JSON de {servicio_id, origen, modo, pct_mk} (pct_mk en FRACCIÓN, null para «incluido en el precio base»).
create or replace function public.programa_guardar_servicios(p_programa_id bigint, p_filas jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_err text; v_n int; v_distintos int;
begin
  if public.mi_rol() is null or public.mi_rol()::text not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'No tienes permiso para hacer este cambio.' using errcode = '42501';
  end if;
  if p_programa_id is null then raise exception 'Programa no encontrado.' using errcode = 'P0001'; end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' then raise exception 'La configuración de servicios no es válida.' using errcode = 'P0001'; end if;
  -- Serializa los guardados del MISMO programa (los de otros programas no se esperan) y congela su moneda/modalidad hasta el final.
  perform pg_advisory_xact_lock(hashtextextended('programa_servicios:' || p_programa_id::text, 0));
  perform 1 from public.programas where id = p_programa_id for share;
  if not found then raise exception 'Programa no encontrado.' using errcode = 'P0001'; end if;

  select count(*), count(distinct e->>'servicio_id') into v_n, v_distintos from jsonb_array_elements(p_filas) e;
  if v_n <> v_distintos then raise exception 'Hay un servicio repetido en la configuración.' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_array_elements(p_filas) e where jsonb_typeof(e) <> 'object' or nullif(e->>'servicio_id', '') is null) then
    raise exception 'La configuración de servicios no es válida.' using errcode = 'P0001';
  end if;

  insert into public.programa_servicios (programa_id, servicio_id, origen, modo, pct_mk, orden)
  select p_programa_id, (t.e->>'servicio_id')::bigint, coalesce(nullif(t.e->>'origen', ''), 'opcional'), coalesce(nullif(t.e->>'modo', ''), 'persona'),
         case when t.e->>'pct_mk' is null then null else (t.e->>'pct_mk')::numeric end, (t.ord - 1)::int
    from jsonb_array_elements(p_filas) with ordinality as t(e, ord)
  on conflict (programa_id, servicio_id) do update
    set origen = excluded.origen, modo = excluded.modo, pct_mk = excluded.pct_mk, orden = excluded.orden;

  delete from public.programa_servicios
   where programa_id = p_programa_id
     and servicio_id <> all (array(select (e->>'servicio_id')::bigint from jsonb_array_elements(p_filas) e));

  -- La configuración RESULTANTE (la que quedó en la tabla) debe ser válida; si no, se lanza y TODO se deshace.
  v_err := public.programa_servicios_validar(p_programa_id);
  if v_err is not null then raise exception '%', v_err using errcode = 'P0001'; end if;
end
$fn$;
revoke all on function public.programa_guardar_servicios(bigint, jsonb) from public, anon;
grant execute on function public.programa_guardar_servicios(bigint, jsonb) to authenticated;

-- Endurecimiento: la única vía de escritura es la función (que autoriza, serializa y valida). La lectura interna de la 367 no cambia.
drop policy if exists "programa_servicios: escritura interna" on public.programa_servicios;
revoke insert, update, delete on public.programa_servicios from authenticated;
