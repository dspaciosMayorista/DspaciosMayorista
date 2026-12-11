-- ─────────────────────────────────────────────────────────────────────
-- 354 · SOPORTES DE PAGO: ELIMINAR UN RECHAZADO (el aliado) + ACEPTAR VINCULANDO A UN ABONO (el interno)
--
-- DEPENDE de la 345 (soportes_pago_rechazo.sql): construye ENCIMA de `soporte_rechazar` / `soporte_corregir` /
-- `soporte_rechazo_aviso`, que esta migración NO reemplaza por una reimplementación propia. Si la 345 (o su eventual
-- renumeración al integrar el PR #452 a `main`) no está aplicada con la forma EXACTA esperada, esta migración ABORTA
-- (guardia por `md5`, mismo patrón que la propia 345 usa contra 281/339). Orden: 345 → preflight_354 → 354 → postcheck_354 → código.
--
-- Los md5 de abajo se calcularon corriendo la cadena REAL de migraciones (1→349, PGlite embebido, sin Docker) y
-- leyendo el `prosrc` real de cada función objetivo ANTES de reemplazarla — no solo el hash: se comparó línea por
-- línea contra el cuerpo que esta migración asume (ver `preflight_354_...sql`, que reproduce el mismo cálculo). Los
-- 6 de `soporte_*`/`soporte_rechazo_aviso_*` coinciden exactamente con el `CREATE OR REPLACE` que sigue (cada uno
-- agrega SOLO el guard nuevo descrito abajo, sin tocar el resto del cuerpo); el 7º (`f281_soportes_no_borrar`) se
-- agregó en esta ronda para el endurecimiento del DELETE (punto E).
--
-- QUÉ AGREGA
--   A) `soporte_rechazo_aviso` pasa a tener identificador propio (`id bigserial`, antes la PK era `soporte_id`, que no
--      puede quedar en NULL) + columnas DESNORMALIZADAS (`tenant`, `numero_contrato_al_rechazar`, `nombre_original`,
--      `motivo`, `subido_por`): el aviso (y su reintento de correo) sigue disponible aunque el soporte que lo originó
--      se borre después. `soporte_id` ahora admite NULL (`on delete set null`) en vez de ser la clave primaria.
--      Las filas que YA EXISTÍAN (insertadas por la 345, solo con `soporte_id`) se completan por un backfill que NUNCA
--      deduce `contrato_uid`/`aliado_id`/`b2b_usuario_id` de quien hoy sea dueño del DTM (ver el bloque UPDATE más abajo
--      y su comentario): si el contrato original ya no existe y el DTM se reutilizó ANTES de que esta migración corriera,
--      la identidad queda NULL para siempre — conservada (el motivo no es secreto) pero nunca mostrada ni reenviada
--      (`contrato_uid is not null` en `f354_destinatarios_rechazo` y en `avisosRechazoPortal`). Probado sembrando el caso
--      ANTES de aplicar la 354: `supabase/scripts/pglite_354_historico_reuso.mjs`.
--   B) `contrato_soportes_pago` gana:
--        - `abono_id/aceptado_en/aceptado_por`: un soporte ACEPTADO (vinculado a un abono real del MISMO contrato) queda
--          bloqueado para retirar, reemplazar, rechazar o eliminar — las CUATRO rutas, no solo tres.
--        - `eliminacion_iniciada_en/eliminacion_por`: reserva de un borrado real a pedido del aliado, ANTES de tocar
--          Storage (ver RPCs `soporte_eliminar_*` abajo) — y BLOQUEA una corrección concurrente mientras está reservado.
--   C) RPCs nuevas:
--        - `soporte_eliminar_reclamar` / `soporte_eliminar_cerrar`: el borrado real (archivo + fila) de un soporte
--          RECHAZADO y NO corregido, en dos pasos (reservar en base → borrar Storage → confirmar en base), igual que
--          el correo ya se reintenta en dos pasos — Storage no comparte transacción con Postgres.
--        - `registrar_abono_con_soporte`: envoltorio de `registrar_abono_moneda` (313) que, en la MISMA transacción,
--          vincula el soporte elegido como evidencia del abono que se está registrando. NO toca `registrar_abono`
--          (248/288) ni `registrar_abono_moneda` (313): es aditivo, mismo patrón que esa migración usó para envolver
--          `registrar_abono`.
--   D) Guarda simétrica de carrera: `soporte_rechazar` ahora también rechaza si el soporte ya está ACEPTADO (abono_id).
--      `soporte_corregir` ahora también rechaza si el soporte ya tiene una eliminación reservada (eliminacion_iniciada_en).
--   E) Endurecimiento a nivel de TRIGGER (no solo de RPC): `f281_soportes_no_borrar()` (281) pasaba el DELETE siempre
--      a `raise exception`. Ahora, solo cuando TG_OP = 'DELETE' y la fila OLD está en el estado puntual autorizado
--      (`motivo_retiro = 'rechazo'`, `eliminacion_iniciada_en is not null`, `abono_id is null`, `archivado_en is null`),
--      permite el borrado — así un DELETE crudo fuera de `soporte_eliminar_cerrar` (ej. SQL directo de un superadmin)
--      queda sujeto a la MISMA regla, no solo la Server Action. TRUNCATE sigue bloqueado sin excepción (la rama
--      `TG_OP = 'DELETE'` nunca se alcanza para un TRUNCATE a nivel de statement, que no tiene fila OLD).
--   F) `f281_soportes_update()` (281/345) habilita las DOS transiciones de UPDATE nuevas que B/C necesitan — sin esto,
--      su catch-all final bloqueaba tanto aceptar (abono_id, `new.vigente` no cambia) como reservar la eliminación
--      (eliminacion_iniciada_en, `old.vigente` ya es false) — confirmado con una corrida real en PGlite.
--
-- QUÉ NO CAMBIA: `soporte_registrar`, el bucket privado, la serialización (venta `for update` primero vía
-- `f281_bloquear_contrato_del_soporte`), la guarda de identidad del contrato (#75), la inmutabilidad de la evidencia
-- VIGENTE (un soporte solo se borra en el estado puntual `rechazo + no corregido + no aceptado`), ni `soporte_corregir`
-- como camino alterno del aliado (coexiste con "Eliminar soporte": el aliado elige cuál usar).
--
-- Rollback: supabase/scripts/rollback_354_soportes_eliminar_aceptar.sql (se niega si hay soportes con `abono_id` o con
-- `eliminacion_iniciada_en` sin cerrar; no borra evidencia).
-- ─────────────────────────────────────────────────────────────────────

do $$
declare v_rechazar text; v_corregir text; v_retirar text; v_reemplazar text; v_reclamar text; v_cerrar text; v_no_borrar text; v_update text; v_aviso_pk text;
begin
  if to_regclass('public.contrato_soportes_pago') is null or to_regclass('public.soporte_rechazo_aviso') is null
     or to_regprocedure('public.soporte_rechazar(bigint,uuid,text)') is null
     or to_regprocedure('public.soporte_corregir(bigint,uuid,text,text,text,bigint,text)') is null then
    raise exception '354: falta la migración 345 (soporte_rechazar/soporte_corregir/soporte_rechazo_aviso). Aplícala primero.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contrato_soportes_pago' and column_name = 'corrige_id') then
    raise exception '354: falta contrato_soportes_pago.corrige_id (migración 345).';
  end if;

  select md5(replace(p.prosrc, chr(13), '')) into v_rechazar from pg_proc p where p.oid = to_regprocedure('public.soporte_rechazar(bigint,uuid,text)');
  select md5(replace(p.prosrc, chr(13), '')) into v_corregir from pg_proc p where p.oid = to_regprocedure('public.soporte_corregir(bigint,uuid,text,text,text,bigint,text)');
  select md5(replace(p.prosrc, chr(13), '')) into v_retirar from pg_proc p where p.oid = to_regprocedure('public.soporte_retirar(bigint,uuid,text)');
  select md5(replace(p.prosrc, chr(13), '')) into v_reemplazar from pg_proc p where p.oid = to_regprocedure('public.soporte_reemplazar(bigint,uuid,text,text,text,bigint,text)');
  select md5(replace(p.prosrc, chr(13), '')) into v_reclamar from pg_proc p where p.oid = to_regprocedure('public.soporte_rechazo_aviso_reclamar(bigint)');
  select md5(replace(p.prosrc, chr(13), '')) into v_cerrar from pg_proc p where p.oid = to_regprocedure('public.soporte_rechazo_aviso_cerrar(bigint,text,integer,text)');
  select md5(replace(p.prosrc, chr(13), '')) into v_no_borrar from pg_proc p where p.oid = to_regprocedure('public.f281_soportes_no_borrar()');
  select md5(replace(p.prosrc, chr(13), '')) into v_update from pg_proc p where p.oid = to_regprocedure('public.f281_soportes_update()');

  -- md5 calculados en vivo (PGlite, cadena real 1→349, 2026-12-10) sobre el prosrc EXACTO de cada función. Cada
  -- `if` acepta DOS valores — el de ANTES de la 354 (345/281) y el de DESPUÉS (la propia 354) — exactamente el
  -- mismo patrón que la 345 ya usa contra 281/339, para que re-aplicar esta migración sea idempotente (el segundo
  -- apply encuentra las funciones ya con el cuerpo de la 354, no el de la 345/281, y no debe abortar por eso).
  -- Cuerpo leído y comparado línea por línea, no solo el hash — ver preflight_354 para reproducir el cálculo.
  if v_rechazar not in ('5d19f96aa882f3014df3122396570c99', '277c76e9558c2c4964fb46a2af8b1d85') then
    raise exception '354: soporte_rechazar no coincide con el valor verificado por preflight_354 (md5 actual %). Corre preflight_354 y revisa la diferencia antes de continuar.', v_rechazar;
  end if;
  if v_corregir not in ('bf608cc85a2202428d9f66d168ff766d', '57840e47b4c86daa7c98a28e6012ac63') then
    raise exception '354: soporte_corregir no coincide con el valor verificado por preflight_354 (md5 actual %).', v_corregir;
  end if;
  if v_retirar not in ('6c2ae7e0a675c5edd275537977f247f6', '1eb7d11f736dbc7117cc1c857a093a7b') then
    raise exception '354: soporte_retirar no coincide con el valor verificado por preflight_354 (md5 actual %).', v_retirar;
  end if;
  if v_reemplazar not in ('9bbca598c56ea9affd60ef17dcb16b6d', '68f1a7b6e8062523e149720f546d93b2') then
    raise exception '354: soporte_reemplazar no coincide con el valor verificado por preflight_354 (md5 actual %).', v_reemplazar;
  end if;
  if v_reclamar not in ('28c3a8b1f42945acd4f6f5e1dc5f45d5', 'c189227ee1168cc66a826d5da0450533') then
    raise exception '354: soporte_rechazo_aviso_reclamar no coincide con el valor verificado por preflight_354 (md5 actual %).', v_reclamar;
  end if;
  if v_cerrar not in ('119dd8562bdb742e8e2a57fec71f5de0', 'a9fc33a7e348c815fbba33886dd3c8c4') then
    raise exception '354: soporte_rechazo_aviso_cerrar no coincide con el valor verificado por preflight_354 (md5 actual %).', v_cerrar;
  end if;
  if v_no_borrar not in ('e08bd1a127637dec0653e384f1dca399', '75a019bf911aac14ccae732f74cd27e3') then
    raise exception '354: f281_soportes_no_borrar no coincide con el valor verificado por preflight_354 (md5 actual %).', v_no_borrar;
  end if;
  if v_update not in ('89b9ca09d12272dd4040d2cb3c037961', 'd8d9cee40385510ad0e6280fee896f46') then
    raise exception '354: f281_soportes_update no coincide con el valor verificado por preflight_354 (md5 actual %).', v_update;
  end if;

  if to_regprocedure('public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)') is null then
    raise exception '354: falta registrar_abono_moneda (migración 313). Aplícala primero.';
  end if;
  select case when c.relkind = 'r' then (select a.attname from pg_attribute a join pg_index i on i.indrelid = a.attrelid and a.attnum = i.indkey[0] where i.indrelid = c.oid and i.indisprimary) end
    into v_aviso_pk from pg_class c where c.oid = 'public.soporte_rechazo_aviso'::regclass;
  if v_aviso_pk = 'id' then
    raise notice '354: soporte_rechazo_aviso ya tiene id como PK (re-aplicación idempotente).';
  end if;
