# PR #461 — Authoritative release summary (current state)

> **ROUND 16 (current): the technical approval below is WITHDRAWN after the owner rejected the Preview.** Current build `MOfJMqe-6xYt4KnWHrX0j` (round 18, see pr461-ronda18-servicios-obligatorios.md; fingerprint `17ec3bac…368ea`, 1072 files; eight real-stack modes 0 failures; migration 374 added, order 371 → 372 → 373 → 374); what changed, what was verified and what was NOT run on that build: [`pr461-ronda16-rechazo-preview.md`](./pr461-ronda16-rechazo-preview.md). Sections 1, 2 and 5 below describe the earlier build `5VHbX…` and are history; the migration order (371 → 372 → 373) and the limitations of §4 still hold, plus those of round 16 §6.

**This is the single source of truth for what PR #461 delivers, what was verified, what is not, and in which order to apply it.** Every other PR #461 document (`comision-programa-461-verificacion.md`, `comision-programa-461-servicios-adicionales.md`, `guia-dueno-461-comision-programas.md`, `evidencia-461/MANIFIESTO_*.md`) is a **by-round history**: where a sentence there conflicts with this file, this file wins and the older sentence is history. Spanish owner walkthrough: [`guia-dueno-461-comision-programas.md`](./guia-dueno-461-comision-programas.md).

Branch `claude/461-comision-evidencia` (worktree `dspacios-travel/.worktrees/461-fix`), HEAD `b33d3810f`. **Nothing is staged, committed, pushed or deployed. No remote SQL was run. No live mail was sent. No production or shared-TEST data was read or copied.** Migrations 371, 372 and 373 were applied **only** to disposable local databases with synthetic data.

## 1. Final build and source correspondence

| Item | Value |
|---|---|
| Production build | `5VHbXrZtafmIsqPGSeCC0` (compiled against the local gateway port 55461) |
| Source fingerprint (`supabase/scripts/huella_fuente_461.mjs`; app, lib, components, types, styles, public, hooks, utils + config; **not** tests or `supabase/scripts`) | `0e032ce9d2d8d48a17140e3bb6b3f2a108a2e271aff96d3cfdffdd23d24654a1` (1068 files), identical before and after the build and after every run |
| Source changes since that build | none (G1/G2 changed only the verification harness `supabase/scripts/real_461.mjs` and documentation, which the fingerprint does not cover) |
| Migrations of this PR | 355 (or the bootstrap), 360–370 (earlier rounds, see the Spanish guide §1) and **371, 372, 373** (quotation chain, this document §3) |
| Next free migration number | **374** |

Builds mentioned in older documents (`9gDX7K0yC_Syz8ZsrNqQT`, `DXt0wEMEV3S8K0iJJNvui`, `qOKsflzP64vI6FWdAwfCY`, `9W-A2AVf98R1Gxj8qVCA9…`, `B1L0v3UlyBmvUAhf11pgg`, `k5WME4re7JmRp8MTxIOio`, `Ez4hHoiqX9F4MQUrxX0Z8`, `kD80ZD_wjxLlt1pcHi5y_`) are **history**: each was correct for the stage it describes and is not the build to release.

## 2. What the release supports (current behaviour)

| Flow | Who | Supported | Notes |
|---|---|---|---|
| Reservation of a Program with supplier-selling-price commission, in the three pricing structures (category, departure, hotel + validity incl. additional nights), PVP and NETO, COP and USD, adults and children | internal staff (`/dashboard/reservar/programa/[id]`), including «assisted» contracts in the name of an agency or freelance | yes | the ally never creates the contract by themselves |
| Additional services on a Program (assistance of another provider, tours, others) | internal reservation, ally quotation, anonymous quotation | yes | Program MK + bank fee as margin; ally earns 50 % of the service profit on top of the base commission; each service has its own payable to its own provider |
| **Daily assistance** configured at Program level in «Supplier selling price» | all of the above | **yes — charged as its own service** (cost = value per person per day × coverage days × paying people; sale = cost ÷ (1 − MK) ÷ (1 − fee), rounded up once; infants do not pay) | statements in older documents that it is ignored are history (true up to round 9) |
| Program quotation, **anonymous** visitor (`/tarifario/programa/[id]/cotizar`) | public | yes, only for a **published** Program with an assigned destination (enforced server-side, also for direct action calls) | may include configured optional services; interest is registered and the internal users with the permission are notified |
| Program quotation, **ally** (agency or freelance) (`/portal/b2b/programas/[id]/cotizar`) | active ally | yes: chooses PVP (commission pending) or NETO (net deducted), optional services, prepares passengers, shares the link, requests the contract | statements that the portal cannot choose services or quote a Program are history (true up to round 11) |
| Conversion of a quotation into a contract | internal staff | yes: serialized and idempotent (migrations 372/373), double conversion impossible, a half-made claim is recovered after a crash, passengers prepared by the ally are preloaded | goes through the existing reservation gates (price confirmation, B2B commission confirmation, provisional cost TRM, rollback) |
| Quotation document `/cot/[token]` (screen, print, PDF) | anyone with the link | yes: shows «Valor cotizado» (NETO: the net amount to pay, never the PVP), «Válida hasta», «Estado de la cotización» and a status banner; **no** total paid, balance, contract clauses or signatures | converted contract document unchanged |

