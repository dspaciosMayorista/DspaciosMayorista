-- ───────────────────────────────────────────────────────────────────────────
-- 353 · Vigencia normal de tarifa restringida a días de la semana
-- ───────────────────────────────────────────────────────────────────────────
-- Pedido del dueño: en Hoteles → Vigencias, una vigencia normal de tarifa puede
-- aplicar a «Todos los días» (default, comportamiento actual) o a «Días
-- específicos» de lunes (1) a domingo (7). La selección es ÚNICA por vigencia
-- y se evalúa noche por noche (igual que el rango de viaje, la vigencia de
-- compra, los black-outs y el régimen restringido — ver `regimen_restringido`,
-- migración 123). Si el usuario necesita precios distintos por tramo de días
-- (ej. lunes-jueves vs. viernes-domingo), crea DOS vigencias normales: cada
-- una con su propia selección de días y sus propias tarifas.
--
-- NO es `dias_promo` (migración 300): esa columna es exclusiva de las
-- promociones por noche gratis/monto fijo y describe el día de ENTRADA o la
-- noche BONIFICABLE de la promoción, no las noches que cubre la vigencia
-- base. `dias_semana` es un campo nuevo e independiente, genérico para
-- CUALQUIER tipo de vigencia (tarifa/descuento_pct/descuento_monto/
-- promo_noche_gratis), aunque el formulario de este PR solo lo expone para
-- la vigencia normal de tarifa. NULL = todos los días (el dato existente no
-- cambia de comportamiento).
--
-- ADITIVO: ninguna fila existente cambia (NULL = todos los días, igual que
-- hoy). No depende de los grupos de días del #43/#60 (`hotel_temporada_grupos`)
-- ni los toca: son mecanismos distintos y coexisten sin interferir — los
-- grupos de días siguen funcionando exactamente igual.
--
-- ⚠️ HALLAZGO INDEPENDIENTE (Parte 4, más abajo): verificando en PostgreSQL local que editar una vigencia
-- oculta de inmediato lo que dejó de aplicar (260, `tarifario_evaluar_ocultar`) y CONSERVA lo que sigue
-- siendo válido, apareció un defecto PREEXISTENTE de la 260 (nada que ver con `dias_semana`): su
-- comparación de «quién ganó» reconstruye `procedencia_temporadas` SIN la clave `temporada_id` — toda fila
-- publicada hoy la incluye (`lib/tarifario/procedenciaTarifario.ts`), así que la comparación nunca podía
-- coincidir y CUALQUIER fila no-promocional quedaba marcada "el resultado efectivo cambió" (oculta) la
-- PRIMERA vez que se evaluaba su combo (hotel/categoría/régimen) tras cualquier edición — sin que nada
-- relevante para ella hubiera cambiado. En la práctica pasaba casi inadvertido porque esa misma edición
-- dispara enseguida una regeneración que publica una generación nueva (filas con id nuevo, sin relación con
-- la entrada vieja de `tarifario_fila_oculta`); se vuelve visible y consecuente justo en la ventana que
-- pedía verificar: si esa regeneración posterior FALLA, el combo se queda oculto sin motivo real. Se
-- redefine `tarifario_evaluar_ocultar` (Parte 4) agregando `temporada_id` a la reconstrucción — único cambio;
-- el resto es BYTE A BYTE idéntico a la 260.
alter table public.hotel_temporadas
  add column if not exists dias_semana smallint[];

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'hotel_temporadas_dias_semana_353' and conrelid = 'public.hotel_temporadas'::regclass
  ) then
    alter table public.hotel_temporadas add constraint hotel_temporadas_dias_semana_353 check (
      dias_semana is null or (
        cardinality(dias_semana) between 1 and 7
        and array_position(dias_semana, null) is null
        and dias_semana <@ array[1,2,3,4,5,6,7]::smallint[]
      )
    );
  end if;
end $$;

comment on column public.hotel_temporadas.dias_semana is
  '353: días de la semana (1=lunes…7=domingo) que cubre esta vigencia, evaluados noche por noche. NULL = todos los días (default y dato existente).';

-- ───────────────────────────────────────────────────────────────────────────
-- Parte 2 — la validación SQL de cada noche (260, `tarifario_vigencia_aplica`)
-- ───────────────────────────────────────────────────────────────────────────
-- `tarifario_vigencia_aplica` es la réplica EN SQL de `coberturaTemporada`/`cubreFecha` (lib/calc/paquetes.ts) que usa
-- `tarifario_evaluar_ocultar` (260) para decidir, noche por noche, si el resultado publicado de una fila 'bloqueo'/'dinamico'
-- SIGUE siendo exactamente el que está publicado. Ese chequeo corre SÍNCRONO, dentro de la MISMA transacción que guarda la
-- vigencia (`tarifario_trg_hotel_temporadas_upd` → `tarifario_cambio_hotel` → `tarifario_evaluar_ocultar`), ANTES e
-- independiente de que `regenerarTarifariosDeHotel` (el job asíncrono de TypeScript) llegue a ejecutarse o falle: así es como
-- "retira" las filas que dejaron de aplicar sin depender de la regeneración, y conserva intactas las que siguen siendo
-- válidas (`tarifario_fila_oculta` solo recibe las que el resultado efectivo realmente cambió).
--
-- Sin esta redefinición, una vigencia con `dias_semana` restringido seguiría aplicando (según esta función) a CUALQUIER día —
-- la columna existiría pero el ocultamiento automático de la 260 nunca la vería: una oferta publicada para una noche que
-- dejó de estar cubierta (ej. se quitó el viernes) NO se ocultaría solo por este mecanismo.
--
-- NO edita la 260 (aplicada): se REDEFINE aquí completa, igual que la 352 ya redefinió otras funciones de la 260/181 por el
-- mismo motivo. Única diferencia con la versión de la 260: la línea nueva de `dias_semana` (comentada abajo); el resto es
-- BYTE A BYTE idéntico.
do $$
begin
  if to_regprocedure('public.tarifario_evaluar_ocultar(bigint, bigint, text, text, bigint, integer, boolean)') is null then
    raise exception '353 ABORTADA: requiere tarifario_vigencia_aplica/tarifario_evaluar_ocultar (migración 260).';
  end if;
