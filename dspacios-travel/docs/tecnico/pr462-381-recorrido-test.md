# Migrations 380–382 — owner walkthrough (guard, historical uppercase names, TRUNCATE revoke)

Owner-run, remote SQL. Nothing here has been executed against TEST or production. Order (this is also plain ascending file order, 379 → 380 → 381): **`preflight_380` → migration 380 (guard) → `postcheck_380` → `preflight_381` → migration 381 (conversion) → `postcheck_381` → Preview verification**. Production waits for the owner's approval of TEST. Numbers 380, 381 and 382 were re-checked free in the repository and, after a `git fetch`, on `origin/main` (which ends at 378) and on all 74 remote branches — re-check before running, another PR could still claim them.

**Migration 382 (added after the guard and the conversion; independent of both, needs only 318) — environment-specific sequence.** Observed in the shared TEST database: `anon` and `authenticated` held effective `TRUNCATE` on `cuenta_cobro_aceptaciones` (every other privilege already denied, `PUBLIC` nothing). `TRUNCATE` bypasses the row-level immutability trigger and RLS, so it would let any logged-in client empty the signed-acceptance history. **You corrected TEST by hand** with `REVOKE TRUNCATE ON TABLE public.cuenta_cobro_aceptaciones FROM anon, authenticated;` and the permission diagnostic plus `postcheck_380` then passed. **Production has NOT been corrected** — this PR does it, and leaves any other database in the same state. Migration 382 is exactly that one `REVOKE` (no `CASCADE`, nothing else touched), idempotent, and **fails closed** with `M382_TRUNCATE_PERSISTE` (changing nothing) if the privilege reaches those roles by a route a REVOKE cannot and should not remove here: `PUBLIC`, membership of another role, or a grant made by someone other than the table owner — it names which one; no role membership is ever changed by it.

| Environment | Sequence |
|---|---|
| **TEST** (already corrected by hand; 380 and 381 already applied and postchecked) | `preflight_382` → expect the last row **`YA CORRECTO · NADA QUE APLICAR`** (controls 10 and 11 `OK`). Running migration 382 anyway is harmless (a no-op) and leaves TEST identical to what production will have — recommended once, so the file is part of TEST history. Then `postcheck_382` → `PERMISOS CORRECTOS`. Do not claim production is fixed from this. |
| **Production** (not corrected; nothing of 379–381 applied yet unless you say otherwise) | `preflight_382` (expect controls 10/11 `CORREGIR`, last row `APTO PARA APLICAR`) → **migration 382** → `postcheck_382` (`PERMISOS CORRECTOS`) → then the usual `preflight_380` → 380 → `postcheck_380` → `preflight_381` → 381 → `postcheck_381`. Put 382 **before** `postcheck_380`: its control 23 counts `TRUNCATE` as direct write access and reports `FALLA` while the privilege exists (exactly what TEST showed). If you run the folder in plain ascending order (380, 381, 382) that single `FALLA` in `postcheck_380` control 23 is expected until 382 runs; re-run `postcheck_380` afterwards. |
| Any other database | Same as production; if `preflight_382` says `NO APTO` read control 12 (it names the route) and decide at the database level — the migration will not do it silently. |

**No rollback script exists for 382, on purpose.** Undoing it would mean granting `TRUNCATE` back to `anon` and `authenticated`, i.e. reopening the hole. It loses no data and changes no structure (only two ACL entries disappear), so there is nothing to restore. If you ever need the privilege back, write that `GRANT` yourself, deliberately. **Recovery boundary:** the migration is one transaction — if any step fails nothing changes; once committed, the only "undo" is that explicit manual `GRANT`.

**Left untouched on purpose (your decision, not in this PR):** `service_role` still holds `TRUNCATE` on that table (Supabase default privileges; observed locally: `DELETE,INSERT,SELECT,TRUNCATE,UPDATE`). The immutability trigger stops its UPDATE/DELETE but not a `TRUNCATE`. It is server-side only, so it is not reachable from a browser JWT, but a `BEFORE TRUNCATE` statement trigger or a `REVOKE TRUNCATE ... FROM service_role` would close it; say so if you want it as a separate migration.

