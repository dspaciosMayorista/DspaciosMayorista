# PR #462 — round 6: R380-1, rollback of migration 381 vs protections acquired after the migration

> **Numbering note (round 8).** This report was written when the historical conversion was numbered 380 and the guard 381. Migrations are applied in ascending file order and the conversion requires the guard, so they were swapped: the **guard is 380** and the **historical conversion is 381** (script, identifier and schema names — `p381_priv`, `p381.incluir_firmadas`, `M381_*`, `ROLLBACK_381_*` — follow). Evidence file names under `DspaciosEvidencia/PR462/ronda6–ronda8` keep the names they had when produced. The owner's finding label **R380-1** is unchanged.

Date: 2026-12-26. Nothing staged, committed, pushed, deployed or run remotely; no production credentials; no owner TEST data touched. Migration 381 has **not** been applied remotely and **no migration file changed in this round** (the fix lives in the rollback script; 356, 379 and every already-applied migration are untouched).

> Update (round 7): the residual described in scenario C2 below is **closed** by migration 380 (guard at the authoritative boundary); see `pr462-correcciones-r7-2026-12-26.md`.

## 1. Finding and root cause
R380-1: the rollback only checked that a cell still held the value 381 wrote. A name that **became tied after 381** to a signed *cuenta de cobro*, an accepted #63 offer or an issued invoice would be restored to its mixed-case spelling, leaving the live name different from the one frozen in the signature (the app then asks the ally to re-accept), from the accepted offer, or changing the client of an issued invoice. The frozen tables themselves never change in that case, so a checksum of them cannot reveal it (reproduced below as a negative control).

## 2. Fix (`supabase/scripts/rollback_381_nombres_mayusculas_historico.sql`)
* **Per-cell protection re-check.** Before restoring a cell, the rollback evaluates, on the current state, the same exclusion 381 used for that cell (read from `p381_priv.inventario()`, so there is no second list to drift). If protected: the cell is **not restored**, keeps the uppercase value the signature/offer/invoice uses, and is marked `rechazado_protegido` with its reason.
* **Explicit report.** Summary column `bloqueadas_por_proteccion` per table, plus a final result listing every blocked group (table, column, reason, count, example keys; no names). Blocked cells stay in the backup and are retried by a later run.
* **Defence in depth.** A fingerprint of the live names of *all* protected rows is taken before and after the loop; any difference aborts the whole rollback (`ROLLBACK_381_PROTEGIDAS`).
* **Concurrency.** Unchanged mechanism, now documented and proven: `SHARE` lock on the inventory and frozen tables before anything is evaluated, so in-flight signatures/acceptances/invoices finish first and are seen; new ones wait for the rollback.
* **New read-only script `verify_firmas_vs_nombres_381_*.sql`** (one query): compares the live names with the names frozen in the latest accepted version of each account (client in the concept, ally, account holder, company) → `OK` / `DISTINTO (…)` per account + summary. Run it after any rollback.
* Signed-row inclusion stays **disabled by default** (`p381.incluir_firmadas`, unchanged). Cells converted with that opt-in are protected in the rollback too (their rollback is manual after review). Company legal names becoming uppercase remain owner-authorised; quotations are not reopened and the existing quotation-name exclusions (`cotizaciones.asesor`, agency/freelance inside payload/detalle, `payload.b2bAsistido/manuales`) are retained.

## 3. Proof on disposable local PostgreSQL (synthetic data; `pglite_cadena/rollback381_proteccion_docker.mjs`, **39/39**, log `ronda7/10_rollback_proteccion_primera.log`)
| Scenario | Observed |
|---|---|
| **S1** apply → later edits → sign a cuenta de cobro (real `registrar_firma_aliado` + `aceptar_cuenta_cobro` RPCs, snapshot built from live names) → accept #63 → issue invoice → rollback | 6 cells tied to the new signature/#63/invoice reported `rechazado_protegido` by reason and still uppercase; **88 other cells restored to their exact original value**; the 2 edited cells refused and keep the edit; no `rechazado_error`; non-name columns and frozen tables unchanged (independent digests); **live names equal the names frozen in the new acceptance**; verify script `OK`; the invoice keeps number and uppercase client; second run is a no-op |
| **S0a** negative control, both guards stripped | live name ≠ frozen name (record invalidated) while the frozen-table checksum is **identical** → the test detects the defect and shows a checksum proves nothing; verify script flags the account `DISTINTO` |
| **S0b** only the per-cell guard stripped | the fingerprint aborts the whole rollback (`ROLLBACK_381_PROTEGIDAS`); nothing restored |
| **S2** nothing acquired | all 96 cells restored exactly; non-name columns unchanged; second run no-op |
| **C1** signing in flight when the rollback starts | rollback waited 4.2 s for the signer, then protected the signature's cells; live = frozen |
| **C3** #63 acceptance in flight | rollback waited, reported the payable `rechazado_protegido` (`oferta_63_aceptada`), supplier still uppercase, no trigger error needed |
| **C4** invoice in flight | rollback waited, protected the issued invoice's client |
| **C5** invoice issued *during* the rollback | the issuer waited for the rollback, then issued on the already restored name: consistent, nothing invalidated |
| **C2** signature arriving *during* the rollback | the signer waited for the rollback and finished after it with no error. **Residual (documented, not hidden):** its snapshot was built from names read before the rollback, so after it the live name differs from the frozen one; `verify_firmas_vs_nombres_381` reports that account `DISTINTO`. No earlier record was touched; the ally re-accepts. Prevent by running the rollback when nobody is signing |

Refreshed lifecycle evidence with the final scripts: `ciclo381_docker.mjs` **44/44** (`11_ciclo380.log`); real production build `escenarios_historico_381.mjs` **13/13** including rollback restoring every page to its exact earlier text (`22_documentos_380.log`); static test `npm run test:381:static` **8/8** (new checks: rollback re-evaluates inventory exclusions, lock/abort/report present, signed rows off by default, verify script read-only). Scale re-measure (270 000 rows, 630 096 cells, no protected cell): apply 83 s, rollback **5 min 2 s** (was 4 min 24 s: one extra check per protected-slot cell), audit +330 048 rows.

## 4. Not run / limits
* Not run: anything on TEST or production; the signing UI in a browser (the real RPCs were exercised directly, as the app's server action only builds the snapshot and calls them); unrelated financial suites.
* #63: a #63 acceptance normally creates *new* payables; marking an *existing* payable as accepted is blocked by `trg_cxp_aceptacion_63` except through the app's own bypass, which the test uses to reproduce the case. The trigger would also refuse the rollback update (belt and braces), but the guard reports it cleanly instead of `rechazado_error`.
* The residual in C2 and the rollback's `SHARE` lock (signers wait for the whole rollback; minutes at scale) are the operational cost of the design.

## 5. Files
New: `supabase/scripts/verify_firmas_vs_nombres_381_nombres_mayusculas_historico.sql`, `supabase/scripts/pglite_cadena/rollback381_proteccion_docker.mjs`, this report. Modified: `rollback_381_*.sql`, `pruebas/nombresHistorico381Consistencia.test.ts`, `pr462-381-recorrido-test.md`, `politica-nombres-mayusculas.md`. Evidence outside Git: `DspaciosEvidencia/PR462/ronda7/`; checksums only in `docs/tecnico/evidencia-pr462-r7/manifest.json`.