end $$;

create or replace function public.tarifario_vigencia_aplica(v public.hotel_temporadas, d date, p_hoy date, p_regimen text) returns boolean language sql immutable as $$
  select
    -- cobertura: todos sus rangos si los tiene, si no fecha_inicio/fecha_fin; los blackouts excluyen la noche
    (case when jsonb_typeof(v.rangos) = 'array' and jsonb_array_length(v.rangos) > 0
          then exists (select 1 from jsonb_array_elements(v.rangos) r where d between (r->>'fecha_inicio')::date and (r->>'fecha_fin')::date)
          else v.fecha_inicio is not null and v.fecha_fin is not null and d between v.fecha_inicio and v.fecha_fin end)
    and not (jsonb_typeof(v.blackouts) = 'array' and exists (select 1 from jsonb_array_elements(v.blackouts) b where d between (b->>'fecha_inicio')::date and (b->>'fecha_fin')::date))
    -- vigencia de compra (hoy, Bogotá) y régimen restringido
    and (v.compra_inicio is null or p_hoy >= v.compra_inicio) and (v.compra_fin is null or p_hoy <= v.compra_fin)
    and (v.regimen_restringido is null or v.regimen_restringido = p_regimen)
    -- 353: días de la semana (1=lunes…7=domingo, ISO) — NULL = todos los días (dato existente, sin cambio de comportamiento)
    and (v.dias_semana is null or extract(isodow from d)::smallint = any (v.dias_semana))
$$;

-- ───────────────────────────────────────────────────────────────────────────
-- Parte 3 — empates de prioridad del #43/#60 (299, `_grupos_43_empates`): cierre de un hueco, no pedido explícitamente por
-- el dueño en esta ronda, pero real — el detector ya reimplementa EN SQL la cobertura de una vigencia (rangos, blackouts,
-- compra, régimen) para decidir si dos vigencias de la MISMA prioridad compiten por la misma noche; sin esta redefinición
-- seguiría ignorando `dias_semana` por completo en el lado SIN grupos de un par (`precios.dias` quedaba NULL = todos los
-- días para cualquier vigencia sin grupo activo), así que un hotel que tuviera grupos activos en OTRA vigencia y ADEMÁS
-- usara `dias_semana` en una vigencia normal podía generar un empate falso (o no detectar uno real) entre ambas. Hoteles
-- SIN grupos activos en absoluto (el caso típico de esta migración) no se ven afectados: el detector completo no corre para
-- ellos (`tg_empates_43` solo lo invoca si el hotel tiene algún grupo activo). Único cambio real: `vig` trae `dias_semana`
-- y `precios.dias` usa `coalesce(g.dias, v.dias_semana)` en vez de solo `g.dias` — el resto es BYTE A BYTE idéntico a la 299.
do $$
begin
  if to_regprocedure('public._grupos_43_empates(bigint, bigint)') is null then
    raise exception '353 ABORTADA: requiere _grupos_43_empates (migración 299).';
  end if;
end $$;

