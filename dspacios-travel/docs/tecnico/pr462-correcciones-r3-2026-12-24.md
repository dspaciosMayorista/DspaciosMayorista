# PR #462 — universal name policy + acceptance: correction batch R3 (2026-12-24)

Scope: owner rule "all personal, business and entity names are saved in uppercase, including B2B allies" (supersedes the agency/freelance/company exclusions of R1/R2),
plus the pending acceptance flows. Nothing was staged, committed, pushed or deployed; no remote SQL, no production credentials, no owner TEST data. Migration 379 was tested locally on a disposable PostgreSQL; it has not been applied to the shared TEST or production databases.
Owner answers on scope: product-catalogue names stay as typed; suppliers and internal staff names are uppercase.
Policy, coverage matrix, historical boundary and the explicit list of uncovered paths: `docs/tecnico/politica-nombres-mayusculas.md`.

## 1. What changed (production code)

* `lib/texto/mayusculas.ts`: policy header + helpers (`aMayusculasNombre`, `aMayusculasONulo`, `personaEnMayusculas`, `nombreSiCambia`, `contactoEnMayusculas`, `entradaCotizacionEnMayusculas`). The old CRM category allow-list was removed.
* CRM (all categories, create/update/CSV, B2B bulk loader), ally catalogue/correction/users/registration/approval/portal profile/client book/agents, suppliers (+CSV), advisors, employees, agency fiscal identity.
* Quotation builders (manual, comparative, dynamic, programme) normalise the whole input (client, advisor, agency, freelancer, service `plataforma`/`proveedor`) **before** the advisor is derived, so row, payload and document snapshot agree.
* Contracts: client/titular/passengers, advisor and signature, agency/freelancer from the catalogue, supplier snapshots (hotel/service rows, payables), header edits, vouchers, commission rows, invoice client, importer, seat advisor and infant names. The NETO contract-header exception was removed (the fiscal client is uppercase too).
* `asistidaB2B.compararIdentidadAliadoConCongelada` now compares case-insensitively (a frozen mixed-case plan still matches the uppercase live name).
* `ContratoDocumento` renders stored values as typed (new raw selector `elegirQuienElabora`); historical documents are never uppercased on render.
* **New migration `20260601000379_nombres_mayusculas_triggers.sql`** (unapplied): 12 `BEFORE INSERT` triggers for rows born in SQL (quotation→contract conversion, commission RPC, passengers, payables). Insert-only, no backfill. Preflight/postcheck/rollback/test scripts under `supabase/scripts/`.
  Finding fixed during acceptance: `aliados_b2b.aliado` is written by the SQL RPC `registrar_comision_b2b_reserva` from the catalogue, so code alone could not cover it — only 379 does (asserted before/after in E3/E7).

## 2. Regression tests

* New: `politicaNombres462Universal.react.ts` (10), `paqueteDinamico462Mayusculas.test.ts` (5, the `construirCotizacionDin` builder), `cotizacionesMayusculas462R2.test.ts` (9, updated), `solicitudHotelMayusculas462.pg.ts` (2); additions in `cotizacionComparativa35Checkout`, `capturaTarifario40`, `bncTresSillasInfanteResponsable`; ~25 expectation files updated to the universal rule (identity previously "preserved" now uppercase).
* **Fails before / passes after (observed):** with `aMayusculasNombre` temporarily reduced to `trim()` the new suites fail 22/22 (unit) and 10/10 (React); restored: 22/22 pass. Log: `ronda4/14_antes_helper_identidad_unit.log`. The helper file was restored byte-for-byte.

## 3. Real local flows (observed) — production build `hSzqCgRbrffNFMswaM_wC`

Synthetic data; PostgreSQL 15 (`p462_pg`), PostgREST, GoTrue, storage, Mailpit, Playwright + Edge with real login. Every row/payload/document below was read back from the database or the rendered page.

