#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
# FLUJO REAL · PR #461 — app COMPILADA (`next start`) + GoTrue REAL + PostgREST REAL + base PostgreSQL REAL, todo desechable y en loopback.
# Sin cookies falsas ni GoTrue simulado: las cuentas sintéticas de la semilla inician sesión con su contraseña (Prueba461!) y el formulario real
# «Reservar programa» se ENVÍA desde Edge (CDP) a tres anchos (escritorio, intermedio, móvil real). Después se lee la base para comprobar lo guardado.
# NUNCA contra una base real. No envía correo (GoTrue con autoconfirm y sin SMTP), no toca nada remoto.
# Requisitos: `next build` hecho con NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54461 y NEXT_PUBLIC_SUPABASE_ANON_KEY=$(node supabase/scripts/real_461_jwt.mjs anon).
# Uso (desde dspacios-travel/):  sh supabase/scripts/real_461.sh <contenedor_pg> <plantilla ≤360 sin 361> [evidencia_dir]
#   La plantilla = esquema hasta la 360 (preparar_esquema_local.sh … 352 + las migraciones 355 y 360 del PR). La 361, la 362 y la semilla se aplican aquí.
# ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
set -eu
export MSYS_NO_PATHCONV=1
CT="${1:?contenedor}"; PLANTILLA="${2:?plantilla}"; EVID="${3:-./.real461}"
AQUI="$(cd "$(dirname "$0")" && pwd)"; MIG="$AQUI/../migrations"
IMG_AUTH="${IMG_AUTH:-public.ecr.aws/supabase/gotrue:v2.197.0}"; IMG_REST="${IMG_REST:-public.ecr.aws/supabase/postgrest:v16.4}"
SECRETO="$(node supabase/scripts/real_461_jwt.mjs secreto)"
hex() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
T="$(hex 4)"; DB="real461_$T"; CLAVE="c$(hex 10)"; RED="real461net_$T"; AUTH="real461auth_$T"; REST="real461rest_$T"
# Puertos configurables: tras reiniciar Windows el rango 54443–54542 puede quedar RESERVADO por el sistema (netsh interface ipv4 show excludedportrange); en ese caso usar R461_P_GW/R461_P_AUTH/R461_P_REST (y compilar con la MISMA URL de la pasarela).
P_GW="${R461_P_GW:-54461}"; P_AUTH="${R461_P_AUTH:-54462}"; P_REST="${R461_P_REST:-54463}"; export R461_P_GW="$P_GW" R461_P_AUTH="$P_AUTH" R461_P_REST="$P_REST"
PS="docker exec -i -e PGPASSWORD=postgres $CT psql -h 127.0.0.1 -U supabase_admin -X -q -t -A -v ON_ERROR_STOP=1"
limpiar() { st=$?
  docker rm -f "$AUTH" "$REST" >/dev/null 2>&1 || true
  docker network disconnect "$RED" "$CT" >/dev/null 2>&1 || true; docker network rm "$RED" >/dev/null 2>&1 || true
  if [ -z "${CONSERVAR_BASE:-}" ]; then $PS -d postgres -c "drop database if exists $DB with (force)" >/dev/null 2>&1 || true; else echo "Base conservada: $DB"; fi
  exit "$st"; }
trap limpiar EXIT

$PS -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$PLANTILLA' and pid <> pg_backend_pid()" >/dev/null
$PS -d postgres -c "create database $DB template $PLANTILLA" >/dev/null
# Entorno (no esquema de la app): el esquema auth debe ser de supabase_auth_admin para que GoTrue corra sus migraciones.
$PS -d "$DB" -f - < "$AQUI/local4360/dueno_auth_local4360.sql" >/dev/null
$PS -d postgres -c "alter role authenticator with password '$CLAVE'; alter role supabase_auth_admin with password '$CLAVE';" >/dev/null
docker network create "$RED" >/dev/null; docker network connect "$RED" "$CT" --alias real461_pg
docker run -d --name "$AUTH" --network "$RED" --memory 192m -p "127.0.0.1:$P_AUTH:9999" \
  -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL="http://127.0.0.1:$P_GW" \
  -e GOTRUE_DB_DRIVER=postgres -e "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:$CLAVE@real461_pg:5432/$DB?search_path=auth" \
  -e GOTRUE_SITE_URL="http://127.0.0.1:3461" -e "GOTRUE_URI_ALLOW_LIST=http://127.0.0.1:3461/**" \
  -e GOTRUE_DISABLE_SIGNUP=true -e GOTRUE_JWT_ADMIN_ROLES=service_role -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_EXP=3600 -e "GOTRUE_JWT_SECRET=$SECRETO" \
  -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true -e GOTRUE_EXTERNAL_PHONE_ENABLED=false \
  -e GOTRUE_SMTP_HOST=127.0.0.1 -e GOTRUE_SMTP_PORT=1 -e GOTRUE_SMTP_ADMIN_EMAIL=no-responder@local.test \
  -e GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 -e GOTRUE_RATE_LIMIT_TOKEN_REFRESH=1000 -e GOTRUE_RATE_LIMIT_VERIFY=1000 -e GOTRUE_PASSWORD_MIN_LENGTH=6 \
  -e GOTRUE_LOG_LEVEL=warn "$IMG_AUTH" >/dev/null
