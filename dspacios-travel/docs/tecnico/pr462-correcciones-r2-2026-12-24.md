# PR #462 — Codex audit R2: correction batch (2026-12-24)

Scope: uppercase new personal client names at the authoritative save boundaries of manual quotations, comparative quotations and pending hotel requests (plus the equivalent checkout writes that feed them). Agency, freelance and company fiscal names, historical rows, identifiers, e-mail and phone stay untouched. Nothing was staged, committed, pushed, deployed, or run against a remote database. The diff lives in the worktree `dspacios-travel/.worktrees/462-fix` (base `origin/main` 13b66e1c9, PR #461 included) on top of the R1 correction (see `pr462-correcciones-r1-2026-12-23.md`).

## 1. What changed (production code)

One tolerant helper, reused everywhere: `personaEnMayusculas(p)` in `lib/texto/mayusculas.ts` (it applies the existing `aMayusculasNombre` to `nombres`/`apellidos` only, leaves every other field and non-string values untouched).

| Boundary | File | Change |
|---|---|---|
| Manual quotation (row, payload, document snapshot) | `lib/cotizacion/liquidacionManual.ts` `construirCotizacionManual` | titular normalised once; row, `payload.cliente` and `detalle.venta.cliente` read the same value |
| Comparative quotation, manual (mother + every daughter template) | `lib/cotizacion/comparativa.ts` `construirComparativaManual` | `input` rebound with the normalised titular before any derived value is built |
| Dynamic package quotation | `lib/paqueteDinamico/cotizacion.ts` `construirCotizacionDin` | same |
| Titular editor of an open quotation | `lib/personas/cotizacion.ts` `titularParaFachada` | `nombres`/`apellidos` uppercased in `p_titular`; empty stays `null` |
| Cart quotation (single checkout) | `app/tarifario/checkout/actions.ts` `crearCotizacionCarrito`, `crearSolicitudReserva` | `input.cliente` normalised at the write boundary; the advisor message uses the same value. Row was already uppercase via `titularDeCliente` (R1) but `payload.cliente` was not |
| Comparative from the cart | same file, `prepararComparativa` | `cli` normalised, so mother payload and every option template agree |
| Choose an option (visitor) | same file, `elegirOpcionComparativa` | `p_datos_cliente` (copied by the database to the daughter) and the re-liquidation client are uppercase |
| Option request (prospect contact) | same file, `solicitarOpcionComparativa` | `p_nombre` uppercase; phone, e-mail, note untouched |
| Pending hotel request | `app/tarifario/solicitudHotelActions.ts` `crearSolicitudHotel` | `input.cliente` normalised right after validation: row, `payload.cliente`, request text, CRM auxiliary contact. Idempotency key does not use the name, so retries still collapse |
| Tarifario quotation (reservar) | `app/(dashboard)/dashboard/reservar/actions.ts` `crearCotizacion` | row and detail were already uppercase; `payload.cliente` and `payload.pasajeros` (and therefore the document passenger snapshot) were mixed case — now uppercase |

Not touched on purpose: `aliados`, `asesor`, `agenciaNombre`, `freelanceNombre`, NETO fiscal identities (`camposClienteVenta`), historical quotations, documents, e-mail, phone, free-text notes. No migration was added (356 from the PR stays the only SQL; the next free number is not consumed).

## 2. Regression tests (behavioural, real actions)

All of them fail on the R1 state and pass now (proof: `08_antes_unit.log`, `08_antes_hotel_pg.log`; sources restored by sha256).

| Test | Boundary | Result before | After |
|---|---|---|---|
| `pruebas/cotizacionesMayusculas462R2.test.ts` (9) | `crearCotizacionManual` (interno/agencia/freelance), `crearComparativaManual` (same three, mother + daughters), `actualizarTitularCotizacionManual` | 9 fail | 9 pass |
| `pruebas/cotizacionComparativa35Checkout.test.ts` (+3) | `crearComparativaCarrito`, `elegirOpcionComparativa`, `solicitarOpcionComparativa` | 3 fail | pass |
| `pruebas/capturaTarifario40.test.ts` (+1) | `crearSolicitudReserva` row, payload, snapshot, advisor message | 1 fail | pass |
| `pruebas/bncTresSillasInfanteResponsable.test.ts` (+1) | `crearCotizacion` titular and passengers in row, payload, document snapshot | 1 fail | pass |
| `pruebas/solicitudHotelMayusculas462.pg.ts` (2, real PostgreSQL + PostgREST) | `crearSolicitudHotel` anonymous: row, payload, text, CRM contact; idempotent retry | 1 fail (retry control passes) | 2 pass |

Cases covered include accents, Ñ, apostrophes and hyphens (`ana-maría` / `muñoz d'ávila` → `ANA-MARÍA MUÑOZ D'ÁVILA`), an empty surname staying `null`, and unchanged document, phone, e-mail and aliado names. Five existing expectations in three suites that asserted the old mixed-case titular were updated (`cotizacionEdicion39Acciones` ×2, `vectoresPersonasCotizacion42`, `programaReservaPrecio57` ×2).

## 3. Real local application flows (observed)

Stack, all local and disposable: `public.ecr.aws/supabase/postgres:15.8.1.085` (chain 1→378 without 356), GoTrue v2.197, PostgREST v16.4, storage-api, Mailpit, a gateway, and the final production build served with `next start` (build id `V7oObwXKNVIgAN5qmvL0t`). Synthetic users and allies only (`supabase/scripts/real_462/`). Login is a real GoTrue session. No production credentials, no remote database.

`escenarios_462.mjs` — 57/57 checks (log `05_escenarios_app_real.log`, screenshots/PDF/text in `escenarios/`):
- E1 direct client: quotation row, payload, document snapshot uppercase; e-mail kept; private document `/cotizacion/<id>` and shared `/cot/<token>` (no session) show the uppercase titular; conversion after a previous payment → `ventas.cliente`, `contrato_pasajeros.nombre`, contract page uppercase.
- E2 freelance and E3 agency: titular uppercase, `asesor`/`freelanceNombre`/`agenciaNombre` byte-identical, documents uppercase; E3 conversion keeps the agency identity in `aliados_b2b`.
- E4 manual comparative: mother and every daughter template uppercase; documents uppercase.
- E5 titular edit (UI): edited lowercase value stored uppercase in row and payload.
- E6 agency in NETO modality: quotation, documents and conversion; the agency name stays in `ventas.agencia_nombre`/`aliados_b2b`.
- E7 historical (mixed-case) quotations: converted before migration 356 → mixed case (previous behaviour); apply 356 to the local database; converted after → uppercase in `ventas.cliente` and `contrato_pasajeros`; the quotation row stays mixed; the contract converted before 356 is not rewritten.

`escenarios_programa_462.mjs` — 19/19 (log `06_escenarios_programa_real.log`): Programme quotation as anonymous visitor (public route), agency and freelance (portal route, real session): row, payload (`payload.b2bAsistido.aliado_id` links to the catalogue ally), snapshot and shared document uppercase; ally names not normalised.

`solicitudHotelMayusculas462.pg.ts` — 2/2 against real PostgreSQL + PostgREST (`07_solicitudHotel_pg_despues.log`).

### Migration 356 lifecycle on real PostgreSQL

`supabase/scripts/pglite_cadena/ciclo356_docker.mjs` (log `03_ciclo356_postgres_real.log`): 22/22. Preflight → conversion before (mixed) → guard abort with an altered 288 body → apply → postcheck (4 CORRECTA + 1 INFO) → grants unchanged → conversion after (uppercase in client, passenger, payment rows; quotation untouched; agency/freelance/advisor preserved; replay idempotent) → rollback to the exact 288 md5 → preflight applicable again → re-apply. The same script passes in PGlite (R1, 22/22). The app flows E7 above also exercised 356 through the production build.

## 4. Baseline comparison

| Run | Tests | Fail | Notes |
|---|---|---|---|
| `npm run test:unit` on clean `origin/main` worktree (`12_baseline_main_unit_completo.log`) | 11170 | 29 | 20 files |
| `npm run test:unit` final state (`09_unit_completo_final.log`) | 11208 | 29 | identical failing file/count list; includes the two `capturaTarifario40` failures, which also fail on main |
| Related React suites final state (75 files, `10_react_relacionados_despues.log`) | 841 | 18 | `comisionPortalB2B` (12) and `cotizacionCobro235` (6) only; same 18 on clean main (`11_baseline_main_react_comision_cobro.log`) |

`tsc --noEmit` clean, ESLint clean on touched files, `next build` exit 0 in 61 s (`13_build_final.log`). Earlier in this round a full unit run showed 34 failures: the 5 extra were the stale expectations listed in section 2, fixed before the final run (`09a_…` kept for transparency).

## 5. Source/build correspondence and resources

- 49 changed/new files, fingerprint sha256 `118281d6e1765d19a4f37d888b6b56ddc9270f5667fca4ba8a055c255b5ecebe` (`15_source_fingerprint.txt`, per-file list `15_source_files_sha256.tsv`). 18 production inputs checked, none newer than the build.
- Final diff without staging: `16_final_diff_vs_origin_main.patch`. `git diff --cached` is empty.
- Resources (`14_recursos.txt`): host 15.2 GB RAM, about 4.3 GB free during the work; Postgres container 345 MB of 1.5 GB limit, GoTrue 19 MB, PostgREST 118 MB, storage 94 MB, Mailpit 24 MB; build 61 s with a 6 GB heap; full unit run about 50 s. The template schema (migrations 1–355 plus 357–378) took roughly 8–10 minutes once.
- Evidence (screenshots, PDFs, logs) is outside Git: `C:/Users/Usuario/Documents/DspaciosEvidencia/PR462/ronda3/`; checksum manifest `manifest.json` there and a lightweight copy at `docs/tecnico/evidencia-pr462-r3/manifest.json`. R1 evidence (`ronda2/`) is untouched.

## 6. Not executed / limitations

- Real-stack public cart checkout (`crearSolicitudReserva`, `crearComparativaCarrito`, choosing an option, requesting an option) was not driven end to end: no published tarifario fixture was built. Those paths are covered by behavioural tests with mocked pricing engines and by the same normalisation helper; their real-database behaviour was not observed.
- Dynamic package quotations (`crearCotizacionDin`) and the logged-in portal manual flow were not driven in the real stack; `construirCotizacionDin` is changed identically to the manual builder but has no behavioural test of its own (a first attempt was vacuous and removed).
- Programme quotation was observed in the real stack (create, document); Programme conversion in the real stack was not re-run in R2 (R1 covered it with the in-memory harness).
- The "fails before" proof is at unit/PostgreSQL level. The production build was not rebuilt on the R1 sources.
- The legacy `pruebas/hotelASolicitud270.pg.ts` fails on the current schema (its fixture lacks the hotel room-type catalogue); it was not compared against main and is not attributed to this change. `solicitudHotelMayusculas462.pg.ts` replaces it for this purpose.
- The full `test:react:all` was not run; only the related suites above.
- Local-only synthetic data (never committed): a synthetic RNT and commission percentages in the local database, needed so documents render and Programme B2B quotes calculate.
- Owner confirmation points (unchanged from R1): CRM lead names are uppercased by the PR; quotations created before this change keep their typed case and are normalised only when converted (356).
- Applying 356 to Production remains the owner's step (preflight → 356 → postcheck).

## 7. Reproduce

```
sh supabase/scripts/preparar_esquema_local.sh <pg container> 355 && # then apply migrations 357..378 in order, then create a template
node supabase/scripts/pglite_cadena/ciclo356_docker.mjs . <pg container> <template>
bash supabase/scripts/real_62/pila.sh subir <cfg> <pg container> <template>   # PILA_SIN_MIGRACIONES=1
node supabase/scripts/real_462/sembrar_usuarios.mjs <cfg> <pg container> v1_real
docker exec -i … psql -d v1_real < supabase/scripts/real_462/sembrar_programa.sql
node supabase/scripts/real_462/escenarios_462.mjs <cfg> <pg container> v1_real <evidence dir outside Git>
node supabase/scripts/real_462/escenarios_programa_462.mjs <cfg> <pg container> v1_real <evidence dir>
sh supabase/scripts/test_pg_local.sh <pg container> <template> PG462 pruebas/solicitudHotelMayusculas462.pg.ts
```
