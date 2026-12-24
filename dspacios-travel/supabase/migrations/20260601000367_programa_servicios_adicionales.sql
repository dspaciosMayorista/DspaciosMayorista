-- 367 · PROGRAMAS — servicios adicionales (asistencia médica de OTRO proveedor y demás servicios del catálogo) configurados por programa. PR #461.
--
-- Aclaración del dueño: el «Precio de venta del proveedor» es el precio de venta del PROGRAMA BASE; no impide agregar asistencia médica u otro servicio de un proveedor distinto.
-- Esta migración guarda, por programa, QUÉ servicios del catálogo `servicios_adicionales` pueden o deben acompañarlo y de DÓNDE sale su inclusión (explícito, no inferido de la modalidad):
--   · origen = 'opcional'                  → el comprador lo elige al reservar; se cobra aparte y genera su obligación con SU proveedor.
--   · origen = 'obligatorio'               → se agrega siempre a la reserva (cobro + obligación propios).
--   · origen = 'incluido_en_precio_base'   → YA va dentro del precio base del programa: no se cobra ni genera obligación aparte, y bloquea un segundo servicio equivalente (sin doble cobro).
-- `pct_mk` = margen explícito (convención del sistema: PVP = costo / (1 − margen)) con el que se vende ESE servicio; sin él, un servicio opcional/obligatorio no se puede vender (falla cerrado,
-- nunca un markup inventado). Precio, cobertura por pasajero, vigencias, moneda y proveedor salen del catálogo de servicios; esta tabla NO duplica ninguno.
-- Aditiva: una tabla nueva. No toca ninguna fila existente ni ninguna función. Sin esta migración el código nuevo no ofrece servicios (la reserva de siempre no cambia).
do $$
begin
  if to_regclass('public.programas') is null or to_regclass('public.servicios_adicionales') is null then
    raise exception 'La migración 367 requiere public.programas y public.servicios_adicionales';
  end if;
end $$;

create table if not exists public.programa_servicios (
  id          bigserial primary key,
  programa_id bigint not null references public.programas(id) on delete cascade,
  servicio_id bigint not null references public.servicios_adicionales(id) on delete restrict,
  origen      text not null default 'opcional' check (origen in ('opcional', 'obligatorio', 'incluido_en_precio_base')),
  modo        text not null default 'persona' check (modo in ('persona', 'grupo')),
  pct_mk      numeric(7,6) check (pct_mk is null or (pct_mk >= 0 and pct_mk < 1)),
  orden       integer not null default 0,
  unique (programa_id, servicio_id)
);
create index if not exists idx_programa_servicios_prog on public.programa_servicios(programa_id);

alter table public.programa_servicios enable row level security;
-- Lectura: solo roles internos (incluye el margen comercial: NO es de lectura pública). Escritura: los mismos roles de montaje de producto que el resto de las tablas del programa.
drop policy if exists "programa_servicios: lectura interna" on public.programa_servicios;
create policy "programa_servicios: lectura interna" on public.programa_servicios for select
  using (public.mi_rol() in ('superadmin','gerencia','administracion','operaciones','venta'));
drop policy if exists "programa_servicios: escritura interna" on public.programa_servicios;
create policy "programa_servicios: escritura interna" on public.programa_servicios for all
  using (public.mi_rol() in ('superadmin','gerencia','administracion','operaciones'))
  with check (public.mi_rol() in ('superadmin','gerencia','administracion','operaciones'));
revoke all on public.programa_servicios from anon, public;
grant select, insert, update, delete on public.programa_servicios to authenticated;
grant usage, select on sequence public.programa_servicios_id_seq to authenticated;
