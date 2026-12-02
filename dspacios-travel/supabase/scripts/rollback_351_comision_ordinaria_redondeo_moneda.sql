-- Rollback de la 351 (comisión ordinaria B2B por moneda). Restaura byte a byte las definiciones de la
-- 305 (registrar_comision_b2b_reserva), 286 (p97_priv.importes/insertar_version, CHECK acuerdo97_ordinaria,
-- p50_priv.calcular), p97_priv.aplicar, y 206 (aplicar_neto_contrato_manual); elimina el helper
-- p97_priv.redondear_ordinaria y la columna `redondeo_regla` de `comision_plan`.
--
-- ⚠️ LÍMITE REAL, VERIFICADO (no hipotético) en PostgreSQL local (PGlite), ejecutando este mismo script
-- después de aplicar la 351 y sellar UN plan nuevo en USD al centavo (ej. comisión 30,50): el `ALTER TABLE
-- ... ADD CONSTRAINT acuerdo97_ordinaria` de abajo (la fórmula VIEJA, siempre al peso/unidad entera, sin
-- `moneda` ni `redondeo_regla`) FALLA con el error real de Postgres:
--   "check constraint "acuerdo97_ordinaria" of relation "comision_plan" is violated by some row"
-- (esa fila con comisión 30,50 no cuadra con `round(base_comision * pct_comision)` = 30). Esto es CORRECTO
-- y a propósito: todo el rollback va en UNA transacción (`begin`/`commit`), así que ese fallo deshace el
-- script COMPLETO — no hay un estado a medias ni un acuerdo sellado alterado. Si para el momento de correr
-- este rollback ya existen planes NUEVOS sellados en USD al centavo (`redondeo_regla = 'actual'` con una
-- comisión que no sea un número entero de dólares), el rollback NO PUEDE aplicarse sin alterar esos importes
-- ya sellados — y este script, deliberadamente, NO inventa una forma de forzarlo (no trunca, no redondea,
-- no borra esas filas): se detiene y dice exactamente cuál es el conflicto. Resolverlo es una decisión del
-- dueño, no una que este script deba tomar solo — las opciones reales son: (a) no hacer rollback de la 351 y
-- en cambio corregir hacia adelante, (b) migrar esas filas a mano a una regla aceptable antes de intentarlo
-- (lo que SÍ altera lo sellado, con conocimiento y aprobación expresa), o (c) rehacer el CHECK del rollback
-- para que acepte ambas reglas (en la práctica, no deshacer la 351 del todo). Si no existe ningún plan nuevo
-- en USD al centavo todavía, el rollback se aplica limpio (verificado también: sin esa fila, la validación
-- del CHECK viejo no tiene nada que rechazar).
begin;

alter table public.comision_plan drop constraint if exists acuerdo97_ordinaria;
alter table public.comision_plan add constraint acuerdo97_ordinaria check (comision_ordinaria = round(base_comision * pct_comision));
alter table public.comision_plan drop constraint if exists comision_plan_redondeo_regla_check;
alter table public.comision_plan drop column if exists redondeo_regla;
drop table if exists public.corte_regla_ordinaria;

create or replace function p97_priv.importes(p_cot bigint, p_aliado bigint, p_bnc numeric)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  c public.cotizaciones; a public.aliados;
  v_tipo text; v_param numeric; v_pct numeric; v_origen text;
  v_pvp numeric; v_rec numeric; v_rec_ali numeric; v_base numeric; v_ord numeric;
