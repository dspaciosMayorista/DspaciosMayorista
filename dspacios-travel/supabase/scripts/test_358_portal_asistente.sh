#!/usr/bin/env bash
# Prueba SQL LOCAL del asistente del Portal B2B (migración 358, segunda ronda — permisos
# corregidos) en un contenedor DESECHABLE. NUNCA contra Supabase real. Acompaña a
# docs/futuro/portal-b2b-asistente.md.
#
#   stubs mínimos (usuarios/rol_usuario/mi_rol/mi_tenant/puede_ver_tenant + crm_leads/
#   crm_lead_actividades, para la FK y el insert de `portal_asistente_pedir_asesor`) →
#   preflight → 358 → postcheck →
#   RECORRIDO 1 (FAQ aprobada, aislamiento por tenant) →
#   RECORRIDO 2 (elegibilidad B2B resuelta en servidor: cuenta pendiente, inactiva o sin rol
#   B2B queda fuera de abrir/enviar/pedir_asesor Y de la lectura como "dueño") →
#   RECORRIDO 3 (traspaso a un asesor con lead en el CRM, aislamiento por aliado Y por tenant
#   sobre LECTURA y ESCRITURA del hilo, `portal_asistente_responder_bot` reservada a
#   service_role, enlace idempotente a crm_leads, y el recorrido ya probado de que el asesor
#   autorizado toma la consulta y el aliado lee su respuesta en el portal).
#
# Requisitos: Docker e imagen public.ecr.aws/supabase/postgres:15.8.1.085 ya descargada. Se
# corre desde dspacios-travel/:   sh supabase/scripts/test_358_portal_asistente.sh
set -eu
export MSYS_NO_PATHCONV=1
PG=pg358asistente
SQL="docker exec -i -e PGPASSWORD=postgres $PG psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q"
MIG358=supabase/migrations/20260601000358_portal_asistente.sql
limpiar() { docker rm -f "$PG" >/dev/null 2>&1 || true; }
trap limpiar EXIT
limpiar

docker run -d --name "$PG" -e POSTGRES_PASSWORD=postgres public.ecr.aws/supabase/postgres:15.8.1.085 >/dev/null
esperar() {
  for i in $(seq 1 120); do
    st=$(docker inspect --format '{{.State.Health.Status}}' "$PG" 2>/dev/null || echo "")
    [ "$st" = "healthy" ] && docker exec -e PGPASSWORD=postgres "$PG" psql -U supabase_admin -d postgres -qtAc "select 1" >/dev/null 2>&1 && return 0
    sleep 2
  done
  echo "Postgres no arrancó"; exit 1
}
esperar; sleep 25; esperar

echo "== stubs mínimos (usuarios + mi_rol/mi_tenant/puede_ver_tenant + crm_leads/crm_lead_actividades) =="
$SQL <<'EOF'
create type rol_usuario as enum (
  'superadmin', 'gerencia', 'administracion', 'operaciones',
  'venta', 'control_vuelo', 'agencia', 'freelance', 'cliente_final'
);
create table public.usuarios (
  id     uuid primary key,
  email  text not null unique,
  nombre text not null,
  rol    rol_usuario not null default 'venta',
  activo boolean not null default true,
  tenant text not null default 'mayorista'
);
create or replace function public.mi_rol()
returns rol_usuario language sql security definer stable as $f$
  select rol from public.usuarios where id = auth.uid() and activo;
$f$;
create or replace function public.mi_tenant() returns text
  language sql stable security definer set search_path = public as $f$
  select coalesce((select tenant from public.usuarios where id = auth.uid()), 'mayorista');
$f$;
create or replace function public.puede_ver_tenant(t text) returns boolean
  language sql stable security definer set search_path = public as $f$
  select public.mi_rol() in ('superadmin','gerencia') or public.mi_tenant() = t;
