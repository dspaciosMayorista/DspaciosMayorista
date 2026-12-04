-- ─────────────────────────────────────────────────────────────────────────────
-- 352 · Aviso de regeneración automática fallida (sin ocultar lo que sigue siendo verificado)
-- ─────────────────────────────────────────────────────────────────────────────
-- Cuando editar un hotel/bloqueo/servicio/vuelo dispara su propia regeneración del tarifario EN SEGUNDO PLANO (sin pantalla que la
-- esté esperando — ver `enSegundoPlano()` en app/(dashboard)/dashboard/paquetes/actions.ts) y esa generación falla DEFINITIVAMENTE,
-- hoy no queda ningún rastro visible para un operador: `armado_paquetes.tarifario_estado` pasa a 'fallido' exactamente igual que si
-- hubiera fallado un click MANUAL de «Generar tarifario» (sin forma de distinguir el uno del otro), hasta que alguien note el error
-- en los logs del servidor.
--
-- ⚠️ CORRECCIÓN sobre la primera versión de esta migración (revisada antes de aplicarse en ningún entorno): esa versión agregaba
-- un ocultamiento PROPIO (insertaba en `tarifario_fila_oculta` TODO lo publicado del paquete) — equivocado, porque YA EXISTEN dos
-- mecanismos que deciden exactamente eso, con más precisión, de forma SÍNCRONA al momento del cambio (no al momento del fallo):
--   · Cambios de `tarifa_hotel`/`hotel_temporadas` (260, `tarifario_evaluar_ocultar`/`tarifario_cambio_hotel`): evalúa POR COMBO
--     (hotel/categoría/régimen/noche) si el resultado efectivo (neto, vigencia ganadora) realmente cambió, y solo esos combos se
--     ocultan — el resto del paquete, con otros hoteles o combos que no cruzaron, SIGUE visible y cotizable de inmediato.
--   · Cambios de vuelo/servicio/armado (181, `tarifario_invalidar(..., p_bloquear=true)`): `tarifario_snapshot_publicable=false`
--     para TODO el paquete — correcto ahí porque quitar un vuelo/servicio del armado sí cambia el paquete completo.
-- Un ocultamiento adicional disparado por el FALLO (en vez de por el CAMBIO) solo podía duplicar lo ya oculto o, peor, ocultar de
-- más una tarifa que el mecanismo preciso ya había dejado correctamente visible — justo lo contrario de "conserva visibles las
-- tarifas que sigan verificadas". Esta versión NO oculta nada por su cuenta: delega esa decisión enteramente en lo que ya existe.
--
-- ⚠️ SEGUNDA CORRECCIÓN (revisada antes de aplicarse): la versión anterior de esta migración encendía el aviso con CUALQUIER
-- fallo de la cola, incluido uno ocurrido DESPUÉS de que la activación ya hubiera publicado el tarifario nuevo (fase
-- 'limpiando' = retirar las filas de la generación VIEJA, pura basura — el tarifario nuevo ya está 'listo' y publicado). Un
-- fallo de LIMPIEZA encendiendo el aviso era un falso positivo: afirmaba "la regeneración falló" sobre un paquete cuya
-- regeneración, de hecho, SÍ terminó bien. Corregido (punto 3 de abajo): la cola solo marca el aviso para fallos ANTES de
-- publicar; un fallo de limpieza se queda en el diagnóstico de la cola, nunca en `armado_paquetes`. De paso se cubre el hueco
-- simétrico: un fallo al INICIAR la regeneración (antes de que exista siquiera un token que capturar) tampoco encendía nada
-- (punto 2.bis).
--
-- Qué agrega (aditiva; no cambia ninguna regla de precio ni ninguna migración anterior):
--   1) `armado_paquetes.tarifario_fallo_automatico` (boolean, default false): true desde que CUALQUIER intento automático (en
--      segundo plano) falla definitivamente ANTES de publicar, hasta que una publicación válida (manual o automática) lo
--      apague. Nunca se BAJA por un fallo manual ni por un reintento (automático o manual) en curso — solo
--      `marcar_generacion_fallida`/`marcar_fallo_inicio_automatico`/la cola pueden SUBIRLO (con OR, o con un candado que nunca
--      pisa una publicación más reciente — nunca con una asignación que pueda bajarlo sin condición), y solo el trigger de
--      éxito (punto 4) lo apaga.
--   2) `marcar_generacion_fallida` (181) gana un quinto parámetro `p_automatico boolean default false`: cualquier llamador que no
--      lo pase sigue marcando un fallo MANUAL, comportamiento idéntico al de antes de esta migración. Bajo el MISMO candado de la
--      181 (generación Y revisión de fuente capturadas — un intento VIEJO nunca pisa el estado/error de uno más reciente):
--      `tarifario_fallo_automatico = tarifario_fallo_automatico OR p_automatico` — un reintento MANUAL que también falla
--      (`p_automatico=false`) nunca baja una bandera que ya estaba en `true` por un fallo automático anterior sin resolver.
--   2.bis) `marcar_fallo_inicio_automatico(p_paquete_id, p_error, p_generacion_observada, p_revision_observada)` (nueva):
--      cubre el fallo DEFINITIVO de `iniciar_generacion_tarifario` MISMO — ahí no existe todavía ningún token de un intento
--      EXITOSO que capturar, pero el paquete sigue identificado. Sin ese token, el candado NO puede apoyarse en una lectura
--      aparte hecha por `generarTarifario` ANTES de llamar a `iniciar_generacion_tarifario` (prohibido por la invariante de
--      la ronda 3 de auditoría de la 181 — "ni siquiera la moneda preliminar"): en vez de eso, `iniciar_generacion_
--      tarifario` (redefinida completa más abajo, misma firma/contrato de éxito) observa `tarifario_generacion`/
--      `tarifario_revision_fuente` DENTRO de su propia operación SQL, justo antes de intentar el `UPDATE`, y adjunta esos
--      dos valores al `DETAIL` de la excepción cuando el intento falla (formato `antes=<generacion>,<revision>`) — nunca
--      cambia su contrato de ÉXITO, que sigue devolviendo exactamente `(generacion, revision_capturada)` como hasta ahora.
--      `generarTarifario` lee ese `DETAIL` del MISMO error que ya tenía (nunca una consulta aparte) y, si pudo parsearlo,
--      lo reenvía tal cual a `marcar_fallo_inicio_automatico`, que solo actúa
--      `where tarifario_generacion = p_generacion_observada and tarifario_revision_fuente = p_revision_observada` — si
--      cualquiera de los dos ya avanzó cuando la marca (tardía) llega, es un no-op: cubre SIN DISTINCIÓN una generación más
--      reciente YA EN CURSO ('recalculando'), una publicación YA exitosa ('listo'), **y también** un cambio de fuente
--      COMPLETAMENTE AJENO que haya dejado el paquete de nuevo en 'pendiente' (p. ej. otra edición de hotel/tarifa, sin
--      relación con este intento) — los tres casos avanzan la generación o la revisión de fuente, así que los tres quedan
--      cubiertos por la misma comparación, sin necesitar distinguir `tarifario_estado` explícitamente. Solo la llama
--      `generarTarifario` cuando `opciones.segundoPlano` es true (un fallo manual nunca la invoca), el fallo es DEFINITIVO
--      (un timeout 57014, un bloqueo temporal 55P03 o un deadlock 40P01 — `esTimeoutPostgres`, que ahora reconoce las tres —
--      NUNCA la dispara: ninguna es un fallo real del intento, solo contención transitoria; no existe reintento alrededor
--      de esa llamada puntual, así que una se pierde sin aviso y el próximo cambio disparará un intento nuevo) Y se pudo
--      parsear lo observado (sin eso, nunca se llama — marcar a ciegas sin nada que comparar sería peor que no marcar).
--      Candado de la decisión completa: función pura `debeMarcarFalloInicioAutomatico` en `lib/tarifario/
--      regeneracionHotel.ts` (junto con el parser `parseAntesIniciarGeneracion`).
--   3) La COLA de publicación por lotes (260) puede marcar un fallo DEFINITIVO (`tarifario_publicacion_avanzar_i`) sin pasar por
--      `marcar_generacion_fallida` — es un trabajador de la base, sin la sesión del usuario que disparó la generación.
--      `tarifario_manifiesto` gana `origen_automatico boolean` (fijado por `tarifario_manifiesto_crear` al CREAR el manifiesto —
--      nunca se toca si el manifiesto ya existía, así una reanudación manual de un trabajo que empezó automático no lo despoja de
--      su origen) y los 3 puntos de fallo definitivo ANTES de publicar suben la misma bandera con el mismo OR. **El cuarto punto
--      (el `catch` genérico) solo la sube si `c.estado <> 'limpiando'`**: si ya se había activado (el tarifario nuevo quedó
--      'listo' en una transacción previa ya confirmada), lo que falla ahí es la limpieza de la generación vieja — basura, no la
--      publicación — y ese error se queda en `tarifario_publicacion_cola.ultimo_error` (el diagnóstico de la cola), sin tocar
--      `armado_paquetes` en absoluto. Un reintento TRANSITORIO de la cola (espera con backoff, antes de agotar los intentos, o
--      un paso de limpieza que simplemente no terminó de contar) nunca llega a ningún punto que escriba nada en `armado_paquetes`.
--   4) Trigger `tarifario_fallo_automatico_reset_trg` (BEFORE UPDATE OF tarifario_estado en armado_paquetes): apaga la bandera en
--      cuanto `tarifario_estado` vuelve a 'listo' — por CUALQUIER camino que lo ponga ahí (publicación manual, por lotes,
--      activación en segundo plano), sin tocar ninguna de las funciones que ya escriben 'listo'. Mientras tanto, un reintento
--      MANUAL en curso pone `tarifario_estado='recalculando'` (181, `iniciar_generacion_tarifario`) — NO 'listo' — así que la
--      bandera (y el aviso) sobreviven intactos a ese reintento, se resuelva bien o mal, hasta que de verdad se publique.
-- El aviso del listado de Paquetes (`paquetesConRegeneracionAutomaticaFallida`) filtra SOLO por esta bandera (nunca por
-- `tarifario_estado`): el estado puede estar transitoriamente en 'recalculando' durante un reintento y el aviso debe seguir ahí.
-- Deliberadamente NO suben esta bandera: una tarea en curso (ninguna ruta de fallo definitivo se alcanza mientras algo sigue en
-- curso), un vencimiento normal de vigencia (`lib/tarifario/vigencia.ts` nunca toca `tarifario_estado` ni esta columna), un fallo
-- de LIMPIEZA posterior a una publicación ya exitosa (punto 3), y un fallo EXCLUSIVAMENTE manual (ninguna de sus rutas pasa
-- `p_automatico`/`origen_automatico`, y `marcar_fallo_inicio_automatico` solo la llama el camino automático).
-- Requiere la 181 (marcar_generacion_fallida) y la 260 (tarifario_manifiesto/tarifario_publicacion_avanzar_i). Reaplicable tal cual
-- (idempotente): el preámbulo acepta tanto las firmas DE ANTES de esta migración como las que ella misma deja.
-- Preflight: supabase/scripts/preflight_352_regeneracion_automatica_fallida.sql · Postcheck: supabase/scripts/postcheck_352_regeneracion_automatica_fallida.sql
-- Rollback: supabase/scripts/rollback_352_regeneracion_automatica_fallida.sql
-- ─────────────────────────────────────────────────────────────────────────────
begin;

