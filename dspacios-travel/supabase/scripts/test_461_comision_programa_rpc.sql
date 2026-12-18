-- ─────────────────────────────────────────────────────────────────────────
-- BATERÍA SQL · PR #461 · RPC de comisión B2B de Programas (355 + 361).
-- SOLO bases desechables. UNA transacción que termina en ROLLBACK.
-- Corre las funciones REALES de la cadena de migraciones (no simuladas), llamándolas
-- como `service_role` SIN JWT de sesión: el mismo modelo de identidad del servidor
-- (el actor viaja en `p_actor`, `auth.uid()` es NULL).
--
-- Uso: psql -X -q -v ON_ERROR_STOP=1 -f test_461_comision_programa_rpc.sql   (base con 001-360 [+361])
-- Cierre esperado con la 361: "TEST 461 SQL: TODO OK". Sin la 361 las pruebas marcadas [361] FALLAN a propósito
-- (reproducen los hallazgos: agencia ajena y base ausente); el resto pasa con la 355 sola.
-- ─────────────────────────────────────────────────────────────────────────
begin;

create schema t461;
create table t461.res (nombre text, ok boolean, detalle text);
create function t461.afirma(p_nombre text, p_ok boolean, p_detalle text default null) returns void
language plpgsql as $$
begin
  insert into t461.res values (p_nombre, coalesce(p_ok, false), p_detalle);
  if coalesce(p_ok, false) then raise notice 'OK    %', p_nombre;
  else raise notice 'FALLO % -- %', p_nombre, coalesce(p_detalle, ''); end if;
end $$;

-- ── A · fixtures ─────────────────────────────────────────────────────────
insert into auth.users(id, email) values
 ('46100000-0000-0000-0000-000000000001', 'sup@t461.test'),
 ('46100000-0000-0000-0000-000000000002', 'adm.may@t461.test'),
 ('46100000-0000-0000-0000-000000000003', 'adm.min@t461.test'),
 ('46100000-0000-0000-0000-000000000004', 'ope.may@t461.test'),
 ('46100000-0000-0000-0000-000000000005', 'ven.may@t461.test'),
 ('46100000-0000-0000-0000-000000000006', 'ina.may@t461.test'),
 ('46100000-0000-0000-0000-000000000007', 'agencia1@t461.test'),
 ('46100000-0000-0000-0000-000000000008', 'agencia2@t461.test'),
 ('46100000-0000-0000-0000-000000000009', 'freel1@t461.test'),
 ('46100000-0000-0000-0000-000000000010', 'ger.may@t461.test'),
 ('46100000-0000-0000-0000-000000000011', 'ger.min@t461.test');
insert into public.aliados(id, nombre, tipo) values (9001, 'Agencia 461 Uno', 'agencia'), (9002, 'Agencia 461 Dos', 'agencia'), (9003, 'Freelance 461', 'freelance');
update public.usuarios u set nombre = v.n, rol = v.r::rol_usuario, tenant = v.t, activo = v.a, aliado_id = v.al
  from (values
    ('46100000-0000-0000-0000-000000000001'::uuid, 'Super 461',  'superadmin',    'mayorista', true,  null::bigint),
    ('46100000-0000-0000-0000-000000000002'::uuid, 'Adm May',    'administracion','mayorista', true,  null),
    ('46100000-0000-0000-0000-000000000003'::uuid, 'Adm Min',    'administracion','minorista', true,  null),
    ('46100000-0000-0000-0000-000000000004'::uuid, 'Ope May',    'operaciones',   'mayorista', true,  null),
    ('46100000-0000-0000-0000-000000000005'::uuid, 'Ven May',    'venta',         'mayorista', true,  null),
    ('46100000-0000-0000-0000-000000000006'::uuid, 'Ina May',    'administracion','mayorista', false, null),
    ('46100000-0000-0000-0000-000000000007'::uuid, 'Agencia 1',  'agencia',       'mayorista', true,  9001),
    ('46100000-0000-0000-0000-000000000008'::uuid, 'Agencia 2',  'agencia',       'mayorista', true,  9002),
    ('46100000-0000-0000-0000-000000000009'::uuid, 'Freel 1',    'freelance',     'mayorista', true,  9003),
    ('46100000-0000-0000-0000-000000000010'::uuid, 'Ger May',    'gerencia',      'mayorista', true,  null),
    ('46100000-0000-0000-0000-000000000011'::uuid, 'Ger Min',    'gerencia',      'minorista', true,  null)
  ) v(id, n, r, t, a, al) where u.id = v.id;