$f$;
-- Stub MÍNIMO de la bandeja del CRM (migración 202, no se replica completa aquí): solo las
-- columnas que `portal_asistente_pedir_asesor` referencia (FK + insert).
create table public.crm_leads (
  id bigserial primary key,
  tenant text not null,
  canal text not null,
  nombre text not null,
  interes text null,
  origen_detalle text null,
  creado_en timestamptz not null default now()
);
create table public.crm_lead_actividades (
  id bigserial primary key,
  lead_id bigint not null references public.crm_leads(id) on delete cascade,
  tipo text not null,
  cuerpo text not null,
  creado_en timestamptz not null default now()
);
EOF

echo "== preflight 358 (antes) =="; PRE=$($SQL -tA -F' | ' -f - < supabase/scripts/preflight_358_portal_asistente.sql); echo "$PRE"; echo "$PRE" | grep -q PREFLIGHT_OK
$SQL -f - < "$MIG358"
echo "== postcheck 358 (después) =="; POST=$($SQL -tA -F' | ' -f - < supabase/scripts/postcheck_358_portal_asistente.sql); echo "$POST"; echo "$POST" | tail -1 | grep -q VERIFICACION_OK

# ── Usuarios sintéticos ──
uid() { $SQL -tA -c "select gen_random_uuid();"; }
ALIADO_A=$(uid); ALIADO_B=$(uid); ALIADO_C_MIN=$(uid); VENTA_MAY=$(uid); ADMIN_MAY=$(uid); VENTA_MIN=$(uid)
ALIADO_PENDIENTE=$(uid); ALIADO_INACTIVO=$(uid); SIN_ROL_B2B=$(uid)
$SQL -c "
insert into public.usuarios (id, email, nombre, rol, activo, tenant) values
  ('$ALIADO_A',        'a@aliado.test',        'Aliado A',       'agencia',        true,  'mayorista'),
  ('$ALIADO_B',        'b@aliado.test',        'Aliado B',       'freelance',      true,  'mayorista'),
  ('$ALIADO_C_MIN',    'c@aliado.test',        'Aliado C Min',   'agencia',        true,  'minorista'),
  ('$VENTA_MAY',       'venta-may@t.test',     'Venta Mayorista','venta',          true,  'mayorista'),
  ('$ADMIN_MAY',       'admin-may@t.test',     'Admin Mayorista','administracion', true,  'mayorista'),
  ('$VENTA_MIN',       'venta-min@t.test',     'Venta Minorista','venta',          true,  'minorista'),
  ('$ALIADO_PENDIENTE','pend@aliado.test',     'Aliado Pendiente','agencia',       false, 'mayorista'),
  ('$ALIADO_INACTIVO', 'inactivo@aliado.test', 'Aliado Inactivo', 'freelance',     true,  'mayorista'),
  ('$SIN_ROL_B2B',     'cliente@final.test',   'Cliente Final',   'cliente_final', true,  'mayorista');
"
# Aliado_inactivo nace activo y se desactiva aparte (misma mecánica real: una cuenta B2B que
# YA tenía acceso y lo pierde), para no confundirlo con una que nunca se aprobó.
$SQL -c "update public.usuarios set activo = false where id = '$ALIADO_INACTIVO';"
como() { # uid, sql-adicional -> arma el prefijo de impersonación (dura la transacción del -c que lo use)
  echo "set local role authenticated; set local \"request.jwt.claim.sub\" = '$1';"
}

echo ""
echo "########## RECORRIDO 1 — pregunta frecuente APROBADA ##########"
echo "== alta como personal interno (venta), queda pendiente =="
FAQ_ID=$($SQL -tA -c "$(como "$VENTA_MAY") insert into public.portal_faq (tenant, pregunta, respuesta, palabras_clave, creado_por) values ('mayorista', '¿Cómo pago en cuotas?', 'Puedes pagar en cuotas desde Cartera.', array['cuotas','pago en cuotas'], '$VENTA_MAY') returning id;")
ESTADO0=$($SQL -tA -c "select estado from public.portal_faq where id = $FAQ_ID;")
[ "$ESTADO0" = "pendiente" ] || { echo "FALLA: nació con estado $ESTADO0 (debía ser pendiente)"; exit 1; }
echo "  FAQ #$FAQ_ID creada pendiente"

