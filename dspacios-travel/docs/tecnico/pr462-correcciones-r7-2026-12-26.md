# PR #462 — round 7: closing the R380-1 concurrency gap (guard migration 380)

> **Numbering note (round 8).** This report was written when the historical conversion was numbered 380 and the guard 381. Migrations are applied in ascending file order and the conversion requires the guard, so they were swapped: the **guard is 380** and the **historical conversion is 381** (script, identifier and schema names — `p381_priv`, `p381.incluir_firmadas`, `M381_*`, `ROLLBACK_381_*` — follow). Evidence file names under `DspaciosEvidencia/PR462/ronda6–ronda8` keep the names they had when produced. The owner's finding label **R380-1** is unchanged.

Date: 2026-12-26. Nothing staged, committed, pushed, deployed or run remotely; migration 381 has **not** been applied to TEST or anywhere else. No applied migration was edited (318, 356, 379 untouched). New migration number **380** verified free (repo and `origin/main` end at 378/381).

## 1. Gap
Round 6 proved (scenario C2) that a signature whose snapshot was read *before* the rollback and inserted *after* it was accepted with frozen names different from the live ones. Detection plus re-acceptance advice does not close it.

## 2. Fix at the authoritative boundary — `20260601000380_cuenta_cobro_nombres_vigentes.sql`
`BEFORE INSERT` trigger `trg_cuenta_cobro_nombres_vigentes` on `public.cuenta_cobro_aceptaciones` (SECURITY DEFINER, `search_path` fixed, no grants). It runs **at the insert**, i.e. after the INSERT has waited for any lock (the rollback's or 381's `SHARE` lock) and with a fresh statement snapshot, re-reads the live names and rejects the acceptance (`CUENTA_COBRO_DESFASADA`, SQLSTATE 40001, hint "reload and accept again") when the frozen snapshot differs:
* concept must contain ` — Cliente <ventas.cliente>` (contract exists and, for `cu:` accounts, is the same contract life);
* account holder = `aliados.nombre` of the snapshot's ally; company = `coalesce(nullif(nombre_comercial,''), nullif(razon_social,''), 'D''SPACIOS TRAVEL')` of the contract's agency (the exact rule of the acceptance action);
* ally name: if it is not exactly one of the live candidates (`aliados_b2b.aliado`, `freelance_nombre`, `agencia_nombre`) but equals one ignoring case/spaces, it is the same name with another spelling → rejected (a name unrelated to every candidate, e.g. the profile name, is not touched).
Nothing is checked when the reference row does not exist, so synthetic data of the 318 tests keeps passing. The error aborts the whole signer transaction: no acceptance and no signature-image row persist. In the app the ally sees the existing "No se pudo guardar. Intenta de nuevo."; the retry re-reads the live names and is accepted consistently — no application code changed, so no rebuild is needed (build `rri_Nlcff3UxwsjyjbK8w` still corresponds to the production inputs).
318's function and table are untouched (the table stays immutable). Undo: `scripts/rollback_380_cuenta_cobro_nombres_vigentes.sql` (retire 381 first).

## 3. Wiring to 381
381 (`aplicar()`) and its rollback **refuse to run without the guard** (`M381_REQUIERE_380`, `ROLLBACK_381_REQUIERE_380`); the 381 preflight has a new control (`BLOQUEA` → `NO APTO`) and the postcheck a new control (`FALLA`). Owner order (final form in the round-8 report): **380 → preflight → 381 → postcheck → Preview**. The inventory block stayed byte-identical in migration/preflight/postcheck.

