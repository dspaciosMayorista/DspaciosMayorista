# PR #462 — R4: the last two universal-name omissions (2026-12-24)

Nothing was staged, committed, pushed or deployed; no remote SQL. Migration 379 (R3) was tested locally on a disposable PostgreSQL; it has **not** been applied to the shared TEST or production databases. This round adds no migration.

## 1. What changed (production code)

* `app/cms/actions.ts` — `testimonioToRow` now stores the testimonial author with the shared `aMayusculasNombre` on create and on every explicit save (`crearTestimonio`, `actualizarTestimonio`). City, rating, comment, image URL, order and active flag stay as typed. `toggleActivoTestimonio` writes only `activo`, so toggling never rewrites a historical name.
* `app/(crm)/crm/actions.ts` — `guardarEmailConfig` stores `remitente_nombre` with the shared `aMayusculasONulo` (empty → null). Sender e-mail, reply-to, API key, signature HTML, provider and active flag are untouched.
* Not changed: historical rows, frozen snapshots, existing Auth metadata, the external bot's profile writer (`salesbot_wa_traspasos.nombre_perfil`) — the latter stays explicitly **outside** the coverage claim (`politica-nombres-mayusculas.md` §5).

## 2. Tests

* New `pruebas/cmsCrmNombresMayusculas462.react.ts` (6 tests, real Server Actions on the in-memory harness; wired into `npm run test:react:462`): accents/ñ/apostrophe uppercase; non-name fields (city, comment containing an e-mail and phone, URL, rating/order, sender e-mail with capitals, reply-to, API key, signature HTML with attributes and a link) byte-identical; toggle does not rewrite a historical lower-case name; other rows untouched; empty sender name → null; required name; role guard.
* Fails before / passes after (observed): with the two lines reverted, the 3 behavioural tests fail (3 pass: they are guards); restored, 6/6 pass. Logs `ronda5/01_antes_cms_crm.log`, `02_despues_cms_crm.log`.
* Affected checks: `npm run test:react:462` 21/21; `crmContactosAcceso.wiring` + `mayusculasContactosYCotizacionPrograma462` 33/33; `tsc --noEmit` clean. Unrelated financial suites were not repeated.

## 3. Real local flow (observed) — rebuilt production build `rri_Nlcff3UxwsjyjbK8w`

Synthetic data, local PostgreSQL + PostgREST + GoTrue, Playwright/Edge with real login (`escenarios_cms_crm_462.mjs`, 6/6): CMS testimonial create, explicit edit, and toggle of a pre-existing mixed-case testimonial (name unchanged, `activo` flipped); CRM e-mail configuration save (sender name uppercase; e-mail, reply-to, key and signature HTML exact). The stack and app were stopped afterwards.

## 4. Source/build correspondence and resources

Build passed (BUILD_ID `rri_Nlcff3UxwsjyjbK8w`, built with the local Supabase URL/anon key) after the last production edit; the fingerprint and manifest are regenerated in `ronda5/` and `docs/tecnico/evidencia-pr462-r5/manifest.json`. Resources during the run: `ronda5/08_recursos.log` (host 3.4 GB free of 15.2 GB; `p462_pg` 199 MiB).

## 5. Limits

Testimonials and sender names already stored keep their typing (no backfill). Saving the e-mail configuration form re-sends the whole form, so the name is uppercased on any explicit save. Saving a testimonial from the editor uppercases its author even if only the comment changed.
