-- ─────────────────────────────────────────────────────────────────────────
-- 361 · Comisión B2B de Programas — actor/tenant explícitos y evidencia de base (PR #461)
--
-- POR QUÉ UNA MIGRACIÓN NUEVA (y no editar la 355)
--   La 355 ya vive en el historial de este PR y puede estar aplicada en la
--   base del dueño. Una migración aplicada es inmutable: se corrige con una
--   posterior que reemplaza las dos funciones (mismas firmas, mismos GRANT),
--   así funciona igual si la 355 corrió o si se aplica por primera vez justo
--   antes de esta. Orden: preflight_361 → esta migración → postcheck_361 →
--   despliegue del código.
--
-- QUÉ CORRIGE (hallazgos reproducidos en PostgreSQL real, ver
-- supabase/scripts/test_461_comision_programa_rpc.sh)
--   1. Aislamiento por agencia del ACTOR.
--      `programa_crear_venta_b2b_atomica` leía el tenant del actor
--      (`v_tenant_actor`) y NUNCA lo comparaba con `p_tenant`: un
--      administrador de una agencia podía numerar y crear un contrato en la
--      otra. Ahora, salvo superadmin (alcance global), el tenant del actor debe
--      ser exactamente `p_tenant`.
--      `registrar_comision_b2b_programa` validaba con
--      `puede_ver_tenant_cotizacion(v.tenant)`, que se apoya en `mi_rol()` /
--      `mi_tenant()` — o sea en `auth.uid()` del JWT de la sesión. La RPC corre
--      como `service_role` SIN JWT: `mi_rol()` es NULL, el helper devuelve NULL
--      y `if not NULL then raise` NO levanta la excepción (NULL no es verdadero):
--      el candado quedaba abierto en silencio. Ahora el actor (`p_actor`, ya
--      resuelto por el servidor) se valida con su propio rol/tenant/aliado,
--      igual que la función atómica que la invoca.
--   2. Evidencia de base comisionable.
--      El servidor convertía "sin base verificable" (null) en 0 antes de llamar
--      a la RPC, así que un % del proveedor > 0 con base desconocida quedaba
--      aprobado como comisión $0. Ahora la RPC recibe `p_base` null cuando no
--      hay evidencia y la RECHAZA si el % del proveedor y el de participación
--      son > 0; con 0% explícito (o participación 0) la base no importa y se
--      guarda 0. Una base negativa se rechaza siempre. Nunca se infiere la base
--      del PVP con markup.
--   3. `registrar_comision_b2b_programa`, llamada directa: además de lo anterior,
--      un agencia/freelance solo puede registrar para SU aliado (defensa en
--      profundidad, igual que la función atómica).
--
-- QUÉ NO CAMBIA: firmas, nombres de parámetros, GRANT (solo `service_role`),
-- fórmula de la comisión, comparación de términos confirmados (moneda incluida),
-- lock de `programas`, orden numerar→insertar→registrar, aviso de la excepción
-- de matriz, `registrar_comision_b2b_reserva` (205), `reservar_numero_contrato`.
-- Sin datos: no hay UPDATE/INSERT sobre filas existentes.
-- ─────────────────────────────────────────────────────────────────────────

begin;

do $$
begin
  if to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)') is null
     or to_regprocedure('public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)') is null then
    raise exception '361: faltan las funciones de la 355. Aplicar la 355 antes.';
  end if;
end $$;