create or replace function public._grupos_43_empates(p_hotel bigint, p_simular bigint default null)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
with
hoy as (select public.fecha_negocio() as d),
vig as (
  select t.id, btrim(t.nombre) as nombre, coalesce(t.prioridad, 1) as prioridad,
         coalesce(t.compra_inicio, '-infinity'::date) as ci, coalesce(t.compra_fin, 'infinity'::date) as cf,
         t.regimen_restringido as rr, t.fecha_inicio, t.fecha_fin, t.rangos, t.blackouts, t.dias_semana,
         (coalesce(t.tipo, 'tarifa') = 'tarifa' and exists (
            select 1 from public.hotel_temporada_grupos g
             where g.temporada_id = t.id and (g.activo or t.id = p_simular))) as con_grupos
    from public.hotel_temporadas t, hoy
   where t.hotel_id = p_hotel and coalesce(t.tipo, 'tarifa') <> 'promo_noche_gratis'
     and coalesce(t.compra_fin, 'infinity'::date) >= hoy.d
),
rangos as (
  select v.id, public._fecha_43(r->>'fecha_inicio') as i, public._fecha_43(r->>'fecha_fin') as f
    from vig v
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(v.rangos) = 'array' and jsonb_array_length(v.rangos) > 0 then v.rangos
           else jsonb_build_array(jsonb_build_object('fecha_inicio', v.fecha_inicio::text, 'fecha_fin', v.fecha_fin::text)) end) r
),
rv as (select id, i, f from rangos where i is not null and f is not null and f >= i),
bl as (
  select v.id, public._fecha_43(b->>'fecha_inicio') as i, public._fecha_43(b->>'fecha_fin') as f
    from vig v cross join lateral jsonb_array_elements(
      case when jsonb_typeof(v.blackouts) = 'array' then v.blackouts else '[]'::jsonb end) b
),
limites as (select id, min(i) as lo, max(f) as hi from rv group by id),
pares as (
  select a.id as a, b.id as b,
         greatest((select d from hoy), la.lo, lb.lo, a.ci, b.ci) as ini,
         least(la.hi, lb.hi, a.cf, b.cf) as fin
    from vig a join vig b on a.id < b.id and a.prioridad = b.prioridad
    join limites la on la.id = a.id join limites lb on lb.id = b.id
   where (a.con_grupos or b.con_grupos)
     and (a.rr is null or b.rr is null or a.rr = b.rr)
),
pares_ok as (select * from pares where fin >= ini and fin - ini + 1 <= 1096),
no_verificables as (select * from pares where fin >= ini and fin - ini + 1 > 1096),
noches_par as (
  select p.a, p.b, n::date as noche
    from pares_ok p cross join lateral generate_series(p.ini, p.fin, interval '1 day') n
   where exists (select 1 from rv where rv.id = p.a and n::date between rv.i and rv.f)
     and exists (select 1 from rv where rv.id = p.b and n::date between rv.i and rv.f)
     and not exists (select 1 from bl where bl.id in (p.a, p.b) and n::date between bl.i and bl.f)
),
filas as (
  select v.id as vig, t.grupo_id, btrim(t.tipo_habitacion) as cat, btrim(t.alimentacion) as reg,
         t.neto_sencilla, t.neto_doble, t.neto_triple, t.neto_multiple, t.neto_nino, t.neto_nino2, t.neto_infante
    from vig v join public.tarifa_hotel t
      on t.hotel_id = p_hotel and btrim(coalesce(t.temporada, '')) = v.nombre
   where v.id is distinct from p_simular
     and v.id in (select a from pares_ok union select b from pares_ok)
     and ((v.con_grupos and t.grupo_id is not null) or (not v.con_grupos and t.grupo_id is null))
  union all
  select v.id, p.grupo_id, p.tipo_habitacion, p.alimentacion,
         p.neto_sencilla, p.neto_doble, p.neto_triple, p.neto_multiple, p.neto_nino, p.neto_nino2, p.neto_infante
    from vig v join public.hotel_temporada_grupos g on g.temporada_id = v.id
    join public.hotel_grupo_tarifa_propuesta p on p.grupo_id = g.id
   where v.id = p_simular and v.id in (select a from pares_ok union select b from pares_ok)
),
precios as (
  -- dias = días del grupo que aporta la fila si lo hay (null = todos); si la fila es «todos los días» (sin grupo), hereda la
  -- restricción GENÉRICA de la vigencia (353, `dias_semana`) en vez de asumir siempre «todos los días».
  select f.vig, f.cat, f.reg, a.acom, coalesce(g.dias, v.dias_semana) as dias
    from filas f
    join vig v on v.id = f.vig
    left join public.hotel_temporada_grupos g on g.id = f.grupo_id and (g.activo or f.vig = p_simular)
    cross join lateral (values ('sencilla', f.neto_sencilla), ('doble', f.neto_doble), ('triple', f.neto_triple),
                               ('multiple', f.neto_multiple), ('nino', f.neto_nino), ('nino2', f.neto_nino2),
                               ('infante', f.neto_infante)) a(acom, neto)
   where a.neto is not null
     and (v.rr is null or f.reg = v.rr)
     and (f.grupo_id is null or g.id is not null)
),
cruces as (
  select np.a, np.b, pa.cat, pa.reg, pa.acom, np.noche
    from noches_par np
    join precios pa on pa.vig = np.a and (pa.dias is null or extract(isodow from np.noche)::smallint = any (pa.dias))
    join precios pb on pb.vig = np.b and pb.cat = pa.cat and pb.reg = pa.reg and pb.acom = pa.acom
                   and (pb.dias is null or extract(isodow from np.noche)::smallint = any (pb.dias))
  group by np.a, np.b, pa.cat, pa.reg, pa.acom, np.noche
),
islas as (
  select a, b, cat, reg, acom, noche,
         noche - (row_number() over (partition by a, b, cat, reg, acom order by noche))::int as isla
    from cruces
),
conf as (
  select 'empate'::text as tipo, a, b, cat, reg, acom, min(noche) as desde, max(noche) as hasta, count(*)::int as noches
    from islas group by a, b, cat, reg, acom, isla
  union all
  select 'no_verificable', a, b, null, null, null, ini, fin, (fin - ini + 1)::int from no_verificables
),
total as (select count(*) as n from conf),
primeros as (select * from conf order by desde, a, b, cat nulls first, reg, acom limit 200)
select coalesce(jsonb_agg(x.e order by x.orden), '[]'::jsonb) from (
  select 1 as orden, jsonb_build_object(
           'tipo', r.tipo,
           'a', jsonb_build_object('id', va.id, 'nombre', va.nombre, 'con_grupos', va.con_grupos),
           'b', jsonb_build_object('id', vb.id, 'nombre', vb.nombre, 'con_grupos', vb.con_grupos),
           'prioridad', va.prioridad, 'tipo_habitacion', r.cat, 'alimentacion', r.reg, 'acomodacion', r.acom,
           'desde', r.desde, 'hasta', r.hasta, 'noches', r.noches) as e
    from primeros r join vig va on va.id = r.a join vig vb on vb.id = r.b
  union all
  select 2, jsonb_build_object('tipo', 'truncado', 'total', t.n, 'mostrados', 200) from total t where t.n > 200
) x
$$;

