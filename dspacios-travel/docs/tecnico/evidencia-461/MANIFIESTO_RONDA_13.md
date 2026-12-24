# Evidence manifest — round 13 (PR #461: conversion defects + remaining quotation scope)

All artifacts live OUTSIDE Git in `C:/Users/Usuario/Documents/DspaciosMayorista/evidencia-461-externa/ronda-13/` (no browser profile, cookie or session is stored). Already-pushed evidence of rounds 10–12 was not touched. Source fingerprint (this directory): `70_huella_build_final_r13.txt`.

> **Release gates G1/G2 (latest): see the section «G1 / G2 — release gates» below; the single current summary is `docs/tecnico/pr461-resumen-liberacion.md`. The release build is unchanged (`5VHbXrZtafmIsqPGSeCC0`, fingerprint `0e032ce9…4654a1`, 1068 files, copy `77_huella_tras_g1_g2.txt`).**
>
> **The authoritative final state of the CODE is the section «R15-1 follow-up (print layout)» (build `5VHbXrZtafmIsqPGSeCC0`), which builds on «R15-1» (build `kD80ZD_wjxLlt1pcHi5y_`).** The R14-1 section keeps the results of the visibility fix on build `Ez4hHoiqX9F4MQUrxX0Z8` (still valid for that fix; R15-1 changes only the Program-quotation document path). Everything else describes earlier stages kept for traceability.

## G1 / G2 — release gates (resource evidence and authoritative summary) — build `5VHbXrZtafmIsqPGSeCC0` (unchanged)
**G1.** New harness mode `recursos` (`supabase/scripts/real_461.mjs`, not covered by the source fingerprint). Run 1: 66 checks, 8 failed — all harness criteria (panel-bell polls counted as flow actions; unmount judged by wall time instead of navigation commit); run 2 (after fixing the harness, assertions changed after seeing run 1, counts identical): **66 checks, 0 failed**. 3 flows (anonymous, ally, internal B2B with services) × 16 phases. Memory sampler (15 s, 90 samples, 17:25–17:47): free memory min 1343 MB / max 2390 MB; **no supervisor stop**. Results, bounds derivation and the measured / estimated / not-measured separation: `comision-programa-461-servicios-adicionales.md` §15 and `pr461-resumen-liberacion.md` §6. No product defect found; no code change; no rebuild; no staging/commit/push/remote SQL/deployment. Fingerprint before and after: identical. Leftovers: none (`perfil-edge` deleted, no `real461*` containers).
**G2.** New `docs/tecnico/pr461-resumen-liberacion.md` (authoritative release summary; supported flows, known limitations, migration order 371 → 372 → 373, results, obsolete-claims table); obsolete statements marked HISTORY in `comision-programa-461-servicios-adicionales.md` (§3 table, limits, §6), `comision-programa-461-verificacion.md` (header) and the Spanish owner guide (header note, round-6 scope, closing section); `git diff --check` clean (one trailing space fixed in `comision-programa-461-servicios-adicionales.md`).

| File (relative to `evidencia-461-externa/ronda-13/`) | SHA-256 |
|---|---|
| `g1-01-recursos/recursos_resultados.json` | `f04d0c14fec367dc870884543570005e505d3f10d4c82aad7eeeb95b4b16b83a` |
| `g1-02-recursos/recursos_resultados.json` | `9164c4e9cb0259ab41533d5917f37e9272abe6e3f5262a42e9dfa0c3491141c2` |
| `logs/g1/01_recursos_corrida1.log` | `a7bacf5f531f38292c047d6fdd374d609a3b108d4f2895fe9e470108a9f48c6e` |
| `logs/g1/02_recursos_corrida2.log` | `7907ff9510781b4e182e24884e2b389b980c280565928bb377719e7bf4dcacf6` |
| `logs/g1/memoria_muestras.csv` | `b2d9e36d18e150e2b901687827f78fef2f632080ca4fadcf465129eb75c8a3a9` |

## R15-1 (Codex) — explicit presentation of Program quotations (screen, print and PDF) — build kD80ZD_wjxLlt1pcHi5y_ (superseded by the follow-up below for the build and the print layout)
Final production build **`kD80ZD_wjxLlt1pcHi5y_`** (compiled against gateway port 55461, see the R14-1 section). Source fingerprint `4fb7bfcaa8cd1775c4f8bb85c2b269c667262fe8420e5c564cc625ea09c25c44` (1068 files) identical before the build, after the build and after all runs (`logs/r15/01_…`, `03_…`, `08_…`; repo copy `75_…`).