create or replace function public.programa_crear_venta_b2b_atomica(
  p_tenant             text,
  p_actor              uuid,
  p_programa_id        bigint,
  p_aliado_id          bigint,
  p_base               numeric,
  p_moneda             text,
  p_moneda_confirmada  text,
  p_importe_confirmado numeric,
  p_modo_compra        text,
  p_precio_venta_pvp   numeric,
  p_venta              jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol               text;
  v_tenant_actor       text;
  v_aliado_actor       bigint;
  v_prog              public.programas;
  v_aliado            public.aliados;
  v_pct_proveedor     numeric;
  v_pct_proveedor_persistir numeric;
  v_aviso_interno     text;
  v_pct_participacion numeric;
  v_base              numeric;
  v_importe           numeric;
  v_decimales         int;
  v_numero            text;
  v_token             uuid;
  v_precio_final      numeric;
  v_comision_estado   text;
  v_com_id            bigint;
begin
  select u.rol::text, u.tenant, u.aliado_id into v_rol, v_tenant_actor, v_aliado_actor
    from public.usuarios u where u.id = p_actor and u.activo;
  if v_rol is null or v_rol not in ('superadmin','gerencia','administracion','operaciones','venta','agencia','freelance') then
    raise exception 'No autorizado para crear la reserva B2B del programa.' using errcode = '42501';
  end if;
  -- 361: aislamiento por agencia. Solo superadmin tiene alcance global; cualquier
  -- otro actor solo numera/crea en SU agencia (p_tenant llega del servidor, nunca del navegador).
  if v_rol <> 'superadmin' and v_tenant_actor is distinct from p_tenant then
    raise exception 'No autorizado para crear la reserva B2B del programa en la agencia %.', p_tenant using errcode = '42501';
  end if;
  if v_rol in ('agencia','freelance') and v_aliado_actor is distinct from p_aliado_id then
    raise exception 'No puedes crear una reserva B2B para otro aliado.' using errcode = '42501';
  end if;
  if p_modo_compra not in ('comisionable', 'neta') then
    raise exception 'Modo de compra B2B inválido.' using errcode = 'P0001';
  end if;
  if p_base is not null and p_base < 0 then
    raise exception 'La base comisionable no puede ser negativa.' using errcode = 'P0001';
  end if;

  select * into v_prog from public.programas where id = p_programa_id for update;
  if not found then
    raise exception 'El programa % no existe.', p_programa_id using errcode = 'P0001';
  end if;

  select * into v_aliado from public.aliados where id = p_aliado_id;
  if not found then
    raise exception 'El aliado % no existe.', p_aliado_id using errcode = 'P0001';
  end if;

  if v_prog.regla_comisionable_pct_comision is null then
    if v_prog.modo_precio = 'categoria' then
      v_pct_proveedor := 0;
      v_pct_proveedor_persistir := null;
      v_aviso_interno := 'Configura la comisión del proveedor para este programa.';
    else
      raise exception 'Configura la comisión del proveedor para este programa.' using errcode = 'P0001';
    end if;
  else
    v_pct_proveedor := v_prog.regla_comisionable_pct_comision;
    v_pct_proveedor_persistir := v_pct_proveedor;
    v_aviso_interno := null;
  end if;
  v_pct_participacion := coalesce(v_prog.pct_participacion_b2b, 0.5);

  -- 361: evidencia de base. `p_base is null` = el servidor NO encontró una base
  -- verificable del proveedor (≠ base 0 calculada). Con comisión posible (% del
  -- proveedor > 0 y participación > 0) no se aprueba un $0 silencioso ni se infiere
  -- la base del PVP: se rechaza. Con 0% explícito o participación 0 la base es irrelevante.
  if p_base is null and v_pct_proveedor > 0 and v_pct_participacion > 0 then
    raise exception 'No hay una base comisionable verificable del proveedor para esta selección: carga la tarifa del proveedor o configura 0%% si el proveedor no paga comisión.' using errcode = 'P0001';
  end if;
  v_base := coalesce(p_base, 0);

  v_decimales := case when upper(coalesce(p_moneda, '')) = 'USD' then 2 else 0 end;
  v_importe := round(v_base * (v_pct_proveedor / 100) * v_pct_participacion, v_decimales);

  if v_prog.moneda is distinct from p_moneda
     or p_moneda_confirmada is distinct from v_prog.moneda
     or p_importe_confirmado is null
     or round(p_importe_confirmado, v_decimales) is distinct from v_importe then
    return jsonb_build_object(
      'ok', false,
      'pct_proveedor', v_pct_proveedor,
      'pct_participacion', v_pct_participacion,
      'importe', v_importe,
      'moneda', v_prog.moneda,
      'aviso_interno', v_aviso_interno
    );
  end if;

  v_comision_estado := case when p_modo_compra = 'neta' then 'descontada' else 'pendiente' end;
  v_precio_final := case when p_modo_compra = 'neta'
    then greatest(0, round(coalesce(p_precio_venta_pvp, 0) - v_importe, v_decimales))
    else coalesce(p_precio_venta_pvp, 0)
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

  select public.registrar_comision_b2b_programa(v_numero, p_actor, p_aliado_id, p_programa_id, p_base, v_pct_proveedor_persistir, v_pct_participacion, v_importe) into v_com_id;

  if v_aviso_interno is not null then
    insert into public.avisos (usuario_id, tipo, numero_contrato)
      select d.usuario_id, 'programa_comision_sin_configurar', v_numero from public.f281_destinatarios(v_numero, p_actor) d;
  end if;

  return jsonb_build_object(
    'ok', true,
    'numero', v_numero,
    'token', v_token,
    'comision_id', v_com_id,
    'pct_proveedor', v_pct_proveedor,
    'pct_participacion', v_pct_participacion,
    'importe', v_importe,
    'precio_venta', v_precio_final,
    'aviso_interno', v_aviso_interno
  );
end;
$$;

revoke all on function public.programa_crear_venta_b2b_atomica(text, uuid, bigint, bigint, numeric, text, text, numeric, text, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.programa_crear_venta_b2b_atomica(text, uuid, bigint, bigint, numeric, text, text, numeric, text, numeric, jsonb) to service_role;

create or replace function public.registrar_comision_b2b_programa(
  p_numero             text,
  p_actor              uuid,
  p_aliado_id          bigint,
  p_programa_id        bigint,
  p_base               numeric,
  p_pct_proveedor      numeric,
  p_pct_participacion  numeric,
  p_importe            numeric
) returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol          text;
  v_tenant_actor text;
  v_aliado_actor bigint;
  v          public.ventas;
  a          public.aliados;
  v_decimales int;
  v_fresco   numeric;
  v_id       bigint;
begin
  select u.rol::text, u.tenant, u.aliado_id into v_rol, v_tenant_actor, v_aliado_actor
    from public.usuarios u where u.id = p_actor and u.activo;
  if v_rol is null or v_rol not in ('superadmin','gerencia','administracion','operaciones','venta','agencia','freelance') then
    raise exception 'No autorizado para registrar la comisión de la reserva.' using errcode = '42501';
  end if;

  select * into v from public.ventas where numero_contrato = p_numero for update;
  if not found then
    raise exception 'El contrato % no existe.', p_numero using errcode = 'P0001';
  end if;
  -- 361: el tenant se valida con el ACTOR explícito. La versión 355 llamaba a
  -- un helper de tenant basado en sesión (mi_rol()/mi_tenant()), que lee el JWT de la sesión: bajo service_role
  -- devuelve NULL y `if not NULL` no levanta nada (candado abierto en silencio).
  if v_rol <> 'superadmin' and v_tenant_actor is distinct from v.tenant then
    raise exception 'No autorizado para el contrato %.', p_numero using errcode = '42501';
  end if;
  if v_rol in ('agencia','freelance') and v_aliado_actor is distinct from p_aliado_id then
    raise exception 'No puedes registrar la comisión de otro aliado.' using errcode = '42501';
  end if;
  if v.financiero_estado is distinct from 'pendiente'
     or v.financiero_actualizado_en < now() - interval '5 minutes' then
    raise exception 'La comisión de reserva solo se registra mientras se crea el contrato %.', p_numero using errcode = 'P0001';
  end if;
  if v.tipo_asesor not in ('agencia','freelance') then
    raise exception 'El contrato % no es una venta B2B.', p_numero using errcode = 'P0001';
  end if;
  if v.aliado_id is distinct from p_aliado_id then
    raise exception 'El aliado no coincide con el de la venta %.', p_numero using errcode = 'P0001';
  end if;

  select * into a from public.aliados where id = p_aliado_id;
  if not found then
    raise exception 'El aliado % no existe.', p_aliado_id using errcode = 'P0001';
  end if;
  if a.tipo is not null and a.tipo <> v.tipo_asesor then
    raise exception 'El aliado es de tipo %, la venta es %.', a.tipo, v.tipo_asesor using errcode = 'P0001';
  end if;

  if exists (select 1 from public.aliados_b2b b where b.numero_contrato = p_numero) then
    raise exception 'El contrato % ya tiene comisión B2B.', p_numero using errcode = '23505';
  end if;

  -- 361: sin evidencia de base (null) solo es válido si la comisión es 0 por decisión
  -- explícita (0% del proveedor o participación 0); nunca un $0 por dato faltante.
  if p_base is not null and p_base < 0 then
    raise exception 'La base comisionable no puede ser negativa.' using errcode = 'P0001';
  end if;
  if p_base is null and coalesce(p_pct_proveedor, 0) > 0 and coalesce(p_pct_participacion, 0) > 0 then
    raise exception 'No hay una base comisionable verificable del proveedor para registrar la comisión del contrato %.', p_numero using errcode = 'P0001';
  end if;

  v_decimales := case when upper(coalesce(v.moneda, '')) = 'USD' then 2 else 0 end;
  v_fresco := round(coalesce(p_base, 0) * (coalesce(p_pct_proveedor, 0) / 100) * coalesce(p_pct_participacion, 0), v_decimales);
  if round(coalesce(p_importe, -1), v_decimales) is distinct from v_fresco then
    raise exception 'El importe de la comisión del programa (%) no coincide con el calculado (%).', p_importe, v_fresco using errcode = 'P0001';
  end if;

  insert into public.aliados_b2b (
    numero_contrato, tenant, aliado, nit, tipo_aliado, aliado_id,
    precio_venta, base_comision, base_explicita, pct_comision, comision_valor,
    programa_id, programa_pct_proveedor, programa_pct_participacion,
    recobro_total, pct_recobro_aliado, aplica_retencion, pct_retencion,
    estado, descontada_en_precio
  ) values (
    v.numero_contrato, v.tenant, a.nombre, a.nit, v.tipo_asesor, a.id,
    coalesce(v.precio_venta, 0), coalesce(p_base, 0), true,
    round(coalesce(p_pct_proveedor, 0) / 100 * coalesce(p_pct_participacion, 0), 6), v_fresco,
    p_programa_id, p_pct_proveedor, p_pct_participacion,
    0, 0, coalesce(a.aplica_retencion, false), coalesce(a.pct_retencion, 0),
    case when v.modo_compra = 'neta' then 'pagada' else 'pendiente' end,
    v.modo_compra = 'neta'
  ) returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.registrar_comision_b2b_programa(text, uuid, bigint, bigint, numeric, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.registrar_comision_b2b_programa(text, uuid, bigint, bigint, numeric, numeric, numeric, numeric) to service_role;

commit;
