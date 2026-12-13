-- ─────────────────────────────────────────────────────────────────────────
-- LIMPIEZA DE LA SEMILLA 461 — EXPLÍCITAMENTE DESTRUCTIVA y SEPARADA de la inicialización.
-- Solo para la base de revisión/local donde corrió seed_461_comision_programa.sql. Nunca producción.
--
-- QUÉ BORRA (únicamente lo que se PRUEBA propio; un nombre igual NO es prueba):
--   · las filas raíz que figuran en public.seed_461_registro (aliados 46101/46102, proveedor 46101, programas 46101-46109,
--     contratos DTM-946101/946102) y lo que cuelga de los programas registrados (itinerario, salidas, categorías, precios);
--   · los contratos que nacieron de reservar ESOS programas, pero SOLO con procedencia relacional persistida: una fila de
--     aliados_b2b (o de contrato_programa_estancia) cuyo programa_id es un programa REGISTRADO — y todo lo que cuelga de ese contrato;
--   · las cuentas sintéticas (auth.users/usuarios) SOLO si cambias borrar_cuentas a 'on' Y figuran en el registro.
-- QUÉ NO BORRA: todo contrato sin esa procedencia, aunque se llame igual que un programa de la semilla o su cliente diga «[461]»
--   (p. ej. una reserva interna B2C sin fila de comisión): se lista como AMBIGUO y se deja intacto, con todo lo que cuelga de él.
--   Tampoco un aliado o proveedor registrado que siga referenciado por algo ajeno (se lista y se conserva), ni cuentas de Auth por defecto.
--
-- USO EN DOS PASOS:
--   1) Pega el script tal cual: modo SIMULACIÓN (ejecutar = 'off'). Muestra lo que borraría, lo AMBIGUO y lo protegido; no cambia nada.
--   2) Si la lista es exactamente lo tuyo, cambia ejecutar a 'on' y vuelve a pegarlo. Lo ambiguo se borra a mano, si lo decides tú.
-- ─────────────────────────────────────────────────────────────────────────
begin;
select set_config('seed461.ejecutar',       'off', true);   -- ► 'on' para borrar de verdad
select set_config('seed461.borrar_cuentas', 'off', true);   -- ► 'on' para borrar también las cuentas sintéticas registradas

do $$
declare
  v_ejecutar boolean := current_setting('seed461.ejecutar', true) = 'on';
  v_cuentas  boolean := current_setting('seed461.borrar_cuentas', true) = 'on';
  v_prog     bigint[];
  v_nombres  text[];
  v_propios  text[];      -- contratos con procedencia probada
  v_extra    text[];
  v_ambig    text[];      -- contratos que parecen de la semilla pero no tienen procedencia: NO se tocan
  v_ali_ok   text[]; v_ali_no text[]; v_prov_ok text[]; v_prov_no text[];
  v_reg_ventas text[];
  n bigint;
  t text;
