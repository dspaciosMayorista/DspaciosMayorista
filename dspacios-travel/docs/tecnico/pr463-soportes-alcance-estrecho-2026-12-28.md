# PR #463 — narrowed replacement delivery (payment-support scope only)

Owner direction: PR463 delivers payment-support behaviour and only its proven support dependencies; PR452's unrelated consolidated work is deferred. This document is the replacement delivery's report for Codex audit. Nothing here is staged, committed, pushed, deployed or run against any real database. Evidence lives outside Git in `C:/Users/Usuario/DspaciosEvidencia/PR463/n1/` (`MANIFEST.json`). The mixed delivery (`C:/tmp/pr463`, R1–R4, build `lO08s7XnyNPMRwCuQ2njP`) is untouched and remains the recovery/reference source; its build and browser evidence **do not** apply to this narrowed source.

## 1. Base and composition
* Base: `origin/main` = `3620d327a43411a3a0ce3d3a20db12017c7e0f1f` (fetched and compared: **identical** to the audited main). Worktree `C:/tmp/pr463n`, detached at that commit, built from scratch (no reset of any existing tree).
* Delivery size (reconciled in N1): **62 changed/new files = 26 tracked modifications + 36 untracked files** (the earlier "54 = 17 + 37" counted `git status` entries with two untracked directories collapsed and is withdrawn). The exact list is `archivos_entregados_expandido.txt` in the evidence manifest; **do not use any count as a staging gate — use that list**. The additions since the first handoff are support tests/scripts only (the N1 mutation harness, the exact-dependency checks, an extended static test) and `rollback_354`'s exact-body restore; no product scope was added. No whole-file copy of a large merged action, page, `database.ts`, proxy or package script: `contratos/actions.ts` (5 hunks), `GestionTabs.tsx` (5), `contratos/[numero]/page.tsx` (5), `types/database.ts` (4) and `package.json` (1 script) received only the support hunks, applied by old-line number with the old lines verified. Per-file hunk inventory: `hunks_vs_main.json` (every hunk either mentions support or is in a support-only file; the few without the word are listed and justified there: the `contrato_soportes_pago` column select, the `motivo_retiro` type, the 339 cupo expectations in the 281 test).
* Ported unchanged from the audited mixed delivery (byte-equal): migrations **339, 345, 354** (LF-normalized sha256 identical to the reference commits `9e08b14…` for 339/345 and `4e1b4b5…` for 354, so a future PR452 merge sees no conflict) and the support-only code files.

### What PR463 now contains
* Ally deletion of a rejected, unaccepted, uncorrected support (authorization, stable `contrato_uid`, two-phase DB/Storage deletion, retry/lost-response recovery, preserved rejection notice) — `lib/soportes/eliminar.ts`, portal `soportes-actions.ts`, `SoportesPago.tsx`.
* Internal acceptance in the same transaction as an abono from **both** entry points (contract page `AbonoForm` and Cartera `CarteraList`) through `registrar_abono_con_soporte`; same-operation retry identity, COP/USD, excess-payment confirmation, refusal of foreign/stale/rejected/replaced/retired/archived/already-linked supports — `lib/soportes/aceptar.ts`, `SelectorSoporteAbono.tsx`, `useRegistroAbono.ts`, `registrarAbono(…, soporteId)`.
* Ally accepted-state display (Open stays, Replace/Withdraw hidden, internal abono id never shown).
* Rejection / correction / extra-capacity dependencies (339 cupo = abonos + 1; 345 rejection + correction + notice state; the 354 notice that survives deletion) and the bounded rejection e-mail (5 attempts, enforced by the database).
* Corrected integral preflight/postcheck for 354 (R463-3) **plus** a new integral support-scope preflight/postcheck (below).