end $$;

-- ── A) soporte_rechazo_aviso: identificador propio + columnas desnormalizadas ──────────────
-- ⚠️ `numero_contrato_al_rechazar` es DELIBERADAMENTE el nombre de la columna (NUNCA `numero_contrato`/`contrato_numero`,
-- los dos nombres exactos que buscan `dtm_reuso_bloqueos` (287) y `contrato_instalar_guardas()` (284) en TODA tabla de
-- `public`): es solo una etiqueta histórica para mostrar, no la identidad viva del contrato. Si se llamara `numero_contrato`,
-- esta tabla bloquearía para SIEMPRE la reutilización de ese DTM (287 encuentra una fila que lo referencia y nunca la ve
-- vacía, porque un aviso rechazado nunca se borra) — un efecto secundario que nadie pidió y que rompería el propósito
-- completo del reuso. La identidad REAL y estable de este aviso es `contrato_uid` (inmutable, 284) + la identidad
-- original del aliado (`subido_por`/`aliado_id`/`b2b_usuario_id`, snapshot de `ventas` en el momento del rechazo) — eso
-- es lo que usan `f354_destinatarios_rechazo` y la lectura del portal, nunca un re-join por el número reutilizable.
alter table public.soporte_rechazo_aviso add column if not exists id bigserial;
alter table public.soporte_rechazo_aviso add column if not exists tenant text;
alter table public.soporte_rechazo_aviso add column if not exists numero_contrato_al_rechazar text;
alter table public.soporte_rechazo_aviso add column if not exists contrato_uid uuid;
alter table public.soporte_rechazo_aviso add column if not exists aliado_id bigint;
alter table public.soporte_rechazo_aviso add column if not exists b2b_usuario_id uuid;
alter table public.soporte_rechazo_aviso add column if not exists nombre_original text;
alter table public.soporte_rechazo_aviso add column if not exists motivo text;
-- Desnormalizado también `subido_por`: sin él, resolver a quién avisar en un reintento (f354_destinatarios_rechazo)
-- dependería de la fila de `contrato_soportes_pago`, que es justo la que puede haberse borrado (#86/#354).
alter table public.soporte_rechazo_aviso add column if not exists subido_por uuid;

-- Backfill de las filas que ya existan (si la 345 lleva tiempo aplicada). Dos pasos con riesgo MUY distinto:
--   1) tenant/numero_contrato_al_rechazar/nombre_original/motivo/subido_por salen de `contrato_soportes_pago` por
--      `s.id = a.soporte_id` — una FK inmutable a la fila exacta que originó el aviso, nunca ambigua sin importar
--      cuánto tiempo haya pasado ni qué le haya pasado después al número de contrato.
--   2) contrato_uid/aliado_id/b2b_usuario_id NO pueden salir de un join ingenuo por `numero_contrato_al_rechazar`
--      contra el estado ACTUAL de `ventas`: esta migración puede aplicarse años después de creado el aviso, y de
--      por medio el contrato original puede haberse eliminado y su DTM reutilizado por una venta y un aliado
--      TOTALMENTE distintos (#75/287) — un join así le pegaría la identidad del aliado NUEVO a un aviso del aliado
--      VIEJO. Por eso el candidato se elige con el mismo criterio de "coherencia estructural" que ya usa
--      `f281_soportes_update` para distinguir una renumeración real de un reuso (`created_at` como prueba temporal):
--      solo una venta cuyo `created_at` sea ANTERIOR O IGUAL al `creado_en` del aviso pudo ser la venta que existía
--      cuando se rechazó (`distinct`/`order by ... desc limit 1` por si hubo más de un reuso antes de ese momento).
--      Sin una venta así (contrato borrado y nunca reutilizado, o reutilizado pero SIEMPRE después del aviso), la
--      identidad queda `NULL` — PARA SIEMPRE, no se reintenta en una migración futura: no se adivina. Ver más abajo
--      (`f354_destinatarios_rechazo`/la lectura del portal) el gate `contrato_uid is not null` que hace que un aviso
--      sin identidad verificable se conserve (nunca se borra: el motivo no es secreto) pero no se muestre ni se
--      reenvíe a nadie.
update public.soporte_rechazo_aviso a
   set tenant = s.tenant, numero_contrato_al_rechazar = s.numero_contrato, nombre_original = s.nombre_original, motivo = coalesce(s.nota_retiro, ''), subido_por = s.subido_por
  from public.contrato_soportes_pago s
 where s.id = a.soporte_id and a.numero_contrato_al_rechazar is null;
update public.soporte_rechazo_aviso a
   set (contrato_uid, aliado_id, b2b_usuario_id) = (
    select v.contrato_uid, v.aliado_id, v.b2b_usuario_id
      from public.ventas v
     where v.numero_contrato = a.numero_contrato_al_rechazar and v.created_at <= a.creado_en
     order by v.created_at desc
     limit 1
  )
 where a.contrato_uid is null and a.numero_contrato_al_rechazar is not null
   and exists (
     select 1 from public.ventas v
      where v.numero_contrato = a.numero_contrato_al_rechazar and v.created_at <= a.creado_en
   );

alter table public.soporte_rechazo_aviso alter column tenant set not null;
alter table public.soporte_rechazo_aviso alter column numero_contrato_al_rechazar set not null;
alter table public.soporte_rechazo_aviso alter column nombre_original set not null;
alter table public.soporte_rechazo_aviso alter column motivo set not null;
alter table public.soporte_rechazo_aviso alter column subido_por set not null;
-- `contrato_uid` se deja NULLABLE a propósito (NO `not null`, a diferencia de una primera versión de esta migración):
-- un aviso HISTÓRICO cuyo contrato ya no existe y cuyo DTM no se puede demostrar que perteneciera a ese contrato en
-- el momento del rechazo queda con `contrato_uid = NULL` — conservado (nunca se borra) pero invisible/no reenviable
-- (ver el gate en `f354_destinatarios_rechazo` y en la lectura del portal). Un aviso NUEVO (desde que la 354 corre en
-- adelante) SIEMPRE trae `contrato_uid` real, porque `soporte_rechazar` lo snapshotea de la venta recién bloqueada.
comment on column public.soporte_rechazo_aviso.numero_contrato_al_rechazar is '354: SOLO una etiqueta histórica (el DTM tal como se veía al momento del rechazo). Nunca se usa para resolver destinatarios ni propiedad — ver nota arriba sobre por qué este nombre no es "numero_contrato".';
comment on column public.soporte_rechazo_aviso.contrato_uid is '354: identidad ESTABLE del contrato (284) al momento del rechazo — distingue este aviso de un contrato NUEVO que reutilice el mismo DTM más adelante (#75/287). NULLABLE: un aviso histórico cuya identidad no se pudo demostrar en el backfill se conserva pero queda invisible/no reenviable (ver f354_destinatarios_rechazo).';

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'soporte_rechazo_aviso_pkey' and conrelid = 'public.soporte_rechazo_aviso'::regclass
             and (select a.attname from pg_attribute a where a.attrelid = conrelid and a.attnum = conkey[1]) = 'soporte_id') then
    alter table public.soporte_rechazo_aviso drop constraint soporte_rechazo_aviso_pkey;
    alter table public.soporte_rechazo_aviso add constraint soporte_rechazo_aviso_pkey primary key (id);
  end if;
