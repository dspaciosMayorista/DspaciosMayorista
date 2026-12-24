# Universal name policy — uppercase on save (PR #462): owner guide and coverage matrix

Status: implemented in PR #462 (unmerged, nothing deployed). Migration 379 was tested locally (disposable PostgreSQL, preflight/postcheck/rollback/re-apply); it has NOT been applied to the shared TEST or production databases.

## 1. The rule (owner decision, supersedes every earlier exclusion)

Every personal, business and entity **name** is stored in uppercase (`toLocaleUpperCase("es-CO")`, so `ñ`, accents and `'` survive):
clients, passengers, prospects/leads and CRM contacts of every category, B2B allies (agencies, freelancers, companies — including
legal/business names and the fiscal-name snapshots on contracts), suppliers, and internal staff (profiles, advisor catalogue, advisor/signature snapshots).

**Left as typed (owner answers):** product-catalogue names — hotels, destinations, airlines, programmes, packages, services, room categories.

**Never uppercased:** e-mail, phone, document/NIT numbers, URLs, free-text messages/notes/descriptions, credentials, technical keys, bank names, addresses.
`contacto` fields hold either a person or a phone/e-mail: a value containing `@`, a URL or 7+ digits is left unchanged (`contactoEnMayusculas`).

## 2. Historical-data boundary

* Applies to **new records and explicitly saved edits only**. No mass update, no migration backfill, no recomputed documents.
* An edit form that re-sends an unchanged name does not rewrite history: user edits go through `nombreSiCambia(actual, nuevo)`.
* Rendering never uppercases: a legacy mixed-case row is shown as stored (`ContratoDocumento` reads the raw `elegirQuienElabora`).
* Migration 379 uses `BEFORE INSERT` triggers only — never `UPDATE` — so history is untouched and later explicit edits are the app's job.
* Migration 356 (conversion of an existing quotation) is unchanged; its header scope statement ("agencies are preserved") is superseded by 379.

## 3. Where it is enforced (authoritative write boundaries)

| Layer | Mechanism |
|---|---|
| Server Actions / server libs | shared helpers in `lib/texto/mayusculas.ts`: `aMayusculasNombre`, `aMayusculasONulo`, `personaEnMayusculas`, `nombreSiCambia`, `contactoEnMayusculas`, `entradaCotizacionEnMayusculas` |
| Database (rows created by SQL, e.g. quotation→contract, commission RPC) | migration `20260601000379_nombres_mayusculas_triggers.sql`: `public.nombre_en_mayusculas(text)` + `public.tg_nombres_mayusculas()` and 12 `BEFORE INSERT` triggers named `zz_nombres_mayusculas` |

Triggers (insert only): `ventas` (cliente, titular_nombre, asesor, asesor_firma_nombre, agencia_nombre, agencia_asesor, freelance_nombre),
`contrato_pasajeros` (nombre, nombres, apellidos), `abonos` (cliente, recibido_por), `cuentas_por_pagar` (proveedor; the `Sin especificar` placeholder is skipped),
`aliados_b2b` (aliado), and `nombre` on `usuarios`, `aliados`, `proveedores`, `asesores`, `crm_contactos`, `crm_leads`, `b2b_solicitudes`.
Files: `supabase/scripts/{preflight,postcheck,rollback}_379_*.sql`, `test_379_nombres_mayusculas.sql`, lifecycle `pglite_cadena/ciclo379_docker.mjs`.
Deploy order if approved: preflight → 379 → postcheck → code (the triggers are additive and safe with the old code).

## 4. Coverage matrix

Legend — **App**: normalised in code. **DB**: covered by the 379 trigger. **Real**: exercised on the production build against real PostgreSQL/PostgREST/GoTrue.

