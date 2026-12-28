# PR #462 — round 5: historical-name conversion (migration 381)

> **Numbering note (round 8).** This report was written when the historical conversion was numbered 380 and the guard 381. Migrations are applied in ascending file order and the conversion requires the guard, so they were swapped: the **guard is 380** and the **historical conversion is 381** (script, identifier and schema names — `p381_priv`, `p381.incluir_firmadas`, `M381_*`, `ROLLBACK_381_*` — follow). Evidence file names under `DspaciosEvidencia/PR462/ronda6–ronda8` keep the names they had when produced. The owner's finding label **R380-1** is unchanged.

Date: 2026-12-26. Nothing staged, committed, pushed, deployed or run remotely; no production credentials; no owner TEST data touched. Every result below was observed on disposable local PostgreSQL (Supabase image, Docker) with synthetic data unless marked *not run*.

> Update (round 6, R380-1): the rollback described here now also re-checks protections acquired after 381 and reports blocked restorations; rollback at scale is 5 min 2 s. See `pr462-correcciones-r6-2026-12-26.md`.

## 1. Requirement and outcome
Owner authorisation: existing personal, business and entity names must become uppercase too (not only new records and explicit edits), keeping the agreed exclusions (catalogue titles, e-mail, phone, ids/NIT, addresses, banks, URLs, credentials, comments, free text) and keeping accents, Ñ, hyphens and apostrophes.

Delivered: **migration `20260601000381_nombres_mayusculas_historico.sql`** (number 381 verified free locally and on `origin/main`; 356 and 379 untouched; another open PR could still claim 381 — re-check before applying) plus preflight, postcheck, rollback and purge scripts. Owner guide: `politica-nombres-mayusculas.md` §6 (inventory, documents affected, boundaries). TEST walkthrough: `pr462-381-recorrido-test.md`.

## 2. Inventory (summary; full list in policy §6)
56 inventory slots in 27 tables, 9 of them JSON paths (`cotizaciones.payload/detalle`, `cotizacion_pasajeros_aliado.pasajeros`, `vouchers.contenido`: only the listed keys; the rest of the JSON is byte-identical). Concatenated snapshots (`ventas.cliente`, `contrato_pasajeros.nombre`, `abonos.cliente`, `cotizaciones.cliente`, `payload`/`detalle` client) are converted together with the structured fields so documents stay consistent. Free-text and `contacto` values that read as e-mail/URL/phone are left as typed.

## 3. Boundaries and requirement conflicts (reported, not silently rewritten)
* **Signed / hash-frozen**: a signed *cuenta de cobro* hashes ally, agency and client names; converting them would force re-acceptance → skipped by default, recorded in `p381_priv.omitido`, opt-in `set local p381.incluir_firmadas = 'SI'` (tested). Accepted #63 payables and issued invoices are skipped. Tables frozen by trigger (`contrato_condiciones`, `cotizacion_opciones/versiones`, `cotizacion_comparativa_solicitudes`, acceptances, #63 offers/acceptances, `payload.b2bAsistido/manuales`) are not touched and their digests are verified identical.
* **Conflict 1 — quotations**: converting `cotizaciones.asesor` or the agency/freelance inside payload/detalle bumps `economico_rev` and reopens open quotations → left as typed; owner decision pending.
* **Conflict 2 — company legal name**: `agencias.razon_social/nombre_comercial/representante_legal` follow the "business names" rule, so every document header changes to uppercase; flagged for confirmation.
* **A hija created later from a historical frozen comparative option keeps the old spelling** (frozen source).
* Not covered (ledgers, logs, `auth.users` metadata, external bot table `salesbot_wa_traspasos`): policy §6.3. No external infrastructure was touched.

