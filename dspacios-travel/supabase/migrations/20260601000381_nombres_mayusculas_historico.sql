-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- 381 · Política universal de nombres (PR #462): CONVERSIÓN HISTÓRICA a mayúsculas, con respaldo restringido y reversible
--
-- AUTORIZADA POR EL DUEÑO (diciembre 2026): los nombres de persona, empresa y entidad que YA están guardados también pasan a mayúsculas. La 379 cubre los registros NUEVOS
-- (disparadores BEFORE INSERT) y el código de la aplicación cubre las ediciones guardadas; esta migración convierte lo ya guardado. Preserva tildes, Ñ, guiones y apóstrofes
-- (upper() con la configuración regional de la base; el preflight comprueba que la base lo hace bien).
--
-- QUÉ HACE (todo en UNA transacción; si cualquier verificación interna falla, no se cambia nada):
--   1. Crea el esquema privado p381_priv (sin acceso para public/anon/authenticated/service_role; RLS activa y sin políticas):
--        respaldo      el valor ORIGINAL y el NUEVO de cada celda cambiada (tabla, columna, ruta JSON, llave primaria) — es lo único que permite el rollback
--        omitido       celdas que NO se tocaron y por qué (cuenta de cobro firmada, oferta #63 aceptada, factura emitida, error de una regla de la base)
--        verificacion  huella (md5) de los datos que NO son nombre y de las tablas congeladas, ANTES y DESPUÉS; la migración aborta si difieren
--   2. Convierte SOLO los valores que realmente cambian (upper(btrim(x)) distinto del valor guardado), una sola UPDATE por tabla (una fila de auditoría por fila cambiada).
--   3. Repetible: una segunda ejecución no encuentra nada que cambiar. Tras un rollback, volver a aplicar vuelve a respaldar y cambiar.
--
-- QUÉ NO TOCA (límites explícitos; el detalle y los conteos están en docs/tecnico/politica-nombres-mayusculas.md):
--   · catálogo de producto (hoteles, destinos, aerolíneas, programas, paquetes, servicios, categorías), correo, teléfono, documentos/NIT, direcciones, bancos, URLs, credenciales,
--     comentarios y texto libre; el marcador «Sin especificar»; un «contacto» que se lee como correo, URL o teléfono (arroba, esquema de URL o 7+ dígitos)
--   · registros congelados por disparador: contrato_condiciones, cotizacion_opciones, cotizacion_versiones, cotizacion_comparativa_solicitudes (COMPARATIVA_INMUTABLE: ni el nombre de contacto de la solicitud), cuenta_cobro_aceptaciones, p63_oferta, p63_aceptacion, y dentro de
--     cotizaciones payload.b2bAsistido y payload.manuales
--   · filas ATADAS a una firma o a una oferta aceptada (se omiten y se registran, NO se reescriben): ver «omitido»; ventas.cliente/agencia_nombre/freelance_nombre y
--     aliados_b2b.aliado de un contrato con cuenta de cobro aceptada, aliados.nombre y agencias.razon_social/nombre_comercial si participan en una cuenta aceptada
--     (su hash incluye esos nombres: cambiarlos obligaría a volver a firmar), cuentas_por_pagar.proveedor de una oferta #63 aceptada (el disparador p63_cxp_protegida lo
--     prohíbe), facturacion.cliente de una factura con número o estado DIAN (documento tributario emitido)
--   · cotizaciones.asesor, el asesor/agencia/freelance dentro de payload/detalle y cotizacion_servicios.*: cualquier cambio sube economico_rev y reabre las cotizaciones abiertas
--   · libros y bitácoras: asiento_lineas.tercero, contabilidad_movimientos.tercero, auditoria, contrato_seguimiento, abonos_anulados; auth.users (metadatos de Auth) y todo lo externo
--   Opcional (decisión del dueño, NO es el predeterminado): incluir las filas atadas a firmas escribiendo `set local p381.incluir_firmadas = 'SI';` antes de las funciones
--   (obliga a volver a aceptar esas cuentas de cobro).
--
-- EFECTOS CONOCIDOS (medidos en local): abonos.rev sube +1 en cada abono cambiado (contador informativo); la actualización de proveedores.nombre dispararía
-- trg_p63_costos_proveedores (sube p63_rev_costos de los paquetes, que reabre ofertas) aunque el costo no cambie, por eso ese disparador se DESACTIVA solo dentro de la
-- transacción y se reactiva antes de terminar (la verificación comprueba que p63_rev_costos y armado_paquetes quedan idénticos). Bloqueo: SHARE sobre las tablas del inventario
-- (se puede leer, no escribir) durante la migración; lock_timeout 15 s (si hay una escritura abierta, aborta limpio y se reintenta). Duración medida: ver docs.
--
-- Orden: 380 (obligatoria, guarda de aceptación) → preflight_381 → 381 → postcheck_381.  Rollback (solo las celdas cambiadas por esta migración y NO editadas después): supabase/scripts/rollback_381_*.sql
-- Retiro del respaldo (datos personales) cuando el dueño lo decida: supabase/scripts/purge_respaldo_381_*.sql
-- Recomendado antes: la 379 (registros nuevos nacidos en SQL). Esta migración no la necesita para funcionar.
-- ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

begin;

set local lock_timeout = '15s';
set local statement_timeout = '900s';

create schema if not exists p381_priv;

-- ── Control de acceso: nada de este esquema es visible por la API ni por los roles de la aplicación ────────────────────────────────────────────────
do $$
declare r text;
begin
  execute 'revoke all on schema p381_priv from public';
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on schema p381_priv from %I', r);
    end if;
  end loop;
end $$;

-- ── Inventario (idéntico, byte a byte, en preflight_381 y postcheck_381; lo verifica pruebas/nombresHistorico381Consistencia.test.ts) ───────────────────────────
create or replace function p381_priv.inventario()
returns table (orden int, tabla text, columna text, ruta text[], modo text, excl text, motivo text)
language sql immutable as $inv$
select * from (values
-- BEGIN INVENTARIO 381
(1,'ventas','cliente',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a where a.snapshot->>'numeroContrato' = t.numero_contrato)$q$,'cuenta_cobro_firmada'),
(2,'ventas','titular_nombre',null::text[],'n',null::text,null::text),
(3,'ventas','asesor',null::text[],'n',null::text,null::text),
(4,'ventas','asesor_firma_nombre',null::text[],'n',null::text,null::text),
(5,'ventas','agencia_nombre',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a where a.snapshot->>'numeroContrato' = t.numero_contrato)$q$,'cuenta_cobro_firmada'),
(6,'ventas','agencia_asesor',null::text[],'n',null::text,null::text),
(7,'ventas','freelance_nombre',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a where a.snapshot->>'numeroContrato' = t.numero_contrato)$q$,'cuenta_cobro_firmada'),
(8,'contrato_pasajeros','nombre',null::text[],'n',null::text,null::text),
(9,'contrato_pasajeros','nombres',null::text[],'n',null::text,null::text),
(10,'contrato_pasajeros','apellidos',null::text[],'n',null::text,null::text),
(11,'abonos','cliente',null::text[],'n',null::text,null::text),
(12,'abonos','recibido_por',null::text[],'n',null::text,null::text),
(13,'cuentas_por_pagar','proveedor',null::text[],'n',$q$t.aceptacion_63_id is not null$q$,'oferta_63_aceptada'),
(14,'contrato_hoteles','proveedor',null::text[],'n',null::text,null::text),
(15,'contrato_servicios','proveedor',null::text[],'n',null::text,null::text),
(16,'vouchers','proveedor',null::text[],'n',null::text,null::text),
(17,'aliados_b2b','aliado',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a where a.clave = 'ab:' || t.id or a.snapshot->>'numeroContrato' = t.numero_contrato)$q$,'cuenta_cobro_firmada'),
(18,'aliados_b2b','contacto',null::text[],'c',null::text,null::text),
(19,'facturacion','cliente',null::text[],'n',$q$nullif(btrim(t.numero_factura), '') is not null or nullif(btrim(t.estado_dian), '') is not null$q$,'factura_emitida'),
(20,'liquidacion_comisiones','asesor',null::text[],'n',null::text,null::text),
(21,'rentabilidad','asesor',null::text[],'n',null::text,null::text),
(22,'sillas','asesor',null::text[],'n',null::text,null::text),
(23,'sillas','agencia',null::text[],'n',null::text,null::text),
(24,'sillas','pasajero_nombres',null::text[],'n',null::text,null::text),
(25,'sillas','pasajero_apellidos',null::text[],'n',null::text,null::text),
(26,'sillas','inf_nombres',null::text[],'n',null::text,null::text),
(27,'sillas','inf_apellidos',null::text[],'n',null::text,null::text),
(28,'sillas','responsable_menor',null::text[],'n',null::text,null::text),
(29,'usuarios','nombre',null::text[],'n',null::text,null::text),
(30,'aliados','nombre',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a where a.aliado_id = t.id)$q$,'cuenta_cobro_firmada'),
(31,'aliados','contacto',null::text[],'c',null::text,null::text),
(32,'proveedores','nombre',null::text[],'n',null::text,null::text),
(33,'proveedores','contacto',null::text[],'c',null::text,null::text),
(34,'asesores','nombre',null::text[],'n',null::text,null::text),
(35,'crm_contactos','nombre',null::text[],'n',null::text,null::text),
(36,'crm_leads','nombre',null::text[],'n',null::text,null::text),
(37,'b2b_solicitudes','nombre',null::text[],'n',null::text,null::text),
(38,'b2b_solicitudes','contacto',null::text[],'c',null::text,null::text),
(39,'aliado_clientes','nombre',null::text[],'n',null::text,null::text),
(40,'pe_empleados','nombre',null::text[],'n',null::text,null::text),
(41,'web_testimonios','nombre',null::text[],'n',null::text,null::text),
(42,'crm_email_config','remitente_nombre',null::text[],'n',null::text,null::text),
(43,'agencias','razon_social',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a join public.ventas v on v.numero_contrato = a.snapshot->>'numeroContrato' where v.tenant = t.tenant)$q$,'cuenta_cobro_firmada'),
(44,'agencias','nombre_comercial',null::text[],'n',$q$exists (select 1 from public.cuenta_cobro_aceptaciones a join public.ventas v on v.numero_contrato = a.snapshot->>'numeroContrato' where v.tenant = t.tenant)$q$,'cuenta_cobro_firmada'),
(45,'agencias','representante_legal',null::text[],'n',null::text,null::text),
(46,'proveedores_datos_sensibles','razon_social',null::text[],'n',null::text,null::text),
(47,'cotizaciones','cliente',null::text[],'n',null::text,null::text),
(48,'cotizaciones','payload','{cliente,nombres}'::text[],'n',null::text,null::text),
(49,'cotizaciones','payload','{cliente,apellidos}'::text[],'n',null::text,null::text),
(50,'cotizaciones','detalle','{venta,cliente}'::text[],'n',null::text,null::text),
(51,'cotizacion_pasajeros_aliado','pasajeros','{*,nombres}'::text[],'n',null::text,null::text),
(52,'cotizacion_pasajeros_aliado','pasajeros','{*,apellidos}'::text[],'n',null::text,null::text),
(53,'vouchers','contenido','{titular}'::text[],'n',null::text,null::text),
(54,'vouchers','contenido','{vendedor}'::text[],'n',null::text,null::text),
(55,'vouchers','contenido','{elaboradoPor}'::text[],'n',null::text,null::text),
(56,'vouchers','contenido','{proveedor}'::text[],'n',null::text,null::text)
-- END INVENTARIO 381
) as v(orden, tabla, columna, ruta, modo, excl, motivo)
$inv$;

