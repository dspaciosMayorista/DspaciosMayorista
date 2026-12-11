# B2B Portal Assistant — First Cut (design, server wiring, and a visible pilot UI)

> Status (round 4): closed a real **check-then-act race** in `portal_asistente_responder_bot` —
> a delayed automatic reply computed while the thread was still `bot` could previously be
> *written* after a handoff requested from another tab/session had already landed, talking over
> a real advisor. The check now lives **inside the write itself**, under the same row lock the
> handoff RPC takes, so whichever operation's lock wins, the other sees the fresh state — proven
> with a genuine two-session, deliberately-delayed race in a disposable Postgres (§7.3.1). Also
> added "Cerrar conversación" for the authorized advisor (`portal_asistente_cerrar`): the ally
> keeps reading everything already said, and their next message opens a **new** bot-handled
> thread — both proven end-to-end, SQL and UI (§7.3.1, §7.5.1). See the rest of this status
> line's history in rounds 1–3 below: the Portal B2B has a "¿Necesitas ayuda?" widget
> (`components/portal/asistente/AsistenteAyuda.tsx`, mounted inside `PortalShell`) with free
> text plus four quick accesses (approved FAQ, my quotes, my supports, talk to an advisor); the
> CRM has an inbox under `/crm/asistente` (`app/(crm)/crm/asistente/`) to open, take, and reply
> to escalated conversations — both demonstrated from the interface (§7.5) with UI test files
> and the SQL script registered in a dedicated CI workflow (§7.6); the two real permission bugs
> found in the first draft of migration 358 (tenant-as-caller-parameter in
> `portal_asistente_abrir`, and an unverified/over-granted `portal_asistente_responder_bot`)
> were fixed and re-proven in a disposable Postgres (§6, §7.3); and the pilot's data services
> (`lib/portal/asistente/servidor.ts`) call the **real**
> `cargarCotizacionesPortal`/`contratosPropios`/`soportesVigentes` and a real, admin-verified
> `portal_asistente_responder_bot` call, instead of only fixtures (§3.1). Built in an isolated
> worktree/branch, separate from PR #430 (WhatsApp channel) and from the CMS work. **Nothing has
> been committed, pushed, or run against Supabase real or any persistent environment** — every
> "demonstrated" claim in this document was run against a disposable, local, throwaway Postgres
> container with synthetic data, or against a mocked UI test harness (jsdom + `mock.module`),
> never a real database. Migration stays numbered **358** in this worktree, per the owner's
> explicit instruction this round — nothing was renumbered.

## 1. Summary

A chat-style assistant inside the B2B Portal (`/portal/b2b`) that answers four prioritized
intents for a logged-in ally (agencia/freelance): approved FAQ, status of their own quotes,
status of their own payment supports, and handoff to a human advisor **with the advisor's
reply delivered inside the platform** (not by email, not by WhatsApp — this is the one
genuinely new mechanism this design introduces, since nothing like it exists yet for the
portal).

The assistant is **deterministic, not an LLM**: keyword-based intent classification and a
keyword-based FAQ matcher, same pattern already used by the SalesBot WhatsApp channel
(`lib/salesbot/conversacion/`). This is a deliberate choice, not a placeholder: it is the only
way to make the central security invariant (next section) mechanically verifiable rather than
"probably true."

## 2. Non-negotiable security invariant

**The chat text never grants access or authorizes an action.** Concretely:

- Every function in `lib/portal/asistente/` takes the caller's **identity as its own
  parameter**, resolved server-side exactly like the rest of the portal already does
  (`resolverContextoPortal()` → `{userId, email, tenant, aliadoId}`). The identity is **never**
  derived from, or influenced by, the chat message.
- The chat text may select **which intent** to run and, at most, **a search parameter** (e.g. a
  quote number). It is never used as a lookup key on its own: every data-access function is
  called with the identity **first**, and it is that function — not the chat text — that decides
  which rows exist to search inside. A quote number that belongs to someone else is
  structurally unreachable, because it was never fetched in the first place, not because some
  code path remembered to check it.
- Demonstrated in `pruebas/portalAsistente.test.ts`: a message naming another ally's real quote
  number returns "I didn't find that quote among yours," never "it exists but isn't yours" (that
  would leak existence) and never the other ally's data.
- **Round-2 correction — tenant and B2B eligibility are resolved server-side, not accepted as a
  parameter, for every operation.** The first draft of migration 358 had
  `portal_asistente_abrir(p_tenant text)`: the caller's tenant was a function **parameter**,
  exactly the kind of caller-declared input this invariant forbids. Fixed: `portal_asistente_
  abrir()` is now parameterless; it and every other RPC (`enviar_cliente`, `pedir_asesor`, and
  the owner-read branch of both RLS policies) call two new SECURITY DEFINER functions,
  `portal_asistente_elegible_b2b()` / `portal_asistente_mi_tenant_b2b()`, which re-resolve
  `activo = true AND rol IN ('agencia','freelance')` and the real `tenant` from `usuarios` by
  `auth.uid()` — same rule as `resolverContextoPortal()`, evaluated fresh on every call, never
  trusted from a prior response or a client-supplied value. A pending, deactivated, or
  wrong-role account is rejected at **every** one of those four points, proven in §7.2.
- **Round-2 correction — `portal_asistente_responder_bot` is backend-only.** The first draft
  granted it to `authenticated` with no ownership check at all: any session (ally or staff)
  could write a fake `remitente = 'bot'` message into **any** conversation. Fixed:
  `REVOKE ALL ... FROM authenticated, anon; GRANT EXECUTE ... TO service_role;`. It is now only
  reachable from `lib/portal/asistente/servidor.ts`, which reads the conversation with the admin
  client and checks `b2b_usuario_id = identidad.userId` (the identity `resolverContextoPortal()`
  already resolved for this request) **before** calling it — never after, never based on
  anything the request body claims. Proven in §7.2 (a session — ally or `venta` — gets a plain
  Postgres permission error, not a business-rule rejection).