do $$
begin
  -- Acepta la firma DE ANTES de esta migración (181) Y la que esta misma migración deja (5 argumentos) — así una reaplicación de
  -- este archivo, ya migrado, no aborta por no encontrar la firma vieja que su propio cuerpo ya reemplazó la primera vez.
  if to_regprocedure('public.marcar_generacion_fallida(bigint,bigint,bigint,text)') is null
     and to_regprocedure('public.marcar_generacion_fallida(bigint,bigint,bigint,text,boolean)') is null then
    raise exception '352 ABORTADA: requiere marcar_generacion_fallida (migración 181), con o sin p_automatico.';
  end if;
  if to_regprocedure('public.iniciar_generacion_tarifario(bigint)') is null then
    raise exception '352 ABORTADA: requiere iniciar_generacion_tarifario (migración 181) — esta migración la redefine completa.';
  end if;
  if to_regclass('public.tarifario_manifiesto') is null
     or to_regprocedure('public.tarifario_publicacion_avanzar_i(bigint,bigint)') is null
     or (to_regprocedure('public.tarifario_manifiesto_crear(bigint,bigint,bigint,text,jsonb,jsonb,smallint,text,numeric,text)') is null
         and to_regprocedure('public.tarifario_manifiesto_crear(bigint,bigint,bigint,text,jsonb,jsonb,smallint,text,numeric,text,boolean)') is null) then
    raise exception '352 ABORTADA: requiere tarifario_manifiesto/tarifario_publicacion_avanzar_i/tarifario_manifiesto_crear (migración 260).';
  end if;