-- Tablas congeladas cuyo contenido completo NO puede cambiar (se compara su huella antes/después).
create or replace function p381_priv.congeladas() returns text[] language sql immutable as $$
  select array['contrato_condiciones','cotizacion_opciones','cotizacion_versiones','cuenta_cobro_aceptaciones','p63_oferta','p63_aceptacion','comision_plan',
               'armado_paquetes','contrato_obligaciones_previstas','abonos_anulados','asiento_lineas','contabilidad_movimientos','cotizacion_comparativa_solicitudes']
$$;

-- ── Almacenes (restringidos) ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists p381_priv.respaldo (
  id              bigint generated always as identity primary key,
  aplicado_en     timestamptz not null default now(),
  tabla           text not null,
  columna         text not null,
  ruta            text[],
  pk              jsonb not null,
  valor_original  text not null,
  valor_nuevo     text not null,
  restaurado_en   timestamptz,
  rollback_estado text,
  rollback_detalle text,
  constraint respaldo_cambio_real check (valor_original is distinct from valor_nuevo)
);
create index if not exists respaldo_pendiente_ix on p381_priv.respaldo (tabla, columna) where restaurado_en is null;

create table if not exists p381_priv.omitido (
  id             bigint generated always as identity primary key,
  visto_en       timestamptz not null default now(),
  tabla          text not null,
  columna        text not null,
  pk             jsonb not null,
  motivo         text not null,
  detalle        text,
  valor_original text
);
create unique index if not exists omitido_unico_ix on p381_priv.omitido (tabla, columna, pk, motivo);