OK=0
for i in $(seq 1 120); do
  [ "$(node -e "fetch('http://127.0.0.1:$P_AUTH/health').then(r=>console.log(r.status),()=>console.log(0))")" = 200 ] && { OK=1; break; }; sleep 2
done
[ "$OK" = 1 ] || { echo "GoTrue no arrancó:"; docker logs "$AUTH" 2>&1 | tail -15; exit 2; }
echo "GoTrue real listo (migraciones propias aplicadas sobre auth)"

# Migraciones del PR sobre la copia y semilla sintética: DESPUÉS de GoTrue, para que auth.users tenga las columnas reales y la semilla cree contraseña e identidad.
# SIN_DEFAULTS_SERVICE_ROLE=1: modela una base donde service_role NO recibe privilegios por defecto sobre las tablas NUEVAS (las migraciones deben concederlos de forma explícita).
[ -n "${SIN_DEFAULTS_SERVICE_ROLE:-}" ] && $PS -d "$DB" -c "alter default privileges for role supabase_admin in schema public revoke all on tables from service_role; alter default privileges for role postgres in schema public revoke all on tables from service_role" >/dev/null
M370="$MIG/20260601000370_programa_servicios_service_role.sql"; [ -n "${OMITIR_370:-}" ] && M370=""
M363="$MIG/20260601000363_revertir_contrato_incompleto_guardas.sql"; [ -n "${OMITIR_363:-}" ] && M363=""   # OMITIR_363=1 → baseline   # OMITIR_363=1 → baseline: reproduce el fallo de la reversión
for f in "$MIG/20260601000361_programa_comision_b2b_actor_base.sql" "$MIG/20260601000362_avisos_tipo_check_union.sql" ${M363:+"$M363"} "$MIG/20260601000364_programa_salidas_pvp_proveedor.sql" "$MIG/20260601000365_programa_hotel_vigencia_pvp_proveedor.sql" "$MIG/20260601000366_programa_pvp_proveedor_conserva_tarifas.sql" "$MIG/20260601000367_programa_servicios_adicionales.sql" "$MIG/20260601000368_programa_guardar_servicios_atomico.sql" "$MIG/20260601000369_programa_servicios_participacion_aliado.sql" ${M370:+"$M370"} "$MIG/20260601000371_cotizacion_programa_interes.sql" "$MIG/20260601000372_cotizacion_programa_conversion.sql" "$MIG/20260601000373_cotizacion_programa_reclamo_recuperacion.sql" "$AQUI/seed_461_comision_programa.sql" "$AQUI/cuentas_portal_revision_461.sql" "$AQUI/real_461_nino.sql" "$AQUI/real_461_estructuras.sql" "$AQUI/real_461_servicios.sql" "$AQUI/real_461_fee.sql" "$AQUI/real_461_asistencia.sql" "$AQUI/real_461_pvp_asistencia.sql" "$AQUI/real_461_publica.sql"; do
  ERR="$($PS -d "$DB" < "$f" 2>&1)" || { echo "No se pudo cargar $f"; echo "$ERR" | tail -6; exit 2; }
