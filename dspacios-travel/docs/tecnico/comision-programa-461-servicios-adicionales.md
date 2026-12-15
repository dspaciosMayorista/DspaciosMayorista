# PR #461 — Additional services (medical assistance and others) on Program reservations

**Status: round 9 (closed with the bank-fee policy) — implements the business rules CONFIRMED by the owner** (they supersede the provisional round-8 policies: a per-service margin and "services are not commissionable"). No staging, commit, push, remote SQL or deployment. Expected amounts below were calculated by hand BEFORE any test was run; observed results are kept in §5, separate from the expectations.

## 0. Confirmed business rules (owner)

1. **Every selling percentage is a MARGIN**, including bank fees: `price = cost / (1 − margin)`. There is no cost-plus markup anywhere.
2. **Additional services (medical assistance included) use the Program's own MK** and its established selling-price process (`pvpPrograma`: `cost / (1 − pct_mk) / (1 − pct_fee_tarjeta)`, rounded up — COP to the thousand, USD to the dollar). There is **no separate MK per service or per program**. The base supplier selling price is unchanged; the service's selling amount is **added** to the package PVP.
3. **The ally earns 50 % of the additional service's PROFIT, in addition to the base Program commission.** Owner example: cost 100.000 → Program margin 20 % → selling price 125.000 → profit 25.000 → ally 12.500, agency 12.500. 125.000 is added to the PVP; 12.500 is added to the ally commission. **NETO**: the additional commission is deducted from the price the buyer pays. **PVP**: it stays pending. The supplier obligation stays 100.000. The base supplier commission % is **not** applied to the service.
4. **Bank-fee policy (confirmed, round-9 closure): service profit = ROUNDED selling price − supplier cost − bank fee** (fee = rounded selling price × the Program's `pct_fee_tarjeta`). **The rounding surplus belongs to that profit. The ally receives 50 %** of the total service profit, rounded once on the total (COP to the peso, USD to the cent, half up — the same `round(numeric)` rule PostgreSQL applies). Confirmed example: cost 100.000, Program MK 20 %, fee 5 % → selling price rounds to **132.000** → fee **6.600** → profit **25.400** → ally **12.700**.
5. **Currency / provisional-cost workflow is the established one** (migration 236 / `docs/tecnico/carrito-cxp-usd-236.md`): the initial rate entered at contract generation provisions the cost; it is not the final realized result; final profitability follows actual supplier payments and actual customer collections in COP. No parallel conversion system was created.

## 1. Inspection of the existing flows (facts)

* **Packages (tarifario)** already have a mature additional-service pipeline: catalog `servicios_adicionales` (price per person / per group ranges, infant price, vigencias `servicio_temporadas`, settlement per night/day/package, `moneda`, `proveedor_id`, `categoria`), `armado_servicios`, cost via `costoServicioContrato`, one supplier payable per service (`cuentas_por_pagar.servicio_id`, expected obligations while pending — migration 288), cost columns `costo_asistencia` / `costo_receptivo`, and an «included» flag that avoids double charging.
* **Programs had none of it.** `reservarPrograma` had no additional-services input; the only assistance was the program-level `asistencia_medica_dia`.
* **Currency (inspected before writing anything):** migration 236 stores a USD payable with its nominal value + the **cost TRM** + the frozen COP equivalent (one TRM per contract, entered by internal staff — provisional); payments are valued at the TRM of the payment day; **rule H-1 rejects a cost in a currency different from the offer's currency in both directions** (COP cost on a USD offer and USD cost on a COP offer). The realized exchange difference is explicitly **pending (#43)**. **PR #452** is the consolidated delivery (2.501 files); it does **not** change `lib/finanzas/costoTrmCarrito.ts`, `lib/reservar/monedaObligacionesCarrito.ts` or `importeObligacion63.ts`, so there is nothing newer to reuse. Services reuse the hotel-mode path (`decidirTrmCosto`, `equivalenteCopCosto`, the atomic `registrar_financiero_contrato`).
* The customer document already describes services lines («Servicio · …») as included, without prices, when a Program presentation exists (`ServiciosIncluidos`); the presenter already falls back to the exact-total row. No customer-document code change was needed.

## 2. Design

| Piece | Where |
|---|---|
| Configuration per program (explicit source of inclusion) | migration **367** `programa_servicios` (`origen` = `opcional` \| `obligatorio` \| `incluido_en_precio_base`, `modo`). Its `pct_mk` column is the **legacy provisional margin**: it is **preserved untouched and no longer used** |
| Atomic, authorized, per-program-serialized save | migration **368** `programa_guardar_servicios(bigint, jsonb)` (+ internal `programa_servicios_validar`); direct table writes revoked |
| Confirmed-rule persistence + RPCs | migration **369**: `aliados_b2b.comision_programa / base_servicios / pct_participacion_servicios / comision_servicios` (+ CHECK: all four or none; components sum to `comision_valor` ±0,01); the save/validate functions no longer require a margin and never write `pct_mk`; new 13-parameter `programa_crear_venta_b2b_atomica` and 11-parameter `registrar_comision_b2b_programa` (the 361 functions stay callable by the previous code) |
| Pure engine | `lib/programas/serviciosAdicionales461.ts` — reuses `resolverTarifaServicio`, `costoServicioContrato` and **`pvpPrograma`** (Program MK + fee, margin); profit = selling − cost − bank fee; ally participation = 50 % of the profit, rounded |
| Reads (fail closed on ANY error) | `lib/programas/serviciosAdicionalesDatos461.ts` |
| Obligations / costs / items | `lib/programas/obligacionesServicios461.ts` (one payable per service with ITS supplier and `servicio_id`) |
| Commission with two bases | `lib/programas/comisionB2BPrograma.ts` (`conParticipacionServicios`) and `lib/reservar/comisionProgramaReserva.ts` |
| Reservation | `reservarProgramaInterno`: services after the base price, **added** to the total, checked before numbering; NETO price = total PVP − **total** commission; atomic financial write in all three structures |
| Terms preview (internal) | `TerminosB2BAsistido`: program commission (with its base), services' profit, ally participation (50 %), total |
| Editor / reservation form | «Servicios adicionales» tab (no margin field; notice when a legacy margin exists) and block in the reservation form |

Rules enforced (fail closed, each with a regression):
1. **The base price is never touched** by a selected service.
2. **Two commission bases are never mixed**: the base Program commission = commissionable base × supplier % × B2B share (unchanged); the service participation = 50 % of the services' **profit**. Persisted separately (`base_comision` + `comision_programa`, `base_servicios` + `pct_participacion_servicios` + `comision_servicios`); `comision_valor` = the total consumed by existing code (portal, resolver, documents, NETO price).
3. **Cost, supplier and commission are separate**: the supplier obligation of a service is its cost; the program supplier's commission % is never applied to it.
4. **Inclusion source is saved configuration**: an `incluido_en_precio_base` row (or, in the historical NET modality, the program's own `asistencia_medica_dia > 0`) blocks a second assistance.
5. **Currency**: a service must be in the Program currency; otherwise it is rejected with «no hay una regla de conversión definida…» (reported gap, not invented).
6. Mandatory services are added by the server; unknown / repeated / included ids are rejected.

## 3. Business definitions: confirmed vs. still MISSING (reported, not invented)

| Topic | Status |
|---|---|
| Selling price of a service | **Confirmed**: Program MK + fee, margin convention |
| Ally commission on services | **Confirmed**: 50 % of the service profit, in addition to the base commission; NETO deducted / PVP pending |
| Bank fee inside the profit base | **Confirmed**: profit = rounded selling price − cost − bank fee; the rounding surplus is profit; ally 50 % (§0.4). Verified with NONZERO fees in the real flow (F1–F4 below). |
| Service in a currency different from the Program | **Missing rule.** Rejected (consistent with H-1). No conversion was invented. |
| Realized exchange difference / final profitability | **Pending (#43)**, as documented for migration 236 |
| Program-level per-day assistance in «Supplier selling price» | Still ignored (no inferred inclusion): configure it as an additional service |
| Ally portal | Cannot reserve a Program or choose services (observed, §6) |
| Services whose tariff depends on transfer scope or time slots | Sold only from the cart (existing rule); rejected here |

## 4. Acceptance matrix — expected amounts (calculated by hand before running anything)

Synthetic data: «Supplier selling price» program, 1 double room + 1 child (3 seated passengers), 3 nights (4 days), **Program MK 20 %, fee 0**, ally share of the supplier commission 50 %. Services (vigencia «Vig 2027»): assistance COP 10.000 per person per day (infant 5.000); tour COP 80.000 per person per package; transport by group (1–2 pax 200.000, 3–4 pax 300.000); assistance USD 5 per person per day; **owner-example service: group 1–4 pax, COP 100.000**.

| Item | Hand calculation | Result |
|---|---|---|
| Owner example | cost 100.000; 100.000 / 0,8 = 125.000; profit 25.000; ally 50 % = **12.500**; agency 12.500 | sale **125.000** |
| Assistance (3 pax, 4 days) | cost 10.000 × 3 × 4 = 120.000 → 150.000; profit 30.000 → ally **15.000** | sale **150.000** |
| Tour (3 pax) | cost 240.000 → 300.000; profit 60.000 → ally **30.000** | sale **300.000** |
| Transport by group (3 pax → 3–4) | cost 300.000 → 375.000 (not 400.000: Program MK 20 %, no own margin) | sale **375.000** |
| Assistance with 1 infant | (10.000 × 3 + 5.000) × 4 = 140.000 → 175.000 | 175.000 |
| Assistance, hotel + 2 extra nights (6 days) | 180.000 → 225.000; profit 45.000 → ally **22.500** | 225.000 |
| Assistance USD (3 pax, 4 days) | 5 × 3 × 4 = 60 → 75; profit 15 → ally **7,50** | **USD 75** |
| Rounding | cost 100.001 → 126.000 (round up to the thousand) | — |
| Base program | 2 × 1.000.000 + 500.000 | **2.500.000** (unchanged) |
| Base commission | commissionable base 2.000.000 (rule «tariff − 20 %») × 10 % × 50 % | **100.000** (program) |

| # | Structure · channel | Total PVP | Ally commission (program + services = total) | Buyer pays (NETO) / state | Cost columns | Obligations |
|---|---|---|---|---|---|---|
| S1 | Departure · direct · + assistance | 2.650.000 | — | 2.650.000 | assistance 120.000 · receptivo 2.300.000 | 2.300.000 + 120.000 |
| S2 | Departure · direct · + tour | 2.800.000 | — | 2.800.000 | 0 · 2.540.000 | 2.300.000 + 240.000 |
| S3 | Departure · direct · + assistance + tour | 2.950.000 | — | 2.950.000 | 120.000 · 2.540.000 | 2.300.000 + 120.000 + 240.000 |
| S4 | Departure · agency NETO · + assistance | 2.650.000 | 100.000 + 15.000 = **115.000** | **2.535.000** (commission already deducted) | 120.000 · 2.300.000 | 2.300.000 + 120.000 |
| S5 | Departure · freelance PVP · + assistance + tour | 2.950.000 | 100.000 + 45.000 = **145.000** | 2.950.000; commission **pending** | 120.000 · 2.540.000 | 2.300.000 + 120.000 + 240.000 |
| S6 | Hotel + validity, 2 extra nights · agency NETO · + assistance (6 days) | 3.225.000 | 120.000 + 22.500 = **142.500** (base 2.400.000) | **3.082.500** | 180.000 · 2.760.000 | 2.760.000 + 180.000 (expected while pending; identical real ones after confirmation) |
| S7 | Category, historical NET · direct · + assistance | 2.650.000 | — | 2.650.000 | 120.000 · 2.000.000 | 2.000.000 + 120.000 |
| S8 | Category, assistance **explicitly included in the base** + tour | 2.800.000 | — | — | no assistance cost/obligation | no assistance obligation |
| S9 | Departure with a **mandatory** tour, nothing ticked | 2.800.000 | — | 2.800.000 | — · 2.540.000 | 2.300.000 + 240.000 |
| S10 | Hotel USD · direct · + assistance USD | USD 2.575 | — | USD 2.575 | 60 · 2.300 | USD 2.300 + 60 (COP equivalents at cost TRM 4.100) |
| **S11** | **OWNER EXAMPLE** · Departure · agency NETO · + service 100.000 | **2.625.000** | 100.000 + 12.500 = **112.500** | **2.512.500** | receptivo 2.300.000 + 100.000 | program **2.300.000** + service **100.000** (type «otro») |
| **S11b** | Owner example · freelance PVP | 2.625.000 | **112.500**, pending | 2.625.000 | same | same |
| S12 | Category with fixed non-commissionable amount · agency NETO · + tour | 2.800.000 | 110.000 + 30.000 = **140.000** (base 2.200.000) | **2.660.000** | 0 · 2.520.000 | 2.280.000 + 240.000 |
| S13 | Hotel USD · agency NETO · + assistance USD | USD 2.575 | 100 + 7,50 = **USD 107,50** | **USD 2.467,50** | 60 · 2.300 | USD 2.300 + 60 |
| R1 | Assistance already included in the base + a second assistance | rejected before numbering | — | — | none | none |
| R2 | COP service on a USD program | rejected (no conversion rule) | — | — | none | none |
| R3 | Failure registering the assistance obligation | contract rolled back: no sale, items, obligations, passengers or commission | — | — | none | none |

Documents (all cases): **one** «Paquete Turístico…» item with adults/children once, tariffs «—» and the **exact saved total** (the buyer-payable total in NETO); services described as included **without** their own price; no technical rows; no «Ajuste por redondeo»; desktop 1440 / intermediate 820 / true mobile 390 and PDF.

### 4.1 NONZERO bank fee — expected amounts (calculated by hand BEFORE any run; Program MK 20 %, fee 5 %)

Fixture programs (disposable DB only): **46140** = copy of the departure COP program with fee 5 %; **46141** = copy of the hotel + validity USD program with fee 5 %. New USD service 46137 (group 1–4 pax, cost 17,65).

| Item | Hand calculation | Result |
|---|---|---|
| Owner example (COP) | 100.000 / 0,8 = 125.000; / 0,95 = 131.578,95 → round up to the thousand = **132.000**; fee 132.000 × 5 % = **6.600**; profit 132.000 − 100.000 − 6.600 = **25.400**; ally 50 % = **12.700** | sale 132.000 |
| Assistance COP (cost 120.000) | 150.000 → 157.894,74 → **158.000**; fee 7.900; profit **30.100** | sale 158.000 |
| Tour COP (cost 240.000) | 300.000 → 315.789,47 → **316.000**; fee 15.800; profit **60.200** | sale 316.000 |
| Assistance USD (cost 60) | 75 → 78,95 → **79**; fee 3,95; profit 79 − 60 − 3,95 = **15,05**; ally 7,525 → half up → **7,53** | sale USD 79 |
| USD service with cents (cost 17,65) | 22,0625 → 23,22 → **24**; fee 1,20; profit 24 − 17,65 − 1,20 = **5,15** | sale USD 24 |
| Base Program price and commission | supplier selling price 2 × 1.000.000 + 500.000 = 2.500.000 (USD 2.500); commissionable base 2.000.000 (USD 2.000) × 10 % × 50 % = 100.000 (USD 100) | **unchanged by the fee** |

| # | Structure · channel | Total PVP | Ally commission (program + services) | Buyer pays / state | Cost columns | Obligations |
|---|---|---|---|---|---|---|
| F1 | Departure COP · agency NETO · + owner service | 2.500.000 + 132.000 = **2.632.000** | 100.000 + 12.700 = **112.700** (service profit 25.400) | **2.519.300** (NETO) · then confirmed | receptivo 2.300.000 + 100.000 | program 2.300.000 + service 100.000 (type «otro») |
| F2 | Departure COP · freelance PVP · + assistance + tour | 2.500.000 + 158.000 + 316.000 = **2.974.000** | 100.000 + 45.150 = **145.150** (profit 30.100 + 60.200 = 90.300; 50 % = 45.150) | **2.974.000**; 145.150 **pending** | assistance 120.000 · receptivo 2.540.000 | 2.300.000 + 120.000 + 240.000 |
| F3 | Hotel USD · agency NETO · + assistance USD | 2.500 + 79 = **USD 2.579** | 100 + **7,53** = **USD 107,53** (profit 15,05) | **USD 2.471,47** · then confirmed | assistance 60 · program 2.300 | USD 2.300 + 60 (COP equivalents at cost TRM 4.100) |
| F4 | Hotel USD · freelance PVP · + assistance + service with cents | 2.500 + 79 + 24 = **USD 2.603** | 100 + **10,10** = **USD 110,10** (profit 15,05 + 5,15 = 20,20; 50 % once on the total) | **USD 2.603**; 110,10 **pending** | assistance 60 · receptivo 2.300 + 17,65 = 2.317,65 | USD 2.300 + 60 + 17,65 |

## 5. Observed results (kept separate from the expectations above)

Final build `R3N96Ka4YckUvtfHqLN65`; source fingerprint `dbe8c7d8a762016a0d93caae1e52e031e681aeb91997503661d43d2eb988b066` (1060 files) **identical before** (`evidencia-461/54_…`) **and after** (`56_…`) the series. Real GoTrue + PostgREST + `next start` + Edge on disposable copies; owner TEST data untouched. Evidence directories `evidencia-461/r9-*` (earlier round directories are not evidence for this round). The series was run in the foreground one run at a time after the background reaper stopped two background runs (nothing was restarted automatically).

| Check | Observed |
|---|---|
| Pure engine (amounts of §4 and §4.1, incl. nonzero fee and exact rounding) | 24/24 |
| Commission with two bases + wiring (`comisionParticipacionServicios461.test.ts`) | 6/6 |
| Read-failure and wiring tests | affected files 121/121 |
| Migration 369 SQL tests (owner example, mismatch rejected, PVP pending, USD, 11-parameter compatibility, invalid inputs, CHECK) | «TEST 369: TODO OK» (8 checks) |
| Save without margin (legacy `pct_mk` and ids preserved, 7 invalid configs rejected, injected failure → identical hash, role `venta` denied) | «TEST 369 (guardado): TODO OK» (5 checks) |
| Concurrency of the save (real parallel sessions) | all 10 checks OK |
| Migration 369 lifecycle (`55_ciclo_migracion_369.txt`) | preflight «LISTA PARA APLICAR» → apply → postcheck «369 CORRECTA» → tests OK → «YA APLICADA» → re-apply OK → rollback → re-apply → rollback **refused** once a commission with components exists |
| Browser `servicios` (`r9-31-servicios`) | **466/466, 0 failures** (a first run had 6 failures: a real display defect — the terms panel rounded USD 107,50 to 108 — fixed and re-run — plus harness format/regex expectations) |
| Injected service-obligation failure (`r9-32`) | **13/13** |
| Structures / editors / document / child / walkthrough | **259 / 115 / 99 / 94 / 80**, 0 failures each |
| Injected passenger failure / without migration 363 | **57 / 61**, 0 failures |
| Portal accounts with real Auth (`r9-33`) | **46/46** |
| Full unit suite | 10.991 tests, 28 failures = the **same 28 names** as the pristine-HEAD baseline (0 new) |
| React suites | calendar 43/43 · main 2.186 (39 failures = same names as the baseline, 0 new) · o1o4 45/45 · resto 66/66 · `test:react:461` 23/23 |

What the browser runs showed (the persisted values equal §4 exactly):
* **S4 / S5 / S6 / S11 / S11b / S12 / S13**: `aliados_b2b` held both bases and the total — e.g. S11: `base_comision` 2.000.000, `comision_programa` 100.000, `base_servicios` 25.000, `pct_participacion_servicios` 0,5, `comision_servicios` 12.500, `comision_valor` **112.500**; status «pagada» in NETO (already deducted) and «pendiente» in PVP. S13 (USD): 100,00 + 7,50 = 107,50.
* **Owner example (S11)**: customer total 2.512.500 (NETO) / 2.625.000 (PVP); the supplier obligations were exactly the program 2.300.000 and the service 100.000; the service cost went to `costo_receptivo` (type «otro»).
* **Screen**: the internal terms panel showed the program commission with its base, the services' profit, the ally participation and the total, separately from the "non-commissionable amount" of the program.
* **Base untouched** in every case; the legacy per-service margin (0,20 / 0,25) stayed untouched after saving from the editor.
* **Document** (`/contrato/[numero]` and `/c/[token]`, 1440 / 820 / 390 and PDF): one «Paquete Turístico…» item with adults/children once, the exact payable total, services without their own price, no rounding row; no horizontal overflow (0 px) at any width.

### 5.1 NONZERO bank fee — real-flow results (round-9 closure)

Build **`8UR0460jCZb5ScLFcagi8`** (rebuilt because the engine changed — see the defect below); source fingerprint `bd89214a8a96bf85e201914e841a887af803cec339418c846c4856a26a2dd409` (1060 files) **identical before** (`evidencia-461/60`) **and after** (`61`) the runs. Evidence: `r9-34-fee-bancario` (**185/185, 0 failures**: preview, actual form submission, saved commission components, obligations, confirmation, documents at 1440 / 820 / 390 and PDF), `r9-35-servicios-tras-fee` (the whole services mode repeated on the final build: **468/468, 0 failures**).

| Case | Preview on screen | Persisted (matches §4.1 to the cent) |
|---|---|---|
| F1 | service 132.000; program commission 100.000 (base 2.000.000) + participation 12.700 on profit 25.400; total 112.700 | `ventas.precio_venta` 2.519.300, `comision_b2b` 112.700; `aliados_b2b`: base 2.000.000, `comision_programa` 100.000, `base_servicios` 25.400, 0,5, `comision_servicios` 12.700, total 112.700, status «pagada» (deducted); obligations program 2.300.000 + service 100.000 (46136); **confirmation**: the same two real obligations (no duplicates), price and components unchanged |
| F2 | services 158.000 and 316.000; participation 45.150 on 90.300; total 145.150 | price 2.974.000, commission 145.150 «pendiente»; costs 120.000 / 2.540.000; three obligations with their own supplier and `servicio_id` |
| F3 | service USD 79; participation USD 7,53 on 15,05; total USD 107,53 | price USD 2.471,47; `comision_servicios` 7,53 (half-cent rounded **up**, agreeing with PostgreSQL); obligations USD 2.300 + 60 with COP equivalents at 4.100; **confirmed** with unchanged price and components |
| F4 | services USD 79 and 24; participation USD 10,10 on 20,20; total USD 110,10 | price USD 2.603; commission USD 110,10 «pendiente»; obligations USD 2.300 + 60 + **17,65** (46137, COP equivalent 72.365) |

* **Base Program price and commission unchanged** in every case: the saved base items sum to 2.500.000 (USD 2.500); the service items sum to the PVP total − base; `base_comision` 2.000.000 / USD 2.000 and `comision_programa` 100.000 / USD 100 are identical to the fee-0 cases.
* **Customer document** (`/contrato/[numero]` and `/c/[token]`, 1440 / 820 / 390 and PDF for F1 and F3): ONE «Paquete Turístico…» item with adults/children once, tariffs «—», the exact payable total (e.g. «USD $2,471.47»), services described as included without their own price, no rounding row, 0 px horizontal overflow.

**Defect found and fixed by this closure (real, not cosmetic).** The engine rounded the ally participation with binary `Math.round`, while the database rounds exact decimals: a service profit of USD 4,35 → 50 % = 2,175 gave **2,17 in the engine and 2,18 in PostgreSQL**, so the atomic RPC would have rejected that reservation as «importe confirmado distinto». The fee, profit and participation now use the system's exact-decimal rounding (`redondearDecimalExacto` / `redondearComisionOrdinaria`). Regressions: four new engine tests (fee 5 % COP and USD, cents, and the 5,35 → 2,68 / 4,35 → 2,18 cases). The engine-only fee test of the earlier round was not enough to expose this.

Known limits (explicit): services in another currency than the Program are rejected (no conversion rule); realized exchange difference stays #43; the ally portal cannot reserve Programs (§6); the participation is rounded once on the TOTAL service profit (e.g. USD 10,10), not per service (7,53 + 2,58 would be 10,11) — this is how the engine and the RPC both work; tell the owner if per-service rounding is preferred. In the true-mobile document the existing «Condiciones de pago» table is cut at the right edge (observed in the screenshots; the component is not part of this PR and the page itself has 0 px overflow).

## 6. Review accounts and observed portal scope

**Accounts** (script `supabase/scripts/cuentas_portal_revision_461.sql`; non-destructive and idempotent): created only if missing, linked to the existing synthetic allies of the 461 seed; **no account is recreated, no password is reset, no existing row is touched**.

| Email | Role | Tenant | Linked ally | Password (new accounts only) |
|---|---|---|---|---|
| `agencia.461@t461.test` | agencia | mayorista | 46101 «[461] Agencia Aurora» | `Prueba461!` |
| `freelance.461@t461.test` | freelance | mayorista | 46102 «[461] Freelance Brisa» | `Prueba461!` |

Observed (`r9-33-portal`, 46/46, real local Auth): creation then «EXISTE» without changes; an account whose password the reviewer changed is not reset; login 200 / wrong password 400 for both; `/login` lands on `/portal/b2b`.

**Exact portal scope observed** (`alcance_portal_observado.txt`, desktop and true mobile): the ally can open the portal home, quotes, sales, wallet, documents and the **program detail pages** (informational — they showed «No hay comisión B2B configurada…», i.e. the portal does not present the supplier-price commission for these programs). The ally is redirected to `/portal/b2b` when opening `/dashboard/reservar/programa/…` or the product editor: **the portal cannot reserve a Program and cannot choose additional services**. Program reservation with commission and services is an internal-staff flow, which is what the runs above verify. Nothing about ally self-service reservation of Programs is claimed.

## 7. Document acceptance (round-9 closure): assistance summary and mobile payment conditions

### 7.1 «Asistencia Médica» in the summary now agrees with the persisted coverage

**Defect (confirmed, `r9-34-fee-bancario/doc_46141_contrato_movil.png`, DTM-0003):** the summary said «Asistencia Médica: No» while «Servicios incluidos» listed «[461] Asistencia médica USD». **Root cause:** the document reads `ventas.asistencia_medica`, and the Program reservation never wrote it (only the package/cart flows did). Reproduced as «before» evidence on the unfixed build (`r9-36-documento-ANTES-fee`: 25 failures — summary «No» in F2, F3, F4 at every width and in print).

**Rule implemented (no catalog inference, no historical rewrite):** the reservation persists the coverage that applied **to that contract at that moment** in `ventas.asistencia_medica`; the document renders only that stored value.

| Coverage | Persisted when… | Summary |
|---|---|---|
| Added assistance | a selected/mandatory service of category *asistencia* became a line of the contract | **Sí** |
| Assistance included in the base | the saved Program configuration has an «incluido en el precio base» row of category *asistencia*, or — historical NET modality — the Program carries per-day assistance inside its price (the same rule that already prevents double charging) | **Sí** (no extra line, no price) |
| No assistance | none of the above (a tour, or an «otro» service included in the base, is not assistance) | **No** |

* Pure function `coberturaAsistencia` (`lib/programas/serviciosAdicionales461.ts`). Direct sales persist it in the venta INSERT; B2B sales are created by the atomic RPC (it has no such column in its payload), so the value is written right after creation by contract number, and **a failure reverts the whole contract** through the same path as any child table (`_errorHijas`). No migration was needed.
* **Historical contracts are untouched**: a contract without the stored value (null) still renders «No» — nothing is inferred from the current catalog and no row is rewritten. (If the owner wants historical Program contracts with assistance corrected, that needs an explicit, audited data decision.)
* The NET-modality per-day assistance variant and the failure of the coverage write were **initially declared gaps and are now closed with real flows** (§7.4). The explicit «incluido en el precio base» row (S12) is covered in the real flow too.

### 7.2 «Condiciones de pago» on a true-mobile screen

**Measured on the unfixed build (`r9-36`, real Edge at 390 px):** container 318 px, table 520 px (`min-w-[520px]`); «Condición» and «Pago mínimo» (the minimum amount) were outside the visible area. Page overflow was 0 px — that alone proved nothing. Scrolling the container was tested with four inputs: a **finger swipe reaches every column** (scrollLeft 202 px = the maximum), the **horizontal mouse wheel does too**, a programmatic scroll too, but the container is **not keyboard-focusable** and nothing signals that more columns exist. So the content was reachable by touch/mouse but hidden by default, and the key amount was not visible without discovering the swipe.

**Fix (presentation only):** the table no longer forces a minimum width, so the three columns fit 318 px (long component names break instead of widening the table; the minimum amount never splits across lines). The scrolling container stays only as a safety net. Print is unchanged in structure and complete: at a sheet-width viewport (700 px) all cells are inside the container.

### 7.3 Expected values (calculated before running) and observed results

Expected: summary «Sí» for every case with an added assistance (S1, S3, S4, S5, S6, S7, S10, S13, F2, F3, F4) and with assistance included in the base (S12); «No» for the cases without assistance (S2, S9, S11, S11b, F1); never «No» while «Servicios incluidos» lists an assistance; «Condiciones de pago» with **0 clipped cells and content width = container width** at 1440, 820 and 390 px (/contrato and /c) and complete in print/PDF.

| Check | Observed |
|---|---|
| Rebuild (application inputs changed) | build `NAbe8dl9Q-KBHUV4cMfwm`; fingerprint `d5bfe395…f486` (1060 files) identical before (`evidencia-461/62`) and after (`63`); `tsc` exit 0 |
| Fee cases F1–F4 with the new document checks (`r9-37`) | **237/237, 0 failures** (before the fix: 25 failures) |
| Full services mode (`r9-38`) | **616/616, 0 failures**; 46 summary checks (34 «Sí», 12 «No») and 46 «all columns visible» checks across /contrato and /c, plus print |
| Document / structures / child base / walkthrough | **99 / 287 / 94 / 80**, 0 failures each |
| Mobile screenshot after the fix | `r9-37/doc_46141_contrato_movil.png`: «Asistencia Médica: Sí», «Condición» and «Pago mínimo USD $741» visible |
| Print/PDF | summary correct and all payment-condition cells inside the sheet (700 px viewport: 660 px = 660 px); PDFs generated (F1, F3) |
| Regressions | `asistenciaCoberturaPrograma461.test.ts` 8/8 (pure function + wiring incl. the B2B write and its revert); `documentoProgramaPaquete461.react.ts` 23/23 (4 assistance cases + payment-conditions layout); full unit suite 11.003 tests, the same 28 failing names as the HEAD baseline (0 new); React main 2.186 (same 39 names, 0 new), calendar 43/43, o1o4 45/45, resto 66/66, `test:react:461` 28/28 |

The approved fee calculation and its evidence (`r9-34`, `r9-35`, §5.1) are preserved; the new runs re-verified every fee amount (F1–F4 inside `r9-37` and `r9-38`).

### 7.4 Closure of the two declared gaps

#### 7.4.1 Historical NET Program with per-day assistance (real reservation)

Fixture (disposable DB only): Program **46143** = copy of the seed's P1 (COP · departure · historical NET · tariff 1.000.000 + tax 100.000 per person · neto 910.000 · supplier commission 10 % · ally share 0,5 · MK 20 %, fee 0) with **assistance per day 10.000** inside its price; 3 nights; 2 adults in one double room.

Expected values (calculated by hand **before** running; the code under test was not consulted for them):

| Item | Hand calculation | Expected |
|---|---|---|
| Assistance per paying person | 10.000 × 3 days (the departure's nights) | 30.000 |
| Assistance cost the price must cover | 2 × 30.000 | 60.000 |
| Price per person | (910.000 + 30.000) / 0,8 = 1.175.000 (already a whole thousand) | **PVP 2.350.000** |
| Supplier obligation | 2 × 910.000 | **1.820.000** (the per-day assistance has **no separate payable** outside the hotel mode) |
| Commission (agency) | base 2 × (1.000.000 − 100.000) = 1.800.000 × 10 % × 0,5 | **90.000** (assistance does not change the commission base) |
| NET price | 2.350.000 − 90.000 | **2.260.000** |
| Coverage | the Program carries per-day assistance in its price | **Sí** |

Observed (`r9-43-asistencia-neto-historico`, **117/117, 0 failures**; the first run had 6 failures that were only my expectation of the document's row shape — the document correctly showed 2 × 1.175.000 = 2.350.000 instead of «—», corrected and re-run):

* **N1 direct sale**: price 2.350.000, `costo_receptivo` 1.820.000, **no `costo_asistencia`**, one payable «programa» 1.820.000 and none for assistance, 1 item + 2 passengers, no commission, **`ventas.asistencia_medica = true`** (written by the venta INSERT).
* **N2 agency NETO**: price 2.260.000, commission 90.000 (base 1.800.000, «pagada» = already deducted), same cost/obligation, **coverage `true` (written by the post-RPC update)**.
* **Documents** (`/contrato` and `/c`, 1440 / 820 / 390 and print/PDF): summary «Asistencia Médica: Sí»; one «Paquete Turístico…» item; N1 shows adult tariff 1.175.000 and total 2.350.000, N2 shows «—» tariffs and the exact payable total 2.260.000; no technical rows; no overflow; payment conditions fully visible.
* **Observation (existing behavior, not changed):** outside the hotel mode the per-day assistance cost (60.000) is part of the cost the price must cover, but it is **not booked as its own cost or payable** — only the supplier neto (1.820.000) is. The owner may want a decision on that (it is the pre-existing historical NET design).

#### 7.4.2 Injected failure in the new `ventas.asistencia_medica` update

Injection (`real_461_inyectar_fallo_asistencia.sql`, disposable DB only): a trigger that raises **only** when `asistencia_medica` flips from not-true to true — no other `ventas` update is affected. It hits the B2B path (the venta already exists when the coverage is written).

| Run | Observed (all 0 failures) |
|---|---|
| **A — rollback works** (`r9-44`, 69/69) | the reservation does **not** reach the contract page; screen message «No fue posible guardar la reserva. Intenta nuevamente o contacta a soporte.» (actionable, no internals); the server logged the technical stage `error_asistencia_medica_venta`; **no «creado a medias» notice**; row counts of **ventas, aliados_b2b, cuentas_por_pagar, contrato_obligaciones_previstas, contrato_items, contrato_pasajeros, contrato_condiciones, contrato_financiero_pendiente, contrato_resumen_precios are identical before and after**; after removing the injection and resubmitting the SAME form: **exactly one** contract and **one** commission (ventas +1), complete (price 2.260.000, commission 90.000, coverage true, one payable 1.820.000, 1 item, 2 passengers) and a correct document |
| **B — rollback also fails** (`r9-45`, 17/17; migration 363 omitted so the revert RPC does not exist) | the message names the half-made contract (DTM-0001); the on-screen warning says the form cannot be resubmitted and a second contract would be created; the «Generar reserva» button is disabled; a forced second submit (`requestSubmit`) creates nothing; exactly one pending contract remains — **the one named in the warning**, without coverage marked — for staff to review; captures at 1440/820/390. Two aborted requests in the log are the browser cancelling the logo image while the viewport was resized for captures (`ERR_ABORTED`, listed in the log) |

**Hardening of the proof:** in run B the first version of the "half-made contract" check looked at the latest contract by number and matched a seed contract; it now looks up the contract **named in the warning**.

#### 7.4.3 Build and fingerprint

No application input changed: the final build stays `NAbe8dl9Q-KBHUV4cMfwm`; the source fingerprint `d5bfe395…f486` (1060 files) is identical before (`63`) and after (`66`) these runs. Only the harness, fixtures and docs changed.

## 8. Round 10 — bank fee on the supplier selling price, per-day assistance, and the `programa_servicios` read failure

Owner-confirmed rules applied in this round (they **supersede** the round-9 sentence "the base Program price is not touched by the fee" for the supplier-selling-price mode; the round-9 fee cases F1–F4 in `real_461.mjs` (`SOLO_FEE=1`) were produced under that earlier rule and are kept only as history — the current evidence is `r10-*`).

### 8.1 Rules and formulas

| Component | Formula (all percentages are MARGINS) | Source of the figures |
|---|---|---|
| Base (stay, per-person or per-room nights) | `customer price = supplier price / (1 − fee)`, rounded up per unit (USD to the dollar, COP to the thousand). **Program MK is NOT applied.** | `unidadPvpProveedor`, `nocheTarifaConPvpProveedor` |
| Supplier commissionable base, supplier commission, supplier net obligation | from the **original supplier price**, never from the fee-inclusive price | unchanged `calcularNetoPrograma` |
| Daily assistance (General tab) in supplier-selling-price mode | cost = value per person-day × coverage days × paying people; sale = `cost / (1 − MK) / (1 − fee)` rounded up **once**; own obligation with the Program's assistance supplier (`proveedor_asistencia_id`, e.g. ASSISTI); own profit = sale − cost − fee; ally earns 50 % of that profit on top of the base commission | `lineaAsistenciaDiaria` (same engine as additional services) |
| Coverage days | the departure's nights (or the Program's days) **+ 1 per additional night** | `coberturaDiariaAsistencia` |
| Covered people | adults (by room) and children; **infants do not pay and are not covered**; never the hotel's billing unit (a per-room night does not multiply assistance by rooms) | `LiquidacionPrograma.paxCubiertos` |
| No double assistance | not added when the saved configuration already has an assistance «incluido en el precio base», or an active (obligatory/selected) assistance service | `liquidarServiciosPrograma` → `asistenciaDiaria` state |
| Historical NET modality | unchanged: assistance per day stays inside the price (and the existing "no extra assistance service" guard) | `modo_precio_matriz !== "pvp_proveedor"` |

Reconciled breakdown (editor calculator, authorised staff only; `desgloseConciliado461.ts` verifies Σ rows = total): supplier price → bank fee → rounding → assistance cost → MK → assistance fee → assistance rounding → total.

### 8.2 Hand-calculated expectations (before any run)

| Case | Calculation | Result |
|---|---|---|
| A · departure, USD 200, fee 5 %, no assistance | 200 / 0,95 = 210,526… → 211 per person; 2 adults | **422**; supplier obligation 2 × (200 − 16 − 20) = **368**; commissionable base 2 × 160 = **320**; ally commission 320 × 10 % × 50 % = **16**; NETO **406** |
| B · departure, fee 3 %, assistance USD 2 × 3 days × 2 people = 12 | base 200 / 0,97 = 206,19 → 207 → 414; assistance 12 / 0,8 / 0,97 = 15,46 → 16 (fee 0,48; profit 3,52; ally 1,76) | **430**; obligations 368 + ASSISTI 12; commission 16 + 1,76 = **17,76**; NETO **412,24** |
| B4 · same + 1 child | child 100 / 0,97 → 104; assistance 3 × 3 × 2 = 18 → 24; programme obligation 368 + 92 | **542** |
| C · hotel USD per person, assistance 12 / 16 / 20 (0 / 1 / 2 extra nights) | night 40 / 0,97 → 42 per person-night; sales 16 / 21 / 26 | **430 / 519 / 608**; with 2 nights NETO: 22,4 + 2,61 → **582,99** |
| D · hotel COP per room, 1 extra night | base 2 × 1.031.000; room-night 300.000 / 0,97 → 310.000; assistance 10.000 × 4 × 2 = 80.000 → 104.000 | **2.476.000**; obligations 1.840.000 + 276.000 + ASSISTI 80.000 |
| E · assistance already included in the base | daily line not added | **414**, no assistance cost/obligation, coverage «Sí» |

### 8.3 The `programa_servicios` read failure (operaciones.461, «Por salida» + assistance)

* **What the user sees:** «No se pudo leer la configuración de servicios adicionales del programa…» — returned by `cargarServiciosPrograma` (admin client) in **both** `terminosB2BPrograma` (preview) and the reservation; the editor/ficha use the *user* client (RLS) and are not affected.
* **Why it was undiagnosable:** every failing branch returned the same text and the reservation logged `dsv.error` (a string) as the "error", so `registrarErrorTecnico` printed `tipo=exception` with no code. Now each branch returns a `diagnostico {etapa, causa.code}` and both the reservation and `cotizarServiciosPrograma` log `error_lectura_servicios_adicionales:<etapa> codigo=<SQLSTATE>` (stage label + SQLSTATE only: no credentials, no values, no customer data).
* **Root cause found by inspection and reproduced:** migration **367** created `programa_servicios` with `revoke all … from anon, public` and `grant … to authenticated` but **no grant to `service_role`**, while every other recent table-creating migration (300, 301, 304, 316, 318, 319, 322, 324, 325) grants `service_role` explicitly. The admin client therefore depends on the schema's default privileges; where `service_role` does not receive them, the read returns **42501** and the flow fails closed. Reproduced with real GoTrue + PostgREST + supabase-js and the real `operaciones.461` session: `r10-01` (without the fix: 42501, loader fails closed with stage `programa_servicios`) and `r10-02` (with migration **370**: reads OK; the user client already read fine in both).
* **Fix:** migration **370** `grant select on public.programa_servicios to service_role` (read-only; writes remain exclusively through `programa_guardar_servicios`). Rollback and postcheck scripts included. Fail-closed behaviour is unchanged (an error is never turned into "no services").
* **What is NOT proven:** the owner's Preview database is not reachable from here (no remote SQL), so it is **not proven** that 42501 is the exact code it returns. The new log line will show the stage and SQLSTATE on the next attempt; if the code is different, the stage label identifies which of the five reads failed. The failure cannot depend on whether assistance was added (the first read happens before any service exists); a catalogue assistance with no own validity periods also loads correctly (checked in `r10-02`).

### 8.4 Observed results (final build `qOKsflzP64vI6FWdAwfCY`)

| Evidence | Result |
|---|---|
| `r10-03-pvp-asistencia` (real GoTrue + PostgREST + compiled app + Edge, `service_role` WITHOUT default privileges, migration 370 applied) | **404 checks, 0 failures**: A1/A2 (422 / 406, obligation 368, base 320, commission 16), B1–B4 (430 / 412,24 / 430 PVP pending / 542 with a child; obligations 368 + ASSISTI 12 / 18; commission 16 + 1,76), C1–C3 (hotel USD per person: 430 / 519 / 582,99 NETO; assistance 12 / 16 / 20), D1 (hotel COP per room: 2.476.000; assistance 80.000 independent of the room unit), E1 (assistance already included: 414, no assistance line, coverage «Sí»), editor scenario (General 3 % = calculator 3 % before and after saving, with and without reload, 5 % → 530; reservation form 530; reconciled breakdown with cents) and the read-failure negative cases, each now asserting the technical log line (stage + SQLSTATE) |
| `r10-04-regresion-servicios` (existing additional-service flows, default environment) | 621 checks, 0 failures |
| `r10-05-regresion-neto-historico` (historical NET Program with per-day assistance, unchanged) | 117 checks, 0 failures |
| `r10-01` / `r10-02` (permissions with the real clients and the real `operaciones.461` session) | without 370: `service_role` gets 42501 and the loader fails closed with stage `programa_servicios`; with 370: reads OK. `operaciones.461` (RLS) reads the configuration in both; `anon` does not; 368/369 functions: `programa_guardar_servicios` authenticated only, the 13-/11-parameter B2B functions `service_role` only |
| Unit suite | 11.0xx tests; the same 28 pre-existing failing names; 0 new (three wiring tests were updated: error-log shape, 46 rejection points, source window). `feeProgramaPvpProveedor461` (12) and `asistenciaDiariaPvpCableado461` (5) are new; the tests that required the fee to be ignored in supplier-selling-price mode were replaced. React: 2.186 tests, the same 39 pre-existing failing names, 0 new; `test:react:461` 28/28 (expectations moved to the fee-inclusive PVP) |

Defects found by the real flows and fixed in this round: (1) with only the per-day assistance (no configured services) the USD departure form had **no field for the cost exchange rate and no place for the quote error**, so the reservation could never be submitted (`registro_r10_primera_corrida_defecto_TRM_sin_servicios.log`, 10 failures before the fix); (2) the breakdown rows hid cents (fixed, asserted with cents).

**Not reproduced / limits:** the owner's «General 3 % vs preview 0 %» was **not reproduced after saving** (the calculator and General agree before/after save and reload, and the reservation uses the same saved value). What was demonstrably wrong before this round is that, in supplier-selling-price mode, the editor's hotel dialog, category matrix and the reservation ignored the fee entirely (effective 0 %); all three now apply it. The owner's Preview database cannot be inspected from here, so the exact SQLSTATE of the failing read is not proven (see §8.3). Decisions still open for the owner: the participation is rounded once on the total service profit; no conversion rule for services in another currency; per-day assistance in the historical NET modality outside hotel mode is still not booked as its own payable (unchanged historical design).
