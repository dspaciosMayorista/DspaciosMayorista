# PR #462 — round 9: TRUNCATE permission correction (migration 382) and refreshed release delta

Date: 2026-12-28. Nothing staged, committed, pushed or deployed; **no remote SQL executed**; no owner TEST or production data touched. Every result below was observed on disposable local PostgreSQL 15 (Supabase image in Docker) with synthetic data. **Production has NOT been corrected** — it is corrected only when the owner runs migration 382 there.

## 1. The finding

In the shared TEST database `anon` and `authenticated` had effective `TRUNCATE` on `public.cuenta_cobro_aceptaciones`. `SELECT/INSERT/UPDATE/DELETE` were already denied for both and `PUBLIC` held nothing. `TRUNCATE` is the one that matters: it does not fire the row-level immutability trigger of 318 (`BEFORE UPDATE OR DELETE FOR EACH ROW`) and RLS does not apply to it, so a browser session with any user's JWT could empty the signed-acceptance history (reproduced locally, section 3).

TEST was corrected **manually by the owner**: `REVOKE TRUNCATE ON TABLE public.cuenta_cobro_aceptaciones FROM anon, authenticated;`. The follow-up diagnostic (`diagnostico_380_permisos_aceptaciones.sql`, read-only) and `postcheck_380` then passed, and the final-numbered 380 (guard) and 381 (historical names) passed their TEST postchecks. Origin of the privilege: not recorded by this repository — 318 already runs `revoke all on table ... from public, anon, authenticated` and, on the local chain, leaves TRUNCATE denied (control B1). Something outside the migrations re-granted it; this PR fixes the state, it does not claim to know the cause.

## 2. What was added

| Item | File (under `dspacios-travel/`) |
|---|---|
| Migration | `supabase/migrations/20260601000382_cuenta_cobro_aceptaciones_sin_truncate.sql` — next free number: `origin/main` ends at 378 (after `git fetch`) and none of the 74 remote branches has 382 or 383; applied migrations (318, 356, 379, 380, 381) untouched |
| Preflight (read-only, ONE query) | `supabase/scripts/preflight_382_cuenta_cobro_aceptaciones_sin_truncate.sql` |
| Postcheck (read-only, ONE query) | `supabase/scripts/postcheck_382_cuenta_cobro_aceptaciones_sin_truncate.sql` |
| Disposable-PostgreSQL proof | `supabase/scripts/pglite_cadena/truncate382_docker.mjs` (69 controls) |
| Static guard | `pruebas/truncate382Consistencia.test.ts` (`npm run test:382:static`) |
| Owner guide | `docs/tecnico/pr462-381-recorrido-test.md` (now covers 380–382, per-environment sequence) |

Existing files adjusted for the new number: `secuencia380_381_docker.mjs` (sorted tail is now 356, 379, 380, 381, 382; two new checks A8/A9) and `pruebas/nombresHistorico381Consistencia.test.ts` (its "nothing above 381" assertion became "nothing above 382"). `package.json` gains the `test:382:static` script only. The 380/381 migrations and all their scripts are **byte-identical** to the ones validated in round 8 (compared by SHA-256), so their earlier evidence stands.

### Migration 382 behaviour
* `REVOKE TRUNCATE ON TABLE public.cuenta_cobro_aceptaciones FROM anon, authenticated;` — nothing else: no `CASCADE`, no other table, role, default privilege, RLS, trigger, no `service_role`, no data.
* Idempotent: revoking what is not granted does nothing. TEST already has the target state; production may not.
* **Fails closed** if, after the REVOKE, either role still has effective TRUNCATE. It then aborts (everything undone) with `M382_TRUNCATE_PERSISTE` and says which route: through `PUBLIC`, through membership of another role (inheritance — **no membership is ever changed**), or granted by someone other than the table owner. Those are decisions for whoever owns the database, not for a migration to take silently. Missing table → `M382_REQUIERE_318`.
* Independent of 379/380/381; runs on the schema that precedes them (control S8). Best placed **before** `postcheck_380` because its control 23 counts TRUNCATE as direct write access and reports `FALLA` while the privilege exists (reproduced, S1) — exactly what the owner saw in TEST.

### Preflight / postcheck
Same shape as the 380 ones: `orden | seccion | control | observado | esperado | veredicto`, one `select`, run in `BEGIN READ ONLY` by the harness (a write would error), no business data in the output.
* Preflight last row: **`YA CORRECTO · NADA QUE APLICAR`** (already-correct environment, e.g. TEST), `APTO PARA APLICAR` (controls 10/11 `CORREGIR`), or `NO APTO` (`BLOQUEA`: table missing, roles missing, the current user cannot revoke, or control 12 — a route a REVOKE cannot remove, named).
* Postcheck last row: `PERMISOS CORRECTOS` / `HAY FALLAS`; also confirms the other privileges, RLS, the trigger set, `aceptar_cuenta_cobro` and the row count, and prints the `service_role` privileges for comparison with the preflight.

## 3. Evidence (local, synthetic)