done
# Migración 374 (ronda 16b): ciclo preflight → aplicar → postcheck → rollback (vacío) → preflight → reaplicar → postcheck. UNA consulta cada script; la última fila es el veredicto.
veredicto() { $PS -d "$DB" < "$1" | tail -1; }
M374="$MIG/20260601000374_aliados_b2b_evidencia_clases.sql"; S="$AQUI"
V1="$(veredicto "$S/preflight_374_aliados_b2b_evidencia_clases.sql")"; echo "374 preflight (antes): $V1"
$PS -d "$DB" < "$M374" >/dev/null || { echo "No se pudo cargar la 374"; exit 2; }
V2="$(veredicto "$S/postcheck_374_aliados_b2b_evidencia_clases.sql")"; echo "374 postcheck: $V2"
$PS -d "$DB" < "$S/rollback_374_aliados_b2b_evidencia_clases.sql" >/dev/null || { echo "rollback 374 falló"; exit 2; }
V3="$(veredicto "$S/preflight_374_aliados_b2b_evidencia_clases.sql")"; echo "374 preflight (tras rollback): $V3"
$PS -d "$DB" < "$M374" >/dev/null || { echo "no se pudo reaplicar la 374"; exit 2; }
V4="$(veredicto "$S/postcheck_374_aliados_b2b_evidencia_clases.sql")"; echo "374 postcheck (reaplicada): $V4"
case "$V1|$V2|$V3|$V4" in *"LISTA PARA APLICAR 374"*"374 CORRECTA"*"LISTA PARA APLICAR 374"*"374 CORRECTA"*) echo "CICLO 374 OK";; *) echo "CICLO 374 FALLÓ"; exit 2;; esac
$PS -d "$DB" -c "create or replace function auth.uid() returns uuid language sql stable as \$f\$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid \$f\$" >/dev/null
[ -n "${INYECTAR_FALLO_CXP_SERVICIO:-}" ] && { $PS -d "$DB" -f - < "$AQUI/real_461_inyectar_fallo_cxp.sql" >/dev/null && echo "FALLO INYECTADO en la obligación de asistencia (solo en la copia desechable)"; }
[ -n "${INYECTAR_FALLO_ASISTENCIA:-}" ] && { $PS -d "$DB" -f - < "$AQUI/real_461_inyectar_fallo_asistencia.sql" >/dev/null && echo "FALLO INYECTADO en ventas.asistencia_medica (solo en la copia desechable)"; }
[ -n "${INYECTAR_FALLO_PASAJEROS:-}" ] && { $PS -d "$DB" -f - < "$AQUI/real_461_inyectar_fallo.sql" >/dev/null && echo "FALLO INYECTADO en contrato_pasajeros (solo en la copia desechable)"; }
docker run -d --name "$REST" --network "$RED" --memory 160m -p "127.0.0.1:$P_REST:3000" \
  -e "PGRST_DB_URI=postgres://authenticator:$CLAVE@real461_pg:5432/$DB" -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e "PGRST_JWT_SECRET=$SECRETO" -e PGRST_DB_USE_LEGACY_GUCS=false -e PGRST_DB_MAX_ROWS=1000 "$IMG_REST" >/dev/null
OK=0
for i in $(seq 1 60); do
  [ "$(node -e "fetch('http://127.0.0.1:$P_REST/').then(r=>console.log(r.status),()=>console.log(0))")" -gt 0 ] 2>/dev/null && { OK=1; break; }; sleep 1
done
[ "$OK" = 1 ] || { echo "PostgREST no arrancó"; docker logs "$REST" 2>&1 | tail -10; exit 2; }
echo "PostgREST real listo contra $DB"
mkdir -p "$EVID"
if [ -n "${SOLO_PERMISOS:-}" ]; then
  R461_ESPERA_LECTURA_OK="$([ -n "${OMITIR_370:-}" ] && echo 0 || echo 1)" R461_PS="$PS -d $DB" node --experimental-strip-types --experimental-loader ./pruebas/support/aliasLoader.mjs supabase/scripts/verificar_permisos_servicios_461.mjs 2>&1 | grep -v ExperimentalWarning | grep -v "^(node:" | grep -v "Use .node"
  exit "${PIPESTATUS:-0}"
fi
R461_FALLO_PASAJEROS="${INYECTAR_FALLO_PASAJEROS:-}" R461_FALLO_CXP_SERVICIO="${INYECTAR_FALLO_CXP_SERVICIO:-}" R461_SIN_363="${OMITIR_363:-}" R461_FEE="${SOLO_FEE:-}" R461_FALLO_ASISTENCIA="${INYECTAR_FALLO_ASISTENCIA:-}" R461_PS="$PS -d $DB" R461_EVID="$EVID" R461_PG="$CT" R461_DB="$DB" node --experimental-strip-types supabase/scripts/real_461.mjs "${MODO:-recorrer}" 2>&1 | grep -v ExperimentalWarning | grep -v "^(node:" | grep -v "Use .node"
