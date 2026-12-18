-- ─────────────────────────────────────────────────────────────────────────
-- 360 · Matriz de Programas — modalidad "Precio de venta del proveedor"
--
-- QUÉ AGREGA
--   · `programas.modo_precio_matriz` ('neto' | 'pvp_proveedor', default 'neto'):
--     solo tiene efecto cuando `modo_precio = 'categoria'` (la matriz
--     categoría × acomodación). Las matrices existentes quedan en 'neto' —
--     CERO cambio de comportamiento: la celda sigue siendo el NETO del
--     proveedor y el PVP se sigue calculando con `pvpPrograma` (markup + fee
--     + asistencia), exactamente como hasta hoy.
--   · `programa_precios.pvp_proveedor` (numeric, nullable, dato PROPIO — no
--     reutiliza `neto`): solo se llena cuando el programa está en modalidad
--     'pvp_proveedor'. Esa celda YA es el precio de venta — se publica TAL
--     CUAL en ficha pública/portal/cotización, SIN volverle a aplicar
--     markup/fee/asistencia (el proveedor entrega directamente lo que paga
--     el cliente).
--
--   A partir de esa tarifa, `lib/programas/precioReserva57.ts` reutiliza
--   `calcularNetoPrograma` (lib/calc/programaPrecio.ts) con la MISMA regla
--   comisionable que ya existe a nivel de programa desde la migración 151
--   (`regla_comisionable_modo/valor/pct_comision`, hasta ahora solo editable
--   para `modo_precio='salida'` desde "Salidas y precios") para repartir esa
--   tarifa entre la comisión de D'spacios y el neto a pagar al proveedor
--   (la base de la CxP) — exactamente el mismo mecanismo que ya usa la
--   comisión B2B propia de Programas (migración 355): `comisionB2B =
--   baseComisionable × (pct_comision/100) × pct_participacion_b2b`.
--
--   Por eso esta migración NO TOCA ninguna función de la 355
--   (`programa_crear_venta_b2b_atomica`/`registrar_comision_b2b_programa`):
--   su candado de "falta configurar la comisión" ya decide únicamente por
--   `regla_comisionable_pct_comision is null` (sin mirar `modo_precio_matriz`
--   ni `regla_comisionable` boolean), y ya trata CUALQUIER `modo_precio =
--   'categoria'` sin ese % configurado como la "excepción de matriz" (genera
--   la reserva con comisión B2B $0 + aviso interno, nunca bloquea). Esa
--   misma excepción cubre, sin cambios, el caso "matriz en modalidad
--   pvp_proveedor sin % de comisión todavía configurado".
--
-- QUÉ NO CAMBIA: el formato de celda de las matrices existentes ('neto'),
-- `programa_crear_venta_b2b_atomica`/`registrar_comision_b2b_programa` (355),
-- `registrar_comision_b2b_reserva` (205, tarifario/paquetes).
--
-- Orden: preflight_360 → esta migración → postcheck_360 → despliegue del
-- código. Aditiva — el código viejo (que no conoce `modo_precio_matriz` ni
-- `pvp_proveedor`) sigue funcionando igual: todo programa existente queda en
-- 'neto' y `pvp_proveedor` nace NULL en todas sus filas.
--
-- RENUMERADA de 356 a 360 (#462 reservó el 356 para `mayusculas_titular_
-- conversion` en otra rama; `ls supabase/migrations/ | sort | tail` confirmó
-- 353-359 ya ocupados por otras ramas de trabajo en curso) — esta migración
-- NUNCA se ha ejecutado, así que renumerarla no viola inmutabilidad (mismo
-- criterio que la renumeración 157→158 documentada en CLAUDE.md §13).
--
-- Esta misma migración también agrega `programa_guardar_matriz_atomica`
-- (#461, tarea 19): `guardarMatriz` (actions.ts) guardaba la modalidad, la
-- regla comisionable y las categorías/hoteles/precios con una SECUENCIA de
-- llamadas PostgREST sueltas (update + delete + N inserts) — cada una su
-- propia transacción. Si una fallaba a mitad de camino, el `delete` de
-- arriba ya había borrado la matriz anterior: la falla se llevaba también
-- lo que no llegó a insertarse, dejando la matriz a medias sin ningún
-- rollback que la devolviera al estado previo. La función de abajo hace las
-- 4 cosas dentro de una sola llamada RPC — PL/pgSQL corre el cuerpo completo
-- como parte de la transacción que PostgREST abre para el RPC, así que
-- cualquier excepción (un valor no numérico, el programa inexistente, el
-- rol sin permiso) revierte TODO lo hecho en esa llamada.
-- ─────────────────────────────────────────────────────────────────────────

begin;

do $$
begin
  if to_regclass('public.programas') is null or to_regclass('public.programa_precios') is null then
    raise exception '360: faltan programas/programa_precios (migraciones 031/068). Aplicarlas antes.';
  end if;
end $$;

alter table public.programas
  add column if not exists modo_precio_matriz text not null default 'neto';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'programas_modo_precio_matriz_check') then
    alter table public.programas
      add constraint programas_modo_precio_matriz_check
      check (modo_precio_matriz in ('neto', 'pvp_proveedor'));
  end if;
end $$;
comment on column public.programas.modo_precio_matriz is
  '360: cómo se interpreta la celda de `programa_precios` cuando modo_precio=''categoria''. ''neto'' (default): la celda es el NETO del proveedor, PVP = pvpPrograma(neto,...) (markup+fee+asistencia) — comportamiento histórico. ''pvp_proveedor'': la celda YA es el precio de venta (programa_precios.pvp_proveedor); se publica tal cual, sin markup/fee/asistencia, y se reparte con regla_comisionable_* (151/355) entre comisión D''spacios y neto a pagar al proveedor (CxP). Sin efecto si modo_precio no es ''categoria''.';

alter table public.programa_precios
  add column if not exists pvp_proveedor numeric;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'programa_precios_pvp_proveedor_no_negativo') then
    alter table public.programa_precios
      add constraint programa_precios_pvp_proveedor_no_negativo
      check (pvp_proveedor is null or pvp_proveedor >= 0);
  end if;
end $$;
comment on column public.programa_precios.pvp_proveedor is
  '360: precio de venta cargado por el proveedor para esta acomodación (modalidad modo_precio_matriz=''pvp_proveedor'' del programa). Dato PROPIO — nunca se deriva de `neto` ni lo reemplaza; se ignora por completo en modalidad ''neto''.';

-- ─────────────────────────────────────────────────────────────────────────
-- `programa_guardar_matriz_atomica` (#461, tarea 19): guarda modalidad +
-- regla comisionable + TODAS las categorías/hoteles/precios de la matriz en
-- UNA sola llamada. `p_categorias` es un jsonb array con la MISMA forma que
-- `CategoriaInput` (actions.ts): [{ nombre, hoteles: [{ciudad, hotel}],
-- precios: [{acomodacion, neto, pvpProveedor, bajoSolicitud}] }].
--
-- SECURITY DEFINER (bypassa RLS para poder borrar/reinsertar en las 3 tablas
-- hijas dentro de la misma transacción), así que repite DENTRO de la función
-- el mismo candado de rol que ya exige la RLS de `programas`/`programa_
-- categorias`/`programa_categoria_hoteles`/`programa_precios` (migración 031:
-- superadmin/gerencia/administracion/operaciones) — mismo criterio que
-- `fn_fusionar_destino`/`eliminar_contrato()` (migración 117).
--
-- La llamada la hace el cliente de SESIÓN (`createClient()`, no admin): por
-- eso valida con `mi_rol()` directo, no con un `p_actor` explícito (patrón
-- distinto al de `programa_crear_venta_b2b_atomica`/355, que SÍ necesita
-- `p_actor` porque esa se llama con el cliente admin/service_role, sin JWT
-- del que `auth.uid()` pueda leer nada).
create or replace function public.programa_guardar_matriz_atomica(
  p_programa_id bigint,
  p_modo_matriz text,
  p_regla_modo text,
  p_regla_valor numeric,
  p_regla_pct_comision numeric,
  p_categorias jsonb
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_rol text;
  v_cat jsonb;
  v_hotel jsonb;
  v_precio jsonb;
  v_cat_id bigint;
  v_orden_cat int := 0;
  v_orden_hotel int;
  v_acom text;
  v_bajo_solicitud boolean;
  v_neto numeric;
  v_pvp numeric;
  v_n numeric;
begin
  -- `v_rol is null or v_rol not in (...)`, NUNCA solo `not in (...)`: con
  -- `mi_rol()` devolviendo NULL (sesión sin fila en `usuarios`, o con
  -- `activo = false` — migración 140) la comparación `null not in (lista)`
  -- es NULL, no TRUE, y PL/pgSQL trata un `if null then` como FALSO — el
  -- `raise exception` de abajo NUNCA se habría ejecutado y la función
  -- (SECURITY DEFINER, ya bypasseando RLS) habría seguido de largo sin
  -- autorización real. Mismo motivo por el que `mi_rol()` se evalúa UNA sola
  -- vez en una variable: volver a invocarla no cambia el resultado dentro de
  -- esta misma llamada, pero deja el `if` más claro y evita evaluarla dos veces.
  v_rol := public.mi_rol();
  if v_rol is null or v_rol not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'No autorizado para editar la matriz del programa.' using errcode = '42501';
  end if;
  if p_modo_matriz not in ('neto', 'pvp_proveedor') then
    raise exception 'Modalidad de matriz inválida.' using errcode = 'P0001';
  end if;
  if p_regla_modo not in ('pct', 'impuesto', 'ninguno') then
    raise exception 'La base comisionable de la matriz no es válida.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.programas where id = p_programa_id) then
    raise exception 'El programa % no existe.', p_programa_id using errcode = 'P0001';
  end if;

  update public.programas
     set modo_precio_matriz = p_modo_matriz,
         regla_comisionable_modo = p_regla_modo,
         regla_comisionable_valor = p_regla_valor,
         regla_comisionable_pct_comision = p_regla_pct_comision
   where id = p_programa_id;

  -- Cascada limpia hoteles y precios (FK on delete cascade, migración 031) —
  -- mismo efecto que el `delete` suelto de la Server Action vieja, pero
  -- ahora en la MISMA transacción que las inserciones de abajo: si algo más
  -- adelante falla, este borrado también se revierte.
  delete from public.programa_categorias where programa_id = p_programa_id;

  for v_cat in select * from jsonb_array_elements(coalesce(p_categorias, '[]'::jsonb))
  loop
    insert into public.programa_categorias (programa_id, orden, nombre)
      values (p_programa_id, v_orden_cat, v_cat->>'nombre')
      returning id into v_cat_id;

    v_orden_hotel := 0;
    for v_hotel in select * from jsonb_array_elements(coalesce(v_cat->'hoteles', '[]'::jsonb))
    loop
      if coalesce(trim(v_hotel->>'ciudad'), '') <> '' then
        insert into public.programa_categoria_hoteles (categoria_id, ciudad, hotel, orden)
          values (v_cat_id, trim(v_hotel->>'ciudad'), nullif(trim(coalesce(v_hotel->>'hotel', '')), ''), v_orden_hotel);
        v_orden_hotel := v_orden_hotel + 1;
      end if;
    end loop;

    -- Mismo filtro que la Server Action vieja: solo se guarda una tarifa con
    -- algo (neto o PVP proveedor, según la modalidad) > 0, o "a solicitud".
    -- El cast a numeric ES la validación: un valor no numérico levanta aquí
    -- mismo y la excepción revierte TODA la llamada (incluida esta categoría
    -- y las anteriores del loop, y el `delete` de arriba).
    for v_precio in select * from jsonb_array_elements(coalesce(v_cat->'precios', '[]'::jsonb))
    loop
      v_acom := trim(coalesce(v_precio->>'acomodacion', ''));
      v_bajo_solicitud := coalesce((v_precio->>'bajoSolicitud')::boolean, false);
      v_neto := case when nullif(v_precio->>'neto', '') is null then null else (v_precio->>'neto')::numeric end;
      v_pvp := case when nullif(v_precio->>'pvpProveedor', '') is null then null else (v_precio->>'pvpProveedor')::numeric end;
      v_n := case when p_modo_matriz = 'neto' then v_neto else v_pvp end;
      if v_acom <> '' and ((v_n is not null and v_n > 0) or v_bajo_solicitud) then
        insert into public.programa_precios (categoria_id, acomodacion, neto, pvp_proveedor, bajo_solicitud)
          values (
            v_cat_id,
            v_acom,
            case when v_bajo_solicitud or p_modo_matriz <> 'neto' then null else v_neto end,
            case when v_bajo_solicitud or p_modo_matriz <> 'pvp_proveedor' then null else v_pvp end,
            v_bajo_solicitud
          );
      end if;
    end loop;

    v_orden_cat := v_orden_cat + 1;
  end loop;
end;
$fn$;

-- Postgres concede EXECUTE a PUBLIC por defecto al crear una función — sin
-- este revoke explícito, `anon` lo heredaría de PUBLIC aunque nunca se le
-- otorgue directamente (antes se confiaba en que el proyecto de Supabase ya
-- revoca ese default a nivel de esquema; esta migración ya no depende de
-- ese supuesto externo). Mismo criterio que `programa_crear_venta_b2b_atomica`/
-- `registrar_comision_b2b_programa` (355), con la diferencia de que esta
-- función SÍ la invoca la sesión del usuario (`mi_rol()` interno la filtra),
-- así que el rol autorizado es `authenticated`, no `service_role`.
revoke execute on function public.programa_guardar_matriz_atomica(bigint, text, text, numeric, numeric, jsonb) from public, anon;
grant execute on function public.programa_guardar_matriz_atomica(bigint, text, text, numeric, numeric, jsonb) to authenticated;

commit;
