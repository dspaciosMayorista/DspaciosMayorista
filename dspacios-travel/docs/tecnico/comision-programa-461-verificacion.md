# PR #461 — Programs B2B commission: hotfix and verification (migrations 355 [unchanged] / 360 / 361 / **362** + bootstrap)

> **CURRENT STATE: see [`pr461-resumen-liberacion.md`](./pr461-resumen-liberacion.md) (authoritative release summary).** This file is the by-round history of rounds 1–9; scope statements below (for example «the cart/checkout and manual quotes do not process Programs» or «the allies do not reserve programs themselves») describe THAT round. Since rounds 12–15, Programs have their own quotation flow (anonymous, ally, internal) with optional services and conversion to a contract; the ally still does not create the contract by themselves.

Status: implemented on branch `claude/461-comision-evidencia` (worktree `dspacios-travel/.worktrees/461-fix`), based on the PR head
`f00f2f57564b7cf37111f7059ce5424c627f0a79`. **Nothing is staged, committed, pushed or deployed. No remote SQL was run. No production or
shared-TEST data was read or copied.** Spanish owner walkthrough (Netlify / shared TEST): [`guia-dueno-461-comision-programas.md`](./guia-dueno-461-comision-programas.md).
Raw run outputs: `evidencia-461/` (round 4: files 05b, 10–13 and `capturas_nino/`; round 5: 05c–05d, 14–23, `capturas_bloqueo/`).

**Round 6 (§12, owner-expanded scope): «Supplier selling price» in ALL THREE Program pricing structures (category, departure, hotel + validity incl. additional nights) + the customer-document correction — migrations 364/365, one final build `9gDX7K0yC_Syz8ZsrNqQT`, 657 real-browser checks, 0 failures.**

**Round 4 (a NEW owner-confirmed defect, §10): the child was omitted from the commissionable base on the «Precio de venta del proveedor» matrix.**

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

## 10. Round 4 — NEW owner-confirmed defect in the Preview: the child was left out of the commissionable base (separate from the closed 355 / bootstrap / cleanup findings)

**This is a new defect, not a repeat.** The migration/bootstrap and cleanup findings of round 3 (§3–§4) stay closed and untouched (migration 355 blob `63c2dbff…`, bootstrap `--verificar` OK, no migration added). The earlier rounds never exercised a *child* line on the «Precio de venta del proveedor» matrix, so they did not catch it.

**Owner case** (matrix «Precio de venta del proveedor», base = tariff − 20 %, supplier commission 10 %, B2B participation 50 %, 2 adults at 1.000.000 + 1 child at 500.000):

| | Before (Preview) | Correct / now |
|---|---|---|
| PVP | 2.500.000 | 2.500.000 |
| Non-commissionable amount shown | 0 | **500.000** (200.000 × 2 + 100.000 of the child) |
| Commissionable base | 1.600.000 | **2.000.000** (2 × 800.000 + child 400.000) |
| Supplier commission (PVP − obligation) | not shown on screen; computed from per-person nets, which already included the child — not changed by this fix | **200.000** |
| Supplier obligation (CxP / expected obligation) | same: not shown; not changed by this fix | **2.300.000** (verified persisted) |
| B2B commission | 80.000 | **100.000** |
| NETO payable by the ally | 2.420.000 | **2.400.000** |
| PVP mode | commission pending 80.000 | customer pays 2.500.000, same 100.000 pending |

**Root cause (calculation).** `baseComisionableProveedor` (`lib/programas/precioReserva57.ts`) summed only the room lines; its comment said the child «nunca aporta». The child's own saved tariff and the same rule produced a base (`UnidadPrecio.baseComisionable` for acomodación `nino`) that `liquidarSeleccion` computed and then dropped. That one aggregate feeds the preview, the real action (`reservarProgramaInterno`) and the portal helper, so the wrong base reached the commission, the NETO total and `aliados_b2b.base_comision`. The database function takes `p_base` and recomputes the commission from it, so **no SQL change and no migration was needed**.

**Root cause (presentation).** The terms panel showed `impuesto: impuestoVenta ?? 0` — only a verifiable fiscal tax — so with a percentage rule the non-commissionable amount was always 0.

**Fix (smallest change).**
* `liquidarSeleccion` keeps the child's `baseComisionableUnit`; `baseComisionableProveedor` adds `baseComisionableUnit × quantity` **only when the saved tariff has one** (matrix `pvp_proveedor`). In salida mode the child has no provider tariff, so it still contributes nothing (unchanged); a matrix without a child tariff is still rejected («esta categoría no tiene precio de niño»), never inferred.
* New pure `montoNoComisionablePrograma(liq)` = PVP − base (`null` without a verifiable base). The terms panel uses it **only for the «Precio de venta del proveedor» matrix**, where PVP *is* the provider tariff, and labels it «Monto no comisionable (todos los pasajeros)». Other modes keep the old row, because their PVP includes markup and PVP − base would mix markup into a «non-commissionable» figure. `ventas.impuesto` is **not** changed (still only verifiable fiscal tax).

**Regression** `pruebas/ninoBaseComisionable461.test.ts` (13 tests): exact owner case, PVP and NETO, COP and USD (incl. cents: child 333,33), explicit 0 %, rule «ninguno»/«impuesto», two children, missing child tariff, missing base (neto matrix ⇒ blocked, never $0), and the previous salida / neto paths. **Fails on the previous calculation: 8 of 13** (owner case: base 1.600.000 and B2B 80.000 instead of 2.000.000 and 100.000; the 5 previous-path tests pass) — `evidencia-461/10_…antes_de_la_correccion.txt`; after the fix 13/13 — `11_…despues_de_la_correccion.txt`.

**Real browser flow** (`MODO=nino sh supabase/scripts/real_461.sh`, fixture `real_461_nino.sql` is harness-only and is **not** part of the owner seed; real GoTrue login, compiled app, throw-away database, synthetic data) — **94/94**, `12_flujo_real_defecto_nino.txt`:
* Screen at desktop 1440, intermediate 820 and true mobile 390 (CDP `mobile`): PVP, «Monto no comisionable (todos los pasajeros)» 500.000, base 2.000.000, commission −100.000, total exigible (NETO) 2.400.000, «Tu comisión … 100.000»; no horizontal overflow (screenshots `capturas_nino/`).
* Submitted form → persisted, for COP agencia PVP, COP freelance NETO, USD agencia NETO and COP explicit 0 %: `ventas.precio_venta` (2.500.000 / 2.400.000 / USD 2.400 / 2.500.000), `ventas.comision_b2b` (100.000 / 100.000 / USD 100 / 0), `aliados_b2b.base_comision` 2.000.000 (USD 2.000), `comision_valor`, estado `pendiente`/`pagada` and `descontada_en_precio`, supplier obligation 2.300.000 (USD 2.300; 2.500.000 at 0 %) = PVP − supplier commission, `contrato_items` 2 adults + 1 child summing to the PVP, 3 passengers, `ventas.impuesto` untouched.
* Missing base (neto matrix + 10 % + child): preview blocks, submit is rejected, no contract, numbering not consumed.

**Previous modalities unchanged**: the complete previous real flow (salida, USD, 0 %, missing base, three widths) re-run on the new build — **80/80** (`13_…regresion_modalidades_previas.txt`). Unit: 156/156 over the 8 commission/price files. The database was not touched, so the SQL batteries (RPC 51/51, avisos 37/37, seed 39/39) were not repeated.

