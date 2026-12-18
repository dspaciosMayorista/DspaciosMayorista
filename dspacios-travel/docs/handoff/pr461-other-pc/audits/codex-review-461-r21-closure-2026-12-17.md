# PR #461 — local audit closure after round 20

Verdict: APPROVED FOR THE NEXT RELEASE GATES. R20-1 is closed. This is not production merge approval or owner Preview acceptance.

## Independently verified by Codex

- BUILD_ID: `au3heKNm6HpAIJ7aHRZ3J`.
- Recomputed source fingerprint: `9497a37a4b11cb5dc3817f86d5681eb2e6e6961574e2620883142a67f9a3bc4b`, 1072 files, matching the report.
- Actual component diff changes only the service-inclusion footnote and its explanatory comment. It now refers to the package total, including when per-person tariffs cannot be shown.
- Both related React files were executed successfully: `documentosCliente94.react.ts` and `documentoProgramaServicios461.react.ts`, exit 0.
- All 294 round-20 external artifact-manifest entries match their SHA-256 hashes.
- Visually inspected final-build PDF rasters: anonymous infant quotation `r20-02-publica/publica_K_I2_p1.png` (COP 2,545,000, total-only presentation, service covers four passengers, corrected note) and NETO contract `r20-03-pvpasist/documento_servicios_O2_DTM-0014_p2.png` (adult 964,500, child 484,500, exact total 2,413,500, corrected note).
- Git staging was empty at inspection. Read the integral read-only migration-374 preflight.

The executor reports three final-build real-stack runs: pvpasist 1,364/0, publica 636/0, cotizaciones 283/0. Codex did not independently rerun those full modes. Earlier financial, notification and resource evidence retains its original builds; it is not represented as newly measured on this wording-only build.

## Residual documented limits

- Saved historical documents are not repriced. A party with infants and services may show the exact total without per-class tariffs when the saved evidence cannot establish them; the new note is accurate in that presentation.
- The new infant USD calculations have focused unit evidence; the new real-stack infant cases were COP.
- Mandatory group-priced services lead to Consultar/unavailable in public self-service; internal staff can calculate the group price.
- Unsupported service/program currency combinations remain rejected. Realized exchange differences remain separate work.
- Local resource measurements do not establish hosted billing, cold-start or production performance.

## Next gates, in order

1. Owner runs migration 374 preflight in TEST `hyavkmrgwgoirmpjwzsz`; inspect the returned verdict before providing the migration. Then owner applies 374 and runs its integral postcheck. 371–373 already passed TEST postchecks.
2. Prepare a scoped review of the Git file list and direct owner commands to update the existing PR. Exclude new screenshots/PDFs, browser state and unrelated changes; preserve already-pushed evidence.
3. Another Preview is necessary because the owner found defects in the earlier Preview. This is the documented exception to the planned single Preview. Owner verifies that corrected Preview before production acceptance.
4. Production migration compatibility and owner acceptance remain separate gates. Do not assume TEST migrations are installed in production. No merge is authorized here.

No application code, staging, commit, push, remote SQL, services or deployments were changed by Codex during this closure.
