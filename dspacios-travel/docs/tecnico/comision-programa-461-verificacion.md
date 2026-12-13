# PR #461 — Programs B2B commission: hotfix and verification (migrations 355 [unchanged] / 360 / 361 / **362** + bootstrap)

Status: implemented on branch `claude/461-comision-evidencia` (worktree `dspacios-travel/.worktrees/461-fix`), based on the PR head
`f00f2f57564b7cf37111f7059ce5424c627f0a79`. **Nothing is staged, committed, pushed or deployed. No remote SQL was run. No production or
shared-TEST data was read or copied.** Spanish owner walkthrough (Netlify / shared TEST): [`guia-dueno-461-comision-programas.md`](./guia-dueno-461-comision-programas.md).
Raw run outputs: `evidencia-461/`.

Round history: round 1 fixed the silent $0 commission and the actor/tenant hole (migration 361). Round 2 fixed the rendered percentage/date, made the real-flow evidence (GoTrue login, submitted form) and replaced the destructive seed. **Round 3** restores migration 355 unchanged and gives an additive bootstrap/upgrade path for the notice types (§3), and removes name-based ownership inference from the cleanup (§4).

## 1. Findings fixed in round 1 (unchanged, re-verified)

| # | Finding | Fix |
|---|---|---|
| 1 | `reservarProgramaInterno` turned `baseComisionableProveedor(liq) === null` into `0`: a supplier % > 0 with no provider-base evidence was approved as a silent $0 commission. | `calcularComisionProgramaVigente` takes `base: number \| null`; `null` + % > 0 + participation > 0 ⇒ blocked (`sin_base`, `AVISO_BASE_COMISIONABLE_FALTANTE`). Explicit 0 %, participation 0 and the matrix "% unset" exception keep their behaviour. The RPC receives `null` and rejects it. The base is never inferred from the marked-up PVP. |
| 2a | `programa_crear_venta_b2b_atomica` read the actor's tenant and never compared it with `p_tenant`. | 361: non-superadmin actors must have `usuarios.tenant = p_tenant` (42501). |
| 2b | `registrar_comision_b2b_programa` used the session helper `puede_ver_tenant_cotizacion`, which returns NULL under `service_role`; `if not NULL then raise` never raises. | 361 validates the explicit `p_actor` (role, tenant, own ally). |

## 2. Round 2, item 1 — rendered percentage, provenance and date (smallest change)

| Symptom in the compiled P1 capture | Root cause | Fix |
|---|---|---|
| «Comisión 1200 %» under the ally picker | The line printed the **ally's own %** (`aliados.pct_comision`, stored as a fraction: 0.12). My synthetic seed had stored `12`, so ×100 gave 1200. But the line is also conceptually wrong for Programs: the ally's own % is **not used** (commission = supplier % × participation). | `ProgramaReservaForm.tsx`: the line no longer shows an ally %; it says «En Programas la comisión sale del porcentaje del proveedor y la participación B2B del programa, no del porcentaje del aliado.» Seed corrected to 0.12 / 0.11. The package checkout (`app/tarifario/checkout/page.tsx`) is **untouched**. |
| «Porcentaje propio del aliado 5 %» in the terms panel | The shared panel labels every `pct` with the package origin; for Programs the 5 % is 10 % supplier × 50 % participation. | `TerminosB2BAsistido` got an optional `etiquetaPct`; only the Programs form passes it: «Comisión efectiva del programa (10 % del proveedor × 50 % de participación B2B)» = 5 %. Package/quote usages keep their labels. |
| 14 mar for a 15 Mar departure | `formatFecha("2027-03-15")` parsed a date-only string as UTC; in Colombia (UTC-5) it printed the previous day. Single caller (the Programs reserve page). | `lib/utils.ts`: a bare `YYYY-MM-DD` is anchored at local noon (same trick as `formatFechaLarga`). |
| Stale comment | Header of `comisionB2BPrograma.ts` described the old `baseComisionableB2B(precioVenta…)` base. | Updated: provider base, never PVP; `null` blocks. |

