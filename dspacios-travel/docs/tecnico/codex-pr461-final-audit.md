# PR #461 — final Codex technical closure

Date: 2026-12-16. **Verdict: technically approved with declared observations.** G1 and G2 of the consolidated audit are closed. This is not owner acceptance, hosted validation, authorization to merge, or proof that production migrations are ready.

## Final source and evidence

- Build: `5VHbXrZtafmIsqPGSeCC0`.
- Independently recomputed input fingerprint: `0e032ce9d2d8d48a17140e3bb6b3f2a108a2e271aff96d3cfdffdd23d24654a1`, 1068 files; matches the build record.
- Six focused unit/wiring files passed independently under Codex, sequentially. Complete browser, SQL-concurrency and migration lifecycle runs remain executor evidence, reviewed rather than independently rerun.
- Final browser quotation run remains 242/248; six PDF reader encoding assertions were resolved by independent UTF-8 extraction of the same six PDFs, not by relabelling the browser run. All ten rendered PDF pages were visually inspected. Existing baseline unit/React failures remain explicitly reported, not green suites.
- Previously pushed evidence was preserved. New artifacts remain outside Git with the manifest; another PC needs the actual evidence folder as well as this repository.

## Gate closure

**G1 — local resources:** reviewed `real_461.mjs` resource-mode expectations/classification and `logs/g1/02_recursos_corrida2.log`, which reports 66 checks / zero failures. Settled changes: anonymous 1 action / 8 gateway calls; ally 2 / 16; internal assisted reservation 2 / 17. Rapid changes are debounced; spaced changes scale with interaction count. The 45-second quiet-state checks report zero Program-flow actions; persistent read errors do not start retries; navigation stops subsequent flow actions; two tabs have additive independent work. Internal notification-bell polling is separately counted, not claimed eliminated. First-run harness expectation failures remain disclosed. These are local synthetic measurements, not hosted CPU, invocation or billing measurements. G1 accepted without another heavy run.

**G2 — handoff:** `pr461-resumen-liberacion.md` is the single authoritative release summary; older claims are historical. Codex corrected one factual error in that summary and the Spanish guide: migration 372 already replaces the notification block of `solicitar_contrato_cotizacion` and uses active internal roles/tenant recipients rather than `config_solicitudes`; no additional migration/owner policy is needed for that alignment. These were documentation-only corrections; no rebuild is needed. G2 accepted.

## Remaining owner gates and observations

1. Owner acceptance of the current combined flow remains required. The Spanish guide describes the walkthrough; prior acceptance of earlier rounds does not automatically accept later features.
2. Before publishing this application revision, the owner must apply TEST 371 → 372 → 373, one at a time, each with its single-query preflight, migration and single-query postcheck. TEST identity is `hyavkmrgwgoirmpjwzsz`; never infer production state from this.
3. The next Preview follows corrections found after earlier Previews and must be explicitly understood as an exception to the planned single-final-Preview policy. Owner controls staging, commit, push and hosted verification; no automatic publication or merge.
4. Owner verifies hosted Auth, the walkthrough, idle/network behaviour and hosting metrics before production approval. Production needs its own migration preflights, including the preserved-notice bootstrap path for 355 where applicable.
5. Four quotation PDFs retain a payment/footer-only second page, with no clipping. This is a declared presentation observation; no one-page requirement is inferred. Services with a different currency, unsupported transfer/time-slot services, unverifiable extra-night commission bases, and historical NET assistance accounting limits remain as documented. This closure neither invents a conversion policy nor endorses historical accounting as correct.

No product source, database, container configuration, staging, commit, push, remote SQL or deployment was changed by Codex. Only audit/handoff documentation was written or corrected.
