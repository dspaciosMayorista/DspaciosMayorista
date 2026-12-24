# PR #461 — Round 16: owner Preview rejection (three issues, one correction)

Status: **uncommitted** in worktree `461-fix` (branch `claude/461-comision-evidencia`, HEAD `b9282a6c6`). Nothing staged, committed, pushed, deployed, or run against a remote database.
The previous technical approval (`pr461-resumen-liberacion.md`, build `5VHbX…`) is **withdrawn**; that document keeps the history and points here for the current state.
Evidence lives outside Git: `C:/Users/Usuario/Documents/DspaciosMayorista/evidencia-461-externa/ronda-16/` (SHA-256 manifest in §9).

## 1. What the owner rejected

| # | Owner report | Root cause (reproduced first) |
|---|---|---|
| 1 | The client document suppresses ALL per-person tariffs whenever any service exists. | `presentarPaquetePrograma` received `hayLineasNoAtribuibles = servicioItems.length > 0 || …` and returned the total-only row for any «Servicio · …» line. Reproduced: 5 of 7 new tests failed on HEAD (`logs/01_repro_documento_antes.log`), both owner examples returned `—`. |
| 2 | Configured daily assistance is missing from the public selling tariff. | In «Precio de venta del proveedor» the supplier price carries no assistance; the reservation adds it as a separate service line, but every public surface (listings, «Desde», detail tables, public PDF, ally views) showed only the supplier price. Reproduced on HEAD code (`logs/02_repro_tarifa_publica_HEAD.log`): public 1,000,000 per adult vs quotation 2,010,000 = 1,005,000 per adult. |
| 3 | The anonymous-interest notification is incomplete. | `interes_cotizacion_programa` was not in `TipoAviso`; `textoAviso` fell through to «Nuevo soporte de pago en el contrato COT-…», `hrefDe` built `/dashboard/contratos/<quotation code>` (404), and the claimed-notification path only hydrated `cotizacion_id` for `solicitud_contrato`. The quotation page never showed the interest or the visitor's message. Reproduced: 5 of 6 tests failed on HEAD (`logs/03_repro_aviso_interes_antes.log`). |

## 2. Issue 1 — one «Paquete Turístico» row WITH per-person tariffs

`lib/contrato/paqueteProgramaDocumento.ts`

* New input `servicios: {centavos, pax}[]` (the saved «Servicio · … · N pax» lines). A service is attributed to the classes **only if** it covers exactly the people who pay (adults + children; infants do not pay) and its saved total divides into exact cents among them. Each paying person then carries the same amount (assistance and per-person services charge adults and children alike). Otherwise the presenter still falls back to the exact total (legitimate cases: a service that includes an infant, or a group-priced service whose total does not divide exactly — e.g. USD 79 over 3 people).
* The services stay listed as included («Servicios incluidos»), without their own selling price; the saved total is never altered; nothing is re-priced from today's catalogue.
* NETO: the saved participation in the services' profit (`aliados_b2b.comision_servicios`, new field `comisionServiciosCentavos` of `EvidenciaNetoPrograma`, loaded by `evidenciaNetoPrograma.server.ts`) is split among the classes in proportion to paying people (largest remainder, exact). The programme commission is still allocated by each class's own commissionable base (unchanged, proven against `aliados_b2b.base_comision` and `ventas.comision_b2b`). Per-class amounts must add up to the saved exigible total or the presenter falls back.
* Quotations in NETO now carry the same evidence: `guardarCotizacionPrograma` stores `payload.evidenciaNeto` (server-only; never in `detalle`, never in the client view) and `/cot/[token]` + `/cotizacion/[id]` pass it to the document. Before this round a NETO quotation could only ever show the total.

Owner examples (hand-computed, then compared with persisted data and the rendered row):

| Case | Row |
|---|---|
| 1. PVP, B2C, 2 adults, assistance 1,000/day × 4 days, MK 20 % | 2 adults × **1,005,000** = **2,010,000** |
| 2. NETO, 2 adults + 1 child, same programme | adult **964,500**, child **484,500** = **2,413,500** (programme commission 100,000 + services participation 1,500) |

## 3. Issue 2 — complete public tariff

Single formula, `ventaAsistenciaDiariaPersona` (`lib/calc/programaPrecio.ts`): `pvpPrograma(valorDía × días)` with the programme MK, bank fee and rounding, **once per person**. `lineaAsistenciaDiaria` (the reservation / quotation line) is now exactly that value × the people who pay, so *public tariff × people = amount charged*.