echo "== un aliado NO ve lo pendiente (no es una fuente verificable todavía) =="
VISTO_PEND=$($SQL -tA -c "$(como "$ALIADO_A") select count(*) from public.portal_faq where id = $FAQ_ID;")
[ "$VISTO_PEND" = "0" ] || { echo "FALLA: el aliado ve una FAQ sin aprobar"; exit 1; }
echo "  oculta para el aliado mientras está pendiente"

echo "== venta NO puede aprobar (separación de quién crea / quién aprueba) =="
if $SQL -c "$(como "$VENTA_MAY") select public.portal_faq_revisar($FAQ_ID, true);" >/dev/null 2>&1; then
  echo "FALLA: venta pudo aprobar su propia pregunta"; exit 1
fi
echo "  rechazado, como se espera"

echo "== administracion SÍ aprueba =="
$SQL -c "$(como "$ADMIN_MAY") select public.portal_faq_revisar($FAQ_ID, true);" >/dev/null
ESTADO1=$($SQL -tA -c "select estado from public.portal_faq where id = $FAQ_ID;")
[ "$ESTADO1" = "aprobada" ] || { echo "FALLA: quedó en $ESTADO1"; exit 1; }

echo "== aliado de MAYORISTA ya la ve (fuente verificable); aliado de MINORISTA NO (tenant distinto) =="
V_MAY=$($SQL -tA -c "$(como "$ALIADO_A") select count(*) from public.portal_faq where id = $FAQ_ID;")
V_MIN=$($SQL -tA -c "$(como "$ALIADO_C_MIN") select count(*) from public.portal_faq where id = $FAQ_ID;")
[ "$V_MAY" = "1" ] || { echo "FALLA: aliado de mayorista no ve la FAQ aprobada de su tenant ($V_MAY)"; exit 1; }
[ "$V_MIN" = "0" ] || { echo "FALLA: aliado de OTRO tenant ve una FAQ ajena ($V_MIN)"; exit 1; }
echo "  mayorista la ve, minorista no (tenant de la FAQ = mayorista)"

echo ""
echo "########## RECORRIDO 2 — elegibilidad B2B resuelta en SERVIDOR ##########"
echo "   (pendiente / inactiva / sin rol B2B quedan fuera de abrir, enviar, pedir asesor — y de la lectura como dueño)"
for par in "ALIADO_PENDIENTE:$ALIADO_PENDIENTE" "ALIADO_INACTIVO:$ALIADO_INACTIVO" "SIN_ROL_B2B:$SIN_ROL_B2B"; do
  nombre="${par%%:*}"; id="${par##*:}"
  echo "== $nombre no puede abrir conversación =="
  if $SQL -c "$(como "$id") select public.portal_asistente_abrir();" >/dev/null 2>&1; then
    echo "FALLA: $nombre pudo abrir conversación"; exit 1
  fi
  echo "  rechazado, como se espera"
done

echo "== se fuerza una conversación para ALIADO_PENDIENTE (vía supabase_admin, saltando el RPC) para probar que TAMPOCO puede enviar/pedir asesor sobre ella, ni leerla como dueño =="
CONV_PEND=$($SQL -tA -c "insert into public.portal_asistente_conversaciones (tenant, b2b_usuario_id) values ('mayorista', '$ALIADO_PENDIENTE') returning id;")
if $SQL -c "$(como "$ALIADO_PENDIENTE") select public.portal_asistente_enviar_cliente($CONV_PEND, 'hola');" >/dev/null 2>&1; then
  echo "FALLA: ALIADO_PENDIENTE pudo enviar un mensaje"; exit 1
fi
if $SQL -c "$(como "$ALIADO_PENDIENTE") select public.portal_asistente_pedir_asesor($CONV_PEND);" >/dev/null 2>&1; then
  echo "FALLA: ALIADO_PENDIENTE pudo pedir asesor"; exit 1