create table if not exists p381_priv.verificacion (
  id            bigint generated always as identity primary key,
  aplicado_en   timestamptz not null default now(),
  tabla         text not null,
  tipo          text not null check (tipo in ('no_nombres', 'congelada')),
  filas_antes   bigint,
  filas_despues bigint,
  huella_antes  text,
  huella_despues text,
  ok            boolean not null
);

do $$
declare r text; t text;
begin
  foreach t in array array['respaldo', 'omitido', 'verificacion'] loop
    execute format('alter table p381_priv.%I enable row level security', t);
    execute format('alter table p381_priv.%I force row level security', t);
    execute format('revoke all on table p381_priv.%I from public', t);
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on table p381_priv.%I from %I', t, r); end if;
    end loop;
  end loop;
  foreach t in array array['respaldo_id_seq', 'omitido_id_seq', 'verificacion_id_seq'] loop
    execute format('revoke all on sequence p381_priv.%I from public', t);
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on sequence p381_priv.%I from %I', t, r); end if;
    end loop;
  end loop;
end $$;

-- ── Funciones (todas privadas) ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Regla de un nombre: vacío, «Sin especificar» y (modo 'c') correo/URL/teléfono quedan igual; el resto upper(btrim()).
create or replace function p381_priv.mayus(p text, p_modo text default 'n') returns text
language sql immutable as $$
  select case
    when p is null then null
    when btrim(p) = '' then p
    when lower(btrim(p)) = 'sin especificar' then p
    when p_modo = 'c' and (p ~ '@|://' or p ~* '^\s*www\.' or length(regexp_replace(p, '\D', '', 'g')) >= 7) then p
    else upper(btrim(p))
  end
