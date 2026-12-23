-- PREFLIGHT · migración 378 — SOLO LECTURA. UNA consulta; la última fila es el veredicto.
-- Nota: el overload de 2 argumentos puede llegar aquí desde el estado de la 372 (roles superadmin/gerencia/
-- administracion/operaciones/venta, SIN config_solicitudes) — no desde el estado original de la 323. El overload
-- de 3 argumentos llega desde el estado de la 376/377 (SÍ depende de config_solicitudes todavía). "Ya aplicada"
-- se detecta por la firma EXACTA de la regla final (venta acotado por tenant, sin 'gerencia'), no por la mera
-- ausencia de config_solicitudes.
with c(orden, control, observado, esperado, ok) as (
  select 1, 'existe solicitar_contrato_cotizacion(bigint, uuid) de 2 argumentos',
         (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 2)
  union all select 2, 'existe solicitar_contrato_cotizacion(bigint, uuid, text) de 3 argumentos',
         (exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3))::text, 'true',
         exists (select 1 from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs = 3)
  union all select 3, 'la 378 NO está aplicada todavía (al menos un overload no tiene aún la regla final venta+superadmin)',
         ((select count(*) from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs in (2,3)
             and prosrc like '%r.rol = ''venta'' and r.tenant = c.tenant%' and prosrc not like '%gerencia%') < 2)::text, 'true',
         (select count(*) from pg_proc where proname = 'solicitar_contrato_cotizacion' and pronamespace = 'public'::regnamespace and pronargs in (2,3)
            and prosrc like '%r.rol = ''venta'' and r.tenant = c.tenant%' and prosrc not like '%gerencia%') < 2
  union all select 4, 'existe al menos un usuario activo con rol venta o superadmin (informativo, para que el postcheck tenga algo que verificar)',
         (select count(*)::text from public.usuarios where activo and rol in ('venta', 'superadmin')), 'cualquiera', true
)
select orden, control, observado, esperado, case when ok then 'OK' else 'FALLA' end as veredicto from c
union all
select 99, 'VEREDICTO GLOBAL', (select count(*) filter (where not ok and orden <> 4) from c)::text || ' control(es) fallan', '0', case when exists (select 1 from c where not ok and orden <> 4) then 'NO APLICAR 378' else 'LISTA PARA APLICAR 378' end
order by 1;