**Step 0 — migration 380 (guard), with its own read-only checks** (`migrations/20260601000380_cuenta_cobro_nombres_vigentes.sql`): additive, changes no data, touches no applied migration (318 stays as is). It adds one `BEFORE INSERT` trigger on `cuenta_cobro_aceptaciones` that re-reads the live names at the moment an acceptance is inserted and **rejects** it (`CUENTA_COBRO_DESFASADA`, SQLSTATE 40001, "reload and accept again") if the frozen snapshot carries a different name. In the app the ally sees the existing "No se pudo guardar. Intenta de nuevo." and the retry succeeds. Migration 381 and its rollback **refuse to run without it**, and the 381 preflight (`BLOQUEA`) and postcheck (`FALLA`) check it. Run, each as one statement in the SQL editor: **`scripts/preflight_380_cuenta_cobro_nombres_vigentes.sql`** before (columns `orden | seccion | control | observado | esperado | veredicto`; last row `APTO PARA APLICAR` / `NO APTO`: prerequisites incl. 318 and its immutability trigger, name collisions, other `BEFORE INSERT` triggers on the table, migration order and the Supabase migration registry, open long transactions, privilege baseline) and **`scripts/postcheck_380_cuenta_cobro_nombres_vigentes.sql`** after (last row `GUARDA CORRECTO` / `HAY FALLAS`: trigger present/enabled/`BEFORE ROW INSERT` only/no WHEN/function bound, `SECURITY DEFINER` with `search_path=public, pg_temp`, nobody can execute the function, 318 immutability trigger and function intact, trigger set of the table, table privileges and RLS, `aceptar_cuenta_cobro` untouched, unique constraints). Both are structural; the behavioural proof is in the report. Undo: `scripts/rollback_380_cuenta_cobro_nombres_vigentes.sql` (retire 381 first).

Files (all under `dspacios-travel/supabase/`):

| Step | File |
|---|---|
| 0a | `scripts/preflight_380_cuenta_cobro_nombres_vigentes.sql` (read-only, one query) |
| 0b | `migrations/20260601000380_cuenta_cobro_nombres_vigentes.sql` (undo: `scripts/rollback_380_cuenta_cobro_nombres_vigentes.sql`) |
| 0c | `scripts/postcheck_380_cuenta_cobro_nombres_vigentes.sql` (read-only, one query) |
| 1 | `scripts/preflight_381_nombres_mayusculas_historico.sql` (read-only, one query) |
| 2 | `migrations/20260601000381_nombres_mayusculas_historico.sql` |
| 3 | `scripts/postcheck_381_nombres_mayusculas_historico.sql` (read-only, one query) |
| 382a | `scripts/preflight_382_cuenta_cobro_aceptaciones_sin_truncate.sql` (read-only, one query; columns `orden \| seccion \| control \| observado \| esperado \| veredicto`; last row `YA CORRECTO · NADA QUE APLICAR` / `APTO PARA APLICAR` / `NO APTO`) |
| 382b | `migrations/20260601000382_cuenta_cobro_aceptaciones_sin_truncate.sql` (no rollback script, see above) |
| 382c | `scripts/postcheck_382_cuenta_cobro_aceptaciones_sin_truncate.sql` (read-only, one query; last row `PERMISOS CORRECTOS` / `HAY FALLAS`) |
| 382 diag | `scripts/diagnostico_380_permisos_aceptaciones.sql` (the read-only follow-up used in TEST: one row per role/privilege, `PUBLIC` included) |
| undo | `scripts/rollback_381_nombres_mayusculas_historico.sql` (then run `scripts/verify_firmas_vs_nombres_381_nombres_mayusculas_historico.sql`) |
| retire backup | `scripts/purge_respaldo_381_nombres_mayusculas_historico.sql` |