$$;

-- Hojas de texto de un JSON que cumplen una ruta (con «*» = cada elemento de un arreglo). Devuelve la ruta CONCRETA y el valor.
create or replace function p381_priv.jsonb_hojas(j jsonb, p_ruta text[], pref text[] default '{}')
returns table (ruta text[], valor text)
language plpgsql immutable as $$
declare cab text; resto text[]; i int; n int;
begin
  if j is null then return; end if;
  if coalesce(array_length(p_ruta, 1), 0) = 0 then
    if jsonb_typeof(j) = 'string' then return query select pref, j #>> '{}'; end if;
    return;
  end if;
  cab := p_ruta[1]; resto := p_ruta[2:array_length(p_ruta, 1)];
  if cab = '*' then
    if jsonb_typeof(j) = 'array' then
      n := jsonb_array_length(j);
      for i in 0 .. n - 1 loop
        return query select * from p381_priv.jsonb_hojas(j -> i, resto, pref || i::text);
      end loop;
    end if;
  elsif jsonb_typeof(j) = 'object' and j ? cab then
    return query select * from p381_priv.jsonb_hojas(j -> cab, resto, pref || cab);
  end if;
end $$;

-- Aplica la regla a cada hoja de la ruta. Con p_neutro = true reemplaza el valor por un marcador (para comparar «todo menos los nombres»).
create or replace function p381_priv.jsonb_mayus(j jsonb, ruta text[], p_modo text default 'n', p_neutro boolean default false)
returns jsonb
language plpgsql immutable as $$
declare h record;
begin
  if j is null then return null; end if;
  for h in select * from p381_priv.jsonb_hojas(j, ruta) loop
    if p_neutro then
      j := jsonb_set(j, h.ruta, '"~"'::jsonb);
    elsif p381_priv.mayus(h.valor, p_modo) is distinct from h.valor then
      j := jsonb_set(j, h.ruta, to_jsonb(p381_priv.mayus(h.valor, p_modo)));
    end if;
  end loop;
  return j;
