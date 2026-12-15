-- Read-only owner TEST postcheck. Does not inspect password hashes or reset accounts.
with expected(email, rol, aliado_id) as (
  values ('agencia.461@t461.test'::text, 'agencia'::text, 46101::bigint),
         ('freelance.461@t461.test'::text, 'freelance'::text, 46102::bigint)
), checks as (
  select e.email as control,
         format('auth=%s; perfil=%s; rol=%s; tenant=%s; activo=%s; aliado=%s; correo_confirmado=%s',
           a.id is not null, u.id is not null, coalesce(u.rol::text, 'NULL'),
           coalesce(u.tenant, 'NULL'), coalesce(u.activo::text, 'NULL'),
           coalesce(u.aliado_id::text, 'NULL'), a.email_confirmed_at is not null) as observado,
         format('Auth y perfil presentes; rol=%s; tenant=mayorista; activo=true; aliado=%s; correo confirmado', e.rol, e.aliado_id) as esperado,
         coalesce(a.id is not null and u.id = a.id and lower(u.email) = e.email
           and u.rol::text = e.rol and u.tenant = 'mayorista' and u.activo
           and u.aliado_id = e.aliado_id and a.email_confirmed_at is not null, false) as ok
    from expected e
    left join auth.users a on lower(a.email) = e.email
    left join public.usuarios u on u.id = a.id
)
select control, observado, esperado, case when ok then 'OK' else 'REVISAR' end as veredicto from checks
union all
select 'VEREDICTO GLOBAL', count(*) filter (where not ok)::text || ' control(es) fallan',
       '2 cuentas verificadas; 0 fallos',
       case when count(*) = 2 and bool_and(ok) then 'CUENTAS CORRECTAS' else 'REVISAR' end
  from checks
order by control;