end $$;

-- ── 1. La bandera persistente ───────────────────────────────────────────────────────────────────────────────────────
alter table public.armado_paquetes add column if not exists tarifario_fallo_automatico boolean not null default false;
comment on column public.armado_paquetes.tarifario_fallo_automatico is
  '352: true desde que un intento AUTOMÁTICO (en segundo plano) falla definitivamente (directo o vía la cola de la 260), hasta que una publicación válida lo apaga (trigger tarifario_fallo_automatico_reset_trg). Nunca lo baja un fallo manual ni un reintento en curso — solo sube con OR.';

alter table public.tarifario_manifiesto add column if not exists origen_automatico boolean not null default false;
comment on column public.tarifario_manifiesto.origen_automatico is
  '352: true si el manifiesto se CREÓ para una regeneración en segundo plano (p_automatico de tarifario_manifiesto_crear). Se fija solo al insertar — una reanudación (manifiesto ya existente) nunca lo cambia, así un trabajo que empezó automático no pierde su origen si alguien lo reanuda a mano.';

-- ── 2. marcar_generacion_fallida — OR, nunca una asignación que pueda bajar la bandera ─────────────────────────────────
-- Overload nuevo con un parámetro más: hay que tumbar la firma de 4 argumentos primero (si no, Postgres guarda las DOS y una
-- llamada con 4 argumentos queda ambigua) — mismo criterio que usó la 234 con `aceptar_oferta_63`. `drop ... if exists` sobre una
-- firma que ya no existe (reaplicación de esta misma migración) es un no-op; `create or replace` (no `create` a secas) es lo que
-- deja la reaplicación idempotente de ahí en adelante.
drop function if exists public.marcar_generacion_fallida(bigint, bigint, bigint, text);