end $$;

create or replace function p381_priv.pk_cols(p_tabla text) returns text[]
language sql stable as $$
  select array_agg(a.attname::text order by k.ord)
    from pg_index i
    cross join lateral unnest(i.indkey::smallint[]) with ordinality as k(attnum, ord)
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
   where i.indrelid = to_regclass('public.' || quote_ident(p_tabla)) and i.indisprimary
$$;

-- Condición de llave primaria de la fila t contra un jsonb (p_expr), con los tipos reales de las columnas.
create or replace function p381_priv.pk_cond(p_tabla text, p_alias text, p_expr text) returns text
language sql stable as $$
  select string_agg(format('%s.%I = (%s->>%L)::%s', p_alias, a.attname, p_expr, a.attname::text, format_type(a.atttypid, a.atttypmod)), ' and ' order by k.ord)
    from pg_index i
    cross join lateral unnest(i.indkey::smallint[]) with ordinality as k(attnum, ord)
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
   where i.indrelid = to_regclass('public.' || quote_ident(p_tabla)) and i.indisprimary
$$;

-- Huella de una tabla. 'nombres': todas las columnas MENOS las de nombre del inventario (y updated_at/rev técnicos) y con las hojas de nombre de los JSON neutralizadas.
-- 'completa': la fila entera (tablas congeladas).
create or replace function p381_priv.huella(p_tabla text, p_modo text) returns jsonb
language plpgsql as $$
declare
  expr text := 'to_jsonb(t)'; excl text[] := array['updated_at']; s record; sql text; filas bigint; h text; jmap jsonb := '{}'::jsonb;
begin
  if to_regclass('public.' || quote_ident(p_tabla)) is null then return jsonb_build_object('filas', null, 'huella', null); end if;
  if p_tabla = 'abonos' then excl := excl || array['rev']; end if;
  if p_modo = 'nombres' then
    for s in select * from p381_priv.inventario() where tabla = p_tabla and ruta is null loop excl := excl || s.columna; end loop;
    expr := format('(to_jsonb(t) - %L::text[])', excl);
    for s in select * from p381_priv.inventario() where tabla = p_tabla and ruta is not null order by orden loop
      jmap := jmap || jsonb_build_object(s.columna, format('p381_priv.jsonb_mayus(%s, %L::text[], %L, true)', coalesce(jmap ->> s.columna, format('t.%I', s.columna)), s.ruta, s.modo));
    end loop;
    for s in select k as columna from jsonb_object_keys(jmap) k loop
      expr := format('jsonb_set(%s, %L::text[], coalesce(%s, ''null''::jsonb))', expr, array[s.columna], jmap ->> s.columna);
    end loop;
  elsif p_tabla = 'abonos' then
    expr := format('(to_jsonb(t) - %L::text[])', excl);
  end if;
  sql := format('select count(*), coalesce(md5(string_agg(md5((%s)::text), '''' order by md5((%s)::text))), md5('''')) from public.%I t', expr, expr, p_tabla);
  execute sql into filas, h;
  return jsonb_build_object('filas', filas, 'huella', h);
end $$;

-- Plan de una tabla: piezas de SQL reutilizadas por la UPDATE de conjunto y por la reanudación fila a fila.
create or replace function p381_priv.plan(p_tabla text, p_firmadas boolean) returns jsonb
language plpgsql stable as $$
declare
  pk text[] := p381_priv.pk_cols(p_tabla);
  s record; i int := 0;
  pkj text; conds text[] := '{}'; sel text[] := '{}'; bk text[] := '{}'; om text[] := '{}'; setl text[] := '{}'; chs text[] := '{}'; exs text[] := '{}';
  x text; cond text; k int; jflag jsonb; jidx jsonb := '{}'::jsonb; jflagm jsonb := '{}'::jsonb; jsetm jsonb := '{}'::jsonb;