## 2. Dependency graph (proved, not assumed)
```
main (281 soportes, 284/285 identidad, 313 registrar_abono_moneda, storage bucket soportes-pago)
   └─ 339 cupo adicional ─ f281_soportes_insert
        └─ 345 rechazo + corrección ─ soporte_rechazar/corregir, soporte_rechazo_aviso
             └─ 354 eliminar rechazado + aceptar con abono ─ registrar_abono_con_soporte
code: lib/soportes/* → lib/solicitudProveedor/transporte.ts (mail transport only)
```
Proof on native PostgreSQL 15.8: `main-only + 339 + 345` makes `preflight_354` say *LISTA PARA APLICAR* with all eight function bodies matching the verified hashes (the same result the owner got in TEST); `+ 354` gives `postcheck_354` = CORRECTA (56 controls). **Unchanged 339/345/354 operate independently — no additive migration is needed, no new number is introduced** (highest stays 382; no number applied in TEST is reused).
* **383/384 are not required by this scope.** The support chain adds **zero** unclassified contract tables: `contrato_instalar_guardas()` gives the identical result before and after 339→345→354 (on main-only it already aborts on `cotizacion_programa_conversiones`, a latent defect of main's 372 that only matters when something calls the installer, i.e. PR452's 328). That repair stays in the reference delivery.
* **One support dependency from the excluded area:** the rejection e-mail uses `lib/solicitudProveedor/transporte.ts` (82 lines, provider-neutral, copied verbatim to the same path so PR452 merges without conflict). Nothing else of the supplier-request infrastructure is carried. Behavioural note for the owner: the transport is gated by `SOLICITUD_PROVEEDOR_EMAIL` (`off` default), `RESEND_API_KEY`, `SOLICITUD_PROVEEDOR_REMITENTE`, `SOLICITUD_PROVEEDOR_RESPONDER_A`; with `off` a rejection is still saved, the notice stays `pendiente` and the internal screen offers "reintentar". The variable names are inherited — an owner decision whether to rename them.

## 3. Excluded / deferred (preserved in the reference delivery)
Not included: migrations 327–338, 340–344, 346–349, 383, 384; calendars/date sets; supplier requests and their mail infrastructure (except the transport above); quotation conversion/rounding/hotel/voucher work; flight/destination changes; referrals/registration; purchase-expiry notices/presence; hotel acquisition fields; provisional-cost/TRM work; `pagos/avisos` (supplier payments, matched only by the word `soporteId`); PGlite simulation scripts for 354 (they need an external package and the whole 1→349 chain; replaced by native multi-session races); revision-consolidada steps; 383/384 scripts/tests/evidence. Counts (reference tree 1,066 changed/new paths → 73 by path in this delivery, 993 deferred): evidence docs 428 · inherited SQL scripts 232 · inherited tests 143 · app/lib/components/types 160 · inherited migrations 23 · calendars 4 · supplier requests 3. Full list: `diferido_pr452_archivos.txt` + `diferido_pr452_resumen.json` (lightweight recovery inventory). Guarded by `pruebas/soportesAlcance463.test.ts` (no inherited migration number, no `lib/solicitudProveedor` file other than the transport, nothing above 382, support migrations touch no foreign object).

## 4. Owner SQL sequence (support only)
No instruction alters TEST to look like production; no obsolete function is recreated; no installed migration is replayed.
1. `preflight_463_soporte_alcance.sql` (one read-only statement: control · observed · expected · state + one aggregated VEREDICTO). It identifies the stage by comparing function bodies (md5) and objects with the four known stages — 0 main only · 1 +339 · 2 +339+345 · 3 +354 — and reports prerequisites missing from main, an unknown/mixed definition (NO APLICAR), already-installed stages and the next step:
   * stage 0 → apply **339 → 345 → 354**; stage 1 → **345 → 354** (never repeat 339); stage 2 (TEST today) → **only 354**; stage 3 → nothing, run the postcheck.
   * Inherited objects of other work lines present in the database (conversion ledger, supplier requests, calendars…) are listed as INFO and never required or touched.