Evidence: `09_fecha_zona_bogota.txt` (TZ=America/Bogota in a Linux container, since Node on Windows ignores `TZ`: original `14 de mar de 2027`, new `15 de mar de 2027`);
`programaEtiquetas461.test.ts`; compiled screens at three widths in `04_…` (labels, date, no «1200 %», no horizontal overflow).

## 3. Round 3, item 1 — `avisos_tipo_check`: migration 355 restored UNCHANGED, additive bootstrap/upgrade path

**Rule honoured.** `20260601000355_programa_comision_b2b.sql` is byte-for-byte the PR's file again (git blob `63c2dbff…0d5c`, checked by `test_461_avisos_ruta.sh` group G); `360` is untouched too. The round-2 edit of 355 was reverted.

**Problem (unchanged).** 323, 340 and the **original** 355 each replace `avisos_tipo_check` with a **fixed list**. On a database that already has the consolidated notice types (340 `cotizacion_publica`, 343 `compra_por_vencer`):
* with notice rows of those types the original 355 **fails** at `ADD CONSTRAINT` — and a repair applied *after* a failing 355 does not help, because 355 never completes (its columns, functions and ACL are never created);
* with no such rows it succeeds but silently drops the two types; 340 applied after 355 drops `programa_comision_sin_configurar`.
No statement can protect a database from a fixed-list `ADD CONSTRAINT` without being edited or being skipped, so the path for "355 has not run" is to **use an equivalent, generated script instead of the 355 file**, and to keep the 362 repair for "355 already ran".

**Artifacts (all additive; nothing in `supabase/migrations/` was edited).**
| File | Role |
|---|---|
| `supabase/scripts/bootstrap_355_conserva_avisos.sql` | Used **instead of** 355 when the preflight says so. Generated from the original 355 by `generar_bootstrap_355.mjs` with exactly two substitutions: (1) the fixed-list block becomes a rebuild from the *live* definition (343 pattern: keeps every admitted type, adds `programa_comision_sin_configurar`, aborts untouched if the check is unreadable); (2) a guard after the first `begin;` — it refuses to run where 355 already ran. One transaction, no notice is read, updated or deleted. |
| `supabase/scripts/generar_bootstrap_355.mjs` | `node …/generar_bootstrap_355.mjs` writes the script; `--verificar` fails if the committed bootstrap is not the exact derivation of the current 355 (run by the test). |
| `preflight_355` (rows 5–8 + verdict) | Reads the live constraint. Verdicts: `LISTA PARA APLICAR: usar la 355 ORIGINAL` · `LISTA PARA APLICAR: USAR bootstrap_355_conserva_avisos.sql (la 355 original NO es compatible…)` · `YA APLICADA…` · `NO APLICAR`. Row 7 lists the admitted types the original would drop or choke on. |
| `20260601000362_avisos_tipo_check_union.sql`, `preflight_362`, `postcheck_362` | Unchanged from round 2 (idempotent union repair) — the upgrade path for databases where the original 355 **already ran**, or where 340/343 ran after it. |
| `postcheck_355` row 12 | Types of applied functions and of existing rows are still admitted. |

**Migration number.** `362` stays reserved (no migration ≥ 353 other than 355/360/361/362 exists in any of the 217 refs or worktrees; 340–349 only in the consolidated branch, 350–352 only in main).

