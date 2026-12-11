-- 358 · Primer corte del asistente del Portal B2B — DRAFT, SIN EJECUTAR
--
-- Confirmado contra origin/main (tope real: 352) y contra TODOS los worktrees locales activos
-- al momento de escribir esto: 353 (#490), 354 (Soportes #463, ver nota de renumeración abajo),
-- 355 (programa-comision-b2b), 356 (nombres-mayusculas-clientes), 357 (lead del CRM de
-- WhatsApp, claude/56-whatsapp-app) ya están tomados. 358 es el siguiente libre y SIGUE SIENDO
-- de este asistente (confirmado con el dueño): la numeración del CMS se coordina aparte, sin
-- tocar este archivo.
--
-- ⚠️ CORRECCIÓN DE PERMISOS (segunda ronda): la versión original de este archivo tenía DOS
-- fallas reales, encontradas antes de conectar cualquier interfaz:
--   1. `portal_asistente_abrir(p_tenant text)` recibía el tenant como PARÁMETRO del llamador —
--      exactamente el tipo de dato que el invariante de seguridad de este diseño prohíbe
--      confiar. Ahora NINGUNA función de este archivo recibe tenant ni elegibilidad como
--      parámetro: `portal_asistente_mi_tenant_b2b()`/`portal_asistente_elegible_b2b()` los
--      resuelven SIEMPRE desde `usuarios` por `auth.uid()`, igual criterio que
--      `resolverContextoPortal()` (activo=true Y rol in ('agencia','freelance')). Una cuenta
--      pendiente, inactiva, o de otro rol, nunca pasa de ahí — ni para abrir, ni para leer
--      (las policies de SELECT también exigen esto en la rama "es mía"), ni para enviar un
--      mensaje, ni para pedir asesor.
--   2. `portal_asistente_responder_bot()` no verificaba NADA de pertenencia y estaba concedida
--      a `authenticated`: cualquier sesión (aliado o interno) podía escribir un mensaje con
--      remitente='bot' en CUALQUIER conversación, de cualquier aliado. Ahora es EXCLUSIVA de
--      `service_role` (revocada de `authenticated`/`anon`) — la única forma de invocarla es
--      desde el servidor, y la pertenencia de la conversación la verifica el código que la
--      llama (`lib/portal/asistente/servidor.ts`) ANTES de invocarla, con la identidad ya
--      resuelta por `resolverContextoPortal()` — nunca con nada que declare el navegador.
--
-- ⚠️ TERCERA RONDA (respuesta automática tardía + cierre de conversación):
--   3. `portal_asistente_responder_bot()` comprobaba el `estado` con una simple lectura (sin
--      bloqueo), ANTES de calcular la respuesta en código — una ventana real de carrera: si el
--      aliado pide un asesor (`portal_asistente_pedir_asesor`, desde OTRA pestaña/sesión) justo
--      en el tiempo que toma calcular la respuesta del bot para un mensaje anterior, esa
--      respuesta "tardía" podía guardarse DESPUÉS del traspaso, hablando por encima de un asesor
--      real. Ahora la comprobación vive DENTRO de la propia escritura: bloquea la fila con
--      `for update` (la misma fila que bloquea `portal_asistente_pedir_asesor`) y recién ahí
--      relee el `estado` — si ya no es `'bot'`, NO inserta nada y devuelve `NULL` (no es un
--      error: el código que llama debe tratarlo como "nada que guardar", nunca como un fallo).
--      La confirmación de que el traspaso quedó registrado (estado `con_asesor` + lead del CRM)
--      la decide por completo `portal_asistente_pedir_asesor`, una función y una fila aparte:
--      esta comprobación no la toca ni depende de ella.
--   4. Nueva función `portal_asistente_cerrar()`: el asesor autorizado (quien ya la atiende, o
--      administracion/gerencia/superadmin) cierra una conversación (`estado = 'cerrada'`). El
--      aliado SIGUE leyendo todo lo ya dicho — la policy de lectura del dueño nunca miró
--      `estado` — y su PRÓXIMA consulta abre un hilo NUEVO atendido por el asistente: eso ya lo
--      garantizaban `portal_asistente_abrir()` (filtra `estado <> 'cerrada'`) y el índice único
--      parcial de la misma condición, desde el primer corte; no fue necesario tocar ninguno de
--      los dos para este comportamiento.
--
-- Este archivo es DISEÑO, no implementación: acompaña a
-- `docs/futuro/portal-b2b-asistente.md` (alcance, matriz de intenciones, dependencias y plan de
-- pruebas) y se demuestra en una base DESECHABLE (ver `supabase/scripts/test_358_portal_asistente.sh`),
-- nunca contra Supabase real. Nada de esto se ha corrido en ningún entorno.
--
-- QUÉ AGREGA Y QUÉ NO TOCA
--   portal_faq                        — catálogo de preguntas frecuentes APROBADAS (no existe
--                                        hoy ningún catálogo editorial parecido en el repo).
--   portal_asistente_conversaciones   — una conversación del asistente por usuario B2B logueado.
--   portal_asistente_mensajes         — los mensajes de esa conversación (cliente/bot/asesor).
-- NO toca `cotizaciones`, `contrato_soportes_pago`, `ventas` ni su RLS: las intenciones de
-- "cotizaciones propias" y "soportes propios" se resuelven llamando el código YA EXISTENTE
-- (`lib/portal/b2bPortalServidor.ts::cargarCotizacionesPortal`, `lib/soportes/servidor.ts::
-- contratosPropios/soportesVigentes`), con la MISMA identidad resuelta por el servidor — ver el
-- documento de diseño, sección "Reutilización, no reinvención".
--
-- IDENTIDAD: igual que el resto del portal. `b2b_usuario_id` = `usuarios.id` de la sesión
-- (vínculo más fuerte, el mismo que usa `ventas.b2b_usuario_id`); nunca algo que el navegador
-- declare. El texto del chat puede indicar una INTENCIÓN y un PARÁMETRO (ej. "mi cotización
-- 1234"), pero la autorización SIEMPRE la decide el servidor con la identidad de la sesión —
-- nunca el texto. Ver AGENTS-002 del documento de diseño.
--
-- Orden: preflight → 358 → postcheck (debe dar VERIFICACION_OK). Rollback:
-- supabase/scripts/rollback_358_portal_asistente.sql.

begin;

-- ───────────────────────────────────────────────────────────────────────────
-- portal_faq — catálogo editorial. Separación de quién CREA (pendiente) de
-- quién APRUEBA (RPC aparte), mismo patrón que `b2b_solicitudes` (migración 074).
-- ───────────────────────────────────────────────────────────────────────────
create table public.portal_faq (
  id             bigserial primary key,
  -- NULL = compartida entre mayorista y minorista (catálogo general, igual criterio que
  -- `destinos`/`aerolineas`). Con valor = solo visible para ese tenant.
  tenant         text null check (tenant is null or tenant in ('mayorista', 'minorista')),
  pregunta       text not null check (btrim(pregunta) <> ''),
  respuesta      text not null check (btrim(respuesta) <> ''),
  -- Coincidencia determinista por palabra clave (ver lib/portal/asistente/faq.ts). Sin esto
  -- vacío, la fila nunca puede emparejar un mensaje: queda "aprobada" pero inalcanzable.
  palabras_clave text[] not null default '{}',
  categoria      text null,
  estado         text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  creado_por     uuid null references public.usuarios(id) on delete set null,
  revisado_por   uuid null references public.usuarios(id) on delete set null,
  revisado_en    timestamptz null,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint portal_faq_revision_coherente check (
    (estado = 'pendiente' and revisado_por is null and revisado_en is null)
    or (estado in ('aprobada', 'rechazada') and revisado_por is not null and revisado_en is not null)
  )
);

comment on table public.portal_faq is
  'Catálogo de preguntas frecuentes del asistente del Portal B2B. Solo las filas con estado=aprobada son una fuente válida de respuesta automática.';

create index if not exists idx_portal_faq_aprobadas on public.portal_faq (tenant) where estado = 'aprobada';
create index if not exists idx_portal_faq_pendientes on public.portal_faq (creado_en) where estado = 'pendiente';

create or replace function public.portal_faq_touch()
returns trigger language plpgsql as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;
drop trigger if exists trg_portal_faq_touch on public.portal_faq;
create trigger trg_portal_faq_touch before update on public.portal_faq
  for each row execute function public.portal_faq_touch();

alter table public.portal_faq enable row level security;
revoke all on table public.portal_faq from anon;
grant select, insert on table public.portal_faq to authenticated;
revoke update, delete on table public.portal_faq from authenticated; -- solo por el RPC de revisión

-- Lectura: cualquier usuario logueado ve lo APROBADO de su tenant (o compartido); el personal
-- interno además ve lo PENDIENTE de su tenant (para poder revisarlo). Un aliado NUNCA ve una
-- pregunta rechazada ni pendiente: una respuesta a medio aprobar no es una fuente verificable.
create policy "portal_faq: lectura aprobadas" on public.portal_faq for select to authenticated
  using (estado = 'aprobada' and (tenant is null or tenant = public.mi_tenant()));

create policy "portal_faq: lectura interna pendientes" on public.portal_faq for select to authenticated
  using (
    public.mi_rol() in ('superadmin', 'gerencia', 'administracion', 'venta')
    and (tenant is null or tenant = public.mi_tenant() or public.mi_rol() = 'superadmin')
  );

-- Alta: solo personal interno, siempre como 'pendiente' (nunca se inserta ya aprobada: eso es
-- lo que separa "quien escribe" de "quien aprueba").
create policy "portal_faq: alta interna pendiente" on public.portal_faq for insert to authenticated
  with check (
    public.mi_rol() in ('superadmin', 'gerencia', 'administracion', 'venta')
    and estado = 'pendiente'
    and creado_por = auth.uid()
    and (tenant is null or tenant = public.mi_tenant() or public.mi_rol() = 'superadmin')
  );

create or replace function public.portal_faq_revisar(p_id bigint, p_aprobar boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol text := public.mi_rol()::text;
  v_tenant text := public.mi_tenant();
  v_filas int;
begin
  if v_rol not in ('administracion', 'gerencia', 'superadmin') then
    raise exception 'No autorizado para revisar preguntas frecuentes.';
  end if;
  update public.portal_faq
     set estado = case when p_aprobar then 'aprobada' else 'rechazada' end,
         revisado_por = auth.uid(), revisado_en = now()
   where id = p_id
     and estado = 'pendiente'
     and (v_rol = 'superadmin' or tenant is null or tenant = v_tenant);
  get diagnostics v_filas = row_count;
  if v_filas = 0 then
    raise exception 'Pregunta no encontrada, ya revisada, o de otro tenant.';
  end if;
end;
$$;
revoke all on function public.portal_faq_revisar(bigint, boolean) from public, anon;
grant execute on function public.portal_faq_revisar(bigint, boolean) to authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- portal_asistente_conversaciones / _mensajes — una conversación por usuario B2B logueado.
-- Mismo criterio de visibilidad que `crm_leads` (migración 202): venta ve lo sin asesor o lo
-- suyo; administracion/gerencia/superadmin ven todo lo de su tenant. A diferencia de
-- `crm_lead_actividades` (que es bitácora INTERNA, nunca visible al externo), aquí el ALIADO
-- SÍ lee su propia conversación — es la novedad de este diseño frente al canal de WhatsApp.
-- ───────────────────────────────────────────────────────────────────────────
create table public.portal_asistente_conversaciones (
  id             bigserial primary key,
  tenant         text not null check (tenant in ('mayorista', 'minorista')),
  -- El vínculo MÁS fuerte posible, igual que `ventas.b2b_usuario_id`: el id de la cuenta
  -- logueada, nunca un nombre ni algo que declare el navegador.
  b2b_usuario_id uuid not null references public.usuarios(id) on delete cascade,
  estado         text not null default 'bot' check (estado in ('bot', 'con_asesor', 'cerrada')),
  asesor_id      uuid null references public.usuarios(id) on delete set null,
  -- Bandeja del CRM (/crm/leads): se enlaza al pedir un asesor (ver
  -- `portal_asistente_pedir_asesor`), para que el personal lo note en la pantalla que ya usa.
  -- Enlace de SOLO AVISO: tomar/responder la conversación sigue siendo
  -- `portal_asistente_tomar`/`_responder_asesor`, no `crm_lead_tomar` — las dos tablas no se
  -- sincronizan automáticamente entre sí más allá de este enlace informativo.
  crm_lead_id    bigint null references public.crm_leads(id) on delete set null,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
comment on table public.portal_asistente_conversaciones is
  'Una conversación del asistente del Portal B2B por usuario logueado. "con_asesor" = traspaso pedido; la respuesta del asesor llega como un mensaje más, dentro de la plataforma.';

create index if not exists idx_portal_asistente_conv_crm_lead on public.portal_asistente_conversaciones (crm_lead_id) where crm_lead_id is not null;

-- Un usuario B2B solo tiene UNA conversación activa (no cerrada) a la vez: reabrir el asistente
-- continúa la misma, nunca crea una paralela.
create unique index if not exists uq_portal_asistente_conv_activa
  on public.portal_asistente_conversaciones (b2b_usuario_id)
  where estado <> 'cerrada';

create index if not exists idx_portal_asistente_conv_tenant_asesor
  on public.portal_asistente_conversaciones (tenant, asesor_id, actualizado_en desc);

create table public.portal_asistente_mensajes (
  id              bigserial primary key,
  conversacion_id bigint not null references public.portal_asistente_conversaciones(id) on delete cascade,
  remitente       text not null check (remitente in ('cliente', 'bot', 'asesor')),
  -- Qué intención de la matriz resolvió este mensaje (solo trazabilidad/auditoría de POR QUÉ
  -- se respondió algo; nunca decide por sí sola qué se puede leer — eso ya se resolvió ANTES
  -- de escribir el mensaje, con la identidad de la sesión).
  -- Mismos cinco valores que el tipo `Intencion` de `lib/portal/asistente/contrato.ts`.
  intencion       text null check (intencion is null or intencion in ('faq', 'cotizaciones', 'soportes', 'asesor', 'desconocida')),
  -- De dónde salió el contenido: 'faq:<id>' | 'cotizacion:<id>' | 'soporte:<id>' | null (el
  -- bot no afirma nada sin poder señalar su fuente — ver AGENTS-003 del documento de diseño).
  fuente          text null,
  cuerpo          text not null check (btrim(cuerpo) <> ''),
  creado_en       timestamptz not null default now()
);
comment on table public.portal_asistente_mensajes is
  'Mensajes de una conversación del asistente. append-only en la práctica (sin UPDATE/DELETE concedidos; ver GRANT/REVOKE).';

create index if not exists idx_portal_asistente_msg_conv on public.portal_asistente_mensajes (conversacion_id, creado_en);

alter table public.portal_asistente_conversaciones enable row level security;
alter table public.portal_asistente_mensajes enable row level security;
revoke all on table public.portal_asistente_conversaciones from anon, authenticated;
revoke all on table public.portal_asistente_mensajes from anon, authenticated;
-- SOLO lectura (la policy de abajo decide QUÉ filas); ninguna escritura directa — todo pasa por
-- los RPC (así nadie puede enviar un mensaje con remitente='asesor' sin de verdad serlo, ni
-- "tomar" una conversación sin pasar por el compare-and-set). Sin este GRANT, la policy de
-- SELECT no alcanza a evaluarse: RLS exige el privilegio de tabla Y la policy, no solo una.
grant select on table public.portal_asistente_conversaciones to authenticated;
grant select on table public.portal_asistente_mensajes to authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- Identidad B2B resuelta en el SERVIDOR — igual criterio que resolverContextoPortal()
-- (lib/portal/b2bPortalServidor.ts): activo=true Y rol in ('agencia','freelance'). Ninguna
-- función ni policy de este archivo recibe tenant o elegibilidad como parámetro: las dos se
-- resuelven SIEMPRE aquí, nunca con algo que declare el llamador.
-- ───────────────────────────────────────────────────────────────────────────
create or replace function public.portal_asistente_elegible_b2b()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.usuarios u
     where u.id = auth.uid() and u.activo and u.rol in ('agencia', 'freelance')
  );
$$;
revoke all on function public.portal_asistente_elegible_b2b() from public, anon;
grant execute on function public.portal_asistente_elegible_b2b() to authenticated;

-- El tenant de ESTA cuenta, resuelto desde `usuarios`. NULL si la cuenta no es B2B elegible
-- (pendiente, inactiva, o de otro rol) — quien llama debe tratar NULL como "sin acceso", nunca
-- como "mayorista por defecto".
create or replace function public.portal_asistente_mi_tenant_b2b()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.tenant from public.usuarios u
   where u.id = auth.uid() and u.activo and u.rol in ('agencia', 'freelance');
$$;
revoke all on function public.portal_asistente_mi_tenant_b2b() from public, anon;
grant execute on function public.portal_asistente_mi_tenant_b2b() to authenticated;

create policy "portal_asistente_conv: lectura" on public.portal_asistente_conversaciones for select to authenticated
  using (
    (b2b_usuario_id = auth.uid() and public.portal_asistente_elegible_b2b())
    or (
      public.mi_rol() in ('administracion', 'gerencia', 'superadmin')
      and tenant = public.mi_tenant()
    )
    or (
      public.mi_rol() = 'venta'
      and tenant = public.mi_tenant()
      and (asesor_id is null or asesor_id = auth.uid())
    )
  );

create policy "portal_asistente_msg: lectura" on public.portal_asistente_mensajes for select to authenticated
  using (
    exists (
      select 1 from public.portal_asistente_conversaciones c
       where c.id = conversacion_id
         and (
           (c.b2b_usuario_id = auth.uid() and public.portal_asistente_elegible_b2b())
           or (public.mi_rol() in ('administracion', 'gerencia', 'superadmin') and c.tenant = public.mi_tenant())
           or (public.mi_rol() = 'venta' and c.tenant = public.mi_tenant() and (c.asesor_id is null or c.asesor_id = auth.uid()))
         )
    )
  );

-- Abre la conversación activa del usuario, o la crea si no tiene. SIN PARÁMETROS: el tenant es
-- SIEMPRE el que resuelve `portal_asistente_mi_tenant_b2b()`, nunca algo que mande el
-- navegador. Una cuenta sin acceso B2B activo (pendiente/inactiva/otro rol) no puede abrir
-- nada. Idempotente por el índice único de arriba: dos llamadas simultáneas (dos pestañas)
-- nunca crean dos conversaciones.
drop function if exists public.portal_asistente_abrir(text);
create or replace function public.portal_asistente_abrir()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id bigint;
  v_tenant text := public.portal_asistente_mi_tenant_b2b();
begin
  if v_tenant is null then
    raise exception 'Cuenta sin acceso B2B activo.';
  end if;
  select id into v_id from public.portal_asistente_conversaciones
   where b2b_usuario_id = auth.uid() and estado <> 'cerrada'
   limit 1;
  if v_id is not null then
    return v_id;
  end if;
  insert into public.portal_asistente_conversaciones (tenant, b2b_usuario_id)
  values (v_tenant, auth.uid())
  on conflict (b2b_usuario_id) where (estado <> 'cerrada') do nothing
  returning id into v_id;
  if v_id is null then
    -- Perdió la carrera contra otra llamada simultánea: la que ganó ya la tiene.
    select id into v_id from public.portal_asistente_conversaciones
     where b2b_usuario_id = auth.uid() and estado <> 'cerrada'
     limit 1;
  end if;
  return v_id;
end;
$$;
revoke all on function public.portal_asistente_abrir() from public, anon;
grant execute on function public.portal_asistente_abrir() to authenticated;

-- Un mensaje del CLIENTE: siempre a su PROPIA conversación (bloqueada por fila), nunca otra.
create or replace function public.portal_asistente_enviar_cliente(p_conversacion_id bigint, p_cuerpo text)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conv public.portal_asistente_conversaciones%rowtype;
  v_id bigint;
begin
  if not public.portal_asistente_elegible_b2b() then
    raise exception 'Cuenta sin acceso B2B activo.';
  end if;
  select * into v_conv from public.portal_asistente_conversaciones where id = p_conversacion_id for update;
  if not found or v_conv.b2b_usuario_id <> auth.uid() then
    raise exception 'Conversacion no encontrada o sin permiso.';
  end if;
  if v_conv.estado = 'cerrada' then
    raise exception 'Esta conversacion esta cerrada.';
  end if;
  insert into public.portal_asistente_mensajes (conversacion_id, remitente, cuerpo)
  values (p_conversacion_id, 'cliente', p_cuerpo)
  returning id into v_id;
  update public.portal_asistente_conversaciones set actualizado_en = now() where id = p_conversacion_id;
  return v_id;
end;
$$;
revoke all on function public.portal_asistente_enviar_cliente(bigint, text) from public, anon;
grant execute on function public.portal_asistente_enviar_cliente(bigint, text) to authenticated;

-- La respuesta del BOT (determinista, sin LLM — la calcula el servidor en código ANTES de
-- llamar esto; esta función solo la persiste). `p_intencion`/`p_fuente` son metadatos de
-- auditoría, nunca una condición de acceso.
--
-- RESERVADA AL BACKEND: solo `service_role` puede ejecutarla (revocada de `authenticated` y
-- `anon` — antes estaba abierta a cualquier sesión, lo que permitía escribir un mensaje
-- "del bot" en la conversación de CUALQUIER aliado). La pertenencia de `p_conversacion_id` NO
-- se vuelve a resolver aquí por identidad propia (no la hay: la llamada corre como
-- service_role, sin JWT de usuario) — la verifica el código que la invoca
-- (`lib/portal/asistente/servidor.ts`), leyendo la conversación con el cliente admin y
-- comparando `b2b_usuario_id` contra la identidad YA resuelta por `resolverContextoPortal()`
-- ANTES de llamar esta función. Aquí solo queda la comprobación estructural (existe, no está
-- cerrada) como segunda capa.
create or replace function public.portal_asistente_responder_bot(p_conversacion_id bigint, p_cuerpo text, p_intencion text, p_fuente text)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estado text;
  v_id bigint;
begin
  -- Bloqueo de FILA, no una simple lectura: cierra la carrera con `portal_asistente_pedir_asesor`
  -- (que bloquea esta MISMA fila con `for update`) — quien llegue primero decide, y el otro ve
  -- el estado YA actualizado al pasar por aquí, nunca una instantánea vieja de antes de calcular
  -- esta respuesta.
  select estado into v_estado from public.portal_asistente_conversaciones where id = p_conversacion_id for update;
  if v_estado is null or v_estado = 'cerrada' then
    raise exception 'Conversacion no encontrada o cerrada.';
  end if;
  -- Respuesta automática TARDÍA: si para cuando esta escritura llega la conversación ya pasó a
  -- 'con_asesor' (un traspaso pedido desde otra pestaña/sesión mientras esta respuesta se
  -- calculaba), NO se guarda — el bot no puede hablar por encima de un asesor real. No es un
  -- error: se devuelve NULL para que quien llama lo trate como "nada que persistir, el mensaje
  -- del cliente ya quedó guardado igual", nunca como un fallo.
  if v_estado <> 'bot' then
    return null;
  end if;
  insert into public.portal_asistente_mensajes (conversacion_id, remitente, cuerpo, intencion, fuente)
  values (p_conversacion_id, 'bot', p_cuerpo, p_intencion, p_fuente)
  returning id into v_id;
  update public.portal_asistente_conversaciones set actualizado_en = now() where id = p_conversacion_id;
  return v_id;
end;
$$;
revoke all on function public.portal_asistente_responder_bot(bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.portal_asistente_responder_bot(bigint, text, text, text) to service_role;

-- Pedir un asesor: marca la conversación 'con_asesor' (sin asignar todavía) y la enlaza a un
-- lead nuevo en la bandeja del CRM (/crm/leads) para que el personal lo note ahí — mismo
-- criterio de idempotencia que el resto de este diseño: si la conversación YA tiene un lead
-- enlazado (p. ej. se pidió asesor más de una vez), no crea un segundo.
create or replace function public.portal_asistente_pedir_asesor(p_conversacion_id bigint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conv public.portal_asistente_conversaciones%rowtype;
  v_nombre text;
  v_lead_id bigint;
begin
  if not public.portal_asistente_elegible_b2b() then
    raise exception 'Cuenta sin acceso B2B activo.';
  end if;
  select * into v_conv from public.portal_asistente_conversaciones where id = p_conversacion_id for update;
  if not found or v_conv.b2b_usuario_id <> auth.uid() then
    raise exception 'Conversacion no encontrada o sin permiso.';
  end if;
  if v_conv.estado = 'cerrada' then
    raise exception 'Esta conversacion esta cerrada.';
  end if;

  update public.portal_asistente_conversaciones set estado = 'con_asesor', actualizado_en = now() where id = p_conversacion_id;

  if v_conv.crm_lead_id is null then
    select nombre into v_nombre from public.usuarios where id = auth.uid();
    insert into public.crm_leads (tenant, canal, nombre, interes, origen_detalle)
    values (
      v_conv.tenant, 'otro', coalesce(nullif(btrim(v_nombre), ''), 'Aliado del Portal B2B'),
      'Asistente del Portal B2B',
      'Traspaso pedido desde el asistente del Portal B2B (conversación #' || p_conversacion_id || ').'
    )
    returning id into v_lead_id;
    insert into public.crm_lead_actividades (lead_id, tipo, cuerpo)
    values (v_lead_id, 'nota', 'Lead creado automáticamente al pedir un asesor desde el asistente del Portal B2B (conversación #' || p_conversacion_id || ').');
    update public.portal_asistente_conversaciones set crm_lead_id = v_lead_id where id = p_conversacion_id;
  end if;
end;
$$;
revoke all on function public.portal_asistente_pedir_asesor(bigint) from public, anon;
grant execute on function public.portal_asistente_pedir_asesor(bigint) to authenticated;

-- Un asesor (interno) TOMA una conversación sin asesor de SU tenant: compare-and-set, mismo
-- patrón que `crm_lead_tomar` (migración 202) — dos asesores a la vez, gana uno.
create or replace function public.portal_asistente_tomar(p_conversacion_id bigint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol text := public.mi_rol()::text;
  v_tenant text := public.mi_tenant();
  v_filas int;
begin
  if v_rol not in ('venta', 'administracion', 'gerencia', 'superadmin') then
    raise exception 'Tu rol no puede tomar conversaciones del asistente.';
  end if;
  update public.portal_asistente_conversaciones
     set asesor_id = auth.uid()
   where id = p_conversacion_id
     and tenant = v_tenant
     and asesor_id is null
     and estado = 'con_asesor';
  get diagnostics v_filas = row_count;
  if v_filas = 0 then
    raise exception 'Esa conversacion ya tiene asesor, no es de tu agencia, o no esta en traspaso.';
  end if;
end;
$$;
revoke all on function public.portal_asistente_tomar(bigint) from public, anon;
grant execute on function public.portal_asistente_tomar(bigint) to authenticated;

-- La respuesta del ASESOR: solo quien ya es el asesor de esa conversación (o la toma en la
-- MISMA llamada, si estaba libre) puede escribirla. Responder EN LA PLATAFORMA = esto: el
-- mensaje queda en la misma tabla que lee el aliado, nunca sale por otro canal.
create or replace function public.portal_asistente_responder_asesor(p_conversacion_id bigint, p_cuerpo text)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol text := public.mi_rol()::text;
  v_tenant text := public.mi_tenant();
  v_conv public.portal_asistente_conversaciones%rowtype;
  v_id bigint;
begin
  if v_rol not in ('venta', 'administracion', 'gerencia', 'superadmin') then
    raise exception 'Tu rol no puede responder como asesor.';
  end if;
  select * into v_conv from public.portal_asistente_conversaciones where id = p_conversacion_id for update;
  if not found or v_conv.tenant <> v_tenant then
    raise exception 'Conversacion no encontrada o de otra agencia.';
  end if;
  if v_conv.asesor_id is null then
    if v_rol = 'venta' then
      update public.portal_asistente_conversaciones set asesor_id = auth.uid() where id = p_conversacion_id;
    end if;
    -- administracion/gerencia/superadmin pueden responder sin tomarla (alcance transversal),
    -- igual criterio que gerencia en crm_leads.
  elsif v_conv.asesor_id <> auth.uid() and v_rol = 'venta' then
    raise exception 'Esa conversacion ya la esta atendiendo otro asesor.';
  end if;
  insert into public.portal_asistente_mensajes (conversacion_id, remitente, cuerpo)
  values (p_conversacion_id, 'asesor', p_cuerpo)
  returning id into v_id;
  update public.portal_asistente_conversaciones set estado = 'con_asesor', actualizado_en = now() where id = p_conversacion_id;
  return v_id;
end;
$$;
revoke all on function public.portal_asistente_responder_asesor(bigint, text) from public, anon;
grant execute on function public.portal_asistente_responder_asesor(bigint, text) to authenticated;

-- Cierra una conversación que el asesor autorizado ya está atendiendo (o administracion/
-- gerencia/superadmin, alcance transversal — mismo criterio de rol que `_responder_asesor`).
-- Exige que YA tenga asesor asignado: cerrar no "toma" una conversación por su cuenta, así que
-- `venta` no puede cerrar una que nadie ha tomado todavía. El aliado SIGUE leyendo todo lo ya
-- dicho (la policy de lectura del dueño no mira `estado`, ver arriba); su PRÓXIMA consulta abre
-- un hilo NUEVO atendido por el asistente — ya lo garantizan `portal_asistente_abrir()` y el
-- índice único parcial de la misma condición (`estado <> 'cerrada'`), sin cambio adicional aquí.
create or replace function public.portal_asistente_cerrar(p_conversacion_id bigint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol text := public.mi_rol()::text;
  v_tenant text := public.mi_tenant();
  v_conv public.portal_asistente_conversaciones%rowtype;
begin
  if v_rol not in ('venta', 'administracion', 'gerencia', 'superadmin') then
    raise exception 'Tu rol no puede cerrar conversaciones del asistente.';
  end if;
  select * into v_conv from public.portal_asistente_conversaciones where id = p_conversacion_id for update;
  if not found or v_conv.tenant <> v_tenant then
    raise exception 'Conversacion no encontrada o de otra agencia.';
  end if;
  if v_conv.estado = 'cerrada' then
    raise exception 'Esta conversacion ya esta cerrada.';
  end if;
  if v_conv.asesor_id is null or (v_conv.asesor_id <> auth.uid() and v_rol = 'venta') then
    raise exception 'Solo el asesor que la atiende (o administracion/gerencia/superadmin) puede cerrarla.';
  end if;
  update public.portal_asistente_conversaciones set estado = 'cerrada', actualizado_en = now() where id = p_conversacion_id;
end;
$$;
revoke all on function public.portal_asistente_cerrar(bigint) from public, anon;
grant execute on function public.portal_asistente_cerrar(bigint) to authenticated;

notify pgrst, 'reload schema';

commit;