-- ───────────────────────────────────────────────────────────────────────────
-- Parte 4 — `tarifario_evaluar_ocultar` (260): dos cambios independientes sobre la MISMA función.
-- ───────────────────────────────────────────────────────────────────────────
-- 4.a (hallazgo independiente, ver cabecera del archivo): `procedencia_temporadas` reconstruida SIN
-- `temporada_id` en la comparación de «quién ganó». `ganadora`/`promo` ahora también traen `v.id`
-- (temporada_id) y `procs`/la reconstrucción de la noche gratis lo incluyen en el jsonb reconstruido — así
-- vuelve a coincidir, clave por clave, con lo que `columnasProcedencia`
-- (lib/tarifario/procedenciaTarifario.ts) persiste en `tarifario_resultado.procedencia_temporadas` para TODA
-- fila publicada hoy. El orden de las claves de un jsonb no afecta `=`/`is distinct from` (Postgres lo
-- normaliza internamente) — importa el CONJUNTO de claves, no el orden en que se escriben.
--
-- 4.b (pedido del dueño): invalidación exacta de Porción terrestre. La 260 solo evaluaba
-- `modulo in ('bloqueo', 'dinamico')` — una fila `porcion_terrestre` (el «Desde» de una ventana) SIEMPRE caía
-- en la rama "no verificable por resultado efectivo" (NUNCA pasaba por `exactas`) y se ocultaba por prudencia
-- ante CUALQUIER cambio del hotel, aunque su propia estadía siguiera intacta — así lo deja explícito el
-- comentario de `netoHotelExacto` en paquetes/actions.ts ("NULL en «desde»… se ocultan por prudencia si su
-- clave cambia"), que esta ronda también cambia (ver más abajo en este archivo) para las ofertas que SÍ
-- tienen una entrada exacta conocida. Una fila `porcion_terrestre` con `desde_entrada` poblado (la entrada que
-- justifica el «Desde» — SIEMPRE poblada cuando el hotel usa `dias_semana` o grupos activos, por
-- `desdeEstadiaReal`; migración 302) tiene una estadía CONCRETA, igual de verificable noche por noche que un
-- `bloqueo`/`dinamico` — la única diferencia es que su ancla es `desde_entrada`, no `fecha_ida` (que en
-- porción es la ventana de viaje del PAQUETE, no la estadía ganadora). Sin `desde_entrada` (sin testigo: hotel
-- sin grupos/dias_semana y sin cierre que lo exigiera) NO se evalúa aquí — sigue cayendo en "no verificable"
-- exactamente como hoy, sin cambiar ese caso. `exactas`/`noches`/`promo` ahora usan `entrada` (= `desde_entrada`
-- en porción, `fecha_ida` en los demás) en vez de `fecha_ida` a secas; la condición "no verificable" del INSERT
-- final se extiende igual, en espejo.
-- Resto BYTE A BYTE idéntico a la 260.
do $$
begin
  if to_regprocedure('public.tarifario_evaluar_ocultar(bigint, bigint, text, text, bigint, integer, boolean)') is null then
    raise exception '353 ABORTADA: requiere tarifario_evaluar_ocultar (migración 260).';
  end if;
end $$;

create or replace function public.tarifario_evaluar_ocultar(p_paquete_id bigint, p_hotel_id bigint default null, p_categoria text default null, p_regimen text default null,
                                                           p_generacion bigint default null, p_lote integer default null, p_forzar boolean default false)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_hoy date := (now() at time zone 'America/Bogota')::date;
  v_rev bigint; v_pub bigint; v_act bigint; v_flag boolean; v_n integer;
begin
  select tarifario_revision_fuente, tarifario_generacion_publicada, tarifario_generacion, tarifario_por_generacion into v_rev, v_pub, v_act, v_flag from public.armado_paquetes where id = p_paquete_id;
  if not found then return 0; end if;
  with filas as (
    select r.id, r.hotel_id, r.categoria, r.regimen, r.acomodacion::text as acom, r.fecha_ida, r.noches, r.desde_entrada, n.neto_hotel, r.procedencia_temporadas, r.modulo
      from public.tarifario_resultado r
      left join public.tarifario_resultado_neto n on n.fila_id = r.id
     where r.paquete_id = p_paquete_id and r.hotel_id is not null
       and (p_hotel_id is null or r.hotel_id = p_hotel_id)
       and (p_categoria is null or r.categoria = p_categoria)
       and (p_regimen is null or r.regimen = p_regimen)
       and (p_generacion is null or r.generacion = p_generacion)
       and (p_lote is null or r.lote = p_lote)
       and (p_generacion is not null or r.generacion is null or r.generacion in (v_pub, v_act))
       and not exists (select 1 from public.tarifario_fila_oculta o where o.fila_id = r.id)
  ),
  -- 4.b: `entrada` = la fecha de la estadía CONCRETA a verificar — `desde_entrada` en porción (la entrada
  -- que justifica el «Desde»), `fecha_ida` en bloqueo/dinamico (ahí SÍ es la estadía real, no una ventana).
  exactas as (
    select *, case when modulo = 'porcion_terrestre' then desde_entrada else fecha_ida end as entrada
      from filas
     where neto_hotel is not null and coalesce(noches, 0) > 0
       and (
         (modulo in ('bloqueo', 'dinamico') and fecha_ida is not null)
         or (modulo = 'porcion_terrestre' and desde_entrada is not null)
       )
  ),
  noches as (
    select e.id, e.hotel_id, e.categoria, e.regimen, e.acom, k, e.entrada + k as dia from exactas e cross join lateral generate_series(0, e.noches - 1) k
  ),
  -- Por noche: la vigencia de mayor prioridad (desempate: menor `orden`, luego menor id) que aplica Y tiene tarifa materializada para el combo.
  ganadora as (
    select distinct on (n.id, n.k) n.id, n.k, v.id as temporada_id, v.nombre, coalesce(v.tipo, 'tarifa') as tipo, public.tarifario_neto_de(t, n.acom) as neto, coalesce(t.precio_final_autoritativo, false) as pfa
      from noches n
      join public.hotel_temporadas v on v.hotel_id = n.hotel_id and coalesce(v.tipo, 'tarifa') <> 'promo_noche_gratis' and public.tarifario_vigencia_aplica(v, n.dia, v_hoy, n.regimen)
      join public.tarifa_hotel t on t.hotel_id = n.hotel_id and t.tipo_habitacion = n.categoria and t.alimentacion = n.regimen and t.temporada = v.nombre
     where public.tarifario_neto_de(t, n.acom) is not null
     order by n.id, n.k, coalesce(v.prioridad, 1) desc, v.orden asc, v.id asc
  ),
  resumen as (select g.id, count(*) as noches_ok, sum(g.neto) as suma from ganadora g group by g.id),
  procs as (
    select x.id, jsonb_agg(jsonb_build_object('temporada', x.nombre, 'temporada_id', x.temporada_id, 'es_promocion', x.promo, 'precio_final_autoritativo', x.pf) order by x.primera) as lista
      from (select g.id, g.nombre, g.temporada_id, (g.tipo <> 'tarifa') as promo, ((g.tipo <> 'tarifa') and g.pfa) as pf, min(g.k) as primera
              from ganadora g group by g.id, g.nombre, g.temporada_id, (g.tipo <> 'tarifa'), ((g.tipo <> 'tarifa') and g.pfa)) x
     group by x.id
  ),
  -- «N noches, 1 gratis»: se ancla a la noche de entrada; la primera vigencia de ese tipo que aplica y cuyo mínimo de noches cumple la estadía.
  promo as (
    select distinct on (e.id) e.id, v.id as temporada_id, v.nombre
      from exactas e
      join public.hotel_temporadas v on v.hotel_id = e.hotel_id and v.tipo = 'promo_noche_gratis' and public.tarifario_vigencia_aplica(v, e.entrada, v_hoy, e.regimen) and coalesce(v.min_noches, 1) <= e.noches
     where e.noches > 1
     order by e.id, coalesce(v.prioridad, 1) desc, v.orden asc, v.id asc
  ),
  cambiadas as (
    select e.id
      from exactas e
      left join resumen s on s.id = e.id
      left join procs p on p.id = e.id
      left join promo pr on pr.id = e.id
     where coalesce(s.noches_ok, 0) < e.noches                                                                                              -- alguna noche quedó sin precio
        or abs(s.suma * case when pr.id is not null then (e.noches - 1)::numeric / e.noches else 1 end - e.neto_hotel) > 0.0001                -- el neto total cambió
        or (p.lista || case when pr.id is not null then jsonb_build_array(jsonb_build_object('temporada', pr.nombre, 'temporada_id', pr.temporada_id, 'es_promocion', true, 'precio_final_autoritativo', false)) else '[]'::jsonb end)
           is distinct from e.procedencia_temporadas                                                                                         -- cambió quién ganó
  )
  insert into public.tarifario_fila_oculta (fila_id, paquete_id, revision, motivo)
  select x.id, p_paquete_id, v_rev, x.motivo from (
    select f.id, 'no verificable por resultado efectivo' as motivo from filas f
     where p_forzar or not (
       f.neto_hotel is not null and coalesce(f.noches, 0) > 0
       and (
         (f.modulo in ('bloqueo', 'dinamico') and f.fecha_ida is not null)
         or (f.modulo = 'porcion_terrestre' and f.desde_entrada is not null)
       )
     )
    union
    select c.id, 'el resultado efectivo cambió' from cambiadas c
  ) x
  on conflict (fila_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.tarifario_evaluar_ocultar(bigint, bigint, text, text, bigint, integer, boolean) from public, anon, authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- Parte 5 — grupos de días (#43/#60) y `dias_semana` son MECANISMOS DISTINTOS que ya coexisten sin
-- interferir (ver cabecera), pero una MISMA vigencia nunca debe vender por los dos a la vez: el motor
-- (`coberturaTemporada`, lib/calc/paquetes.ts) y el detector de empates (Parte 3, `_grupos_43_empates`) ya
-- combinan `coalesce(g.dias, v.dias_semana)` cuando hay grupos ACTIVOS en el hotel, pero NADA impedía que la
-- MISMA fila tuviera `hotel_temporada_grupos` activos (que ya reparten sus propios días) Y `dias_semana`
-- (una restricción genérica adicional, redundante o contradictoria) al mismo tiempo — confuso para quien
-- edita y sin un significado único (¿gana el grupo o `dias_semana`? ninguna regla del motor lo resuelve
-- porque nunca se pensó para ese caso). Pedido del dueño: impedirlo en los DOS sentidos, al nivel de datos
-- (antes de cualquier policy de rol — es una regla de consistencia, no de permiso), así que los dos
-- triggers de abajo corren SIN importar quién escribe (incluida la marca `_grupos_43_en_rpc`).
--
-- 5.a: guardar `dias_semana` (no nulo) en una vigencia que YA tiene grupos ACTIVOS se rechaza.
create or replace function public.tg_hotel_temporadas_dias_semana_grupos_43()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.dias_semana is not null and exists (
    select 1 from public.hotel_temporada_grupos g where g.temporada_id = new.id and g.activo
  ) then
    raise exception 'Esta vigencia se vende por grupos de días (#43/#60): no se le puede restringir «Días de la vigencia» a la vez. Vuelve primero a «Todos los días» en Grupos de días, o elige otra vigencia.'
      using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists trg_hotel_temporadas_dias_semana_grupos_43 on public.hotel_temporadas;
create trigger trg_hotel_temporadas_dias_semana_grupos_43
  before insert or update on public.hotel_temporadas
  for each row execute function public.tg_hotel_temporadas_dias_semana_grupos_43();

-- 5.b: activar grupos (INSERT con activo, o UPDATE que pasa de inactivo a activo) en una vigencia que YA
-- tiene `dias_semana` restringido se rechaza. Se REDEFINE `tg_hotel_temporada_grupos_activo_43` (299) completa
-- — el chequeo nuevo va ANTES del escape de `_grupos_43_en_rpc()` (esa marca exime el candado de "quién puede
-- escribir esto", no una regla de consistencia de datos como esta) y antes de los candados existentes de la
-- 299, que siguen intactos y en el mismo orden. Resto BYTE A BYTE idéntico a la 299.
do $$
begin
  if to_regprocedure('public.tg_hotel_temporada_grupos_activo_43()') is null then
    raise exception '353 ABORTADA: requiere tg_hotel_temporada_grupos_activo_43 (migración 299).';
  end if;
end $$;

create or replace function public.tg_hotel_temporada_grupos_activo_43()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (tg_op = 'INSERT' and new.activo) or (tg_op = 'UPDATE' and new.activo and not old.activo) then
    if exists (select 1 from public.hotel_temporadas t where t.id = new.temporada_id and t.dias_semana is not null) then
      raise exception 'Esta vigencia tiene «Días de la vigencia» restringido (353): no se puede vender por grupos de días a la vez. Vuelve esa vigencia a «Todos los días» antes de activar sus grupos.'
        using errcode = '23514';
    end if;
  end if;
  if public._grupos_43_en_rpc() then return new; end if;
  if (tg_op = 'INSERT' and new.activo)
     or (tg_op = 'UPDATE' and new.activo is distinct from old.activo) then
    raise exception 'Los grupos de días se activan o desactivan solo con «Aplicar a la venta» o «Volver a todos los días».'
      using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.activo and new.dias is distinct from old.dias then
    raise exception 'Los días de un grupo que ya se vende no se cambian directamente.' using errcode = '42501';
  end if;
  return new;
end $$;

-- ───────────────────────────────────────────────────────────────────────────
-- Parte 6 — la publicación HABITUAL (lotes apagados, `publicar_tarifario_resultado_interno`, 302) también
-- guarda `tarifario_resultado_neto.neto_hotel` — hasta ahora SOLO lo escribía `tarifario_lote_agregar_i` (la
-- publicación POR LOTES, hoy apagada con `TARIFARIO_PUBLICACION_POR_LOTES`). Sin esta redefinición, el neto
-- verificable que paquetes/actions.ts ya calcula (y manda en el payload como `neto_hotel`, Parte 4/4.b) se
-- quedaba en el aire: la publicación que SÍ corre hoy nunca lo persistía, así que `tarifario_evaluar_ocultar`
-- encontraba `neto_hotel` NULL para TODA fila (bloqueo/dinamico Y porción) y las trataba como "no verificable"
-- — se ocultaban por prudencia ante cualquier cambio del hotel, nunca con la precisión de la Parte 4.b.
--
-- Cambio estructural #1: en vez de dejar que `id`/`created_at` los genere la tabla (`insert into
-- tarifario_resultado (paquete_id, …) select …`), los ids se toman ANTES de insertar (`nextval` de la
-- secuencia, con la fila materializada en `filas`) — exactamente el mismo patrón que ya usa
-- `tarifario_lote_agregar_i` (260/302) para poder enlazar `tarifario_resultado_neto` sin otra lectura. La
-- lista de columnas, los casts y cada expresión son BYTE A BYTE idénticos a la 302; la única fila que cambia
-- de valor es `id` (antes generado, ahora explícito — mismo valor que habría generado la secuencia de todas
-- formas, al tomarlo de la MISMA secuencia).
--
-- Cambio estructural #2 (ronda 4, pedido del dueño): el `delete from tarifario_resultado where paquete_id = …`
-- de siempre AHORA también borra, en la MISMA transacción, los `tarifario_resultado_neto` de las filas que
-- justo se reemplazan (`with d as (delete … returning id) delete from tarifario_resultado_neto where fila_id
-- in (select id from d)`) — acotado por los ids EXACTOS que se acaban de borrar de ESTE paquete, nunca toca
-- otro. Antes quedaban huérfanos hasta el barrido periódico de la 260 (cada ~5 min, "el publicador monolítico
-- borra filas de tarifario_resultado sin saber de estas tablas") — correcto igual, pero con una ventana en la
-- que `tarifario_resultado_neto` podía tener más filas que las de la generación vigente del paquete. Publicar
-- el MISMO paquete dos veces seguidas ya no deja ese resto ni un instante.
do $$
begin
  if to_regprocedure('public.tarifario_lote_agregar_i(bigint, bigint, integer, text)') is null then
    raise exception '353 ABORTADA: requiere tarifario_lote_agregar_i (migración 302), que ya resuelve este mismo patrón.';
  end if;
end $$;

create or replace function public.publicar_tarifario_resultado_interno(
  p_paquete_id bigint,
  p_generacion bigint,
  p_revision_capturada bigint,
  p_moneda text,
  p_filas jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_generacion_actual bigint;
  v_revision_actual   bigint;
  v_activo            boolean;
  v_fila_paquete_txt  text;
  v_fila_paquete      bigint;
  v_seq               regclass := pg_get_serial_sequence('public.tarifario_resultado', 'id')::regclass;
begin
  if coalesce(public.mi_rol()::text, '') not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'publicar_tarifario_resultado: rol sin permiso de escritura sobre tarifario_resultado';
  end if;
  if p_paquete_id is null or p_generacion is null or p_revision_capturada is null then
    raise exception 'publicar_tarifario_resultado: p_paquete_id, p_generacion y p_revision_capturada son obligatorios';
  end if;
  -- `p_moneda is null or ...`, NUNCA `p_moneda not in (...)` a secas: con NULL esa comparación es NULL y el `if` no
  -- dispararía la excepción (mismo defecto ya corregido en `mi_rol()`, migración 179).
  if p_moneda is null or p_moneda not in ('COP', 'USD') then
    raise exception 'publicar_tarifario_resultado: p_moneda debe ser COP o USD, recibido: %', p_moneda;
  end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' then
    raise exception 'publicar_tarifario_resultado: p_filas debe ser un arreglo jsonb';
  end if;

  -- Candado de fila + lectura del estado actual (serializa dos publicaciones del MISMO paquete). `activo` se lee AQUÍ:
  -- el `paquete_activo` de cada fila sale de esta lectura autoritativa, nunca del payload.
  select tarifario_generacion, tarifario_revision_fuente, activo
    into v_generacion_actual, v_revision_actual, v_activo
    from public.armado_paquetes
    where id = p_paquete_id
    for update;

  if not found then
    raise exception 'publicar_tarifario_resultado: paquete % no encontrado', p_paquete_id;
  end if;

  -- Rechazo #1: alguien más ya pidió (o publicó) una generación más nueva.
  if v_generacion_actual <> p_generacion then
    return false;
  end if;

  -- Rechazo #2: las FUENTES cambiaron durante este cálculo. Queda 'pendiente' (nunca 'recalculando' colgado en falso).
  if v_revision_actual <> p_revision_capturada then
    update public.armado_paquetes set tarifario_estado = 'pendiente' where id = p_paquete_id;
    return false;
  end if;

  -- Validación COMPLETA del lote ANTES de tocar una sola fila (fail-closed). Set-based: UNA consulta para el tipo de
  -- cada elemento, y el cast de paquete_id solo sobre los valores DISTINTOS del payload (normalmente uno).
  if exists (select 1 from jsonb_array_elements(p_filas) e where jsonb_typeof(e) <> 'object') then
    raise exception 'publicar_tarifario_resultado: cada elemento de p_filas debe ser un objeto jsonb';
  end if;
  for v_fila_paquete_txt in
    select distinct e->>'paquete_id' from jsonb_array_elements(p_filas) e
     where e ? 'paquete_id' and e->>'paquete_id' is not null
  loop
    begin
      v_fila_paquete := v_fila_paquete_txt::bigint;
    exception when others then
      raise exception 'publicar_tarifario_resultado: paquete_id de una fila no es numérico: %', v_fila_paquete_txt;
    end;
    if v_fila_paquete <> p_paquete_id then
      raise exception 'publicar_tarifario_resultado: una fila declara paquete_id % distinto al solicitado (%)', v_fila_paquete, p_paquete_id;
    end if;
  end loop;

  -- 353 (ronda 4): borra TAMBIÉN `tarifario_resultado_neto` de las filas que se reemplazan, en la MISMA transacción
  -- — nunca deja huérfanos a la espera del barrido periódico (260, cada ~5 min) para esto, que seguía existiendo
  -- igual para lo que SÍ se le escapa al publicador (nunca para esto). `d` acota por los ids EXACTOS que se acaban
  -- de borrar de ESTE paquete — nunca toca filas de otro paquete.
  with d as (delete from public.tarifario_resultado where paquete_id = p_paquete_id returning id)
  delete from public.tarifario_resultado_neto n where n.fila_id in (select id from d);

  -- Carga SET-BASED: ids tomados de la secuencia ANTES de insertar (igual que `tarifario_lote_agregar_i`) para poder
  -- enlazar `tarifario_resultado_neto` sin otra lectura. `created_at` lo sigue generando Postgres; `paquete_id` es
  -- SIEMPRE p_paquete_id, `paquete_activo` SIEMPRE v_activo y `moneda` SIEMPRE p_moneda (un paquete es de UNA sola
  -- moneda), nunca lo que traiga la fila. Mismas expresiones y casts que la 302.
  with filas as materialized (
    select f.v, f.ord, nextval(v_seq) as id from jsonb_array_elements(p_filas) with ordinality as f(v, ord) order by f.ord
  ), ins as (
    insert into public.tarifario_resultado (
      id, paquete_id, paquete_nombre, paquete_activo, modulo, bloqueo_id, bloqueo_label,
      empaquetado_id, hotel_id, hotel_nombre, servicio_id, servicio_nombre,
      destino_id, destino_nombre, categoria, regimen, acomodacion, noches,
      fecha_ida, fecha_regreso, pax_desde, pax_hasta, tipo_tarifa,
      base_comisionable, impuesto, precio_pvp, precio_pvp_menor2, precio_pvp_sin_fijo, precio_pvp_menor2_sin_fijo, descripcion, recargo_individual,
      moneda, salida_id, temporada_ganadora, es_promocion, precio_final_autoritativo,
      procedencia_temporadas, procedencia_mixta, fechas_disponibles, desde_entrada
    )
    select
      f.id,
      p_paquete_id,
      f.v->>'paquete_nombre',
      v_activo,
      (f.v->>'modulo')::public.tarifario_modulo,
      (f.v->>'bloqueo_id')::bigint,
      f.v->>'bloqueo_label',
      (f.v->>'empaquetado_id')::bigint,
      (f.v->>'hotel_id')::bigint,
      f.v->>'hotel_nombre',
      (f.v->>'servicio_id')::bigint,
      f.v->>'servicio_nombre',
      (f.v->>'destino_id')::bigint,
      f.v->>'destino_nombre',
      f.v->>'categoria',
      f.v->>'regimen',
      (f.v->>'acomodacion')::public.acomodacion_tipo,
      (f.v->>'noches')::integer,
      (f.v->>'fecha_ida')::date,
      (f.v->>'fecha_regreso')::date,
      (f.v->>'pax_desde')::integer,
      (f.v->>'pax_hasta')::integer,
      f.v->>'tipo_tarifa',
      coalesce((f.v->>'base_comisionable')::numeric, 0),
      coalesce((f.v->>'impuesto')::numeric, 0),
      coalesce((f.v->>'precio_pvp')::numeric, 0),
      -- Migración 226: precio de un MENOR DE 2 AÑOS. NULL = no aplica o fila de un código anterior a la 226.
      (f.v->>'precio_pvp_menor2')::numeric,
      -- Migración 254: precio NORMAL del infante cuando el PVP fijo del paquete lo reemplazó (NULL = el fijo no se aplicó a esa ruta).
      (f.v->>'precio_pvp_sin_fijo')::numeric,
      (f.v->>'precio_pvp_menor2_sin_fijo')::numeric,
      f.v->>'descripcion',
      (f.v->>'recargo_individual')::numeric,
      p_moneda,
      (f.v->>'salida_id')::bigint,
      f.v->>'temporada_ganadora',
      (f.v->>'es_promocion')::boolean,
      (f.v->>'precio_final_autoritativo')::boolean,
      -- Clave ausente O valor `null`::jsonb ⇒ SQL NULL (el escalar jsonb `null` NO es SQL NULL y violaría los CHECK de la
      -- 180); cualquier otro valor, incluido un arreglo vacío `[]`, se inserta tal cual.
      case
        when not (f.v ? 'procedencia_temporadas')
          or f.v->'procedencia_temporadas' = 'null'::jsonb
        then null
        else f.v->'procedencia_temporadas'
      end,
      coalesce((f.v->>'procedencia_mixta')::boolean, false),
      -- Migración 256: tramos de fecha donde un servicio opcional se ofrece. Ausente, null o no-arreglo = todas las fechas del viaje del paquete.
      case when jsonb_typeof(f.v->'fechas_disponibles') = 'array' then f.v->'fechas_disponibles' else null end,
      -- Migración 302: entrada de la estadía que justifica el «desde» (porción de un hotel con grupos). Ausente o null = sin justificación.
      (f.v->>'desde_entrada')::date
    from filas f
    order by f.ord
    returning 1
  )
  -- 353: el neto verificable (Parte 4.b) viaja en el payload igual que en `tarifario_lote_agregar_i` — ausente o
  -- vacío = sin fila en `tarifario_resultado_neto` (equivale a NULL: "no verificable", el comportamiento de siempre).
  insert into public.tarifario_resultado_neto (fila_id, neto_hotel)
  select f.id, (f.v->>'neto_hotel')::numeric from filas f where nullif(f.v->>'neto_hotel', '') is not null;

  -- Una publicación exitosa habilita el snapshot SOLO si el paquete sigue activo. `moneda = p_moneda` se escribe EN LA
  -- MISMA transacción que las filas (columna fuera de la lista `UPDATE OF` del trigger de armado_paquetes: no se
  -- re-invalida a sí misma).
  update public.armado_paquetes set
    tarifario_generacion_publicada = p_generacion,
    tarifario_revision_publicada = p_revision_capturada,
    tarifario_estado = 'listo',
    tarifario_error = null,
    tarifario_diagnostico = null,
    tarifario_snapshot_publicable = v_activo,
    tarifario_actualizado_en = now(),
    moneda = p_moneda
  where id = p_paquete_id;

  return true;
end;
$$;

revoke all on function public.publicar_tarifario_resultado_interno(bigint, bigint, bigint, text, jsonb) from public, anon, authenticated;
