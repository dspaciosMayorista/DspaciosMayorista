#!/bin/sh
# Ciclo de vida de la migración 371 sobre bases DESECHABLES (copias de la plantilla): esquema BASE (4 tipos de aviso) y esquema CONSOLIDADO (con cotizacion_publica y compra_por_vencer y filas de esos tipos),
# aplicación, re-aplicación (idempotente), rollback que conserva los demás tipos, rollback rechazado con intereses y re-aplicación tras rollback.
# Uso: sh supabase/scripts/test_371_ciclo_migracion.sh <contenedor_pg> <plantilla>
set -eu
export MSYS_NO_PATHCONV=1
CT="${1:?contenedor}"; PLANTILLA="${2:?plantilla}"
AQUI="$(cd "$(dirname "$0")" && pwd)"; MIG="$AQUI/../migrations/20260601000371_cotizacion_programa_interes.sql"; RB="$AQUI/rollback_371_cotizacion_programa_interes.sql"
PS="docker exec -i -e PGPASSWORD=postgres $CT psql -h 127.0.0.1 -U supabase_admin -X -q -t -A -v ON_ERROR_STOP=1"
FALLOS=0
ok() { if [ "$1" = "1" ]; then echo "  OK    $2"; else echo "  FALLO $2"; FALLOS=$((FALLOS+1)); fi; }
tipos() { $PS -d "$1" -c "select string_agg(x, ',' order by x) from (select (regexp_matches(pg_get_constraintdef(oid), '''([a-z_]+)''', 'g'))[1] x from pg_constraint where conrelid = 'public.avisos'::regclass and conname = 'avisos_tipo_check') s"; }
nueva() { $PS -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$PLANTILLA' and pid <> pg_backend_pid()" >/dev/null; $PS -d postgres -c "drop database if exists $1 with (force)" >/dev/null; $PS -d postgres -c "create database $1 template $PLANTILLA" >/dev/null; }
limpiar() { for d in t371_base t371_cons; do $PS -d postgres -c "drop database if exists $d with (force)" >/dev/null 2>&1 || true; done; }
trap limpiar EXIT

echo "== Esquema BASE (la plantilla: 4 tipos) =="
nueva t371_base
ANTES="$(tipos t371_base)"; echo "  tipos antes: $ANTES"
$PS -d t371_base -f - < "$MIG" >/dev/null
DESP="$(tipos t371_base)"; echo "  tipos después: $DESP"
case "$DESP" in *interes_cotizacion_programa*) ok 1 "la 371 agrega interes_cotizacion_programa";; *) ok 0 "la 371 agrega interes_cotizacion_programa";; esac
SIN="$(echo "$ANTES" | tr ',' '\n' | while read t; do case ",$DESP," in *",$t,"*) ;; *) echo "$t";; esac; done)"
[ -z "$SIN" ] && ok 1 "no se perdió ningún tipo previo" || ok 0 "se perdieron tipos: $SIN"
$PS -d t371_base -f - < "$MIG" >/dev/null && ok 1 "re-aplicar la 371 es idempotente" || ok 0 "re-aplicar la 371 falla"
[ "$(tipos t371_base)" = "$DESP" ] && ok 1 "la re-aplicación no cambia el CHECK" || ok 0 "la re-aplicación cambió el CHECK"

echo "== Esquema CONSOLIDADO (cotizacion_publica y compra_por_vencer, con filas de esos tipos) =="
nueva t371_cons
$PS -d t371_cons -c "alter table public.avisos drop constraint avisos_tipo_check; alter table public.avisos add constraint avisos_tipo_check check (tipo = any (array['soporte_pago_nuevo'::text,'soporte_pago_reemplazado'::text,'solicitud_contrato'::text,'programa_comision_sin_configurar'::text,'cotizacion_publica'::text,'compra_por_vencer'::text]))" >/dev/null
UID_="$($PS -d t371_cons -c "select id from public.usuarios limit 1")"
if [ -z "$UID_" ]; then UID_="46100000-0000-4000-8000-0000000000aa"; $PS -d t371_cons -c "set session_replication_role = replica; insert into public.avisos (usuario_id, tipo, numero_contrato) values ('$UID_', 'cotizacion_publica', 'C-9001'), ('$UID_', 'compra_por_vencer', 'DTM-9001'), ('$UID_', 'solicitud_contrato', 'C-9002')" >/dev/null
else $PS -d t371_cons -c "insert into public.avisos (usuario_id, tipo, numero_contrato) values ('$UID_', 'cotizacion_publica', 'C-9001'), ('$UID_', 'compra_por_vencer', 'DTM-9001'), ('$UID_', 'solicitud_contrato', 'C-9002')" >/dev/null; fi
N0="$($PS -d t371_cons -c "select count(*) from public.avisos")"
$PS -d t371_cons -f - < "$MIG" >/dev/null && ok 1 "la 371 se aplica sobre la consolidada CON filas de tipos que una lista fija rechazaría" || ok 0 "la 371 falla sobre la consolidada"
T="$(tipos t371_cons)"; echo "  tipos después: $T"
for t in cotizacion_publica compra_por_vencer programa_comision_sin_configurar solicitud_contrato interes_cotizacion_programa; do case ",$T," in *",$t,"*) ok 1 "tipo conservado/agregado: $t";; *) ok 0 "tipo perdido: $t";; esac; done
[ "$($PS -d t371_cons -c "select count(*) from public.avisos")" = "$N0" ] && ok 1 "ningún aviso se perdió ($N0 filas)" || ok 0 "cambió el número de avisos"

echo "== Rollback =="
$PS -d t371_cons -f - < "$RB" >/dev/null && ok 1 "el rollback corre sin intereses registrados" || ok 0 "el rollback falla"
T2="$(tipos t371_cons)"; echo "  tipos tras rollback: $T2"
case ",$T2," in *",interes_cotizacion_programa,"*) ok 0 "el rollback quita el tipo nuevo";; *) ok 1 "el rollback quita SOLO el tipo nuevo";; esac
for t in cotizacion_publica compra_por_vencer programa_comision_sin_configurar solicitud_contrato; do case ",$T2," in *",$t,"*) ok 1 "tras el rollback se conserva $t";; *) ok 0 "tras el rollback se perdió $t";; esac; done
$PS -d t371_cons -f - < "$MIG" >/dev/null && ok 1 "re-aplicar tras el rollback funciona" || ok 0 "re-aplicar tras el rollback falla"
$PS -d t371_cons -c "insert into public.cotizaciones (tenant, tipo, modo, codigo, share_token) values ('mayorista', 'programa', 'simple', 'C-T371', gen_random_uuid())" >/dev/null
$PS -d t371_cons -c "insert into public.cotizacion_programa_intereses (cotizacion_id) select id from public.cotizaciones where codigo = 'C-T371'" >/dev/null
if $PS -d t371_cons -f - < "$RB" >/dev/null 2>&1; then ok 0 "el rollback debía RECHAZARSE con un interés registrado"; else ok 1 "el rollback se NIEGA con un interés registrado (no pierde datos)"; fi
echo; if [ "$FALLOS" = 0 ]; then echo "=== 371: CICLO DE VIDA CORRECTO ==="; else echo "=== 371: $FALLOS FALLO(S) ==="; exit 1; fi