fi
VISTA_PEND=$($SQL -tA -c "$(como "$ALIADO_PENDIENTE") select count(*) from public.portal_asistente_conversaciones where id = $CONV_PEND;")
[ "$VISTA_PEND" = "0" ] || { echo "FALLA: ALIADO_PENDIENTE lee su propia conversación sin ser elegible ($VISTA_PEND)"; exit 1; }
echo "  enviar/pedir_asesor/leer: los tres rechazados para una cuenta sin acceso B2B activo"
$SQL -c "delete from public.portal_asistente_conversaciones where id = $CONV_PEND;" >/dev/null

echo ""
echo "########## RECORRIDO 3 — traspaso a un asesor, lead en el CRM, aislamiento de lectura Y escritura ##########"
echo "== el aliado A abre su conversación (SIN parámetro de tenant — lo resuelve el servidor) y escribe =="
CONV_A=$($SQL -tA -c "$(como "$ALIADO_A") select public.portal_asistente_abrir();")
$SQL -c "$(como "$ALIADO_A") select public.portal_asistente_enviar_cliente($CONV_A, 'Quiero hablar con un asesor sobre mi cotización.');" >/dev/null

echo "== portal_asistente_responder_bot es EXCLUSIVA de service_role: una sesión de aliado (o de personal interno) NO puede escribir como bot =="
if $SQL -c "$(como "$ALIADO_A") select public.portal_asistente_responder_bot($CONV_A, 'mensaje falso del bot', null, null);" >/dev/null 2>&1; then
  echo "FALLA: el aliado pudo escribir como bot"; exit 1
fi
if $SQL -c "$(como "$VENTA_MAY") select public.portal_asistente_responder_bot($CONV_A, 'mensaje falso del bot', null, null);" >/dev/null 2>&1; then
  echo "FALLA: personal interno (venta) pudo escribir como bot"; exit 1
fi
echo "  rechazado para aliado Y para personal interno (permission denied, no por regla de negocio)"

echo "== solo service_role puede invocarla — así la llama el código real del servidor (lib/portal/asistente/servidor.ts) =="
$SQL -c "set local role service_role; select public.portal_asistente_responder_bot($CONV_A, 'Listo, dejé tu consulta para un asesor. Puede que no haya nadie disponible en este instante.', 'asesor', null);" >/dev/null
echo "  aceptado como service_role"

echo "== el aliado A pide asesor: la conversación queda con_asesor y se enlaza (de aviso) a un lead nuevo del CRM =="
$SQL -c "$(como "$ALIADO_A") select public.portal_asistente_pedir_asesor($CONV_A);" >/dev/null
ESTADO_ESPERA=$($SQL -tA -c "select estado, asesor_id from public.portal_asistente_conversaciones where id = $CONV_A;")
echo "  estado tras pedir asesor: $ESTADO_ESPERA"
echo "$ESTADO_ESPERA" | grep -q "^con_asesor|$" || { echo "FALLA: estado/asesor inesperado ($ESTADO_ESPERA)"; exit 1; }

LEAD_ID=$($SQL -tA -c "select crm_lead_id from public.portal_asistente_conversaciones where id = $CONV_A;")
[ -n "$LEAD_ID" ] && [ "$LEAD_ID" != "" ] || { echo "FALLA: no quedó enlazado ningún lead del CRM"; exit 1; }
LEAD_TENANT=$($SQL -tA -c "select tenant from public.crm_leads where id = $LEAD_ID;")
[ "$LEAD_TENANT" = "mayorista" ] || { echo "FALLA: el lead quedó con tenant $LEAD_TENANT (esperado mayorista)"; exit 1; }
ACT_N1=$($SQL -tA -c "select count(*) from public.crm_lead_actividades where lead_id = $LEAD_ID;")
[ "$ACT_N1" = "1" ] || { echo "FALLA: la actividad del lead no quedó en 1 ($ACT_N1)"; exit 1; }
echo "  lead #$LEAD_ID creado en el CRM (tenant $LEAD_TENANT), 1 actividad de nota"

