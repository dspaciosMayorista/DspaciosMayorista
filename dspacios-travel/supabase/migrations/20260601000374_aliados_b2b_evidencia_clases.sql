-- 374 · EVIDENCIA CONGELADA POR CLASE de la comisión B2B de un Programa — PR #461, ronda 16b. ADITIVA (una columna nullable + un CHECK de forma). Nada se reescribe.
--
-- Por qué: con «Precio de venta del proveedor» y fee bancario ≠ 0, cada línea guardada del contrato ya lleva el fee, así que la base comisionable POR CLASE (adultos / niño / noches adicionales) no se puede reconstruir
-- después sin inferirla de la configuración de hoy. Para las reservas NUEVAS la aplicación congela aquí lo que liquidó, en la fila de comisión del contrato (`aliados_b2b`):
--   {"v":1, "clases":[{"tipo":"adulto"|"nino","tarifa_centavos":int,"personas":int,"base_centavos":int}…], "noches":{"adulto":int,"nino":int}|null}
-- El documento del cliente reparte la comisión NETO entre las clases SOLO con esto (y comprueba que suma la base y la comisión guardadas). Las filas históricas quedan en NULL: no se infiere nada, el documento sigue
-- mostrando el total exacto. Orden de despliegue: preflight → 374 → postcheck → recién después el código (el código escribe la columna al reservar).
do $$
begin
  if to_regclass('public.aliados_b2b') is null then
    raise exception 'La migración 374 requiere public.aliados_b2b';
  end if;
end $$;

alter table public.aliados_b2b add column if not exists evidencia_clases jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'aliados_b2b_evidencia_clases_forma' and conrelid = 'public.aliados_b2b'::regclass) then
    alter table public.aliados_b2b add constraint aliados_b2b_evidencia_clases_forma check (
      evidencia_clases is null or (
        jsonb_typeof(evidencia_clases) = 'object' and evidencia_clases ->> 'v' = '1'
        and jsonb_typeof(evidencia_clases -> 'clases') = 'array' and jsonb_array_length(evidencia_clases -> 'clases') between 1 and 12));
  end if;
end $$;

comment on column public.aliados_b2b.evidencia_clases is 'Ronda 16b (#461): base comisionable congelada por clase de pasajero y por noches adicionales, tal como se liquidó al reservar. NULL en filas históricas (no se infiere).';
