-- PREFLIGHT · migración 373 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'la 372 está aplicada (tabla de reclamos y funciones)', (to_regclass('public.cotizacion_programa_conversiones') is not null and to_regprocedure('public.cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer)') is not null)::text, 'true',
         to_regclass('public.cotizacion_programa_conversiones') is not null and to_regprocedure('public.cotizacion_programa_reclamar(bigint, uuid, bigint, text, boolean, text, uuid, uuid, integer)') is not null
  union all select 2, 'la 373 NO está aplicada todavía (sin tabla de historial)', (to_regclass('public.cotizacion_programa_contratos_reclamados') is null)::text, 'true', to_regclass('public.cotizacion_programa_contratos_reclamados') is null
  union all select 3, 'reclamos EN CURSO hoy (informativo: se conservan; la 373 los incorpora al historial)', (select count(*)::text from public.cotizacion_programa_conversiones where estado = 'reclamada'), '0', (select count(*) from public.cotizacion_programa_conversiones where estado = 'reclamada') = 0
  union all select 4, 'reclamos con encabezado en ventas pero sin vínculo (se revisarán a mano si vencen sin constancia de completo)', (select count(*)::text from public.cotizacion_programa_conversiones v where v.estado = 'reclamada' and exists (select 1 from public.ventas t where t.contrato_uid = v.contrato_uid)), '0',
         (select count(*) from public.cotizacion_programa_conversiones v where v.estado = 'reclamada' and exists (select 1 from public.ventas t where t.contrato_uid = v.contrato_uid)) = 0
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok) then 'NO APLICAR 373' else 'LISTA PARA APLICAR 373' end
order by 1;