2. Apply the migration(s) the verdict names, each as one transaction.
3. `postcheck_463_soporte_alcance.sql` — 52 controls (final-stage bodies, base functions intact, the exact 313 dependency, grants, RLS, triggers, unique indexes, CHECK, data coherence); `postcheck_354` (56 controls) remains available and passes too.
Individual `preflight/postcheck/rollback_339/345/354` are retained and tested; the owner does not need to walk them.
### Recovery / rollback boundaries
* `rollback_354` now restores the functions with the **exact** previous bodies (generated from the 345 definitions; before, the restored text differed byte-wise, which made preflight_354 refuse a later re-apply). Verified: after rollback the integral preflight reads "stage 2" and re-applying 354 yields identical hashes. It refuses with accepted supports or a reserved deletion. `rollback_345` refuses with rejected/corrected supports. Rollbacks never delete evidence and are meant for the database that has no data depending on the stage; reverting after real accepted/rejected supports exist is a manual decision.
* Replaying 339 on stage ≥2, or 345 on stage 3, aborts by itself without changing anything (proved); re-applying 354 on stage 3 is idempotent.
* Production state is unknown: run the preflight there first; this document makes no inference from TEST.

## 4b. R463-N1 — exact financial dependency (added after the N1 audit)
Both combined scripts now check the exact signature `public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)` by `to_regprocedure` (a same-name overload with another signature no longer counts), its **effective** `service_role` EXECUTE and, per the 313 contract, no EXECUTE for `anon`/`authenticated` — read-only, no grant is changed and no payment is made. Missing or incompatible: preflight → `NO APLICAR — falta una dependencia de main` (never LISTA/SIN CAMBIOS, in every stage); postcheck → `REVISAR` naming the control (final stage included).
Native reproduction (previous scripts kept in `previo_N1/`, log `reproduccion_N1_scripts_anteriores.log`): with the exact overload dropped and a one-argument decoy created, the **previous** preflight said "LISTA PARA APLICAR — etapa 2" on stage 2 and "SIN CAMBIOS" on stage 3, and the previous postcheck said **CORRECTA** on stage 3; the corrected scripts say NO APLICAR / REVISAR. Post-fix mutation matrix (24 negative cases = 6 schemas × {exact overload missing, missing + decoy present, service_role execution revoked, anon execution granted}; 6 intact-dependency cases; 1 read-only/grants-unchanged case): all 31 pass, and the previously passing stage/upgrade paths still pass (68/68 total). Fixtures are disposable copies, so nothing needs restoring.

