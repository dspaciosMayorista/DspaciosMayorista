-- 369 · PROGRAMAS — servicios adicionales: reglas confirmadas por el dueño (precio con el MK del programa, participación del aliado en la ganancia del servicio). PR #461.
--
-- Reglas CONFIRMADAS (sustituyen a las provisionales de la 367/368):
--   1. Todo porcentaje de venta es MARGEN (también el fee bancario): precio = costo / (1 − MK) / (1 − fee), con el MK del PROGRAMA y su proceso de precio de siempre. NO hay un margen por servicio.
--   2. El aliado gana el 50 % de la GANANCIA del servicio, ADEMÁS de la comisión base del programa. Ejemplo del dueño: costo 100.000, margen 20 % → venta 125.000, ganancia 25.000, aliado 12.500.
--      En NETO esa comisión adicional se descuenta del precio; en PVP queda pendiente. La obligación con el proveedor del servicio sigue siendo su costo (100.000). El % de comisión del proveedor del
--      programa NO se aplica al servicio.
--
-- Qué hace esta migración (aditiva; las migraciones 367 y 368 NO se editan):
--   a) `aliados_b2b` registra los DOS componentes de la comisión con sus DOS bases distintas: la comisión del programa (base comisionable del proveedor × % × participación) y la de los servicios
--      (ganancia de los servicios × participación). `comision_valor` (y `ventas.comision_b2b`) siguen siendo el TOTAL que se le debe al aliado: los consumidores existentes no cambian.
--   b) `programa_servicios.pct_mk` (el margen provisional por servicio de la 367) se CONSERVA tal cual y queda en desuso: ya no se exige, no se lee y el guardado no lo borra (estrategia de compatibilidad:
--      sin pérdida de datos; el editor lo muestra solo como «valor provisional anterior, no se usa»).
--   c) `programa_servicios_validar` y `programa_guardar_servicios` (mismas firmas) dejan de exigir/escribir el margen.
--   d) Nuevas sobrecargas de `programa_crear_venta_b2b_atomica` (13 parámetros) y `registrar_comision_b2b_programa` (11): reciben la ganancia de los servicios y su participación; el servidor recalcula, compara con lo que el
--      aliado confirmó (TOTAL) y, solo si coincide, numera, crea la venta (precio NETO = PVP − comisión TOTAL) y registra los dos componentes. Las funciones de la 361 siguen existiendo sin cambios (código anterior).
-- Sin datos: no hay UPDATE ni INSERT sobre filas existentes.
begin;

do $$
begin
  if to_regprocedure('public.programa_guardar_servicios(bigint,jsonb)') is null
     or to_regprocedure('public.programa_servicios_validar(bigint)') is null then
    raise exception '369: faltan las funciones de la 368. Aplicar la 367 y la 368 antes.';
  end if;
  if to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)') is null
     or to_regprocedure('public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)') is null then
    raise exception '369: faltan las funciones de la 361. Aplicar la 355 y la 361 antes.';
  end if;
end $$;

-- a) Componentes de la comisión del aliado (nullable: una fila anterior sin componentes es toda «del programa»).
alter table public.aliados_b2b
  add column if not exists comision_programa          numeric(15,2),
  add column if not exists base_servicios             numeric(15,2),
  add column if not exists pct_participacion_servicios numeric(7,6),
  add column if not exists comision_servicios         numeric(15,2);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'aliados_b2b_comision_componentes_chk' and conrelid = 'public.aliados_b2b'::regclass) then
    alter table public.aliados_b2b add constraint aliados_b2b_comision_componentes_chk check (
      (comision_programa is null or comision_programa >= 0)
      and (base_servicios is null or base_servicios >= 0)
      and (comision_servicios is null or comision_servicios >= 0)
      and (pct_participacion_servicios is null or (pct_participacion_servicios >= 0 and pct_participacion_servicios <= 1))
      -- todo o nada: o no hay componentes, o están los cuatro y SUMAN el total guardado (±0,01)
      and ((comision_programa is null and base_servicios is null and pct_participacion_servicios is null and comision_servicios is null)
           or (comision_programa is not null and base_servicios is not null and pct_participacion_servicios is not null and comision_servicios is not null
               and comision_valor is not null and abs(comision_valor - (comision_programa + comision_servicios)) <= 0.01))
    );
  end if;
end $$;

