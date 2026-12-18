#!/bin/sh
# ──────────────────────────────────────────────────────────────────────────
# PR #461 · la inicialización de revisión (seed_461) NO es destructiva, detecta colisiones y la limpieza solo borra lo registrado.
# Se prueba en PostgreSQL REAL desechable con una base que ya trae DATOS DE REVISIÓN AJENOS (cuenta, aliado, programa, contrato) que no deben cambiar.
# Uso (desde dspacios-travel/): sh supabase/scripts/test_461_semilla.sh <contenedor> <plantilla ≤360 (con 355 y 360)>
# ──────────────────────────────────────────────────────────────────────────
set -eu
export MSYS_NO_PATHCONV=1
CT="${1:?contenedor}"; PL="${2:?plantilla}"
AQUI="$(cd "$(dirname "$0")" && pwd)"; MIG="$AQUI/../migrations"
P="docker exec -i -e PGPASSWORD=postgres $CT psql -h 127.0.0.1 -U supabase_admin -X -q -t -A -v ON_ERROR_STOP=1"
SEED="$AQUI/seed_461_comision_programa.sql"; VER="$AQUI/verificar_seed_461.sql"; LIM="$AQUI/limpiar_seed_461.sql"
fallos=0; total=0
ok() { total=$((total+1)); if [ "$2" = "$3" ]; then echo "  OK    $1"; else echo "  FALLA $1 · observado=[$2] esperado=[$3]"; fallos=$((fallos+1)); fi; }
q() { $P -d "$1" -c "$2"; }
nueva() { q postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname='$1'" >/dev/null 2>&1 || true; q postgres "drop database if exists $1" >/dev/null; q postgres "create database $1 template t461sem_tpl" >/dev/null; }
# plantilla del caso: la de entrada (≤360) + 361 + 362, como deja la guía la base antes de la semilla
q postgres "drop database if exists t461sem_tpl" >/dev/null; q postgres "create database t461sem_tpl template $PL" >/dev/null
$P -d t461sem_tpl < "$MIG/20260601000361_programa_comision_b2b_actor_base.sql" >/dev/null; $P -d t461sem_tpl < "$MIG/20260601000362_avisos_tipo_check_union.sql" >/dev/null
correr() { $P -d "$1" < "$2" > /tmp/t461_sem.out 2>&1 && echo ok || echo error; }
global() { $P -d "$1" < "$VER" -F'|' | grep '^99|' | cut -d'|' -f5; }
# huella de TODO lo ajeno a la semilla (nada con [461] / ids 46101-46199 / @t461.test)
ajeno() { q "$1" "select md5(
   coalesce((select string_agg(to_jsonb(a)::text, '|' order by id) from public.aliados a where id not in (46101, 46102)), '') ||
   coalesce((select string_agg(to_jsonb(p)::text, '|' order by id) from public.programas p where id not in (46101,46102,46103,46104,46105,46106,46107,46108,46109)), '') ||
   coalesce((select string_agg(to_jsonb(v)::text, '|' order by numero_contrato) from public.ventas v where numero_contrato not in ('DTM-946101','DTM-946102','DTM-9100')), '') ||
   coalesce((select string_agg(to_jsonb(u)::text, '|' order by id) from auth.users u where email not like '%@t461.test'), '') ||
   coalesce((select string_agg(to_jsonb(u)::text, '|' order by id) from public.usuarios u where email not like '%@t461.test'), ''))"; }
ajenos_sembrar() { # datos de revisión que ya existen en la base de TEST
  q "$1" "insert into auth.users (id, email) values ('11111111-0000-4000-8000-000000000001', 'revisor.propio@test.local')" >/dev/null
  q "$1" "update public.usuarios set nombre = 'Revisor propio', rol = 'operaciones'::rol_usuario, tenant = 'mayorista', activo = true where id = '11111111-0000-4000-8000-000000000001'" >/dev/null
  q "$1" "insert into public.aliados (id, nombre, tipo, nit, pct_comision) values (9001, 'Agencia real de revisión', 'agencia', '800123123', 0.12)" >/dev/null
  q "$1" "insert into public.proveedores (id, nombre, tipo) values (9001, 'Proveedor real de revisión', 'programa') on conflict (id) do nothing" >/dev/null
  q "$1" "insert into public.programas (id, nombre, dias, noches, moneda, vigencia_desde, vigencia_hasta, pct_mk, modo_precio, activo, publicado, proveedor_id, tipo_transporte, incluye_aereo) values (9001, 'Programa real de revisión', 4, 3, 'COP', date '2027-01-01', date '2027-12-31', 0.2, 'salida', true, false, 9001, 'ninguno', false)" >/dev/null
  q "$1" "insert into public.ventas (numero_contrato, cliente, tenant, moneda, precio_venta, financiero_estado, estado, canal, tipo_paquete, plan_nombre) values ('DTM-9001', 'Cliente real de revisión', 'mayorista', 'COP', 1000000, 'pendiente', 'pendiente', 'B2C', 'programa', 'Programa real de revisión')" >/dev/null
}
n() { q "$1" "select count(*) from $2"; }

echo "== S1 · base con datos de revisión AJENOS: la semilla se inicializa sin tocarlos"
nueva t461s1; ajenos_sembrar t461s1; H0="$(ajeno t461s1)"
ok "S1 semilla se aplica" "$(correr t461s1 "$SEED")" "ok"
ok "S1 verificar_seed_461 = SEMILLA ÍNTEGRA" "$(global t461s1)" "SEMILLA ÍNTEGRA"
ok "S1 nada ajeno cambió (cuentas, aliado, programa, contrato)" "$(ajeno t461s1)" "$H0"
ok "S1 el registro tiene 15 filas raíz + 6 de cuentas" "$(n t461s1 public.seed_461_registro)" "21"
ok "S1 la cuenta sintética puede existir con contraseña (columna encrypted_password si existe)" "$(q t461s1 "select count(*) from auth.users where email like '%@t461.test'")" "3"

echo "== S2 · segunda ejecución: se detiene y no cambia nada"
H1="$(q t461s1 "select md5(string_agg(to_jsonb(r)::text, '|' order by tabla, pk)) from public.seed_461_registro r")"; P1="$(n t461s1 public.programas)"
ok "S2 la segunda ejecución FALLA con aviso de 'YA INICIALIZADA'" "$(correr t461s1 "$SEED")" "error"
ok "S2 el mensaje dice SEMILLA 461 YA INICIALIZADA" "$(grep -c 'YA INICIALIZADA' /tmp/t461_sem.out)" "1"
ok "S2 registro y programas intactos" "$(q t461s1 "select md5(string_agg(to_jsonb(r)::text, '|' order by tabla, pk)) from public.seed_461_registro r")|$(n t461s1 public.programas)" "$H1|$P1"

echo "== S3 · colisiones: no escribe NADA"
nueva t461s3a; ajenos_sembrar t461s3a
q t461s3a "insert into public.aliados (id, nombre, tipo, nit, pct_comision) values (77, '[461] Agencia Aurora', 'agencia', '1', 0.1)" >/dev/null
Ha="$(ajeno t461s3a)"; Pa="$(n t461s3a public.programas)"
ok "S3a nombre [461] ya existente → error" "$(correr t461s3a "$SEED")" "error"
ok "S3a el mensaje lista COLISIONES" "$(grep -c 'COLISIONES' /tmp/t461_sem.out)" "1"
ok "S3a no quedó ni el registro ni programas nuevos" "$(q t461s3a "select coalesce(to_regclass('public.seed_461_registro')::text, 'sin registro')")|$(n t461s3a public.programas)|$(ajeno t461s3a)" "sin registro|$Pa|$Ha"
nueva t461s3b; ajenos_sembrar t461s3b
q t461s3b "insert into auth.users (id, email) values ('22222222-0000-4000-8000-000000000002', 'operaciones.461@t461.test')" >/dev/null
Hb="$(q t461s3b "select md5(to_jsonb(u)::text) from auth.users u where email = 'operaciones.461@t461.test'")"
ok "S3b una cuenta @t461.test ya existente → error (no se toca esa cuenta)" "$(correr t461s3b "$SEED")" "error"
ok "S3b la cuenta existente quedó idéntica y no se creó nada" "$(q t461s3b "select md5(to_jsonb(u)::text) from auth.users u where email = 'operaciones.461@t461.test'")|$(n t461s3b public.aliados)" "$Hb|1"

echo "== S4 · crear_cuentas = off: catálogo sin cuentas (se opera con la cuenta propia)"
nueva t461s4; ajenos_sembrar t461s4; H4="$(ajeno t461s4)"
sed "s/'seed461.crear_cuentas', 'on'/'seed461.crear_cuentas', 'off'/" "$SEED" > /tmp/seed_off.sql
ok "S4 se aplica con crear_cuentas = off" "$(correr t461s4 /tmp/seed_off.sql)" "ok"
ok "S4 no se creó ninguna cuenta @t461.test" "$(q t461s4 "select count(*) from auth.users where email like '%@t461.test'")" "0"
ok "S4 verificar_seed = SEMILLA ÍNTEGRA (cuentas propias)" "$(global t461s4)" "SEMILLA ÍNTEGRA"
ok "S4 lo ajeno no cambió" "$(ajeno t461s4)" "$H4"

echo "== S5 · limpieza: SOLO lo registrado o con procedencia relacional; un nombre igual NO es prueba"
# (a) reserva PROPIA con procedencia: su comisión B2B apunta por id al programa registrado 46101 (+ obligación y abono colgando)
q t461s1 "insert into public.ventas (numero_contrato, cliente, tenant, moneda, precio_venta, financiero_estado, estado, canal, tipo_paquete, plan_nombre) values ('DTM-9100', 'Reserva de la guía', 'mayorista', 'COP', 2276000, 'pendiente', 'pendiente', 'B2B', 'programa', '[461] P1 · COP salida, 10 % proveedor')" >/dev/null
q t461s1 "insert into public.aliados_b2b (numero_contrato, tenant, aliado, nit, tipo_aliado, aliado_id, precio_venta, base_comision, base_explicita, pct_comision, comision_valor, programa_id, programa_pct_proveedor, programa_pct_participacion, recobro_total, pct_recobro_aliado, aplica_retencion, pct_retencion, estado, descontada_en_precio) values ('DTM-9100', 'mayorista', '[461] Agencia Aurora', '900461001', 'agencia', 46101, 2276000, 1800000, true, 0.05, 90000, 46101, 10, 0.5, 0, 0, false, 0, 'pendiente', false)" >/dev/null
q t461s1 "insert into public.cuentas_por_pagar (numero_contrato, proveedor, valor_total) values ('DTM-9100', 'Proveedor de la guía', 1820000)" >/dev/null
# (b) CONTROL NEGATIVO: contrato AJENO con el MISMO nombre de programa y cliente «[461]», con datos financieros propios (comisión de paquete, CxP, abono, obligación prevista, aviso)
q t461s1 "insert into public.ventas (numero_contrato, cliente, tenant, moneda, precio_venta, financiero_estado, estado, canal, tipo_paquete, plan_nombre, comision_b2b) values ('DTM-9101', '[461] Cliente homónimo real', 'mayorista', 'COP', 5000000, 'pendiente', 'pendiente', 'B2B', 'bloqueo', '[461] P1 · COP salida, 10 % proveedor', 600000)" >/dev/null
q t461s1 "insert into public.aliados_b2b (numero_contrato, tenant, aliado, nit, tipo_aliado, aliado_id, precio_venta, base_comision, base_explicita, pct_comision, comision_valor, recobro_total, pct_recobro_aliado, aplica_retencion, pct_retencion, estado, descontada_en_precio) values ('DTM-9101', 'mayorista', 'Agencia real de revisión', '800123123', 'agencia', 9001, 5000000, 5000000, false, 0.12, 600000, 0, 0, false, 0, 'pendiente', false)" >/dev/null
q t461s1 "insert into public.cuentas_por_pagar (numero_contrato, proveedor, valor_total) values ('DTM-9101', 'Proveedor real de revisión', 4100000)" >/dev/null
q t461s1 "update public.ventas set financiero_estado = 'completo' where numero_contrato = 'DTM-9101'" >/dev/null
q t461s1 "insert into public.abonos (numero_contrato, valor_abono, fecha_abono) values ('DTM-9101', 1000000, date '2026-12-01')" >/dev/null
q t461s1 "insert into public.contrato_obligaciones_previstas (numero_contrato, clase, clave, payload) values ('DTM-9101', 'cxp', 'homonimo', '{\"valor_total\": 4100000}'::jsonb)" >/dev/null
q t461s1 "insert into public.avisos (usuario_id, tipo, numero_contrato) values ('11111111-0000-4000-8000-000000000001', 'solicitud_contrato', 'DTM-9101')" >/dev/null
# (c) contrato AMBIGUO: reserva interna B2C sobre un programa de la semilla, sin fila de comisión (no hay procedencia relacional)
q t461s1 "insert into public.ventas (numero_contrato, cliente, tenant, moneda, precio_venta, financiero_estado, estado, canal, tipo_paquete, plan_nombre) values ('DTM-9102', 'Cliente interno de la guía', 'mayorista', 'COP', 2276000, 'pendiente', 'pendiente', 'B2C', 'programa', '[461] P1 · COP salida, 10 % proveedor')" >/dev/null
q t461s1 "insert into public.cuentas_por_pagar (numero_contrato, proveedor, valor_total) values ('DTM-9102', 'Proveedor de la guía', 1820000)" >/dev/null
# huella BYTE A BYTE de los contratos 9101 y 9102 y de TODO lo financiero que cuelga de ellos
fin() { q "$1" "select md5(coalesce(string_agg(x, '|' order by x), '')) from (
    select 'v:' || to_jsonb(v)::text x from public.ventas v where numero_contrato in ('DTM-9101','DTM-9102')
    union all select 'b:' || to_jsonb(b)::text from public.aliados_b2b b where numero_contrato in ('DTM-9101','DTM-9102')
    union all select 'c:' || to_jsonb(c)::text from public.cuentas_por_pagar c where numero_contrato in ('DTM-9101','DTM-9102')
    union all select 'a:' || to_jsonb(a)::text from public.abonos a where numero_contrato in ('DTM-9101','DTM-9102')
    union all select 'p:' || to_jsonb(p)::text from public.contrato_obligaciones_previstas p where numero_contrato in ('DTM-9101','DTM-9102')
    union all select 'n:' || to_jsonb(n)::text from public.avisos n where numero_contrato in ('DTM-9101','DTM-9102')) z"; }
FIN0="$(fin t461s1)"; HX="$(ajeno t461s1)"
Pre="$(n t461s1 public.programas)|$(n t461s1 public.ventas)|$(n t461s1 auth.users)"
ok "S5 simulación (por defecto) termina bien" "$(correr t461s1 "$LIM")" "ok"
ok "S5 la simulación no borró nada" "$(n t461s1 public.programas)|$(n t461s1 public.ventas)|$(n t461s1 auth.users)" "$Pre"
ok "S5 la simulación anuncia como PROPIOS solo los registrados y DTM-9100 (procedencia por id)" "$(grep 'PROPIOS' /tmp/t461_sem.out | grep -c 'DTM-9100, DTM-946101, DTM-946102')" "1"
ok "S5 la simulación anuncia como AMBIGUOS el homónimo DTM-9101 y el interno DTM-9102" "$(grep 'AMBIGUOS' /tmp/t461_sem.out | grep -c 'DTM-9101, DTM-9102')" "1"
sed "s/'seed461.ejecutar',       'off'/'seed461.ejecutar',       'on'/" "$LIM" > /tmp/lim_on.sql
ok "S5 ejecución (cuentas NO) termina bien" "$(correr t461s1 /tmp/lim_on.sql)" "ok"
ok "S5 se fueron los 9 programas, la reserva con procedencia (DTM-9100) y los 2 contratos de referencia" "$(q t461s1 "select count(*) from public.programas where id between 46101 and 46109")|$(q t461s1 "select count(*) from public.ventas where numero_contrato in ('DTM-9100','DTM-946101','DTM-946102')")" "0|0"
ok "S5 lo que colgaba de DTM-9100 también se fue (comisión y CxP)" "$(q t461s1 "select count(*) from public.aliados_b2b where numero_contrato = 'DTM-9100'")|$(q t461s1 "select count(*) from public.cuentas_por_pagar where numero_contrato = 'DTM-9100'")" "0|0"
ok "S5 CONTROL NEGATIVO: el contrato homónimo y el interno siguen ahí" "$(q t461s1 "select count(*) from public.ventas where numero_contrato in ('DTM-9101','DTM-9102')")" "2"
ok "S5 CONTROL NEGATIVO: ventas, comisión, CxP, abono, obligación prevista y aviso de DTM-9101/9102 BYTE A BYTE idénticos" "$(fin t461s1)" "$FIN0"
ok "S5 lo ajeno (cuentas, aliado, programa y contratos) sigue idéntico" "$(ajeno t461s1)" "$HX"
ok "S5 el aliado registrado sin referencias ajenas se borró; el ajeno (9001) sigue" "$(q t461s1 "select count(*) from public.aliados where id in (46101, 46102)")|$(q t461s1 "select count(*) from public.aliados where id = 9001")" "0|1"
ok "S5 las cuentas sintéticas NO se borraron (borrar_cuentas = off)" "$(q t461s1 "select count(*) from auth.users where email like '%@t461.test'")" "3"
sed "s/'seed461.borrar_cuentas', 'off'/'seed461.borrar_cuentas', 'on'/" /tmp/lim_on.sql > /tmp/lim_on_cuentas.sql
ok "S5 ejecución con borrar_cuentas = on" "$(correr t461s1 /tmp/lim_on_cuentas.sql)" "ok"
ok "S5 solo se borraron las cuentas registradas (la cuenta propia queda) y el registro desaparece" "$(q t461s1 "select count(*) from auth.users where email like '%@t461.test'")|$(q t461s1 "select count(*) from auth.users where email = 'revisor.propio@test.local'")|$(q t461s1 "select coalesce(to_regclass('public.seed_461_registro')::text, 'sin registro')")" "0|1|sin registro"
ok "S5 tras limpiar dos veces, los contratos 9101/9102 y lo ajeno siguen idénticos" "$(fin t461s1)|$(ajeno t461s1)" "$FIN0|$HX"
ok "S5 re-inicializar con contratos AMBIGUOS pendientes se detiene por COLISIÓN de ventas (no los pisa)" "$(correr t461s1 "$SEED")|$(grep -c 'ventas: 1 fila' /tmp/t461_sem.out)" "error|1"
ok "S5 limpieza sin registro (base sin semilla) se niega sin borrar" "$(q t461s3a "select 1" >/dev/null; correr t461s3a "$LIM")" "error"

echo "== S6 · un aliado registrado que algo AJENO sigue usando se CONSERVA (no se anula ninguna referencia ajena)"
nueva t461s6; ajenos_sembrar t461s6
ok "S6 semilla" "$(correr t461s6 "$SEED")" "ok"
q t461s6 "insert into public.ventas (numero_contrato, cliente, tenant, moneda, precio_venta, financiero_estado, estado, canal, tipo_paquete, plan_nombre, aliado_id) values ('DTM-9200', 'Reserva ajena con aliado sintético', 'mayorista', 'COP', 1000000, 'pendiente', 'pendiente', 'B2B', 'bloqueo', 'Paquete real', 46101)" >/dev/null
F6="$(q t461s6 "select md5(to_jsonb(v)::text) from public.ventas v where numero_contrato = 'DTM-9200'")"
sed "s/'seed461.ejecutar',       'off'/'seed461.ejecutar',       'on'/" "$LIM" > /tmp/lim_on.sql
ok "S6 la limpieza termina bien" "$(correr t461s6 /tmp/lim_on.sql)" "ok"
ok "S6 el aliado 46101 se CONSERVA (lo usa DTM-9200) y 46102 se borra" "$(q t461s6 "select string_agg(id::text, ',' order by id) from public.aliados where id in (46101, 46102)")" "46101"
ok "S6 el contrato ajeno quedó byte a byte igual (no se anuló su aliado)" "$(q t461s6 "select md5(to_jsonb(v)::text) from public.ventas v where numero_contrato = 'DTM-9200'")" "$F6"
ok "S6 la simulación del informe lo anunció" "$(grep -c 'se CONSERVAN por tener referencias ajenas (46101)' /tmp/t461_sem.out)" "1"

for d in t461s1 t461s3a t461s3b t461s4 t461s6 t461sem_tpl tdbg; do q postgres "drop database if exists $d" >/dev/null 2>&1 || true; done
rm -f /tmp/seed_off.sql /tmp/lim_on.sql /tmp/lim_on_cuentas.sql /tmp/t461_sem.out
echo "──────────"
echo "seed_461 no destructiva: $((total-fallos))/$total comprobaciones OK, $fallos fallos"
[ "$fallos" -eq 0 ]