begin
  if pk is null then raise exception 'M381_SIN_PK: la tabla % no tiene llave primaria', p_tabla; end if;
  pkj := 'jsonb_build_object(' || (select string_agg(format('%L, t.%I', c, c), ', ') from unnest(pk) c) || ')';
  for s in select * from p381_priv.inventario() where tabla = p_tabla and ruta is null order by orden loop
    i := i + 1;
    x := case when s.excl is null or (p_firmadas and s.motivo = 'cuenta_cobro_firmada') then 'false' else '(' || s.excl || ')' end;
    cond := format('t.%1$I is distinct from p381_priv.mayus(t.%1$I, %2$L)', s.columna, s.modo);
    conds := conds || ('(' || cond || ')');
    sel := sel || format('t.%1$I as o%2$s, p381_priv.mayus(t.%1$I, %3$L) as n%2$s, (%4$s and not coalesce(%5$s, false)) as ch%2$s, (%4$s and coalesce(%5$s, false)) as ex%2$s', s.columna, i, s.modo, cond, x);
    chs := chs || format('c.ch%s', i); exs := exs || format('c.ex%s', i);
    bk := bk || format('select %L::text, %L::text, null::text[], c.pk, c.o%s, c.n%s from c where c.ch%s', p_tabla, s.columna, i, i, i);
    om := om || format('select %L::text, %L::text, c.pk, %L::text, c.o%s from c where c.ex%s', p_tabla, s.columna, s.motivo, i, i);
    setl := setl || format('%1$I = case when c.ch%2$s then c.n%2$s else t.%1$I end', s.columna, i);
  end loop;
  for s in select * from p381_priv.inventario() where tabla = p_tabla and ruta is not null order by orden loop
    if not (jidx ? s.columna) then
      i := i + 1; jidx := jidx || jsonb_build_object(s.columna, i);
    end if;
    k := (jidx ->> s.columna)::int;
    jflag := coalesce(jflagm -> s.columna, '[]'::jsonb) || to_jsonb(format('exists (select 1 from p381_priv.jsonb_hojas(t.%I, %L::text[]) h where p381_priv.mayus(h.valor, %L) is distinct from h.valor)', s.columna, s.ruta, s.modo));
    jflagm := jflagm || jsonb_build_object(s.columna, jflag);
    jsetm := jsetm || jsonb_build_object(s.columna, format('p381_priv.jsonb_mayus(%s, %L::text[], %L)', coalesce(jsetm ->> s.columna, format('t.%I', s.columna)), s.ruta, s.modo));
    bk := bk || format('select %L::text, %L::text, h.ruta, c.pk, h.valor, p381_priv.mayus(h.valor, %L) from c cross join lateral p381_priv.jsonb_hojas(c.j%s, %L::text[]) h where p381_priv.mayus(h.valor, %L) is distinct from h.valor',
                       p_tabla, s.columna, s.modo, k, s.ruta, s.modo);
  end loop;
  for x in select jk from jsonb_object_keys(jidx) jk loop
    k := (jidx ->> x)::int;
    cond := (select string_agg(e, ' or ') from jsonb_array_elements_text(jflagm -> x) e);
    conds := conds || ('(' || cond || ')');
    sel := sel || format('t.%I as j%s, (%s) as ch%s', x, k, cond, k);
    chs := chs || format('c.ch%s', k);
    setl := setl || format('%1$I = case when c.ch%2$s then %3$s else t.%1$I end', x, k, jsetm ->> x);
  end loop;
  return jsonb_build_object('pk', to_jsonb(pk), 'pkj', pkj, 'conds', to_jsonb(conds), 'sel', to_jsonb(sel), 'bk', to_jsonb(bk), 'om', to_jsonb(om),
                            'setl', to_jsonb(setl), 'chs', to_jsonb(chs), 'exs', to_jsonb(exs), 'tiene', (i > 0));
end $$;

