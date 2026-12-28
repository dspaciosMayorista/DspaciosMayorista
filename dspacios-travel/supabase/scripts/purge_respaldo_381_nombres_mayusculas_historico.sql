-- PURGA del respaldo de la 381 — RETIRA los valores originales (datos personales) y deja de ser posible el rollback. Hacerlo SOLO cuando el dueño apruebe definitivamente la conversión.
--
-- Salvaguardas:
--   · No hace nada si no se escribe, en la misma ejecución, `set local p381.confirmo_purga = 'SI';` (ver la línea marcada abajo). Sin esa línea la transacción aborta.
--   · Aborta si queda alguna celda respaldada VIGENTE (no restaurada) y no se escribió además `set local p381.acepto_perder_rollback = 'SI';` — es decir, purgar un respaldo en uso exige
--     aceptar expresamente que el rollback deja de existir.
--   · Borra el esquema privado p381_priv completo (respaldo, omitido, verificacion y funciones). No toca ninguna tabla de negocio.
--   · Los respaldos y registros de un ambiente de PRUEBAS pueden purgarse al terminar la revisión; el de producción se conserva el tiempo que el dueño decida.

begin;
-- >>> Descomentar estas líneas para confirmar (una a una, a conciencia) <<<
-- set local p381.confirmo_purga = 'SI';
-- set local p381.acepto_perder_rollback = 'SI';

do $$
declare vigentes bigint;
begin
  if coalesce(current_setting('p381.confirmo_purga', true), '') <> 'SI' then
    raise exception 'PURGA_381: falta set local p381.confirmo_purga = ''SI'' (no se purgó nada)';
  end if;
  if to_regclass('p381_priv.respaldo') is null then
    raise notice 'PURGA_381: el esquema p381_priv no existe; nada que purgar';
    return;
  end if;
  select count(*) into vigentes from p381_priv.respaldo where restaurado_en is null;
  if vigentes > 0 and coalesce(current_setting('p381.acepto_perder_rollback', true), '') <> 'SI' then
    raise exception 'PURGA_381: hay % celdas respaldadas vigentes; purgar elimina el rollback. Escribe set local p381.acepto_perder_rollback = ''SI'' para aceptarlo', vigentes;
  end if;
  drop schema p381_priv cascade;
end $$;

commit;
