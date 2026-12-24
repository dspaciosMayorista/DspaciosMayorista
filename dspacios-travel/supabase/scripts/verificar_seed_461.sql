-- INTEGRIDAD DE LA SEMILLA 461 — SOLO LECTURA, UNA consulta. Pégala completa en el editor SQL de la base de revisión.
-- Devuelve control · observado · esperado · veredicto y, al final, el VEREDICTO GLOBAL.
with exp_prog(id, moneda, modo_precio, matriz, regla, modo, valor, pct, part, com_doble) as (values
  (46101, 'COP', 'salida',    'neto',          true,  'impuesto', 100000::numeric, 10::numeric,   0.5::numeric, 90000::numeric),
  (46102, 'USD', 'salida',    'neto',          true,  'impuesto', 50,              10,            0.5,          45),
  (46103, 'COP', 'salida',    'neto',          true,  'ninguno',  0,               0,             0.5,          0),
  (46104, 'COP', 'salida',    'neto',          false, 'pct',      null,            null,          0.5,          null),
  (46105, 'COP', 'salida',    'neto',          true,  'impuesto', 100000,          10,            0.5,          null),
  (46106, 'COP', 'categoria', 'neto',          false, 'pct',      null,            null,          0.5,          null),
  (46107, 'COP', 'categoria', 'neto',          false, 'pct',      null,            10,            0.5,          null),
  (46108, 'COP', 'categoria', 'pvp_proveedor', true,  'ninguno',  0,               10,            0.5,          100000),
  (46109, 'USD', 'categoria', 'pvp_proveedor', true,  'ninguno',  0,               10,            0.5,          50)
), prog_ok as (
  select e.id, (p.id is not null and p.moneda = e.moneda and p.modo_precio = e.modo_precio and p.modo_precio_matriz = e.matriz and p.regla_comisionable = e.regla
         and p.regla_comisionable_modo = e.modo and p.regla_comisionable_valor is not distinct from e.valor and p.regla_comisionable_pct_comision is not distinct from e.pct
         and p.pct_participacion_b2b = e.part and p.pct_mk = 0.20 and p.dias = 4 and p.noches = 3 and p.activo and p.nombre like '[461]%') as ok
    from exp_prog e left join public.programas p on p.id = e.id
), comision_ok as (
  -- recalcula la comisión B2B de UNA habitación doble (2 pax) desde la tarifa sembrada: 2 × base × % proveedor × participación
  select e.id, e.com_doble,
         round(2 * (case when e.modo = 'ninguno' then t.tarifa when e.modo = 'impuesto' then t.tarifa - t.impuesto else t.tarifa * (1 - coalesce(e.valor, 0) / 100) end) * e.pct / 100 * e.part, 2) as calculada
    from exp_prog e
    join lateral (
      select coalesce(s.tarifa_doble, pr.pvp_proveedor) as tarifa, coalesce(s.impuesto_doble, 0) as impuesto
        from (select 1) x
        left join public.programa_salidas s on s.programa_id = e.id
        left join public.programa_categorias c on c.programa_id = e.id
        left join public.programa_precios pr on pr.categoria_id = c.id and pr.acomodacion = 'doble'
    ) t on true
   where e.com_doble is not null
), c(orden, control, observado, esperado, ok) as (
  -- Si la semilla se inicializó con crear_cuentas = off (no hay cuentas registradas), este control no aplica y pasa: se opera con las cuentas propias.
  select 1, 'cuentas sintéticas @t461.test registradas por la semilla (operaciones/gerencia mayorista, administración minorista), activas',
         case when (select count(*) from public.seed_461_registro where tabla = 'usuarios') = 0 then 'cuentas propias (semilla con crear_cuentas = off)' else (select count(*)::text from public.usuarios where email like '%@t461.test' and activo) end, '3 (o cuentas propias)',
         (select count(*) from public.seed_461_registro where tabla = 'usuarios') = 0
         or ((select count(*) from public.usuarios where email like '%@t461.test' and activo) = 3
         and exists (select 1 from public.usuarios where email = 'operaciones.461@t461.test' and rol = 'operaciones' and tenant = 'mayorista')
         and exists (select 1 from public.usuarios where email = 'gerencia.461@t461.test' and rol = 'gerencia' and tenant = 'mayorista')
         and exists (select 1 from public.usuarios where email = 'admin.min.461@t461.test' and rol = 'administracion' and tenant = 'minorista'))
  union all select 2, 'aliados 46101 (agencia, 0,12 general) y 46102 (freelance, 0,11 general)', (select count(*)::text from public.aliados where (id = 46101 and tipo = 'agencia' and pct_comision = 0.12) or (id = 46102 and tipo = 'freelance' and pct_comision = 0.11)), '2',
         (select count(*) from public.aliados where (id = 46101 and tipo = 'agencia' and pct_comision = 0.12) or (id = 46102 and tipo = 'freelance' and pct_comision = 0.11)) = 2
  union all select 3, 'los 9 programas con su moneda, modo, regla, % del proveedor y participación exactos', (select count(*) filter (where ok)::text from prog_ok), '9', (select count(*) filter (where ok) from prog_ok) = 9
  union all select 4, 'salidas: P1 1.000.000+100.000/910.000 · P2 500+50/455 · P3 1.000.000/1.000.000 · P4 solo neto 800.000 · P5 solo neto 910.000 (sin tarifa de proveedor), todas el 15-mar-2027',
         (select count(*)::text from public.programa_salidas s where s.fecha_desde = date '2027-03-15' and s.fecha_hasta = date '2027-03-15' and s.noches = 3 and (
            (s.programa_id = 46101 and s.tarifa_doble = 1000000 and s.impuesto_doble = 100000 and s.neto_doble = 910000)
         or (s.programa_id = 46102 and s.tarifa_doble = 500 and s.impuesto_doble = 50 and s.neto_doble = 455)
         or (s.programa_id = 46103 and s.tarifa_doble = 1000000 and s.impuesto_doble is null and s.neto_doble = 1000000)
         or (s.programa_id = 46104 and s.tarifa_doble is null and s.neto_doble = 800000)
         or (s.programa_id = 46105 and s.tarifa_doble is null and s.neto_doble = 910000))), '5',
         (select count(*) from public.programa_salidas s where s.fecha_desde = date '2027-03-15' and s.fecha_hasta = date '2027-03-15' and s.noches = 3 and (
            (s.programa_id = 46101 and s.tarifa_doble = 1000000 and s.impuesto_doble = 100000 and s.neto_doble = 910000)
         or (s.programa_id = 46102 and s.tarifa_doble = 500 and s.impuesto_doble = 50 and s.neto_doble = 455)
         or (s.programa_id = 46103 and s.tarifa_doble = 1000000 and s.impuesto_doble is null and s.neto_doble = 1000000)
         or (s.programa_id = 46104 and s.tarifa_doble is null and s.neto_doble = 800000)
         or (s.programa_id = 46105 and s.tarifa_doble is null and s.neto_doble = 910000))) = 5
  union all select 5, 'matrices: P6/P7 celda de NETO 800.000 · P8 PVP proveedor 1.000.000 · P9 PVP proveedor USD 500',
         (select count(*)::text from public.programa_precios pr where pr.acomodacion = 'doble' and not pr.bajo_solicitud and (
            (pr.categoria_id in (46106, 46107) and pr.neto = 800000 and pr.pvp_proveedor is null)
         or (pr.categoria_id = 46108 and pr.neto is null and pr.pvp_proveedor = 1000000)
         or (pr.categoria_id = 46109 and pr.neto is null and pr.pvp_proveedor = 500))), '4',
         (select count(*) from public.programa_precios pr where pr.acomodacion = 'doble' and not pr.bajo_solicitud and (
            (pr.categoria_id in (46106, 46107) and pr.neto = 800000 and pr.pvp_proveedor is null)
         or (pr.categoria_id = 46108 and pr.neto is null and pr.pvp_proveedor = 1000000)
         or (pr.categoria_id = 46109 and pr.neto is null and pr.pvp_proveedor = 500))) = 4
  union all select 6, 'itinerario completo: 4 días por programa (9 programas)', (select count(*)::text from public.programa_dias where programa_id between 46101 and 46109 and tipo_tramo = 'dia'), '36', (select count(*) from public.programa_dias where programa_id between 46101 and 46109 and tipo_tramo = 'dia') = 36
  union all select 7, 'comisión B2B de una doble recalculada desde las tarifas sembradas = la que dice la guía (P1 90.000 · P2 45 · P3 0 · P8 100.000 · P9 50)',
         (select string_agg(id || '=' || calculada, ' · ' order by id) from comision_ok), '46101=90000.00 · 46102=45.00 · 46103=0.00 · 46108=100000.00 · 46109=50.00',
         (select count(*) filter (where calculada = com_doble) from comision_ok) = 5
  union all select 8, 'contratos PREEXISTENTES: DTM-946101 (programa, comisión 90.000) y DTM-946102 (paquete, 12 % general, 360.000) intactos',
         (select count(*)::text from public.aliados_b2b b where (numero_contrato = 'DTM-946101' and comision_valor = 90000 and programa_id = 46101) or (numero_contrato = 'DTM-946102' and comision_valor = 360000 and programa_id is null and pct_comision = 0.12)), '2',
         (select count(*) from public.aliados_b2b b where (numero_contrato = 'DTM-946101' and comision_valor = 90000 and programa_id = 46101) or (numero_contrato = 'DTM-946102' and comision_valor = 360000 and programa_id is null and pct_comision = 0.12)) = 2
  -- Informativo (siempre OK): cuántos contratos de prueba nacieron ya de la guía; no es una falla que existan.
  union all select 9, 'INFO · contratos nacidos de reservar los programas [461] (avance de la revisión; no afecta el veredicto)',
         (select count(*)::text from public.ventas v where v.numero_contrato not in ('DTM-946101', 'DTM-946102') and (v.plan_nombre like '[461]%' or exists (select 1 from public.aliados_b2b b where b.numero_contrato = v.numero_contrato and b.programa_id between 46101 and 46109))), 'cualquiera', true
  union all select 11, 'registro de propiedad completo: 2 aliados, 1 proveedor, 9 programas, 2 contratos y la marca de semilla',
         (select string_agg(tabla || '=' || n, ' · ' order by tabla) from (select tabla, count(*) n from public.seed_461_registro where tabla in ('aliados', 'proveedores', 'programas', 'ventas', 'semilla') group by tabla) r),
         'aliados=2 · programas=9 · proveedores=1 · semilla=1 · ventas=2',
         (select count(*) from public.seed_461_registro where (tabla = 'aliados' and pk in ('46101', '46102')) or (tabla = 'proveedores' and pk = '46101')
            or (tabla = 'programas' and pk in ('46101', '46102', '46103', '46104', '46105', '46106', '46107', '46108', '46109')) or (tabla = 'ventas' and pk in ('DTM-946101', 'DTM-946102')) or (tabla = 'semilla' and pk = 'completa')) = 15
  union all select 10, 'migración 361 aplicada (la atómica compara el tenant del actor)', coalesce((select (prosrc like '%v_tenant_actor is distinct from p_tenant%')::text from pg_proc where oid = to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)')), 'ausente'), 'true',
         coalesce((select prosrc like '%v_tenant_actor is distinct from p_tenant%' from pg_proc where oid = to_regprocedure('public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb)')), false)
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when bool_and(ok) then 'SEMILLA ÍNTEGRA' else 'SEMILLA CON PROBLEMAS' end from c
order by 1;