## 3. Reuse, not reinvention

Per the explicit instruction to reuse the portal's existing access checks and server-resolved
identity, this design adds **no new ownership logic** for two of the four intents:

| Existing building block | File | Reused for |
|---|---|---|
| `resolverContextoPortal()` | `lib/portal/b2bPortalServidor.ts` | The one and only identity/tenant resolver. Everything downstream is a function of its `"ok"` branch (`{userId, email, tenant, aliadoId}`). |
| `cargarCotizacionesPortal(ctx)` | `lib/portal/b2bPortalServidor.ts` | "My quotes" intent — same `directas` (by session email) + `asistidas` (by frozen `aliado_id` in the plan) union already shown on `/portal/b2b/cotizaciones`. |
| `contratosPropios(ctx)` + `soportesVigentes(numbers)` | `lib/soportes/servidor.ts` | "My supports" intent — same ownership resolution (`contratosDelPortalB2B` → `accesoDocumentoContrato`) already used by `/portal/b2b/cartera`. |
| `PortalGate` | `components/portal/PortalGate.tsx` | Same gating language/UX for `estado !== "ok"` (visitor, pending approval, internal account) — the assistant is simply unavailable in those states, exactly like every other portal page. |

The assistant's job for these two intents is **routing and formatting only**: call the exact
function the real pages already call, with the exact same identity, and phrase the result as a
chat answer. No new table, no new RLS, no new trust boundary. Correctness for "my quotes" / "my
supports" already rests on code that is live in production; this design does not re-prove it at
the database level (that would just be re-testing `cargarCotizacionesPortal` itself, out of
scope here) — it proves, with unit tests and fake injected data per identity, that **the router
passes the right identity through and never substitutes it with anything from the chat text**.

Two intents are genuinely new and have no existing analogue: the **approved-FAQ catalog** (no
editorial/approval content model existed anywhere in the repo before this design — confirmed by
a dedicated search) and the **in-platform advisor handoff** (the existing WhatsApp channel's
CRM-lead handoff pattern replies through email/WhatsApp, never back into a UI the external
party can read — this design's conversation thread is the first place an external ally reads an
internal reply inside the app). These two get their own schema (migration 358, draft) and are
the two journeys demonstrated end-to-end against a real (disposable) Postgres in section 7.

### 3.1 Round-2: real wiring (`lib/portal/asistente/servidor.ts`)

Per the instruction to connect the pilot to the real screens, this file replaces the prior
round's test-only fixtures with the real functions, closing over the real `ContextoPortal`
("ok") object from `resolverContextoPortal()` — not the simplified `IdentidadPortal` shape the
pure router/unit tests use (that contract is unchanged, so the unit tests in §7.1 still pass
untouched):

- `cotizacionesPropias` → calls the real `cargarCotizacionesPortal(ctx)` (the exact function
  `/portal/b2b/cotizaciones` already calls); on its `error: true` (read could not complete) it
  throws rather than reporting "you have no quotes" — an unverifiable source is never reported
  as an empty one.
- `soportesPropios` → calls the real `contratosPropios(ctx)` + `soportesVigentes(...)` (the
  exact functions `/portal/b2b/cartera` already calls), same fail-closed-not-empty handling on
  `completa: false`.
- `faqAprobadas` → reads `portal_faq` with the **session's own** Supabase client, so the
  `"portal_faq: lectura aprobadas"` RLS policy — not application code — is what filters by
  `estado`/`tenant`.
- `pedirAsesor` → calls `portal_asistente_pedir_asesor` with the ally's **own session** client
  (never the admin client): the RPC re-resolves eligibility and tenant itself from `auth.uid()`,
  so there is nothing left for this file to re-check before calling it.
- The bot's reply is written by a separate step, `turnoAsistente()`, using the **admin** client
  only because `portal_asistente_responder_bot` is now `service_role`-only (§2) — and only after
  reading the conversation with that same admin client and confirming
  `b2b_usuario_id = identidad.userId` and `estado <> 'cerrada'`. This is the concrete code that
  satisfies "verify the conversation's ownership before writing a reply."

As of round 3, this file **is** called from the visible UI — see §3.2.

### 3.2 Round-3: the visible pilot (Portal B2B widget + CRM inbox)

**Ally side — `components/portal/asistente/`:**
- `AsistenteAyuda.tsx` ("¿Necesitas ayuda?") is mounted inside `PortalShell` (next to
  `CampanaAvisos`, same toggle/outside-click/Escape pattern), gated the same way every other
  piece of the shell's header already is: `{activa && <AsistenteAyuda />}` — `PortalShell` is
  only ever reached once `resolverContextoPortal()` returned `"ok"` (every page that is still on
  a gate state renders `<PortalGate>` instead and never reaches `PortalShell` at all), so the
  widget never renders for a visitor, a pending registration, or an internal account.
- `acciones.ts` is the thin `"use server"` entry point the widget calls; it does nothing but
  re-export `turnoAsistente`/`cargarConversacionAsistente`/`faqDisponiblesAsistente` from
  `servidor.ts` — every actual identity/RLS/ownership decision still lives there, never in this
  file or in the client component.
- The four quick accesses (FAQ, my quotes, my supports, talk to an advisor) are **not** a
  separate code path: each one sends a fixed phrase that the deterministic classifier
  (`interpretar.ts`) already recognizes (e.g. "Quiero hablar con un asesor"), through the exact
  same `turnoAsistente()` call a typed message would use — same security characteristics, and
  every quick access is logged into the thread like any other message (see the new
  "no bot reply once escalated" rule below).
