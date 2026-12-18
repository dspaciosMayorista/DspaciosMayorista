# Behavioral and visual acceptance gates

Owner decision: 2026-11-18. Applies to executors and Codex audits, including the current consolidated correction batch. This strengthens evidence quality; it does not authorize unrelated implementation, excessive testing, extra deployments or changes to owner data.

## 1. Define the expected behavior before proving it

- Derive acceptance criteria from the owner's request and preserved decisions, not from the current implementation. Include presentation, supported variants, navigation and state transitions, not only totals.
- Keep a compact matrix in the task note: requirement, representative input/state, independently expected result, actual evidence, status and untested variants. Use hand-calculated examples for money; do not use the same production function as both implementation and expected-value oracle.
- Cover the normal case, a relevant boundary, a rejection and interactions with the nearest affected features. Select meaningful combinations rather than exhaustively multiplying every dimension.
- Never silently exclude a requested variant. Identify a scope conflict or unsupported path before claiming completion. A helper working in Mixta does not establish Dubai support; Booking does not establish table support; person pricing does not establish unit pricing.

## 2. Test behaviors and transitions, not the existence of code

- Source-text/wiring assertions may supplement tests, but cannot prove pricing, permissions, persistence or visible behavior.
- Financial/security changes need a representative real-action/database path with persisted results read back. Keep mocks at external boundaries; do not mock the payment, authorization or pricing rule being proved. Check that real-action launchers resolve real modules and propagate failures.
- Test relevant before/after transitions: pending to confirmed, payment reversed, minimum already satisfied, changed promotion dates, stale form, partial versus full benefit, and generation versus sending/delivery where affected.
- After a real defect, add a regression for that reproduction and a nearby variant likely to share the cause. Demonstrate that the regression detects the broken behavior where practicable; never claim a mutation/reproduction that was not executed.
- Do not weaken or remove a failing assertion simply to pass. If the assertion targeted the wrong view, verify the intended view, retain the requirement there and document why it moved. Relaxed tolerances and changed expectations need business justification.

## 3. Reconcile the actual user-visible result

- Verify the relevant chain, not one isolated value: preview/search, selected room/travelers, checkout, saved quotation, conversion, contract, public document and print/PDF. Exercise affected entry paths; existing coverage may be reused only when its source/environment and applicability are established.
- Assert passenger quantities, payable tariffs, subtotals, currency, labels and final total together. A correct total does not justify contradictory detail. Preserve genuine tariff differences and retained services; do not hide mismatches by averaging or dropping a summary.
- Enforce approved document structure: for this project, grouped package rows, with separate rows only for genuinely different tariffs/coverage. Count rendered rows and check their contents; a full-price child plus a separate negative promotion row does not satisfy a zero payable child tariff.
- Check state-dependent wording. A partially discounted child is not simply free; a confirmed contract must not keep asking for its confirmation minimum; generated does not mean sent, delivered or accepted. Never infer a real zero price from missing data.
- Preview completeness matters: show all requested tariff classes and date/base segments, distinguish saved from derived values, and provide an obvious navigation route. One double-room example is not a complete tariff matrix.

## 4. Inspect the complete compiled experience

- On the final local production build, inspect the affected flow with a real login, local synthetic data and the actual applicable roles. Include desktop, an intermediate width where columns can collide, and mobile for responsive changes; include long realistic labels and populated/empty/error states.
- Read screenshots visually. No horizontal overflow alone does not prove that columns do not overlap, labels are understandable or required controls exist. Verify cell/card bounds and inspect actual text in context.
- For affected documents, inspect every PDF page and relevant public/internal routes. Keep owner-approved presentation examples as acceptance references. Do not automatically accept regenerated snapshots as proof of correctness.
- Fixtures must be coherent: realistic nonzero amounts, matching dates, relevant currencies, room composition and permissions. Clearly label intentional corrupt/historical cases. Keep a realistic end-to-end example separate from a minimal edge-case fixture.
- Never write automated journeys against the owner's review database or reset their progress. Use disposable copies; retain necessary backups. Explain fixture limitations rather than passing them to the owner as product defects.

## 5. Release and audit evidence

- Check final source/build correspondence. Re-run the affected checks after a relevant change; do not automatically repeat unrelated full suites or builds when unchanged evidence is valid.
- Report passes, failures and skips separately. Baseline failures require comparison by name under comparable conditions; they are not green tests. Test volume is not an acceptance criterion.
- Measure proportionate requests, idle behavior and relevant computation under VALIDACION_CONSUMO_VERCEL.md. Clearly separate local measurements, projections and hosted unknowns.
- Codex must independently check the acceptance matrix, changed behavior and nearest omitted variants, including rendered structure when material. Re-running the executor's same happy path alone is insufficient. Identify executor evidence versus independent evidence.
- A missing owner requirement, contradictory financial display, unsupported requested variant, unverified material permission boundary or visibly broken layout blocks a ready-for-owner/release claim. Record the gap explicitly; do not silently downgrade it to a limit after implementation.
- Owner review remains aesthetic/business acceptance, not the first functional or visual test. Keep executor verification, Codex audit and owner acceptance separate. No claim of zero defects or guaranteed resource costs.