* Applies only to «Precio de venta del proveedor» with a configured assistance value; in the historical NETO modality the assistance is already inside the price and nothing is added.
* No double charge: when the saved services configuration already covers assistance («incluida en el precio base» or an obligatory assistance service) the public tariff does not add it (`programasConAsistenciaCubierta`, same condition the reservation uses; a read failure includes the assistance, the common case, and is reported in `error`).
* Duration: category and hotel + validity use the programme days; departures use the departure nights (`diasAsistencia`); each additional night adds one day in the reservation (hotel tables say so instead of adding an inexact per-night amount).
* New display fields, additive and used **only** for display: `pvpPublico` on `getProgramaDetalle` category/departure prices and on `TablaHotelPvp` base rows; `getProgramasResumen.desde_pvp`, `desdeDobleDetallePrograma` and `desdeDobleHoteles` use them. `pvp` (the programme price without assistance) is unchanged and remains the base of every calculation and of the quotation conciliation («Precio del programa (sin asistencia)» + assistance line = total), so nothing is charged twice.
* Surfaces: public listing and «Desde», public detail tables (category, departure, hotel + validity), public programme PDF, ally views (same pages with a session; ally quotation form shows per-room prices from the public tariff), internal programme list («desde … con fee y asistencia por día») and the editor matrix (new «Tarifa pública» line; the note now says the assistance is added to the public tariff).

### Rounding rule (CONFIRMED by the owner in round 16b)

