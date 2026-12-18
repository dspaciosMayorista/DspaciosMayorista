# PR #461 — coordination handoff to another PC

## Purpose and state

This package transfers owner rules and the next review scope, not an implementation or merge authorization. Owner-facing communication is Spanish; executor/coordinator technical reports and prompts are English.

- Repository: `dspaciosMayorista/DspaciosMayorista`.
- Existing PR: https://github.com/dspaciosMayorista/DspaciosMayorista/pull/461
- PR head branch: `comision-b2b-programas`.
- Owner-pushed reviewed source commit: `5a24467e3e30f6eca599373597ca63fdffd303af`.
- Last local build: `au3heKNm6HpAIJ7aHRZ3J`.
- Application-source fingerprint: `9497a37a4b11cb5dc3817f86d5681eb2e6e6961574e2620883142a67f9a3bc4b`, 1072 files.
- Owner reports GitHub green and Netlify Preview ready. The latest owner Preview review introduces the open items in NEXT_REVIEW.md. Prior local audit closure is historical; production acceptance is NOT granted.
- TEST project: `hyavkmrgwgoirmpjwzsz`. Owner applied migration 374 and supplied all-OK postcheck. 371–373 had already passed. Do not rerun migrations blindly. Next free migration number was 375; verify current repository before allocating it.
- Production project `sbqvrckukbjzhtzqpyzg` is NOT a test target. No remote writes by agents.

## Read order

1. `rules/AGENTS.owner-snapshot.md`.
2. `rules/CODEX.md`, `rules/WORKFLOW_CODEX.md`, `rules/TEST_ACCEPTANCE.md`, `rules/VALIDACION_CONSUMO_VERCEL.md`.
3. `NEXT_REVIEW.md` and the prompt in `COORDINATOR_PROMPT.md`.
4. Included audit checkpoints and the source branch's technical round reports, particularly rounds 19 and 20.

Rule copies are owner-instruction snapshots, not instructions to blindly overwrite another PC's newer rules. Compare and reconcile differences first. Root CURRENT_GOAL on this PC still describes an older unrelated November task; it must not redirect this PR's handoff. Do not replace unrelated TASKS/DECISIONS/CURRENT_GOAL wholesale.

## Git transfer strategy

Use a separate `codex/coordination-pr461-handoff` branch based on the reviewed PR commit and commit ONLY `dspacios-travel/docs/handoff/pr461-other-pc/`. No new PR or Preview is necessary for transferring documentation. The receiving coordinator can fetch/read this branch, then implement future authorized work from the existing PR head in an isolated checkout. Do not merge this entire coordination branch into main or force-push the PR.

The owner executes staging, commit and push. Do not delete the coordination branch until the other PC confirms receipt. Deleting a branch does not erase its commits from Git history.

## Evidence and portability

New screenshots/PDFs/videos remain outside Git. `evidence-index/` contains lightweight checksum indexes only. The actual artifacts are NOT uploaded or transferred by this package and the original absolute Windows paths may not exist on another PC. Do not claim to have inspected absent artifacts. Request owner-authorized file transfer only if needed; do not purchase storage or upload externally.

The latest six owner screenshots show client/passenger information and remain local. Their relevant observations are described without copying personal information into Git in NEXT_REVIEW.md. No passwords, session files, browser profiles, environment files or productive credentials are included.

Preserve unrelated work and containers. The owner stopped aiomotor-db intentionally. This PC has intermittent Windows crashes, independently investigated; do not attribute those to application test failures or impose invented RAM thresholds. Run heavy checks sequentially and retain interrupted-run evidence without counting it as a pass.
