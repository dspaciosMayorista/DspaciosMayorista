#!/bin/sh
# ──────────────────────────────────────────────────────────────────────────
# PR #461 · RUTA DE MIGRACIÓN de avisos_tipo_check con la 355 ORIGINAL SIN EDITAR (regla: no se editan migraciones), probada en PostgreSQL REAL desechable.
# La 355 original reemplaza avisos_tipo_check por una lista FIJA: en una base con la consolidación 340/343 y filas de esos tipos, FALLA; sin filas, borra tipos.
# Un arreglo posterior a una 355 que falla no sirve: por eso el camino es un BOOTSTRAP (bootstrap_355_conserva_avisos.sql, derivado de la 355 por
# generar_bootstrap_355.mjs) que se usa EN LUGAR de la 355 cuando preflight_355 lo indica, más la 362 para las bases donde la 355 original YA corrió.
# Esquemas: LÍNEA BASE main (≤ 352) y CONSOLIDADA (base + 340, 341, 342, 343, 344, 346, 348, 349; la 345 y la 347 exigen la 333/339, ajenas a avisos).
# Uso (desde dspacios-travel/): sh supabase/scripts/test_461_avisos_ruta.sh <contenedor> <plantilla352> <dir_migraciones_consolidada>
# SOLO contenedor desechable. No toca nada remoto.
# ──────────────────────────────────────────────────────────────────────────
set -eu
export MSYS_NO_PATHCONV=1
CT="${1:?contenedor}"; PL="${2:?plantilla352}"; CONS="${3:?directorio de migraciones de la consolidada}"
AQUI="$(cd "$(dirname "$0")" && pwd)"; APP="$(cd "$AQUI/../.." && pwd)"; MIG="$APP/supabase/migrations"
P="docker exec -i -e PGPASSWORD=postgres $CT psql -h 127.0.0.1 -U supabase_admin -X -q -t -A -v ON_ERROR_STOP=1"
F355="$MIG/20260601000355_programa_comision_b2b.sql"; BOOT="$AQUI/bootstrap_355_conserva_avisos.sql"; F360="$MIG/20260601000360_programa_matriz_pvp_proveedor.sql"
F361="$MIG/20260601000361_programa_comision_b2b_actor_base.sql"; F362="$MIG/20260601000362_avisos_tipo_check_union.sql"
PF355="$AQUI/preflight_355_programa_comision_b2b.sql"; PC355="$AQUI/postcheck_355_programa_comision_b2b.sql"
PF362="$AQUI/preflight_362_avisos_tipo_check_union.sql"; PC362="$AQUI/postcheck_362_avisos_tipo_check_union.sql"
fallos=0; total=0
ok() { total=$((total+1)); if [ "$2" = "$3" ]; then echo "  OK    $1"; else echo "  FALLA $1 · observado=[$2] esperado=[$3]"; fallos=$((fallos+1)); fi; }
q()  { $P -d "$1" -c "$2"; }
ord() { sed 's/,/ /g' | tr ' ' '\012' | LC_ALL=C sort | paste -sd, -; }
tipos() { q "$1" "select coalesce(string_agg(m[1], ',' order by m[1]), '') from regexp_matches((select pg_get_constraintdef(oid) from pg_constraint where conrelid='public.avisos'::regclass and conname='avisos_tipo_check'), '''([^'']+)''::text', 'g') m" | ord; }
E() { printf '%s' "$1" | ord; }
glob() { $P -d "$1" < "$2" -F'|' | grep '^99|' | cut -d'|' -f5; }
fila() { $P -d "$1" < "$2" -F'|' | grep "^$3|" | cut -d'|' -f3; }
nueva() { q postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname='$1'" >/dev/null 2>&1 || true; q postgres "drop database if exists $1" >/dev/null; q postgres "create database $1 template $2" >/dev/null; }
aplicar() { $P -d "$1" < "$2" > /dev/null; }
intentar() { if $P -d "$1" < "$2" >/dev/null 2>&1; then echo "se aplicó"; else echo "falló"; fi; }
# huella de TODO el esquema público (funciones+ACL, columnas, restricciones, índices) salvo avisos_tipo_check, que difiere a propósito
huella() { q "$1" "select md5(
  coalesce((select string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,'') || p.prosecdef::text, '|' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'), '') ||
  coalesce((select string_agg(table_name || '.' || column_name || ':' || data_type || coalesce(column_default, '') || is_nullable, '|' order by table_name, column_name) from information_schema.columns where table_schema = 'public'), '') ||
  coalesce((select string_agg(conrelid::regclass::text || conname || pg_get_constraintdef(oid), '|' order by conrelid::regclass::text, conname) from pg_constraint where connamespace = 'public'::regnamespace and conname <> 'avisos_tipo_check'), '') ||
  coalesce((select string_agg(indexdef, '|' order by indexname) from pg_indexes where schemaname = 'public'), ''))"; }
sembrar_base() {
  q "$1" "insert into auth.users (id, email) values ('46100000-0000-4000-8000-0000000000a1', 'aviso.461@t461.test') on conflict do nothing" >/dev/null
  q "$1" "insert into public.avisos (usuario_id, tipo, numero_contrato) values ('46100000-0000-4000-8000-0000000000a1', 'soporte_pago_nuevo', 'DTM-946190'), ('46100000-0000-4000-8000-0000000000a1', 'solicitud_contrato', 'DTM-946191')" >/dev/null
}
sembrar_cons() {
  q "$1" "insert into public.avisos (usuario_id, tipo, numero_contrato, cotizacion_id) values ('46100000-0000-4000-8000-0000000000a1', 'cotizacion_publica', 'DTM-946192', 1)" >/dev/null
  q "$1" "insert into public.avisos (usuario_id, tipo, numero_contrato, ventana_tipo, ventana_id, ventana_ref, compra_fin) values ('46100000-0000-4000-8000-0000000000a1', 'compra_por_vencer', 'DTM-946193', 'paquete', 1, 1, date '2027-03-01')" >/dev/null
}
filas_md5() { q "$1" "select md5(coalesce(string_agg(to_jsonb(a)::text, '|' order by id), '')) from public.avisos a"; }
BASE3="soporte_pago_nuevo,soporte_pago_reemplazado,solicitud_contrato"

echo "== G · el bootstrap es la derivación EXACTA de la 355 original (y la 355 original no se tocó)"
ok "G la 355 del árbol de trabajo es byte a byte la del PR (hash de blob)" "$(cd "$APP" && git hash-object supabase/migrations/20260601000355_programa_comision_b2b.sql)" "63c2dbff8f0ae595f5aba257f244705db9cb0d5c"
ok "G el bootstrap versionado = generar_bootstrap_355.mjs (derivación exacta)" "$(cd "$APP" && node supabase/scripts/generar_bootstrap_355.mjs --verificar >/dev/null 2>&1 && echo si || echo no)" "si"

# plantilla de la consolidada (una vez): base + 340…349 aplicables
nueva t461cons_tpl "$PL"
for n in 340 341 342 343 344 346 348 349; do $P -d t461cons_tpl < "$(ls "$CONS"/20260601000${n}_*.sql)" > /dev/null; done

echo "== A · LÍNEA BASE main: la 355 ORIGINAL funciona → 360 → 361 → 362"
nueva t461a "$PL"; sembrar_base t461a
ok "A preflight_355 = usar la 355 ORIGINAL (la base solo admite los 3 tipos de la 323)" "$(glob t461a "$PF355")" "LISTA PARA APLICAR: usar la 355 ORIGINAL"
aplicar t461a "$F355"; HA="$(huella t461a)"; aplicar t461a "$F360"; aplicar t461a "$F361"
ok "A tipos tras la 355 original = 3 base + programa_comision_sin_configurar" "$(tipos t461a)" "$(E "$BASE3,programa_comision_sin_configurar")"
ok "A filas de avisos conservadas (2)" "$(q t461a "select count(*) from public.avisos")" "2"
ok "A postcheck_355 = CORRECTA" "$(glob t461a "$PC355")" "CORRECTA"
ok "A preflight_362 = NO NECESARIA" "$(glob t461a "$PF362")" "NO NECESARIA (todos los tipos ya están admitidos)"
H="$(tipos t461a)"; aplicar t461a "$F362"
ok "A la 362 no cambia nada cuando ya está todo (idempotente)" "$(tipos t461a)" "$H"
ok "A postcheck_362 = 362 CORRECTA" "$(glob t461a "$PC362")" "362 CORRECTA"
ok "A preflight_355 sobre la base ya migrada = YA APLICADA" "$(glob t461a "$PF355" | cut -c1-11)" "YA APLICADA"
ok "A el bootstrap se NIEGA donde la 355 ya corrió y no cambia nada" "$(intentar t461a "$BOOT")|$(tipos t461a)" "falló|$(E "$BASE3,programa_comision_sin_configurar")"

echo "== A2 · el bootstrap en la línea base deja EXACTAMENTE el mismo esquema que la 355 original"
nueva t461a2 "$PL"; sembrar_base t461a2
aplicar t461a2 "$BOOT"
ok "A2 huella del esquema público (sin avisos_tipo_check) = la de la 355 original" "$(huella t461a2)" "$HA"
ok "A2 tipos de aviso = los de la 355 original" "$(tipos t461a2)" "$(E "$BASE3,programa_comision_sin_configurar")"

echo "== B · CONSOLIDADA con filas de 340/343 (la 355 original NO corrió): preflight → bootstrap → 360 → 361 → 362"
nueva t461b t461cons_tpl; sembrar_base t461b; sembrar_cons t461b; FB="$(filas_md5 t461b)"
ok "B antes: la consolidada admite cotizacion_publica y compra_por_vencer" "$(tipos t461b)" "$(E "$BASE3,compra_por_vencer,cotizacion_publica")"
ok "B preflight_355 detecta la incompatibilidad y manda a USAR el bootstrap" "$(glob t461b "$PF355")" "LISTA PARA APLICAR: USAR bootstrap_355_conserva_avisos.sql (la 355 original NO es compatible con los avisos de esta base)"
ok "B preflight_355 fila 7 lista los tipos que la original borraría/rompería" "$(fila t461b "$PF355" 7)" "compra_por_vencer, cotizacion_publica"
ok "B la 355 ORIGINAL falla en esta base (no es camino válido)" "$(intentar t461b "$F355")" "falló"
ok "B tras ese fallo no cambió nada (4 filas idénticas, CHECK igual)" "$(filas_md5 t461b)|$(tipos t461b)" "$FB|$(E "$BASE3,compra_por_vencer,cotizacion_publica")"
aplicar t461b "$BOOT"; aplicar t461b "$F360"; aplicar t461b "$F361"
ok "B tipos tras el bootstrap = todos conservados + programa" "$(tipos t461b)" "$(E "$BASE3,compra_por_vencer,cotizacion_publica,programa_comision_sin_configurar")"
ok "B las 4 filas de avisos siguen BYTE A BYTE idénticas" "$(filas_md5 t461b)" "$FB"
ok "B el CHECK de compra_por_vencer (343) sigue intacto" "$(q t461b "select count(*) from pg_constraint where conrelid='public.avisos'::regclass and conname='avisos_compra_coherente_check'")" "1"
ok "B postcheck_355 = CORRECTA" "$(glob t461b "$PC355")" "CORRECTA"
ok "B preflight_362 = NO NECESARIA" "$(glob t461b "$PF362")" "NO NECESARIA (todos los tipos ya están admitidos)"
aplicar t461b "$F362"; ok "B la 362 posterior no cambia nada" "$(tipos t461b)|$(filas_md5 t461b)" "$(E "$BASE3,compra_por_vencer,cotizacion_publica,programa_comision_sin_configurar")|$FB"
ok "B se pueden insertar los tres tipos nuevos de nuevo" "$(q t461b "insert into public.avisos (usuario_id, tipo, numero_contrato) values ('46100000-0000-4000-8000-0000000000a1', 'programa_comision_sin_configurar', 'DTM-946194') returning 'insertado'" | head -1)" "insertado"

echo "== C · tras una 355 original que FALLÓ, el bootstrap igual funciona (no es una reparación posterior)"
nueva t461c t461cons_tpl; sembrar_base t461c; sembrar_cons t461c; FC="$(filas_md5 t461c)"
ok "C la 355 original falla" "$(intentar t461c "$F355")" "falló"
ok "C no quedaron columnas a medias de la 355" "$(q t461c "select count(*) from information_schema.columns where table_name='programas' and column_name='pct_participacion_b2b'")" "0"
aplicar t461c "$BOOT"
ok "C el bootstrap se aplica y conserva tipos y filas" "$(tipos t461c)|$(filas_md5 t461c)" "$(E "$BASE3,compra_por_vencer,cotizacion_publica,programa_comision_sin_configurar")|$FC"

echo "== D · consolidada SIN filas: el bootstrap = la 355 original en TODO excepto en conservar los tipos"
nueva t461d t461cons_tpl; sembrar_base t461d
aplicar t461d "$F355"
ok "D la 355 ORIGINAL (sin filas de 340/343) borra dos tipos" "$(tipos t461d)" "$(E "$BASE3,programa_comision_sin_configurar")"
ok "D preflight_362 detecta el daño (base donde la original YA corrió)" "$(glob t461d "$PF362")" "APLICAR LA 362 (hay tipos exigidos sin admitir)"
HD="$(huella t461d)"
aplicar t461d "$F362"
ok "D la 362 restaura la unión (camino de reparación para bases donde la original ya corrió)" "$(tipos t461d)" "$(E "$BASE3,compra_por_vencer,cotizacion_publica,programa_comision_sin_configurar")"
ok "D postcheck_362 = 362 CORRECTA" "$(glob t461d "$PC362")" "362 CORRECTA"
nueva t461d2 t461cons_tpl; sembrar_base t461d2
aplicar t461d2 "$BOOT"
ok "D2 huella del esquema (sin avisos_tipo_check) con el bootstrap = con la 355 original, sobre el esquema consolidado" "$(huella t461d2)" "$HD"

echo "== E · ORDEN INVERTIDO: 355 original y DESPUÉS la 340 (lista fija) → la 362 repara"
nueva t461e "$PL"; sembrar_base t461e
aplicar t461e "$F355"; aplicar t461e "$F360"
aplicar t461e "$(ls "$CONS"/20260601000340_*.sql)"
ok "E la 340 aplicada después borra programa_comision_sin_configurar" "$(tipos t461e)" "$(E "$BASE3,cotizacion_publica")"
ok "E preflight_362 lo detecta" "$(glob t461e "$PF362")" "APLICAR LA 362 (hay tipos exigidos sin admitir)"
aplicar t461e "$F362"
ok "E la 362 restaura la unión" "$(tipos t461e)" "$(E "$BASE3,cotizacion_publica,programa_comision_sin_configurar")"
ok "E postcheck_362 = 362 CORRECTA" "$(glob t461e "$PC362")" "362 CORRECTA"

for d in t461a t461a2 t461b t461c t461d t461d2 t461e t461cons_tpl; do q postgres "drop database if exists $d" >/dev/null 2>&1 || true; done
echo "──────────"
echo "avisos_tipo_check · ruta de migración con la 355 SIN EDITAR: $((total-fallos))/$total comprobaciones OK, $fallos fallos"
[ "$fallos" -eq 0 ]