**Verified on real PostgreSQL — `test_461_avisos_ruta.sh`, 37/37 (`07_avisos_ruta_migracion.txt`).** Baseline = main ≤ 352; consolidated = baseline + 340, 341, 342, 343, 344, 346, 348, 349 (345/347 need 333/339, unrelated to notices).
| Case | Result |
|---|---|
| G | 355 blob hash = PR's; bootstrap = exact derivation of 355 |
| A baseline, original 355 → 360 → 361 → 362 | preflight says "usar la 355 ORIGINAL"; types = 3 base + program; rows kept; 362 is a no-op; the bootstrap **refuses** where 355 already ran |
| A2 baseline, bootstrap | public schema fingerprint (functions + ACL, columns, constraints, indexes, minus `avisos_tipo_check`) **identical** to case A |
| B consolidated **with rows** of `cotizacion_publica` and `compra_por_vencer`, 355 never ran | preflight says **USAR bootstrap** and row 7 lists both types; the original 355 **fails**, leaving everything unchanged (4 rows md5-identical); bootstrap → 360 → 361 applies; all 5 types + program admitted; the 4 notice rows **byte-identical**; 343's second check intact; `postcheck_355` correct; `preflight_362` "NO NECESARIA" |
| C after a failed original 355 | the bootstrap applies anyway (not a "repair after") and preserves types and rows |
| D consolidated without rows | original 355 drops two types; `preflight_362` detects it; 362 restores them. Bootstrap on the same schema gives the **identical** schema fingerprint as the original |
| E original 355, then 340 | 340 drops the program type; `preflight_362` detects it; 362 restores the union |

### Exact owner execution order (per database; each read-only query decides the next step)
Not "everything through 361". Run each preflight first and act on its last row (`VEREDICTO GLOBAL`):
1. `preflight_355_programa_comision_b2b.sql`
   * `LISTA PARA APLICAR: usar la 355 ORIGINAL` → apply `migrations/20260601000355_programa_comision_b2b.sql`.
   * `LISTA PARA APLICAR: USAR bootstrap_355_conserva_avisos.sql` → apply `scripts/bootstrap_355_conserva_avisos.sql` **instead** (do not run the 355 file).
   * `YA APLICADA` → skip to step 2 (step 4 repairs the notices if needed). `NO APLICAR` → stop and report.
   Then `postcheck_355` → `CORRECTA`.
2. `preflight_360` → `20260601000360_programa_matriz_pvp_proveedor.sql` (if not applied) → `postcheck_360_*`.
3. `preflight_361` → `20260601000361_programa_comision_b2b_actor_base.sql` → `postcheck_361` = `CORRECTA`.
4. `preflight_362`: `APLICAR LA 362` → apply it → `postcheck_362` = `362 CORRECTA`; `NO NECESARIA` → skip. (After a bootstrap it is always "NO NECESARIA"; it matters when the original 355 ran earlier or 340/343 run later — repeat this step after any later 340/343.)
5. Seed (`seed_461…`, `verificar_seed_461` = `SEMILLA ÍNTEGRA`), then the Netlify deploy **last**.
Migrations 340–352 are never re-run or edited.

## 4. Round 3, item 2 (and round 2, item 3) — safe owner preparation and ownership-proven cleanup

`seed_461_comision_programa.sql` deletes nothing. It (a) verifies prerequisites, (b) checks **exact** collisions (ids 46101–46109 one by one, names `[461]…`, emails `@t461.test`, contracts `DTM-946101/946102`) and, if any exist, aborts listing them with nothing written, (c) inserts the synthetic data, (d) records exactly the root rows it created in `public.seed_461_registro`. A second run stops with «YA INICIALIZADA». Accounts are created only if absent (never updated); `seed461.crear_cuentas = off` skips them. Programs are **unpublished**. Reference contracts are `DTM-946101/946102`.

