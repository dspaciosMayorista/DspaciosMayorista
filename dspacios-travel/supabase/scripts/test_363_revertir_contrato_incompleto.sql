-- PRUEBA · migración 363 (`revertir_contrato_incompleto` frente a la guarda de identidad de la 284). SOLO base desechable (crea y borra sus propios contratos DTM-9363xx).
-- Uso: psql -d <base con la 363 aplicada> -f test_363_revertir_contrato_incompleto.sql  (sin la 363 el caso 1 FALLA: reproduce el defecto real).
-- Imprime una línea «TEST 363: …». Termina en ROLLBACK de sus datos (todo dentro de una transacción).
begin;
do $$
declare
  v_uid uuid; r jsonb; v_msg text; n int; fallos int := 0;
  v_hijas text[] := array['contrato_condiciones', 'contrato_obligaciones_previstas'];
  procedure_dummy int;
  t text;
begin
  perform set_config('role', 'service_role', true);
  reset role; perform set_config('role', 'service_role', true);

  -- CASO 1 · el defecto: contrato nuevo con una fila en contrato_condiciones (hija con ON DELETE CASCADE y guarda de identidad) y la identidad declarada en la
  -- petición (cabecera x-contratos, como la manda toda reserva). Antes de la 363 la reversión abortaba con CONTRATO_CAMBIO … ya no existe (F4601).
  insert into public.ventas (numero_contrato, cliente) values ('DTM-936301', 'Cliente T363') returning contrato_uid into v_uid;
  insert into public.contrato_condiciones (numero_contrato, tipo_componente) values ('DTM-936301', 'programa');
  perform set_config('request.headers', jsonb_build_object('x-contratos', jsonb_build_object('DTM-936301', v_uid)::text)::text, true);
  begin
    r := public.revertir_contrato_incompleto('DTM-936301', 'mayorista');
    if r ->> 'estado' = 'revertido' and not exists (select 1 from public.ventas where numero_contrato = 'DTM-936301') and not exists (select 1 from public.contrato_condiciones where numero_contrato = 'DTM-936301') then
      raise notice 'OK    caso 1: con la identidad declarada, la reversión borra el contrato y su hija en cascada (estado=%)', r ->> 'estado';
    else
      fallos := fallos + 1; raise notice 'FALLO caso 1: respuesta % (venta o hija siguen)', r;
    end if;
  exception when others then
    fallos := fallos + 1; raise notice 'FALLO caso 1 (el defecto): % [%]', sqlerrm, sqlstate;
  end;
  perform set_config('request.headers', '', true);

  -- CASO 2 · sigue negándose a borrar un contrato con abonos (dinero real).
  insert into public.ventas (numero_contrato, cliente) values ('DTM-936302', 'Cliente T363');
  insert into public.abonos (numero_contrato, valor_abono) values ('DTM-936302', 1000);
  begin
    perform public.revertir_contrato_incompleto('DTM-936302', 'mayorista');
    fallos := fallos + 1; raise notice 'FALLO caso 2: borró un contrato con abonos';
  exception when others then
    if sqlerrm like '%ya tiene abonos%' and exists (select 1 from public.ventas where numero_contrato = 'DTM-936302') then raise notice 'OK    caso 2: contrato con abonos NO se revierte (%)', sqlerrm;
    else fallos := fallos + 1; raise notice 'FALLO caso 2: error inesperado % [%]', sqlerrm, sqlstate; end if;
  end;

  -- CASO 3 · no borra un contrato que la RPC financiera ya completó.
  insert into public.ventas (numero_contrato, cliente, financiero_estado, financiero_registrado_en) values ('DTM-936303', 'Cliente T363', 'completo', now());
  r := public.revertir_contrato_incompleto('DTM-936303', 'mayorista');
  if r ->> 'estado' = 'ya_completo' and exists (select 1 from public.ventas where numero_contrato = 'DTM-936303') then raise notice 'OK    caso 3: contrato completo → ya_completo, no se borra';
  else fallos := fallos + 1; raise notice 'FALLO caso 3: %', r; end if;

  -- CASO 4 · número inexistente / otro tenant → no_existe (reintento del propio rollback).
  r := public.revertir_contrato_incompleto('DTM-936399', 'mayorista');
  if r ->> 'estado' = 'no_existe' then raise notice 'OK    caso 4: número inexistente → no_existe'; else fallos := fallos + 1; raise notice 'FALLO caso 4: %', r; end if;
  r := public.revertir_contrato_incompleto('DTM-936303', 'otra_agencia');
  if r ->> 'estado' = 'no_existe' and exists (select 1 from public.ventas where numero_contrato = 'DTM-936303') then raise notice 'OK    caso 4b: otra agencia no alcanza el contrato'; else fallos := fallos + 1; raise notice 'FALLO caso 4b: %', r; end if;

  -- CASO 5 · la guarda NO se debilitó: con una identidad DISTINTA a la vigente (otra vida del número) la reversión se rechaza y no borra nada.
  insert into public.ventas (numero_contrato, cliente) values ('DTM-936304', 'Cliente T363');
  insert into public.contrato_condiciones (numero_contrato, tipo_componente) values ('DTM-936304', 'programa');
  perform set_config('request.headers', jsonb_build_object('x-contratos', jsonb_build_object('DTM-936304', gen_random_uuid())::text)::text, true);
  begin
    perform public.revertir_contrato_incompleto('DTM-936304', 'mayorista');
    fallos := fallos + 1; raise notice 'FALLO caso 5: borró con una identidad que no es la vigente';
  exception when others then
    if sqlstate = 'F4601' and exists (select 1 from public.ventas where numero_contrato = 'DTM-936304') then raise notice 'OK    caso 5: identidad ajena → CONTRATO_CAMBIO (F4601) y no se borra nada';
    else fallos := fallos + 1; raise notice 'FALLO caso 5: % [%]', sqlerrm, sqlstate; end if;
  end;
  perform set_config('request.headers', '', true);

  reset role;
  raise notice 'TEST 363: %', case when fallos = 0 then 'TODO OK' else fallos || ' FALLO(S)' end;
end $$;
rollback;