echo "== pedir asesor OTRA VEZ (reintento del aliado) no duplica el lead: mismo id, sigue 1 actividad =="
$SQL -c "$(como "$ALIADO_A") select public.portal_asistente_pedir_asesor($CONV_A);" >/dev/null
LEAD_ID2=$($SQL -tA -c "select crm_lead_id from public.portal_asistente_conversaciones where id = $CONV_A;")
[ "$LEAD_ID2" = "$LEAD_ID" ] || { echo "FALLA: el segundo pedido de asesor cambió el lead enlazado ($LEAD_ID -> $LEAD_ID2)"; exit 1; }
LEADS_TOTALES=$($SQL -tA -c "select count(*) from public.crm_leads where origen_detalle like '%conversación #$CONV_A%';")
[ "$LEADS_TOTALES" = "1" ] || { echo "FALLA: quedaron $LEADS_TOTALES leads para la misma conversación (debía ser 1)"; exit 1; }
ACT_N2=$($SQL -tA -c "select count(*) from public.crm_lead_actividades where lead_id = $LEAD_ID;")
[ "$ACT_N2" = "1" ] || { echo "FALLA: el reintento agregó actividades ($ACT_N2)"; exit 1; }
echo "  idempotente: mismo lead #$LEAD_ID, 1 lead en total, 1 actividad en total"

echo "== lo que ve el ALIADO mientras NO hay asesor todavía: su propio mensaje honesto, nadie prometido =="
ULTIMO=$($SQL -tA -c "$(como "$ALIADO_A") select cuerpo from public.portal_asistente_mensajes where conversacion_id = $CONV_A order by id desc limit 1;")
echo "  último mensaje visible: $ULTIMO"
case "$ULTIMO" in *"Puede que no haya nadie disponible"*) : ;; *) echo "FALLA: no se ve el aviso honesto de disponibilidad"; exit 1 ;; esac

echo "== aislamiento de LECTURA — ningún tercero ve esta conversación ni sus mensajes =="
for par in "ALIADO_B (mismo tenant):$ALIADO_B" "ALIADO_C_MIN (otro tenant):$ALIADO_C_MIN" "VENTA_MIN (asesor de otro tenant):$VENTA_MIN"; do
  nombre="${par%% \(*}"; id="${par##*:}"
  VC=$($SQL -tA -c "$(como "$id") select count(*) from public.portal_asistente_conversaciones where id = $CONV_A;")
  VM=$($SQL -tA -c "$(como "$id") select count(*) from public.portal_asistente_mensajes where conversacion_id = $CONV_A;")
  [ "$VC" = "0" ] && [ "$VM" = "0" ] || { echo "FALLA: $nombre ve la conversación/mensajes del aliado A (conv=$VC msg=$VM)"; exit 1; }
done
echo "  0 conversación, 0 mensajes para ALIADO_B, ALIADO_C_MIN y VENTA_MIN"

echo "== aislamiento de ESCRITURA — ningún tercero puede enviar, pedir asesor, tomar o responder como asesor sobre esta conversación =="
if $SQL -c "$(como "$ALIADO_B") select public.portal_asistente_enviar_cliente($CONV_A, 'intento ajeno');" >/dev/null 2>&1; then
  echo "FALLA: ALIADO_B pudo enviar un mensaje a la conversación del aliado A"; exit 1
fi
if $SQL -c "$(como "$ALIADO_C_MIN") select public.portal_asistente_pedir_asesor($CONV_A);" >/dev/null 2>&1; then
  echo "FALLA: ALIADO_C_MIN (otro tenant) pudo pedir asesor sobre la conversación del aliado A"; exit 1
fi
if $SQL -c "$(como "$VENTA_MIN") select public.portal_asistente_tomar($CONV_A);" >/dev/null 2>&1; then
  echo "FALLA: venta de minorista pudo tomar una conversación de mayorista"; exit 1
