#!/bin/sh
# Pruebas de la migración 373 (recuperación del reclamo): trabajo activo vs. huérfano completo, cerca del titular vencido, carreras reales con dos conexiones.
# Fase 1 reproduce el DEFECTO con 371+372 solamente; fase 2 aplica la 373 y comprueba la corrección, la recuperación genuina y la cerca.
# Uso: sh supabase/scripts/test_373_recuperacion.sh <contenedor_pg> <plantilla>
set -eu
export MSYS_NO_PATHCONV=1
CT="${1:?contenedor}"; PLANTILLA="${2:?plantilla}"
AQUI="$(cd "$(dirname "$0")" && pwd)"; MIG="$AQUI/../migrations"
PS="docker exec -i -e PGPASSWORD=postgres $CT psql -h 127.0.0.1 -U supabase_admin -X -q -t -A -v ON_ERROR_STOP=1"
FALLOS=0
ok() { if [ "$1" = "1" ]; then echo "  OK    $2"; else echo "  FALLO $2"; FALLOS=$((FALLOS+1)); fi; }
nueva() { $PS -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$PLANTILLA' and pid <> pg_backend_pid()" >/dev/null; $PS -d postgres -c "drop database if exists $1 with (force)" >/dev/null; $PS -d postgres -c "create database $1 template $PLANTILLA" >/dev/null; for m in $2; do $PS -d "$1" -f - < "$MIG/$m" >/dev/null; done; }
limpiar() { for d in t373_a t373_b; do $PS -d postgres -c "drop database if exists $d with (force)" >/dev/null 2>&1 || true; done; }
trap limpiar EXIT
M371=20260601000371_cotizacion_programa_interes.sql; M372=20260601000372_cotizacion_programa_conversion.sql; M373=20260601000373_cotizacion_programa_reclamo_recuperacion.sql
FUT="(now() + interval '5 days')::date"; SAL="(now() + interval '60 days')::date"
ACT='11111111-1111-4111-8111-111111111111'; CA='aaaaaaa1-1111-4111-8111-111111111111'; CB='aaaaaaa2-1111-4111-8111-111111111111'; CC='aaaaaaa3-1111-4111-8111-111111111111'
UA='bbbbbbb1-1111-4111-8111-111111111111'; UB='bbbbbbb2-1111-4111-8111-111111111111'; UC='bbbbbbb3-1111-4111-8111-111111111111'
D=""   # base activa
fresh() { UA=$(q "select gen_random_uuid()"); UB=$(q "select gen_random_uuid()"); UC=$(q "select gen_random_uuid()"); CA=$(q "select gen_random_uuid()"); CB=$(q "select gen_random_uuid()"); CC=$(q "select gen_random_uuid()"); }   # identidades NUEVAS por escenario (contrato_uid es único)
q() { $PS -d "$D" -c "$1"; }
cod() { $PS -d "$D" -c "$1" 2>&1 >/dev/null | sed -n "s/^ERROR:  \\([A-Z_]*\\):.*/\\1/p" | head -1; }
mk() { q "insert into public.cotizaciones (tenant, tipo, modo, codigo, share_token, estado, vigencia_hasta, fecha_salida, payload) values ('mayorista', 'programa', 'simple', '$1', gen_random_uuid(), 'abierta', $FUT, $SAL, jsonb_build_object('programaCotizacion', jsonb_build_object('programaId', 77), 'huellaOferta', 'H1', 'precioCotizado', 1000, 'moneda', 'USD')) returning id" | head -1; }
rec() { echo "select public.cotizacion_programa_reclamar($1, '$ACT', 77, 'mayorista', false, 'H1', '$2', '$3', 15)"; }
cab() { q "insert into public.ventas (numero_contrato, cliente, contrato_uid) values ('$1', 'Prueba', '$2')"; }   # encabezado de contrato
estado() { q "select estado||'|'||coalesce(numero_contrato,'') from public.cotizaciones where id = $1"; }
vencer() { q "update public.cotizacion_programa_conversiones set actualizado_en = now() - interval '1 hour' where cotizacion_id = $1" >/dev/null; }

echo "== FASE 1 · reproducción del defecto con 371 + 372 (sin la 373) =="
D=t373_a; nueva $D "$M371 $M372"
fresh; Q=$(mk T373-D1)
q "$(rec "$Q" $CA $UA)" >/dev/null; cab DTM-9101 $UA >/dev/null          # A reclama e inserta el encabezado y se «pausa» antes de las hijas
RB=$(q "$(rec "$Q" $CB $UB)")                                              # B intenta convertir MIENTRAS A trabaja
case "$RB" in *ya_convertida*) ok 1 "DEFECTO REPRODUCIDO: con la 372 solamente, B declara «ya convertida» mientras A todavía escribe";; *) ok 0 "no se reprodujo el defecto: $RB";; esac
RV=$($PS -d "$D" -c "delete from public.ventas where numero_contrato = 'DTM-9101'" 2>&1 || true)   # A falla e intenta revertir su contrato
case "$RV" in *cotizaciones_numero_contrato_fkey*) ok 1 "DEFECTO REPRODUCIDO: la reversión de A FALLA (la cotización ya apunta a su contrato): queda un contrato a medias vinculado a la cotización";; *) ok 0 "reversión: $RV";; esac
[ "$(estado "$Q")" = "convertida|DTM-9101" ] && [ "$(q "select count(*) from public.ventas where numero_contrato = 'DTM-9101'")" = "1" ] && ok 1 "DEFECTO REPRODUCIDO: la cotización quedó «convertida» a un contrato incompleto que nadie puede revertir" || ok 0 "estado tras la reversión: $(estado "$Q")"

