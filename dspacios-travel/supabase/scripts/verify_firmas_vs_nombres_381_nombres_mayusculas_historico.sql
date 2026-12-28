-- VERIFY 381 · coherencia entre los nombres VIVOS y los congelados en las cuentas de cobro aceptadas (la última versión de cada clave). SOLO LECTURA, una sola consulta.
-- Existe porque «las tablas congeladas no cambiaron» NO demuestra que los nombres vivos sigan coincidiendo con lo que firmó la persona: una fila protegida restaurada a su nombre antiguo, o una firma tomada de
-- un dato anterior justo durante un rollback, dejan la cuenta aceptada con un nombre distinto al vivo (la app la mostraría como «el documento cambió: vuelve a aceptar»). No muestra nombres.
-- Veredicto por cuenta: OK / DISTINTO (cuál de los cuatro nombres difiere: cliente en el concepto, aliado, titular de la cuenta, compañía). Una fila DISTINTO puede deberse también a una edición legítima posterior
-- a la firma o a una celda incluida con p381.incluir_firmadas = 'SI': compárala con el estado previo; lo que no debe aparecer es una cuenta que estaba OK antes del rollback.
-- Última fila (orden 9999): resumen y veredicto global (OK si todas coinciden; REVISAR si alguna difiere).
with u as (select distinct on (a.clave) a.* from public.cuenta_cobro_aceptaciones a order by a.clave, a.version desc),
d as (
  select u.clave, u.snapshot as s, v.cliente, v.agencia_nombre, v.freelance_nombre, ab.aliado as ab_aliado, al.nombre as al_nombre, ag.razon_social, ag.nombre_comercial
  from u
  left join public.ventas v on v.numero_contrato = u.snapshot ->> 'numeroContrato'
  left join public.aliados_b2b ab on u.clave = 'ab:' || ab.id
  left join public.aliados al on al.id = u.aliado_id
  left join public.agencias ag on ag.tenant = v.tenant
),
c as (
  select clave,
         coalesce(bool_or(position(' — Cliente ' || coalesce(cliente, '~sin cliente~') in (s ->> 'concepto')) > 0), false) as concepto_ok,
         coalesce(bool_or((s #>> '{aliado,nombre}') in (ab_aliado, agencia_nombre, freelance_nombre)), false) as aliado_ok,
         coalesce(bool_or((s #>> '{aliado,titularCuenta}') is null or (s #>> '{aliado,titularCuenta}') = al_nombre), false) as titular_ok,
         coalesce(bool_or((s #>> '{compania,nombre}') in (razon_social, nombre_comercial)), false) as compania_ok
  from d group by clave
)
select 1 as orden, clave as control, 'concepto/aliado/titular/compañía'::text as observado, 'los cuatro coinciden con lo vivo'::text as esperado,
       case when concepto_ok and aliado_ok and titular_ok and compania_ok then 'OK'
            else 'DISTINTO (' || concat_ws(', ', case when not concepto_ok then 'cliente' end, case when not aliado_ok then 'aliado' end, case when not titular_ok then 'titular' end, case when not compania_ok then 'compañía' end) || ')' end as veredicto
from c
union all
select 9999, 'Resumen', count(*) || ' cuentas aceptadas · ' || count(*) filter (where not (concepto_ok and aliado_ok and titular_ok and compania_ok)) || ' con nombre vivo distinto', '0 distintas',
       case when count(*) filter (where not (concepto_ok and aliado_ok and titular_ok and compania_ok)) = 0 then 'OK' else 'REVISAR' end
from c
order by 1, 2;