create or replace function public.marcar_generacion_fallida(
  p_paquete_id bigint,
  p_generacion bigint,
  p_revision_capturada bigint,
  p_error text,
  p_automatico boolean default false
)
returns void
language plpgsql
security invoker
as $$
begin
  if coalesce(public.mi_rol()::text, '') not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'marcar_generacion_fallida: rol sin permiso de escritura sobre armado_paquetes';
  end if;

  -- Mismo candado que la 181 (generación Y revisión de fuente capturadas): un intento VIEJO nunca pisa el estado/error/bandera de
  -- un intento más reciente. NUNCA toca tarifario_snapshot_publicable ni tarifario_fila_oculta (igual que antes de esta
  -- migración): el ocultamiento preciso ya lo deciden tarifario_evaluar_ocultar/tarifario_invalidar al momento del CAMBIO, no al
  -- momento del fallo — ver la cabecera de esta migración.
  update public.armado_paquetes
    set tarifario_estado = 'fallido',
        tarifario_error = left(coalesce(p_error, 'Error desconocido.'), 2000),
        tarifario_fallo_automatico = tarifario_fallo_automatico or p_automatico,
        tarifario_actualizado_en = now()
    where id = p_paquete_id
      and tarifario_generacion = p_generacion
      and tarifario_revision_fuente = p_revision_capturada;
end;
$$;

revoke all on function public.marcar_generacion_fallida(bigint, bigint, bigint, text, boolean) from public, anon;
grant execute on function public.marcar_generacion_fallida(bigint, bigint, bigint, text, boolean) to authenticated;

-- ── 2.bis. Fallo DEFINITIVO al INICIAR una regeneración automática (iniciar_generacion_tarifario mismo falla) ──────────
-- `marcar_generacion_fallida` exige generación+revisión capturadas — pero si `iniciar_generacion_tarifario` falla (paquete no
-- encontrado por una condición de carrera, un error técnico de conexión/base), nunca llega a producir el token de un intento
-- EXITOSO: no hay nada de eso que capturar. El paquete sigue IDENTIFICADO (`p_paquete_id` es un parámetro, no algo que
-- dependa del token), así que el aviso persistente no debe quedarse ciego a este caso solo porque falló más temprano de lo
-- normal.
--
-- `iniciar_generacion_tarifario` (181) se redefine COMPLETA (misma firma, mismo contrato de ÉXITO — nadie más la referencia
-- por hash) para observar `tarifario_generacion`/`tarifario_revision_fuente` DENTRO de su propia operación SQL, justo antes
-- de intentar el `UPDATE` que las habría incrementado — NUNCA una lectura aparte hecha por el caller (`generarTarifario`
-- sigue sin poder leer ninguna fuente antes de este RPC, invariante de la ronda 3 de auditoría intacta).
-- Si el intento falla, el manejador de excepción se bifurca según si esa observación existe:
--   · Sin "antes" (el paquete no existe: la SELECT previa tampoco encontró nada) — `RAISE;` sin argumentos, que relanza la
--     excepción ACTUAL EXACTAMENTE como llegó (SQLSTATE/mensaje/DETAIL/HINT/CONTEXT originales, lo que sea que traiga):
--     no hay nada que agregarle, así que no se reconstruye nada a mano.
--   · Con "antes" capturado — preserva el SQLSTATE y el mensaje ORIGINALES (vía `get stacked diagnostics` + `raise ...
--     using errcode = ..., message = ...`) y AGREGA el `DETAIL` (`antes=<generacion>,<revision>`) — así un timeout
--     57014/bloqueo 55P03/deadlock 40P01 sigue siendo clasificable como transitorio en TypeScript exactamente igual que
--     antes de esta migración, solo que el error también trae la versión "antes" para quien decida marcar el fallo más
--     tarde. Sin "antes" (rama de arriba), `generarTarifario` no intenta marcar nada (ver abajo) — un no-op sin riesgo,
--     porque esa marca tampoco encontraría fila alguna que tocar.
create or replace function public.iniciar_generacion_tarifario(p_paquete_id bigint)
returns table(generacion bigint, revision_capturada bigint)
language plpgsql
security invoker
as $$
declare
  v_gen_antes bigint;
  v_rev_antes bigint;
  v_sqlstate text;
  v_msg text;
