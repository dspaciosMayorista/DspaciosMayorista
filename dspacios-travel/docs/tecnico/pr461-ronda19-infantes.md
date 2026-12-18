# PR #461 — Round 19, finding R19-1: per-person rounding of mandatory services also when the party has infants

Branch `claude/461-comision-evidencia`. Nothing is staged, committed, pushed, deployed or run against remote SQL. No migration in this round (next free number **375**).

**Correction to earlier reports:** migrations **371, 372 and 373 already passed the owner's TEST postchecks; only 374 is still pending there** (preflight → apply → postcheck, then the code). Earlier documents that called 371–373 "never applied" were wrong and have been corrected.

## 1. Owner decision and defect

The owner confirmed per-person rounding for ALL mandatory per-person services in NEW sales, including parties with infants. `liquidarServiciosPrograma` disabled it whenever `infantes > 0` (the line was rounded on its total), so:

| case (tour, adult cost COP 10,000, MK 20 %, fee 0) | before | after |
|---|---|---|
| 2 adults | 26,000 | 26,000 |
| 2 adults + 1 infant with an EXPLICIT zero tariff | **25,000** (the free infant lowered what the adults pay) | 26,000 |
| 2 adults + 1 infant costing 4,400 | **31,000** | 32,000 (26,000 + 6,000) |

## 2. Fix (`lib/programas/serviciosAdicionales461.ts`)

For every `obligatorio` service in per-person mode: adults and paying children and infants are priced **separately**, each with its applicable tariff, the same duration (`liquidacion`, nights, additional nights) and the programme's per-person price process (`pvpPrograma`: MK and fee once, round up — COP to 1,000, USD to 1):

`venta = pvpPrograma(costoPagan / pagan) × pagan + pvpPrograma(costoInfantes / infantes) × infantes`

* The infant cost is computed with the SAME function as the reservation (`costoServicioContrato`, `paxConSilla = 0`, `numMenoresDeDos = infantes`), so the semantics are unchanged: **explicit 0 = free · explicit > 0 = that tariff · absent (null) = the adult tariff**. Costs are never averaged; `costo` (supplier obligation), `feeBancario` and `ganancia` (partnership base) keep their definitions on the new sale.
* Optional services, group-priced services and the daily assistance (infants do not pay it) keep their rules. Saved contracts are never recomputed. The public tariff is per paying person and does not change (infants are priced apart).
* The contract document with an infant and services falls back to the exact total (the service line covers 3 paying people + 1 infant, so it is not attributable per class); nothing is averaged or invented.

## 3. Tests

* `pruebas/serviciosInfantes461.test.ts` (new, 10). **Failing before** (log `evidencia-461-externa/ronda-19/logs/01_ANTES_pruebas_fallan_codigo_original.log`: 6 fail — actual 25,000 vs 26,000; 31,000 vs 32,000; 38,000 vs 39,000; 49,000 vs 51,000; USD 31 vs 32; additional nights 153,000 vs 154,000) · **passing after** (10/10): zero / nonzero / adult-equivalent (explicit) / absent infant tariff, several infants and paying children, no infants unchanged, COP and USD with fee 3 % and 5 %, mandatory assistance by day (3 nights → 4 days; infant 5,000 × 4), additional nights (5 nights), optional and group services unchanged, profit/partnership on the new sale.
* Real stack (fixtures 46195–46199 in `real_461_publica.sql`; `pvpasist` cases I1–I5, `publica` section K), 2 adults + 1 child + 1 infant, 3 nights, MK 20 %, hand-calculated beforehand:

| case | saved total | services | supplier obligations | commission |
|---|---|---|---|---|
| I1 tour, infant 0 | 2,539,000 | 39,000 | programme 2,300,000 + tour 30,000 | — |
| I2 tour, infant 4,400 | 2,545,000 | 39,000 + 6,000 | programme + tour 34,400 | — |
| I3 tour, infant absent (= adult, tour 80,000) | 2,900,000 | 300,000 + 100,000 | programme + tour 320,000 | — |
| I4 mandatory assistance (infant 5,000 × 4 days) + tour, agency NETO | 2,720,000 → 2,597,200 | 175,000 + 45,000 | programme + assistance 140,000 + tour 34,400 | 100,000 + 22,800 (50 % of the 45,600 profit) |
| I5 fee 3 %, tour 70,000 / infant 30,000 | 2,890,000 | 3 × 91,000 + 39,000 | programme + tour 240,000 | — |

Reservation (`pvpasist`): saved `ventas`, `contrato_items`, `cuentas_por_pagar` / previewed obligations, `aliados_b2b` components, frozen class evidence and the rendered contract (3 widths, link, PDF). Quotation (`publica` §K, anonymous): the screen total, the persisted `precio_venta`, the persisted service line («4 pax»), the document at 3 widths and its PDF.

## 4. Verification

| Check | Result |
|---|---|
| `tsc`, `git diff --check` | 0 errors |
| New unit tests | failing before (6 of 10) → 10/10 after; evidence log kept |
| Full unit suite on the final source | 11,098 tests, the same 28 failures as clean HEAD (none new) |
| React 461 group | 54/54 |
| Final production build | `DFn84R-A1qwt9YvZKjHy_`; source fingerprint `8f2a0ad240d95925cf1560524a0a42b195db50491c7c6bcb42edf08f6b47c7b9` (1072 files) identical before the build, after the build and after the series |
| Real stack on the final build, sequential | `pvpasist` 1,274/0 (I1–I5 reservations; the first attempt failed only in the harness because the infant had no responsible adult linked, trigger `fn_validar_responsable_infante`) · `publica` 572/0 (section K quotations with infant) · `servicios` 645/0 · `cotizaciones` 247/0 · `asistencia` 117/0 · `estructuras` 287/0 |
| Not run in this round | `avisos` and `recursos` (notification and polling code untouched; last verified 72/0 and 66/0 on the round-18 build) |
| Rendered documents | contract PDFs I1–I5 (4–5 pages each) and quotation PDFs K-I1/I2/I3/I5 rasterised; I4 contract page 2 and the K-I2 quotation inspected: single «Paquete Turístico» row (2 adults, 1 child), exact total, services listed as covering 4 passengers |

Evidence outside Git: `C:/Users/Usuario/Documents/DspaciosMayorista/evidencia-461-externa/ronda-19/` (SHA-256 `MANIFIESTO_SHA256.txt`, 337 files; Edge profiles deleted).

## 5. Declared limits

* USD is covered by unit tests (COP in the real stack): the USD reservation path needs the cost TRM flow already verified in earlier rounds.
* A document with an infant and services shows the exact total (no per-class tariffs); the «Servicios incluidos» footnote that cited per-passenger tariffs there was reworded in round 20 (R20-1, see `pr461-ronda20-nota-servicios.md`).