end $$;
-- Un PRIMARY KEY deja la columna NOT NULL como efecto colateral; quitar la PK (arriba) NO revierte eso solo. Sin este
-- `drop not null` explícito, `on delete set null` del FK de abajo nunca podría cumplirse (violaría el NOT NULL que quedó huérfano).
alter table public.soporte_rechazo_aviso alter column soporte_id drop not null;

alter table public.soporte_rechazo_aviso drop constraint if exists soporte_rechazo_aviso_soporte_id_fkey;
alter table public.soporte_rechazo_aviso add constraint soporte_rechazo_aviso_soporte_id_fkey
  foreign key (soporte_id) references public.contrato_soportes_pago (id) on delete set null;
create unique index if not exists uq_soporte_rechazo_aviso_soporte on public.soporte_rechazo_aviso (soporte_id) where soporte_id is not null;

drop policy if exists "soporte_rechazo_aviso: lectura interna" on public.soporte_rechazo_aviso;
create policy "soporte_rechazo_aviso: lectura interna" on public.soporte_rechazo_aviso for select to authenticated
  using (public.mi_rol() = 'superadmin' or (public.mi_rol() in ('gerencia', 'administracion', 'operaciones') and tenant = public.mi_tenant()));
comment on column public.soporte_rechazo_aviso.id is '354: identificador DURADERO del aviso — sobrevive al borrado del soporte que lo originó (eliminar_reclamar/_cerrar). El reintento de correo opera por este id, no por soporte_id.';
comment on column public.soporte_rechazo_aviso.tenant is '354: desnormalizado del soporte al nacer, para que la lectura interna no dependa de un JOIN a una fila que puede borrarse.';