-- c) Validación de la configuración guardada SIN el margen por servicio (el precio usa el MK del programa).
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
    select ps.servicio_id, ps.origen, s.id as sid, s.nombre, s.categoria, s.moneda as moneda_srv, s.proveedor_id, s.activo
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
    if r.proveedor_id is null then return format('«%s» no tiene proveedor en el catálogo de servicios.', r.nombre); end if;
    if upper(coalesce(r.moneda_srv, 'COP')) <> v_moneda then
      return format('«%s» está en %s y el programa en %s: no hay una regla de conversión definida para venderlo.', r.nombre, upper(coalesce(r.moneda_srv, 'COP')), v_moneda);
    end if;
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

-- Guardado atómico: la misma operación de la 368 (autoriza, serializa por programa, escribe, borra y valida el resultado) SIN margen. En un conflicto NO se toca `pct_mk`: el dato provisional se conserva.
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
  perform pg_advisory_xact_lock(hashtextextended('programa_servicios:' || p_programa_id::text, 0));
  perform 1 from public.programas where id = p_programa_id for share;
  if not found then raise exception 'Programa no encontrado.' using errcode = 'P0001'; end if;

  select count(*), count(distinct e->>'servicio_id') into v_n, v_distintos from jsonb_array_elements(p_filas) e;
  if v_n <> v_distintos then raise exception 'Hay un servicio repetido en la configuración.' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_array_elements(p_filas) e where jsonb_typeof(e) <> 'object' or nullif(e->>'servicio_id', '') is null) then
    raise exception 'La configuración de servicios no es válida.' using errcode = 'P0001';
  end if;

  insert into public.programa_servicios (programa_id, servicio_id, origen, modo, orden)
  select p_programa_id, (t.e->>'servicio_id')::bigint, coalesce(nullif(t.e->>'origen', ''), 'opcional'), coalesce(nullif(t.e->>'modo', ''), 'persona'), (t.ord - 1)::int
    from jsonb_array_elements(p_filas) with ordinality as t(e, ord)
  on conflict (programa_id, servicio_id) do update
    set origen = excluded.origen, modo = excluded.modo, orden = excluded.orden;   -- pct_mk (provisional de la 367) NO se toca

  delete from public.programa_servicios
   where programa_id = p_programa_id
     and servicio_id <> all (array(select (e->>'servicio_id')::bigint from jsonb_array_elements(p_filas) e));

  v_err := public.programa_servicios_validar(p_programa_id);
  if v_err is not null then raise exception '%', v_err using errcode = 'P0001'; end if;
end
$fn$;
revoke all on function public.programa_guardar_servicios(bigint, jsonb) from public, anon;
grant execute on function public.programa_guardar_servicios(bigint, jsonb) to authenticated;

-- d) Registro de la comisión con DOS componentes (sobrecarga de 11 parámetros; la de 8 de la 361 sigue igual).
create or replace function public.registrar_comision_b2b_programa(
  p_numero                       text,
  p_actor                        uuid,
  p_aliado_id                    bigint,
  p_programa_id                  bigint,
  p_base                         numeric,
  p_pct_proveedor                numeric,
  p_pct_participacion            numeric,
  p_importe                      numeric,   -- TOTAL: comisión del programa + participación en los servicios
  p_ganancia_servicios           numeric,
  p_pct_participacion_servicios  numeric,
  p_comision_servicios           numeric
) returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol text; v_tenant_actor text; v_aliado_actor bigint;
  v public.ventas; a public.aliados;
  v_decimales int; v_com_programa numeric; v_com_servicios numeric; v_id bigint;