## 3. Migration order for TEST (all additive; never edit an applied migration)

For a TEST database that already has 355/360–370 applied, the quotation chain is exactly:

| Step | Read-only check BEFORE | Apply | Check AFTER | Rollback (refuses if data exists) |
|---|---|---|---|---|
| 1 | `preflight_371_cotizacion_programa_interes.sql` → last row must read «LISTA PARA APLICAR 371» | `20260601000371_cotizacion_programa_interes.sql` | `postcheck_371_cotizacion_programa_interes.sql` → «371 CORRECTA» | `rollback_371_cotizacion_programa_interes.sql` |
| 2 | `preflight_372_cotizacion_programa_conversion.sql` → «LISTA PARA APLICAR 372» | `20260601000372_cotizacion_programa_conversion.sql` | `postcheck_372_cotizacion_programa_conversion.sql` → «372 CORRECTA» | `rollback_372_cotizacion_programa_conversion.sql` |
| 3 | `preflight_373_cotizacion_programa_reclamo_recuperacion.sql` → «LISTA PARA APLICAR 373» | `20260601000373_cotizacion_programa_reclamo_recuperacion.sql` | `postcheck_373_cotizacion_programa_reclamo_recuperacion.sql` → «373 CORRECTA» | `rollback_373_cotizacion_programa_reclamo_recuperacion.sql` |

**CORRECTION (round 19): 371, 372 and 373 already passed the owner's TEST postchecks; only 374 is still pending in TEST.** Original order 371 → 372 → 373, one at a time, each with its preflight first and its postcheck after; migrations BEFORE the code.** 372 requires 371 and 373 requires 372 (control 1 of each preflight checks it). These three preflights have only two verdicts, «LISTA PARA APLICAR 3xx» and «NO APLICAR 3xx»; «NO APLICAR» because the migration's own table already exists means it was already applied — confirm with its postcheck and skip it; any other failing control means stop and report. Do not deploy the application code before 371–373: the behaviour of the new code on the old schema was **not** tested. Earlier steps (355/bootstrap, 360–370) and their order are in the Spanish guide §1 and are unchanged.

## 4. Known limitations (exact; none is hidden)

1. **Hosted resource cost is not measured.** Everything in §6 is a local measurement with synthetic data; Vercel/Netlify function time and Supabase egress/CPU are estimates only.
2. **Quotation PDFs: 4 of 6 take two pages.** After the print fix the freelance PVP and the historical NET quotations fit on one page; the other four overflow a sheet by 15–67 px, so the payment-data block (`break-inside-avoid`) moves alone to page 2. This is a consequence of content length. **Owner decision pending** (shorten the text or accept two pages).
3. **Services in a currency different from the Program** are rejected (no conversion rule was invented). Realized exchange difference and final profitability stay in #43.
4. **Services whose tariff depends on transfer scope or time slots** are sold only from the cart (existing rule) and are rejected here.
5. **Ally contract-request notifications:** migration 372 replaces the notification block of `solicitar_contrato_cotizacion` originally introduced by 323. Recipients are active internal users in the permitted roles (`superadmin`, `gerencia`, `administracion`, `operaciones`, `venta`) of the quotation's tenant; superadmins are exempt from that tenant filter. It no longer uses `config_solicitudes`. The anonymous-interest function uses the same recipient rule. No further migration or owner decision is needed to align these two paths.
6. **Hotel-and-validity Programs in the ally portal preview** (`cargarComisionProgramaPortal`) still show no commission for that structure (pre-existing, outside this PR).
7. **Numbering gap:** if the database fails after numbering (very rare), the DTM number is consumed without a contract. A rejected attempt (outdated terms, missing base, permissions) does not consume a number (verified).
8. **Idle polling that is NOT part of this PR:** the internal panel's notification bell (`CampanaAvisos`, PR #443) polls every 30 s while the tab is visible and on focus; see §6.
9. **Memory supervisor:** during verification the host's memory supervisor stopped some background jobs (notices preserved verbatim in the manifest). Those are not counted as passes or failures of the application.

## 5. Verification state (final build)