begin
  select * into c from public.cotizaciones where id = p_cot;
  if not found then raise exception 'ACUERDO_97: la cotización % no existe.', p_cot using errcode = 'P0001'; end if;
  if c.tipo is distinct from 'manual' or c.modo is distinct from 'simple' then
    raise exception 'ACUERDO_97: solo las cotizaciones dinámicas llevan este acuerdo.' using errcode = 'P0001';
  end if;
  v_tipo := coalesce(nullif(c.payload->>'tipoAsesor', ''), 'interno');
  if v_tipo not in ('agencia', 'freelance') then
    raise exception 'ACUERDO_97: la cotización no es B2B.' using errcode = 'P0001';
  end if;
  if c.moneda not in ('COP', 'USD') then raise exception 'ACUERDO_97: moneda de la cotización inválida (%).', c.moneda using errcode = 'P0001'; end if;
  select * into a from public.aliados where id = p_aliado;
  if not found then raise exception 'ACUERDO_97: el aliado % no existe en el catálogo.', p_aliado using errcode = 'P0001'; end if;
  if a.tipo is not null and lower(a.tipo) not like '%' || (case v_tipo when 'agencia' then 'agencia' else 'free' end) || '%' then
    raise exception 'ACUERDO_97: el aliado es de tipo %, la cotización es %.', a.tipo, v_tipo using errcode = 'P0001';
  end if;
  if p_bnc is null then
    raise exception 'ACUERDO_97: indica la base no comisionable (escribe 0 si no hay).' using errcode = 'P0001';
  end if;
  v_pvp := coalesce(c.precio_venta, 0);
  if v_pvp <= 0 then raise exception 'ACUERDO_97: la cotización no tiene total.' using errcode = 'P0001'; end if;
  if p_bnc < 0 or p_bnc > v_pvp then raise exception 'ACUERDO_97: la BNC debe estar entre 0 y el total (%).', v_pvp using errcode = 'P0001'; end if;
  v_rec := greatest(coalesce((c.payload->>'recobro')::numeric, 0), 0);
  v_rec_ali := least(greatest(coalesce((c.payload->>'recobroAliado')::numeric, 0), 0), v_rec);
  if v_rec_ali > 0 and round(v_rec * round(v_rec_ali / v_rec, 20), 2) is distinct from round(v_rec_ali, 2) then
    raise exception 'ACUERDO_97: la participación del aliado en el recobro (%) no se puede representar exactamente como porcentaje del recobro (%); ajusta los importes.', v_rec_ali, v_rec using errcode = 'P0001';
  end if;
  select pt.valor into v_param from public.parametros_tributarios pt
   where pt.parametro = case v_tipo when 'agencia' then 'COMISION_AGENCIA' else 'COMISION_FREELANCE' end;
  if a.pct_comision is not null then v_pct := a.pct_comision; v_origen := 'aliado';
  elsif v_param is not null then v_pct := v_param; v_origen := 'general';
  else v_pct := case v_tipo when 'agencia' then 0.12 else 0.11 end; v_origen := 'defecto'; end if;
  v_pct := round(v_pct, 4);
  v_base := greatest(v_pvp - p_bnc - case when v_rec_ali > 0 then v_rec else 0 end, 0);
  v_ord := round(v_base * v_pct);
  return jsonb_build_object('tenant', c.tenant, 'rev', c.economico_rev, 'tipo', v_tipo, 'moneda', c.moneda, 'pvp', v_pvp, 'bnc', p_bnc,
    'recobro', v_rec, 'recobro_aliado', v_rec_ali, 'base', v_base, 'pct', v_pct, 'origen', v_origen, 'ordinaria', v_ord, 'total', v_ord + v_rec_ali);
end $$;

