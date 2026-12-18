# AGENTS.md — Router de coordinación (D'spacios Mayorista)

Router universal para cualquier agente. El detalle de cada rol vive en los archivos de la tabla de enrutamiento.

## Reglas universales
- Review artifact storage (owner decision, 2026-12-15): from now on, save screenshots and generated review PDFs/videos outside Git, in a durable evidence location identified by PR, build and run. Keep a lightweight manifest in the repository with artifact locations, checksums and results so evidence remains reviewable from another PC. Browser profiles, cookies, caches and session state must never be versioned. This applies to generated review evidence, not application assets. Preserve the evidence already pushed; do not rewrite history or remove existing artifacts as part of this policy change. Do not purchase storage or upload to an external service without authorization.
- Behavioral/visual acceptance policy (owner decision, 2026-11-18): apply `dspacios-travel/docs/agents/TEST_ACCEPTANCE.md` to development, corrections and Codex audits. Prove owner requirements and affected variants with meaningful behavioral, real-flow and rendered evidence; passing totals/test counts do not excuse incomplete flows, contradictory document rows or broken layouts. This applies to the current correction batch; preserve owner review data and existing release gates.
- Resource/cost policy (owner decision, 2026-11-17): every development must include proportionate resource-consumption evidence under `dspacios-travel/docs/agents/VALIDACION_CONSUMO_VERCEL.md`, including Vercel and any external service/AI costs introduced. Distinguish measured local evidence, estimates and owner-verified hosted metrics; do not claim unmeasured zero impact. The owner prefers engineering work and evaluating an alternative host over increasing Vercel spend. Compare total cost, operational effort and compatibility before recommending a paid upgrade. This is evaluation authorization, not permission to migrate, purchase, change billing or infrastructure. Track alternatives with #101 and development evaluation #104.
- Batched owner review (owner decision, 2026-11-17): continue authorized tasks and accumulate pending local visual checks in `dspacios-travel/docs/tecnico/pending-owner-local-review.md`, indexed from TASKS.md. The owner prefers one consolidated daily review and will explicitly say when ready; do not request a review or repeated app shutdown/start for each task. Prepare one coherent end-to-end walkthrough with synthetic local data when requested. Coordinate memory-intensive builds and local services; do not keep review environments running unnecessarily. This changes review timing, not release gates: executor verification, final local production build, Codex audit and owner local approval remain required before publication. Do not mark pending checks as passed, expand implementation authority, or automatically merge unrelated work into a single PR.
- Language policy (owner decision, 2026-11-14): communicate with the owner in Spanish. Write prompts for Opus in English and explicitly require its summaries, reports, audit findings and other deliverables in English. Use English for new technical documentation and other work artifacts unless the owner requests otherwise. Preserve existing product/UI language and existing documents; do not translate or rename them merely to enforce this policy.
- Entregas completas y prueba local (decisión final del dueño, 2026-11-11): desarrollar, revisar visualmente, corregir y probar el trabajo completo en la aplicación local con base de datos local y datos sintéticos; comprobar también el build de producción local. No conectar las pruebas de escritura a producción ni reutilizar secretos productivos. Máximo previsto por PR: UN despliegue Preview final y UN merge que genere el despliegue de producción; queda sustituida la pauta anterior de un segundo Preview de correcciones. No hacer pushes/redeploys por subpartes; el dueño publica solo cuando todo esté validado localmente. Si el Preview descubre un defecto, detener la publicación, corregir localmente y explicar al dueño la necesidad de una excepción antes de generar otro Preview; nunca saltar validaciones para cumplir el límite. Mantener el PR abierto y no fusionar entregas parciales.
- Trabajar por defecto solo dentro de `dspacios-travel/`.
- `dspacios-travel/TASKS.md` es la fuente de trabajo pendiente; `dspacios-travel/VALIDACIONES_PRODUCCION.md` registra solo verificaciones pendientes de entregas ya integradas.
- `dspacios-travel/CURRENT_GOAL.md` contiene un solo objetivo activo.
- Un solo agente implementa cada problema; no delegar el mismo problema a varios.
- Codex audita; no modifica código salvo autorización explícita.
- El usuario ejecuta staging, commit, push, SQL remoto y validación en Vercel.
- No tocar cambios ajenos ni hacer refactors no pedidos.
- No afirmar validaciones no ejecutadas.
- Antes de recomendar despliegue a Preview o Producción, validar solicitudes y consumo según `dspacios-travel/docs/agents/VALIDACION_CONSUMO_VERCEL.md`: revisar bucles, efectos, sondeos, reintentos y trabajo no acotado, con evidencia focalizada. Esta regla rige desde ahora, independientemente de la medición de #101.
- No releer `CLAUDE.md` completo salvo petición explícita.
- Antes de ampliar una investigación a más de 3 archivos de código adicionales, presentar el alcance o pedir aprobación.
- En búsquedas amplias excluir `node_modules`, `.next`, `dist` y migraciones largas salvo necesidad.
- Mantener cambios pequeños y verificables.
- No leer `sitio-web/node_modules`; no leer ni imprimir `.env*` ni secretos.
- Nunca incluir secretos en logs, respuestas, diffs, commits ni comandos.
- Para configuración, confirmar nombres/existencia de variables sin revelar valores.
- Next 16: `proxy.ts` como middleware; nunca `middleware.ts`.
- Íconos con `lucide-react`; sin emojis en la UI.
- Migraciones Supabase: no editar existentes; crear una nueva numerada.
- Todo preflight y postcheck SQL para el dueño debe ser UNA sola consulta integral por etapa, con control, valor observado, valor esperado y estado/veredicto juntos; no pedirle ejecutar controles uno por uno. El usuario ejecuta SQL remoto.

## Enrutamiento por rol
| Rol | Archivo |
| --- | --- |
| Codex | `dspacios-travel/docs/agents/CODEX.md` |
| Sonnet | `dspacios-travel/docs/agents/SONNET.md` |
| OpenCode | `dspacios-travel/docs/agents/OPENCODE.md` |
| DeepSeek | `dspacios-travel/docs/agents/DEEPSEEK.md` |
| Plantillas para el usuario | `dspacios-travel/docs/agents/PROMPTS.md` |

## Lectura mínima por situación
- **Tarea nueva:** este archivo, `dspacios-travel/CURRENT_GOAL.md`, el archivo del rol, `git status` y el diff de la rama. `dspacios-travel/TASKS.md` solo al elegir o cerrar un pendiente; `DECISIONS.md`/`PROJECT_MAP.md` solo si el objetivo necesita antecedentes arquitectónicos o localización adicional.
- **Corrección en la misma conversación:** no releer coordinación; solo archivos afectados, diff nuevo y pruebas relacionadas. Releer coordinación solo si cambió la rama, cambió el objetivo o apareció una contradicción.
- **Actualización posterior a merge:** este archivo, `dspacios-travel/docs/agents/OPENCODE.md`, `dspacios-travel/TASKS.md`, `dspacios-travel/CURRENT_GOAL.md`, `git status` e historial/diff mínimo para verificar el merge.