**Cleanup ownership (round 3).** `limpiar_seed_461.sql` no longer infers ownership from `ventas.plan_nombre` (an identical program name proves nothing) nor from the `[461]` client prefix. It deletes only:
* rows whose **primary key is registered** in `seed_461_registro` (the programs, the two reference contracts, the allies and supplier it created) and the children of the registered programs;
* **reservations with exact persisted relational provenance**: contracts whose `aliados_b2b.programa_id` (or `contrato_programa_estancia.programa_id`) is a registered program id — plus everything hanging from those contract numbers;
* registered Auth accounts only with `borrar_cuentas = 'on'`.
Anything else that merely *looks* seeded (same program name in `plan_nombre`, a `[461]` client, e.g. an internal B2C reservation with no commission row) is reported as **AMBIGUOUS** and left untouched with all of its dependent financial data. A registered ally/supplier that something foreign still references is **kept** (listed), never nulled or reassigned. It runs as a **simulation by default** (`NOTICE` lists owned / ambiguous / kept); it executes only with `seed461.ejecutar = on`; no registry ⇒ it refuses. A leftover ambiguous contract with a `[461]` client also makes a later re-seed stop with a collision (it never overwrites it).

**Verified (`test_461_semilla.sh`, 39/39, `08_semilla_no_destructiva.txt`)** on a database that already held a foreign review account, ally, program and contract:
* init changes none of them (hash equal); second run, name collision and pre-existing `@t461.test` account stop without writes; `crear_cuentas = off` works;
* **negative control**: an unrelated contract `DTM-9101` with the **same `plan_nombre`** as a seeded program and a `[461]` client, carrying its own financial data (package commission row, supplier payable, payment/abono, expected obligation, notice), plus an internal reservation `DTM-9102` with the same name: simulation lists them as AMBIGUOUS; after the destructive run the `ventas`, `aliados_b2b`, `cuentas_por_pagar`, `abonos`, `contrato_obligaciones_previstas` and `avisos` rows of both are **byte-identical** (md5 of `to_jsonb` of every row, before = after, also after a second run with `borrar_cuentas = on`);
* a reservation with provenance (`DTM-9100`: commission row → program 46101) is removed with its commission and payable; the registered ally that a foreign contract still used (`DTM-9200`, S6) is **kept** and that contract is byte-identical; foreign data (account, ally 9001, program, contract) identical before/after.
Shared TEST's 84 programs / 166 suppliers (83 imported programs, six unpublished) are never read or changed: the scripts only touch their own exact keys.

## 5. Round 2, item 4 — real-flow evidence (`04_flujo_real_gotrue_formulario_compilado.txt`, 80/80)
Local disposable stack (`real_461.sh`): PostgreSQL + **real GoTrue v2.197** + PostgREST + the compiled app (`next start`) + Edge/CDP. No fake session or GoTrue.
* **Real password login** for the 3 synthetic accounts (HTTP 200, JWT `sub` = account id, signed by GoTrue; wrong password 400) and through the `/login` form (wrong password stays on `/login`; right one reaches `/dashboard`; gateway log shows `POST /auth/v1/token` = 200). The seed creates users with bcrypt + identity and they work with real GoTrue.
* **Form submitted from the compiled app** (client + 2 passengers + ally + PVP/NETO, click «Generar reserva»), then the database read back: P1 agency PVP ($2.276.000, commission $90.000 on provider base $1.800.000, pending, supplier obligation $1.820.000 PREVISTA), P1 freelance NETO ($2.186.000, commission paid/discounted), P2 USD agency NETO (USD 1.093, commission USD 45, obligation USD 910), P3 explicit 0 % ($2.500.000, commission $0, no notice), and **P5 missing base**: the screen blocks, submit shows the rejection and stays, no contract, **sequence untouched**, no commission row. Pre-existing `DTM-946101/946102` hash unchanged.
* **Widths**: desktop 1440, intermediate 820, real mobile 390 (`mobile: true`, DPR 2): date «15 de mar de 2027», corrected labels, 5 % effective commission, **no horizontal overflow** on the form and on the persisted contract page (which shows «Viaje 15 de marzo de 2027» and «Obligaciones previstas $1.820.000»). 15 screenshots in `capturas/`.
* **Resources**: whole run 666 browser requests / 1.479 KiB / 0 failed; ~65 requests and 13 s per submit case (dominated by fixed driver waits); gateway 1.000 Auth+REST calls, dominated by pre-existing per-page patterns (`GET usuarios` ×236, `GET /auth/v1/user` ×198 over ~25 page loads; not changed here).
* Not covered: hosted Supabase Auth (SQL-created users were verified only on local GoTrue; the guide gives the Dashboard fallback); package/tarifario commission path through its own actions (separate RPC, untouched, fingerprinted).

