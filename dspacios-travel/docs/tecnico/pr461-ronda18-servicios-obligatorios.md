# PR #461 — Round 18, finding R18-1: every mandatory additional service belongs in the public tariff

Branch `claude/461-comision-evidencia`. Nothing is staged, committed, pushed, deployed or run against remote SQL. No migration in this round (next free number stays **375**; 371–373 already passed the owner's TEST postchecks; only **374** is still pending there).

## 1. Finding

For «Precio de venta del proveedor» programmes the public per-person tariff added the mandatory **assistance** (included / mandatory service / daily value) but ignored every other mandatory additional service (tour, transfer, «other»). The quotation and the reservation always charge them, so public price × people ≠ quotation total.

## 2. What the reservation charges (the reference)

`liquidarServiciosPrograma` charges, from the SAVED `programa_servicios` configuration (never from the pricing modality):

| origin | charged |
|---|---|
| `incluido_en_precio_base` | nothing (already inside the base price; blocks a duplicate) |
| `opcional` | only if the buyer selects it |
| `obligatorio` | always — assistance replaces the daily assistance; any other category is an extra line |
| none of the above, daily value set | daily assistance (per person, rounded per person, owner-confirmed round 16b) |

## 3. Fix

* `lib/programas/asistenciaPublica461.ts` — `ConfigAsistenciaPublica` now carries `otros`: every mandatory service that is not assistance (`ServicioObligatorioPublico`). `ventaAsistenciaPublicaPersona` sums: assistance part (included 0 / mandatory service / daily) + the per-person sale price of each `otros` service. MK and fee are applied once per service (`ventaPersonaDeCosto`). Included-in-base and optional services are ignored. **Fail closed:** if ANY mandatory service has no unique per-person price (group pricing, individual surcharge, different currency, no supplier, cart-only, no validity, different prices across the offer's dates) the whole offer returns `null` → `pvpPublico = null`, `tarifaPublicaNoDisponible`, «Consultar» in listings, the existing unavailable banner on detail/PDF; never a partial number. A missing catalogue row or missing tariffs (`clasificarAsistenciaPublica`) is `no_disponible`.
* `lib/programas/serviciosAdicionales461.ts` — the **per-person rounding** (round 16b, assistance only) now applies to every mandatory per-person service without infants: venta(one person) × people who pay. Without it a tour of 10,000 net (12,500 → 13,000 per person) charged 25,000 for two people while the public tariff said 26,000. Optional and group-priced services keep their line rounding. **Owner decision to confirm:** this extends the confirmed per-person rounding from assistance to mandatory tours/transfers for NEW sales (saved contracts are never recomputed).
* `lib/programas/precioReserva57.ts` — hotel + validity tables: `serviciosObligatoriosPorNocheAdicional` (a mandatory service liquidated per night/day is added again by every additional night) and both inclusion notes are suppressed when the tariff is unavailable. `app/tarifario/programa/[id]/EstanciaHotelesFicha.tsx` shows the new note (`data-testid="nota-servicios-noches"`).
* `app/tarifario/programa/[id]/page.tsx`, `.../doc/page.tsx` — the unavailable banner is also shown above the departures table (found by the real stack).
* All callers (`getProgramasResumen`, `getProgramaDetalle`, hotel tables, internal list, `estanciaHotelDatos88`) already share these helpers, so listing «Desde», detail, public PDF, ally views and the quotation form need no further change.

## 4. Behaviour matrix (MK 20 %, fee 0, daily assistance 1,000, base double 1,000,000 / child 500,000)

| case | public double / child | quotation 2 adults (persisted `precio_venta`) |
|---|---|---|
| tour alone (80,000 net → 100,000) — salida (3 nights) | 1,104,000 / 604,000 | 2,208,000 = tour 200,000 + daily assistance 8,000 + base 2,000,000 |
| tour alone — category / hotel (4 days) | 1,105,000 / 605,000 | 2,210,000 |
| tour + mandatory assistance service (50,000) — all three | 1,150,000 / 650,000 | 2,300,000 (daily assistance NOT added) |
| tour + assistance included in base | 1,100,000 / 600,000 (tour only; unit test, not in the real-stack fixtures) | tour only |
| mandatory group-priced service («Transporte privado») | **Consultar** / unavailable banner; PDF without amounts | not offered: the form shows the unavailable state and no quotation is saved (fail closed) |
| optional / included tour | not added | not charged unless selected |

## 5. Tests

* `pruebas/serviciosObligatoriosPublicos461.test.ts` (new, 10): tour alone, tour + mandatory assistance, tour + included assistance, optional/included ignored, two tours, group → unavailable (also next to a per-person assistance), individual surcharge / other currency / no supplier → unavailable, category structure (detail + «Desde»), hotel + validity table (double, child, «Desde», unavailable, per-night note, note suppression), pure resolution. Public × people − base = quotation total is asserted for 1…7 people.
* Real stack (`real_461_publica.sql` ronda 18 fixtures 46180–46188 and `real_461.mjs` `publica` section J): the three structures × {tour alone, tour + assistance, group-priced}: listing, detail at three widths, public PDF (every page), anonymous quotation (persisted total, persisted service lines, rendered document and quotation PDF). Group-priced: «Consultar», banner, no partial amount, no technical text, quotation not saved.

## 6. Verification

| Check | Result |
|---|---|
| `tsc`, `git diff --check` | 0 errors |
| Unit suite on the final source | 11,088 tests, 28 failures = the same 28 names as clean HEAD (none new); 10 new tests pass |
| React groups | calendar 43/43, o1o4 45/45, resto 66/66, `461` 54/54 (re-run on the final source), main group 2,186 / 52 failures = clean-HEAD names |
| Final production build | `MOfJMqe-6xYt4KnWHrX0j`; source fingerprint `17ec3bac232c8049f34c6b0b765c66d04e1a9a322ae1d12a10cfec71de3368ea` (1072 files) identical before the build, after the build and after the whole series |
| Real stack on the FINAL build `MOfJMqe-6xYt4KnWHrX0j`, eight modes sequentially | `publica` 524 · `pvpasist` 972 · `servicios` 645 · `cotizaciones` 247 · `asistencia` 117 · `estructuras` 287 · `recursos` 66 · `avisos` 72 — **0 failures**. The first pass stopped after `cotizaciones` because the Docker engine hung during that run teardown (`logs/51_docker_colgado_en_cierre.txt`); once the engine answered again the four missing modes were run on the same build and the source fingerprint was re-checked after the series (identical). |
| Real stack on the PREVIOUS build `vzy_b-AYDmqqZGWry4ftf` (differs from the final one only by hiding two inclusion notes in the unavailable hotel state) | all eight modes 0 failures: `publica` 524 (the first run found 9 harness-only failures in the listing-card slicing, fixed in the harness), `pvpasist` 972, `servicios` 645, `cotizaciones` 247, `asistencia` 117, `estructuras` 287, `recursos` 66, `avisos` 72 (first attempt failed before starting: «source database plantilla461n is being accessed by other users»; repeated once after the template was free) |
| PDFs | the previous series' 41 PDFs rasterised and the key pages inspected (quotation with tour + daily assistance, hotel PDF with tour + mandatory assistance, hotel PDF in the group-priced unavailable state, listing, detail) |

Defect found by the real stack and fixed: in the hotel table of an unavailable programme the note «La tarifa de la estancia incluye la asistencia…» was still shown; now both inclusion notes are suppressed when the tariff is unavailable (unit-tested; the final build contains it).

Evidence outside Git: `C:/Users/Usuario/Documents/DspaciosMayorista/evidencia-461-externa/ronda-18/` (SHA-256 manifest `MANIFIESTO_SHA256.txt`, 665 files, Edge profiles deleted; the superseded first series is kept in `primera_serie_build_vzy_SUPERADA/`).

## 7. Declared limits

* A programme with a group-priced mandatory service cannot be quoted by the visitor or the ally in the web form (unavailable state); an internal reservation computes the exact group price for the actual passengers as before.
* Mandatory services for programmes with infants keep the line-level rounding (infants pay another tariff); the public tariff is per adult / paying child.
* Services liquidated per night/day are priced at the offer's base nights; every additional night adds them again (stated in the table note, detailed in the quotation).
