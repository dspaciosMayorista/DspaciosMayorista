-- ROLLBACK 381 · devuelve los nombres que la 381 convirtió a su valor original. NO borra el respaldo (queda como evidencia: se retira con purge_respaldo_381_*.sql).
--
-- REGLAS (todas dentro de UNA transacción; si una verificación interna falla no se cambia nada):
--   · Solo restaura las celdas que están en p381_priv.respaldo con restaurado_en IS NULL — nada más. Cada celda se identifica por tabla + columna + (ruta JSON) + llave primaria.
--   · Solo pisa una celda si su valor ACTUAL sigue siendo exactamente el valor que escribió la 381 (valor_nuevo). Si alguien la editó después, la celda se RECHAZA: no se toca, queda
--     marcada rollback_estado = 'rechazado_editado_despues' y se informa en el resumen final. Tampoco restaura si la fila ya no existe.
--   · PROTECCIONES ADQUIRIDAS DESPUÉS DE LA 381 (R380-1): antes de restaurar una celda se vuelve a evaluar, sobre el estado actual, la MISMA exclusión que usa la 381 (cuenta de cobro aceptada, oferta #63
--     aceptada, factura emitida: columna «excl» de p381_priv.inventario()). Si hoy la fila está atada a una de ellas, la celda NO se restaura: queda con su valor en mayúsculas (el que ya
--     usan la firma, la oferta o la factura) y se marca rollback_estado = 'rechazado_protegido' con el motivo; el resumen final las lista aparte. Restaurar el nombre antiguo dejaría el
--     nombre vivo distinto del congelado (la cuenta de cobro exigiría volver a firmarse; la factura emitida cambiaría de cliente). Esto incluye las celdas que se hayan convertido a propósito
--     con p381.incluir_firmadas = 'SI': su rollback es manual y posterior a una revisión.
--   · Concurrencia: exige el guarda 380 (una aceptación preparada con nombres anteriores se RECHAZA al insertarse, con «reintenta»; no queda registrada). El rollback toma SHARE sobre las tablas del inventario Y las congeladas (cuenta_cobro_aceptaciones, p63_aceptacion…) antes de evaluar nada. Una firma/aceptación/factura en
--     curso termina primero (el rollback espera hasta lock_timeout y, si no puede, aborta sin cambiar nada) y el rollback la VE; una nueva espera a que el rollback termine. Además compara, antes y
--     después, una huella de TODAS las filas hoy protegidas: si algún nombre protegido cambió, aborta (ROLLBACK_381_PROTEGIDAS). No se da por bueno que las huellas de las tablas congeladas
--     demuestren coherencia con los nombres vivos: esta comparación es sobre los nombres vivos de las filas protegidas.
--   · No toca ninguna otra columna ni fila. Las huellas «todo menos los nombres» y las de las tablas congeladas deben ser iguales antes y después del rollback, o aborta.
--   · Repetible: una segunda ejecución solo reintenta las celdas que quedaron rechazadas.
--   · Tras el rollback se puede volver a aplicar la 381 (vuelve a respaldar y convertir).
-- Ejecutar COMPLETO en el editor SQL del mismo ambiente. Termina con un resumen por tabla.

begin;
set local lock_timeout = '15s';
set local statement_timeout = '900s';

do $$
declare
  r record; n int; congel text[] := p381_priv.congeladas(); tablas text[]; f text; t record; despues jsonb; fallos text[] := '{}'; ident jsonb; trig_prov boolean := false;
  sql text; ok boolean; s record; prot boolean; protb jsonb := '{}'::jsonb; prota jsonb := '{}'::jsonb; hx text; nprot bigint := 0;