begin
  if coalesce(public.mi_rol()::text, '') not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'iniciar_generacion_tarifario: rol sin permiso de escritura sobre armado_paquetes';
  end if;

  -- 352: observación DENTRO de esta misma operación SQL — nunca una lectura previa del caller. Solo diagnóstico: no decide
  -- nada aquí, no cambia qué intenta el UPDATE de abajo; si el paquete no existe, queda en NULL (sin nada que observar).
  select tarifario_generacion, tarifario_revision_fuente into v_gen_antes, v_rev_antes
    from public.armado_paquetes where id = p_paquete_id;

  begin
    return query
    update public.armado_paquetes
      set tarifario_generacion = tarifario_generacion + 1,
          tarifario_estado = 'recalculando'
      where id = p_paquete_id
      returning tarifario_generacion, tarifario_revision_fuente;

    if not found then
      raise exception 'iniciar_generacion_tarifario: paquete % no encontrado o sin permiso de escritura', p_paquete_id;
    end if;
  exception
    -- `query_canceled` (57014, timeout/cancelación) NO lo captura `others` por sí solo — hay que listarlo aparte (mismo
    -- criterio que `tarifario_publicacion_avanzar_i`, 260/352, punto 4 de arriba).
    when query_canceled or others then
      -- Sin "antes" que observar (paquete no encontrado: la SELECT de arriba tampoco encontró nada), no hay nada que
      -- adjuntar — `RAISE;` sin argumentos relanza la excepción ACTUAL tal cual (SQLSTATE, mensaje, DETAIL/HINT/CONTEXT
      -- originales, lo que sea que haya), sin reconstruir nada a mano. Reconstruirla con `raise exception using ...,
      -- detail = null` igual habría preservado SQLSTATE/mensaje, pero por qué tocar la excepción si no hay nada que
      -- agregarle — más simple, y nunca arriesga perder un HINT/CONTEXT propio de algún error nativo de Postgres.
      if v_gen_antes is null or v_rev_antes is null then
        raise;
      end if;
      -- Con "antes" capturado, preserva el SQLSTATE y el mensaje ORIGINALES (incluido el de la propia excepción "no
      -- encontrado" de arriba, que aquí ya no cae — "no encontrado" implica v_gen_antes/v_rev_antes nulos) — la
      -- clasificación transitorio/definitivo en TypeScript (esTimeoutPostgres) sigue viendo exactamente el mismo código
      -- que vería sin esta migración. Solo AGREGA el detail diagnóstico.
      get stacked diagnostics v_sqlstate = returned_sqlstate, v_msg = message_text;
      raise exception using errcode = v_sqlstate, message = v_msg, detail = format('antes=%s,%s', v_gen_antes, v_rev_antes);
  end;
end;
$$;

comment on function public.iniciar_generacion_tarifario(bigint) is
  'Paso 1 de la publicación atómica del tarifario: incrementa tarifario_generacion y devuelve, en la MISMA fila, la generación nueva y la tarifario_revision_fuente VIGENTE en este instante (a capturar por el caller ANTES de calcular). Migración 181. 352: si el intento falla Y se pudo observar generación/revisión DENTRO de esta misma operación (paquete existente), el DETAIL de la excepción lleva "antes=<generacion>,<revision>", preservando el SQLSTATE y el mensaje originales; si el paquete no existe (nada que observar), la excepción se relanza tal cual con RAISE, sin reconstruir nada. SECURITY INVOKER, sujeta a la policy de escritura de armado_paquetes.';
revoke all on function public.iniciar_generacion_tarifario(bigint) from public, anon;
grant execute on function public.iniciar_generacion_tarifario(bigint) to authenticated;

-- `marcar_fallo_inicio_automatico` — candado contra pisar una generación posterior: solo actúa si la generación Y la
-- revisión de fuente VIGENTES siguen siendo exactamente las que el caller observó ANTES del intento (ver arriba). Cubre
-- SIN DISTINCIÓN una generación más reciente YA EN CURSO ('recalculando'), una publicación YA exitosa ('listo'), y
-- también un cambio de fuente COMPLETAMENTE AJENO que haya dejado el paquete de nuevo en 'pendiente' (otra edición, sin
-- relación con este intento) — los tres avanzan la generación o la revisión de fuente, así que los tres quedan cubiertos
-- por la misma comparación. Se mantiene además `tarifario_estado not in ('recalculando', 'listo')` como verificación
-- EXPLÍCITA (en la práctica, ya implícita en la comparación de generación: ninguno de los dos estados se alcanza sin que
-- la generación haya avanzado) — documenta la intención sin depender solo de la aritmética.
drop function if exists public.marcar_fallo_inicio_automatico(bigint, text);

create or replace function public.marcar_fallo_inicio_automatico(p_paquete_id bigint, p_error text, p_generacion_observada bigint, p_revision_observada bigint)
returns void
language plpgsql
security invoker
as $$
begin
  if coalesce(public.mi_rol()::text, '') not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'marcar_fallo_inicio_automatico: rol sin permiso de escritura sobre armado_paquetes';
  end if;
  if p_generacion_observada is null or p_revision_observada is null then
    raise exception 'marcar_fallo_inicio_automatico: p_generacion_observada y p_revision_observada son obligatorios (lo observado por iniciar_generacion_tarifario dentro de su propia operación, antes del intento)';
  end if;

  update public.armado_paquetes
    set tarifario_estado = 'fallido',
        tarifario_error = left(coalesce(p_error, 'Error desconocido.'), 2000),
        tarifario_fallo_automatico = true,
        tarifario_actualizado_en = now()
    where id = p_paquete_id
      and tarifario_estado not in ('recalculando', 'listo')
      and tarifario_generacion = p_generacion_observada
      and tarifario_revision_fuente = p_revision_observada;
end;
$$;

revoke all on function public.marcar_fallo_inicio_automatico(bigint, text, bigint, bigint) from public, anon;
grant execute on function public.marcar_fallo_inicio_automatico(bigint, text, bigint, bigint) to authenticated;

-- ── 3. tarifario_manifiesto_crear — graba el origen SOLO al crear el manifiesto ────────────────────────────────────────
drop function if exists public.tarifario_manifiesto_crear(bigint, bigint, bigint, text, jsonb, jsonb, smallint, text, numeric, text);

create or replace function public.tarifario_manifiesto_crear(p_paquete_id bigint, p_generacion bigint, p_revision_capturada bigint, p_moneda text, p_lotes jsonb,
                                                            p_composicion jsonb default '[]'::jsonb, p_regla smallint default 1, p_modo text default null, p_trm numeric default null,
                                                            p_diagnostico text default null, p_automatico boolean default false)
returns text language plpgsql security definer set search_path = public, pg_temp set statement_timeout = '30s' set lock_timeout = '8s' as $$
declare v_gen bigint; v_n integer; v_filas integer; v_huella text; v_modo text; v_trm numeric; v_mp text; e public.tarifario_manifiesto; v_diag text := nullif(left(coalesce(p_diagnostico, ''), 2000), '');
begin
  if coalesce(public.mi_rol()::text, '') not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'tarifario_manifiesto_crear: rol sin permiso de escritura sobre tarifario_resultado';
  end if;
  if p_paquete_id is null or p_generacion is null or p_revision_capturada is null or p_moneda is null or p_moneda not in ('COP', 'USD') or p_lotes is null or jsonb_typeof(p_lotes) <> 'array' then
    raise exception 'tarifario_manifiesto_crear: parámetros obligatorios (moneda COP o USD; p_lotes arreglo)';
  end if;
  if p_composicion is null or jsonb_typeof(p_composicion) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_composicion) c where jsonb_typeof(c) <> 'object' or coalesce(c->>'fecha_ida', '') !~ '^\d{4}-\d{2}-\d{2}$'
                                                                         or (c ? 'servicios_incluidos' and jsonb_typeof(c->'servicios_incluidos') <> 'array')) then
    raise exception 'tarifario_manifiesto_crear: p_composicion debe ser un arreglo de {fecha_ida, servicios_incluidos[]}';
  end if;
  if p_modo is not null and p_modo <> 'cop_trm_63' then raise exception 'tarifario_manifiesto_crear: p_modo debe ser cop_trm_63 o no enviarse'; end if;
  if p_trm is not null and (p_trm = 'NaN'::numeric or p_trm <= 0 or p_trm >= 100000000000) then raise exception 'tarifario_manifiesto_crear: la TRM debe ser positiva y finita'; end if;
  v_n := jsonb_array_length(p_lotes);
  if v_n = 0 then raise exception 'tarifario_manifiesto_crear: el manifiesto no puede estar vacío'; end if;
  if exists (select 1 from jsonb_array_elements(p_lotes) with ordinality x(v, ord)
              where jsonb_typeof(x.v) <> 'object' or (x.v->>'lote') is distinct from x.ord::text or coalesce((x.v->>'filas'), '') !~ '^[1-9][0-9]*$' or coalesce(x.v->>'huella', '') !~ '^[0-9a-f]{64}$') then
    raise exception 'tarifario_manifiesto_crear: cada lote debe ser {lote (1..N contiguo), filas >= 1, huella sha256 hex}';
  end if;
  select sum((x.v->>'filas')::int) into v_filas from jsonb_array_elements(p_lotes) x(v);
  select encode(sha256(convert_to(string_agg((x.v->>'lote') || ':' || (x.v->>'filas') || ':' || (x.v->>'huella'), E'\n' order by x.ord), 'UTF8')), 'hex') into v_huella
    from jsonb_array_elements(p_lotes) with ordinality x(v, ord);

  select tarifario_generacion, modo_oferta, trm_oferta, moneda_publicacion into v_gen, v_modo, v_trm, v_mp from public.armado_paquetes where id = p_paquete_id for key share;
  if not found then raise exception 'tarifario_manifiesto_crear: paquete % no encontrado', p_paquete_id; end if;
  if v_gen <> p_generacion then return 'obsoleta'; end if;
  if p_modo is not null and (v_modo is distinct from 'cop_trm_63' or v_trm is distinct from p_trm or coalesce(v_mp, 'COP') is distinct from p_moneda) then return 'modo_cambio'; end if;

  select * into e from public.tarifario_manifiesto where paquete_id = p_paquete_id and generacion = p_generacion;
  if found then
    -- Reanudación (el mismo cálculo, otra petición): NUNCA se toca origen_automatico aquí — un trabajo que empezó automático
    -- sigue siéndolo aunque lo reanude una petición manual (y viceversa, aunque ese caso no se dé en la práctica).
    return case when e.huella = v_huella and e.composicion = p_composicion and e.regla = p_regla and e.modo is not distinct from p_modo and e.trm is not distinct from p_trm
                     and e.moneda = p_moneda and e.diagnostico is not distinct from v_diag
                then 'ok' else 'conflicto' end;   -- reanudar con el MISMO contenido, o es otro cálculo: generación nueva
  end if;
  insert into public.tarifario_manifiesto (paquete_id, generacion, revision_capturada, moneda, total_lotes, total_filas, huella, regla, composicion, modo, trm, diagnostico, origen_automatico)
    values (p_paquete_id, p_generacion, p_revision_capturada, p_moneda, v_n, v_filas, v_huella, p_regla, p_composicion, p_modo, p_trm, v_diag, p_automatico);
  insert into public.tarifario_manifiesto_lote (paquete_id, generacion, lote, filas, huella)
    select p_paquete_id, p_generacion, (x.v->>'lote')::int, (x.v->>'filas')::int, x.v->>'huella' from jsonb_array_elements(p_lotes) x(v);
  return 'ok';
