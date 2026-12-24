#!/bin/sh
# Pruebas de la migración 372 (conversión serializada e idempotente de cotizaciones de programa) sobre una base DESECHABLE (copia de la plantilla + 371 + 372).
# Cubre: validación autoritativa sin escrituras (id ajeno, tenant ajeno, tipo, programa, huella, vencida, salida pasada), reclamo único, reintento de la misma sesión, sesión concurrente real (dos conexiones),
# cierre idempotente, reparación del vínculo fallido, liberación, permisos y rollback.
# Uso: sh supabase/scripts/test_372_conversion.sh <contenedor_pg> <plantilla>
set -eu
export MSYS_NO_PATHCONV=1
CT="${1:?contenedor}"; PLANTILLA="${2:?plantilla}"
AQUI="$(cd "$(dirname "$0")" && pwd)"; MIG="$AQUI/../migrations"
PS="docker exec -i -e PGPASSWORD=postgres $CT psql -h 127.0.0.1 -U supabase_admin -X -q -t -A -v ON_ERROR_STOP=1"
DB=t372_conv; FALLOS=0
ok() { if [ "$1" = "1" ]; then echo "  OK    $2"; else echo "  FALLO $2"; FALLOS=$((FALLOS+1)); fi; }
q() { $PS -d "$DB" -c "$1"; }
# ejecuta una llamada que DEBE fallar con un código; devuelve el código
cod() { $PS -d "$DB" -c "$1" 2>&1 >/dev/null | sed -n "s/^ERROR:  \\([A-Z_]*\\):.*/\\1/p" | head -1; }
limpiar() { $PS -d postgres -c "drop database if exists $DB with (force)" >/dev/null 2>&1 || true; }
trap limpiar EXIT
$PS -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$PLANTILLA' and pid <> pg_backend_pid()" >/dev/null
$PS -d postgres -c "drop database if exists $DB with (force)" >/dev/null
$PS -d postgres -c "create database $DB template $PLANTILLA" >/dev/null
$PS -d "$DB" -f - < "$MIG/20260601000371_cotizacion_programa_interes.sql" >/dev/null
$PS -d "$DB" -f - < "$MIG/20260601000372_cotizacion_programa_conversion.sql" >/dev/null && ok 1 "371 + 372 se aplican" || ok 0 "371 + 372 se aplican"
$PS -d "$DB" -f - < "$MIG/20260601000372_cotizacion_programa_conversion.sql" >/dev/null && ok 1 "re-aplicar la 372 es idempotente" || ok 0 "re-aplicar la 372 es idempotente"

mk() { # mk <codigo> <tenant> <programa> <huella> <vigencia> <salida>
  q "insert into public.cotizaciones (tenant, tipo, modo, codigo, share_token, estado, vigencia_hasta, fecha_salida, payload) values ('$2', 'programa', 'simple', '$1', gen_random_uuid(), 'abierta', $5, $6, jsonb_build_object('programaCotizacion', jsonb_build_object('programaId', $3), 'huellaOferta', '$4', 'precioCotizado', 1000, 'moneda', 'USD', 'b2bAsistido', jsonb_build_object('total_exigible', 950))) returning id"
}
A='11111111-1111-4111-8111-111111111111'; C1='aaaaaaa1-1111-4111-8111-111111111111'; C2='aaaaaaa2-1111-4111-8111-111111111111'; U1='bbbbbbb1-1111-4111-8111-111111111111'; U2='bbbbbbb2-1111-4111-8111-111111111111'
FUT="(now() + interval '5 days')::date"; SAL="(now() + interval '60 days')::date"
rec() { echo "select public.cotizacion_programa_reclamar($1, '$A', ${2:-77}, '${3:-mayorista}', ${4:-false}, '${5:-H1}', '${6:-$C1}', '${7:-$U1}', 15)"; }