fi
if $SQL -c "$(como "$VENTA_MIN") select public.portal_asistente_responder_asesor($CONV_A, 'respuesta ajena');" >/dev/null 2>&1; then
  echo "FALLA: venta de minorista pudo responder como asesor en una conversación de mayorista"; exit 1
fi
echo "  los cuatro intentos ajenos rechazados"

echo "== un asesor del MISMO tenant SÍ la ve (sin asesor todavía) y la toma =="
VMAY_CONV=$($SQL -tA -c "$(como "$VENTA_MAY") select count(*) from public.portal_asistente_conversaciones where id = $CONV_A;")
[ "$VMAY_CONV" = "1" ] || { echo "FALLA: venta de mayorista no ve la conversación sin asesor de su tenant ($VMAY_CONV)"; exit 1; }
$SQL -c "$(como "$VENTA_MAY") select public.portal_asistente_tomar($CONV_A);" >/dev/null
DUENO=$($SQL -tA -c "select asesor_id from public.portal_asistente_conversaciones where id = $CONV_A;")
[ "$DUENO" = "$VENTA_MAY" ] || { echo "FALLA: no quedó asignado al asesor que la tomó ($DUENO)"; exit 1; }
echo "  tomada por $VENTA_MAY"

echo "== el asesor responde: el mensaje queda EN LA PLATAFORMA, el aliado lo ve en su misma conversación =="
$SQL -c "$(como "$VENTA_MAY") select public.portal_asistente_responder_asesor($CONV_A, 'Hola, soy tu asesor. Reviso tu cotización y te confirmo en unos minutos.');" >/dev/null
RESP_ALIADO=$($SQL -tA -c "$(como "$ALIADO_A") select cuerpo from public.portal_asistente_mensajes where conversacion_id = $CONV_A and remitente = 'asesor' order by id desc limit 1;")
case "$RESP_ALIADO" in *"Reviso tu cotización"*) : ;; *) echo "FALLA: el aliado no ve la respuesta del asesor ($RESP_ALIADO)"; exit 1 ;; esac
echo "  el aliado A lee la respuesta del asesor en su propia conversación: \"$RESP_ALIADO\""

echo "== aislamiento final: ni el aliado B ni el asesor de minorista ven el mensaje del asesor =="
VB_FINAL=$($SQL -tA -c "$(como "$ALIADO_B") select count(*) from public.portal_asistente_mensajes where conversacion_id = $CONV_A and remitente = 'asesor';")
VMIN_FINAL=$($SQL -tA -c "$(como "$VENTA_MIN") select count(*) from public.portal_asistente_mensajes where conversacion_id = $CONV_A and remitente = 'asesor';")
[ "$VB_FINAL" = "0" ] && [ "$VMIN_FINAL" = "0" ] || { echo "FALLA: la respuesta del asesor se filtró (B=$VB_FINAL, minorista=$VMIN_FINAL)"; exit 1; }
echo "  sin fuga: 0 y 0"

echo ""
echo "########## RECORRIDO 4 — respuesta automática TARDÍA vs. traspaso desde OTRA pestaña/sesión ##########"
echo "== el aliado B abre su conversación y escribe (todavía en modo bot) =="
CONV_RACE=$($SQL -tA -c "$(como "$ALIADO_B") select public.portal_asistente_abrir();")
$SQL -c "$(como "$ALIADO_B") select public.portal_asistente_enviar_cliente($CONV_RACE, 'Necesito ayuda con mi cotización.');" >/dev/null
MSG_BOT_ANTES=$($SQL -tA -c "select count(*) from public.portal_asistente_mensajes where conversacion_id = $CONV_RACE and remitente = 'bot';")

