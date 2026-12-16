# PR #461 — Additional services (medical assistance and others) on Program reservations

> **CURRENT STATE: see [`pr461-resumen-liberacion.md`](./pr461-resumen-liberacion.md) (authoritative release summary).** This file is the detailed technical record by round. Sections written before round 12 describe the state at THAT round and are history where they conflict with the summary (marked «HISTORY» below): in particular, daily assistance is NOT ignored any more (round 10, §8) and the ally portal DOES quote Programs with optional services (round 12–13, §10–§11).

**Status (as of round 9, history): round 9 (closed with the bank-fee policy) — implements the business rules CONFIRMED by the owner** (they supersede the provisional round-8 policies: a per-service margin and "services are not commissionable"). No staging, commit, push, remote SQL or deployment. Expected amounts below were calculated by hand BEFORE any test was run; observed results are kept in §5, separate from the expectations.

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
| Program-level per-day assistance in «Supplier selling price» | **HISTORY (true only until round 9) — superseded by §8 (round 10):** it is now charged as its own service (cost = per person per day × coverage days × paying people; sale = cost ÷ (1 − MK) ÷ (1 − fee), rounded up once; own obligation with the Program's assistance provider). Not ignored in the current build |
| Ally portal | **HISTORY (true only until round 11) — superseded by §10–§11 (rounds 12–13):** the ally QUOTES a Program in the portal (`/portal/b2b/programas/[id]/cotizar`), chooses the optional services and requests the contract; the contract itself is still created by internal staff from the quotation (the ally does not self-reserve) |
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

Known limits (explicit): services in another currency than the Program are rejected (no conversion rule); realized exchange difference stays #43; the ally portal cannot reserve Programs directly (**HISTORY** for «cannot quote»: since round 12 it quotes, §10; the contract is still created by staff); the participation is rounded once on the TOTAL service profit (e.g. USD 10,10), not per service (7,53 + 2,58 would be 10,11) — this is how the engine and the RPC both work; tell the owner if per-service rounding is preferred. In the true-mobile document the existing «Condiciones de pago» table is cut at the right edge (observed in the screenshots; the component is not part of this PR and the page itself has 0 px overflow).

## 6. Review accounts and observed portal scope

**Accounts** (script `supabase/scripts/cuentas_portal_revision_461.sql`; non-destructive and idempotent): created only if missing, linked to the existing synthetic allies of the 461 seed; **no account is recreated, no password is reset, no existing row is touched**.

| Email | Role | Tenant | Linked ally | Password (new accounts only) |
|---|---|---|---|---|
| `agencia.461@t461.test` | agencia | mayorista | 46101 «[461] Agencia Aurora» | `Prueba461!` |
| `freelance.461@t461.test` | freelance | mayorista | 46102 «[461] Freelance Brisa» | `Prueba461!` |

Observed (`r9-33-portal`, 46/46, real local Auth): creation then «EXISTE» without changes; an account whose password the reviewer changed is not reset; login 200 / wrong password 400 for both; `/login` lands on `/portal/b2b`.

**HISTORY — observed at round 9, before the round-12 quotation flow existed.** **Exact portal scope observed** (`alcance_portal_observado.txt`, desktop and true mobile): the ally can open the portal home, quotes, sales, wallet, documents and the **program detail pages** (informational — they showed «No hay comisión B2B configurada…», i.e. the portal does not present the supplier-price commission for these programs). The ally is redirected to `/portal/b2b` when opening `/dashboard/reservar/programa/…` or the product editor: **the portal cannot reserve a Program and cannot choose additional services**. Program reservation with commission and services is an internal-staff flow, which is what the runs above verify. Nothing about ally self-service reservation of Programs is claimed.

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

## 9. Round 11 — category P8 price display, assistance service dates, role-based «Reservar» door; self-service quotations NOT delivered

### 9.1 Category Program P8 (COP, 4 days / 3 nights, assistance COP 1.000/day, MK 20 %, fee 3 %, supplier tariff 1.000.000)
Expected values (calculated by hand before running): fee-only price 1.000.000 / 0,97 = 1.030.927,8 → **1.031.000** per person (never the unchanged 1.000.000); daily assistance cost 4 days × 1.000 = **4.000 per paying person**; for 2 adults 8.000 → 8.000 / 0,8 / 0,97 = 10.309 → **11.000** (fee 330, profit 2.670, ally 1.335); total **2.073.000** = 2.062.000 base + 11.000 assistance; supplier obligations 1.840.000 (programme, from the original tariff) + 8.000 (ASSISTI); agency NETO commission 80.000 + 1.335 = 81.335 → **1.991.665**.

Observed (`r11-01`, final build): persisted configuration, editor matrix, public listing, internal listing, reservation screen, saved records and documents all agree.
* **Persisted configuration** after saving the General tab with no change and reloading: unchanged (fee 0,03, MK 0,2, assistance 1000, 4 days, supplier 46104). Changing the fee to 4 % and reloading gives 1.042.000 in the matrix; restoring 3 % gives 1.031.000.
* **Matrix label** is now «PVP al cliente (con fee, sin asistencia)» and a note states that the prices do **not** include the daily assistance (cost 4.000 per paying person, added separately with MK and fee).
* **Listings:** the public «desde» (1.031.000) says «no incluye asistencia por día». The internal Programas list used to show «desde (neto)» from the raw `neto` column even for a Program already in supplier-selling-price mode (a stale NET value kept from its previous modality, which can equal the supplier tariff); it now shows «desde (PVP al cliente, con fee, sin asistencia por día)» computed by the same function as the reservation.
* **Reservation form:** a reconciliation block shows «Precio del programa (sin asistencia) + Asistencia médica (2 personas × 4 días) = total»; K1 asserts 2.062.000 + 11.000 = 2.073.000 on screen and in `ventas`.
* **Is the original omission presentation-only?** In the current code the financial records were already correct for P8 (K1/K2 persisted 2.073.000, costo_asistencia 8.000, ASSISTI obligation 8.000, commission components 80.000 + 1.335). The wrong displays came from (a) the internal list reading the legacy `neto` column and (b) labels that did not say whether assistance was included. I could not reproduce a «PVP con fee» equal to the supplier tariff on the final build; if the owner's Preview still shows it, it is running code older than round 10 — to be confirmed after the next deployment (no remote access from here).

### 9.2 Assistance service dates
* The reservation now saves the **real coverage dates** inside the contract line: `Servicio · Asistencia médica · 2027-03-10 → 2027-03-13 · 2 pax` (the format `serviciosDeDocumento` already reads). Daily assistance covers `dias` days from the departure/entry date; each additional night adds one day; a catalogue assistance covers the trip (departure → return, additional nights included).
* A service without its own schedule (tour, transfer, «otro») keeps no dates: the document still says «Por confirmar» (asserted for the tour in S3). Historical contracts are not rewritten (unit-tested: a line saved without dates stays without dates).
* Verified in `/contrato` and `/c` at desktop, intermediate and 390 px, and in print, for departure (B1/B4), hotel per person with 0/1/2 additional nights (C1–C3), hotel per room (D1), category (K1/K2) and the catalogue assistance (S1/S3).

### 9.3 «Reservar» link of a Program (defect confirmed by reading `proxy.ts` and reproduced with real accounts)
Agency/freelance saw the button but `/dashboard/reservar/*` is internal-only. The two public buttons now point to `/tarifario/programa/[id]/reservar`, a server door that redirects by role: internal staff → internal reservation; agency/freelance → `/portal/b2b/programas/[id]`; anyone else → the public Program page. Real-flow results: operaciones → internal route; anonymous → public page; agencia.461 and freelance.461 → portal page, which offers no internal reservation, and typing the internal URL by hand leaves them in `/portal/b2b`. The review accounts come from the existing idempotent script (`cuentas_portal_revision_461.sql`, password not reset for existing accounts).

### 9.4 What was NOT delivered (explicit)
The owner's request also asks for **Program quotations for B2B self-service and anonymous B2C** (saved quotation, customer document, interest/contract request, notifications, conversion). The read-only inspection found that **no Program quotation exists**: `reservarPrograma` creates the contract directly; `cotizaciones` only knows `tipo` tarifario/manual and has no program snapshot; `convertirCotizacion*` only converts hotel/package offers; the portal Program page is read-only; `crm_leads` is internal-only (public flows use `crm_contactos` + `personas_cotizaciones`); the `avisos` CHECK has no «interest in a Program» type. This is a new vertical (migration + server actions + document + portal and public UI + conversion gate + negative/ownership/duplicate/rollback/real-flow evidence) that I did **not** build in this round, and I did not create a parallel quotation system. Proposed reuse design for the next round: new `cotizaciones.tipo = 'programa'` with a `payload.programa` snapshot priced by the same `reservarProgramaInterno` preview body (no writes), `share_token` + `/cot/[token]` for the customer document, `clave_envio`/`huella_envio` duplicate protection, `solicitar_contrato_cotizacion` (323) for the ally request, `avisos` (+ new type) for the public interest, and a dedicated internal conversion door that re-prices and requires explicit reconfirmation. Decisions needed from the owner: which internal role receives anonymous interest (existing `config_solicitudes` recipients?), whether an anonymous quotation may include additional services, and the quotation validity period.

## 10. Round 12 — personalized Program quotations (B2B ally, anonymous B2C, internal) [replaces the «not delivered» note of §9.4]

### 10.1 Reuse map (what was inspected, what is reused, what is new)
| Need | Existing piece reused | New |
|---|---|---|
| Storage | `cotizaciones` (`tipo` has no CHECK → `tipo = 'programa'`, `modo = 'simple'`), `clave_envio`/`huella_envio`/`actor_envio` duplicate protection, `share_token` | none (no schema change for the quotation itself) |
| Customer document | `/cot/[token]` + `ContratoDocumento` (one «Paquete Turístico…» item via `presentarPaquetePrograma`, included services without prices, exact total, branding), NETO shows only `detalle.b2bExterno.netoTotalExigible` | `presentacionPrograma` is also allowed for a quotation whose `venta.tipo_paquete = 'programa'` |
| Pricing | the body of `reservarProgramaInterno` (structure, additional nights, services, daily assistance, B2B commission) run with `vistaPrevia.modoCotizacion` and an already-resolved context; it stops before numbering and writes nothing | `calcularCotizacionPrograma`, `guardarCotizacionPrograma` (server actions that resolve the actor from the session) |
| B2B ownership | `creado_por` (author e-mail) + `payload.b2bAsistido` (`origen: aliado_directo`, frozen ally id), portal list `cargarCotizacionesPortal`, `solicitar_contrato_cotizacion` (323) and its portal button/state | nothing |
| Conversion | the internal reservation form (`reservarPrograma`: price confirmation, B2B commission confirmation, TRM, rollback) | `/dashboard/reservar/programa/[id]?cotizacion=<id>` prefill + explicit reconfirmation when today's price differs; the quotation becomes `convertida` with its contract number |
| Anonymous interest | `avisos` (bell), duplicate pattern | migration **371**: table `cotizacion_programa_intereses` (UNIQUE per quotation), `avisos.tipo` + `interes_cotizacion_programa`, atomic function `cotizacion_programa_registrar_interes` (service role only) |
| People registry | `altaPersonasCotizacion` (provisional capture for anonymous, author stamp when signed in) | called by the new quotation creator |

Not copied or merged from PR #452 (it holds currency-workflow work, not quotations); no parallel quotation/CRM system exists.

### 10.2 Confirmed clarifications applied
1. **Who is notified of an anonymous interest:** active internal users with the permission to handle quotations/sales (`ESCRITURA.ventas`: superadmin, gerencia, administración, operaciones, venta) of the quotation's tenant (superadmin of any). The obsolete fixed e-mail list of `config_solicitudes` is **not** used by the new notice. *(The pre-existing «Solicitar contrato» request of migration 323 still notifies through that list — unchanged; see 10.6.)*
2. **Anonymous B2C may include the configured additional services**, same selection/coverage/pricing rules (the form and the server calculation are the reservation's); nothing about supplier costs, margins or B2B commissions reaches the visitor or the document (asserted on screen and in the document at three widths).
3. **Validity:** the existing rule was located — `resolverVigenciaCotizacion` (`lib/cotizacion/vigencia.ts`), used by the cart quotation: **1 day by default, clipped to the departure date; a past departure is rejected**. It is a code constant, not a configurable parameter. It is reused unchanged; if the owner wants a longer window for Program quotations that is a new business decision (not invented here).

### 10.3 Security model
* The actor is resolved **on the server** from the session (anonymous / active agency or freelance with a linked ally / internal role with sales permission); the browser sends no ally id, tenant or amount. The internal-context shortcut is accepted only together with `modoCotizacion` and stops before numbering.
* Messages that reveal internal configuration (providers, costs, commissions, reads…) are replaced by a fixed message for anonymous and ally actors and logged server-side with the SQLSTATE only.
* The public page quotes only a **published** Program with a destination; the portal page requires an active ally; an unpublished Program, an invented link, an anonymous visit to the portal or to the internal quotation page all fail closed (asserted).
* The database blocks API roles from writing the comparison-only columns (`creado_por_id`, `propietario_id`, `aliado_id`): the first run of the real flow found this (42501); ownership therefore follows the cart convention (author e-mail + frozen ally id).
* Previewing, saving a quotation, requesting asesoría and requesting a contract create **no** `ventas`, `aliados_b2b`, supplier payable, expected obligation, passenger, item, payment or receipt row (table-count fingerprint compared before/after in the real flow).

### 10.4 Acceptance matrix (hand-calculated expectations, executed in `real_461.mjs`, mode `cotizaciones`)
| Case | Expected (calculated before running) | Result |
|---|---|---|
| A · anonymous, category P8 (COP) | 2 adults: 2.062.000 + assistance 11.000 = **2.073.000**; assistance dates 15→18 Mar 2027; no financial rows; interest → one notice per eligible internal user, second click = no duplicate | see 10.5 |
| B · agency, departure USD (46162), NETO | total 430; ally commission 16 + 1,76 = **17,76** → exigible **412,24** (shown to the ally; absent from the customer document); saved to the ally; listed in «Mis cotizaciones»; «Solicitar contrato» → `solicitada`; another ally is rejected by the database (F4602) | see 10.5 |
| C · internal conversion of B | prefilled form, price unchanged → contract 412,24, commission 17,76, assistance cost 12, ASSISTI 12 + programme 368 obligations in the established lifecycle; quotation → `convertida` | see 10.5 |
| D · conversion after the saved price changed | fee 3 % → 4 %: banner «El precio cambió», «Generar reserva» disabled until the explicit confirmation; contract at today's price | see 10.5 |
| E · anonymous, hotel USD, 2 additional nights | **608**; assistance dates 10→14 Mar | see 10.5 |
| F · negatives | anonymous cannot open the internal quotation page or the portal; unpublished Program 404; invented link nothing; expired quotation registers no interest; same `clave_envio` rejected by the index; configuration read broken → no form (fail closed); injected insert failure → actionable message, no row, retry = exactly one | see 10.5 |

### 10.5 Observed results and evidence
See `evidencia-461/MANIFIESTO_RONDAS_10_11.md` and `MANIFIESTO_RONDA_12.md` (locations, SHA-256, results). Screenshots/PDFs are stored outside Git.

### 10.6 Limits and decisions still open (exact cases)
* **Not exercised in a real flow in this round:** a freelance quotation end to end (only the agency; the freelance is covered by the role-door and ownership checks), an anonymous quotation that selects optional catalogue services (the form/engine are the reservation's and covered by earlier real flows), and a quotation of a historical NET Program (the document path for NET Programs is the unchanged one).
* **Ally contract request notifications** use the pre-existing function of migration 323, which notifies the e-mails listed in `config_solicitudes`. The owner's clarification (notify internal users by permission) was applied to the new anonymous-interest notice only; aligning 323 would be a new migration — decision needed.
* **Passengers on conversion:** the internal reservation form still asks for the passenger list (documents, birth dates); the passengers an ally may prepare in the portal (`cotizacion_pasajeros_aliado`) are not pre-loaded into the conversion form.
* **Payment/approval gates:** conversion goes through the existing reservation gates (price confirmation, B2B commission confirmation, provisional cost-TRM, rollback); no payment is required before a contract is created in the existing lifecycle — unchanged.
* **Hosted costs** (Netlify/Vercel function time, Supabase egress) are not measurable locally; local figures are request counts from the harness (see the manifest).

## 11. Round 13 — defects found in round 12 and the remaining functional scope

### 11.1 Defects fixed (cause → fix → proof)
| # | Defect | Fix | Proof |
|---|---|---|---|
| 1 | Migration 371 replaced `avisos_tipo_check` with a fixed list, dropping `cotizacion_publica` and `compra_por_vencer` (and failing if rows of those types existed). | 371 (never applied anywhere, so it is corrected in place) now **rebuilds the CHECK from the current definition**, keeps every admitted type and every type already present in `avisos`, adds only `interes_cotizacion_programa`, is idempotent and aborts without changes if the CHECK has an unexpected shape. `rollback_371` removes only the new type and refuses to run if interests/notices of the new type exist. `preflight_371` control 3 and `postcheck_371` control 6 no longer assume the four-type list. | `supabase/scripts/test_371_ciclo_migracion.sh` — base schema and consolidated schema with existing notices of both types: apply, re-apply, rollback, re-apply, rollback refused with data (26 checks). |
| 2 | `reservarPrograma` accepted `cotizacionProgramaId` and updated the quotation through the service client **after** creating the contract, validating nothing (tenant, actor, saved offer, ally, state, expiry, Program). | New migration **372** `cotizacion_programa_reclamar` (SECURITY DEFINER, `search_path` fixed, service_role only) is called **before numbering**: it locks the quotation row and re-validates under the lock — exists and is a Program quotation, same tenant (superadmin excepted; the answer is identical to «does not exist»), open, not already converted, same Program, not expired, departure not past, and the **saved offer fingerprint** (`huellaOfertaCotizacion461`: Program, structure/departure/hotel, dates, rooms, children, stay, services, ally, PVP/NETO) equals the reservation being made. Page-prefill authorization stays as UX only. | `test_372_conversion.sh` (unrelated id, other tenant, other type, other Program, other offer, expired, past departure, not open: each rejected with **no claim and no quotation change**), real flow block J. |
| 3 | Conversion was «best-effort contract creation followed by linkage». | Claim → create contract with the **claimed identity** (`contrato_uid`) → `cotizacion_programa_cerrar` links quotation and contract (it requires the contract to exist with that identity). One claim per quotation (primary key), 15-minute lease; same session resumes; another session is rejected with «otra sesión está convirtiendo»; an expired claim is taken over **only if no contract exists with the claimed identity**; if the contract exists (link failed), the next attempt **links it instead of creating a second one**. The link is closed **only when the reservation finished successfully** (`vincularCotizacion()` runs right before each successful return); when a later stage fails and the contract is reverted, the claim is released and nothing stays linked; when the contract remains (financial failure, or it could not be reverted) the claim is kept with its identity and the next attempt links that contract instead of creating another. Every error exit between claim and contract releases the claim. The price/terms difference between the saved quotation and today is verified **by the server**: it asks for `reconfirmaCambioCotizacion` equal to the price it just calculated, otherwise it rejects with no contract (the disabled button is only UX). The old best-effort update in `reservarPrograma` was removed. | `test_372_conversion.sh` (two real connections: the second waits on the lock and is rejected; one claim per quotation; replay; repair; release; permissions; rollback) and real flow block J (concurrent session, expired claim takeover, replay, stale read, forced button, injected link failure + retry). |

### 11.2 Functional scope completed
* **Freelance end to end** (real flow G): own commission shown, quotation owned by the freelance, preparation of an additional passenger, contract request, internal conversion.
* **Anonymous quotation with an optional service** (real flow H): same selection/pricing rules as the reservation; the document names the service and never its net cost.
* **Historical NET Program** (real flow I): `modo_precio_matriz = 'neto'`, 2 × 920.000 ÷ 0,80 = 2.300.000.
* **Passengers prepared by the ally are kept and preloaded**: migration 372 widens `cotizacion_pasajeros_aliado_guardar` to quotations of type `programa` (the current definition is reused and only the list of types is extended; `capturaPasajerosAliado` mirrors it); the conversion form preloads them for staff review; they land in `contrato_pasajeros`.
* **CRM linkage for anonymous interest**: reuses the checkout's contact rule (`datosContactoTarifario`, origin «Cotización tarifario (B2C)», `categoria = cliente_final`, 23505 = already exists, code-only logs) with a note linking the quotation; ally quotations never enter the CRM as final clients; a second click creates nothing. There is no CRM follow-up table in the codebase, so the contact record is the whole linkage.
* **Contract-request recipients** follow the already-confirmed permission policy: 372 replaces only the recipient block of `solicitar_contrato_cotizacion` (current definition reused): active internal users with sales permission of the quotation's tenant (superadmin of any). `config_solicitudes.emails` is no longer consulted. Real flow G proves it with the e-mail list **empty** and with a deactivated internal user (no notice).

### 11.3 Migration lifecycle (apply order and rollback)
`preflight_371` → **371** → `postcheck_371` → `preflight_372` → **372** → `postcheck_372`. Rollbacks: `rollback_372` (refuses if conversions exist; restores the 323 recipient block and the previous list of passenger types) before `rollback_371`. Neither migration has been run against any remote database. The next free number is **373**.

### 11.4 Acceptance matrix with observed results — first execution, superseded by §12.1 (real flow `cotizaciones`, build `9W-A2AVf98R1Gxj8qVCA9`; 180 checks, 0 failures — `logs/02c_real_cotizaciones_GHIJ_limpia.log`)
| Case | Expected (calculated before running) | Observed |
|---|---|---|
| A–F (round 12) | as §10.4 | pass |
| G · freelance, 46120 PVP, 2 adults | total 2.000.000; own commission 2.000.000 × 0,80 × 10 % × 50 % = **80.000**; saved to the freelance (`creado_por`, ally 46102, `comisionable`); passenger prepared and saved; contract request notifies exactly the active internal users with permission (e-mail list emptied; a deactivated user gets none); conversion preloads the passenger; contract 2.000.000 / 80.000 / ally 46102; quotation and claim linked to the same contract; passenger in the contract | pass |
| H · anonymous + optional tour (46120) | 2.000.000 + 2 × 80.000 ÷ 0,80 = **2.200.000**; service listed in the quotation; document names the service but not its 80.000 net; no financial rows; interest creates one CRM contact (`cliente_final`, origin B2C) and no duplicate on the second click | pass |
| I · historical NET (46121) | 2 × 920.000 ÷ 0,80 = **2.300.000** | pass |
| J · conversion defence | each rejection leaves **no contract, no claim and an unchanged quotation**, with trigger guards verified active (`tgenabled = 'O'`, `session_replication_role = origin`) before the application is exercised: other Program, other tenant, expired, other offer, discarded, nonexistent id (F4801); concurrent session (claim held by another session); takeover of an expired foreign claim; replay of a converted quotation; stale read (price changed between load and send); forced button without reconfirmation (server rejects); explicit reconfirmation (server accepts only the exact current price); downstream failure after the claim (contract reverted, quotation open, claim released, retry creates exactly one contract); failed linkage (contract created, warning shown, retry creates no second contract and links the orphan) | pass |

### 11.5 Verification outside the browser (first execution; see §12.1 for the final state)
* `npm run test:unit`: current tree 11046 tests / 28 failing; clean baseline `HEAD b33d3810f` (temporary worktree, identical command): 11020 / 28 — **same failing names**. `test:react`: 2186 / 52 in both trees, same set; `test:react:461` 28/28; `test:calendar`, `:o1o4`, `:resto` all pass. The 74-file batch of the previously «unresolved» failures: 4 failing names in both trees, each failing **also alone** (not batch-only) → pre-existing at HEAD. The fifth (`47 puntos de rechazo`) came from this round and was fixed; two identity-inventory guards and a React stub (`registrarInteresCotizacionPrograma`) were also adapted to the new exported actions.
* Production build of that stage `B1L0v3UlyBmvUAhf11pgg` (fingerprint `f967…9a9f`, 1068 files); **superseded by `k5WME4re7JmRp8MTxIOio` (§12.1)**.
* **Real-flow regressions of that stage (superseded by §12.1), executed sequentially on `B1L0v3UlyBmvUAhf11pgg` (source fingerprint identical before and after):** `pvpasist` 546/0, `servicios` 638/0, `asistencia` 117/0 and `cotizaciones` (A–F + G–J) 180/0; none was stopped by the supervisor. Earlier supervisor terminations (task IDs and verbatim notice in the manifest) are not application failures and are not counted as passes.
* Memory: the guard gives no threshold; measured during these runs free memory ≥ 2.78 GB and `vmmemWSL` ≤ 2.91 GB without a termination, so no fixed free-memory requirement can be inferred (samples in `logs/memoria_muestras_real2.csv`). `aiomotor-db` was stopped by the owner and left stopped.

## 12. Round 13 audit follow-up — claim recovery distinguishes active work from a completed orphan (migration 373)

**Finding.** Migration 372 linked any `ventas` header carrying the claimed `contrato_uid` before looking at the lease. Sequence: A inserts the header and pauses before the child writes; B attempts the conversion; A fails and rolls back. B marked the quotation «converted» to A's header, and A's rollback then failed on `cotizaciones_numero_contrato_fkey` — an incomplete contract permanently linked to the quotation (reproduced in `test_373_recuperacion.sh`, phase 1, on 371+372 only).

**Fix (new migration 373, 372 untouched).** `cotizacion_programa_reclamar` now decides in this order: (a) same claim → resume; (b) the holder declared the contract **complete** (`cotizacion_programa_completar`, called by the application after every child write and before the link attempt) and only the link is missing → link now (genuine link-failure recovery, idempotent with the holder's own close); (c) another session's **active lease** → «en curso», header or not; (d) **expired** lease: a header without the completion mark is never linked and never duplicated — the conversion is refused with «revisar el contrato X» (F4812); no header → the claim is taken over. The expired holder is **fenced**: table `cotizacion_programa_contratos_reclamados` keeps every claimed identity and a BEFORE INSERT trigger on `ventas` (F4813) only lets an identity insert its header while it is the current one of the claim; the trigger takes `FOR SHARE` on the claim row, so a takeover and a late insert serialize in both directions (two real-connection races in the test). A displaced holder also fails on `completar`/`cerrar` (F4810). The application links only after the whole reservation succeeded and releases the claim when a later stage reverts the contract.

**Evidence** (manifest, section «FINAL STATE»): see §12.1. `test_373_recuperacion.sh` all OK (including two real-connection races); the real flow covers the paused-holder case N against the real application.

**Limits.** A holder that dies after inserting the header and never declares completion leaves the quotation refused («revisar») until staff reverts or confirms that contract — by design (no guess). The lease is 15 minutes and is not heartbeat-extended; a holder stalled beyond it can still complete its own reservation only if no other session took over (otherwise it is fenced). Migration lifecycle: `preflight_373` → 373 → `postcheck_373`; `rollback_373` refuses with claims registered and restores the 372 function. Next free number: **374**.

### 12.1 Final state and acceptance matrix (authoritative)
Final production build **`k5WME4re7JmRp8MTxIOio`**, migrations 371–373 applied in the synthetic database, source fingerprint `faea7359ab7ed12f938e1f9a4c7dbc04465bcd345df1a501d9e4c430e7254c86` (1068 files) identical before the build, after the build and after every run below. The BEFORE INSERT trigger on `ventas` was active in all of them.

| Area | Expected (calculated before running) | Observed on `k5WME…` |
|---|---|---|
| Pricing, fee on the supplier selling price, daily assistance (`pvpasist`, 3 structures + P8) | hand-calculated PVP, commission and obligations per structure (§8, §9) | **546/0**; 4084 browser requests, 0 failed; gateway 5346 |
| Additional services, obligations per provider, coverage dates, documents (`servicios`) | one obligation per service with its own provider and `servicio_id`; document without costs/margins | **638/0**; 3421 requests, 0 failed; gateway 5138 |
| Quotations A–F, freelance G, anonymous + optional service H, historical NET I, conversion defence J, paused holder N (`cotizaciones`) | §10.4 and §11.4 plus N: B rejected while A's header exists; after A reverts, one complete contract | **182/0**; 3080 requests, 0 failed; gateway 3765 |
| Assistance (`asistencia`) | NET historical assistance unchanged | **117/0** |
| Migration 373 lifecycle | defect reproduced on 371+372; fixed on 373; races; rollback | `test_373_recuperacion.sh` all OK |

Each run verifies persisted `ventas` prices and B2B commissions, `cuentas_por_pagar`/expected obligations, and the rendered customer document (three widths + print). Unit/React suites were not repeated on this source (their scope did not change; the identity, measurement and quotation wiring tests were re-run, 177/177); the last full unit/React comparison against clean `HEAD b33d3810f` (same failing names) is in §11.5. Memory during the final runs: minimum free ≈ 3.71 GB, `vmmemWSL` ≤ 1.26 GB, no supervisor termination. There is no open item for the round-13 scope.

## 13. Codex finding R14-1 — the public-visibility rule is enforced by the server actions

**Finding.** `calcularCotizacionPrograma` and `guardarCotizacionPrograma` ran the pricing body with the service-role client and never applied `programaVisibleEnPublico` (published AND with a fixed destination, the single rule of the public sheet). The page-level `notFound()` is not an authorization boundary: a direct call of the server action quoted and **saved** quotations of unpublished programs. The same hole existed in `cotizarServiciosPrograma` (priced services, callable by anyone).

**Fix.** One server-side gate, `programaVisibleParaCotizar(programaId)` (service-role read, fails closed, same rule), applied **before any calculation or write** to every actor that is not authorized internal staff: in `calcularCotizacionProgramaInterno` (shared by calcular and guardar, so no quotation, person, CRM contact or notice row can be written for a rejected call) and at the top of `cotizarServiciosPrograma` (the internal staff exemption goes through the existing actor resolver). One message for «does not exist», «not published» and «no destination»: *«Este programa no está disponible para cotizar.»* Internal staff keep their draft workflows. The interest action is token-based on an already saved quotation and is unchanged.

**Proof (direct server-action calls).** The real actions are captured from the page (action id and exact body) and replayed over HTTP with each actor's session against the same program in states the page cannot reach. Before the fix (switch-off variant, same source): **47 checks, 18 failures** — anonymous, agency and freelance saved quotations C-0003…C-0012 of unpublished / destination-less / just-unpublished programs. After the fix: **51/0** — all three actors rejected in the three situations with zero rows written in `cotizaciones`, `personas`, `persona_observaciones`, `persona_capturas`, `crm_contactos`, `avisos` and `cotizacion_programa_intereses`; published visible programs still work for the three actors; an anonymous visitor replaying the portal's actions is rejected; staff still prices an unpublished draft. Affected flows re-verified on the final build `Ez4hHoiqX9F4MQUrxX0Z8`: `cotizaciones` 182/0, `pvpasist` 546/0, `servicios` 638/0, `asistencia` 117/0. Evidence (outside Git, checksums) in `MANIFIESTO_RONDA_13.md`, section R14-1; that section is the authoritative final state of the PR.

**Notes.** The harness gateway/auth/rest ports are now overridable (`R461_P_GW/AUTH/REST`) because Windows reserved 54443–54542 after a restart; the final build was compiled against 55461. Unit/React full suites were not repeated (unrelated); the quotation, identity and measurement wiring tests (178) were.

## 14. Codex finding R15-1 — Program quotations are presented as quotations (screen, print and PDF)

**Finding.** The anonymous Program quotation (`/cot/[token]`) rendered the contract document under a «COTIZACIÓN» heading: TOTAL DEL CONTRATO, TOTAL PAGADO, SALDO PENDIENTE, the contract clauses, the «en constancia» line and the signature block.

**Fix (presentation only, no legal text touched).** `ContratoDocumento` already had a quotation mode (`esCotizacion`: «COTIZACIÓN», quotation code, validity). For quotations of Programs (`esCotizacion` and `tipo_paquete = programa`) it now also: (a) replaces *Valores y Pagos* by *Valor de la cotización* with **Valor cotizado** (the NETO exigible for allies, never the PVP), **Válida hasta**, **Estado de la cotización** and currency; (b) replaces the contract status banner by a quotation banner — *vigente* (existing wording «sujeta a disponibilidad y confirmación. No constituye reserva en firme hasta su confirmación»), *vencida*, *convertida en el contrato N* or *descartada* — computed in `app/cot/[token]/page.tsx` from the quotation row (`estadoCotizacion`); (c) does not render the clauses section, the «en constancia» line or the two signature blocks. Payment data, issuer line and footer stay. The actual contract (`esCotizacion` false) and quotations that are not of Programs follow the unchanged code path; `pruebas/cotizacionProgramaPresentacion461.react.ts` (6 tests, added to `test:react:461`) renders the real component and asserts, among other things, that **every clause paragraph, the constancia, the signature labels and the total/paid/balance of a converted contract are still present**.

**Evidence** (outside Git; manifest section R15-1): real flow on build `kD80ZD_wjxLlt1pcHi5y_` — anonymous (A, H, I), agency NETO (B, E) and freelance PVP (G) quotations at 1440/820/390 px, the print medium and the PDF; the converted contract keeps its legal text and balance; the converted quotation reads «convertida en el contrato DTM-0001». All PDF pages (2 per quotation: page 1 the quotation, page 2 payment data and footer) were read page by page with `pdftotext -enc UTF-8`: 24/24, no page carries contract text.

**Honest limits.** In the in-browser run six harness checks failed only because its PDF reader used the default encoding (fixed afterwards); the third, corrected full run was stopped by the memory supervisor before any check and is recorded as interrupted, so the fixed in-browser assertion is proven by the offline pass over the very PDFs of run 2. `pvpasist`, `servicios`, `asistencia`, `visibilidad` and the full unit/React suites were not repeated. `documentoHija75` has one failure that is identical at clean HEAD.

### 14.1 Follow-up — why the payment data and footer were alone on page 2, and what was corrected
Measured on the quotation PDFs (A4, `@page margin: 12mm` → 703 × 1032 px usable): there are **no fixed heights and no forced page breaks**; two things caused the lone page 2. (1) The screen wrapper `min-h-screen bg-gray-100 py-6` also printed — two grey bands and, since `min-h-screen` equals the usable page height and the padding is added on top, a wrapper always taller than a sheet. (2) The last block (payment data + copyright, 141 px) is `break-inside-avoid` and moves whole to the next sheet when less than 141 px remain. **Correction (print-only, Program quotations only, no text shrink, no data hidden):** wrapper `print:min-h-0 print:bg-white print:py-0` and content column `print:space-y-4 print:py-4`. Result on the six PDFs (build `5VHbXrZtafmIsqPGSeCC0`, all 10 pages inspected): the shortest quotations (freelance PVP, historical NET) now fit **one page**; the four longer ones still overflow by 15–67 px and keep the payment block on page 2. **Decision recorded:** the correction was necessary; the remaining two-page layout of longer quotations is a consequence of their length and is left as is pending an owner decision (a tighter rhythm would gain ≈ 20 px for three of them and not enough for the fourth). Offline UTF-8 reading of the six PDFs: 22/22; in the browser run, one harness assertion failed for lack of the UTF-8 flag (applied afterwards, not re-run). Evidence and checksums: manifest section «R15-1 follow-up».

## 15. Release gate G1 — resource evidence of the quotation and reservation forms (local, synthetic)

**What was measured and how.** New harness mode `recursos` in `supabase/scripts/real_461.mjs` (real GoTrue + PostgREST + gateway + the production build `5VHbXrZtafmIsqPGSeCC0` + Edge over CDP, disposable database, synthetic data, Program 46120 published with a fixed destination). For each flow the harness classifies every browser POST that carries a `Next-Action` header by its body (`paxConSilla` → services quote, `claveEnvio` → quotation calculation, `precioConfirmado` → B2B terms, anything else → «other») and reads the gateway log (`GET/DELETE /__log`) per phase; «gateway» = every Auth/REST request that reached the local gateway. In the settled-change, burst, idle, error and two-tab phases the browser sent **only** the action POSTs (observed: browser requests = action count), so the gateway entries there are the server's own Supabase reads for those actions; the load and navigation phases also include page-rendering reads and static assets. Flows: **A** anonymous visitor `/tarifario/programa/46120/cotizar`; **B** ally (agency) `/portal/b2b/programas/46120/cotizar`, PVP; **C** internal staff `/dashboard/reservar/programa/46120`, B2B Agency + PVP + ally «Agencia Aurora». The only service toggled is «[461] Tour a las islas».

**Expected bounds, derived from the effects (before reading the numbers).** `ProgramaReservaForm.tsx` has exactly three data effects; none uses `setInterval`, polling or automatic retry; each is a debounced timer cleared on dependency change and on unmount (`vigente = false; clearTimeout`):

| Effect | Action | Dependency key | Debounce | Runs only when | Flows |
|---|---|---|---|---|---|
| services quote | `cotizarServiciosPrograma` | `claveServicios` | 250 ms | services exist, date and seated pax chosen | A, B, C |
| ally preview | `calcularCotizacionPrograma` | `claveSeleccion`, `claveServicios` | 400 ms | ally quotation mode, modality chosen, date, pax | B |
| B2B terms | `terminosB2BPrograma` | `claveSeleccion` | 350 ms | B2B reservation, ally + modality chosen | C |

Therefore, per **settled** change of the selection: A = 1 action, B = 2, C = 2; a burst of changes faster than the debounce collapses to the same count; load = 0 (the effects need user-chosen state); idle = 0; unmounting before the debounce = 0 and an action already sent finishes with nothing after it; a persistent read error costs the same per change and never retries by itself; changes in two tabs add up (no cross-tab sharing exists in the code, and none was assumed).

**Measured (run 2, 66 checks, 0 failures; Edge; memory sampler min free 1343 MB, no supervisor stop).**

| Phase | A anonymous | B ally | C internal |
|---|---|---|---|
| Load (+3.5 s) — flow actions / gateway requests (page rendering) | 0 / 12 | 0 / 32 | 0 / 35 (+1 panel-bell poll) |
| One settled change — actions / Supabase requests / action response | 1 / 8 / 0.6 KiB | 2 / 16 / 1.1 KiB | 2 / 17 / 1.1 KiB |
| Burst of 5 toggles in 300 ms | 1 / 8 | 2 / 16 | 2 / 17 |
| 3 changes 700 ms apart | 3 / 24 | 6 / 48 | 6 / 51 |
| 45 s idle | 0 / 0 | 0 / 0 | 0 flow actions; 2 bell polls = 12 requests |
| Change then navigate at 60 ms | 0 actions (navigation committed in 112 ms < 250 ms debounce) | 0 (251 ms) | 1 action, sent **before** the navigation committed (295 ms > 250 ms); **0 after** |
| Change, let it fly, navigate | ≤ 1 (observed 1) | ≤ 2 (observed 1) | ≤ 2 (observed 1); 5 s later 0 |
| Services read permanently broken (`revoke select … from service_role`) — one change | 1 action / 4 requests | 2 / 12 | 2 / 13 |
| …20 s idle with the error shown | 0 | 0 | 0 flow actions (1 bell poll) |
| …next change | 1 (no growth, no retry loop) | 2 | 2 |
| Recovery (`grant select`, next change, no page reload) | price reappears, error gone | same | same |
| Two tabs idle 20 s | 0 / 0 | 0 / 0 | 0 flow actions; 1 bell poll in total (≤ 2 allowed) |
| Tab 1 changes | 1 action in tab 1, 0 in tab 2 | 2 / 0 | 2 / 0 |
| **Both tabs change at once** | 1 + 1 = **2** | 2 + 2 = **4** | 2 + 2 = **4** |

**Reading.** Every flow-action count equals the bound derived from the effects; nothing is polled, retried or leaked after navigation. **Two tabs cost the sum of both: there is no cross-tab de-duplication, and none is claimed.** The only recurring traffic found belongs to the internal panel, not to this PR: `CampanaAvisos` (PR #443) polls every 30 s while visible and on focus, 6 server→Supabase requests per poll (`auth/user` ×2, `usuarios` ×2, `avisos` HEAD + GET) — observed on the internal flow only (2 polls in 45 s); the anonymous and ally pages showed none in 45 s.

**Run history (full transparency).** Run 1 (`logs/g1/01_recursos_corrida1.log`): 66 checks, 8 failed, **all from the harness' own criteria, not from the application**: the panel-bell polls (internal flow) were counted as flow actions, and «navigate at 60 ms» was asserted as 0 actions even when the navigation took longer than the debounce. The harness now separates flow actions from bell polls and judges the unmount by the navigation-commit time (assertions changed after seeing run 1; the counts themselves are unchanged between the two runs). Run 2 (`02_recursos_corrida2.log`) is the one reported. **No product defect was found; no application code changed; no rebuild.**

**Separation of what is measured, estimated and unmeasured.**
* **Measured locally (above):** actions, server→Supabase request counts, action response sizes, timing of unmount, error and recovery behaviour, two-tab sums, free memory during the run.
* **Estimated (arithmetic on the measurements, not observed on a host):** a session with *n* settled selection changes costs ≈ n actions / 8n requests (A), 2n / 16n (B), 2n / 17n (C); 20 changes ≈ 20 / 160, 40 / 320, 40 / 340. An internal tab left open and visible makes ≈ 120 bell polls per hour ≈ 720 Supabase requests per hour (30 s interval × 6 requests); with two visible tabs the observed sample (1 poll in 20 s) does not show whether they share a poll, so the worst case is double.
* **Not measured (cannot be measured locally):** hosted function duration, cold starts and billing units (Vercel/Netlify), Supabase egress bytes, database CPU and pooling for the 8–17 reads per change, hosted latency, and any behaviour under concurrent users. The per-change read counts above are the input for those estimates; the unit costs must come from the hosting dashboards.

Evidence (outside Git): `evidencia-461-externa/ronda-13/g1-01-recursos`, `g1-02-recursos` (`recursos_resultados.json`, one record per flow and phase), `logs/g1/` (both run logs and `memoria_muestras.csv`).