-- 9001 COP 10%·0,5 · 9002 USD 10%·0,5 · 9003 sin % (no matriz) · 9004 sin % (matriz) · 9005 0% explícito · 9006 COP 12%·0,6 matriz pvp_proveedor
insert into public.programas(id, nombre, moneda, modo_precio, regla_comisionable_pct_comision, pct_participacion_b2b) values
 (9001, 'P461 COP salida',        'COP', 'salida',    10,   0.5),
 (9002, 'P461 USD salida',        'USD', 'salida',    10,   0.5),
 (9003, 'P461 sin % (salida)',    'COP', 'salida',    null, 0.5),
 (9004, 'P461 matriz sin %',      'COP', 'categoria', null, 0.5),
 (9005, 'P461 0% explícito',      'COP', 'salida',    0,    0.5),
 (9006, 'P461 matriz con %',      'COP', 'categoria', 12,   0.6);

-- Helper: llama la RPC como service_role SIN JWT (auth.uid() NULL) y devuelve jsonb {resultado} o {err, msg}.
create function t461.rpc(p_actor uuid, p_tenant text, p_prog bigint, p_aliado bigint, p_base numeric, p_moneda text,
                         p_mon_conf text, p_imp_conf numeric, p_modo text, p_pvp numeric) returns jsonb
language plpgsql as $$
declare
  r jsonb; v_tipo text;
begin
  select tipo into v_tipo from public.aliados where id = p_aliado;
  perform set_config('role', 'service_role', true);
  begin
    r := public.programa_crear_venta_b2b_atomica(p_tenant, p_actor, p_prog, p_aliado, p_base, p_moneda, p_mon_conf, p_imp_conf, p_modo, p_pvp,
      jsonb_build_object('contrato_uid', gen_random_uuid(), 'cliente', 'Cliente 461', 'destino', 'Destino 461', 'fecha_salida', '2027-03-01',
        'pax', 2, 'hotel', 'Hotel 461', 'canal', 'B2B', 'tipo_asesor', coalesce(v_tipo, 'agencia'),
        'agencia_nombre', case when v_tipo = 'agencia' then 'Agencia 461' end, 'freelance_nombre', case when v_tipo = 'freelance' then 'Freelance 461' end));
  exception when others then
    perform set_config('role', 'postgres', true); reset role;
    return jsonb_build_object('err', sqlstate, 'msg', sqlerrm);
  end;
  reset role;
  return r;
end $$;

create function t461.n_ventas() returns bigint language sql as $$ select count(*) from public.ventas $$;
create function t461.n_com() returns bigint language sql as $$ select count(*) from public.aliados_b2b $$;
create function t461.seq() returns bigint language sql as $$ select (case when is_called then last_value else last_value - 1 end) from public.contrato_seq_mayorista $$;

create temp table t461_ids (k text primary key, v uuid);
insert into t461_ids values
 ('sup','46100000-0000-0000-0000-000000000001'),('admmay','46100000-0000-0000-0000-000000000002'),('admmin','46100000-0000-0000-0000-000000000003'),
 ('opemay','46100000-0000-0000-0000-000000000004'),('venmay','46100000-0000-0000-0000-000000000005'),('inamay','46100000-0000-0000-0000-000000000006'),
 ('ag1','46100000-0000-0000-0000-000000000007'),('ag2','46100000-0000-0000-0000-000000000008'),('fl1','46100000-0000-0000-0000-000000000009'),
 ('germay','46100000-0000-0000-0000-000000000010'),('germin','46100000-0000-0000-0000-000000000011');
create function t461.u(k text) returns uuid language sql as $$ select v from t461_ids where k = $1 $$;
grant usage on schema t461 to public; grant execute on all functions in schema t461 to public; grant select on t461_ids to public;

select t461.afirma('A  fixtures: 11 usuarios, 3 aliados, 6 programas',
  (select count(*) from public.usuarios where id::text like '46100000%') = 11 and (select count(*) from public.programas where id between 9001 and 9006) = 6);
select t461.afirma('A  modelo de identidad: auth.uid() es NULL sin JWT y mi_rol() es NULL (la RPC corre sin sesión)',
  auth.uid() is null and public.mi_rol() is null);