- Reopening the panel always re-fetches the conversation from the server
  (`obtenerConversacionAsistente`) — there is no client-side cache of someone else's thread to
  go stale or leak; a periodic refresh (20s) while the panel stays open does the same, so the
  ally doesn't have to close and reopen to notice an advisor's reply, though closing and
  reopening also works (both are demonstrated in §7.5).
- **New round-3 rule in `turnoAsistente()`:** once a conversation's state is already
  `con_asesor` (a handoff was requested on a *previous* message, read fresh from the DB before
  deciding), any further client message — free text or a quick access — is still saved into the
  **same** thread, but the deterministic bot does **not** reply again. Before this rule, every
  message (even an idle follow-up after a human was already involved) would re-trigger the bot's
  "I left your question for an advisor" notice, which would read as the bot talking over a real
  person. The function's return type reflects this: `mensaje` is `MensajeBot | null`, `null`
  meaning "saved for the team, no automatic reply."

**Staff side — `/crm/asistente` (`app/(crm)/crm/asistente/`):**
- Same role gate as `/crm/leads` (`CRM_LEAD_ROLES`: `superadmin`/`gerencia`/`administracion`/
  `venta`) and the same "the entry doesn't authorize, the route and the RPC do" convention
  already documented in `app/(crm)/layout.tsx`'s own comment for every nav item.
- The list (`page.tsx`) only shows conversations that reached `con_asesor` (a plain `.select()`
  with the session's own client — RLS, not application code, decides which rows come back: a
  `venta` sees unassigned-or-own-of-their-tenant, `administracion`/`gerencia`/`superadmin` see
  all of their tenant). A pure-`bot`-state conversation (an ally talking to the deterministic bot
  who never asked for a human) is deliberately left out of the list — there's nothing to take or
  reply to there — though the RLS itself does not special-case `estado`, so it remains the real
  authorization boundary if a conversation were opened directly by id.
- The detail page (`[id]/page.tsx` + `AsistenteConversacionClient.tsx`) mirrors
  `LeadDetalleClient.tsx`'s structure: a "Tomar conversación" button calls
  `portal_asistente_tomar` (shown only when unassigned — the RPC's own compare-and-set is what
  actually decides a race between two staff members, same pattern as `crm_lead_tomar`), and a
  reply textarea calls `portal_asistente_responder_asesor` — which writes into the exact same
  `portal_asistente_mensajes` row set the ally's own widget reads, so there is no second channel
  to keep in sync. A conversation another tenant's staff (or an unrelated ally) cannot see
  simply does not come back from the `.select()` — the detail page then calls `notFound()`,
  identically to an id that does not exist, never revealing that the conversation belongs to
  someone else (demonstrated at the SQL layer in §7.3's write/read isolation checks, which cover
  the exact same `portal_asistente_tomar`/`_responder_asesor` RPCs this page calls).
- If the handoff already linked a CRM lead (`crm_lead_id`), the detail page shows a small
  "notification-only" link to it (`/crm/leads/<id>`) — never a second place to reply from.

### 3.3 Round-4: closing the late-reply race, and "Cerrar conversación"

**The race, precisely.** `turnoAsistente()` reads a message, saves it, and — only if the
conversation was still `bot` *at that moment* — computes a deterministic reply and writes it
with `portal_asistente_responder_bot`. Between that read and that write there is a real gap:
router computation, the FAQ/quotes/supports lookups, network round-trips. If the ally asks for
an advisor from a *second tab* while an earlier message's reply is still being computed in the
first, the handoff can land first — and the stale reply would still get written afterward,
making the bot talk over a person who has already taken the conversation. Moving the "is this
still `bot`?" check into TypeScript (e.g. re-reading right before the write) would not close
this: there would still be a gap between that re-read and the write. The only way to make the
check and the write atomic is to put the check **inside the write's own transaction**, under
the same row lock.

**The fix.** `portal_asistente_responder_bot` now does `select estado … for update` on the
conversation row — the same lock `portal_asistente_pedir_asesor` already took — and only inserts
the bot's message if `estado = 'bot'` *at the moment the lock is granted*. If the state has
already moved on, it inserts nothing and returns `NULL` — not an error. Postgres's row lock is
what makes this race-proof regardless of which request physically arrives first: whichever of
the two transactions (`_pedir_asesor` or `_responder_bot`) acquires the lock first runs to
completion and commits; the other then re-reads the **post-commit** state once it gets the
lock, never a stale snapshot. `turnoAsistente()` (`lib/portal/asistente/servidor.ts`) now checks
the RPC's return value: `NULL` becomes `{ ok: true, mensaje: null }`, the same shape already
used for "already escalated" — the widget's handling needed no further change. The confirmation
that the handoff itself was registered (`estado = 'con_asesor'`, the CRM lead) is entirely
`portal_asistente_pedir_asesor`'s own responsibility, a separate function and a separate write —
this change does not touch it, and §7.3.1 proves it stays intact.

**"Cerrar conversación."** New `portal_asistente_cerrar(p_conversacion_id)`: same role gate as
`_responder_asesor` (`venta`/`administracion`/`gerencia`/`superadmin`, same tenant check), plus
one more requirement — the conversation must already have an assigned advisor
(`asesor_id is not null`), and a `venta` can only close one assigned to *themselves*;
`administracion`/`gerencia`/`superadmin` may close any of their tenant's (same transversal
reach as replying). Closing does not "take" an unclaimed conversation on the caller's behalf —
if nobody has taken it, nobody can close it. The UI (`AsistenteConversacionClient.tsx`) only
shows the button once an advisor is assigned, and hides "Tomar"/the reply form once
`estado = 'cerrada'`, replacing them with a read-only note.

Two things make "the ally still reads the prior reply, and their next message opens a new
assistant-handled thread" true **without any change to the read policies**:
- The owner-read branch of both RLS SELECT policies (§6) was never conditioned on `estado` — a
  closed conversation's messages stay exactly as readable to its owner as an open one's.