## Before you start
* Pick a quiet moment: the migration takes a `SHARE` lock (reads allowed, writes wait) on the 27 inventory tables (and the 13 frozen tables whose digests it compares) for as long as it runs (see "How long" below). If a write transaction is open, it aborts cleanly after 15 s with nothing changed; just retry.
* Migration 379 (triggers for new records) is recommended first; 381 works without it (the preflight shows one `REVISAR`). Migration **380 is mandatory** and runs first (the 381 preflight shows `BLOQUEA` / `NO APTO` until it is applied; running 381 without it fails with `M381_REQUIERE_380` and applies nothing).
* Run each file as one statement in the Supabase SQL editor (the preflight and postcheck are a single `select`).

## 1. Preflight (read-only)
Columns: `orden | seccion | control | observado | esperado | veredicto`. The last row (`9999`) is the verdict: **`APTO PARA APLICAR`** or **`NO APTO`**.
* `OK` — as expected. `INFO` — a count for your records. `REVISAR` — not blocking, read it. `BLOQUEO` — fix before applying (then the verdict is `NO APTO`).
* Read these rows: **C** (cells that will change, audit rows that will be written, cells omitted by a limit), **D** (payments of contracts with a pending financial record: the database rejects those rows, they stay as typed and are listed), **F** (omitted by limit, per rule), **G** (names that would become identical, e.g. `Maria Perez` and `MARIA PEREZ` allies: nothing merges them, but you may want to review them).
* Send me the full output if anything other than `APTO PARA APLICAR` appears.

## 2. Migration 381
Run the migration file once. It is one transaction: if any internal check fails (a non-name value changed, a frozen table changed, the supplier-cost trigger not restored) **everything is undone**. It ends with a one-row summary (`celdas_respaldadas_vigentes`, `celdas_omitidas`, `omitidas_por_error_de_regla`, `huellas_distintas`; the last must be 0). Running it again changes nothing.

## 3. Postcheck (read-only)
Same columns. Final verdict: **`OK`**, **`OK CON REVISIONES`** (expected when some rows were omitted by a limit: each one is listed and explained), or **`FALLA`** (stop and send me the output). It checks: inventory identical to the migration, name cells normalised or accounted for, backup count equal to changed cells, digests of non-name data and frozen tables unchanged, private schema closed to `anon`/`authenticated`/`service_role`, row security forced, supplier-cost trigger restored, 379 triggers present.

## 4. Preview verification (UI)
With a TEST user, open and compare against what you remember of the old spelling:
1. A historical contract (`/contrato/<n>`), its ficha, estado de cuenta, plan de cobro and a recibo: client, titular, passengers, advisor/signature and ally names in uppercase; amounts, dates, e-mails, phones and ids unchanged.
2. A shared quotation link (`/cot/<token>`) and the private quotation: client name uppercase; the advisor name inside a quotation is **not** converted (see limits).
3. A voucher (needs an internal session): titular, seller, "elaborado por", supplier uppercase; company contact line and free text unchanged.
4. CRM contacts/leads, allies, suppliers, users list, and the public testimonials page (author names).
5. Company legal name in document headers (`agencias`) is now uppercase — **decision for you** (below).

## Roll back (only if you decide to)
Run the rollback file in a quiet moment. It restores **only** the cells this migration changed, **only** if the current value is still exactly what 381 wrote; a cell edited afterwards is left alone and marked `rechazado_editado_despues`. Unrelated fields are never touched; non-name data is checked the same way as in the migration. The backup is not deleted, so you can re-apply later.