-- ── B · ACL: solo service_role ejecuta ───────────────────────────────────
select t461.afirma('B1 ACL atómica: service_role sí; authenticated y anon no',
  has_function_privilege('service_role', 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)', 'execute'));
select t461.afirma('B2 ACL registrar: service_role sí; authenticated y anon no',
  has_function_privilege('service_role', 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)', 'execute')
  and not has_function_privilege('authenticated', 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)', 'execute')
  and not has_function_privilege('anon', 'public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric)', 'execute'));
do $$
declare v_err text;
begin
  perform set_config('role', 'authenticated', true);
  begin
    perform public.programa_crear_venta_b2b_atomica('mayorista', t461.u('admmay'), 9001, 9001, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000, '{}'::jsonb);
    v_err := 'SIN ERROR';
  exception when others then v_err := sqlstate; end;
  reset role;
  perform t461.afirma('B3 llamada REAL como authenticated (con un actor válido) -> 42501 permiso denegado', v_err = '42501', v_err);
  perform set_config('role', 'anon', true);
  begin
    perform public.registrar_comision_b2b_programa('DTM-0001', t461.u('admmay'), 9001, 9001, 1000000, 10, 0.5, 50000);
    v_err := 'SIN ERROR';
  exception when others then v_err := sqlstate; end;
  reset role;
  perform t461.afirma('B4 llamada REAL como anon a registrar -> 42501', v_err = '42501', v_err);
end $$;

-- ── C · actores PERMITIDOS: cada rol interno de la agencia correcta, superadmin, y el aliado propio ─
do $$
declare
  k text; rec jsonb; v_num text; v_v record; v_c record; i int := 0;
begin
  foreach k in array array['sup','admmay','opemay','venmay','germay'] loop
    rec := t461.rpc(t461.u(k), 'mayorista', 9001, 9001, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
    v_num := rec->>'numero';
    select * into v_v from public.ventas where numero_contrato = v_num;
    select * into v_c from public.aliados_b2b where numero_contrato = v_num;
    perform t461.afirma('C1 actor permitido ' || k || ': ok, venta y comisión creadas con el importe correcto',
      (rec->>'ok')::boolean and v_v.tenant = 'mayorista' and v_v.precio_venta = 1200000 and v_v.comision_b2b = 50000 and v_v.comision_estado = 'pendiente'
      and v_c.comision_valor = 50000 and v_c.base_comision = 1000000 and v_c.programa_pct_proveedor = 10 and v_c.programa_pct_participacion = 0.5 and v_c.estado = 'pendiente' and v_c.tenant = 'mayorista',
      rec::text);
  end loop;
  rec := t461.rpc(t461.u('ag1'), 'mayorista', 9001, 9001, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
  perform t461.afirma('C2 aliado agencia sobre SU propio aliado: permitido', (rec->>'ok')::boolean, rec::text);
  rec := t461.rpc(t461.u('fl1'), 'mayorista', 9001, 9003, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
  perform t461.afirma('C3 aliado freelance sobre SU propio aliado: permitido (tipo_asesor freelance)', (rec->>'ok')::boolean and (select tipo_asesor from public.ventas where numero_contrato = rec->>'numero') = 'freelance', rec::text);
  -- superadmin en la agencia minorista (alcance global)
  rec := t461.rpc(t461.u('sup'), 'minorista', 9001, 9001, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
  perform t461.afirma('C4 superadmin tiene alcance global: también numera en minorista (número MIN-)', (rec->>'ok')::boolean and (rec->>'numero') like 'MIN-%' and (select tenant from public.ventas where numero_contrato = rec->>'numero') = 'minorista', rec::text);
  rec := t461.rpc(t461.u('admmin'), 'minorista', 9001, 9001, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
  perform t461.afirma('C5 administración minorista sobre SU agencia: permitido', (rec->>'ok')::boolean and (select tenant from public.aliados_b2b where numero_contrato = rec->>'numero') = 'minorista', rec::text);
end $$;

-- NETO y USD
do $$
declare rec jsonb; v_v record; v_c record;
begin
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, 1000000, 'COP', 'COP', 50000, 'neta', 1200000);
  select * into v_v from public.ventas where numero_contrato = rec->>'numero';
  select * into v_c from public.aliados_b2b where numero_contrato = rec->>'numero';
  perform t461.afirma('C6 COP NETO: precio = PVP - comisión (1.150.000), comisión descontada, aliados_b2b pagada y descontada_en_precio',
    (rec->>'ok')::boolean and v_v.precio_venta = 1150000 and v_v.comision_estado = 'descontada' and v_v.modo_compra = 'neta' and v_c.estado = 'pagada' and v_c.descontada_en_precio, rec::text);
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9002, 9001, 1000.00, 'USD', 'USD', 50.00, 'comisionable', 1250.00);
  select * into v_v from public.ventas where numero_contrato = rec->>'numero';
  perform t461.afirma('C7 USD PVP: comisión 50,00 con dos decimales, moneda USD, precio 1250,00',
    (rec->>'ok')::boolean and v_v.moneda = 'USD' and v_v.comision_b2b = 50.00 and v_v.precio_venta = 1250.00, rec::text);
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9002, 9001, 1000.00, 'USD', 'USD', 50.00, 'neta', 1250.00);
  select * into v_v from public.ventas where numero_contrato = rec->>'numero';
  perform t461.afirma('C8 USD NETO: precio 1200,00 (1250,00 - 50,00)', (rec->>'ok')::boolean and v_v.precio_venta = 1200.00 and v_v.comision_estado = 'descontada', rec::text);
end $$;

-- ── D · actores DENEGADOS: ninguna fila nueva, ningún número consumido ─────
do $$
declare
  v0 bigint; c0 bigint; s0 bigint; rec jsonb;
  casos text[][] := array[
    ['D1 [361] administración de OTRA agencia (minorista) sobre mayorista', 'admmin', 'mayorista', '9001'],
    ['D2 [361] gerencia de OTRA agencia (minorista) sobre mayorista',       'germin', 'mayorista', '9001'],
    ['D3 [361] administración mayorista sobre la agencia minorista',        'admmay', 'minorista', '9001'],
    ['D4 usuario INACTIVO',                                                  'inamay', 'mayorista', '9001'],
    ['D5 aliado agencia sobre el aliado de OTRA agencia',                    'ag1',    'mayorista', '9002']
  ];
  c text[];
begin
  foreach c slice 1 in array casos loop
    v0 := t461.n_ventas(); c0 := t461.n_com(); s0 := t461.seq();
    rec := t461.rpc(t461.u(c[2]), c[3], 9001, c[4]::bigint, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
    perform t461.afirma(c[1] || ' -> 42501, sin venta, sin comisión y sin consumir número',
      rec->>'err' = '42501' and t461.n_ventas() = v0 and t461.n_com() = c0 and t461.seq() = s0, rec::text);
  end loop;
  v0 := t461.n_ventas();
  rec := t461.rpc('46100000-0000-0000-0000-0000000000ff', 'mayorista', 9001, 9001, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
  perform t461.afirma('D6 actor INEXISTENTE -> 42501', rec->>'err' = '42501' and t461.n_ventas() = v0, rec::text);
  rec := t461.rpc(null, 'mayorista', 9001, 9001, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
  perform t461.afirma('D7 actor NULL -> 42501', rec->>'err' = '42501' and t461.n_ventas() = v0, rec::text);
end $$;

-- ── E · registrar_comision_b2b_programa llamada DIRECTA (identidad = p_actor, no la sesión) ──
do $$
declare
  rec jsonb; v_num text; v_err text; v_n bigint;
begin
  -- venta pendiente creada por mayorista, SIN comisión (se inserta directo para aislar la función)
  v_num := 'DTM-9461';
  insert into public.ventas(numero_contrato, cliente, tenant, tipo_asesor, aliado_id, moneda, precio_venta, financiero_estado, estado, canal, modo_compra)
    values (v_num, 'Cli E', 'mayorista', 'agencia', 9001, 'COP', 1200000, 'pendiente', 'pendiente', 'B2B', 'comisionable');
  perform set_config('role', 'service_role', true);
  begin
    perform public.registrar_comision_b2b_programa(v_num, t461.u('admmin'), 9001, 9001, 1000000, 10, 0.5, 50000);
    v_err := 'SIN ERROR';
  exception when others then v_err := sqlstate; end;
  reset role;
  select count(*) into v_n from public.aliados_b2b where numero_contrato = v_num;
  perform t461.afirma('E1 [361] registrar directo con un actor de OTRA agencia -> 42501 y sin fila (355: el helper de sesión devolvía NULL y no levantaba nada)', v_err = '42501' and v_n = 0, v_err || ' filas=' || v_n);

  perform set_config('role', 'service_role', true);
  begin
    perform public.registrar_comision_b2b_programa(v_num, t461.u('ag2'), 9001, 9001, 1000000, 10, 0.5, 50000);
    v_err := 'SIN ERROR';
  exception when others then v_err := sqlstate; end;
  reset role;
  perform t461.afirma('E2 [361] registrar directo por un aliado que NO es el aliado indicado -> 42501', v_err = '42501', v_err);

  perform set_config('role', 'service_role', true);
  begin
    perform public.registrar_comision_b2b_programa(v_num, t461.u('admmay'), 9001, 9001, 1000000, 10, 0.5, 49999);
    v_err := 'SIN ERROR';
  exception when others then v_err := sqlstate || ' ' || sqlerrm; end;
  reset role;
  perform t461.afirma('E3 importe que no coincide con el recalculado -> P0001 (defensa en profundidad)', v_err like 'P0001 %no coincide%', v_err);

  perform set_config('role', 'service_role', true);
  begin
    perform public.registrar_comision_b2b_programa(v_num, t461.u('admmay'), 9001, 9001, 1000000, 10, 0.5, 50000);
    v_err := 'OK';
  exception when others then v_err := sqlstate || ' ' || sqlerrm; end;
  reset role;
  select count(*) into v_n from public.aliados_b2b where numero_contrato = v_num;
  perform t461.afirma('E4 registrar directo con el actor correcto -> crea exactamente una comisión', v_err = 'OK' and v_n = 1, v_err);

  perform set_config('role', 'service_role', true);
  begin
    perform public.registrar_comision_b2b_programa(v_num, t461.u('admmay'), 9001, 9001, 1000000, 10, 0.5, 50000);
    v_err := 'SIN ERROR';
  exception when others then v_err := sqlstate; end;
  reset role;
  perform t461.afirma('E5 segunda comisión del mismo contrato -> 23505 (una sola por contrato)', v_err = '23505', v_err);

  update public.ventas set financiero_actualizado_en = now() - interval '10 minutes' where numero_contrato = v_num;
  delete from public.aliados_b2b where numero_contrato = v_num;
  perform set_config('role', 'service_role', true);
  begin
    perform public.registrar_comision_b2b_programa(v_num, t461.u('admmay'), 9001, 9001, 1000000, 10, 0.5, 50000);
    v_err := 'SIN ERROR';
  exception when others then v_err := sqlstate; end;
  reset role;
  perform t461.afirma('E6 contrato creado hace más de 5 minutos -> P0001: la comisión solo se registra mientras se crea el contrato', v_err = 'P0001', v_err);
end $$;

-- ── F · términos obsoletos: no numera, no crea, devuelve los valores frescos ─
do $$
declare v0 bigint; c0 bigint; s0 bigint; rec jsonb;
begin
  v0 := t461.n_ventas(); c0 := t461.n_com(); s0 := t461.seq();
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, 1000000, 'COP', 'COP', 49999, 'comisionable', 1200000);
  perform t461.afirma('F1 importe confirmado distinto -> ok:false con el importe vigente (50000); sin venta, comisión ni número consumido',
    (rec->>'ok')::boolean is false and (rec->>'importe')::numeric = 50000 and t461.n_ventas() = v0 and t461.n_com() = c0 and t461.seq() = s0, rec::text);
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, 1000000, 'COP', 'COP', null, 'comisionable', 1200000);
  perform t461.afirma('F2 sin importe confirmado -> ok:false', (rec->>'ok')::boolean is false and t461.n_ventas() = v0 and t461.seq() = s0, rec::text);
  -- cambio de participación entre la vista previa y el envío
  update public.programas set pct_participacion_b2b = 0.6 where id = 9001;
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
  perform t461.afirma('F3 la participación subió a 0,6 tras la confirmación -> ok:false con 60000; nada creado',
    (rec->>'ok')::boolean is false and (rec->>'importe')::numeric = 60000 and (rec->>'pct_participacion')::numeric = 0.6 and t461.n_ventas() = v0 and t461.seq() = s0, rec::text);
  update public.programas set pct_participacion_b2b = 0.5, regla_comisionable_pct_comision = 20 where id = 9001;
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
  perform t461.afirma('F4 el % del proveedor cambió 10 -> 20 tras la confirmación -> ok:false con 100000; nada creado',
    (rec->>'ok')::boolean is false and (rec->>'importe')::numeric = 100000 and (rec->>'pct_proveedor')::numeric = 20 and t461.n_ventas() = v0 and t461.seq() = s0, rec::text);
  update public.programas set regla_comisionable_pct_comision = 10 where id = 9001;
  -- moneda: COP 50 -> USD 50 con importe numéricamente igual
  update public.programas set moneda = 'USD' where id = 9001;
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, 1000000, 'USD', 'COP', 50000, 'comisionable', 1200000);
  perform t461.afirma('F5 la moneda del programa pasó de COP a USD tras la confirmación (importe numérico igual) -> ok:false; nada creado',
    (rec->>'ok')::boolean is false and rec->>'moneda' = 'USD' and t461.n_ventas() = v0 and t461.seq() = s0, rec::text);
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, 1000000, 'COP', 'USD', 50000, 'comisionable', 1200000);
  perform t461.afirma('F6 p_moneda (leída fresca por el servidor) distinta de la del programa -> ok:false', (rec->>'ok')::boolean is false and t461.n_ventas() = v0, rec::text);
  update public.programas set moneda = 'COP' where id = 9001;
end $$;

-- ── G · tres estados del % del proveedor ─────────────────────────────────
do $$
declare rec jsonb; v_c record; v_av bigint; v0 bigint;
begin
  v0 := t461.n_ventas();
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9003, 9001, 1000000, 'COP', 'COP', 0, 'comisionable', 1200000);
  perform t461.afirma('G1 % sin configurar y NO matriz -> P0001 "Configura la comisión del proveedor"; nada creado', rec->>'err' = 'P0001' and rec->>'msg' like 'Configura la comisión del proveedor%' and t461.n_ventas() = v0, rec::text);
  rec := t461.rpc(t461.u('opemay'), 'mayorista', 9004, 9001, null, 'COP', 'COP', 0, 'comisionable', 1200000);
  select * into v_c from public.aliados_b2b where numero_contrato = rec->>'numero';
  select count(*) into v_av from public.avisos where numero_contrato = rec->>'numero' and tipo = 'programa_comision_sin_configurar';
  perform t461.afirma('G2 matriz SIN % configurado: se genera con comisión $0, % persistido NULL (≠ 0%), aviso interno a personal (no al actor)',
    (rec->>'ok')::boolean and (rec->>'importe')::numeric = 0 and v_c.programa_pct_proveedor is null and v_av >= 1 and rec->>'aviso_interno' is not null
    and not exists (select 1 from public.avisos where numero_contrato = rec->>'numero' and usuario_id = t461.u('opemay')), rec::text || ' avisos=' || v_av);
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9005, 9001, 1000000, 'COP', 'COP', 0, 'comisionable', 1200000);
  select * into v_c from public.aliados_b2b where numero_contrato = rec->>'numero';
  select count(*) into v_av from public.avisos where numero_contrato = rec->>'numero';
  perform t461.afirma('G3 0% EXPLÍCITO: se genera con comisión $0, % persistido = 0, sin aviso', (rec->>'ok')::boolean and v_c.programa_pct_proveedor = 0 and v_c.comision_valor = 0 and v_av = 0 and rec->>'aviso_interno' is null, rec::text);
