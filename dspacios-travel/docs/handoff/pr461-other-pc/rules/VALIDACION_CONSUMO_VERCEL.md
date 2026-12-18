# Validación de solicitudes y consumo antes de desplegar

## Owner update — 2026-11-17

Apply resource/cost assessment to every development, with evidence proportional to the affected behavior. A documentation-only change can record no runtime change; an application or integration change must identify and measure its relevant workload. Retain the existing focal checks below.

- Record baseline, scenario/data volume, environment, before/after result and remaining unknowns. Separate local measurements, projections and owner-observed Preview/production metrics. No production load tests or extra deployments merely to obtain measurements.
- Include relevant Vercel requests/invocations, CPU, memory/duration, transfer, image transformations/cache, storage and build/deployment usage. Also identify database/API usage, AI tokens and external-service fees introduced by integrations. Measure relevant metrics; explicitly label unavailable metrics rather than inventing numbers or claiming no cost.
- Prefer bounded, event-driven work where appropriate. Compare shared/batched calls, existing services and direct API/webhook integration before adding an always-on agent, polling or another platform.
- Owner preference: evaluate engineering changes and alternative hosting before recommending increased Vercel spend. Relate findings to #101 and #104. Compare total cost and realistic traffic, current Next.js behavior, private/public routes, background jobs, security, backups, reliability and operator effort; account for migration and maintenance costs.
- Do not migrate, purchase, enable billing, alter quotas, DNS or production infrastructure from this preference. Present a concrete comparison for a separate owner decision. A hosting move does not remove the requirement to correct resource loops or unnecessary work.

Regla del dueño, 2026-11-10. Aplica desde ahora a Preview y Producción, sin esperar el cierre de la medición de #101 del 10 al 25 de noviembre. El dueño sigue ejecutando los despliegues.

Antes de recomendar subir una entrega, revisar el diff y sus recorridos afectados para detectar trabajo no acotado:

- Efectos React: dependencias que se recrean, ciclos de setState/fetch/refresh, montaje y limpieza, StrictMode y respuestas atrasadas.
- Solicitudes periódicas: frecuencia justificada, una sola instancia por componente, limpieza al desmontar y comportamiento explícito al ocultar o volver a la pestaña. Contemplar varias pestañas; no asumir que una prueba con una sola demuestra deduplicación entre ellas.
- Reintentos: cantidad máxima y espera; sin reintentar indefinidamente errores de autorización, validación o fallos persistentes. Sincronizar temporizadores para evitar peticiones solapadas.
- Servidor: redirecciones cíclicas, invalidación y recarga que se retroalimentan, recursión, paginación sin salida, tareas programadas o eventos que se disparan a sí mismos y recorridos que multiplican llamadas por elemento sin límite.
- Consumo: anotar llamadas esperadas por acción y, si hay sondeo, por minuto y pestaña. Comparar con la versión anterior cuando el cambio afecte volumen de solicitudes, CPU o tamaño del despliegue.

Verificación focalizada: cuando se introduzcan o modifiquen estos mecanismos, ejecutar pruebas con contadores de solicitudes y tiempo controlado; cubrir renderizados repetidos, desmontaje, errores persistentes y recuperación. Comprobar en un entorno local o aislado que, tras finalizar la acción y esperar, las solicitudes cesan o respetan el intervalo documentado. No generar carga contra producción. Conservar límites, autorización y frescura de precio/disponibilidad.

Informe obligatorio en la auditoría: alcance revisado, límite esperado de solicitudes, prueba ejecutada y resultado; declarar lo que falta. Lint, TypeScript y build por sí solos no demuestran ausencia de bucles. Si el cambio no afecta estos mecanismos, justificarlo con el diff y no ejecutar una suite general innecesaria.

Un bucle reproducido, reintentos sin límite o crecimiento de solicitudes sin explicación bloquea la recomendación de despliegue hasta corregirlo. No prometer ausencia absoluta de defectos ni una factura máxima garantizada.

Después del despliegue de Preview, el dueño comprueba Network/Observability durante el recorrido y en reposo antes de aprobar Producción; comparar solicitudes y CPU en períodos equivalentes. Esta comprobación complementa las pruebas anteriores, no las sustituye.