-- ── B) contrato_soportes_pago: aceptar/vincular a un abono + reserva de eliminación ────────
alter table public.contrato_soportes_pago add column if not exists abono_id bigint references public.abonos (id);
alter table public.contrato_soportes_pago add column if not exists aceptado_en timestamptz;
alter table public.contrato_soportes_pago add column if not exists aceptado_por uuid references public.usuarios (id);
alter table public.contrato_soportes_pago add column if not exists eliminacion_iniciada_en timestamptz;
alter table public.contrato_soportes_pago add column if not exists eliminacion_por uuid references public.usuarios (id);
create unique index if not exists uq_soportes_abono on public.contrato_soportes_pago (abono_id) where abono_id is not null;
alter table public.contrato_soportes_pago drop constraint if exists soportes_aceptado_coherente;
alter table public.contrato_soportes_pago add constraint soportes_aceptado_coherente
  check ((abono_id is null) = (aceptado_en is null) and (abono_id is null) = (aceptado_por is null));
alter table public.contrato_soportes_pago drop constraint if exists soportes_eliminacion_coherente;
alter table public.contrato_soportes_pago add constraint soportes_eliminacion_coherente
  check ((eliminacion_iniciada_en is null) = (eliminacion_por is null));
comment on column public.contrato_soportes_pago.abono_id is '354: abono (del MISMO contrato) para el que este soporte quedó aceptado como evidencia. Bloquea retirar/reemplazar/rechazar/eliminar.';
comment on column public.contrato_soportes_pago.eliminacion_iniciada_en is '354: reserva de borrado real (paso 1 de soporte_eliminar_*) ANTES de tocar Storage. Bloquea soporte_corregir mientras está reservado.';

-- ── E) Endurecer el DELETE a nivel de TRIGGER (defensa en profundidad, no solo la RPC) ────
-- f281_soportes_no_borrar (281) hoy lanza SIEMPRE, para DELETE y para TRUNCATE (dos triggers distintos,
-- trg_f281_soportes_delete y trg_f281_soportes_truncate, ya apuntan a esta misma función — no hace falta tocar
-- los triggers, solo el cuerpo). Ahora permite el ÚNICO caso autorizado: un DELETE (nunca un TRUNCATE, que no
-- tiene fila OLD y cae directo al raise) sobre una fila YA reservada por soporte_eliminar_reclamar, rechazada,
-- no aceptada y no archivada. `soporte_eliminar_cerrar` sigue haciendo su propio chequeo antes del DELETE (capa
-- de aplicación); este trigger es la capa de base de datos — cubre también un DELETE directo por SQL fuera de
-- esa RPC (ej. un superadmin con acceso a la consola de Supabase).
create or replace function public.f281_soportes_no_borrar() returns trigger language plpgsql set search_path = '' as $$
begin
  if TG_OP = 'DELETE' then
    if old.motivo_retiro = 'rechazo' and old.eliminacion_iniciada_en is not null and old.abono_id is null and old.archivado_en is null then
      return old;   -- 354: cierre autorizado de "Eliminar soporte" (ya reservado por soporte_eliminar_reclamar).
    end if;
  end if;
  raise exception 'SOPORTE_NO_SE_BORRA: los soportes se retiran, no se borran (evidencia).' using errcode = 'F4518';
end $$;
comment on function public.f281_soportes_no_borrar() is '281/354: bloquea DELETE/TRUNCATE salvo el cierre autorizado de una eliminación ya reservada (354). Mismos dos triggers de la 281, sin cambios de DDL de trigger.';