echo "== FASE 2 · con la 373 =="
D=t373_b; nueva $D "$M371 $M372 $M373"
echo "-- escenario de la auditoría: A inserta el encabezado y se pausa; B intenta; A falla y revierte; el reintento limpio crea UN contrato completo"
fresh; Q=$(mk T373-1)
q "$(rec "$Q" $CA $UA)" >/dev/null; cab DTM-9201 $UA >/dev/null
[ "$(cod "$(rec "$Q" $CB $UB)")" = "CONVERSION_EN_CURSO" ] && ok 1 "B es rechazado «en curso» aunque ya exista el encabezado de A (trabajo activo)" || ok 0 "B no fue rechazado como en curso"
[ "$(estado "$Q")" = "abierta|" ] && ok 1 "la cotización NO se marcó convertida mientras A trabaja" || ok 0 "estado: $(estado "$Q")"
q "delete from public.ventas where numero_contrato = 'DTM-9201'" >/dev/null           # A falla y revierte
q "select public.cotizacion_programa_liberar($Q, '$CA')" | grep -q liberado && ok 1 "A revierte y libera el reclamo" || ok 0 "liberar"
[ "$(estado "$Q")" = "abierta|" ] && ok 1 "tras el fallo de A la cotización sigue abierta y sin número" || ok 0 "estado tras fallo: $(estado "$Q")"
q "$(rec "$Q" $CC $UC)" | grep -q reclamada && ok 1 "el reintento limpio obtiene el reclamo" || ok 0 "reintento sin reclamo"
cab DTM-9202 $UC >/dev/null
q "select public.cotizacion_programa_completar($Q, '$CC', 'DTM-9202')" | grep -q completa && q "select public.cotizacion_programa_cerrar($Q, '$CC', 'DTM-9202')" | grep -q vinculada && ok 1 "el reintento completa y vincula" || ok 0 "completar/cerrar"
[ "$(estado "$Q")" = "convertida|DTM-9202" ] && [ "$(q "select count(*) from public.ventas where contrato_uid in ('$UA','$UB','$UC')")" = "1" ] && ok 1 "EXACTAMENTE un contrato (DTM-9202) y la cotización apunta a él" || ok 0 "resultado final: $(estado "$Q")"

echo "-- arrendamiento vencido: encabezado SIN constancia de completo → se rechaza, no se vincula ni se crea otro"
fresh; Q=$(mk T373-2); q "$(rec "$Q" $CA $UA)" >/dev/null; cab DTM-9301 $UA >/dev/null; vencer "$Q"
[ "$(cod "$(rec "$Q" $CB $UB)")" = "CONVERSION_REVISAR" ] && ok 1 "vencido + encabezado sin constancia → «revisar el contrato» (F4812)" || ok 0 "revisar"
[ "$(estado "$Q")" = "abierta|" ] && [ "$(q "select claim_id from public.cotizacion_programa_conversiones where cotizacion_id = $Q")" = "$CA" ] && [ "$(q "select count(*) from public.ventas where contrato_uid = '$UB'")" = "0" ] && ok 1 "no se vinculó, el reclamo no cambió y no se creó un segundo contrato" || ok 0 "efectos del rechazo"