begin
  select u.rol::text, u.tenant, u.aliado_id into v_rol, v_tenant_actor, v_aliado_actor
    from public.usuarios u where u.id = p_actor and u.activo;
  if v_rol is null or v_rol not in ('superadmin','gerencia','administracion','operaciones','venta','agencia','freelance') then
    raise exception 'No autorizado para registrar la comisión de la reserva.' using errcode = '42501';
  end if;
  select * into v from public.ventas where numero_contrato = p_numero for update;
  if not found then raise exception 'El contrato % no existe.', p_numero using errcode = 'P0001'; end if;
  if v_rol <> 'superadmin' and v_tenant_actor is distinct from v.tenant then
    raise exception 'No autorizado para el contrato %.', p_numero using errcode = '42501';
  end if;
  if v_rol in ('agencia','freelance') and v_aliado_actor is distinct from p_aliado_id then
    raise exception 'No puedes registrar la comisión de otro aliado.' using errcode = '42501';
  end if;
  if v.financiero_estado is distinct from 'pendiente' or v.financiero_actualizado_en < now() - interval '5 minutes' then
    raise exception 'La comisión de reserva solo se registra mientras se crea el contrato %.', p_numero using errcode = 'P0001';
  end if;
  if v.tipo_asesor not in ('agencia','freelance') then raise exception 'El contrato % no es una venta B2B.', p_numero using errcode = 'P0001'; end if;
  if v.aliado_id is distinct from p_aliado_id then raise exception 'El aliado no coincide con el de la venta %.', p_numero using errcode = 'P0001'; end if;
  select * into a from public.aliados where id = p_aliado_id;
  if not found then raise exception 'El aliado % no existe.', p_aliado_id using errcode = 'P0001'; end if;
  if a.tipo is not null and a.tipo <> v.tipo_asesor then raise exception 'El aliado es de tipo %, la venta es %.', a.tipo, v.tipo_asesor using errcode = 'P0001'; end if;
  if exists (select 1 from public.aliados_b2b b where b.numero_contrato = p_numero) then raise exception 'El contrato % ya tiene comisión B2B.', p_numero using errcode = '23505'; end if;

  if p_base is not null and p_base < 0 then raise exception 'La base comisionable no puede ser negativa.' using errcode = 'P0001'; end if;
  if p_base is null and coalesce(p_pct_proveedor, 0) > 0 and coalesce(p_pct_participacion, 0) > 0 then
    raise exception 'No hay una base comisionable verificable del proveedor para registrar la comisión del contrato %.', p_numero using errcode = 'P0001';
  end if;
  if coalesce(p_ganancia_servicios, 0) < 0 or p_pct_participacion_servicios is null or p_pct_participacion_servicios < 0 or p_pct_participacion_servicios > 1 then
    raise exception 'La ganancia de los servicios o su participación no son válidas.' using errcode = 'P0001';
  end if;

  v_decimales := case when upper(coalesce(v.moneda, '')) = 'USD' then 2 else 0 end;
  -- DOS cálculos con DOS bases distintas: (1) base comisionable del proveedor × % del proveedor × participación; (2) ganancia de los servicios × participación del aliado en esa ganancia.
  v_com_programa  := round(coalesce(p_base, 0) * (coalesce(p_pct_proveedor, 0) / 100) * coalesce(p_pct_participacion, 0), v_decimales);
  v_com_servicios := round(coalesce(p_ganancia_servicios, 0) * p_pct_participacion_servicios, v_decimales);
  if round(coalesce(p_comision_servicios, -1), v_decimales) is distinct from v_com_servicios then
    raise exception 'La comisión de los servicios (%) no coincide con la calculada (%).', p_comision_servicios, v_com_servicios using errcode = 'P0001';
  end if;
  if round(coalesce(p_importe, -1), v_decimales) is distinct from (v_com_programa + v_com_servicios) then
    raise exception 'El importe de la comisión (%) no coincide con el calculado (%).', p_importe, v_com_programa + v_com_servicios using errcode = 'P0001';
  end if;

  insert into public.aliados_b2b (
    numero_contrato, tenant, aliado, nit, tipo_aliado, aliado_id,
    precio_venta, base_comision, base_explicita, pct_comision, comision_valor,
    programa_id, programa_pct_proveedor, programa_pct_participacion,
    comision_programa, base_servicios, pct_participacion_servicios, comision_servicios,
    recobro_total, pct_recobro_aliado, aplica_retencion, pct_retencion,
    estado, descontada_en_precio
  ) values (
    v.numero_contrato, v.tenant, a.nombre, a.nit, v.tipo_asesor, a.id,
    coalesce(v.precio_venta, 0), coalesce(p_base, 0), true,
    round(coalesce(p_pct_proveedor, 0) / 100 * coalesce(p_pct_participacion, 0), 6), v_com_programa + v_com_servicios,
    p_programa_id, p_pct_proveedor, p_pct_participacion,
    v_com_programa, coalesce(p_ganancia_servicios, 0), p_pct_participacion_servicios, v_com_servicios,
    0, 0, coalesce(a.aplica_retencion, false), coalesce(a.pct_retencion, 0),
    case when v.modo_compra = 'neta' then 'pagada' else 'pendiente' end,
    v.modo_compra = 'neta'
  ) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.registrar_comision_b2b_programa(text, uuid, bigint, bigint, numeric, numeric, numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.registrar_comision_b2b_programa(text, uuid, bigint, bigint, numeric, numeric, numeric, numeric, numeric, numeric, numeric) to service_role;

-- Venta B2B atómica con la participación en los servicios (sobrecarga de 13 parámetros SIN valores por defecto: una llamada de 11 parámetros sigue yendo a la función de la 361).
create or replace function public.programa_crear_venta_b2b_atomica(
  p_tenant                      text,
  p_actor                       uuid,
  p_programa_id                 bigint,
  p_aliado_id                   bigint,
  p_base                        numeric,
  p_moneda                      text,
  p_moneda_confirmada           text,
  p_importe_confirmado          numeric,    -- TOTAL que el aliado vio: comisión del programa + participación en los servicios
  p_modo_compra                 text,
  p_precio_venta_pvp            numeric,    -- PVP TOTAL: precio base del programa + venta de los servicios
  p_venta                       jsonb,
  p_ganancia_servicios          numeric,    -- ganancia de los servicios ANTES de la participación (venta − costo − fee bancario)
  p_pct_participacion_servicios numeric     -- participación del aliado en esa ganancia (0,5 confirmado por el dueño)
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol text; v_tenant_actor text; v_aliado_actor bigint;
  v_prog public.programas; v_aliado public.aliados;
  v_pct_proveedor numeric; v_pct_proveedor_persistir numeric; v_aviso_interno text; v_pct_participacion numeric;
  v_base numeric; v_importe_programa numeric; v_importe_servicios numeric; v_importe numeric; v_decimales int;
  v_numero text; v_token uuid; v_precio_final numeric; v_comision_estado text; v_com_id bigint;
begin
  select u.rol::text, u.tenant, u.aliado_id into v_rol, v_tenant_actor, v_aliado_actor
    from public.usuarios u where u.id = p_actor and u.activo;
  if v_rol is null or v_rol not in ('superadmin','gerencia','administracion','operaciones','venta','agencia','freelance') then
    raise exception 'No autorizado para crear la reserva B2B del programa.' using errcode = '42501';
  end if;
  if v_rol <> 'superadmin' and v_tenant_actor is distinct from p_tenant then
    raise exception 'No autorizado para crear la reserva B2B del programa en la agencia %.', p_tenant using errcode = '42501';
  end if;
  if v_rol in ('agencia','freelance') and v_aliado_actor is distinct from p_aliado_id then
    raise exception 'No puedes crear una reserva B2B para otro aliado.' using errcode = '42501';
  end if;
  if p_modo_compra not in ('comisionable', 'neta') then raise exception 'Modo de compra B2B inválido.' using errcode = 'P0001'; end if;
  if p_base is not null and p_base < 0 then raise exception 'La base comisionable no puede ser negativa.' using errcode = 'P0001'; end if;
  if coalesce(p_ganancia_servicios, 0) < 0 or p_pct_participacion_servicios is null or p_pct_participacion_servicios < 0 or p_pct_participacion_servicios > 1 then
    raise exception 'La ganancia de los servicios o su participación no son válidas.' using errcode = 'P0001';
  end if;

  select * into v_prog from public.programas where id = p_programa_id for update;
  if not found then raise exception 'El programa % no existe.', p_programa_id using errcode = 'P0001'; end if;
  select * into v_aliado from public.aliados where id = p_aliado_id;
  if not found then raise exception 'El aliado % no existe.', p_aliado_id using errcode = 'P0001'; end if;

  if v_prog.regla_comisionable_pct_comision is null then
    if v_prog.modo_precio = 'categoria' then
      v_pct_proveedor := 0; v_pct_proveedor_persistir := null; v_aviso_interno := 'Configura la comisión del proveedor para este programa.';
    else
      raise exception 'Configura la comisión del proveedor para este programa.' using errcode = 'P0001';
    end if;
  else
    v_pct_proveedor := v_prog.regla_comisionable_pct_comision; v_pct_proveedor_persistir := v_pct_proveedor; v_aviso_interno := null;
  end if;
  v_pct_participacion := coalesce(v_prog.pct_participacion_b2b, 0.5);

  if p_base is null and v_pct_proveedor > 0 and v_pct_participacion > 0 then
    raise exception 'No hay una base comisionable verificable del proveedor para esta selección: carga la tarifa del proveedor o configura 0%% si el proveedor no paga comisión.' using errcode = 'P0001';
  end if;
  v_base := coalesce(p_base, 0);

  v_decimales := case when upper(coalesce(p_moneda, '')) = 'USD' then 2 else 0 end;
  v_importe_programa  := round(v_base * (v_pct_proveedor / 100) * v_pct_participacion, v_decimales);
  v_importe_servicios := round(coalesce(p_ganancia_servicios, 0) * p_pct_participacion_servicios, v_decimales);
  v_importe := v_importe_programa + v_importe_servicios;

  if v_prog.moneda is distinct from p_moneda
     or p_moneda_confirmada is distinct from v_prog.moneda
     or p_importe_confirmado is null
     or round(p_importe_confirmado, v_decimales) is distinct from v_importe then
    return jsonb_build_object('ok', false, 'pct_proveedor', v_pct_proveedor, 'pct_participacion', v_pct_participacion, 'importe', v_importe,
                              'importe_programa', v_importe_programa, 'importe_servicios', v_importe_servicios, 'moneda', v_prog.moneda, 'aviso_interno', v_aviso_interno);
  end if;

  v_comision_estado := case when p_modo_compra = 'neta' then 'descontada' else 'pendiente' end;
  v_precio_final := case when p_modo_compra = 'neta'
    then greatest(0, round(coalesce(p_precio_venta_pvp, 0) - v_importe, v_decimales))   -- NETO: se descuenta la comisión TOTAL (programa + servicios)
    else coalesce(p_precio_venta_pvp, 0)                                                  -- PVP: se cobra todo; la comisión queda pendiente
  end;

  select r.numero, r.token into v_numero, v_token from public.reservar_numero_contrato(p_tenant) r;

  insert into public.ventas (
    numero_contrato, reserva_token, contrato_uid, tenant,
    cliente, cliente_documento, cliente_tipo_documento, cliente_telefono, cliente_email, cliente_direccion,
    titular_nombre, titular_documento, titular_tipo_documento, titular_telefono, titular_email,
    destino, tipo_paquete, moneda, fecha_salida, fecha_regreso, pax, hotel, precio_venta, estado, canal, tipo_asesor,
    agencia_nombre, freelance_nombre, agencia_asesor, aliado_id, modo_compra, comision_b2b, comision_estado,
    plazo, asesor_firma_nombre, plan_nombre, financiero_estado, impuesto
  ) values (
    v_numero, v_token, (p_venta->>'contrato_uid')::uuid, p_tenant,
    p_venta->>'cliente', p_venta->>'cliente_documento', p_venta->>'cliente_tipo_documento', p_venta->>'cliente_telefono', p_venta->>'cliente_email', p_venta->>'cliente_direccion',
    p_venta->>'titular_nombre', p_venta->>'titular_documento', p_venta->>'titular_tipo_documento', p_venta->>'titular_telefono', p_venta->>'titular_email',
    p_venta->>'destino', 'programa', p_moneda, (p_venta->>'fecha_salida')::date, nullif(p_venta->>'fecha_regreso', '')::date,
    nullif(p_venta->>'pax', '')::numeric, p_venta->>'hotel', v_precio_final, 'pendiente', p_venta->>'canal', p_venta->>'tipo_asesor',
    p_venta->>'agencia_nombre', p_venta->>'freelance_nombre', p_venta->>'agencia_asesor', p_aliado_id, p_modo_compra, v_importe, v_comision_estado,
    nullif(p_venta->>'plazo', '')::date, p_venta->>'asesor_firma_nombre', p_venta->>'plan_nombre', 'pendiente', coalesce(nullif(p_venta->>'impuesto', '')::numeric, 0)
  );

  select public.registrar_comision_b2b_programa(v_numero, p_actor, p_aliado_id, p_programa_id, p_base, v_pct_proveedor_persistir, v_pct_participacion, v_importe,
                                                p_ganancia_servicios, p_pct_participacion_servicios, v_importe_servicios) into v_com_id;

  if v_aviso_interno is not null then
    insert into public.avisos (usuario_id, tipo, numero_contrato)
      select d.usuario_id, 'programa_comision_sin_configurar', v_numero from public.f281_destinatarios(v_numero, p_actor) d;
  end if;

  return jsonb_build_object('ok', true, 'numero', v_numero, 'token', v_token, 'comision_id', v_com_id, 'pct_proveedor', v_pct_proveedor, 'pct_participacion', v_pct_participacion,
                            'importe', v_importe, 'importe_programa', v_importe_programa, 'importe_servicios', v_importe_servicios, 'precio_venta', v_precio_final, 'aviso_interno', v_aviso_interno);
end;
$$;
revoke all on function public.programa_crear_venta_b2b_atomica(text, uuid, bigint, bigint, numeric, text, text, numeric, text, numeric, jsonb, numeric, numeric) from public, anon, authenticated;
grant execute on function public.programa_crear_venta_b2b_atomica(text, uuid, bigint, bigint, numeric, text, text, numeric, text, numeric, jsonb, numeric, numeric) to service_role;

commit;