end $$;

-- ── H · evidencia de la base [361] ───────────────────────────────────────
do $$
declare rec jsonb; v_c record; v0 bigint; s0 bigint;
begin
  v0 := t461.n_ventas(); s0 := t461.seq();
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, null, 'COP', 'COP', 0, 'comisionable', 1200000);
  perform t461.afirma('H1 [361] % proveedor 10%>0 y base SIN evidencia (null) -> P0001, sin venta ni número (la 355 lo aprobaba en $0)',
    rec->>'err' = 'P0001' and rec->>'msg' like 'No hay una base comisionable verificable%' and t461.n_ventas() = v0 and t461.seq() = s0, rec::text);
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, -5, 'COP', 'COP', 0, 'comisionable', 1200000);
  perform t461.afirma('H2 [361] base negativa -> P0001', rec->>'err' = 'P0001' and t461.n_ventas() = v0, rec::text);
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9005, 9001, null, 'COP', 'COP', 0, 'comisionable', 1200000);
  select * into v_c from public.aliados_b2b where numero_contrato = rec->>'numero';
  perform t461.afirma('H3 [361] 0% explícito con base null: se genera, comisión 0, base guardada 0', (rec->>'ok')::boolean and v_c.base_comision = 0 and v_c.comision_valor = 0 and v_c.programa_pct_proveedor = 0, rec::text);
  update public.programas set pct_participacion_b2b = 0 where id = 9001;
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, null, 'COP', 'COP', 0, 'comisionable', 1200000);
  perform t461.afirma('H4 [361] participación 0 explícita con base null: se genera con comisión 0 (decisión, no dato faltante)', (rec->>'ok')::boolean and (rec->>'importe')::numeric = 0, rec::text);
  update public.programas set pct_participacion_b2b = 0.5 where id = 9001;
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, 0, 'COP', 'COP', 0, 'comisionable', 1200000);
  perform t461.afirma('H5 base 0 CALCULADA (no null) con 10%: es evidencia, se genera con comisión 0', (rec->>'ok')::boolean and (rec->>'importe')::numeric = 0, rec::text);
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9006, 9001, null, 'COP', 'COP', 0, 'comisionable', 1200000);
  perform t461.afirma('H6 [361] matriz CON % configurado (12%) y base null -> P0001 (la excepción de matriz solo cubre el % sin configurar)', rec->>'err' = 'P0001' and rec->>'msg' like 'No hay una base%', rec::text);
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9006, 9001, 500000, 'COP', 'COP', 36000, 'comisionable', 800000);
  perform t461.afirma('H7 matriz pvp_proveedor con base 500000, 12% y 0,6 -> comisión 36000', (rec->>'ok')::boolean and (rec->>'importe')::numeric = 36000, rec::text);