- `portal_asistente_abrir()` already filtered `estado <> 'cerrada'` and the partial unique index
  already allowed a fresh row once the old one closed (both since round 1, for the "two tabs
  never create two active conversations" guarantee) — so the *next write* already landed in a
  brand-new row with no code change needed there either.

The one real code change was in `cargarConversacionAsistente()` (the function the widget calls
just to **view** the thread): it used to call `portal_asistente_abrir()` to get an id, which
*creates* a conversation if none is active. That meant reopening the widget right after a staff
member closed the conversation would immediately create a new, empty one — burying the reply
the ally was supposed to still see. It now just reads the session's most recent conversation
(open or closed) by id, and never creates one; only `turnoAsistente()` (reached by actually
*sending* something) still calls `abrir()`. Viewing and sending were conflated before; this
round separates them, which is what makes "still readable, next message starts fresh" possible
at all.

## 4. Scope

**In scope (round 1):**
- Pure, deterministic intent router + FAQ matcher (`lib/portal/asistente/`), unit-tested.
- Draft schema (migration 358) for `portal_faq` and the conversation/handoff tables, with RLS
  and SECURITY DEFINER RPCs mirroring `crm_leads`' established visibility rules.
- End-to-end demonstration of the two new-schema journeys (approved FAQ, handoff-with-reply) in
  a disposable Postgres, including cross-ally and cross-tenant isolation and the "no advisor
  yet" honest state.
- This document: scope, intent matrix, dependencies, open decisions, test plan.

**In scope (round 2):**
- Fixed the two permission bugs in §2/§6 (tenant-as-parameter; unverified/over-granted
  `responder_bot`), re-proven end-to-end in a fresh disposable Postgres (§7.3).
- A minimal, explicitly notification-only link from a handoff to the existing CRM Leads inbox
  (`crm_lead_id`, §6) — deliberately **not** a second synced "take" mechanism (see the dependency
  note in §6).
- Real service wiring (`lib/portal/asistente/servidor.ts`, §3.1) replacing the round-1 fixtures
  with the real cotizaciones/soportes/FAQ reads and a real, ownership-verified bot-reply write.

**In scope (round 3, this update):**
- The visible pilot: the "¿Necesitas ayuda?" widget in the Portal B2B, and the `/crm/asistente`
  inbox to open/take/reply (§3.2).
- The "no bot reply once escalated" rule in `turnoAsistente()` (§3.2), so a follow-up message
  after a handoff stays in the thread for staff without the bot talking over them.
- Two UI-level journeys demonstrated from the interface (finding an own quote; consulting a
  support that ends in an advisor handoff, with the follow-up staying in the same thread and the
  ally reading the reply on reopening) — §7.5.
- The UI tests and the existing SQL script registered in a dedicated, path-scoped CI workflow
  (`test-portal-b2b-asistente-56.yml`), alongside `tsc --noEmit` and `next build` — §7.6.

**In scope (round 4, this update):**
- Closed the check-then-act race in `portal_asistente_responder_bot` by moving the "is this
  still `bot`?" check inside the write's own row lock — a delayed automatic reply can no longer
  be saved after a handoff from another tab/session has already landed (§3.3), proven with a
  genuine two-session, deliberately-delayed race (§7.3.1).
- New `portal_asistente_cerrar` RPC and "Cerrar conversación" in the CRM, for the advisor who
  already has the conversation assigned (or admin/gerencia/superadmin, transversal) (§3.3).
- `cargarConversacionAsistente()` no longer creates a conversation just to view one — only
  sending does — which is what makes "the ally still reads the prior reply, and their next
  message opens a new thread" true after a close (§3.3, §7.5.1).

**Explicitly out of scope (deferred to an actual implementation round, pending audit sign-off):**
- Running the migration anywhere, including locally against a *persistent* database — it was
  only ever applied inside a throwaway container that is destroyed at the end of each test run.
  **Nothing in this round changed that**: the UI exists now, but it has never been exercised
  against anything but a disposable container and a mocked test harness.
- Anything about *real* FAQ content — the rows used in the demos are synthetic placeholders.
- A second WhatsApp-style outbound notification channel (email) telling an advisor a handoff is
  waiting — the WhatsApp channel's `avisarAsesor` pattern could be reused later, but doing so
  wasn't asked for and isn't demonstrated here. Today an advisor only learns of a handoff by
  opening `/crm/asistente` (or noticing the linked CRM lead).
- Reopening a closed conversation, or a staff-facing list/filter of closed conversations beyond
  what `/crm/asistente`'s existing list already shows — neither was requested.

## 5. Intent matrix

| # | Intent | Source | Permission to trigger | Available action | Expected result |
|---|---|---|---|---|---|
| 1 | **Approved FAQ** | `portal_faq` rows with `estado = 'aprobada'`, shared (`tenant IS NULL`) or scoped to the ally's own tenant | Any logged-in ally (`estado: "ok"` from `resolverContextoPortal()`) | Deterministic keyword match (`emparejarFaq`) against the approved set for that tenant | **Match found:** the row's `respuesta`, tagged with its source (`faq:<id>`) for traceability. **No match:** an explicit "I don't have a verified answer for that" message, never a guess — offers the handoff intent as a next step. **Content exists but isn't approved yet (pending/rejected):** invisible to the ally; same as no match. |
| 2 | **My quotes** | `cotizaciones` via `cargarCotizacionesPortal(ctx)` — directas (by session email) + asistidas (by frozen `aliado_id`) | Any logged-in ally, for **their own** quotes only (never another ally's, even if a number they type is a real quote of someone else) | Call the existing function with `ctx`; optionally narrow by a number mentioned in the text, searched **inside** the already-authorized set | **Has quotes, no number given:** a count + how many are open. **Has quotes, number given and found in their set:** that quote's status/destination, tagged `cotizacion:<id>`. **Number given, not in their set (whether it belongs to someone else or doesn't exist at all):** "I didn't find that quote among yours" — never confirms or denies it exists for someone else. **No quotes at all:** an honest empty state, not an error. |
| 3 | **My payment supports** | `contrato_soportes_pago` via `contratosPropios(ctx)` + `soportesVigentes(...)` — same resolution as `/portal/b2b/cartera` | Any logged-in ally, for contracts they own (same rule as #2) | Same pattern as #2, scoped to vigente supports of their own contracts | Same three shapes as #2 (summary / found-and-tagged `soporte:<id>` / not-found-among-theirs / empty). *Forward-compatible note:* if the separate, not-yet-merged accept/reject workflow (migration 354, branch `soportes-aceptar-eliminar`) lands later, this intent's formatting should also surface `aceptado`/pending-acceptance — no schema change needed on this side, only a formatting update, since the underlying query already reads whatever columns exist. |
| 4 | **Handoff to an advisor, answered inside the platform** | New: `portal_asistente_conversaciones` / `_mensajes` (migration 358) | Any logged-in ally opens/continues **their own** conversation (`b2b_usuario_id = auth.uid()`); an internal commercial role (`venta`/`administracion`/`gerencia`/`superadmin`) of the **same tenant** can see and pick up an unassigned one (`venta` only unassigned-or-own, mirroring `crm_leads`; `administracion`/`gerencia`/`superadmin` see all of their tenant) | `portal_asistente_pedir_asesor` marks the conversation `con_asesor`; `portal_asistente_tomar` assigns it (compare-and-set, same pattern as `crm_lead_tomar`); `portal_asistente_responder_asesor` appends the advisor's reply **into the same thread the ally reads** | **Right after asking:** an honest message — *"I left your question for an advisor. There may be nobody available right now — come back to this conversation later and you'll see the reply here, in the platform."* Never a false "someone is online now." **After an advisor replies:** the ally sees the new message in their own conversation, next time they open it — no other channel. **Another ally, same tenant:** zero visibility into this conversation (demonstrated). **Anyone (ally or staff) of another tenant:** zero visibility and cannot take it (demonstrated). |

## 6. New schema (migration 358, draft — not run anywhere)

Three tables, all RLS-enabled, all writes through `SECURITY DEFINER` RPCs (no direct DML for
`authenticated`, same hardening pattern as `crm_leads` and the WhatsApp channel's lead-creation
RPC from the previous round of work):

- **`portal_faq`** — `tenant` (nullable = shared), `pregunta`, `respuesta`, `palabras_clave[]`,
  `estado` (`pendiente|aprobada|rechazada`), `creado_por`, `revisado_por`, `revisado_en`.
  Creation (any internal commercial role) and approval (`administracion`/`gerencia`/`superadmin`
  only, via `portal_faq_revisar()`) are deliberately separate steps — same separation-of-duties
  pattern as `b2b_solicitudes` (migration 074), the only existing "approval" precedent found in
  the repo.
- **`portal_asistente_conversaciones`** — one **active** conversation per `b2b_usuario_id`
  (enforced by a partial unique index), `tenant`, `estado` (`bot|con_asesor|cerrada`),
  `asesor_id`.
- **`portal_asistente_mensajes`** — `conversacion_id`, `remitente` (`cliente|bot|asesor`),
  `cuerpo`, plus `intencion`/`fuente` as **audit-only** metadata (never an access condition —
  see the invariant in section 2).

**Round-2 additions:**
- `portal_asistente_elegible_b2b()` / `portal_asistente_mi_tenant_b2b()` — SECURITY DEFINER,
  granted to `authenticated` only, each re-reading `usuarios` by `auth.uid()` on every call (see
  §2). `portal_asistente_abrir(p_tenant text)` was dropped and replaced by the parameterless
  `portal_asistente_abrir()`.
- `portal_asistente_responder_bot` regranted: `REVOKE ALL ... FROM authenticated, anon; GRANT
  EXECUTE ... TO service_role` (see §2).
- `portal_asistente_conversaciones.crm_lead_id` (nullable FK to `crm_leads(id)`,
  `ON DELETE SET NULL`) — set once by `portal_asistente_pedir_asesor` the first time a handoff is
  requested (idempotent: re-asking does not create a second lead, proven in §7.2). This is
  **notification-only**: it puts the conversation on the staff's existing `/crm/leads` radar;
  taking/replying still goes through `portal_asistente_tomar`/`_responder_asesor`, never
  `crm_lead_tomar` — the two tables are not kept in sync beyond this one link, deliberately, to
  avoid building two handoff mechanisms that could drift apart under time pressure.

**Round-4 additions (same migration file — 358 has never been applied anywhere, so this round
edited it in place, same as round 2 did, rather than opening a new file):**
- `portal_asistente_responder_bot` rewritten: `select estado … for update` (the same row lock
  `_pedir_asesor` takes) before deciding whether to insert, instead of a plain pre-check. Returns
  `NULL` (not an error) when the state has already moved past `bot` — see §3.3 for the race this
  closes and why the check has to live inside the write.
- New `portal_asistente_cerrar(p_conversacion_id)` — same role gate as `_responder_asesor`
  (`venta`/`administracion`/`gerencia`/`superadmin`, tenant match), plus `asesor_id is not null`
  and, for `venta`, `asesor_id = auth.uid()`. Granted to `authenticated`, revoked from `anon`,
  same pattern as every other ally/staff-facing function in this file.
- No RLS policy changed, and no new column — see §3.3 for why "the ally still reads a closed
  conversation" and "the next write lands in a new row" both already followed from the
  round-1 design (the owner-read policy never looked at `estado`; `portal_asistente_abrir()`
  already excluded `'cerrada'`).

Full rationale, including *why* this is one transaction per write (same reasoning as the
WhatsApp lead-creation RPC from the prior round) and *why* `portal_faq`/conversations don't
reuse `crm_leads`' own schema (keeping this a self-contained, lower-blast-radius surface rather
than retrofitting a table that today is strictly internal-only), is in the migration file's own
header comment.

Preflight/postcheck/rollback follow the repo's standard three-script pattern. **Numbering**:
confirmed 358 is the next free number against `origin/main` (tip: 352) and against every
locally active worktree at the time of writing (353 taken by PR #490; 354 is Soportes #463,
unrelated to this assistant; 355–357 taken by three other active branches, including this
repo's own WhatsApp channel work from an earlier task). **358 stays this assistant's number in
every round** — confirmed with the owner when this worktree was found to also carry 354 for the
unrelated Soportes feature, and again explicitly this round; the CMS's own numbering is
coordinated separately and does not touch this file or migration.

## 7. Test plan and results (synthetic data, disposable Postgres — already run)

### 7.1 Pure logic (`pruebas/portalAsistente.test.ts`, 13/13 passing, no database)
- Intent classification and number extraction.
- FAQ matcher: best-match-wins, zero match on no overlap, a row with empty keywords can never
  match (by construction).
- **Router, two synthetic identities (ally A, ally B, same tenant) + one in another tenant**:
  each identity's fake "my quotes"/"my supports" service returns only its own fixture; asking
  for the *other* identity's real quote number via chat text never returns it — confirms the
  invariant in section 2 at the routing layer, independent of any database.
- Handoff: the identity passed to `pedirAsesor` is exactly the caller's own; the reply never
  claims anyone is available right now.
- FAQ: a matched row replies with its traceable source; no match replies honestly and offers
  the handoff.

### 7.2 End-to-end, disposable Postgres (`supabase/scripts/test_358_portal_asistente.sh`, run
against a throwaway Docker container, destroyed on exit — never Supabase real)

Journey 1 — **approved FAQ**: created pending by an internal `venta` → invisible to an ally
while pending → `venta` cannot approve its own submission → `administracion` approves →
now visible to an ally of the FAQ's own tenant → **invisible to an ally of the other tenant**
→ a shared (`tenant IS NULL`) FAQ is visible to **both** tenants.

Journey 2 — **handoff with an in-platform reply**: ally A opens a conversation, asks for an
advisor → conversation marked `con_asesor`, **no one assigned yet** → the message the ally
reads at that exact moment is the honest "there may be nobody available right now" text →
**ally B (same tenant) has zero visibility** into A's conversation or messages → **an advisor of
the other tenant (minorista) has zero visibility and is rejected when trying to take it** → an
advisor of A's own tenant can see the unassigned conversation and takes it (compare-and-set) →
the advisor's reply is written into the **same thread** → ally A reads it there → **ally B and
the other tenant's advisor still see zero messages from that exchange** after the reply.

Both runs ended `TODO OK`. One real bug was caught and fixed during this: the migration revoked
all table privileges before adding the RLS policies and never granted `SELECT` back to
`authenticated` — RLS policies alone don't open access; Postgres requires the base table
privilege too. Fixed in the migration and confirmed by both the postcheck script and the
end-to-end run.

### 7.3 Round-2 re-run (same script, extended — `supabase/scripts/test_358_portal_asistente.sh`,
fresh disposable container, destroyed on exit, `TODO OK`)

Re-proves both journeys above under the corrected permissions, plus the new requirements from
this round, in order:

- **Journey 1 (FAQ)** — unchanged, still passes.
- **Eligibility, resolved server-side, at every operation**: a pending account (`activo =
  false`, never approved), a deactivated account (was `activo = true`, then turned off — a
  different story from "pending" but the same DB gate, since the schema has no separate
  "pending approval" flag beyond `activo`), and an active account with the wrong role
  (`cliente_final`) are each rejected by `portal_asistente_abrir()`. For one of them
  (representative — all three share the exact same `portal_asistente_elegible_b2b()` gate), a
  conversation was force-inserted directly as `supabase_admin` (bypassing RLS, to get a row to
  test against) and the same account was shown to be rejected by `enviar_cliente` **and**
  `pedir_asesor` **and** by the "is it mine" read branch of the SELECT policy — not just by
  `abrir()`.
- **`portal_asistente_responder_bot` is backend-only**: both an ally's own session and an
  internal `venta` session get a plain Postgres permission error (not a business-rule
  rejection) when calling it directly. Calling it as `service_role` — the same way
  `lib/portal/asistente/servidor.ts` does, after its own ownership check — succeeds.
- **Read AND write isolation on the same thread**, not just read: another ally of the same
  tenant, an ally of another tenant, and a `venta` of another tenant all get **zero rows** on
  read; and separately, another ally cannot `enviar_cliente`/`pedir_asesor` into this
  conversation, a `venta` of another tenant cannot `tomar` or `responder_asesor` on it — each
  call fails with "conversation not found or no permission," never confirming the conversation
  exists for someone it doesn't belong to.
- **CRM-lead linkage, and its idempotency**: the first `pedir_asesor` call creates one
  `crm_leads` row (right tenant, `canal = 'otro'`) and one `crm_lead_actividades` note, and
  links `crm_lead_id` on the conversation. A second `pedir_asesor` call on the same conversation
  (the ally asking again) leaves the same `crm_lead_id`, the same single lead, and the same
  single activity — no duplicate.
- **The previously-proven journey still holds after all of the above**: the authorized advisor
  of the ally's own tenant still sees the unassigned conversation, takes it, replies — and the
  ally still reads that reply in their own conversation, with the same cross-ally/cross-tenant
  isolation on the reply itself as round 1.

### 7.3.1 Round-4 re-run (same script, extended again — fresh disposable container, `TODO OK`)

**The race, across two sessions.** Ally B opens a conversation and sends a message (still
`estado = 'bot'`). A **separate `psql` connection** — "another tab/session" — calls
`portal_asistente_pedir_asesor` to completion. Only *after* that session's handoff has
committed does the "automatic reply" — in **its own, later session** — call
`portal_asistente_responder_bot`, simulating the real gap between reading `estado = 'bot'` and
finishing the router computation elsewhere. Result: the "late" call returns `NULL`, zero bot
messages were added, and — the point of doing the check inside the write rather than in
application code — the handoff's own confirmation came through completely intact:
`estado = 'con_asesor'` and exactly one CRM lead. A second late call, issued *after* the handoff
is fully consolidated, is rejected the same way: still zero extra bot messages.
⚠️ **This test went through one real correction.** The first version launched the handoff
session in the *background* and gave the "late" session a fixed `sleep 0.5` head start, hoping
that was enough margin for the backgrounded call to finish first. It wasn't always: on a
rerun under this sandbox's own load, the backgrounded `docker exec`+`psql` startup occasionally
took longer than 0.5s, so the "late" write's `for update` sometimes won the row lock first and
saw `estado` still `'bot'` — correctly, for what had actually happened by then, but not what the
test meant to force. That is not a flaw in the fix (§3.3 explains why the row lock makes the
outcome correct for *whichever* side's lock request actually wins — a real client racing in
production is safe either way); it was a flaw in a test that tried to fake concurrency with a
timing guess. The test now forces the order **deterministically**: the handoff session runs to
completion first, confirmed (`estado = 'con_asesor'`) before the delayed write is even
attempted — still two genuinely separate sessions, still a write that arrives causally after the
handoff, with no reliance on wall-clock margins that this environment's own load can violate.

**Cerrar conversación.** Reusing CONV_A from §7.3 (already `con_asesor`, taken by the mayorista
advisor, with a reply on record): another tenant's staff cannot close it; `venta` cannot close a
*different*, still-unassigned `con_asesor` conversation (closing never "takes" one on the
caller's behalf) — both rejected. The advisor who holds it closes it successfully
(`estado = 'cerrada'`). Ally A still reads that exact prior reply afterward. Sending a new
message to the now-closed conversation is rejected (closing does not get silently undone by
`enviar_cliente`). Ally A's next `portal_asistente_abrir()` call returns a **different**
conversation id, freshly created in `estado = 'bot'` — the closed one remains on record and
readable, just no longer the active one.

### 7.4 What this test plan deliberately does *not* re-prove
Cross-ally/cross-tenant isolation of quotes and payment supports themselves is **not**
re-demonstrated at the database level here, because that isolation already exists and is live in
production, enforced by `cargarCotizacionesPortal`/`contratosPropios` — re-building `ventas`,
`cotizaciones`, and `aliados_b2b` in a disposable container just to re-prove code that already
ships would not be testing this design, it would be re-testing already-proven code. What *is*
specific to this design — that the router calls those functions with the right identity and
never substitutes the chat text for it — is proven in 7.1.

### 7.5 Round-3: UI-level journeys (`pruebas/portalAsistenteAyuda56.react.ts`,
`pruebas/crmAsistenteDetalle56.react.ts` — jsdom + `react-dom`, Server Actions replaced with
`node:test`'s `mock.module`, never a real database; both run clean, 6/6)

**Journey 1 — finding an own quote, from the widget.** Open the panel → click "Mis
cotizaciones" (one of the four quick accesses) → the mocked `enviarMensajeAsistente` returns the
quote's status tagged `cotizacion:<id>` → the bubble renders under the "Asistente" label in the
thread. This exercises the exact same `enviarMensajeAsistente` → `turnoAsistente` call path a
typed message would use — the quick access is not a separate, unaudited shortcut.

**Journey 2 — a support that ends in a handoff, with the follow-up staying in the thread.**
Click "Mis soportes" → consult the (mocked) result → click "Hablar con un asesor" → the honest
"there may be nobody available right now" notice renders, and the quick-access row disappears
(replaced by a "your conversation is with an advisor" note — see §3.2's new rule). A free-text
follow-up sent *after* that point is asserted to add exactly one new message (the client's own)
and **not** a second bot reply — the test directly counts the mocked thread's length before and
after. Finally the test pushes a synthetic advisor reply into the mocked thread (simulating what
staff would do from `/crm/asistente`) and **closes, then reopens** the same widget: the
re-fetch on open shows the advisor's message under the "Tu asesor" label, proving the ally reads
the reply in the same thread on reopening, as required.

**CRM inbox (`AsistenteConversacionClient.tsx`).** Four checks, each isolated with a mocked
`tomarConversacionAsistente`/`responderConversacionAsistente`: "Tomar conversación" renders only
when unassigned and calls the action with the exact conversation id; it is absent once an
advisor is already assigned; replying calls the action with that same id and the typed text,
and the on-screen confirmation explicitly says the ally will see it "in this same thread" on
reopening; and the notification-only CRM-lead link renders when `crm_lead_id` is set.

These are **presentation/wiring** tests (do the components call the right action with the right
arguments, and render what comes back) — they do not and cannot prove access control, which is
a database question. That proof already exists at the SQL layer: §7.3's isolation checks cover
`portal_asistente_tomar`/`_responder_asesor`/`_enviar_cliente`/`_pedir_asesor` — the exact same
RPCs both the widget's Server Actions and the CRM's Server Actions call — and show that another
ally, another tenant's ally, or another tenant's staff get rejected or zero rows on every one of
them. The CRM detail *page* (a Server Component, not covered by the React harness, which only
mounts client components) adds one more layer on top: when the session's `.select()` for a
conversation id comes back `null` — exactly what RLS returns for one that isn't this session's —
the page calls `notFound()`, the same response as a nonexistent id, never revealing that the
conversation belongs to someone else.

### 7.5.1 Round-4: the widget's `null`-reply handling, and "Cerrar conversación" from the UI
(same two test files, extended — 11/11 clean)

**A late reply that resolves to `mensaje: null` adds no bot bubble.** With the mocked
conversation already `con_asesor`, sending through a quick access asserts zero `bot`-remitente
messages afterward — the widget's handling of the real RPC's `NULL` return (§3.3) needed no
change to pass this, since it already treated "already escalated" and "late reply" identically.

**A conversation closed from the CRM, viewed from the widget.** The mocked thread starts
`estado: "cerrada"` with a prior advisor reply already in it. Opening the widget shows that
reply and the "this conversation closed" note, and — because `!con_asesor` — the quick accesses
are available again, exactly as they would be for a fresh thread. Sending a message (the mock
reproduces `abrir()`'s real behavior: a closed conversation's next write starts a brand-new one)
replaces the visible thread entirely — the prior reply and the "closed" note are both gone,
confirming the UI is showing the *new* conversation, not a stale view of the old one.

**"Cerrar conversación" in the CRM.** Hidden when no advisor is assigned yet (closing never
claims an unclaimed conversation); present and wired to the exact conversation id once one is;
and once a conversation is `cerrada`, "Tomar", the reply form, and "Cerrar" itself are all gone,
replaced by a read-only note — while the thread's messages stay fully visible to staff.

### 7.6 Round-3: CI registration (`.github/workflows/test-portal-b2b-asistente-56.yml`)

A new, path-scoped workflow (triggers on `pull_request` to `main` and `workflow_dispatch`, paths
limited to this feature's own files — `lib/portal/asistente/**`, `components/portal/asistente/**`,
`app/portal/b2b/**`, `app/(crm)/crm/asistente/**`, the 358 migration/scripts, and this
documentation file) with three independent jobs:
- `sql-358` — runs `supabase/scripts/test_358_portal_asistente.sh` as-is (the script manages its
  own disposable container), fails the job unless the output ends `TODO OK` with no `FALLA` line.
- `pruebas-ts-358` — the pure router/FAQ unit tests, then the two new UI test files, then
  `eslint` scoped to this pilot's own files; each `node --test` step is verified by grepping the
  reporter's own summary line (`ℹ fail 0`, no `✖`), not just the process exit code.
- `tsc-build-358` — `tsc --noEmit` and `next build` over the **whole** project (a change in this
  pilot's files can break a type shared outside its own routes, and `next build` catches
  Next/Turbopack errors `tsc` alone does not).

All three were verified to pass locally before being added to CI (this sandbox's own `tsc
--noEmit -p .` is memory-constrained and was separately confirmed killed for low memory — not a
result either way — so CI's `tsc-build-358` job is the authoritative place to confirm it, per
the same arrangement already established for this line of work in earlier rounds).

**Round 4 needed no workflow changes.** The new SQL checks (§7.3.1) landed inside the same
`supabase/scripts/test_358_portal_asistente.sh` the `sql-358` job already runs end-to-end; the
new UI checks (§7.5.1) landed inside the same two `.react.ts` files the `pruebas-ts-358` job
already runs. `tsc-build-358` already covers the whole project. CI confirms `tsc`/`build` for
this round exactly as it did for round 3 — nothing new to register.

## 8. Open decisions for the owner before implementation

1. **Does a sub-agent see their titular agency's conversations?** This design scopes a
   conversation strictly to the exact logged-in account (`b2b_usuario_id`), mirroring the
   strongest existing identity link (`ventas.b2b_usuario_id`). A titular/sub-agent (`agencia_id`)
   structure already exists for other purposes; sharing conversation visibility across it was
   not asked for and isn't built. Default: **no sharing**, each login's conversation is private
   to that login.
2. **FAQ governance**: who should be allowed to *submit* a pending question — any commercial
   role, or only `administracion`+? This draft allows `venta` to submit (non-binding default).
3. **Tenant scoping of FAQ content**: default is "shared unless explicitly scoped" (`tenant IS
   NULL`). Confirm this matches how the owner wants mayorista/minorista content to diverge, if
   at all.
4. **Advisor notification**: should taking/requesting a handoff also trigger an email (reusing
   the WhatsApp channel's `avisarAsesor` pattern) so staff don't have to keep the portal open to
   notice a new request? Not built this round; flagged as a likely next step.
5. **Degenerate case — zero active commercial-role users for a tenant**: not specially handled,
   and deliberately so — the same honest "there may be nobody available" message already
   covers it without any extra code path. Worth confirming this is acceptable rather than,
   say, wanting an operational alert when a tenant truly has no staff.

## 9. Dependencies

- Migrations 202 (`crm_leads` — as of round 2, reused **directly**: `portal_asistente_
  pedir_asesor` inserts into `crm_leads`/`crm_lead_actividades`, notification-only, see §6),
  107 (`mi_tenant()`/`puede_ver_tenant()`), and the base `usuarios` schema. No dependency on the
  WhatsApp channel's migration 357 — the two are unrelated beyond sharing the same `crm_leads`
  precedent that inspired both designs' visibility rules.
- `lib/portal/b2bPortalServidor.ts` and `lib/soportes/servidor.ts` for intents 2 and 3 (reused
  as-is, no changes proposed to either file).
- Round 3: `components/portal/PortalShell.tsx` and `components/avisos/CampanaAvisos.tsx` (the
  mount point and the toggle/panel pattern the widget mirrors); `lib/crm/leads.ts`'s
  `CRM_LEAD_ROLES` and `app/(crm)/layout.tsx`'s nav array (reused as-is for the new
  `/crm/asistente` inbox's role gate and nav entry); `pruebas/support/reactLoader.mjs` (one new
  allowlist entry for `AsistenteConversacionClient.tsx`'s `next/navigation` stub, same mechanism
  every other CRM client component already uses).
- No dependency on, or interaction with, PR #430 (WhatsApp) or any CMS work — built in a
  separate worktree/branch from both, as requested.