| Check | Result |
|---|---|
| Unit (wiring) tests of the quotation chain | 178/178 |
| `test:react:461` (renders the real components) | 35/35 |
| Migration lifecycle 371 / 372 / 373 on a disposable database (apply, postcheck, races, crash recovery, rollback, refusal with data) | `test_371_ciclo_migracion.sh` 26/26, `test_372_conversion.sh` OK, `test_373_recuperacion.sh` OK (defect reproduced on 371+372 first) |
| Real flow `visibilidad` (R14-1: direct server-action calls against unpublished Programs) | 51/0; the defect was reproduced first with the gate switched off (47 checks / 18 failures) |
| Real flows `cotizaciones`, `servicios`, `pvpasist`, `asistencia` | passed on the builds recorded in the manifest (the pricing flows on `Ez4hHoiqX9F4MQUrxX0Z8`, before the R15-1 document change that only touches the `esCotizacion` + Program branch of the document and one page prop); on `5VHbX…` the quotation flow ran 248 checks, 242 OK, the 6 failures being a single harness assertion (PDF text reader encoding, since fixed and verified offline 22/22) |
| Pre-existing failures at the clean base (not caused by this PR) | unit batch 4 names, full unit 28 names, `test:react` 52 names, `documentoHija75` 1 — identical at HEAD |

## 6. Resource evidence (G1) — local, synthetic, measured

Full method, derivation of the bounds, run history and all per-phase numbers: `comision-programa-461-servicios-adicionales.md` §15. Harness mode `recursos`; production build `5VHbXrZtafmIsqPGSeCC0`; 3 flows × 16 recorded phases; **run 2: 66 checks, 0 failures** (run 1 had 8 failures that were harness criteria, fixed and disclosed in §15); no product defect, no code change, no rebuild.

| Per settled change of the selection | Flow actions | Requests that reached Supabase (local gateway) | Response size |
|---|---|---|---|
| A · anonymous quotation | 1 (services quote) | 8 | ≈ 0.6 KiB |
| B · ally quotation | 2 (services quote + quotation calculation) | 16 | ≈ 1.1 KiB |
| C · internal B2B reservation with services | 2 (services quote + B2B terms) | 17 | ≈ 1.1 KiB |

* **Derived from the effects, then confirmed:** load = 0 actions; 5 toggles in 300 ms = same as one change (debounce); 3 changes 700 ms apart = 3× one change; 45 s idle = 0 flow actions and 0 requests; changing then navigating away leaves no action after the navigation commits (an action already sent before the commit finishes; nothing is retried afterwards).
* **Permanent read error** (services read revoked): same count per change, no retry loop (20 s idle = 0), error shown, **recovery without reloading** after the grant is restored.
* **Two tabs: costs add up, no cross-tab de-duplication** (both tabs change at once: 1 + 1, 2 + 2, 2 + 2); a change in one tab never triggers anything in the other; two idle tabs = 0 flow actions.
* **Only recurring traffic found is not from this PR:** the internal panel bell (`CampanaAvisos`, PR #443) polls every 30 s while visible and on focus, 6 Supabase requests per poll (2 polls in 45 s observed on the internal flow; none on the anonymous and ally pages).
* **Estimates (arithmetic, not observed on a host):** *n* settled changes ≈ 8n / 16n / 17n Supabase requests (A / B / C); a visible internal tab ≈ 720 bell requests per hour.
* **Not measured:** hosted function duration, cold starts and billing units, Supabase egress bytes, database CPU and pooling, hosted latency, concurrent users. These need the hosting dashboards; the per-change read counts above are the input.

## 7. Obsolete claims (history, kept for traceability)

| Claim in an older document | Where | Status |
|---|---|---|
| «Program-level per-day assistance in Supplier selling price — still ignored» | `comision-programa-461-servicios-adicionales.md` §3 | history; superseded by round 10 (§8 of that file) and by §2 above |
| «The ally portal cannot reserve a Program or choose services» | same §3 and §6; `…verificacion.md` | history; the ally quotes Programs and chooses optional services since round 12 (the contract is still created by staff) |
| «Manual quotes / cart do not process Programs» | `…verificacion.md` | history for Program quotations (own flow since round 12); the cart still does not process Programs |
| Builds `9gDX7…`, `DXt0w…`, `qOKsf…`, `9W-A2…`, `B1L0…`, `k5WME…`, `Ez4hH…`, `kD80Z…` as «final» | manifests / servicios-adicionales §8–§14 | history; the release build is `5VHbXrZtafmIsqPGSeCC0` |
| «Quotation document shows total del contrato / pagado / saldo / signatures» | R15-1 finding | fixed (§2) |

## 8. Evidence

Raw outputs, screenshots, PDFs and logs live **outside Git** in `C:/Users/Usuario/Documents/DspaciosMayorista/evidencia-461-externa/ronda-13/` (SHA-256 manifest: `docs/tecnico/evidencia-461/MANIFIESTO_RONDA_13.md`). Evidence already pushed in earlier rounds was not touched. No browser profile, cookie or session is stored.
