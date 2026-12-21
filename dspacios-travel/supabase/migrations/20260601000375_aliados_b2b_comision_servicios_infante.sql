-- 375 · PARTICIPACIÓN DE SERVICIOS DEL INFANTE — PR #461, corrección Codex (dic-2026). ADITIVA (una columna nullable + un CHECK de coherencia). Nada se reescribe.
--
-- Por qué: la ganancia de los servicios adicionales de un programa puede repartirse de forma DISTINTA entre quienes pagan y el infante cuando algún servicio tiene tarifa de infante
-- propia (p. ej. un tour con costo 10.000 para adulto y 4.400 para infante, venta 13.000 y 6.000): la participación TOTAL del aliado (`aliados_b2b.comision_servicios`, migración 369) ya
-- está correcta, pero el documento NETO necesitaba saber cuánto de esa participación le corresponde SOLO al infante. Antes de esta migración, `paqueteProgramaDocumento.ts` lo repartía
-- por PROPORCIÓN DE VENTA (revenue-weight) — un número NO demostrado contra lo guardado: con las cifras del ejemplo daba NETO de infante 5.287,50 en vez del 5.200 real (ganancia propia
-- del infante 1.600 × 50 % = 800). Esta columna es la evidencia AUTORITATIVA: se congela al reservar con lo que el servidor liquidó sobre la ganancia PROPIA del infante, nunca se infiere.
--
-- Independiente de `evidencia_clases` (374): esa columna exige un arreglo `clases` de alojamiento verificado que no siempre existe (p. ej. sin una base comisionable congelable), mientras
-- que esta evidencia de SERVICIOS puede calcularse aun cuando esa base no se congeló — por eso es una columna propia, no una clave más dentro de `evidencia_clases`.
--
-- NULL en filas históricas y en reservas sin infantes: no se infiere nada — si el infante generó ganancia de servicios y esta columna es NULL, el documento muestra el total exacto
-- (nunca el reparto inventado por proporción de venta). Orden de despliegue: preflight → 375 → postcheck → recién después el código (el código escribe la columna al reservar).
do $$
begin
  if to_regclass('public.aliados_b2b') is null then
    raise exception 'La migración 375 requiere public.aliados_b2b';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'aliados_b2b' and column_name = 'comision_servicios') then
    raise exception 'La migración 375 requiere la columna comision_servicios (migración 369)';
  end if;
end $$;

alter table public.aliados_b2b add column if not exists comision_servicios_infante numeric(15,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'aliados_b2b_comision_servicios_infante_chk' and conrelid = 'public.aliados_b2b'::regclass) then
    alter table public.aliados_b2b add constraint aliados_b2b_comision_servicios_infante_chk check (
      comision_servicios_infante is null or (
        comision_servicios_infante >= 0
        and comision_servicios is not null
        and comision_servicios_infante <= comision_servicios + 0.01));
  end if;
end $$;

comment on column public.aliados_b2b.comision_servicios_infante is 'PR #461 (corrección Codex, dic-2026): parte de comision_servicios atribuible SOLO al infante (su propia ganancia de servicios, ya calculada — nunca se reparte por proporción de venta). NULL = sin infantes o fila histórica: el documento no inventa ningún reparto en ese caso.';
