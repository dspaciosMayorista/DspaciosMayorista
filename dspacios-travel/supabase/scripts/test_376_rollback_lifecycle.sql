-- #461 (corrección Codex, dic-2026 — ronda 4, item 4) — Verifica el ciclo de vida completo del rollback de la
-- migración 376 SIN aplicarlo de verdad: TODO corre dentro de UNA transacción que termina en ROLLBACK, nunca COMMIT.
-- No se pierde ningún dato real del entorno (ni las solicitudes con mensaje ya guardadas por otras pruebas).
begin;

create temporary table _v376 (check_id text, resultado text, detalle text) on commit drop;

-- Escenario A: con los mensajes reales presentes (estado normal de este entorno tras las pruebas E2E/unitarias),
-- el guard de negocio del script de rollback DEBE rechazarlo — perder un mensaje real sería justo lo que la
-- migración 376 vino a evitar.
do $$
declare v_con_mensaje int;
begin
  select count(*) into v_con_mensaje from public.cotizacion_solicitudes_contrato where mensaje is not null;
  insert into _v376 values ('A0_hay_mensajes_reales', case when v_con_mensaje > 0 then 'INFO' else 'ADVERTENCIA' end,
    format('%s solicitudes con mensaje (%s)', v_con_mensaje, case when v_con_mensaje = 0 then 'el escenario A no es representativo sin al menos una fila real' else 'representativo' end));
end $$;

do $$
begin
  begin
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje')
       and exists (select 1 from public.cotizacion_solicitudes_contrato where mensaje is not null) then
      raise exception 'Rollback 376 rechazado: hay solicitudes con mensaje guardado.';
    end if;
    insert into _v376 values ('A1_guard_rechaza_con_datos', 'FAIL', 'el guard NO lanzó la excepción esperada — con datos reales presentes, dejaría borrar la columna/función igual');
  exception when others then
    if sqlerrm like 'Rollback 376 rechazado%' then
      insert into _v376 values ('A1_guard_rechaza_con_datos', 'PASS', sqlerrm);
    else
      insert into _v376 values ('A1_guard_rechaza_con_datos', 'FAIL', 'excepción inesperada: ' || sqlerrm);
    end if;
  end;
end $$;

-- Escenario B: SIN mensajes (simulado dentro de esta misma transacción; nada de esto se persiste), el rollback
-- SÍ debe poder ejecutarse completo: dropea el overload de 3 argumentos + la columna, deja intacto el overload
-- original de 2 argumentos (323). Usa un bloque PL/pgSQL anidado que termina en una excepción FORZADA — Postgres
-- deshace automáticamente TODA escritura hecha dentro de ese bloque anidado (equivalente a un SAVEPOINT implícito),
-- pero las variables locales (declaradas en el bloque exterior) sobreviven: ahí se guarda el resultado de cada
-- chequeo ANTES de forzar la excepción, y se inserta en _v376 DESPUÉS de capturarla (ya en el bloque exterior, que
-- no se deshace).
do $$
declare
  v_b1 boolean; v_b2 boolean; v_b3 boolean;
begin
  begin
    update public.cotizacion_solicitudes_contrato set mensaje = null; -- temporal; esta escritura se deshace con la excepción forzada de abajo
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje')
       and exists (select 1 from public.cotizacion_solicitudes_contrato where mensaje is not null) then
      raise exception 'Rollback 376 rechazado: hay solicitudes con mensaje guardado.';
    end if;
    drop function if exists public.solicitar_contrato_cotizacion(bigint, uuid, text);
    alter table public.cotizacion_solicitudes_contrato drop column if exists mensaje;

    v_b1 := not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje');
    v_b2 := not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'solicitar_contrato_cotizacion' and p.pronargs = 3);
    v_b3 := exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'solicitar_contrato_cotizacion' and p.pronargs = 2);

    raise exception 'DESHACER_ESCENARIO_B'; -- fuerza deshacer TODO lo de este bloque anidado (UPDATE + DROP + ALTER), nunca se persiste
  exception when others then
    if sqlerrm <> 'DESHACER_ESCENARIO_B' then raise; end if; -- cualquier otra excepción (p. ej. el guard si había datos) se propaga de verdad
  end;

  insert into _v376 values ('B1_columna_mensaje_eliminada', case when v_b1 then 'PASS' else 'FAIL' end, case when v_b1 then 'columna eliminada (verificado antes de deshacer)' else 'la columna mensaje seguía existiendo tras el DROP/ALTER' end);
  insert into _v376 values ('B2_rpc_3arg_eliminada', case when v_b2 then 'PASS' else 'FAIL' end, case when v_b2 then 'overload de 3 argumentos eliminado (verificado antes de deshacer)' else 'el overload de 3 argumentos seguía existiendo tras el DROP' end);
  insert into _v376 values ('B3_rpc_2arg_intacta', case when v_b3 then 'PASS' else 'FAIL' end, case when v_b3 then 'el overload original de 2 argumentos (323) seguía intacto — el rollback no tocó lo que no era suyo' else 'el overload original de 2 argumentos desapareció — el rollback tocó algo que no era suyo' end);
end $$;

do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cotizacion_solicitudes_contrato' and column_name = 'mensaje') then
    insert into _v376 values ('C1_columna_restaurada_tras_excepcion', 'PASS', 'tras forzar la excepción, la columna mensaje sigue existiendo — nada se perdió de verdad');
  else
    insert into _v376 values ('C1_columna_restaurada_tras_excepcion', 'FAIL', 'la columna mensaje NO se restauró — riesgo real de pérdida de datos');
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'solicitar_contrato_cotizacion' and p.pronargs = 3) then
    insert into _v376 values ('C2_rpc_3arg_restaurada_tras_excepcion', 'PASS', 'el overload de 3 argumentos sigue existiendo tras la excepción forzada');
  else
    insert into _v376 values ('C2_rpc_3arg_restaurada_tras_excepcion', 'FAIL', 'el overload de 3 argumentos NO se restauró');
  end if;
  if (select count(*) from public.cotizacion_solicitudes_contrato where mensaje is not null) <> (select count(*) from public.cotizacion_solicitudes_contrato) then
    -- dato de control: cuántas filas quedaron con mensaje null por el UPDATE temporal — debe ser 0 si el deshacer fue completo Y no había filas sin mensaje antes.
    insert into _v376 values ('C3_nota_update_temporal', 'INFO', 'hay filas con mensaje null tras deshacer — puede ser normal si ya existían filas sin mensaje antes del script');
  end if;
end $$;

select check_id, resultado, detalle from _v376 order by check_id;
select case when bool_or(resultado = 'FAIL') then 'VEREDICTO GLOBAL: FALLA' else 'VEREDICTO GLOBAL: OK' end as veredicto from _v376;

rollback; -- NUNCA commit: todo lo de este script (incluido el UPDATE del escenario B) se deshace; el entorno queda exactamente igual.