create or replace function p97_priv.insertar_version(p_cot bigint, p_aliado bigint, p_bnc numeric, p_origen_fijo text, p_pct_fijo numeric, p_usuario uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare k jsonb; v_ver integer; v_pct numeric; v_origen text; v_base numeric; v_ord numeric;
begin
  k := p97_priv.importes(p_cot, p_aliado, p_bnc);
  v_pct := coalesce(p_pct_fijo, (k->>'pct')::numeric);
  v_origen := coalesce(p_origen_fijo, k->>'origen');
  v_base := (k->>'base')::numeric;
  v_ord := round(v_base * v_pct);
  select coalesce(max(version), 0) + 1 into v_ver from public.comision_plan where cotizacion_id = p_cot;
  insert into public.comision_plan (cotizacion_id, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda, pvp_total, bnc,
    recobro_total, recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado, creado_por_id)
  values (p_cot, v_ver, k->>'tenant', (k->>'rev')::int, p_aliado, k->>'tipo', k->>'moneda', (k->>'pvp')::numeric, p_bnc,
    (k->>'recobro')::numeric, (k->>'recobro_aliado')::numeric, v_base, v_pct, v_origen, v_ord, v_ord + (k->>'recobro_aliado')::numeric, p_usuario);
  return v_ver;
end $$;

create or replace function public.registrar_comision_b2b_reserva(p_numero text, p_aliado_id bigint)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol    text := public.mi_rol()::text;
  v        public.ventas;
  a        public.aliados;
  v_param  numeric;
  v_pct    numeric;
  v_bruto  numeric;
  v_base   numeric;
  v_id     bigint;
  v_origen text;
  v_ver    integer;
  v_rec    numeric;
  v_part   numeric;
begin
  if v_rol is null or v_rol not in ('superadmin','gerencia','administracion','operaciones','venta','agencia','freelance') then
    raise exception 'No autorizado para registrar la comisión de la reserva.' using errcode = '42501';
  end if;
  select * into v from public.ventas where numero_contrato = p_numero for update;
  if not found then
    raise exception 'El contrato % no existe.', p_numero using errcode = 'P0001';
  end if;
  if not public.puede_ver_tenant_cotizacion(v.tenant) then
    raise exception 'No autorizado para el contrato %.', p_numero using errcode = '42501';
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
  if v_rol in ('agencia','freelance')
     and (select u.aliado_id from public.usuarios u where u.id = auth.uid()) is distinct from p_aliado_id then
    raise exception 'Un aliado solo registra su propia comisión.' using errcode = '42501';
  end if;
  if exists (select 1 from public.aliados_b2b b where b.numero_contrato = p_numero)
     or exists (select 1 from public.comision_plan c where c.contrato_uid = v.contrato_uid) then
    raise exception 'El contrato % ya tiene comisión B2B.', p_numero using errcode = '23505';
  end if;

  select pt.valor into v_param from public.parametros_tributarios pt
   where pt.parametro = case when v.tipo_asesor = 'agencia' then 'COMISION_AGENCIA' else 'COMISION_FREELANCE' end;
  v_pct := coalesce(a.pct_comision, v_param, case when v.tipo_asesor = 'agencia' then 0.12 else 0.11 end);
  v_origen := case when a.pct_comision is not null then 'aliado' when v_param is not null then 'general' else 'defecto' end;
  v_rec  := greatest(coalesce(v.recobro_total, 0), 0);
  v_part := least(greatest(coalesce(v.recobro_aliado, 0), 0), v_rec);
  if coalesce(v.recobro_aliado, 0) > v_rec + 0.004 or coalesce(v.recobro_aliado, 0) < 0 or coalesce(v.recobro_total, 0) < 0 then
    raise exception 'El recobro de la venta % es inconsistente (participación %, recobro %).', p_numero, v.recobro_aliado, v.recobro_total using errcode = 'P0001';
  end if;
  if v_part > 0 and round(v_rec * round(v_part / v_rec, 20), 2) is distinct from round(v_part, 2) then
    raise exception 'La participación del aliado en el recobro (%) no se puede representar exactamente como porcentaje del recobro (%).', v_part, v_rec using errcode = 'P0001';
  end if;
  v_bruto := coalesce(v.precio_venta, 0) + case when v.modo_compra = 'neta' then coalesce(v.comision_b2b, 0) else 0 end;
  v_base  := greatest(0, v_bruto - coalesce(v.impuesto, 0) - case when v_part > 0 then v_rec else 0 end);
  if v.modo_compra in ('neta','comisionable')
     and abs(round(v_base * v_pct) + case when v.modo_compra = 'neta' then v_part else 0 end - coalesce(v.comision_b2b, -1000000)) > 1 then
    raise exception 'La comisión de la venta % (%) no coincide con la calculada (%).',
      p_numero, v.comision_b2b, round(v_base * v_pct) + case when v.modo_compra = 'neta' then v_part else 0 end using errcode = 'P0001';
  end if;

  if v.modo_compra = 'neta' or (not p97_priv.ciclo_activo() and v.estado is distinct from 'pendiente') then
    insert into public.aliados_b2b (
      numero_contrato, tenant, aliado, nit, tipo_aliado, aliado_id,
      precio_venta, base_comision, base_explicita, pct_comision,
      recobro_total, pct_recobro_aliado, aplica_retencion, pct_retencion,
      estado, descontada_en_precio
    ) values (
      v.numero_contrato, v.tenant, a.nombre, a.nit, v.tipo_asesor, a.id,
      v_bruto, v_base, true, v_pct,
      v_rec, case when v_rec > 0 then round(v_part / v_rec, 20) else 0 end, coalesce(a.aplica_retencion, false), coalesce(a.pct_retencion, 0),
      case when v.modo_compra = 'neta' then 'pagada' else 'pendiente' end,
      v.modo_compra = 'neta'
    ) returning id into v_id;
    return v_id;
  end if;

  perform p97_priv.exigir_dependencias();
  select coalesce(max(c.version), 0) + 1 into v_ver from public.comision_plan c where c.cotizacion_id is null and c.contrato_uid = v.contrato_uid;
  insert into public.comision_plan (cotizacion_id, numero_contrato, contrato_uid, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda, pvp_total, bnc, recobro_total,
                                    recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado, creado_por_id)
  values (null, p_numero, v.contrato_uid, v_ver, v.tenant, 0, a.id, v.tipo_asesor, coalesce(v.moneda, 'COP'), v_bruto, coalesce(v.impuesto, 0), v_rec, v_part,
          v_base, round(v_pct, 4), v_origen, round(v_base * round(v_pct, 4)), round(v_base * round(v_pct, 4)) + v_part, auth.uid())
  returning id into v_id;
  if v.estado in ('confirmado', 'activo') then perform p97_priv.materializar(p_numero, false); end if;
  return v_id;
end;
$$;

create or replace function public.aplicar_neto_contrato_manual(
  p_numero            text,
  p_aliado_id         bigint,
  p_comision_esperada numeric
)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol    text := public.mi_rol()::text;
  v        public.ventas;
  a        public.aliados;
  v_param  numeric;
  v_pct    numeric;
  v_bruto  numeric;
  v_base   numeric;
  v_com    numeric;
  v_id     bigint;
begin
  if v_rol is null or v_rol not in ('superadmin','gerencia','administracion','operaciones','venta') then
    raise exception 'No autorizado para registrar un contrato NETO.' using errcode = '42501';
  end if;

  select * into v from public.ventas where numero_contrato = p_numero for update;
  if not found then
    raise exception 'El contrato % no existe.', p_numero using errcode = 'P0001';
  end if;
  if not public.puede_ver_tenant(v.tenant) then
    raise exception 'No autorizado para el contrato %.', p_numero using errcode = '42501';
  end if;
  if v_rol = 'venta' and not public.soy_asesor_del_contrato(p_numero) then
    raise exception 'Solo puedes registrar en NETO tus propios contratos.' using errcode = '42501';
  end if;

  if v.created_at is null or v.created_at < now() - interval '5 minutes' then
    raise exception 'La modalidad NETO solo se registra al crear el contrato %.', p_numero using errcode = 'P0001';
  end if;
  if v.tipo_asesor is null or v.tipo_asesor not in ('agencia','freelance') then
    raise exception 'El contrato % no es una venta B2B.', p_numero using errcode = 'P0001';
  end if;
  if p_aliado_id is null or v.aliado_id is distinct from p_aliado_id then
    raise exception 'El aliado no coincide con el de la venta %.', p_numero using errcode = 'P0001';
  end if;
  if v.modo_compra is not null or v.comision_estado is not null or v.comision_b2b is not null then
    raise exception 'El contrato % ya tiene modalidad de compra.', p_numero using errcode = 'P0001';
  end if;
  if exists (select 1 from public.aliados_b2b b where b.numero_contrato = p_numero) then
    raise exception 'El contrato % ya tiene comisión B2B.', p_numero using errcode = '23505';
  end if;
  if exists (select 1 from public.abonos ab where ab.numero_contrato = p_numero) then
    raise exception 'El contrato % ya tiene abonos.', p_numero using errcode = 'P0001';
  end if;

  select * into a from public.aliados where id = p_aliado_id;
  if not found then
    raise exception 'El aliado % no existe.', p_aliado_id using errcode = 'P0001';
  end if;
  if a.tipo is not null and a.tipo <> v.tipo_asesor then
    raise exception 'El aliado es de tipo %, la venta es %.', a.tipo, v.tipo_asesor using errcode = 'P0001';
  end if;

  select pt.valor into v_param from public.parametros_tributarios pt
   where pt.parametro = case when v.tipo_asesor = 'agencia' then 'COMISION_AGENCIA' else 'COMISION_FREELANCE' end;
  v_pct   := coalesce(a.pct_comision, v_param, case when v.tipo_asesor = 'agencia' then 0.12 else 0.11 end);
  v_bruto := coalesce(v.precio_venta, 0);
  v_base  := greatest(0, v_bruto - coalesce(v.impuesto, 0));
  v_com   := round(v_base * v_pct);
  if v_bruto <= 0 then
    raise exception 'El contrato % no tiene precio de venta.', p_numero using errcode = 'P0001';
  end if;
  if p_comision_esperada is null or abs(v_com - p_comision_esperada) > 1 then
    raise exception 'La comisión del contrato % (%) no coincide con la calculada (%).',
      p_numero, p_comision_esperada, v_com using errcode = 'P0001';
  end if;

  update public.ventas
     set precio_venta    = v_bruto - v_com,
         modo_compra     = 'neta',
         comision_b2b    = v_com,
         comision_estado = 'descontada',
         updated_at      = now()
   where numero_contrato = p_numero;

  insert into public.aliados_b2b (
    numero_contrato, tenant, aliado, nit, tipo_aliado, aliado_id,
    precio_venta, base_comision, base_explicita, pct_comision,
    recobro_total, pct_recobro_aliado, aplica_retencion, pct_retencion,
    estado, descontada_en_precio
  ) values (
    v.numero_contrato, v.tenant, a.nombre, a.nit, v.tipo_asesor, a.id,
    v_bruto, v_base, true, v_pct,
    0, 0, coalesce(a.aplica_retencion, false), coalesce(a.pct_retencion, 0),
    'pagada', true
  ) returning id into v_id;
  return v_id;
end;
$$;

create or replace function p97_priv.aplicar(p_cot bigint, p_numero text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare u public.comision_plan; a public.aliados; v public.ventas;
begin
  select * into u from public.comision_plan where cotizacion_id = p_cot order by version desc limit 1;
  if not found then return; end if;
  select * into v from public.ventas where numero_contrato = p_numero for update;
  select * into a from public.aliados where id = u.aliado_id;
  if v.moneda is distinct from u.moneda or abs(coalesce(v.precio_venta, 0) - u.pvp_total) > 0.5 then
    raise exception 'ACUERDO_97: el contrato % no coincide con el plan (moneda o total).', p_numero using errcode = 'P0001';
  end if;
  if v.estado is not distinct from 'pendiente' or p97_priv.ciclo_activo() then perform p97_priv.exigir_dependencias(); end if;
  update public.ventas set aliado_id = a.id, tipo_asesor = u.tipo_asesor, updated_at = now() where numero_contrato = p_numero;
  if not exists (select 1 from public.comision_plan where contrato_uid = v.contrato_uid) then
    insert into public.comision_plan (cotizacion_id, numero_contrato, contrato_uid, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda, pvp_total, bnc, recobro_total,
                                      recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado, creado_por_id)
    select cotizacion_id, p_numero, v.contrato_uid, version + 1, tenant, economico_rev, aliado_id, tipo_asesor, moneda, pvp_total, bnc, recobro_total,
           recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado, creado_por_id
      from public.comision_plan where id = u.id;
  end if;
  if v.estado in ('confirmado', 'activo') then
    perform p97_priv.materializar(p_numero, true);
  else
    delete from public.aliados_b2b b
     where b.numero_contrato = p_numero and b.plan_id is null
       and not exists (select 1 from public.comision_b2b_pagos g where g.aliado_b2b_id = b.id);
  end if;
end $$;
revoke all on function p97_priv.aplicar(bigint, text) from public, anon, authenticated, service_role;
grant execute on function p97_priv.aplicar(bigint, text) to service_role;

create or replace function p50_priv.calcular(p_cot bigint, p_reconoce boolean, p_pct numeric, p_rec_ali numeric)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  c public.cotizaciones;
  v_precio bigint;
  v_t bigint := 0;
  v_r bigint;
  v_n bigint;
  v_rec_ali bigint;
  v_costos bigint;
  v_base bigint;
  v_ord bigint;
  v_part bigint;
  v_d bigint;
  v_neto bigint;
  v_suma_pesos bigint := 0;
  r record;
  i int;
  k int;
  n_rows int := 0;
  n_tick int := 0;
  v_ord_arr int[] := '{}';
  v_srv bigint[] := '{}';
  v_tip text[] := '{}';
  v_pvp bigint[] := '{}';
  v_pesos bigint[] := '{}';
  v_pos int[] := '{}';
  v_shares bigint[];
  v_desc bigint[];
  v_filas jsonb := '[]'::jsonb;
  v_excl boolean;
  v_nueva boolean;
begin
  select * into c from public.cotizaciones where id = p_cot;
  if not found then
    raise exception 'COMPARATIVA_DATOS: la cotización % no existe.', p_cot using errcode = 'P0001';
  end if;
  v_precio := round(coalesce(c.precio_venta, 0) * 100)::bigint;
  v_r := round(greatest(coalesce((c.payload->>'recobro')::numeric, 0), 0) * 100)::bigint;
  v_n := round(greatest(floor(coalesce((c.payload->>'ninos')::numeric, 0)), 0)
               * greatest(coalesce((c.payload->>'tarifaNino')::numeric, 0), 0) * 100)::bigint;
  v_rec_ali := least(round(greatest(coalesce(p_rec_ali, 0), 0) * 100)::bigint, v_r);
  v_nueva := p97_priv.es_posterior_al_corte(p_cot);
  v_excl := coalesce(p_reconoce, false) and (not v_nueva or v_rec_ali > 0);
  select coalesce(sum(round(coalesce(s.costo_neto, 0) * 100)), 0)::bigint into v_costos
    from public.cotizacion_servicios s where s.cotizacion_id = p_cot;

  for r in
    select (row_number() over (order by s.orden, s.id) - 1)::int as ord, s.id as sid, s.tipo_servicio as tip,
           round(s.valor * 100)::bigint as v
      from public.cotizacion_servicios s
     where s.cotizacion_id = p_cot and coalesce(s.valor, 0) > 0
     order by s.orden, s.id
  loop
    n_rows := n_rows + 1;
    v_ord_arr := v_ord_arr || r.ord;
    v_srv := v_srv || r.sid;
    v_tip := v_tip || r.tip;
    v_pvp := v_pvp || r.v;
    if r.tip = 'aereo' then
      v_t := v_t + r.v;
      n_tick := n_tick + 1;
    end if;
  end loop;

  for i in 1..n_rows loop
    if v_tip[i] <> 'aereo' then
      v_pesos := v_pesos || v_pvp[i];
      v_pos := v_pos || i;
    end if;
  end loop;
  if v_n > 0 then
    v_pesos := v_pesos || v_n;
    v_pos := v_pos || 0;
  end if;
  if not v_excl and v_r > 0 then
    v_pesos := v_pesos || v_r;
    v_pos := v_pos || (-1);
  end if;
  for i in 1..coalesce(array_length(v_pesos, 1), 0) loop
    v_suma_pesos := v_suma_pesos + v_pesos[i];
  end loop;

  v_base := greatest(v_precio - v_t - case when v_excl then v_r else 0 end, 0);
  if v_suma_pesos > 0 and coalesce(p_pct, 0) > 0 then
    v_ord := (round(v_base::numeric / 100 * p_pct) * 100)::bigint;
  else
    v_ord := 0;
  end if;
  v_part := case when coalesce(p_reconoce, false) then v_rec_ali else 0 end;
  v_d := v_ord + v_part;
  v_neto := v_precio - v_d;

  v_shares := p50_priv.repartir(v_ord, v_pesos);
  if n_rows > 0 then v_desc := array_fill(0::bigint, array[n_rows]); end if;
  for k in 1..coalesce(array_length(v_pesos, 1), 0) loop
    if v_pos[k] > 0 then v_desc[v_pos[k]] := v_shares[k]; end if;
  end loop;
  for i in 1..n_rows loop
    v_filas := v_filas || jsonb_build_object(
      'orden', v_ord_arr[i], 'servicio_id', v_srv[i], 'tipo', v_tip[i],
      'pvp', v_pvp[i], 'descuento', v_desc[i], 'neto', v_pvp[i] - v_desc[i]);
  end loop;

  return jsonb_build_object(
    'precio', v_precio, 'tiquetes', v_t, 'recobro', v_r, 'ninos', v_n, 'rec_ali', v_rec_ali,
    'base', v_base, 'ordinaria', v_ord, 'participacion', v_part, 'descuento', v_d, 'neto', v_neto,
    'costos', v_costos, 'solo_tiquetes', (n_rows > 0 and n_tick = n_rows), 'filas', v_filas);
end $$;

drop function if exists p97_priv.redondear_ordinaria(numeric, text, text);
drop function if exists p97_priv.tolerancia_ordinaria(text, text);
drop function if exists p97_priv.tolerancia_ordinaria(text);

notify pgrst, 'reload schema';
commit;
