-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
-- BOOTSTRAP de la migración 355 que CONSERVA los avisos (#461). GENERADO por supabase/scripts/generar_bootstrap_355.mjs a partir de la 355
-- ORIGINAL (que no se edita). Úselo EN LUGAR de la 355 cuando `preflight_355` diga «USAR bootstrap_355»: es decir, cuando la base ya admite
-- tipos de aviso que la lista fija de la 355 original borraría (o que harían fallar su ADD CONSTRAINT por filas existentes: la consolidación 340/343).
-- Efecto: los MISMOS objetos que la 355 (columnas, funciones, ACL), más el tipo `programa_comision_sin_configurar` sumado a los ya admitidos.
-- Una sola transacción: si algo falla, no queda nada a medias. No borra ni modifica avisos. Después siga con postcheck_355 → 360 → 361 → 362.
-- NO lo use si la 355 ya corrió (se niega solo). Prueba: test_461_avisos_ruta.sh (equivalencia de objetos con la 355 original).
-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
-- ─────────────────────────────────────────────────────────────────────────
-- 355 · Comisión B2B propia de Programas
--
-- QUÉ AGREGA
--   · `programas.pct_participacion_b2b` (0-1, default 0.5): cuánto de la
--     comisión que el PROVEEDOR ya paga a D'spacios (`regla_comisionable_
--     pct_comision`, 0-100, ya existe desde la 151) le corresponde al aliado
--     B2B. Editable por el mismo rol que ya edita Programas.
--   · Fórmula (pedida por el dueño): comisión = base_comisionable ×
--     (pct_proveedor/100) × pct_participacion. `base_comisionable` es la
--     MISMA base que ya usa la comisión B2B general de programas
--     (`baseComisionableB2B(precioVenta, impuestoVenta)`, lo que
--     `reservarProgramaInterno` ya calcula como `planB2B.base` antes de
--     llegar aquí) — esta migración nunca la recalcula aparte.
--   · `programa_crear_venta_b2b_atomica(p_tenant, p_programa_id, p_aliado_id,
--     p_base, p_moneda, p_moneda_confirmada, p_importe_confirmado,
--     p_modo_compra, p_precio_venta_pvp, p_venta jsonb)`: bloquea la fila de
--     `programas` (`for update`), recalcula pct_proveedor/pct_participacion/
--     importe VIGENTES y los compara contra lo confirmado — INCLUIDA la
--     moneda: `p_moneda_confirmada` es la moneda que el aliado vio en la
--     vista previa, nunca `p_moneda` (que el caller lee fresco en la MISMA
--     petición y por eso no sirve para detectar un cambio ocurrido ANTES de
--     ella — ej. el programa pasó de COP a USD mientras el aliado llenaba el
--     formulario y el importe "50" coincide numéricamente en ambas monedas).
--     Si no coincide, devuelve
--     `ok:false` con los valores frescos SIN tocar nada más (no reserva
--     número, no inserta venta, no inserta comisión). Si coincide — TODO
--     dentro de la MISMA transacción, con el lock de `programas` todavía
--     sostenido — llama a `reservar_numero_contrato` (287, el único punto
--     real de numeración; no se reemplaza ni se duplica), inserta la fila de
--     `ventas` (con el número/precio/comisión ya autoritativos) y llama a
--     `registrar_comision_b2b_programa` (abajo) para insertar `aliados_b2b`.
--     Las tres cosas comparten transacción: si cualquiera falla, NINGUNA
--     queda — nunca una venta numerada sin su comisión, nunca un número
--     consumido por un intento rechazado. `p_venta` lleva los campos de
--     `ventas` que no dependen de la validación B2B (cliente/titular,
--     destino, fechas, pax, hotel, canal, tipo_asesor, agencia/freelance,
--     plazo, asesor_firma_nombre, plan_nombre, impuesto, contrato_uid) — ya
--     resueltos en TypeScript igual que antes, solo que ahora se pasan en vez
--     de insertarse aparte. Antes esto eran 3 llamadas independientes desde
--     TypeScript (numerar, `insert ventas`, registrar comisión) — 3
--     transacciones separadas, con la ventana de carrera que el dueño señaló
--     Y el riesgo de una venta numerada sin comisión si la tercera fallaba.
--   · `registrar_comision_b2b_programa(p_numero, p_aliado_id, p_programa_id,
--     p_base, p_pct_proveedor, p_pct_participacion, p_importe)`: inserta la
--     fila de `aliados_b2b` de una reserva de Programa — separada de
--     `registrar_comision_b2b_reserva` (205), que sigue intacta y solo sirve
--     a tarifario/paquetes ("Programas ≠ Paquetes", regla ya vigente del
--     proyecto). Mismas guardas que la 205 (rol, venta `for update`,
--     `financiero_estado` en curso, aliado↔venta), más su propia
--     reverificación del importe (defensa en profundidad: nunca confía a
--     ciegas en lo que le pasó el servidor, igual que la 205 ya hace con la
--     comisión general). Guarda base/% proveedor/% participación/importe
--     POR SEPARADO (`aliados_b2b.programa_pct_proveedor/
--     programa_pct_participacion`, además de las columnas ya existentes
--     `base_comision`/`comision_valor`) para que quede auditable de dónde
--     salió cada factor, sin que `calcularComisionFila`/`comisionResolver.ts`
--     necesiten ningún cambio (siguen leyendo `comision_valor` como importe
--     ya resuelto, igual que cualquier otra comisión con `base_explicita`).
--
-- QUÉ NO CAMBIA: `registrar_comision_b2b_reserva` (205, tarifario/paquetes),
-- `planComisionReserva`/`resolverAliadoReserva` (comisionReserva.ts, sin
-- tocar), `reservar_numero_contrato`/`siguiente_numero_contrato_para_tenant`
-- (287/159, solo se invocan, nunca se reemplazan).
--
-- ⚠️ SEGURIDAD (corrección del dueño, 3ª ronda): las dos RPC nacieron con
-- `grant execute ... to authenticated` — cualquier sesión autenticada podía
-- llamarlas DIRECTO contra PostgREST (aliado_id/base/importe a su elección),
-- sin pasar por `reservarPrograma()`/`contextoCrearContrato()` de Next.js (el
-- gate de rol de la Server Action no protege el endpoint de Postgres, que es
-- una superficie aparte). Ahora ambas son `service_role` ÚNICAMENTE (mismo
-- criterio que `soporte_rechazar`/`eliminar_contrato`/toda RPC administrativa
-- sensible del proyecto) y reciben `p_actor uuid` explícito (resuelto por el
-- Server Action ANTES de pasar a admin-client, igual patrón que `soporte_
-- rechazar`/`soporte_vincular_abono` en la 354) en vez de `mi_rol()`/
-- `auth.uid()` — que leerían el JWT de sesión y devolverían NULL cuando se
-- llama vía service_role sin ese JWT. `programa_crear_venta_b2b_atomica`
-- además rechaza si `v_rol in ('agencia','freelance')` y `p_aliado_id` no es
-- el propio aliado del actor (defensa en profundidad: hoy este flujo solo lo
-- usa personal interno — ver el comentario de `reservarProgramaInterno` en
-- `actions.ts`, el aliado no se autoservice todavía — pero si algún día
-- cambia, no podrá reservar en nombre de otro aliado).
--
-- Orden: preflight_355 → esta migración → postcheck_355 → despliegue del
-- código. Aditiva — el código viejo sigue funcionando (Programas sin
-- `pct_participacion_b2b` configurado usa el default 0.5; sin esta
-- migración el código nuevo falla limpio por función inexistente).
-- ─────────────────────────────────────────────────────────────────────────

begin;
-- BOOTSTRAP #461: solo para bases donde la 355 NO ha corrido. Si ya corrió, los avisos se reparan con la 362 (no con esto).
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b') then
    raise exception 'BOOTSTRAP 355 ABORTADO: la 355 ya está aplicada en esta base (existe programas.pct_participacion_b2b). Para los avisos use la 362.';
  end if;
end $$;

do $$
begin
  if to_regclass('public.programas') is null or to_regclass('public.aliados_b2b') is null
     or to_regprocedure('public.reservar_numero_contrato(text)') is null then
    raise exception '355: faltan programas, aliados_b2b o reservar_numero_contrato (migraciones 031/073/287). Aplicarlas antes.';
  end if;
  if to_regclass('public.avisos') is null or to_regprocedure('public.f281_destinatarios(text, uuid)') is null then
    raise exception '355: falta avisos/f281_destinatarios (migraciones 281/323). Aplicarlas antes — el aviso interno de la excepción de matriz las necesita.';
  end if;
end $$;

-- El aviso de "configura la comisión del proveedor" (excepción de matriz, ver
-- más abajo) reutiliza la tabla `avisos` (281/323) y su resolutor de
-- destinatarios `f281_destinatarios` (personal interno de la agencia del
-- contrato, igual que los avisos de soportes de pago) — no se inventa un
-- mecanismo paralelo. Extiende el CHECK de `tipo`, mismo patrón que la 323.
-- BOOTSTRAP #461 (única diferencia con la 355 en este bloque): en vez de reemplazar el CHECK por una lista FIJA de 4 tipos, se reconstruye
-- desde su definición VIGENTE y se le suma el tipo nuevo. Conserva todo tipo ya admitido (p. ej. cotizacion_publica de la 340 y compra_por_vencer
-- de la 343), no borra avisos y no desactiva el CHECK. Si el CHECK no tiene la forma esperada, la transacción entera se ABORTA sin cambios.
do $$
declare v_def text; v_lista text;
begin
  select pg_get_constraintdef(oid) into v_def from pg_constraint where conrelid = 'public.avisos'::regclass and conname = 'avisos_tipo_check';
  if v_def is null then raise exception 'BOOTSTRAP 355 ABORTADO: falta el CHECK avisos_tipo_check (281/323).'; end if;
  if v_def not like '%programa_comision_sin_configurar%' then
    v_lista := substring(v_def from 'ARRAY\[(.*)\]');
    if v_lista is null then raise exception 'BOOTSTRAP 355 ABORTADO: no se pudo leer la lista de tipos de avisos_tipo_check: %', v_def; end if;
    alter table public.avisos drop constraint avisos_tipo_check;
    execute format('alter table public.avisos add constraint avisos_tipo_check check (tipo = any (array[%s, %L]))', v_lista, 'programa_comision_sin_configurar');
  end if;
end $$;

-- ── Esquema ──────────────────────────────────────────────────────────────
alter table public.programas
  add column if not exists pct_participacion_b2b numeric not null default 0.5;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'programas_pct_participacion_b2b_rango') then
    alter table public.programas
      add constraint programas_pct_participacion_b2b_rango
      check (pct_participacion_b2b >= 0 and pct_participacion_b2b <= 1);
  end if;
end $$;
comment on column public.programas.pct_participacion_b2b is
  '355: % (0-1, default 0.5) de la comisión que el PROVEEDOR paga a D''spacios (regla_comisionable_pct_comision) que le corresponde al aliado B2B. comisión = base_comisionable × (regla_comisionable_pct_comision/100) × pct_participacion_b2b.';

alter table public.aliados_b2b add column if not exists programa_id bigint references public.programas(id);
alter table public.aliados_b2b add column if not exists programa_pct_proveedor numeric;
alter table public.aliados_b2b add column if not exists programa_pct_participacion numeric;
comment on column public.aliados_b2b.programa_id is '355: programa de origen, solo para comisiones B2B de Programas.';
comment on column public.aliados_b2b.programa_pct_proveedor is '355: % del proveedor (0-100) congelado al confirmar la reserva — auditoría, no se usa para recalcular.';
comment on column public.aliados_b2b.programa_pct_participacion is '355: % de participación del aliado (0-1) congelado al confirmar la reserva — auditoría, no se usa para recalcular.';

-- ── Validar términos + numerar + crear venta + registrar comisión, atómico ─
-- Las 4 cosas (lock de `programas`, numeración, insert de `ventas`, insert de
-- `aliados_b2b`) viven en UNA sola función: una función plpgsql que llama a
-- otra (`registrar_comision_b2b_programa`, al final) NO abre una transacción
-- nueva — corre dentro de la misma, así que esto es atómico de verdad, sin
-- necesidad de que el cliente orqueste nada entre medias.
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
  v_importe           numeric;
  v_decimales         int;
  v_numero            text;
  v_token             uuid;
  v_precio_final      numeric;
  v_comision_estado   text;
  v_com_id            bigint;
begin
  -- `p_actor` (no `mi_rol()`/`auth.uid()`): esta función la llama el servidor
  -- vía service_role (ver GRANT abajo — nunca `authenticated`), así que no hay
  -- JWT de sesión del que leer. El actor se resuelve explícitamente, igual
  -- criterio que `soporte_rechazar`/`soporte_vincular_abono` (migración 354).
  select u.rol::text, u.tenant, u.aliado_id into v_rol, v_tenant_actor, v_aliado_actor
    from public.usuarios u where u.id = p_actor and u.activo;
  if v_rol is null or v_rol not in ('superadmin','gerencia','administracion','operaciones','venta','agencia','freelance') then
    raise exception 'No autorizado para crear la reserva B2B del programa.' using errcode = '42501';
  end if;
  -- Defensa en profundidad (hoy este flujo solo lo usa personal interno — ver
  -- el comentario de `reservarProgramaInterno` en `actions.ts`, el aliado NO
  -- se autoservice todavía — pero si algún día un aliado llega a invocar esto
  -- de cualquier forma, no puede elegir OTRO aliado para su propia reserva).
  if v_rol in ('agencia','freelance') and v_aliado_actor is distinct from p_aliado_id then
    raise exception 'No puedes crear una reserva B2B para otro aliado.' using errcode = '42501';
  end if;
  if p_modo_compra not in ('comisionable', 'neta') then
    raise exception 'Modo de compra B2B inválido.' using errcode = 'P0001';
  end if;

  -- Lock de la fila de `programas`: sostenido hasta el final de esta transacción.
  -- Un UPDATE concurrente de pct_participacion_b2b/regla_comisionable_pct_comision
  -- espera a que esta transacción termine (o esta espera a que termine esa) —
  -- nunca se lee a medias, y mientras el lock dure no se puede numerar con
  -- términos que ya quedaron obsoletos.
  select * into v_prog from public.programas where id = p_programa_id for update;
  if not found then
    raise exception 'El programa % no existe.', p_programa_id using errcode = 'P0001';
  end if;

  select * into v_aliado from public.aliados where id = p_aliado_id;
  if not found then
    raise exception 'El aliado % no existe.', p_aliado_id using errcode = 'P0001';
  end if;

  -- 0% CONFIGURADO (el proveedor ya dio tarifa neta) vs. SIN CONFIGURAR son
  -- dos estados distintos, no uno: `regla_comisionable_pct_comision is null`
  -- nunca puede significar "el proveedor cobra 0%" (eso se escribe explícito
  -- como 0, permitido por el CHECK de la 151) — significa que nadie lo cargó.
  -- Un programa `modo_precio = 'categoria'` ("matriz") nunca pasa por el
  -- formulario de "Salidas y precios" donde se configura esto (151 solo
  -- aparece ahí), así que no puede tratarse como "falta configurar" — se
  -- genera con comisión B2B $0 (v_pct_proveedor queda 0 para el cálculo) pero
  -- SIN escribir 0% configurado: `v_pct_proveedor_persistir` queda NULL, así
  -- que `aliados_b2b.programa_pct_proveedor` conserva la distinción (NULL =
  -- respaldo de matriz sin configurar; 0 = el proveedor realmente cobra 0%).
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
  v_decimales := case when upper(coalesce(p_moneda, '')) = 'USD' then 2 else 0 end;
  v_importe := round(coalesce(p_base, 0) * (v_pct_proveedor / 100) * v_pct_participacion, v_decimales);

  -- La moneda también es parte de "los términos confirmados" — si el programa
  -- cambió de moneda entre la vista previa y esta llamada, es el mismo caso
  -- que un importe distinto: se informa, no se numera, no se crea nada.
  -- Dos comparaciones de moneda, no una: `p_moneda` contra `v_prog.moneda`
  -- cubre un cambio concurrente DENTRO de esta misma petición (el `lock` lo
  -- serializa); `p_moneda_confirmada` contra `v_prog.moneda` cubre un cambio
  -- ocurrido ANTES — entre que el aliado vio la vista previa y este envío —
  -- que `p_moneda` (leído fresco por el caller momentos antes) nunca podría
  -- detectar por sí solo.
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

  -- Coincide. Mismo criterio de PVP/NETO que `planComisionReserva` (TS):
  -- comisionable → se cobra el PVP completo, la comisión se liquida aparte;
  -- neta → el PVP ya trae la comisión descontada (una sola vez).
  v_comision_estado := case when p_modo_compra = 'neta' then 'descontada' else 'pendiente' end;
  v_precio_final := case when p_modo_compra = 'neta'
    then greatest(0, round(coalesce(p_precio_venta_pvp, 0) - v_importe, v_decimales))
    else coalesce(p_precio_venta_pvp, 0)
  end;

  -- AHORA (y solo ahora, con el lock de `programas` todavía sostenido) se
  -- reserva el número — único punto real de numeración (287) — y se crea
  -- todo lo demás en la misma transacción.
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
    -- `impuesto` es NOT NULL default 0 (032) — omitir la clave en `p_venta` debe
    -- equivaler a omitir la columna del insert (usa el default), nunca a escribir NULL.
    nullif(p_venta->>'plazo', '')::date, p_venta->>'asesor_firma_nombre', p_venta->>'plan_nombre', 'pendiente', coalesce(nullif(p_venta->>'impuesto', '')::numeric, 0)
  );
  -- `ventas` no tiene columna `id` — su llave primaria ES `numero_contrato` (v_numero,
  -- ya conocido arriba); no hay nada más que "returning" aquí.

  -- Reutiliza `registrar_comision_b2b_programa` tal cual (sin duplicar su
  -- lógica de validación/insert) — al ser una llamada a función dentro de la
  -- misma transacción, su `insert` en `aliados_b2b` es atómico con todo lo
  -- de arriba: si falla, el `insert` de `ventas` también se revierte.
  -- `v_pct_proveedor_persistir` (no `v_pct_proveedor`): preserva NULL cuando
  -- fue la excepción de matriz, para que `aliados_b2b.programa_pct_proveedor`
  -- nunca confunda "respaldo sin configurar" con "el proveedor cobra 0%".
  select public.registrar_comision_b2b_programa(v_numero, p_actor, p_aliado_id, p_programa_id, p_base, v_pct_proveedor_persistir, v_pct_participacion, v_importe) into v_com_id;

  -- Excepción de matriz: el RPC YA generó la reserva con comisión B2B $0 (no se
  -- bloquea), pero el personal interno debe seguir viendo que falta configurar
  -- el % del proveedor — mismo aviso, ahora en su flujo normal de
  -- notificaciones (no solo en este jsonb de respuesta, que es transitorio).
  -- Reutiliza `f281_destinatarios` (281) tal cual: personal interno de la
  -- agencia del contrato recién creado, nunca un resolutor nuevo. Si
  -- `v_aviso_interno` es null (0% explícito, o el caso normal con % sí
  -- configurado) no se inserta nada — sin aviso para ninguno de esos casos.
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

-- Solo `service_role` (igual criterio que `soporte_rechazar`/`eliminar_contrato`/
-- cualquier otra RPC administrativa sensible de este proyecto): sin esto, CUALQUIER
-- sesión autenticada (agencia/freelance incluida, o un rol interno sin permiso real)
-- podía llamar la RPC directo contra PostgREST, aunque el Server Action de Next.js
-- (`reservarPrograma`/`contextoCrearContrato`) ya exigiera el rol correcto — el gate
-- de Next.js no protege el endpoint de Postgres, que es una superficie aparte.
revoke all on function public.programa_crear_venta_b2b_atomica(text, uuid, bigint, bigint, numeric, text, text, numeric, text, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.programa_crear_venta_b2b_atomica(text, uuid, bigint, bigint, numeric, text, text, numeric, text, numeric, jsonb) to service_role;

-- ── Registrar la comisión B2B de Programas (separada de la 205) ──────────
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
  v_rol      text;
  v          public.ventas;
  a          public.aliados;
  v_decimales int;
  v_fresco   numeric;
  v_id       bigint;
begin
  -- `p_actor`, no `mi_rol()` — mismo motivo que en `programa_crear_venta_b2b_
  -- atomica`: esta función también está bloqueada a `service_role` (no hay
  -- JWT de sesión), y aquí además se llama anidada desde esa misma función
  -- (dentro de la misma transacción, ya con el actor validado una vez).
  select u.rol::text into v_rol from public.usuarios u where u.id = p_actor and u.activo;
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

  if exists (select 1 from public.aliados_b2b b where b.numero_contrato = p_numero) then
    raise exception 'El contrato % ya tiene comisión B2B.', p_numero using errcode = '23505';
  end if;

  -- Defensa en profundidad: nunca confía a ciegas en el importe que le pasó
  -- la aplicación — lo recalcula con los MISMOS % congelados que recibió
  -- (no vuelve a leer `programas`: esos % ya fueron validados/bloqueados por
  -- `programa_confirmar_comision_b2b_numerar` momentos antes, en la misma
  -- reserva) y exige que coincida, igual criterio que la 205 con la comisión general.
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
    coalesce(v.precio_venta, 0), p_base, true,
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
