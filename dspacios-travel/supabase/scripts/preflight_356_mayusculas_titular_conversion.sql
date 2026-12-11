-- 356 · PREFLIGHT (solo lectura, UNA consulta): ¿se puede aplicar la 356? control · observado · esperado · estado.
with c(orden, control, observado, esperado) as (
  select 1, 'p75_priv.convertir_cotizacion_base(bigint,uuid) existe',
    (to_regprocedure('p75_priv.convertir_cotizacion_base(bigint, uuid)') is not null)::text, 'true'
  union all select 2, 'su cuerpo es EXACTAMENTE el de la migración 288 (md5 sin CR)',
    (select (md5(replace(p.prosrc, chr(13), '')) = 'edc9975010746e53e4af6a75ad9763dc')::text
       from pg_proc p where p.oid = to_regprocedure('p75_priv.convertir_cotizacion_base(bigint, uuid)')), 'true'
  union all select 3, 'locale de la base para upper() con tildes/Ñ (informativo — nunca decisivo; el motor puede no exponer lc_ctype, ej. PGlite)',
    coalesce(current_setting('lc_ctype', true), 'no disponible en este motor'), '(revisar: en_US.UTF-8/es_*.UTF-8 mayusculizan tildes/Ñ; C/C.UTF-8 puro NO — el control decisivo real es la fila 4)'
  union all select 4, 'prueba viva (DECISIVA): upper() ya mayusculiza tildes/Ñ en esta base — si da FALTA/REVISAR, NO aplicar: usar una conversión explícita en vez de upper()',
    (upper('ñ') = 'Ñ' and upper('á é í ó ú') = 'Á É Í Ó Ú')::text, 'true'
)
select orden, control, observado, esperado,
  case when orden = 3 then 'INFO' when observado = esperado then 'OK' else 'FALTA/REVISAR' end as estado
from c
order by orden;
-- VEREDICTO: si las filas 1/2/4 dan OK, la 356 es APLICABLE. Si la 4 da FALTA/REVISAR, no aplicar
-- tal cual — el upper() de la función no mayusculizaría tildes/Ñ en este locale.
