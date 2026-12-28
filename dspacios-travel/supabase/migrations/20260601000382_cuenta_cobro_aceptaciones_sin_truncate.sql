-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- 382 · cuenta_cobro_aceptaciones: quitar TRUNCATE a anon y authenticated (PR #462, hallazgo de permisos de la 380)
--
-- HALLAZGO (TEST compartido, preflight_380 control 30). anon y authenticated tenían TRUNCATE efectivo sobre public.cuenta_cobro_aceptaciones. SELECT, INSERT, UPDATE y DELETE ya estaban denegados
-- para ambos y PUBLIC no tenía ninguno. TRUNCATE es el hueco que importa: NO dispara los disparadores por fila (la inmutabilidad de la 318 es BEFORE UPDATE OR DELETE FOR EACH ROW) y RLS no se le aplica,
-- así que con ese privilegio un cliente con el JWT de cualquier usuario podría vaciar el historial de aceptaciones firmadas. El dueño lo corrigió A MANO en TEST con
--     REVOKE TRUNCATE ON TABLE public.cuenta_cobro_aceptaciones FROM anon, authenticated;
-- y el diagnóstico de seguimiento y el postcheck_380 pasaron. PRODUCCIÓN NO se ha corregido: esta migración lo hace allí y deja el mismo resultado en cualquier otra base.
-- (La 318 ya hace `revoke all ... from public, anon, authenticated` sobre la tabla; el privilegio llegó por otra vía que el repositorio no registra. Esta migración no investiga el origen: fija el estado correcto.)
--
-- QUÉ HACE (y nada más):
--   · REVOKE TRUNCATE sobre ESA tabla, solo de anon y authenticated. Sin CASCADE. No toca otras tablas, otros roles (service_role incluido), privilegios por defecto, RLS, disparadores ni datos.
--   · Es idempotente: revocar lo que ya no está concedido no hace nada (TEST ya está corregido; producción puede no estarlo). Se puede correr antes o después de la 380/381; el orden no importa
--     (necesita solo la 318). Conviene correrla ANTES del postcheck_380: su control 23 cuenta TRUNCATE como escritura directa y marca FALLA mientras exista el privilegio.
--   · FALLA CERRADO si, tras el REVOKE, anon o authenticated siguen con TRUNCATE efectivo. Eso solo ocurre si el privilegio llega por una vía que un REVOKE del dueño no puede ni debe quitar aquí:
--       (a) PUBLIC tiene TRUNCATE, (b) lo heredan de OTRO rol del que son miembros (no se cambia ninguna membresía de rol), o (c) lo concedió otro otorgante distinto del dueño de la tabla.
--     En ese caso la migración aborta completa (nada cambia) con M382_TRUNCATE_PERSISTE y dice cuál de las tres vías es. Es una decisión del dueño de la base, no una que se tome en silencio.
--
-- SIN ROLLBACK ORDINARIO, A PROPÓSITO. Deshacer esta migración sería volver a CONCEDER TRUNCATE a anon y authenticated, es decir reabrir el hueco. No se entrega ese script. No se pierde ningún dato ni se
-- cambia ninguna estructura: solo desaparece un privilegio, de modo que no hay nada que restaurar. Si algún día hubiera una razón real para devolverlo, sería una decisión explícita y manual del dueño
-- (un GRANT escrito a propósito), no una reversión automática.
--
-- Orden respecto a otras: independiente. Solo quita un privilegio (cambia la ACL de una tabla, no sus datos ni su estructura); lock_timeout de 15 s por si otra sesión retiene la tabla.
-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

begin;
set local lock_timeout = '15s';

do $$
begin
  if to_regclass('public.cuenta_cobro_aceptaciones') is null then
    raise exception using errcode = 'P0001', message = 'M382_REQUIERE_318: no existe public.cuenta_cobro_aceptaciones (migración 318). No se cambió nada.';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') or not exists (select 1 from pg_roles where rolname = 'authenticated') then
    raise exception using errcode = 'P0001', message = 'M382_ROLES: faltan los roles anon o authenticated. No se cambió nada.';
  end if;
end $$;

revoke truncate on table public.cuenta_cobro_aceptaciones from anon, authenticated;

-- Verificación dentro de la misma transacción: si el privilegio sigue efectivo, decir POR QUÉ y deshacerlo todo.
do $$
declare
  t constant regclass := 'public.cuenta_cobro_aceptaciones';
  rol text; via_public boolean; via_miembro text; via_otorgante boolean; msg text := '';
begin
  foreach rol in array array['anon', 'authenticated'] loop
    if has_table_privilege(rol, t, 'TRUNCATE') then
      select exists (select 1 from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where c.oid = t and a.grantee = 0 and a.privilege_type = 'TRUNCATE') into via_public;
      select string_agg(r.rolname, ', ' order by r.rolname) into via_miembro
        from pg_roles r, pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
       where c.oid = t and a.grantee = r.oid and a.privilege_type = 'TRUNCATE' and r.rolname <> rol and pg_has_role(rol, r.oid, 'USAGE');
      select exists (select 1 from pg_class c, aclexplode(c.relacl) a, pg_roles r where c.oid = t and a.grantee = r.oid and r.rolname = rol and a.privilege_type = 'TRUNCATE' and a.grantor <> c.relowner) into via_otorgante;
      msg := msg || format(' [%s: vía PUBLIC=%s · vía membresía de rol=%s · concedido por otro otorgante=%s]', rol, via_public, coalesce(via_miembro, 'ninguna'), via_otorgante);
    end if;
  end loop;
  if msg <> '' then
    raise exception using errcode = 'P0001', message = 'M382_TRUNCATE_PERSISTE: tras el REVOKE anon/authenticated aún tienen TRUNCATE efectivo sobre cuenta_cobro_aceptaciones.' || msg
      || ' Esta migración no cambia membresías de rol ni privilegios de PUBLIC ni de otros otorgantes: decida el dueño de la base. No se cambió nada.';
  end if;
end $$;

commit;
