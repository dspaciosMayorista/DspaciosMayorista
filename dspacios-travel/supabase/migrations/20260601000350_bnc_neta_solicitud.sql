-- ─────────────────────────────────────────────────────────────────────────────
-- 350 · BNC de una solicitud B2B (hotel bajo solicitud, #120) en la MISMA transacción que abre la cotización   ⚠️ SIN CORRER
--
-- NUMERACIÓN: renumerada de 327 a 350 (2026-12-01) — la rama del PR #452 (codex/consolidada-respaldo-20261127, sin
-- fusionar) ya tiene 327-349 ocupados por otro trabajo (327 = conjuntos_fechas); 350 es el siguiente número libre
-- considerando ambas ramas. En ESTA rama (322-326 ya están; 320/321 no existen) 327 seguía libre, pero se renumera
-- de una vez para no colisionar si #452 se integra primero. No edita la 270/271 (aditiva sobre ellas).
--
-- CONTEXTO. `crearCotizacionInterna` (reservar/actions.ts) guarda, para una venta B2B individual del tarifario FUERA
-- de la oferta #63, los TÉRMINOS B2B vigentes (aliado, modalidad, moneda, PVP, BNC, porcentaje, comisión, total
-- exigible) dentro de `cotizaciones.payload.terminosB2B` — pero NO para un hotel bajo solicitud: ese camino abre la
-- cotización con el RPC `cargar_neta_solicitud` (migración 271), que congela precio/detalle/estado de un solo golpe
-- y nunca toca `payload` (quedó escrito ANTES de conocer la neta, cuando `impuestoTotal` todavía no existía).
-- Guardar los términos con un UPDATE separado DESPUÉS del RPC reabriría la misma ventana que este candado existe
-- para cerrar: si ese segundo paso falla o el proceso se interrumpe, la cotización queda ABIERTA (ya la abrió el
-- RPC) pero SIN términos registrados — exactamente el caso "no verificable" que
-- `lib/reservar/terminosB2BIndividual.ts` ya sabe manejar, pero que aquí sería evitable.
--
-- CAMBIO. `cargar_neta_solicitud` pasa a 16 argumentos: se agrega `p_terminos_b2b jsonb default null` (el bloque
-- COMPLETO que ya arma el servidor — ver `TerminosB2BIndividual` —, filtrado por `aplicaCandadoTerminosB2B` — null
-- para una solicitud interna/B2C, que no tiene comisión que proteger). Cuando no es null, el MISMO `update` que ya
-- abre la cotización (estado/precio/moneda/detalle/vigencia) también escribe `payload.terminosB2B = p_terminos_b2b`
-- con `jsonb_set` — una sola instrucción, una sola transacción, nada queda a medias. El default `null` hace que
-- esta firma reemplace limpiamente a la de 15 argumentos (ningún caller viejo puede quedar huérfano: se elimina).
-- El resto de la función (permisos, validaciones de neta/reparto, idempotencia de "misma elección") NO cambia.
--
-- QUÉ NO HACE. No valida los términos en sí ni decide si el reparto corresponde a una venta B2B — ese candado y esa
-- comparación viven en TypeScript (`reservarDesdeTarifarioInterno` + `compararTerminosB2BIndividual`, que se
-- ejecutan igual al convertir esta cotización, ya con `payload.terminosB2B` presente). Tampoco toca Bernalo (fuera
-- de esta ronda).
--
-- Rollback: supabase/scripts/rollback_350_bnc_neta_solicitud.sql (restaura la firma de 15 argumentos de la 271;
-- aborta si alguna cotización BAJO SOLICITUD (fila en `cotizacion_tarifa_solicitud`) ya tiene `payload->'terminosB2B'`
-- escrito por esta función, para no perder el dato — una cotización individual ESTÁNDAR con `terminosB2B` propio,
-- escrito por el INSERT normal de TypeScript y nunca por este RPC, no la bloquea). Preflight/postcheck:
-- supabase/scripts/preflight_350_bnc_neta_solicitud.sql / postcheck_350_bnc_neta_solicitud.sql.
-- ─────────────────────────────────────────────────────────────────────────────
begin;

