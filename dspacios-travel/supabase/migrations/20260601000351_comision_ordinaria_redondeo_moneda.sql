-- ───────────────────────────────────────────────────────────
-- 351 · COMISIÓN ORDINARIA B2B: REDONDEO POR MONEDA (USD al centavo, COP al peso)
--
-- QUÉ RESUELVE
-- La comisión ORDINARIA B2B (`round(base × %)`) redondeaba SIEMPRE a la unidad entera de moneda — correcto
-- en COP (el peso), pero en USD eso significa redondear al DÓLAR entero, no al centavo. Instrucción del
-- dueño: en USD la comisión ordinaria se liquida AL CENTAVO; en COP (o sin moneda registrada, el default
-- histórico) sigue liquidándose AL PESO, exactamente como siempre. Esto afecta solo la fórmula
-- `round(base × pct)`: la BNC, el % pactado, la base comisionable, las reglas de recobro/participación
-- (siguen al peso/unidad entera — #97/#14-A, SIN cambio) y el redondeo del PVP no se tocan.
--
-- ⚠️ CORRECCIÓN sobre el primer borrador (antes de subirla) — DOS rondas:
-- 1ª: el primer borrador solo agregaba el CHECK nuevo con `NOT VALID` (no revalida filas YA INSERTADAS). Eso
--     NO alcanza: `p97_priv.aplicar` (286, liga el plan de una cotización a su contrato) hace una COPIA — un
--     INSERT NUEVO — de la última versión del plan al convertir. Un plan USD sellado ANTES de esta migración
--     (ej. PVP 152,49, comisión 30,00 al dólar entero) tiene esa COPIA evaluada por el CHECK NUEVO como
--     cualquier fila nueva — sin nada que lo distinga, el CHECK la habría rechazado (30,00 ≠
--     redondear_ordinaria(152,49 × 20 %, 'USD') = 30,50), bloqueando la conversión de una cotización ya
--     sellada. Se agregó una columna EXPLÍCITA `redondeo_regla` que viaja con la fila en cualquier copia.
-- 2ª: esa columna se backfilleaba con un `UPDATE ... WHERE redondeo_regla IS NULL` sobre filas EXISTENTES.
--     `comision_plan` es de solo inserción — el trigger `trg_acuerdo97_inmutable` (286, BEFORE UPDATE OR
--     DELETE) rechaza TODO UPDATE que no sea la única excepción de DELETE que contempla — así que ese UPDATE
--     habría hecho fallar la migración completa en la primera fila existente. Corregido evitando el UPDATE
--     por completo: la columna nace con `default 'historica'` (no `'actual'`) — toda fila YA EXISTENTE la lee
--     como "historica" automáticamente, porque `ALTER TABLE ... ADD COLUMN ... DEFAULT` es un cambio de
--     METADATO en PostgreSQL 11+ (no reescribe filas, no dispara ningún trigger de fila — a diferencia de un
--     UPDATE real). Las filas NUEVAS que son un cálculo FRESCO declaran `redondeo_regla = 'actual'` EXPLÍCITO
--     en su propio INSERT (nunca dependen del default de la tabla para eso); la COPIA de `p97_priv.aplicar`
--     sigue copiando la `redondeo_regla` de la fila origen, sea cual sea.
-- 3ª: dos puntos pendientes, encontrados al probar las cuatro rutas reales en las páginas de contrato:
--   a) `registrar_comision_b2b_reserva`/`aplicar_neto_contrato_manual` seguían comparando la comisión
--      recalculada contra la que trae el llamador con la tolerancia de sanidad de SIEMPRE (±1 peso/dólar
--      entero) — demasiado floja para una liquidación USD que se exige exacta al centavo (dejaba pasar, p.
--      ej., 30,00 cuando lo correcto era 30,50). Nuevo helper `p97_priv.tolerancia_ordinaria(moneda)`: ±0,01
--      en USD, ±1 en cualquier otra moneda (igual que siempre — estas RPC solo liquidan FRESCO, nunca
--      revalidan algo ya sellado con otra regla, así que no hay nada "histórico" que proteger aquí).
--   b) El documento del contrato (`lib/contrato/netoContrato.server.ts`) resolvía el plan de #97 por
--      `numero_contrato` — pero `comision_plan` es de solo inserción, así que una renumeración
--      (`fn_renumerar_contrato`) deja esa columna COPIADA obsoleta sin poder corregirla; la identidad
--      estable es `contrato_uid`. Además, un contrato SIN plan vinculado (nace directo en `aliados_b2b`)
--      caía siempre a "actual" — clasificando como nuevo un contrato USD histórico. Corregido: la búsqueda
--      ahora es por `contrato_uid`, y sin plan vinculado la regla se INFIERE de la evidencia ya guardada
--      (`inferirReglaOrdinariaDeLiquidacion`, `lib/reservar/comisionReserva.ts`) comparando la comisión que
--      de hecho quedó escrita contra lo que cada regla habría producido — nunca se asume "actual" a ciegas.
-- 4ª: `registrar_comision_b2b_reserva` también la llama la conversión del CARRITO B2B asistido (#102,
--     `convertirCotizacionCarrito`, `app/(dashboard)/dashboard/reservar/actions.ts`) — una cotización de
--     carrito sellada ANTES de que existiera `payload.b2bAsistido.regla_ordinaria` (ausente ⇒ "historica",
--     `leerPlanB2BDePayload`) liquida al DÓLAR entero en TypeScript, pero esta RPC seguía recalculando
--     SIEMPRE con la regla "actual" (al centavo) sin importar de dónde viniera la venta — rechazando por error
--     la conversión de cualquier carrito B2B USD histórico (ej. comisión 30,00 recalculada contra 30,50).
--     Corregido RESOLVIENDO la regla EN LA BASE, nunca confiando en un parámetro del llamador: a partir de
--     `ventas.cotizacion_origen_id` (238, inmutable — "la cotización persistida y su vínculo con el
--     contrato") se lee `cotizaciones.payload -> 'b2bAsistido' ->> 'regla_ordinaria'` de esa cotización; sin
--     ese vínculo (reserva directa del tarifario, sin carrito detrás) sigue en "actual". El helper
--     `p97_priv.tolerancia_ordinaria` ahora también toma la regla: con "historica" vuelve a su tolerancia de
--     1 peso/dólar entero de siempre, nunca al centavo.
-- 5ª: en `terminosNetoAjusteDeContrato` (TypeScript), cuando un contrato USD sin plan vinculado tiene una
--     comisión final que YA EMPATA entre "historica" y "actual" (ej. el producto base×pct cae justo en un
--     dólar entero con el ajuste incluido, pero no sin él), la evidencia aritmética por sí sola no alcanza a
--     distinguir. `inferirReglaOrdinariaDeLiquidacion` ahora acepta una evidencia COMPLEMENTARIA — el mismo
--     `cotizaciones.payload.b2bAsistido.regla_ordinaria` de arriba, vía `ventas.cotizacion_origen_id` — que
--     solo decide cuando la aritmética empata; con evidencia aritmética inequívoca (no empata), esa sigue
--     mandando como siempre.
-- 6ª: (rondas previas, ya corregidas) la rama de `comision_plan` de esta misma RPC (PVP/"comisionable" con el
--     ciclo #97 activo y el contrato aún 'pendiente') también calculaba y guardaba siempre "actual" sin mirar
--     `v_regla` — corregido junto con un corte persistido (`public.corte_regla_ordinaria`, fijado una sola vez
--     al aplicar esta migración) para un contrato USD DIRECTO (sin plan ni cotización) cuya comisión final
--     empata entre reglas.
-- 7ª: la RAMA DIRECTA de esta RPC (`modo_compra = 'neta'`, o PVP/"comisionable" con el ciclo #97 APAGADO y el
--     contrato ya 'activo'/'confirmado' — p. ej. un contrato manual) insertaba en `aliados_b2b` SIN guardar
--     `comision_valor`: la columna quedaba NULL y `comision_b2b_total()`/`comisionResolver` (lib/calc/
--     finanzas.ts) caían a su estimado `base_comision × pct_comision`, SIN redondear ni distinguir moneda o
--     regla — un contrato PVP B2B USD con retención podía mostrar un total a pagar distinto del que esta
--     misma RPC acababa de VALIDAR unas líneas arriba. Corregido calculando `v_ord` UNA sola vez (la misma
--     expresión que ya validaba la comisión del llamador) y guardándolo explícito como `comision_valor` en
--     ambas modalidades de esta rama — nunca una segunda expresión que pudiera dar un número distinto.
-- 8ª: ese `v_ord` SOLO se guarda si `v.moneda = 'USD'`. En COP, `v_ord` ya viene redondeado AL PESO entero
--     (la regla de siempre), pero `comision_b2b_total()` nunca redondeaba su estimado `base × pct` — si se
--     guardara `v_ord` también en COP, el total a pagar de un contrato COP existente HABRÍA CAMBIADO (el
--     peso entero sustituye al fraccionario de toda la vida). Fuera de USD la columna sigue en NULL,
--     exactamente el comportamiento de ANTES de esta ronda — el fallback de `comision_b2b_total()` sigue
--     siendo la única fuente para COP, sin ningún cambio real en ningún importe ya calculado.
--
-- DÓNDE (los mismos tres frentes que su espejo en TypeScript — `lib/reservar/comisionReserva.ts`
-- `redondearComisionOrdinaria`/`ReglaOrdinaria`, `lib/cotizacion/acuerdoComision.ts`,
-- `lib/cotizacion/asistidaB2B.ts` `PlanB2BCotizacion.regla_ordinaria` — ver esos archivos):
--   1. COTIZACIÓN (#97): `p97_priv.importes`/`p97_priv.insertar_version` (286) calculan `v_ord` para el PLAN
--      de comisión de una cotización dinámica B2B — currency-aware con `c.moneda`/`k->>'moneda'`; toda fila
--      NUEVA nace con `redondeo_regla = 'actual'` (el default de la columna).
--      `p50_priv.calcular` (#50/#84, NETO de la cotización manual) también queda currency-aware.
--   2. CONVERSIÓN A CONTRATO: `registrar_comision_b2b_reserva` (205/286/305, reserva del tarifario/#14-A),
--      `aplicar_neto_contrato_manual` (206, contrato manual B2B en NETO) y, CRÍTICO, `p97_priv.aplicar` (286,
--      liga el plan de la COTIZACIÓN al CONTRATO): su copia ahora lleva `redondeo_regla` consigo — nunca
--      recalcula, nunca pierde la regla con la que se selló.
--   3. VALIDACIÓN SQL: el CHECK `acuerdo97_ordinaria` de `comision_plan` (286) — currency-aware con la MISMA
--      columna `moneda` de cada fila Y con su propia `redondeo_regla`: válida siempre, sin `NOT VALID` (ya no
--      hace falta: cada fila, nueva o copiada, se valida con la regla que le corresponde).
--
-- CONSERVA LOS ACUERDOS YA SELLADOS
-- `comision_plan` es de SOLO INSERCIÓN (trigger `trg_acuerdo97_inmutable`, 286): ninguna fila existente se
-- recalcula ni se reescribe — esta migración no es un backfill de IMPORTES, solo de la columna
-- `redondeo_regla` (que no cambia ningún número, solo documenta explícitamente qué regla produjo cada
-- comisión ya guardada). Una fila COP ya sellada sigue intacta (su regla no cambió nunca). Una fila USD
-- sellada ANTES de esta migración queda marcada "historica" y se sigue validando — y copiando al convertir —
-- con la fórmula de SIEMPRE (al dólar entero), nunca con la nueva.
--
-- Exige la 286 (plan de comisión #97) y la 206 (contrato manual NETO). Aditiva. Rollback:
-- supabase/scripts/rollback_351_comision_ordinaria_redondeo_moneda.sql — ver su propio encabezado para el
-- límite real: si para entonces ya existen planes NUEVOS sellados en USD al centavo ("actual"), el rollback
-- no puede volver a la regla de siempre sin dejarlos en un estado que el CHECK viejo (sin columna) rechazaría;
-- se documenta ahí, no se inventa un backfill para evitarlo. Validación:
-- supabase/scripts/test_351_comision_ordinaria_moneda.sql.
-- ───────────────────────────────────────────────────────────
begin;

do $$
begin
  if to_regclass('public.comision_plan') is null then raise exception '351: falta la 286 (plan de comisión #97).'; end if;
  if to_regprocedure('public.aplicar_neto_contrato_manual(text,bigint,numeric)') is null then raise exception '351: falta la 206 (contrato manual NETO).'; end if;
end $$;

-- ═══ 0. Columna EXPLÍCITA: qué regla produjo (o debe producir) la comisión ordinaria de ESTA fila ═══
-- SIN UPDATE — preserva la garantía de "solo inserción" de `comision_plan` (trg_acuerdo97_inmutable). Default
-- "historica" (no "actual"): toda fila existente queda correcta sin tocarla; las inserciones de un cálculo
-- NUEVO (p97_priv.insertar_version, registrar_comision_b2b_reserva) declaran "actual" explícito más abajo.
alter table public.comision_plan add column if not exists redondeo_regla text default 'historica' not null;
alter table public.comision_plan drop constraint if exists comision_plan_redondeo_regla_check;
alter table public.comision_plan add constraint comision_plan_redondeo_regla_check check (redondeo_regla in ('historica', 'actual'));
comment on column public.comision_plan.redondeo_regla is
  'Migración 351: regla de redondeo de comision_ordinaria. "historica" (DEFAULT de la columna) = siempre al
   peso/unidad entera — toda fila de antes de esta migración, sin tocarla (nunca UPDATE: preserva la garantía
   de solo inserción). "actual" = USD al centavo, el resto al peso; se declara EXPLÍCITO en el INSERT de un
   cálculo nuevo. Viaja con la fila en cualquier copia (p97_priv.aplicar) — el CHECK de abajo nunca compara
   una fila vieja contra la regla de hoy.';

-- ═══ 0.b CORTE de fecha — evidencia persistida para un contrato USD DIRECTO (sin plan #97 NI cotización de
--         carrito detrás): ni `comision_plan.redondeo_regla` ni `cotizaciones.payload.b2bAsistido.
--         regla_ordinaria` existen para él, así que cuando la EVIDENCIA ARITMÉTICA (la comisión que de hecho
--         quedó escrita) empata entre "historica" y "actual" no queda ninguna otra pista — salvo CUÁNDO se
--         creó. Mismo patrón que `p97_priv.corte` (286): una marca de tiempo fijada EXPLÍCITAMENTE al aplicar
--         esta migración (nunca "ahora mismo" en cada consulta), para que una venta ANTERIOR a este momento
--         se lea siempre como histórica y una POSTERIOR como nueva, sin que el paso del tiempo cambie la
--         respuesta. En `public` (no `p97_priv`): el documento del contrato la lee con el cliente
--         service-role normal (`admin.from(...)`), que solo alcanza el esquema expuesto por PostgREST. ═══
create table if not exists public.corte_regla_ordinaria (
  id boolean primary key default true check (id),
  fijado_en timestamptz not null default now()
);
insert into public.corte_regla_ordinaria (id, fijado_en) values (true, now()) on conflict (id) do nothing;
alter table public.corte_regla_ordinaria enable row level security;
drop policy if exists "corte_regla_ordinaria: service_role" on public.corte_regla_ordinaria;
create policy "corte_regla_ordinaria: service_role" on public.corte_regla_ordinaria
  for select to service_role using (true);
comment on table public.corte_regla_ordinaria is
  'Migración 351: momento en que se activó el redondeo de comisión ordinaria por moneda. Fila ÚNICA, fijada
   UNA sola vez (el INSERT de arriba no se repite — on conflict do nothing). Solo lectura (sin UPDATE ni
   DELETE expuestos): es un hecho histórico, no una configuración que se pueda mover. Úsala SOLO como último
   recurso, cuando ni el plan #97 ni la cotización de carrito ni la aritmética de la comisión guardada
   distinguen la regla de un contrato USD — ver `terminosNetoAjusteDeContrato`/
   `inferirReglaOrdinariaDeLiquidacion` (lib/reservar/comisionReserva.ts).';

-- ═══ 1. Helper puro — el ESPEJO exacto de `redondearComisionOrdinaria` (lib/reservar/comisionReserva.ts) ═══
-- Sin REVOKE a propósito: la usa el CHECK `acuerdo97_ordinaria` de abajo, que debe poder evaluarse con el rol
-- que esté insertando en `comision_plan` en cada momento (dueño de la función SECURITY DEFINER que inserta).
-- Es matemática pura sin acceso a ninguna tabla — restringirla no protege nada y solo arriesga romper el CHECK.
create or replace function p97_priv.redondear_ordinaria(p_monto numeric, p_moneda text, p_regla text default 'actual')
returns numeric language sql immutable security definer set search_path = public, pg_temp as $$
  select case
    when p_regla = 'historica' then round(p_monto)
    when p_moneda = 'USD' then round(p_monto, 2)
    else round(p_monto)
  end;
$$;

-- (351, 2ª vuelta de corrección — punto pendiente) Tolerancia de sanidad para comparar la comisión que el
-- llamador YA liquidó (TypeScript) contra lo recalculado en la base: al centavo en USD (una liquidación NUEVA
-- no puede desviarse ni un centavo), al peso/unidad entera en cualquier otra moneda — igual que siempre, para
-- no romper una comparación COP que ya convivía con el ruido de un peso. No distingue histórica/actual: estas
-- dos RPC (`registrar_comision_b2b_reserva`, `aplicar_neto_contrato_manual`) solo liquidan FRESCO en el
-- momento de crear la reserva/contrato — nunca revalidan algo ya sellado con otra regla (eso es `comision_plan`
-- + `redondeo_regla`, un problema distinto). "Compatibilidad con las históricas" aquí es, entonces, conservar
-- la tolerancia de 1 peso/dólar para TODO lo que no sea una liquidación USD nueva — exactamente el
-- comportamiento de antes de esta migración.
create or replace function p97_priv.tolerancia_ordinaria(p_moneda text, p_regla text default 'actual')
returns numeric language sql immutable security definer set search_path = public, pg_temp as $$
  -- 0,005 (medio centavo), no 0,01: la comparación es "> tolerancia" — con 0,01 un centavo real de diferencia
  -- (abs = 0,01) NO sería > 0,01 y se aceptaría por error (encontrado al probar que USD 30,49 pasaba contra
  -- 30,50 calculada). Medio centavo excluye cualquier centavo real sin dejar de aceptar el 0 exacto.
  -- Con regla "historica" la liquidación SIEMPRE fue al peso/unidad entera (sin importar la moneda): la
  -- tolerancia vuelve a ser de 1, igual que antes de esta migración — nunca al centavo para algo histórico.
  select case when p_regla = 'historica' then 1 when p_moneda = 'USD' then 0.005 else 1 end;
$$;

-- ═══ 2. CHECK de comision_plan — currency-aware Y regla-aware; cada fila con SU PROPIA regla ═══
-- Ya NO hace falta `not valid`: con `redondeo_regla` explícita, hasta una fila COPIADA (p97_priv.aplicar) de
-- antes de esta migración se valida con la fórmula que le corresponde — nunca con la de hoy.
alter table public.comision_plan drop constraint if exists acuerdo97_ordinaria;
alter table public.comision_plan add constraint acuerdo97_ordinaria
  check (comision_ordinaria = p97_priv.redondear_ordinaria(base_comision * pct_comision, moneda, redondeo_regla));
comment on constraint acuerdo97_ordinaria on public.comision_plan is
  'Migración 351: comisión ordinaria por moneda Y por regla (redondeo_regla de la propia fila) — nunca con la regla vigente hoy.';

-- ═══ 3. Cálculo del acuerdo #97 (cotización dinámica B2B) — p97_priv.importes / insertar_version (286) ═══
-- Toda fila que insertan es NUEVA (nunca releen una ya sellada): usan la regla "actual" (el default de la
-- columna, implícito en `p97_priv.redondear_ordinaria` sin tercer argumento) — nunca "historica".
create or replace function p97_priv.importes(p_cot bigint, p_aliado bigint, p_bnc numeric)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  c public.cotizaciones; a public.aliados;
  v_tipo text; v_param numeric; v_pct numeric; v_origen text;
  v_pvp numeric; v_rec numeric; v_rec_ali numeric; v_base numeric; v_ord numeric;
begin
  select * into c from public.cotizaciones where id = p_cot;
  if not found then raise exception 'ACUERDO_97: la cotización % no existe.', p_cot using errcode = 'P0001'; end if;
  if c.tipo is distinct from 'manual' or c.modo is distinct from 'simple' then
    raise exception 'ACUERDO_97: solo las cotizaciones dinámicas llevan este acuerdo.' using errcode = 'P0001';
  end if;
  v_tipo := coalesce(nullif(c.payload->>'tipoAsesor', ''), 'interno');
  if v_tipo not in ('agencia', 'freelance') then
    raise exception 'ACUERDO_97: la cotización no es B2B.' using errcode = 'P0001';
  end if;
  if c.moneda not in ('COP', 'USD') then raise exception 'ACUERDO_97: moneda de la cotización inválida (%).', c.moneda using errcode = 'P0001'; end if;
  select * into a from public.aliados where id = p_aliado;
  if not found then raise exception 'ACUERDO_97: el aliado % no existe en el catálogo.', p_aliado using errcode = 'P0001'; end if;
  if a.tipo is not null and lower(a.tipo) not like '%' || (case v_tipo when 'agencia' then 'agencia' else 'free' end) || '%' then
    raise exception 'ACUERDO_97: el aliado es de tipo %, la cotización es %.', a.tipo, v_tipo using errcode = 'P0001';
  end if;
  if p_bnc is null then
    raise exception 'ACUERDO_97: indica la base no comisionable (escribe 0 si no hay).' using errcode = 'P0001';
  end if;
  v_pvp := coalesce(c.precio_venta, 0);
  if v_pvp <= 0 then raise exception 'ACUERDO_97: la cotización no tiene total.' using errcode = 'P0001'; end if;
  if p_bnc < 0 or p_bnc > v_pvp then raise exception 'ACUERDO_97: la BNC debe estar entre 0 y el total (%).', v_pvp using errcode = 'P0001'; end if;
  v_rec := greatest(coalesce((c.payload->>'recobro')::numeric, 0), 0);
  v_rec_ali := least(greatest(coalesce((c.payload->>'recobroAliado')::numeric, 0), 0), v_rec);
  if v_rec_ali > 0 and round(v_rec * round(v_rec_ali / v_rec, 20), 2) is distinct from round(v_rec_ali, 2) then
    raise exception 'ACUERDO_97: la participación del aliado en el recobro (%) no se puede representar exactamente como porcentaje del recobro (%); ajusta los importes.', v_rec_ali, v_rec using errcode = 'P0001';
  end if;
  select pt.valor into v_param from public.parametros_tributarios pt
   where pt.parametro = case v_tipo when 'agencia' then 'COMISION_AGENCIA' else 'COMISION_FREELANCE' end;
  if a.pct_comision is not null then v_pct := a.pct_comision; v_origen := 'aliado';
  elsif v_param is not null then v_pct := v_param; v_origen := 'general';
  else v_pct := case v_tipo when 'agencia' then 0.12 else 0.11 end; v_origen := 'defecto'; end if;
  v_pct := round(v_pct, 4);
  v_base := greatest(v_pvp - p_bnc - case when v_rec_ali > 0 then v_rec else 0 end, 0);
  -- (351) comisión ORDINARIA de una fila NUEVA: siempre regla "actual" (USD al centavo, el resto al peso).
  v_ord := p97_priv.redondear_ordinaria(v_base * v_pct, c.moneda);
  return jsonb_build_object('tenant', c.tenant, 'rev', c.economico_rev, 'tipo', v_tipo, 'moneda', c.moneda, 'pvp', v_pvp, 'bnc', p_bnc,
    'recobro', v_rec, 'recobro_aliado', v_rec_ali, 'base', v_base, 'pct', v_pct, 'origen', v_origen, 'ordinaria', v_ord, 'total', v_ord + v_rec_ali);
end $$;

create or replace function p97_priv.insertar_version(p_cot bigint, p_aliado bigint, p_bnc numeric, p_origen_fijo text, p_pct_fijo numeric, p_usuario uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare k jsonb; v_ver integer; v_pct numeric; v_origen text; v_base numeric; v_ord numeric;
begin
  k := p97_priv.importes(p_cot, p_aliado, p_bnc);
  v_pct := coalesce(p_pct_fijo, (k->>'pct')::numeric);
  v_origen := coalesce(p_origen_fijo, k->>'origen');
  v_base := (k->>'base')::numeric;
  -- (351) misma regla "actual" que p97_priv.importes — esta versión es SIEMPRE un cálculo nuevo (aunque la
  -- cotización ya existiera, los importes con los que se liquida son los vigentes AHORA).
  v_ord := p97_priv.redondear_ordinaria(v_base * v_pct, k->>'moneda');
  select coalesce(max(version), 0) + 1 into v_ver from public.comision_plan where cotizacion_id = p_cot;
  -- (351) `redondeo_regla` EXPLÍCITO 'actual' — nunca se confía en el default de la columna (que es
  -- "historica", pensado para las filas de antes de esta migración, no para un cálculo nuevo como este).
  insert into public.comision_plan (cotizacion_id, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda, redondeo_regla, pvp_total, bnc,
    recobro_total, recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado, creado_por_id)
  values (p_cot, v_ver, k->>'tenant', (k->>'rev')::int, p_aliado, k->>'tipo', k->>'moneda', 'actual', (k->>'pvp')::numeric, p_bnc,
    (k->>'recobro')::numeric, (k->>'recobro_aliado')::numeric, v_base, v_pct, v_origen, v_ord, v_ord + (k->>'recobro_aliado')::numeric, p_usuario);
  return v_ver;
end $$;

revoke all on function p97_priv.importes(bigint, bigint, numeric), p97_priv.insertar_version(bigint, bigint, numeric, text, numeric, uuid)
  from public, anon, authenticated, service_role;

comment on function p97_priv.importes(bigint, bigint, numeric) is
  'Migración 351: comisión ordinaria redondeada por moneda (USD al centavo, el resto al peso), siempre regla "actual" (cálculo nuevo). Antes: 286.';
comment on function p97_priv.insertar_version(bigint, bigint, numeric, text, numeric, uuid) is
  'Migración 351: comisión ordinaria redondeada por moneda, siempre regla "actual" (cálculo nuevo). Antes: 286.';

-- ═══ 4. CRÍTICO — p97_priv.aplicar (286): la COPIA que liga el plan de la cotización al contrato debe llevar
--        `redondeo_regla` consigo. Sin esto, la copia (un INSERT nuevo) de un plan histórico (ej. USD sellado
--        al dólar entero) quedaría con el default "actual" y el CHECK la rechazaría — bloqueando la conversión
--        de una cotización YA SELLADA. Resto de la función BYTE A BYTE igual que la 286. ═══
create or replace function p97_priv.aplicar(p_cot bigint, p_numero text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare u public.comision_plan; a public.aliados; v public.ventas;
begin
  select * into u from public.comision_plan where cotizacion_id = p_cot order by version desc limit 1;
  if not found then return; end if;
  select * into v from public.ventas where numero_contrato = p_numero for update;
  select * into a from public.aliados where id = u.aliado_id;
  if v.moneda is distinct from u.moneda or abs(coalesce(v.precio_venta, 0) - u.pvp_total) > 0.5 then
    raise exception 'ACUERDO_97: el contrato % no coincide con el plan (moneda o total).', p_numero using errcode = 'P0001';
  end if;
  if v.estado is not distinct from 'pendiente' or p97_priv.ciclo_activo() then perform p97_priv.exigir_dependencias(); end if;
  update public.ventas set aliado_id = a.id, tipo_asesor = u.tipo_asesor, updated_at = now() where numero_contrato = p_numero;
  if not exists (select 1 from public.comision_plan where contrato_uid = v.contrato_uid) then
    insert into public.comision_plan (cotizacion_id, numero_contrato, contrato_uid, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda, redondeo_regla, pvp_total, bnc, recobro_total,
                                      recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado, creado_por_id)
    select cotizacion_id, p_numero, v.contrato_uid, version + 1, tenant, economico_rev, aliado_id, tipo_asesor, moneda, redondeo_regla, pvp_total, bnc, recobro_total,
           recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado, creado_por_id
      from public.comision_plan where id = u.id;
  end if;
  if v.estado in ('confirmado', 'activo') then
    perform p97_priv.materializar(p_numero, true);
  else
    delete from public.aliados_b2b b
     where b.numero_contrato = p_numero and b.plan_id is null
       and not exists (select 1 from public.comision_b2b_pagos g where g.aliado_b2b_id = b.id);
  end if;
end $$;
revoke all on function p97_priv.aplicar(bigint, text) from public, anon, authenticated, service_role;
grant execute on function p97_priv.aplicar(bigint, text) to service_role;

comment on function p97_priv.aplicar(bigint, text) is
  'Migración 351: la copia que liga el plan al contrato ahora lleva redondeo_regla consigo (antes: 286) — nunca pierde con qué regla se selló.';

-- ═══ 5. NETO manual #84/#50 — p50_priv.calcular: cubre una cotización USD con la misma regla por moneda ═══
-- Siempre regla "actual" (cálculo en vivo, nunca releer algo ya sellado con otra regla — #50 no tiene una
-- tabla con CHECK equivalente a comision_plan, así que no hace falta una columna de regla aquí).
create or replace function p50_priv.calcular(p_cot bigint, p_reconoce boolean, p_pct numeric, p_rec_ali numeric)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  c public.cotizaciones;
  v_precio bigint;
  v_t bigint := 0;
  v_r bigint;
  v_n bigint;
  v_rec_ali bigint;
  v_costos bigint;
  v_base bigint;
  v_ord bigint;
  v_part bigint;
  v_d bigint;
  v_neto bigint;
  v_suma_pesos bigint := 0;
  r record;
  i int;
  k int;
  n_rows int := 0;
  n_tick int := 0;
  v_ord_arr int[] := '{}';
  v_srv bigint[] := '{}';
  v_tip text[] := '{}';
  v_pvp bigint[] := '{}';
  v_pesos bigint[] := '{}';
  v_pos int[] := '{}';
  v_shares bigint[];
  v_desc bigint[];
  v_filas jsonb := '[]'::jsonb;
  v_excl boolean;
  v_nueva boolean;
begin
  select * into c from public.cotizaciones where id = p_cot;
  if not found then
    raise exception 'COMPARATIVA_DATOS: la cotización % no existe.', p_cot using errcode = 'P0001';
  end if;
  v_precio := round(coalesce(c.precio_venta, 0) * 100)::bigint;
  v_r := round(greatest(coalesce((c.payload->>'recobro')::numeric, 0), 0) * 100)::bigint;
  v_n := round(greatest(floor(coalesce((c.payload->>'ninos')::numeric, 0)), 0)
               * greatest(coalesce((c.payload->>'tarifaNino')::numeric, 0), 0) * 100)::bigint;
  v_rec_ali := least(round(greatest(coalesce(p_rec_ali, 0), 0) * 100)::bigint, v_r);
  v_nueva := p97_priv.es_posterior_al_corte(p_cot);
  v_excl := coalesce(p_reconoce, false) and (not v_nueva or v_rec_ali > 0);
  select coalesce(sum(round(coalesce(s.costo_neto, 0) * 100)), 0)::bigint into v_costos
    from public.cotizacion_servicios s where s.cotizacion_id = p_cot;

  for r in
    select (row_number() over (order by s.orden, s.id) - 1)::int as ord, s.id as sid, s.tipo_servicio as tip,
           round(s.valor * 100)::bigint as v
      from public.cotizacion_servicios s
     where s.cotizacion_id = p_cot and coalesce(s.valor, 0) > 0
     order by s.orden, s.id
  loop
    n_rows := n_rows + 1;
    v_ord_arr := v_ord_arr || r.ord;
    v_srv := v_srv || r.sid;
    v_tip := v_tip || r.tip;
    v_pvp := v_pvp || r.v;
    if r.tip = 'aereo' then
      v_t := v_t + r.v;
      n_tick := n_tick + 1;
    end if;
  end loop;

  for i in 1..n_rows loop
    if v_tip[i] <> 'aereo' then
      v_pesos := v_pesos || v_pvp[i];
      v_pos := v_pos || i;
    end if;
  end loop;
  if v_n > 0 then
    v_pesos := v_pesos || v_n;
    v_pos := v_pos || 0;
  end if;
  if not v_excl and v_r > 0 then
    v_pesos := v_pesos || v_r;
    v_pos := v_pos || (-1);
  end if;
  for i in 1..coalesce(array_length(v_pesos, 1), 0) loop
    v_suma_pesos := v_suma_pesos + v_pesos[i];
  end loop;

  v_base := greatest(v_precio - v_t - case when v_excl then v_r else 0 end, 0);
  if v_suma_pesos > 0 and coalesce(p_pct, 0) > 0 then
    -- (351) comisión ORDINARIA por moneda (USD al centavo, el resto al peso) — antes siempre al peso/dólar
    -- entero (`round(v_base / 100 * p_pct) * 100`). `v_base` está en CENTAVOS (bigint); se convierte a
    -- unidades de moneda, se redondea por la regla de `c.moneda` y se vuelve a centavos, siempre exacto.
    v_ord := round(p97_priv.redondear_ordinaria(v_base::numeric / 100 * p_pct, c.moneda) * 100)::bigint;
  else
    v_ord := 0;
  end if;
  v_part := case when coalesce(p_reconoce, false) then v_rec_ali else 0 end;
  v_d := v_ord + v_part;
  v_neto := v_precio - v_d;

  v_shares := p50_priv.repartir(v_ord, v_pesos);
  if n_rows > 0 then v_desc := array_fill(0::bigint, array[n_rows]); end if;
  for k in 1..coalesce(array_length(v_pesos, 1), 0) loop
    if v_pos[k] > 0 then v_desc[v_pos[k]] := v_shares[k]; end if;
  end loop;
  for i in 1..n_rows loop
    v_filas := v_filas || jsonb_build_object(
      'orden', v_ord_arr[i], 'servicio_id', v_srv[i], 'tipo', v_tip[i],
      'pvp', v_pvp[i], 'descuento', v_desc[i], 'neto', v_pvp[i] - v_desc[i]);
  end loop;

  return jsonb_build_object(
    'precio', v_precio, 'tiquetes', v_t, 'recobro', v_r, 'ninos', v_n, 'rec_ali', v_rec_ali,
    'base', v_base, 'ordinaria', v_ord, 'participacion', v_part, 'descuento', v_d, 'neto', v_neto,
    'costos', v_costos, 'solo_tiquetes', (n_rows > 0 and n_tick = n_rows), 'filas', v_filas);
end $$;

comment on function p50_priv.calcular(bigint, boolean, numeric, numeric) is
  'Migración 351: comisión ordinaria por moneda (USD al centavo, el resto al peso). Antes: 286.';

-- ═══ 6. Conversión a contrato — registrar_comision_b2b_reserva (205/286/305, reserva del tarifario/#14-A) ═══
-- Toda fila que crea es NUEVA: regla "actual" implícita (el default de la columna). Resto BYTE A BYTE igual
-- que la 305, salvo la fórmula de la comisión ordinaria.
create or replace function public.registrar_comision_b2b_reserva(p_numero text, p_aliado_id bigint)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol    text := public.mi_rol()::text;
  v        public.ventas;
  a        public.aliados;
  v_param  numeric;
  v_pct    numeric;
  v_bruto  numeric;
  v_base   numeric;
  v_id     bigint;
  v_origen text;
  v_ver    integer;
  v_rec    numeric;
  v_part   numeric;
  v_regla  text := 'actual';
  v_ord    numeric;
begin
  if v_rol is null or v_rol not in ('superadmin','gerencia','administracion','operaciones','venta','agencia','freelance') then
    raise exception 'No autorizado para registrar la comisión de la reserva.' using errcode = '42501';
  end if;
  select * into v from public.ventas where numero_contrato = p_numero for update;
  if not found then
    raise exception 'El contrato % no existe.', p_numero using errcode = 'P0001';
  end if;
  if not public.puede_ver_tenant_cotizacion(v.tenant) then
    raise exception 'No autorizado para el contrato %.', p_numero using errcode = '42501';
  end if;
  if v.financiero_estado is distinct from 'pendiente'
     or v.financiero_actualizado_en < now() - interval '5 minutes' then
    raise exception 'La comisión de reserva solo se registra mientras se crea el contrato %.', p_numero using errcode = 'P0001';
  end if;
  if v.tipo_asesor not in ('agencia','freelance') then
    raise exception 'El contrato % no es una venta B2B.', p_numero using errcode = 'P0001';
  end if;
  if v.aliado_id is distinct from p_aliado_id then
    raise exception 'El aliado no coincide con el de la venta %.', p_numero using errcode = 'P0001';
  end if;
  select * into a from public.aliados where id = p_aliado_id;
  if not found then
    raise exception 'El aliado % no existe.', p_aliado_id using errcode = 'P0001';
  end if;
  if a.tipo is not null and a.tipo <> v.tipo_asesor then
    raise exception 'El aliado es de tipo %, la venta es %.', a.tipo, v.tipo_asesor using errcode = 'P0001';
  end if;
  if v_rol in ('agencia','freelance')
     and (select u.aliado_id from public.usuarios u where u.id = auth.uid()) is distinct from p_aliado_id then
    raise exception 'Un aliado solo registra su propia comisión.' using errcode = '42501';
  end if;
  if exists (select 1 from public.aliados_b2b b where b.numero_contrato = p_numero)
     or exists (select 1 from public.comision_plan c where c.contrato_uid = v.contrato_uid) then
    raise exception 'El contrato % ya tiene comisión B2B.', p_numero using errcode = '23505';
  end if;

  select pt.valor into v_param from public.parametros_tributarios pt
   where pt.parametro = case when v.tipo_asesor = 'agencia' then 'COMISION_AGENCIA' else 'COMISION_FREELANCE' end;
  v_pct := coalesce(a.pct_comision, v_param, case when v.tipo_asesor = 'agencia' then 0.12 else 0.11 end);
  v_origen := case when a.pct_comision is not null then 'aliado' when v_param is not null then 'general' else 'defecto' end;
  v_rec  := greatest(coalesce(v.recobro_total, 0), 0);
  v_part := least(greatest(coalesce(v.recobro_aliado, 0), 0), v_rec);
  if coalesce(v.recobro_aliado, 0) > v_rec + 0.004 or coalesce(v.recobro_aliado, 0) < 0 or coalesce(v.recobro_total, 0) < 0 then
    raise exception 'El recobro de la venta % es inconsistente (participación %, recobro %).', p_numero, v.recobro_aliado, v.recobro_total using errcode = 'P0001';
  end if;
  if v_part > 0 and round(v_rec * round(v_part / v_rec, 20), 2) is distinct from round(v_part, 2) then
    raise exception 'La participación del aliado en el recobro (%) no se puede representar exactamente como porcentaje del recobro (%).', v_part, v_rec using errcode = 'P0001';
  end if;
  v_bruto := coalesce(v.precio_venta, 0) + case when v.modo_compra = 'neta' then coalesce(v.comision_b2b, 0) else 0 end;
  v_base  := greatest(0, v_bruto - coalesce(v.impuesto, 0) - case when v_part > 0 then v_rec else 0 end);
  -- (351, 3ª vuelta) — una reserva DIRECTA del tarifario (sin cotización de carrito detrás) siempre liquida
  -- FRESCO: "actual" (el default de v_regla). Pero esta misma RPC también la llama la conversión del carrito
  -- B2B asistido (#102, `convertirCotizacionCarrito`), que puede liquidar una cotización HISTÓRICA (payload
  -- `b2bAsistido.regla_ordinaria` ausente o 'historica', sellada antes de esta migración, al dólar entero).
  -- La regla se RESUELVE AQUÍ, en la base, a partir de la cotización persistida y su vínculo con el contrato
  -- (`ventas.cotizacion_origen_id`, 238, inmutable) — nunca se confía en un parámetro que el llamador pudiera
  -- pasar mal. Sin ese vínculo (reserva directa), se mantiene "actual".
  if v.cotizacion_origen_id is not null then
    -- Ausente = "historica" (mismo criterio que `leerPlanB2BDePayload`): el campo no existía antes de esta
    -- ronda, así que su AUSENCIA es justo la señal de una cotización sellada antes — nunca "actual" por
    -- defecto cuando SÍ hay un vínculo de carrito.
    select case when (c.payload -> 'b2bAsistido' ->> 'regla_ordinaria') = 'actual' then 'actual' else 'historica' end
      into v_regla
      from public.cotizaciones c where c.id = v.cotizacion_origen_id;
    v_regla := coalesce(v_regla, 'actual'); -- el vínculo no resolvió ninguna fila: vuelve al default seguro.
  end if;
  -- (9ª vuelta — punto pendiente) comisión ORDINARIA ya validada contra la regla correspondiente — se calcula
  -- UNA sola vez y se reutiliza, para que lo que se GUARDA sea EXACTAMENTE lo mismo que se VALIDÓ (nunca una
  -- segunda expresión que pudiera, en teoría, dar un número distinto).
  v_ord := p97_priv.redondear_ordinaria(v_base * v_pct, coalesce(v.moneda, 'COP'), v_regla);
  -- La tolerancia de sanidad es al CENTAVO en USD con la regla "actual" (antes aceptaba hasta 1 dólar entero
  -- de diferencia — demasiado flojo para una liquidación que se exige exacta al centavo); en cualquier otra
  -- moneda, o con la regla "historica" resuelta arriba, sigue al peso/unidad entera, igual que siempre
  -- (compatibilidad con lo histórico).
  if v.modo_compra in ('neta','comisionable')
     and abs(v_ord + case when v.modo_compra = 'neta' then v_part else 0 end - coalesce(v.comision_b2b, -1000000)) > p97_priv.tolerancia_ordinaria(coalesce(v.moneda, 'COP'), v_regla) then
    raise exception 'La comisión de la venta % (%) no coincide con la calculada (%).',
      p_numero, v.comision_b2b, v_ord + case when v.modo_compra = 'neta' then v_part else 0 end using errcode = 'P0001';
  end if;

  if v.modo_compra = 'neta' or (not p97_priv.ciclo_activo() and v.estado is distinct from 'pendiente') then
    -- (9ª vuelta) `comision_valor` EXPLÍCITO con `v_ord`, SOLO EN USD — antes quedaba NULL y
    -- `comision_b2b_total()`/`comisionResolver` caían al estimado `base_comision * pct_comision` SIN
    -- redondear ni distinguir moneda/regla (un contrato manual PVP B2B USD ACTIVO con el ciclo #97 apagado
    -- cae en ESTA rama, no en la de `comision_plan` de abajo — por eso nunca quedaba guardada su ordinaria
    -- real). Con `v_ord` aquí, la fila persiste la MISMA comisión que la RPC acaba de validar arriba, en
    -- las dos modalidades: NETA (donde ya se validaba, solo que no se guardaba el detalle) y
    -- PVP/"comisionable" (donde el fallback sin redondear podía desviarse del centavo real).
    -- 10ª vuelta — punto pendiente: en COP (o sin moneda) `v_ord` está redondeado AL PESO entero (la regla de
    -- siempre), pero `comision_b2b_total()` nunca redondeaba su estimado — guardar `v_ord` ahí habría
    -- CAMBIADO el total a pagar de un contrato COP ya existente (el peso entero sustituye al fraccionario
    -- de siempre). Fuera de USD se guarda NULL, EXACTAMENTE el comportamiento anterior a esta ronda — el
    -- fallback de `comision_b2b_total()` sigue siendo la única fuente para COP, sin ningún cambio.
    insert into public.aliados_b2b (
      numero_contrato, tenant, aliado, nit, tipo_aliado, aliado_id,
      precio_venta, base_comision, base_explicita, pct_comision, comision_valor,
      recobro_total, pct_recobro_aliado, aplica_retencion, pct_retencion,
      estado, descontada_en_precio
    ) values (
      v.numero_contrato, v.tenant, a.nombre, a.nit, v.tipo_asesor, a.id,
      v_bruto, v_base, true, v_pct, case when v.moneda = 'USD' then v_ord else null end,
      v_rec, case when v_rec > 0 then round(v_part / v_rec, 20) else 0 end, coalesce(a.aplica_retencion, false), coalesce(a.pct_retencion, 0),
      case when v.modo_compra = 'neta' then 'pagada' else 'pendiente' end,
      v.modo_compra = 'neta'
    ) returning id into v_id;
    return v_id;
  end if;

  perform p97_priv.exigir_dependencias();
  select coalesce(max(c.version), 0) + 1 into v_ver from public.comision_plan c where c.cotizacion_id is null and c.contrato_uid = v.contrato_uid;
  -- (351, 4ª vuelta — punto pendiente) `redondeo_regla` usa `v_regla` (resuelto arriba desde la cotización de
  -- carrito, si hay vínculo) — NUNCA 'actual' a secas. Una venta PVP/"comisionable" (comisión pendiente, no
  -- descontada) de un carrito B2B asistido HISTÓRICO llega aquí con `estado='pendiente'` (cae en ESTA rama, no
  -- en la de arriba) — antes de este arreglo, la comisión del PLAN se CALCULABA y GUARDABA siempre con
  -- "actual" sin importar la cotización, así que un carrito USD histórico (ej. comisión 30,00 al dólar
  -- entero) quedaba sellado con 30,50 — mal, en silencio, sin ningún rechazo que lo delatara. Ahora calcula Y
  -- guarda con la MISMA regla que ya validó la comisión del llamador más arriba.
  insert into public.comision_plan (cotizacion_id, numero_contrato, contrato_uid, version, tenant, economico_rev, aliado_id, tipo_asesor, moneda, redondeo_regla, pvp_total, bnc, recobro_total,
                                    recobro_aliado, base_comision, pct_comision, pct_origen, comision_ordinaria, total_aliado, creado_por_id)
  values (null, p_numero, v.contrato_uid, v_ver, v.tenant, 0, a.id, v.tipo_asesor, coalesce(v.moneda, 'COP'), v_regla, v_bruto, coalesce(v.impuesto, 0), v_rec, v_part,
          v_base, round(v_pct, 4), v_origen,
          p97_priv.redondear_ordinaria(v_base * round(v_pct, 4), coalesce(v.moneda, 'COP'), v_regla),
          p97_priv.redondear_ordinaria(v_base * round(v_pct, 4), coalesce(v.moneda, 'COP'), v_regla) + v_part, auth.uid())
  returning id into v_id;
  if v.estado in ('confirmado', 'activo') then perform p97_priv.materializar(p_numero, false); end if;
  return v_id;
end;
$$;
revoke all on function public.registrar_comision_b2b_reserva(text, bigint) from public, anon;
grant execute on function public.registrar_comision_b2b_reserva(text, bigint) to authenticated, service_role;

comment on function public.registrar_comision_b2b_reserva(text, bigint) is
  'Migración 351: comisión ordinaria redondeada por moneda (USD al centavo, el resto al peso), regla "actual" (fila nueva). Antes: 305 (#14-A, recobro del carrito).';

-- ═══ 7. Conversión a contrato — aplicar_neto_contrato_manual (206, contrato manual B2B en NETO) ═══
create or replace function public.aplicar_neto_contrato_manual(
  p_numero            text,
  p_aliado_id         bigint,
  p_comision_esperada numeric
)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rol    text := public.mi_rol()::text;
  v        public.ventas;
  a        public.aliados;
  v_param  numeric;
  v_pct    numeric;
  v_bruto  numeric;
  v_base   numeric;
  v_com    numeric;
  v_id     bigint;
begin
  if v_rol is null or v_rol not in ('superadmin','gerencia','administracion','operaciones','venta') then
    raise exception 'No autorizado para registrar un contrato NETO.' using errcode = '42501';
  end if;

  select * into v from public.ventas where numero_contrato = p_numero for update;
  if not found then
    raise exception 'El contrato % no existe.', p_numero using errcode = 'P0001';
  end if;
  if not public.puede_ver_tenant(v.tenant) then
    raise exception 'No autorizado para el contrato %.', p_numero using errcode = '42501';
  end if;
  if v_rol = 'venta' and not public.soy_asesor_del_contrato(p_numero) then
    raise exception 'Solo puedes registrar en NETO tus propios contratos.' using errcode = '42501';
  end if;

  if v.created_at is null or v.created_at < now() - interval '5 minutes' then
    raise exception 'La modalidad NETO solo se registra al crear el contrato %.', p_numero using errcode = 'P0001';
  end if;
  if v.tipo_asesor is null or v.tipo_asesor not in ('agencia','freelance') then
    raise exception 'El contrato % no es una venta B2B.', p_numero using errcode = 'P0001';
  end if;
  if p_aliado_id is null or v.aliado_id is distinct from p_aliado_id then
    raise exception 'El aliado no coincide con el de la venta %.', p_numero using errcode = 'P0001';
  end if;
  if v.modo_compra is not null or v.comision_estado is not null or v.comision_b2b is not null then
    raise exception 'El contrato % ya tiene modalidad de compra.', p_numero using errcode = 'P0001';
  end if;
  if exists (select 1 from public.aliados_b2b b where b.numero_contrato = p_numero) then
    raise exception 'El contrato % ya tiene comisión B2B.', p_numero using errcode = '23505';
  end if;
  if exists (select 1 from public.abonos ab where ab.numero_contrato = p_numero) then
    raise exception 'El contrato % ya tiene abonos.', p_numero using errcode = 'P0001';
  end if;

  select * into a from public.aliados where id = p_aliado_id;
  if not found then
    raise exception 'El aliado % no existe.', p_aliado_id using errcode = 'P0001';
  end if;
  if a.tipo is not null and a.tipo <> v.tipo_asesor then
    raise exception 'El aliado es de tipo %, la venta es %.', a.tipo, v.tipo_asesor using errcode = 'P0001';
  end if;

  select pt.valor into v_param from public.parametros_tributarios pt
   where pt.parametro = case when v.tipo_asesor = 'agencia' then 'COMISION_AGENCIA' else 'COMISION_FREELANCE' end;
  v_pct   := coalesce(a.pct_comision, v_param, case when v.tipo_asesor = 'agencia' then 0.12 else 0.11 end);
  v_bruto := coalesce(v.precio_venta, 0);
  v_base  := greatest(0, v_bruto - coalesce(v.impuesto, 0));
  -- (351) comisión ORDINARIA de un contrato NUEVO: siempre regla "actual".
  v_com   := p97_priv.redondear_ordinaria(v_base * v_pct, coalesce(v.moneda, 'COP'));
  if v_bruto <= 0 then
    raise exception 'El contrato % no tiene precio de venta.', p_numero using errcode = 'P0001';
  end if;
  -- (351, 2ª vuelta) tolerancia al CENTAVO en USD (antes 1 dólar entero); al peso en cualquier otra moneda,
  -- igual que siempre.
  if p_comision_esperada is null or abs(v_com - p_comision_esperada) > p97_priv.tolerancia_ordinaria(coalesce(v.moneda, 'COP')) then
    raise exception 'La comisión del contrato % (%) no coincide con la calculada (%).',
      p_numero, p_comision_esperada, v_com using errcode = 'P0001';
  end if;

  update public.ventas
     set precio_venta    = v_bruto - v_com,
         modo_compra     = 'neta',
         comision_b2b    = v_com,
         comision_estado = 'descontada',
         updated_at      = now()
   where numero_contrato = p_numero;

  insert into public.aliados_b2b (
    numero_contrato, tenant, aliado, nit, tipo_aliado, aliado_id,
    precio_venta, base_comision, base_explicita, pct_comision,
    recobro_total, pct_recobro_aliado, aplica_retencion, pct_retencion,
    estado, descontada_en_precio
  ) values (
    v.numero_contrato, v.tenant, a.nombre, a.nit, v.tipo_asesor, a.id,
    v_bruto, v_base, true, v_pct,
    0, 0, coalesce(a.aplica_retencion, false), coalesce(a.pct_retencion, 0),
    'pagada', true
  ) returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.aplicar_neto_contrato_manual(text, bigint, numeric) from public, anon;
grant execute on function public.aplicar_neto_contrato_manual(text, bigint, numeric) to authenticated;

comment on function public.aplicar_neto_contrato_manual(text, bigint, numeric) is
  'Migración 351: comisión ordinaria redondeada por moneda (USD al centavo, el resto al peso), regla "actual" (contrato nuevo). Antes: 206.';

notify pgrst, 'reload schema';
commit;