begin
  if to_regclass('public.seed_461_registro') is null then
    raise exception 'No existe public.seed_461_registro: esta base no tiene una semilla 461 registrada. No se borra nada.';
  end if;
  select coalesce(array_agg(pk::bigint), '{}') into v_prog from public.seed_461_registro where tabla = 'programas';
  select coalesce(array_agg(nombre), '{}') into v_nombres from public.programas where id = any (v_prog);
  select coalesce(array_agg(pk), '{}') into v_reg_ventas from public.seed_461_registro where tabla = 'ventas';

  -- Procedencia PROBADA: clave primaria registrada, o una fila persistida que apunta por id a un programa registrado.
  select coalesce(array_agg(distinct numero_contrato), '{}') into v_propios from (
    select unnest(v_reg_ventas) as numero_contrato
    union select numero_contrato from public.aliados_b2b where programa_id = any (v_prog)
  ) q;
  if to_regclass('public.contrato_programa_estancia') is not null then
    execute 'select coalesce(array_agg(distinct numero_contrato), ''{}'') from public.contrato_programa_estancia where programa_id = any ($1)' into v_extra using v_prog;
    v_propios := array(select distinct unnest(v_propios || v_extra));
  end if;
  -- Ambiguos: lo que SOLO se parece (mismo nombre de programa o cliente [461]) y no tiene procedencia. Se informan; no se tocan.
  select coalesce(array_agg(numero_contrato order by numero_contrato), '{}') into v_ambig
    from public.ventas v
   where (v.plan_nombre = any (v_nombres) or v.plan_nombre like '[461]%' or v.cliente like '[461]%')
     and not (v.numero_contrato = any (v_propios));

  raise notice 'MODO: %', case when v_ejecutar then 'EJECUCIÓN (se borra)' else 'SIMULACIÓN (no se borra nada)' end;
  raise notice 'Contratos PROPIOS (procedencia probada): %', coalesce(nullif(array_to_string(v_propios, ', '), ''), '—');
  raise notice 'Contratos AMBIGUOS (mismo nombre / cliente [461] pero SIN procedencia): NO se tocan ni nada de lo que cuelga de ellos → %', coalesce(nullif(array_to_string(v_ambig, ', '), ''), '—');

  for t in select x from unnest(array['avisos', 'contrato_obligaciones_previstas', 'cuentas_por_pagar', 'aliados_b2b', 'contrato_pasajeros', 'contrato_items', 'contrato_programa_estancia', 'ventas']) x where to_regclass('public.' || x) is not null loop
    execute format('select count(*) from public.%I where numero_contrato = any ($1)', t) into n using v_propios;
    raise notice '  % : % fila(s)', t, n;
    if v_ejecutar and n > 0 then execute format('delete from public.%I where numero_contrato = any ($1)', t) using v_propios; end if;
  end loop;
  select count(*) into n from public.programa_precios where categoria_id in (select id from public.programa_categorias where programa_id = any (v_prog));
  raise notice '  programa_precios : % fila(s)', n;
  if v_ejecutar then delete from public.programa_precios where categoria_id in (select id from public.programa_categorias where programa_id = any (v_prog)); end if;
  for t in select unnest(array['programa_categorias', 'programa_salidas', 'programa_dias']) loop
    execute format('select count(*) from public.%I where programa_id = any ($1)', t) into n using v_prog;
    raise notice '  % : % fila(s)', t, n;
    if v_ejecutar and n > 0 then execute format('delete from public.%I where programa_id = any ($1)', t) using v_prog; end if;
  end loop;
  select count(*) into n from public.programas where id = any (v_prog);
  raise notice '  programas : % fila(s)', n;
  if v_ejecutar then delete from public.programas where id = any (v_prog); end if;

  -- Aliados y proveedor: solo se borran si NADA ajeno los referencia (no se anula ni se reasigna ninguna referencia ajena).
  select coalesce(array_agg(pk) filter (where not (
      exists (select 1 from public.ventas v where v.aliado_id::text = r.pk and not (v.numero_contrato = any (v_propios)))
   or exists (select 1 from public.aliados_b2b b where b.aliado_id::text = r.pk and not (b.numero_contrato = any (v_propios)))
   or exists (select 1 from public.usuarios u where u.aliado_id::text = r.pk and not exists (select 1 from public.seed_461_registro g where g.tabla = 'usuarios' and g.pk = u.id::text)))), '{}'),
    coalesce(array_agg(pk) filter (where
      exists (select 1 from public.ventas v where v.aliado_id::text = r.pk and not (v.numero_contrato = any (v_propios)))
   or exists (select 1 from public.aliados_b2b b where b.aliado_id::text = r.pk and not (b.numero_contrato = any (v_propios)))
   or exists (select 1 from public.usuarios u where u.aliado_id::text = r.pk and not exists (select 1 from public.seed_461_registro g where g.tabla = 'usuarios' and g.pk = u.id::text))), '{}')
    into v_ali_ok, v_ali_no from public.seed_461_registro r where r.tabla = 'aliados';
  select coalesce(array_agg(pk) filter (where not exists (select 1 from public.programas p where p.proveedor_id::text = r.pk)), '{}'),
         coalesce(array_agg(pk) filter (where exists (select 1 from public.programas p where p.proveedor_id::text = r.pk)), '{}')
    into v_prov_ok, v_prov_no from public.seed_461_registro r where r.tabla = 'proveedores';
  raise notice '  aliados : % se borran (%), % se CONSERVAN por tener referencias ajenas (%)', cardinality(v_ali_ok), array_to_string(v_ali_ok, ','), cardinality(v_ali_no), coalesce(nullif(array_to_string(v_ali_no, ','), ''), '—');
  raise notice '  proveedores : % se borran (%), % se CONSERVAN por tener programas ajenos (%)', cardinality(v_prov_ok), array_to_string(v_prov_ok, ','), cardinality(v_prov_no), coalesce(nullif(array_to_string(v_prov_no, ','), ''), '—');
  if v_ejecutar then
    delete from public.aliados where id::text = any (v_ali_ok);
    delete from public.proveedores where id::text = any (v_prov_ok);
  end if;

  select count(*) into n from public.seed_461_registro where tabla = 'auth.users';
  raise notice '  cuentas sintéticas registradas : % (borrar_cuentas = %)', n, case when v_cuentas then 'on' else 'off' end;
  if v_ejecutar and v_cuentas and n > 0 then
    delete from public.usuarios where id::text in (select pk from public.seed_461_registro where tabla = 'usuarios');
    if to_regclass('auth.identities') is not null then
      execute 'delete from auth.identities where user_id::text in (select pk from public.seed_461_registro where tabla = ''auth.users'')';
    end if;
    delete from auth.users where id::text in (select pk from public.seed_461_registro where tabla = 'auth.users');
    delete from public.seed_461_registro where tabla in ('auth.users', 'usuarios');
  end if;
  if v_ejecutar then
    -- el registro solo pierde lo que de verdad se borró: lo conservado por referencias ajenas sigue registrado
    delete from public.seed_461_registro where (tabla = 'programas') or (tabla = 'ventas' and pk = any (v_propios))
       or (tabla = 'aliados' and pk = any (v_ali_ok)) or (tabla = 'proveedores' and pk = any (v_prov_ok)) or tabla = 'semilla';
    if not exists (select 1 from public.seed_461_registro) then drop table public.seed_461_registro; end if;
  end if;
end $$;
commit;
select 'Limpieza 461 terminada. Si estaba en SIMULACIÓN no se borró nada: revisa los avisos (NOTICE) —propios, AMBIGUOS y conservados— y repite con ejecutar = on.' as resultado;
