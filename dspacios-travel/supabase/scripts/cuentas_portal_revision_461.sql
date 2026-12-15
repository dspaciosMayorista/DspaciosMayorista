-- ─────────────────────────────────────────────────────────────────────────
-- CUENTAS DE REVISIÓN DEL PORTAL (agencia y freelance) · PR #461.   NO DESTRUCTIVA E IDEMPOTENTE.
-- Para la base de REVISIÓN (TEST) o una base local desechable. Nunca producción. Nada viene de producción.
--
-- QUÉ HACE: crea DOS cuentas sintéticas del portal de aliados, SOLO si todavía no existen, enlazadas a los aliados sintéticos que la semilla 461 ya creó:
--   agencia.461@t461.test    · rol agencia    · MAYORISTA · aliado 46101 «[461] Agencia Aurora»
--   freelance.461@t461.test  · rol freelance  · MAYORISTA · aliado 46102 «[461] Freelance Brisa»
--   Contraseña de revisión de las cuentas NUEVAS: Prueba461!  (la misma de las cuentas de la semilla; solo se escribe al CREAR la cuenta)
-- QUÉ NO HACE: no recrea cuentas, NO reinicia contraseñas, no toca ninguna cuenta existente (ni su rol, tenant, aliado o estado), no borra nada y no toca contratos, programas ni el avance de la revisión.
--   Si un correo ya existe en auth.users o en usuarios, se informa «EXISTE» y se deja EXACTAMENTE como está.
-- REQUISITOS: la semilla 461 aplicada (aliados 46101 y 46102 presentes). Si faltan, se detiene SIN escribir nada.
-- RE-EJECUCIÓN: segura; la segunda corrida informa «EXISTE» para ambas y no cambia ninguna fila.
-- Alcance del portal que se puede revisar con estas cuentas: ver docs/tecnico/comision-programa-461-servicios-adicionales.md §6.
-- ─────────────────────────────────────────────────────────────────────────
begin;
do $$
declare
  c record; j jsonb; cols text; v_pwd text; v_creadas int := 0; v_existentes int := 0;
begin
  if (select count(*) from public.aliados where id in (46101, 46102)) <> 2 then
    raise exception 'Faltan los aliados sintéticos 46101 y/o 46102 (semilla 461): no se creó ninguna cuenta y no se escribió nada.';
  end if;
  v_pwd := case when to_regprocedure('extensions.crypt(text,text)') is not null then extensions.crypt('Prueba461!', extensions.gen_salt('bf')) end;
  for c in select * from (values
      ('46100000-0000-4000-8000-000000000011'::uuid, 'agencia.461@t461.test',   '[461] Agencia Aurora (portal)',  'agencia',   46101::bigint),
      ('46100000-0000-4000-8000-000000000012'::uuid, 'freelance.461@t461.test', '[461] Freelance Brisa (portal)', 'freelance', 46102::bigint)
    ) v(id, email, nombre, rol, aliado_id)
  loop
    if exists (select 1 from auth.users where lower(email) = c.email) or exists (select 1 from public.usuarios where lower(email) = c.email) or exists (select 1 from auth.users where id = c.id) then
      v_existentes := v_existentes + 1;
      raise notice 'EXISTE   %: no se toca (ni contraseña, ni rol, ni aliado, ni estado).', c.email;
      continue;
    end if;
    j := jsonb_build_object('id', c.id, 'email', c.email, 'instance_id', '00000000-0000-0000-0000-000000000000', 'aud', 'authenticated', 'role', 'authenticated',
         'encrypted_password', coalesce(v_pwd, ''), 'email_confirmed_at', now(), 'raw_app_meta_data', jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
         'raw_user_meta_data', jsonb_build_object('nombre', c.nombre), 'created_at', now(), 'updated_at', now(),
         'confirmation_token', '', 'recovery_token', '', 'email_change_token_new', '', 'email_change', '', 'email_change_token_current', '', 'reauthentication_token', '', 'phone_change', '', 'phone_change_token', '');
    select string_agg(quote_ident(column_name), ',') into cols
      from information_schema.columns
     where table_schema = 'auth' and table_name = 'users' and is_generated = 'NEVER' and column_name in (select jsonb_object_keys(j));
    execute format('insert into auth.users (%1$s) select %1$s from jsonb_populate_record(null::auth.users, $1)', cols) using j;
    if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'identities' and column_name = 'provider_id') then
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), c.id, c.id::text, jsonb_build_object('sub', c.id::text, 'email', c.email, 'email_verified', true, 'phone_verified', false), 'email', now(), now(), now());
    end if;
    -- El disparador de auth.users crea la fila de `usuarios` (inactiva y sin rol): se completa SOLO esta fila recién creada.
    update public.usuarios set nombre = c.nombre, rol = c.rol::rol_usuario, tenant = 'mayorista', activo = true, aliado_id = c.aliado_id where id = c.id;
    if not found then
      raise exception 'No se creó la fila de usuarios para % (el disparador de auth.users no corrió). Se aborta sin cambios.', c.email;
    end if;
    -- La limpieza de la semilla solo borra lo REGISTRADO: estas cuentas quedan registradas como suyas (si el registro existe).
    if to_regclass('public.seed_461_registro') is not null then
      insert into public.seed_461_registro (tabla, pk) values ('auth.users', c.id::text), ('usuarios', c.id::text);
    end if;
    v_creadas := v_creadas + 1;
    raise notice 'CREADA   %: rol %, aliado %, contraseña de revisión Prueba461!', c.email, c.rol, c.aliado_id;
  end loop;
  raise notice 'RESUMEN: % cuenta(s) creada(s), % existente(s) sin tocar.', v_creadas, v_existentes;
end $$;
commit;
