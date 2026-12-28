# PR #462 — round 8: finishing the migration delivery (order, standalone guard checks, 318 concurrency)

Date: 2026-12-26. Nothing staged, committed, pushed, deployed or run remotely; no production credentials; no owner TEST data touched; **nothing applied to TEST**. Every result below was observed on disposable local PostgreSQL (Supabase image in Docker) with synthetic data unless marked *not run*. No applied migration was edited (318, 356, 379 untouched).

## 1. Delivery issue 1 — forward dependency

Round 7 shipped the historical conversion as 380 and its mandatory guard as 381. The conversion refuses to run without the guard, so applying the folder in ascending order failed. Both files are unshipped, so they were **swapped**:

| Before | Now |
|---|---|
| `20260601000380_nombres_mayusculas_historico.sql` | **`20260601000381_nombres_mayusculas_historico.sql`** (conversion; requires the guard: `M381_REQUIERE_380`) |
| `20260601000381_cuenta_cobro_nombres_vigentes.sql` | **`20260601000380_cuenta_cobro_nombres_vigentes.sql`** (guard; no dependency on the conversion) |

Every dependent name followed the number, in one mechanical pass followed by a review of each remaining `380`/`381` occurrence: scripts (`preflight|postcheck|rollback|purge_respaldo|verify_firmas_vs_nombres|seed_381_*`, `rollback_380_cuenta_cobro_*` for the guard), harnesses (`ciclo381_docker.mjs`, `rollback381_proteccion_docker.mjs`, `real_462/escenarios_historico_381.mjs`), the static test (`nombresHistorico381Consistencia.test.ts`, `npm run test:381:static`), private schema and setting (`p381_priv`, `p381.incluir_firmadas`, `p381.confirmo_purga`, `p381.acepto_perder_rollback`), error codes (`M381_*`, `ROLLBACK_381_*`), the walkthrough (`pr462-381-recorrido-test.md`), the policy document and the round 5–7 reports (each now carries a numbering note; evidence file names under `ronda6–ronda8` keep the names they had when produced). The owner's finding label **R380-1** is unchanged. Numbers 380/381 were re-checked free in this repository and on every local ref (`origin/main` ends at 378); another open PR could still claim them — re-check before running.

**Proof of the sorted tail** (`secuencia380_381_docker.mjs`, ONE disposable database from the preceding-schema template `plantilla462` = real chain 1→378 without 356/379): the files beyond the template, taken in plain `sort` order, are exactly `356, 379, 380 (guard), 381 (conversion)`; applying them with `ON_ERROR_STOP` succeeds; `postcheck_380` is `GUARDA CORRECTO`; `postcheck_381` has no `FALLA`. Also proven: 381 on a database without 380 refuses and applies nothing; the 381 preflight shows `BLOQUEA`/`NO APTO` until 380 exists.

**Proof of the owner sequence** (fresh database): `preflight_380` (`APTO PARA APLICAR`, wrote nothing, guard not installed) → `postcheck_380` before applying reports `HAY FALLAS` (does not pass vacuously) → 380 → `postcheck_380` `GUARDA CORRECTO` → `preflight_381` (control 0 `OK`) → 381 → `postcheck_381` (no `FALLA`) → `postcheck_380` still correct and recognising the conversion. A conversion present without the guard (order error) is `BLOQUEA` in `preflight_380` and `FALLA` in `postcheck_380`.

## 2. Delivery issue 2 — standalone, integral, read-only guard checks

Two new scripts, each **one statement**, executed inside `BEGIN READ ONLY`, returning `orden | seccion | control | observado | esperado | veredicto` and a final summary row:

* `supabase/scripts/preflight_380_cuenta_cobro_nombres_vigentes.sql` — verdicts `OK/INFO/REVISAR/BLOQUEA`; final `APTO PARA APLICAR` / `NO APTO`.
  * **A. Prerequisites** (7): `cuenta_cobro_aceptaciones` exists (318); every column/type the guard reads (16 columns in 5 tables); `aceptar_cuenta_cobro` exists and is `SECURITY DEFINER` (the INSERT path); 318 immutability trigger present, enabled, `BEFORE ROW UPDATE/DELETE` only; roles `anon/authenticated/service_role` exist; `fn_auditoria()`; the current user can create in `public` and owns (or is a member of the owner of) the table.
  * **B. Collisions** (5): a function named `tg_cuenta_cobro_nombres_vigentes()` that is not the guard (`BLOQUEA`; the guard itself = `INFO`, re-application is idempotent); trigger name already used on another table (`BLOQUEA`); other `BEFORE INSERT` row triggers on the table (`REVISAR`); migration order (conversion present without guard = `BLOQUEA`); Supabase migration registry for versions `…380`/`…381` when the registry exists.
  * **C. Load** (3): transactions open > 2 min (`CREATE TRIGGER` takes `SHARE ROW EXCLUSIVE`; the migration uses `lock_timeout` 15 s), foreign locks on the table, existing acceptances (count only).
  * **D. Baseline** (2): `anon/authenticated` privileges and RLS on the table, to compare with the postcheck.
* `supabase/scripts/postcheck_380_cuenta_cobro_nombres_vigentes.sql` — verdicts `OK/INFO/REVISAR/FALLA`; final `GUARDA CORRECTO` / `HAY FALLAS`.
  * **A. Installation** (5): function exists, plpgsql, `SECURITY DEFINER`, returns trigger, carries `CUENTA_COBRO_DESFASADA` and SQLSTATE `40001`; exactly one trigger, `enabled = 'O'` (disabled and replica-only both fail); event exactly `BEFORE ROW INSERT`; no WHEN, no column list, no arguments, not deferrable; bound to that function.
  * **B. search_path and permissions** (3): `search_path=public, pg_temp` fixed on the function; nobody (PUBLIC, `anon`, `authenticated`, `service_role`, read from the ACL including the implicit PUBLIC default) can execute it; function owner = table owner (or superuser).
  * **C. 318 immutability preserved** (7): immutability trigger present/enabled/`BEFORE ROW DELETE OR UPDATE` only; its function body intact; the trigger set of the table is exactly audit + immutability + guard, all enabled; `anon/authenticated/PUBLIC` have no privilege on the table and `service_role` can read (its write privileges come from Supabase default privileges, `UPDATE/DELETE` are stopped by the immutability trigger even for it — shown as information); RLS on; `aceptar_cuenta_cobro` still `SECURITY DEFINER`, fixed `search_path`, executable only by `service_role`; both unique constraints (`clave+version`, `clave+hash`) intact.
  * **D. Coherence** (4): referenced columns still exist; conversion present ⇒ guard active; registry; acceptances count.
* **Negative controls (all detected):** trigger disabled; replica-only; also firing on UPDATE; with a WHEN; `search_path` removed; `EXECUTE` granted to `anon` and to `PUBLIC`; not `SECURITY DEFINER`; 318 immutability trigger dropped / disabled; an extra trigger on the table; direct INSERT granted to `authenticated`; RLS disabled; `aceptar_cuenta_cobro` opened to `authenticated`; guard body replaced by a no-op under the same name; a column the guard reads renamed. Each mutation turned the expected control into `FALLA` and, after reverting it, the postcheck returned to `GUARDA CORRECTO`. Preflight collisions (foreign function, trigger name on another table, missing immutability trigger, missing column) each gave `BLOQUEA`/`NO APTO`; an extra `BEFORE INSERT` trigger gave `REVISAR`; removing them returned `APTO PARA APLICAR`.
* The scripts are **structural**; they cannot prove behaviour in one read-only statement. Behaviour is proven by the rollback/forward scenarios and the 318 suites below (section 3). Note one finding made by the first run of the new scripts: on the Supabase image `service_role` already holds write privileges on the acceptance table through default privileges (318 only *adds* `select`), so the baseline cannot say "nobody writes"; the control states what is actually guaranteed (no `anon/authenticated/PUBLIC` access; `UPDATE/DELETE` blocked by trigger).

## 3. Delivery issue 3 — 318 concurrency, now through the new trigger

`supabase/scripts/test_318_concurrencia.sh` (tracked file, minimal change): optional `T318_YA318=1` (the template already contains 318) and `T318_EXTRA="<migration paths>"` (applied after 318). With `T318_EXTRA` the INSERT path includes the guard, phases 2–3 carry a live `titularCuenta` so the guard's comparison really runs under concurrency, and a **phase 4** is added: 8 simultaneous acceptances whose account holder is no longer the live one → none registered (`9/9` rows unchanged) and the rejection carries `CUENTA_COBRO_DESFASADA`.