echo "== Validación autoritativa (sin escrituras) =="
ID1=$(mk T372-1 mayorista 77 H1 "$FUT" "$SAL" | head -1)
NCONV() { q "select count(*) from public.cotizacion_programa_conversiones"; }
[ "$(cod "$(rec 99999999)")" = "CONVERSION_NO_ENCONTRADA" ] && ok 1 "id ajeno/inexistente -> F4801" || ok 0 "id ajeno/inexistente -> F4801"
[ "$(cod "$(rec "$ID1" 77 minorista)")" = "CONVERSION_NO_ENCONTRADA" ] && ok 1 "otro tenant -> F4801 (misma respuesta que «no existe»)" || ok 0 "otro tenant -> F4801"
[ "$(cod "$(rec "$ID1" 78)")" = "CONVERSION_PROGRAMA" ] && ok 1 "programa distinto -> F4805" || ok 0 "programa distinto -> F4805"
[ "$(cod "$(rec "$ID1" 77 mayorista false OTRA)")" = "CONVERSION_OFERTA" ] && ok 1 "oferta distinta (huella) -> F4809" || ok 0 "oferta distinta (huella) -> F4809"
q "insert into public.cotizaciones (tenant, tipo, modo, codigo, share_token, estado, payload) values ('mayorista', 'carrito', 'simple', 'T372-C', gen_random_uuid(), 'abierta', '{}')" >/dev/null
IDC=$(q "select id from public.cotizaciones where codigo = 'T372-C'")
[ "$(cod "$(rec "$IDC")")" = "CONVERSION_NO_ENCONTRADA" ] && ok 1 "otro tipo de cotización -> F4801" || ok 0 "otro tipo -> F4801"
IDV=$(mk T372-V mayorista 77 H1 "((now() at time zone 'America/Bogota')::date - 2)" "$SAL" | head -1)
[ "$(cod "$(rec "$IDV")")" = "CONVERSION_VENCIDA" ] && ok 1 "vencida -> F4806" || ok 0 "vencida -> F4806"
IDS=$(mk T372-S mayorista 77 H1 "$FUT" "((now() at time zone 'America/Bogota')::date - 2)" | head -1)
[ "$(cod "$(rec "$IDS")")" = "CONVERSION_SALIDA_PASADA" ] && ok 1 "salida pasada -> F4807" || ok 0 "salida pasada -> F4807"
q "update public.cotizaciones set estado = 'descartada' where id = $IDV" >/dev/null
[ "$(cod "$(rec "$IDV")")" = "CONVERSION_NO_ABIERTA" ] && ok 1 "no abierta -> F4803" || ok 0 "no abierta -> F4803"
[ "$(NCONV)" = "0" ] && ok 1 "los rechazos NO dejaron ningún reclamo ni escritura" || ok 0 "los rechazos dejaron reclamos"
[ "$(q "select count(*) from public.cotizaciones where estado = 'convertida' or numero_contrato is not null")" = "0" ] && ok 1 "ninguna cotización cambió de estado" || ok 0 "cambió una cotización"

echo "== Reclamo, reintento y concurrencia =="
R=$(q "$(rec "$ID1")")
echo "$R" | grep -q '"estado": "reclamada"' && ok 1 "reclamo vigente" || ok 0 "reclamo vigente ($R)"
echo "$R" | grep -q '"precio": 1000' && echo "$R" | grep -q '"exigible": 950' && ok 1 "devuelve lo cotizado (precio y exigible)" || ok 0 "devuelve lo cotizado ($R)"
echo "$(q "$(rec "$ID1")")" | grep -q reanudada && ok 1 "la MISMA sesión retoma su reclamo" || ok 0 "la misma sesión retoma"
[ "$(cod "$(rec "$ID1" 77 mayorista false H1 "$C2" "$U2")")" = "CONVERSION_EN_CURSO" ] && ok 1 "otra sesión con reclamo vigente -> F4808" || ok 0 "otra sesión -> F4808"
ID2=$(mk T372-2 mayorista 77 H1 "$FUT" "$SAL" | head -1)
( $PS -d "$DB" -c "begin; $(rec "$ID2" 77 mayorista false H1 "$C1" "$U1"); select pg_sleep(2); commit;" >/tmp/t372_a.out 2>&1 & )
sleep 0.7
SB=$($PS -d "$DB" -c "$(rec "$ID2" 77 mayorista false H1 "$C2" "$U2")" 2>&1 || true)
sleep 2.5
case "$SB" in *CONVERSION_EN_CURSO*) ok 1 "sesión concurrente real: la segunda espera el bloqueo y es rechazada (una sola gana)";; *) ok 0 "concurrencia: $SB";; esac
[ "$(q "select count(*) from public.cotizacion_programa_conversiones where cotizacion_id = $ID2")" = "1" ] && ok 1 "exactamente UN reclamo por cotización" || ok 0 "más de un reclamo"
rm -f /tmp/t372_a.out

echo "== Cierre idempotente y vínculo =="
[ "$(cod "select public.cotizacion_programa_cerrar($ID1, '$C1', 'DTM-9001')")" = "CERRAR_SIN_CONTRATO" ] && ok 1 "cerrar sin contrato existente -> F4811" || ok 0 "cerrar sin contrato -> F4811"
[ "$(cod "select public.cotizacion_programa_cerrar($ID1, '$C2', 'DTM-9001')")" = "CERRAR_SIN_RECLAMO" ] && ok 1 "cerrar con reclamo ajeno -> F4810" || ok 0 "cerrar ajeno -> F4810"
q "insert into public.ventas (numero_contrato, cliente, contrato_uid) values ('DTM-9001', 'Prueba', '$U1')" >/dev/null && ok 1 "(fixture) contrato con la identidad reclamada" || ok 0 "fixture contrato"
q "select public.cotizacion_programa_cerrar($ID1, '$C1', 'DTM-9001')" | grep -q vinculada && ok 1 "cerrar vincula (cotización convertida con su número)" || ok 0 "cerrar vincula"
[ "$(q "select estado||'/'||numero_contrato from public.cotizaciones where id = $ID1")" = "convertida/DTM-9001" ] && ok 1 "cotización = convertida / DTM-9001" || ok 0 "estado de la cotización"
q "select public.cotizacion_programa_cerrar($ID1, '$C1', 'DTM-9001')" | grep -q ya_vinculada && ok 1 "repetir el cierre es idempotente" || ok 0 "cierre idempotente"
[ "$(cod "$(rec "$ID1")")" = "CONVERSION_YA_CONVERTIDA" ] && ok 1 "reintento/replay tras convertir -> F4804 (sin segundo contrato)" || ok 0 "replay -> F4804"

