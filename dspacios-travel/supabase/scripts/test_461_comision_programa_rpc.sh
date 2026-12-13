#!/bin/sh
# ──────────────────────────────────────────────────────────────────────────
# PR #461 · prueba REAL en PostgreSQL de la comisión B2B de Programas (355 + 361).
# SOLO contenedor desechable. No toca nada remoto, no copia datos de producción:
# el esquema sale de supabase/migrations (preparar_esquema_local.sh) y los datos
# son sintéticos (46100000-…, 9001-9006).
#
# Preparación (una vez):
#   docker run -d --name pg461 -e POSTGRES_PASSWORD=postgres public.ecr.aws/supabase/postgres:15.8.1.085
#   sh supabase/scripts/preparar_esquema_local.sh pg461 360 plantilla461
# Uso:
#   sh supabase/scripts/test_461_comision_programa_rpc.sh pg461 plantilla461
#
# Fases:
#   1  BASELINE: batería SQL con la 355 sola  → reproduce los hallazgos (se esperan fallos [361])
#   2  se aplica la 361 y se comprueba que NO cambió el resto (huella de funciones/ACL ajenas)
#   3  batería SQL con la 361                 → 0 fallos
#   4  CONCURRENCIA real con sesiones paralelas y COMMIT (base propia): lock de `programas`
#   5  postcheck de la 361 (consulta integral, solo lectura)
# ──────────────────────────────────────────────────────────────────────────
set -eu
CT="${1:?contenedor}"; PL="${2:?plantilla}"
export MSYS_NO_PATHCONV=1
AQUI="$(cd "$(dirname "$0")" && pwd)"; APP="$(cd "$AQUI/../.." && pwd)"
PSQL="docker exec -i -e PGPASSWORD=postgres $CT psql -h 127.0.0.1 -U supabase_admin -X -q -t -A -v ON_ERROR_STOP=1"
M361="$APP/supabase/migrations/20260601000361_programa_comision_b2b_actor_base.sql"
BAT="$AQUI/test_461_comision_programa_rpc.sql"
fallos=0

nueva_base() { # nombre
  $PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname='$1'" >/dev/null 2>&1 || true
  $PSQL -d postgres -c "drop database if exists $1" >/dev/null
  $PSQL -d postgres -c "create database $1 template $PL" >/dev/null
}
bateria() { # base
  $PSQL -d "$1" < "$BAT" 2>&1 | grep -E "^NOTICE:  FALLO|^ERROR|^TEST 461" | cut -c1-230
}
huella() { # base → md5 de funciones ajenas + ACL de las dos funciones nuevas
  $PSQL -d "$1" -c "select md5(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,''), '|' order by p.oid::regprocedure::text))
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname not in ('programa_crear_venta_b2b_atomica','registrar_comision_b2b_programa')"
}

echo "== FASE 1 · BASELINE con la 355 sola (los fallos [361] son la reproducción de los hallazgos)"
nueva_base t461_a
H0="$(huella t461_a)"
bateria t461_a | tee /tmp/t461_base.out
N0="$(grep -c "^NOTICE:  FALLO" /tmp/t461_base.out || true)"
echo "baseline: $N0 comprobaciones que fallan sin la 361"

echo "== FASE 2 · aplicar la 361 (una transacción) y comprobar que no cambió nada más"
$PSQL -d t461_a -1 < "$M361" 2>&1 | grep -v "^WARNING" || true
H1="$(huella t461_a)"
if [ "$H0" = "$H1" ]; then echo "OK    las demás funciones públicas y sus ACL son idénticas antes/después de la 361 ($H1)"; else echo "FALLO la 361 cambió otras funciones ($H0 → $H1)"; fallos=$((fallos+1)); fi

echo "== FASE 3 · batería SQL con la 361"
bateria t461_a | tee /tmp/t461_post.out
grep -q "TEST 461 SQL: TODO OK" /tmp/t461_post.out || fallos=$((fallos+1))

echo "== FASE 4 · concurrencia con sesiones paralelas (base propia, COMMIT real)"
nueva_base t461_c
$PSQL -d t461_c -1 < "$M361" >/dev/null 2>&1
$PSQL -d t461_c <<'SQL'
insert into auth.users(id,email) values ('46100000-0000-0000-0000-0000000000c1','c1@t461.test'),('46100000-0000-0000-0000-0000000000c2','c2@t461.test');
update public.usuarios set nombre='Adm C1', rol='administracion', tenant='mayorista', activo=true where id in ('46100000-0000-0000-0000-0000000000c1','46100000-0000-0000-0000-0000000000c2');
insert into public.aliados(id,nombre,tipo) values (9101,'Agencia concurrencia','agencia');
insert into public.programas(id,nombre,moneda,modo_precio,regla_comisionable_pct_comision,pct_participacion_b2b) values (9101,'P concurrencia','COP','salida',10,0.5);
create function public.t461_llamar(p_actor uuid, p_imp numeric) returns jsonb language plpgsql as $f$
declare r jsonb;
begin
  perform set_config('role','service_role',true);
  r := public.programa_crear_venta_b2b_atomica('mayorista', p_actor, 9101, 9101, 1000000, 'COP', 'COP', p_imp, 'comisionable', 1200000,
     jsonb_build_object('contrato_uid', gen_random_uuid(), 'cliente','Cli conc','destino','D','fecha_salida','2027-03-01','pax',2,'hotel','H','canal','B2B','tipo_asesor','agencia','agencia_nombre','Agencia concurrencia'));
  reset role;
  return r;