## 4. Second defect found by the new tests (fixed in 381, not yet applied anywhere)
Testing the forward application with a concurrent signature **deadlocked** (PostgreSQL aborted 381's transaction, nothing applied): 381's per-table `UPDATE … FROM (… FOR UPDATE)` took `FOR UPDATE` on parent rows (`aliados`), which conflicts with the `FOR KEY SHARE` that a concurrent insert into an *unlocked child table* (`aliado_firmas`) takes through its foreign key, while that insert later waits for 381's table lock. Fix: `FOR NO KEY UPDATE` (what a plain UPDATE of non-key columns takes). Verified by F1 below; static test guards it.
Also fixed during testing: an ambiguous `text[] || 'literal'` in my first trigger draft (now `array_append`).

## 5. Proof (disposable local PostgreSQL, synthetic data) — `rollback381_proteccion_docker.mjs` **58/58**, log `ronda8/10_rollback_proteccion.log`
| Scenario | Observed |
|---|---|
| **C2** signature pre-read, blocked at INSERT while the rollback runs, written after it | rollback finished normally (names restored); signer waited, then **rejected** (`CUENTA_COBRO_DESFASADA` + reload hint); **0 acceptances, 0 signature rows**; retry accepted and **consistent** (frozen = live; verify script `OK`) |
| **C2b** read and write as separate requests (the real app flow) | stale snapshot written after the rollback → rejected, nothing persisted; fresh snapshot accepted and consistent |
| **F1** forward 381: signature pre-read with the OLD names, blocked while 381 runs, written after | **rejected**, nothing persisted; retry accepted, consistent with the converted names; 381 converted the contract's client (no deadlock after the fix) |
| **F2** forward 381, separate read and write | stale (old-name) snapshot after the migration → rejected; fresh accepted |
| **F3** valid signature in flight when 381 starts | 381 waited 4.2 s, saw it, **skipped** the tied rows (`omitido`), live = frozen |
| **G1/G2** | 381 and its rollback refuse to run without 380 (nothing applied/restored) |
| **G3** negative control, guard removed | the same C2 scenario persists an acceptance with frozen ≠ live names; verify script flags `DISTINTO` — this is the defect 380 closes |
| **G4** no false rejection | accepted: unrelated profile-like ally name; contract absent from `ventas`; `cu:` key of another contract life; plus every legitimate signing of S1/C1/C2 retry |
| **G5/G6** | acceptance table still immutable; triggers present: 318 immutability + audit + 380 guard |
| Unchanged from round 6 | S1 (apply → sign/#63/invoice → rollback: protected rows kept uppercase and reported, 88 other cells restored exactly, later edits refused, unrelated columns and frozen tables unchanged, live = frozen), S0a/S0b negative controls, S2 ordinary exact rollback, C1, C3, C4, C5 — all still pass |

Other refreshed evidence: existing 318 SQL suite `test_318_firma_aceptacion.sql` with 380 installed **37/37, 0 failures** (`30_test_318_con_381.log`); `ciclo381_docker.mjs` **44/44** (now applies 380 first); real production build document run **13/13** (rollback returns every page to its exact earlier text); static test `npm run test:381:static` **10/10**; scale 270 000 rows / 630 096 cells: apply 81 s, rollback 306 s, audit +330 048 rows (unchanged cost; `FOR NO KEY UPDATE` made no measurable difference).

## 6. Not run / limits
* Not run: TEST/production; the 318 concurrency shell test (`test_318_concurrencia.sh`, unchanged code path: the guard only adds a read per insert); unrelated financial suites.
* The guard validates names only (client, holder, company, ally spelling). Other snapshot fields (amounts, bank data) are protected, as before, by the app's hash comparison; 380 does not add to or alter that.
* A legitimate edit of one of those names between the app's read and the insert is also rejected (retry) — intended.
* Signers wait for the rollback/381 `SHARE` lock (minutes at 270 000 rows); a request that times out persists nothing.

## 7. Files and evidence
New: migration 380, `scripts/rollback_380_cuenta_cobro_nombres_vigentes.sql`, this report. Modified: migration 381 (380 requirement, `FOR NO KEY UPDATE`), `rollback_381_*.sql`, `preflight_381_*`, `postcheck_381_*`, `rollback381_proteccion_docker.mjs`, `ciclo381_docker.mjs`, `real_462/escenarios_historico_381.mjs`, `pruebas/nombresHistorico381Consistencia.test.ts`, walkthrough, policy guide, r6 note. Evidence (outside Git): `DspaciosEvidencia/PR462/ronda8/`; checksums only: `docs/tecnico/evidencia-pr462-r8/manifest.json`.
