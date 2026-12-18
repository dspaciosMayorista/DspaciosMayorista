# PR #461 — Round 20, finding R20-1: footnote of «Servicios incluidos»

Branch `claude/461-comision-evidencia`. Nothing is staged, committed, pushed, deployed or run against remote SQL. No migration; no price, commission, obligation or saved datum changes (wording only). Migrations 371–373 already passed the owner TEST postchecks; only **374** is pending there.

## Change
`components/contrato/ServiciosIncluidos.tsx`: the footnote «El valor de estos servicios está incluido en las tarifas por pasajero del paquete.» became **«El valor de estos servicios está incluido en el valor total del paquete.»** (the old text referred to per-passenger tariffs even when the document shows only the exact package total). The component is the single source for contracts and quotations (private and shared routes). The header comment and tests were updated.

## Verification
| Check | Result |
|---|---|
| Related document tests | `documentosCliente94.react.ts` 30/30 (assert the new text and the absence of the old one) · `documentoProgramaServicios461.react.ts` 14/14 (new test: visible tariffs AND the infant total-only case — a 4-pax service line for 3 paying people — show the new note, no «tarifas por pasajero», exact total unchanged) · React groups 461 55/55, o1o4 45/45, resto 66/66, main group 2,186 with the same 52 failures as the clean-HEAD baseline (none new) |
| `tsc`, `git diff --check` | 0 errors |
| Build | `au3heKNm6HpAIJ7aHRZ3J`; source fingerprint `9497a37a4b11cb5dc3817f86d5681eb2e6e6961574e2620883142a67f9a3bc4b` (1072 files) identical before the build, after the build and after the real-stack runs |
| Rendered documents, real stack (3 modes, NOT all eight): `pvpasist` 1,364/0 · `publica` 636/0 · `cotizaciones` 283/0 | the harness now asserts the footnote text on every rendered document that lists services: contracts on the private route `/contrato/<n>` and the shared route `/c/<token>` (visible-tariff cases O/K/S and the infant total-only cases I1–I5, three widths), shared quotations `/cot/<token>` (visible tariffs and the infant total-only quotations of section K), and the PRIVATE quotation route `/cotizacion/<id>` (17 quotations in `cotizaciones`: same quoted value as the shared route, same note; the quotation of the other agency is correctly not visible to the mayorista user; the 4 infant quotations of section K) |
| PDFs inspected | quotation C-0001 (visible tariffs, daily assistance), K-I2 quotation (infant, total only), contract DTM-0014 (O2, NETO, tariffs visible): new note, prices as before |

Harness-only corrections during the run (no product change): the private-route check first compared a formatted price (NETO and USD show other formats), then needed to compare against the shared route, and finally to treat a quotation of the other agency (isolated by design) and comparative quotations (printed per option, #35) as expected. One run failed to start because the template database was busy, and the final `cotizaciones` run was repeated after the PC shut down mid-run; every attempt log is kept.

## Previous financial evidence
Left untouched with its original build: round 19 on `DFn84R-A1qwt9YvZKjHy_` (`evidencia-461-externa/ronda-19`), round 18 on `MOfJMqe-6xYt4KnWHrX0j` (`ronda-18`), round 16/16b on `LqamVGDH69JW9flYS4hgf` (`ronda-16b`). Their financial verifications (totals, commissions, supplier obligations, frozen evidence) were not repeated for this wording change; the three runs above re-observed the same totals on the new build as a by-product (e.g. 2.074.000, 2.413.500, 2.545.000).

Evidence outside Git: `C:/Users/Usuario/Documents/DspaciosMayorista/evidencia-461-externa/ronda-20/` (SHA-256 manifest).