`truncate382_docker.mjs` — **69/69**:
* **S1 reproduction → fix.** Granting TRUNCATE to both reproduces the observed state exactly (both effective, the four other privileges denied, `PUBLIC` nothing). Before the fix, as `anon` and as `authenticated`, `TRUNCATE` empties the table (inside a transaction that is rolled back; rows still there). Preflight `APTO PARA APLICAR`; postcheck before = `HAY FALLAS` (not vacuous); `postcheck_380` control 23 = `FALLA`. After 382: both effective TRUNCATE = false; the **only** ACL change on the table is the removal of `anon:TRUNCATE` and `authenticated:TRUNCATE`; every other facet is identical before/after (all other relations' ACLs, column ACLs, default privileges, role memberships and attributes, function ACLs, trigger set, RLS flags, row count + content checksum, `service_role` privileges); `postcheck_382` = `PERMISOS CORRECTOS`; preflight now says `YA CORRECTO`; `postcheck_380` control 23 passes.
* **Permission denial vs unrelated errors.** After 382 `TRUNCATE` as `anon`/`authenticated` → SQLSTATE **42501** `permission denied for table`; `SELECT/INSERT/UPDATE/DELETE` → 42501 too. Unrelated failures keep their own codes: `UPDATE`/`DELETE` as the owner → **P0001** (318 immutability message); malformed hash → **23514** (check); acceptance freezing a stale name → **40001** `CUENTA_COBRO_DESFASADA` (380 guard still acts); a legitimate acceptance is still recorded.
* **S2** second application: no-op, identical snapshot. **S3** TEST-like state (manual REVOKE only): preflight `YA CORRECTO`, postcheck confirms it, 382 changes nothing. **S0** clean chain: same.
* **S4/S5/S6** TRUNCATE through `PUBLIC`, through an inherited role (anon/authenticated made `INHERIT` for the scenario only, restored and verified), through another grantor: preflight control 12 `BLOQUEA`/`NO APTO` naming the route; migration aborts with `M382_TRUNCATE_PERSISTE` naming it; the table's ACL, memberships and every other facet are unchanged by the aborted run (including the direct grant that the REVOKE would have removed — all-or-nothing); the role's own grant untouched; postcheck reports what remains.
* **S7** table absent → `M382_REQUIERE_318`, preflight `NO APTO`. **S8** applies and verifies without 379/380/381.
* **Negative controls (harness detects a wrong migration):** revoke only from `anon` → 13 failures; `revoke all ... from anon, authenticated, service_role` → 8 failures (too broad); no-op migration → 13 failures. Logs in the evidence folder.
* **Sorted tail** (`secuencia380_381_docker.mjs`): files beyond the template are exactly 356, 379, 380, 381, 382; ascending application succeeds; `postcheck_380`, `postcheck_381`, `postcheck_382` pass and the preflight reports already correct — **63/63**.
* Static: `test:382:static` 5/5; `test:381:static` 12/12.

**Observation, not changed (outside the requested scope):** `service_role` keeps `DELETE, INSERT, SELECT, TRUNCATE, UPDATE` on the table (Supabase default privileges). Its UPDATE/DELETE are stopped by the immutability trigger; its TRUNCATE is not. It is server-side only (not reachable with a browser JWT). Closing it would be a separate decision (a `BEFORE TRUNCATE` trigger or `REVOKE TRUNCATE ... FROM service_role`).

## 4. No ordinary rollback — recovery boundary

There is deliberately **no `rollback_382`**: undoing the migration means granting TRUNCATE back to `anon` and `authenticated`, i.e. reopening the hole, and a script that does it silently would be a footgun. Nothing needs restoring: no data, structure or other privilege changes. The migration is one transaction, so a failed run leaves nothing; after commit the only way back is an explicit, manual `GRANT` the owner writes on purpose. A static test and a harness control assert that no `rollback_382*` file exists.

## 5. Release preparation

* Owner guide updated (number 382, the TEST sequence — "already corrected by hand, expect `YA CORRECTO`" — and the production sequence — `preflight_382` → 382 → `postcheck_382` → then 380/381 flow). It records that TEST was corrected manually and does not claim production was fixed.
* SQL-only change: **no application rebuild** and **no reruns of unrelated suites** (financial, React, unit, real-app). Build `rri_Nlcff3UxwsjyjbK8w` and the round-8 app evidence are unaffected: no application source changed (`package.json` only gained a script).
* Evidence: `C:/Users/Usuario/Documents/DspaciosEvidencia/PR462/ronda10/` (outside Git); manifest with every artifact hash and the source fingerprint at `docs/tecnico/evidencia-pr462-r10/manifest.json`.
* Hygiene check of the pending set: 37 entries (32 source/SQL/test/docs + 5 evidence manifests r6–r10); no browser profile, cache, screenshot, PDF, archive, log, `.env` or build output (`.next` is ignored and none is listed).

## 6. Remaining publication gates (owner)

1. Final Codex audit of this delta.
2. Owner stages and commits (nothing is staged).
3. Run 382 on **production** (the only environment still uncorrected): `preflight_382` → migration → `postcheck_382`; if the preflight says `NO APTO`, read control 12.
4. Optionally run 382 once on TEST for parity (it is a no-op there).
5. Pre-existing gates unchanged: 379, 380, 381 not applied to production; the owner's decisions on signed rows, legal-name uppercase and `cotizaciones.asesor`; Preview verification.
6. Re-check numbers 380–382 are still free when publishing.