| Run | Result |
|---|---|
| Without the guard (baseline on the current template) | `TODO OK (4/4)` |
| With migration 380 in the INSERT path | `TODO OK (6/6)`: 8 simultaneous firma registrations → 1 row; 8 simultaneous identical acceptances → 1 row (v1); 8 simultaneous distinct acceptances → versions 1..N without gaps or repeats; 8 simultaneous stale acceptances → 0 persisted |
| `test_318_firma_aceptacion.sql` with 380 installed | 37 controls, 0 failures |

The original invocation (template 1→317, 318 applied by the script) was *not run*: that template does not exist locally; the same three concurrency phases ran on `plantilla462` (chain to 378, which contains 318) without re-applying 318. Real concurrency (advisory lock `ccc:<clave>` unchanged) is also exercised by the scenarios C2/C2b/F1–F3 of `rollback381_proteccion_docker.mjs`.

## 4. Lifecycle tests refreshed on the final numbering (all observed)

| Check | Result |
|---|---|
| `secuencia380_381_docker.mjs` (sorted tail, owner sequence, guard preflight/postcheck, 16 mutations, 4 collision cases) | **61/61** |
| `ciclo381_docker.mjs` (preflight → apply → postcheck → independent oracle over 40 tables → repeat → rollback with later-edit protection → re-apply → lock-timeout abort → roles → purge guards; now applies 380 first) | **44/44** |
| `rollback381_proteccion_docker.mjs` — S1/S0a/S0b/S2, C1–C5, **C2/C2b stale acceptance rejected + retry consistent**, **F1–F3 forward application**, G1–G6 (381 and its rollback refuse without 380; negative control without the guard; no false rejection; 318 immutable) | **58/58** |
| Real production build + GoTrue + PostgREST + PostgreSQL, 61 pages rendered before/after/rollback/re-apply (`escenarios_historico_381.mjs`) | **13/13** |
| `npm run test:381:static` (adds: ascending order 379→380→381, no duplicate numbers, no stale old file names, standalone guard scripts one-statement/read-only/columns/coverage) | **12/12** |
| Default protection of signed rows (`p381.incluir_firmadas` off by default; signed/accepted/invoiced rows skipped and rolled back as protected) | retained: S1, S0a/S0b, C1–C5 above, ciclo oracle |

## 5. Not run / limits

* **Scale run (270 000 rows)** not repeated: migration 381's logic is byte-identical to round 7 apart from the renumbering (the round-7 numbers — apply 81 s, rollback 306 s — still describe it; evidence in `ronda8/escala`).
* **No application rebuild**: no application input changed (build id `rri_Nlcff3UxwsjyjbK8w`; `package.json` differs only in `scripts`). The real-app run above used that build.
* Nothing ran on TEST or production; no browser signing UI; no unrelated financial suites; `tsc`/build not run.
* The earlier manifests (`evidencia-pr462-r6/r7/r8`) are historical records of their rounds (old file names and hashes) and are superseded by `evidencia-pr462-r9`.
* The guard still validates names only; a legitimate edit between the app's read and the insert is rejected and retried; signers wait for the `SHARE` lock while 381 or its rollback runs (minutes at 270 000 rows).

## 6. Owner order (final)

`preflight_380` → **380** → `postcheck_380` → `preflight_381` → **381** → `postcheck_381` → Preview verification. Production waits for the owner's TEST approval. The walkthrough (`pr462-381-recorrido-test.md`) has the step table, how to read each result and the rollback/purge steps.

## 7. Files

New: `scripts/preflight_380_cuenta_cobro_nombres_vigentes.sql`, `scripts/postcheck_380_cuenta_cobro_nombres_vigentes.sql`, `scripts/pglite_cadena/secuencia380_381_docker.mjs`, this report. Renamed (swap): migrations 380/381 and every `*_380_*`/`*380*` script of the conversion to `381`, the guard rollback to `rollback_380_*`. Modified: `test_318_concurrencia.sh`, the static test, the walkthrough, the policy document, the round 5–7 reports (numbering note), `package.json` (script renamed). Evidence outside Git: `DspaciosEvidencia/PR462/ronda9`; checksums only in `docs/tecnico/evidencia-pr462-r9/manifest.json`.
