-- 363 · `revertir_contrato_incompleto` deja de fallar contra la guarda de identidad (284).
--
-- DEFECTO (reproducido en PostgreSQL real, PR #461 ronda 5): cuando la escritura de pasajeros (u otra) falla DESPUÉS de crear el contrato, la reserva llama a
-- `revertir_contrato_incompleto` para deshacerlo. Esa función (migración 210) borra una lista FIJA de hijas y luego `ventas`; el resto de hijas con
-- `on delete cascade` (contrato_condiciones —siempre, se congela al crear—, contrato_obligaciones_previstas, contrato_resumen_precios,
-- contrato_programa_estancia…) caen EN CASCADA. Cada una tiene la guarda de identidad de la 284 (`contrato_guarda_identidad`): en el DELETE en cascada la fila
-- padre de `ventas` ya está borrada, y como la petición lleva la cabecera `x-contratos` (todo el flujo de reserva la manda), la guarda responde
--   CONTRATO_CAMBIO: el contrato que abriste con el número DTM-… ya no existe. No se cambió nada.   (F4601)
-- y la reversión ENTERA aborta: queda el contrato `pendiente` con su comisión y su obligación, y la persona recibe «quedó creado a medias».
-- La 210 es anterior a la 284 y nunca se actualizó; afecta a toda reserva cuyo flujo envíe la identidad (no es exclusivo de Programas).
--
-- CORRECCIÓN: mismas firmas, mismos rechazos y mismas respuestas (`revertido` / `no_existe` / `ya_completo`) que la 210. Solo cambia el borrado: ANTES de
-- borrar `ventas` se borran explícitamente TODAS las hijas con FK `on delete cascade` hacia `ventas` (descubiertas del catálogo: una tabla futura queda
-- cubierta sin tocar esta función), mientras la fila padre sigue viva y la identidad declarada coincide con la vigente — así la guarda pasa por su camino normal
-- y NO se debilita para nadie más. La ventana `app.eliminando_contrato` (bypass de la inmutabilidad de contrato_condiciones, 166) se abre antes de esos borrados.
-- La llave de servicio NO obtiene ninguna excepción nueva. No se toca ninguna otra función, trigger ni dato.
--
-- ORDEN: aditiva y sin dependencia con el código. Orden de aplicación en TEST: preflight_363 → 363 → postcheck_363.
-- ROLLBACK: reaplicar la definición de la 210 (create or replace, mismo cuerpo) — no hay datos que revertir.
begin;

do $$
begin
  if to_regprocedure('public.revertir_contrato_incompleto(text,text)') is null then
    raise exception '363: falta public.revertir_contrato_incompleto(text,text) (migración 172/210). Aplicarlas antes.';
  end if;
  if to_regclass('public.contrato_condiciones') is null then
    raise exception '363: falta public.contrato_condiciones (migración 164).';
  end if;
end $$;

create or replace function public.revertir_contrato_incompleto(
  p_numero_contrato text,
  p_tenant          text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estado     text;
  v_registrado timestamptz;
  v_fk         record;
begin
  select v.financiero_estado, v.financiero_registrado_en into v_estado, v_registrado
  from public.ventas v
  where v.numero_contrato = p_numero_contrato and v.tenant = p_tenant
  for update;
  if not found then
    return jsonb_build_object('estado', 'no_existe'); -- nada que revertir (reintento del propio rollback)
  end if;

  -- K15: la compensación NO borra un contrato que la RPC financiera ya completó.
  if v_estado = 'completo' and v_registrado is not null then
    return jsonb_build_object('estado', 'ya_completo');
  end if;

  if exists (select 1 from public.abonos a where a.numero_contrato = p_numero_contrato) then
    raise exception 'revertir_contrato_incompleto: el contrato % ya tiene abonos; no se revierte automáticamente', p_numero_contrato;
  end if;
  if exists (
    select 1 from public.cuentas_por_pagar c
    where c.numero_contrato = p_numero_contrato
      and (exists (select 1 from public.cxp_pagos p where p.cuenta_por_pagar_id = c.id)
        or exists (select 1 from public.retenciones_cxp r where r.cuenta_por_pagar_id = c.id))
  ) then
    raise exception 'revertir_contrato_incompleto: el contrato % ya tiene pagos/retenciones a proveedor; no se revierte automáticamente', p_numero_contrato;
  end if;

  update public.sillas
     set estado = 'disponible', numero_contrato = null, plazo = null,
         pasajero_nombres = null, pasajero_apellidos = null,
         tipo_doc = null, numero_doc = null, nacimiento = null,
         asesor = null, hotel = null, acomodacion = null
   where numero_contrato = p_numero_contrato;

  delete from public.facturacion            where numero_contrato = p_numero_contrato;
  delete from public.rentabilidad           where numero_contrato = p_numero_contrato;
  delete from public.liquidacion_comisiones where numero_contrato = p_numero_contrato;
  delete from public.aliados_b2b            where numero_contrato = p_numero_contrato;
  delete from public.cuentas_por_pagar      where numero_contrato = p_numero_contrato;
  delete from public.contrato_items         where numero_contrato = p_numero_contrato;
  delete from public.contrato_hoteles       where numero_contrato = p_numero_contrato;
  delete from public.contrato_vuelos        where numero_contrato = p_numero_contrato;
  delete from public.contrato_servicios     where numero_contrato = p_numero_contrato;
  delete from public.contrato_pasajeros     where numero_contrato = p_numero_contrato and responsable_id is not null;
  delete from public.contrato_pasajeros     where numero_contrato = p_numero_contrato;
  delete from public.contrato_financiero_pendiente where numero_contrato = p_numero_contrato;

  -- Ventana ESTRECHA del bypass de contrato_condiciones (mismo criterio que 166/172/210), abierta ANTES de borrar sus filas.
  set local app.eliminando_contrato = 'true';

  -- 363: el resto de hijas con `on delete cascade` hacia ventas se borra AQUÍ, con la fila padre aún viva (la guarda de identidad de la 284 la ve y la
  -- identidad declarada coincide con la vigente). Si se dejaran caer en cascada, la guarda vería el padre ya borrado y abortaría todo.
  for v_fk in
    select c.relname::text as tabla, a.attname::text as columna
      from pg_constraint k
      join pg_class c       on c.oid = k.conrelid
      join pg_namespace n   on n.oid = c.relnamespace and n.nspname = 'public'
      join pg_attribute a   on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
     where k.contype = 'f'
       and k.confrelid = 'public.ventas'::regclass
       and k.confdeltype = 'c'
       and cardinality(k.conkey) = 1
     order by c.relname
  loop
    execute format('delete from public.%I where %I = $1', v_fk.tabla, v_fk.columna) using p_numero_contrato;
  end loop;

  delete from public.ventas where numero_contrato = p_numero_contrato;
  set local app.eliminando_contrato = 'false';

  return jsonb_build_object('estado', 'revertido');
end;
$$;

revoke all on function public.revertir_contrato_incompleto(text, text) from public, anon, authenticated;
grant execute on function public.revertir_contrato_incompleto(text, text) to service_role;

comment on function public.revertir_contrato_incompleto(text, text) is
  '363: borra explícitamente las hijas con on delete cascade antes de ventas para no chocar con la guarda de identidad (284); resto igual a la 210.';

commit;
