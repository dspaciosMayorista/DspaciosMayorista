-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- 380 · Cuenta de cobro: una aceptación solo se registra si los nombres que congela siguen siendo los vivos (PR #462, R380-1)
--
-- PROBLEMA. La aplicación arma el snapshot de la cuenta de cobro leyendo nombres (cliente, aliado, titular de la cuenta, compañía) y luego llama a aceptar_cuenta_cobro (318). Entre la lectura y el
-- INSERT puede terminar una operación masiva sobre nombres (la 381 al aplicarse o al deshacerse): el INSERT espera su bloqueo y, al liberarse, congela nombres que ya no son los vivos. Una aceptación
-- así quedaría registrada «correctamente» pero con un documento distinto al que el sistema muestra (la app pediría volver a aceptar). Avisar o detectar después no cierra el hueco.
--
-- QUÉ HACE. Un disparador BEFORE INSERT sobre cuenta_cobro_aceptaciones que, en el momento de insertar (y por tanto DESPUÉS de haber esperado cualquier bloqueo), vuelve a leer los nombres vivos con una
-- instantánea nueva y rechaza la aceptación si el snapshot congela un nombre distinto. NO modifica ninguna migración aplicada: ni la 318 (la función aceptar_cuenta_cobro queda intacta) ni la tabla
-- (sigue siendo inmutable: update/delete siguen prohibidos). Es un error de «reintenta» (SQLSTATE 40001, CUENTA_COBRO_DESFASADA): la aplicación ya lo muestra como «No se pudo guardar. Intenta de nuevo.»
-- y el reintento vuelve a leer los nombres vivos, por lo que se registra una aceptación coherente. No se persiste nada inconsistente.
--
-- QUÉ COMPRUEBA (solo lo que se puede derivar con certeza; si la fila de referencia no existe no se comprueba nada, así los datos sintéticos de las pruebas de la 318 siguen pasando):
--   · concepto: contiene « — Cliente <ventas.cliente>» del contrato del snapshot (si el contrato existe y, en cuentas «cu:», es la misma vida del contrato)
--   · titular de la cuenta: igual a aliados.nombre del aliado del snapshot (si el snapshot lo trae)
--   · compañía: igual a coalesce(nullif(nombre_comercial,''), nullif(razon_social,''), 'D''SPACIOS TRAVEL') de la agencia del contrato (la misma regla que usa la acción de aceptación)
--   · nombre del aliado: si NO es exactamente ninguno de los nombres vivos candidatos (aliados_b2b.aliado de la clave «ab:», freelance_nombre, agencia_nombre) pero SÍ coincide con alguno ignorando
--     mayúsculas y espacios, es el mismo nombre con otra grafía (justo lo que hace la 381) → se rechaza. Un nombre que no se parece a ningún candidato (p. ej. el del perfil) no se toca.
--
-- ORDEN: 380 antes que 381 (la 381 y su rollback exigen este guarda). Es aditiva, no cambia datos, no bloquea la lectura. Rollback: supabase/scripts/rollback_380_cuenta_cobro_nombres_vigentes.sql
-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

begin;
set local lock_timeout = '15s';

create or replace function public.tg_cuenta_cobro_nombres_vigentes() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v public.ventas%rowtype; hay_v boolean; titular_vivo text; hay_aliado boolean; ag public.agencias%rowtype; esperado_comp text;
  ab_aliado text; cand text[]; nombre_snap text; mal text[] := '{}';
begin
  select * into v from public.ventas where numero_contrato = new.snapshot ->> 'numeroContrato';
  hay_v := found;
  -- Una cuenta «cu:<uid>» pertenece a UNA vida del contrato: si el número ya lo usa otra vida, no hay con qué comparar.
  if hay_v and new.clave like 'cu:%' and v.contrato_uid::text is distinct from substr(new.clave, 4) then hay_v := false; end if;

  if hay_v and v.cliente is not null and btrim(v.cliente) <> '' and position(' — Cliente ' || v.cliente in coalesce(new.snapshot ->> 'concepto', '')) = 0 then mal := array_append(mal, 'cliente'); end if;

  select nombre into titular_vivo from public.aliados where id = new.aliado_id;
  hay_aliado := found;
  if hay_aliado and (new.snapshot #>> '{aliado,titularCuenta}') is not null and (new.snapshot #>> '{aliado,titularCuenta}') is distinct from titular_vivo then mal := array_append(mal, 'titular'); end if;

  if hay_v then
    select * into ag from public.agencias where tenant = case when v.tenant in ('mayorista', 'minorista') then v.tenant else 'mayorista' end;
    esperado_comp := coalesce(nullif(ag.nombre_comercial, ''), nullif(ag.razon_social, ''), 'D''SPACIOS TRAVEL');
    if (new.snapshot #>> '{compania,nombre}') is distinct from esperado_comp then mal := array_append(mal, 'compañía'); end if;
  end if;

  if new.clave ~ '^ab:[0-9]+$' then select aliado into ab_aliado from public.aliados_b2b where id = substr(new.clave, 4)::bigint; end if;
  cand := array_remove(array[ab_aliado, case when hay_v then v.freelance_nombre end, case when hay_v then v.agencia_nombre end], null);
  nombre_snap := new.snapshot #>> '{aliado,nombre}';
  if nombre_snap is not null and not (nombre_snap = any (cand))
     and exists (select 1 from unnest(cand) c where lower(btrim(c)) = lower(btrim(nombre_snap))) then mal := array_append(mal, 'aliado'); end if;

  if array_length(mal, 1) is not null then
    raise exception 'CUENTA_COBRO_DESFASADA: la cuenta de cobro se preparó con un nombre (%) que cambió antes de registrarse la aceptación; no se registró nada.', array_to_string(mal, ', ')
      using errcode = '40001', hint = 'Recarga la cuenta de cobro y vuelve a aceptar la versión nueva.';
  end if;
  return new;
end $$;

revoke all on function public.tg_cuenta_cobro_nombres_vigentes() from public, anon, authenticated, service_role;

drop trigger if exists trg_cuenta_cobro_nombres_vigentes on public.cuenta_cobro_aceptaciones;
create trigger trg_cuenta_cobro_nombres_vigentes before insert on public.cuenta_cobro_aceptaciones
  for each row execute function public.tg_cuenta_cobro_nombres_vigentes();

-- Verificación propia: si el guarda no quedó instalado y habilitado, la migración no se confirma.
do $$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cuenta_cobro_aceptaciones'::regclass and tgname = 'trg_cuenta_cobro_nombres_vigentes' and tgenabled = 'O' and not tgisinternal) then
    raise exception 'M380: el disparador trg_cuenta_cobro_nombres_vigentes no quedó activo';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cuenta_cobro_aceptaciones'::regclass and tgname = 'trg_cuenta_cobro_aceptaciones_inmutable' and tgenabled = 'O') then
    raise exception 'M380: la inmutabilidad de las aceptaciones (318) no está activa';
  end if;
end $$;

commit;