## 5. Verification (native PostgreSQL 15.8 disposable databases, real PostgREST/Auth/Storage, synthetic data)
Schemas: **(a)** `plantilla463main` (main-only, 001→382) + 339 + 345 + 354; **(b)** a TEST-like mixed schema (main + inherited 327–349, 383, first and second 384, i.e. the owner's state before 354) + **only** 354. No installed dependency was removed or re-run in (b).

| Area | Expected | Observed |
|---|---|---|
| Function bodies (22 support functions) | (a) = (b) | **identical** md5 per function |
| 354 touches nothing inherited | md5 of every non-support function and the table list unchanged in (b) | unchanged; the 384 guards remain enabled |
| Stage matrix, mutations, replays, rollbacks and the R463-N1 dependency cases (`alcance_soportes_463.mjs`) | 68 cases | **68/68** |
| `preflight/postcheck_354` mutations incl. old-script reproduction (`preflight_postcheck_463.mjs`) | 21 | **21/21** |
| Acceptance (`soportesAceptar463.pg.ts`) — same-operation retry, COP/USD, excess, no duplicate abono/ledger/link, foreign/stale/rejected/replaced/retired/archived/linked refusals | 25 | (a) 25/25 · (b) 25/25 |
| Rejection/correction/notice (`soportesRechazo345.pg.ts`, adapted to the 354 durable notice id) | 18 | (a) 18/18 · (b) 18/18 |
| Capacity (`soportesCupoAdicional339.pg.ts`) | 14 | (a) 14/14 · (b) 14/14 |
| 281 integration through real actions (`test_281_acciones.sh`) | 36 | (a) 36/36 · (b) 36/36 (on a main-only stage-0 schema, main's own code+test: 36/36 baseline) |
| Races between separate sessions (`carreras_463.mjs`): accept↔reject, delete↔correct both orders, double acceptance, double click | 7 | (a) 7/7 · (b) 7/7 |
| Compiled-app browser flow (`ui_463.mjs`, Edge, real GoTrue/Storage/Mailpit, desktop 1366 and mobile 390): ally uploads, internal acceptance from contract page **and** Cartera, accepted display, rejection mail to local capture only, deletion of Storage object + preserved notice, no horizontal overflow, idle polling | 22 | (a) **22/22** · (b) **22/22**; screenshots in `ui_a/`, `ui_b/` |
| Unit suite | = main baseline | 28 failing names, **identical** to the clean-main run (no new failure); 11,275 tests |
| Affected React tests (abono/cartera/comisión forms) | = main | 43/44 in both; the single failure ("venta … 'Por definir'") fails identically on main |
| `tsc --noEmit` | clean | clean |
Failure / lost-response Storage cases are covered by `soportesEliminarAceptar354.test.ts` and the race/retry tests with clearly labelled **doubles**; the happy and delete paths above use **real** local Storage.

Test adaptations (not product changes): the 281/339/345 native tests no longer assert the `atendida` notice key that exists only with migration 343; `soportesRechazo345.pg.ts` resolves the durable notice id (354 semantics); `excedenteAbono248.test.ts` accepts the 354 RPC selection; `test_281_acciones.sh` applies 339 only if the schema is still at the 281 body.

### Resource evidence (this local stack, no concurrent load — not hosting measurements)
Gateway (Auth+REST) requests per full page load, narrowed build vs clean-main build on the same database: contract page 81 vs 80 (+1) · Cartera 20 vs 19 (+1) · ally support page 59 vs 57 (+2) · documents 126.6 vs 124.8 KB, 94.0 vs 94.0 KB, 52.9 vs 52.8 KB. Idle 30 s: ally support page and contract page both 1 browser / 12 gateway requests **on both builds** (the existing polls, preserved; `ui_463` also shows no support-section polling). Operation fan-out (`ui_a`): ally uploads 2 supports 56 requests, internal abono-with-support 12, ally deletion 33, Cartera mobile abono 1. Retries are bounded by the database (5 notice attempts, same-operation idempotency); the page reads add one rejected-supports query, one notice query and (Cartera) one paged query of unlinked supports. Not measured: real hosting cost.

## 6. Build and checksums
* Narrowed production build: **`upl3lw4vQ1oucBxN7cTbT`** (`next build` with local gateway URL; compiled cleanly). Clean-main reference build for the measurement: `-8L-6tI2zDtqZGt95FfWi`. The old mixed build `lO08s7XnyNPMRwCuQ2njP` is **not** claimed for this source.
* Build-input checksums (1,426 files: `app components lib types styles public supabase/migrations` + proxy/package/next/tsconfig/lockfile) **before compiling = after testing** (`fuente_antes_de_compilar.sha256` / `fuente_despues_de_probar.sha256`). Script/test/doc edits after the build do not belong to build inputs.
* Services started for the run (stack, apps on 3047/3048, containers) were stopped; no cookies/profiles/caches are versioned.

## 7. Limits
* Owner TEST preflight/apply/postcheck, staging, commit, push, Preview and production remain with the owner; this delivery executed none and queried no real database.
* Rejection e-mail depends on the inherited `SOLICITUD_PROVEEDOR_*` environment names (see §2).
* Three Programme-flow and three `test_348` expectations noted in earlier rounds belong to the deferred work and are not part of this scope.
* A pre-existing main defect (latent `GUARDA_SIN_CLASIFICAR` for the 372 conversion ledger) is **not** fixed here by design; it surfaces only when a future migration calls the installer.