# El orden se fuerza con una SECUENCIA de dos sesiones separadas (no con una carrera de verdad:
# bajo carga del entorno, un "en segundo plano" + sleep de margen fijo resultó flaky — la sesión
# del traspaso a veces no terminaba antes del margen). El candado de fila (`for update`) hace que
# el resultado sea correcto sin importar QUIÉN llega primero (ver el encabezado de la migración);
# lo que hay que probar es que, cuando el traspaso YA TERMINÓ (otra sesión, otra pestaña) antes de
# que la escritura demorada llegue, esa escritura se rechaza — y eso se prueba de forma
# determinista completando primero la sesión del traspaso.
echo "== 'otra pestaña/sesión' pide un asesor — su PROPIA conexión, y se espera a que TERMINE =="
$SQL -c "$(como "$ALIADO_B") select public.portal_asistente_pedir_asesor($CONV_RACE);" >/dev/null
ESTADO_YA_TRASPASADO=$($SQL -tA -c "select estado from public.portal_asistente_conversaciones where id = $CONV_RACE;")
[ "$ESTADO_YA_TRASPASADO" = "con_asesor" ] || { echo "FALLA: el traspaso de la otra sesión no se consolidó antes de la escritura demorada ($ESTADO_YA_TRASPASADO)"; exit 1; }

echo "== la respuesta automática del bot llega DEMORADA (se calculó cuando la conversación todavía era 'bot', pero se escribe DESPUÉS del traspaso ya consolidado, en SU PROPIA sesión) =="
RESP_TARDIA=$($SQL -tA -c "set local role service_role; select public.portal_asistente_responder_bot($CONV_RACE, 'Esta respuesta llega tarde.', 'faq', null);")

[ "$RESP_TARDIA" = "" ] || { echo "FALLA: la respuesta tardía SÍ se guardó (id $RESP_TARDIA) a pesar del traspaso ya registrado"; exit 1; }
MSG_BOT_DESPUES=$($SQL -tA -c "select count(*) from public.portal_asistente_mensajes where conversacion_id = $CONV_RACE and remitente = 'bot';")
[ "$MSG_BOT_DESPUES" = "$MSG_BOT_ANTES" ] || { echo "FALLA: se agregó un mensaje de bot de más ($MSG_BOT_ANTES -> $MSG_BOT_DESPUES)"; exit 1; }
echo "  la respuesta tardía del bot NO se guardó (devolvió NULL; 0 mensajes de bot de más)"

ESTADO_RACE=$($SQL -tA -c "select estado from public.portal_asistente_conversaciones where id = $CONV_RACE;")
[ "$ESTADO_RACE" = "con_asesor" ] || { echo "FALLA: el traspaso de la otra sesión no quedó registrado (estado=$ESTADO_RACE)"; exit 1; }
LEAD_RACE=$($SQL -tA -c "select count(*) from public.crm_leads where origen_detalle like '%conversación #$CONV_RACE%';")
[ "$LEAD_RACE" = "1" ] || { echo "FALLA: la confirmación del traspaso (lead del CRM) no quedó registrada ($LEAD_RACE)"; exit 1; }
echo "  la confirmación del traspaso SÍ quedó intacta: estado con_asesor, 1 lead del CRM"

echo "== repetir la escritura tardía una SEGUNDA vez (ya con el traspaso consolidado) tampoco guarda nada =="
RESP_TARDIA2=$($SQL -tA -c "set local role service_role; select public.portal_asistente_responder_bot($CONV_RACE, 'Otra respuesta tardía.', 'faq', null);")
[ "$RESP_TARDIA2" = "" ] || { echo "FALLA: una segunda respuesta tardía SÍ se guardó (id $RESP_TARDIA2)"; exit 1; }
MSG_BOT_FINAL=$($SQL -tA -c "select count(*) from public.portal_asistente_mensajes where conversacion_id = $CONV_RACE and remitente = 'bot';")
[ "$MSG_BOT_FINAL" = "$MSG_BOT_ANTES" ] || { echo "FALLA: la segunda respuesta tardía sí agregó un mensaje ($MSG_BOT_ANTES -> $MSG_BOT_FINAL)"; exit 1; }
echo "  tampoco se guarda tras consolidado el traspaso: sigue en 0 mensajes de bot de más"

