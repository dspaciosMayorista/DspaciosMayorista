-- ───────────────────────────────────────────────────────────────────────────
-- ROLLBACK de la migración 359 (ficha_destino_comun)
--
-- Revierte: `guardar_ficha_destino(...)` y `web_paginas.ficha_destino_activa`.
--
-- ⚠️ ABORTA SI ALGUNA página ya tiene `ficha_destino_activa = true`: revertir
-- dejaría esa página sin la función que el CMS necesita para guardarla (y sin
-- la columna que decide qué plantilla pública usar) mientras sigue marcada
-- como "activa" — un 500 silencioso la próxima vez que alguien la edite o la
-- abra. Desactiva esas páginas desde "Ajustes de la página" en el CMS antes de
-- forzar este rollback, o confirma que es aceptable antes de continuar (mismo
-- patrón que rollback_161/rollback_159).
--
-- Todo el archivo corre en una transacción explícita.
-- ───────────────────────────────────────────────────────────────────────────
begin;

do $$
declare
  v_en_uso bigint;
begin
  select count(*) into v_en_uso from public.web_paginas where ficha_destino_activa;
  if v_en_uso > 0 then
    raise exception
      'ABORTADO: % página(s) con ficha_destino_activa=true. Desactívalas desde "Ajustes de la página" en el CMS antes de revertir la 359, o confirma que es aceptable antes de continuar.',
      v_en_uso;
  end if;
end $$;

drop function if exists public.guardar_ficha_destino(bigint, text, text, text[], text[], text, text, text);
alter table public.web_paginas drop column if exists ficha_destino_activa;

notify pgrst, 'reload schema';

commit;