| Name written | Path | App | DB (379) | Verified |
|---|---|---|---|---|
| CRM contact (all 5 categories) | `app/(crm)/crm/actions.ts` create/update/CSV | yes | `crm_contactos` | Real (UI, 5 categories) + unit |
| CRM B2B bulk loader | `app/(crm)/crm/b2b/actions.ts` | yes | `crm_contactos` | unit |
| CRM lead | lead insert paths | via SQL | `crm_leads` | 379 lifecycle (direct insert) |
| Client / titular on quotations (manual, comparative, dynamic, programme) | `liquidacionManual`, `comparativa`, `paqueteDinamico/cotizacion`, `reservar/actions` (`entradaCotizacionEnMayusculas`) | yes | `ventas` on conversion | Real E1–E7, D1–D3, PC1–PC4 |
| Public cart checkout / hotel request | `app/tarifario/checkout/actions.ts`, `solicitudHotelActions.ts` | yes | – | Real K1–K6; PG test |
| Contract client, titular, passengers | `contratos/actions.ts`, `reservar/actions.ts`, `editar-contrato-actions.ts` | yes | `ventas`, `contrato_pasajeros` | Real K2–K4, PC1–PC4 |
| Quotation conversion (SQL) | `p75_priv.convertir_cotizacion_base` | – | 356 (cliente/pasajero) + 379 (asesor, ally, passenger) | Real E7 before/after |
| Receipts / abonos | `registrarAbono` paths | via SQL | `abonos` | 379 lifecycle |
| Agency / freelance / company on contract (PVP and NETO fiscal client) | `identidadB2B.ts` (`camposClienteVenta`, `camposVendedorAliado`), `asistidaB2B.ts` | yes | `ventas`, `aliados_b2b` | Real E2, E3, E6, K2–K4, PC2–PC4 |
| Ally commission row (`aliados_b2b.aliado`) | SQL RPC `registrar_comision_b2b_reserva` copies the catalogue name | – | **379 only** | Real E3 (before) / E7 (after 379) |
| Ally catalogue | `dashboard/aliados/actions.ts`, `lib/aliados/correccionServidor.ts` | yes | `aliados` | Real (UI agency + freelance) |
| Ally users / registration / approval | `usuarios/actions.ts`, `portal/registro/actions.ts`, `usuarios/b2b/actions.ts` | yes | `usuarios`, `b2b_solicitudes` | unit |
| Ally self-edit (profile, client book, agents) | `lib/portal/perfilEdicionServidor.ts`, `clientesAliadoServidor.ts`, `portal/b2b/agentes/actions.ts` | yes | – | unit; Real (profile page opens) |
| Suppliers (catalogue + snapshots on hotel/service rows and payables) | `producto/proveedores/actions.ts` (+CSV), `reservar`, `contratos`, `gestion-actions`, `voucher-actions`, `asegurarCuentasPorPagar` | yes | `proveedores`, `cuentas_por_pagar` | Real (UI supplier) + unit |
| Internal staff (advisors, profiles, signatures, employees) | `configuracion/actions.ts`, `usuarios/actions.ts`, `punto-equilibrio/actions.ts`, `contratos/actions.ts`, `vuelos/actions.ts` (seat advisor, infant names) | yes | `usuarios`, `asesores`, `ventas.asesor*` | Real E1–E7 + unit |
| CMS testimonial author (`web_testimonios.nombre`) | `app/cms/actions.ts` `testimonioToRow` (create and explicit save; the activate/deactivate toggle writes only `activo`) | yes | – | Real (UI create, edit, historical row not rewritten) + unit |
| CRM e-mail sender display name (`crm_email_config.remitente_nombre`) | `app/(crm)/crm/actions.ts` `guardarEmailConfig` (sender e-mail, reply-to, API key and signature HTML untouched) | yes | – | Real (UI) + unit |
| Agency fiscal identity (razón social, nombre comercial, representante) | `contabilidad/agencia/actions.ts` | yes | – | unit |
| Importer (historic minorista) | `contratos/importar/actions.ts` | yes (asesor, freelance, recibido_por, supplier) | `ventas`, `abonos` | unit |
| Invoices / commission rows from the contract page | `gestion-actions.ts` (`cliente`, `p_aliado`) | yes | – | unit |

## 5. Name-writing paths NOT covered (explicit list)

1. **`banco`, addresses, `voucher_contacto`, `contacto` that looks like a phone/e-mail** — deliberately not names; the heuristic is a shortcut, a contact written as a person with 7+ digits stays as typed.
2. ~~`crm_email_config.remitente_nombre`~~ — now covered (R4), see the matrix.
3. ~~`web_testimonios.nombre`~~ — now covered (R4), see the matrix; testimonials already stored keep their typing.
4. **Outside the coverage claim:** `salesbot_wa_traspasos.nombre_perfil` is written by the external bot (external infrastructure, not modified). The 379 trigger covers `crm_leads` inserts made inside this database, not that table or the bot's own profile writer.
5. **Frozen acceptance snapshots** compared by hash (`aceptar_cuenta_cobro`) and the **#63 frozen offer snapshot** (hotel supplier inside the snapshot/fingerprint) — intentionally unchanged to keep their hashes stable; only the table rows built from them are uppercase.
6. Pending `b2b_solicitudes` approved as "existing ficha" write no name; legacy rows keep their typing.
7. `auth.users.raw_user_meta_data` of accounts that already exist (new accounts and explicit profile saves are uppercase).
8. `liquidacion_comisiones`/`rentabilidad` advisor columns are derived (grouping is already case-insensitive) — no repo writer.
9. Dynamic-quotation conversion writes only the concatenated `contrato_pasajeros.nombre` for the titular (structured first/last stay null; pre-existing behaviour of the SQL conversion, not changed here).
10. Any record created **before** this PR or before 379 is applied stays as typed (see §2). Applying 379 does not change existing rows.
11. Saving the agency or supplier form re-sends the whole form (an explicit save), so those two forms uppercase every name field on save even if only another field changed.
12. Comparative RPCs lower-case e-mail (pre-existing since migration 211) — unrelated to names.