echo "-- recuperación GENUINA: contrato completo (constancia) y vínculo fallido → se vincula al vencer el arrendamiento"
fresh; Q=$(mk T373-3); q "$(rec "$Q" $CA $UA)" >/dev/null; cab DTM-9401 $UA >/dev/null
q "select public.cotizacion_programa_completar($Q, '$CA', 'DTM-9401')" >/dev/null           # el cierre «falla»: nadie llama a cerrar
q "$(rec "$Q" $CB $UB)" | grep -q ya_convertida && [ "$(estado "$Q")" = "convertida|DTM-9401" ] && ok 1 "con constancia de completo se recupera el vínculo YA (sin esperar el vencimiento) y sin crear otro contrato" || ok 0 "recuperación genuina: $(estado "$Q")"
fresh; Q=$(mk T373-3b); q "$(rec "$Q" $CA $UA)" >/dev/null; cab DTM-9402 $UA >/dev/null; q "select public.cotizacion_programa_completar($Q, '$CA', 'DTM-9402')" >/dev/null; vencer "$Q"
q "$(rec "$Q" $CB $UB)" | grep -q ya_convertida && [ "$(estado "$Q")" = "convertida|DTM-9402" ] && ok 1 "arrendamiento vencido + constancia de completo → también se recupera" || ok 0 "recuperación vencida: $(estado "$Q")"
q "select public.cotizacion_programa_cerrar($Q, '$CA', 'DTM-9402')" | grep -q ya_vinculada && ok 1 "el cierre tardío del titular original es idempotente (ya_vinculada)" || ok 0 "cierre tardío"

echo "-- cerca del titular vencido"
fresh; Q=$(mk T373-4); q "$(rec "$Q" $CA $UA)" >/dev/null; vencer "$Q"
q "$(rec "$Q" $CB $UB)" | grep -q reemplazada && ok 1 "B toma el reclamo vencido (sin encabezado)" || ok 0 "toma del reclamo"
[ "$(cod "insert into public.ventas (numero_contrato, cliente, contrato_uid) values ('DTM-9501', 'A tardío', '$UA')")" = "CONVERSION_DESPLAZADA" ] && ok 1 "el titular VENCIDO ya no puede insertar su encabezado (F4813)" || ok 0 "cerca no actuó"
[ "$(q "select count(*) from public.ventas where numero_contrato = 'DTM-9501'")" = "0" ] && ok 1 "no apareció ningún contrato de A" || ok 0 "apareció el contrato de A"
[ "$(cod "select public.cotizacion_programa_completar($Q, '$CA', 'DTM-9501')")" = "COMPLETAR_SIN_RECLAMO" ] && [ "$(cod "select public.cotizacion_programa_cerrar($Q, '$CA', 'DTM-9501')")" = "CERRAR_SIN_RECLAMO" ] && ok 1 "A tampoco puede completar ni cerrar" || ok 0 "A completa/cierra"
cab DTM-9502 $UB >/dev/null && ok 1 "B (titular vigente) inserta su encabezado" || ok 0 "B no puede insertar"
echo "-- reclamo liberado: su identidad ya no inserta"
fresh; Q=$(mk T373-5); q "$(rec "$Q" $CA $UA)" >/dev/null; q "select public.cotizacion_programa_liberar($Q, '$CA')" >/dev/null
[ "$(cod "insert into public.ventas (numero_contrato, cliente, contrato_uid) values ('DTM-9503', 'liberado', '$UA')")" = "CONVERSION_DESPLAZADA" ] && ok 1 "una identidad liberada no puede insertar" || ok 0 "identidad liberada inserta"
echo "-- contratos que no son conversiones no se ven afectados"
cab DTM-9601 'ddddddd1-1111-4111-8111-111111111111' && q "insert into public.ventas (numero_contrato, cliente) values ('DTM-9602', 'sin uid')" >/dev/null && ok 1 "contratos ajenos al reclamo (con y sin uid) se insertan normal" || ok 0 "contratos ajenos"

