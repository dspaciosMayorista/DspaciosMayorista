# Forma de trabajar con el dueño

## Local review sign-in — owner decision, 2026-11-20

Prepare synthetic review accounts with saved credentials/autofill in the review browser so the owner can select an account and sign in without repeatedly typing email/password. Verify the browser supports the mechanism; if necessary use a dedicated local-review browser profile. Do not claim credentials were saved before verifying it. Do not implement a production quick-login feature, authentication bypass or shared real-user password storage to satisfy this review convenience. Preserve distinct roles and the actual Auth login flow.

## Stronger behavioral and visual acceptance — owner decision, 2026-11-18

Apply [TEST_ACCEPTANCE.md](TEST_ACCEPTANCE.md), including the current correction batch. Prompts for executors must require an owner-derived acceptance matrix, relevant interacting variants, persisted real-flow checks and complete rendered presentation evidence. Correct totals or large passing test counts do not establish completeness. Preserve the batching, memory and publication gates below.

## Batched local review — owner decision, 2026-11-17

Accumulate local visual checks in [pending-owner-local-review.md](../tecnico/pending-owner-local-review.md), indexed from TASKS.md. Continue authorized independent tasks while review is pending; do not ask the owner to open/close applications or review each delivery separately. The owner prefers a single daily session and will announce readiness. At that point prepare one coherent end-to-end walkthrough with synthetic data, expected results and preserved prior approvals. Coordinate builds and service startup for that session. Do not automatically schedule reviews, publish, combine unrelated branches, discard review data, or waive final build/audit/owner-approval gates. Executor mobile/print/PDF checks remain executor work, not a substitute for owner acceptance.

## Language policy — owner decision, 2026-11-14

Communicate with the owner in Spanish. Write all Opus prompts in English and explicitly instruct Opus to return summaries, reports, findings and deliverables in English. Use English for new technical documentation and work artifacts. Do not change existing UI language, translate existing files, or rename identifiers solely because of this policy. An explicit owner request overrides the default.

Leer este archivo al retomar el trabajo después de una compactación de contexto. Mantenerlo breve y añadir solo reglas que el dueño confirme.

1. Si el ejecutor debe hacer algo: dar un resumen y, enseguida, el prompt listo para copiar.
2. Si un PR está aprobado para abrir: dar un resumen y, enseguida, el comando exacto de PowerShell. No inventar PR adicionales ni cambiar el alcance aprobado.
3. Para migraciones: seguir **preflight → migración → postcheck**, una etapa por vez. Dar al dueño el enlace local del archivo para abrirlo desde Codex, revisar el resultado que comparta y solo entonces pasar a la siguiente etapa. El dueño ejecuta el SQL remoto.
4. Preview lo verifica únicamente el dueño. No pedir acceso ni sesión; distinguir esa verificación de las pruebas locales.
5. Entregas completas (decisión final, 2026-11-11): implementar, auditar, revisar visualmente y corregir todos los puntos de la tarea en local, con base local y datos sintéticos. Validar también el build de producción ejecutado localmente. No usar producción para pruebas de escritura ni secretos productivos. Un PR por trabajo completo, máximo previsto UN Preview final y UN merge a producción; esta regla sustituye la anterior de un Preview adicional de correcciones. No hacer pushes/redeploys por avances. Si aparece un defecto exclusivo de Preview, corregir primero localmente y explicar al dueño la excepción antes de otro despliegue. Nunca omitir comprobaciones para cumplir el límite. El dueño conserva staging, commit, push, SQL remoto y configuración de Vercel.