do $$
begin
  if to_regclass('public.cotizacion_tarifa_solicitud') is null then
    raise exception '350 ABORTADA: falta cotizacion_tarifa_solicitud (migración 270/271).';
  end if;
  if to_regprocedure('public.cargar_neta_solicitud(bigint,text,numeric,text,numeric,numeric,jsonb,date,text,integer,integer,integer,numeric,numeric,numeric)') is null
     and to_regprocedure('public.cargar_neta_solicitud(bigint,text,numeric,text,numeric,numeric,jsonb,date,text,integer,integer,integer,numeric,numeric,numeric,jsonb)') is null then
    raise exception '350 ABORTADA: falta cargar_neta_solicitud de 15 argumentos (migración 271).';
  end if;
end $$;

-- RPC de 16 argumentos (reemplaza a la de 15 de la 271: una sola firma vigente, igual que 271 hizo con la 270).
drop function if exists public.cargar_neta_solicitud(bigint, text, numeric, text, numeric, numeric, jsonb, date, text, integer, integer, integer, numeric, numeric, numeric);

create or replace function public.cargar_neta_solicitud(
  p_cotizacion bigint, p_item_ref text, p_neta numeric, p_moneda text, p_pct_mk numeric, p_precio_venta numeric, p_detalle jsonb, p_vigencia date,
  p_modo text, p_adultos integer, p_ninos integer, p_infantes integer, p_neta_adulto numeric, p_neta_nino numeric, p_neta_infante numeric,
  -- 350: TÉRMINOS B2B de la venta (bloque completo — ver TerminosB2BIndividual; null = interna/B2C, sin candado que
  -- proteger). Se escribe en payload.terminosB2B en la MISMA transacción que abre la cotización — nunca en un paso aparte.
  p_terminos_b2b jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.cotizaciones;
  t public.cotizacion_tarifa_solicitud;
  v_neta numeric(15,2) := round(coalesce(p_neta, 0), 2);
  v_na numeric(18,6) := round(coalesce(p_neta_adulto, 0), 6);
  v_nn numeric(18,6) := round(coalesce(p_neta_nino, 0), 6);
  v_paquete bigint;
  v_hotel bigint;
begin
  if auth.uid() is null or public.mi_rol() is null or public.mi_rol() not in ('superadmin', 'administracion', 'gerencia', 'operaciones') then
    raise exception 'NETA_SIN_PERMISO: solo producto/operaciones cargan la neta del hotel.' using errcode = '42501';
  end if;
  if v_neta <= 0 then raise exception 'NETA_INVALIDA: la neta debe ser mayor que cero.' using errcode = 'P0001'; end if;
  if p_moneda not in ('COP', 'USD') then raise exception 'NETA_INVALIDA: moneda no válida.' using errcode = 'P0001'; end if;
  if coalesce(p_precio_venta, 0) <= 0 then raise exception 'NETA_INVALIDA: el precio calculado debe ser mayor que cero.' using errcode = 'P0001'; end if;
  if coalesce(p_item_ref, '') !~ '^[a-z0-9_]{1,40}$' then raise exception 'NETA_INVALIDA: ítem no válido.' using errcode = 'P0001'; end if;
  -- Reparto: las mismas reglas que los CHECK, con mensajes claros.
  if p_modo is null or p_modo not in ('adultos', 'distribuir') then raise exception 'REPARTO_INVALIDO: el modo debe ser adultos o distribuir.' using errcode = 'P0001'; end if;
  if coalesce(p_adultos, 0) < 1 or coalesce(p_ninos, -1) < 0 or coalesce(p_infantes, -1) < 0 then raise exception 'REPARTO_INVALIDO: conteos de viajeros no válidos.' using errcode = 'P0001'; end if;
  if coalesce(p_neta_infante, 0) <> 0 then raise exception 'REPARTO_INVALIDO: los infantes siempre van con neta hotelera $0.' using errcode = 'P0001'; end if;
  if p_modo = 'adultos' and v_nn <> 0 then raise exception 'REPARTO_INVALIDO: cargar el hotel a los adultos no lleva neta por niño.' using errcode = 'P0001'; end if;
  if p_modo = 'distribuir' then
    if p_ninos <= 0 then raise exception 'REPARTO_INVALIDO: no hay niños en la solicitud: no hay nada que distribuir.' using errcode = 'P0001'; end if;
    if v_na <= 0 or v_nn <= 0 then raise exception 'REPARTO_INVALIDO: indica la neta por adulto y por niño.' using errcode = 'P0001'; end if;
    if abs(p_adultos * v_na + p_ninos * v_nn - v_neta) > 0.01 * (p_adultos + p_ninos) + 0.000001 then
      raise exception 'REPARTO_INVALIDO: la distribución no cuadra con la neta total.' using errcode = 'P0001';
    end if;
  end if;

  select * into c from public.cotizaciones where id = p_cotizacion for update;
  if not found then raise exception 'NETA_COTIZACION_INEXISTENTE: no existe la cotización %.', p_cotizacion using errcode = 'P0001'; end if;
  if c.tenant is null or not public.puede_ver_tenant(c.tenant) then
    raise exception 'NETA_SIN_PERMISO: no tienes acceso a esta cotización.' using errcode = '42501';
  end if;

  select * into t from public.cotizacion_tarifa_solicitud where cotizacion_id = p_cotizacion and item_ref = p_item_ref;
  if found then
    if t.neta = v_neta and t.moneda = p_moneda and t.modo = p_modo and t.adultos = p_adultos and t.ninos = p_ninos and t.infantes = p_infantes
       and abs(t.neta_adulto - v_na) < 0.000001 and abs(t.neta_nino - v_nn) < 0.000001 then
      return jsonb_build_object('repetida', true, 'estado', c.estado, 'precio_venta', t.precio_venta);
    end if;
    if t.neta <> v_neta then
      raise exception 'NETA_DISTINTA: la cotización % ya tiene cargada otra neta (%); no se sobrescribe.', p_cotizacion, t.neta using errcode = 'P0001';
    end if;
    raise exception 'DISTRIBUCION_DISTINTA: la cotización % ya tiene cargada otra distribución del hotel; no se sobrescribe.', p_cotizacion using errcode = 'P0001';
  end if;
  if c.estado <> 'pendiente_tarifa' then
    raise exception 'NETA_NO_PENDIENTE: la cotización % no está pendiente de tarifa (estado %).', p_cotizacion, c.estado using errcode = 'P0001';
  end if;

  v_paquete := c.paquete_armado_id;
  v_hotel := nullif(c.payload ->> 'hotelId', '')::bigint;
  if v_paquete is null or v_hotel is null then
    raise exception 'NETA_INVALIDA: la solicitud no identifica paquete y hotel.' using errcode = 'P0001';
  end if;
  if not coalesce((select h.tarifa_bajo_solicitud from public.hoteles h where h.id = v_hotel), false) then
    raise exception 'NETA_HOTEL_NO_SOLICITUD: el hotel de la solicitud ya no está marcado bajo solicitud.' using errcode = 'P0001';
  end if;

  insert into public.cotizacion_tarifa_solicitud (cotizacion_id, item_ref, tenant, paquete_id, hotel_id, neta, moneda, pct_mk, precio_venta, cargada_por,
                                                  modo, adultos, ninos, infantes, neta_adulto, neta_nino, neta_infante)
  values (p_cotizacion, p_item_ref, c.tenant, v_paquete, v_hotel, v_neta, p_moneda, coalesce(p_pct_mk, 0), p_precio_venta, auth.uid(),
          p_modo, p_adultos, p_ninos, p_infantes, v_na, v_nn, 0);

  -- 350: los TÉRMINOS B2B (si aplican) se escriben AQUÍ, en el MISMO update que abre la cotización — nunca en un paso aparte.
  update public.cotizaciones
  set estado = 'abierta', precio_venta = p_precio_venta, moneda = p_moneda, detalle = p_detalle, vigencia_hasta = p_vigencia,
      payload = case when p_terminos_b2b is not null then jsonb_set(payload, '{terminosB2B}', p_terminos_b2b) else payload end
  where id = p_cotizacion;
  return jsonb_build_object('repetida', false, 'estado', 'abierta', 'precio_venta', p_precio_venta);
end $$;

revoke all on function public.cargar_neta_solicitud(bigint, text, numeric, text, numeric, numeric, jsonb, date, text, integer, integer, integer, numeric, numeric, numeric, jsonb) from public, anon;
grant execute on function public.cargar_neta_solicitud(bigint, text, numeric, text, numeric, numeric, jsonb, date, text, integer, integer, integer, numeric, numeric, numeric, jsonb) to authenticated;
comment on function public.cargar_neta_solicitud(bigint, text, numeric, text, numeric, numeric, jsonb, date, text, integer, integer, integer, numeric, numeric, numeric, jsonb) is
  '#120/350: congela la neta total, el reparto y el precio (igual que la 271) y, si p_terminos_b2b no es null (venta B2B), escribe payload.terminosB2B EN LA MISMA transacción — nunca en un update aparte. Misma elección = no-op; otra neta u otra distribución = rechazo.';

commit;