echo "== Fallo del vínculo: auto-reparación =="
ID3=$(mk T372-3 mayorista 77 H1 "$FUT" "$SAL" | head -1)
q "$(rec "$ID3" 77 mayorista false H1 "$C1" "$U2")" >/dev/null
q "insert into public.ventas (numero_contrato, cliente, contrato_uid) values ('DTM-9003', 'Prueba', '$U2')" >/dev/null
# el cierre «falló»: nadie lo llamó. La siguiente sesión (otra) encuentra el contrato y VINCULA en vez de crear otro.
q "$(rec "$ID3" 77 mayorista false H1 "$C2" '99999999-9999-4999-8999-999999999999')" | grep -q ya_convertida && ok 1 "otra sesión no crea un segundo contrato: recibe «ya_convertida»" || ok 0 "no crea segundo contrato"
[ "$(q "select estado||'/'||numero_contrato from public.cotizaciones where id = $ID3")" = "convertida/DTM-9003" ] && ok 1 "el contrato huérfano quedó VINCULADO a la cotización" || ok 0 "vinculación reparada"

echo "== Liberación =="
ID4=$(mk T372-4 mayorista 77 H1 "$FUT" "$SAL" | head -1)
q "$(rec "$ID4" 77 mayorista false H1 "$C1" 'ccccccc1-1111-4111-8111-111111111111')" >/dev/null
q "select public.cotizacion_programa_liberar($ID4, '$C1')" | grep -q liberado && ok 1 "liberar suelta el reclamo si no hay contrato" || ok 0 "liberar"
[ "$(q "select count(*) from public.cotizacion_programa_conversiones where cotizacion_id = $ID4")" = "0" ] && ok 1 "tras liberar se puede volver a reclamar" || ok 0 "reclamo no liberado"
q "$(rec "$ID4" 77 mayorista false H1 "$C2" 'ccccccc2-1111-4111-8111-111111111111')" | grep -q reclamada && ok 1 "otra sesión reclama tras la liberación" || ok 0 "reclamo tras liberar"

echo "== Permisos =="
for fn in "cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer)" "cotizacion_programa_cerrar(bigint, uuid, text)" "cotizacion_programa_liberar(bigint, uuid)"; do
  a=$(q "select has_function_privilege('anon', 'public.$fn', 'execute') or has_function_privilege('authenticated', 'public.$fn', 'execute')")
  s=$(q "select has_function_privilege('service_role', 'public.$fn', 'execute')")
  [ "$a" = "f" ] && [ "$s" = "t" ] && ok 1 "$fn: solo service_role" || ok 0 "$fn permisos ($a/$s)"
done
[ "$(q "select has_table_privilege('authenticated', 'public.cotizacion_programa_conversiones', 'select') or has_table_privilege('anon', 'public.cotizacion_programa_conversiones', 'select')")" = "f" ] && ok 1 "la tabla de reclamos no es legible por la API" || ok 0 "tabla legible"

echo "== Pasajeros del aliado en cotizaciones de programa =="
case "$(q "select pg_get_functiondef('public.cotizacion_pasajeros_aliado_guardar(bigint, uuid, jsonb)'::regprocedure)")" in *"'programa'"*) ok 1 "la función admite tipo programa";; *) ok 0 "la función admite programa";; esac

echo "== Rollback =="
if $PS -d "$DB" -f - < "$AQUI/rollback_372_cotizacion_programa_conversion.sql" >/dev/null 2>&1; then ok 0 "el rollback debía RECHAZARSE con conversiones registradas"; else ok 1 "el rollback se NIEGA con conversiones registradas"; fi
q "delete from public.cotizacion_programa_conversiones" >/dev/null
$PS -d "$DB" -f - < "$AQUI/rollback_372_cotizacion_programa_conversion.sql" >/dev/null && ok 1 "el rollback corre sin conversiones" || ok 0 "el rollback corre"
[ "$(q "select to_regclass('public.cotizacion_programa_conversiones') is null")" = "t" ] && ok 1 "tabla y funciones retiradas" || ok 0 "quedó la tabla"
case "$(q "select pg_get_functiondef('public.solicitar_contrato_cotizacion(bigint, uuid)'::regprocedure)")" in *config_solicitudes*) ok 1 "el rollback restaura la 323 original (lista de correos)";; *) ok 0 "restaura 323";; esac
$PS -d "$DB" -f - < "$MIG/20260601000372_cotizacion_programa_conversion.sql" >/dev/null && ok 1 "re-aplicar tras el rollback" || ok 0 "re-aplicar tras rollback"
echo; if [ "$FALLOS" = 0 ]; then echo "=== 372: TODO CORRECTO ==="; else echo "=== 372: $FALLOS FALLO(S) ==="; exit 1; fi