| Script | Controls | Covers |
|---|---|---|
| `escenarios_checkout_462` K1–K6 | 48/48 | anonymous cart checkout (real engine price 850,000), internal-assisted agency PVP/NETO + conversion, direct ally, comparative create / option choose / option request |
| `escenarios_din_462` D1–D3 | 22/22 | dynamic quotation save → shared/private documents → conversion (supplier uppercase) |
| `escenarios_programa_462` P1–P3 | 19/19 | programme quotation anonymous / agency / freelance, documents |
| `escenarios_conversion_programa_462` PC1–PC4 | 39/39 | programme quotation → contract conversion (visitor, agency PVP, agency NETO, freelance PVP): quotation row, contract `cliente`/`titular_nombre`/`agencia_nombre`/`freelance_nombre`/advisor, structured passenger names, document ids intact, contract page and shared quotation render |
| `escenarios_catalogos_462` | 13/13 | supplier, agency ally, freelance ally, 5 CRM categories created through the UI; e-mail, phone, NIT, bank, address, voucher-contact free text unchanged |
| `escenarios_462` E1–E7 | 60/60 | manual quotations (internal, freelance, agency, comparative, NETO), shared/private documents, plus E7 migration lifecycle on historical mixed-case data (before 356 / after 356 / after 379; history rows are not rewritten) |

Result: 201/201 real-stack controls. Phones, e-mails, document numbers and the NETO/PVP prices were asserted unchanged in each flow.
Migration 379 lifecycle on real PostgreSQL (`ciclo379_docker.mjs`, 356 then 379): 21/21 (preflight, before/after scenario, postcheck, direct inserts on catalogues/CRM, UPDATE not re-uppercased, rollback, preflight, re-apply).
Evidence (screenshots, PDFs, logs) is outside Git in `C:/Users/Usuario/Documents/DspaciosEvidencia/PR462/ronda4`; a checksum manifest is in `docs/tecnico/evidencia-pr462-r4/manifest.json`.
Two scenario-script fixes made during the run (test errors, not product bugs): CRM rejects a repeated phone as duplicate (each contact now has its own), and the dynamic conversion writes only `contrato_pasajeros.nombre`.

## 4. Baseline comparison

* `npm run test:unit` after the change: 11213 tests, 29 failures — the failing files are identical to clean `origin/main` (11170 tests, 29 failures). 78 failures that appeared right after the policy change were stale expectations and were updated; none remain beyond the baseline.
* Related React suites (97 files, 1019 tests): only the 18 baseline failures (`comisionPortalB2B` 12 + `cotizacionCobro235` 6), identical on main.
* `tsc --noEmit`: clean. Known pre-existing: `hotelASolicitud270.pg.ts` fails 29/29 on the current schema (stale fixture; replaced for this purpose by `solicitudHotelMayusculas462.pg.ts`).

## 5. Source/build correspondence and resources

* `npm run build` passed (56 s), BUILD_ID `hSzqCgRbrffNFMswaM_wC`, built with the local Supabase URL/anon key. After the build no file under `app/ lib/ components/ types/ pruebas/ supabase/migrations/ proxy.ts next.config.ts package.json` is newer than `.next/BUILD_ID` (checked); only scenario scripts and docs changed later. One exception by mtime only: `lib/texto/mayusculas.ts` was temporarily neutered for the fails-before test and restored from a backup — sha256 identical before/after (`ronda4/15_source_correspondence_note.txt`). Fingerprint: `ronda4/15_source_fingerprint.txt`.
* Resources during the run (`ronda4/15_recursos_final.log`): `next start` ≈ 300 MB; `p462_pg` 317 MiB of 1.5 GiB; PostgREST 111 MiB, storage 95 MiB, auth 19 MiB, mail 23 MiB; host 4.1 GB free of 15.2 GB.

## 6. Not executed / limitations

* Not run: the full React suite beyond the related files; any deploy, Vercel build or remote SQL; migration 379 on the shared TEST or production databases (tested locally only).
* Uncovered name-writing paths and the historical boundary: `politica-nombres-mayusculas.md` §2 and §5 (bank/addresses/free text, external bot table, hash-frozen snapshots, existing auth metadata, structured titular names on dynamic conversion). `remitente_nombre` and CMS testimonials were listed here and are closed in R4 (`pr462-correcciones-r4-2026-12-24.md`).
* Requires owner decision before shipping: applying migration 379 (additive, insert-only, with rollback); until it is applied, rows created inside SQL keep the catalogue spelling.

## 7. Reproduce

`supabase/scripts/real_62/pila.sh subir <cfg> p462_pg plantilla462` (with `PILA_SIN_MIGRACIONES=1`) → seed (`real_462/sembrar_*.{mjs,sql}`, `humo_14a_*`) → build with the local Supabase env → `next start -p 3047` → run the six scripts above (`escenarios_462` last, it applies 356 and 379; it needs `REPO=<worktree app dir>`).