**New (R380-1): protections acquired after 381.** Before restoring each cell the rollback re-checks, on the current state, the same protections 381 uses. If the row is now tied to a **signed cuenta de cobro**, an **accepted #63 offer** or an **issued invoice**, the cell is **not restored**: it stays uppercase (the name that signature/offer/invoice already uses) and is marked `rechazado_protegido`. Nothing is silently skipped:
* the first result table has a column `bloqueadas_por_proteccion` per table;
* the last result table lists every blocked group: table, column, reason (`cuenta_cobro_firmada`, `oferta_63_aceptada`, `factura_emitida`), count and example keys (no names). Blocked cells stay in the backup; re-running the rollback later retries them.
It also compares, before and after, a fingerprint of the live names of every protected row and **aborts the whole rollback** (`ROLLBACK_381_PROTEGIDAS`) if any changed.

**Concurrency.** The rollback takes a `SHARE` lock on the inventory tables and on the frozen tables (signed accounts, #63 offers…) before evaluating anything. A signature, acceptance or invoice that is in flight finishes first (the rollback waits up to 15 s, otherwise aborts without changes) and the rollback sees it; a new one waits until the rollback commits (an invoice issued meanwhile is simply issued on the already restored name). A signature that **already read the names before the rollback** and tries to write after it is **rejected by the 380 guard** at the insert — nothing is persisted (no acceptance, no signature image row); the ally just retries and the retry reads the restored names. The same holds during the forward application of 381. You do not have to avoid signing windows for correctness (signers do wait for the lock; a long run can make a signer's request time out — also harmless).

**After a rollback you can run `verify_firmas_vs_nombres_381_*.sql`** (one read-only query): it compares the live names with the names frozen in each accepted account (latest version) and returns `OK` / `DISTINTO (cliente|aliado|titular|compañía)` per account plus a summary. With the 380 guard in place a newly created account cannot be `DISTINTO` because of 381 or its rollback; the script is the independent check that proves it (and flags legitimate later edits). (A `DISTINTO` row can also come from a legitimate edit after signing, or from cells included with `p381.incluir_firmadas`: compare with the state before.)

Cells converted on purpose with `p381.incluir_firmadas = 'SI'` are protected in the rollback too (their rollback is manual, after review).

## Retire the backup
The backup holds the original (personal) names. When you approve TEST/production and no longer need rollback, run the purge file with `p381.confirmo_purga = 'SI'` (and `p381.acepto_perder_rollback = 'SI'` if there are live backup cells). After that, rollback is no longer possible.

## How long / what it costs (measured on disposable local PostgreSQL 15)
| Volume (synthetic) | Result |
|---|---|
| Realistic small set (96 cells) | ~0.3 s |
| 270 000 rows (30k contracts, 90k passengers, 60k payments, 90k CRM contacts, 60k payables) = 630 096 cells | apply **78 s**; second apply (no-op) 6 s; postcheck 7 s; preflight 0.8 s; rollback **5 min 2 s**; re-apply 86 s |
| Side effects at that volume | WAL ~1.0 GB, **audit table +330 048 rows (~0.5 GB)**, backup table 109 MB for 630 096 cells |

Use the preflight section C counts (cells to change, audit rows) to scale these numbers for TEST/production. Writes to the inventory tables wait while it runs (the `SHARE` window = the apply time above); reads continue. The audit growth is real: one audit row per changed row, with before/after JSON. If the preflight reports a very large number of audit rows, tell me before applying.

## Decisions for you
1. **Rows tied to signed/frozen records are NOT converted by default** (listed in `p381_priv.omitido`): contracts/allies/agencies of an accepted *cuenta de cobro* (its signed hash includes those names; changing them would force re-acceptance), supplier of an accepted #63 offer, client of an issued invoice. Option to include them: add the line `set local p381.incluir_firmadas = 'SI';` right after `begin;` in the migration file before running it (re-acceptance required for those accounts).
2. **Company legal name** (`agencias.razon_social`, `nombre_comercial`, `representante_legal`) becomes uppercase in every document header. Say so if you want the brand kept as typed (then I remove those three cells from the inventory).
3. **`cotizaciones.asesor`** and agency/freelance names *inside* quotation payloads are not converted: any change there bumps `economico_rev` and reopens open quotations. Tell me if you want it anyway (requires a separate decision).
