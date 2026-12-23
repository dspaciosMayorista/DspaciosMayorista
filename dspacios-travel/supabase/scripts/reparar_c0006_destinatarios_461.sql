-- #461 (corrección Codex, dic-2026 — ronda 9) — Reparación PUNTUAL y de alcance NARROW para la cotización de
-- prueba C-0006. Pensado para que lo corra EL DUEÑO (nunca ejecutado de forma remota desde aquí): crea los
-- avisos 'solicitud_contrato' que falten para los destinatarios ELEGIBLES según la regla de la migración 378
-- (todo usuario activo con rol 'venta' del MISMO tenant de la cotización + todo usuario activo con rol
-- 'superadmin'), SIN duplicar ninguno ya existente, y deja `notificados` consistente con el conteo real de
-- avisos asociados a la solicitud pendiente. No toca ninguna otra cotización ni ninguna otra solicitud.
--
-- Por qué hace falta: una solicitud hecha ANTES de la migración 378 (destinatarios automáticos venta+superadmin)
-- pudo quedar con `notificados = 0` porque en ese momento no había destinatarios configurados en
-- `config_solicitudes` (o los roles no calzaban con la regla vieja) — la fila de la solicitud sigue existiendo
-- (con su mensaje, si lo hubo) pero NINGÚN destinatario llegó a recibir el aviso interno. Este script corrige esa
-- cotización puntual retroactivamente, sin tocar la lógica de negocio ni reprocesar ninguna otra solicitud.
--
-- ── Endurecido (ronda 9) ─────────────────────────────────────────────────────────────────────────────────────
-- 1) FALLA CERRADO si no hay EXACTAMENTE una cotización de PROGRAMA de MAYORISTA con codigo='C-0006' (nunca
--    "arregla la que encuentre" si el código resultara ambiguo o perteneciera a otro tenant/tipo).
-- 2) FALLA CERRADO si la cotización YA es un contrato (numero_contrato is not null) — no hay nada que notificar
--    de una solicitud que ya se convirtió.
-- 3) FALLA CERRADO si no hay EXACTAMENTE una solicitud PENDIENTE (estado = 'solicitada').
-- 4) La identidad del solicitante NUNCA se inventa: se LEE de la propia fila de la solicitud
--    (`cotizacion_solicitudes_contrato.solicitante_id`) y se valida con un diagnóstico de SOLO LECTURA contra la
--    MISMA regla de propiedad que usa `solicitar_contrato_cotizacion` (323/376/377/378): el usuario debe seguir
--    activo, con rol agencia/freelance, y (su correo = `cotizaciones.creado_por` EN MINÚSCULAS) O (su
--    `aliado_id` = `payload->'b2bAsistido'->>'aliado_id'`). Si la identidad guardada ya no calza con esa regla
--    (p. ej. el usuario se desactivó, cambió de aliado, o la cotización se editó de forma inconsistente), el
--    script se niega a reparar — reparar una solicitud con una identidad que ya no se puede validar sería peor
--    que dejarla sin avisos.
-- 5) BLOQUEO en el MISMO ORDEN que el RPC: primero `cotizaciones` (`for update`, igual que
--    `solicitar_contrato_cotizacion`), luego la fila de la solicitud pendiente (`for update`, defensivo — el RPC
--    no la bloquea explícitamente porque nunca corre dos solicitudes para la MISMA cotización en paralelo sin
--    pasar por el lock del padre; este script sí necesita ese segundo lock para que dos CORRIDAS DE REPARACIÓN
--    concurrentes nunca compitan por el mismo `UPDATE ... SET notificados`). Mientras una sesión sostiene el
--    lock de `cotizaciones`, cualquier otra sesión (otra corrida de este mismo script, o el propio RPC) que
--    intente lo mismo sobre la MISMA cotización espera a que la primera termine (COMMIT) — así una segunda
--    corrida, aunque arranque casi al mismo tiempo, siempre ve el estado YA reparado antes de decidir qué crear,
--    y el `not exists` seguirá evitando duplicados sin que haya ninguna ventana de carrera.
-- 6) Protección de duplicados preservada (`not exists`); alcance preservado (solo codigo='C-0006'); idempotente:
--    correrlo de nuevo con el estado ya reparado no crea avisos ni cambia `notificados`.
begin;

do $$
declare
  v_cot record;
  v_sol record;
  v_solicitante record;
  v_creados integer;
  v_cuenta_cot integer;
  v_cuenta_sol integer;
  v_dueno_por_correo boolean;
  v_dueno_por_aliado boolean;