## 6. Re-verification after round 3 (affected checks only, all on a template built with the ORIGINAL, unchanged 355)
`test_461_comision_programa_rpc.sh`: baseline 355 alone still 11/51 failures (the findings), with 361 **51/51**, concurrency 4a/4b/4c, `postcheck_361` correct (`01_…`). `recorrido_461.sh` real actions: **85/85** (`02_…`). Real flow with GoTrue + compiled app + submitted forms: **80/80** (`04_…`, 15 screenshots). `test_461_avisos_ruta.sh` **37/37**, `test_461_semilla.sh` **39/39**. Negative control on the original code f00f2f5 (2 failures: P5 and P7 created at $0) was produced in round 1 with the previous seed numbering (`03_…`); the code under test is unchanged. Unit tests: 9 affected files, 170/170 (`06_…`). Full unit suite not repeated (round 1: 10.897 tests, 29 failures identical by name to the original checkout).

## 7. Source ↔ build correspondence (`05_fuente_y_build.txt`)
`supabase/scripts/huella_fuente_461.mjs`: SHA-256 `a02840d6…3e06` over 1.053 build-input files, identical at build time and after all round-3 changes (scripts, SQL, docs, evidence only: **no build input changed, so no rebuild**); `BUILD_ID` `MjgeF6IhwvbRvJKye5ZjE`; the compiled server bundle contains the new label and the missing-base message. Build ran with heap 3.5 GB (2 GB runs out of memory in the TypeScript phase) with Docker/WSL untouched. Base `f00f2f5`, changes uncommitted.

## 8. Case matrix (unchanged results; one double room, 2 pax, 15-Mar-2027, markup 20 %)
| Case | Commission | Supplier cost | Customer pays |
|---|---|---|---|
| P1 COP salida 10 %, agency/freelance PVP | 90.000 (base 1.800.000, **not** PVP) | 1.820.000 | 2.276.000 |
| P1 agency/freelance NETO | 90.000 (paid/discounted) | 1.820.000 | 2.186.000 |
| P2 USD salida 10 %, PVP / NETO | USD 45 | USD 910 | USD 1.138 / 1.093 |
| P3 explicit 0 % | 0, no internal notice | 2.000.000 | 2.500.000 |
| P8 COP supplier-PVP matrix, PVP / NETO | 100.000 | 1.800.000 | 2.000.000 / 1.900.000 |
| P9 USD supplier-PVP matrix, NETO | USD 50 | USD 900 | USD 950 |
| P6 historical net matrix, % unset | 0 + internal notice | 1.600.000 | 2.000.000 |
| P4 unset / P5 10 % w/o supplier tariff / P7 net matrix 10 % | **rejected before numbering** | – | – |

## 9. Observations not fixed
* At 390 px the terms row «Comisión efectiva… 5 %» wraps the `%` onto its own line (shared panel; cosmetic, left to keep package screens unchanged).
* The persisted contract page's «Condiciones de pago» table is cut at 390 px (pre-existing table, scrolls horizontally).
* `eslint`: one pre-existing `react-hooks/set-state-in-effect` error in `ProgramaReservaForm.tsx` (terms-preview effect), not in this diff.
* `portal/b2b` hides the commission when the base is null without saying why (unchanged).
* `nextval` is not transactional: a failure after numbering leaves a numbering gap, never a phantom sale; mismatch/denied/missing-base attempts never reach `nextval`.
* Docker memory: the build needs a ~3.5 GB heap; the machine had ~1.8 GB free, so the run relied on virtual memory.
