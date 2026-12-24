# PR #462 — corrections after Codex audit R1 (2026-12-23)

Scope: the two independently reproduced findings of `codex-review-462-r1-2026-12-23.md` (R462-1, R462-2), plus the equivalent omissions found while reviewing the affected paths. Nothing was staged, committed, pushed, deployed or run against a remote database.

## Working tree

- Base: `origin/main` `13b66e1c9` (PR #461 included). PR #462's own diff (`git diff origin/main...origin/nombres-mayusculas-clientes`) was applied **unstaged** in the isolated worktree `dspacios-travel/.worktrees/462-fix`, and the corrections were made on top. The final diff is therefore `git diff origin/main` plus the untracked files (`git status`). No textual conflict.
- Source fingerprint `07f4b54241906739f76dc3b8bef6462aec1d9047f83623b10bb6b932d8e3021e` (32 files, definition in the manifest); production build id `szETBPfsH5DWkowxgXFuv`, built after the sources were frozen (no source file is newer than the build).
- Evidence: outside Git, `C:/Users/Usuario/Documents/DspaciosEvidencia/PR462/ronda2/` (copy the folder to move it). Portable manifest with checksums: `docs/tecnico/evidencia-pr462-r2/manifest.json` (identical copy in the evidence folder). The rendered-document HTML, PNG and PDFs are new and live only there; existing evidence in Git was not touched.

## R462-1 — excluded CRM identities

Cause: `crearContacto` / `actualizarContacto` uppercased every category.

Fix (`lib/texto/mayusculas.ts`, `app/(crm)/crm/actions.ts`): `nombreContactoCrm(categoria, nombre)` uppercases only `cliente_final` and `pasajero` (the categories the owner authorised) and only trims every other category (`agencia`, `freelance`, `empresa`). The category is resolved first (`normCategoria`), so aliases like "Agencias" are decided correctly; on edit the rule of the **new** category applies. The CSV bulk loader (`cargarContactosMasivo`) writes to the same table and now follows the same rule. No category policy was invented and no historical row is rewritten. `app/(crm)/crm/b2b/actions.ts` (agency/freelance loader) was not touched and still preserves names.

## R462-2 — Programme quotations

Cause: `guardarCotizacionPrograma` built the name from the raw input and also kept the raw `cliente` in `payload`.

Fix (`app/(dashboard)/dashboard/reservar/actions.ts`): one authoritative representation, `aMayusculasNombre`, applied to nombres and apellidos at the write boundary and used for `cotizaciones.cliente`, `detalle.venta.cliente` (the snapshot the document renders) and `payload.cliente` (read later by the people registry and the conversion). Contact data, the B2B link (`payload.b2bAsistido`, aliado id) and historical quotations are untouched.

## Equivalent omissions found and fixed (scoped)

1. **Structured passenger columns and seat manifest.** PR #462 uppercased only the concatenated `contrato_pasajeros.nombre`. `contrato_pasajeros.nombres/apellidos` (post-RPC patch) and `sillas.pasajero_nombres/apellidos` (`p_datos_pasajeros`) stayed mixed-case at the four creation sites (manual contract; hotel reservation; multi-block reservation; Programme reservation). New `aMayusculasONulo` applied there. Passenger editing uses `payloadGuardarPasajeros` (already normalised by the PR; the RPC receives only `nombre`).
2. **NETO contract header edit — a defect introduced by PR #462.** `actualizarVenta` uppercased `ventas.cliente` unconditionally, but in a NETO contract that column holds the **agency/freelance fiscal identity**. The existing test `NETO: editar la cabecera…` caught it (it failed only with PR #462's code). Now NETO keeps the text as typed (trimmed); non-NETO is uppercased. Regression test added.
3. **Stale expectations.** Six existing tests asserted the old mixed-case names after PR #462 (`auditoria90H`, `bncTresSillasInfanteResponsable` ×2, `crmLeadsNormalizacion` ×2, `origenContactoTarifario42`) plus three in `crmLeadsDocumento.react.ts`. Expected values were updated to the intended upper-case form; ordering/identity assertions are unchanged. (Codex's affected run of four suites could not see these.)
4. Reviewed and left as is: import (`importarHistorico`: titular/abonos only, advisor/vendor untouched), flights (`editarPasajeroSilla`, `cargarPasajerosMasivo`: names only; document/advisor untouched), conversion of Programme quotations (`reservarPrograma` goes through `titularDeCliente`/`camposClienteVenta`: person in upper case, aliado identity preserved).

## Verification

| Check | Result |
|---|---|
| New tests prove the findings fail before and pass after | PR #462 state of the three action files: 14/18 + 4/4 fail (`01_before_pr462_state_fails.txt`); corrected: 70/70 + 34/34 (`02_after_new_and_touched_tests.txt`) |
| R462-1 through the real `crearContacto`/`actualizarContacto`/CSV | cliente_final, pasajero upper-case; agencia, freelance, empresa preserved; accents, Ñ, apostrophes, hyphens, trimmed borders, category change on edit, historical row untouched |
| R462-2 through the real `guardarCotizacionPrograma` | anonymous, internal, agency, freelance: row, snapshot, payload upper-case; B2B aliado id intact; historical quotation untouched |
| Conversion through the real `reservarPrograma` with `cotizacionProgramaId` | internal, agency, freelance (PVP-with-commission): `ventas.cliente`, `contrato_pasajeros.nombre/nombres/apellidos` upper-case; `agencia_nombre` / `freelance_nombre` as written |
| Rendered documents | real `/cot/[token]` page rendered for the four actors; shows `ANA-MARÍA MUÑOZ D'ÁVILA`, never the original form; Edge headless PDF/PNG in the evidence folder |
| Manual contract, flights | real `crearContrato` (cliente, structured columns, `p_datos_pasajeros`; advisor untouched) and `editarPasajeroSilla` |
| Migration 356 (PGlite, real chain) | `supabase/scripts/pglite_cadena/ciclo356.mjs`: 22/22 (`07_migration_356_pglite_cycle.txt`). Chain 1→378 **without** 356 → preflight → conversion before (mixed-case) → guard aborts on an altered 288 body → 356 → postcheck → conversion after (upper-case in `ventas`, `contrato_pasajeros`, `abonos`; quotation row untouched; agency/freelance and advisor preserved; replay idempotent; grants unchanged) → rollback (exact 288 md5, back to "applicable") → re-apply. |
| Types / lint | `tsc --noEmit` clean; ESLint clean on every new file |
| Production build | `next build` EXIT 0 on the frozen sources (`08_next_build.log`) |

Regression comparison against `origin/main` (same test files, main's versions of the 13 modified files swapped in and restored by checksum):
- `test:unit` full run: 11194 tests, 31 failures in 27 names; **all 27 also fail on main** with the same code (none attributable to this change, including the two `capturaTarifario40` ones: 80/82 in the four audited suites, identical failing names on main).
- React suites that import the changed modules or the checkout/quotation actions (67 files): 21 failures, **all identical on main**; no failure is exclusive to this change.
- Full `test:react:all` and the Docker/PostgREST/GoTrue real-stack runs were **not** executed (proportionate evidence; see limitations).

Resources: Windows host with ~3–4 GB free RAM. `tsc` needs `NODE_OPTIONS=--max-old-space-size=6144` (default heap aborts); build with 8192 took ~52 s; full unit run 47 s; PGlite chain ~4 s. PGlite was installed outside the repository (`@electric-sql/pglite@0.3.14`). No process of other sessions was stopped.

## Migration numbering

No additional SQL was needed and no existing migration was edited. Migration 356 sits in a numbering gap (`main` has 350–352, 355, 360–378); applying it after later migrations was verified (chain 1→378 without 356, then 356). Free numbers above 378 are untouched. 356 is **not re-runnable without a rollback** (its guard compares the function body with 288, so a second run aborts) — expected by design; preflight row 2 reports it.

## Remaining limitations

- Real-stack run (Postgres + PostgREST + GoTrue + browser against `next start`) was not done: Docker Desktop is not running on this machine. The substitute is the in-memory harness for the real Server Actions, PGlite for the real migration chain, and server-rendered documents.
- Other **quotation** writes still store the typed name and are not covered by the findings or by this correction: tarifario checkout comparativa (`app/tarifario/checkout/actions.ts` `nombre`, `lib/cotizacion/comparativa.ts`), the pending hotel request (`solicitudHotelActions.ts`), manual quotations (`lib/cotizacion/liquidacionManual.ts`). Contracts created from them are normalised later (manual: by migration 356; carts/Programmes: by TypeScript). Owner decision needed if the quotation itself must also be upper-case.
- `crm_leads` names are upper-cased by PR #462 (`validarEntradaLead`). The audit did not flag it and the owner scope names clients/passengers; leads are prospects, so this is an owner confirmation point.
- The rendered document PNG/PDF use synthetic data and `file://` (the logo image does not load); they prove the text, not the logo.
- Applying 356 to Production remains pending: preflight → 356 → postcheck, owner-run.
