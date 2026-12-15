#!/bin/bash
# PRUEBA DE CONCURRENCIA · migraciones 368/369 — guardados COMPETIDORES de la configuración de servicios de un programa. Solo contenedor desechable (por defecto pg461b, base nueva c368conc).
# Sesiones REALES en paralelo (docker exec); el guardado debe SERIALIZARSE por programa: el resultado final es exactamente el de UNO de los guardados (nunca una mezcla), un guardado inválido
# que espera su turno se rechaza contra el estado ya confirmado, y otro programa NO queda bloqueado. Uso: bash concurrencia_368_guardar_servicios.sh [contenedor]
cd "$(dirname "$0")/../.." || exit 2
CT="${1:-pg461b}"; DB=c368conc; export MSYS_NO_PATHCONV=1
M=supabase/migrations
q() { docker exec -i -e PGPASSWORD=postgres "$CT" psql -h 127.0.0.1 -U supabase_admin -d "$DB" -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
adm() { docker exec -i -e PGPASSWORD=postgres "$CT" psql -h 127.0.0.1 -U supabase_admin -d postgres -X -q -A -t "$@"; }
FALLOS=0; ok() { if [ "$1" = "1" ]; then echo "OK    $2"; else echo "FALLO $2"; FALLOS=$((FALLOS+1)); fi; }
adm -c "drop database if exists $DB" -c "create database $DB template plantilla461n" >/dev/null 2>&1 || { echo "no se pudo crear la base"; exit 2; }
for f in 364_programa_salidas_pvp_proveedor 365_programa_hotel_vigencia_pvp_proveedor 366_programa_pvp_proveedor_conserva_tarifas 367_programa_servicios_adicionales 368_programa_guardar_servicios_atomico 369_programa_servicios_participacion_aliado; do q -f - < $M/20260601000$f.sql >/dev/null 2>&1 || { echo "no se pudo aplicar $f"; exit 2; }; done
# Rol fijo de la base desechable (la función autoriza con mi_rol()) y datos sintéticos CONFIRMADOS (visibles para todas las sesiones).
q <<'SQL' >/dev/null
create or replace function public.mi_rol() returns public.rol_usuario language sql as $f$ select 'operaciones'::public.rol_usuario $f$;
insert into public.proveedores (id, nombre, tipo) values (936801, '[T368c] proveedor', 'receptivo');
insert into public.programas (id, nombre, moneda, modo_precio, modo_precio_matriz, dias, noches) values (936801, '[T368c] P1', 'COP', 'categoria', 'pvp_proveedor', 4, 3), (936802, '[T368c] P2', 'COP', 'categoria', 'pvp_proveedor', 4, 3);
insert into public.servicios_adicionales (id, nombre, categoria, moneda, proveedor_id, activo) values
  (936811, '[T368c] asistencia', 'asistencia', 'COP', 936801, true), (936812, '[T368c] tour', 'tour_traslado', 'COP', 936801, true), (936813, '[T368c] transporte', 'otro', 'COP', 936801, true), (936814, '[T368c] asistencia incluida', 'asistencia', 'COP', 936801, true);
SQL
SET_A='[{"servicio_id":936811,"origen":"opcional","modo":"persona"},{"servicio_id":936812,"origen":"opcional","modo":"persona"}]'
SET_B='[{"servicio_id":936812,"origen":"obligatorio","modo":"persona"},{"servicio_id":936813,"origen":"opcional","modo":"grupo"}]'
SET_C='[{"servicio_id":936813,"origen":"obligatorio","modo":"persona"}]'
estado() { q -c "select coalesce(string_agg(servicio_id || ':' || origen || ':' || modo || ':' || orden, ' ; ' order by servicio_id), '') from public.programa_servicios where programa_id = $1"; }
norm() { echo "$1" | docker exec -i -e PGPASSWORD=postgres "$CT" psql -h 127.0.0.1 -U supabase_admin -d "$DB" -X -q -A -t -c "select coalesce(string_agg((e->>'servicio_id') || ':' || (e->>'origen') || ':' || (e->>'modo') || ':' || (ord - 1), ' ; ' order by (e->>'servicio_id')::bigint), '') from jsonb_array_elements('$1'::jsonb) with ordinality as t(e, ord)"; }
EA="$(norm "$SET_A")"; EB="$(norm "$SET_B")"; EC="$(norm "$SET_C")"
ms() { date +%s%3N; }

echo "### 1) Dos guardados competidores del MISMO programa: A (mantiene su transacción abierta 4 s) y B (llega 1 s después)"
( q -c "begin; select public.programa_guardar_servicios(936801, '$SET_A'::jsonb); select pg_sleep(4); commit;" >/tmp/c368_a.txt 2>&1 ) &
PID_A=$!; sleep 1
T0=$(ms); q -c "select public.programa_guardar_servicios(936801, '$SET_B'::jsonb)" >/tmp/c368_b.txt 2>&1; RB=$?; T1=$(ms); wait $PID_A
ESPERA=$((T1 - T0))
ok $([ $ESPERA -ge 2500 ] && echo 1 || echo 0) "B ESPERÓ el turno de A (${ESPERA} ms ≥ 2,5 s): el guardado se serializa por programa"
FIN="$(estado 936801)"
ok $([ "$FIN" = "$EB" ] && echo 1 || echo 0) "resultado final = EXACTAMENTE el guardado B (el último en confirmar), sin mezcla con A: [$FIN]"
ok $([ $RB -eq 0 ] && echo 1 || echo 0) "ninguno de los dos guardados válidos falló"

echo; echo "### 2) Un guardado INVÁLIDO que espera su turno se valida contra el estado ya confirmado (A confirma una asistencia; B intenta una asistencia ya incluida + otra)"
q -c "select public.programa_guardar_servicios(936801, '[]'::jsonb)" >/dev/null 2>&1
SET_INV='[{"servicio_id":936814,"origen":"incluido_en_precio_base","modo":"persona"},{"servicio_id":936811,"origen":"opcional","modo":"persona"}]'
( q -c "begin; select public.programa_guardar_servicios(936801, '$SET_A'::jsonb); select pg_sleep(3); commit;" >/dev/null 2>&1 ) &
PID_A=$!; sleep 1
q -c "select public.programa_guardar_servicios(936801, '$SET_INV'::jsonb)" >/tmp/c368_inv.txt 2>&1; RINV=$?; wait $PID_A
ok $([ $RINV -ne 0 ] && grep -q "ya está incluida en el precio base" /tmp/c368_inv.txt && echo 1 || echo 0) "el guardado inválido se RECHAZA con su mensaje de negocio (códigos de salida: $RINV)"
FIN="$(estado 936801)"
ok $([ "$FIN" = "$EA" ] && echo 1 || echo 0) "el estado final es el de A, intacto: [$FIN]"

echo; echo "### 3) Otro programa NO se bloquea: P2 guarda mientras A mantiene el candado de P1 (4 s)"
( q -c "begin; select public.programa_guardar_servicios(936801, '$SET_B'::jsonb); select pg_sleep(4); commit;" >/dev/null 2>&1 ) &
PID_A=$!; sleep 1
T0=$(ms); q -c "select public.programa_guardar_servicios(936802, '$SET_C'::jsonb)" >/dev/null 2>&1; T1=$(ms); wait $PID_A
ok $([ $((T1 - T0)) -lt 2000 ] && echo 1 || echo 0) "P2 guardó en $((T1 - T0)) ms sin esperar a P1 (la serialización es POR PROGRAMA)"
ok $([ "$(estado 936802)" = "$EC" ] && echo 1 || echo 0) "P2 quedó exactamente con su configuración"

echo; echo "### 4) Ráfaga: 12 guardados simultáneos (A, B y C alternados) sobre el MISMO programa"
q -c "select public.programa_guardar_servicios(936801, '[]'::jsonb)" >/dev/null 2>&1
rm -f /tmp/c368_r_*.txt
for i in $(seq 1 12); do
  case $((i % 3)) in 0) S="$SET_A";; 1) S="$SET_B";; 2) S="$SET_C";; esac
  ( q -c "select public.programa_guardar_servicios(936801, '$S'::jsonb)" >/tmp/c368_r_$i.txt 2>&1; echo $? >/tmp/c368_r_$i.rc ) &
done
wait
ERR=0; for i in $(seq 1 12); do [ "$(cat /tmp/c368_r_$i.rc)" != "0" ] && ERR=$((ERR+1)); done
ok $([ $ERR -eq 0 ] && echo 1 || echo 0) "los 12 guardados terminaron sin error (sin interbloqueos ni choques de unicidad): $ERR con error"
FIN="$(estado 936801)"
UNO=0; [ "$FIN" = "$EA" ] || [ "$FIN" = "$EB" ] || [ "$FIN" = "$EC" ] && UNO=1
ok $UNO "el estado final es EXACTAMENTE uno de los tres conjuntos (nunca una mezcla): [$FIN]"
N="$(q -c "select count(*) from (select servicio_id from public.programa_servicios where programa_id = 936801 group by servicio_id having count(*) > 1) d")"
ok $([ "$N" = "0" ] && echo 1 || echo 0) "ningún servicio quedó duplicado"

adm -c "drop database if exists $DB" >/dev/null 2>&1
echo; if [ $FALLOS -eq 0 ]; then echo "CONCURRENCIA 368: TODO OK"; else echo "CONCURRENCIA 368: $FALLOS FALLO(S)"; fi