end $$;
revoke all on function public.tarifario_manifiesto_crear(bigint, bigint, bigint, text, jsonb, jsonb, smallint, text, numeric, text, boolean) from public, anon;
grant execute on function public.tarifario_manifiesto_crear(bigint, bigint, bigint, text, jsonb, jsonb, smallint, text, numeric, text, boolean) to authenticated;

-- ── 4. La cola de publicación por lotes (260) también puede marcar un fallo DEFINITIVO sin pasar por marcar_generacion_fallida:
--       mismo criterio (OR con el origen del manifiesto, nunca una asignación que pueda bajar la bandera). Redefine
--       tarifario_publicacion_avanzar_i COMPLETA (misma firma; nadie más la referencia por hash) solo para agregar `v_auto` y
--       sumarlo a los 4 UPDATE de armado_paquetes que ya marcaban 'fallido' — el resto del cuerpo es IDÉNTICO al de la 260. ────
create or replace function public.tarifario_publicacion_avanzar_i(p_paquete_id bigint, p_generacion bigint)
returns text language plpgsql security definer set search_path = public, pg_temp set statement_timeout = '30s' set lock_timeout = '8s' as $$
declare
  c public.tarifario_publicacion_cola; v_lote integer; v_txt text; v_r text; v_n integer; v_max constant integer := 6; v_msg text; v_vigente boolean; v_estado_sql text; v_fatal boolean;
  v_auto boolean;