end $$;

-- ── I · atomicidad: un fallo al registrar la comisión deshace TODO ────────
create function t461.trg_falla() returns trigger language plpgsql as $$
begin
  if current_setting('t461.falla', true) = '1' then raise exception 'falla inducida 461' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger trg_t461_falla before insert on public.aliados_b2b for each row execute function t461.trg_falla();
do $$
declare v0 bigint; c0 bigint; s0 bigint; a0 bigint; rec jsonb;
begin
  v0 := t461.n_ventas(); c0 := t461.n_com(); s0 := t461.seq(); a0 := (select count(*) from public.avisos);
  perform set_config('t461.falla', '1', true);
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
  perform set_config('t461.falla', '0', true);
  perform t461.afirma('I1 falla inducida DESPUÉS de insertar la venta: la RPC aborta y la venta NO queda (ni comisión, ni avisos)',
    rec->>'err' = 'P0001' and rec->>'msg' = 'falla inducida 461' and t461.n_ventas() = v0 and t461.n_com() = c0 and (select count(*) from public.avisos) = a0, rec::text);
  perform t461.afirma('I2 el número DTM de la secuencia SÍ avanzó (nextval no es transaccional; es un hueco de numeración, no una venta fantasma)', t461.seq() > s0, 'seq antes=' || s0 || ' después=' || t461.seq());
  rec := t461.rpc(t461.u('admmay'), 'mayorista', 9001, 9001, 1000000, 'COP', 'COP', 50000, 'comisionable', 1200000);
  perform t461.afirma('I3 tras la falla, el siguiente intento correcto funciona y crea exactamente una venta con una comisión', (rec->>'ok')::boolean and t461.n_ventas() = v0 + 1 and t461.n_com() = c0 + 1, rec::text);
end $$;

-- ── Z · resumen ──────────────────────────────────────────────────────────
select t461.afirma('Z  la batería ejecutó comprobaciones reales (conteo de resultados, no literal)', (select count(*) from t461.res) >= 50, (select count(*)::text from t461.res));
select case when bool_and(ok) then 'TEST 461 SQL: TODO OK (' || count(*) || ' comprobaciones)' else 'TEST 461 SQL: ' || count(*) filter (where not ok) || ' FALLO(S) de ' || count(*) end as veredicto from t461.res;
select nombre, detalle from t461.res where not ok order by 1;

rollback;