create or replace function p381_priv.sql_aplicar(p_tabla text, p_firmadas boolean, p_pk jsonb default null) returns text
language plpgsql stable as $$
declare p jsonb := p381_priv.plan(p_tabla, p_firmadas); where_pk text := ''; pkc text; j text; cols text;
begin
  select string_agg(format('t.%I as k_%s', c, c), ', ') into cols from jsonb_array_elements_text(p -> 'pk') c;
  select string_agg(format('t.%1$I = c.k_%1$s', c), ' and ') into pkc from jsonb_array_elements_text(p -> 'pk') c;
  -- Per-row retry: plain column equality (index-usable); comparing jsonb_build_object(pk) to a literal forced a full scan per row (27 ms x 60k rows).
  if p_pk is not null then select ' and ' || string_agg(format('t.%I = %L', c, p_pk ->> c), ' and ') into where_pk from jsonb_array_elements_text(p -> 'pk') c; end if;
  return format(
    'with c as (select %1$s as pk, %2$s, %3$s from public.%4$I t where (%5$s)%6$s for no key update of t), '
    'b as (insert into p381_priv.respaldo (tabla, columna, ruta, pk, valor_original, valor_nuevo) %7$s returning 1), '
    'x as (insert into p381_priv.omitido (tabla, columna, pk, motivo, valor_original) %8$s on conflict (tabla, columna, pk, motivo) do update set visto_en = now() returning 1) '
    'update public.%4$I t set %9$s from c where %10$s and (%11$s)',
    p ->> 'pkj', cols, (select string_agg(e, ', ') from jsonb_array_elements_text(p -> 'sel') e), p_tabla,
    (select string_agg(e, ' or ') from jsonb_array_elements_text(p -> 'conds') e), where_pk,
    (select string_agg(e, ' union all ') from jsonb_array_elements_text(p -> 'bk') e),
    coalesce((select string_agg(e, ' union all ') from jsonb_array_elements_text(p -> 'om') e), 'select null::text, null::text, null::jsonb, null::text, null::text where false'),
    (select string_agg(e, ', ') from jsonb_array_elements_text(p -> 'setl') e), pkc,
    (select string_agg(e, ' or ') from jsonb_array_elements_text(p -> 'chs') e));
end $$;

create or replace function p381_priv.sql_candidatos(p_tabla text, p_firmadas boolean) returns text
language plpgsql stable as $$
declare p jsonb := p381_priv.plan(p_tabla, p_firmadas);
begin
  return format('select %s from public.%I t where (%s)', p ->> 'pkj', p_tabla, (select string_agg(e, ' or ') from jsonb_array_elements_text(p -> 'conds') e));
end $$;

-- ── Aplicación ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function p381_priv.aplicar() returns jsonb
language plpgsql as $$
declare
  firmadas boolean := coalesce(current_setting('p381.incluir_firmadas', true), '') = 'SI';
  t record; f text; c record; pkx jsonb; n_cambiadas bigint := 0; n_omitidas bigint := 0; n_errores bigint := 0;
  antes jsonb; despues jsonb; ok boolean; fallos text[] := '{}'; ident jsonb; trig_prov boolean := false; ahora timestamptz := now();
  tablas text[]; congel text[] := p381_priv.congeladas(); mal text;