echo ""
echo "########## RECORRIDO 5 — Cerrar conversación: el aliado sigue leyendo, su siguiente consulta abre un hilo NUEVO ##########"
echo "== un asesor de OTRO tenant NO puede cerrar la conversación del aliado A (CONV_A, del recorrido 3) =="
if $SQL -c "$(como "$VENTA_MIN") select public.portal_asistente_cerrar($CONV_A);" >/dev/null 2>&1; then
  echo "FALLA: venta de minorista pudo cerrar una conversación de mayorista"; exit 1
fi

echo "== venta NO puede cerrar una conversación con_asesor que NADIE ha tomado (cerrar no 'toma' por su cuenta) =="
CONV_SIN_TOMAR=$($SQL -tA -c "$(como "$ALIADO_B") select public.portal_asistente_abrir();")
$SQL -c "$(como "$ALIADO_B") select public.portal_asistente_pedir_asesor($CONV_SIN_TOMAR);" >/dev/null
if $SQL -c "$(como "$VENTA_MAY") select public.portal_asistente_cerrar($CONV_SIN_TOMAR);" >/dev/null 2>&1; then
  echo "FALLA: venta pudo cerrar una conversación que nadie ha tomado todavía"; exit 1
fi
echo "  rechazado para otro tenant y para una conversación sin tomar, como se espera"

echo "== el asesor que la tomó (VENTA_MAY) cierra CONV_A =="
$SQL -c "$(como "$VENTA_MAY") select public.portal_asistente_cerrar($CONV_A);" >/dev/null
ESTADO_CERRADA=$($SQL -tA -c "select estado from public.portal_asistente_conversaciones where id = $CONV_A;")
[ "$ESTADO_CERRADA" = "cerrada" ] || { echo "FALLA: no quedó cerrada ($ESTADO_CERRADA)"; exit 1; }

echo "== el aliado A SIGUE leyendo la respuesta anterior del asesor (cerrada no oculta el historial) =="
LECTURA_TRAS_CERRAR=$($SQL -tA -c "$(como "$ALIADO_A") select cuerpo from public.portal_asistente_mensajes where conversacion_id = $CONV_A and remitente = 'asesor' order by id desc limit 1;")
case "$LECTURA_TRAS_CERRAR" in *"Reviso tu cotización"*) : ;; *) echo "FALLA: el aliado perdió la respuesta anterior tras cerrarse ($LECTURA_TRAS_CERRAR)"; exit 1 ;; esac
echo "  sigue leyendo: \"$LECTURA_TRAS_CERRAR\""

echo "== enviar un mensaje a la conversación CERRADA falla (no se reabre por aquí) =="
if $SQL -c "$(como "$ALIADO_A") select public.portal_asistente_enviar_cliente($CONV_A, 'otro mensaje');" >/dev/null 2>&1; then
  echo "FALLA: se pudo enviar un mensaje a una conversación cerrada"; exit 1
fi

echo "== la SIGUIENTE llamada de abrir() del aliado A crea un hilo NUEVO, atendido por el asistente (estado bot) =="
CONV_NUEVA=$($SQL -tA -c "$(como "$ALIADO_A") select public.portal_asistente_abrir();")
[ "$CONV_NUEVA" != "$CONV_A" ] || { echo "FALLA: abrir() devolvió la misma conversación cerrada ($CONV_NUEVA)"; exit 1; }
ESTADO_NUEVA=$($SQL -tA -c "select estado from public.portal_asistente_conversaciones where id = $CONV_NUEVA;")
[ "$ESTADO_NUEVA" = "bot" ] || { echo "FALLA: el hilo nuevo no nació en modo bot ($ESTADO_NUEVA)"; exit 1; }
echo "  hilo nuevo #$CONV_NUEVA en modo bot (la cerrada #$CONV_A sigue siendo legible para el aliado)"

echo ""
echo "TODO OK"
