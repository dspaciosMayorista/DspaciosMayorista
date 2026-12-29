#!/bin/sh
# ──────────────────────────────────────────────────────────────────
# SOPORTES DE PAGO (#86) · recorrido de integración REAL: cargadores y páginas del portal (app/portal/b2b/*, lib/portal/*, lib/auth/*) por HTTP contra PostgREST
# propio y PostgreSQL local desechable con el esquema 001-281 (la plantilla), con sesiones `authenticated` de dos aliados (RLS y RPC reales).
# Solo se simulan la sesión (auth.getUser) y next/headers; ningún dato ni permiso. SOLO Docker local y desechable.
#
# Uso (desde dspacios-travel/):
#   sh supabase/scripts/test_281_acciones.sh <base_nueva> [contenedor_pg] [plantilla]
#     base_nueva    nombre NUEVO: ^t281a_[a-z0-9_]{1,40}$ y que NO exista. Se crea desde la plantilla (001-281) y se borra al final (KEEP=1 la conserva).
#     contenedor_pg postgres local desechable (por defecto pg86soportes).
#     plantilla     base con 001-280 aplicadas (preparar_esquema_local.sh <contenedor> 280 plantilla86). Solo se lee.
#
# Propiedad (lo único que este script borra): la base (solo si lleva la marca de ESTA corrida), un rol de login propio test281a_auth_<token>, una red
# docker propia red281a_<token> y un contenedor PostgREST propio pgrst281a_<sufijo> (etiqueta dspacios.test281a=<token>). Si el nombre ya existe, termina sin tocarlo.
# ──────────────────────────────────────────────────────────────────
set -eu
DB="${1:-}"
CT="${2:-pg86soportes}"
PLANTILLA="${3:-plantilla86}"
IMAGEN_REST="${PG281A_IMAGEN_REST:-public.ecr.aws/supabase/postgrest:v16.4}"
export MSYS_NO_PATHCONV=1

nombre_ok() { printf '%s' "$1" | grep -Eq "$2"; }
nombre_ok "$DB" '^t281a_[a-z0-9_]{1,40}$' || { echo "Base inválida: usa un nombre nuevo ^t281a_[a-z0-9_]{1,40}\$." >&2; exit 2; }
nombre_ok "$CT" '^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$' || { echo "Contenedor inválido." >&2; exit 2; }
nombre_ok "$PLANTILLA" '^[a-z][a-z0-9_]{0,62}$' || { echo "Plantilla inválida." >&2; exit 2; }
[ "$DB" != "$PLANTILLA" ] || { echo "La base no puede ser la plantilla." >&2; exit 2; }

hex() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
TOKEN="$(hex 8)"
SUFIJO="${PG281A_SUFIJO:-$(hex 5)}"
nombre_ok "$SUFIJO" '^[a-z0-9]{6,16}$' || { echo "PG281A_SUFIJO inválido." >&2; exit 2; }
REST="pgrst281a_$SUFIJO"
RED="red281a_$TOKEN"
ROL="test281a_auth_$TOKEN"
SECRETO="local-281a-$(hex 24)"
CLAVE="c281a$(hex 12)"
MARCA="test_281_acciones $TOKEN"
AQUI="$(cd "$(dirname "$0")" && pwd)"
APP="$(cd "$AQUI/../.." && pwd)"
PS="docker exec -i -e PGPASSWORD=postgres $CT psql -h 127.0.0.1 -U supabase_admin -X -q -t -A -v ON_ERROR_STOP=1"

BASE_PROPIA=0
ROL_PROPIO=0
RED_PROPIA=0
limpiar() {
  st=$?
  for intento in 1 2; do
    ids="$(docker ps -aq --filter "label=dspacios.test281a=$TOKEN" 2>/dev/null || true)"
    [ -z "$ids" ] && break
    docker rm -f $ids >/dev/null 2>&1 || sleep 2
  done
  [ -n "$(docker ps -aq --filter "label=dspacios.test281a=$TOKEN" 2>/dev/null || true)" ] && echo "AVISO: quedó el contenedor con etiqueta dspacios.test281a=$TOKEN" >&2
  if [ "$RED_PROPIA" = 1 ]; then
    docker network disconnect "$RED" "$CT" >/dev/null 2>&1 || true
    docker network rm "$RED" >/dev/null 2>&1 || echo "AVISO: no se pudo borrar la red $RED" >&2
  fi
  if [ "$BASE_PROPIA" = 1 ] && [ "${KEEP:-}" != 1 ]; then
    marca="$($PS -d postgres -c "select shobj_description(oid, 'pg_database') from pg_database where datname = '$DB'" 2>/dev/null || true)"
    if [ "$marca" = "$MARCA" ]; then
      borrada=0
      for intento in 1 2 3 4 5; do
        if $PS -d postgres -c "drop database $DB" >/dev/null 2>&1; then borrada=1; break; fi
        sleep 2
      done
      [ "$borrada" = 1 ] || echo "AVISO: no se pudo borrar $DB (sigue con su marca; bórrala a mano)" >&2
    else
      echo "AVISO: $DB no lleva la marca de esta corrida; no se borra." >&2
    fi
  fi
  [ "$ROL_PROPIO" = 1 ] && { $PS -d postgres -c "drop role if exists $ROL" >/dev/null 2>&1 || echo "AVISO: no se pudo borrar el rol $ROL" >&2; }
  exit "$st"
}
trap limpiar EXIT
trap 'exit 130' INT TERM