**Build.** Application inputs changed ⇒ new production build `cQ1GVQsOq9Y41m0MdVBtm`, source fingerprint `f0ba6b02…f6f` identical before and after the checks (`05b_fuente_y_build_ronda4.txt`).

**Stale test fixed / still failing (both pre-date this defect).** `pruebas/programaEstancia88.react.ts` still asserted the old round-2 wording «Comisión 10 % · porcentaje propio del aliado»; I updated that one assertion to the current neutral line. The same test then fails on its *next* assertion (`/10 %/`, expecting the ally's own percentage in the preview). **That failure also occurs on the committed HEAD without any of this round's changes** (checked by restoring the three source files from HEAD), because the PR's program-commission formula replaced the ally percentage; its fixture would need rewriting, which is outside this defect, so it is reported, not changed.

**Not verified / limits.** Hosted Supabase Auth login (local GoTrue only); the aliado *portal* preview (`/portal/b2b/programas/[id]`) composes rooms only (`ninos: 0`), so it does not show a child line; at 390 px the shared terms panel wraps `5 %` and `−$ 100.000` onto two lines (cosmetic, shared panel). The shared TEST data and the owner seed were not read or changed. A failed passenger step after numbering leaves a half-created contract that the automatic revert could not undo in the throw-away stack (seen once when the harness sent a minor with CC; pre-existing path, not investigated).

## 11. Round 5 — two closure gates after the round-4 review (**both gates closed; verified on the final build**)

Nothing is staged/committed/pushed; no remote SQL; one new migration was needed and added: **363** (see gate 1). Docker Desktop was **not running** at the start of this round (the machine rebooted at 08:41). My first cold start was denied; once allowed it started normally, so the PostgreSQL checks below were run. Nothing was restarted or stopped; I used only my own `pg461b` and removed the containers, network and databases my runs created (the other sessions' containers were not touched).

### Gate 2 — `pruebas/programaEstancia88.react.ts` (closed)
Same test, identical flags (`node --experimental-test-module-mocks --import ./pruebas/support/registrarProgramasRuta.mjs --experimental-loader ./pruebas/support/reactLoader.mjs --test pruebas/programaEstancia88.react.ts`), three sources, disposable detached worktrees (`evidencia-461/14_programaEstancia88_comparacion_antes.txt`):

| Source | Result | First failing assertion |
|---|---|---|
| Original PR head `f00f2f5` | 11/12, **fails** | line 272 `/10 %/` — the preview no longer shows the ally's own 10 % (the PR's program-commission formula replaced it) |
| Branch HEAD `f720e84` | 11/12, **fails** | line 262 `/Comisión 10 % · porcentaje propio del aliado/` — **my round-2 label change** (the line under the ally selector) made this assertion stale, and I did not run this test in round 2 |
| Working tree after round 4 (label assertion updated) | 11/12, **fails** | line 273 `/10 %/` — the *same* PR-head failure, now reachable |

So there were **two independent stale assertions**: the label (round 2, mine) and the commission semantics (the PR's own formula; its fixture was never updated). The round-4 edit changed only the first, correctly, and I wrongly described the rest as unrelated "fixture" work.

Fix (behavioural requirement kept, assertions made exact, one case added) — `evidencia-461/14b_programaEstancia88_despues.txt`, 14/14:
* label: now asserts the real neutral line («En Programas la comisión sale del porcentaje del proveedor y la participación B2B del programa, no del porcentaje del aliado») **and** that «porcentaje propio del aliado» is absent;
* PVP preview: still asserts base, non-commissionable row, commission, aliado name and the total, now with exact values — program commission **0 % explicit ⇒ « Comisión efectiva del programa (0 % del proveedor × 50 % de participación B2B)», commission USD $0, total PVP USD $1,496**, and that the old matrix-only row label is **not** used in hotel mode;
* NETO preview: asserts total exigible = USD $1,496 (commission 0) and that the old 1,346 (ally's own 10 %) is gone. The old «NETO lowers the total» requirement cannot be exercised in this mode any more: hotel/validity programs carry no provider tariff, so a configured percentage is **blocked**, never applied. That blocked behaviour is the PR's requirement and is now its own test (10 % + no provider tariff ⇒ preview blocked with the base-missing notice, no panel, nothing created). NETO-lowers-total is covered where it is possible (matrix and salida: real flows 94/94 and 80/80).

### Gate 1 — failed passenger write and failed rollback

**Reproduced on a disposable local PostgreSQL stack** (real GoTrue, PostgREST, compiled app, real form). The round-4 submission (an 8-year-old with CC) and an injected downstream passenger failure behave identically: contract + commission created, passenger write fails, **automatic rollback fails**, message «…quedó creado a medias…». Same in PVP, NETO, USD and explicit 0 % (`17_rollback_sin_363_linea_base.txt`).

**Why the rollback failed — the real error** (PostgreSQL log, `16_rollback_error_real_postgres.txt`):
`CONTRATO_CAMBIO: el contrato que abriste con el número DTM-0001 ya no existe. No se cambió nada.` (F4601), raised by `contrato_verificar_identidad` ← `contrato_guarda_identidad()` ← `DELETE FROM ONLY contrato_condiciones` ← `delete from public.ventas` ← `revertir_contrato_incompleto` line 56. `revertir_contrato_incompleto` (migration 210) deletes a fixed list of children and then `ventas`; about a dozen other children with `ON DELETE CASCADE` (`contrato_condiciones` always — it is frozen at creation —, `contrato_obligaciones_previstas`, `contrato_resumen_precios`, `contrato_programa_estancia`…) fall in cascade. Each has the identity guard of migration 284; during the cascaded delete the parent `ventas` row is already gone and the request carries the `x-contratos` header (every reservation flow sends it), so the guard answers «ya no existe» and the **whole rollback aborts**. The 210 predates the 284 and was never updated. This is **not specific to Programs**: any flow that sends the identity header and then rolls back hits it. It is not a harness mistake and not a permissions problem (all foreign keys cascade; the `aliados_b2b` delete guard allows the definer; the `ventas` protector only blocks invoicing history).

**Fix — new migration `20260601000363_revertir_contrato_incompleto_guardas.sql`** (no existing migration edited; 363 verified free across all refs and worktrees, and no other branch redefines the function). Same signature, same refusals (contracts with payments/withholdings), same answers (`revertido`/`no_existe`/`ya_completo`). Only the delete changes: **before** deleting `ventas`, it explicitly deletes every child with a single-column `ON DELETE CASCADE` foreign key to `ventas` (discovered from the catalog, so a future table is covered), while the parent row is alive and the declared identity matches — the guard takes its normal path and is **not weakened**; the existing `app.eliminando_contrato` window (migration 166) is opened first. The service key gets no new exception. Owner scripts: `preflight_363_…sql` (LISTA PARA APLICAR / YA APLICADA), `postcheck_363_…sql` (`363 CORRECTA`), rollback = re-apply the 210 body.

**Proof (PostgreSQL):**
* `test_363_revertir_contrato_incompleto.sql` (`19_test_363_sql.txt`): **without 363, case 1 fails with the exact production error; with 363 all six cases pass** — and the safety behaviours are preserved (contract with payments refused, completed contract → `ya_completo` and kept, other agency unreachable, **a foreign identity still raises F4601 and deletes nothing**).
* Real form with the injected failure, **baseline without 363: 12 of 57 checks fail** (rollback fails ×4, orphan rows — contract, commission, condiciones — ×4, **the retry produces a duplicate: ventas 2 → 4, aliados_b2b 2 → 4** ×4); **with 363: 57/57** — actionable message «No fue posible guardar la reserva. Intenta nuevamente o contacta a soporte.», no «creado a medias», row counts of 9 contract tables identical before/after the failed attempt, and the retry (failure removed, same form resubmitted) creates **exactly one** contract and one commission (`18_rollback_con_363.txt`). A catalog-wide check over the 40 tables with a contract-number column found **no orphan row** after four failed attempts. A failed attempt still skips its number (DTM-0001/0003/0005/0007 are gaps): `nextval` is not transactional — documented earlier, never a phantom sale.

**Invalid data is rejected before numbering where possible** (`errorPasajerosReserva`, §11 above): minor with CC, empty/malformed/repeated document, missing name or birth date — no number consumed, nothing written (`15_…`). The injected failure stands for what no pre-check can foresee (network, constraint, concurrency).

**If the rollback itself fails for another reason** (e.g. the contract already has a payment): the action now returns the incomplete contract's number as a structured field (`contratoIncompleto`), and `ProgramaReservaForm` names it, **disables «Generar reserva» and blocks any further submit** (guard in the submit logic, not only on the button, so Enter or an old tab cannot bypass it) until the page is reloaded — a retry cannot silently create a second contract. Component tests: rollback OK ⇒ no rows, button enabled, retry creates exactly one; rollback fails ⇒ contract named, button disabled, a second submit creates nothing (`programaEstancia88.react.ts`, 16/16). Two source guards were updated, keeping their invariants: `_errorHijas` still returns only the fixed public message (+ only the contract number), and the submit button/handler guard.

**Owner order (adds one step; independent of 355/360/361/362):** `preflight_363` → `363` → `postcheck_363`. Apply it before deploying the code (the code works with or without it, but without it the rollback keeps failing and the new form block is what stops a duplicate).

### Build and checks
Application inputs changed twice this round. Final build **`GhlFyqSKcf3uVL8ftPg-I`**, source fingerprint `110cbd7d375b1a3d207333bf5d92785e6e06327aea0bad53f11411a3c2f0741e`, identical before and after (`05d_…`). Tests on the final code: child regression 13/13, passenger pre-check 7/7, `programaEstancia88.react.ts` 16/16, wiring/measurement and surrounding commission/price tests 216/216.

**Browser runs on the FINAL build `GhlFyqSKcf3uVL8ftPg-I` (all run sequentially on disposable local databases with synthetic data; logs `evidencia-461/20…23`).** An earlier attempt at run A on this build was stopped by the system for low memory and was repeated in full afterwards; no partial result is counted.

| # | Run | Result |
|---|---|---|
| A | Injected passenger-write failure **with 363**, four modes (COP PVP, COP NETO, USD NETO, COP 0 %) | **57/57** — actionable message, no «creado a medias», 9 contract tables unchanged by the failed attempt, retry creates **exactly one** contract and one commission |
| B | Same failure **without 363** (rollback fails) | **61/61** — the message names the incomplete contract (DTM-0001…0004), the on-screen alert says the form cannot be resubmitted, «Generar reserva» is **disabled**, and a second submit (`requestSubmit`, the Enter-key path) **creates no second contract** (ventas count unchanged each time) |
| C1 | Child commission scenario on the matrix «Precio de venta del proveedor» | **94/94** — screen and persisted records match: PVP 2.500.000 · non-commissionable 500.000 · base 2.000.000 · B2B 100.000 · NETO 2.400.000; supplier obligation 2.300.000; USD, explicit 0 %, missing-base rejection |
| C2 | Previous modalities (salida COP/USD, 0 %, missing base, matrices; three widths) | **80/80** |

**Render check of the blocked state** (run B): inspected at **desktop 1440**, **intermediate 820** and **true mobile 390 (`mobile` emulation)**; screenshots in `evidencia-461/capturas_bloqueo/` (COP PVP and USD NETO at the three widths; all four modes were captured in the run). At each width the red message names the contract, the amber alert explains why resubmitting is blocked, the button is visibly disabled, and nothing overflows. Note: after the second (blocked) submit the red line shows the guard's own wording («El contrato DTM-… quedó a medias: revísalo en Contratos y recarga la página antes de reservar otra vez») instead of the first message; both name the contract.

**Final source fingerprint** recomputed after all runs: `110cbd7d375b1a3d207333bf5d92785e6e06327aea0bad53f11411a3c2f0741e`, **identical to the one taken when the build was made** (`05d_…`); `.next/BUILD_ID` = `GhlFyqSKcf3uVL8ftPg-I`.

**Remaining limits (unchanged, honest):** the injected failure stands in for downstream causes the pre-check cannot foresee (the original CC case is now rejected before numbering); only the local GoTrue login was exercised, not hosted Supabase Auth; the ally portal preview composes rooms only (no child line); at 390 px the shared terms panel wraps «5 %» and «−$ 100.000» onto two lines (cosmetic, shared panel); a failed attempt still skips its contract number (`nextval` is not transactional). `programaEstancia88.react.ts`: all 16 tests pass; its two stale assertions are explained and corrected above. Nothing was staged, committed, pushed, run against remote SQL or deployed; migrations 355 (blob `63c2dbff…`), 360, 361 and 362 are untouched and 363 is the only migration added this round.

## 12. Round 6 — owner-expanded scope: «Supplier selling price» in ALL THREE Program pricing structures, plus the customer-document correction

Status: implemented locally, **not staged, committed, pushed, deployed, and no remote SQL was run**. Delivered for Codex audit **before** any new corrective Preview. Raw evidence: `evidencia-461/24…35` and `evidencia-461/previas_build_rkukDMn/` (the same runs on the previous candidate build, kept for the record). Spanish owner walkthrough updated: [`guia-dueno-461-comision-programas.md`](./guia-dueno-461-comision-programas.md) (migration steps 6–7, the three structures, the document, channels, limits).

### 12.1 What was built (one modality flag, three structures)

`programas.modo_precio_matriz` (`'neto'` default | `'pvp_proveedor'`, migration 360) is the **single** program-level flag for all three pricing structures. In `pvp_proveedor` the entered price **is** the selling price: **no markup, no bank fee, no assistance** is added; the commissionable base comes from the saved rule (full tariff / tariff − % / tariff − fixed non-commissionable amount) and **every applicable passenger tariff, children included**, enters it; supplier commission = base × supplier % (an **explicit** %, `0` allowed and preserved; a missing % is rejected at save); supplier obligation = selling price − supplier commission; B2B commission = base × supplier % × B2B participation; PVP = full price; NETO = price − B2B commission; the complete non-commissionable amount is shown. It is **independent of** the departure checkbox «El proveedor da tarifa comisionable» (historical semantics untouched; the checkbox is saved off while the modality is on).

| Structure | Where | Migration / save path | Engine |
|---|---|---|---|
| Hotel category × accommodation | `programa_precios.pvp_proveedor` (round 4/5, migration 360) | `guardarMatriz` | `unidadPvpProveedor` |
| **Departure / date** (`salida`) | `programa_salidas.pvp_proveedor_{sencilla,doble,triple,multiple,nino}` | **364** + `guardar_programa_salidas` reads `modoPrecioProveedor` | `precioUnitarioSalida` → `unidadPvpProveedor` (same helper as the category matrix) |
| **Hotel + validity** incl. additional nights | `programa_hotel_precios.pvp_proveedor_*` (stay) and `programa_hotel_noches.pvp_proveedor_*` (night price **per unit**: person or room) | **365** + atomic `programa_guardar_hoteles_precio_proveedor(bigint,jsonb,jsonb)` (modality + rule + hotels in ONE transaction); `guardar_programa_hoteles(bigint,jsonb)` keeps its signature (only the two INSERT column lists differ from 252: `evidencia-461/32_diff_funcion_252_vs_365.txt`) | `nocheTarifaConPvpProveedor` (night PVP = entered price; per-unit base through the same `calcularNetoPrograma`); `baseComisionableProveedor` adds the night base |

Rules for hotel + validity (nothing invented): the stay uses the vigencia of the **entry** date (extremes inclusive); **each additional night uses the night tariff of its own date** (it may fall in another vigencia); per-person nights need an explicit child price; **per-room nights include the child in the room price** (child PVP 0, no base of its own); assistance is excluded (0) in this modality; an entry or a night with no saved tariff is rejected before numbering.

### 12.2 Migrations 364 and 365 (additive; lifecycle verified)

`preflight_364/365` (single read-only query with a status column) → apply → `postcheck_364/365` → code. Each has a `rollback_…` that **refuses to run** if any program already uses the modality. `evidencia-461/31_ciclo_migraciones_364_365.txt` shows, on a disposable copy of the template: preflight «LISTA PARA APLICAR» → both applied with `ON_ERROR_STOP` → postchecks «364/365 CORRECTA» → SQL tests (`test_364_salidas_pvp.sql` 10/10, `test_365_hotel_pvp.sql` 11/11) → **re-applied** without error (preflight then says «YA APLICADA») → both rollbacks → 0 residual columns → rollback **refused** with a program in the new modality. Owner order: **364 → 365 → deploy** (360 must already be applied).

### 12.3 Customer document (gates answered)

Rule: a Program customer document shows **ONE «Paquete Turístico …» row** (round 7 enforces it also for MIXED adult tariffs — §13.2; the round-6 presenter returned one row per adult tariff group plus one child row) with adult and child counts and tariffs on that row; **no** technical room/category rows, **no** separate child item, **no** price of included services, **no** price of additional nights, **no** «Ajuste por redondeo»; the saved total is exact. Implementation: pure `presentarPaquetePrograma` (+ `PaqueteProgramaCliente`), `netoPrograma.ts`, server loader `evidenciaNetoPrograma.server.ts`. Stored `contrato_items` are never rewritten.

* **Gate 1 — the fallback no longer exposes technical rows or priced services.** Per-person tariffs are shown only when every amount is attributable (tariff groups by saved tariff; nights from the saved stay snapshot and only with ONE adult tariff group). Otherwise the document shows **one row with adult/child counts and the exact total, tariffs «—», and a note** (`NOTA_TOTAL_PAQUETE`) — never averages, never an invented split. Services, flights, free-child lines and non-night total lines fall into this row (their own price is not shown; the total includes them). ~~It returns `null` (document unchanged) when the data itself is invalid~~ — **SUPERSEDED (§13.2)**: invalid data now renders an explicit, actionable error box and never restores technical rows or separately priced included services.
* **Gate 2 — additional nights are part of the package.** They are folded into the row (or into the total row) and the customer-facing «Estancia y noches adicionales» block no longer prints the per-night value, the «Total noches adicionales» or the base price (`mostrarImportes={false}`; the internal contract page keeps them).
* **Gate 3 — NETO allocation is proven against what was saved, not proportional to PVP.** In NETO the buyer pays PVP − B2B commission, and the commission exists only on the commissionable part. Each class (adult tariff group, child, nights) receives the share of the **saved** commission that corresponds to **its own commissionable base**; the allocation is accepted **only if** the base rebuilt with the program rule (same `calcularNetoPrograma`, same per-unit rounding as `baseComisionableProveedor`) **equals `aliados_b2b.base_comision` exactly** and base × effective % reproduces `ventas.comision_b2b` (within one currency unit), and no class would owe more than its PVP. Evidence: unit `paqueteProgramaDocumento461.test.ts` (14), React `documentoProgramaPaquete461.react.ts` (13) and the browser case **D8** — fixed non-commissionable amount of 100.000 per person: commission **90.000 / 20.000** by base (a PVP-proportional split would give 88.000 / 22.000) → NETO tariffs 955.000 / 480.000. Different adult tariffs: one row per tariff, each with the commission of its own base. If the base is not reconstructible (rule changed later, historical matrix, fixed amount per night that was never saved, other-supplier nights) the document shows the **total row**, not tariffs.

### 12.4 Reservation channels (what this delivery supports)

**Supported and verified:** the internal reservation form **Reservar → Programas** (`/dashboard/reservar/programa/[id]`, action `reservarPrograma`, internal roles with sales write access), including «assisted» contracts in the name of an agency/freelance, in **PVP and NETO**, **COP and USD**, adults and children, for the three structures; the B2B terms preview of that form; the customer document at `/contrato/[numero]` (session) and `/c/[token]` (public link), print and PDF; the program editors (new and existing). **Outside scope / not accepted as covered:** the **ally portal preview** `/portal/b2b/programas/[id]` (`cargarComisionProgramaPortal`) — it supports category and departure but **returns nothing for hotel + validity** (unchanged, pre-existing; the allies do not reserve programs themselves); the cart/checkout and manual quotes do not process Programs; the public tarifario sheet shows PVP only (verified by the hotel loader tests, not by a dedicated browser run).

### 12.5 Unresolved business configurations (explicit; nothing invented)

1. **Fixed non-commissionable amount with additional nights.** The saved amount is per person of the **included stay**; no amount per night exists. The night base is therefore undefined → no verifiable base → a B2B reservation with supplier % > 0 is **rejected** (`sin_base`); with an explicit 0 % it passes and the commission is 0. Needs an owner decision (a per-night amount field) before it can be accepted.
2. **Nights sold by a different supplier than the program's.** There is **one** saved commission % per program (the program supplier's); none for the hotel's own supplier. Those nights are **not** commissioned, have no base, reject a B2B reservation with % > 0, and their supplier payable is the full night price (separate payable via `planObligacionesPrograma`, unchanged).
3. **Document with several adult tariffs plus additional nights** → total row (the snapshot does not say which room each night belongs to).
4. **Programs saved in a historical modality with B2B commission** → NETO shows the total row (the per-line tariff is a PVP with markup, not the supplier tariff the rule operates on).
5. ~~Modality switch discards the other price set~~ — **SUPERSEDED by round 7 (§13.1, migration 366)**: both tariff sets are now preserved independently; only the selected modality decides which one is used.
6. **Category matrix** still allows saving without a supplier % (existing behaviour, approved earlier); the reservation then blocks (`sin_porcentaje`). The two new structures require the % at save time.

### 12.6 Defects found by the browser runs and fixed (all with a regression)

* **`/contrato/[numero]` could not reproduce the NETO proof**: its `venta` comes from `ventas_basica`, which has no commission fields by design. The evidence loader now reads the sale itself with the service role (fails closed: `null` → total row).
* **Hotel editor, stale modality**: after saving in «precio de venta» and going back to «Neto» on screen, the breakdown used the saved modality. Fixed (`programaVista` uses the draft); `hotelPvpEditor461.react.ts` fails without the fix (verified by removing it).
* **Editor text** claimed nets «come back» after switching modality; false after a reload with migrations 360/364/365 (nets were replaced on save). **Round 7 made the statement true** (migration 366, §13.1) and the text now says that both sets are kept separately.
* **`identidadPropagacion.wiring`** failed on an existing unannotated `createAdminClient()` in the B2B program creation; annotated (`identidad:n/a`). **`programaModalidadMk`** gate regex widened to `regla.activa && !esPvpProveedor`. **`suitesPruebas`**: the new React files are registered in `test:react:461`.
* Harness-only problems found and fixed (not product defects): child document type (RC), room input in the hotel form, selection of the structure option, currency of new programs (COP), token column, case-insensitive text (`uppercase` labels), and a synthetic fiscal identity (see limits).

### 12.7 Verification

**Static and unit.** `tsc --noEmit` 0 errors. Full unit suite: **10.955 tests, 31 failed → after fixing the 3 that were mine, 28 remain and they are the same 28 as on a pristine `HEAD` worktree** (19 files, run on both trees: 521 tests / 28 fail each; subject files untouched). Full React suites run directly with `node` (the `npm run test:react` line exceeds the 8191-character `cmd` limit on this machine, pre-existing): 2.357 tests, **39 failures, identical by name on a pristine `HEAD`** (8 files: `comisionReservaFlujo`, `cotizacionCobro235`, `dinamicoEnPaquetes`, `documentoHija75` ×2, `empaquetadosUsd230Reserva`, `tarifaPaquete75`, `tarjetaCombosProductor439`, `tipoDocumentoConversion40`); they need Supabase placeholder env vars (`evidencia-461/33…34`). New/changed tests: `hotelPvpProveedor461` (10), `salidaPvpProveedor461` (8), `hotelPvpWiring461` (4), `paqueteProgramaDocumento461` (14), React `hotelPvpEditor461` (4), `documentoProgramaPaquete461` (13) registered in `test:react:461` (17/17), plus the existing program/estancia/hotel suites (315 unit in the targeted sweep, all green). **Not run:** `programaHoteles252.pg.ts` / `programaHotel245.pg.ts` need a 001–243 template that was not prepared; the 252 function body is identical to 365's except the two INSERT column lists, and its legacy path is exercised by `test_365_hotel_pvp.sql` and by the real editor runs.

**Final build and source correspondence.** Build **`9gDX7K0yC_Syz8ZsrNqQT`**, source fingerprint **`5add9051dcd2905309316aacf5f8162e91651444e79c12b513a37e69baf2f9fd`** (`huella_fuente_461.mjs`, 1057 input files), recorded **before** the browser series (`35_huella_antes_de_la_serie.txt`) and recomputed **after** it (`36_huella_despues_de_la_serie.txt`): identical. Earlier candidate builds (`rkukDMnaAkPYtOA2eAwyN`, fingerprint `01fbdda5…`) are not the delivered build: the source changed after them by a comment on one line of `reservar/actions.ts` and the `package.json` test script, so every run below was **repeated** on the final build.

**Browser runs on the final build** (real GoTrue v2.197 + PostgREST + PostgreSQL + `next start` + headless Edge via CDP; sequential; synthetic data in disposable databases; logs `evidencia-461/24…30`):

| # | Run (mode) | What it covers | Result | Log |
|---|---|---|---|---|
| 1 | `editores` | the three program editors, **new and existing**: choose the modality, rule, prices, save, **reload**, calculator preview, switch back to NET, and a real reservation of each saved program | **84/84** | `25_final_editores_84-84.txt` |
| 2 | `estructuras` | real reservations on departure and hotel + validity (E1, E3, E4, E6), PVP/NETO, COP/USD, per-person and per-room nights, nights crossing into another vigencia, rejected boundaries (entry 01/05, night 02/05), NET regressions (E2 departure with the historical checkbox, E5 hotel NET), and the customer document of every created contract (`/contrato` and `/c/[token]`, full inspection + print + PDF for the 2-night NETO case) | **178/178** | `24_final_estructuras_178-178.txt` |
| 3 | `documento` | document of D1–D8 (owner NETO case, PVP, USD, adults only, 2 rooms, distinct tariffs, fixed non-commissionable amount) at 3 widths on both routes, print, PDF | **103/103** | `26_final_documento_103-103.txt` |
| 4 | `nino` | child commission scenario (rounds 4/5) | **94/94** | `27_final_nino_94-94.txt` |
| 5 | `recorrer` | previous modalities (departure COP/USD, 0 %, missing base, matrices, 3 widths) | **80/80** | `28_final_recorrer_80-80.txt` |
| 6 | A | injected passenger-write failure **with 363** | **57/57** | `29_final_A_fallo_inyectado_57-57.txt` |
| 7 | B | same failure **without 363** (rollback fails: incomplete-contract block) | **61/61** | `30_final_B_sin_363_61-61.txt` |

Total **657 checks, 0 failures**, one build, one fingerprint.

Inspected at **desktop 1440, intermediate 820 and true mobile 390 (`mobile` emulation)** for the customer document at `/contrato/[numero]` **and** `/c/[token]` (full-page screenshots in the evidence folders), print media (table visible, mobile card hidden) and a PDF generated by the browser (`documento_*.pdf`).

**Resource evidence.** Runs were strictly sequential (Docker `pg461b` only; no other container, WSL or process was stopped; the system once reaped only my waiting shell — the runs themselves continued). Free memory before each heavy step: 3.0–4.7 GB; a cold build needs ≥ 3 GB (heap 3584 MB). Per-case browser cost is printed in each log (`recursos: N peticiones, KiB, ms`; typical reservation 50–70 requests, < 100 KiB, 5–14 s). Durations of the final series: `series 13:35:47 → 14:08:33 (32 min 46 s) on one Docker container and one app instance` (`37_recursos_serie_final.txt`).

### 12.8 Acceptance matrix

| # | Structure | Scenario | Evidence |
|---|---|---|---|
| A1 | Category | existing program: NET → selling price, save, reload, reserve (agency NETO) | `editores` (C-EXISTENTE) |
| A2 | Category | new program created on screen, save, reload, reserve | `editores` (C-NUEVO) |
| B1 | Departure | existing program: historical NET with checkbox → selling price, save, reload, reserve (freelance PVP) | `editores` (S-EXISTENTE) |
| B2 | Departure | new program, save, reload, reserve (agency NETO) | `editores` (S-NUEVO) |
| C1 | Hotel + validity | existing: NET → selling price (stay + night), live breakdown, preview, save, reload, back to NET (nets re-entered) | `editores` (H-EXISTENTE) |
| C2 | Hotel + validity | new program, hotel, vigencia, night tariff, save, reload, reserve with 2 nights (agency NETO) | `editores` (H-NUEVO) |
| D | All | PVP and NETO · COP and USD · adults and child · persisted totals, base, commission, supplier payable, 3 passengers, stay snapshot | `estructuras` E1, E3, E4, E6 |
| E | Hotel | validity boundaries: first/last entry day; nights **crossing into another vigencia** (entry 31/03, April tariff); entry outside every vigencia; night with no tariff (02/05) → rejected, no contract, sequence not consumed | `estructuras` |
| F | Hotel | nights per person and per room | `estructuras` E3 / E4 |
| G | NET regressions | hotel NET (E5, payable = exact net 2.000.000), departure with historical checkbox (E2, 2.800.000 / 2.240.000), previous modalities, child scenario, injected failure with/without 363 | `estructuras`, `recorrer`, `nino`, A, B |
| H | Document | owner case NETO 960.000 / 480.000; fixed amount D8 (955.000 / 480.000); different adult tariffs; nights without price; PVP/NETO/USD; 3 widths; link and session routes; print; PDF | `documento`, `estructuras`, React/unit |
| I | Fail-closed | missing %, missing base, no night tariff, other supplier, fixed amount per night | unit + SQL + UI messages |

### 12.9 Limits (honest)

* Local verification only: no hosted Supabase Auth, no TEST/production data (owner TEST catalogs, accounts and review progress were not touched; no reseed).
* The synthetic **agency fiscal identity** (company name, NIT, **RNT**) was filled **only in the disposable copy** (`real_461_estructuras.sql`): in the template the mayorista agency has **no RNT**, and the customer document refuses to render without it (#49, not part of this work). The owner must have RNT loaded in «Datos de la agencia» in the environment where the document is reviewed.
* The ally portal preview for hotel + validity (§12.4) and the business cases of §12.5 are **not** implemented/accepted; they are explicitly out of this delivery.
* `programaHoteles252.pg.ts` / `programaHotel245.pg.ts` were not run (no 001–243 template).

## 13. Round 7 — audit corrections to round 6 (preserve both tariff sets; ONE customer item)

Scope: two audit findings on round 6. No staging, commit, push, remote SQL or deployment. Migrations 354–365 are untouched (immutable); the correction is the new **366**.

### 13.1 Both tariff sets are preserved when the modality changes (migration 366)

**Defect.** Round 6 (364/365, and the category RPC 360) cleared the `neto_*` columns when saving «Precio de venta» and cleared `pvp_proveedor_*` when saving «Neto». Switching modality therefore destroyed saved tariffs; an editor warning was not an acceptable remedy.

**Fix.** `20260601000366_programa_pvp_proveedor_conserva_tarifas.sql` redefines, with the SAME signatures, `programa_guardar_matriz_atomica` (category), `guardar_programa_salidas` (departure) and `programa_guardar_hoteles_precio_proveedor` (hotel + validity, stay and additional nights). Each stores **both** sets exactly as sent (a category row is kept if either set is > 0 or it is «bajo solicitud»; both sets are nulled only for «bajo solicitud»). Only the saved modality (`programas.modo_precio_matriz`) decides which set the engine, the preview and the reservation use. Unchanged by design: the shared commissionable rule (program-level configuration), and the historical checkbox `regla_comisionable` / `impuesto_por_acomodacion` being forced off in selling-price mode (visible fail-closed exclusion; per-row `tarifa_*` are now preserved too).

Application side: `actions.ts` (`prepararHoteles`, `guardarHoteles`, `calcularVistaPreviaPrograma`) validates the ACTIVE set strictly and the other set only as non-negative/finite, and always sends both sets; `hotelEstado.ts` `aPayload` / `HotelesVigenciaEditor.tsx` / `VistaPreviaEstancia.tsx` carry `{neto, pvp}`; the editor text now says that nets and selling prices are kept separately. The category and departure editors already sent both sets — only the RPCs discarded them.

**Proof that the regression fails on the previous code.** `supabase/scripts/test_366_conserva_tarifas.sql` (10 checks: stay H1–H3, departure S1–S2, category C1–C3, view V1–V2): on a database with 360+364+365 only it reports **«TEST 366: 8 FALLO(S)»** (`evidencia-461/38_test_366_sin_la_366_FALLA.txt`); after applying 366 it reports **«TODO OK»** (`38_test_366_con_la_366_PASA.txt`); 366 re-applied is idempotent. `test_364_salidas_pvp.sql` and `test_365_hotel_pvp.sql` were updated to the preserving semantics and pass («TODO OK»). Lifecycle scripts written: `preflight_366…`, `postcheck_366…` (single-query verdict, `postcheck_364` check 5 and `postcheck_365` check 7 relaxed to INFO because mixed rows are now by design), `rollback_366…`.

### 13.2 ONE customer package item, including mixed adult tariffs

**Defect.** `presentarPaquetePrograma` produced one row per adult tariff group plus one row for children, so mixed tariffs (e.g. 2 adults × 1.000.000 + 1 adult × 1.300.000 + 1 child) printed several «Paquete Turístico» items and repeated passenger counts.

**Fix.** `lib/contrato/paqueteProgramaDocumento.ts` now returns exactly one of: `null` (not a Program / historical contract with no lines); `{tipo:"paquete", fila, nota}` with **one** row whose adults and children are counted **once** and whose `tarifasAdulto` / `tarifasNino` list every attributable tariff with its passenger count (`2 × $1.000.000`, `1 × $1.300.000`); or `{tipo:"error", mensaje}`. When one tariff cannot represent the sale (services, flights, free-child lines, NETO without commission evidence, additional nights across several adult tariff groups, snapshot mismatch) the row keeps counts and the **exact saved total** with tariffs «—» and the documented note — no averages, no invented split. **Invalid data** (non-integer counts, zero passengers, total not an integer number of cents, priced lines but no per-person items) now renders an explicit alert box (`data-testid="paquete-error"`, «No se pudo presentar el detalle del paquete… Revise el contrato…») and **never** restores technical rows, separately priced included services or night prices; the contract total stays visible. `PaqueteProgramaCliente.tsx` renders the single table row / mobile card and the breakdown list (`data-testid="desglose-tarifas"`).

### 13.3 Verification (OBSERVED results, round-7 build only)

Build `DXt0wEMEV3S8K0iJJNvui`; source fingerprint **before** the build, **after** the build and **after** the whole series are identical: `f6b81d9ec21cc0e93eb39a7467e6dce74fcca74b964f434539f41a411970c76a` (1057 files) — `evidencia-461/39`, `40`, `43`. The round-6 build `9gDX7K0yC_Syz8ZsrNqQT` / fingerprint `5add9051…` and its 657 browser checks are superseded and are **not** evidence for this round. Browser runs: real GoTrue + PostgREST + `next start` + Edge CDP on a disposable copy (`pg461b`); owner TEST data untouched.

| Check | Observed result |
|---|---|
| `tsc --noEmit` | exit 0 |
| Affected unit set (503 tests incl. `paqueteProgramaDocumento461` 15, hotel/estancia/program/wiring suites) | 503/503 |
| React `documentoProgramaPaquete461` / `hotelPvpEditor461` | 16/16 · 5/5 |
| Migration 366 lifecycle on a fresh DB from `plantilla461n` + 364 + 365 (`evidencia-461/41_ciclo_migracion_366.txt`) | preflight «LISTA PARA APLICAR» → SQL test without 366: **8 FALLO(S)** → apply (ON_ERROR_STOP) → postchecks 364/365/366 «CORRECTA» → tests 366/364/365 «TODO OK» → preflight «YA APLICADA» → re-apply OK → **rollback** (postcheck «366 CON FALLAS», test back to 8 FALLO(S)) → re-apply → «CORRECTA» / «TODO OK» |
| Browser `editores` (`r7-25-editores`) | **115/115, 0 failures** (second run; see note) |
| Browser `estructuras` (`r7-24-estructuras`) | **259/259, 0 failures** |
| Browser `documento` (`r7-26-documento`) | **99/99, 0 failures** |
| Browser `nino` / `recorrer` | **94/94** · **80/80** |
| Failure injection A (`r7-29`) / without migration 363 B (`r7-30`) | **57/57** · **61/61** |

Note on `editores`: the first run reported 114 checks with 4 failures, **all in the harness, none in the product**: (a) the reverse hotel case (program 46122, which has a second validity in April without nets) was rejected when saving in NETO — correct fail-closed behaviour, the harness now asserts the rejection, then fills the April nets and saves; (b) the departure editor's neto cell was read with a wrong selector (the DB already showed `neto_doble 920000` preserved). The corrected harness was re-run in full.

Persisted modality switching, observed (DB checked after reload, both sets, stay AND night rows): hotel 46124 NETO → selling price → NETO → selling price: `600000/300000` nets and `1000000/500000` prices (stay), `100000/50000` nets and `120000/60000` prices (night) intact after every step; reverse on hotel 46122 (selling price → NETO → selling price) intact; departure 46121 and category 46126 likewise (nets 920000/400000 and 800000 vs selling prices 1000000/500000 survive both directions). Calculations after the cycles are unchanged (46122 reservation: NETO 2.880.000 · commission 120.000 · base 2.400.000).

Customer documents, observed at 1440 / 820 / 390 and PDF, `/contrato/[numero]` and `/c/[token]`: **ONE** «Paquete Turístico» row for mixed adult tariffs — `documento` D6 (PVP: 3 adults, 1 child, «2 × $1.000.000 / 1 × $1.300.000», child $500.000, total $3.800.000) and D7 (NETO: «2 × $960.000 / 1 × $1.248.000», child $480.000, total $3.648.000); `estructuras` E7 (double + single + child + 2 additional nights): PVP total **$4.560.000**, NETO total **$4.377.600**, tariffs «—», no night price, no technical rows — equal to the **expected** values stated before the run (stay 3.800.000 + nights 760.000; base 3.648.000; provider commission 364.800; B2B commission 182.400). Invalid data (contract items set to 0 passengers on a disposable copy): the alert box replaces the item at all three widths and in PDF; no technical rows, no night or service prices, contract total still shown. Screenshots/PDFs: `evidencia-461/r7-24-estructuras`, `r7-26-documento`.

Resources: `evidencia-461/44_recursos_serie_ronda7.txt`; run log `42_estado_serie_ronda7.txt`; each mode's log is `registro.log` inside its `r7-*` directory.

Limits unchanged from §12.9 (fixed amount per night, other-supplier nights, ally portal not covering hotel + validity, the template agency's missing RNT replaced by a synthetic identity on the disposable copy). Round 7 adds none. Existing tests that cannot run here (`programaHoteles252.pg.ts`, `programaHotel245.pg.ts`) still need the 001–243 template.

## 14. Round 8 — additional services on Program reservations (owner clarification)

Owner clarification: the supplier selling price is the selling price of the **base program**; it does not prevent adding medical assistance or another additional service from a different supplier. Full detail (inspection of existing flows, design, missing business definitions, the acceptance matrix calculated by hand **before** running anything, observed results, review accounts and observed portal scope) is in **`docs/tecnico/comision-programa-461-servicios-adicionales.md`**. Summary:

* **Migration 367** (`programa_servicios`, additive; 354–367 used, next free 368): per-program configuration of catalog services with an **explicit source of inclusion** (`opcional` | `obligatorio` | `incluido_en_precio_base`) and a per-service margin; internal-read RLS (margins are not public). Lifecycle verified on a fresh DB (`evidencia-461/46`): preflight → apply → postcheck → SQL test → re-apply → rollback (refused when a configuration exists).
* **Engine** `lib/programas/serviciosAdicionales461.ts` (pure; reuses the package service tariff/cost/markup functions): base price never touched; services added to the total; cost, supplier and obligation per service; services not commissionable; same-currency selling only; no double charge of assistance; fail closed with explicit messages.
* **Reservation** (all three structures): services computed before numbering; atomic financial write with one payable per service (own supplier, `servicio_id`, USD with cost TRM); expected obligations while pending, real after confirmation; full rollback on failure. **Editor tab** «Servicios adicionales» and **reservation-form block**.
* **Customer document**: no code change needed — one «Paquete Turístico…» item, services described as included without price, exact total; regressions added (React 18/18).
* **Defect found by the browser runs and fixed**: direct sales (no ally) of Departure/Category programs with services were created without their cost/obligations (the contract was not flagged pending for the atomic financial write).
* **Review accounts**: `supabase/scripts/cuentas_portal_revision_461.sql` (idempotent, non-destructive): `agencia.461@t461.test` → ally 46101, `freelance.461@t461.test` → ally 46102, password `Prueba461!` for NEW accounts only. Real GoTrue login verified; the portal cannot reserve Programs nor choose services (observed scope documented).

### 14.1 Verification (observed; final build `vUUSr0PpHtz0UXnLAeJyX`, fingerprint `e3319d1ca07680f1c6a8a54b99bc759504da1e238513788d0a37d3e1814f7751`, 1060 files, identical before and after the series — `evidencia-461/45`, `47`)

| Check | Result |
|---|---|
| `tsc --noEmit` / `npm run build` | exit 0 / exit 0 |
| Browser `servicios` / injected service-obligation failure / portal accounts | **285/285** · **13/13** · **46/46** |
| Round-6/7 series repeated on the final build | editors 115 · structures 259 · document 99 · child 94 · walkthrough 80 · injected passenger failure 57 · without 363: 61 — 0 failures each |
| Full unit suite | 10.970 tests, 28 failures, **0 new by name** vs the HEAD baseline (`evidencia-461/49`) |
| React suites | main 2.186 tests / 39 failures (same names as the previous full run, none new); calendar 43/43; o1o4 45/45; resto 66/66; `test:react:461` 23/23 (`evidencia-461/50`) |
| Round-7 miss found and fixed here | `programaEstancia88.catalogo.react.ts` (exact `guardarHoteles` RPC payload) did not expect the two tariff sets introduced in round 7; found by the full React run and updated |
| Two wiring guards of `reservarProgramaInterno` | rejection count 42 → 47 and the context window widened (the new read-only quote action sits between wrapper and body) |

Honest notes: one timing failure (2 checks) in the first repetition of the structures series was not reproduced (259/259; both logs kept); the build/series fingerprint also covers the wiring-test edits only through tests (tests are not build inputs). **Missing business definitions are reported, not invented** (service selling margin as a program policy, B2B commission on services, sale TRM for other-currency services) — see the services document §3.

## 15. Round 9 — owner-confirmed additional-service rules (supersede the provisional round-8 policies)

Full detail (rules, hand-calculated acceptance matrix, observed results, portal scope) in `comision-programa-461-servicios-adicionales.md`.

* **Confirmed rules implemented**: every selling percentage is a margin (fees included); additional services — assistance included — use the **Program MK and fee** (no per-service margin); the ally earns **50 % of the service profit in addition to the base Program commission** (owner example: cost 100.000 → 125.000 → profit 25.000 → ally 12.500; total commission 112.500; NETO buyer pays 2.512.500; PVP leaves 112.500 pending; supplier obligation 100.000); the established currency/provisional-cost workflow (migration 236, PR #452 inspected — it does not change it) is reused, no parallel conversion; mixed-currency services are rejected (gap reported, not invented).
* **Migrations** (354–369 used, next free 370): **368** atomic/authorized/serialized save (audit correction A) · **369** commission components with their two bases + save without margin (legacy `pct_mk` preserved, unused) + new 13/11-parameter RPCs (the 361 functions unchanged). Order `364 → 365 → 366 → 367 → 368 → 369 → code`. Lifecycle on a fresh DB: `evidencia-461/55_ciclo_migracion_369.txt`.
* **Audit correction B (fail-closed reads)**: any error reading the service configuration or catalog stops the reservation before numbering, the editor and the reservation page (regression evidence `51_…`).
* **Defect found by the browser runs and fixed**: the internal terms panel rounded USD 107,50 to 108 (`formatMoneda` rounds USD to whole dollars); it now shows USD amounts with cents exactly.

### 15.1 Verification (observed; final build `R3N96Ka4YckUvtfHqLN65`, fingerprint `dbe8c7d8a762016a0d93caae1e52e031e681aeb91997503661d43d2eb988b066`, 1060 files, identical before and after the series — `evidencia-461/54`, `56`)

| Check | Result |
|---|---|
| `tsc --noEmit` | exit 0 (run before the final build) |
| Browser `servicios` / injected service-obligation failure / portal accounts | **466/466** · **13/13** · **46/46** |
| Previous series repeated on the final build | structures 259 · editors 115 · document 99 · child 94 · walkthrough 80 · injected passenger failure 57 · without 363: 61 — 0 failures each |
| SQL: migration 369 tests / save without margin / concurrency | TODO OK (8 + 5 checks) · 10/10 |
| Full unit suite | 10.991 tests, 28 failures = same names as the HEAD baseline (0 new) |
| React suites | main 2.186 / 39 failures (same names, 0 new); calendar 43/43; o1o4 45/45; resto 66/66; `test:react:461` 23/23 |
| Resources | `evidencia-461/59_recursos_ronda9.txt` (the series ran in the foreground, one run at a time; 0 failed browser requests) |

Honest notes: the first `servicios` run had 6 failures (1 real defect, fixed; 5 harness expectations) and its log is kept; two background runs were stopped by the system's memory monitor and were **not** restarted automatically; the final production build is the one recorded above (a later "npm run build" is not needed because no source changed after it — fingerprint equal). **Still missing / needs the owner**: a conversion rule for services in another currency; realized exchange difference (#43).

### 15.2 Closure — owner-confirmed bank-fee policy, verified with NONZERO fees in the real flow

Policy: service profit = rounded selling price − supplier cost − bank fee; the rounding surplus is profit; ally 50 % (cost 100.000, MK 20 %, fee 5 % → 132.000, fee 6.600, profit 25.400, ally 12.700). Hand-calculated acceptance matrix (F1–F4, COP and USD, NETO and PVP) in `comision-programa-461-servicios-adicionales.md` §4.1; observed results §5.1.

* **Real defect found and fixed**: the engine's binary rounding of the participation disagreed with PostgreSQL's exact decimal rounding on half-cent cases (USD 4,35 → 2,175: engine 2,17, database 2,18), which would have made the atomic RPC reject the reservation. Fixed with the system's exact-decimal helpers; four regressions added.
* **Rebuild** (a build input changed): build `8UR0460jCZb5ScLFcagi8`; fingerprint `bd89214a…d409` (1060 files) identical before and after the runs (`evidencia-461/60`, `61`); `tsc --noEmit` exit 0.
* **Browser, real flow with fee 5 %** (`r9-34-fee-bancario`): **185/185, 0 failures** — preview, real form submission, saved commission components, obligations, confirmation (F1, F3), documents at 1440/820/390 and PDF, base Program price and commission unchanged.
* **Affected checks repeated on the final build**: services mode **468/468** (`r9-35-servicios-tras-fee`); engine/commission/wiring/read-closed/document tests 131/131; React document 18/18. The other browser series (structures, editors, document, child, walkthrough, injected failures, portal) do not execute the services engine and were **not** repeated; their round-9 evidence (build `R3N96Ka4YckUvtfHqLN65`) is preserved.
* Honest note: the participation is rounded once on the total service profit.

### 15.3 Closure — document acceptance (assistance summary and mobile payment conditions)

Full detail in `comision-programa-461-servicios-adicionales.md` §7.

* **Contradiction fixed**: «Asistencia Médica: No» next to a listed assistance. Cause: Program reservations never persisted `ventas.asistencia_medica`. The reservation now persists the coverage that applied to the contract (added assistance, assistance included in the base, none); the document renders only that stored value; historical contracts are not inferred or rewritten. B2B sales write it right after the atomic RPC and a failure reverts the contract.
* **Mobile payment conditions**: measured first (container 318 px, table 520 px, minimum amount outside the view; reachable by finger swipe and horizontal wheel — scrollLeft 202 px — but not keyboard-focusable and with no cue), then fixed by removing the forced minimum width so the columns fit; print/PDF complete.
* **Evidence**: before `r9-36` (25 failures); after `r9-37` fee cases 237/237, `r9-38` services 616/616, `r9-39` document 99, `r9-40` structures 287, `r9-41` child 94, `r9-42` walkthrough 80 — 0 failures. Build `NAbe8dl9Q-KBHUV4cMfwm`, fingerprint `d5bfe395…f486` identical before and after (`62`, `63`). Unit 11.003 tests / same 28 failing names; React same 39 names; new regressions 8/8 and 23/23.
* **Declared gaps — now closed in §15.4**: the NET per-day assistance variant and the injected failure of the coverage write were verified in the real flow.

### 15.4 Closure — the two declared gaps, verified in the real flow

Detail and hand calculations in `comision-programa-461-servicios-adicionales.md` §7.4.

* **Historical NET Program with per-day assistance** (`r9-43`, 117/117): expected price 2.350.000, supplier obligation 1.820.000, commission 90.000, NET 2.260.000, coverage «Sí» — calculated by hand first; persisted values, financial records and the documents on `/contrato` and `/c` (1440/820/390 + print/PDF) match. Observation: the per-day assistance cost is not booked separately outside the hotel mode (pre-existing design).
* **Injected failure in the `asistencia_medica` update**: with the rollback working (`r9-44`, 69/69) the reservation returns the actionable error, every contract table is identical before and after, and the retry creates exactly one complete reservation; with the rollback also failing (`r9-45`, 17/17) the existing incomplete-contract notice names the contract and the form is blocked (no second contract).
* **No application change**: build `NAbe8dl9Q-KBHUV4cMfwm`, fingerprint `d5bfe395…f486` (1060 files) identical before (`63`) and after (`66`). Only the harness (new mode «asistencia», fixtures `real_461_asistencia.sql` and `real_461_inyectar_fallo_asistencia.sql`, failed-request detail logging) and docs changed.