begin
  -- 1) Validación de identidad de la cotización: debe existir EXACTAMENTE una, de programa, de mayorista.
  select count(*) into v_cuenta_cot
    from public.cotizaciones
   where codigo = 'C-0006' and tenant = 'mayorista' and tipo = 'programa';
  if v_cuenta_cot <> 1 then
    raise exception 'C0006_REPARACION: se esperaba EXACTAMENTE 1 cotización de programa/mayorista con codigo = ''C-0006'', se encontraron %. Abortado (fallo cerrado).', v_cuenta_cot;
  end if;

  -- 2) Bloqueo del padre, MISMO ORDEN que el RPC (cotizaciones primero, `for update`).
  select id, codigo, tenant, numero_contrato, creado_por, payload
    into v_cot
    from public.cotizaciones
   where codigo = 'C-0006' and tenant = 'mayorista' and tipo = 'programa'
   for update;

  if v_cot.numero_contrato is not null then
    raise exception 'C0006_REPARACION: la cotización C-0006 (id=%) YA es el contrato % — no hay nada que notificar de una solicitud ya convertida. Abortado (fallo cerrado).', v_cot.id, v_cot.numero_contrato;
  end if;

  -- 3) Validación de identidad de la solicitud: debe existir EXACTAMENTE una pendiente.
  select count(*) into v_cuenta_sol
    from public.cotizacion_solicitudes_contrato
   where cotizacion_id = v_cot.id and estado = 'solicitada';
  if v_cuenta_sol <> 1 then
    raise exception 'C0006_REPARACION: se esperaba EXACTAMENTE 1 solicitud PENDIENTE (estado = solicitada) para la cotización C-0006 (id=%), se encontraron %. Abortado (fallo cerrado).', v_cot.id, v_cuenta_sol;
  end if;

  -- 4) Bloqueo de la solicitud pendiente, DESPUÉS del de la cotización (mismo orden padre→hijo), defensivo
  --    contra corridas de reparación concurrentes (el RPC no la bloquea explícitamente porque nunca compite
  --    consigo mismo sin pasar antes por el lock del padre).
  select id, estado, notificados, solicitante_id
    into v_sol
    from public.cotizacion_solicitudes_contrato
   where cotizacion_id = v_cot.id and estado = 'solicitada'
   for update;

  -- 5) Identidad del solicitante: se LEE de la fila (nunca se inventa), y se valida con el MISMO criterio de
  --    propiedad que usa el RPC — diagnóstico de SOLO LECTURA, ninguna escritura todavía.
  select id, email, rol, activo, aliado_id
    into v_solicitante
    from public.usuarios
   where id = v_sol.solicitante_id;
  if not found or v_solicitante.activo is not true or v_solicitante.rol not in ('agencia', 'freelance') then
    raise exception 'C0006_REPARACION: el solicitante registrado (id=%) de la solicitud pendiente ya no es un aliado B2B activo válido — identidad inconsistente, no se repara a ciegas. Abortado (fallo cerrado).', v_sol.solicitante_id;
  end if;

  v_dueno_por_correo := coalesce(v_cot.creado_por is not null and lower(v_cot.creado_por) = lower(v_solicitante.email), false);
  v_dueno_por_aliado := coalesce(v_solicitante.aliado_id is not null and (v_cot.payload -> 'b2bAsistido' ->> 'aliado_id') = v_solicitante.aliado_id::text, false);
  if not (v_dueno_por_correo or v_dueno_por_aliado) then
    raise exception 'C0006_REPARACION: el solicitante registrado (id=%, email=%) ya NO cumple la regla de propiedad de la cotización C-0006 (ni por correo ni por aliado_id) — identidad inconsistente, no se repara a ciegas. Abortado (fallo cerrado).', v_sol.solicitante_id, v_solicitante.email;
  end if;

  -- 6) Reparación: crea SOLO los avisos que falten — nunca duplica uno que ya exista para este (usuario, cotización).
  insert into public.avisos (usuario_id, tipo, numero_contrato, cotizacion_id)
  select r.id, 'solicitud_contrato', v_cot.codigo, v_cot.id
    from public.usuarios r
   where r.activo is true
     and ((r.rol = 'superadmin') or (r.rol = 'venta' and r.tenant = v_cot.tenant))
     and not exists (
       select 1 from public.avisos a
        where a.usuario_id = r.id and a.tipo = 'solicitud_contrato' and a.cotizacion_id = v_cot.id
     );
  get diagnostics v_creados = row_count;

  -- `notificados` queda consistente con el conteo REAL de avisos ya asociados — nunca se incrementa a ciegas,
  -- así que correr el script de nuevo (cero avisos nuevos que crear) deja el mismo valor.
  update public.cotizacion_solicitudes_contrato
     set notificados = (select count(*) from public.avisos a where a.cotizacion_id = v_cot.id and a.tipo = 'solicitud_contrato')
   where id = v_sol.id;

  raise notice 'C0006_REPARACION: cotizacion_id=%, solicitud_id=%, solicitante_id=% (válido: correo=%, aliado=%), avisos creados en esta corrida=%, notificados final=%',
    v_cot.id, v_sol.id, v_sol.solicitante_id, v_dueno_por_correo, v_dueno_por_aliado, v_creados,
    (select notificados from public.cotizacion_solicitudes_contrato where id = v_sol.id);
end $$;

commit;