| Item | Result | Evidence |
|---|---|---|
| Defect (owner screenshot) | an anonymous Program quotation showed TOTAL DEL CONTRATO / TOTAL PAGADO / SALDO PENDIENTE, the contract clauses and the signature block under a «COTIZACIÓN» heading | R15-1 finding |
| Fix | with `esCotizacion` + `tipo_paquete = programa` the document shows **«Valor cotizado», «Válida hasta», «Estado de la cotización»** and a status banner (vigente / vencida / convertida en el contrato N / descartada); it omits total paid, balance, the contract clauses, the «en constancia» line and both signature blocks. Payment data and the issuer line are kept. **No legal clause was written or edited**; the real contract and non-Program quotations are untouched | `ContratoDocumento.tsx`, `app/cot/[token]/page.tsx` |
| New React tests (render the real component) | **6/6**: PVP, NETO (exigible total, never the PVP), vencida/convertida (with contract number)/descartada, HTML without any contract body, **converted contract unchanged (every clause paragraph, constancia, firmas, total/pagado/saldo)**, non-Program quotations unchanged; `test:react:461` 34/34. Related document suites pass (`documentoProgramaPaquete461` 23, `contratoDocumentoNeto` 7, `documentosCliente94` 30, `documentosClienteCorreccion2611` 20, `cotizacionAsistidaB2B102.documentos` 5, `ajusteRedondeoDocumento120` 8); `documentoHija75` has 1 failure that is **identical at clean HEAD** (it is in the baseline failing set) | `logs/r15_test_react_461.log` |
| Real flow `cotizaciones` on `kD80Z…` (run 2: 244 checks) | **238 OK, 6 FAILED — all six are the harness' PDF *text reader* (pdftotext default Latin-1 turned «COTIZACIÓN»/«Válida» into U+FFFD); the documents themselves passed**: anonymous (A, H, I), agency NETO (B, E) and freelance PVP (G) at three widths show «Valor cotizado», vigencia, estado «Vigente» and contain none of total del contrato / total pagado / saldo pendiente / contract title / constancia / firma; PDF pages 1 and 2 of each contain none of them; the **converted contract** keeps total, pagado, saldo, title, clauses («Objeto del Contrato»…), constancia and firmas; the **converted quotation** reads «COTIZACIÓN CONVERTIDA en el contrato DTM-0001» without balance or contract body | `logs/r15/05_…` (run 2), earlier run 1 `04a_…` (26 failures: case-sensitive regexes on uppercase `innerText` labels) |
| All PDF pages, offline with the fixed reader (`pdftotext -enc UTF-8 -layout`, page by page) | **24 checks, 0 failures** over the 6 PDFs (2 pages each): page 1 = header, status banner, client, services, valor cotizado/vigencia/estado, package table, included services; page 2 = payment data and footer only (a browser-margin overflow, unchanged layout rule `break-inside-avoid`); no page has any contract text | `logs/r15/07_pdf_todas_las_paginas_offline_UTF8.log` (first pass `07a_…`: 6 false failures from the contiguous «Estado… Vigente» regex across layout columns) |
| Visual inspection | desktop 1440, intermediate 820, mobile 390 and print-medium (A4/carta width, 6 slices) screenshots of every quotation case, and the converted contract, reviewed: no horizontal overflow reported by the harness (0 px); legible; mobile layout correct | `r15-02-cotizaciones/*.png` |
| **Not verified (interrupted by the memory supervisor)** | the **third** run (same build, same script with the fixed PDF reader) was stopped before any check: task `bb6ond9a9`, and the memory sampler `b37k6fjnh`, notice «… stopped because the system is running low on memory» (free ≈ 2.8 GB, Memory Compression ≈ 1.8 GB — other host applications). It is preserved as `r15-03-cotizaciones-INTERRUMPIDA/` and `logs/r15/06_INTERRUMPIDA_memoria_corrida3.log`, **not counted as a pass**. The harness' in-browser PDF assertion is therefore proven only by the offline pass above, not by a full-flow rerun | |
| Not repeated | `pvpasist`, `servicios`, `asistencia`, `visibilidad` and the unit/React full suites (the change is confined to the `esCotizacion` + Program branch of the document and to one page prop; the real contract is covered by the new unchanged-contract tests and the real converted-contract check) | |
| Environment | the PC restarted again (Docker Desktop was started once more on the owner's standing instruction; `aiomotor-db` left stopped) | |


## R15-1 follow-up (print layout of the six PDFs) — AUTHORITATIVE FINAL STATE — build `5VHbXrZtafmIsqPGSeCC0`
Compiled against gateway port 55461. Source fingerprint `0e032ce9d2d8d48a17140e3bb6b3f2a108a2e271aff96d3cfdffdd23d24654a1` (1068 files) identical before the build, after the build and after the run (`logs/r15b/01_…`, `03_…`, `06_…`; repo copy `76_…`). Memory (`logs/r15b/memoria_muestras.csv`, 15 s): no supervisor termination in this run.

**Why the payment data and the footer sat alone on page 2 (investigated).**
1. *Print margins / area:* `@page { size: A4; margin: 12mm }` leaves a **703 × 1032 px** usable area. **No fixed heights and no forced page breaks** exist in the quotation (`break-before/after` are absent).
2. *Screen wrapper printed:* the page wrapper `min-h-screen bg-gray-100 py-6` printed as **two grey bands** (24 px at the top of page 1 and at the bottom of the last page) and, because `min-h-screen` equals the usable page height and the 2 × 24 px padding is added on top, **the wrapper was always taller than one sheet** (a guaranteed overflow).
3. *Last block cannot be split:* the final block (payment data + copyright, 141 px) is `break-inside-avoid`; when less than 141 px remain on the sheet it moves whole to the next one.
Measured geometry before the fix (run 2 PDFs): page 1 content ended with ≈ 80 px free; the block needs 141 px.

**Correction applied (print-only; no text size change, no data hidden).** (a) Program quotations: wrapper `print:min-h-0 print:bg-white print:py-0` (grey bands and forced height gone — verified in the browser: background `rgb(255,255,255)`, min-height `0px`, padding `0px/0px` in the print medium for all six quotations); (b) Program quotations only: `print:space-y-4 print:py-4` on the content column (vertical gaps between blocks 28 → 16 px). Real contracts and non-Program quotations are untouched (React test asserts the classes are absent there).

**Result on the six PDFs (page by page, `logs/r15b/05_…` + rasterized pages `r15b-pdf-paginas/`):** G (freelance PVP) and I (historical NET) now fit on **one page** (document 945 px ≤ 1032); A, B, E and H still take **two pages** because their content is longer: document heights 1067 / 1099 / 1067 / 1047 px vs 1032 (overflow of 15–67 px), so the `break-inside-avoid` payment block moves to page 2. **I looked at all 10 pages**: nothing is clipped; page 2 carries only the payment data and the copyright. A further reduction would need either a still tighter vertical rhythm (≈ −20 px for A/E/H, −67 px for B), allowing the payment block to split (not acceptable: it would cut the box) or removing the payment block from print. **Decision recorded: the correction above was necessary (grey bands + guaranteed overflow); the remaining 2-page layout for the longer quotations is a consequence of their length, not a defect, and no further change is made without an owner decision.**

| Item | Result | Evidence |
|---|---|---|
| React tests (real component) | `cotizacionProgramaPresentacion461` 7/7 (incl. the print-classes test), `test:react:461` 35/35 | `logs/r15_test_react_461_b.log` |
| Real flow `cotizaciones` on `5VHbX…` (one run, task `bd67mrn6w`) | **248 checks: 242 OK, 6 failed — the same single harness assertion «el PDF presenta valor cotizado, vigencia y estado»**: **the harness line still lacked `-enc UTF-8`** (my earlier edit had not been applied to the file; it is applied now), so `pdftotext` returned U+FFFD for «Ó»/«á». Everything else passed, including the per-page «no total pagado/saldo/cláusulas/constancia/firmas» checks for every PDF page, the geometry/print-container checks for the 6 quotations, the converted contract keeping its legal text, and the converted quotation label | `logs/r15b/04_real_cotizaciones_R15b_build_5VHbX.log` |
| The same six PDFs read offline with `pdftotext -enc UTF-8` | **22 checks, 0 failures** (valor cotizado, vigencia, estado and no contract text on every page; page counts 2/2/2/1/2/1) | `logs/r15b/05_pdf_todas_las_paginas_offline_UTF8_build_5VHbX.log` |
| Not verified in-browser | the in-browser PDF assertion with the UTF-8 flag (the corrected harness was **not** rerun: this follow-up was authorised for a single run) | |
| Not repeated | pricing, services, assistance, visibility and the unit/React full suites | |
| Supervisor incident (documentation job, not a verification run) | the background job that computed the manifest checksums (task `bwzxsg2qy`) was stopped: *«Background command … was stopped because the system is running low on memory»* — note: *«Claude Code stopped it because the system was critically low on memory while the session was idle, which says nothing about the command or its own memory use… Memory may still be short, so do not restart it if it uses a lot of memory or never ends by itself…»* (free ≈ 3.0 GB). It was re-done once, as a single bounded Node process (no per-file processes); nothing else was affected, no run was involved | |

## Files (SHA-256, bytes)
| File | SHA-256 | Bytes |
|---|---|---|
| ./logs/01_build_final_r13.log | e56f512df091334252acdb052ea45ecdfc5f70f6521265e1e2a3a52fb4521dfd | 4799 |
| ./logs/02_real_cotizaciones_GHIJ.log | f03cae8dc7e44d6e0649096b01faa60783e8842e49bf85a1b273d08593f1a87f | 17368 |
| ./logs/02a_real_cotizaciones_GHIJ_corrida1_3fallos.log | f03cae8dc7e44d6e0649096b01faa60783e8842e49bf85a1b273d08593f1a87f | 17368 |
| ./logs/02b_real_cotizaciones_GHIJ_corrida2.log | 5d904480e4f3ddb33e53830edc7c7ca2b99f365b432b5041df822d05811d3643 | 17947 |
| ./logs/02b_real_cotizaciones_GHIJ_corrida2_1fallo.log | 5d904480e4f3ddb33e53830edc7c7ca2b99f365b432b5041df822d05811d3643 | 17947 |
| ./logs/02c_real_cotizaciones_GHIJ_limpia.log | 5692c7daaba786c1fffb86f63ef63425a80d91a6ee1836e0684c022b2ccf6838 | 17947 |
| ./logs/03_real_pvpasist.log | 5c8212809c82478361ef5ea35e9d2dca54f0c724dededdecc1c1931571d841de | 69083 |
| ./logs/03_real_pvpasist_INTERRUMPIDA_memoria.log | b18ad88aefa669baf3655de84cd4e801672b730af9f98c3c5e0b267c72c23698 | 106 |
| ./logs/03_real_pvpasist_INTERRUMPIDA_memoria_2.log | aa39d14f6e6cb2ce65577320cf32c96fb4786e92a1110c575e7cd4b34ba018b7 | 106 |
| ./logs/04_real_servicios.log | 7d6a0f94284c39bb78f83364f5d976071d4e0a0c7c0e94d7159e153281f85295 | 79194 |
| ./logs/04_unit_completa_actual.log | 382673c636de6098876079cd4839e8d96d7d6a28f458f3984ad30d786bf6bf09 | 2634962 |
| ./logs/04a_unit_completa_actual_antes_de_corregir_identidad.log | 2800f554211716811f21648ed03210c7094600fd2239d0733c027c127ea4064c | 2638134 |
| ./logs/05_real_asistencia.log | 26fde914842659725d4c1022d8676e6df29ddda4c9c72b568cc4f3e066b5ce60 | 15553 |
| ./logs/05_unit_completa_base_HEAD.log | 70769baee50a7f9ddc1c85473729bf93dbbdb1ac2009a06d5cd7b0691a37658f | 2558497 |
| ./logs/06_react_actual_test_calendar.log | fcd5f0663e286180306bbe2ed34e222b8c3214df5e288cbf667bbe7bd3ecbecc | 5043 |
| ./logs/06_react_actual_test_react.log | 893707da38c6b5bd7e44fcaf3650e3e8a75a5037cbff6218a7992c77d8675cb7 | 584996 |
| ./logs/06_react_actual_test_react_461.log | 6c2ba472ad2db55e884ceca2ee7376e6ec8aec4f3fd1cbe368cafece5c02792c | 5983 |
| ./logs/06_react_actual_test_react_fallos.txt | 47633228365708c73c76cabaf11d6835097d2802dc4586609e4d487e2f0ac3ac | 6187 |
| ./logs/06_react_actual_test_react_o1o4.log | fafeb862b10806dc3618cfca1f15a1223fdef2adbc7f00c2ba09c4bc52dd42f4 | 9216 |
| ./logs/06_react_actual_test_react_resto.log | 2303f144cde01b8c4cefb64379c1c3acb918e8847040d52c2b5c3ac8d9d8cbda | 12825 |
| ./logs/06_real_cotizaciones_GHIJ_build_final.log | e8109ddaaf9046b938b5d4301894cbfd43ef218829e23ad05c590ccd93f34e9b | 17947 |
| ./logs/06a_react_actual_test_react_antes_del_stub.log | 6efe326b2c1d31edbaf606ffd2a0c26560910c83a3ab118bcef6482605162857 | 582827 |
| ./logs/07_react_base_test_calendar.log | 286f2ff332125de2b5561c42f743f359dab6ad810190f017610d9eccbbd97786 | 5040 |
| ./logs/07_react_base_test_react.log | dbba8bf1fa3c27500f0191fc7fefea8b31de497df33f0fefc0241ed770bd8965 | 573557 |
| ./logs/07_react_base_test_react_461.log | afdfccf9b79630e1c967550a9a01e34844b3a9058bf1a9f1e55df04c5bcbb9a7 | 5982 |
| ./logs/07_react_base_test_react_fallos.txt | 47633228365708c73c76cabaf11d6835097d2802dc4586609e4d487e2f0ac3ac | 6187 |
| ./logs/07_react_base_test_react_o1o4.log | c24124e4a4d58a0a498ea6d974a2dce5b0b8358d88f2a82800b26f84e8678f13 | 8957 |
| ./logs/07_react_base_test_react_resto.log | 54fbfce42b06fd74578ec187f2c4cdc524877cfdac0f66484fefd75b4f5ff636 | 12695 |
| ./logs/08_huella_fuente_ANTES_build_final.txt | 79580f413e424555891e13d2d7e8a1f9fe3184a938ed1620a24f371649eba338 | 70 |
| ./logs/09_build_final_r13_definitivo.log | 8a12910d9378f4bd6bb27d791d3c307829cf4fbabe1dcc8d9acdd7cae5eaf55e | 4800 |
| ./logs/10_huella_fuente_DESPUES_build_final.txt | 79580f413e424555891e13d2d7e8a1f9fe3184a938ed1620a24f371649eba338 | 70 |
| ./logs/11_huella_fuente_DESPUES_corridas_reales.txt | 79580f413e424555891e13d2d7e8a1f9fe3184a938ed1620a24f371649eba338 | 70 |
| ./logs/ESTADO_RONDA_13.txt | 6d613e61ae321f1410e432779db02447dca7900ed47d54a6b52ee9501df0f527 | 179 |
| ./logs/aislado_actual_cableadoPersonasCotizacion42.wiring.test.ts.log | 12cf6de12c83393e0d2bd44f2e9b447636dd948fba4775b4cfe862c2add36ab6 | 4861 |
| ./logs/aislado_actual_convertirCotizacionCarritoBernaloWiring.test.ts.log | 4f2a8e8ad50927eb7f596db1ac4b0a3c875d576eb3c35a10a7e1891870e7ef66 | 12476 |
| ./logs/aislado_actual_cotizacionEdicion39.wiring.test.ts.log | f37ce119a57a099860dd696a21b78d83a0cbd08d65855bfeda222bba78b4476a | 22268 |
| ./logs/aislado_actual_etiquetaDescuentoHotel90.test.ts.log | 42558a45ba455c45e51409e5e1ab66b42bab7f44bb13f3ba503f97c103989bff | 14249 |
| ./logs/aislado_base_HEAD_cableadoPersonasCotizacion42.wiring.test.ts.log | a14d89bfd7fd460ad8d74fd89a7953b47446d243e9052bca1f39e980b2e58501 | 4675 |
| ./logs/aislado_base_HEAD_convertirCotizacionCarritoBernaloWiring.test.ts.log | 8147256fe40ec7597535a5eaa86b2f3021ae9531dbdc9d6aa7cf16b89c075d4c | 12286 |
| ./logs/aislado_base_HEAD_cotizacionEdicion39.wiring.test.ts.log | 97ff595dda89d4538b2d9965d959f4c00acf8068f30378fdfb4de0fdb93a3baf | 22077 |
| ./logs/aislado_base_HEAD_etiquetaDescuentoHotel90.test.ts.log | 8b53ff0153784490ec244ce0aa79683ad70923943e67eb1dc6b8b11c4f98c344 | 14054 |
| ./logs/auditoria2/12_huella_fuente_ANTES_build.txt | 58bb1efdc37a5640c6944aa416565bbf2454df132527535be044c67245f2e8ee | 70 |
| ./logs/auditoria2/13_build_final_auditoria2.log | 10b5390512b8bcb051986a88df78037ad597bc2f179332580ff9ee95f9abc0d3 | 4799 |
| ./logs/auditoria2/14_huella_fuente_DESPUES_build.txt | 58bb1efdc37a5640c6944aa416565bbf2454df132527535be044c67245f2e8ee | 70 |
| ./logs/auditoria2/15_real_cotizaciones_AUDITORIA2.log | 658ce26aec7d016a1eb68c784abc2f7130bda5772bd3fd1dc040be562d580f78 | 18226 |
| ./logs/auditoria2/16_real_asistencia_centinela_trigger.log | a216be4b224ed488e06a864a1f922dcb7c9b20de4262f99ce02b0a7b13aebd9c | 15553 |
| ./logs/auditoria2/17_test_373_recuperacion.log | 943f6454ea1c0a4e9aeb69c97341886aa0afed08507d68ff1a93b81c1993f3b5 | 3847 |
| ./logs/auditoria2/18_test_372_conversion.log | 58aaee7c019a3317a278a565ccea913e897e0031f70b1690ff1139810b66f2e0 | 2485 |
| ./logs/auditoria2/19_test_371_ciclo.log | d650346211b3e4ee5fa4a6b2b903529cf1939e1d62017aaf1e8315d30faaab6d | 2034 |
| ./logs/auditoria2/20_huella_fuente_DESPUES_corridas.txt | 58bb1efdc37a5640c6944aa416565bbf2454df132527535be044c67245f2e8ee | 70 |
| ./logs/auditoria2/memoria_muestras_real3.csv | 50e23790a51a8e7dd67c1f41141b2b344145c594a5442004cf5a3dc2ad92ffce | 3330 |
| ./logs/final373/01_real_pvpasist_k5WME.log | 02268e6c9d77be15a2a281f92f1793bc37050eb6c40dce362a7327d64512f9ce | 69083 |
| ./logs/final373/02_real_servicios_k5WME.log | e2a89fe697c201b709f5b5ea860a25acb96baae83b0ad580610919673ff695df | 79209 |
| ./logs/final373/03_huella_fuente_DESPUES_pvpasist_servicios.txt | 58bb1efdc37a5640c6944aa416565bbf2454df132527535be044c67245f2e8ee | 70 |
| ./logs/final373/memoria_muestras.csv | f4347ce6d6bce314e8a4d25256c215d1bb91ea6b6f419998b3c03b56a47358d0 | 4720 |
| ./logs/lote74_actual.log | 5e7720d26df9aa76fbd55fa65f1a895a9367a3881239cf71357e912e07d35396 | 513897 |
| ./logs/lote74_base_HEAD.log | c0e63207dface723bfe271cffd5c90e330b297bbd8ded560a6591354e94305ef | 500674 |
| ./logs/lote74_fallos_actual.txt | f72965c2c3eb5a3c76fb49afc0ca82f8db7d7a4d6c9ab5ddc0e04cba42ad134e | 373 |
| ./logs/lote74_fallos_base_HEAD.txt | f72965c2c3eb5a3c76fb49afc0ca82f8db7d7a4d6c9ab5ddc0e04cba42ad134e | 373 |
| ./logs/lote74_lista.txt | 09c5837a4e8a5162f3e3d296cf1b0f6d113574a2aeef4c845d73f9463ce6d47e | 3048 |
| ./logs/memoria_muestras_real.csv | 8b0a6caaf91d1a88ddba8ddd463eed228f2a6d55fecfcd53c93ee816db831738 | 134 |
| ./logs/memoria_muestras_real2.csv | 0a5d9daad226204fa07c4f1cd59dcf20a6d9a27fd5dd2a0309a6fdaabdd7776d | 7318 |
| ./logs/memoria_muestras_unit.csv | cbc50f3c5f49125364df536d3bfbbc31e08b1b00571d02cef5a5826860ab5536 | 5656 |
| ./logs/r14/01_DEFECTO_previo_al_arreglo_build_k5WME.log | e27e61a3cc232a955160f7349acd60628d3aa29381f66f02055316b537fc0c65 | 6772 |
| ./logs/r14/02_huella_fuente_ANTES_build_r14.txt | d3d56647e9b3632b809f100e271da9540ab2494c029226353919e92888170744 | 70 |
| ./logs/r14/03_build_r14.log | d6ba06568b616ce199363fe0071fce256c775bd4593e2c270917cefe10316e95 | 4798 |
| ./logs/r14/04_huella_fuente_DESPUES_build_r14.txt | d3d56647e9b3632b809f100e271da9540ab2494c029226353919e92888170744 | 70 |
| ./logs/r14/05_visibilidad_CORREGIDA_build_pUEEp.log | c60b3fac772f64568992990a747cad592b13301f3c004236b8a352c91fcae391 | 6541 |
| ./logs/r14/05a_visibilidad_corrida1_3fallos_de_parseo.log | c60b3fac772f64568992990a747cad592b13301f3c004236b8a352c91fcae391 | 6541 |
| ./logs/r14/05b_visibilidad_corrida2_diagnostico.log | 7691e9a69512580c8ced70187f5dcf4eeefd3733042726d8a45661dbd7b898f8 | 7713 |
| ./logs/r14/06_build_VARIANTE_PREVIA_defecto.log | 44b2469ccf9f75c65152c0a6b285258b9cee7a4b93a6a94328427981b1e21c0b | 4787 |
| ./logs/r14/06b_build_VARIANTE_PREVIA_puerto55461.log | 3817757a9bb1e6211f8537611ee8ed9855a9c54b8fec8bc7dc779e0e4aa09aff | 4785 |
| ./logs/r14/07_DEFECTO_previo_completo_todas_las_acciones.log | 6b73a1a9679ecbab237ae500a14e4c93002a14a3735e68e03e2743d23f93d58e | 10298 |
| ./logs/r14/07a_intento1_FALLO_DE_ENTORNO_Edge_9461_ECONNREFUSED.log | d28b225aacd61f26960e2bf94841d4b473c5903833fbefff4c6f51fe44ff3aeb | 1192 |
| ./logs/r14/07b_intento2_interrumpido_por_apagado_del_PC.log | 81409753ae4ad5ad94cfdad8eafbece8a7345002f6b1453e9390cf6152ebbe3c | 106 |
| ./logs/r14/08_actions_variante_previa.sha | 645ac24fd97403783f8367f3cbb226bde938a99e165dbb342ea73d3dbce293d8 | 65 |
| ./logs/r14/09_huella_fuente_ANTES_build_corregido_55461.txt | 977efd5bfff6c95f63259e03cc6d0ee4af3cff55c450fbec4c21120281766aa6 | 70 |
| ./logs/r14/10_build_corregido_puerto55461.log | 7a75cd6a57d0e45f80dd97c0c9efda0a479d66866ffc890a0482250ac759e21f | 4785 |
| ./logs/r14/11_huella_fuente_DESPUES_build_corregido.txt | 977efd5bfff6c95f63259e03cc6d0ee4af3cff55c450fbec4c21120281766aa6 | 70 |
| ./logs/r14/12_VISIBILIDAD_CORREGIDA_build_Ez4hH.log | 4ef976406d9feae86b37588f816a2457a15536c7fb2bb1c69785c3d996853f11 | 7673 |
| ./logs/r14/12a_visibilidad_corregida_antes_de_agregar_anonimo_portal.log | 4ef976406d9feae86b37588f816a2457a15536c7fb2bb1c69785c3d996853f11 | 7673 |
| ./logs/r14/13_huella_fuente_antes_corrida_final.txt | 977efd5bfff6c95f63259e03cc6d0ee4af3cff55c450fbec4c21120281766aa6 | 70 |
| ./logs/r14/14_VISIBILIDAD_FINAL_build_Ez4hH.log | ea83472da4631ebe2d28db8e756f187855c9cc161edd1c479a4c4ac22580e1f7 | 8426 |
| ./logs/r14/15_real_cotizaciones_build_Ez4hH.log | 63ba04d3f52d92e14e2939c5b8b2525806f1f1b52b98ef7e875e452dc005272c | 18226 |
| ./logs/r14/16_real_pvpasist_build_Ez4hH.log | 9b5d05066ac0efd80c6a502e68f678f4326f5b16e445034fb6348fcc5920cb66 | 69084 |
| ./logs/r14/17_real_servicios_build_Ez4hH.log | 0ae65f74a87e41522875edd9795c7a59fa32338198d4df44c16ebb0044f5d7b5 | 79194 |
| ./logs/r14/18_real_asistencia_build_Ez4hH.log | 6d4ebbbd2b895c36492f9a27181a70c3ba9db13a42a4b170932fa6f0ba6d8980 | 15546 |
| ./logs/r14/19_huella_fuente_DESPUES_todas_las_corridas.txt | 977efd5bfff6c95f63259e03cc6d0ee4af3cff55c450fbec4c21120281766aa6 | 70 |
| ./logs/r14/memoria_muestras.csv | e1d12b1405e92cc9e0e528d524af4bf9f1a2dc475ceb7fcb67f814f268582382 | 3690 |
| ./logs/r14/memoria_muestras_post_reinicio.csv | f11d20b53acd200e3b23e7c943e38b6c43724a7597d458bb25722869ac344f35 | 8222 |
| ./logs/r15/01_huella_ANTES_build.txt | 8afe38beec10f46b9002c6ff26188126c33966f22207ad26972f97ae8236a401 | 70 |
| ./logs/r15/02_build_r15.log | 4b2da8d4028eacf4cb376fe558cd8b1529eae99ba10e4e7133b1e5904007c18a | 4785 |
| ./logs/r15/03_huella_DESPUES_build.txt | 8afe38beec10f46b9002c6ff26188126c33966f22207ad26972f97ae8236a401 | 70 |
| ./logs/r15/04_real_cotizaciones_R15_build_kD80Z.log | 9a355e6dd7ac50c0af1e80bae2d14d0a2c4faaa932e232e25597195728d5e88b | 24344 |
| ./logs/r15/04a_corrida1_26fallos_regex_mayusculas.log | 9a355e6dd7ac50c0af1e80bae2d14d0a2c4faaa932e232e25597195728d5e88b | 24344 |
| ./logs/r15/05_real_cotizaciones_R15_build_kD80Z.log | 65634ece32f519f6c5f6ac522c42d54aa3ba148438b3eaa98d48c27575d8f5a7 | 24338 |
| ./logs/r15/05a_corrida2_6fallos_codificacion_pdftotext.log | 65634ece32f519f6c5f6ac522c42d54aa3ba148438b3eaa98d48c27575d8f5a7 | 24338 |
| ./logs/r15/06_INTERRUMPIDA_memoria_corrida3.log | 250e306a794215944dd616823591f75b7e6b13768d5a5e3fe6e832e821bb3a35 | 106 |
| ./logs/r15/07_pdf_todas_las_paginas_offline_UTF8.log | a7d05268686bdc1873efc8e344b895b8f54ed21b218bc2a0f408229a9960ab02 | 2404 |
| ./logs/r15/07a_pdf_offline_primera_pasada_6fallos_layout_columnas.log | ca3b7e6e5f56dabb2a0ad754578817c93d4a37d7175a6c653f19c3f0ab4cd431 | 2404 |
| ./logs/r15/08_huella_DESPUES_corridas.txt | 8afe38beec10f46b9002c6ff26188126c33966f22207ad26972f97ae8236a401 | 70 |
| ./logs/r15/memoria_muestras.csv | c658b9b7c9e350721b08fa46557544c98ff377db1baba38b4aadf1a695aded45 | 13230 |
| ./logs/r15_test_react_461.log | 79a25ef0e45f5b82129c5320f48b5477b91065dd73c13e6dbdc7f331b07f344a | 7182 |
| ./logs/r15_test_react_461_b.log | 75b3ff88a6b8a2d8602eb48aa12b1828da6542ef82a7f26439b1e10526cff9e6 | 7377 |
| ./logs/r15b/01_huella_ANTES_build.txt | f736187b679ee40d3547a778c7358d4e417e1a768c1bebe7a5573b343c99ec5a | 70 |
| ./logs/r15b/02_build.log | 8dac657f035cc9b48a890c738d0fb2e0c3ed0ee76dba84cd10f9e5e1406788db | 4839 |
| ./logs/r15b/03_huella_DESPUES_build.txt | f736187b679ee40d3547a778c7358d4e417e1a768c1bebe7a5573b343c99ec5a | 70 |
| ./logs/r15b/04_real_cotizaciones_R15b_build_5VHbX.log | f672549d2188f7c7983237d6ab6b0a7e161b85c65365c89e94149f8b904c060c | 26653 |
| ./logs/r15b/05_pdf_todas_las_paginas_offline_UTF8_build_5VHbX.log | 1ffc1e42dc0d150839d13930941fd569220907eb160faf9a52c603ef739bb8b6 | 2175 |
| ./logs/r15b/06_huella_DESPUES_corrida.txt | f736187b679ee40d3547a778c7358d4e417e1a768c1bebe7a5573b343c99ec5a | 70 |
| ./logs/r15b/memoria_muestras.csv | 8bc4791d7315132f09611793d0610a826275216550f4b271bc0d383e4771c585 | 3112 |
| ./logs/unit_fallos_actual.txt | 0c8b242ad6bc9d498b7cf6fb0081db129bdd02c89d4fb94dc8b118f5a21daba0 | 2751 |
| ./logs/unit_fallos_base_HEAD.txt | 0c8b242ad6bc9d498b7cf6fb0081db129bdd02c89d4fb94dc8b118f5a21daba0 | 2751 |
| ./r13-01-cotizaciones/A_cotizar_pantalla.png | 538080b5118138fb5baf90de5cd61029d3b4acc8de8619f1732e4eca3984e980 | 96797 |
| ./r13-01-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r13-01-cotizaciones/D_cambio_precio.png | 060f0b97a74b5cc1f834bcac09332e5a9edc09bc0565da394111b9db3a4b1b5a | 208590 |
| ./r13-01-cotizaciones/cot_A_P8_anonimo.pdf | 9faeb64349064656e7c362cbe46681651e2ef50ebdc319f465b70d15276947c7 | 240917 |
| ./r13-01-cotizaciones/cot_A_P8_anonimo_escritorio.png | 4798e8fdb09c6311c45cf15c55cc4c61e0dbb9077c730d2c7ba9f1fd5cf98819 | 389847 |
| ./r13-01-cotizaciones/cot_A_P8_anonimo_intermedio.png | 327e45fa76873efab4146810a3da4e3919967912cd9fc07ef6bd995f5c114629 | 369942 |
| ./r13-01-cotizaciones/cot_A_P8_anonimo_movil.png | e27fb1f327b236a7682cc47c1e4fe74a46f995b9f44d89e9898ded9abc3fb770 | 349382 |
| ./r13-01-cotizaciones/cot_B_46162_aliado.pdf | 3422f71166f0084eacc3daa832168085e52cf1d1e4be15dcc854ef53a8ee8486 | 241212 |
| ./r13-01-cotizaciones/cot_B_46162_aliado_escritorio.png | a97bf23373cd870cf3e58df6125f8ae04c6a79a4627a2646aa3e1a082d08e863 | 389997 |
| ./r13-01-cotizaciones/cot_B_46162_aliado_intermedio.png | 7ad3c76c4204a9120dc27a33d5bfdc11736e85dd0c3273d7ffbd0d9ecf0b6e35 | 369819 |
| ./r13-01-cotizaciones/cot_B_46162_aliado_movil.png | ec02b5a6d45f8412b8e94216da4028133338aa30ebe3d74cc83c6fd6178bfd27 | 349839 |
| ./r13-01-cotizaciones/cot_E_hotel_2noches.pdf | c7555f55edfd592ea4901a34599695640daaea19d271bc0b8ff4bf3e06c215b2 | 241003 |
| ./r13-01-cotizaciones/cot_E_hotel_2noches_escritorio.png | 7127323b33ca09ab72e494db9754b2105acc48891b8929af18cb32c6489f0761 | 388545 |
| ./r13-01-cotizaciones/cot_E_hotel_2noches_intermedio.png | f721b54d4966fd8ec6eeb172b5b9d05b8f11c3676329b5bb50e854ac76dcd7c1 | 368692 |
| ./r13-01-cotizaciones/cot_E_hotel_2noches_movil.png | 8d43332f36bbf0d9a949131b9690af22d14b17f7fdc1445995c131dcc31a186c | 349027 |
| ./r13-01-cotizaciones/cot_G_46120_freelance.pdf | 19f2be759cbb04a8bcad07d4832e3199e92f4599516db7443004e07b75886f04 | 240991 |
| ./r13-01-cotizaciones/cot_G_46120_freelance_escritorio.png | cbbc47340f263704d8ca9e7b1e6e20f07842c0e08c0389bbe6df7c94aa315e66 | 389782 |
| ./r13-01-cotizaciones/cot_G_46120_freelance_intermedio.png | bb0fa149b39769c2144a9d843ad82e1a5f59bce9e30ea9558b2a5431af242ce9 | 369896 |
| ./r13-01-cotizaciones/cot_G_46120_freelance_movil.png | 1df6b0268f599078514866f4211483180fc91cb28fb925760bd83f78778fb161 | 349292 |
| ./r13-02-cotizaciones/A_cotizar_pantalla.png | 538080b5118138fb5baf90de5cd61029d3b4acc8de8619f1732e4eca3984e980 | 96797 |
| ./r13-02-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r13-02-cotizaciones/D_cambio_precio.png | 060f0b97a74b5cc1f834bcac09332e5a9edc09bc0565da394111b9db3a4b1b5a | 208590 |
| ./r13-02-cotizaciones/cot_A_P8_anonimo.pdf | 9b92d1267390abc617ee14d1ffc41c2d59ead149b6dfd9046851e03957cbf612 | 240917 |
| ./r13-02-cotizaciones/cot_A_P8_anonimo_escritorio.png | 4798e8fdb09c6311c45cf15c55cc4c61e0dbb9077c730d2c7ba9f1fd5cf98819 | 389847 |
| ./r13-02-cotizaciones/cot_A_P8_anonimo_intermedio.png | 327e45fa76873efab4146810a3da4e3919967912cd9fc07ef6bd995f5c114629 | 369942 |
| ./r13-02-cotizaciones/cot_A_P8_anonimo_movil.png | e27fb1f327b236a7682cc47c1e4fe74a46f995b9f44d89e9898ded9abc3fb770 | 349382 |
| ./r13-02-cotizaciones/cot_B_46162_aliado.pdf | 42bf3a905a202b08c1dbd6edf6e702385151e02f77067d2738f054201d934eae | 241212 |
| ./r13-02-cotizaciones/cot_B_46162_aliado_escritorio.png | a97bf23373cd870cf3e58df6125f8ae04c6a79a4627a2646aa3e1a082d08e863 | 389997 |
| ./r13-02-cotizaciones/cot_B_46162_aliado_intermedio.png | 7ad3c76c4204a9120dc27a33d5bfdc11736e85dd0c3273d7ffbd0d9ecf0b6e35 | 369819 |
| ./r13-02-cotizaciones/cot_B_46162_aliado_movil.png | ec02b5a6d45f8412b8e94216da4028133338aa30ebe3d74cc83c6fd6178bfd27 | 349839 |
| ./r13-02-cotizaciones/cot_E_hotel_2noches.pdf | 28027e3b5ccaa75c8bedc4b686e8c0bd9d458c250d05b7ed48617e71ede7d3b9 | 241003 |
| ./r13-02-cotizaciones/cot_E_hotel_2noches_escritorio.png | 7127323b33ca09ab72e494db9754b2105acc48891b8929af18cb32c6489f0761 | 388545 |
| ./r13-02-cotizaciones/cot_E_hotel_2noches_intermedio.png | f721b54d4966fd8ec6eeb172b5b9d05b8f11c3676329b5bb50e854ac76dcd7c1 | 368692 |
| ./r13-02-cotizaciones/cot_E_hotel_2noches_movil.png | 8d43332f36bbf0d9a949131b9690af22d14b17f7fdc1445995c131dcc31a186c | 349027 |
| ./r13-02-cotizaciones/cot_G_46120_freelance.pdf | 247c7cd5c2224cc66f310d3bf54f0533151539d617629387875f07b0b72952fb | 233765 |
| ./r13-02-cotizaciones/cot_G_46120_freelance_escritorio.png | ba4f1420e63ce44ba93544a04195fc322e7d2baa298b381f618beca44b2a565c | 375537 |
| ./r13-02-cotizaciones/cot_G_46120_freelance_intermedio.png | 49776d41ce1f71155773f96a5c55013100cf3365a79d099be4f10812b5656ac6 | 356575 |
| ./r13-02-cotizaciones/cot_G_46120_freelance_movil.png | 2c147115171be39b1cb7ce0cfff64c15dd53e3d5affbef03bb106667220dca55 | 337213 |
| ./r13-02-cotizaciones/cot_H_46120_tour.pdf | 549c5395f2fd2d2716c6a6b103baca4b3f3863d0a3904b3f776625dd7f55e54b | 239340 |
| ./r13-02-cotizaciones/cot_H_46120_tour_escritorio.png | 55942d943cec61c1e2f3a0774f1b766803492592eb9c432a6bd18fc594d1f762 | 386846 |
| ./r13-02-cotizaciones/cot_H_46120_tour_intermedio.png | 3706713cfeb6824f817150c25d5a9b3684d4ba9635e2db522e23df76673b6c6b | 366984 |
| ./r13-02-cotizaciones/cot_H_46120_tour_movil.png | 019955ac22b9bab3d78efaa49a62f5f1332fae2a6f4a58a7dd7fb7b3443fb57d | 347183 |
| ./r13-02-cotizaciones/cot_I_46121_neto_historico.pdf | 8a84f43dbf2d0100763f6753af8c4524b5055ef49f9eee545ed899d3e830d69e | 234197 |
| ./r13-02-cotizaciones/cot_I_46121_neto_historico_escritorio.png | f548e7185060ecde06dcf7b08f9297591d45780d0253e414afce4a1bbe4ec4fd | 377029 |
| ./r13-02-cotizaciones/cot_I_46121_neto_historico_intermedio.png | fff8a15fe2e0bbbc5ddba3f9045f15174ce8dac6af9e062fc43115aeb622d38c | 358063 |
| ./r13-02-cotizaciones/cot_I_46121_neto_historico_movil.png | 9e7381ea9b434319afe6254b86f1ab9017fcebbc37cee26a2a310c9992aa74aa | 338341 |
| ./r13-03-cotizaciones/A_cotizar_pantalla.png | 538080b5118138fb5baf90de5cd61029d3b4acc8de8619f1732e4eca3984e980 | 96797 |
| ./r13-03-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r13-03-cotizaciones/D_cambio_precio.png | 060f0b97a74b5cc1f834bcac09332e5a9edc09bc0565da394111b9db3a4b1b5a | 208590 |
| ./r13-03-cotizaciones/cot_A_P8_anonimo.pdf | d4f10f7a29f4948482ef0e1898c5c1aa2da9bfd9335e69b4f87bc5df15e2a016 | 240917 |
| ./r13-03-cotizaciones/cot_A_P8_anonimo_escritorio.png | 4798e8fdb09c6311c45cf15c55cc4c61e0dbb9077c730d2c7ba9f1fd5cf98819 | 389847 |
| ./r13-03-cotizaciones/cot_A_P8_anonimo_intermedio.png | 327e45fa76873efab4146810a3da4e3919967912cd9fc07ef6bd995f5c114629 | 369942 |
| ./r13-03-cotizaciones/cot_A_P8_anonimo_movil.png | e27fb1f327b236a7682cc47c1e4fe74a46f995b9f44d89e9898ded9abc3fb770 | 349382 |
| ./r13-03-cotizaciones/cot_B_46162_aliado.pdf | 272bd35f246c33d987e29dcc54a272e7b73cf6834a9624c82d67d01ef85aa1c5 | 241212 |
| ./r13-03-cotizaciones/cot_B_46162_aliado_escritorio.png | a97bf23373cd870cf3e58df6125f8ae04c6a79a4627a2646aa3e1a082d08e863 | 389997 |
| ./r13-03-cotizaciones/cot_B_46162_aliado_intermedio.png | 7ad3c76c4204a9120dc27a33d5bfdc11736e85dd0c3273d7ffbd0d9ecf0b6e35 | 369819 |
| ./r13-03-cotizaciones/cot_B_46162_aliado_movil.png | ec02b5a6d45f8412b8e94216da4028133338aa30ebe3d74cc83c6fd6178bfd27 | 349839 |
| ./r13-03-cotizaciones/cot_E_hotel_2noches.pdf | 421c1a9c6b78b31125eb1645e3cab87cf4559c0a8988fde4e7424e0933bfe396 | 241003 |
| ./r13-03-cotizaciones/cot_E_hotel_2noches_escritorio.png | 7127323b33ca09ab72e494db9754b2105acc48891b8929af18cb32c6489f0761 | 388545 |
| ./r13-03-cotizaciones/cot_E_hotel_2noches_intermedio.png | f721b54d4966fd8ec6eeb172b5b9d05b8f11c3676329b5bb50e854ac76dcd7c1 | 368692 |
| ./r13-03-cotizaciones/cot_E_hotel_2noches_movil.png | 8d43332f36bbf0d9a949131b9690af22d14b17f7fdc1445995c131dcc31a186c | 349027 |
| ./r13-03-cotizaciones/cot_G_46120_freelance.pdf | b8ac2bdede3519e827e8dc7090a37cdc906da22710a7f14528178e311a0caa49 | 233765 |
| ./r13-03-cotizaciones/cot_G_46120_freelance_escritorio.png | ba4f1420e63ce44ba93544a04195fc322e7d2baa298b381f618beca44b2a565c | 375537 |
| ./r13-03-cotizaciones/cot_G_46120_freelance_intermedio.png | 49776d41ce1f71155773f96a5c55013100cf3365a79d099be4f10812b5656ac6 | 356575 |
| ./r13-03-cotizaciones/cot_G_46120_freelance_movil.png | 2c147115171be39b1cb7ce0cfff64c15dd53e3d5affbef03bb106667220dca55 | 337213 |
| ./r13-04-cotizaciones/A_cotizar_pantalla.png | 538080b5118138fb5baf90de5cd61029d3b4acc8de8619f1732e4eca3984e980 | 96797 |
| ./r13-04-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r13-04-cotizaciones/D_cambio_precio.png | 060f0b97a74b5cc1f834bcac09332e5a9edc09bc0565da394111b9db3a4b1b5a | 208590 |
| ./r13-04-cotizaciones/cot_A_P8_anonimo.pdf | abe043608bcf094bf422d479c8175612ee6034daa61bf37166dceb334110cbb9 | 240917 |
| ./r13-04-cotizaciones/cot_A_P8_anonimo_escritorio.png | 4798e8fdb09c6311c45cf15c55cc4c61e0dbb9077c730d2c7ba9f1fd5cf98819 | 389847 |
| ./r13-04-cotizaciones/cot_A_P8_anonimo_intermedio.png | 327e45fa76873efab4146810a3da4e3919967912cd9fc07ef6bd995f5c114629 | 369942 |
| ./r13-04-cotizaciones/cot_A_P8_anonimo_movil.png | e27fb1f327b236a7682cc47c1e4fe74a46f995b9f44d89e9898ded9abc3fb770 | 349382 |
| ./r13-04-cotizaciones/cot_B_46162_aliado.pdf | bd2139d3e4df01862adc25ed1131f409b53dc2910c58936cad8684460c5696ca | 241212 |
| ./r13-04-cotizaciones/cot_B_46162_aliado_escritorio.png | a97bf23373cd870cf3e58df6125f8ae04c6a79a4627a2646aa3e1a082d08e863 | 389997 |
| ./r13-04-cotizaciones/cot_B_46162_aliado_intermedio.png | 7ad3c76c4204a9120dc27a33d5bfdc11736e85dd0c3273d7ffbd0d9ecf0b6e35 | 369819 |
| ./r13-04-cotizaciones/cot_B_46162_aliado_movil.png | ec02b5a6d45f8412b8e94216da4028133338aa30ebe3d74cc83c6fd6178bfd27 | 349839 |
| ./r13-04-cotizaciones/cot_E_hotel_2noches.pdf | 8ba19858fcef26916a0f3c44a726f0de4654f1f02b26316800a3ab44b44b1064 | 241003 |
| ./r13-04-cotizaciones/cot_E_hotel_2noches_escritorio.png | 7127323b33ca09ab72e494db9754b2105acc48891b8929af18cb32c6489f0761 | 388545 |
| ./r13-04-cotizaciones/cot_E_hotel_2noches_intermedio.png | f721b54d4966fd8ec6eeb172b5b9d05b8f11c3676329b5bb50e854ac76dcd7c1 | 368692 |
| ./r13-04-cotizaciones/cot_E_hotel_2noches_movil.png | 8d43332f36bbf0d9a949131b9690af22d14b17f7fdc1445995c131dcc31a186c | 349027 |
| ./r13-04-cotizaciones/cot_G_46120_freelance.pdf | be0dfc1105f0e2e15c8a2c503afeda36da21e8e2dcbaf3cf34e37df2677081cc | 233765 |
| ./r13-04-cotizaciones/cot_G_46120_freelance_escritorio.png | ba4f1420e63ce44ba93544a04195fc322e7d2baa298b381f618beca44b2a565c | 375537 |
| ./r13-04-cotizaciones/cot_G_46120_freelance_intermedio.png | 49776d41ce1f71155773f96a5c55013100cf3365a79d099be4f10812b5656ac6 | 356575 |
| ./r13-04-cotizaciones/cot_G_46120_freelance_movil.png | 2c147115171be39b1cb7ce0cfff64c15dd53e3d5affbef03bb106667220dca55 | 337213 |
| ./r13-04-cotizaciones/cot_H_46120_tour.pdf | fbac246ae576f08f4d034a6cd166fa97bdcd1c2fcc476a655fe790ad2d8ba1f5 | 239340 |
| ./r13-04-cotizaciones/cot_H_46120_tour_escritorio.png | 55942d943cec61c1e2f3a0774f1b766803492592eb9c432a6bd18fc594d1f762 | 386846 |
| ./r13-04-cotizaciones/cot_H_46120_tour_intermedio.png | 3706713cfeb6824f817150c25d5a9b3684d4ba9635e2db522e23df76673b6c6b | 366984 |
| ./r13-04-cotizaciones/cot_H_46120_tour_movil.png | 019955ac22b9bab3d78efaa49a62f5f1332fae2a6f4a58a7dd7fb7b3443fb57d | 347183 |
| ./r13-04-cotizaciones/cot_I_46121_neto_historico.pdf | 79fccfb342006f31a579fcf9b0045920e3b8568d9eab27afc29fce95fece7234 | 234197 |
| ./r13-04-cotizaciones/cot_I_46121_neto_historico_escritorio.png | f548e7185060ecde06dcf7b08f9297591d45780d0253e414afce4a1bbe4ec4fd | 377029 |
| ./r13-04-cotizaciones/cot_I_46121_neto_historico_intermedio.png | fff8a15fe2e0bbbc5ddba3f9045f15174ce8dac6af9e062fc43115aeb622d38c | 358063 |
| ./r13-04-cotizaciones/cot_I_46121_neto_historico_movil.png | 9e7381ea9b434319afe6254b86f1ab9017fcebbc37cee26a2a310c9992aa74aa | 338341 |
| ./r13-05-cotizaciones/A_cotizar_pantalla.png | a294e528da8bc7bb52d940534dba02e573e71332d89a903872815df67a09e69c | 96790 |
| ./r13-05-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r13-05-cotizaciones/D_cambio_precio.png | 060f0b97a74b5cc1f834bcac09332e5a9edc09bc0565da394111b9db3a4b1b5a | 208590 |
| ./r13-05-cotizaciones/cot_A_P8_anonimo.pdf | dfe9473082335fd0f6b1a5e554ce612aba14e8f0d71acfa04e9bef81e2e173d7 | 240917 |
| ./r13-05-cotizaciones/cot_A_P8_anonimo_escritorio.png | 4798e8fdb09c6311c45cf15c55cc4c61e0dbb9077c730d2c7ba9f1fd5cf98819 | 389847 |
| ./r13-05-cotizaciones/cot_A_P8_anonimo_intermedio.png | 327e45fa76873efab4146810a3da4e3919967912cd9fc07ef6bd995f5c114629 | 369942 |
| ./r13-05-cotizaciones/cot_A_P8_anonimo_movil.png | e27fb1f327b236a7682cc47c1e4fe74a46f995b9f44d89e9898ded9abc3fb770 | 349382 |
| ./r13-05-cotizaciones/cot_B_46162_aliado.pdf | 3546027c543bb593c2ebcb6312ca650f8705d017f5fee592fbfe8e181f7abf6e | 241212 |
| ./r13-05-cotizaciones/cot_B_46162_aliado_escritorio.png | a97bf23373cd870cf3e58df6125f8ae04c6a79a4627a2646aa3e1a082d08e863 | 389997 |
| ./r13-05-cotizaciones/cot_B_46162_aliado_intermedio.png | 7ad3c76c4204a9120dc27a33d5bfdc11736e85dd0c3273d7ffbd0d9ecf0b6e35 | 369819 |
| ./r13-05-cotizaciones/cot_B_46162_aliado_movil.png | ec02b5a6d45f8412b8e94216da4028133338aa30ebe3d74cc83c6fd6178bfd27 | 349839 |
| ./r13-05-cotizaciones/cot_E_hotel_2noches.pdf | 6d122d4308d0abcc30e0ab3d01159b8958c98ca927bfc493e0585a162b9e4cbb | 241003 |
| ./r13-05-cotizaciones/cot_E_hotel_2noches_escritorio.png | 7127323b33ca09ab72e494db9754b2105acc48891b8929af18cb32c6489f0761 | 388545 |
| ./r13-05-cotizaciones/cot_E_hotel_2noches_intermedio.png | f721b54d4966fd8ec6eeb172b5b9d05b8f11c3676329b5bb50e854ac76dcd7c1 | 368692 |
| ./r13-05-cotizaciones/cot_E_hotel_2noches_movil.png | 8d43332f36bbf0d9a949131b9690af22d14b17f7fdc1445995c131dcc31a186c | 349027 |
| ./r13-05-cotizaciones/cot_G_46120_freelance.pdf | 3312052cdc08d2d8a630daa1e79709e4a732fc712a9171702521bd83d04c3189 | 233765 |
| ./r13-05-cotizaciones/cot_G_46120_freelance_escritorio.png | ba4f1420e63ce44ba93544a04195fc322e7d2baa298b381f618beca44b2a565c | 375537 |
| ./r13-05-cotizaciones/cot_G_46120_freelance_intermedio.png | 49776d41ce1f71155773f96a5c55013100cf3365a79d099be4f10812b5656ac6 | 356575 |
| ./r13-05-cotizaciones/cot_G_46120_freelance_movil.png | 2c147115171be39b1cb7ce0cfff64c15dd53e3d5affbef03bb106667220dca55 | 337213 |
| ./r13-05-cotizaciones/cot_H_46120_tour.pdf | 36f30bca1ebb86e1f1bec7b8ccc8e194bc23cc51ce4fc21573b71c844b5eede7 | 239340 |
| ./r13-05-cotizaciones/cot_H_46120_tour_escritorio.png | 55942d943cec61c1e2f3a0774f1b766803492592eb9c432a6bd18fc594d1f762 | 386846 |
| ./r13-05-cotizaciones/cot_H_46120_tour_intermedio.png | 3706713cfeb6824f817150c25d5a9b3684d4ba9635e2db522e23df76673b6c6b | 366984 |
| ./r13-05-cotizaciones/cot_H_46120_tour_movil.png | 019955ac22b9bab3d78efaa49a62f5f1332fae2a6f4a58a7dd7fb7b3443fb57d | 347183 |
| ./r13-05-cotizaciones/cot_I_46121_neto_historico.pdf | cf95d2adb5562f4de86b0b8b987e04706d2f0ea037e83bdaade85d5e2384c1ee | 234197 |
| ./r13-05-cotizaciones/cot_I_46121_neto_historico_escritorio.png | f548e7185060ecde06dcf7b08f9297591d45780d0253e414afce4a1bbe4ec4fd | 377029 |
| ./r13-05-cotizaciones/cot_I_46121_neto_historico_intermedio.png | fff8a15fe2e0bbbc5ddba3f9045f15174ce8dac6af9e062fc43115aeb622d38c | 358063 |
| ./r13-05-cotizaciones/cot_I_46121_neto_historico_movil.png | 9e7381ea9b434319afe6254b86f1ab9017fcebbc37cee26a2a310c9992aa74aa | 338341 |
| ./r13-06-cotizaciones/A_cotizar_pantalla.png | 538080b5118138fb5baf90de5cd61029d3b4acc8de8619f1732e4eca3984e980 | 96797 |
| ./r13-06-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r13-06-cotizaciones/D_cambio_precio.png | 060f0b97a74b5cc1f834bcac09332e5a9edc09bc0565da394111b9db3a4b1b5a | 208590 |
| ./r13-06-cotizaciones/cot_A_P8_anonimo.pdf | 6cf26f1ced8cf88d0c4521eb02faedbee49ab677b66cc28b31581ea8d0124bdb | 240917 |
| ./r13-06-cotizaciones/cot_A_P8_anonimo_escritorio.png | 4798e8fdb09c6311c45cf15c55cc4c61e0dbb9077c730d2c7ba9f1fd5cf98819 | 389847 |
| ./r13-06-cotizaciones/cot_A_P8_anonimo_intermedio.png | 327e45fa76873efab4146810a3da4e3919967912cd9fc07ef6bd995f5c114629 | 369942 |
| ./r13-06-cotizaciones/cot_A_P8_anonimo_movil.png | e27fb1f327b236a7682cc47c1e4fe74a46f995b9f44d89e9898ded9abc3fb770 | 349382 |
| ./r13-06-cotizaciones/cot_B_46162_aliado.pdf | e690a711e6eca1de2956a8cfc9b215b051f8bc8be63fc9fc0f49ce38d15a50eb | 241212 |
| ./r13-06-cotizaciones/cot_B_46162_aliado_escritorio.png | a97bf23373cd870cf3e58df6125f8ae04c6a79a4627a2646aa3e1a082d08e863 | 389997 |
| ./r13-06-cotizaciones/cot_B_46162_aliado_intermedio.png | 7ad3c76c4204a9120dc27a33d5bfdc11736e85dd0c3273d7ffbd0d9ecf0b6e35 | 369819 |
| ./r13-06-cotizaciones/cot_B_46162_aliado_movil.png | ec02b5a6d45f8412b8e94216da4028133338aa30ebe3d74cc83c6fd6178bfd27 | 349839 |
| ./r13-06-cotizaciones/cot_E_hotel_2noches.pdf | 8670de923a904bad2661a1de7c2e05cc3121e2920176c94a9ab8e4883a44c7ad | 241003 |
| ./r13-06-cotizaciones/cot_E_hotel_2noches_escritorio.png | 7127323b33ca09ab72e494db9754b2105acc48891b8929af18cb32c6489f0761 | 388545 |
| ./r13-06-cotizaciones/cot_E_hotel_2noches_intermedio.png | f721b54d4966fd8ec6eeb172b5b9d05b8f11c3676329b5bb50e854ac76dcd7c1 | 368692 |
| ./r13-06-cotizaciones/cot_E_hotel_2noches_movil.png | 8d43332f36bbf0d9a949131b9690af22d14b17f7fdc1445995c131dcc31a186c | 349027 |
| ./r13-06-cotizaciones/cot_G_46120_freelance.pdf | f9f38021c96e37ef395b68a8a6fdf6016105145cb0b923b6d29bb376dc6c95f1 | 233765 |
| ./r13-06-cotizaciones/cot_G_46120_freelance_escritorio.png | ba4f1420e63ce44ba93544a04195fc322e7d2baa298b381f618beca44b2a565c | 375537 |
| ./r13-06-cotizaciones/cot_G_46120_freelance_intermedio.png | 49776d41ce1f71155773f96a5c55013100cf3365a79d099be4f10812b5656ac6 | 356575 |
| ./r13-06-cotizaciones/cot_G_46120_freelance_movil.png | 2c147115171be39b1cb7ce0cfff64c15dd53e3d5affbef03bb106667220dca55 | 337213 |
| ./r13-06-cotizaciones/cot_H_46120_tour.pdf | 5d4b828dca54a391f4b02874599dc5b841d85acec15f5e07aad0c995f639ff5e | 239340 |
| ./r13-06-cotizaciones/cot_H_46120_tour_escritorio.png | 55942d943cec61c1e2f3a0774f1b766803492592eb9c432a6bd18fc594d1f762 | 386846 |
| ./r13-06-cotizaciones/cot_H_46120_tour_intermedio.png | 3706713cfeb6824f817150c25d5a9b3684d4ba9635e2db522e23df76673b6c6b | 366984 |
| ./r13-06-cotizaciones/cot_H_46120_tour_movil.png | 019955ac22b9bab3d78efaa49a62f5f1332fae2a6f4a58a7dd7fb7b3443fb57d | 347183 |
| ./r13-06-cotizaciones/cot_I_46121_neto_historico.pdf | bc9aa2b8d59294ad355d2e621d189d87cf2c41753566b9ec4ba60152750a153c | 234197 |
| ./r13-06-cotizaciones/cot_I_46121_neto_historico_escritorio.png | f548e7185060ecde06dcf7b08f9297591d45780d0253e414afce4a1bbe4ec4fd | 377029 |
| ./r13-06-cotizaciones/cot_I_46121_neto_historico_intermedio.png | fff8a15fe2e0bbbc5ddba3f9045f15174ce8dac6af9e062fc43115aeb622d38c | 358063 |
| ./r13-06-cotizaciones/cot_I_46121_neto_historico_movil.png | 9e7381ea9b434319afe6254b86f1ab9017fcebbc37cee26a2a310c9992aa74aa | 338341 |
| ./r13-07-pvpasist/doc_46162_contrato_escritorio.png | 46c38558b28eceb55cc74f6e2ddbd71300ea1e04b053dc449377573b5122f7d2 | 395417 |
| ./r13-07-pvpasist/doc_46162_contrato_intermedio.png | 46133528638fca71feff0ba906b03bb9ca51d356c0ada9088a8db3730d3d2861 | 375286 |
| ./r13-07-pvpasist/doc_46162_contrato_movil.png | 77c458aa5b3bcca5ac4f0716064ead433c0eaccedf9bd56fb4695dc4dab9cf0d | 354057 |
| ./r13-07-pvpasist/doc_46162_enlace_escritorio.png | 9cb983b68398cf81eda78d2d90cdd957039e6bd4053430c6c66719c7d2c310b1 | 394321 |
| ./r13-07-pvpasist/doc_46162_enlace_intermedio.png | 3033b2a6a6b6c28e777dcce234382064c014a4168b5c2c202756433ba632cb11 | 374347 |
| ./r13-07-pvpasist/doc_46162_enlace_movil.png | 2d54040ad8dd36ad193170936e53af9a5fbb47bb34c0967301bfb2d73bfe76d8 | 353101 |
| ./r13-07-pvpasist/doc_46164_contrato_escritorio.png | 7398de286d4e341fd03f539d7248f43b1180d9285f237ebc3afa7061499eb983 | 404339 |
| ./r13-07-pvpasist/doc_46164_contrato_intermedio.png | 6f6398546c90c735a1f2513dba8fcbee2801ec8a574c7f8e0ae896357155c663 | 383381 |
| ./r13-07-pvpasist/documento_DTM-0003.pdf | 26478243eb640b892aaef858130c0f798740594378c15685023ebd767bb45ae0 | 252098 |
| ./r13-07-pvpasist/documento_servicios_B1_DTM-0003.pdf | f3477b9a024c090805546de66170ebc5cfc7d1b2688e6cb896e72b83d53ecf1f | 252098 |
| ./r13-07-pvpasist/servicios_A1_contrato.png | d3c5dae652d43ea456f11e95542008f9ddefcae14e2fde927b9c465d2fb6a990 | 312264 |
| ./r13-07-pvpasist/servicios_A2_contrato.png | 414e14aff88cc8a4adc227e42e5b385d577f952ef11633f15970f6440258f209 | 328163 |
| ./r13-07-pvpasist/servicios_B1_contrato.png | 8900054f8934e5859ccf1101b0cb93051af2fcfb322bcf3914c068e8cf57f84a | 325054 |
| ./r13-07-pvpasist/servicios_B2_contrato.png | 8ad28118fca495b072053135da78f496ec15a1ba23a73c23b65a96455e039a27 | 340071 |
| ./r13-07-pvpasist/servicios_B3_contrato.png | 8bb7fa93f63640affed35b46bc83bf15d3612fc12a0b0c14bd6120ab10f00df4 | 324969 |
| ./r13-07-pvpasist/servicios_B4_contrato.png | 4e1874886104b94a3a7bdbe0f857b8ac41b3068385ccf7992d3b72e3260fa72c | 336947 |
| ./r13-07-pvpasist/servicios_C1_contrato.png | fe61f0c8e60acd850eca80a15319457406086fa5ad47f601847c9b8bd82639d9 | 356701 |
| ./r13-07-pvpasist/servicios_C2_contrato.png | 614d8e009038f73a44a185d7c9b91daa55af57040e5ccc7d4a5fe12bafa64c8e | 375479 |
| ./r13-07-pvpasist/servicios_C3_contrato.png | b4aa30cf0033c0a8f1b7f6caa543a8b6fc42592f82581e08c7e11dfd7b07981f | 402553 |
| ./r13-07-pvpasist/servicios_D1_contrato.png | 99b80e38868eba4929498ff148cb073703e8fec569d9ec13b3cedc9e4c20dd86 | 352480 |
| ./r13-07-pvpasist/servicios_K1_contrato.png | 3b123132d0df7cc447fb49da1d3802fdc96d7592aeca57788c3b3f9d024a4ad4 | 302230 |
| ./r13-09-pvpasist/categoria_P8_listado_interno.png | 372ba1ac49c9bdf83fbf66e271988185ad0a381e8254cacd79b87a2cfd6493f8 | 655378 |
| ./r13-09-pvpasist/categoria_P8_listado_publico.png | eeb27c063b9be2557595df8efc4cf1434c3836668f632bbe73fec16cf1446da2 | 202968 |
| ./r13-09-pvpasist/categoria_P8_matriz.png | fbaed00b1938487f42f60167dde96553b71fc2c53e7edd6396e74c75091b9740 | 195822 |
| ./r13-09-pvpasist/doc_46162_contrato_escritorio.png | 46c38558b28eceb55cc74f6e2ddbd71300ea1e04b053dc449377573b5122f7d2 | 395417 |
| ./r13-09-pvpasist/doc_46162_contrato_intermedio.png | 46133528638fca71feff0ba906b03bb9ca51d356c0ada9088a8db3730d3d2861 | 375286 |
| ./r13-09-pvpasist/doc_46162_contrato_movil.png | 77c458aa5b3bcca5ac4f0716064ead433c0eaccedf9bd56fb4695dc4dab9cf0d | 354057 |
| ./r13-09-pvpasist/doc_46162_enlace_escritorio.png | 9cb983b68398cf81eda78d2d90cdd957039e6bd4053430c6c66719c7d2c310b1 | 394321 |
| ./r13-09-pvpasist/doc_46162_enlace_intermedio.png | 3033b2a6a6b6c28e777dcce234382064c014a4168b5c2c202756433ba632cb11 | 374347 |
| ./r13-09-pvpasist/doc_46162_enlace_movil.png | 2d54040ad8dd36ad193170936e53af9a5fbb47bb34c0967301bfb2d73bfe76d8 | 353101 |
| ./r13-09-pvpasist/doc_46164_contrato_escritorio.png | 7398de286d4e341fd03f539d7248f43b1180d9285f237ebc3afa7061499eb983 | 404339 |
| ./r13-09-pvpasist/doc_46164_contrato_intermedio.png | 6f6398546c90c735a1f2513dba8fcbee2801ec8a574c7f8e0ae896357155c663 | 383381 |
| ./r13-09-pvpasist/doc_46164_contrato_movil.png | 4beca89b6dd91102ee8009c92ff20f5a8499c67c1581454dfc14c6bd82f69baa | 360248 |
| ./r13-09-pvpasist/doc_46164_enlace_escritorio.png | d8219ca0268bdd3c787e862a07d86072af9688e1143bc80b4f28bd37979ae454 | 403176 |
| ./r13-09-pvpasist/doc_46164_enlace_intermedio.png | a83b0643053df18e038577a01e2b23fc9c52656b21be369a6a9882e1fb97245a | 382336 |
| ./r13-09-pvpasist/doc_46164_enlace_movil.png | f84ca95f2ecc8779f07f0de7d014f070c5110d006b27a3de19e2935bf99ad3fc | 359329 |
| ./r13-09-pvpasist/documento_DTM-0003.pdf | 49e3852a023548e1bc79eb8c1516ba42ff8841d3fb9f978fb978a9b40d166a30 | 252098 |
| ./r13-09-pvpasist/documento_DTM-0011.pdf | e5355a21d031a3b8539a129d841eb95788985815daba67efa735a8224dd7f32c | 256693 |
| ./r13-09-pvpasist/documento_servicios_B1_DTM-0003.pdf | 046086f5e457211a71e762c3137f0d5e55f30549289700ee1d2065ab24406893 | 252098 |
| ./r13-09-pvpasist/documento_servicios_K1_DTM-0011.pdf | 4940bed497bbb63232d84da99000a32460c9d0703c678dc23b1d5ff9b6ea0f46 | 256693 |
| ./r13-09-pvpasist/editor_pvp_fee3_calculadora.png | a68ee2e108e979b28bef2896f0e7eeda137e685f2f9b371a1cc62bb84b7e8fa1 | 380764 |
| ./r13-09-pvpasist/editor_pvp_fee5_tras_guardar.png | a69fd477e18f69ef620e6b1f4388200cb7dd5957ca0573b51415f134a2411f04 | 267219 |
| ./r13-09-pvpasist/servicios_A1_contrato.png | a3c8017f5e741719281b3af547a35f9f32586e7932dbef31734cb119cf800b63 | 312246 |
| ./r13-09-pvpasist/servicios_A2_contrato.png | 2f4fad8b910e143b00d24b6be7627cbe0b46a0738ed1af0969e2276131c3a000 | 328135 |
| ./r13-09-pvpasist/servicios_B1_contrato.png | 12f5a3893ac2be7d688c4e1788f808f09c53dbad4b471e8cf6ddbbc28959ecae | 325029 |
| ./r13-09-pvpasist/servicios_B2_contrato.png | 58cdfe0803ca9b2fadf343d360d80c41112068984545822849f8161e83f39510 | 340045 |
| ./r13-09-pvpasist/servicios_B3_contrato.png | e2c5a98ff0cf57e4720e5a7eb863668f144ccb1a9078d8d22854535106dff6e3 | 324944 |
| ./r13-09-pvpasist/servicios_B4_contrato.png | c2565a8895129773976fe3d1a6445a1aeb1176f6aeabd8c38c8e77864893edb3 | 336914 |
| ./r13-09-pvpasist/servicios_C1_contrato.png | 07e236529420f857c027759f72d81e288bf99ae284f90b8dcc95bfad5d367bf4 | 356680 |
| ./r13-09-pvpasist/servicios_C2_contrato.png | 235ab76f828038b43a9f049b8bf025e6c1dcde9a75194aa6329d8eebed8e4998 | 375452 |
| ./r13-09-pvpasist/servicios_C3_contrato.png | 000bedf2be445bf7e7f8366423b5e4f2cf7753e84e60e5906f8e97318411fc46 | 402531 |
| ./r13-09-pvpasist/servicios_D1_contrato.png | e8c1d9e5a1dca32f8624d62ab9b501793542458c3ce95c6a045605153fa1dadb | 352528 |
| ./r13-09-pvpasist/servicios_E1_contrato.png | 4ebca772fe638e4c825d4e73e5cd614a521cb3e8de3574059f19860ace94db8b | 316208 |
| ./r13-09-pvpasist/servicios_K1_contrato.png | bb2385dd86146f75fc20a6cb8d688f20f120f8c29511691e2ecde98a1f6d1d3c | 302291 |
| ./r13-09-pvpasist/servicios_K2_contrato.png | 7ffb61fdd7d954e40101e4b0311e155205c5ae07df0ad4fd53ccced6730c1151 | 317792 |
| ./r13-10-servicios/doc_46120_contrato_escritorio.png | 23a7267ca37e0043c3c28359db786fe4448a5d85acd8d757312374588d14026f | 408375 |
| ./r13-10-servicios/doc_46120_contrato_intermedio.png | 14298e84dd9377aa8cade2646bceffd09acc89e9065d4c08260f1836a8d17a4c | 387207 |
| ./r13-10-servicios/doc_46120_contrato_movil.png | 591f45550b3d6a790c2ba6aaab55bb7da53bcfe3205f8ce5d763dd37ef013f41 | 362789 |
| ./r13-10-servicios/doc_46120_enlace_escritorio.png | 76d3c9e8da962f5ab1384faa5cb9ffba75369ec600cd35174f31564e3b204c1d | 407263 |
| ./r13-10-servicios/doc_46120_enlace_intermedio.png | 494c694f5008f9cc996d388f0d7415186e91e897d4c35a6043c32e16eddfe72e | 386122 |
| ./r13-10-servicios/doc_46120_enlace_movil.png | d5a2b5fc12fa48022b711904b73c2a5b836e7fb56cce3c374d659346ff4be210 | 361763 |
| ./r13-10-servicios/doc_46122_contrato_escritorio.png | b6da9e6892b653ec326a1dc66f4af121d533d7d26f64fd1058fb7cd4b1725b9a | 458308 |
| ./r13-10-servicios/doc_46122_contrato_intermedio.png | d339a030542b4d5832aeb75d26c84ecce2452b0d8c3df090ce4a137f32e7ed1f | 434033 |
| ./r13-10-servicios/doc_46122_contrato_movil.png | b0e5bb2bb04dd84206c4c80b8de6c4542c028d796f9f36b69437778078f45298 | 381012 |
| ./r13-10-servicios/doc_46122_enlace_escritorio.png | ffd3e1a322b4e29b9264c8a4719d011fd6d322215ee4be239662ca080e3b7bcf | 457240 |
| ./r13-10-servicios/doc_46122_enlace_intermedio.png | 6be6514cd9e0bd5adedcb97e595cd4aacd4dd690ec97df28039fdbf84da54c3c | 432869 |
| ./r13-10-servicios/doc_46122_enlace_movil.png | 96112480a3947b2a0622b7872c7e104904aa0d65cc3abe032a2c6e1b19228684 | 380026 |
| ./r13-10-servicios/doc_46125_contrato_escritorio.png | d3c34f93c3e54fecc6edda570c5cb0a22f81b0ed6cd2c28c57b2a3e2279f7ee8 | 433220 |
| ./r13-10-servicios/doc_46125_contrato_intermedio.png | 4bd69c75ea5f19c476533881213b1a55758abfbbeae285baf07f6026d064a4dc | 411572 |
| ./r13-10-servicios/doc_46125_contrato_movil.png | a1fc1c304f76ec1704e257ef63ca2eac205c0d5334c6e475f7d71878764a80e2 | 376219 |
| ./r13-10-servicios/doc_46125_enlace_escritorio.png | d74536ca1a4b3ab9ed7750d6c5c5a7fb1e1ea72734a199743ac203e85db91363 | 432092 |
| ./r13-10-servicios/doc_46125_enlace_intermedio.png | 439f0ac7a25e2100c8494f341d203abc7faf65c04027e3fe76bbd3118848ac02 | 410443 |
| ./r13-10-servicios/doc_46125_enlace_movil.png | 5b240ba2e1cba9f9a6d34815c785d70026376dd79c13116395afbef2b983547d | 375090 |
| ./r13-10-servicios/documento_DTM-0003.pdf | 051ec89256c1c3f8078e932a5f89a07406ea6258c3d2f15a3d9f5f43d72cf561 | 256281 |
| ./r13-10-servicios/documento_DTM-0004.pdf | 335fa9e36755ae6d8a43bc840a6632288d66184ca90ea441416a9a46d9d1c092 | 258634 |
| ./r13-10-servicios/documento_DTM-0006.pdf | cdf7e8bff4edc111d45855057e2215bb12a68ba2f66a71c1a7eedcfeed2b5235 | 317500 |
| ./r13-10-servicios/documento_DTM-0009.pdf | 13d6431617e4c2ebe2a62f2152258a5f692f413dc0c2a6c0676d23fed541e723 | 297207 |
| ./r13-10-servicios/documento_DTM-0010.pdf | 1e8f8f8afd86166af1f2c08ef3d36dfca6dbe6575da48f243ae394576aef199f | 258298 |
| ./r13-10-servicios/documento_servicios_S10_DTM-0009.pdf | a83972b8dc94985c93469c6d86df66b2e619cabcbfabaf825a39ffedc7e79872 | 297207 |
| ./r13-10-servicios/documento_servicios_S11_DTM-0010.pdf | ff34eb409bbbbc63a2287fe3101bcb166488667eb0699548f66e8329f8b34fe6 | 258298 |
| ./r13-10-servicios/documento_servicios_S3_DTM-0003.pdf | b639dedf42235354f1bb5dd363869fcf1b5e2bac81bf8fda7c3bcdc3fd5ae459 | 256281 |
| ./r13-10-servicios/documento_servicios_S4_DTM-0004.pdf | 2d7a629cef541b768555f24fa290ae3a6a9d0856cd73c5aadfb2fc203db62678 | 258634 |
| ./r13-10-servicios/documento_servicios_S6_DTM-0006.pdf | 13f493cf3c1973840f7798874a5859befb3fc09b59176aa3aca6b5d619e1dd3b | 317500 |
| ./r13-10-servicios/servicios_S10_contrato.png | 1bf21c9e8843cfa8aabd4c45f71f54af5a31b946f6de961153702e1468a92ac0 | 372135 |
| ./r13-10-servicios/servicios_S11_contrato.png | 34608496c03896f43902f1f9aee8b9d6e5c25fab443b7923f4829a284fdd9d47 | 325197 |
| ./r13-10-servicios/servicios_S11b_contrato.png | aabd38307e9ed6bdef40359242f55ae87ec7e5af2b5db519f44b2a204e1fcb35 | 309659 |
| ./r13-10-servicios/servicios_S12_contrato.png | 9ed5fa138d614705b2739eaabafcf69b52671be0463f10dd6b8fdcc40c2445fb | 330018 |
| ./r13-10-servicios/servicios_S13_contrato.png | 1b2a36788d9f5149ccb4587eab78460fbdf137a1819998dedd7a7e3755fd7144 | 388317 |
| ./r13-10-servicios/servicios_S1_contrato.png | 22acef5eab7b154914a7b188bd34de46f652a8a04db438216c5c5034e8d8d762 | 309725 |
| ./r13-10-servicios/servicios_S2_contrato.png | 970ea900f40136fe620d945aacbf72244cf5d09831ea10eabffb0478816da6bf | 308620 |
| ./r13-10-servicios/servicios_S3_contrato.png | 5aecb4bc6a4a473ce9f5ac954d7e42658e680d067c70507cc6e6a6b8f878b3ec | 318852 |
| ./r13-10-servicios/servicios_S4_contrato.png | 05424b764a43a0e840448a06a56b2a7fb1a6c86e7d69453a54621dd50b8e3d61 | 326753 |
| ./r13-10-servicios/servicios_S5_contrato.png | 84ed3c864f687f72774d45732f5b444b605ef0b3c2daffd4e13c5696d085c5b6 | 318816 |
| ./r13-10-servicios/servicios_S6_contrato.png | 203181d45831c8d6319cef5b9f320476da5ef78b5f1115cf556b59674ed33cc0 | 391185 |
| ./r13-10-servicios/servicios_S7_contrato.png | 040a0e6ac0d9cdeb41cfc2e46369fe21278643514db80ae35ba798ffd6930c31 | 305510 |
| ./r13-10-servicios/servicios_S9_contrato.png | 048ef844d3d9adbe76176393e6d790499ddd706ef5ab33c2f4e3e65cb497c98d | 311963 |
| ./r13-11-asistencia/doc_46143_contrato_escritorio.png | d0d07a62ee09e8f78590c237756cd0ff54f97028e7240cebdc651dad98724077 | 404718 |
| ./r13-11-asistencia/doc_46143_contrato_intermedio.png | a0a80fce7c99258c4d2ec860583e93b558be06c0532b4174e3c60ee9c8990e24 | 383575 |
| ./r13-11-asistencia/doc_46143_contrato_movil.png | 97105ddf732ce52c4d1e1295019ce6cdfb537bcfb95726a1ec5ae44162e37040 | 360231 |
| ./r13-11-asistencia/doc_46143_enlace_escritorio.png | dd17051c0854f2b84a4fe1ff61897dd231fe9c120201d8ee42f3fbf30460921a | 403535 |
| ./r13-11-asistencia/doc_46143_enlace_intermedio.png | b9e8d644484b48486fb90a0aff9d0248ff3268a2ab692fd352b0a88eebd52ec7 | 382360 |
| ./r13-11-asistencia/doc_46143_enlace_movil.png | d3924de681b2d9595441012266228648d92ee7e92b4a7f0ba85c62da56ba655e | 359263 |
| ./r13-11-asistencia/documento_DTM-0001.pdf | 4bedea4ffc73e326f8e358ed7caed483df4f247afa9db400cce598d752e4d7c2 | 249698 |
| ./r13-11-asistencia/documento_DTM-0002.pdf | c9fc12f13e5f1d2dc5cdcf79080506256b80246470ba15713e7d5de14acc5dee | 254392 |
| ./r13-12-cotizaciones/A_cotizar_pantalla.png | 538080b5118138fb5baf90de5cd61029d3b4acc8de8619f1732e4eca3984e980 | 96797 |
| ./r13-12-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r13-12-cotizaciones/D_cambio_precio.png | bad5a64aeff0911634bad6e08cc20afe407e44d6230c671908549b4de72454c2 | 208638 |
| ./r13-12-cotizaciones/cot_A_P8_anonimo.pdf | feaeb384cee4801674fad5a02a730b62ac642864510107a9bf93ab8f150b5002 | 240919 |
| ./r13-12-cotizaciones/cot_A_P8_anonimo_escritorio.png | 6a681865b4b8296415e4e8effb6a30cfd3b4b982bc0f214f1ed8cfdf4afaf572 | 389874 |
| ./r13-12-cotizaciones/cot_A_P8_anonimo_intermedio.png | f9a088191894112f54ab436458ba2912b1b2dc700cf1a680e3f4d00c484f1c5d | 369971 |
| ./r13-12-cotizaciones/cot_A_P8_anonimo_movil.png | 4e487bd24c3a7e40871925f1d2d7d281dc01b4fa930800785fc903e1940cbacd | 349517 |
| ./r13-12-cotizaciones/cot_B_46162_aliado.pdf | 1dee54257f17ea7efaba77bcc770566081b703daced038afb25b5f6e7ead9eaf | 241214 |
| ./r13-12-cotizaciones/cot_B_46162_aliado_escritorio.png | a357b5919a800493841b7fe3b298c73c5a93d70f4de75d38dc826a1b53437758 | 390021 |
| ./r13-12-cotizaciones/cot_B_46162_aliado_intermedio.png | f192c5160e67900093c4ef908774eea53bea3539aa7078d52c55dd6cda9390c3 | 369848 |
| ./r13-12-cotizaciones/cot_B_46162_aliado_movil.png | 821e1238f1209b60d68c712fbcf42cb92044d3ec7b08e1beba53b566d9568f97 | 349965 |
| ./r13-12-cotizaciones/cot_E_hotel_2noches.pdf | 16b72a3194aa3bac21a924bdf58372f77939f11fb4d5f5eee5166e132d67718d | 241005 |
| ./r13-12-cotizaciones/cot_E_hotel_2noches_escritorio.png | 9d15b2b164cb307fab21c7cece58ac93e3d94e344ba641e83dd2a279021de883 | 388566 |
| ./r13-12-cotizaciones/cot_E_hotel_2noches_intermedio.png | a62d8554349fdd0e2a25cbdc78de13de05f7fb4f6f71cc80165e4e3e16e4217c | 368725 |
| ./r13-12-cotizaciones/cot_E_hotel_2noches_movil.png | 429560cf83f5ed837a337338b0b92b83ea826c2a42f3a3c08c13079369938429 | 349119 |
| ./r13-12-cotizaciones/cot_G_46120_freelance.pdf | 4ac80168b66df786b3b3c3bd032ef0220bcc4eff4a6e71a981171f2594d33f50 | 233767 |
| ./r13-12-cotizaciones/cot_G_46120_freelance_escritorio.png | 35f6f41a575c3091cee025b1e42ff816357c22292239413469212f7d2b3772f9 | 375562 |
| ./r13-12-cotizaciones/cot_G_46120_freelance_intermedio.png | 54753fc16511e40051dbd65e15b8843b14cb10301234d6285f319fe1d4ff99c9 | 356607 |
| ./r13-12-cotizaciones/cot_G_46120_freelance_movil.png | de0a53db54f9ee22077e8e8916b0298bc0215dc8196ce4fc52e50debbe2e7237 | 337348 |
| ./r13-12-cotizaciones/cot_H_46120_tour.pdf | 0524cfcf651c5be7746be0610d09a77db0bb0f98e2e5080090a15220e540014d | 239342 |
| ./r13-12-cotizaciones/cot_H_46120_tour_escritorio.png | 232038fb8d28783e1d5c821412eef275f6cbcd3c066f641e3cea5593d99e1b50 | 386867 |
| ./r13-12-cotizaciones/cot_H_46120_tour_intermedio.png | e91fe9af98fff85bf9e2fd158a555af68a61cbba5acf76a7655f906c01cc3088 | 367018 |
| ./r13-12-cotizaciones/cot_H_46120_tour_movil.png | a89a4f92e399baa32d05b03fdbf4364b5c392cb70619af65bc6c746161a0a71f | 347317 |
| ./r13-12-cotizaciones/cot_I_46121_neto_historico.pdf | d96d2f16ab6f3f67edde0c6ea3711b63f0bbd3b58294b4ba7efdb1167a47851b | 234199 |
| ./r13-12-cotizaciones/cot_I_46121_neto_historico_escritorio.png | d864f31c32fad266127db5be10859f79a1e5726e788523ea370cd4c10ebe0e3b | 377053 |
| ./r13-12-cotizaciones/cot_I_46121_neto_historico_intermedio.png | dc203aa99faf14dd6e10d372fd715a397b5c25429bdc3dfc4b64d3ecccdf9e6d | 358094 |
| ./r13-12-cotizaciones/cot_I_46121_neto_historico_movil.png | f8f74f1cb303eb22d90c0c35b58dac6d2b68e59786a7ce8fed3f1c835fe5fcc6 | 338473 |
| ./r13-13-cotizaciones/A_cotizar_pantalla.png | 538080b5118138fb5baf90de5cd61029d3b4acc8de8619f1732e4eca3984e980 | 96797 |
| ./r13-13-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r13-13-cotizaciones/D_cambio_precio.png | bad5a64aeff0911634bad6e08cc20afe407e44d6230c671908549b4de72454c2 | 208638 |
| ./r13-13-cotizaciones/cot_A_P8_anonimo.pdf | 466cc1dbd2ba1d010343392b36f15bf4910e77a6486a5595e6a46b5b2356f518 | 240919 |
| ./r13-13-cotizaciones/cot_A_P8_anonimo_escritorio.png | 6a681865b4b8296415e4e8effb6a30cfd3b4b982bc0f214f1ed8cfdf4afaf572 | 389874 |
| ./r13-13-cotizaciones/cot_A_P8_anonimo_intermedio.png | f9a088191894112f54ab436458ba2912b1b2dc700cf1a680e3f4d00c484f1c5d | 369971 |
| ./r13-13-cotizaciones/cot_A_P8_anonimo_movil.png | 4e487bd24c3a7e40871925f1d2d7d281dc01b4fa930800785fc903e1940cbacd | 349517 |
| ./r13-13-cotizaciones/cot_B_46162_aliado.pdf | 584a60124b98769daa77d513ca9af1d31e937e64ee1224bafc053705c82e4fe8 | 241214 |
| ./r13-13-cotizaciones/cot_B_46162_aliado_escritorio.png | a357b5919a800493841b7fe3b298c73c5a93d70f4de75d38dc826a1b53437758 | 390021 |
| ./r13-13-cotizaciones/cot_B_46162_aliado_intermedio.png | f192c5160e67900093c4ef908774eea53bea3539aa7078d52c55dd6cda9390c3 | 369848 |
| ./r13-13-cotizaciones/cot_B_46162_aliado_movil.png | 821e1238f1209b60d68c712fbcf42cb92044d3ec7b08e1beba53b566d9568f97 | 349965 |
| ./r13-13-cotizaciones/cot_E_hotel_2noches.pdf | 3b5d00853ee00e7f0e3aca361b0fcd3352816b3e76433e3b26f2b2e261d26aab | 241005 |
| ./r13-13-cotizaciones/cot_E_hotel_2noches_escritorio.png | 9d15b2b164cb307fab21c7cece58ac93e3d94e344ba641e83dd2a279021de883 | 388566 |
| ./r13-13-cotizaciones/cot_E_hotel_2noches_intermedio.png | a62d8554349fdd0e2a25cbdc78de13de05f7fb4f6f71cc80165e4e3e16e4217c | 368725 |
| ./r13-13-cotizaciones/cot_E_hotel_2noches_movil.png | 429560cf83f5ed837a337338b0b92b83ea826c2a42f3a3c08c13079369938429 | 349119 |
| ./r13-13-cotizaciones/cot_G_46120_freelance.pdf | 5db6d07669eb0ad2878bb8e24b35e619ed8166a994f31c9866f5960eb87f2ce2 | 233767 |
| ./r13-13-cotizaciones/cot_G_46120_freelance_escritorio.png | 35f6f41a575c3091cee025b1e42ff816357c22292239413469212f7d2b3772f9 | 375562 |
| ./r13-13-cotizaciones/cot_G_46120_freelance_intermedio.png | 54753fc16511e40051dbd65e15b8843b14cb10301234d6285f319fe1d4ff99c9 | 356607 |
| ./r13-13-cotizaciones/cot_G_46120_freelance_movil.png | de0a53db54f9ee22077e8e8916b0298bc0215dc8196ce4fc52e50debbe2e7237 | 337348 |
| ./r13-13-cotizaciones/cot_H_46120_tour.pdf | fb171a419fc1e9b18075938567774916f0d4f3774d92333342bb654368b3bab6 | 239342 |
| ./r13-13-cotizaciones/cot_H_46120_tour_escritorio.png | 232038fb8d28783e1d5c821412eef275f6cbcd3c066f641e3cea5593d99e1b50 | 386867 |
| ./r13-13-cotizaciones/cot_H_46120_tour_intermedio.png | e91fe9af98fff85bf9e2fd158a555af68a61cbba5acf76a7655f906c01cc3088 | 367018 |
| ./r13-13-cotizaciones/cot_H_46120_tour_movil.png | a89a4f92e399baa32d05b03fdbf4364b5c392cb70619af65bc6c746161a0a71f | 347317 |
| ./r13-13-cotizaciones/cot_I_46121_neto_historico.pdf | 566b8b9c814876b7880e6ef5ee71f6b2d29dd029abfcf4fbb41ff9ceda9747e5 | 234199 |
| ./r13-13-cotizaciones/cot_I_46121_neto_historico_escritorio.png | d864f31c32fad266127db5be10859f79a1e5726e788523ea370cd4c10ebe0e3b | 377053 |
| ./r13-13-cotizaciones/cot_I_46121_neto_historico_intermedio.png | dc203aa99faf14dd6e10d372fd715a397b5c25429bdc3dfc4b64d3ecccdf9e6d | 358094 |
| ./r13-13-cotizaciones/cot_I_46121_neto_historico_movil.png | f8f74f1cb303eb22d90c0c35b58dac6d2b68e59786a7ce8fed3f1c835fe5fcc6 | 338473 |
| ./r13-14-asistencia/doc_46143_contrato_escritorio.png | d0d07a62ee09e8f78590c237756cd0ff54f97028e7240cebdc651dad98724077 | 404718 |
| ./r13-14-asistencia/doc_46143_contrato_intermedio.png | a0a80fce7c99258c4d2ec860583e93b558be06c0532b4174e3c60ee9c8990e24 | 383575 |
| ./r13-14-asistencia/doc_46143_contrato_movil.png | 97105ddf732ce52c4d1e1295019ce6cdfb537bcfb95726a1ec5ae44162e37040 | 360231 |
| ./r13-14-asistencia/doc_46143_enlace_escritorio.png | dd17051c0854f2b84a4fe1ff61897dd231fe9c120201d8ee42f3fbf30460921a | 403535 |
| ./r13-14-asistencia/doc_46143_enlace_intermedio.png | b9e8d644484b48486fb90a0aff9d0248ff3268a2ab692fd352b0a88eebd52ec7 | 382360 |
| ./r13-14-asistencia/doc_46143_enlace_movil.png | d3924de681b2d9595441012266228648d92ee7e92b4a7f0ba85c62da56ba655e | 359263 |
| ./r13-14-asistencia/documento_DTM-0001.pdf | 037643dd654940a5593b787b8e40ee4e8d854429e601e168a5de40ef84667051 | 249698 |
| ./r13-14-asistencia/documento_DTM-0002.pdf | 338992afece641a968a4e76b1b02daf19c6f8408d4d7a0ce28a2ed17ff1d8554 | 254392 |
| ./r13-15-pvpasist/categoria_P8_listado_interno.png | 372ba1ac49c9bdf83fbf66e271988185ad0a381e8254cacd79b87a2cfd6493f8 | 655378 |
| ./r13-15-pvpasist/categoria_P8_listado_publico.png | eeb27c063b9be2557595df8efc4cf1434c3836668f632bbe73fec16cf1446da2 | 202968 |
| ./r13-15-pvpasist/categoria_P8_matriz.png | fbaed00b1938487f42f60167dde96553b71fc2c53e7edd6396e74c75091b9740 | 195822 |
| ./r13-15-pvpasist/doc_46162_contrato_escritorio.png | 46c38558b28eceb55cc74f6e2ddbd71300ea1e04b053dc449377573b5122f7d2 | 395417 |
| ./r13-15-pvpasist/doc_46162_contrato_intermedio.png | 46133528638fca71feff0ba906b03bb9ca51d356c0ada9088a8db3730d3d2861 | 375286 |
| ./r13-15-pvpasist/doc_46162_contrato_movil.png | 77c458aa5b3bcca5ac4f0716064ead433c0eaccedf9bd56fb4695dc4dab9cf0d | 354057 |
| ./r13-15-pvpasist/doc_46162_enlace_escritorio.png | 9cb983b68398cf81eda78d2d90cdd957039e6bd4053430c6c66719c7d2c310b1 | 394321 |
| ./r13-15-pvpasist/doc_46162_enlace_intermedio.png | 3033b2a6a6b6c28e777dcce234382064c014a4168b5c2c202756433ba632cb11 | 374347 |
| ./r13-15-pvpasist/doc_46162_enlace_movil.png | 2d54040ad8dd36ad193170936e53af9a5fbb47bb34c0967301bfb2d73bfe76d8 | 353101 |
| ./r13-15-pvpasist/doc_46164_contrato_escritorio.png | 7398de286d4e341fd03f539d7248f43b1180d9285f237ebc3afa7061499eb983 | 404339 |
| ./r13-15-pvpasist/doc_46164_contrato_intermedio.png | 6f6398546c90c735a1f2513dba8fcbee2801ec8a574c7f8e0ae896357155c663 | 383381 |
| ./r13-15-pvpasist/doc_46164_contrato_movil.png | 4beca89b6dd91102ee8009c92ff20f5a8499c67c1581454dfc14c6bd82f69baa | 360248 |
| ./r13-15-pvpasist/doc_46164_enlace_escritorio.png | d8219ca0268bdd3c787e862a07d86072af9688e1143bc80b4f28bd37979ae454 | 403176 |
| ./r13-15-pvpasist/doc_46164_enlace_intermedio.png | a83b0643053df18e038577a01e2b23fc9c52656b21be369a6a9882e1fb97245a | 382336 |
| ./r13-15-pvpasist/doc_46164_enlace_movil.png | f84ca95f2ecc8779f07f0de7d014f070c5110d006b27a3de19e2935bf99ad3fc | 359329 |
| ./r13-15-pvpasist/documento_DTM-0003.pdf | c183b39784d43c5bd2ebbb530b4548992c72fb9df0eb321cb57e7e4e6dbaa49f | 252098 |
| ./r13-15-pvpasist/documento_DTM-0011.pdf | f840f8a303ec8a14d8d1dbad02bc6dee6cc9d472afc5f54f08a13764f072581e | 256693 |
| ./r13-15-pvpasist/documento_servicios_B1_DTM-0003.pdf | cb687d2f5e0caf5ad4ef76ea1a8fda40d0ae262415d26946977c459bb4144359 | 252098 |
| ./r13-15-pvpasist/documento_servicios_K1_DTM-0011.pdf | a290ed14ea7bb892314315f3b60e41c8c495145e0b5a52b2416546c5525fd90e | 256693 |
| ./r13-15-pvpasist/editor_pvp_fee3_calculadora.png | a68ee2e108e979b28bef2896f0e7eeda137e685f2f9b371a1cc62bb84b7e8fa1 | 380764 |
| ./r13-15-pvpasist/editor_pvp_fee5_tras_guardar.png | a69fd477e18f69ef620e6b1f4388200cb7dd5957ca0573b51415f134a2411f04 | 267219 |
| ./r13-15-pvpasist/servicios_A1_contrato.png | a3c8017f5e741719281b3af547a35f9f32586e7932dbef31734cb119cf800b63 | 312246 |
| ./r13-15-pvpasist/servicios_A2_contrato.png | 2f4fad8b910e143b00d24b6be7627cbe0b46a0738ed1af0969e2276131c3a000 | 328135 |
| ./r13-15-pvpasist/servicios_B1_contrato.png | 12f5a3893ac2be7d688c4e1788f808f09c53dbad4b471e8cf6ddbbc28959ecae | 325029 |
| ./r13-15-pvpasist/servicios_B2_contrato.png | 58cdfe0803ca9b2fadf343d360d80c41112068984545822849f8161e83f39510 | 340045 |
| ./r13-15-pvpasist/servicios_B3_contrato.png | e2c5a98ff0cf57e4720e5a7eb863668f144ccb1a9078d8d22854535106dff6e3 | 324944 |
| ./r13-15-pvpasist/servicios_B4_contrato.png | c2565a8895129773976fe3d1a6445a1aeb1176f6aeabd8c38c8e77864893edb3 | 336914 |
| ./r13-15-pvpasist/servicios_C1_contrato.png | 07e236529420f857c027759f72d81e288bf99ae284f90b8dcc95bfad5d367bf4 | 356680 |
| ./r13-15-pvpasist/servicios_C2_contrato.png | 235ab76f828038b43a9f049b8bf025e6c1dcde9a75194aa6329d8eebed8e4998 | 375452 |
| ./r13-15-pvpasist/servicios_C3_contrato.png | 000bedf2be445bf7e7f8366423b5e4f2cf7753e84e60e5906f8e97318411fc46 | 402531 |
| ./r13-15-pvpasist/servicios_D1_contrato.png | e8c1d9e5a1dca32f8624d62ab9b501793542458c3ce95c6a045605153fa1dadb | 352528 |
| ./r13-15-pvpasist/servicios_E1_contrato.png | 4ebca772fe638e4c825d4e73e5cd614a521cb3e8de3574059f19860ace94db8b | 316208 |
| ./r13-15-pvpasist/servicios_K1_contrato.png | bb2385dd86146f75fc20a6cb8d688f20f120f8c29511691e2ecde98a1f6d1d3c | 302291 |
| ./r13-15-pvpasist/servicios_K2_contrato.png | 7ffb61fdd7d954e40101e4b0311e155205c5ae07df0ad4fd53ccced6730c1151 | 317792 |
| ./r13-16-servicios/doc_46120_contrato_escritorio.png | 23a7267ca37e0043c3c28359db786fe4448a5d85acd8d757312374588d14026f | 408375 |
| ./r13-16-servicios/doc_46120_contrato_intermedio.png | 14298e84dd9377aa8cade2646bceffd09acc89e9065d4c08260f1836a8d17a4c | 387207 |
| ./r13-16-servicios/doc_46120_contrato_movil.png | 591f45550b3d6a790c2ba6aaab55bb7da53bcfe3205f8ce5d763dd37ef013f41 | 362789 |
| ./r13-16-servicios/doc_46120_enlace_escritorio.png | 76d3c9e8da962f5ab1384faa5cb9ffba75369ec600cd35174f31564e3b204c1d | 407263 |
| ./r13-16-servicios/doc_46120_enlace_intermedio.png | 494c694f5008f9cc996d388f0d7415186e91e897d4c35a6043c32e16eddfe72e | 386122 |
| ./r13-16-servicios/doc_46120_enlace_movil.png | d5a2b5fc12fa48022b711904b73c2a5b836e7fb56cce3c374d659346ff4be210 | 361763 |
| ./r13-16-servicios/doc_46122_contrato_escritorio.png | b6da9e6892b653ec326a1dc66f4af121d533d7d26f64fd1058fb7cd4b1725b9a | 458308 |
| ./r13-16-servicios/doc_46122_contrato_intermedio.png | d339a030542b4d5832aeb75d26c84ecce2452b0d8c3df090ce4a137f32e7ed1f | 434033 |
| ./r13-16-servicios/doc_46122_contrato_movil.png | b0e5bb2bb04dd84206c4c80b8de6c4542c028d796f9f36b69437778078f45298 | 381012 |
| ./r13-16-servicios/doc_46122_enlace_escritorio.png | ffd3e1a322b4e29b9264c8a4719d011fd6d322215ee4be239662ca080e3b7bcf | 457240 |
| ./r13-16-servicios/doc_46122_enlace_intermedio.png | 6be6514cd9e0bd5adedcb97e595cd4aacd4dd690ec97df28039fdbf84da54c3c | 432869 |
| ./r13-16-servicios/doc_46122_enlace_movil.png | 96112480a3947b2a0622b7872c7e104904aa0d65cc3abe032a2c6e1b19228684 | 380026 |
| ./r13-16-servicios/doc_46125_contrato_escritorio.png | d3c34f93c3e54fecc6edda570c5cb0a22f81b0ed6cd2c28c57b2a3e2279f7ee8 | 433220 |
| ./r13-16-servicios/doc_46125_contrato_intermedio.png | 4bd69c75ea5f19c476533881213b1a55758abfbbeae285baf07f6026d064a4dc | 411572 |
| ./r13-16-servicios/doc_46125_contrato_movil.png | a1fc1c304f76ec1704e257ef63ca2eac205c0d5334c6e475f7d71878764a80e2 | 376219 |
| ./r13-16-servicios/doc_46125_enlace_escritorio.png | d74536ca1a4b3ab9ed7750d6c5c5a7fb1e1ea72734a199743ac203e85db91363 | 432092 |
| ./r13-16-servicios/doc_46125_enlace_intermedio.png | 439f0ac7a25e2100c8494f341d203abc7faf65c04027e3fe76bbd3118848ac02 | 410443 |
| ./r13-16-servicios/doc_46125_enlace_movil.png | 5b240ba2e1cba9f9a6d34815c785d70026376dd79c13116395afbef2b983547d | 375090 |
| ./r13-16-servicios/documento_DTM-0003.pdf | 54a8726213f5b6cc9cb01a4a4ba8ed1cd10eebdde63eedede1b771233bf621a9 | 256281 |
| ./r13-16-servicios/documento_DTM-0004.pdf | 1aeda0df737bdb190e0172cbe228e4af44c396c16fe9a9229293fa81babc6008 | 258634 |
| ./r13-16-servicios/documento_DTM-0006.pdf | 3c93a9084674cea92a93ab9882b2468575c8c959c21854dfa9b09015c44cde79 | 317500 |
| ./r13-16-servicios/documento_DTM-0009.pdf | b54de111388684637438ede596765fa91552976558e3ed4ba67c6ddb4e47bb6c | 297207 |
| ./r13-16-servicios/documento_DTM-0010.pdf | 393c95f941d6b36f08d899441fd750b6edca8280debd0f448b9368baf48ab4e4 | 258298 |
| ./r13-16-servicios/documento_servicios_S10_DTM-0009.pdf | 81e2a5dfc7763aab44ed03bc803f38a1c8ca9cb30f137ba3ae6899127fa5ba05 | 297207 |
| ./r13-16-servicios/documento_servicios_S11_DTM-0010.pdf | 8e117aee136e7b184d341e4932ccd1e2b5da29b64df2f8f5b655e48930feab1b | 258298 |
| ./r13-16-servicios/documento_servicios_S3_DTM-0003.pdf | 190fceb4dc9b19a93ee3e2bf4ced3d45f46146e4938f870533707c6bbb096c72 | 256281 |
| ./r13-16-servicios/documento_servicios_S4_DTM-0004.pdf | 4c3fac063f7283ef49548b0d18138d813dc862c21c68443fa7bff16467239e32 | 258634 |
| ./r13-16-servicios/documento_servicios_S6_DTM-0006.pdf | e3f7349f1bc7b96fa8dd6f91166e9f0c8ae4165046e4cb664ffabfe729bddc2f | 317500 |
| ./r13-16-servicios/servicios_S10_contrato.png | 1bf21c9e8843cfa8aabd4c45f71f54af5a31b946f6de961153702e1468a92ac0 | 372135 |
| ./r13-16-servicios/servicios_S11_contrato.png | 34608496c03896f43902f1f9aee8b9d6e5c25fab443b7923f4829a284fdd9d47 | 325197 |
| ./r13-16-servicios/servicios_S11b_contrato.png | aabd38307e9ed6bdef40359242f55ae87ec7e5af2b5db519f44b2a204e1fcb35 | 309659 |
| ./r13-16-servicios/servicios_S12_contrato.png | 9ed5fa138d614705b2739eaabafcf69b52671be0463f10dd6b8fdcc40c2445fb | 330018 |
| ./r13-16-servicios/servicios_S13_contrato.png | 1b2a36788d9f5149ccb4587eab78460fbdf137a1819998dedd7a7e3755fd7144 | 388317 |
| ./r13-16-servicios/servicios_S1_contrato.png | 22acef5eab7b154914a7b188bd34de46f652a8a04db438216c5c5034e8d8d762 | 309725 |
| ./r13-16-servicios/servicios_S2_contrato.png | 970ea900f40136fe620d945aacbf72244cf5d09831ea10eabffb0478816da6bf | 308620 |
| ./r13-16-servicios/servicios_S3_contrato.png | 5aecb4bc6a4a473ce9f5ac954d7e42658e680d067c70507cc6e6a6b8f878b3ec | 318852 |
| ./r13-16-servicios/servicios_S4_contrato.png | 05424b764a43a0e840448a06a56b2a7fb1a6c86e7d69453a54621dd50b8e3d61 | 326753 |
| ./r13-16-servicios/servicios_S5_contrato.png | 84ed3c864f687f72774d45732f5b444b605ef0b3c2daffd4e13c5696d085c5b6 | 318816 |
| ./r13-16-servicios/servicios_S6_contrato.png | 203181d45831c8d6319cef5b9f320476da5ef78b5f1115cf556b59674ed33cc0 | 391185 |
| ./r13-16-servicios/servicios_S7_contrato.png | 040a0e6ac0d9cdeb41cfc2e46369fe21278643514db80ae35ba798ffd6930c31 | 305510 |
| ./r13-16-servicios/servicios_S9_contrato.png | 048ef844d3d9adbe76176393e6d790499ddd706ef5ab33c2f4e3e65cb497c98d | 311963 |
| ./r14-07-cotizaciones/A_cotizar_pantalla.png | 538080b5118138fb5baf90de5cd61029d3b4acc8de8619f1732e4eca3984e980 | 96797 |
| ./r14-07-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r14-07-cotizaciones/D_cambio_precio.png | bad5a64aeff0911634bad6e08cc20afe407e44d6230c671908549b4de72454c2 | 208638 |
| ./r14-07-cotizaciones/cot_A_P8_anonimo.pdf | 1d7b7e9f1e5c4f5d6fbf703af86099c77e3a7a6674a9958efc8d7d0985bfd615 | 240919 |
| ./r14-07-cotizaciones/cot_A_P8_anonimo_escritorio.png | 6a681865b4b8296415e4e8effb6a30cfd3b4b982bc0f214f1ed8cfdf4afaf572 | 389874 |
| ./r14-07-cotizaciones/cot_A_P8_anonimo_intermedio.png | f9a088191894112f54ab436458ba2912b1b2dc700cf1a680e3f4d00c484f1c5d | 369971 |
| ./r14-07-cotizaciones/cot_A_P8_anonimo_movil.png | 4e487bd24c3a7e40871925f1d2d7d281dc01b4fa930800785fc903e1940cbacd | 349517 |
| ./r14-07-cotizaciones/cot_B_46162_aliado.pdf | 250a85e1a1e80ec7c534779acd7a52046f1141ba7f4728a6336ef9b61a7a48ea | 241214 |
| ./r14-07-cotizaciones/cot_B_46162_aliado_escritorio.png | a357b5919a800493841b7fe3b298c73c5a93d70f4de75d38dc826a1b53437758 | 390021 |
| ./r14-07-cotizaciones/cot_B_46162_aliado_intermedio.png | f192c5160e67900093c4ef908774eea53bea3539aa7078d52c55dd6cda9390c3 | 369848 |
| ./r14-07-cotizaciones/cot_B_46162_aliado_movil.png | 821e1238f1209b60d68c712fbcf42cb92044d3ec7b08e1beba53b566d9568f97 | 349965 |
| ./r14-07-cotizaciones/cot_E_hotel_2noches.pdf | d1616cac5220fac762e0741e9bd062a77d081cf978b8af2152b8d6f5b9c6e786 | 241005 |
| ./r14-07-cotizaciones/cot_E_hotel_2noches_escritorio.png | 9d15b2b164cb307fab21c7cece58ac93e3d94e344ba641e83dd2a279021de883 | 388566 |
| ./r14-07-cotizaciones/cot_E_hotel_2noches_intermedio.png | a62d8554349fdd0e2a25cbdc78de13de05f7fb4f6f71cc80165e4e3e16e4217c | 368725 |
| ./r14-07-cotizaciones/cot_E_hotel_2noches_movil.png | 429560cf83f5ed837a337338b0b92b83ea826c2a42f3a3c08c13079369938429 | 349119 |
| ./r14-07-cotizaciones/cot_G_46120_freelance.pdf | 7daf92c71c46ccc615e085c7194d8d8bb007ffc34234445e3e11a839f29985bc | 233767 |
| ./r14-07-cotizaciones/cot_G_46120_freelance_escritorio.png | 35f6f41a575c3091cee025b1e42ff816357c22292239413469212f7d2b3772f9 | 375562 |
| ./r14-07-cotizaciones/cot_G_46120_freelance_intermedio.png | 54753fc16511e40051dbd65e15b8843b14cb10301234d6285f319fe1d4ff99c9 | 356607 |
| ./r14-07-cotizaciones/cot_G_46120_freelance_movil.png | de0a53db54f9ee22077e8e8916b0298bc0215dc8196ce4fc52e50debbe2e7237 | 337348 |
| ./r14-07-cotizaciones/cot_H_46120_tour.pdf | 540c434ea630c6aebac2fddc6409f6660d5e3c3b2a3e0cbd640fa122f50d1e6f | 239342 |
| ./r14-07-cotizaciones/cot_H_46120_tour_escritorio.png | 232038fb8d28783e1d5c821412eef275f6cbcd3c066f641e3cea5593d99e1b50 | 386867 |
| ./r14-07-cotizaciones/cot_H_46120_tour_intermedio.png | e91fe9af98fff85bf9e2fd158a555af68a61cbba5acf76a7655f906c01cc3088 | 367018 |
| ./r14-07-cotizaciones/cot_H_46120_tour_movil.png | a89a4f92e399baa32d05b03fdbf4364b5c392cb70619af65bc6c746161a0a71f | 347317 |
| ./r14-07-cotizaciones/cot_I_46121_neto_historico.pdf | 1d6a47c6ee0a12b53eeb8225ca408cf678efe5e52de42dab25f487e0df7acccf | 234199 |
| ./r14-07-cotizaciones/cot_I_46121_neto_historico_escritorio.png | d864f31c32fad266127db5be10859f79a1e5726e788523ea370cd4c10ebe0e3b | 377053 |
| ./r14-07-cotizaciones/cot_I_46121_neto_historico_intermedio.png | dc203aa99faf14dd6e10d372fd715a397b5c25429bdc3dfc4b64d3ecccdf9e6d | 358094 |
| ./r14-07-cotizaciones/cot_I_46121_neto_historico_movil.png | f8f74f1cb303eb22d90c0c35b58dac6d2b68e59786a7ce8fed3f1c835fe5fcc6 | 338473 |
| ./r14-08-pvpasist/categoria_P8_listado_interno.png | 372ba1ac49c9bdf83fbf66e271988185ad0a381e8254cacd79b87a2cfd6493f8 | 655378 |
| ./r14-08-pvpasist/categoria_P8_listado_publico.png | eeb27c063b9be2557595df8efc4cf1434c3836668f632bbe73fec16cf1446da2 | 202968 |
| ./r14-08-pvpasist/categoria_P8_matriz.png | fbaed00b1938487f42f60167dde96553b71fc2c53e7edd6396e74c75091b9740 | 195822 |
| ./r14-08-pvpasist/doc_46162_contrato_escritorio.png | 46c38558b28eceb55cc74f6e2ddbd71300ea1e04b053dc449377573b5122f7d2 | 395417 |
| ./r14-08-pvpasist/doc_46162_contrato_intermedio.png | 46133528638fca71feff0ba906b03bb9ca51d356c0ada9088a8db3730d3d2861 | 375286 |
| ./r14-08-pvpasist/doc_46162_contrato_movil.png | 77c458aa5b3bcca5ac4f0716064ead433c0eaccedf9bd56fb4695dc4dab9cf0d | 354057 |
| ./r14-08-pvpasist/doc_46162_enlace_escritorio.png | 9cb983b68398cf81eda78d2d90cdd957039e6bd4053430c6c66719c7d2c310b1 | 394321 |
| ./r14-08-pvpasist/doc_46162_enlace_intermedio.png | 3033b2a6a6b6c28e777dcce234382064c014a4168b5c2c202756433ba632cb11 | 374347 |
| ./r14-08-pvpasist/doc_46162_enlace_movil.png | 2d54040ad8dd36ad193170936e53af9a5fbb47bb34c0967301bfb2d73bfe76d8 | 353101 |
| ./r14-08-pvpasist/doc_46164_contrato_escritorio.png | 7398de286d4e341fd03f539d7248f43b1180d9285f237ebc3afa7061499eb983 | 404339 |
| ./r14-08-pvpasist/doc_46164_contrato_intermedio.png | 6f6398546c90c735a1f2513dba8fcbee2801ec8a574c7f8e0ae896357155c663 | 383381 |
| ./r14-08-pvpasist/doc_46164_contrato_movil.png | 4beca89b6dd91102ee8009c92ff20f5a8499c67c1581454dfc14c6bd82f69baa | 360248 |
| ./r14-08-pvpasist/doc_46164_enlace_escritorio.png | d8219ca0268bdd3c787e862a07d86072af9688e1143bc80b4f28bd37979ae454 | 403176 |
| ./r14-08-pvpasist/doc_46164_enlace_intermedio.png | a83b0643053df18e038577a01e2b23fc9c52656b21be369a6a9882e1fb97245a | 382336 |
| ./r14-08-pvpasist/doc_46164_enlace_movil.png | f84ca95f2ecc8779f07f0de7d014f070c5110d006b27a3de19e2935bf99ad3fc | 359329 |
| ./r14-08-pvpasist/documento_DTM-0003.pdf | 34aea7185a1b7a4ff8a2d4e9bf9e326cec09a4907021e14dde567df695d2c07d | 252098 |
| ./r14-08-pvpasist/documento_DTM-0011.pdf | 4b4124919b68da4ad595a6fc07cba3ddf34c7ebb8f9014c6f851ac735067eaa1 | 256693 |
| ./r14-08-pvpasist/documento_servicios_B1_DTM-0003.pdf | fcc9f453662d86bb4d5868615c3282e2abd45ba0fcef0eadc5608ffc90f5095a | 252098 |
| ./r14-08-pvpasist/documento_servicios_K1_DTM-0011.pdf | a150b2eba7979c953c839e149dcafe506efc641ce978d8e269a74e139b5bb534 | 256693 |
| ./r14-08-pvpasist/editor_pvp_fee3_calculadora.png | a68ee2e108e979b28bef2896f0e7eeda137e685f2f9b371a1cc62bb84b7e8fa1 | 380764 |
| ./r14-08-pvpasist/editor_pvp_fee5_tras_guardar.png | a69fd477e18f69ef620e6b1f4388200cb7dd5957ca0573b51415f134a2411f04 | 267219 |
| ./r14-08-pvpasist/servicios_A1_contrato.png | a3c8017f5e741719281b3af547a35f9f32586e7932dbef31734cb119cf800b63 | 312246 |
| ./r14-08-pvpasist/servicios_A2_contrato.png | 2f4fad8b910e143b00d24b6be7627cbe0b46a0738ed1af0969e2276131c3a000 | 328135 |
| ./r14-08-pvpasist/servicios_B1_contrato.png | 12f5a3893ac2be7d688c4e1788f808f09c53dbad4b471e8cf6ddbbc28959ecae | 325029 |
| ./r14-08-pvpasist/servicios_B2_contrato.png | 58cdfe0803ca9b2fadf343d360d80c41112068984545822849f8161e83f39510 | 340045 |
| ./r14-08-pvpasist/servicios_B3_contrato.png | e2c5a98ff0cf57e4720e5a7eb863668f144ccb1a9078d8d22854535106dff6e3 | 324944 |
| ./r14-08-pvpasist/servicios_B4_contrato.png | c2565a8895129773976fe3d1a6445a1aeb1176f6aeabd8c38c8e77864893edb3 | 336914 |
| ./r14-08-pvpasist/servicios_C1_contrato.png | 07e236529420f857c027759f72d81e288bf99ae284f90b8dcc95bfad5d367bf4 | 356680 |
| ./r14-08-pvpasist/servicios_C2_contrato.png | 235ab76f828038b43a9f049b8bf025e6c1dcde9a75194aa6329d8eebed8e4998 | 375452 |
| ./r14-08-pvpasist/servicios_C3_contrato.png | 000bedf2be445bf7e7f8366423b5e4f2cf7753e84e60e5906f8e97318411fc46 | 402531 |
| ./r14-08-pvpasist/servicios_D1_contrato.png | e8c1d9e5a1dca32f8624d62ab9b501793542458c3ce95c6a045605153fa1dadb | 352528 |
| ./r14-08-pvpasist/servicios_E1_contrato.png | 4ebca772fe638e4c825d4e73e5cd614a521cb3e8de3574059f19860ace94db8b | 316208 |
| ./r14-08-pvpasist/servicios_K1_contrato.png | bb2385dd86146f75fc20a6cb8d688f20f120f8c29511691e2ecde98a1f6d1d3c | 302291 |
| ./r14-08-pvpasist/servicios_K2_contrato.png | 7ffb61fdd7d954e40101e4b0311e155205c5ae07df0ad4fd53ccced6730c1151 | 317792 |
| ./r14-09-servicios/doc_46120_contrato_escritorio.png | 23a7267ca37e0043c3c28359db786fe4448a5d85acd8d757312374588d14026f | 408375 |
| ./r14-09-servicios/doc_46120_contrato_intermedio.png | 14298e84dd9377aa8cade2646bceffd09acc89e9065d4c08260f1836a8d17a4c | 387207 |
| ./r14-09-servicios/doc_46120_contrato_movil.png | 591f45550b3d6a790c2ba6aaab55bb7da53bcfe3205f8ce5d763dd37ef013f41 | 362789 |
| ./r14-09-servicios/doc_46120_enlace_escritorio.png | 76d3c9e8da962f5ab1384faa5cb9ffba75369ec600cd35174f31564e3b204c1d | 407263 |
| ./r14-09-servicios/doc_46120_enlace_intermedio.png | 494c694f5008f9cc996d388f0d7415186e91e897d4c35a6043c32e16eddfe72e | 386122 |
| ./r14-09-servicios/doc_46120_enlace_movil.png | d5a2b5fc12fa48022b711904b73c2a5b836e7fb56cce3c374d659346ff4be210 | 361763 |
| ./r14-09-servicios/doc_46122_contrato_escritorio.png | b6da9e6892b653ec326a1dc66f4af121d533d7d26f64fd1058fb7cd4b1725b9a | 458308 |
| ./r14-09-servicios/doc_46122_contrato_intermedio.png | d339a030542b4d5832aeb75d26c84ecce2452b0d8c3df090ce4a137f32e7ed1f | 434033 |
| ./r14-09-servicios/doc_46122_contrato_movil.png | b0e5bb2bb04dd84206c4c80b8de6c4542c028d796f9f36b69437778078f45298 | 381012 |
| ./r14-09-servicios/doc_46122_enlace_escritorio.png | ffd3e1a322b4e29b9264c8a4719d011fd6d322215ee4be239662ca080e3b7bcf | 457240 |
| ./r14-09-servicios/doc_46122_enlace_intermedio.png | 6be6514cd9e0bd5adedcb97e595cd4aacd4dd690ec97df28039fdbf84da54c3c | 432869 |
| ./r14-09-servicios/doc_46122_enlace_movil.png | 96112480a3947b2a0622b7872c7e104904aa0d65cc3abe032a2c6e1b19228684 | 380026 |
| ./r14-09-servicios/doc_46125_contrato_escritorio.png | d3c34f93c3e54fecc6edda570c5cb0a22f81b0ed6cd2c28c57b2a3e2279f7ee8 | 433220 |
| ./r14-09-servicios/doc_46125_contrato_intermedio.png | 4bd69c75ea5f19c476533881213b1a55758abfbbeae285baf07f6026d064a4dc | 411572 |
| ./r14-09-servicios/doc_46125_contrato_movil.png | a1fc1c304f76ec1704e257ef63ca2eac205c0d5334c6e475f7d71878764a80e2 | 376219 |
| ./r14-09-servicios/doc_46125_enlace_escritorio.png | d74536ca1a4b3ab9ed7750d6c5c5a7fb1e1ea72734a199743ac203e85db91363 | 432092 |
| ./r14-09-servicios/doc_46125_enlace_intermedio.png | 439f0ac7a25e2100c8494f341d203abc7faf65c04027e3fe76bbd3118848ac02 | 410443 |
| ./r14-09-servicios/doc_46125_enlace_movil.png | 5b240ba2e1cba9f9a6d34815c785d70026376dd79c13116395afbef2b983547d | 375090 |
| ./r14-09-servicios/documento_DTM-0003.pdf | af758050a9316cce5e2a715e276cfde1bbdb896cbb0c2a286f9060f6987ba38b | 256281 |
| ./r14-09-servicios/documento_DTM-0004.pdf | e1572c74c5e40d024251ac0ef9770b1ac56ec9086a9b66870804b7b97005d9f8 | 258634 |
| ./r14-09-servicios/documento_DTM-0006.pdf | 388390452545b2ee81641683e9fa95ec06a64e1a78dd587aac7181ac9291f806 | 317500 |
| ./r14-09-servicios/documento_DTM-0009.pdf | c4f29e4cc68c4326f35ed667d1de163e9661bccf7d0e89c3ba1fbcb951390ac3 | 297207 |
| ./r14-09-servicios/documento_DTM-0010.pdf | f39127eeae8426318f0e84610104cd5b9f2516348764bd74412a1e59c249af0e | 258298 |
| ./r14-09-servicios/documento_servicios_S10_DTM-0009.pdf | fb5ebd898baba17c198744265c20995590b8d7130558915227688463e57d2232 | 297207 |
| ./r14-09-servicios/documento_servicios_S11_DTM-0010.pdf | 16dd7b5f110dbebb9f49dab1a7db3883dbc7b0a453648bf12e6fe0d3924ea822 | 258298 |
| ./r14-09-servicios/documento_servicios_S3_DTM-0003.pdf | 2ae9e3141a1d7b419bcdf0c5a2f22d074c0f9973c54925377e1d8f3663cf5162 | 256281 |
| ./r14-09-servicios/documento_servicios_S4_DTM-0004.pdf | e34f06d8bb79c8e7ec5c570f3c215e02028c4d552b2974c1e97dee796e33e54b | 258634 |
| ./r14-09-servicios/documento_servicios_S6_DTM-0006.pdf | 3844d4d2ab722f583cd7b280070d5bca3a892ae1ecbf2a25801ac3cd81574af1 | 317500 |
| ./r14-09-servicios/servicios_S10_contrato.png | 1bf21c9e8843cfa8aabd4c45f71f54af5a31b946f6de961153702e1468a92ac0 | 372135 |
| ./r14-09-servicios/servicios_S11_contrato.png | 34608496c03896f43902f1f9aee8b9d6e5c25fab443b7923f4829a284fdd9d47 | 325197 |
| ./r14-09-servicios/servicios_S11b_contrato.png | aabd38307e9ed6bdef40359242f55ae87ec7e5af2b5db519f44b2a204e1fcb35 | 309659 |
| ./r14-09-servicios/servicios_S12_contrato.png | 9ed5fa138d614705b2739eaabafcf69b52671be0463f10dd6b8fdcc40c2445fb | 330018 |
| ./r14-09-servicios/servicios_S13_contrato.png | 1b2a36788d9f5149ccb4587eab78460fbdf137a1819998dedd7a7e3755fd7144 | 388317 |
| ./r14-09-servicios/servicios_S1_contrato.png | 22acef5eab7b154914a7b188bd34de46f652a8a04db438216c5c5034e8d8d762 | 309725 |
| ./r14-09-servicios/servicios_S2_contrato.png | 970ea900f40136fe620d945aacbf72244cf5d09831ea10eabffb0478816da6bf | 308620 |
| ./r14-09-servicios/servicios_S3_contrato.png | 5aecb4bc6a4a473ce9f5ac954d7e42658e680d067c70507cc6e6a6b8f878b3ec | 318852 |
| ./r14-09-servicios/servicios_S4_contrato.png | 05424b764a43a0e840448a06a56b2a7fb1a6c86e7d69453a54621dd50b8e3d61 | 326753 |
| ./r14-09-servicios/servicios_S5_contrato.png | 84ed3c864f687f72774d45732f5b444b605ef0b3c2daffd4e13c5696d085c5b6 | 318816 |
| ./r14-09-servicios/servicios_S6_contrato.png | 203181d45831c8d6319cef5b9f320476da5ef78b5f1115cf556b59674ed33cc0 | 391185 |
| ./r14-09-servicios/servicios_S7_contrato.png | 040a0e6ac0d9cdeb41cfc2e46369fe21278643514db80ae35ba798ffd6930c31 | 305510 |
| ./r14-09-servicios/servicios_S9_contrato.png | 048ef844d3d9adbe76176393e6d790499ddd706ef5ab33c2f4e3e65cb497c98d | 311963 |
| ./r14-10-asistencia/doc_46143_contrato_escritorio.png | d0d07a62ee09e8f78590c237756cd0ff54f97028e7240cebdc651dad98724077 | 404718 |
| ./r14-10-asistencia/doc_46143_contrato_intermedio.png | a0a80fce7c99258c4d2ec860583e93b558be06c0532b4174e3c60ee9c8990e24 | 383575 |
| ./r14-10-asistencia/doc_46143_contrato_movil.png | 97105ddf732ce52c4d1e1295019ce6cdfb537bcfb95726a1ec5ae44162e37040 | 360231 |
| ./r14-10-asistencia/doc_46143_enlace_escritorio.png | dd17051c0854f2b84a4fe1ff61897dd231fe9c120201d8ee42f3fbf30460921a | 403535 |
| ./r14-10-asistencia/doc_46143_enlace_intermedio.png | b9e8d644484b48486fb90a0aff9d0248ff3268a2ab692fd352b0a88eebd52ec7 | 382360 |
| ./r14-10-asistencia/doc_46143_enlace_movil.png | d3924de681b2d9595441012266228648d92ee7e92b4a7f0ba85c62da56ba655e | 359263 |
| ./r14-10-asistencia/documento_DTM-0001.pdf | 325afbb47cf6fc35f1d67410130952e236c9e657567bf544f2237d18f517d9c3 | 249698 |
| ./r14-10-asistencia/documento_DTM-0002.pdf | cb07087fa8f28d9e6d541afaf0b5dfdee3778b7a8e227590e73ca0ba09ee59ea | 254392 |
| ./r15-01-cotizaciones/A_cotizar_pantalla.png | 538080b5118138fb5baf90de5cd61029d3b4acc8de8619f1732e4eca3984e980 | 96797 |
| ./r15-01-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r15-01-cotizaciones/C_contrato_convertido_sin_cambios.png | 477a62a62ed3b95530b52207118e8aefe79293bf27626268e8cc3f0fa0edf998 | 404343 |
| ./r15-01-cotizaciones/D_cambio_precio.png | bad5a64aeff0911634bad6e08cc20afe407e44d6230c671908549b4de72454c2 | 208638 |
| ./r15-01-cotizaciones/cot_A_P8_anonimo.pdf | 6e8fa895de46aa8f2d6f9eb352b0d6264c3a6cd1a0f8070e8c995fe0434caf99 | 161936 |
| ./r15-01-cotizaciones/cot_A_P8_anonimo_escritorio.png | cd61703fcf23e274ef13ebe9986e6b54188554fcc826033e9bef39c1c2d54d04 | 99420 |
| ./r15-01-cotizaciones/cot_A_P8_anonimo_intermedio.png | 129d582c4ea35d7a05ecc4b3b82240f936ab45fb7b8b7c26ca43bc4e1a99abdb | 93669 |
| ./r15-01-cotizaciones/cot_A_P8_anonimo_movil.png | 137fccda29bd50692bdfb8086e8a6ce87f60f3f95a98f5c02aa13d9f16cc81e7 | 91164 |
| ./r15-01-cotizaciones/cot_A_P8_anonimo_print_corte1de1.png | 1a9f96196efc1c4c23d539fe768fc3eac099d4aacd86cbf0c07dbac861bf84c8 | 76857 |
| ./r15-01-cotizaciones/cot_B_46162_aliado.pdf | 2a0ac1e7b6fca12fdeaa79fd35d536cbaae602a36cf759b7c3410fa6fcb02379 | 162510 |
| ./r15-01-cotizaciones/cot_B_46162_aliado_escritorio.png | e9f8e13711bb2db659be3550f0354743050ab45f93c40a7d618fb8771d2e22de | 99796 |
| ./r15-01-cotizaciones/cot_B_46162_aliado_intermedio.png | c36ff44c5d2c5fda32f27ba3cb8646f351826af6767d86c23da120d11c729762 | 93804 |
| ./r15-01-cotizaciones/cot_B_46162_aliado_movil.png | badcc8871b8c5f38753d4323cffa190989424ec74f7f888c52ed6705f62289a6 | 91506 |
| ./r15-01-cotizaciones/cot_B_46162_aliado_print_corte1de1.png | d5ebdbecb30982ca989620e35f0ca13551d729f9a6b0bcf73ff83c9031e1c9d2 | 76408 |
| ./r15-01-cotizaciones/cot_E_hotel_2noches.pdf | e992a2dae744ad8bed6bb4bbee673e472ab0a445daa0db1274767963730dd50e | 162105 |
| ./r15-01-cotizaciones/cot_E_hotel_2noches_escritorio.png | 1007a0d4bbf236ab444427f93e3af32452d257aab0bc6b473995f9a5cdc4de57 | 98443 |
| ./r15-01-cotizaciones/cot_E_hotel_2noches_intermedio.png | cfd63d2b04c9cdba0f23c2c6b6f2991bcf33745640fd970e7b3aee7333466cf9 | 92828 |
| ./r15-01-cotizaciones/cot_E_hotel_2noches_movil.png | 79b197858a5cd46616d70c6d4e3998efaec74bb395d674c6b73ed91d15e8e803 | 90737 |
| ./r15-01-cotizaciones/cot_E_hotel_2noches_print_corte1de1.png | fac07c75fb23f6939d4a75a80e0a68dc47f8bf46158c83453337f56643aff36b | 76141 |
| ./r15-01-cotizaciones/cot_G_46120_freelance.pdf | ece482c812a90a8347065e9b14fba76884057dde9410d44b10d293defd85abd1 | 153295 |
| ./r15-01-cotizaciones/cot_G_46120_freelance_escritorio.png | cc21053535a2ca49622196e9dc0d9255369bc5777a1f0fba7c4d4bf0faf40e86 | 84881 |
| ./r15-01-cotizaciones/cot_G_46120_freelance_intermedio.png | 74d673e4648f57ec28d848b0eff00f743ac27e4285a8c9ab1f9a22686e924292 | 80447 |
| ./r15-01-cotizaciones/cot_G_46120_freelance_movil.png | 1f7f25892e9923fcca76f6d6e0b81478460db090d21b6f1cca2eca5db8cf2f7e | 78801 |
| ./r15-01-cotizaciones/cot_G_46120_freelance_print_corte1de1.png | d762191df5e12e2e4cff05b09f441968a02747f0bf7dab34f58773094389bca2 | 64219 |
| ./r15-01-cotizaciones/cot_H_46120_tour.pdf | ab61dee90fd93618a47d21db8907a4334bddf10979e7cd4e376c4cb84aeb7e95 | 159542 |
| ./r15-01-cotizaciones/cot_H_46120_tour_escritorio.png | d36c5da7731ecb124e65c98bf728065a26a0fc8af29f8250ce8864eacf52f6ff | 96254 |
| ./r15-01-cotizaciones/cot_H_46120_tour_intermedio.png | f72d68124ebed1fab8bfb51c4c00a291262da50c69981586bdff59de37f54447 | 90800 |
| ./r15-01-cotizaciones/cot_H_46120_tour_movil.png | fe353d6dc431e0209573fbeb8d837e3b21ee98ce0f2eddc70239baa2ab25ec32 | 88833 |
| ./r15-01-cotizaciones/cot_H_46120_tour_print_corte1de1.png | d021855bfbf9c9f183851404309533f388a1a9bde2c85bd3c8248dbc403fa315 | 74200 |
| ./r15-01-cotizaciones/cot_I_46121_neto_historico.pdf | d10bbceeeabff9893127d72f095b3d382ec37f107c3e0a95052eb49defdfe196 | 154128 |
| ./r15-01-cotizaciones/cot_I_46121_neto_historico_escritorio.png | b173d811694ccdc24b12cf77971852f75061bc1c75463fa3e67b68ff00ebf744 | 86624 |
| ./r15-01-cotizaciones/cot_I_46121_neto_historico_intermedio.png | 1793403b79179bc58d635821c3964698cd027d982c3fd75d6ad8002c3acd0bb0 | 81685 |
| ./r15-01-cotizaciones/cot_I_46121_neto_historico_movil.png | 9a8ca4cfbc94a3671b7e218adf89593746d9e9c570e58cdb4ba1dca10d451127 | 79858 |
| ./r15-01-cotizaciones/cot_I_46121_neto_historico_print_corte1de1.png | 05d9dcfbd85e5ed043e5e34371666fa95555bb3b1554b2a6421539c38f03cdb9 | 64667 |
| ./r15-02-cotizaciones/A_cotizar_pantalla.png | 538080b5118138fb5baf90de5cd61029d3b4acc8de8619f1732e4eca3984e980 | 96797 |
| ./r15-02-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r15-02-cotizaciones/C_contrato_convertido_sin_cambios.png | 477a62a62ed3b95530b52207118e8aefe79293bf27626268e8cc3f0fa0edf998 | 404343 |
| ./r15-02-cotizaciones/D_cambio_precio.png | bad5a64aeff0911634bad6e08cc20afe407e44d6230c671908549b4de72454c2 | 208638 |
| ./r15-02-cotizaciones/cot_A_P8_anonimo.pdf | 57d36825321f9a03569c55d5071f9aba22efff6ccd616a7907885fbf44b2308d | 161936 |
| ./r15-02-cotizaciones/cot_A_P8_anonimo_escritorio.png | cd61703fcf23e274ef13ebe9986e6b54188554fcc826033e9bef39c1c2d54d04 | 99420 |
| ./r15-02-cotizaciones/cot_A_P8_anonimo_intermedio.png | 129d582c4ea35d7a05ecc4b3b82240f936ab45fb7b8b7c26ca43bc4e1a99abdb | 93669 |
| ./r15-02-cotizaciones/cot_A_P8_anonimo_movil.png | 137fccda29bd50692bdfb8086e8a6ce87f60f3f95a98f5c02aa13d9f16cc81e7 | 91164 |
| ./r15-02-cotizaciones/cot_A_P8_anonimo_print_corte1de1.png | 1a9f96196efc1c4c23d539fe768fc3eac099d4aacd86cbf0c07dbac861bf84c8 | 76857 |
| ./r15-02-cotizaciones/cot_B_46162_aliado.pdf | e31dfa9b9e8d157c24a7aea3dbd8c58e0bd39e30bb2586eb4706b9d02b70ff5d | 162510 |
| ./r15-02-cotizaciones/cot_B_46162_aliado_escritorio.png | e9f8e13711bb2db659be3550f0354743050ab45f93c40a7d618fb8771d2e22de | 99796 |
| ./r15-02-cotizaciones/cot_B_46162_aliado_intermedio.png | c36ff44c5d2c5fda32f27ba3cb8646f351826af6767d86c23da120d11c729762 | 93804 |
| ./r15-02-cotizaciones/cot_B_46162_aliado_movil.png | badcc8871b8c5f38753d4323cffa190989424ec74f7f888c52ed6705f62289a6 | 91506 |
| ./r15-02-cotizaciones/cot_B_46162_aliado_print_corte1de1.png | d5ebdbecb30982ca989620e35f0ca13551d729f9a6b0bcf73ff83c9031e1c9d2 | 76408 |
| ./r15-02-cotizaciones/cot_E_hotel_2noches.pdf | 71c6afa6272f5dfd0d00d49549f155666d128088fa5da8982403056c1dae7e22 | 162105 |
| ./r15-02-cotizaciones/cot_E_hotel_2noches_escritorio.png | 1007a0d4bbf236ab444427f93e3af32452d257aab0bc6b473995f9a5cdc4de57 | 98443 |
| ./r15-02-cotizaciones/cot_E_hotel_2noches_intermedio.png | cfd63d2b04c9cdba0f23c2c6b6f2991bcf33745640fd970e7b3aee7333466cf9 | 92828 |
| ./r15-02-cotizaciones/cot_E_hotel_2noches_movil.png | 79b197858a5cd46616d70c6d4e3998efaec74bb395d674c6b73ed91d15e8e803 | 90737 |
| ./r15-02-cotizaciones/cot_E_hotel_2noches_print_corte1de1.png | fac07c75fb23f6939d4a75a80e0a68dc47f8bf46158c83453337f56643aff36b | 76141 |
| ./r15-02-cotizaciones/cot_G_46120_freelance.pdf | 828d03174abb61b362b95d0401e978769164fb06dfc786e5c1bba0101b4b7ac7 | 153295 |
| ./r15-02-cotizaciones/cot_G_46120_freelance_escritorio.png | cc21053535a2ca49622196e9dc0d9255369bc5777a1f0fba7c4d4bf0faf40e86 | 84881 |
| ./r15-02-cotizaciones/cot_G_46120_freelance_intermedio.png | 74d673e4648f57ec28d848b0eff00f743ac27e4285a8c9ab1f9a22686e924292 | 80447 |
| ./r15-02-cotizaciones/cot_G_46120_freelance_movil.png | 1f7f25892e9923fcca76f6d6e0b81478460db090d21b6f1cca2eca5db8cf2f7e | 78801 |
| ./r15-02-cotizaciones/cot_G_46120_freelance_print_corte1de1.png | d762191df5e12e2e4cff05b09f441968a02747f0bf7dab34f58773094389bca2 | 64219 |
| ./r15-02-cotizaciones/cot_H_46120_tour.pdf | 1a3dd6d43264d4557dc4f16df75e12b4ee2b0c68ca03824fde033067d5e4955b | 159542 |
| ./r15-02-cotizaciones/cot_H_46120_tour_escritorio.png | d36c5da7731ecb124e65c98bf728065a26a0fc8af29f8250ce8864eacf52f6ff | 96254 |
| ./r15-02-cotizaciones/cot_H_46120_tour_intermedio.png | f72d68124ebed1fab8bfb51c4c00a291262da50c69981586bdff59de37f54447 | 90800 |
| ./r15-02-cotizaciones/cot_H_46120_tour_movil.png | fe353d6dc431e0209573fbeb8d837e3b21ee98ce0f2eddc70239baa2ab25ec32 | 88833 |
| ./r15-02-cotizaciones/cot_H_46120_tour_print_corte1de1.png | d021855bfbf9c9f183851404309533f388a1a9bde2c85bd3c8248dbc403fa315 | 74200 |
| ./r15-02-cotizaciones/cot_I_46121_neto_historico.pdf | 67294afd133746d9092034c1af01f2f8ee5f845edf54fac401d5d195204b3e6f | 154128 |
| ./r15-02-cotizaciones/cot_I_46121_neto_historico_escritorio.png | b173d811694ccdc24b12cf77971852f75061bc1c75463fa3e67b68ff00ebf744 | 86624 |
| ./r15-02-cotizaciones/cot_I_46121_neto_historico_intermedio.png | 1793403b79179bc58d635821c3964698cd027d982c3fd75d6ad8002c3acd0bb0 | 81685 |
| ./r15-02-cotizaciones/cot_I_46121_neto_historico_movil.png | 9a8ca4cfbc94a3671b7e218adf89593746d9e9c570e58cdb4ba1dca10d451127 | 79858 |
| ./r15-02-cotizaciones/cot_I_46121_neto_historico_print_corte1de1.png | 05d9dcfbd85e5ed043e5e34371666fa95555bb3b1554b2a6421539c38f03cdb9 | 64667 |
| ./r15-pdf-paginas/cot_A_P8_anonimo_p1.png | 30ff2e11dbd9ddc66886b11bdbae8c7079c828902b557b8babb68fcef310edb1 | 132910 |
| ./r15-pdf-paginas/cot_A_P8_anonimo_p2.png | 02ec7ca8a7b9755a4fa6950aea4a49cb6766cc0adcccd5355f9083c9dde9278e | 26869 |
| ./r15-pdf-paginas/cot_B_46162_aliado_p1.png | b1acc61219004ca35dc3d182aa537e5ffcef8a13e29d9260a8fd8e397c809cd4 | 133609 |
| ./r15-pdf-paginas/cot_B_46162_aliado_p2.png | 02ec7ca8a7b9755a4fa6950aea4a49cb6766cc0adcccd5355f9083c9dde9278e | 26869 |
| ./r15-pdf-paginas/cot_E_hotel_2noches_p1.png | 217c193874bbd83cf2ce56b2e559be3e259aace673f818071fc75366aedb8fa7 | 131696 |
| ./r15-pdf-paginas/cot_E_hotel_2noches_p2.png | 02ec7ca8a7b9755a4fa6950aea4a49cb6766cc0adcccd5355f9083c9dde9278e | 26869 |
| ./r15-pdf-paginas/cot_G_46120_freelance_p1.png | 2c0f73e5f05318b5fb0deb0710638c29466754755486e0656ae72cfd0bdc038e | 111375 |
| ./r15-pdf-paginas/cot_G_46120_freelance_p2.png | 02ec7ca8a7b9755a4fa6950aea4a49cb6766cc0adcccd5355f9083c9dde9278e | 26869 |
| ./r15-pdf-paginas/cot_H_46120_tour_p1.png | b9d2a569e60ac24f2d2cb0041b0a346880f287d7e6e69fbeaa60b4bffd5ec640 | 129972 |
| ./r15-pdf-paginas/cot_H_46120_tour_p2.png | 02ec7ca8a7b9755a4fa6950aea4a49cb6766cc0adcccd5355f9083c9dde9278e | 26869 |
| ./r15-pdf-paginas/cot_I_46121_neto_historico_p1.png | 7624b2eb94cff13b490e8ba62184265b53f529e16a82dd9337a7fd95dd6d543c | 112843 |
| ./r15-pdf-paginas/cot_I_46121_neto_historico_p2.png | 02ec7ca8a7b9755a4fa6950aea4a49cb6766cc0adcccd5355f9083c9dde9278e | 26869 |
| ./r15b-01-cotizaciones/A_cotizar_pantalla.png | 538080b5118138fb5baf90de5cd61029d3b4acc8de8619f1732e4eca3984e980 | 96797 |
| ./r15b-01-cotizaciones/B_cotizar_aliado.png | 6cf10c59e196664ffcd2f086f691057503d996dde75b0b3820232540c05431d9 | 74184 |
| ./r15b-01-cotizaciones/C_contrato_convertido_sin_cambios.png | 477a62a62ed3b95530b52207118e8aefe79293bf27626268e8cc3f0fa0edf998 | 404343 |
| ./r15b-01-cotizaciones/D_cambio_precio.png | bad5a64aeff0911634bad6e08cc20afe407e44d6230c671908549b4de72454c2 | 208638 |
| ./r15b-01-cotizaciones/cot_A_P8_anonimo.pdf | 216d523282753be0b89d968ed6a3d997cd36d251d749213dcb76a1e28f4bbcad | 161821 |
| ./r15b-01-cotizaciones/cot_A_P8_anonimo_escritorio.png | cd61703fcf23e274ef13ebe9986e6b54188554fcc826033e9bef39c1c2d54d04 | 99420 |
| ./r15b-01-cotizaciones/cot_A_P8_anonimo_intermedio.png | 129d582c4ea35d7a05ecc4b3b82240f936ab45fb7b8b7c26ca43bc4e1a99abdb | 93669 |
| ./r15b-01-cotizaciones/cot_A_P8_anonimo_movil.png | 137fccda29bd50692bdfb8086e8a6ce87f60f3f95a98f5c02aa13d9f16cc81e7 | 91164 |
| ./r15b-01-cotizaciones/cot_A_P8_anonimo_print_corte1de1.png | dc0651783f1028221dd6e89c08eae740e7248326b6d0ddfd8ab48bf4e1838dd8 | 76338 |
| ./r15b-01-cotizaciones/cot_B_46162_aliado.pdf | cacc1b28238c9256b30e2596c1d01144d568c73414668ff07278a6d65ac73134 | 162389 |
| ./r15b-01-cotizaciones/cot_B_46162_aliado_escritorio.png | e9f8e13711bb2db659be3550f0354743050ab45f93c40a7d618fb8771d2e22de | 99796 |
| ./r15b-01-cotizaciones/cot_B_46162_aliado_intermedio.png | c36ff44c5d2c5fda32f27ba3cb8646f351826af6767d86c23da120d11c729762 | 93804 |
| ./r15b-01-cotizaciones/cot_B_46162_aliado_movil.png | badcc8871b8c5f38753d4323cffa190989424ec74f7f888c52ed6705f62289a6 | 91506 |
| ./r15b-01-cotizaciones/cot_B_46162_aliado_print_corte1de1.png | f2442b2560c75ea22f9546b82145bcfbb39923e398648ca9435a522887b09c01 | 75844 |
| ./r15b-01-cotizaciones/cot_E_hotel_2noches.pdf | 954ecd0f7ad95a5041c1a3773b9073ee753e99f38b8c8658949637a0d5b37348 | 161987 |
| ./r15b-01-cotizaciones/cot_E_hotel_2noches_escritorio.png | 1007a0d4bbf236ab444427f93e3af32452d257aab0bc6b473995f9a5cdc4de57 | 98443 |
| ./r15b-01-cotizaciones/cot_E_hotel_2noches_intermedio.png | cfd63d2b04c9cdba0f23c2c6b6f2991bcf33745640fd970e7b3aee7333466cf9 | 92828 |
| ./r15b-01-cotizaciones/cot_E_hotel_2noches_movil.png | 79b197858a5cd46616d70c6d4e3998efaec74bb395d674c6b73ed91d15e8e803 | 90737 |
| ./r15b-01-cotizaciones/cot_E_hotel_2noches_print_corte1de1.png | 0fea5486e022a86f772e091cf162cf9ac4e0c0da2d2a84d09af3f63382410cd9 | 75633 |
| ./r15b-01-cotizaciones/cot_G_46120_freelance.pdf | 1ce6a0917423bde0f5721ab6078c5b52bb93fe332c5025cea24cde469a05abc2 | 152374 |
| ./r15b-01-cotizaciones/cot_G_46120_freelance_escritorio.png | cc21053535a2ca49622196e9dc0d9255369bc5777a1f0fba7c4d4bf0faf40e86 | 84881 |
| ./r15b-01-cotizaciones/cot_G_46120_freelance_intermedio.png | 74d673e4648f57ec28d848b0eff00f743ac27e4285a8c9ab1f9a22686e924292 | 80447 |
| ./r15b-01-cotizaciones/cot_G_46120_freelance_movil.png | 1f7f25892e9923fcca76f6d6e0b81478460db090d21b6f1cca2eca5db8cf2f7e | 78801 |
| ./r15b-01-cotizaciones/cot_G_46120_freelance_print_corte1de1.png | ca5eef3523e3b7b38afc8ff7698b142a8180403825d615b42b89efd1e73e69a4 | 63749 |
| ./r15b-01-cotizaciones/cot_H_46120_tour.pdf | 1b6ae7f628f57d6e5d7039f1dcba18fe3a5fdc09dbe29c28b5b706d742d35587 | 159445 |
| ./r15b-01-cotizaciones/cot_H_46120_tour_escritorio.png | d36c5da7731ecb124e65c98bf728065a26a0fc8af29f8250ce8864eacf52f6ff | 96254 |
| ./r15b-01-cotizaciones/cot_H_46120_tour_intermedio.png | f72d68124ebed1fab8bfb51c4c00a291262da50c69981586bdff59de37f54447 | 90800 |
| ./r15b-01-cotizaciones/cot_H_46120_tour_movil.png | fe353d6dc431e0209573fbeb8d837e3b21ee98ce0f2eddc70239baa2ab25ec32 | 88833 |
| ./r15b-01-cotizaciones/cot_H_46120_tour_print_corte1de1.png | 480a682ebc00786b76d43eeff80c8fae68388ed4aa53267a5dcad2d65a8d1ab4 | 73669 |
| ./r15b-01-cotizaciones/cot_I_46121_neto_historico.pdf | 39acd36122e7a9f5360cabef81b1470797557e0a14eebfcc6841a4138365bbfd | 153210 |
| ./r15b-01-cotizaciones/cot_I_46121_neto_historico_escritorio.png | b173d811694ccdc24b12cf77971852f75061bc1c75463fa3e67b68ff00ebf744 | 86624 |
| ./r15b-01-cotizaciones/cot_I_46121_neto_historico_intermedio.png | 1793403b79179bc58d635821c3964698cd027d982c3fd75d6ad8002c3acd0bb0 | 81685 |
| ./r15b-01-cotizaciones/cot_I_46121_neto_historico_movil.png | 9a8ca4cfbc94a3671b7e218adf89593746d9e9c570e58cdb4ba1dca10d451127 | 79858 |
| ./r15b-01-cotizaciones/cot_I_46121_neto_historico_print_corte1de1.png | 7c440774d63fbf4d65c183e8e6debd8322c38a00343b3ec674a8553785f5dc3c | 64232 |
| ./r15b-pdf-paginas/cot_A_P8_anonimo_p1.png | b3a3200ea5eb0980be8a16923851c8e2fafa9c714df4a8ca51e68d04227f0d64 | 106160 |
| ./r15b-pdf-paginas/cot_A_P8_anonimo_p2.png | d430904a54f94b15e39b38b88dadf449c874dda30aff796b15ad7a605cb95c59 | 21674 |
| ./r15b-pdf-paginas/cot_B_46162_aliado_p1.png | 0054fdbfc6f98774b8978f252423989e03e1ce9c1fcbdc67d1a7e56359948e53 | 106870 |
| ./r15b-pdf-paginas/cot_B_46162_aliado_p2.png | d430904a54f94b15e39b38b88dadf449c874dda30aff796b15ad7a605cb95c59 | 21674 |
| ./r15b-pdf-paginas/cot_E_hotel_2noches_p1.png | 46169a5117583a898352bd88394f7d00648c15c985593bf588699e195f38e905 | 105241 |
| ./r15b-pdf-paginas/cot_E_hotel_2noches_p2.png | d430904a54f94b15e39b38b88dadf449c874dda30aff796b15ad7a605cb95c59 | 21674 |
| ./r15b-pdf-paginas/cot_G_46120_freelance_p1.png | 7f083aabcdaa1c4f74d52f52025aacf192c438e77e9e4ddf591fe1e6fe3b9f82 | 101297 |
| ./r15b-pdf-paginas/cot_H_46120_tour_p1.png | a0b9e572a7bd046def7cec95b188a601f07558a018caa3dd6ab26e7ab7874273 | 103112 |
| ./r15b-pdf-paginas/cot_H_46120_tour_p2.png | d430904a54f94b15e39b38b88dadf449c874dda30aff796b15ad7a605cb95c59 | 21674 |
| ./r15b-pdf-paginas/cot_I_46121_neto_historico_p1.png | fa617d65fde780d83ca173895f9640f0de99c2a4e21785a6448fd5c59abf0561 | 102300 |

## STATE BEFORE R14-1 (superseded) — build `k5WME4re7JmRp8MTxIOio`, migrations 371–373 applied in the synthetic database
Source fingerprint `faea7359ab7ed12f938e1f9a4c7dbc04465bcd345df1a501d9e4c430e7254c86` (1068 files): identical before the build, after the build, and after every run listed below (`logs/auditoria2/12_…`, `14_…`, `20_…`; `logs/final373/03_huella_fuente_DESPUES_pvpasist_servicios.txt`; repo copies `72_…`, `73_…`). No source change was made after the build.

| Real flow on the final build | Result | Browser requests (failed) / gateway | Log |
|---|---|---|---|
| `pvpasist` | **546 checks, 0 failures** | 4084 (0) / 5346 | `logs/final373/01_real_pvpasist_k5WME.log` |
| `servicios` | **638 checks, 0 failures** | 3421 (0) / 5138 | `logs/final373/02_real_servicios_k5WME.log` |
| `cotizaciones` (A–F, G–J, case N) | **182 checks, 0 failures** | 3080 (0) / 3765 | `logs/auditoria2/15_real_cotizaciones_AUDITORIA2.log` |
| `asistencia` | **117 checks, 0 failures** | — | `logs/auditoria2/16_real_asistencia_centinela_trigger.log` |

Each run is sequential, uses synthetic data in a disposable database (the owner's TEST data is never touched) and verifies, through the persisted rows and the rendered documents: contracts and prices (`ventas`), B2B commissions, supplier obligations per service/provider (`cuentas_por_pagar`/expected obligations with `servicio_id`), coverage dates, and the customer document and signed link at three widths and in print. Counted from the logs: `pvpasist` 249 contract/commission checks, 37 obligation checks, 72 document/mobile checks; `servicios` 312, 27 and 98. Example observed lines: `pvpasist` contract USD 422,00 with obligation `programa|368` and base commissionable USD 320; `servicios` contract COP 2.650.000 with `asistencia|120000|46131 ; programa|2300000`. The BEFORE INSERT trigger on `ventas` (migration 373) was active in all four runs. Memory (`logs/final373/memoria_muestras.csv`, 87 samples at 15 s): minimum free ≈ 3.71 GB, `vmmemWSL` maximum ≈ 1.26 GB; no supervisor termination. Unit/React suites are not re-run on this source (no executable code of their scope changed; the affected wiring tests were re-run, 177/177).

## HISTORY (superseded by the final state; kept for traceability)

## Builds and fingerprints
| Item | Value |
|---|---|
| Source fingerprint BEFORE the final build | `f9670236f0df26acc4c0f158c0005b1081a227976c2f5be1c34396c52ba99a9f` (1068 files) — `logs/08_huella_fuente_ANTES_build_final.txt` |
| Production build of that stage | `B1L0v3UlyBmvUAhf11pgg`, exit 0 — `logs/09_build_final_r13_definitivo.log` (superseded by `k5WME…`) |
| Source fingerprint AFTER the final build | identical (`f967…9a9f`, 1068 files) — `logs/10_huella_fuente_DESPUES_build_final.txt` |
| Build used by the earlier (superseded) runs below | `9W-A2AVf98R1Gxj8qVCA9` (`logs/01_build_final_r13.log`); its source differed from the then-final `B1L0…` only by four comment-only lines in `reservar/actions.ts`. Superseded by `k5WME…`. |

## Observed results
| Run | Result | Log |
|---|---|---|
| Real flow `cotizaciones` (A–F, G freelance, H anonymous + optional service + CRM, I historical NET, J conversion defence), run 3 | **180 checks, 0 failures**; browser 2963 requests / 4162 KiB, 0 failed; gateway 3567 requests | `logs/02c_real_cotizaciones_GHIJ_limpia.log` |
| Same, earlier runs (3 failures, then 1 failure — all wrongly set expectations, fixed in the script) | kept for traceability | `logs/02_…`, `02a_…`, `02b_…` |
| Real flow `pvpasist` at that time | not executed then (memory-supervisor stop, later Docker Desktop stopped by the host); **executed afterwards — see FINAL STATE** | `logs/03_real_pvpasist_INTERRUMPIDA_memoria.log` |
| Real flows `servicios`, `asistencia` at that time | not executed then (same blocker); **executed afterwards — see FINAL STATE** | — |
| `npm run test:unit` current tree | 11046 tests, 28 failing | `logs/04_unit_completa_actual.log` |
| `npm run test:unit` clean baseline (`HEAD b33d3810f`, temporary worktree, same command) | 11020 tests, 28 failing; **failing set identical** | `logs/05_unit_completa_base_HEAD.log`, `logs/unit_fallos_*.txt` |
| `test:react` current / baseline | 2186 tests, 52 failing / 2186 tests, 52 failing; identical set | `logs/06_react_actual_*`, `logs/07_react_base_*` |
| `test:react:461`, `:o1o4`, `:resto`, `test:calendar` | 28/28, 45/45, 66/66, 43/43 in both trees | `logs/06_…`, `logs/07_…` |
| 74-file batch (the five «unresolved» failures) | current 4 failing = baseline 4 failing (same names), and each also fails when run ALONE in both trees (not batch-only). The fifth failure (`reservarProgramaInterno: 47 puntos…`) was caused by this round and is fixed (52). | `logs/lote74_*`, `logs/aislado_*` |
| Migration lifecycle 371 | `test_371_ciclo_migracion.sh` 26/26 | — |
| Migration lifecycle 372 | `test_372_conversion.sh` all OK (validation without writes, two real connections, replay, repair, release, permissions, rollback) | — |
| Memory sampling during unit runs | free memory minimum ≈ 4.9 GB, 6 samples at 10 s — `logs/memoria_muestras_unit.csv` | |

## Real-flow regressions on `B1L0…` (superseded; Docker Desktop started on the owner's instruction; `aiomotor-db` left stopped by the owner)
All four runs: build `B1L0v3UlyBmvUAhf11pgg`, source fingerprint `f9670236…99a9f` (1068 files) before AND after (`logs/11_huella_fuente_DESPUES_corridas_reales.txt`; copy in repo `71_huella_tras_corridas_reales_r13.txt`). Each run was sequential, none was stopped by the supervisor.

| Run | Result | Browser / gateway | Log |
|---|---|---|---|
| `pvpasist` | **546 checks, 0 failures** | 4090 requests, 5323 KiB, 0 failed / 5348 | `logs/03_real_pvpasist.log` |
| `servicios` | **638 checks, 0 failures** | 3421 requests, 4420 KiB, 0 failed / 5138 | `logs/04_real_servicios.log` |
| `asistencia` | **117 checks, 0 failures** | 617 requests, 1461 KiB, 0 failed / 741 | `logs/05_real_asistencia.log` |
| `cotizaciones` (A–F, G, H, I, J) | **180 checks, 0 failures** | 2966 requests, 4161 KiB, 0 failed / 3567 | `logs/06_real_cotizaciones_GHIJ_build_final.log` |

Memory during these runs (`logs/memoria_muestras_real2.csv`, 138 samples at 15 s): minimum free ≈ 2.78 GB, `vmmemWSL` maximum ≈ 2.91 GB; the supervisor did not stop any of the four runs. The earlier interruptions (task `b7lkadhgk`, then `be0h2m59t` and sampler `bitikba7z`) are application-independent supervisor terminations, recorded verbatim in the addendum below and not counted as passes. This supersedes the «NOT verified» lines of the addendum.

## Audit follow-up (Codex round 13): claim recovery (migration 373) and restored tracked evidence
Source fingerprint **after** the fixes: `faea7359ab7ed12f938e1f9a4c7dbc04465bcd345df1a501d9e4c430e7254c86` (1068 files), identical before and after the build and after the runs (`logs/auditoria2/12_…`, `14_…`, `20_…`; copy `72_huella_build_auditoria2_r13.txt`). Final production build **`k5WME4re7JmRp8MTxIOio`**, exit 0 (`logs/auditoria2/13_build_final_auditoria2.log`).

| Item | Result | Evidence |
|---|---|---|
| Defect reproduced with 371+372 only (header inserted by A, B tries, A reverts) | B declares «ya convertida»; A's rollback then FAILS on `cotizaciones_numero_contrato_fkey`, leaving an incomplete contract linked to the quotation | `logs/auditoria2/17_test_373_recuperacion.log` (phase 1) |
| `test_373_recuperacion.sh` (371+372+373) | all OK: active work → «en curso» even with header; clean retry → exactly one complete contract; expired + header without completion mark → «revisar» (no link, no second contract); completion mark + failed link → recovered; expired holder fenced (header insert F4813, complete/close F4810); released identity fenced; unrelated contracts unaffected; **two real-connection races** (takeover vs late insert, and insert vs takeover); permissions; idempotence; rollback refused with data / restores 372 / re-apply | same log |
| `test_372_conversion.sh`, `test_371_ciclo_migracion.sh` (unchanged migrations) | all OK | `logs/auditoria2/18_…`, `19_…` |
| Real flow `cotizaciones` on `k5WME…` incl. the new case N (A paused with its header inserted → B through the real application is rejected, quotation not converted; after A reverts, the retry creates exactly one complete contract) | **182 checks, 0 failures**; browser 3080 requests / 4258 KiB, 0 failed; gateway 3765 | `logs/auditoria2/15_real_cotizaciones_AUDITORIA2.log` |
| Real flow `asistencia` on `k5WME…` (sentinel for the new BEFORE INSERT trigger on `ventas`, which every reservation crosses) | **117 checks, 0 failures** | `logs/auditoria2/16_real_asistencia_centinela_trigger.log` |
| Re-verification of `pvpasist` and `servicios` after migration 373 | **done on `k5WME…` — see FINAL STATE** (546/0 and 638/0); the unit/React suites were not repeated (identity/measurement/quotation wiring tests re-run: 177/177) | `logs/final373/…` |
| Tracked evidence restored | the **77** files deleted from the working tree (rounds 10: `r10-01` … `r10-05` and five `registro_r10_*` logs) were restored from `HEAD` (`git restore --source=HEAD --worktree`); `git hash-object` of each equals its `HEAD` blob (77/77); nothing is staged; no other path touched. Seven of them keep showing ` M` only because of the working-tree CRLF conversion (`i/lf w/crlf`); `git diff` for them is empty. | `logs/auditoria2/…` + this manifest |
| Memory | `logs/auditoria2/memoria_muestras_real3.csv` (15 s samples); no supervisor termination in these runs | |

## R14-1 (Codex) — public-visibility rule enforced server-side in the quotation actions — results on build Ez4hHoiqX9F4MQUrxX0Z8 (build superseded by R15-1)
Final production build **`Ez4hHoiqX9F4MQUrxX0Z8`** (built with the alternative gateway port **55461**: after the PC restart Windows reserved the port range 54443–54542, which contains the harness' default 54461–54463 — "Intento de acceso a un socket no permitido"; `real_461.sh/.mjs` now take `R461_P_GW/AUTH/REST`). Source fingerprint `8327bba146c42bb80cea3931ad00c1f7e203066e0dc4d7137ca586f68a0ba74c` (1068 files) identical before the build, after the build, before the last browser runs and after all of them (`logs/r14/09_…`, `11_…`, `13_…`, `19_…`; repo copy `74_…`). Supersedes the build `k5WME4re7JmRp8MTxIOio` of the sections below.

| Item | Result | Evidence |
|---|---|---|
| **Defect reproduced BEFORE the fix** (variant of the same source whose visibility check is switched off — `actions.ts` sha `99f987cf…195a`; build `OhjUumv19iPEBmmvRomjf`) | **47 checks, 18 failures**: for anonymous, agency and freelance, direct calls of the real server actions against an **unpublished** program, a published program **without destination**, and a program **unpublished after the page loaded** returned `ok:true` and **wrote quotations C-0003…C-0012** (cotizaciones 2→12) | `logs/r14/07_DEFECTO_previo_completo_todas_las_acciones.log`; first reproduction on `k5WME…`: `01_DEFECTO_previo_al_arreglo_build_k5WME.log` |
| A second public action had the same hole: `cotizarServiciosPrograma` (priced services of a Program, callable by anyone) | covered by the same rule; wiring test asserts it runs before any read | `pruebas/cotizacionPrograma461.wiring.test.ts` |
| **After the fix** — `visibilidad`: direct server-action calls (the real actions are captured from the page — id and exact body — and replayed over HTTP with each actor's session) | **51 checks, 0 failures**: control (published + destination) calcular/guardar ok for anonymous, agency, freelance; unpublished, no destination, and unpublished after page load → every calculation action and guardar **rejected** with the single message «Este programa no está disponible para cotizar.» (it does not reveal the cause); **no row written** in cotizaciones, personas, persona_observaciones, persona_capturas, crm_contactos, avisos, cotizacion_programa_intereses; visible again → works; anonymous replaying the portal's calcular/guardar → same; internal staff (operaciones) still opens and prices an **unpublished draft** (2.000.000) | `logs/r14/14_VISIBILIDAD_FINAL_build_Ez4hH.log` (and `12_…`, 47/0, before adding the anonymous-with-portal-actions phase) |
| Affected flows re-verified on `Ez4hH…` | `cotizaciones` **182/0** (browser 3081 requests, 0 failed); `pvpasist` **546/0** (4088, 0 failed); `servicios` **638/0** (3421, 0 failed); `asistencia` **117/0** (616, 0 failed) — the staff reservation form also calls `cotizarServiciosPrograma` | `logs/r14/15_…`, `16_…`, `17_…`, `18_…` |
| Wiring tests | `cotizacionPrograma461`, `identidadPropagacion`, `medicionFlujoWiring`: 178/178 | |
| Unit/React full suites | **not repeated** (unrelated to this change) | |
| Memory after the PC restart | `logs/r14/memoria_muestras_post_reinicio.csv`: 156 samples, minimum free ≈ 3.9 GB, `vmmemWSL` ≤ 1.1 GB; no supervisor termination | |
| Environment incidents (not application results) | (1) Edge/CDP port 9461 refused once with ~2 GB free (user game running) → `logs/r14/07a_…`; (2) the PC shut down during the retry → `07b_…` (only leftovers were mine; removed); (3) reserved port range, see above | |
| After the restart | Docker Desktop restarted (second time, on the owner's instruction); `aiomotor-db` untouched (stopped by the owner) | |


## Addendum — second `pvpasist` attempt (Docker Desktop started on the owner's instruction)
* Docker Desktop was found stopped by the host and started at the owner's request; `pg461b` was started (templates `plantilla352`/`plantilla461n` intact).
* `pvpasist` on final build `B1L0v3UlyBmvUAhf11pgg` was **stopped by the Claude Code memory guard again, before any check ran** (GoTrue and PostgREST had just started). Samples (`logs/memoria_muestras_real.csv`, 15 s): free 4.118 GB → 3.802 GB, commit 13.8 → 14.1 GB of 37.8 GB, `vmmemWSL` 2.48 → 2.71 GB (growing). The termination notice gives no threshold; the two observations (killed at ≈3.8–4.1 GB free during the real-stack start; unit runs completed at ≥4.9 GB free) are data points, **not** a proven threshold.
* Side effect to report: the unrelated container `aiomotor-db` is `Exited (137)` (SIGKILL) after that moment and was **not** restarted by this session (it was not stopped by this session either).
* Leftovers of this session were removed (`real461*` containers, network and database). Partial artifacts: `r13-08-pvpasist-INTERRUMPIDA/`, `logs/03_real_pvpasist_INTERRUMPIDA_memoria_2.log`.
* (At that point in time `pvpasist`, `servicios`, `asistencia` and G–J were not yet verified on a final build; all four were verified later — see FINAL STATE.)

### Exact supervisor notifications (verbatim; not application failures, not counted as passes)
Common text of every notice: *"Background command … was stopped because the system is running low on memory"*; note: *"Claude Code stopped it because the system was critically low on memory while the session was idle, which says nothing about the command or its own memory use, so there is nothing in it to debug. Do not start it again on your own…"*.
* Task `bafzc6yqc` (`cotizaciones`, 21:51 attempt, before the final build).
* Task `b7lkadhgk` (`pvpasist`, 22:55 attempt; stopped before any check).
* Tasks `be0h2m59t` (`pvpasist`) and `bitikba7z` (memory sampler), 12:20 attempt; stopped before any check.