end $f$;
SQL
C1="46100000-0000-0000-0000-0000000000c1"; C2="46100000-0000-0000-0000-0000000000c2"
cnt() { $PSQL -d t461_c -c "select (select count(*) from public.ventas where tenant='mayorista')||'|'||(select count(*) from public.aliados_b2b where programa_id=9101)||'|'||(select coalesce(pct_participacion_b2b::text,'') from public.programas where id=9101)"; }
ahora() { date +%s; }

# 4a · la RPC toma el lock de `programas` y lo sostiene; un UPDATE concurrente ESPERA y no altera los términos con los que se numeró
( $PSQL -d t461_c -c "begin; select public.t461_llamar('$C1', 50000); select pg_sleep(4); commit;" > /tmp/t461_4a_rpc.out 2>&1 ) &
sleep 1.5
T0=$(ahora); $PSQL -d t461_c -c "update public.programas set pct_participacion_b2b = 0.6 where id = 9101" >/dev/null; T1=$(ahora)
wait
ESPERA=$((T1 - T0))
if [ "$ESPERA" -ge 2 ] && grep -q '"importe": 50000' /tmp/t461_4a_rpc.out && [ "$(cnt)" = "1|1|0.6" ]; then
  echo "OK    4a el UPDATE concurrente esperó ${ESPERA}s al lock de la RPC; la venta se numeró con los términos confirmados (50000) y luego el programa quedó en 0,6"
else echo "FALLO 4a espera=${ESPERA}s estado=$(cnt) rpc=$(cat /tmp/t461_4a_rpc.out | tr -d '\n' | cut -c1-200)"; fallos=$((fallos+1)); fi

# 4b · el UPDATE sostiene el cambio y la RPC llega DESPUÉS con lo confirmado antes: espera al lock, ve los términos NUEVOS, no numera ni crea
S0="$($PSQL -d t461_c -c "select last_value from public.contrato_seq_mayorista")"
( $PSQL -d t461_c -c "begin; update public.programas set pct_participacion_b2b = 0.7 where id = 9101; select pg_sleep(4); commit;" >/dev/null 2>&1 ) &
sleep 1.5
T0=$(ahora); R="$($PSQL -d t461_c -c "select public.t461_llamar('$C1', 50000)")"; T1=$(ahora)
wait
S1="$($PSQL -d t461_c -c "select last_value from public.contrato_seq_mayorista")"
if [ $((T1 - T0)) -ge 2 ] && echo "$R" | grep -q '"ok": false' && echo "$R" | grep -q '"importe": 70000' && [ "$(cnt)" = "1|1|0.7" ] && [ "$S0" = "$S1" ]; then
  echo "OK    4b la RPC esperó $((T1 - T0))s, vio 0,7 (importe 70000), devolvió ok:false y NO numeró (secuencia $S0 = $S1) ni creó venta/comisión"
else echo "FALLO 4b espera=$((T1 - T0))s r=$R estado=$(cnt) seq $S0→$S1"; fallos=$((fallos+1)); fi

# 4c · dos reservas simultáneas del mismo programa y términos vigentes: ambas válidas, números distintos, sin duplicar comisión
$PSQL -d t461_c -c "update public.programas set pct_participacion_b2b = 0.5 where id = 9101" >/dev/null
( $PSQL -d t461_c -c "select public.t461_llamar('$C1', 50000)" > /tmp/t461_4c_1.out 2>&1 ) &
( $PSQL -d t461_c -c "select public.t461_llamar('$C2', 50000)" > /tmp/t461_4c_2.out 2>&1 ) &
wait
N1="$(grep -o '"numero": "[^"]*"' /tmp/t461_4c_1.out)"; N2="$(grep -o '"numero": "[^"]*"' /tmp/t461_4c_2.out)"
DUP="$($PSQL -d t461_c -c "select count(*) from (select numero_contrato from public.aliados_b2b where programa_id=9101 group by 1 having count(*)>1) x")"
if [ -n "$N1" ] && [ -n "$N2" ] && [ "$N1" != "$N2" ] && [ "$DUP" = "0" ] && [ "$(cnt)" = "3|3|0.5" ]; then
  echo "OK    4c dos reservas simultáneas: $N1 y $N2, una comisión por contrato, ninguna duplicada"
else echo "FALLO 4c n1=$N1 n2=$N2 dup=$DUP estado=$(cnt)"; fallos=$((fallos+1)); fi

echo "== FASE 5 · postcheck de la 361 (integral, solo lectura)"
$PSQL -d t461_a < "$AQUI/postcheck_361_programa_comision_b2b_actor_base.sql" | tee /tmp/t461_post361.out
grep -q "CORRECTA" /tmp/t461_post361.out || fallos=$((fallos+1))

$PSQL -d postgres -c "drop database if exists t461_c" >/dev/null 2>&1 || true
echo "== RESULTADO: $fallos fase(s) con fallo"
[ "$fallos" -eq 0 ]