-- ── F) f281_soportes_update (281/345): habilitar las DOS transiciones nuevas de UPDATE que las RPCs de arriba
-- necesitan. Sin esto, el catch-all final ("el soporte solo pasa de vigente a retirado, una vez") bloquea TANTO
-- `soporte_eliminar_reclamar` (pone `eliminacion_iniciada_en` sobre una fila YA no-vigente, `old.vigente=false`,
-- así que `not old.vigente` ya dispara) COMO `registrar_abono_con_soporte` (pone `abono_id/aceptado_en/aceptado_por`
-- sobre una fila vigente que SIGUE vigente, `new.vigente=old.vigente=true`, así que `new.vigente` ya dispara) —
-- confirmado con una corrida real en PGlite (cadena 1→349 + 354): ambas RPCs fallaban con SOPORTE_INMUTABLE antes
-- de este bloque. Cada transición nueva exige que sea la ÚNICA cosa que cambia (null→valor, una sola vez).
create or replace function public.f281_soportes_update() returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.tenant, new.path, new.nombre_original, new.mime, new.size_bytes, new.sha256, new.subido_por, new.subido_en, new.reemplaza_id, new.corrige_id)
     is distinct from
     (old.tenant, old.path, old.nombre_original, old.mime, old.size_bytes, old.sha256, old.subido_por, old.subido_en, old.reemplaza_id, old.corrige_id) then
    raise exception 'SOPORTE_INMUTABLE: la evidencia del soporte % no se modifica.', old.id using errcode = 'F4517';
  end if;
  if old.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe; está conservado y congelado.', old.id using errcode = 'F4520';
  end if;
  if new.numero_contrato is distinct from old.numero_contrato then
    if coalesce(pg_catalog.current_setting('app.f281_traslado', true), '') <> old.numero_contrato || '>' || new.numero_contrato
       or new.archivado_en is not null
       or (new.vigente, new.retirado_en, new.retirado_por, new.motivo_retiro, new.nota_retiro) is distinct from (old.vigente, old.retirado_en, old.retirado_por, old.motivo_retiro, old.nota_retiro)
       or not exists (select 1 from public.ventas a join public.ventas b on b.tenant = a.tenant and b.created_at = a.created_at
                       where a.numero_contrato = old.numero_contrato and b.numero_contrato = new.numero_contrato and a.tenant = old.tenant) then
      raise exception 'SOPORTE_INMUTABLE: el número del contrato del soporte % solo cambia en la renumeración del contrato.', old.id using errcode = 'F4517';
    end if;
    return new;
  end if;
  if new.archivado_en is distinct from old.archivado_en then
    if (new.vigente, new.retirado_en, new.retirado_por, new.motivo_retiro, new.nota_retiro) is distinct from (old.vigente, old.retirado_en, old.retirado_por, old.motivo_retiro, old.nota_retiro) then
      raise exception 'SOPORTE_INMUTABLE: archivar el soporte % no cambia nada más.', old.id using errcode = 'F4517';
    end if;
    return new;
  end if;
  if (new.abono_id, new.aceptado_en, new.aceptado_por) is distinct from (old.abono_id, old.aceptado_en, old.aceptado_por) then
    -- 354 (registrar_abono_con_soporte): aceptar sobre un soporte TODAVÍA vigente y sin rechazar. Solo null→valor, una vez.
    if old.abono_id is not null or old.motivo_retiro is not null or not old.vigente or new.abono_id is null or new.aceptado_en is null or new.aceptado_por is null
       or (new.vigente, new.retirado_en, new.retirado_por, new.motivo_retiro, new.nota_retiro, new.eliminacion_iniciada_en, new.eliminacion_por)
          is distinct from (old.vigente, old.retirado_en, old.retirado_por, old.motivo_retiro, old.nota_retiro, old.eliminacion_iniciada_en, old.eliminacion_por) then
      raise exception 'SOPORTE_INMUTABLE: la aceptación del soporte % no es válida.', old.id using errcode = 'F4517';
    end if;
    return new;
  end if;
  if new.eliminacion_iniciada_en is distinct from old.eliminacion_iniciada_en then
    -- 354 (soporte_eliminar_reclamar): reserva de borrado sobre un RECHAZO (vigente=false), no corregido, no aceptado. Solo null→valor, una vez.
    if old.eliminacion_iniciada_en is not null or old.motivo_retiro is distinct from 'rechazo' or old.abono_id is not null
       or new.eliminacion_iniciada_en is null or new.eliminacion_por is null
       or (new.vigente, new.retirado_en, new.retirado_por, new.motivo_retiro, new.nota_retiro, new.abono_id, new.aceptado_en, new.aceptado_por)
          is distinct from (old.vigente, old.retirado_en, old.retirado_por, old.motivo_retiro, old.nota_retiro, old.abono_id, old.aceptado_en, old.aceptado_por) then
      raise exception 'SOPORTE_INMUTABLE: la reserva de eliminación del soporte % no es válida.', old.id using errcode = 'F4517';
    end if;
    return new;
  end if;
  if not old.vigente or new.vigente then
    raise exception 'SOPORTE_INMUTABLE: el soporte % solo pasa de vigente a retirado, una vez.', old.id using errcode = 'F4517';
  end if;
  return new;
end $$;
comment on function public.f281_soportes_update() is '281/345/354: inmutabilidad de la evidencia + 2 transiciones nuevas (aceptar con abono_id, reservar eliminación con eliminacion_iniciada_en), cada una exclusiva y de un solo sentido.';

