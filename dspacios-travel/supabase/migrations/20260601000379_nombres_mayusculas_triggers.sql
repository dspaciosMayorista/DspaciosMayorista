-- ─────────────────────────────────────────────────────────────────
-- 379 · Política universal de nombres: mayúsculas en las COPIAS que se escriben dentro de la base
--
-- REGLA DEL DUEÑO (PR #462): todo nombre de persona, empresa o entidad se GUARDA en mayúsculas — clientes, pasajeros, aliados B2B (agencias, freelancers, empresas),
-- proveedores y personal interno. Esto SUPERA el alcance «solo cliente y pasajero» del encabezado de la 356 (la 356 sigue vigente y no se edita: su `upper()` de cliente/pasajero
-- queda redundante pero inofensivo con esta migración).
--
-- POR QUÉ SQL: la aplicación normaliza cada nombre ANTES de escribirlo (lib/texto/mayusculas.ts, en cada acción de servidor). Pero hay copias que nacen DENTRO de la base y que
-- ninguna acción TypeScript toca: la conversión de una cotización a contrato (`p75_priv.convertir_cotizacion_base`, 288/356) copia asesor, aliado y proveedor desde la cotización
-- (posiblemente histórica, que NUNCA se reescribe); `registrar_abono_moneda` copia el cliente y quien recibió; las RPC de pasajeros copian nombres. En vez de volver a embeber esas
-- funciones enormes (y atarse a su md5), se pone UN disparador BEFORE INSERT por tabla (12 en total), que mayusculiza solo las columnas de NOMBRE de la fila NUEVA. Nunca hace UPDATE de datos
-- existentes ni dispara en UPDATE: no se reescribe ningún registro histórico y una edición ajena a los nombres no toca los nombres guardados.
--
-- Columnas cubiertas (solo nombres; correo, teléfono, documento, notas, descripciones y claves técnicas NO se tocan):
--   ventas              cliente, titular_nombre, asesor, asesor_firma_nombre, agencia_nombre, agencia_asesor, freelance_nombre
--   contrato_pasajeros  nombre, nombres, apellidos
--   abonos              cliente, recibido_por
--   cuentas_por_pagar   proveedor   (el marcador «Sin especificar» NO es un nombre y se deja igual)
--   aliados_b2b         aliado
--   usuarios, aliados, proveedores, asesores, crm_contactos, crm_leads, b2b_solicitudes   nombre   (catálogos y perfiles: también los escribe quien NO pasa por una acción de este repositorio —
--                       registro con Google/correo, bots externos, RPC de alta—; el INSERT queda cubierto igual)
--
-- Orden: preflight_379 → 379 → postcheck_379. Aditiva (2 funciones + 12 disparadores). Rollback: supabase/scripts/rollback_379_nombres_mayusculas_triggers.sql
-- (borra disparadores y funciones; no revierte filas ya guardadas en mayúsculas).
-- ─────────────────────────────────────────────────────────────────

begin;

create or replace function public.nombre_en_mayusculas(p text) returns text
language sql immutable
as $$ select upper(btrim(p)) $$;

create or replace function public.tg_nombres_mayusculas() returns trigger
language plpgsql
as $$
declare
  i int;
  col text;
  v text;
  cambios jsonb := '{}'::jsonb;
  fila jsonb := to_jsonb(new);
begin
  for i in 0 .. tg_nargs - 1 loop
    col := tg_argv[i];
    v := fila ->> col;
    if v is null or lower(btrim(v)) = 'sin especificar' then continue; end if;
    cambios := cambios || jsonb_build_object(col, public.nombre_en_mayusculas(v));
  end loop;
  if cambios <> '{}'::jsonb then
    new := jsonb_populate_record(new, cambios);
  end if;
  return new;
end $$;

drop trigger if exists zz_nombres_mayusculas on public.ventas;
create trigger zz_nombres_mayusculas before insert on public.ventas for each row
  execute function public.tg_nombres_mayusculas('cliente', 'titular_nombre', 'asesor', 'asesor_firma_nombre', 'agencia_nombre', 'agencia_asesor', 'freelance_nombre');

drop trigger if exists zz_nombres_mayusculas on public.contrato_pasajeros;
create trigger zz_nombres_mayusculas before insert on public.contrato_pasajeros for each row
  execute function public.tg_nombres_mayusculas('nombre', 'nombres', 'apellidos');

drop trigger if exists zz_nombres_mayusculas on public.abonos;
create trigger zz_nombres_mayusculas before insert on public.abonos for each row
  execute function public.tg_nombres_mayusculas('cliente', 'recibido_por');

drop trigger if exists zz_nombres_mayusculas on public.cuentas_por_pagar;
create trigger zz_nombres_mayusculas before insert on public.cuentas_por_pagar for each row
  execute function public.tg_nombres_mayusculas('proveedor');

drop trigger if exists zz_nombres_mayusculas on public.aliados_b2b;
create trigger zz_nombres_mayusculas before insert on public.aliados_b2b for each row
  execute function public.tg_nombres_mayusculas('aliado');

drop trigger if exists zz_nombres_mayusculas on public.usuarios;
create trigger zz_nombres_mayusculas before insert on public.usuarios for each row
  execute function public.tg_nombres_mayusculas('nombre');

drop trigger if exists zz_nombres_mayusculas on public.aliados;
create trigger zz_nombres_mayusculas before insert on public.aliados for each row
  execute function public.tg_nombres_mayusculas('nombre');

drop trigger if exists zz_nombres_mayusculas on public.proveedores;
create trigger zz_nombres_mayusculas before insert on public.proveedores for each row
  execute function public.tg_nombres_mayusculas('nombre');

drop trigger if exists zz_nombres_mayusculas on public.asesores;
create trigger zz_nombres_mayusculas before insert on public.asesores for each row
  execute function public.tg_nombres_mayusculas('nombre');

drop trigger if exists zz_nombres_mayusculas on public.crm_contactos;
create trigger zz_nombres_mayusculas before insert on public.crm_contactos for each row
  execute function public.tg_nombres_mayusculas('nombre');

drop trigger if exists zz_nombres_mayusculas on public.crm_leads;
create trigger zz_nombres_mayusculas before insert on public.crm_leads for each row
  execute function public.tg_nombres_mayusculas('nombre');

drop trigger if exists zz_nombres_mayusculas on public.b2b_solicitudes;
create trigger zz_nombres_mayusculas before insert on public.b2b_solicitudes for each row
  execute function public.tg_nombres_mayusculas('nombre');

commit;