begin
  select * into c from public.tarifario_publicacion_cola where paquete_id = p_paquete_id for update skip locked;
  if not found then
    return case when exists (select 1 from public.tarifario_publicacion_cola where paquete_id = p_paquete_id) then 'ocupada' else 'sin_cola' end;
  end if;
  if c.generacion <> p_generacion then return 'otra_generacion'; end if;
  if c.estado = 'fallida' then return 'fallida'; end if;
  select (tarifario_generacion = c.generacion) into v_vigente from public.armado_paquetes where id = p_paquete_id;
  if c.estado = 'pendiente' and v_vigente is not true then delete from public.tarifario_publicacion_cola where paquete_id = p_paquete_id; return 'obsoleta'; end if;
  -- 352: origen del manifiesto de ESTA generación — sube tarifario_fallo_automatico (con OR) en los 4 puntos de fallo DEFINITIVO de abajo. `coalesce(..., false)`: sin manifiesto (no debería
  -- pasar con la cola viva) nunca sube la bandera por accidente.
  select coalesce(m.origen_automatico, false) into v_auto from public.tarifario_manifiesto m where m.paquete_id = p_paquete_id and m.generacion = c.generacion;
  v_auto := coalesce(v_auto, false);

  begin
    if c.estado = 'limpiando' then
      v_n := public.tarifario_lote_limpiar_i(p_paquete_id, 250);
      if v_n <= 0 then delete from public.tarifario_publicacion_cola where paquete_id = p_paquete_id; return 'listo'; end if;
      update public.tarifario_publicacion_cola set proximo_intento = now(), actualizado_en = now() where paquete_id = p_paquete_id;
      return 'limpieza:' || v_n;
    end if;

    select l.lote into v_lote from public.tarifario_manifiesto_lote l
     where l.paquete_id = p_paquete_id and l.generacion = c.generacion
       and not exists (select 1 from public.tarifario_lote_control k where k.paquete_id = l.paquete_id and k.generacion = l.generacion and k.lote = l.lote)
     order by l.lote limit 1;
    if v_lote is null then
      v_r := public.tarifario_lote_activar_i(p_paquete_id, c.generacion);
      if v_r = 'ok' then
        delete from public.tarifario_lote_espera where paquete_id = p_paquete_id and generacion = c.generacion;
        update public.tarifario_publicacion_cola set estado = 'limpiando', intentos = 0, proximo_intento = now(), ultimo_error = null, actualizado_en = now() where paquete_id = p_paquete_id;
        return 'activada';
      elsif v_r in ('obsoleta', 'fuente_cambio', 'modo_cambio') then
        delete from public.tarifario_publicacion_cola where paquete_id = p_paquete_id;   -- el cálculo quedó superado: hay que generar de nuevo
        return v_r;
      else
        v_msg := 'La activación se rechazó: ' || v_r;
        update public.tarifario_publicacion_cola set estado = 'fallida', ultimo_error = v_msg, actualizado_en = now() where paquete_id = p_paquete_id;
        update public.armado_paquetes set tarifario_estado = 'fallido', tarifario_error = 'La publicación en segundo plano no se pudo completar. Vuelve a pulsar «Generar tarifario».',
               tarifario_fallo_automatico = tarifario_fallo_automatico or v_auto where id = p_paquete_id and tarifario_generacion = c.generacion;
        return 'detenida:' || v_r;
      end if;
    end if;

    select e.texto into v_txt from public.tarifario_lote_espera e where e.paquete_id = p_paquete_id and e.generacion = c.generacion and e.lote = v_lote;
    if not found then
      v_msg := 'Falta en espera el lote ' || v_lote;
      update public.tarifario_publicacion_cola set estado = 'fallida', ultimo_error = v_msg, actualizado_en = now() where paquete_id = p_paquete_id;
      update public.armado_paquetes set tarifario_estado = 'fallido', tarifario_error = 'La publicación en segundo plano no se pudo completar. Vuelve a pulsar «Generar tarifario».',
             tarifario_fallo_automatico = tarifario_fallo_automatico or v_auto where id = p_paquete_id and tarifario_generacion = c.generacion;
      return 'detenida:sin_espera';
    end if;
    v_r := public.tarifario_lote_agregar_i(p_paquete_id, c.generacion, v_lote, v_txt);
    if v_r = 'ok' then
      delete from public.tarifario_lote_espera where paquete_id = p_paquete_id and generacion = c.generacion and lote = v_lote;
      update public.tarifario_publicacion_cola set intentos = 0, proximo_intento = now(), ultimo_error = null, actualizado_en = now() where paquete_id = p_paquete_id;
      return 'lote:' || v_lote;
    elsif v_r in ('obsoleta', 'fuente_cambio') then
      delete from public.tarifario_publicacion_cola where paquete_id = p_paquete_id;
      return v_r;
    else
      v_msg := 'El lote ' || v_lote || ' se rechazó: ' || v_r;
      update public.tarifario_publicacion_cola set estado = 'fallida', ultimo_error = v_msg, actualizado_en = now() where paquete_id = p_paquete_id;
      update public.armado_paquetes set tarifario_estado = 'fallido', tarifario_error = 'La publicación en segundo plano no se pudo completar. Vuelve a pulsar «Generar tarifario».',
             tarifario_fallo_automatico = tarifario_fallo_automatico or v_auto where id = p_paquete_id and tarifario_generacion = c.generacion;
      return 'detenida:' || v_r;
    end if;
  exception
    when query_canceled or others then
      get stacked diagnostics v_msg = message_text, v_estado_sql = returned_sqlstate;
      -- Un error DETERMINISTA (integridad 23, dato malformado 22, sintaxis/permiso 42 o una validación propia P0001) no se arregla reintentando: la publicación se detiene YA, invisible, y el
      -- error llega a quien la espera. Lo transitorio (espera de candado 55P03, timeout 57014, deadlock 40P01, conexión, recursos) se reintenta con espera creciente hasta v_max.
      v_fatal := left(v_estado_sql, 2) in ('22', '23', '42') or v_estado_sql = 'P0001';
      update public.tarifario_publicacion_cola
         set intentos = intentos + 1, ultimo_error = left(v_estado_sql || ': ' || v_msg, 500), actualizado_en = now(),
             proximo_intento = now() + make_interval(secs => least(600, 10 * power(2, intentos))),
             estado = case when v_fatal or intentos + 1 >= v_max then 'fallida' else estado end
       where paquete_id = p_paquete_id;
      -- 352: si YA estábamos en 'limpiando' al entrar a esta llamada, la activación (tarifario_lote_activar_i) ya corrió y el
      -- tarifario NUEVO quedó publicado y 'listo' en una transacción PREVIA, ya confirmada — lo que falla aquí es solo retirar
      -- las filas de la generación VIEJA (limpieza de basura), nunca la publicación en sí. Un fallo de limpieza NUNCA debe
      -- revertir eso ni encender el aviso: el error ya quedó arriba, en tarifario_publicacion_cola.ultimo_error (el
      -- "diagnóstico de la cola"), que es lo único que se actualiza en ese caso — armado_paquetes queda intacto.
      if c.estado <> 'limpiando' and (v_fatal or c.intentos + 1 >= v_max) then
        update public.armado_paquetes set tarifario_estado = 'fallido', tarifario_error = 'La publicación en segundo plano no se pudo completar. Vuelve a pulsar «Generar tarifario».',
               tarifario_fallo_automatico = tarifario_fallo_automatico or v_auto where id = p_paquete_id and tarifario_generacion = c.generacion;
      end if;
      if v_fatal then return 'detenida:' || v_estado_sql; end if;
      return 'error:' || left(v_msg, 200);
  end;