-- ── D) Guarda de carrera en soporte_rechazar (CREATE OR REPLACE exacto de la 345 + el guard nuevo) ─
create or replace function public.soporte_rechazar(p_id bigint, p_actor uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_num text; v_tenant text; o public.contrato_soportes_pago; v_rol text; v_tenant_actor text; v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_aviso_id bigint; v_uid uuid; v_aliado_id bigint; v_b2b_usuario_id uuid;
begin
  perform public.f281_exigir_actor(p_actor);
  select u.rol::text, u.tenant into v_rol, v_tenant_actor from public.usuarios u where u.id = p_actor and u.activo;
  if v_rol is null or v_rol not in ('superadmin', 'gerencia', 'administracion', 'operaciones') then
    raise exception 'SOPORTE_ROL: tu rol no puede rechazar soportes de pago.' using errcode = 'F4523';
  end if;
  if v_motivo is null or length(v_motivo) > 500 then
    raise exception 'SOPORTE_MOTIVO: el motivo del rechazo es obligatorio (1 a 500 caracteres).' using errcode = 'F4522';
  end if;
  select b.o_numero, b.o_tenant into v_num, v_tenant from public.f281_bloquear_contrato_del_soporte(p_id) b;   -- venta primero (mismo orden que reemplazar/retirar), ya queda `for update`
  if v_rol <> 'superadmin' and v_tenant_actor is distinct from v_tenant then
    raise exception 'SOPORTE_ROL: el soporte es de otra agencia.' using errcode = 'F4523';
  end if;
  perform public.soporte_verificar_identidad(v_num);   -- #75
  -- 354: identidad ESTABLE del contrato (284) + identidad ORIGINAL del aliado, snapshot AHORA — la venta ya está
  -- bloqueada por f281_bloquear_contrato_del_soporte, así que esta lectura es consistente con la de arriba. Nunca se
  -- vuelve a leer `ventas` después de este punto: si el número se reutiliza más adelante, este aviso ya quedó fijo.
  select v.contrato_uid, v.aliado_id, v.b2b_usuario_id into v_uid, v_aliado_id, v_b2b_usuario_id from public.ventas v where v.numero_contrato = v_num;
  select * into o from public.contrato_soportes_pago s where s.id = p_id for update;
  if o.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe.', p_id using errcode = 'F4520';
  end if;
  -- 354: si la aceptación (registrar_abono_con_soporte) ya ganó la carrera, el rechazo no se registra.
  if o.abono_id is not null then
    raise exception 'SOPORTE_ACEPTADO: el soporte % ya quedó aceptado y vinculado a un abono; no se puede rechazar.', p_id using errcode = 'F4528';
  end if;
  if not o.vigente then
    raise exception 'SOPORTE_NO_VIGENTE: el soporte % ya no está vigente (otro reemplazo, retiro o rechazo se adelantó).', p_id using errcode = 'F4513';
  end if;
  update public.contrato_soportes_pago
     set vigente = false, retirado_en = now(), retirado_por = p_actor, motivo_retiro = 'rechazo', nota_retiro = v_motivo
   where id = p_id;
  insert into public.soporte_rechazo_aviso (soporte_id, tenant, numero_contrato_al_rechazar, contrato_uid, aliado_id, b2b_usuario_id, nombre_original, motivo, subido_por)
  values (p_id, v_tenant, v_num, v_uid, v_aliado_id, v_b2b_usuario_id, o.nombre_original, v_motivo, o.subido_por) returning id into v_aviso_id;
  return jsonb_build_object('id', p_id, 'numero_contrato', v_num, 'aviso_id', v_aviso_id);
end $$;
revoke all on function public.soporte_rechazar(bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.soporte_rechazar(bigint, uuid, text) to service_role;
comment on function public.soporte_rechazar(bigint, uuid, text) is '345/354: rechazo interno. 354 agrega el guard de carrera contra abono_id, snapshotea contrato_uid/aliado_id/b2b_usuario_id (nunca se re-derivan de `ventas` después) y devuelve aviso_id (identificador duradero del aviso).';

-- ── D) Guarda de carrera en soporte_corregir (CREATE OR REPLACE exacto de la 345 + el guard nuevo) ─
create or replace function public.soporte_corregir(p_id bigint, p_actor uuid, p_path text, p_nombre text, p_mime text, p_size bigint, p_sha text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_num text; v_tenant text; o public.contrato_soportes_pago; v_id bigint;
begin
  perform public.f281_exigir_actor(p_actor);
  select b.o_numero, b.o_tenant into v_num, v_tenant from public.f281_bloquear_contrato_del_soporte(p_id) b;
  perform public.soporte_verificar_identidad(v_num);
  select * into o from public.contrato_soportes_pago s where s.id = p_id for update;
  if o.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe.', p_id using errcode = 'F4520';
  end if;
  if o.vigente or o.motivo_retiro is distinct from 'rechazo' then
    raise exception 'SOPORTE_CORRECCION: el soporte % no está rechazado.', p_id using errcode = 'F4525';
  end if;
  if exists (select 1 from public.contrato_soportes_pago s where s.corrige_id = p_id) then
    raise exception 'SOPORTE_YA_CORREGIDO: ese rechazo ya tiene su corrección.' using errcode = 'F4526';
  end if;
  -- 354: si "Eliminar soporte" ya reservó el borrado, la corrección no compite por la misma fila.
  if o.eliminacion_iniciada_en is not null then
    raise exception 'SOPORTE_EN_ELIMINACION: el aliado ya inició la eliminación de ese soporte.' using errcode = 'F4529';
  end if;
  insert into public.contrato_soportes_pago (numero_contrato, tenant, path, nombre_original, mime, size_bytes, sha256, subido_por, corrige_id)
  values (v_num, v_tenant, p_path, p_nombre, p_mime, p_size, p_sha, p_actor, p_id) returning id into v_id;
  insert into public.avisos (usuario_id, tipo, numero_contrato, soporte_id)
    select d.usuario_id, 'soporte_pago_reemplazado', v_num, v_id from public.f281_destinatarios(v_num, p_actor) d;
  return jsonb_build_object('id', v_id, 'numero_contrato', v_num, 'corrige_id', p_id);
end $$;
revoke all on function public.soporte_corregir(bigint, uuid, text, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.soporte_corregir(bigint, uuid, text, text, text, bigint, text) to service_role;
comment on function public.soporte_corregir(bigint, uuid, text, text, text, bigint, text) is '345/354: corrección del aliado. 354 agrega el guard de carrera contra eliminacion_iniciada_en.';

-- ── B) Guarda de abono_id en soporte_retirar / soporte_reemplazar (CREATE OR REPLACE exacto de la 285) ─
create or replace function public.soporte_reemplazar(p_id bigint, p_actor uuid, p_path text, p_nombre text, p_mime text, p_size bigint, p_sha text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_num text; v_tenant text; o public.contrato_soportes_pago; v_id bigint;
begin
  perform public.f281_exigir_actor(p_actor);
  select b.o_numero, b.o_tenant into v_num, v_tenant from public.f281_bloquear_contrato_del_soporte(p_id) b;   -- venta primero (orden de anular_abono)
  perform public.soporte_verificar_identidad(v_num);   -- #75
  select * into o from public.contrato_soportes_pago s where s.id = p_id for update;
  if o.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe.', p_id using errcode = 'F4520';
  end if;
  -- 354: un soporte aceptado (vinculado a un abono) no se reemplaza.
  if o.abono_id is not null then
    raise exception 'SOPORTE_ACEPTADO: el soporte % ya quedó aceptado y vinculado a un abono; no se puede reemplazar.', p_id using errcode = 'F4528';
  end if;
  if not o.vigente then
    raise exception 'SOPORTE_NO_VIGENTE: el soporte % ya no está vigente (otro reemplazo o retiro se adelantó).', p_id using errcode = 'F4513';
  end if;
  update public.contrato_soportes_pago
     set vigente = false, retirado_en = now(), retirado_por = p_actor, motivo_retiro = 'reemplazo'
   where id = p_id;
  insert into public.contrato_soportes_pago (numero_contrato, tenant, path, nombre_original, mime, size_bytes, sha256, subido_por, reemplaza_id)
  values (v_num, v_tenant, p_path, p_nombre, p_mime, p_size, p_sha, p_actor, p_id) returning id into v_id;
  insert into public.avisos (usuario_id, tipo, numero_contrato, soporte_id)
    select d.usuario_id, 'soporte_pago_reemplazado', v_num, v_id from public.f281_destinatarios(v_num, p_actor) d;
  return jsonb_build_object('id', v_id, 'numero_contrato', v_num, 'reemplaza_id', p_id);
end $$;
revoke all on function public.soporte_reemplazar(bigint, uuid, text, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.soporte_reemplazar(bigint, uuid, text, text, text, bigint, text) to service_role;

create or replace function public.soporte_retirar(p_id bigint, p_actor uuid, p_nota text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_num text; o public.contrato_soportes_pago;
begin
  perform public.f281_exigir_actor(p_actor);
  select b.o_numero into v_num from public.f281_bloquear_contrato_del_soporte(p_id) b;
  perform public.soporte_verificar_identidad(v_num);   -- #75
  select * into o from public.contrato_soportes_pago s where s.id = p_id for update;
  if o.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe.', p_id using errcode = 'F4520';
  end if;
  -- 354: un soporte aceptado (vinculado a un abono) no se retira.
  if o.abono_id is not null then
    raise exception 'SOPORTE_ACEPTADO: el soporte % ya quedó aceptado y vinculado a un abono; no se puede retirar.', p_id using errcode = 'F4528';
  end if;
  if not o.vigente then
    raise exception 'SOPORTE_NO_VIGENTE: el soporte % ya no está vigente.', p_id using errcode = 'F4513';
  end if;
  update public.contrato_soportes_pago
     set vigente = false, retirado_en = now(), retirado_por = p_actor, motivo_retiro = 'retiro', nota_retiro = nullif(btrim(p_nota), '')
   where id = p_id;
  return jsonb_build_object('id', p_id, 'numero_contrato', v_num);
end $$;
revoke all on function public.soporte_retirar(bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.soporte_retirar(bigint, uuid, text) to service_role;

-- ── C) Eliminar un rechazado: reservar en base → (Storage, en la app) → confirmar ─────────
-- Reclamar es IDEMPOTENTE: una segunda llamada con la reserva ya puesta devuelve el mismo `path` sin re-validar desde
-- cero (reintento tras un fallo de Storage). Al reservar, bloquea `soporte_corregir` sobre la misma fila (ver arriba).
create or replace function public.soporte_eliminar_reclamar(p_id bigint, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_num text; o public.contrato_soportes_pago;
begin
  perform public.f281_exigir_actor(p_actor);
  select b.o_numero into v_num from public.f281_bloquear_contrato_del_soporte(p_id) b;   -- venta primero
  perform public.soporte_verificar_identidad(v_num);   -- #75
  select * into o from public.contrato_soportes_pago s where s.id = p_id for update;
  if o.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe.', p_id using errcode = 'F4520';
  end if;
  if o.eliminacion_iniciada_en is not null then
    return jsonb_build_object('id', p_id, 'numero_contrato', v_num, 'path', o.path);   -- idempotente: reintento tras un fallo de Storage
  end if;
  if o.motivo_retiro is distinct from 'rechazo' then
    raise exception 'SOPORTE_NO_RECHAZADO: el soporte % no está rechazado.', p_id using errcode = 'F4525';
  end if;
  if o.abono_id is not null then
    raise exception 'SOPORTE_ACEPTADO: el soporte % ya quedó aceptado y vinculado a un abono; no se puede eliminar.', p_id using errcode = 'F4528';
  end if;
  if exists (select 1 from public.contrato_soportes_pago s where s.corrige_id = p_id) then
    raise exception 'SOPORTE_YA_CORREGIDO: ese rechazo ya tiene su corrección; no hace falta eliminarlo (ni se borra el archivo de la corrección).' using errcode = 'F4526';
  end if;
  update public.contrato_soportes_pago set eliminacion_iniciada_en = now(), eliminacion_por = p_actor where id = p_id;
  return jsonb_build_object('id', p_id, 'numero_contrato', v_num, 'path', o.path);
end $$;
revoke all on function public.soporte_eliminar_reclamar(bigint, uuid) from public, anon, authenticated;
grant execute on function public.soporte_eliminar_reclamar(bigint, uuid) to service_role;
comment on function public.soporte_eliminar_reclamar(bigint, uuid) is '354: paso 1 (reservar en base, ANTES de Storage) de eliminar un soporte rechazado. Idempotente; bloquea soporte_corregir mientras esté reservado.';

create or replace function public.soporte_eliminar_cerrar(p_id bigint, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.contrato_soportes_pago;
begin
  perform public.f281_exigir_actor(p_actor);
  select * into o from public.contrato_soportes_pago s where s.id = p_id for update;
  if o.id is null then
    return;   -- ya borrado (reintento tras un cierre previo que no confirmó la respuesta): no hay nada que hacer, no es un error.
  end if;
  if o.eliminacion_iniciada_en is null then
    raise exception 'SOPORTE_SIN_RESERVA: el soporte % no tiene una eliminación reservada (llama primero a soporte_eliminar_reclamar).', p_id using errcode = 'F4530';
  end if;
  delete from public.contrato_soportes_pago where id = p_id;
end $$;
revoke all on function public.soporte_eliminar_cerrar(bigint, uuid) from public, anon, authenticated;
grant execute on function public.soporte_eliminar_cerrar(bigint, uuid) to service_role;
comment on function public.soporte_eliminar_cerrar(bigint, uuid) is '354: paso 2 (DELETE real) de eliminar un soporte rechazado, SOLO llamado después de que Storage confirmó el borrado del archivo.';

-- ── C) Aceptar: vincular el soporte al abono, en la MISMA transacción que registrarlo ─────
-- Envuelve registrar_abono_moneda (313) SIN tocarla: si el vínculo falla (otro contrato, ya rechazado, ya vinculado a
-- otro abono), toda la transacción se revierte — el abono tampoco queda registrado. Repetición de la misma operación
-- (idempotencia de registrar_abono) con el mismo soporte ya vinculado: no-op. Con un soporte DISTINTO: error (no se
-- reescribe un vínculo ya hecho).
-- NO es security definer (a propósito, distinto del resto de `soporte_*`): `registrar_abono_moneda` → `registrar_abono`
-- → `f208_priv.actor()` exige `current_user = 'service_role'` explícitamente (no una comprobación de GRANT) — si esta
-- función fuera security definer, `current_user` dentro de su cuerpo pasaría a ser el DUEÑO de la función (no quien
-- llamó), y esa comprobación anidada fallaría siempre aunque el llamador real fuera service_role; Postgres además
-- PROHÍBE `set role`/`set session authorization` dentro de una función security-definer (confirmado con una corrida
-- real en PGlite: ambos intentos fallan). Como función normal (invoker), `current_user` es siempre quien llama
-- (service_role, el único con `execute`), así que la verificación anidada funciona — pero entonces el `update` de
-- más abajo necesita su propio permiso (ver `grant update (...)` tras la función): `revoke all ... from service_role`
-- de la 281 le deja SOLO `select` sobre esta tabla.
create or replace function public.registrar_abono_con_soporte(
  p_numero text, p_tenant text, p_actor uuid, p_monto_cop numeric, p_trm numeric, p_forma text, p_ref text, p_fecha date,
  p_confirmar boolean, p_operacion uuid, p_moneda_pago text, p_soporte_id bigint
) returns jsonb
language plpgsql set search_path = '' as $$
declare r jsonb; v_abono_id bigint; o public.contrato_soportes_pago;
begin
  r := public.registrar_abono_moneda(p_numero, p_tenant, p_actor, p_monto_cop, p_trm, p_forma, p_ref, p_fecha, p_confirmar, p_operacion, p_moneda_pago);
  if r->>'estado' not in ('registrado', 'ya_registrado') then
    return r;   -- requiere_confirmacion u otro estado sin escritura: nada que vincular.
  end if;
  v_abono_id := (r->>'abono_id')::bigint;
  select * into o from public.contrato_soportes_pago s where s.id = p_soporte_id for update;   -- venta y abono ya bloqueados por registrar_abono_moneda
  if o.id is null then
    raise exception 'SOPORTE_INEXISTENTE: el soporte % no existe.', p_soporte_id using errcode = 'F4512';
  end if;
  if o.numero_contrato <> p_numero then
    raise exception 'SOPORTE_ABONO_CONTRATO: el soporte % es del contrato %, no de %.', p_soporte_id, o.numero_contrato, p_numero using errcode = 'F4531';
  end if;
  if o.abono_id = v_abono_id then
    return r;   -- idempotente: el reintento de la misma operación ya había vinculado este mismo soporte a este mismo abono.
  end if;
  if o.abono_id is not null then
    raise exception 'SOPORTE_YA_ACEPTADO: el soporte % ya está vinculado a otro abono.', p_soporte_id using errcode = 'F4532';
  end if;
  if o.archivado_en is not null then
    raise exception 'SOPORTE_ARCHIVADO: el soporte % pertenece a un contrato que ya no existe.', p_soporte_id using errcode = 'F4520';
  end if;
  if o.motivo_retiro is distinct from null or not o.vigente then
    raise exception 'SOPORTE_NO_VIGENTE: el soporte % no está vigente (rechazado, reemplazado o retirado); no se puede aceptar.', p_soporte_id using errcode = 'F4513';
  end if;
  update public.contrato_soportes_pago set abono_id = v_abono_id, aceptado_en = now(), aceptado_por = p_actor where id = p_soporte_id;
  return r;
end $$;
revoke all on function public.registrar_abono_con_soporte(text, text, uuid, numeric, numeric, text, text, date, boolean, uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.registrar_abono_con_soporte(text, text, uuid, numeric, numeric, text, text, date, boolean, uuid, text, bigint) to service_role;
comment on function public.registrar_abono_con_soporte(text, text, uuid, numeric, numeric, text, text, date, boolean, uuid, text, bigint) is
  '354: registrar_abono_moneda (313) + vincular un soporte como evidencia aceptada, en UNA transacción. Si el vínculo falla, el abono tampoco se registra.';

-- Esta función ya NO es security definer (ver nota arriba) — necesita su propio permiso para el UPDATE que hace, acotado
-- a estas 3 columnas exactas (la 281 solo le había dejado SELECT a service_role sobre esta tabla). `FOR UPDATE` (el bloqueo
-- de fila que hace antes de validar) exige también privilegio UPDATE sobre la tabla, no solo SELECT — por eso el grant
-- cubre esas columnas y no una lista menor. El resto de columnas (path, sha256, motivo_retiro, etc.) sigue sin ningún
-- UPDATE directo para service_role: toda otra mutación sigue pasando por las RPCs security-definer de siempre.
grant update (abono_id, aceptado_en, aceptado_por) on public.contrato_soportes_pago to service_role;

-- ── A) Reintento del correo por el id DURADERO del aviso (no por soporte_id) ──────────────
-- Igual criterio de destinatarios que f345_destinatarios_rechazo (por ids, nunca por nombre), pero resuelto ENTERAMENTE
-- desde las columnas DESNORMALIZADAS/snapshot del propio aviso (`subido_por`/`aliado_id`/`b2b_usuario_id`, fijadas en
-- soporte_rechazar y nunca actualizadas después) — nunca un JOIN a `ventas` por `numero_contrato`. Un join así, si el
-- DTM se reutiliza más adelante (#75/287), resolvería la identidad del aliado NUEVO (dueño actual de ese número) en
-- vez de la del aliado ORIGINAL — exactamente la fuga que esta función existe para evitar. `tenant` también viene del
-- snapshot, así que ni siquiera necesita leer otra tabla para filtrar agencia.
-- `a.contrato_uid is not null`: un aviso HISTÓRICO cuya identidad no se pudo demostrar en el backfill (contrato ya
-- eliminado, DTM reutilizado por algo más nuevo, o nunca reutilizado) devuelve CERO destinatarios aquí a propósito —
-- "no reenviarlo a un destinatario no verificado" — en vez de confiar en `subido_por`/`aliado_id`/`b2b_usuario_id`
-- solos, que para una fila así pueden quedar sin fijar o (en una versión anterior de este backfill) mal atribuidos.
create or replace function public.f354_destinatarios_rechazo(p_aviso bigint) returns table (usuario_id uuid, email text, nombre text)
language sql stable security definer set search_path = '' as $$
  select distinct u.id, btrim(u.email), u.nombre
    from public.soporte_rechazo_aviso a
    join public.usuarios u on u.tenant = a.tenant
   where a.id = p_aviso and a.contrato_uid is not null and u.activo and u.rol::text in ('agencia', 'freelance')
     and nullif(btrim(coalesce(u.email, '')), '') is not null
     and (u.id = a.subido_por or (a.b2b_usuario_id is not null and u.id = a.b2b_usuario_id) or (a.aliado_id is not null and u.aliado_id = a.aliado_id))
   order by 1 limit 10
$$;
revoke all on function public.f354_destinatarios_rechazo(bigint) from public, anon, authenticated;
grant execute on function public.f354_destinatarios_rechazo(bigint) to service_role;

create or replace function public.soporte_rechazo_aviso_reclamar(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.soporte_rechazo_aviso; v_dest jsonb;
begin
  update public.soporte_rechazo_aviso x
     set estado = 'enviando', intentos = x.intentos + 1, ultimo_intento_en = now(), error = null
   where x.id = p_id and x.intentos < 5
     and (x.estado in ('pendiente', 'fallido') or (x.estado = 'enviando' and x.ultimo_intento_en < now() - interval '2 minutes'))
  returning * into a;
  if a.id is null then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('email', d.email, 'nombre', d.nombre)), '[]'::jsonb) into v_dest from public.f354_destinatarios_rechazo(p_id) d;
  return jsonb_build_object('id', p_id, 'numero_contrato', a.numero_contrato_al_rechazar, 'nombre_original', a.nombre_original, 'motivo', a.motivo, 'intento', a.intentos, 'destinatarios', v_dest);
end $$;
revoke all on function public.soporte_rechazo_aviso_reclamar(bigint) from public, anon, authenticated;
grant execute on function public.soporte_rechazo_aviso_reclamar(bigint) to service_role;
comment on function public.soporte_rechazo_aviso_reclamar(bigint) is '345/354: `p_id` pasa a ser el id PROPIO del aviso (antes era soporte_id) — sigue funcionando si el soporte ya se borró.';

create or replace function public.soporte_rechazo_aviso_cerrar(p_id bigint, p_estado text, p_destinatarios integer, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_estado not in ('enviado', 'fallido', 'sin_destinatario') then
    raise exception 'SOPORTE_AVISO: estado de cierre no válido.' using errcode = 'F4527';
  end if;
  update public.soporte_rechazo_aviso
     set estado = p_estado, destinatarios = p_destinatarios, error = left(nullif(btrim(coalesce(p_error, '')), ''), 200),
         enviado_en = case when p_estado = 'enviado' then now() else enviado_en end
   where id = p_id and estado = 'enviando';
end $$;
revoke all on function public.soporte_rechazo_aviso_cerrar(bigint, text, integer, text) from public, anon, authenticated;
grant execute on function public.soporte_rechazo_aviso_cerrar(bigint, text, integer, text) to service_role;
comment on function public.soporte_rechazo_aviso_cerrar(bigint, text, integer, text) is '345/354: `p_id` pasa a ser el id PROPIO del aviso (antes era soporte_id).';

-- ── E) Lectura del aliado — avisos de SU contrato, sin RLS (mismo patrón que soportesVigentes/soportesRechazadosPendientes: autorización por código, con service_role) ─
-- No se agrega policy de RLS para agencia/freelance (esta familia de tablas nunca la tuvo: la propiedad se resuelve por ids en TypeScript, no en Postgres).
-- Esta vista no es necesaria como objeto nuevo: la lectura se hace con el cliente admin filtrando por `numero_contrato in (...)`, igual que ya hace
-- `soportesRechazadosPendientes` en lib/soportes/servidor.ts — se deja esta nota para quien busque una policy y no la encuentre.