## 4. Verification actually performed
| Check | Result |
|---|---|
| Lifecycle on real PostgreSQL (`ciclo381_docker.mjs`, final text of the migration): preflight → full snapshot of 40 tables → apply → postcheck → repeat → later-edit rollback → re-apply → lock-timeout abort → role access → purge guards | **44/44** (log `13_ciclo380_quinta.log`) |
| Independent oracle (re-implements rule + exclusions from the snapshot) vs reality | 96 cells converted, 8 omitted by limit, **0 differences over 40 tables** |
| Unchanged: identifiers, e-mails, phones, document numbers, amounts, relationships; frozen tables and ledgers | digest-identical before/after (in-migration `M381_INTEGRIDAD` check and external oracle) |
| Repeat apply | 0 new backup cells, 0 differences |
| Rollback | restores 93 of 96 cells exactly; the 3 cells edited after the migration (text, other table, JSON path) were **not overwritten** and are marked `rechazado_editado_despues`; unrelated fields untouched; re-apply works |
| Lock behaviour | with an open writer the migration aborts after ~15 s (`lock_timeout`), nothing changed, retry succeeds |
| Access | `anon`/`authenticated`/`service_role`: permission denied on the private schema; RLS forced on its 3 tables; purge needs two explicit confirmations |
| Real production build + GoTrue + PostgREST + PostgreSQL (`escenarios_historico_381.mjs`) | **13/13**: 61 pages (contract, ficha, estado de cuenta, plan de cobro, recibo, private and shared quotation, voucher, CRM, allies, suppliers, users) rendered before; after = before + backup map with **0 unexplained differences** (52 pages changed names, 9 had none); shared quotation (no session) and private quotation show the client in uppercase; after rollback every page returns to its exact earlier text; re-apply matches the first application |
| Migration without 379 | applies; preflight/postcheck report `REVISAR` for the missing 379 triggers only |
| Static consistency (`npm run test:381:static`) | 6/6: one migration owns 381; inventory block byte-identical in migration/preflight/postcheck; no excluded column in the inventory; safety properties; index-usable per-row retry; preflight/postcheck read-only |

### Defect found and fixed during scale testing
At 270 000 rows the first apply ran >10 min (cancelled at 10 min; full rollback confirmed). Cause: the per-row retry used after a database-rule rejection compared `jsonb_build_object(pk) = '…'::jsonb`, which cannot use an index and scanned the table once per row (27 ms × 60 000 payments ≈ 27 min). Fixed with plain column equality (`t.id = '…'`); apply is now 78 s. The same retry path is covered by the 44-check lifecycle (blocked-payment case).

## 5. Scale, lock and resource assessment (measured; container limited to 1.5 GB, one CPU core at 100 % during apply)
| Volume | Time | Side effects |
|---|---|---|
| Realistic small set (96 cells) | ~0.3 s | — |
| 270 000 rows / 630 096 cells | preflight 0.8 s · apply **78 s** · repeat 6 s · postcheck 7 s · rollback **4 min 24 s** · re-apply 86 s | WAL ≈ 1.0 GB, audit +330 048 rows (≈ 0.5 GB), backup table 109 MB |

Locks: `SHARE` on the 27 inventory tables and 13 frozen tables for the duration of the apply (reads allowed, writes wait). `lock_timeout` 15 s, `statement_timeout` 900 s inside the migration. No unique index exists on any converted name column (preflight checks); `aliado_clientes` keeps its unique `(aliado_id, clave)` because `clave` is not converted; logical duplicates (names that become identical) are reported by preflight section G, not merged. Triggers: audit trigger stays on (one audit row per changed row); `trg_p63_costos_proveedores` is disabled only inside the transaction and verified restored; `abonos.rev` +1 per changed payment. **Real counts for TEST/production are unknown until the owner's preflight (section C) — scale the table above with them.**

## 6. Build and source correspondence
No production source changed in this round (only `supabase/` migration and scripts, one test, `package.json` script entry, docs). Build `rri_Nlcff3UxwsjyjbK8w` remains the build of the production inputs; the fingerprint and "no production input newer than the build" check are in `evidencia-pr462-r6/manifest.json`. `tsc`/`build`/financial suites were not repeated (no production code changed).

## 7. Evidence (outside Git) and files
Evidence folder `C:/Users/Usuario/Documents/DspaciosEvidencia/PR462/ronda6/` (logs, JSON outputs, screenshots of synthetic pages, scale metrics); repo keeps only `docs/tecnico/evidencia-pr462-r6/manifest.json` (checksums).
New files: migration 381; `scripts/{preflight,postcheck,rollback,purge_respaldo}_381_*.sql`; `scripts/seed_381_sintetico.sql`, `scripts/seed_381_escala.sql`; `scripts/pglite_cadena/ciclo381_docker.mjs`; `scripts/real_462/escenarios_historico_381.mjs`; `pruebas/nombresHistorico381Consistencia.test.ts`; docs above. Modified: `package.json` (+`test:381:static`), `politica-nombres-mayusculas.md`.

## 8. Not run / open
* Not run: anything on TEST/production; the real counts; the full financial/React suites (unrelated, no production code changed); Preview UI verification (owner step 4).
* Open owner decisions: signed accounts (keep skipped or `incluir_firmadas`); uppercase legal name in headers; `cotizaciones.asesor`.
* Risks: audit-table growth proportional to changed rows; writes blocked on the 27 tables while the migration runs; number 381 may be claimed by another PR; the backup holds original personal names until purged (restricted schema, never in Git).
