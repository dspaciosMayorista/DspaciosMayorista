-- Rollback de la 358: borra el catálogo de FAQ y las conversaciones del asistente del Portal
-- B2B (datos incluidos — son nuevos, nada de este diseño existía antes). No toca ninguna otra
-- tabla (cotizaciones, contrato_soportes_pago, ventas quedan intactas); los leads de
-- crm_leads/crm_lead_actividades creados por `portal_asistente_pedir_asesor` tampoco se
-- borran — son filas normales de un catálogo que esta migración no es dueña de limpiar.
drop function if exists public.portal_asistente_cerrar(bigint);
drop function if exists public.portal_asistente_responder_asesor(bigint, text);
drop function if exists public.portal_asistente_tomar(bigint);
drop function if exists public.portal_asistente_pedir_asesor(bigint);
drop function if exists public.portal_asistente_responder_bot(bigint, text, text, text);
drop function if exists public.portal_asistente_enviar_cliente(bigint, text);
drop function if exists public.portal_asistente_abrir();
drop function if exists public.portal_asistente_abrir(text); -- por si quedó la firma vieja de una corrida parcial
drop function if exists public.portal_asistente_mi_tenant_b2b();
drop function if exists public.portal_asistente_elegible_b2b();
drop function if exists public.portal_faq_revisar(bigint, boolean);
drop table if exists public.portal_asistente_mensajes;
drop table if exists public.portal_asistente_conversaciones;
drop table if exists public.portal_faq;
drop function if exists public.portal_faq_touch();