begin
  if to_regclass('p381_priv.respaldo') is null then raise exception 'ROLLBACK_381: no existe p381_priv.respaldo (la 381 no está aplicada)'; end if;
  if not exists (select 1 from pg_trigger where tgrelid = to_regclass('public.cuenta_cobro_aceptaciones') and tgname = 'trg_cuenta_cobro_nombres_vigentes' and tgenabled = 'O' and not tgisinternal) then
    raise exception 'ROLLBACK_381_REQUIERE_380: el guarda 380 (nombres vigentes en la aceptación de cuenta de cobro) no está activo; no se deshace nada sin él';
  end if;
  select coalesce(jsonb_object_agg(numero_contrato, contrato_uid::text), '{}'::jsonb) into ident from public.ventas where nacio_de_reuso is true;
  perform set_config('app.identidades', ident::text, true);
  select array_agg(distinct tabla order by tabla) into tablas from p381_priv.inventario();
  foreach f in array tablas || congel loop
    if to_regclass('public.' || quote_ident(f)) is not null then execute format('lock table public.%I in share mode', f); end if;
  end loop;

  create temp table p381_tmp_huella_rb (tabla text, tipo text, antes jsonb) on commit drop;
  foreach f in array tablas loop insert into p381_tmp_huella_rb values (f, 'no_nombres', p381_priv.huella(f, 'nombres')); end loop;
  foreach f in array congel loop insert into p381_tmp_huella_rb values (f, 'congelada', p381_priv.huella(f, 'completa')); end loop;

  select exists (select 1 from pg_trigger where tgrelid = 'public.proveedores'::regclass and tgname = 'trg_p63_costos_proveedores' and tgenabled = 'O') into trig_prov;
  if trig_prov then execute 'alter table public.proveedores disable trigger trg_p63_costos_proveedores'; end if;

  -- Huella de los nombres de TODAS las filas hoy protegidas (firmada / oferta #63 / factura): no pueden cambiar durante el rollback.
  for s in select tabla, columna, excl from p381_priv.inventario() where excl is not null and ruta is null loop
    continue when to_regclass('public.' || quote_ident(s.tabla)) is null;
    execute format('select md5(coalesce(string_agg((%s)::text || %L || coalesce(t.%I::text, %L), %L order by (%s)::text), %L)) from public.%I t where (%s)',
                   p381_priv.plan(s.tabla, false) ->> 'pkj', '|', s.columna, '~null~', E'\n', p381_priv.plan(s.tabla, false) ->> 'pkj', '', s.tabla, s.excl) into hx;
    protb := protb || jsonb_build_object(s.tabla || '.' || s.columna, hx);
  end loop;

  for r in select * from p381_priv.respaldo where restaurado_en is null order by id loop
    begin
      -- ¿La fila quedó atada, DESPUÉS de la 381, a una firma, oferta #63 o factura? Misma exclusión que la 381, sobre el estado actual (las tablas siguen bloqueadas).
      select i.excl, i.motivo into s from p381_priv.inventario() i where i.tabla = r.tabla and i.columna = r.columna and i.ruta is not distinct from r.ruta and i.excl is not null;
      if s.excl is not null then
        execute format('select coalesce(bool_or(%s), false) from public.%I t where %s', s.excl, r.tabla, p381_priv.pk_cond(r.tabla, 't', '$1')) into prot using r.pk;
        if prot then
          update p381_priv.respaldo set rollback_estado = 'rechazado_protegido', rollback_detalle = 'protegida (' || s.motivo || '): el nombre en mayúsculas ya lo usa un registro firmado, aceptado o emitido; no se restaura' where id = r.id;
          nprot := nprot + 1;
          continue;
        end if;
      end if;
      if r.ruta is null then
        sql := format('update public.%1$I t set %2$I = $1 where %3$s and t.%2$I is not distinct from $2', r.tabla, r.columna, p381_priv.pk_cond(r.tabla, 't', '$3'));
        execute sql using r.valor_original, r.valor_nuevo, r.pk;
      else
        sql := format('update public.%1$I t set %2$I = jsonb_set(t.%2$I, $4, to_jsonb($1::text)) where %3$s and (t.%2$I #>> $4) is not distinct from $2', r.tabla, r.columna, p381_priv.pk_cond(r.tabla, 't', '$3'));
        execute sql using r.valor_original, r.valor_nuevo, r.pk, r.ruta;
      end if;
      get diagnostics n = row_count;
      if n = 1 then
        update p381_priv.respaldo set restaurado_en = now(), rollback_estado = 'restaurado', rollback_detalle = null where id = r.id;
      else
        update p381_priv.respaldo set rollback_estado = 'rechazado_editado_despues', rollback_detalle = 'el valor actual ya no es el que escribió la 381 (o la fila no existe)' where id = r.id;
      end if;
    exception when others then
      if sqlstate in ('55P03', '40P01', '57014', '40001', '25P02') then raise; end if;
      update p381_priv.respaldo set rollback_estado = 'rechazado_error', rollback_detalle = sqlstate || ': ' || left(sqlerrm, 300) where id = r.id;
    end;
  end loop;

  if trig_prov then execute 'alter table public.proveedores enable trigger trg_p63_costos_proveedores'; end if;

  -- Defensa en profundidad: ningún nombre de una fila protegida pudo cambiar (comparación sobre los nombres VIVOS, no sobre las huellas de las tablas congeladas).
  for s in select tabla, columna, excl from p381_priv.inventario() where excl is not null and ruta is null loop
    continue when to_regclass('public.' || quote_ident(s.tabla)) is null;
    execute format('select md5(coalesce(string_agg((%s)::text || %L || coalesce(t.%I::text, %L), %L order by (%s)::text), %L)) from public.%I t where (%s)',
                   p381_priv.plan(s.tabla, false) ->> 'pkj', '|', s.columna, '~null~', E'\n', p381_priv.plan(s.tabla, false) ->> 'pkj', '', s.tabla, s.excl) into hx;
    prota := prota || jsonb_build_object(s.tabla || '.' || s.columna, hx);
  end loop;
  if prota is distinct from protb then
    raise exception 'ROLLBACK_381_PROTEGIDAS: cambió el nombre de una fila atada a una firma, oferta #63 o factura: se deshace el rollback' using errcode = 'P0001';
  end if;

  for t in select * from p381_tmp_huella_rb loop
    despues := p381_priv.huella(t.tabla, case when t.tipo = 'congelada' then 'completa' else 'nombres' end);
    ok := (t.antes ->> 'huella') is not distinct from (despues ->> 'huella') and (t.antes ->> 'filas') is not distinct from (despues ->> 'filas');
    if not ok then fallos := fallos || t.tabla; end if;
  end loop;
  if array_length(fallos, 1) is not null then
    raise exception 'ROLLBACK_381_INTEGRIDAD: cambió algo que no es un nombre en %: se deshace el rollback', array_to_string(fallos, ', ') using errcode = 'P0001';
  end if;
end $$;

commit;

-- Resumen del rollback (por tabla): celdas restauradas, rechazadas por edición posterior, BLOQUEADAS por una protección adquirida después de la 381 y rechazadas por error de una regla de la base.
select coalesce(tabla, 'TOTAL') as tabla,
       count(*) filter (where rollback_estado = 'restaurado') as restauradas,
       count(*) filter (where rollback_estado = 'rechazado_editado_despues') as rechazadas_editadas_despues,
       count(*) filter (where rollback_estado = 'rechazado_protegido') as bloqueadas_por_proteccion,
       count(*) filter (where rollback_estado = 'rechazado_error') as rechazadas_por_error,
       count(*) filter (where restaurado_en is null and rollback_estado is null) as sin_intentar
from p381_priv.respaldo
group by rollup (tabla)
order by tabla nulls last;

-- Restauraciones BLOQUEADAS por protección (informe explícito): qué celdas quedaron en mayúsculas y por qué. No muestra nombres; `ejemplos_pk` identifica la fila.
select tabla, columna, rollback_detalle as motivo, count(*) as celdas, (array_agg(pk order by id))[1:5] as ejemplos_pk
from p381_priv.respaldo
where rollback_estado = 'rechazado_protegido' and restaurado_en is null
group by tabla, columna, rollback_detalle
order by tabla, columna;

-- Después del rollback (y siempre que se quiera) ejecuta verify_firmas_vs_nombres_381_*.sql: comprueba que los nombres VIVOS siguen coincidiendo con los congelados en las cuentas de cobro aceptadas.