begin
  -- La 380 es obligatoria: es lo que impide que una aceptación de cuenta de cobro preparada con los nombres de ANTES se registre con ellos mientras esta migración los cambia.
  if not exists (select 1 from pg_trigger where tgrelid = to_regclass('public.cuenta_cobro_aceptaciones') and tgname = 'trg_cuenta_cobro_nombres_vigentes' and tgenabled = 'O' and not tgisinternal) then
    raise exception 'M381_REQUIERE_380: aplica primero la migración 380 (guarda de nombres vigentes en la aceptación de cuenta de cobro)';
  end if;
  -- Identidad declarada de los contratos que nacieron de un número reutilizado (la guarda de identidad la exige para escribir sus tablas hijas).
  select coalesce(jsonb_object_agg(numero_contrato, contrato_uid::text), '{}'::jsonb) into ident from public.ventas where nacio_de_reuso is true;
  perform set_config('app.identidades', ident::text, true);

  select array_agg(distinct tabla order by tabla) into tablas from p381_priv.inventario();

  -- Bloqueo SHARE (se puede leer, no escribir) para que las huellas antes/después sean comparables.
  foreach f in array tablas || congel loop
    if to_regclass('public.' || quote_ident(f)) is not null then execute format('lock table public.%I in share mode', f); end if;
  end loop;

  -- Huellas ANTES
  create temp table if not exists p381_tmp_huella (tabla text, tipo text, antes jsonb) on commit drop;
  delete from p381_tmp_huella;
  foreach f in array tablas loop insert into p381_tmp_huella values (f, 'no_nombres', p381_priv.huella(f, 'nombres')); end loop;
  foreach f in array congel loop insert into p381_tmp_huella values (f, 'congelada', p381_priv.huella(f, 'completa')); end loop;

  -- proveedores.nombre dispara trg_p63_costos_proveedores (sube p63_rev_costos y reabre ofertas) aunque el costo no cambie: se desactiva SOLO aquí.
  select exists (select 1 from pg_trigger where tgrelid = 'public.proveedores'::regclass and tgname = 'trg_p63_costos_proveedores' and tgenabled = 'O') into trig_prov;
  if trig_prov then execute 'alter table public.proveedores disable trigger trg_p63_costos_proveedores'; end if;

  foreach f in array tablas loop
    continue when to_regclass('public.' || quote_ident(f)) is null;
    begin
      execute p381_priv.sql_aplicar(f, firmadas);
    exception when others then
      if sqlstate in ('55P03', '40P01', '57014', '40001', '25P02') then raise; end if;
      -- Una regla de la base rechazó alguna fila: se reintenta fila a fila y las rechazadas se registran sin tocar.
      for pkx in execute p381_priv.sql_candidatos(f, firmadas) loop
        begin
          execute p381_priv.sql_aplicar(f, firmadas, pkx);
        exception when others then
          if sqlstate in ('55P03', '40P01', '57014', '40001', '25P02') then raise; end if;
          insert into p381_priv.omitido (tabla, columna, pk, motivo, detalle)
          values (f, '*', pkx, 'error_regla_base', sqlstate || ': ' || left(sqlerrm, 300))
          on conflict (tabla, columna, pk, motivo) do update set visto_en = now(), detalle = excluded.detalle;
        end;
      end loop;
    end;
  end loop;

  if trig_prov then execute 'alter table public.proveedores enable trigger trg_p63_costos_proveedores'; end if;

  -- Huellas DESPUÉS y comparación: nada que no sea un nombre pudo cambiar; nada congelado pudo cambiar.
  for t in select * from p381_tmp_huella loop
    despues := p381_priv.huella(t.tabla, case when t.tipo = 'congelada' then 'completa' else 'nombres' end);
    ok := (t.antes ->> 'huella') is not distinct from (despues ->> 'huella') and (t.antes ->> 'filas') is not distinct from (despues ->> 'filas');
    insert into p381_priv.verificacion (tabla, tipo, filas_antes, filas_despues, huella_antes, huella_despues, ok)
    values (t.tabla, t.tipo, (t.antes ->> 'filas')::bigint, (despues ->> 'filas')::bigint, t.antes ->> 'huella', despues ->> 'huella', ok);
    if not ok then fallos := fallos || t.tabla; end if;
  end loop;
  if array_length(fallos, 1) is not null then
    raise exception 'M381_INTEGRIDAD: cambió algo que no es un nombre en %: se deshace toda la migración', array_to_string(fallos, ', ') using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_trigger where tgrelid = 'public.proveedores'::regclass and tgname = 'trg_p63_costos_proveedores' and tgenabled <> 'O') then
    raise exception 'M381_DISPARADOR: trg_p63_costos_proveedores no quedó activo';
  end if;

  select count(*) into n_cambiadas from p381_priv.respaldo where aplicado_en = ahora;
  select count(*) into n_omitidas from p381_priv.omitido where visto_en >= ahora;
  select count(*) into n_errores from p381_priv.omitido where visto_en >= ahora and motivo = 'error_regla_base';
  return jsonb_build_object('celdas_cambiadas', n_cambiadas, 'celdas_omitidas', n_omitidas, 'errores_de_regla', n_errores, 'firmadas_incluidas', firmadas);
end $$;

do $$
declare r text;
begin
  execute 'revoke all on all functions in schema p381_priv from public';
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on all functions in schema p381_priv from %I', r); end if;
  end loop;
end $$;

-- Ejecución: devuelve un resumen (celdas cambiadas / omitidas / errores). Las celdas omitidas y su motivo quedan en p381_priv.omitido.
select p381_priv.aplicar();

commit;

-- Resumen de esta ejecución (el veredicto completo lo da postcheck_381).
select (select count(*) from p381_priv.respaldo where restaurado_en is null) as celdas_respaldadas_vigentes,
       (select count(*) from p381_priv.omitido) as celdas_omitidas,
       (select count(*) from p381_priv.omitido where motivo = 'error_regla_base') as omitidas_por_error_de_regla,
       (select count(*) from p381_priv.verificacion where aplicado_en = (select max(aplicado_en) from p381_priv.verificacion) and not ok) as huellas_distintas;
