-- 371 · COTIZACIONES DE PROGRAMA — interés de un visitante anónimo + aviso al personal interno. PR #461. Aditiva.
--
-- Contexto: la cotización de un PROGRAMA (B2B y B2C anónimo) reutiliza la tabla `cotizaciones` (tipo = 'programa', sin cambios de esquema: `tipo` no tiene CHECK), `/cot/[token]` y `solicitar_contrato_cotizacion` (323).
-- Lo único nuevo es «expresar interés» de un visitante sin sesión:
--   · `cotizacion_programa_intereses`: UNA fila por cotización (UNIQUE) → protección contra duplicados por construcción, aunque el visitante pulse varias veces o haya dos pestañas.
--   · `avisos.tipo` admite 'interes_cotizacion_programa'. Destinatarios: usuarios ACTIVOS con permiso de gestionar cotizaciones/ventas (superadmin, gerencia, administración, operaciones, venta) del tenant de la cotización
--     (superadmin de cualquiera). NO se usa la lista fija de correos de `config_solicitudes`.
--   · La función es SECURITY DEFINER y SOLO la ejecuta service_role (la acción de servidor valida antes); nunca crea contrato, abono ni obligación con proveedor.
do $$
begin
  if to_regclass('public.cotizaciones') is null or to_regclass('public.avisos') is null then
    raise exception 'La migración 371 requiere public.cotizaciones y public.avisos';
  end if;
end $$;

-- avisos.tipo: se AGREGA un tipo a la lista VIGENTE; nunca se reemplaza por una lista fija (la 323/340/355 ya lo hicieron y borraron tipos: ver 362). Se reconstruye desde la definición actual del CHECK, se conserva
-- cada tipo admitido y cada tipo que ya exista en las filas de `avisos` (p. ej. cotizacion_publica y compra_por_vencer de la consolidada), y se suma 'interes_cotizacion_programa'. Idempotente; si el CHECK no tiene la forma esperada ABORTA sin cambios.
do $$
declare
  v_def text; v_lista text; v_tipos text[] := '{}'; v_tipo text;
begin
  select pg_get_constraintdef(oid) into v_def from pg_constraint where conrelid = 'public.avisos'::regclass and conname = 'avisos_tipo_check';
  if v_def is null then raise exception '371 ABORTADA: falta el CHECK avisos_tipo_check.'; end if;
  v_lista := substring(v_def from 'ARRAY\[(.*)\]');
  if v_lista is null then raise exception '371 ABORTADA: no se pudo leer la lista de tipos de avisos_tipo_check: %', v_def; end if;
  for v_tipo in select distinct t from unnest(array['interes_cotizacion_programa'] || coalesce((select array_agg(distinct tipo) from public.avisos), '{}')) t loop
    if v_tipo is not null and position(quote_literal(v_tipo) in v_lista) = 0 then v_tipos := v_tipos || v_tipo; end if;
  end loop;
  if cardinality(v_tipos) > 0 then
    alter table public.avisos drop constraint avisos_tipo_check;
    execute format('alter table public.avisos add constraint avisos_tipo_check check (tipo = any (array[%s%s]))', v_lista, (select string_agg(format(', %L', t), '') from unnest(v_tipos) t));
  end if;
end $$;

create table if not exists public.cotizacion_programa_intereses (
  id            bigserial primary key,
  cotizacion_id bigint not null unique references public.cotizaciones(id) on delete cascade,
  creado_en     timestamptz not null default now(),
  mensaje       text check (mensaje is null or char_length(mensaje) <= 500),
  notificados   integer not null default 0
);
alter table public.cotizacion_programa_intereses enable row level security;   -- sin políticas: solo service_role (que salta la RLS)
revoke all on public.cotizacion_programa_intereses from anon, authenticated, public;
grant select, insert, update on public.cotizacion_programa_intereses to service_role;
grant usage, select on sequence public.cotizacion_programa_intereses_id_seq to service_role;

create or replace function public.cotizacion_programa_registrar_interes(p_cotizacion_id bigint, p_mensaje text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  c record; v_id bigint; v_n integer; v_hoy date := (now() at time zone 'America/Bogota')::date;
begin
  select id, codigo, tipo, estado, tenant, vigencia_hasta, fecha_salida, numero_contrato into c from public.cotizaciones where id = p_cotizacion_id for update;
  if not found or c.tipo <> 'programa' then raise exception 'INTERES_NO_ENCONTRADA: la cotización no existe.' using errcode = 'F4701'; end if;
  if c.numero_contrato is not null then raise exception 'INTERES_YA_CONVERTIDA: esta cotización ya es un contrato.' using errcode = 'F4702'; end if;
  if c.estado <> 'abierta' then raise exception 'INTERES_NO_APLICA: la cotización no está abierta.' using errcode = 'F4703'; end if;
  if c.vigencia_hasta is not null and c.vigencia_hasta < v_hoy then raise exception 'INTERES_VENCIDA: la cotización venció; genera una nueva.' using errcode = 'F4704'; end if;
  if c.fecha_salida is not null and c.fecha_salida < v_hoy then raise exception 'INTERES_SALIDA_PASADA: la fecha de salida ya pasó; genera una nueva.' using errcode = 'F4705'; end if;
  insert into public.cotizacion_programa_intereses (cotizacion_id, mensaje) values (c.id, nullif(btrim(p_mensaje), ''))
    on conflict (cotizacion_id) do nothing returning id into v_id;
  if v_id is null then
    return jsonb_build_object('estado', 'ya_registrado', 'notificados', (select notificados from public.cotizacion_programa_intereses where cotizacion_id = c.id));
  end if;
  insert into public.avisos (usuario_id, tipo, numero_contrato, cotizacion_id)
  select r.id, 'interes_cotizacion_programa', c.codigo, c.id
    from public.usuarios r
   where r.activo is true and r.rol in ('superadmin', 'gerencia', 'administracion', 'operaciones', 'venta') and (r.rol = 'superadmin' or r.tenant = c.tenant);
  get diagnostics v_n = row_count;
  update public.cotizacion_programa_intereses set notificados = v_n where id = v_id;
  return jsonb_build_object('estado', 'registrado', 'notificados', v_n);
end
$fn$;
revoke all on function public.cotizacion_programa_registrar_interes(bigint, text) from public, anon, authenticated;
grant execute on function public.cotizacion_programa_registrar_interes(bigint, text) to service_role;
