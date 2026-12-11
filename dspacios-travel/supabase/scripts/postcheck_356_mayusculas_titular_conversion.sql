-- 356 · POSTCHECK (solo lectura, UNA consulta): ¿quedó bien aplicada la 356? control · observado · esperado · estado.
with c(orden, control, observado, esperado) as (
  select 1, 'p75_priv.convertir_cotizacion_base sigue existiendo con la misma firma',
    (to_regprocedure('p75_priv.convertir_cotizacion_base(bigint, uuid)') is not null)::text, 'true'
  union all select 2, 'el cuerpo nuevo contiene los 3 upper() agregados (nombre_cliente, ventas.cliente, abonos.cliente)',
    (select (
       p.prosrc like '%upper(btrim(coalesce(v_payload#>>%{cliente,nombres}%'
       and p.prosrc like '%coalesce(upper(v_cliente),%'
     )::text
     from pg_proc p where p.oid = to_regprocedure('p75_priv.convertir_cotizacion_base(bigint, uuid)')), 'true'
  union all select 3, 'convertir_cotizacion_manual_controlada / convertir_cotizacion_din / convertir_cotizacion_a_contrato sin tocar (siguen delegando)',
    (to_regprocedure('public.convertir_cotizacion_manual_controlada(bigint,uuid)') is not null
     and to_regprocedure('public.convertir_cotizacion_din(bigint,uuid)') is not null
     and to_regprocedure('public.convertir_cotizacion_a_contrato(bigint,uuid)') is not null)::text, 'true'
  union all select 4, 'cotizaciones.cliente/payload NUNCA se reescriben por esta migración (es DDL de función, sin UPDATE de datos)',
    (select count(*)::text from pg_proc p where p.oid = to_regprocedure('p75_priv.convertir_cotizacion_base(bigint, uuid)')
       and p.prosrc not ilike '%update public.cotizaciones%set%cliente%'), '1'
  union all select 5, 'grants de la función — informativo: 356 es CREATE OR REPLACE puro, nunca toca grants',
    (
      select string_agg(grantee::text, ',' order by grantee) from (
        select 'service_role' grantee where has_function_privilege('service_role', 'p75_priv.convertir_cotizacion_base(bigint, uuid)', 'EXECUTE')
        union all select 'authenticated' where has_function_privilege('authenticated', 'p75_priv.convertir_cotizacion_base(bigint, uuid)', 'EXECUTE')
        union all select 'anon' where has_function_privilege('anon', 'p75_priv.convertir_cotizacion_base(bigint, uuid)', 'EXECUTE')
      ) g
    ), '(ver nota)'
)
select orden, control, observado, esperado,
  case when orden = 5 then 'INFO' when observado = esperado then 'CORRECTA' else 'REVISAR' end as estado
from c order by orden;
-- NOTA control #5 (hallazgo real, FUERA del alcance de la 356): sobre la cadena real completa,
-- `p75_priv.convertir_cotizacion_base` también tiene EXECUTE para `authenticated` — a diferencia
-- de sus funciones hermanas en la propia 288 (`regla_confirmacion`, `pagado_en`, `estado_minimo`),
-- que SÍ reciben `revoke all ... from public, anon, authenticated; grant execute ... to service_role`
-- explícito justo después de definirse. `convertir_cotizacion_base` nunca recibió ese mismo cierre
-- en la 288 — parece un vacío de esa migración, no algo que la 356 introduzca o deba corregir (la
-- 356 es un CREATE OR REPLACE puro de la función, nunca toca GRANT/REVOKE). Verificado con la
-- cadena real completa en PGlite (1→352+356); informar al dueño como hallazgo aparte.
-- VEREDICTO: todas CORRECTA ⇒ 356 aplicada bien. Validación funcional real (no la cubre este
-- postcheck de solo lectura): convertir una cotización con titular en minúsculas y confirmar que
-- el contrato nuevo (ventas.cliente, contrato_pasajeros.nombre, abonos.cliente de pagos previos)
-- queda en MAYÚSCULAS con tildes/Ñ correctos, y que la fila de `cotizaciones` no cambió.