docker inspect -f '{{.State.Running}}' "$CT" 2>/dev/null | grep -qx true || { echo "El contenedor $CT no está corriendo." >&2; exit 2; }
[ "$($PS -d postgres -c "select count(*) from pg_database where datname = '$PLANTILLA'")" = 1 ] || { echo "No existe la plantilla $PLANTILLA." >&2; exit 2; }
if [ "$($PS -d postgres -c "select count(*) from pg_database where datname = '$DB'")" != 0 ]; then
  echo "La base $DB ya existe: no se toca. Usa otro nombre." >&2; exit 3
fi
if docker inspect "$REST" >/dev/null 2>&1; then echo "El contenedor $REST ya existe: no se toca." >&2; exit 3; fi

# Base propia desde la plantilla (con reintentos: la plantilla no puede tener sesiones abiertas).
creada=0
for i in 1 2 3 4 5 6; do
  $PS -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$PLANTILLA' and pid <> pg_backend_pid()" >/dev/null 2>&1 || true
  if $PS -d postgres -c "create database $DB template $PLANTILLA" >/dev/null 2>&1; then creada=1; break; fi
  sleep 1
done
[ "$creada" = 1 ] || { echo "No se pudo crear $DB: no se toca nada." >&2; exit 3; }
BASE_PROPIA=1
$PS -d postgres -c "comment on database $DB is '$MARCA'" >/dev/null
$PS -d "$DB" -c "select exists (select 1 from information_schema.columns where table_name = 'aliados' and column_name = 'activo')" | grep -qx t
$PS -d "$DB" -c "alter table storage.buckets add column if not exists file_size_limit bigint, add column if not exists allowed_mime_types text[]" >/dev/null
# Plantilla antigua (001-280): se aplican la 281, la 284 y la 285. Plantilla completa (001-326): ya están y se omiten.
if [ "$($PS -d "$DB" -c "select coalesce(to_regclass('public.contrato_soportes_pago')::text, 'no')")" = no ]; then
  $PS -1 -d "$DB" -f - < "$APP/supabase/migrations/20260601000281_soportes_pago.sql" >/dev/null
  # #75: las acciones reales declaran la identidad del contrato (cabecera x-contratos) y las funciones soporte_* la verifican → hacen falta la 284 y la 285.
  for m in 20260601000284_identidad_contrato 20260601000285_identidad_funciones_storage; do $PS -1 -d "$DB" -f - < "$APP/supabase/migrations/$m.sql" >/dev/null; done
fi
# 339: cupo adicional (soportes vigentes <= pagos + 1). PG281A_SIN_339=1 prueba la regla anterior (281 sola).
# La 339 solo se aplica si la base sigue en la definición de la 281 (una plantilla que ya trae 339/345/354 NO se repite: la 339 abortaría a propósito sobre una versión posterior).
if [ "${PG281A_SIN_339:-}" != 1 ] && [ -f "$APP/supabase/migrations/20260601000339_soportes_pago_cupo_adicional.sql" ] \
   && [ "$($PS -d "$DB" -c "select md5(replace(prosrc, chr(13), '')) from pg_proc where oid = to_regprocedure('public.f281_soportes_insert()')")" = b0ca477d9cd9917c888a93ff0cb208a4 ]; then
  $PS -1 -d "$DB" -f - < "$APP/supabase/migrations/20260601000339_soportes_pago_cupo_adicional.sql" >/dev/null
fi

# Entorno (NO es esquema de la app): el auth.uid()/auth.role() de Supabase alojado leen el JWT de request.jwt.claims (PostgREST ya no fija los GUC legados).
$PS -d "$DB" >/dev/null <<'SQL'
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))::text
$$;
SQL

# Rol de login propio para PostgREST y red propia (PostgREST llega al Postgres por nombre de contenedor).
$PS -d postgres -c "create role $ROL login noinherit password '$CLAVE'" >/dev/null
ROL_PROPIO=1
$PS -d postgres -c "grant anon, authenticated, service_role to $ROL" >/dev/null
docker network create "$RED" >/dev/null
RED_PROPIA=1
docker network connect "$RED" "$CT" >/dev/null

docker run -d --name "$REST" --network "$RED" --label "dspacios.test281a=$TOKEN" -p "127.0.0.1::3000" \
  -e PGRST_DB_URI="postgres://$ROL:$CLAVE@$CT:5432/$DB" \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET="$SECRETO" -e PGRST_DB_MAX_ROWS=1000 \
  "$IMAGEN_REST" >/dev/null
i=0
until docker logs "$REST" 2>&1 | grep -q "Schema cache loaded"; do
  i=$((i + 1)); [ "$i" -gt 60 ] && { docker logs "$REST" >&2; echo "PostgREST no arrancó" >&2; exit 1; }
  sleep 1
done
PUERTO_REST="$(docker port "$REST" 3000/tcp | head -1 | sed 's/.*://')"
nombre_ok "$PUERTO_REST" '^[0-9]+$' || { echo "No se pudo leer el puerto de $REST." >&2; exit 1; }

cd "$APP"
PG281A_BASE="$DB" PG281A_CONTENEDOR="$CT" PG281A_POSTGREST="http://127.0.0.1:$PUERTO_REST" PG281A_JWT_SECRET="$SECRETO" \
  node --experimental-test-module-mocks --experimental-loader ./pruebas/support/reactLoader.mjs \
       --test --test-force-exit --test-timeout=180000 --test-concurrency=1 --test-reporter="${PG281A_REPORTER:-spec}" \
       ${PG281A_FILTRO:+--test-name-pattern="$PG281A_FILTRO"} pruebas/soportesPago281.pg.ts
