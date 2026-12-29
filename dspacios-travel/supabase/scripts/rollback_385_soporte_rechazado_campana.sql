-- Rollback 385 — quita SOLO lo que la 385 creó: el disparador, sus dos funciones y el índice único. No toca datos: los avisos de campana ya creados (tipo 'soporte_pago_rechazado') se CONSERVAN y
-- avisos_tipo_check queda como UNIÓN (más permisiva; encogerla invalidaría esas filas y los tipos de otras líneas de trabajo). El rechazo, el correo, los soportes y los pagos no cambian.
-- Si también se revierte el código de la aplicación, esos avisos se verían con el texto genérico: decide con el dueño si archivarlos (update public.avisos set archivado_en = now() where tipo = 'soporte_pago_rechazado' and archivado_en is null) — este script NO lo hace.
-- Tras el rollback, un rechazo NUEVO ya no crea aviso de campana (el correo y el aviso durable siguen igual).
do $$
declare v_n bigint;
begin
  drop trigger if exists trg_f385_aviso_campana_rechazo on public.soporte_rechazo_aviso;
  drop function if exists public.f385_aviso_campana_rechazo();
  drop function if exists public.f385_destinatarios_campana(bigint);
  drop index if exists public.uq_avisos_soporte_rechazado;
  select count(*) into v_n from public.avisos where tipo = 'soporte_pago_rechazado';
  raise notice 'ROLLBACK 385: retirados el disparador, las funciones y el índice. Se conservan % aviso(s) de campana ya creados y el CHECK de tipos (unión).', v_n;
end $$;