The previous assistance line rounded the **total** (`pvp(cost × people)`). To make the public per-person tariff and the quotation reconcile for any group size, the rounding is now applied **per person**. Same results whenever the per-person amount already sits on a rounding step (the owner's 2,010,000 example, all hand examples with fee 0); they differ by at most one rounding step per person otherwise. Effects on synthetic fixtures: P8 total 2,073,000 → **2,074,000** (= 2 × 1,037,000), «HOTEL USD + 1 night» 519 → **520**. Historical contracts are untouched (saved totals are never recomputed). Confirmed for NEW sales; saved contracts are never recomputed.

## 4. Issue 3 — anonymous-interest notification

* `TipoAviso` now includes `interes_cotizacion_programa`; `textoAviso` → «Un visitante mostró interés en la cotización COT-…» (bell and browser notification share it); `TIPOS_AVISO_DE_COTIZACION` (interest + contract request) drives server-side `href` (`/dashboard/cotizaciones/<id>`, falling back to the list, never to a contract) and `cotizacion_id` hydration for both **recent** and **newly claimed** notifications with one bounded extra query.
* `/dashboard/cotizaciones/[id]` shows the visitor's interest, timestamp and message (read with the service role after the tenant check; table `cotizacion_programa_intereses` is closed to clients).
* Recipients are unchanged (migration 371: active internal users with permission, own tenant + superadmin); no duplicates (UNIQUE interest per quotation + a second click does nothing). Payment-support and ally contract-request notifications are unchanged and covered by regression checks.

## 5. Tests added or updated

* `pruebas/documentoProgramaServicios461.react.ts` (7), `pruebas/documentoProgramaPaquete461.react.ts` (service expectations updated to the new rule), `pruebas/tarifaPublicaAsistencia461.test.ts` (9), `pruebas/evidenciaNetoCotizacion461.test.ts` (3), `pruebas/avisosInteresCotizacion461.react.ts` (6), `pruebas/feeProgramaPvpProveedor461.test.ts` (per-person rounding). The two new React files are in `test:react:461`.
* Real-stack harness (`supabase/scripts/real_461.mjs`, fixture `real_461_publica.sql`): new modes `publica` and `avisos`, new owner-example cases `O1–O5` in `pvpasist`, and every `fila` expectation of `servicios`/`pvpasist` updated from total-only rows to the hand-computed per-class tariffs.

## 6. Round 16b — owner scope completed after the second rejection

Owner decision CONFIRMED: daily assistance is rounded **per person** and then multiplied, for NEW sales; saved historical contracts are preserved (never recomputed).

### 6.1 NETO + nonzero bank fee + adults and child (migration 374, additive)
* **Why it showed no tariffs:** every saved line already carries the fee, so the commissionable base per class could not be proven against `aliados_b2b.base_comision`.
* **Fix:** for NEW B2B reservations with «Precio de venta del proveedor» the reservation freezes, in `aliados_b2b.evidencia_clases` (jsonb, nullable, CHECK on shape), the exact per-class evidence it liquidated: per passenger line `{tipo, tarifa_centavos (the saved unit price), personas, base_centavos}` plus the commissionable base of the additional nights per class. It is built by `construirEvidenciaClases` (pure) only if every base is verifiable and the parts add up EXACTLY to the saved base (`baseComisionableProveedor`); otherwise nothing is saved. A write failure rolls the whole contract back through the existing incomplete-contract path. Quotations carry the same frozen evidence in `payload.evidenciaNeto.clases/nochesBase` (server-only).
* The presenter uses the frozen evidence as the ONLY source when present (never mixed with today's rule), requires each group's people to match, and still proves the sum against the saved base and commission. Historical rows (NULL) keep the old behaviour: exact total, nothing inferred.
* Migration `20260601000374_aliados_b2b_evidencia_clases.sql` + `preflight_/postcheck_/rollback_374_*.sql` (one query each, last row = verdict; rollback refuses if any frozen evidence exists). **Apply order for TEST: …373 → 374 (preflight → apply → postcheck) → then the code** (the code writes the column when reserving). The runner `real_461.sh` now executes the whole cycle (preflight → apply → postcheck → rollback → preflight → re-apply → postcheck).

### 6.2 Included assistance vs mandatory extra assistance
`asistenciaPublica461.ts` (pure) mirrors what the reservation charges: **included in base** → add nothing; **mandatory extra assistance service** → the reservation does NOT add the daily assistance but adds that service, so the public tariff adds that service's per-person sale price (cost per person at the offer's nights → MK and bank fee once → programme rounding); **neither** → daily assistance. The mandatory service's line is now rounded per person too (assistance category, per-person mode, no infants), so public × people = charged for any group size. Invalid combinations the reservation rejects (included + mandatory, two mandatory) publish no number.
The mandatory service price must be UNIQUE for the offer: per-group pricing, an individual surcharge, a different currency, no supplier, cart-only, no validity, or different prices across the offer's date window (evaluated at the window ends and at every validity boundary inside it) → no number (fail closed).

### 6.3 Fail closed on configuration reads
`cargarConfigAsistenciaPublica` reads `programa_servicios` (one read for all programmes) and, only for programmes with an included/mandatory/unknown row, the same fail-closed loader the reservation uses (`cargarServiciosPrograma`: incomplete catalogue rows, invalid origin, any query error). Any failure → that programme is `no_disponible`: `pvpPublico = null`, `tarifaPublicaNoDisponible`, no «Desde» (listing says «Consultar»), the detail/hotel/PDF/quotation pages show «Las tarifas de este programa no están disponibles por el momento…», never the base price as if complete and never the raw error (only stage + code are logged). Recovery needs no action: the next read succeeds.

### 6.4 Reproductions before fixing
Item 1: the owner example with fee renders `—` (the previous test asserted exactly that fallback). Item 2: with a mandatory assistance service the old helper returned the base price while the quotation charged the service (public × people ≠ total). Item 3: a failed read published `pvp + daily assistance` (a guessed number). All three are now covered by `evidenciaClases461.test.ts`, `documentoProgramaServicios461.react.ts`, `asistenciaPublicaConfig461.test.ts` and the harness cases below.

## 7. Declared limits (nothing hidden)
* Contracts and quotations saved BEFORE migration 374 (and any reservation whose base is not fully verifiable) still show the exact total in NETO with fee + adults and child; nothing is inferred for them.
* Only the ASSISTANCE services enter the public tariff; other obligatory services (e.g. an obligatory tour) are still charged by the reservation but are not part of the public per-person tariff.
* Additional nights: the hotel table warns that each night adds one assistance day instead of adding an inexact per-night amount.
* Services whose total does not divide into exact cents among the paying people, or that include an infant, fall back to the exact total.
* The people-registry notice on anonymous quotations (`personas42 … no_autorizado`) and the bell wrapping the code are not from this round's code.

## 8. Final build and source correspondence
| Item | Value |
|---|---|
| Production build | `LqamVGDH69JW9flYS4hgf` (compiled against gateway port 55461; `41_build_16c.log`). It replaces `MmlqAAeanvaPjTd_z7E8h` after the first real-stack series found that the departures-table banner for the unavailable state was missing on the detail and PDF pages (application change: one `<p data-testid="tarifa-no-disponible">` in two pages). |
| Source fingerprint | `e62ba2e7cbdac4296aeed4fe9e808598a606a71f2c150b2099a9ddcac3ef9800` (1072 files): identical before the build, after the build and after the whole eight-mode series (`40_`, `42_`, `43_`) |
| Migrations | **374 new** (additive). **371–373 already passed the owner's TEST postchecks; only 374 remains pending there** (preflight → apply → postcheck, then the code); next free number 375 |

## 9. Verification state
| Check | Result |
|---|---|
| `tsc` (heap 3.5 GB), `git diff --check` | 0 errors, 0 whitespace errors |
| Unit suite | 11,078 tests, the same 28 failures as clean HEAD (by name) |
| React groups | calendar 43/43, o1o4 45/45, resto 66/66, `461` 54/54, main group 2,186 / 52 failures = clean-HEAD names |
| **Migration 374 on a disposable database** (copy of template `plantilla461n` inside `pg461b`; dropped afterwards) | preflight «LISTA PARA APLICAR 374» → apply → postcheck «374 CORRECTA» → reapply (NOTICE «already exists, skipping») → rollback → preflight «LISTA PARA APLICAR 374» → reapply → postcheck «374 CORRECTA». CHECK rejects a malformed `evidencia_clases` (`aliados_b2b_evidencia_clases_forma`); rollback refuses with «hay filas con evidencia congelada por clase» when evidence exists. The harness repeats the cycle in every `real_461.sh` start («CICLO 374 OK»). |
| **Real stack on build `LqamV…`, eight modes sequentially** | `avisos` 72/72 · `publica` 279/279 · `pvpasist` 972/972 · `servicios` 645/645 · `cotizaciones` 247/247 · `asistencia` 117/117 · `estructuras` 287/287 · `recursos` 66/66 — **0 failures** |
| What the series proves | Owner examples: 2 adults + daily assistance = 2 × 1,005,000 = **2,010,000** (PVP, one «Paquete Turístico» row); NETO + fee 3 % + 2 adults + 1 child = **996,090 / 501,090 = 2,493,270** with the frozen evidence (`evidencia_clases` persisted; the per-class bases add up exactly to the saved commissionable base, e.g. $ 2,000,000 / USD 320.00 / USD 448.00); mandatory extra assistance (O6, `publica` §I R1) vs. included (R2): public price × people = quotation total, no double charge; read failure → «Consultar» + banner «Las tarifas de este programa no están disponibles…», PDF without any amount, no raw error; recovery → full tariff 1,005,000 and «Desde» back; deleted catalogue row → unavailable → restored → 1,050,000; notification: type, text, recipients, message visibility, click-through to the quotation (`avisos` 72/72). |
| Resource bounds (`recursos`) | Bell polling: 0 flow actions and ≤ 1 poll with a broken read for 20 s without touching anything (no retry loop); two tabs open 20 s = 1 poll per tab; preparation ≤ 6 actions; leaving the page lets at most 1–2 in-flight actions finish. Public listing/detail reads the services configuration ONCE for «Precio de venta del proveedor» programmes (≤ 3 with service rows). |
| PDFs | 51 PDFs / 165 pages rasterised and the key ones inspected page by page (contract DTM-0002, quotation C-0004 with the mandatory-assistance line, the unavailable-state PDF, per-class tariff rows in DTM-0013/0014/0016/0018) |

### 9.1 Harness corrections made during the series (nothing in the product)
First series on build `MmlqA…`: 13 expectation failures, 1 product gap. Product gap: banner missing in the departures tables (fixed, hence the rebuild). Expectation errors (corrected, then re-run in full on the final build): the mandatory-assistance obligation id is the catalogue service (46131) and its line carries the catalogue name; the included case lists no service line; the assistance historical case shows per-class tariffs (it has an exact-total fallback only when evidence is missing); the configuration read is exactly 1 for the vendor-PVP modality.

## 10. Evidence (outside Git)
`C:/Users/Usuario/Documents/DspaciosMayorista/evidencia-461-externa/ronda-16b/` — screens, PDFs, `pdf_paginas/`, series logs and `MANIFIESTO_SHA256.txt` (659 files; Edge profiles deleted). Earlier round-16 evidence stays in `ronda-16/`. Docker state: engine recovered by the owner; `pg461b` and its templates preserved; `aiomotor-db` left stopped; no WSL restart.