end $$;
revoke all on function public.tarifario_publicacion_avanzar_i(bigint, bigint) from public, anon, authenticated;

-- ── 5. Limpieza al volver a 'listo' — por cualquier camino, manual o automático ─────────────────────────────────────────
-- Solo lee/escribe NEW (nunca consulta otra tabla, a diferencia de tarifario_pub_monolitica/181-260, que sí necesita SECURITY
-- DEFINER para poder leer tarifario_manifiesto): le basta el permiso que ya tenía la sentencia UPDATE que disparó el trigger (sea
-- la de marcar_generacion_fallida, con rol invoker, o la de un RPC SECURITY DEFINER como tarifario_lote_activar_i).
create or replace function public.tarifario_fallo_automatico_reset()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.tarifario_estado = 'listo' then
    new.tarifario_fallo_automatico := false;
  end if;
  return new;
end;
$$;
revoke all on function public.tarifario_fallo_automatico_reset() from public, anon, authenticated;

drop trigger if exists tarifario_fallo_automatico_reset_trg on public.armado_paquetes;
create trigger tarifario_fallo_automatico_reset_trg
  before update of tarifario_estado on public.armado_paquetes
  for each row execute function public.tarifario_fallo_automatico_reset();

notify pgrst, 'reload schema';

commit;