echo "-- CARRERA REAL (dos conexiones): B toma el reclamo vencido mientras A intenta insertar su encabezado"
fresh; Q=$(mk T373-6); q "$(rec "$Q" $CA $UA)" >/dev/null; vencer "$Q"
( $PS -d "$D" -c "begin; $(rec "$Q" $CB $UB); select pg_sleep(2.5); commit;" >/dev/null 2>&1 & )
sleep 0.8
RA=$($PS -d "$D" -c "insert into public.ventas (numero_contrato, cliente, contrato_uid) values ('DTM-9701', 'A en carrera', '$UA')" 2>&1 || true)
sleep 2.5
case "$RA" in *CONVERSION_DESPLAZADA*) ok 1 "A espera el bloqueo de B y su INSERT falla (no hay dos contratos)";; *) ok 0 "carrera 1: $RA";; esac
[ "$(q "select count(*) from public.ventas where contrato_uid in ('$UA','$UB')")" = "0" ] && ok 1 "tras la carrera no existe ningún encabezado de A" || ok 0 "carrera 1: hay encabezados"
echo "-- CARRERA REAL inversa: A inserta primero (conserva el bloqueo); B intenta tomar el reclamo vencido"
fresh; Q=$(mk T373-7); q "$(rec "$Q" $CA $UA)" >/dev/null; vencer "$Q"
( $PS -d "$D" -c "begin; insert into public.ventas (numero_contrato, cliente, contrato_uid) values ('DTM-9801', 'A primero', '$UA'); select pg_sleep(2.5); commit;" >/dev/null 2>&1 & )
sleep 0.8
RB2=$($PS -d "$D" -c "$(rec "$Q" $CB $UB)" 2>&1 || true)
sleep 2.5
case "$RB2" in *CONVERSION_REVISAR*) ok 1 "B espera a A, ve su encabezado y NO crea otro contrato (revisar)";; *) ok 0 "carrera 2: $RB2";; esac
[ "$(q "select count(*) from public.ventas where contrato_uid in ('$UA','$UB')")" = "1" ] && ok 1 "exactamente un encabezado tras la carrera inversa" || ok 0 "carrera 2: número de encabezados"

echo "-- permisos y ciclo de vida"
for fn in "cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer)" "cotizacion_programa_completar(bigint, uuid, text)"; do
  a=$(q "select has_function_privilege('anon', 'public.$fn', 'execute') or has_function_privilege('authenticated', 'public.$fn', 'execute')"); s=$(q "select has_function_privilege('service_role', 'public.$fn', 'execute')")
  [ "$a" = "f" ] && [ "$s" = "t" ] && ok 1 "$fn: solo service_role" || ok 0 "$fn permisos ($a/$s)"
done
[ "$(q "select has_table_privilege('authenticated', 'public.cotizacion_programa_contratos_reclamados', 'select') or has_table_privilege('anon', 'public.cotizacion_programa_contratos_reclamados', 'select')")" = "f" ] && ok 1 "el historial de identidades no es legible por la API" || ok 0 "historial legible"
$PS -d "$D" -f - < "$MIG/$M373" >/dev/null && ok 1 "re-aplicar la 373 es idempotente" || ok 0 "re-aplicar 373"
if $PS -d "$D" -f - < "$AQUI/rollback_373_cotizacion_programa_reclamo_recuperacion.sql" >/dev/null 2>&1; then ok 0 "el rollback debía RECHAZARSE con reclamos registrados"; else ok 1 "el rollback 373 se NIEGA con reclamos registrados"; fi
q "delete from public.cotizacion_programa_conversiones; delete from public.cotizacion_programa_contratos_reclamados" >/dev/null
$PS -d "$D" -f - < "$AQUI/rollback_373_cotizacion_programa_reclamo_recuperacion.sql" >/dev/null && ok 1 "el rollback 373 corre sin reclamos" || ok 0 "rollback 373"
[ "$(q "select to_regclass('public.cotizacion_programa_contratos_reclamados') is null and not exists (select 1 from pg_trigger where tgname = 'trg_cotizacion_programa_cerca')")" = "t" ] && ok 1 "tabla de historial, disparador y función retirados" || ok 0 "quedó algo"
case "$(q "select pg_get_functiondef('public.cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer)'::regprocedure)")" in *"Si el contrato del reclamo YA existe"*) ok 1 "el rollback restaura la lógica de la 372";; *) ok 0 "no restauró 372";; esac
$PS -d "$D" -f - < "$MIG/$M373" >/dev/null && ok 1 "re-aplicar tras el rollback" || ok 0 "re-aplicar tras rollback"
echo; if [ "$FALLOS" = 0 ]; then echo "=== 373: TODO CORRECTO ==="; else echo "=== 373: $FALLOS FALLO(S) ==="; exit 1; fi
